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
import type { CommunicationService } from '../services/communication.service.ts';
import type {
  IEmailProvider,
  IPushProvider,
  ISmsProvider,
  ProviderDeliveryResult,
} from '../services/notification-providers.service.ts';
import type { IOtpProvider, OtpService } from '../services/otp.service.ts';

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

describe('Phase 10: Notification & Customer Support System', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let communicationService: CommunicationService;
  let tempStorageDir: string;

  let pushCalls: Array<{ fcmToken: string; title: string; data?: Record<string, string> }> = [];
  let emailCalls: Array<{ to: string; subject: string; eventType: string }> = [];
  let smsCalls: Array<{ to: string; message: string; eventType: string }> = [];
  let nextPushMode: 'DELIVERED' | 'FAILED' | 'UNREGISTERED' = 'DELIVERED';
  let nextEmailMode: 'DELIVERED' | 'FAILED' = 'DELIVERED';
  let nextSmsMode: 'DELIVERED' | 'FAILED' = 'DELIVERED';

  function makeMockProviders() {
    const pushProvider: IPushProvider = {
      name: 'MOCK_FCM_HTTP_V1',
      isConfigured: () => true,
      getSafeStatus: () => ({ configured: true, provider: 'MOCK_FCM_HTTP_V1', projectId: 'recom-test-fcm' }),
      async sendPush(payload): Promise<ProviderDeliveryResult> {
        pushCalls.push({ fcmToken: payload.fcmToken, title: payload.title, data: payload.data });
        if (nextPushMode === 'UNREGISTERED') {
          return {
            status: 'REJECTED_INVALID_TOKEN',
            providerName: 'MOCK_FCM_HTTP_V1',
            httpStatus: 404,
            errorCode: 'UNREGISTERED',
            errorMessage: 'Requested entity was not found.',
          };
        }
        if (nextPushMode === 'FAILED') {
          return {
            status: 'FAILED',
            providerName: 'MOCK_FCM_HTTP_V1',
            httpStatus: 500,
            errorCode: 'FCM_UNAVAILABLE',
            errorMessage: 'FCM gateway 500 error',
          };
        }
        return {
          status: 'DELIVERED',
          providerName: 'MOCK_FCM_HTTP_V1',
          httpStatus: 200,
          providerMessageId: `projects/recom-test-fcm/messages/msg-${pushCalls.length}`,
        };
      },
    };

    const emailProvider: IEmailProvider = {
      name: 'MOCK_RESEND_EMAIL',
      isConfigured: () => true,
      getSafeStatus: () => ({ configured: true, provider: 'MOCK_RESEND_EMAIL', senderMasked: 'no***@recom.in' }),
      async sendEmail(payload): Promise<ProviderDeliveryResult> {
        emailCalls.push({ to: payload.to, subject: payload.subject, eventType: payload.eventType });
        if (nextEmailMode === 'FAILED') {
          return {
            status: 'FAILED',
            providerName: 'MOCK_RESEND_EMAIL',
            httpStatus: 502,
            errorCode: 'EMAIL_GATEWAY_ERROR',
            errorMessage: 'Upstream email provider unavailable',
          };
        }
        return {
          status: 'DELIVERED',
          providerName: 'MOCK_RESEND_EMAIL',
          httpStatus: 200,
          providerMessageId: `eml-${emailCalls.length}`,
        };
      },
    };

    const smsProvider: ISmsProvider = {
      name: 'MOCK_TWILIO_SMS',
      isConfigured: () => true,
      getSafeStatus: () => ({ configured: true, provider: 'MOCK_TWILIO_SMS', senderMasked: '+91***9999' }),
      async sendSms(payload): Promise<ProviderDeliveryResult> {
        smsCalls.push({ to: payload.to, message: payload.message, eventType: payload.eventType });
        if (nextSmsMode === 'FAILED') {
          return {
            status: 'FAILED',
            providerName: 'MOCK_TWILIO_SMS',
            httpStatus: 503,
            errorCode: 'SMS_REJECTED',
            errorMessage: 'Carrier gateway unavailable',
          };
        }
        return {
          status: 'DELIVERED',
          providerName: 'MOCK_TWILIO_SMS',
          httpStatus: 201,
          providerMessageId: `SM${smsCalls.length}`,
        };
      },
    };

    return { pushProvider, emailProvider, smsProvider };
  }

  function setupApp(withMocks = true, customOtpProvider?: IOtpProvider) {
    const config = {
      ...getConfig(),
      nodeEnv: 'test',
      databasePath: ':memory:',
      storageRoot: tempStorageDir,
      adminBootstrapSecret: 'test-bootstrap-secret-123',
      fcmPrivateKey: '-----BEGIN PRIVATE KEY-----\nSECRET_SHOULD_NOT_LEAK\n-----END PRIVATE KEY-----',
      emailApiKey: 're_secret_should_never_leak',
      smsAuthToken: 'tw_secret_should_never_leak',
    };
    const testDb = openDatabase(':memory:');
    runMigrations(testDb);
    seedDatabase(testDb);
    const created = createApp({
      db: testDb,
      config,
      ...(customOtpProvider ? { otpProvider: customOtpProvider } : {}),
      ...(withMocks ? { notificationProviders: makeMockProviders() } : {}),
    });
    return {
      db: testDb,
      app: created.app,
      otpService: created.otpService,
      communicationService: created.communicationService,
    };
  }

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    pushCalls = [];
    emailCalls = [];
    smsCalls = [];
    nextPushMode = 'DELIVERED';
    nextEmailMode = 'DELIVERED';
    nextSmsMode = 'DELIVERED';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase10-'));
    const env = setupApp(true);
    db = env.db;
    app = env.app;
    otpService = env.otpService;
    communicationService = env.communicationService;
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
        employeeCode: 'EMP-P10-001',
        bootstrapSecret: 'test-bootstrap-secret-123',
      });
    expect(res.status).toBe(201);
    return res.body.data as { accessToken: string; user: { publicId: string } };
  }

  async function registerAndVerifySeller(opts: { mobile: string; email: string; fullName: string }) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: opts.mobile,
        email: opts.email,
        password: 'SellerPassword123!',
        fullName: opts.fullName,
        sellerCategory: 'SHOP',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(opts.mobile, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: opts.mobile, otpCode, deviceId: 'dev-p10', deviceName: 'Seller Pixel 8' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    const meRes = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    return {
      token,
      userPublicId: verify.body.data.user.publicId as string,
      sellerPublicId: meRes.body.data.publicId as string,
    };
  }

  it('never reports fake DELIVERED when push/email/sms providers or OTP gateways are unconfigured, and never leaks secrets', async () => {
    db.close();
    const unconfiguredEnv = setupApp(false);
    db = unconfiguredEnv.db;
    app = unconfiguredEnv.app;
    otpService = unconfiguredEnv.otpService;
    communicationService = unconfiguredEnv.communicationService;

    const admin = await bootstrapSuperAdmin();
    const seller = await registerAndVerifySeller({
      mobile: '+919876501001',
      email: 'truthful@seller.in',
      fullName: 'Truthful Delivery Seller',
    });

    // Register a device token for the seller
    await request(app)
      .post('/api/v1/notifications/push-tokens')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ fcmToken: 'fcm_device_token_unconfigured_test_123456', platform: 'ANDROID', deviceName: 'Pixel' })
      .expect(201);

    // Trigger truthful multi-channel dispatch when providers are not configured
    const dispatchRes = await request(app)
      .post('/api/v1/admin/ops/notifications/test-dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        targetUserPublicId: seller.userPublicId,
        title: 'Gateway Verification',
        body: 'Testing unconfigured provider status reporting.',
      })
      .expect(201);

    const deliveries = dispatchRes.body.data.deliveries as Array<{ channel: string; status: string }>;
    const pushLog = deliveries.find((d) => d.channel === 'PUSH');
    const emailLog = deliveries.find((d) => d.channel === 'EMAIL');
    const smsLog = deliveries.find((d) => d.channel === 'SMS');

    expect(pushLog?.status).toBe('SKIPPED_UNCONFIGURED');
    expect(emailLog?.status).toBe('SKIPPED_UNCONFIGURED');
    expect(smsLog?.status).toBe('SKIPPED_UNCONFIGURED');

    // Console OTP must also be logged as SKIPPED_UNCONFIGURED (never DELIVERED)
    const delivAudit = await request(app)
      .get('/api/v1/admin/ops/notifications/deliveries?limit=50')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const otpAudit = (delivAudit.body.data as Array<{ eventType: string; deliveryStatus: string }>).find(
      (r) => r.eventType === 'OTP_REGISTRATION'
    );
    expect(otpAudit?.deliveryStatus).toBe('SKIPPED_UNCONFIGURED');

    // Provider readiness endpoint must expose status only and zero secrets
    const provStatusRes = await request(app)
      .get('/api/v1/admin/ops/notifications/providers-status')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const rawJson = JSON.stringify(provStatusRes.body);
    expect(rawJson).not.toContain('SECRET_SHOULD_NOT_LEAK');
    expect(rawJson).not.toContain('re_secret_should_never_leak');
    expect(rawJson).not.toContain('tw_secret_should_never_leak');
  });

  it('handles FCM token registration, verified receipts, HTTP failure logs, and automatic deactivation on UNREGISTERED', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerAndVerifySeller({
      mobile: '+919876501002',
      email: 'fcm@seller.in',
      fullName: 'FCM Test Seller',
    });

    const regTok = await request(app)
      .post('/api/v1/notifications/push-tokens')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        fcmToken: 'fcm_live_android_token_abcdef1234567890',
        platform: 'ANDROID',
        deviceId: 'pixel-9-pro',
        deviceName: 'Pixel 9 Pro',
        appVersion: '2.1.0',
      })
      .expect(201);
    const tokenPublicId = regTok.body.data.publicId as string;

    // 1. Verified DELIVERED
    const okRes = await request(app)
      .post('/api/v1/admin/ops/notifications/test-dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ targetUserPublicId: seller.userPublicId, title: 'FCM Ok', body: 'Hello device', channels: ['PUSH'] })
      .expect(201);
    expect(okRes.body.data.deliveries.find((d: { channel: string }) => d.channel === 'PUSH')?.status).toBe('DELIVERED');

    // 2. HTTP 500 -> FAILED
    nextPushMode = 'FAILED';
    const failRes = await request(app)
      .post('/api/v1/admin/ops/notifications/test-dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ targetUserPublicId: seller.userPublicId, title: 'FCM Fail', body: 'Gateway error', channels: ['PUSH'] })
      .expect(201);
    expect(failRes.body.data.deliveries.find((d: { channel: string }) => d.channel === 'PUSH')?.status).toBe('FAILED');

    // 3. UNREGISTERED -> REJECTED_INVALID_TOKEN and auto-deactivates stale token
    nextPushMode = 'UNREGISTERED';
    const unregRes = await request(app)
      .post('/api/v1/admin/ops/notifications/test-dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ targetUserPublicId: seller.userPublicId, title: 'FCM Unreg', body: 'Stale token', channels: ['PUSH'] })
      .expect(201);
    expect(unregRes.body.data.deliveries.find((d: { channel: string }) => d.channel === 'PUSH')?.status).toBe(
      'REJECTED_INVALID_TOKEN'
    );

    const tokenList = await request(app)
      .get('/api/v1/notifications/push-tokens')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const foundToken = (tokenList.body.data as Array<{ publicId: string; isActive: boolean; lastDeliveryStatus: string }>).find(
      (t) => t.publicId === tokenPublicId
    );
    expect(foundToken?.isActive).toBe(false);
    expect(foundToken?.lastDeliveryStatus).toBe('REJECTED_INVALID_TOKEN');

    // Re-registering reactivates, then DELETE unregisters cleanly
    await request(app)
      .post('/api/v1/notifications/push-tokens')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ fcmToken: 'fcm_live_android_token_abcdef1234567890', platform: 'ANDROID' })
      .expect(201);
    await request(app)
      .delete(`/api/v1/notifications/push-tokens/${tokenPublicId}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
  });

  it('dispatches all 17 lifecycle notifications + security alert, and supports Notification Centre filters & mark-all-read', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerAndVerifySeller({
      mobile: '+919876501003',
      email: 'lifecycle@seller.in',
      fullName: 'Lifecycle Test Seller',
    });
    const otherSeller = await registerAndVerifySeller({
      mobile: '+919876501004',
      email: 'other@seller.in',
      fullName: 'Isolated Other Seller',
    });

    await request(app)
      .post('/api/v1/notifications/push-tokens')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ fcmToken: 'fcm_lifecycle_device_token_12345678', platform: 'ANDROID' })
      .expect(201);

    // Seed seller profile + address + bank account + KYC reject then approve
    await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        panNumber: 'ABCDE1234F',
        business: {
          businessName: 'Lifecycle Mobiles',
          businessType: 'PROPRIETORSHIP',
          gstApplicable: true,
          gstin: '29ABCDE1234F1Z5',
        },
      })
      .expect(200);
    await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        addressType: 'PICKUP',
        line1: '100 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        isPrimary: true,
      })
      .expect(201);
    const bankRes = await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        payoutMethod: 'BANK',
        accountHolderName: 'Lifecycle Test Seller',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0000001',
        bankName: 'HDFC Bank',
        accountType: 'CURRENT',
        isPrimary: true,
      })
      .expect(201);
    const bankAccountPublicId = bankRes.body.data.publicId as string;

    // 2. KYC_SUBMITTED
    const kycFile = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${seller.token}`)
      .field('category', 'KYC')
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'pan.png', contentType: 'image/png' })
      .expect(201);
    const kyc1 = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-TEST-001',
        aadhaarLast4: '4321',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification.',
        consentVersion: 'v1.0',
        panDocumentFileId: kycFile.body.data.publicId,
      })
      .expect(201);

    // 3. KYC_REJECTED
    await request(app)
      .post(`/api/v1/sellers/kyc/${kyc1.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ decision: 'REJECTED', rejectionReason: 'Upload clearer PAN image' })
      .expect(200);

    // Re-submit & 4. KYC_APPROVED
    const kyc2 = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-TEST-002',
        aadhaarLast4: '4321',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification.',
        consentVersion: 'v1.0',
        panDocumentFileId: kycFile.body.data.publicId,
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/sellers/kyc/${kyc2.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    // Create device & 5. ORDER_CREATED
    const brandsRes = await request(app).get('/api/v1/catalog/brands').expect(200);
    const brandPublicId = brandsRes.body.data[0].publicId as string;
    const modelsRes = await request(app).get(`/api/v1/catalog/brands/${brandPublicId}/models`).expect(200);
    const modelPublicId = modelsRes.body.data[0].publicId as string;
    const varsRes = await request(app).get(`/api/v1/catalog/models/${modelPublicId}/variants`).expect(200);
    const variantPublicId = varsRes.body.data[0].publicId as string;

    const devPhoto = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${seller.token}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'device.png', contentType: 'image/png' })
      .expect(201);

    const imei1 = computeLuhnImei('35461109000100');
    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        brandPublicId,
        modelPublicId,
        variantPublicId,
        imei1,
        serialNumber: 'SN-P10-001',
        declaredConditionGrade: 'B_GOOD',
        expectedPricePaise: 4200000,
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
      })
      .expect(201);
    const devicePublicId = devRes.body.data.publicId as string;
    await request(app)
      .post(`/api/v1/devices/${devicePublicId}/images`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ imageType: 'FRONT', filePublicId: devPhoto.body.data.publicId })
      .expect(201);

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        submissionType: 'SINGLE',
        fulfillmentMode: 'CHECKPOINT_DROP',
        devicePublicIds: [devicePublicId],
      })
      .expect(201);
    const orderPublicId = orderRes.body.data.publicId as string;
    const itemPublicId = orderRes.body.data.items[0].itemPublicId as string;

    await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/transition`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ toStatus: 'UNDER_INITIAL_REVIEW', reason: 'Queued for desktop valuation' })
      .expect(200);

    // 6. INITIAL_OFFER_SENT
    const initOfferRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        offerStage: 'INITIAL',
        offeredAmountPaise: 4000000,
        reason: 'Preliminary desktop valuation',
        validHours: 48,
      })
      .expect(201);
    const initOfferId = initOfferRes.body.data.offerPublicId as string;

    // 8. REVISED_OFFER_SENT via clarification response
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/${initOfferId}/clarify`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ message: 'Device includes original box & charger; please review offer.' })
      .expect(200);

    const detailAfterClr = await request(app)
      .get(`/api/v1/admin/ops/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const clrId = detailAfterClr.body.data.clarifications[0].publicId as string;

    const respondClr = await request(app)
      .post(`/api/v1/orders/clarifications/${clrId}/respond`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        responseText: 'Reviewed accessories; revising preliminary offer.',
        revisedOfferAmountPaise: 3900000,
      })
      .expect(200);
    const revisedOfferId = respondClr.body.data.revisedOffer.offerPublicId as string;

    // 7. OFFER_ACCEPTED (revised initial offer)
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ decisions: [{ offerPublicId: revisedOfferId, decision: 'ACCEPTED' }] })
      .expect(200);

    // 9. DISPATCH_AUTHORIZED
    await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/authorize-dispatch`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ notes: 'Ready for drop-off' })
      .expect(200);

    // 10. CHECKPOINT_ASSIGNED
    const cpRes = await request(app).get('/api/v1/checkpoints').expect(200);
    const checkpointPublicId = cpRes.body.data[0].publicId as string;
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/select-checkpoint`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ checkpointPublicId })
      .expect(200);

    // 11. SHIPMENT_UPDATED & 12. DEVICE_RECEIVED
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId,
      })
      .expect(201);
    const shipmentPublicId = shipRes.body.data.publicId as string;

    await request(app)
      .post(`/api/v1/shipments/${shipmentPublicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId,
        packageCondition: 'INTACT',
        items: [{ itemPublicId, packageSealIntact: true, physicalMatch: true, recordedImei1: imei1 }],
      })
      .expect(201);

    // 13. INSPECTION_RESULT
    await request(app)
      .post('/api/v1/inspections')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        itemPublicId,
        checkpointPublicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'B_GOOD',
        functionalChecklist: { display: true, battery: true },
        verifiedImei1: imei1,
        imeiMatched: true,
        lockCheckPassed: true,
        recommendedPricePaise: 3850000,
        status: 'PASSED',
      })
      .expect(201);

    // 14. FINAL_OFFER_SENT
    const finalOfferRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        offerStage: 'POST_INSPECTION',
        offeredAmountPaise: 3850000,
        reason: 'Final valuation after checkpoint physical QC',
        validHours: 48,
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ decisions: [{ offerPublicId: finalOfferRes.body.data.offerPublicId, decision: 'ACCEPTED' }] })
      .expect(200);

    // Generate doc -> 17. DOCUMENT_AVAILABLE
    const genDocRes = await request(app)
      .post('/api/v1/admin/ops/documents/generate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        documentType: 'SELLER_DECLARATION',
        orderPublicId,
      })
      .expect(201);
    const declDocId = genDocRes.body.data.publicId as string;

    // 15. PURCHASE_COMPLETED & 16. PAYMENT_UPDATED
    const purchaseRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] })
      .expect(201);

    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        purchasePublicId: purchaseRes.body.data.publicId,
        bankAccountPublicId,
        paymentMode: 'IMPS',
        amountPaise: purchaseRes.body.data.totalAmountPaise,
        utrNumber: 'UTR2026P10TEST999',
        markCompleted: true,
      })
      .expect(201);

    // 18. ACCOUNT_SECURITY_ALERT (password reset)
    await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ mobileNumber: '+919876501003', purpose: 'PASSWORD_RESET' })
      .expect(200);
    const resetOtp = otpService.getTestOtp('+919876501003', 'PASSWORD_RESET')!;
    await request(app)
      .post('/api/v1/auth/password/reset-confirm')
      .send({ mobileNumber: '+919876501003', otpCode: resetOtp, newPassword: 'NewSellerPassword123!' })
      .expect(200);

    // Password reset revokes prior active sessions; log back in with the new password
    const reloginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ mobileNumber: '+919876501003', password: 'NewSellerPassword123!' })
      .expect(200);
    seller.token = reloginRes.body.data.accessToken as string;

    // Flush async dispatches deterministically
    await communicationService.flushPendingDispatches();

    // Verify all 17 lifecycle event_types (+ ACCOUNT_SECURITY_ALERT) are recorded in notifications
    const notifRes = await request(app)
      .get('/api/v1/notifications?page=1&limit=100')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);

    const items = notifRes.body.data as Array<{
      publicId: string;
      eventType: string;
      deepLink: string;
      category: string;
      isRead: boolean;
    }>;
    const eventTypes = new Set(items.map((i) => i.eventType));

    const required17Events = [
      'REGISTRATION_COMPLETED',
      'KYC_SUBMITTED',
      'KYC_REJECTED',
      'KYC_APPROVED',
      'ORDER_CREATED',
      'INITIAL_OFFER_SENT',
      'OFFER_ACCEPTED',
      'REVISED_OFFER_SENT',
      'DISPATCH_AUTHORIZED',
      'CHECKPOINT_ASSIGNED',
      'SHIPMENT_UPDATED',
      'DEVICE_RECEIVED',
      'INSPECTION_RESULT',
      'FINAL_OFFER_SENT',
      'PURCHASE_COMPLETED',
      'PAYMENT_UPDATED',
      'DOCUMENT_AVAILABLE',
    ];
    for (const ev of required17Events) {
      expect(eventTypes.has(ev), `Expected lifecycle event ${ev} to be dispatched`).toBe(true);
    }
    expect(eventTypes.has('ACCOUNT_SECURITY_ALERT')).toBe(true);

    // Verify deep links exist
    const orderNotif = items.find((i) => i.eventType === 'ORDER_CREATED');
    expect(orderNotif?.deepLink).toBe(`/orders/${orderPublicId}`);
    const docNotif = items.find(
      (i) => i.eventType === 'DOCUMENT_AVAILABLE' && i.deepLink === `/documents/${declDocId}`
    );
    expect(docNotif?.deepLink).toBe(`/documents/${declDocId}`);

    // Verify external push, email, and SMS channels were actually invoked and logged DELIVERED
    expect(pushCalls.length).toBeGreaterThan(5);
    expect(emailCalls.length).toBeGreaterThan(10);
    expect(smsCalls.length).toBeGreaterThan(10);

    // Category filter & unreadOnly
    const kycOnly = await request(app)
      .get('/api/v1/notifications?category=KYC&unreadOnly=true')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect((kycOnly.body.data as Array<{ category: string }>).every((n) => n.category === 'KYC')).toBe(true);
    expect(kycOnly.body.meta.unreadCount).toBeGreaterThan(0);

    // Cross-seller notification isolation
    const firstNotifId = items[0].publicId;
    await request(app)
      .post(`/api/v1/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${otherSeller.token}`)
      .expect(404);

    // Mark single read, then mark all remaining read
    await request(app)
      .post(`/api/v1/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);

    const markAll = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({})
      .expect(200);
    expect(markAll.body.data.markedCount).toBeGreaterThan(0);

    const afterReadAll = await request(app)
      .get('/api/v1/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(afterReadAll.body.meta.unreadCount).toBe(0);
    expect(afterReadAll.body.data.length).toBe(0);
  });

  it('supports full Seller & Admin Support Desk workflows with categories, order linking, validated attachments, staff assignment, internal notes, and resolution notes', async () => {
    const admin = await bootstrapSuperAdmin();
    const sellerA = await registerAndVerifySeller({
      mobile: '+919876501010',
      email: 'supportA@seller.in',
      fullName: 'Support Seller Alpha',
    });
    const sellerB = await registerAndVerifySeller({
      mobile: '+919876501011',
      email: 'supportB@seller.in',
      fullName: 'Support Seller Beta',
    });

    // Check categories catalog covers all required Phase 10 domains
    const catRes = await request(app).get('/api/v1/support/categories').expect(200);
    const catCodes = (catRes.body.data as Array<{ code: string }>).map((c) => c.code);
    for (const reqCat of [
      'REGISTRATION',
      'KYC',
      'SELL_ORDERS',
      'PRICING',
      'COURIER',
      'INSPECTION',
      'PAYMENT',
      'DOCUMENTS',
      'OTHER',
    ]) {
      expect(catCodes).toContain(reqCat);
    }

    // Complete KYC & create an order for sellerA so we can link a ticket to it
    const kycFile = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .field('category', 'KYC')
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'panA.png', contentType: 'image/png' })
      .expect(201);
    const kycRes = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-SUP-A-01',
        aadhaarLast4: '8888',
        panNumber: 'ABCDE8888F',
        consentText: 'I authorize identity verification.',
        consentVersion: 'v1.0',
        panDocumentFileId: kycFile.body.data.publicId,
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/sellers/kyc/${kycRes.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    const brandsRes = await request(app).get('/api/v1/catalog/brands').expect(200);
    const brandPublicId = brandsRes.body.data[0].publicId as string;
    const modelsRes = await request(app).get(`/api/v1/catalog/brands/${brandPublicId}/models`).expect(200);
    const modelPublicId = modelsRes.body.data[0].publicId as string;
    const varsRes = await request(app).get(`/api/v1/catalog/models/${modelPublicId}/variants`).expect(200);
    const variantPublicId = varsRes.body.data[0].publicId as string;

    const devPhotoA = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'devA.png', contentType: 'image/png' })
      .expect(201);
    const devA = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({
        brandPublicId,
        modelPublicId,
        variantPublicId,
        imei1: computeLuhnImei('35461109000222'),
        declaredConditionGrade: 'A_MINT',
        ownershipDeclaration: true,
        condition: {
          displayCondition: 'ORIGINAL',
          touchCondition: 'WORKING',
          batteryCondition: 'GOOD',
          bodyGrade: 'EXCELLENT',
          powerOn: true,
          icloudFrpClear: true,
        },
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/devices/${devA.body.data.publicId}/images`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({ imageType: 'FRONT', filePublicId: devPhotoA.body.data.publicId })
      .expect(201);

    const addrA = await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({
        addressType: 'PICKUP',
        line1: '42 Residency Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        isPrimary: true,
      })
      .expect(201);

    const orderA = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({
        submissionType: 'SINGLE',
        fulfillmentMode: 'COURIER_PICKUP',
        pickupAddressPublicId: addrA.body.data.publicId,
        devicePublicIds: [devA.body.data.publicId],
      })
      .expect(201);
    const orderAPublicId = orderA.body.data.publicId as string;

    // Cross-seller order linking must be rejected (403)
    await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${sellerB.token}`)
      .send({
        subject: 'Trying to access other order',
        category: 'SELL_ORDERS',
        orderPublicId: orderAPublicId,
        message: 'Should be blocked by ownership check',
      })
      .expect(403);

    // Upload an initial evidence image by sellerA, then create order-linked ticket
    const evidenceFile = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .field('category', 'SUPPORT_ATTACHMENT')
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'box-photo.png', contentType: 'image/png' })
      .expect(201);

    const ticketRes = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({
        subject: 'Courier pickup slot confirmation needed',
        category: 'COURIER',
        priority: 'HIGH',
        orderPublicId: orderAPublicId,
        message: 'Please share AWB pickup window for my sell order.',
        attachmentFileIds: [evidenceFile.body.data.publicId],
      })
      .expect(201);
    const ticketPublicId = ticketRes.body.data.publicId as string;
    expect(ticketRes.body.data.orderPublicId).toBe(orderAPublicId);
    expect(ticketRes.body.data.attachments.length).toBe(1);

    // Upload direct multipart attachment to ticket; reject invalid executable payload
    await request(app)
      .post(`/api/v1/support/tickets/${ticketPublicId}/attachments`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .attach('file', Buffer.from('MZ_FAKE_BINARY_PAYLOAD'), { filename: 'malware.exe', contentType: 'application/octet-stream' })
      .expect(400);

    const extraAtt = await request(app)
      .post(`/api/v1/support/tickets/${ticketPublicId}/attachments`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .attach('file', SAMPLE_PNG_BUFFER, { filename: 'label.png', contentType: 'image/png' })
      .expect(201);

    // Cross-seller access to ticket detail & attachment download must be blocked (403)
    await request(app)
      .get(`/api/v1/support/tickets/${ticketPublicId}`)
      .set('Authorization', `Bearer ${sellerB.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/support/tickets/${ticketPublicId}/attachments/${extraAtt.body.data.filePublicId}/download`)
      .set('Authorization', `Bearer ${sellerB.token}`)
      .expect(403);

    // SellerA can download their attachment
    const dlSeller = await request(app)
      .get(`/api/v1/support/tickets/${ticketPublicId}/attachments/${extraAtt.body.data.filePublicId}/download`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .expect(200);
    expect(dlSeller.headers['content-type']).toBe('image/png');

    // Admin Support Desk: filter, assign staff, add internal note, upload staff-only internal file, reply publicly, and resolve
    const staffList = await request(app)
      .get('/api/v1/admin/ops/staff')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const adminPublicId = staffList.body.data[0].adminPublicId as string;

    const adminSearch = await request(app)
      .get(`/api/v1/admin/ops/support?category=COURIER&search=${encodeURIComponent('Courier pickup')}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect((adminSearch.body.data as Array<{ publicId: string }>).some((t) => t.publicId === ticketPublicId)).toBe(true);

    const assignRes = await request(app)
      .patch(`/api/v1/admin/ops/support/${ticketPublicId}/assign`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ assignedAdminPublicId: adminPublicId })
      .expect(200);
    expect(assignRes.body.data.status).toBe('IN_PROGRESS');

    // Internal note (must stay hidden from seller)
    await request(app)
      .post(`/api/v1/admin/ops/support/${ticketPublicId}/reply`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        messageBody: 'INTERNAL: Verified courier hub has spare pickup riders at 4 PM.',
        isInternalNote: true,
      })
      .expect(201);

    // Public staff reply moving status to WAITING_SELLER
    await request(app)
      .post(`/api/v1/admin/ops/support/${ticketPublicId}/reply`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        messageBody: 'Pickup scheduled for 4 PM today. Please confirm availability.',
        isInternalNote: false,
        nextStatus: 'WAITING_SELLER',
      })
      .expect(201);

    // Seller sees public staff reply, never internal note
    const sellerDetail = await request(app)
      .get(`/api/v1/support/tickets/${ticketPublicId}`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .expect(200);
    const sellerMessages = sellerDetail.body.data.messages as Array<{ messageBody: string; isInternalNote: boolean }>;
    expect(sellerMessages.some((m) => m.messageBody.includes('INTERNAL:'))).toBe(false);
    expect(sellerMessages.some((m) => m.messageBody.includes('Pickup scheduled for 4 PM today'))).toBe(true);

    // Admin sees both internal and public messages
    const adminDetail = await request(app)
      .get(`/api/v1/admin/ops/support/${ticketPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(
      (adminDetail.body.data.messages as Array<{ messageBody: string }>).some((m) => m.messageBody.includes('INTERNAL:'))
    ).toBe(true);

    // Seller replies back -> transitions WAITING_SELLER back to OPEN
    await request(app)
      .post(`/api/v1/support/tickets/${ticketPublicId}/reply`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({ messageBody: 'Confirmed, I will be ready at the shop.' })
      .expect(201);

    // Admin resolves & closes ticket with resolution notes
    const resolveRes = await request(app)
      .patch(`/api/v1/admin/ops/support/${ticketPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        status: 'RESOLVED',
        priority: 'MEDIUM',
        resolutionNotes: 'Pickup completed on schedule and seller confirmed handover.',
      })
      .expect(200);
    expect(resolveRes.body.data.status).toBe('RESOLVED');
    expect(resolveRes.body.data.resolutionNotes).toBe('Pickup completed on schedule and seller confirmed handover.');

    await request(app)
      .patch(`/api/v1/admin/ops/support/${ticketPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    // Seller cannot reply once ticket is CLOSED
    await request(app)
      .post(`/api/v1/support/tickets/${ticketPublicId}/reply`)
      .set('Authorization', `Bearer ${sellerA.token}`)
      .send({ messageBody: 'Trying to reopen closed ticket directly' })
      .expect(400);
  });
});
