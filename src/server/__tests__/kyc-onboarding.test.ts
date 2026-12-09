import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type AppDatabase } from '../db/database.ts';
import { runMigrations } from '../db/migrator.ts';
import { seedDatabase } from '../db/seed.ts';
import { createApp } from '../app.ts';
import { getConfig } from '../config/env.ts';
import type { IKycProviderAdapter, KycProviderRequest, KycProviderResponse } from '../services/kyc-provider.service.ts';

class ConfigurableTestKycAdapter implements IKycProviderAdapter {
  mode: 'VERIFIED_MATCH' | 'MISMATCH' | 'UNAVAILABLE' = 'VERIFIED_MATCH';

  async verify(input: KycProviderRequest): Promise<KycProviderResponse> {
    if (this.mode === 'MISMATCH') {
      return {
        ok: false,
        providerName: 'TEST_DIGILOCKER_GATEWAY',
        providerStatus: 'MISMATCH',
        verificationReference: `FAIL-${Date.now()}`,
        failureCode: 'NAME_PAN_MISMATCH',
        failureReason: 'PAN holder name does not match seller legal name',
        maskedSummary: { method: input.kycMethod, matched: false },
        manualFallbackEligible: true,
      };
    }
    if (this.mode === 'UNAVAILABLE') {
      return {
        ok: false,
        providerName: 'TEST_DIGILOCKER_GATEWAY',
        providerStatus: 'UNAVAILABLE',
        verificationReference: `UNAVAIL-${Date.now()}`,
        failureCode: 'PROVIDER_TIMEOUT',
        failureReason: 'Authorized KYC gateway timed out; manual fallback eligible',
        maskedSummary: { method: input.kycMethod, unavailable: true },
        manualFallbackEligible: true,
      };
    }
    return {
      ok: true,
      providerName: 'TEST_DIGILOCKER_GATEWAY',
      providerStatus: 'VERIFIED_MATCH',
      verificationReference: `AUTH-${input.kycMethod}-${Date.now()}`,
      maskedSummary: {
        method: input.kycMethod,
        panVerified: Boolean(input.panNumber),
        aadhaarLast4: input.aadhaarLast4 ? `XXXX-XXXX-${input.aadhaarLast4}` : null,
      },
      manualFallbackEligible: false,
    };
  }
}

