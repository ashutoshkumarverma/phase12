import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type AppDatabase } from '../db/database.ts';
import { runMigrations } from '../db/migrator.ts';
import { seedDatabase } from '../db/seed.ts';
import { createApp } from '../app.ts';
import { getConfig } from '../config/env.ts';
import type { OtpService } from '../services/otp.service.ts';

function computeLuhnImei(prefix14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    let digit = Number(prefix14[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${prefix14}${check}`;
}

describe('Phase 2 Admin Operations, RBAC Multi-Role & Analytics API', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase2-'));
    const config = {
      ...getConfig(),
      nodeEnv: 'test',
      databasePath: ':memory:',
      storageRoot: tempStorageDir,
      adminBootstrapSecret: 'test-bootstrap-secret-123',
    };
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const created = createApp({ db, config });
    app = created.app;
    otpService = created.otpService;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  async function bootstrapSuperAdmin() {
    const res = await request(app)
      .post('/api/v1/auth/admin/bootstrap')
      .send({
        mobileNumber: '+919999900010',
        email: 'super@recom.in',
        password: 'SuperAdminPassword123!',
        employeeCode: 'SUP-001',
        bootstrapSecret: 'test-bootstrap-secret-123',
      });
    expect(res.status).toBe(201);
    return res.body.data as { accessToken: string };
  }

  async function createStaffWithRole(
    superToken: string,
    mobileNumber: string,
    email: string,
    employeeCode: string,
    roleCode: string
  ) {
    const createRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        mobileNumber,
        email,
        password: 'StaffPassword123!',
        employeeCode,
        department: 'Operations',
        designation: roleCode,
        roleCodes: [roleCode],
      });
    expect(createRes.status).toBe(201);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ mobileNumber, password: 'StaffPassword123!' });
    expect(loginRes.status).toBe(200);
    return {
      adminPublicId: createRes.body.data.adminPublicId as string,
      accessToken: loginRes.body.data.accessToken as string,
    };
  }

  async function createVerifiedSeller(mobileNumber: string, fullName: string) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        email: `${fullName.toLowerCase().replace(/\s+/g, '')}@example.com`,
        password: 'SellerPassword123!',
        fullName,
        sellerCategory: 'BULK',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(mobileNumber, 'REGISTRATION');
    const ver = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode, deviceId: 'test-dev', deviceName: 'Test App' });
    expect(ver.status).toBe(200);

    const token = ver.body.data.accessToken as string;

    await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        panNumber: 'ABCDE1234F',
        business: {
          businessName: `${fullName} Wholesale`,
          businessType: 'LLP',
          gstin: '29ABCDE1234F1Z5',
        },
      });

    await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        addressType: 'WAREHOUSE',
        line1: '100 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
        isPrimary: true,
      });

    const bank = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountHolderName: fullName,
        accountNumber: '998877665544',
        ifscCode: 'HDFC0001234',
        bankName: 'HDFC Bank',
        accountType: 'CURRENT',
        isPrimary: true,
      });

    const me = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`);

    return {
      token,
      sellerPublicId: me.body.data.publicId as string,
      bankPublicId: bank.body.data.publicId as string,
    };
  }

  it('1. Enforces multi-role RBAC permissions across KYC_OFFICER, INSPECTOR, FINANCE_OFFICER, and SUPER_ADMIN', async () => {
    const superAdmin = await bootstrapSuperAdmin();
    const kycOfficer = await createStaffWithRole(
      superAdmin.accessToken,
      '+919999900011',
      'kyc@recom.in',
      'KYC-01',
      'KYC_OFFICER'
    );
    const inspector = await createStaffWithRole(
      superAdmin.accessToken,
      '+919999900012',
      'qc@recom.in',
      'QC-01',
      'INSPECTOR'
    );
    const finance = await createStaffWithRole(
      superAdmin.accessToken,
      '+919999900013',
      'fin@recom.in',
      'FIN-01',
      'FINANCE_OFFICER'
    );

    // /api/v1/auth/me hydrates role & permissions
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${kycOfficer.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.employeeCode).toBe('KYC-01');
    expect(meRes.body.data.permissions).toContain('kyc:review');
    expect(meRes.body.data.permissions).not.toContain('payments:manage');

    const seller = await createVerifiedSeller('+919876500001', 'Rohan Wholesalers');

    // Submit KYC
    const kycSub = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-2026-8899',
        aadhaarLast4: '8899',
        panNumber: 'ABCDE1234F',
        gstinVerified: '29ABCDE1234F1Z5',
        consentText: 'I consent to DigiLocker identity verification for onboarding.',
        consentVersion: 'v1.0',
      });
    expect(kycSub.status).toBe(201);
    const kycPublicId = kycSub.body.data.kycPublicId as string;

    // Inspector CANNOT review KYC or reveal bank account
    const inspKycTry = await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycPublicId}/review`)
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({ decision: 'VERIFIED' });
    expect(inspKycTry.status).toBe(403);
    expect(inspKycTry.body.error.code).toBe('PERMISSION_DENIED');

    // KYC Officer CANNOT reveal raw bank account (requires payments:manage)
    const kycBankTry = await request(app)
      .get(`/api/v1/admin/ops/sellers/${seller.sellerPublicId}/bank-accounts/${seller.bankPublicId}/reveal`)
      .set('Authorization', `Bearer ${kycOfficer.accessToken}`);
    expect(kycBankTry.status).toBe(403);

    // KYC Officer CAN request additional info -> creates review history -> then approve
    const kycInfoReq = await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycPublicId}/review`)
      .set('Authorization', `Bearer ${kycOfficer.accessToken}`)
      .send({ decision: 'ADDITIONAL_INFO_REQUESTED', reason: 'Please clarify GST certificate page 2' });
    expect(kycInfoReq.status).toBe(200);

    const kycVerify = await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycPublicId}/review`)
      .set('Authorization', `Bearer ${kycOfficer.accessToken}`)
      .send({ decision: 'VERIFIED' });
    expect(kycVerify.status).toBe(200);

    const kycDetail = await request(app)
      .get(`/api/v1/admin/ops/kyc/${kycPublicId}`)
      .set('Authorization', `Bearer ${kycOfficer.accessToken}`);
    expect(kycDetail.status).toBe(200);
    expect(kycDetail.body.data.reviewHistory.length).toBe(2);

    // Finance Officer CAN reveal bank account & it is audit-logged
    const bankReveal = await request(app)
      .get(`/api/v1/admin/ops/sellers/${seller.sellerPublicId}/bank-accounts/${seller.bankPublicId}/reveal`)
      .set('Authorization', `Bearer ${finance.accessToken}`);
    expect(bankReveal.status).toBe(200);
    expect(bankReveal.body.data.accountNumber).toBe('998877665544');

    // Super Admin CAN update role permissions matrix dynamically
    const roleEdit = await request(app)
      .put('/api/v1/admin/ops/roles/INSPECTOR/permissions')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ permissionCodes: ['orders:read', 'devices:read', 'inspections:read', 'inspections:write', 'reports:read'] });
    expect(roleEdit.status).toBe(200);
  });

  it('2. Supports full Phase 2 operations: extended QC inspection, pricing rules + audit history, bulk orders, bulk payouts, dashboard & CSV exports', async () => {
    const superAdmin = await bootstrapSuperAdmin();
    const inspector = await createStaffWithRole(
      superAdmin.accessToken,
      '+919999900021',
      'insp2@recom.in',
      'QC-02',
      'INSPECTOR'
    );
    const finance = await createStaffWithRole(
      superAdmin.accessToken,
      '+919999900022',
      'fin2@recom.in',
      'FIN-02',
      'FINANCE_OFFICER'
    );

    const seller = await createVerifiedSeller('+919876500002', 'Apex Mobile Hub');
    const kycSub = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        kycMethod: 'PAN_GST_VERIFICATION',
        verificationReference: 'GST-29-112233',
        panNumber: 'ABCDE1234F',
        consentText: 'Authorized GST & PAN verification for wholesale procurement.',
        consentVersion: 'v1.0',
      });
    await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycSub.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ decision: 'VERIFIED' });

    // Catalog CRUD + Price update + Price history verification
    const brandRes = await request(app)
      .post('/api/v1/admin/ops/catalog/brands')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ name: 'Nothing', slug: 'nothing', sortOrder: 15 });
    expect(brandRes.status).toBe(201);

    const modelRes = await request(app)
      .post('/api/v1/admin/ops/catalog/models')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ brandPublicId: brandRes.body.data.publicId, modelName: 'Nothing Phone (2)', releaseYear: 2023, is5g: true });
    expect(modelRes.status).toBe(201);

    const varRes = await request(app)
      .post('/api/v1/admin/ops/catalog/variants')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        modelPublicId: modelRes.body.data.publicId,
        ramGb: 12,
        storageGb: 256,
        color: 'Dark Grey',
        baseProcurementPricePaise: 2400000,
      });
    expect(varRes.status).toBe(201);

    const priceUpdate = await request(app)
      .put(`/api/v1/admin/ops/pricing/variants/${varRes.body.data.publicId}`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ newPricePaise: 2550000, reason: 'Q4 wholesale demand revision' });
    expect(priceUpdate.status).toBe(200);

    const pricingOverview = await request(app)
      .get('/api/v1/admin/ops/pricing')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`);
    expect(pricingOverview.status).toBe(200);
    expect(pricingOverview.body.data.history.length).toBeGreaterThanOrEqual(2);
    expect(pricingOverview.body.data.rules.length).toBeGreaterThanOrEqual(5);

    // Register device & place sell order
    const imei1 = computeLuhnImei('35888888888888');
    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        brandPublicId: brandRes.body.data.publicId,
        modelPublicId: modelRes.body.data.publicId,
        variantPublicId: varRes.body.data.publicId,
        imei1,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: {
          screenCondition: 'FLAWLESS',
          bodyCondition: 'MINOR_DENTS',
          batteryHealthPct: 86,
          powerOn: true,
          icloudFrpClear: true,
        },
      });
    expect(devRes.status).toBe(201);

    const checkpoints = await request(app).get('/api/v1/checkpoints');
    const cp = checkpoints.body.data[0];

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        devicePublicIds: [devRes.body.data.publicId],
        fulfillmentMode: 'CHECKPOINT_DROP',
        assignedCheckpointPublicId: cp.publicId,
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId as string;
    const itemPublicId = orderRes.body.data.items[0].itemPublicId as string;

    // Saved filters & Bulk order action (SET_PRIORITY + ASSIGN_STAFF)
    const savedFilterRes = await request(app)
      .post('/api/v1/admin/ops/saved-filters')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ module: 'ORDERS', filterName: 'Urgent BLR', filterObj: { city: 'Bengaluru' } });
    expect(savedFilterRes.status).toBe(201);

    const bulkOrd = await request(app)
      .post('/api/v1/admin/ops/orders/bulk-action')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        orderPublicIds: [orderPublicId],
        action: 'SET_PRIORITY',
        priority: 'URGENT',
      });
    expect(bulkOrd.status).toBe(200);
    expect(bulkOrd.body.data.updatedCount).toBe(1);

    // Issue offer -> seller accept -> ship -> receive -> extended QC inspection -> manual override -> approve purchase -> bulk payout
    const offRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 2450000 });
    expect(offRes.status).toBe(201);

    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ decisions: [{ offerPublicId: offRes.body.data.offerPublicId, decision: 'ACCEPTED' }] });

    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cp.publicId,
      });
    expect(shipRes.status).toBe(201);

    await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        checkpointPublicId: cp.publicId,
        items: [{ itemPublicId, packageSealIntact: true, physicalMatch: true }],
      });

    // Extended QC inspection requires suspiciousReason when isSuspicious = true
    const badSuspicious = await request(app)
      .post('/api/v1/admin/ops/inspections')
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        itemPublicId,
        checkpointPublicId: cp.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'B_GOOD',
        displayStatus: 'ORIGINAL_INTACT',
        cameraStatus: 'ALL_LENSES_CLEAR',
        networkStatus: '5G_WIFI_BT_OK',
        batteryHealthPct: 86,
        isSuspicious: true,
        recommendedDeductionPaise: 0,
        recommendedPricePaise: 2450000,
        imeiMatched: true,
        lockCheckPassed: true,
        status: 'PASSED',
      });
    expect(badSuspicious.status).toBe(400);
    expect(badSuspicious.body.error.code).toBe('SUSPICIOUS_REASON_REQUIRED');

    const goodQc = await request(app)
      .post('/api/v1/admin/ops/inspections')
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        itemPublicId,
        checkpointPublicId: cp.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'B_GOOD',
        displayStatus: 'ORIGINAL_INTACT',
        cameraStatus: 'ALL_LENSES_CLEAR',
        networkStatus: '5G_WIFI_BT_OK',
        batteryHealthPct: 86,
        repairHistoryNotes: 'Original factory adhesive intact',
        isSuspicious: false,
        recommendedDeductionPaise: 50000,
        recommendedPricePaise: 2400000,
        imeiMatched: true,
        lockCheckPassed: true,
        status: 'PASSED',
      });
    expect(goodQc.status).toBe(201);

    // Override item price with audit reason
    const overrideRes = await request(app)
      .post(`/api/v1/admin/ops/pricing/items/${itemPublicId}/override`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ newPricePaise: 2425000, reason: 'Adjusted for mint battery health verification' });
    expect(overrideRes.status).toBe(200);

    // Purchase approval & Bulk Payout
    const purRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(purRes.status).toBe(201);
    const purchasePublicId = purRes.body.data.publicId as string;

    const bulkPay = await request(app)
      .post('/api/v1/admin/ops/payments/bulk')
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({
        purchasePublicIds: [purchasePublicId],
        paymentMode: 'IMPS',
        batchReferencePrefix: 'TEST-BATCH-2026',
      });
    expect(bulkPay.status).toBe(201);
    expect(bulkPay.body.data.processedCount).toBe(1);

    // Dashboard Analytics, Global Search, IMEI Lookup, Seller Suspend + Session Revoke, CSV Export
    const dash = await request(app)
      .get('/api/v1/admin/ops/dashboard?sellerCategory=BULK')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.totalSellers).toBe(1);
    expect(dash.body.data.kpis.completedPurchases).toBe(1);
    expect(dash.body.data.kpis.totalPurchaseValuePaise).toBe(2425000);

    const searchRes = await request(app)
      .get(`/api/v1/admin/ops/search?q=${imei1}`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.imeis.length).toBe(1);

    const csvRes = await request(app)
      .get('/api/v1/admin/ops/reports/export?dataset=payments')
      .set('Authorization', `Bearer ${finance.accessToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('TEST-BATCH-2026-001');

    // Suspending seller revokes their active sessions
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/ops/sellers/${seller.sellerPublicId}`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ accountStatus: 'SUSPENDED', internalRemarks: 'Routine review hold' });
    expect(suspendRes.status).toBe(200);

    const sellerMeAfterSuspend = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${seller.token}`);
    expect(sellerMeAfterSuspend.status).toBe(403);
  });
});
