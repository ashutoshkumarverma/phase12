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

describe('Phase 1 Backend Foundation & Procurement API', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-storage-'));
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

  async function registerAndVerifySeller(
    mobileNumber: string,
    sellerCategory: 'INDIVIDUAL' | 'SHOP' | 'BULK',
    password = 'Password123!'
  ) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        email: `${mobileNumber.replace(/\+/g, '')}@example.com`,
        password,
        fullName: 'Test Seller',
        sellerCategory,
      });
    expect(reg.status).toBe(201);
    const otpCode = otpService.getTestOtp(mobileNumber, 'REGISTRATION');
    expect(otpCode).toBeDefined();

    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode, deviceId: 'flutter-test-1', deviceName: 'Pixel 8' });
    expect(verify.status).toBe(200);
    return verify.body.data as {
      accessToken: string;
      refreshToken: string;
      user: { publicId: string };
    };
  }

  async function bootstrapAdmin() {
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
    return res.body.data as { accessToken: string; refreshToken: string };
  }

  it('1. Enforces authentication, OTP verification, refresh token rotation & reuse detection, and account lockout', async () => {
    const seller = await registerAndVerifySeller('+919876543210', 'INDIVIDUAL');

    // Refresh token rotation
    const refresh1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: seller.refreshToken });
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.data.refreshToken).not.toBe(seller.refreshToken);

    // Reusing old refresh token revokes the whole family
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: seller.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1.body.data.refreshToken });
    expect(afterReuse.status).toBe(401);

    // Lockout after 5 failed password attempts
    for (let i = 0; i < 4; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/login')
        .send({ mobileNumber: '+919876543210', password: 'WrongPassword!' });
      expect(bad.status).toBe(401);
    }
    const fifth = await request(app)
      .post('/api/v1/auth/login')
      .send({ mobileNumber: '+919876543210', password: 'WrongPassword!' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('2. Rejects unauthorized requests and enforces seller/admin role & RBAC permission boundaries', async () => {
    const unauth = await request(app).get('/api/v1/sellers/me');
    expect(unauth.status).toBe(401);
    expect(unauth.body.success).toBe(false);

    const seller = await registerAndVerifySeller('+919876543211', 'INDIVIDUAL');
    const sellerAdminTry = await request(app)
      .get('/api/v1/admin/roles')
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(sellerAdminTry.status).toBe(403);
    expect(sellerAdminTry.body.error.code).toBe('FORBIDDEN');

    // Super admin creates a limited SUPPORT_AGENT staff user
    const superAdmin = await bootstrapAdmin();
    const staffRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({
        mobileNumber: '+919999900002',
        email: 'support@recom.in',
        password: 'SupportPassword123!',
        employeeCode: 'EMP-002',
        department: 'Support',
        designation: 'Support Executive',
        roleCodes: ['SUPPORT_AGENT'],
      });
    expect(staffRes.status).toBe(201);

    const supportLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ mobileNumber: '+919999900002', password: 'SupportPassword123!' });
    expect(supportLogin.status).toBe(200);

    // Support agent has support:read, NOT purchases:approve
    const forbiddenApprove = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${supportLogin.body.data.accessToken}`)
      .send({ orderPublicId: 'ord_nonexistent' });
    expect(forbiddenApprove.status).toBe(403);
    expect(forbiddenApprove.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('3. Prevents duplicate active IMEIs and validates Luhn checksums', async () => {
    const seller = await registerAndVerifySeller('+919876543212', 'SHOP');
    const brands = await request(app).get('/api/v1/catalog/brands');
    const apple = brands.body.data.find((b: { slug: string }) => b.slug === 'apple');
    const models = await request(app).get(`/api/v1/catalog/brands/${apple.publicId}/models`);
    const variants = await request(app).get(`/api/v1/catalog/models/${models.body.data[0].publicId}/variants`);
    const variant = variants.body.data[0];

    const imei1 = computeLuhnImei('35693803564380');
    const imei2 = computeLuhnImei('35693803564381');

    // Invalid IMEI checksum rejected
    const badImei = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: apple.publicId,
        modelPublicId: models.body.data[0].publicId,
        variantPublicId: variant.publicId,
        imei1: '123456789012345',
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: {
          screenCondition: 'MINOR_SCRATCHES',
          bodyCondition: 'FLAWLESS',
          powerOn: true,
          icloudFrpClear: true,
        },
      });
    expect(badImei.status).toBe(400);
    expect(badImei.body.error.code).toBe('INVALID_IMEI_1');

    // Valid registration
    const first = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: apple.publicId,
        modelPublicId: models.body.data[0].publicId,
        variantPublicId: variant.publicId,
        imei1,
        imei2,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: {
          screenCondition: 'MINOR_SCRATCHES',
          bodyCondition: 'FLAWLESS',
          powerOn: true,
          icloudFrpClear: true,
        },
      });
    expect(first.status).toBe(201);

    // Duplicate IMEI (even matching imei2) rejected with 409
    const dup = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: apple.publicId,
        modelPublicId: models.body.data[0].publicId,
        variantPublicId: variant.publicId,
        imei1: imei2,
        declaredConditionGrade: 'A_MINT',
        ownershipDeclaration: true,
        condition: {
          screenCondition: 'FLAWLESS',
          bodyCondition: 'FLAWLESS',
          powerOn: true,
          icloudFrpClear: true,
        },
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_IMEI');
  });

  it('4. Validates private file uploads via magic bytes and enforces signed download links', async () => {
    const seller = await registerAndVerifySeller('+919876543213', 'INDIVIDUAL');

    // Reject spoofed file with .jpg filename but plain text content
    const spoofed = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', Buffer.from('NOT_A_REAL_JPEG_PAYLOAD'), 'spoofed.jpg');
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Valid 1x1 PNG buffer
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const uploaded = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', validPng, 'front.png');
    expect(uploaded.status).toBe(201);
    const { publicId, signedDownload } = uploaded.body.data;

    // Tampered signature fails
    const badDownload = await request(app).get(`/api/v1/files/${publicId}/download?expires=9999999999&sig=bad`);
    expect(badDownload.status).toBe(403);

    // Valid signed URL succeeds
    const goodDownload = await request(app).get(signedDownload.url);
    expect(goodDownload.status).toBe(200);
    expect(goodDownload.headers['content-type']).toBe('image/png');
  });

  it('5. Enforces transactional integrity, category restrictions, pagination, and full procurement workflow', async () => {
    const admin = await bootstrapAdmin();
    const seller = await registerAndVerifySeller('+919876543214', 'SHOP');

    // Category-specific validation: SHOP requires shopLicenseNumber or gstin
    const invalidBiz = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        business: {
          businessName: 'City Mobiles',
          businessType: 'PROPRIETORSHIP',
        },
      });
    expect(invalidBiz.status).toBe(400);
    expect(invalidBiz.body.error.code).toBe('SHOP_DOC_REQUIRED');

    const validBiz = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        panNumber: 'ABCDE1234F',
        business: {
          businessName: 'City Mobiles',
          businessType: 'PROPRIETORSHIP',
          shopLicenseNumber: 'KA-BLR-99881',
        },
      });
    expect(validBiz.status).toBe(200);
    expect(validBiz.body.data.panMasked).toBe('AB******4F');

    // Add bank account & verify masking
    const bankRes = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        accountHolderName: 'Test Seller',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        bankName: 'HDFC Bank',
        accountType: 'CURRENT',
        isPrimary: true,
      });
    expect(bankRes.status).toBe(201);
    expect(bankRes.body.data.accountNumberMasked).toBe('********9012');

    // Submit KYC & admin approve
    const kycRes = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-REF-2026-0001',
        aadhaarLast4: '4321',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification via DigiLocker for seller onboarding.',
        consentVersion: 'v1.0',
      });
    expect(kycRes.status).toBe(201);

    const kycApprove = await request(app)
      .post(`/api/v1/sellers/kyc/${kycRes.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ decision: 'VERIFIED' });
    expect(kycApprove.status).toBe(200);

    // Register 2 devices
    const brands = await request(app).get('/api/v1/catalog/brands');
    const apple = brands.body.data.find((b: { slug: string }) => b.slug === 'apple');
    const models = await request(app).get(`/api/v1/catalog/brands/${apple.publicId}/models`);
    const variants = await request(app).get(`/api/v1/catalog/models/${models.body.data[0].publicId}/variants`);
    const variant = variants.body.data[0];

    const dev1 = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: apple.publicId,
        modelPublicId: models.body.data[0].publicId,
        variantPublicId: variant.publicId,
        imei1: computeLuhnImei('35111111111111'),
        declaredConditionGrade: 'A_MINT',
        ownershipDeclaration: true,
        condition: { screenCondition: 'FLAWLESS', bodyCondition: 'FLAWLESS', powerOn: true, icloudFrpClear: true },
      });
    const dev2 = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: apple.publicId,
        modelPublicId: models.body.data[0].publicId,
        variantPublicId: variant.publicId,
        imei1: computeLuhnImei('35222222222222'),
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { screenCondition: 'MINOR_SCRATCHES', bodyCondition: 'FLAWLESS', powerOn: true, icloudFrpClear: true },
      });
    expect(dev1.status).toBe(201);
    expect(dev2.status).toBe(201);

    // Transaction rollback check: invalid second device rolls back entire order creation
    const badOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [dev1.body.data.publicId, 'dev_nonexistent'],
        fulfillmentMode: 'CHECKPOINT_DROP',
      });
    expect(badOrder.status).toBe(404);
    const dev1Check = db
      .prepare('SELECT status FROM devices WHERE public_id = ?')
      .get(dev1.body.data.publicId) as { status: string };
    expect(dev1Check.status).toBe('DRAFT'); // Rolled back cleanly!

    // Valid multi-device order
    const checkpointsRes = await request(app).get('/api/v1/checkpoints?pincode=560034');
    const cp = checkpointsRes.body.data[0];

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [dev1.body.data.publicId, dev2.body.data.publicId],
        fulfillmentMode: 'CHECKPOINT_DROP',
        assignedCheckpointPublicId: cp.publicId,
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId;
    const [item1, item2] = orderRes.body.data.items;

    // Issue offers for both items
    const off1 = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${item1.itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 6200000 });
    const off2 = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${item2.itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 5100000 });
    expect(off1.status).toBe(201);
    expect(off2.status).toBe(201);

    // Partial acceptance: accept item1, reject item2
    const respond = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        decisions: [
          { offerPublicId: off1.body.data.offerPublicId, decision: 'ACCEPTED' },
          { offerPublicId: off2.body.data.offerPublicId, decision: 'REJECTED' },
        ],
      });
    expect(respond.status).toBe(200);
    expect(respond.body.data.orderStatus).toBe('PARTIALLY_ACCEPTED');

    // Purchase approval MUST fail before receiving & inspection
    const prematurePurchase = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [item1.itemPublicId] });
    expect(prematurePurchase.status).toBe(400);
    expect(prematurePurchase.body.error.code).toBe('WORKFLOW_PRECONDITION_FAILED');

    // Create shipment for accepted item1
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        orderPublicId,
        itemPublicIds: [item1.itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cp.publicId,
      });
    expect(shipRes.status).toBe(201);

    // Receive at checkpoint
    const recvRes = await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: cp.publicId,
        items: [{ itemPublicId: item1.itemPublicId, packageSealIntact: true, physicalMatch: true }],
      });
    expect(recvRes.status).toBe(201);

    // Inspect item1
    const inspRes = await request(app)
      .post('/api/v1/inspections')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        itemPublicId: item1.itemPublicId,
        checkpointPublicId: cp.publicId,
        inspectionStage: 'CHECKPOINT_PHYSICAL',
        physicalGrade: 'A_MINT',
        functionalChecklist: { display: true, touch: true, camera: true, speaker: true },
        imeiMatched: true,
        lockCheckPassed: true,
        recommendedPricePaise: 6200000,
        status: 'PASSED',
      });
    expect(inspRes.status).toBe(201);

    // Now purchase approval succeeds transactionally
    const purRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [item1.itemPublicId] });
    expect(purRes.status).toBe(201);
    const purchasePublicId = purRes.body.data.publicId;

    // Record payment & purchase register
    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        purchasePublicId,
        bankAccountPublicId: bankRes.body.data.publicId,
        paymentMode: 'IMPS',
        amountPaise: 6200000,
        utrNumber: 'UTR9988776655',
        markCompleted: true,
      });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.status).toBe('COMPLETED');

    // Generate & sign purchase receipt document
    const sellerMe = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${seller.accessToken}`);

    const docRes = await request(app)
      .post('/api/v1/documents/generate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        templateCode: 'PURCHASE_RECEIPT_V1',
        sellerPublicId: sellerMe.body.data.publicId,
        orderPublicId,
        purchasePublicId,
        fields: {
          purchaseNumber: purRes.body.data.purchaseNumber,
          totalItems: '1',
          totalAmountInr: '62000.00',
          approvedAt: new Date().toISOString(),
        },
      });
    expect(docRes.status).toBe(201);

    const signRes = await request(app)
      .post(`/api/v1/documents/${docRes.body.data.publicId}/sign`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        signatureMethod: 'OTP_E_SIGN',
        signatureReference: 'ESIGN-OTP-991122',
        consentText: 'I confirm receipt of purchase terms and payout.',
      });
    expect(signRes.status).toBe(200);
    expect(signRes.body.data.status).toBe('SIGNED');

    // Pagination check on orders and audit logs
    const pagedOrders = await request(app)
      .get('/api/v1/orders?page=1&limit=1')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(pagedOrders.status).toBe(200);
    expect(pagedOrders.body.meta.limit).toBe(1);
    expect(pagedOrders.body.meta.total).toBe(1);

    const auditLogs = await request(app)
      .get('/api/v1/admin/audit-logs?page=1&limit=10')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(auditLogs.status).toBe(200);
    expect(auditLogs.body.data.length).toBeGreaterThan(3);
  });
});
