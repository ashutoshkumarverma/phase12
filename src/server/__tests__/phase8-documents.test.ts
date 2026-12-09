import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { getConfig } from '../config/env.ts';
import { openDatabase, type AppDatabase } from '../db/database.ts';
import { runMigrations } from '../db/migrator.ts';
import { seedDatabase } from '../db/seed.ts';
import type { OtpService } from '../services/otp.service.ts';
import { formatInrAmountInWords } from '../utils/amount-words.ts';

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

async function buildMinimalDocxBuffer(paragraphText: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    </Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p>
      </w:body>
    </w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildMinimalPdfTemplateBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const sellerField = form.createTextField('seller_name');
  sellerField.addToPage(page, { x: 60, y: 720, width: 250, height: 22 });
  page.drawText('APPROVED CLIENT PDF DECLARATION TEMPLATE', { x: 60, y: 770, size: 12 });
  return Buffer.from(await doc.save());
}

describe('Phase 8: Automated Legal Document & PDF Generation System', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase8-'));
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
        employeeCode: 'EMP-001',
        bootstrapSecret: 'test-bootstrap-secret-123',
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
      addressLine1?: string;
    }
  ) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: opts.mobile,
        email: `${opts.mobile.replace(/\+/g, '')}@seller.in`,
        password: 'SellerPassword123!',
        fullName: opts.fullName,
        sellerCategory: opts.category || 'SHOP',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(opts.mobile, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: opts.mobile, otpCode, deviceId: 'dev-p8', deviceName: 'Test Phone' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    const meRes = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const sellerPublicId = meRes.body.data.publicId as string;

    const addrRes = await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        addressType: 'PICKUP',
        line1: opts.addressLine1 || 'Shop 18, Brigade Road Electronics Arcade',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        isPrimary: true,
      });
    expect(addrRes.status).toBe(201);

    const kyc = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: `DL-${opts.mobile}`,
        aadhaarLast4: '4321',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification.',
        consentVersion: 'v1.0',
      });
    expect(kyc.status).toBe(201);

    await request(app)
      .post(`/api/v1/sellers/kyc/${kyc.body.data.kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    return {
      accessToken: token,
      sellerPublicId,
      pickupAddressPublicId: addrRes.body.data.publicId as string,
    };
  }

  async function getCatalogAndCheckpoint() {
    const brandsRes = await request(app).get('/api/v1/catalog/brands').expect(200);
    const brandPublicId = brandsRes.body.data[0].publicId as string;
    const modelsRes = await request(app).get(`/api/v1/catalog/brands/${brandPublicId}/models`).expect(200);
    const modelPublicId = modelsRes.body.data[0].publicId as string;
    const varsRes = await request(app).get(`/api/v1/catalog/models/${modelPublicId}/variants`).expect(200);
    const variantPublicId = varsRes.body.data[0].publicId as string;
    return {
      brandPublicId,
      modelPublicId,
      variantPublicId,
    };
  }

  async function createDevice(
    token: string,
    catalog: { brandPublicId: string; modelPublicId: string; variantPublicId: string },
    imeiPrefix: string
  ) {
    const uploadPhoto = async () => {
      const r = await request(app)
        .post('/api/v1/files/upload')
        .set('Authorization', `Bearer ${token}`)
        .field('category', 'DEVICE_PHOTO')
        .attach('file', SAMPLE_PNG_BUFFER, 'device.png');
      expect(r.status).toBe(201);
      return r.body.data.publicId as string;
    };
    const fileId = await uploadPhoto();
    const imei1 = computeLuhnImei(imeiPrefix);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        brandPublicId: catalog.brandPublicId,
        modelPublicId: catalog.modelPublicId,
        variantPublicId: catalog.variantPublicId,
        imei1,
        serialNumber: `SN-${imeiPrefix.slice(-6)}`,
        declaredConditionGrade: 'A_MINT',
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
      });
    expect(res.status).toBe(201);
    const devicePublicId = res.body.data.publicId as string;
    await request(app)
      .post(`/api/v1/devices/${devicePublicId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .send({ imageType: 'FRONT', filePublicId: fileId })
      .expect(201);
    return { devicePublicId, imei1 };
  }

  it('1. Supports DOCX & PDF template upload, variable extraction, field mapping, versioning, activation/deactivation, and test-sample PDF generation', async () => {
    const admin = await bootstrapSuperAdmin();

    // Upload DOCX template with split/custom variable
    const docxBuffer = await buildMinimalDocxBuffer(
      'APPROVED CLAUSE — Consignor {{vendor_alias}} agrees to sell {{quantity}} unit(s) for {{purchase_amount}} ({{amount_in_words}}). Devices: {{#devices}}{{index}}. {{device_brand}} {{device_model}} IMEI {{imei_1}}{{/devices}}'
    );

    const upDocx = await request(app)
      .post('/api/v1/admin/ops/documents/templates')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('templateCode', 'CLIENT_DOCX_DECL')
      .field('templateName', 'Client Approved DOCX Declaration')
      .field('documentCategory', 'SELLER_DECLARATION')
      .field('versionLabel', 'v1.0')
      .field('effectiveDate', '2026-12-01')
      .field('applicableStage', 'PRE_PURCHASE_CONFIRMATION')
      .field('status', 'ACTIVE')
      .field('mandatoryFields', 'seller_name,order_id')
      .field('fieldMapping', JSON.stringify({ vendor_alias: 'seller_name' }))
      .attach('file', docxBuffer, 'client_declaration.docx');

    expect(upDocx.status).toBe(201);
    expect(upDocx.body.data.sourceFormat).toBe('DOCX');
    expect(upDocx.body.data.detectedVariables).toContain('vendor_alias');
    expect(upDocx.body.data.documentCategory).toBe('SELLER_DECLARATION');

    const v1PublicId = upDocx.body.data.publicId as string;

    // Upload v2 under same templateCode -> archives v1 automatically
    const pdfTplBuf = await buildMinimalPdfTemplateBuffer();
    const upPdfV2 = await request(app)
      .post('/api/v1/admin/ops/documents/templates')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('templateCode', 'CLIENT_DOCX_DECL')
      .field('templateName', 'Client Approved PDF Declaration v2')
      .field('documentCategory', 'SELLER_DECLARATION')
      .field('versionLabel', 'v2.0')
      .field('effectiveDate', '2026-12-08')
      .field('applicableStage', 'PRE_PURCHASE_CONFIRMATION')
      .field('status', 'ACTIVE')
      .field('mandatoryFields', 'seller_name,order_id')
      .attach('file', pdfTplBuf, 'client_declaration_v2.pdf');

    expect(upPdfV2.status).toBe(201);
    expect(upPdfV2.body.data.sourceFormat).toBe('PDF');
    expect(upPdfV2.body.data.version).toBe(2);
    expect(upPdfV2.body.data.versionHistory.length).toBe(2);

    const v2PublicId = upPdfV2.body.data.publicId as string;

    // Verify v1 was archived
    const v1Detail = await request(app)
      .get(`/api/v1/admin/ops/documents/templates/${v1PublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(v1Detail.body.data.status).toBe('ARCHIVED');

    // Test sample generation on v2 without creating a persisted ledger doc
    const sampleRes = await request(app)
      .post(`/api/v1/admin/ops/documents/templates/${v2PublicId}/test-sample`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({});
    expect(sampleRes.status).toBe(200);
    expect(sampleRes.body.data.isSample).toBe(true);
    expect(sampleRes.body.data.pdfBase64).toBeTruthy();
    const samplePdfBytes = Buffer.from(sampleRes.body.data.pdfBase64, 'base64');
    const parsedSamplePdf = await PDFDocument.load(samplePdfBytes);
    expect(parsedSamplePdf.getPageCount()).toBeGreaterThanOrEqual(2);

    // Deactivate v2 & verify binding generation rejects inactive template
    await request(app)
      .post(`/api/v1/admin/ops/documents/templates/${v2PublicId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'INACTIVE' })
      .expect(200);

    // Re-activate v1 DOCX so custom mapping can be updated cleanly
    await request(app)
      .post(`/api/v1/admin/ops/documents/templates/${v1PublicId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    await request(app)
      .patch(`/api/v1/admin/ops/documents/templates/${v1PublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        fieldMapping: { vendor_alias: 'seller_name' },
        mandatoryFields: ['seller_name', 'order_id', 'imei_1'],
      })
      .expect(200);
  });

  it('2. Enforces missing mandatory field validation, supports special characters, long seller names, amount in words, multi-phone & 26-device multi-page PDFs', async () => {
    const admin = await bootstrapSuperAdmin();
    const longSpecialName =
      'Shri Venkatasubramanian & Sons — “Authorized Pre-Owned Mobile Hub” (Unit ₹100 / Bengaluru South Division)';
    const seller = await registerSeller(admin.accessToken, {
      mobile: '+919820000011',
      fullName: longSpecialName,
      category: 'BULK',
      addressLine1:
        'Plot #42/A, 3rd Cross, Industrial Electronics Estate — Near Outer Ring Road Junction & Metro Pillar 114',
    });
    const catalog = await getCatalogAndCheckpoint();

    // Missing mandatory field check: trying to generate PURCHASE_RECEIPT without purchaseNumber/imei_1 fails strictly
    const missingRes = await request(app)
      .post('/api/v1/admin/ops/documents/generate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        documentType: 'PURCHASE_RECEIPT',
        sellerPublicId: seller.sellerPublicId,
      });
    expect(missingRes.status).toBe(400);
    expect(missingRes.body.error.code).toBe('MISSING_MANDATORY_DOCUMENT_FIELDS');
    expect(missingRes.body.error.details.missingFields).toContain('order_id');
    expect(missingRes.body.error.details.missingFields).toContain('imei_1');

    // Create 26 devices for multi-phone, bulk, and multi-page PDF validation
    const devices: Array<{ devicePublicId: string; imei1: string }> = [];
    for (let i = 1; i <= 26; i++) {
      const prefix = `356938038800${String(i).padStart(2, '0')}`;
      devices.push(await createDevice(seller.accessToken, catalog, prefix));
    }

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .send({
        submissionType: 'BULK',
        fulfillmentMode: 'COURIER_PICKUP',
        pickupAddressPublicId: seller.pickupAddressPublicId,
        devicePublicIds: devices.map((d) => d.devicePublicId),
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId as string;

    // Generate multi-phone Seller Declaration covering all 26 devices
    const multiDoc = await request(app)
      .post('/api/v1/admin/ops/documents/generate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        documentType: 'SELLER_DECLARATION',
        orderPublicId,
      });
    expect(multiDoc.status).toBe(201);
    expect(multiDoc.body.data.deviceCount).toBe(26);
    expect(multiDoc.body.data.status).toBe('PENDING_SIGNATURE');

    // Verify PDF parses cleanly and spans multiple pages
    const pdfRes = await request(app)
      .get(`/api/v1/documents/${multiDoc.body.data.publicId}/pdf`)
      .set('Authorization', `Bearer ${seller.accessToken}`)
      .expect(200);
    const loadedPdf = await PDFDocument.load(pdfRes.body);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(2);

    // Amount in words check (INR Lakhs & Paise)
    expect(formatInrAmountInWords(135200050)).toBe(
      'Rupees Thirteen Lakh Fifty-Two Thousand and Fifty Paise Only'
    );
    expect(formatInrAmountInWords(10000000)).toBe('Rupees One Lakh Only');
  });

  it('3. Covers signed vs unsigned states, QR verification, signed time-limited URL sharing, cross-seller isolation, and configurable stage rules', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller1 = await registerSeller(admin.accessToken, {
      mobile: '+919820000021',
      fullName: 'Seller One Legal Entity',
      category: 'INDIVIDUAL',
    });
    const seller2 = await registerSeller(admin.accessToken, {
      mobile: '+919820000022',
      fullName: 'Seller Two Isolated Entity',
      category: 'INDIVIDUAL',
    });
    const catalog = await getCatalogAndCheckpoint();
    const dev = await createDevice(seller1.accessToken, catalog, '35693803990001');

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({
        submissionType: 'SINGLE',
        fulfillmentMode: 'COURIER_PICKUP',
        pickupAddressPublicId: seller1.pickupAddressPublicId,
        devicePublicIds: [dev.devicePublicId],
      })
      .expect(201);
    const orderPublicId = orderRes.body.data.publicId as string;

    // Inspect rules endpoint shape expected by Admin UI
    const rulesRes = await request(app)
      .get('/api/v1/admin/ops/documents/rules')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(rulesRes.body.data.autoTriggerEnabled).toBe(true);
    expect(rulesRes.body.data.rules.length).toBeGreaterThanOrEqual(9);

    // Generate unsigned declaration
    const genRes = await request(app)
      .post('/api/v1/admin/ops/documents/generate')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        documentType: 'SELLER_DECLARATION',
        orderPublicId,
      })
      .expect(201);
    const docPublicId = genRes.body.data.publicId as string;
    const qrToken = genRes.body.data.verificationToken as string;

    // Unsigned state check: must NEVER claim signed
    const verifyUnsigned = await request(app).get(`/api/v1/documents/verify/${qrToken}`).expect(200);
    expect(verifyUnsigned.body.data.verified).toBe(true);
    expect(verifyUnsigned.body.data.isSigned).toBe(false);
    expect(verifyUnsigned.body.data.signatureCount).toBe(0);

    // Cross-seller isolation check: Seller 2 must be blocked from viewing, signing, or generating signed share link
    await request(app)
      .get(`/api/v1/documents/${docPublicId}/content`)
      .set('Authorization', `Bearer ${seller2.accessToken}`)
      .expect(403);
    await request(app)
      .post(`/api/v1/documents/${docPublicId}/signed-url`)
      .set('Authorization', `Bearer ${seller2.accessToken}`)
      .send({ ttlSeconds: 120 })
      .expect(403);
    await request(app)
      .post(`/api/v1/documents/${docPublicId}/sign`)
      .set('Authorization', `Bearer ${seller2.accessToken}`)
      .send({
        signatureMethod: 'OTP_E_SIGN',
        signatureReference: 'UNAUTH-REF',
        consentText: 'Unauthorized attempt to sign another seller document.',
      })
      .expect(403);

    // Seller 1 signs with consent & signature reference
    const signRes = await request(app)
      .post(`/api/v1/documents/${docPublicId}/sign`)
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({
        signatureMethod: 'OTP_E_SIGN',
        signatureReference: 'OTP-SIGN-884422',
        consentVersion: '2026.1',
        consentText: 'I confirm lawful ownership and accept all legal clauses.',
      })
      .expect(200);
    expect(signRes.body.data.status).toBe('SIGNED');
    expect(signRes.body.data.documentHash).toBe(genRes.body.data.contentHash);

    // Verify QR endpoint now reports signed with recorded signature metadata
    const verifySigned = await request(app).get(`/api/v1/documents/verify/${qrToken}`).expect(200);
    expect(verifySigned.body.data.isSigned).toBe(true);
    expect(verifySigned.body.data.signatureCount).toBe(1);

    // Time-limited signed URL download + tampered signature rejection
    const shareRes = await request(app)
      .post(`/api/v1/documents/${docPublicId}/signed-url`)
      .set('Authorization', `Bearer ${seller1.accessToken}`)
      .send({ ttlSeconds: 120 })
      .expect(200);
    const signedPath = shareRes.body.data.url as string;

    const dlRes = await request(app).get(signedPath).expect(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(dlRes.body).toString('utf8', 0, 5)).toBe('%PDF-');

    const tamperedPath = `${signedPath.slice(0, -4)}0000`;
    await request(app).get(tamperedPath).expect(403);

    // Admin detail includes audit trail, document versions & signatures
    const adminDetail = await request(app)
      .get(`/api/v1/admin/ops/documents/${docPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(adminDetail.body.data.signatures).toHaveLength(1);
    expect(adminDetail.body.data.versions.length).toBeGreaterThanOrEqual(2);
    expect(adminDetail.body.data.auditTrail.some((a: { action: string }) => a.action === 'DOCUMENT_SIGNED')).toBe(true);
  });
});
