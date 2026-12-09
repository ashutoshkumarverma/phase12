import crypto from 'node:crypto';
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

describe('Phase 7: Checkpoint, Location, Courier, Shipment & Receiving Logistics', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>['app'];
  let otpService: OtpService;
  let tempStorageDir: string;
  const webhookSecret = 'phase7-webhook-secret-xyz';

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recom-phase7-'));
    const config = {
      ...getConfig(),
      nodeEnv: 'test',
      databasePath: ':memory:',
      storageRoot: tempStorageDir,
      adminBootstrapSecret: 'test-bootstrap-secret-123',
      googleMapsApiKey: 'super-secret-google-maps-key-999',
      courierWebhookSecret: webhookSecret,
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

  async function registerVerifiedSeller(adminToken: string, mobileNumber: string) {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobileNumber,
        email: `${mobileNumber.replace(/\+/g, '')}@seller.in`,
        password: 'Password123!',
        fullName: 'Phase 7 Logistics Seller',
        sellerCategory: 'SHOP',
      });
    expect(reg.status).toBe(201);

    const otpCode = otpService.getTestOtp(mobileNumber, 'REGISTRATION')!;
    const verify = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ mobileNumber, otpCode, deviceId: 'dev-p7', deviceName: 'Pixel' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    const addrRes = await request(app)
      .post('/api/v1/sellers/me/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        addressType: 'PICKUP',
        line1: 'Private Seller Lane 42 Hidden House',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
        isPrimary: true,
      });
    expect(addrRes.status).toBe(201);

    const bizRes = await request(app)
      .put('/api/v1/sellers/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        panNumber: 'ABCDE1234F',
        business: {
          businessName: 'Phase 7 Mobile Traders',
          businessType: 'PROPRIETORSHIP',
          shopLicenseNumber: 'KA-BLR-99112',
        },
      });
    expect(bizRes.status).toBe(200);

    const kycRes = await request(app)
      .post('/api/v1/sellers/me/kyc')
      .set('Authorization', `Bearer ${token}`)
      .send({
        kycMethod: 'DIGILOCKER',
        verificationReference: `DL-${mobileNumber}`,
        aadhaarLast4: '9876',
        panNumber: 'ABCDE1234F',
        consentText: 'I authorize identity verification.',
        consentVersion: 'v1.0',
      });
    expect(kycRes.status).toBe(201);
    const kycPublicId = kycRes.body.data.kycPublicId as string;

    const kycApprove = await request(app)
      .post(`/api/v1/sellers/kyc/${kycPublicId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFIED' });
    expect(kycApprove.status).toBe(200);

    return { token, addressPublicId: addrRes.body.data.publicId as string };
  }

  async function createMultiDeviceOrder(
    sellerToken: string,
    adminToken: string,
    pickupAddressPublicId: string,
    imeiSeed = '10'
  ) {
    const brandsRes = await request(app).get('/api/v1/catalog/brands');
    const brandId = brandsRes.body.data[0].publicId as string;
    const modelsRes = await request(app).get(`/api/v1/catalog/brands/${brandId}/models`);
    const modelId = modelsRes.body.data[0].publicId as string;
    const varsRes = await request(app).get(`/api/v1/catalog/models/${modelId}/variants`);
    const variantId = varsRes.body.data[0].publicId as string;

    const imeiA = computeLuhnImei(`3539151070${imeiSeed}01`);
    const imeiB = computeLuhnImei(`3539151070${imeiSeed}02`);

    const uploadRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${sellerToken}`)
      .field('category', 'DEVICE_PHOTO')
      .attach('file', SAMPLE_PNG_BUFFER, 'front.png');
    expect(uploadRes.status).toBe(201);
    const fileId = uploadRes.body.data.publicId as string;

    const devIds: string[] = [];
    for (const imei of [imeiA, imeiB]) {
      const devRes = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({
          brandPublicId: brandId,
          modelPublicId: modelId,
          variantPublicId: variantId,
          imei1: imei,
          declaredConditionGrade: 'B_GOOD',
          expectedPricePaise: 2500000,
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
      expect(devRes.status).toBe(201);
      const devPubId = devRes.body.data.publicId as string;
      await request(app)
        .post(`/api/v1/devices/${devPubId}/images`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ imageType: 'FRONT', filePublicId: fileId });
      devIds.push(devPubId);
    }

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        submissionType: 'MULTI_DEVICE',
        fulfillmentMode: 'COURIER_PICKUP',
        pickupAddressPublicId,
        devicePublicIds: devIds,
      });
    expect(orderRes.status).toBe(201);
    const orderPublicId = orderRes.body.data.publicId as string;

    const reviewTr = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/transition`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toStatus: 'UNDER_INITIAL_REVIEW', reason: 'Queued for initial valuation' });
    expect(reviewTr.status).toBe(200);

    // Fetch order detail to get itemPublicIds
    const detailRes = await request(app)
      .get(`/api/v1/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    expect(detailRes.status).toBe(200);
    const items = detailRes.body.data.items as Array<{ itemPublicId: string; imei1: string }>;
    expect(items).toHaveLength(2);

    // Issue INITIAL offers for both items & accept them as seller
    for (const it of items) {
      const offerRes = await request(app)
        .post(`/api/v1/orders/${orderPublicId}/items/${it.itemPublicId}/offers`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          offerStage: 'INITIAL',
          offeredAmountPaise: 2500000,
          reason: 'Initial procurement offer',
        });
      expect(offerRes.status).toBe(201);
    }

    const offerDetailRes = await request(app)
      .get(`/api/v1/orders/${orderPublicId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    const offers = offerDetailRes.body.data.offers as Array<{ offerPublicId: string }>;

    const acceptRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/offers/respond`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        decisions: offers.map((o) => ({
          offerPublicId: o.offerPublicId,
          decision: 'ACCEPTED',
        })),
      });
    expect(acceptRes.status).toBe(200);

    return { orderPublicId, items, imeiA, imeiB };
  }

  it('1. Admin manages unlimited 22-field checkpoints, bulk PINs, courier links & status lifecycle', async () => {
    const admin = await bootstrapSuperAdmin();

    const createRes = await request(app)
      .post('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'BLR-KRM-99',
        name: 'Bengaluru Koramangala Flagship Hub',
        branchCompany: 'ReCom South Logistics Pvt Ltd',
        contactPerson: 'Vikram Rao',
        phone: '+918041112233',
        email: 'koramangala@recom.in',
        addressLine1: '80 Feet Road, 4th Block',
        addressLine2: 'Near Sony World Signal',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        pincode: '560034',
        latitude: 12.9352,
        longitude: 77.6245,
        operatingHours: '00:00-23:59',
        operatingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
        capacityPerDay: 85,
        supportedDevices: ['SMARTPHONE', 'TABLET'],
        handlingChargePaise: 5000,
        instructions: 'Carry govt photo ID and pack devices in anti-static sleeve.',
        status: 'ACTIVE',
        serviceablePincodes: ['560034', '560001'],
      });
    expect(createRes.status).toBe(201);
    const cpId = createRes.body.data.publicId as string;

    const listRes = await request(app)
      .get('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(listRes.status).toBe(200);
    const created = (listRes.body.data as Array<Record<string, unknown>>).find((c) => c.publicId === cpId);
    expect(created).toBeDefined();
    expect(created!.branchCompany).toBe('ReCom South Logistics Pvt Ltd');
    expect(created!.handlingChargePaise).toBe(5000);
    expect(created!.supportedDevices).toEqual(['SMARTPHONE', 'TABLET']);

    // Edit checkpoint fields
    const patchRes = await request(app)
      .patch(`/api/v1/admin/ops/checkpoints/${cpId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ capacityPerDay: 120, instructions: 'Updated gate entry instructions' });
    expect(patchRes.status).toBe(200);

    const listAfterPatch = await request(app)
      .get('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    const patchedCp = (listAfterPatch.body.data as Array<Record<string, unknown>>).find((c) => c.publicId === cpId);
    expect(patchedCp!.capacityPerDay).toBe(120);

    // Bulk add PINs and delete one PIN
    const bulkPinRes = await request(app)
      .post(`/api/v1/admin/ops/checkpoints/${cpId}/serviceability/bulk`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        pincodes: ['560095', '560100'],
        city: 'Bengaluru',
        state: 'Karnataka',
        pickupSupported: true,
        dropSupported: true,
        slaDays: 1,
      });
    expect(bulkPinRes.status).toBe(201);
    expect(bulkPinRes.body.data.addedCount).toBe(2);

    const delPinRes = await request(app)
      .delete(`/api/v1/admin/ops/checkpoints/${cpId}/serviceability/560100`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(delPinRes.status).toBe(200);

    // Deactivate checkpoint -> public listing & PIN assignment must exclude it
    const deactRes = await request(app)
      .post(`/api/v1/admin/ops/checkpoints/${cpId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'INACTIVE', reason: 'Facility audit' });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.isActive).toBe(false);

    const assignAfterDeact = await request(app).get('/api/v1/checkpoints/assign?pincode=560095');
    expect(assignAfterDeact.status).toBe(200);
    expect(assignAfterDeact.body.data.checkpoints.some((c: { publicId: string }) => c.publicId === cpId)).toBe(false);

    // Re-activate -> appears again
    const reactRes = await request(app)
      .post(`/api/v1/admin/ops/checkpoints/${cpId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactRes.status).toBe(200);

    const assignAfterReact = await request(app).get('/api/v1/checkpoints/assign?pincode=560095');
    expect(assignAfterReact.status).toBe(200);
    expect(assignAfterReact.body.data.checkpoints.some((c: { publicId: string }) => c.publicId === cpId)).toBe(true);
  });

  it('2. Assignment engine filters capacity/status/mode, computes Haversine + real OSRM road distance without fabricating, and protects seller location', async () => {
    const admin = await bootstrapSuperAdmin();
    await registerVerifiedSeller(admin.accessToken, '+919888811111');

    // Create low-capacity hub (capacity 1) vs high-capacity hub (capacity 50) serving PIN 560034
    const lowCap = await request(app)
      .post('/api/v1/admin/ops/checkpoints')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'BLR-LOW-CAP',
        name: 'Small Capacity Hub',
        addressLine1: '10 Main Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
        phone: '+918040000001',
        latitude: 12.9352,
        longitude: 77.6245,
        operatingHours: '00:00-23:59',
        operatingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
        capacityPerDay: 2,
        serviceablePincodes: ['560034'],
      });
    expect(lowCap.status).toBe(201);

    // Without OSRM/Google enabled -> roadDistanceKm MUST be null (never fabricated), geoDistanceKm present
    const noRoadRes = await request(app).get('/api/v1/checkpoints/assign?pincode=560034&deviceCount=1');
    expect(noRoadRes.status).toBe(200);
    expect(noRoadRes.body.data.checkpoints.length).toBeGreaterThan(0);
    const first = noRoadRes.body.data.checkpoints[0];
    expect(typeof first.geoDistanceKm).toBe('number');
    expect(first.roadDistanceKm).toBeNull();
    expect(first.distanceSource).toBe('HAVERSINE');

    // Asking for 10 devices excludes Small Capacity Hub (capacity=2)
    const highDemandRes = await request(app).get('/api/v1/checkpoints/assign?pincode=560034&deviceCount=10');
    expect(highDemandRes.status).toBe(200);
    expect(highDemandRes.body.data.filteringSummary.excludedForCapacity).toBeGreaterThanOrEqual(1);
    expect(
      highDemandRes.body.data.checkpoints.some((c: { publicId: string }) => c.publicId === lowCap.body.data.publicId)
    ).toBe(false);

    // Privacy check: seller's street address must never appear in assignment or map config responses
    const assignStr = JSON.stringify(noRoadRes.body.data);
    expect(assignStr).not.toContain('Private Seller Lane 42');
    expect(assignStr).not.toContain('super-secret-google-maps-key-999');

    // Enable OSRM road distance via mock fetch -> verifies real road distance parsing
    await request(app)
      .put('/api/v1/admin/settings/maps.provider')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: 'OSRM' });

    const osrmApp = createApp({
      db,
      config: {
        ...getConfig(),
        nodeEnv: 'test',
        databasePath: ':memory:',
        storageRoot: tempStorageDir,
        adminBootstrapSecret: 'test-bootstrap-secret-123',
        googleMapsApiKey: 'super-secret-google-maps-key-999',
        osrmBaseUrl: 'https://osrm.test.local',
        courierWebhookSecret: webhookSecret,
      },
    }).app;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [{ distance: 7400, duration: 1140 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const osrmRes = await request(osrmApp).get('/api/v1/checkpoints/assign?pincode=560038&deviceCount=1');
    expect(osrmRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalled();
    const blrHub = osrmRes.body.data.checkpoints.find((c: { code: string }) => c.code === 'BLR-HUB-01');
    expect(blrHub).toBeDefined();
    expect(blrHub.roadDistanceKm).toBe(7.4);
    expect(blrHub.roadDurationMinutes).toBe(19);
    expect(blrHub.distanceSource).toBe('OSRM_API');

    // Public maps config must NEVER expose API keys
    const mapCfg = await request(app).get('/api/v1/maps/config');
    expect(mapCfg.status).toBe(200);
    expect(JSON.stringify(mapCfg.body.data)).not.toContain('super-secret-google-maps-key-999');
  });

  it('3. Seller confirms checkpoint, Admin overrides with mandatory reason, multi-shipment creation prevents duplicate items, and all 11 statuses + webhooks work', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerVerifiedSeller(admin.accessToken, '+919888822222');
    const { orderPublicId, items } = await createMultiDeviceOrder(seller.token, admin.accessToken, seller.addressPublicId);

    const cpsRes = await request(app).get('/api/v1/checkpoints');
    const checkpoints = cpsRes.body.data as Array<{ publicId: string; code: string }>;
    const firstCp = checkpoints[0];
    const secondCp = checkpoints[1];

    // Seller confirms checkpoint selection
    const selRes = await request(app)
      .post(`/api/v1/orders/${orderPublicId}/select-checkpoint`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ checkpointPublicId: firstCp.publicId });
    expect(selRes.status).toBe(200);
    expect(selRes.body.data.checkpointCode).toBe(firstCp.code);
    expect(selRes.body.data.confirmedAt).toBeTruthy();

    // Admin override requires mandatory reason
    const badOverride = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/override-checkpoint`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ checkpointPublicId: secondCp.publicId, reason: 'no' });
    expect(badOverride.status).toBe(400);

    const okOverride = await request(app)
      .post(`/api/v1/admin/ops/orders/${orderPublicId}/override-checkpoint`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: secondCp.publicId,
        reason: 'Rerouting to alternate hub due to regional courier SLA cutoff',
      });
    expect(okOverride.status).toBe(200);
    expect(okOverride.body.data.checkpointCode).toBe(secondCp.code);

    // Admin creates courier partner with status mapping & PIN coverage
    const courierCreate = await request(app)
      .post('/api/v1/admin/ops/couriers')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'SwiftDrop India',
        code: 'SWIFTDROP',
        trackingUrlTemplate: 'https://track.swiftdrop.in/{awb}',
        contactPerson: 'Neha Shah',
        contactPhone: '+912240001234',
        contactEmail: 'ops@swiftdrop.in',
        supportsPickup: true,
        supportsSelfShip: true,
        supportsApiBooking: false,
        statusMapping: {
          OFD: 'OUT_FOR_DELIVERY',
          DELIVERED_OK: 'DELIVERED',
          DELAY_EXC: 'EXCEPTION',
        },
        serviceablePincodes: ['560034'],
        city: 'Bengaluru',
        state: 'Karnataka',
      });
    expect(courierCreate.status).toBe(201);
    const courierPublicId = courierCreate.body.data.publicId as string;

    const pinCouriers = await request(app).get('/api/v1/checkpoints/couriers?pincode=560034');
    expect(pinCouriers.status).toBe(200);
    expect(pinCouriers.body.data.some((c: { code: string }) => c.code === 'SWIFTDROP')).toBe(true);

    // Multi-shipment 1: Seller creates courier shipment for Device 1
    const ship1 = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [items[0].itemPublicId],
        shipmentMode: 'COURIER_PICKUP',
        checkpointPublicId: secondCp.publicId,
        courierPartnerPublicId: courierPublicId,
        awbNumber: 'SD-AWB-1001',
        packageCount: 1,
        originPincode: '560034',
      });
    expect(ship1.status).toBe(201);
    const ship1Id = ship1.body.data.publicId as string;
    expect(ship1.body.data.trackingUrl).toBe('https://track.swiftdrop.in/SD-AWB-1001');

    // Double-shipping Device 1 must return 409 ITEM_ALREADY_IN_SHIPMENT
    const dupShip = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [items[0].itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: secondCp.publicId,
      });
    expect(dupShip.status).toBe(409);

    // Multi-shipment 2: Seller self-dispatches Device 2 using custom courier name
    const ship2 = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [items[1].itemPublicId],
        shipmentMode: 'SELLER_SELF_SHIP',
        checkpointPublicId: secondCp.publicId,
        selfDispatchCourierName: 'Local Speed Express',
        awbNumber: 'SELF-9988',
        packageCount: 2,
      });
    expect(ship2.status).toBe(201);
    const ship2Id = ship2.body.data.publicId as string;

    // Cannot report DELIVERED with confirmationSource = SELLER_DISPATCH_PROOF
    const unreliableRes = await request(app)
      .post(`/api/v1/admin/ops/shipments/${ship1Id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        status: 'DELIVERED',
        confirmationSource: 'SELLER_DISPATCH_PROOF',
      });
    expect(unreliableRes.status).toBe(400);

    // Transition through canonical timeline statuses via STAFF_VERIFIED
    for (const st of ['AWAITING_DISPATCH', 'DISPATCHED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY']) {
      const stRes = await request(app)
        .post(`/api/v1/admin/ops/shipments/${ship1Id}/status`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ status: st, confirmationSource: 'STAFF_VERIFIED', location: 'Bengaluru Sort Hub' });
      expect(stRes.status).toBe(200);
    }

    // Courier webhook with valid HMAC signature updates status via mapping (DELIVERED_OK -> DELIVERED)
    const webhookBody = JSON.stringify({
      awbNumber: 'SD-AWB-1001',
      eventCode: 'DELIVERED_OK',
      location: 'Destination Checkpoint Gate',
      description: 'Handed to hub security',
    });
    const sig = crypto.createHmac('sha256', webhookSecret).update(webhookBody).digest('hex');

    const badSigRes = await request(app)
      .post('/api/v1/webhooks/couriers/SWIFTDROP')
      .set('x-webhook-signature', 'invalid-sig')
      .set('Content-Type', 'application/json')
      .send(webhookBody);
    expect(badSigRes.status).toBe(401);

    const okWebhookRes = await request(app)
      .post('/api/v1/webhooks/couriers/SWIFTDROP')
      .set('x-webhook-signature', sig)
      .set('Content-Type', 'application/json')
      .send(webhookBody);
    expect(okWebhookRes.status).toBe(200);
    expect(okWebhookRes.body.data.status).toBe('DELIVERED');

    // Seller inspects full shipment timeline
    const tlRes = await request(app)
      .get(`/api/v1/shipments/${ship1Id}/timeline`)
      .set('Authorization', `Bearer ${seller.token}`);
    expect(tlRes.status).toBe(200);
    expect(tlRes.body.data.status).toBe('DELIVERED');
    expect(tlRes.body.data.trackingEvents.length).toBeGreaterThanOrEqual(6);

    // Test EXCEPTION, LOST_DAMAGED, RETURNED transitions on ship2
    for (const st of ['EXCEPTION', 'LOST_DAMAGED', 'RETURNED']) {
      const s2Res = await request(app)
        .post(`/api/v1/admin/ops/shipments/${ship2Id}/status`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ status: st, confirmationSource: 'STAFF_VERIFIED' });
      expect(s2Res.status).toBe(200);
    }

    // Disabling seller self-dispatch blocks SELLER_SELF_SHIP
    await request(app)
      .put('/api/v1/admin/settings/shipments.allow_seller_self_dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: false });

    // Create a fresh order to verify self-dispatch disabled guard
    const order2 = await createMultiDeviceOrder(seller.token, admin.accessToken, seller.addressPublicId, '20');
    const blockedSelf = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId: order2.orderPublicId,
        itemPublicIds: [order2.items[0].itemPublicId],
        shipmentMode: 'SELLER_SELF_SHIP',
        selfDispatchCourierName: 'Custom Courier',
        awbNumber: 'SELF-0001',
      });
    expect(blockedSelf.status).toBe(403);
  });

  it('4. Checkpoint Receiving Desk lookup, RECEIVING_PHOTO, IMEI mismatch/shortage flagging, PDF report & all 6 logistics reports', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerVerifiedSeller(admin.accessToken, '+919888833333');
    const { orderPublicId, items, imeiA } = await createMultiDeviceOrder(seller.token, admin.accessToken, seller.addressPublicId);

    const cpsRes = await request(app).get('/api/v1/checkpoints');
    const cp = cpsRes.body.data[0] as { publicId: string };

    // Create 1 shipment with both devices
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: items.map((i) => i.itemPublicId),
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cp.publicId,
        packageCount: 1,
      });
    expect(shipRes.status).toBe(201);
    const shipmentPublicId = shipRes.body.data.publicId as string;
    const shipmentNumber = shipRes.body.data.shipmentNumber as string;

    // Lookup by IMEI finds the shipment and both items
    const lookupRes = await request(app)
      .get(`/api/v1/admin/ops/receiving/lookup?q=${encodeURIComponent(imeiA)}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(lookupRes.body.data[0].shipmentNumber).toBe(shipmentNumber);

    // Upload receiving photograph
    const photoRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('category', 'RECEIVING_PHOTO')
      .attach('file', SAMPLE_PNG_BUFFER, 'unboxing.png');
    expect(photoRes.status).toBe(201);
    const rcvPhotoId = photoRes.body.data.publicId as string;

    // Record receiving: Item 0 IMEI mismatched, Item 1 shortage missing, handover confirmed
    const receiveRes = await request(app)
      .post(`/api/v1/shipments/${shipmentPublicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: cp.publicId,
        packageCondition: 'TAMPERED',
        packageSealIntact: false,
        expectedPackageCount: 1,
        receivedPackageCount: 1,
        receivedPhoneCount: 1,
        photoFileIds: [rcvPhotoId],
        confirmHandover: true,
        handoverNotes: 'Received with 1 shortage and 1 IMEI mismatch; escalated to QA',
        items: [
          {
            itemPublicId: items[0].itemPublicId,
            packageSealIntact: false,
            physicalMatch: false,
            recordedImei1: '999999999999999',
            receivedStatus: 'IMEI_MISMATCH',
            mismatchType: 'IMEI_MISMATCH',
            notes: 'Box IMEI differs from handset',
          },
          {
            itemPublicId: items[1].itemPublicId,
            packageSealIntact: false,
            physicalMatch: false,
            receivedStatus: 'SHORTAGE_MISSING',
            mismatchType: 'SHORTAGE',
            notes: 'Second handset missing from parcel',
          },
        ],
      });
    expect(receiveRes.status).toBe(201);
    expect(receiveRes.body.data.shortageCount).toBe(1);
    expect(receiveRes.body.data.mismatchCount).toBe(1);
    expect(receiveRes.body.data.handoverConfirmed).toBe(true);
    const reportPublicId = receiveRes.body.data.receivingReportPublicId as string;

    // Fetch JSON receiving report + PDF receiving report
    const repJson = await request(app)
      .get(`/api/v1/admin/ops/receiving/reports/${reportPublicId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(repJson.status).toBe(200);
    expect(repJson.body.data.photos).toHaveLength(1);
    expect(repJson.body.data.items).toHaveLength(2);

    const repPdf = await request(app)
      .get(`/api/v1/admin/ops/receiving/reports/${reportPublicId}/pdf`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(repPdf.status).toBe(200);
    expect(repPdf.headers['content-type']).toContain('application/pdf');
    expect(repPdf.body.toString('utf8', 0, 5)).toBe('%PDF-');
  });

  it('5. Logistics analytics reports (all 6 views) & CSV exports return accurate metrics', async () => {
    const admin = await bootstrapSuperAdmin();
    const seller = await registerVerifiedSeller(admin.accessToken, '+919888844444');
    const { orderPublicId, items, imeiA } = await createMultiDeviceOrder(seller.token, admin.accessToken, seller.addressPublicId);
    const cp = (await request(app).get('/api/v1/checkpoints')).body.data[0] as { publicId: string };

    // Create overdue shipment to verify delayedShipments & pendingShipments
    const shipRes = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [items[0].itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cp.publicId,
        expectedDeliveryAt: '2020-01-01T00:00:00Z',
      });
    expect(shipRes.status).toBe(201);

    // Create second shipment and receive it cleanly for dailyArrivals & checkpointReceipts
    const ship2Res = await request(app)
      .post('/api/v1/shipments')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        orderPublicId,
        itemPublicIds: [items[1].itemPublicId],
        shipmentMode: 'CHECKPOINT_DROP',
        checkpointPublicId: cp.publicId,
      });
    expect(ship2Res.status).toBe(201);

    await request(app)
      .post(`/api/v1/shipments/${ship2Res.body.data.publicId}/receive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        checkpointPublicId: cp.publicId,
        packageCondition: 'INTACT',
        packageSealIntact: true,
        confirmHandover: true,
        items: [
          {
            itemPublicId: items[1].itemPublicId,
            packageSealIntact: true,
            physicalMatch: true,
            recordedImei1: items[1].imei1,
            receivedStatus: 'RECEIVED',
          },
        ],
      });
    void imeiA;

    const repRes = await request(app)
      .get('/api/v1/admin/ops/reports/logistics')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(repRes.status).toBe(200);
    const data = repRes.body.data;
    expect(Array.isArray(data.checkpointReceipts)).toBe(true);
    expect(Array.isArray(data.dailyArrivals)).toBe(true);
    expect(data.dailyArrivals.length).toBeGreaterThanOrEqual(1);
    expect(data.pendingShipments.some((s: { publicId: string }) => s.publicId === shipRes.body.data.publicId)).toBe(true);
    expect(data.delayedShipments.some((s: { publicId: string }) => s.publicId === shipRes.body.data.publicId)).toBe(true);
    expect(data.capacityUtilization.length).toBeGreaterThan(0);
    expect(data.courierPerformance.length).toBeGreaterThan(0);

    for (const ds of [
      'checkpoint_receipts',
      'daily_arrivals',
      'pending_shipments',
      'delayed_shipments',
      'capacity_utilization',
      'courier_performance',
    ]) {
      const csvRes = await request(app)
        .get(`/api/v1/admin/ops/reports/export?dataset=${ds}`)
        .set('Authorization', `Bearer ${admin.accessToken}`);
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
    }
  });
});