describe('Phase 4: Seller Registration, Category Profiles, Authorized KYC & Compliance Review', () => {
  let db: AppDatabase;
  let tempDir: string;
  let kycAdapter: ConfigurableTestKycAdapter;
  let appBundle: ReturnType<typeof createApp>;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-kyc-phase4-'));
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    kycAdapter = new ConfigurableTestKycAdapter();
    appBundle = createApp({
      db,
      config: {
        ...getConfig(),
        nodeEnv: 'test',
        databasePath: ':memory:',
        storageRoot: tempDir,
        adminBootstrapSecret: 'test-bootstrap-secret',
      },
      kycProviderAdapter: kycAdapter,
    });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function bootstrapSuperAdmin() {
    const adminRes = await request(appBundle.app)
      .post('/api/v1/auth/admin/bootstrap')
      .send({
        mobileNumber: '9880011999',
        email: 'compliance@recom.in',
        password: 'SuperSecurePassword#2026',
        employeeCode: 'CMP001',
        bootstrapSecret: 'test-bootstrap-secret',
      })
      .expect(201);
    return adminRes.body.data.accessToken as string;
  }

  async function registerAndVerifySeller(overrides: Record<string, unknown> = {}) {
    const mobileNumber = String(overrides.mobileNumber ?? '9876511111');
    const regRes = await request(appBundle.app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        fullName: 'Aarav Patel',
        email: overrides.email ?? 'aarav@example.com',
        sellerCategory: overrides.sellerCategory ?? 'INDIVIDUAL',
        password: 'SellerPassword#123',
        addressLine1: '402 Ashram Road',
        city: 'Ahmedabad',
        state: 'Gujarat',
        pincode: '380009',
        ...overrides,
      })
      .expect(201);

    const otp = appBundle.otpService.getTestOtp(mobileNumber, 'REGISTRATION')!;
    const verifyRes = await request(appBundle.app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode: otp, deviceName: 'Test Phone' })
      .expect(200);

    return {
      sellerPublicId: regRes.body.data.sellerPublicId as string,
      accessToken: verifyRes.body.data.accessToken as string,
    };
  }

  it('1-4. handles valid registration with address, invalid OTP, expired OTP, and duplicate accounts', async () => {
    const { app, otpService } = appBundle;

    // 1. Register seller with full address & email
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876540001',
        fullName: 'Meera Shah',
        email: 'meera@example.com',
        sellerCategory: 'INDIVIDUAL',
        addressLine1: '12 CG Road',
        city: 'Ahmedabad',
        state: 'Gujarat',
        pincode: '380009',
      })
      .expect(201);
    expect(reg.body.data.sellerPublicId).toMatch(/^slr_/);

    // 2. Invalid OTP is rejected with 400 INVALID_OTP
    const invalidRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: '9876540001', otpCode: '000000' })
      .expect(400);
    expect(invalidRes.body.error.code).toBe('INVALID_OTP');

    // 3. Valid OTP logs in & persists primary address
    const validOtp = otpService.getTestOtp('9876540001', 'REGISTRATION')!;
    const okVerify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: '9876540001', otpCode: validOtp })
      .expect(200);
    const token = okVerify.body.data.accessToken as string;

    const profRes = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(profRes.body.data.addresses).toHaveLength(1);
    expect(profRes.body.data.addresses[0].city).toBe('Ahmedabad');
    expect(profRes.body.data.addresses[0].pincode).toBe('380009');

    // 4a. Duplicate mobile & email registration are blocked (409)
    const dupMob = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876540001',
        fullName: 'Duplicate User',
        sellerCategory: 'INDIVIDUAL',
      })
      .expect(409);
    expect(dupMob.body.error.code).toBe('MOBILE_ALREADY_REGISTERED');

    const dupEmail = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876540099',
        fullName: 'Another User',
        email: 'meera@example.com',
        sellerCategory: 'INDIVIDUAL',
      })
      .expect(409);
    expect(dupEmail.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');

    // 4b. Expired OTP is rejected with 400 OTP_EXPIRED
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876540002',
        fullName: 'Kiran Desai',
        sellerCategory: 'INDIVIDUAL',
      })
      .expect(201);
    const expOtp = otpService.getTestOtp('9876540002', 'REGISTRATION')!;
    db.prepare(
      "UPDATE otp_verifications SET expires_at = datetime('now', '-10 minutes') WHERE mobile_number = '9876540002'"
    ).run();
    const expRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: '9876540002', otpCode: expOtp })
      .expect(400);
    expect(expRes.body.error.code).toBe('OTP_EXPIRED');
  });

  it('5. supports Shop & Bulk profiles without forced GSTIN, UPI payout, rejects Aadhaar OTPs, and keeps doc uploads unverified', async () => {
    const { app } = appBundle;

    // Shop owner without GST (gstApplicable: false)
    const shop = await registerAndVerifySeller({
      mobileNumber: '9876520001',
      email: 'shop@example.com',
      sellerCategory: 'SHOP',
      fullName: 'Rajesh Verma',
    });

    const shopProf = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${shop.accessToken}`)
      .send({
        panNumber: 'ABCDE1234F',
        declarationsAccepted: true,
        business: {
          businessName: 'Verma Telecom',
          ownerName: 'Rajesh Verma',
          businessType: 'PROPRIETORSHIP',
          gstApplicable: false,
          businessContactPhone: '9876520001',
        },
      })
      .expect(200);
    expect(shopProf.body.data.business.gstApplicable).toBe(false);
    expect(shopProf.body.data.declarationsAccepted).toBe(true);

    // Individual seller with UPI payout and Bulk seller without GST (gstApplicable: false)
    const bulk = await registerAndVerifySeller({
      mobileNumber: '9876520002',
      email: 'bulk@example.com',
      sellerCategory: 'BULK',
      fullName: 'Nisha Traders',
    });
    const bulkProf = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${bulk.accessToken}`)
      .send({
        panNumber: 'BBBBB1234C',
        declarationsAccepted: true,
        business: {
          businessName: 'Nisha Mobility Wholesale',
          authorizedRepName: 'Nisha Mehta',
          authorizedRepPhone: '9876520002',
          businessType: 'LLP',
          gstApplicable: false,
        },
      })
      .expect(200);
    expect(bulkProf.body.data.business.authorizedRepName).toBe('Nisha Mehta');

    // Add UPI payout method instead of bank account
    const upiRes = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${bulk.accessToken}`)
      .send({
        payoutMethod: 'UPI',
        accountHolderName: 'Nisha Mehta',
        upiId: 'nishamehta@okicici',
        isPrimary: true,
      })
      .expect(201);
    expect(upiRes.body.data.payoutMethod).toBe('UPI');
    expect(upiRes.body.data.upiIdMasked).toContain('@okicici');

    // Reject full Aadhaar or Aadhaar OTP inputs strictly
    const badAadhaar = await request(app)
      .post('/api/v1/sellers/me/kyc/initiate')
      .set('Authorization', `Bearer ${shop.accessToken}`)
      .send({
        kycMethod: 'DIGILOCKER',
        aadhaarNumber: '123456789012',
        aadhaarOtp: '123456',
        consentAccepted: true,
        consentText: 'Authorized consent text for verification check.',
        consentVersion: 'v1.0',
      })
      .expect(400);
    expect(badAadhaar.body.error.code).toBe('UNAUTHORIZED_AADHAAR_INPUT');

    // Uploading a KYC document alone MUST NOT verify identity
    const uploadRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${shop.accessToken}`)
      .field('category', 'KYC')
      .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF'), {
        filename: 'pan-card.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    await request(app)
      .post('/api/v1/sellers/me/documents')
      .set('Authorization', `Bearer ${shop.accessToken}`)
      .send({ documentType: 'PAN_CARD', filePublicId: uploadRes.body.data.publicId })
      .expect(201);

    const kycAfterDoc = await request(app)
      .get('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${shop.accessToken}`)
      .expect(200);
    expect(kycAfterDoc.body.data.kycStatus).toBe('NOT_SUBMITTED');
    expect(kycAfterDoc.body.data.progressTracker.currentStage).toBe('INCOMPLETE');
  });

  it('6-10. handles authorized KYC submission, provider failure + manual fallback, approval, rejection, and additional info request', async () => {
    const { app } = appBundle;
    const adminToken = await bootstrapSuperAdmin();

    // Seller A: Provider failure -> manual fallback -> additional info requested -> resubmit -> approve
    const sellerA = await registerAndVerifySeller({
      mobileNumber: '9876530001',
      email: 'sellera@example.com',
      fullName: 'Vikram Joshi',
    });

    await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({ panNumber: 'VIKRM1234A', declarationsAccepted: true })
      .expect(200);

    await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({
        payoutMethod: 'UPI',
        accountHolderName: 'Vikram Joshi',
        upiId: 'vikram@okaxis',
        isPrimary: true,
      })
      .expect(201);

    const docUpload = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .field('category', 'KYC')
      .attach('file', Buffer.from('%PDF-1.4\n%kyc-extract'), {
        filename: 'pan.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const attachedDoc = await request(app)
      .post('/api/v1/sellers/me/documents')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({ documentType: 'PAN_CARD', filePublicId: docUpload.body.data.publicId })
      .expect(201);
    const docPublicId = attachedDoc.body.data.publicId as string;

    // 7. Provider failure -> returns MISMATCH & INCOMPLETE with manualFallbackEligible=true
    kycAdapter.mode = 'MISMATCH';
    const failInit = await request(app)
      .post('/api/v1/sellers/me/kyc/initiate')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({
        kycMethod: 'DIGILOCKER',
        aadhaarLast4: '4321',
        panNumber: 'VIKRM1234A',
        consentAccepted: true,
        consentText: 'I consent to DigiLocker identity check for onboarding.',
        consentVersion: 'v1.0',
      })
      .expect(201);
    expect(failInit.body.data.providerSuccess).toBe(false);
    expect(failInit.body.data.providerStatus).toBe('MISMATCH');
    expect(failInit.body.data.manualFallbackEligible).toBe(true);
    expect(failInit.body.data.kycProgressStage).toBe('INCOMPLETE');

    // Trigger Manual Review Fallback -> transitions to UNDER_REVIEW
    const fbRes = await request(app)
      .post('/api/v1/sellers/me/kyc/manual-fallback')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({ remarks: 'Submitted clear PAN PDF for compliance verification' })
      .expect(201);
    expect(fbRes.body.data.kycProgressStage).toBe('UNDER_REVIEW');
    const kycAId = fbRes.body.data.kycPublicId as string;

    // 10. Admin requests corrections / additional info
    await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycAId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'ADDITIONAL_INFO_REQUESTED',
        reason: 'Please upload a clearer address proof matching your PAN.',
      })
      .expect(200);

    const kycInfoRes = await request(app)
      .get('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .expect(200);
    expect(kycInfoRes.body.data.progressTracker.currentStage).toBe('ADDITIONAL_INFO_REQUESTED');
    expect(kycInfoRes.body.data.progressTracker.actionInstructions).toContain('clearer address proof');

    // 6. Seller retries with working authorized KYC provider -> SUBMITTED
    kycAdapter.mode = 'VERIFIED_MATCH';
    const okInit = await request(app)
      .post('/api/v1/sellers/me/kyc/initiate')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .send({
        kycMethod: 'DIGILOCKER',
        aadhaarLast4: '4321',
        panNumber: 'VIKRM1234A',
        consentAccepted: true,
        consentText: 'I consent to DigiLocker identity check for onboarding.',
        consentVersion: 'v1.0',
      })
      .expect(201);
    expect(okInit.body.data.providerSuccess).toBe(true);
    expect(okInit.body.data.kycProgressStage).toBe('SUBMITTED');
    const kycA2Id = okInit.body.data.kycPublicId as string;

    // 8. Admin verifies individual document + approves KYC -> APPROVED + audit logs
    await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycA2Id}/documents/${docPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED', remarks: 'PAN matches verified extract' })
      .expect(200);

    await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycA2Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED', reason: 'Identity & payout validated' })
      .expect(200);

    const kycApproved = await request(app)
      .get('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerA.accessToken}`)
      .expect(200);
    expect(kycApproved.body.data.progressTracker.currentStage).toBe('APPROVED');
    expect(kycApproved.body.data.documents[0].verificationStatus).toBe('VERIFIED');

    // 9. Admin rejection with mandatory reason on Seller B
    const sellerB = await registerAndVerifySeller({
      mobileNumber: '9876530002',
      email: 'sellerb@example.com',
      fullName: 'Rejected Applicant',
    });
    const kycB = await request(app)
      .post('/api/v1/sellers/me/kyc/initiate')
      .set('Authorization', `Bearer ${sellerB.accessToken}`)
      .send({
        kycMethod: 'PAN_GST_VERIFICATION',
        panNumber: 'REJCT1234Z',
        consentAccepted: true,
        consentText: 'Consent for PAN verification check.',
        consentVersion: 'v1.0',
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/admin/ops/kyc/${kycB.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'REJECTED', reason: 'Forged or mismatched PAN document' })
      .expect(200);

    const kycBState = await request(app)
      .get('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerB.accessToken}`)
      .expect(200);
    expect(kycBState.body.data.progressTracker.currentStage).toBe('REJECTED');
    expect(kycBState.body.data.progressTracker.actionInstructions).toContain('Forged or mismatched PAN');

    const auditCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action IN ('KYC_VERIFIED', 'KYC_REJECTED', 'KYC_ADDITIONAL_INFO_REQUESTED', 'KYC_DOCUMENT_VERIFIED')")
      .get() as { cnt: number };
    expect(auditCount.cnt).toBeGreaterThanOrEqual(4);
  });

  it('11. blocks unauthorized access to private KYC documents', async () => {
    const { app } = appBundle;
    const owner = await registerAndVerifySeller({
      mobileNumber: '9876549001',
      email: 'docowner@example.com',
      fullName: 'Doc Owner',
    });
    const intruder = await registerAndVerifySeller({
      mobileNumber: '9876549002',
      email: 'intruder@example.com',
      fullName: 'Intruder Seller',
    });

    const upload = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .field('category', 'KYC')
      .attach('file', Buffer.from('%PDF-1.4\nsecret-doc'), {
        filename: 'private-pan.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const filePublicId = upload.body.data.publicId as string;

    // Another seller requesting signed URL -> 403 FORBIDDEN
    await request(app)
      .post(`/api/v1/files/${filePublicId}/signed-url`)
      .set('Authorization', `Bearer ${intruder.accessToken}`)
      .send({ ttlSeconds: 300 })
      .expect(403);

    // Unauthenticated request -> 401
    await request(app)
      .post(`/api/v1/files/${filePublicId}/signed-url`)
      .send({ ttlSeconds: 300 })
      .expect(401);

    // Tampered download signature -> 403 INVALID_OR_EXPIRED_SIGNATURE
    await request(app)
      .get(`/api/v1/files/${filePublicId}/download?expires=9999999999&sig=tamperedsig`)
      .expect(403);
  });
});
