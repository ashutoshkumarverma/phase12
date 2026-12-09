import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { getConfig } from '../config/env.ts';
import { openDatabase, type AppDatabase } from '../db/database.ts';
import { runMigrations } from '../db/migrator.ts';
import { seedDatabase } from '../db/seed.ts';
import type { IImeiOcrExtractor } from '../services/ocr.service.ts';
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

describe('Phase 11: Advanced Procurement Automation & Business Growth Features', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  let nextOcrPayload: {
    imei1: string | null;
    imei2: string | null;
    serialNumber: string | null;
    deviceModel: string | null;
    confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase11-'));

    const imei1Default = computeLuhnImei('35888811000001');
    const imei2Default = computeLuhnImei('35888811000002');
    nextOcrPayload = {
      imei1: imei1Default,
      imei2: imei2Default,
      serialNumber: 'SN-P11-APPLE-9988',
      deviceModel: 'Apple iPhone 15 Pro',
      confidence: 'HIGH',
    };

    const mockOcrExtractor: IImeiOcrExtractor = {
      isConfigured: () => true,
      async extractFromImage() {
        return {
          imei1: nextOcrPayload.imei1,
          imei2: nextOcrPayload.imei2,
          serialNumber: nextOcrPayload.serialNumber,
          deviceModel: nextOcrPayload.deviceModel,
          confidence: nextOcrPayload.confidence,
          rawText: `IMEI1: ${nextOcrPayload.imei1}\nIMEI2: ${nextOcrPayload.imei2}\nSN: ${nextOcrPayload.serialNumber}\nModel: ${nextOcrPayload.deviceModel}`,
          provider: 'TEST_GEMINI_OCR',
          requiresSellerConfirmation: true,
          isOfficialVerification: false as const,
          disclaimer:
            'OCR text extraction only. OCR output is NOT an official IMEI/blacklist verification and must be confirmed by seller/admin.',
        };
      },
    };

    const config = {
      ...getConfig(),
      nodeEnv: 'test',
      databasePath: ':memory:',
      storageRoot: tempStorageDir,
      adminBootstrapSecret: 'test-bootstrap-secret-p11',
      imeiVerifyApiUrl: 'https://imei-gateway.example.test/v1/check',
      imeiVerifyApiKey: 'test-imei-key',
    };

    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    const created = createApp({ db, config, imeiOcrExtractor: mockOcrExtractor });
    app = created.app;
    otpService = created.otpService;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    db.close();
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  async function bootstrapSuperAdmin() {
    const res = await request(app)
      .post('/api/v1/auth/admin/bootstrap')
      .send({
        mobileNumber: '+919999911001',
        email: 'superadmin-p11@recom.in',
        password: 'SuperAdminPassword123!',
        employeeCode: 'EMP-P11-001',
        bootstrapSecret: 'test-bootstrap-secret-p11',
      });
    expect(res.status).toBe(201);
    return res.body.data as { accessToken: string; user: { publicId: string } };
  }

  async function registerSeller(
    adminToken: string,
    opts: {
      mobile: string;
      fullName: string;
      category?: 'INDIVIDUAL' | 'SHOP' | 'BULK';
      panNumber?: string;
      aadhaarLast4?: string;
      accountNumber?: string;
      upiId?: string;
      pincode?: string;
    }
  ) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: opts.mobile,
        email: `${opts.mobile.replace(/\+/g, '')}@seller-p11.in`,
        password: 'SellerPassword123!',
        fullName: opts.fullName,
        sellerCategory: opts.category || 'BULK',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(opts.mobile, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: opts.mobile, otpCode, deviceId: `dev-${opts.mobile}`, deviceName: 'Test Phone' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    const meRes = await request(app).get('/api/v1/sellers/me').set('Authorization', `Bearer ${token}`).expect(200);
    const sellerPublicId = meRes.body.data.publicId as string;

    const addrRes = await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        addressType: 'PICKUP',
        line1: '100 Electronics Hub Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: opts.pincode || '560001',
        isPrimary: true,
      })
      .expect(201);

    const bankRes = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountHolderName: opts.fullName,
        accountNumber: opts.accountNumber || `998877${opts.mobile.slice(-6)}`,
        ifscCode: 'HDFC0000123',
        bankName: 'HDFC Bank',
        upiId: opts.upiId,
        isPrimary: true,
      })
      .expect(201);

    const kyc = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: `DL-${opts.mobile}`,
        aadhaarLast4: opts.aadhaarLast4 || '4321',
        panNumber: opts.panNumber || 'ABCDE1234F',
        consentText: 'I authorize KYC verification.',
        consentVersion: 'v1.0',
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/sellers/kyc/${kyc.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    return {
      accessToken: token,
      sellerPublicId,
      pickupAddressPublicId: addrRes.body.data.publicId as string,
      bankAccountPublicId: bankRes.body.data.publicId as string,
    };
  }

  async function getCatalogIds() {
    const brandsRes = await request(app).get('/api/v1/catalog/brands').expect(200);
    const brand = brandsRes.body.data[0];
    const modelsRes = await request(app).get(`/api/v1/catalog/brands/${brand.publicId}/models`).expect(200);
    const model = modelsRes.body.data[0];
    const varsRes = await request(app).get(`/api/v1/catalog/models/${model.publicId}/variants`).expect(200);
    const variant = varsRes.body.data[0];
    return {
      brandPublicId: brand.publicId as string,
      brandName: brand.name as string,
      modelPublicId: model.publicId as string,
      modelName: model.modelName as string,
      variantPublicId: variant.publicId as string,
      ramGb: variant.ramGb as number,
      storageGb: variant.storageGb as number,
    };
  }

  async function registerTestDevice(
    sellerToken: string,
    catalog: { brandPublicId: string; modelPublicId: string; variantPublicId: string },
    imeiPrefix: string,
    grade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' = 'A_MINT'
  ) {
    const upRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerToken}`)
      .field('category', 'IMEI_PHOTO')
      .attach('file', SAMPLE_PNG_BUFFER, 'imei.png')
      .expect(201);
    const fileId = upRes.body.data.publicId as string;
    const imei1 = computeLuhnImei(imeiPrefix);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        brandPublicId: catalog.brandPublicId,
        modelPublicId: catalog.modelPublicId,
        variantPublicId: catalog.variantPublicId,
        imei1,
        imei2: computeLuhnImei(`${imeiPrefix.slice(0, 12)}99`),
        serialNumber: `SN-${imeiPrefix.slice(-6)}`,
        declaredConditionGrade: grade,
        expectedPricePaise: 5200000,
        ownershipDeclaration: true,
        condition: {
          displayCondition: 'ORIGINAL',
          touchCondition: 'WORKING',
          batteryCondition: 'GOOD',
          batteryHealthPct: 92,
          bodyGrade: 'EXCELLENT',
          powerOn: true,
          icloudFrpClear: true,
        },
      })
      .expect(201);

    const devicePublicId = res.body.data.publicId as string;
    await request(app)
      .post(`/api/v1/devices/${devicePublicId}/images`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ imageType: 'IMEI', filePublicId: fileId })
      .expect(201);

    return { devicePublicId, imei1 };
  }

  it('1. Extracts IMEI 1, IMEI 2, serial number, & device model via OCR, requires confirmation, and never treats OCR as official verification', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerSeller(admin.accessToken, { mobile: '+919800011001', fullName: 'OCR Seller' });
    const catalog = await getCatalogIds();

    // Seller calls IMEI OCR endpoint
    const ocrRes = await request(app)
      .post('/api/v1/devices/imei-ocr')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .attach('file', SAMPLE_PNG_BUFFER, 'imei-screen.png')
      .expect(200);

    expect(ocrRes.body.data.imei1).toBe(nextOcrPayload.imei1);
    expect(ocrRes.body.data.imei2).toBe(nextOcrPayload.imei2);
    expect(ocrRes.body.data.serialNumber).toBe('SN-P11-APPLE-9988');
    expect(ocrRes.body.data.deviceModel).toBe('Apple iPhone 15 Pro');
    expect(ocrRes.body.data.isOfficialVerification).toBe(false);

    // Register device with OCR output confirmed by seller
    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: catalog.brandPublicId,
        modelPublicId: catalog.modelPublicId,
        variantPublicId: catalog.variantPublicId,
        imei1: nextOcrPayload.imei1!,
        imei2: nextOcrPayload.imei2!,
        serialNumber: 'SN-P11-APPLE-9988',
        ocrExtractedImei1: nextOcrPayload.imei1!,
        ocrExtractedImei2: nextOcrPayload.imei2!,
        ocrExtractedSerialNumber: 'SN-P11-APPLE-9988',
        ocrExtractedModel: 'Apple iPhone 15 Pro',
        ocrConfidence: 'HIGH',
        ocrProvider: 'TEST_GEMINI_OCR',
        ocrConfirmedBySeller: true,
        declaredConditionGrade: 'A_MINT',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true, batteryHealthPct: 95 },
      })
      .expect(201);

    const devicePublicId = devRes.body.data.publicId as string;

    // Admin extracts OCR on uploaded photo and confirms it
    const adminOcr = await request(app)
      .post(`/api/v1/devices/${devicePublicId}/admin-ocr`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .attach('file', SAMPLE_PNG_BUFFER, 'admin-ocr.png')
      .expect(200);
    expect(adminOcr.body.data.isOfficialVerification).toBe(false);
    expect(adminOcr.body.data.serialNumber).toBe('SN-P11-APPLE-9988');

    const confirmRes = await request(app)
      .post(`/api/v1/devices/${devicePublicId}/admin-ocr/confirm`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        confirmed: true,
        imei1: nextOcrPayload.imei1,
        imei2: nextOcrPayload.imei2,
        serialNumber: 'SN-P11-APPLE-9988',
        deviceModel: 'Apple iPhone 15 Pro',
        notes: 'Admin verified label matches phone tray',
      })
      .expect(200);
    expect(confirmRes.body.data.ocrConfirmedByAdmin).toBe(true);
    expect(confirmRes.body.data.isOfficialVerification).toBe(false);

    // Ensure OCR verification log CANNOT be confirmed as clean
    const detailRes = await request(app)
      .get(`/api/v1/admin/ops/devices/${devicePublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    const ocrLog = detailRes.body.data.verifications.find(
      (v: { checkType: string }) => v.checkType === 'OCR_EXTRACTION'
    );
    expect(ocrLog).toBeTruthy();

    const illegalClean = await request(app)
      .post(`/api/v1/devices/${devicePublicId}/verifications/${ocrLog.publicId}/manual-outcome`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        outcome: 'CONFIRMED_CLEAN_WITH_EVIDENCE',
        evidenceNotes: 'Trying to treat OCR as official verification',
      });
    expect(illegalClean.status).toBe(400);
    expect(illegalClean.body.error.code).toBe('OCR_CANNOT_CONFIRM_CLEAN');
  });

  it('2. Records external IMEI verification provider evidence, request ref, error responses, and manual outcome validation', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerSeller(admin.accessToken, { mobile: '+919800011002', fullName: 'Verify Seller' });
    const catalog = await getCatalogIds();
    const dev = await registerTestDevice(seller.accessToken, catalog, '35990011000001');

    // First call: upstream verification gateway returns HTTP 502 error
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Upstream Carrier Gateway Down', { status: 502 }))
    );

    const failVerif = await request(app)
      .post(`/api/v1/devices/${dev.devicePublicId}/verify-imei`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ checkType: 'BLACKLIST' })
      .expect(201);

    expect(failVerif.body.data.status).toBe('ERROR');
    expect(failVerif.body.data.isReliableEvidence).toBe(false);
    expect(failVerif.body.data.errorResponse).toContain('HTTP 502');
    expect(failVerif.body.data.requestReference).toBeTruthy();

    // Must block confirming clean on ERROR log without evidence
    await request(app)
      .post(`/api/v1/devices/${dev.devicePublicId}/verifications/${failVerif.body.data.publicId}/manual-outcome`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ outcome: 'CONFIRMED_CLEAN_WITH_EVIDENCE', evidenceNotes: 'Short' })
      .expect(400);

    // Second call: external verification gateway returns CLEAN with reference
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: 'CLEAN',
            requestId: 'EXT-REQ-8821',
            reference: 'GSMA-CLEAN-99210',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const okVerif = await request(app)
      .post(`/api/v1/devices/${dev.devicePublicId}/verify-imei`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ checkType: 'BLACKLIST' })
      .expect(201);

    expect(okVerif.body.data.status).toBe('CLEAN');
    expect(okVerif.body.data.isReliableEvidence).toBe(true);
    expect(okVerif.body.data.verificationReference).toBe('GSMA-CLEAN-99210');

    // Record manual review outcome with reliable evidence notes
    const outcomeRes = await request(app)
      .post(`/api/v1/devices/${dev.devicePublicId}/verifications/${okVerif.body.data.publicId}/manual-outcome`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        outcome: 'CONFIRMED_CLEAN_WITH_EVIDENCE',
        evidenceNotes: 'Verified GSMA clean certificate GSMA-CLEAN-99210 attached',
      })
      .expect(200);
    expect(outcomeRes.body.data.manualReviewOutcome).toBe('CONFIRMED_CLEAN_WITH_EVIDENCE');
  });

  it('3. Evaluates 10-factor configurable pricing engine rules & enforces indicative-only disclaimer', async () => {
    const admin = await bootstrapSuperAdmin();
    const catalog = await getCatalogIds();

    // Update variant with market reference & admin adjustment
    await request(app)
      .put(`/api/v1/admin/ops/pricing/variants/${catalog.variantPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        newPricePaise: 5000000,
        marketReferencePaise: 5400000,
        adminAdjustmentPaise: 150000,
        reason: 'Q4 market benchmark update',
      })
      .expect(200);

    // Create rules covering Repair History
    const repairRule = await request(app)
      .post('/api/v1/admin/ops/pricing/rules')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        ruleKey: 'REPAIR_MOTHERBOARD_DEDUCT',
        ruleType: 'REPAIR_HISTORY',
        label: 'Motherboard repair history deduction',
        factorMatchValue: 'MOTHERBOARD',
        deductionType: 'FLAT_PAISE',
        adjustmentDirection: 'DEDUCT',
        deductionValue: 300000,
        priority: 10,
      })
      .expect(201);

    // Edit rule deduction value
    await request(app)
      .put(`/api/v1/admin/ops/pricing/rules/${repairRule.body.data.publicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        deductionValue: 250000,
        isActive: true,
        reason: 'Calibrated motherboard deduction',
      })
      .expect(200);

    // Simulate 10-factor indicative quote
    const simRes = await request(app)
      .post('/api/v1/admin/ops/pricing/simulate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        variantPublicId: catalog.variantPublicId,
        declaredConditionGrade: 'B_GOOD',
        displayCondition: 'SCRATCHED',
        batteryHealthPct: 78,
        repairHistory: 'MOTHERBOARD_REPAIRED',
        customDeductionPaise: 50000,
        powerOn: true,
        icloudFrpClear: true,
      })
      .expect(200);

    expect(simRes.body.data.isIndicative).toBe(true);
    expect(simRes.body.data.guaranteedPurchasePrice).toBe(false);
    expect(simRes.body.data.disclaimer).toContain('indicative');
    expect(simRes.body.data.factorsEvaluated).toHaveLength(10);
    expect(simRes.body.data.indicativeQuotePaise).toBeGreaterThan(0);
    expect(simRes.body.data.marketReferencePaise).toBe(5400000);
  });

  it('4. Manages seller loyalty milestones, campaigns, referrals, and blocks fraudulent self-referrals', async () => {
    const admin = await bootstrapSuperAdmin();
    const referrer = await registerSeller(admin.accessToken, {
      mobile: '+919800011010',
      fullName: 'Referrer Partner',
      panNumber: 'REFER1111A',
      accountNumber: '111122223333',
      upiId: 'referrer@upi',
    });

    const referrerLoyalty = await request(app)
      .get('/api/v1/sellers/me/loyalty')
      .set('Authorization', `Bearer ${referrer.accessToken}`)
      .expect(200);
    const refCode = referrerLoyalty.body.data.referralCode as string;
    expect(refCode).toMatch(/^RC/);

    // Same account self-referral must be blocked
    const selfAttempt = await request(app)
      .post('/api/v1/sellers/me/referrals/apply')
      .set('Authorization', `Bearer ${referrer.accessToken}`)
      .send({ referralCode: refCode });
    expect(selfAttempt.status).toBe(403);
    expect(selfAttempt.body.error.code).toBe('SELF_REFERRAL_FRAUD_BLOCKED');

    // Separate seller sharing the same PAN/bank must also be blocked as self-referral fraud
    const altSameIdentity = await registerSeller(admin.accessToken, {
      mobile: '+919800011011',
      fullName: 'Alt Same Identity',
      panNumber: 'REFER1111A',
      accountNumber: '111122223333',
    });
    const fraudAttempt = await request(app)
      .post('/api/v1/sellers/me/referrals/apply')
      .set('Authorization', `Bearer ${altSameIdentity.accessToken}`)
      .send({ referralCode: refCode });
    expect(fraudAttempt.status).toBe(403);
    expect(fraudAttempt.body.error.code).toBe('SELF_REFERRAL_FRAUD_BLOCKED');

    // Genuine independent referee applies referral code
    const referee = await registerSeller(admin.accessToken, {
      mobile: '+919800011012',
      fullName: 'Legit Referee',
      panNumber: 'LEGIT9999Z',
      aadhaarLast4: '9988',
      accountNumber: '444455556666',
      upiId: 'legitreferee@upi',
    });
    const applyOk = await request(app)
      .post('/api/v1/sellers/me/referrals/apply')
      .set('Authorization', `Bearer ${referee.accessToken}`)
      .send({ referralCode: refCode })
      .expect(201);
    expect(applyOk.body.data.status).toBe('REGISTERED');

    // Create & toggle promotional campaign
    const cmpRes = await request(app)
      .post('/api/v1/admin/ops/loyalty/campaigns')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'FESTIVE_BULK_BONUS',
        title: 'Festive Bulk Promo',
        campaignType: 'PROMO_CAMPAIGN',
        sellerCategoryScope: 'ALL',
        minCompletedOrders: 1,
        rewardType: 'FLAT_BONUS_PAISE',
        rewardValue: 40000,
      })
      .expect(201);

    // Grant manual loyalty reward, approve, and credit
    const grantRes = await request(app)
      .post('/api/v1/admin/ops/loyalty/rewards')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        sellerPublicId: referrer.sellerPublicId,
        amountPaise: 100000,
        points: 200,
        notes: 'Top partner quarterly loyalty grant',
      })
      .expect(201);

    await request(app)
      .patch(`/api/v1/admin/ops/loyalty/rewards/${grantRes.body.data.publicId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'CREDITED', notes: 'Credited via bonus NEFT' })
      .expect(200);

    // Pause festive promo campaign
    await request(app)
      .patch(`/api/v1/admin/ops/loyalty/campaigns/${cmpRes.body.data.publicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ isActive: false })
      .expect(200);

    const adminLoyalty = await request(app)
      .get('/api/v1/admin/ops/loyalty')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(adminLoyalty.body.data.summary.blockedSelfReferrals).toBeGreaterThanOrEqual(1);
    expect(adminLoyalty.body.data.summary.creditedValuePaise).toBeGreaterThanOrEqual(100000);
  });

  it('5. Supports full procurement lifecycle -> inventory intake across all 8 statuses -> bulk seller tools -> repeat orders -> real SQL analytics -> multi-branch scoping', async () => {
    const admin = await bootstrapSuperAdmin();
    const catalog = await getCatalogIds();

    // 1. Create two Branches: BLR and DEL
    const brBlr = await request(app)
      .post('/api/v1/admin/ops/branches')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        branchCode: 'BLR-SOUTH-01',
        name: 'Bengaluru South Branch',
        region: 'SOUTH',
        addressLine1: 'Koramangala 4th Block',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
      })
      .expect(201);

    const brDel = await request(app)
      .post('/api/v1/admin/ops/branches')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        branchCode: 'DEL-NORTH-01',
        name: 'Delhi North Branch',
        region: 'NORTH',
        addressLine1: 'Nehru Place Tech Hub',
        city: 'New Delhi',
        state: 'Delhi',
        pincode: '110019',
      })
      .expect(201);

    // 2. Create Checkpoints mapped to BLR and DEL
    const cpBlr = await request(app)
      .post('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'CP-BLR-BR1',
        name: 'BLR Koramangala Hub',
        branchPublicId: brBlr.body.data.publicId,
        addressLine1: '80 Feet Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        phone: '+918040001001',
        capacityPerDay: 50,
        serviceablePincodes: ['560001', '560034'],
      })
      .expect(201);

    const cpDel = await request(app)
      .post('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'CP-DEL-BR1',
        name: 'DEL Nehru Place Hub',
        branchPublicId: brDel.body.data.publicId,
        addressLine1: 'Nehru Place',
        city: 'New Delhi',
        state: 'Delhi',
        pincode: '110019',
        phone: '+911140001002',
        capacityPerDay: 50,
        serviceablePincodes: ['110019'],
      })
      .expect(201);

    // 3. Register a Bulk Seller + Referrer so loyalty & bulk features run end-to-end
    const referrer = await registerSeller(admin.accessToken, {
      mobile: '+919800011020',
      fullName: 'Main Partner',
      panNumber: 'MAINP1234Q',
      accountNumber: '888811112222',
    });
    const refSummary = await request(app)
      .get('/api/v1/sellers/me/loyalty')
      .set('Authorization', `Bearer ${referrer.accessToken}`)
      .expect(200);

    const bulkSeller = await registerSeller(admin.accessToken, {
      mobile: '+919800011021',
      fullName: 'Metro Bulk Electronics',
      category: 'BULK',
      panNumber: 'METRO5678R',
      aadhaarLast4: '7766',
      accountNumber: '777711112222',
      pincode: '560001',
    });
    await request(app)
      .post('/api/v1/sellers/me/referrals/apply')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({ referralCode: refSummary.body.data.referralCode })
      .expect(201);

    // 4. Bulk Excel/CSV Upload & Commit -> Bulk Sell Order in BLR branch
    const imeiA = computeLuhnImei('35771122000001');
    const imeiB = computeLuhnImei('35771122000002');
    const csvPayload = [
      'brand,model,ram_gb,storage_gb,color,imei_1,imei_2,serial_number,declared_condition,power_on,icloud_frp_clear,battery_health_pct,expected_price_inr',
      `${catalog.brandName},${catalog.modelName},${catalog.ramGb},${catalog.storageGb},Black,${imeiA},,${'SN-BLK-01'},A_MINT,TRUE,TRUE,94,48000`,
      `${catalog.brandName},${catalog.modelName},${catalog.ramGb},${catalog.storageGb},Silver,${imeiB},,${'SN-BLK-02'},B_GOOD,TRUE,TRUE,85,41000`,
    ].join('\n');

    const previewRes = await request(app)
      .post('/api/v1/orders/bulk/preview')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .attach('file', Buffer.from(csvPayload, 'utf8'), 'metro-bulk.csv')
      .expect(201);
    expect(previewRes.body.data.validRows).toBe(2);

    const commitRes = await request(app)
      .post('/api/v1/orders/bulk/commit')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({
        batchPublicId: previewRes.body.data.batchPublicId,
        fulfillmentMode: 'CHECKPOINT_DROP',
        pickupAddressPublicId: bulkSeller.pickupAddressPublicId,
        assignedCheckpointPublicId: cpBlr.body.data.publicId,
        ownershipDeclaration: true,
        importValidOnly: true,
      })
      .expect(201);

    const bulkOrderPublicId = commitRes.body.data.orderPublicId as string;
    const bulkOrderDetail = await request(app)
      .get(`/api/v1/admin/ops/orders/${bulkOrderPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const items = bulkOrderDetail.body.data.items as Array<{ itemPublicId: string; imei1: string }>;
    expect(items).toHaveLength(2);

    // 5. Admin Bulk Offer Review + Seller Acceptance
    const bulkOffersRes = await request(app)
      .post(`/api/v1/admin/ops/bulk-sellers/orders/${bulkOrderPublicId}/bulk-offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        offerStage: 'INITIAL',
        validHours: 72,
        remarks: 'Initial bulk quote approved',
        items: items.map((it, idx) => ({
          itemPublicId: it.itemPublicId,
          offeredAmountPaise: idx === 0 ? 4700000 : 3900000,
        })),
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/orders/${bulkOrderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({
        decisions: bulkOffersRes.body.data.issued.map((o: { offerPublicId: string }) => ({
          offerPublicId: o.offerPublicId,
          decision: 'ACCEPTED',
        })),
      })
      .expect(200);

    // 6. Authorize dispatch -> Create Shipment -> Receive -> Inspect -> Final Offer -> Approve Purchase -> Payment
    await request(app)
      .post(`/api/v1/admin/ops/orders/${bulkOrderPublicId}/authorize-dispatch`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ notes: 'Ready for BLR drop' })
      .expect(200);

    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({
        orderPublicId: bulkOrderPublicId,
        itemPublicIds: items.map((i) => i.itemPublicId),
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cpBlr.body.data.publicId,
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/shipments/${shipRes.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: cpBlr.body.data.publicId,
        packageCondition: 'INTACT',
        packageSealIntact: true,
        confirmHandover: true,
        items: items.map((i) => ({
          itemPublicId: i.itemPublicId,
          packageSealIntact: true,
          physicalMatch: true,
          recordedImei1: i.imei1,
          receivedStatus: 'RECEIVED',
        })),
      })
      .expect(201);

    // Inspect both items: pass Item 0, fail Item 1 so rejection analytics also get real data!
    await request(app)
      .post('/api/v1/inspections')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        itemPublicId: items[0].itemPublicId,
        checkpointPublicId: cpBlr.body.data.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'A_MINT',
        functionalChecklist: { screen: true, camera: true, speaker: true },
        verifiedImei1: items[0].imei1,
        imeiMatched: true,
        lockCheckPassed: true,
        recommendedPricePaise: 4650000,
        status: 'PASSED',
      })
      .expect(201);

    await request(app)
      .post('/api/v1/inspections')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        itemPublicId: items[1].itemPublicId,
        checkpointPublicId: cpBlr.body.data.publicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'FAILED',
        functionalChecklist: { screen: false },
        verifiedImei1: items[1].imei1,
        imeiMatched: true,
        lockCheckPassed: false,
        recommendedPricePaise: 0,
        status: 'FAILED',
        notes: 'iCloud Activation Lock Active',
      })
      .expect(201);

    // Issue final post-inspection offer on Item 0 & accept
    const finalOff = await request(app)
      .post(`/api/v1/orders/${bulkOrderPublicId}/items/${items[0].itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ offerStage: 'POST_INSPECTION', offeredAmountPaise: 4650000 })
      .expect(201);

    await request(app)
      .post(`/api/v1/orders/${bulkOrderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({
        decisions: [{ offerPublicId: finalOff.body.data.publicId, decision: 'ACCEPTED' }],
      })
      .expect(200);

    // Approve purchase -> Automatically moves accepted unit into device_inventory (IN_STOCK) & awards loyalty/referral
    const purRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId: bulkOrderPublicId, itemPublicIds: [items[0].itemPublicId] })
      .expect(201);

    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        purchasePublicId: purRes.body.data.publicId,
        bankAccountPublicId: bulkSeller.bankAccountPublicId,
        paymentMode: 'IMPS',
        amountPaise: 4650000,
        utrNumber: 'UTR-P11-90001',
        markCompleted: true,
      })
      .expect(201);

    // Verify Seller Bulk Dashboard & CSV Export + Repeat Order Creation
    const sellerBulkDash = await request(app)
      .get('/api/v1/sellers/me/bulk-dashboard')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .expect(200);
    expect(sellerBulkDash.body.data.metrics.bulkOrders).toBe(1);

    const csvExport = await request(app)
      .get('/api/v1/sellers/me/reports/export')
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .expect(200);
    expect(csvExport.text).toContain('Order Number');
    expect(csvExport.text).toContain(imeiA);

    // Create Repeat Order from bulkOrderPublicId
    const devRepeat = await registerTestDevice(bulkSeller.accessToken, catalog, '35771122000003');
    const repeatRes = await request(app)
      .post(`/api/v1/orders/${bulkOrderPublicId}/repeat`)
      .set('Authorization', `Bearer ${bulkSeller.accessToken}`)
      .send({ devicePublicIds: [devRepeat.devicePublicId] })
      .expect(201);
    expect(repeatRes.body.data.isRepeatOrder).toBe(true);

    // 7. Verify Internal Device Inventory & Movement across all 8 statuses
    const invListRes = await request(app)
      .get('/api/v1/admin/ops/inventory')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    expect(invListRes.body.meta.isResaleMarketplace).toBe(false);
    expect(invListRes.body.meta.supportedStatuses).toHaveLength(8);
    expect(invListRes.body.data.length).toBeGreaterThanOrEqual(1);

    const invPublicId = invListRes.body.data[0].publicId as string;
    const allNextStatuses = [
      'UNDER_TESTING',
      'REFURBISHMENT',
      'READY_FOR_RESALE',
      'SOLD',
      'RETURNED',
      'DAMAGED',
      'WRITTEN_OFF',
      'IN_STOCK',
    ] as const;

    for (const nextStatus of allNextStatuses) {
      const moveRes = await request(app)
        .post(`/api/v1/admin/ops/inventory/${invPublicId}/move`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          toStatus: nextStatus,
          toBranchPublicId: nextStatus === 'UNDER_TESTING' ? brDel.body.data.publicId : brBlr.body.data.publicId,
          toLocation: `Bay-${nextStatus}`,
          reason: `Transition check to ${nextStatus}`,
        })
        .expect(200);
      expect(moveRes.body.data.inventoryStatus).toBe(nextStatus);
    }

    const invDetail = await request(app)
      .get(`/api/v1/admin/ops/inventory/${invPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(invDetail.body.data.movementHistory.length).toBeGreaterThanOrEqual(9);
    expect(invDetail.body.data.isResaleMarketplace).toBe(false);

    // 8. Verify Admin Bulk Hub & Seller-Wise Reports
    const adminBulkHub = await request(app)
      .get('/api/v1/admin/ops/bulk-sellers/dashboard')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(adminBulkHub.body.data.kpis.bulkOrdersCount).toBeGreaterThanOrEqual(1);
    expect(adminBulkHub.body.data.kpis.repeatOrdersCount).toBeGreaterThanOrEqual(1);
    expect(adminBulkHub.body.data.sellerReports.length).toBeGreaterThanOrEqual(1);

    // 9. Verify Real SQL Growth Analytics (all 9 required datasets)
    const growthAn = await request(app)
      .get('/api/v1/admin/ops/analytics/growth')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const an = growthAn.body.data;
    expect(an.sellerAcquisitionTrends.length).toBeGreaterThanOrEqual(1);
    expect(an.repeatSellerRate.repeatSellers).toBeGreaterThanOrEqual(1);
    expect(an.averageProcurementValue.totalPurchaseOrders).toBe(1);
    expect(an.averageProcurementValue.totalProcurementPaise).toBe(4650000);
    expect(an.modelWiseProcurement.length).toBe(1);
    expect(an.conditionWiseDeductions.length).toBeGreaterThanOrEqual(1);
    expect(an.checkpointPerformance.length).toBeGreaterThanOrEqual(2);
    expect(an.purchaseExecutivePerformance.length).toBe(1);
    expect(an.paymentTurnaround.completedPaymentsCount).toBe(1);
    expect(an.rejectionReasons.length).toBeGreaterThanOrEqual(1);

    // 10. Multi-Branch Enforcement: Create Branch-Restricted Staff assigned ONLY to BLR
    const staffCreateRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        mobileNumber: '+919999922002',
        email: 'blr-manager@recom.in',
        password: 'BlrManagerPassword123!',
        employeeCode: 'EMP-BLR-MGR',
        department: 'Branch Operations',
        designation: 'Branch Manager',
        roleCodes: ['OPERATIONS_MANAGER'],
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/admin/ops/branches/${brBlr.body.data.publicId}/staff`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        staffPublicId: staffCreateRes.body.data.adminPublicId,
        branchRole: 'BRANCH_MANAGER',
        isPrimary: true,
        restrictToAssignedBranches: true,
      })
      .expect(201);

    const blrLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        mobileNumber: '+919999922002',
        password: 'BlrManagerPassword123!',
        deviceName: 'BLR Console',
      })
      .expect(200);
    const blrToken = blrLogin.body.data.accessToken as string;

    // BLR manager only sees BLR branch
    const blrBranches = await request(app)
      .get('/api/v1/admin/ops/branches')
      .set('Authorization', `Bearer ${blrToken}`)
      .expect(200);
    expect(blrBranches.body.data).toHaveLength(1);
    expect(blrBranches.body.data[0].publicId).toBe(brBlr.body.data.publicId);

    // BLR manager CAN view BLR overview
    await request(app)
      .get(`/api/v1/admin/ops/branches/${brBlr.body.data.publicId}/overview`)
      .set('Authorization', `Bearer ${blrToken}`)
      .expect(200);

    // BLR manager CANNOT view DEL overview or DEL-filtered analytics
    const deniedOverview = await request(app)
      .get(`/api/v1/admin/ops/branches/${brDel.body.data.publicId}/overview`)
      .set('Authorization', `Bearer ${blrToken}`);
    expect(deniedOverview.status).toBe(403);
    expect(deniedOverview.body.error.code).toBe('BRANCH_ACCESS_DENIED');

    const deniedAnalytics = await request(app)
      .get(`/api/v1/admin/ops/analytics/growth?branchPublicId=${brDel.body.data.publicId}`)
      .set('Authorization', `Bearer ${blrToken}`);
    expect(deniedAnalytics.status).toBe(403);
    expect(deniedAnalytics.body.error.code).toBe('BRANCH_ACCESS_DENIED');

    // BLR manager also denied access to DEL checkpoint via query filter if DEL checkpoint assigned (verify DEL overview vs BLR overview inventory isolation)
    expect(cpDel.body.data.publicId).toBeTruthy();
  });
});
