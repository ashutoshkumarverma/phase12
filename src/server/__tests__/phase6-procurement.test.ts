import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { getConfig } from '../config/env.ts';
import { openDatabase, type AppDatabase } from '../db/database.ts';
import { runMigrations } from '../db/migrator.ts';
import { seedDatabase } from '../db/seed.ts';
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

const SAMPLE_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
  'hex'
);

describe('Phase 6: Complete Procurement Workflow, Admin Inspection & Financial Invariants', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase6-'));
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
        mobileNumber: '+919999900001',
        email: 'superadmin@recom.in',
        password: 'SuperAdminPassword123!',
        employeeCode: 'EMP-001',
        bootstrapSecret: 'test-bootstrap-secret-123',
      });
    expect(res.status).toBe(201);
    return res.body.data as { accessToken: string; user: { publicId: string } };
  }

  async function createStaffUser(
    superAdminToken: string,
    mobileNumber: string,
    email: string,
    employeeCode: string,
    roleCodes: string[]
  ) {
    const createRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobileNumber,
        email,
        password: 'StaffPassword123!',
        employeeCode,
        department: 'Procurement Ops',
        designation: roleCodes[0],
        roleCodes,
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

  async function registerVerifiedShopSeller(adminToken: string, mobileNumber: string) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        email: `${mobileNumber.replace(/\+/g, '')}@seller.in`,
        password: 'Password123!',
        fullName: 'Phase 6 Verified Seller',
        sellerCategory: 'SHOP',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(mobileNumber, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode, deviceId: 'dev-p6', deviceName: 'Pixel' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    const bizRes = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        panNumber: 'ABCDE1234F',
        business: {
          businessName: 'Mobile Traders Hub',
          businessType: 'PROPRIETORSHIP',
          shopLicenseNumber: 'KA-BLR-77889',
        },
      });
    expect(bizRes.status).toBe(200);

    const bankRes = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountHolderName: 'Phase 6 Verified Seller',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        bankName: 'HDFC Bank',
        accountType: 'CURRENT',
        isPrimary: true,
      });
    expect(bankRes.status).toBe(201);

    const kycRes = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: `DL-${mobileNumber}`,
        aadhaarLast4: '9876',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification for procurement payouts.',
        consentVersion: 'v1.0',
      });
    expect(kycRes.status).toBe(201);

    const approveKyc = await request(app)
      .post(`/api/v1/sellers/kyc/${kycRes.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED' });
    expect(approveKyc.status).toBe(200);

    const meRes = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);

    return {
      accessToken: token,
      sellerPublicId: meRes.body.data.publicId as string,
      bankAccountPublicId: bankRes.body.data.publicId as string,
    };
  }

  async function getCatalogAndCheckpoint() {
    const brands = await request(app).get('/api/v1/catalog/brands');
    const brand = brands.body.data[0];
    const models = await request(app).get(`/api/v1/catalog/brands/${brand.publicId}/models`);
    const model = models.body.data[0];
    const variants = await request(app).get(`/api/v1/catalog/models/${model.publicId}/variants`);
    const variant = variants.body.data[0];
    const checkpoints = await request(app).get('/api/v1/checkpoints');
    const checkpoint = checkpoints.body.data[0];
    return { brand, model, variant, checkpoint };
  }

  async function createDevice(
    sellerToken: string,
    catalog: { brand: { publicId: string }; model: { publicId: string }; variant: { publicId: string } },
    imeiPrefix14: string,
    expectedPricePaise = 5200000
  ) {
    const imei1 = computeLuhnImei(imeiPrefix14);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        brandPublicId: catalog.brand.publicId,
        modelPublicId: catalog.model.publicId,
        variantPublicId: catalog.variant.publicId,
        imei1,
        declaredConditionGrade: 'B_GOOD',
        expectedPricePaise,
        ownershipDeclaration: true,
        condition: {
          displayCondition: 'ORIGINAL',
          touchCondition: 'WORKING',
          batteryCondition: 'GOOD',
          batteryHealthPct: 90,
          bodyGrade: 'GOOD',
          powerOn: true,
          icloudFrpClear: true,
        },
      });
    expect(res.status).toBe(201);
    return { devicePublicId: res.body.data.publicId as string, imei1 };
  }

  async function uploadSampleFile(token: string, category: string) {
    const res = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('category', category)
      .attach('file', SAMPLE_PNG_BUFFER, 'evidence.png');
    expect(res.status).toBe(201);
    return res.body.data as { publicId: string };
  }

  it('1. Exposes 23-state lifecycle configuration, records role-based staff assignments with history, and runs full procurement end-to-end with clarification, QC inspection, rule pricing, final offer, purchase, payment, signed legal doc, and closure', async () => {
    const admin = await bootstrapSuperAdmin();
    const kycOfficer = await createStaffUser(admin.accessToken, '+919999900010', 'kyc@recom.in', 'EMP-KYC', ['KYC_OFFICER']);
    const inspector = await createStaffUser(admin.accessToken, '+919999900011', 'inspector@recom.in', 'EMP-INSP', ['INSPECTOR']);
    const purchaseExec = await createStaffUser(admin.accessToken, '+919999900012', 'buyer@recom.in', 'EMP-BUY', ['PROCUREMENT_MANAGER']);
    const accountsOfficer = await createStaffUser(admin.accessToken, '+919999900013', 'accounts@recom.in', 'EMP-FIN', ['FINANCE_OFFICER']);

    const publicSettings = await request(app).get('/api/v1/settings/public');
    expect(publicSettings.status).toBe(200);
    const states = publicSettings.body.data['orders.lifecycle_states'] as string[];
    expect(states).toEqual(
      expect.arrayContaining([
        'DRAFT', 'SUBMITTED', 'KYC_PENDING', 'UNDER_INITIAL_REVIEW', 'ADDITIONAL_INFO_REQUIRED',
        'INITIAL_OFFER_GENERATED', 'AWAITING_SELLER_ACCEPTANCE', 'SELLER_ACCEPTED', 'SELLER_REJECTED',
        'DISPATCH_AUTHORIZED', 'IN_TRANSIT', 'RECEIVED', 'UNDER_INSPECTION',
        'FINAL_OFFER_GENERATED', 'AWAITING_FINAL_SELLER_APPROVAL',
        'PURCHASE_APPROVED', 'PURCHASE_COMPLETED', 'PAYMENT_PENDING', 'PAID',
        'CLOSED', 'CANCELLED', 'REJECTED', 'DISPUTED',
      ])
    );

    const seller = await registerVerifiedShopSeller(admin.accessToken, '+919810000001');
    const catalog = await getCatalogAndCheckpoint();
    const dev = await createDevice(seller.accessToken, catalog, '35693803660001', 5500000);

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [dev.devicePublicId],
        fulfillmentMode: 'CHECKPOINT_DROP',
        assignedCheckpointPublicId: catalog.checkpoint.publicId,
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId as string;
    const itemPublicId = orderRes.body.data.items[0].itemPublicId as string;

    // Assign all 4 procurement roles & verify assignment history
    const roles: Array<{ role: string; staffId: string }> = [
      { role: 'VERIFICATION_STAFF', staffId: kycOfficer.adminPublicId },
      { role: 'INSPECTION_STAFF', staffId: inspector.adminPublicId },
      { role: 'PURCHASE_EXECUTIVE', staffId: purchaseExec.adminPublicId },
      { role: 'ACCOUNTS_STAFF', staffId: accountsOfficer.adminPublicId },
    ];
    for (const r of roles) {
      const asn = await request(app)
        .patch(`/api/v1/admin/ops/orders/${orderPublicId}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ assignedStaffPublicId: r.staffId, assignmentRole: r.role, reason: `Assign ${r.role}` });
      expect(asn.status).toBe(200);
    }

    // Move order through UNDER_INITIAL_REVIEW -> INITIAL offer
    const reviewTr = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/transition`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ toStatus: 'UNDER_INITIAL_REVIEW', reason: 'Queued for initial review' });
    expect(reviewTr.status).toBe(200);

    const initOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({
        offerStage: 'INITIAL',
        offeredAmountPaise: 5100000,
        reason: 'Preliminary desktop valuation based on declared B_GOOD condition',
      });
    expect(initOffer.status).toBe(201);
    const initOfferId = initOffer.body.data.offerPublicId as string;

    // Seller requests clarification on initial offer
    const clarifyRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/${initOfferId}/clarify`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ message: 'Device has 90% battery health and original box; can you confirm deduction?' });
    expect(clarifyRes.status).toBe(200);

    const detailAfterClr = await request(app)
      .get(`/api/v1/admin/ops/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`);
    expect(detailAfterClr.status).toBe(200);
    expect(detailAfterClr.body.data.clarifications).toHaveLength(1);
    const clrId = detailAfterClr.body.data.clarifications[0].publicId as string;

    // Purchase Executive responds to clarification with revised initial amount
    const respondClr = await request(app)
      .post(`/api/v1/orders/clarifications/${clrId}/respond`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({
        responseText: 'Reviewed box & battery health; bumping preliminary offer to INR 52,000.',
        revisedOfferAmountPaise: 5200000,
      });
    expect(respondClr.status).toBe(200);
    const bumpedOfferId = respondClr.body.data.revisedOffer.offerPublicId as string;

    // Seller accepts preliminary offer
    const sellerAccInit = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions: [{ offerPublicId: bumpedOfferId, decision: 'ACCEPTED' }] });
    expect(sellerAccInit.status).toBe(200);

    // Admin authorizes dispatch
    const authDispatch = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/authorize-dispatch`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ checkpointPublicId: catalog.checkpoint.publicId, notes: 'Cleared for drop-off' });
    expect(authDispatch.status).toBe(200);
    expect(authDispatch.body.data.status).toBe('DISPATCH_AUTHORIZED');

    // Seller creates shipment & Inspector receives it
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        orderPublicId,
        itemPublicIds: [itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: catalog.checkpoint.publicId,
      });
    expect(shipRes.status).toBe(201);

    const recvRes = await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        checkpointPublicId: catalog.checkpoint.publicId,
        items: [{ itemPublicId, packageSealIntact: true, physicalMatch: true }],
      });
    expect(recvRes.status).toBe(201);

    // Inspector uploads QC photo & records full physical inspection
    const qcPhoto = await uploadSampleFile(inspector.accessToken, 'DEVICE_PHOTO');
    const qcRes = await request(app)
      .post('/api/v1/admin/ops/inspections')
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        itemPublicId,
        checkpointPublicId: catalog.checkpoint.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'C_FAIR',
        displayStatus: 'SCRATCHED',
        cameraStatus: 'WORKING',
        networkStatus: 'WORKING',
        batteryHealthPct: 82,
        verifiedImei1: dev.imei1,
        componentResults: {
          frontCamera: 'PASS',
          rearCamera: 'PASS',
          speaker: 'PASS',
          microphone: 'PASS',
          chargingPort: 'PASS',
          network: 'PASS',
          wifi: 'PASS',
          bluetooth: 'PASS',
          buttons: 'PASS',
          fingerprint: 'PASS',
          faceId: 'PASS',
          waterDamage: 'CLEAR',
        },
        recommendedDeductionPaise: 150000,
        recommendedPricePaise: 3790000,
        imeiMatched: true,
        lockCheckPassed: true,
        status: 'REVISED_OFFER_NEEDED',
        notes: 'Battery at 82% and minor bezel wear',
        inspectionPhotoFileIds: [qcPhoto.publicId],
      });
    expect(qcRes.status).toBe(201);

    // Fetch rule-based final offer calculation
    const calcRes = await request(app)
      .get(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/final-offer-calculation`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`);
    expect(calcRes.status).toBe(200);
    expect(calcRes.body.data.deductions.length).toBeGreaterThanOrEqual(2);
    const recommendedFinal = calcRes.body.data.recommendedFinalOfferPaise as number;

    // Purchase Executive issues POST_INSPECTION final offer with mandatory reason
    const finalOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({
        offerStage: 'POST_INSPECTION',
        offeredAmountPaise: recommendedFinal,
        reason: 'Adjusted after physical QC for 82% battery health and C_FAIR frame wear',
      });
    expect(finalOffer.status).toBe(201);
    const finalOfferId = finalOffer.body.data.offerPublicId as string;

    // Purchase blocked UNTIL seller explicitly accepts final offer!
    const blockedBeforeFinalAccept = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(blockedBeforeFinalAccept.status).toBe(400);

    // Seller explicitly approves revised final offer
    const sellerFinalAccept = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions: [{ offerPublicId: finalOfferId, decision: 'ACCEPTED' }] });
    expect(sellerFinalAccept.status).toBe(200);

    // Purchase approved
    const purRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(purRes.status).toBe(201);
    const purchasePublicId = purRes.body.data.publicId as string;
    expect(purRes.body.data.totalAmountPaise).toBe(recommendedFinal);

    // Accounts officer pays approved purchase
    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${accountsOfficer.accessToken}`)
      .send({
        purchasePublicId,
        bankAccountPublicId: seller.bankAccountPublicId,
        paymentMode: 'IMPS',
        amountPaise: recommendedFinal,
        utrNumber: 'UTR-P6-0001',
        markCompleted: true,
      });
    expect(payRes.status).toBe(201);

    // Cannot close order without signed legal documentation!
    const closeNoDoc = await request(app)
      .post(`/api/v1/purchases/orders/${orderPublicId}/complete`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ targetStatus: 'CLOSED', notes: 'Closing order' });
    expect(closeNoDoc.status).toBe(400);
    expect(closeNoDoc.body.error.code).toBe('SIGNED_DOCUMENTATION_REQUIRED');

    // Generate & sign purchase receipt document
    const docRes = await request(app)
      .post('/api/v1/documents/generate')
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({
        templateCode: 'PURCHASE_RECEIPT_V1',
        sellerPublicId: seller.sellerPublicId,
        orderPublicId,
        purchasePublicId,
        fields: {
          purchaseNumber: purRes.body.data.purchaseNumber,
          totalItems: '1',
          totalAmountInr: (recommendedFinal / 100).toFixed(2),
          approvedAt: new Date().toISOString(),
        },
      });
    expect(docRes.status).toBe(201);

    const signDoc = await request(app)
      .post(`/api/v1/documents/${docRes.body.data.publicId}/sign`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        signatureMethod: 'OTP_E_SIGN',
        signatureReference: 'ESIGN-P6-1001',
        consentText: 'I agree to the final inspected purchase amount and transfer ownership.',
      });
    expect(signDoc.status).toBe(200);

    // Now order closure succeeds!
    const closeOk = await request(app)
      .post(`/api/v1/purchases/orders/${orderPublicId}/complete`)
      .set('Authorization', `Bearer ${purchaseExec.accessToken}`)
      .send({ targetStatus: 'CLOSED', notes: 'All payouts and legal documents signed' });
    expect(closeOk.status).toBe(200);
    expect(closeOk.body.data.status).toBe('CLOSED');

    // Verify full seller + admin order payloads expose assignment history, QC photos, pricing breakdown & timeline
    const sellerDetail = await request(app)
      .get(`/api/v1/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(sellerDetail.status).toBe(200);
    expect(sellerDetail.body.data.inspections[0].verifiedImei1).toBe(dev.imei1);
    expect(sellerDetail.body.data.inspections[0].photos).toHaveLength(1);
    expect(sellerDetail.body.data.inspections[0].componentResults.frontCamera).toBe('PASS');
    expect(sellerDetail.body.data.offers[0].pricingBreakdown.deductions.length).toBeGreaterThanOrEqual(1);
    expect(sellerDetail.body.data.items[0].paidAmountPaise).toBe(recommendedFinal);

    const adminDetail = await request(app)
      .get(`/api/v1/admin/ops/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDetail.body.data.assignmentHistory).toHaveLength(4);
  });

  it('2. Supports 10-device partial acceptance & multi-batch partial purchase: 8 purchased, 1 rejected with return tracking & IMEI lock release, 1 investigated then purchased in batch #2', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerVerifiedShopSeller(admin.accessToken, '+919810000002');
    const catalog = await getCatalogAndCheckpoint();

    const devices: Array<{ devicePublicId: string; imei1: string }> = [];
    for (let i = 1; i <= 10; i++) {
      const prefix = `356938036700${String(i).padStart(2, '0')}`;
      devices.push(await createDevice(seller.accessToken, catalog, prefix));
    }

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: devices.map((d) => d.devicePublicId),
        submissionType: 'BULK',
        fulfillmentMode: 'CHECKPOINT_DROP',
        assignedCheckpointPublicId: catalog.checkpoint.publicId,
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId as string;
    const items = orderRes.body.data.items as Array<{ itemPublicId: string; initialQuotePaise: number }>;
    expect(items).toHaveLength(10);

    // Issue offers and seller accepts all 10 initial offers
    const decisions: Array<{ offerPublicId: string; decision: string }> = [];
    for (const it of items) {
      const off = await request(app)
        .post(`/api/v1/orders/${orderPublicId}/items/${it.itemPublicId}/offers`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ offerStage: 'INITIAL', offeredAmountPaise: 5100000 });
      expect(off.status).toBe(201);
      decisions.push({ offerPublicId: off.body.data.offerPublicId, decision: 'ACCEPTED' });
    }
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions });

    // Ship and receive all 10 items
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        orderPublicId,
        itemPublicIds: items.map((i) => i.itemPublicId),
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: catalog.checkpoint.publicId,
      });
    expect(shipRes.status).toBe(201);

    const recvRes = await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: catalog.checkpoint.publicId,
        items: items.map((i) => ({ itemPublicId: i.itemPublicId, packageSealIntact: true, physicalMatch: true })),
      });
    expect(recvRes.status).toBe(201);

    // Inspect items 0..7 as PASSED; inspect item 8 & 9 too
    for (let idx = 0; idx < 10; idx++) {
      const isRejectedCandidate = idx === 8;
      const insRes = await request(app)
        .post('/api/v1/inspections')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          itemPublicId: items[idx].itemPublicId,
          checkpointPublicId: catalog.checkpoint.publicId,
          inspectionStage: 'FINAL_QC',
          physicalGrade: isRejectedCandidate ? 'FAILED' : 'B_GOOD',
          functionalChecklist: { display: !isRejectedCandidate, powerOn: !isRejectedCandidate },
          imeiMatched: true,
          lockCheckPassed: !isRejectedCandidate,
          recommendedPricePaise: isRejectedCandidate ? 0 : 5100000,
          status: isRejectedCandidate ? 'FAILED' : 'PASSED',
        });
      expect(insRes.status).toBe(201);
    }

    // Reject item 8 with evidence & courier return tracking
    const rejEvidence = await uploadSampleFile(admin.accessToken, 'DEVICE_PHOTO');
    const rejectRes = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/items/${items[8].itemPublicId}/reject`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        reason: 'Active iCloud Activation Lock could not be cleared',
        evidenceFileIds: [rejEvidence.publicId],
        returnRequired: true,
        returnCourierName: 'BlueDart',
        returnAwbNumber: 'BD-RET-1008',
      });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.itemStatus).toBe('RETURN_REQUIRED');
    const rejectionId = rejectRes.body.data.publicId as string;

    // Verify rejected item IMEI lock was released!
    const imeiCheckReleased = await request(app)
      .post('/api/v1/devices/check-imei')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ imei1: devices[8].imei1 });
    expect(imeiCheckReleased.status).toBe(200);
    expect(imeiCheckReleased.body.data.duplicateDetected).toBe(false);

    // Hold item 9 under investigation
    const invRes = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/items/${items[9].itemPublicId}/investigate`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'Verifying invoice ownership stamp with distributor' });
    expect(invRes.status).toBe(200);
    expect(invRes.body.data.itemStatus).toBe('UNDER_INVESTIGATION');

    // Batch #1 Purchase of the 8 approved items without cancelling order
    const pur1 = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId });
    expect(pur1.status).toBe(201);
    expect(pur1.body.data.totalItems).toBe(8);
    expect(pur1.body.data.totalAmountPaise).toBe(8 * 5100000);

    // Pay batch #1
    const pay1 = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        purchasePublicId: pur1.body.data.publicId,
        bankAccountPublicId: seller.bankAccountPublicId,
        paymentMode: 'NEFT',
        amountPaise: 8 * 5100000,
        utrNumber: 'UTR-BATCH-1',
        markCompleted: true,
      });
    expect(pay1.status).toBe(201);

    // Complete return delivery for item 8
    const retDelivered = await request(app)
      .patch(`/api/v1/admin/ops/rejections/${rejectionId}/return-tracking`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        returnStatus: 'RETURN_DELIVERED',
        returnCourierName: 'BlueDart',
        returnAwbNumber: 'BD-RET-1008',
        closureStatus: 'CLOSED',
      });
    expect(retDelivered.status).toBe(200);
    expect(retDelivered.body.data.closureStatus).toBe('CLOSED');

    // Resolve investigation for item 9 -> approve for purchase -> Batch #2 Purchase!
    const resolveInv = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/items/${items[9].itemPublicId}/resolve-investigation`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ outcome: 'APPROVE_FOR_PURCHASE_READY', notes: 'Distributor confirmed invoice authenticity' });
    expect(resolveInv.status).toBe(200);
    expect(resolveInv.body.data.itemStatus).toBe('INSPECTION_PASSED');

    const pur2 = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [items[9].itemPublicId] });
    expect(pur2.status).toBe(201);
    expect(pur2.body.data.totalItems).toBe(1);
    expect(pur2.body.data.totalAmountPaise).toBe(5100000);

    const detail = await request(app)
      .get(`/api/v1/admin/ops/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(detail.body.data.purchases).toHaveLength(2);
    expect(detail.body.data.order.finalApprovedTotalPaise).toBe(9 * 5100000);
    expect(detail.body.data.deviceRejections[0].returnStatus).toBe('RETURN_DELIVERED');
  });

  it('3. Blocks purchase on unaccepted revised offer, rejected final offer, missing inspection, duplicate purchase, payment overflow, unauthorized price revision, and missing revision reason', async () => {
    const admin = await bootstrapSuperAdmin();
    const inspector = await createStaffUser(admin.accessToken, '+919999900021', 'insp2@recom.in', 'EMP-INSP2', ['INSPECTOR']);
    const seller = await registerVerifiedShopSeller(admin.accessToken, '+919810000003');
    const catalog = await getCatalogAndCheckpoint();
    const dev = await createDevice(seller.accessToken, catalog, '35693803680001');

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [dev.devicePublicId],
        fulfillmentMode: 'CHECKPOINT_DROP',
        assignedCheckpointPublicId: catalog.checkpoint.publicId,
      });
    const orderPublicId = orderRes.body.data.publicId as string;
    const itemPublicId = orderRes.body.data.items[0].itemPublicId as string;

    // Unauthorized role (INSPECTOR) cannot issue offers or override prices (403)
    const unauthOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 4900000, reason: 'Inspector unauthorized try' });
    expect(unauthOffer.status).toBe(403);

    const initOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 4900000 });
    expect(initOffer.status).toBe(201);

    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions: [{ offerPublicId: initOffer.body.data.offerPublicId, decision: 'ACCEPTED' }] });

    // Cannot purchase before shipment/receiving/inspection
    const noInspPurchase = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(noInspPurchase.status).toBe(400);
    expect(noInspPurchase.body.error.code).toBe('WORKFLOW_PRECONDITION_FAILED');

    // Ship & receive
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        orderPublicId,
        itemPublicIds: [itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: catalog.checkpoint.publicId,
      });
    await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        checkpointPublicId: catalog.checkpoint.publicId,
        items: [{ itemPublicId, packageSealIntact: true, physicalMatch: true }],
      });

    // Revised offer WITHOUT mandatory reason fails (400 REVISION_REASON_REQUIRED)
    const missingReasonOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ offerStage: 'POST_INSPECTION', offeredAmountPaise: 4200000, reason: '' });
    expect(missingReasonOffer.status).toBe(400);
    expect(missingReasonOffer.body.error.code).toBe('REVISION_REASON_REQUIRED');

    // Record QC with REVISED_OFFER_NEEDED
    await request(app)
      .post('/api/v1/inspections')
      .set('Authorization', `Bearer ${inspector.accessToken}`)
      .send({
        itemPublicId,
        checkpointPublicId: catalog.checkpoint.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'C_FAIR',
        functionalChecklist: { display: true },
        imeiMatched: true,
        lockCheckPassed: true,
        recommendedPricePaise: 4200000,
        status: 'REVISED_OFFER_NEEDED',
      });

    const finalOffer = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        offerStage: 'POST_INSPECTION',
        offeredAmountPaise: 4200000,
        reason: 'Frame dent found at physical QC checkpoint',
      });
    expect(finalOffer.status).toBe(201);

    // Seller REJECTS revised final offer -> purchase MUST remain blocked
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions: [{ offerPublicId: finalOffer.body.data.offerPublicId, decision: 'REJECTED' }] });

    const rejectedPurchase = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(rejectedPurchase.status).toBe(400);

    // Admin issues round 3 offer & seller explicitly ACCEPTS
    const round3 = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        offerStage: 'REVISED',
        offeredAmountPaise: 4550000,
        reason: 'Matched midway after secondary review',
      });
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ decisions: [{ offerPublicId: round3.body.data.offerPublicId, decision: 'ACCEPTED' }] });

    const pur1 = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(pur1.status).toBe(201);

    // Duplicate purchase for same item/device MUST be blocked (409 DUPLICATE_PURCHASE)
    const dupPur = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] });
    expect(dupPur.status).toBe(409);
    expect(dupPur.body.error.code).toBe('DUPLICATE_PURCHASE');

    // Payment exceeding purchase value MUST be blocked (400 PAYMENT_EXCEEDS_PURCHASE_VALUE)
    const overPay = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        purchasePublicId: pur1.body.data.publicId,
        bankAccountPublicId: seller.bankAccountPublicId,
        paymentMode: 'IMPS',
        amountPaise: 5000000,
        markCompleted: true,
      });
    expect(overPay.status).toBe(400);
    expect(overPay.body.error.code).toBe('PAYMENT_EXCEEDS_PURCHASE_VALUE');
  });

  it('4. Handles seller order cancellation with IMEI release, disputes linked to support tickets, and optimistic concurrency conflict detection (409)', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerVerifiedShopSeller(admin.accessToken, '+919810000004');
    const catalog = await getCatalogAndCheckpoint();

    // Order A: cancellation & IMEI release
    const devA = await createDevice(seller.accessToken, catalog, '35693803690001');
    const orderARes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ devicePublicIds: [devA.devicePublicId], fulfillmentMode: 'SELF_SHIP' });
    const orderAId = orderARes.body.data.publicId as string;

    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderAId}/cancel`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ reason: 'Decided to keep handset for family member' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');

    const checkImeiAfterCancel = await request(app)
      .post('/api/v1/devices/check-imei')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ imei1: devA.imei1 });
    expect(checkImeiAfterCancel.body.data.duplicateDetected).toBe(false);

    // Order B: Optimistic concurrency + Dispute + Resolution
    const devB = await createDevice(seller.accessToken, catalog, '35693803690002');
    const orderBRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ devicePublicIds: [devB.devicePublicId], fulfillmentMode: 'SELF_SHIP' });
    const orderBId = orderBRes.body.data.publicId as string;
    const itemBId = orderBRes.body.data.items[0].itemPublicId as string;

    const initialAdminView = await request(app)
      .get(`/api/v1/admin/ops/orders/${orderBId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    const v1 = initialAdminView.body.data.order.version as number;

    // Concurrent admin update succeeds and bumps version
    const update1 = await request(app)
      .patch(`/api/v1/admin/ops/orders/${orderBId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ priority: 'HIGH', expectedVersion: v1 });
    expect(update1.status).toBe(200);

    // Second concurrent admin update with stale version fails with 409 CONCURRENT_MODIFICATION
    const staleUpdate = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderBId}/transition`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ toStatus: 'UNDER_INITIAL_REVIEW', reason: 'Stale write check', expectedVersion: v1 });
    expect(staleUpdate.status).toBe(409);
    expect(staleUpdate.body.error.code).toBe('CONCURRENT_MODIFICATION');

    // Seller raises dispute -> creates dispute + support ticket & moves order to DISPUTED
    const disputeRes = await request(app)
      .post(`/api/v1/orders/${orderBId}/disputes`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        itemPublicId: itemBId,
        disputeType: 'INSPECTION_DISPUTE',
        reason: 'Battery health report differs from my device settings screenshot',
      });
    expect(disputeRes.status).toBe(201);
    expect(disputeRes.body.data.ticketNumber).toBeTruthy();

    const disputesList = await request(app)
      .get('/api/v1/admin/ops/disputes?status=OPEN')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(disputesList.status).toBe(200);
    expect(disputesList.body.data.some((d: { publicId: string }) => d.publicId === disputeRes.body.data.disputePublicId)).toBe(true);

    // Admin resolves dispute
    const resolveDispute = await request(app)
      .post(`/api/v1/admin/ops/disputes/${disputeRes.body.data.disputePublicId}/resolve`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        status: 'RESOLVED',
        resolutionNotes: 'Re-verified battery diagnostics via 3uTools and updated QC note',
      });
    expect(resolveDispute.status).toBe(200);
    expect(resolveDispute.body.data.status).toBe('RESOLVED');
  });
});
