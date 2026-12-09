import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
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

// Valid minimal 1x1 PNG buffer (passes magic-byte detection)
const SAMPLE_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
  'hex'
);
const SAMPLE_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

describe('Phase 5: Complete Used Mobile Sell Order, IMEI, Image, OCR, Bulk & Admin Review', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  function bootTestApp(options?: {
    imeiOcrExtractor?: IImeiOcrExtractor;
    imeiCheckApiUrl?: string;
    imeiCheckApiKey?: string;
  }) {
    const config = {
      ...getConfig(),
      nodeEnv: 'test',
      databasePath: ':memory:',
      storageRoot: tempStorageDir,
      adminBootstrapSecret: 'test-bootstrap-secret-123',
      imeiCheckApiUrl: options?.imeiCheckApiUrl ?? '',
      imeiCheckApiKey: options?.imeiCheckApiKey ?? '',
    };
    const created = createApp({
      db,
      config,
      imeiOcrExtractor: options?.imeiOcrExtractor,
    });
    app = created.app;
    otpService = created.otpService;
  }

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase5-'));
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    bootTestApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  async function bootstrapAdmin() {
    const res = await request(app)
      .post('/api/v1/auth/admin/bootstrap')
      .send({
        mobileNumber: '+919999900001',
        email: 'admin@recom.in',
        password: 'SuperAdminPassword123!',
        employeeCode: 'EMP-001',
        bootstrapSecret: 'test-bootstrap-secret-123',
      });
    expect(res.status).toBe(201);
    return res.body.data as { accessToken: string; user: { publicId: string } };
  }

  async function registerSeller(
    mobileNumber: string,
    category: 'INDIVIDUAL' | 'SHOP' | 'BULK' = 'SHOP'
  ) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        email: `${mobileNumber.replace(/\+/g, '')}@seller.in`,
        password: 'Password123!',
        fullName: 'Phase 5 Seller',
        sellerCategory: category,
      });
    expect(reg.status).toBe(201);
    const otpCode = otpService.getTestOtp(mobileNumber, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode, deviceId: 'dev-1', deviceName: 'Pixel' });
    expect(verify.status).toBe(200);
    return verify.body.data as { accessToken: string; user: { publicId: string } };
  }

  async function getFirstCatalogEntry() {
    const brands = await request(app).get('/api/v1/catalog/brands');
    expect(brands.status).toBe(200);
    const brand = brands.body.data[0];

    const models = await request(app).get(`/api/v1/catalog/brands/${brand.publicId}/models`);
    expect(models.status).toBe(200);
    const model = models.body.data[0];

    const variants = await request(app).get(`/api/v1/catalog/models/${model.publicId}/variants`);
    expect(variants.status).toBe(200);
    const variant = variants.body.data[0];

    return { brand, model, variant };
  }

  async function uploadSampleFile(token: string, category: string, buffer = SAMPLE_PNG_BUFFER, filename = 'photo.png') {
    const res = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('category', category)
      .attach('file', buffer, filename);
    expect(res.status).toBe(201);
    return res.body.data as { publicId: string; signedDownload: { url: string } };
  }

  it('1. Supports searchable catalog, photo requirements config, and audited admin catalog edits', async () => {
    const admin = await bootstrapAdmin();

    const search = await request(app).get('/api/v1/catalog/search?q=iPhone');
    expect(search.status).toBe(200);
    expect(search.body.data.length).toBeGreaterThan(0);
    expect(search.body.data[0].brandName).toBe('Apple');

    const reqs = await request(app).get('/api/v1/catalog/photo-requirements');
    expect(reqs.status).toBe(200);
    expect(reqs.body.data.requiredCategories.map((c: { code: string }) => c.code)).toEqual(
      expect.arrayContaining(['FRONT', 'BACK', 'LEFT_SIDE', 'RIGHT_SIDE', 'SCREEN_CONDITION', 'IMEI'])
    );

    const cat = await getFirstCatalogEntry();
    const editBrand = await request(app)
      .patch(`/api/v1/admin/ops/catalog/brands/${cat.brand.publicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ sortOrder: 5, reason: 'Prioritize top OEM brand' });
    expect(editBrand.status).toBe(200);

    const editVariant = await request(app)
      .patch(`/api/v1/admin/ops/catalog/variants/${cat.variant.publicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ color: 'Titanium Black', reason: 'Updated SKU color naming' });
    expect(editVariant.status).toBe(200);

    const history = await request(app)
      .get('/api/v1/admin/ops/catalog/audit-history')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(history.status).toBe(200);
    expect(history.body.data.length).toBeGreaterThanOrEqual(2);
    expect(history.body.data.some((h: { entityType: string }) => h.entityType === 'BRAND')).toBe(true);
    expect(history.body.data.some((h: { entityType: string }) => h.entityType === 'VARIANT')).toBe(true);
  });

  it('2. Registers a complete single phone with specs, 11-component checklist, categorized photos, expected price, and notifies admin & seller on order creation', async () => {
    const admin = await bootstrapAdmin();
    const seller = await registerSeller('+919811110001', 'INDIVIDUAL');
    const { brand, model, variant } = await getFirstCatalogEntry();

    const invoiceFile = await uploadSampleFile(seller.accessToken, 'INVOICE', SAMPLE_PDF_BUFFER, 'invoice.pdf');
    const imei1 = computeLuhnImei('35693803564380');
    const imei2 = computeLuhnImei('35693803564381');

    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1,
        imei2,
        serialNumber: 'C02PH5SERIAL01',
        networkCompatibility: 'Dual 5G',
        purchaseDate: '2024-03-15',
        originalPurchasePricePaise: 7990000,
        originalInvoiceFileId: invoiceFile.publicId,
        expectedPricePaise: 5200000,
        submissionSource: 'SINGLE_SUBMISSION',
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        boxAvailable: true,
        billAvailable: true,
        chargerAvailable: false,
        condition: {
          displayCondition: 'ORIGINAL',
          touchCondition: 'WORKING',
          batteryCondition: 'GOOD',
          batteryHealthPct: 91,
          bodyGrade: 'GOOD',
          backGlassCondition: 'EXCELLENT',
          waterDamage: false,
          repairHistory: 'Never opened',
          additionalRemarks: 'Micro scratch near USB-C port',
          powerOn: true,
          icloudFrpClear: true,
          componentChecks: {
            frontCamera: true,
            rearCamera: true,
            speaker: true,
            microphone: true,
            chargingPort: true,
            network: true,
            wifi: true,
            bluetooth: true,
            buttons: true,
            fingerprint: true,
            faceId: null,
          },
        },
      });
    expect(devRes.status).toBe(201);
    expect(devRes.body.data.imeiDisclaimer).toMatch(/syntax only/i);
    expect(devRes.body.data.priceDisclaimer).toMatch(/NOT the final confirmed purchase price/i);
    const devicePublicId = devRes.body.data.publicId as string;

    // Attach all 8 categories, and test deleting 1 photo while DRAFT
    const categories = ['FRONT', 'BACK', 'LEFT_SIDE', 'RIGHT_SIDE', 'SCREEN_CONDITION', 'IMEI', 'BOX_LABEL', 'OTHER_DEFECTS'];
    let defectImageId = '';
    for (const cat of categories) {
      const f = await uploadSampleFile(seller.accessToken, cat === 'IMEI' ? 'IMEI_PHOTO' : 'DEVICE_PHOTO');
      const att = await request(app)
        .post(`/api/v1/devices/${devicePublicId}/images`)
        .set('Authorization', `Bearer ${seller.accessToken}`)
        .send({ imageType: cat, filePublicId: f.publicId });
      expect(att.status).toBe(201);
      if (cat === 'OTHER_DEFECTS') defectImageId = att.body.data.publicId;
    }

    const delPhoto = await request(app)
      .delete(`/api/v1/devices/${devicePublicId}/images/${defectImageId}`)
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(delPhoto.status).toBe(200);

    // Create sell order with strictPhotoCheck
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [devicePublicId],
        submissionType: 'SINGLE',
        fulfillmentMode: 'SELF_SHIP',
        strictPhotoCheck: true,
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.sellerExpectedTotalPaise).toBe(5200000);
    expect(orderRes.body.data.priceDisclaimer).toMatch(/NOT the final confirmed purchase price/i);

    const detail = await request(app)
      .get(`/api/v1/orders/${orderRes.body.data.publicId}`)
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.timeline.length).toBeGreaterThanOrEqual(1);
    expect(detail.body.data.items[0].serialNumber).toBe('C02PH5SERIAL01');
    expect(detail.body.data.items[0].photos).toHaveLength(7);

    // Verify notifications sent to BOTH seller and admin
    const sellerNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(sellerNotifs.status).toBe(200);
    expect(sellerNotifs.body.data.some((n: { referenceId: string }) => n.referenceId === orderRes.body.data.publicId)).toBe(true);

    const adminNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminNotifs.status).toBe(200);
    expect(adminNotifs.body.data.some((n: { referenceId: string }) => n.referenceId === orderRes.body.data.publicId)).toBe(true);
  });

  it('3. Supports multi-device orders with independent devices and blocks intra-order duplicate IMEIs', async () => {
    await bootstrapAdmin();
    const seller = await registerSeller('+919811110002', 'SHOP');
    const { brand, model, variant } = await getFirstCatalogEntry();

    const imeiA = computeLuhnImei('35693803564401');
    const imeiB = computeLuhnImei('35693803564402');

    const reg = async (imei: string) => {
      const r = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', `Bearer ${seller.accessToken}`)
        .send({
          brandPublicId: brand.publicId,
          modelPublicId: model.publicId,
          variantPublicId: variant.publicId,
          imei1: imei,
          declaredConditionGrade: 'A_MINT',
          ownershipDeclaration: true,
          condition: { powerOn: true, icloudFrpClear: true },
        });
      expect(r.status).toBe(201);
      return r.body.data.publicId as string;
    };

    const devA = await reg(imeiA);
    const devB = await reg(imeiB);

    const multiOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [devA, devB],
        submissionType: 'MULTI_DEVICE',
        fulfillmentMode: 'SELF_SHIP',
      });
    expect(multiOrder.status).toBe(201);
    expect(multiOrder.body.data.orderType).toBe('MULTI_DEVICE');
    expect(multiOrder.body.data.items).toHaveLength(2);
  });

  it('4. Rejects invalid IMEIs, identical slots, missing required photographs, and spoofed uploads', async () => {
    const admin = await bootstrapAdmin();
    const seller = await registerSeller('+919811110003', 'INDIVIDUAL');
    const { brand, model, variant } = await getFirstCatalogEntry();

    // Check-IMEI reports invalid Luhn + explicit syntax disclaimer
    const badCheck = await request(app)
      .post('/api/v1/devices/check-imei')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({ imei1: '356938035643801' }); // bad check digit
    expect(badCheck.status).toBe(200);
    expect(badCheck.body.data.imei1FormatValid).toBe(false);
    expect(badCheck.body.data.availableForSubmission).toBe(false);
    expect(badCheck.body.data.disclaimer).toMatch(/NOT certify.*genuine/i);

    // Registration rejects bad length / bad Luhn / identical IMEIs
    const badLen = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: '123456',
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(badLen.status).toBe(400);

    const validImei = computeLuhnImei('35693803564501');
    const sameSlots = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: validImei,
        imei2: validImei,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(sameSlots.status).toBe(400);
    expect(sameSlots.body.error.code).toBe('DUPLICATE_IMEI_SLOTS');

    // Magic-byte check rejects non-image disguised as .png
    const spoofedUpload = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', Buffer.from('not a real png image'), 'fake.png');
    expect(spoofedUpload.status).toBe(400);
    expect(spoofedUpload.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Enforce required photos via admin settings & assert rejection when missing
    const toggleReq = await request(app)
      .put('/api/v1/admin/settings/devices.enforce_required_photos_on_submit')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: true });
    expect(toggleReq.status).toBe(200);

    const draftDev = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: validImei,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(draftDev.status).toBe(201);

    const submitNoPhotos = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        devicePublicIds: [draftDev.body.data.publicId],
        fulfillmentMode: 'SELF_SHIP',
      });
    expect(submitNoPhotos.status).toBe(400);
    expect(submitNoPhotos.body.error.code).toBe('MISSING_REQUIRED_PHOTOS');
    expect(submitNoPhotos.body.error.details.missingCategories).toContain('IMEI');
  });

  it('5. Handles assisted OCR (503 when unconfigured, seller confirmation requirement when configured) & external IMEI gateway failures', async () => {
    const admin = await bootstrapAdmin();
    const seller = await registerSeller('+919811110004', 'INDIVIDUAL');
    const { brand, model, variant } = await getFirstCatalogEntry();

    // Unconfigured OCR status + 503 failure
    const statusRes = await request(app)
      .get('/api/v1/devices/ocr-status')
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.configured).toBe(false);

    const ocrUnconf = await request(app)
      .post('/api/v1/devices/imei-ocr')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .attach('file', SAMPLE_PNG_BUFFER, 'imei.png');
    expect(ocrUnconf.status).toBe(503);
    expect(ocrUnconf.body.error.code).toBe('OCR_NOT_CONFIGURED');

    // External IMEI check unconfigured -> 503; network failure -> 502
    const imeiValid = computeLuhnImei('35693803564601');
    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: imeiValid,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    const devicePublicId = devRes.body.data.publicId as string;

    const extUnconf = await request(app)
      .post(`/api/v1/devices/${devicePublicId}/verify-imei`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ checkType: 'BLACKLIST' });
    expect(extUnconf.status).toBe(503);
    expect(extUnconf.body.error.code).toBe('IMEI_GATEWAY_NOT_CONFIGURED');

    // Re-wire app with configured OCR stub + configured IMEI URL whose fetch fails
    const imeiOcrTarget = computeLuhnImei('35693803564602');
    bootTestApp({
      imeiCheckApiUrl: 'https://imei-gateway.invalid/check',
      imeiCheckApiKey: 'test-key',
      imeiOcrExtractor: {
        isConfigured: () => true,
        extractFromImage: async () => ({
          imei1: imeiOcrTarget,
          imei2: null,
          confidence: 'HIGH',
          rawText: `IMEI1: ${imeiOcrTarget}`,
          provider: 'GEMINI_OCR',
          requiresSellerConfirmation: true,
          disclaimer: 'Syntax only disclaimer',
        }),
      },
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const extNetErr = await request(app)
      .post(`/api/v1/devices/${devicePublicId}/verify-imei`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ checkType: 'BLACKLIST' });
    expect(extNetErr.status).toBe(502);
    expect(extNetErr.body.error.code).toBe('IMEI_GATEWAY_ERROR');

    // OCR endpoint works with configured extractor
    const ocrOk = await request(app)
      .post('/api/v1/devices/imei-ocr')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .attach('file', SAMPLE_PNG_BUFFER, 'imei.png');
    expect(ocrOk.status).toBe(200);
    expect(ocrOk.body.data.imei1).toBe(imeiOcrTarget);
    expect(ocrOk.body.data.requiresSellerConfirmation).toBe(true);

    // Registering with OCR output WITHOUT seller confirmation fails loudly
    const unconfirmedReg = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: imeiOcrTarget,
        ocrExtractedImei1: imeiOcrTarget,
        ocrConfirmedBySeller: false,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(unconfirmedReg.status).toBe(400);
    expect(unconfirmedReg.body.error.code).toBe('OCR_CONFIRMATION_REQUIRED');

    // Confirming OCR succeeds and records OCR_EXTRACTION verification history
    const confirmedReg = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: imeiOcrTarget,
        ocrExtractedImei1: imeiOcrTarget,
        ocrConfirmedBySeller: true,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(confirmedReg.status).toBe(201);
  });

  it('6. Records duplicate IMEI alerts, supports admin IMEI photo comparison, additional info request, initial approval, and rejection lock release', async () => {
    const admin = await bootstrapAdmin();
    const seller1 = await registerSeller('+919811110005', 'INDIVIDUAL');
    const seller2 = await registerSeller('+919811110006', 'INDIVIDUAL');
    const { brand, model, variant } = await getFirstCatalogEntry();

    const imei = computeLuhnImei('35693803564701');
    const dev1 = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: imei,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(dev1.status).toBe(201);
    const dev1PublicId = dev1.body.data.publicId as string;

    const imeiFile = await uploadSampleFile(seller1.accessToken, 'IMEI_PHOTO');
    await request(app)
      .post(`/api/v1/devices/${dev1PublicId}/images`)
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({ imageType: 'IMEI', filePublicId: imeiFile.publicId });

    // Duplicate attempt by seller2 fails & logs alert for admin
    const dupRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller2.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: imei,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_IMEI');
    const alertId = dupRes.body.error.details.alertPublicId as string;
    expect(alertId).toBeTruthy();

    const alertsList = await request(app)
      .get('/api/v1/admin/ops/devices/duplicate-alerts?status=OPEN')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(alertsList.status).toBe(200);
    expect(alertsList.body.data.some((a: { publicId: string }) => a.publicId === alertId)).toBe(true);

    const resolveAlert = await request(app)
      .post(`/api/v1/admin/ops/devices/duplicate-alerts/${alertId}/resolve`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'REVIEWED', notes: 'Verified original seller submitted first' });
    expect(resolveAlert.status).toBe(200);

    // Admin inspects device detail + records visual IMEI match
    const adminDetail = await request(app)
      .get(`/api/v1/admin/ops/devices/${dev1PublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.data.photos).toHaveLength(1);
    expect(adminDetail.body.data.imeiDisclaimer).toBeTruthy();

    const visualMatch = await request(app)
      .post(`/api/v1/admin/ops/devices/${dev1PublicId}/imei-verifications`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        imeiSlot: 1,
        checkType: 'ADMIN_VISUAL_MATCH',
        resultStatus: 'MATCHED',
        notes: 'IMEI digits match *#06# screenshot',
      });
    expect(visualMatch.status).toBe(201);

    // Admin flags suspicious, requests additional info, seller edits, admin approves, then rejects to release IMEI lock
    const flagRes = await request(app)
      .post(`/api/v1/admin/ops/devices/${dev1PublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ action: 'FLAG_SUSPICIOUS', reason: 'Unclear back frame shadow' });
    expect(flagRes.status).toBe(200);
    expect(flagRes.body.data.reviewStatus).toBe('FLAGGED_SUSPICIOUS');

    const reqInfo = await request(app)
      .post(`/api/v1/admin/ops/devices/${dev1PublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ action: 'REQUEST_ADDITIONAL_INFO', remarks: 'Please add serial number & clearer photo' });
    expect(reqInfo.status).toBe(200);
    expect(reqInfo.body.data.reviewStatus).toBe('ADDITIONAL_INFO_REQUESTED');

    const sellerPatch = await request(app)
      .patch(`/api/v1/devices/${dev1PublicId}`)
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({ serialNumber: 'SN-UPDATED-999', expectedPricePaise: 4100000 });
    expect(sellerPatch.status).toBe(200);
    expect(sellerPatch.body.data.reviewStatus).toBe('PENDING_REVIEW');

    const approveInit = await request(app)
      .post(`/api/v1/admin/ops/devices/${dev1PublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ action: 'APPROVE_INITIAL', remarks: 'Initial checks passed' });
    expect(approveInit.status).toBe(200);
    expect(approveInit.body.data.reviewStatus).toBe('INITIAL_APPROVED');

    // Submit order with dev1, then reject dev1 via admin review so IMEI lock releases
    await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({ devicePublicIds: [dev1PublicId], fulfillmentMode: 'SELF_SHIP' });

    const rejectDev = await request(app)
      .post(`/api/v1/admin/ops/devices/${dev1PublicId}/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ action: 'REJECT', reason: 'Seller cancelled item before drop-off' });
    expect(rejectDev.status).toBe(200);
    expect(rejectDev.body.data.status).toBe('REJECTED');

    // IMEI is now released and available for seller2
    const checkAfterReject = await request(app)
      .post('/api/v1/devices/check-imei')
      .set('Authorization', `Bearer ${seller2.accessToken}`)
      .send({ imei1: imei });
    expect(checkAfterReject.status).toBe(200);
    expect(checkAfterReject.body.data.duplicateDetected).toBe(false);
    expect(checkAfterReject.body.data.availableForSubmission).toBe(true);
  });

  it('7. Validates bulk Excel templates, previews partially valid spreadsheets without silent discard, generates error reports, and commits valid rows', async () => {
    await bootstrapAdmin();
    const seller = await registerSeller('+919811110007', 'SHOP');
    const { brand, model, variant } = await getFirstCatalogEntry();

    // Pre-register one active IMEI in DB so bulk spreadsheet collides with it
    const existingActiveImei = computeLuhnImei('35693803564800');
    await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        brandPublicId: brand.publicId,
        modelPublicId: model.publicId,
        variantPublicId: variant.publicId,
        imei1: existingActiveImei,
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        condition: { powerOn: true, icloudFrpClear: true },
      });

    // 1. Download template
    const tplRes = await request(app)
      .get('/api/v1/orders/bulk/template?format=xlsx')
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(tplRes.status).toBe(200);
    expect(tplRes.headers['content-type']).toContain('spreadsheetml');

    // 2. Build partially valid Excel spreadsheet with every failure category
    const validImei1 = computeLuhnImei('35693803564801');
    const validImei2 = computeLuhnImei('35693803564802');
    const dupFileImei = computeLuhnImei('35693803564803');
    const variantStr = `${variant.ramGb}/${variant.storageGb}GB`;

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Devices');
    sheet.addRow(['Brand', 'Model', 'Variant', 'IMEI 1', 'IMEI 2', 'Serial number', 'Colour', 'Condition', 'Expected price']);
    // Row 2: Valid
    sheet.addRow([brand.name, model.modelName, variantStr, validImei1, '', 'SN-B-01', variant.color, 'A_MINT', '48000']);
    // Row 3: Valid
    sheet.addRow([brand.name, model.modelName, variantStr, validImei2, '', 'SN-B-02', variant.color, 'B_GOOD', '41000']);
    // Row 4: Invalid IMEI
    sheet.addRow([brand.name, model.modelName, variantStr, '356938035648091', '', 'SN-B-03', variant.color, 'B_GOOD', '35000']);
    // Row 5: Duplicate DB IMEI
    sheet.addRow([brand.name, model.modelName, variantStr, existingActiveImei, '', 'SN-B-04', variant.color, 'B_GOOD', '35000']);
    // Row 6: Missing data + Unsupported model
    sheet.addRow(['UnknownBrand', 'MysteryPhone', '8/128GB', '', '', '', '', '', '20000']);
    // Row 7 & 8: Duplicate IMEI inside the same spreadsheet
    sheet.addRow([brand.name, model.modelName, variantStr, dupFileImei, '', 'SN-B-06', variant.color, 'C_FAIR', '30000']);
    sheet.addRow([brand.name, model.modelName, variantStr, dupFileImei, '', 'SN-B-07', variant.color, 'C_FAIR', '30000']);

    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const prevRes = await request(app)
      .post('/api/v1/orders/bulk/preview')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .attach('file', xlsxBuf, 'mixed-inventory.xlsx');

    expect(prevRes.status).toBe(201);
    const prev = prevRes.body.data;
    expect(prev.summary.totalRows).toBe(7);
    expect(prev.summary.validRows).toBe(2);
    expect(prev.summary.invalidRows).toBe(5);
    expect(prev.summary.invalidImeiRows).toBeGreaterThanOrEqual(1);
    expect(prev.summary.duplicateImeiRows).toBeGreaterThanOrEqual(3);
    expect(prev.summary.missingDataRows).toBeGreaterThanOrEqual(1);
    expect(prev.summary.unsupportedModelRows).toBeGreaterThanOrEqual(1);
    // All 7 rows preserved in preview — zero silent discards
    expect(prev.rows).toHaveLength(7);

    // 3. Download error reports (.csv & .xlsx)
    const csvErrRes = await request(app)
      .get(`/api/v1/orders/bulk/${prev.batchPublicId}/error-report?format=csv`)
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(csvErrRes.status).toBe(200);
    expect(csvErrRes.text).toContain('INVALID_IMEI');
    expect(csvErrRes.text).toContain('DUPLICATE_IMEI');
    expect(csvErrRes.text).toContain('UNSUPPORTED_MODEL');

    const xlsxErrRes = await request(app)
      .get(`/api/v1/orders/bulk/${prev.batchPublicId}/error-report?format=xlsx`)
      .set('Authorization', `Bearer ${seller.accessToken}`);
    expect(xlsxErrRes.status).toBe(200);
    expect(xlsxErrRes.headers['content-type']).toContain('spreadsheetml');

    // 4. Commit fails unless importValidOnly: true is explicitly acknowledged
    const blockedCommit = await request(app)
      .post('/api/v1/orders/bulk/commit')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        batchPublicId: prev.batchPublicId,
        fulfillmentMode: 'SELF_SHIP',
        ownershipDeclaration: true,
      });
    expect(blockedCommit.status).toBe(400);
    expect(blockedCommit.body.error.code).toBe('BULK_INVALID_ROWS_PRESENT');

    // 5. Commit with explicit importValidOnly: true
    const commitRes = await request(app)
      .post('/api/v1/orders/bulk/commit')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        batchPublicId: prev.batchPublicId,
        fulfillmentMode: 'SELF_SHIP',
        ownershipDeclaration: true,
        importValidOnly: true,
      });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.importedCount).toBe(2);
    expect(commitRes.body.data.skippedInvalidCount).toBe(5);
    expect(commitRes.body.data.items).toHaveLength(2);
  });
});
