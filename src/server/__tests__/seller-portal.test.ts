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

describe('Phase 3 Seller Portal Backend Endpoints', () => {
  let db: AppDatabase;
  let tempDir: string;
  let appBundle: ReturnType<typeof createApp>;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-seller-portal-'));
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db);
    appBundle = createApp({
      db,
      config: {
        ...getConfig(),
        nodeEnv: 'test',
        databasePath: ':memory:',
        storageRoot: tempDir,
        adminBootstrapSecret: 'test-bootstrap-secret',
      },
    });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('supports seller dashboard, KYC docs, quote estimation, order/inspection/offer/shipment/payment/PDF flows, support & session revocation', async () => {
    const { app, otpService } = appBundle;

    // 1. Bootstrap Super Admin
    const adminRes = await request(app)
      .post('/api/v1/auth/admin/bootstrap')
      .send({
        mobileNumber: '9880011223',
        email: 'admin@recom.in',
        password: 'SuperSecurePassword#2026',
        employeeCode: 'EMP001',
        bootstrapSecret: 'test-bootstrap-secret',
      });
    expect(adminRes.status).toBe(201);
    const adminToken = adminRes.body.data.accessToken as string;

    // 2. Register & Verify Seller 1 (SHOP) + Seller 2 (for isolation check)
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876500001',
        fullName: 'Patel Mobile Mart',
        sellerCategory: 'SHOP',
        password: 'SellerPassword#123',
      })
      .expect(201);
    const regOtp = otpService.getTestOtp('9876500001', 'REGISTRATION')!;
    const sellerAuth = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: '9876500001', otpCode: regOtp, deviceName: 'Pixel 8 Pro' })
      .expect(200);
    const sellerToken = sellerAuth.body.data.accessToken as string;
    const sellerSessionId = sellerAuth.body.data.sessionId as string;

    await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber: '9876500002',
        fullName: 'Other Seller',
        sellerCategory: 'INDIVIDUAL',
      })
      .expect(201);
    const regOtp2 = otpService.getTestOtp('9876500002', 'REGISTRATION')!;
    const seller2Auth = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber: '9876500002', otpCode: regOtp2 })
      .expect(200);
    const seller2Token = seller2Auth.body.data.accessToken as string;

    // 3. Initial dashboard & preferences
    const dash1 = await request(app)
      .get('/api/v1/sellers/me/dashboard')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(dash1.body.data.seller.sellerCategory).toBe('SHOP');
    expect(dash1.body.data.stats.totalPhonesSubmitted).toBe(0);

    const prefsRes = await request(app)
      .put('/api/v1/sellers/me/preferences')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ smsEnabled: true, emailEnabled: false, pushEnabled: true, whatsappEnabled: true })
      .expect(200);
    expect(prefsRes.body.data.whatsappEnabled).toBe(true);
    expect(prefsRes.body.data.emailEnabled).toBe(false);

    // 4. Upload KYC document & submit KYC
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const uploadRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerToken}`)
      .field('category', 'KYC')
      .attach('file', pngHeader, 'shop_license.png')
      .expect(201);
    const kycFileId = uploadRes.body.data.publicId as string;

    await request(app)
      .post('/api/v1/sellers/me/documents')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ documentType: 'SHOP_LICENSE', filePublicId: kycFileId })
      .expect(201);

    const kycSubmitRes = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: 'DL-SHOP-2026-9988',
        aadhaarLast4: '4321',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize ReCom to verify my identity records for procurement compliance.',
        consentVersion: 'v1.0',
      })
      .expect(201);

    const kycPublicId = kycSubmitRes.body.data.kycPublicId as string;

    // Approve KYC via admin
    await request(app)
      .post(`/api/v1/sellers/kyc/${kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    const kycDetails = await request(app)
      .get('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(kycDetails.body.data.kycStatus).toBe('VERIFIED');
    expect(kycDetails.body.data.documents.length).toBe(1);

    // 5. Add bank account & address
    await request(app)
      .post('/api/v1/sellers/me/bank-accounts')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        accountHolderName: 'Patel Mobile Mart',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        bankName: 'HDFC Bank',
        accountType: 'CURRENT',
        isPrimary: true,
      })
      .expect(201);

    const addrRes = await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        addressType: 'SHOP',
        line1: 'Shop 12, CG Road',
        city: 'Ahmedabad',
        state: 'Gujarat',
        pincode: '380009',
        isPrimary: true,
      })
      .expect(201);
    const pickupAddrId = addrRes.body.data.publicId as string;

    // 6. Catalog lookup & Quote Estimate
    const brands = (await request(app).get('/api/v1/catalog/brands').expect(200)).body.data;
    const models = (await request(app).get(`/api/v1/catalog/brands/${brands[0].publicId}/models`).expect(200)).body.data;
    const variants = (await request(app).get(`/api/v1/catalog/models/${models[0].publicId}/variants`).expect(200)).body.data;
    const variantId = variants[0].publicId as string;

    const estRes = await request(app)
      .post('/api/v1/catalog/estimate')
      .send({
        variantPublicId: variantId,
        declaredConditionGrade: 'B_GOOD',
        screenCondition: 'MINOR_SCRATCHES',
        batteryHealthPct: 83,
      })
      .expect(200);
    expect(estRes.body.data.estimatedPricePaise).toBeGreaterThan(0);
    expect(estRes.body.data.appliedRules.length).toBeGreaterThanOrEqual(2);

    // 7. Register Device (Luhn valid IMEI) & Create Order
    const computeLuhnImei = (prefix14: string) => {
      let sum = 0;
      for (let i = 0; i < 14; i++) {
        let d = Number(prefix14[i]);
        if (i % 2 === 1) {
          d *= 2;
          if (d > 9) d -= 9;
        }
        sum += d;
      }
      return `${prefix14}${(10 - (sum % 10)) % 10}`;
    };
    const devRes = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        brandPublicId: brands[0].publicId,
        modelPublicId: models[0].publicId,
        variantPublicId: variantId,
        imei1: computeLuhnImei('35391510123456'),
        declaredConditionGrade: 'B_GOOD',
        ownershipDeclaration: true,
        boxAvailable: true,
        condition: {
          screenCondition: 'MINOR_SCRATCHES',
          bodyCondition: 'FLAWLESS',
          batteryHealthPct: 83,
          powerOn: true,
          icloudFrpClear: true,
        },
      })
      .expect(201);
    const devicePublicId = devRes.body.data.publicId as string;

    const checkpoints = (await request(app).get('/api/v1/checkpoints').expect(200)).body.data;
    expect(checkpoints[0].operatingHours).toBeTruthy();
    const checkpointPublicId = checkpoints[0].publicId as string;

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        devicePublicIds: [devicePublicId],
        fulfillmentMode: 'CHECKPOINT_DROP',
        pickupAddressPublicId: pickupAddrId,
        assignedCheckpointPublicId: checkpointPublicId,
      })
      .expect(201);
    const orderPublicId = orderRes.body.data.publicId as string;
    const itemPublicId = orderRes.body.data.items[0].itemPublicId as string;

    // 8. Admin issues initial offer -> seller accepts -> creates shipment -> admin receives -> inspects -> approves purchase -> pays
    const offerRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/items/${itemPublicId}/offers`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ offerStage: 'INITIAL', offeredAmountPaise: 5200000, remarks: 'Good condition initial offer' })
      .expect(201);

    await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ decisions: [{ offerPublicId: offerRes.body.data.offerPublicId, decision: 'ACCEPTED' }] })
      .expect(200);

    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        orderPublicId,
        itemPublicIds: [itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId,
      })
      .expect(201);
    const shipmentPublicId = shipRes.body.data.publicId as string;

    const sellerShips = await request(app)
      .get('/api/v1/shipments/me')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(sellerShips.body.data.length).toBe(1);
    expect(sellerShips.body.data[0].trackingEvents.length).toBeGreaterThanOrEqual(1);

    await request(app)
      .post(`/api/v1/shipments/${shipmentPublicId}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        checkpointPublicId,
        items: [{ itemPublicId, packageSealIntact: true, physicalMatch: true }],
      })
      .expect(201);

    await request(app)
      .post('/api/v1/admin/ops/inspections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        itemPublicId,
        checkpointPublicId,
        inspectionStage: 'FINAL_QC',
        physicalGrade: 'B_GOOD',
        displayStatus: 'ORIGINAL_GOOD',
        cameraStatus: 'WORKING',
        networkStatus: 'VERIFIED_5G',
        batteryHealthPct: 83,
        recommendedDeductionPaise: 90000,
        recommendedPricePaise: 5200000,
        imeiMatched: true,
        lockCheckPassed: true,
        status: 'PASSED',
        notes: 'QC passed cleanly',
      })
      .expect(201);

    const detailRes = await request(app)
      .get(`/api/v1/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(detailRes.body.data.assignedCheckpoint.operatingHours).toBeTruthy();
    expect(detailRes.body.data.inspections.length).toBe(1);
    expect(detailRes.body.data.shipments.length).toBe(1);

    const purRes = await request(app)
      .post('/api/v1/purchases/approve')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderPublicId, itemPublicIds: [itemPublicId] })
      .expect(201);
    const purchasePublicId = purRes.body.data.publicId as string;

    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        purchasePublicId,
        paymentMode: 'IMPS',
        amountPaise: 5200000,
        utrNumber: 'UTR9988776655',
        markCompleted: true,
      })
      .expect(201);

    const payList = await request(app)
      .get('/api/v1/payments/me')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(payList.body.data.length).toBe(1);
    expect(payList.body.data[0].utrNumber).toBe('UTR9988776655');
    expect(payList.body.meta.summary.completedTotalPaise).toBe(5200000);

    // 9. Document Generation, Seller List, Sign, Render Content & Valid PDF Binary Download
    const sellerProfile = await request(app)
      .get('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);

    const docGen = await request(app)
      .post('/api/v1/documents/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        templateCode: 'PURCHASE_RECEIPT_V1',
        sellerPublicId: sellerProfile.body.data.publicId,
        orderPublicId,
        purchasePublicId,
        fields: {
          purchaseNumber: purRes.body.data.purchaseNumber,
          totalItems: '1',
          totalAmountInr: '52000.00',
          approvedAt: new Date().toISOString(),
        },
      })
      .expect(201);
    const docPublicId = docGen.body.data.publicId as string;

    const myDocs = await request(app)
      .get('/api/v1/documents/me')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(myDocs.body.data.length).toBeGreaterThanOrEqual(1);
    const createdDoc = myDocs.body.data.find((d: { publicId: string }) => d.publicId === docPublicId);
    expect(createdDoc).toBeDefined();
    expect(createdDoc.orderPublicId).toBe(orderPublicId);

    // Isolation check: Seller 2 cannot read Seller 1's document
    await request(app)
      .get(`/api/v1/documents/${docPublicId}/pdf`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .expect(403);

    await request(app)
      .post(`/api/v1/documents/${docPublicId}/sign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        signatureMethod: 'OTP_E_SIGN',
        signatureReference: 'OTP-SIGN-998811',
        consentText: 'I digitally sign and confirm receipt of procurement payment terms.',
      })
      .expect(200);

    const pdfRes = await request(app)
      .get(`/api/v1/documents/${docPublicId}/pdf`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('utf8').startsWith('%PDF-')).toBe(true);

    // 10. Support ticket & reply + Dashboard summary + Session Revocation
    const tktRes = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        subject: 'Question on invoice',
        category: 'PAYMENT',
        orderPublicId,
        message: 'When will GST invoice copy reflect?',
      })
      .expect(201);
    const ticketId = tktRes.body.data.publicId as string;

    const replyRes = await request(app)
      .post(`/api/v1/support/tickets/${ticketId}/reply`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ messageBody: 'Adding my GST number reference.' })
      .expect(201);
    expect(replyRes.body.data.messages.length).toBe(2);

    const dashFinal = await request(app)
      .get('/api/v1/sellers/me/dashboard')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(dashFinal.body.data.stats.totalPhonesSubmitted).toBe(1);
    expect(dashFinal.body.data.stats.completedPurchases).toBe(1);
    expect(dashFinal.body.data.stats.totalEarnedPaise).toBe(5200000);

    // Revoke session
    await request(app)
      .post(`/api/v1/auth/sessions/${sellerSessionId}/revoke`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
  });
});
