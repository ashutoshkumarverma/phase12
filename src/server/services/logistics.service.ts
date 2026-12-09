import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import { ALL_SHIPMENT_STATUSES, type ShipmentStatus } from '../models/types.ts';
import { generateImmutableRef, generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { buildLegalDocumentPdf } from '../utils/pdf.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { CourierIntegrationService, type CourierPartnerRecord } from './courier-integration.service.ts';
import { DocumentAutomationService } from './document-automation.service.ts';
import { MapProviderService } from './map-provider.service.ts';
import { SettingsService } from './settings.service.ts';
import { StorageService } from './storage.service.ts';

const DAY_TOKENS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getIstDayAndMinutes(date = new Date()): { dayToken: string; minutesOfDay: number } {
  const istMillis = date.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMillis);
  return {
    dayToken: DAY_TOKENS[istDate.getUTCDay()],
    minutesOfDay: istDate.getUTCHours() * 60 + istDate.getUTCMinutes(),
  };
}

function parseHoursWindow(operatingHours: string): { startMins: number; endMins: number } | null {
  const match = operatingHours.match(/(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const startMins = Number(match[1]) * 60 + Number(match[2]);
  const endMins = Number(match[3]) * 60 + Number(match[4]);
  if (!Number.isFinite(startMins) || !Number.isFinite(endMins)) return null;
  return { startMins, endMins };
}

function isCheckpointOperatingNow(operatingHours: string, operatingDays: string[], atDate = new Date()): { isOpen: boolean; reason: string } {
  const { dayToken, minutesOfDay } = getIstDayAndMinutes(atDate);
  const normalizedDays = operatingDays.map((d) => d.toUpperCase().slice(0, 3));
  if (normalizedDays.length > 0 && !normalizedDays.includes(dayToken)) {
    return { isOpen: false, reason: `Closed on ${dayToken} (Operating days: ${normalizedDays.join(', ')})` };
  }
  const window = parseHoursWindow(operatingHours);
  if (window && (minutesOfDay < window.startMins || minutesOfDay > window.endMins)) {
    return { isOpen: false, reason: `Outside operating hours (${operatingHours} IST)` };
  }
  return { isOpen: true, reason: `Open (${operatingHours} IST)` };
}

export class LogisticsService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly maps: MapProviderService;
  private readonly courierIntegration: CourierIntegrationService;
  private readonly storage: StorageService;
  private readonly docAutomation: DocumentAutomationService;
  private readonly communication: CommunicationService;

  constructor(
    db: AppDatabase,
    config?: AppConfig,
    docAutomation?: DocumentAutomationService,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.config = config || getConfig();
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.maps = new MapProviderService(db, this.config, this.settings);
    this.courierIntegration = new CourierIntegrationService(db, this.config);
    this.storage = new StorageService(db, this.config);
    this.communication = communication || new CommunicationService(db, this.config);
    this.docAutomation = docAutomation || new DocumentAutomationService(db, this.config, this.communication);
  }

  private getTodayUsedCapacity(checkpointId: number): number {
    const row = this.db
      .prepare(`
        SELECT COALESCE(SUM(device_count), 0) AS usedDevices
        FROM shipments
        WHERE checkpoint_id = ?
          AND status NOT IN ('CANCELLED', 'RETURNED')
          AND date(created_at) = date('now')
      `)
      .get(checkpointId) as { usedDevices: number };
    return Number(row?.usedDevices || 0);
  }

  private getLinkedCouriers(checkpointId: number) {
    return this.db
      .prepare(`
        SELECT cp.public_id AS publicId, cp.name, cp.code, cp.tracking_url_template AS trackingUrlTemplate,
               cp.contact_phone AS contactPhone, cp.contact_email AS contactEmail,
               cp.supports_pickup AS supportsPickup, cp.supports_self_ship AS supportsSelfShip,
               ccp.priority
        FROM checkpoint_courier_partners ccp
        JOIN courier_partners cp ON cp.id = ccp.courier_partner_id
        WHERE ccp.checkpoint_id = ? AND ccp.is_active = 1 AND cp.is_active = 1
        ORDER BY ccp.priority ASC, cp.name ASC
      `)
      .all(checkpointId) as Array<Record<string, unknown>>;
  }

  private formatCheckpointRow(row: Record<string, unknown>) {
    const id = Number(row.id);
    const operatingDays = safeJsonParse<string[]>(row.operatingDaysJson as string, ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
    const supportedDevices = safeJsonParse<string[]>(row.supportedDevicesJson as string, ['SMARTPHONE']);
    const operatingHours = String(row.operatingHours || '10:00-19:00');
    const capacityPerDay = Number(row.capacityPerDay || 100);
    const usedCapacityToday = this.getTodayUsedCapacity(id);
    const availableCapacityToday = Math.max(0, capacityPerDay - usedCapacityToday);
    const lat = row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null;
    const lng = row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null;
    const availability = isCheckpointOperatingNow(operatingHours, operatingDays);

    const { id: _id, operatingDaysJson: _odj, supportedDevicesJson: _sdj, ...rest } = row;
    return {
      ...rest,
      publicId: String(row.publicId || ''),
      code: String(row.code || ''),
      name: String(row.name || ''),
      latitude: lat,
      longitude: lng,
      operatingHours,
      operatingDays,
      supportedDevices,
      handlingChargePaise: Number(row.handlingChargePaise || 0),
      capacityPerDay,
      usedCapacityToday,
      availableCapacityToday,
      isOperatingNow: availability.isOpen,
      availabilityStatus: availability.reason,
      mapUrl: this.maps.buildDirectionsUrl(lat, lng, String(row.name)),
      courierPartners: this.getLinkedCouriers(id),
    };
  }

  listCheckpoints(pincode?: string) {
    if (pincode) {
      const rows = this.db
        .prepare(`
          SELECT DISTINCT c.id, c.public_id AS publicId, c.code, c.name,
                 c.branch_company AS branchCompany, c.contact_person AS contactPerson,
                 c.email, c.address_line1 AS addressLine1, c.address_line2 AS addressLine2,
                 c.city, c.state, c.country, c.pincode, c.phone,
                 c.latitude, c.longitude, c.operating_hours AS operatingHours,
                 c.operating_days_json AS operatingDaysJson, c.capacity_per_day AS capacityPerDay,
                 c.supported_devices_json AS supportedDevicesJson, c.handling_charge_paise AS handlingChargePaise,
                 c.instructions, c.status,
                 cs.pickup_supported AS pickupSupported, cs.drop_supported AS dropSupported, cs.sla_days AS slaDays
          FROM checkpoints c
          JOIN checkpoint_serviceability cs ON cs.checkpoint_id = c.id
          WHERE c.is_active = 1 AND c.status = 'ACTIVE' AND cs.is_active = 1 AND cs.pincode = ?
          ORDER BY cs.sla_days ASC, c.name ASC
        `)
        .all(pincode.trim()) as Array<Record<string, unknown>>;
      return rows.map((r) => this.formatCheckpointRow(r));
    }

    const rows = this.db
      .prepare(`
        SELECT id, public_id AS publicId, code, name,
               branch_company AS branchCompany, contact_person AS contactPerson,
               email, address_line1 AS addressLine1, address_line2 AS addressLine2,
               city, state, country, pincode, phone,
               latitude, longitude, operating_hours AS operatingHours,
               operating_days_json AS operatingDaysJson, capacity_per_day AS capacityPerDay,
               supported_devices_json AS supportedDevicesJson, handling_charge_paise AS handlingChargePaise,
               instructions, status
        FROM checkpoints
        WHERE is_active = 1 AND status = 'ACTIVE'
        ORDER BY name ASC
      `)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.formatCheckpointRow(r));
  }

  async assignCheckpointsByPincode(input: {
    pincode: string;
    fulfillmentMode?: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP';
    deviceCount?: number;
    deviceType?: string;
  }) {
    const cleanPin = input.pincode.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new ApiError(400, 'INVALID_PINCODE', 'PIN code must be a valid 6-digit Indian postal code');
    }

    const requiredDevices = Math.max(1, Number(input.deviceCount || 1));
    const requireCapacity = this.settings.getBoolean('checkpoints.assignment_require_capacity', true);
    const deviceTypeFilter = input.deviceType?.trim().toUpperCase();

    // 1. Identify strictly active & serviceable checkpoints for this PIN code
    const candidates = this.db
      .prepare(`
        SELECT DISTINCT c.id, c.public_id AS publicId, c.code, c.name,
               c.branch_company AS branchCompany, c.contact_person AS contactPerson,
               c.email, c.address_line1 AS addressLine1, c.address_line2 AS addressLine2,
               c.city, c.state, c.country, c.pincode, c.phone,
               c.latitude, c.longitude, c.operating_hours AS operatingHours,
               c.operating_days_json AS operatingDaysJson, c.capacity_per_day AS capacityPerDay,
               c.supported_devices_json AS supportedDevicesJson, c.handling_charge_paise AS handlingChargePaise,
               c.instructions, c.status,
               cs.pickup_supported AS pickupSupported, cs.drop_supported AS dropSupported, cs.sla_days AS slaDays
        FROM checkpoints c
        JOIN checkpoint_serviceability cs ON cs.checkpoint_id = c.id
        WHERE c.is_active = 1
          AND c.status = 'ACTIVE'
          AND cs.is_active = 1
          AND cs.pincode = ?
      `)
      .all(cleanPin) as Array<Record<string, unknown>>;

    const sellerPinCoords = await this.maps.resolvePincodeCoordinates(cleanPin);
    let excludedCapacityCount = 0;
    let excludedModeCount = 0;
    let excludedDeviceTypeCount = 0;

    const scored: Array<Record<string, unknown> & { _score: number }> = [];

    for (const row of candidates) {
      const formatted = this.formatCheckpointRow(row);
      const pickupSupported = Number(row.pickupSupported) === 1;
      const dropSupported = Number(row.dropSupported) === 1;

      if (input.fulfillmentMode === 'COURIER_PICKUP' && !pickupSupported) {
        excludedModeCount++;
        continue;
      }
      if (input.fulfillmentMode === 'CHECKPOINT_DROP' && !dropSupported) {
        excludedModeCount++;
        continue;
      }

      if (deviceTypeFilter && !formatted.supportedDevices.map((d) => d.toUpperCase()).includes(deviceTypeFilter)) {
        excludedDeviceTypeCount++;
        continue;
      }

      // 3. Capacity check
      const hasCapacity = formatted.availableCapacityToday >= requiredDevices;
      if (requireCapacity && !hasCapacity) {
        excludedCapacityCount++;
        continue;
      }

      // 4 & 5. Geographic distance + optional road distance
      let geoDistanceKm: number | null = null;
      let roadDistanceKm: number | null = null;
      let roadDurationMinutes: number | null = null;
      let distanceSource: string = 'UNAVAILABLE';

      if (
        sellerPinCoords &&
        formatted.latitude !== null &&
        formatted.longitude !== null
      ) {
        const dist = await this.maps.calculateDistance({
          originLat: sellerPinCoords.latitude,
          originLng: sellerPinCoords.longitude,
          destLat: formatted.latitude,
          destLng: formatted.longitude,
          originKey: `PIN:${cleanPin}`,
          destKey: `CHK:${formatted.code}`,
        });
        geoDistanceKm = dist.geoDistanceKm;
        roadDistanceKm = dist.roadDistanceKm;
        roadDurationMinutes = dist.roadDurationMinutes;
        distanceSource = dist.distanceSource;
      }

      const effectiveDistance = roadDistanceKm ?? geoDistanceKm ?? 99999;
      const slaDays = Number(row.slaDays || 2);
      // Ranking score: open now (-10000), closer distance, shorter SLA, higher spare capacity
      const score =
        (formatted.isOperatingNow ? 0 : 50000) +
        effectiveDistance * 10 +
        slaDays * 25 -
        Math.min(formatted.availableCapacityToday, 100) * 0.1;

      scored.push({
        ...formatted,
        pickupSupported,
        dropSupported,
        slaDays,
        hasCapacity,
        geoDistanceKm,
        roadDistanceKm,
        roadDurationMinutes,
        distanceSource,
        _score: score,
      });
    }

    // 6. Rank eligible checkpoints
    scored.sort((a, b) => a._score - b._score);
    const ranked = scored.map(({ _score, ...rest }, index) => ({
      rank: index + 1,
      recommended: index === 0,
      ...rest,
    }));

    return {
      pincode: cleanPin,
      pincodeLocation: sellerPinCoords
        ? {
            pincode: sellerPinCoords.pincode,
            city: sellerPinCoords.city,
            state: sellerPinCoords.state,
            // Only PIN centroid coordinates (city/area center), never seller home coordinates
            centroidLatitude: sellerPinCoords.latitude,
            centroidLongitude: sellerPinCoords.longitude,
            source: sellerPinCoords.source,
          }
        : null,
      mapConfig: this.maps.getPublicMapConfig(),
      checkpoints: ranked,
      totalEligible: ranked.length,
      filteringSummary: {
        activeServiceableMatched: candidates.length,
        excludedForCapacity: excludedCapacityCount,
        excludedForFulfillmentMode: excludedModeCount,
        excludedForDeviceType: excludedDeviceTypeCount,
      },
    };
  }

  confirmOrderCheckpoint(
    actorUserId: number,
    sellerId: number,
    orderPublicId: string,
    input: { checkpointPublicId: string; pincode?: string; notes?: string }
  ) {
    const order = this.db
      .prepare('SELECT id, order_number, seller_id, assigned_checkpoint_id, status FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; order_number: string; seller_id: number; assigned_checkpoint_id: number | null; status: string }
      | undefined;

    if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    if (order.seller_id !== sellerId) throw new ApiError(403, 'FORBIDDEN', 'Order does not belong to this seller');

    const cp = this.db
      .prepare("SELECT id, public_id, code, name, status, is_active, capacity_per_day, branch_id FROM checkpoints WHERE public_id = ?")
      .get(input.checkpointPublicId) as
      | { id: number; public_id: string; code: string; name: string; status: string; is_active: number; capacity_per_day: number; branch_id: number | null }
      | undefined;

    if (!cp || cp.is_active !== 1 || cp.status !== 'ACTIVE') {
      throw new ApiError(400, 'CHECKPOINT_UNAVAILABLE', 'Selected checkpoint is inactive or unavailable');
    }

    if (input.pincode) {
      const serv = this.db
        .prepare('SELECT id FROM checkpoint_serviceability WHERE checkpoint_id = ? AND pincode = ? AND is_active = 1')
        .get(cp.id, input.pincode.trim()) as { id: number } | undefined;
      if (!serv) {
        throw new ApiError(400, 'PINCODE_NOT_SERVICEABLE', `Checkpoint ${cp.code} does not service PIN code ${input.pincode}`);
      }
    }

    const used = this.getTodayUsedCapacity(cp.id);
    if (this.settings.getBoolean('checkpoints.assignment_require_capacity', true) && used >= cp.capacity_per_day) {
      throw new ApiError(409, 'CHECKPOINT_CAPACITY_FULL', `Checkpoint ${cp.name} has reached daily capacity`);
    }

    const meta = {
      confirmedBy: 'SELLER',
      pincode: input.pincode || null,
      notes: input.notes || null,
      confirmedAt: new Date().toISOString(),
    };

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE sell_orders
          SET assigned_checkpoint_id = ?,
              branch_id = COALESCE(?, branch_id),
              checkpoint_confirmed_at = datetime('now'),
              checkpoint_assignment_meta_json = ?,
              version = version + 1,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(cp.id, cp.branch_id ?? null, JSON.stringify(meta), actorUserId, order.id);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(order.id, order.status, order.status, actorUserId, `Seller confirmed checkpoint ${cp.code} (${cp.name})`);

      this.audit.record({
        actorUserId,
        actorType: 'SELLER',
        action: 'ORDER_CHECKPOINT_CONFIRMED',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        after: { checkpointPublicId: cp.public_id, checkpointCode: cp.code, pincode: input.pincode || null },
      });
    })();

    this.communication.notifyEvent({
      userId: actorUserId,
      eventType: 'CHECKPOINT_ASSIGNED',
      category: 'LOGISTICS',
      title: `Checkpoint Assigned: ${cp.name} (${order.order_number})`,
      body: `Checkpoint ${cp.code} (${cp.name}) is confirmed for order ${order.order_number}.`,
      referenceType: 'sell_orders',
      referenceId: orderPublicId,
    });

    return {
      orderPublicId,
      orderNumber: order.order_number,
      checkpointPublicId: cp.public_id,
      checkpointCode: cp.code,
      checkpointName: cp.name,
      confirmedAt: meta.confirmedAt,
    };
  }

  overrideOrderCheckpoint(
    adminUserId: number,
    orderPublicId: string,
    input: { checkpointPublicId: string; reason: string }
  ) {
    const order = this.db
      .prepare('SELECT id, order_number, assigned_checkpoint_id, status FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; order_number: string; assigned_checkpoint_id: number | null; status: string }
      | undefined;
    if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');

    const cp = this.db
      .prepare('SELECT id, public_id, code, name, status, is_active FROM checkpoints WHERE public_id = ?')
      .get(input.checkpointPublicId) as
      | { id: number; public_id: string; code: string; name: string; status: string; is_active: number }
      | undefined;
    if (!cp) throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Target checkpoint not found');

    const overridePublicId = generatePublicId('chk_ov');
    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE sell_orders
          SET assigned_checkpoint_id = ?,
              checkpoint_assignment_meta_json = ?,
              version = version + 1,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          cp.id,
          JSON.stringify({ overriddenByAdmin: true, reason: input.reason, overriddenAt: new Date().toISOString() }),
          adminUserId,
          order.id
        );

      this.db
        .prepare(`
          INSERT INTO checkpoint_override_history (
            public_id, sell_order_id, previous_checkpoint_id, new_checkpoint_id,
            overridden_by, reason, is_admin_override
          ) VALUES (?, ?, ?, ?, ?, ?, 1)
        `)
        .run(overridePublicId, order.id, order.assigned_checkpoint_id, cp.id, adminUserId, input.reason);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(order.id, order.status, order.status, adminUserId, `Admin checkpoint override to ${cp.code}: ${input.reason}`);

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'ORDER_CHECKPOINT_OVERRIDDEN',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        before: { previousCheckpointId: order.assigned_checkpoint_id },
        after: { newCheckpointPublicId: cp.public_id, newCheckpointCode: cp.code, reason: input.reason },
      });
    })();

    const sellerOwner = this.db
      .prepare('SELECT sp.user_id AS sellerUserId FROM sell_orders so JOIN seller_profiles sp ON sp.id = so.seller_id WHERE so.id = ?')
      .get(order.id) as { sellerUserId: number } | undefined;

    if (sellerOwner) {
      this.communication.notifyEvent({
        userId: sellerOwner.sellerUserId,
        eventType: 'CHECKPOINT_ASSIGNED',
        category: 'LOGISTICS',
        title: `Checkpoint Reassigned: ${cp.name} (${order.order_number})`,
        body: `Your order ${order.order_number} was assigned to checkpoint ${cp.code} (${cp.name}). Reason: ${input.reason}`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });
    }

    return {
      overridePublicId,
      orderPublicId,
      orderNumber: order.order_number,
      checkpointPublicId: cp.public_id,
      checkpointCode: cp.code,
      checkpointName: cp.name,
      reason: input.reason,
    };
  }

  listCouriers(pincode?: string) {
    const allowSelfDispatch = this.settings.getBoolean('shipments.allow_seller_self_dispatch', true);
    if (pincode) {
      const rows = this.db
        .prepare(`
          SELECT cp.public_id AS publicId, cp.name, cp.code, cp.api_provider AS apiProvider,
                 cp.tracking_url_template AS trackingUrlTemplate,
                 cp.contact_person AS contactPerson, cp.contact_phone AS contactPhone,
                 cp.contact_email AS contactEmail, cp.support_url AS supportUrl,
                 cp.supports_pickup AS supportsPickup, cp.supports_self_ship AS supportsSelfShip,
                 cp.supports_api_booking AS supportsApiBooking, cp.status_mapping_json AS statusMappingJson,
                 cs.pickup_supported AS pincodePickupSupported, cs.delivery_supported AS pincodeDeliverySupported,
                 cs.estimated_days AS estimatedDays
          FROM courier_partners cp
          JOIN courier_serviceability cs ON cs.courier_partner_id = cp.id
          WHERE cp.is_active = 1 AND cs.is_active = 1 AND cs.pincode = ?
          ORDER BY cs.estimated_days ASC, cp.name ASC
        `)
        .all(pincode.trim()) as Array<Record<string, unknown>>;

      return rows.map((r) => ({
        ...r,
        supportsPickup: Number(r.supportsPickup) === 1,
        supportsSelfShip: Number(r.supportsSelfShip) === 1,
        supportsApiBooking: Number(r.supportsApiBooking) === 1,
        pincodePickupSupported: Number(r.pincodePickupSupported) === 1,
        pincodeDeliverySupported: Number(r.pincodeDeliverySupported) === 1,
        statusMapping: safeJsonParse<Record<string, string>>(r.statusMappingJson as string, {}),
        allowSellerSelfDispatch: allowSelfDispatch,
      }));
    }

    const rows = this.db
      .prepare(`
        SELECT public_id AS publicId, name, code, api_provider AS apiProvider,
               tracking_url_template AS trackingUrlTemplate,
               contact_person AS contactPerson, contact_phone AS contactPhone,
               contact_email AS contactEmail, support_url AS supportUrl,
               supports_pickup AS supportsPickup, supports_self_ship AS supportsSelfShip,
               supports_api_booking AS supportsApiBooking, status_mapping_json AS statusMappingJson
        FROM courier_partners
        WHERE is_active = 1
        ORDER BY name ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      ...r,
      supportsPickup: Number(r.supportsPickup) === 1,
      supportsSelfShip: Number(r.supportsSelfShip) === 1,
      supportsApiBooking: Number(r.supportsApiBooking) === 1,
      statusMapping: safeJsonParse<Record<string, string>>(r.statusMappingJson as string, {}),
      allowSellerSelfDispatch: allowSelfDispatch,
    }));
  }

  private getCourierRecordByPublicId(publicId: string): CourierPartnerRecord | undefined {
    return this.db
      .prepare(`
        SELECT id, public_id AS publicId, name, code, api_provider AS apiProvider,
               api_base_url AS apiBaseUrl, api_key_env_var AS apiKeyEnvVar,
               tracking_url_template AS trackingUrlTemplate,
               contact_person AS contactPerson, contact_phone AS contactPhone,
               contact_email AS contactEmail, support_url AS supportUrl,
               supports_pickup AS supportsPickup, supports_self_ship AS supportsSelfShip,
               supports_api_booking AS supportsApiBooking, status_mapping_json AS statusMappingJson,
               notes, is_active AS isActive
        FROM courier_partners
        WHERE public_id = ? AND is_active = 1
      `)
      .get(publicId) as CourierPartnerRecord | undefined;
  }

  async createShipment(
    actorUserId: number,
    actorType: 'SELLER' | 'ADMIN',
    sellerIdFilter: number | undefined,
    input: {
      orderPublicId: string;
      itemPublicIds: string[];
      shipmentMode: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELLER_SELF_SHIP';
      checkpointPublicId?: string;
      courierPartnerPublicId?: string;
      selfDispatchCourierName?: string;
      awbNumber?: string;
      packageCount?: number;
      originPincode?: string;
      expectedDeliveryAt?: string;
      awaitingDispatch?: boolean;
      notes?: string;
    }
  ) {
    const order = this.db
      .prepare(`
        SELECT so.id, so.order_number, so.seller_id, so.status, so.assigned_checkpoint_id, so.branch_id,
               sa.city AS pickupCity, sa.state AS pickupState, sa.pincode AS pickupPincode
        FROM sell_orders so
        LEFT JOIN seller_addresses sa ON sa.id = so.pickup_address_id
        WHERE so.public_id = ? AND so.deleted_at IS NULL
      `)
      .get(input.orderPublicId) as
      | {
          id: number;
          order_number: string;
          seller_id: number;
          status: string;
          assigned_checkpoint_id: number | null;
          branch_id: number | null;
          pickupCity: string | null;
          pickupState: string | null;
          pickupPincode: string | null;
        }
      | undefined;

    if (!order) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }
    if (sellerIdFilter !== undefined && order.seller_id !== sellerIdFilter) {
      throw new ApiError(403, 'FORBIDDEN', 'Order does not belong to this seller');
    }
    if (!['ACCEPTED', 'PARTIALLY_ACCEPTED', 'DISPATCHED', 'SELLER_ACCEPTED', 'DISPATCH_AUTHORIZED', 'IN_TRANSIT'].includes(order.status)) {
      throw new ApiError(
        400,
        'ORDER_NOT_READY_FOR_DISPATCH',
        `Order must be ACCEPTED, PARTIALLY_ACCEPTED, or DISPATCH_AUTHORIZED before creating a shipment (current: ${order.status})`
      );
    }

    if (actorType === 'SELLER' && input.shipmentMode === 'SELLER_SELF_SHIP') {
      const allowSelfDispatch = this.settings.getBoolean('shipments.allow_seller_self_dispatch', true);
      if (!allowSelfDispatch) {
        throw new ApiError(403, 'SELF_DISPATCH_DISABLED', 'Seller self-dispatch is currently disabled by platform settings');
      }
      if (!input.courierPartnerPublicId && !input.selfDispatchCourierName?.trim()) {
        throw new ApiError(400, 'COURIER_REQUIRED', 'Courier partner or self-dispatch courier name is required');
      }
    }

    let checkpointId: number | null = order.assigned_checkpoint_id;
    if (input.checkpointPublicId) {
      const cp = this.db
        .prepare("SELECT id, status, is_active FROM checkpoints WHERE public_id = ?")
        .get(input.checkpointPublicId) as { id: number; status: string; is_active: number } | undefined;
      if (!cp || cp.is_active !== 1 || cp.status !== 'ACTIVE') {
        throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Checkpoint not found or inactive');
      }
      checkpointId = cp.id;
    }

    const cpInfo = checkpointId
      ? (this.db
          .prepare('SELECT id, name, city, state, pincode, branch_id FROM checkpoints WHERE id = ?')
          .get(checkpointId) as { id: number; name: string; city: string; state: string; pincode: string; branch_id: number | null } | undefined)
      : undefined;
    const resolvedBranchId = cpInfo?.branch_id ?? order.branch_id ?? null;

    let courier: CourierPartnerRecord | undefined;
    let trackingUrl: string | null = null;
    if (input.courierPartnerPublicId) {
      courier = this.getCourierRecordByPublicId(input.courierPartnerPublicId);
      if (!courier) throw new ApiError(404, 'COURIER_NOT_FOUND', 'Courier partner not found or inactive');
      if (input.awbNumber && courier.trackingUrlTemplate) {
        trackingUrl = this.courierIntegration.buildTrackingUrl(courier.trackingUrlTemplate, input.awbNumber);
      }
    }

    const uniqueItemIds = Array.from(new Set(input.itemPublicIds));
    if (uniqueItemIds.length === 0) {
      throw new ApiError(400, 'ITEMS_REQUIRED', 'At least one order item is required for shipment');
    }

    // Resolve privacy-safe origin label (City, State - PIN, never full home address)
    const fallbackAddr = !order.pickupPincode
      ? (this.db
          .prepare('SELECT city, state, pincode FROM seller_addresses WHERE seller_id = ? AND deleted_at IS NULL ORDER BY is_primary DESC, id ASC LIMIT 1')
          .get(order.seller_id) as { city: string; state: string; pincode: string } | undefined)
      : undefined;

    const originPincode = input.originPincode?.trim() || order.pickupPincode || fallbackAddr?.pincode || null;
    const originCity = order.pickupCity || fallbackAddr?.city || null;
    const originState = order.pickupState || fallbackAddr?.state || null;
    const originLabel = originCity && originPincode ? `${originCity}, ${originState || ''} - ${originPincode}`.replace(/,\s*-/, ' -') : originPincode ? `PIN ${originPincode}` : 'Seller Origin';

    const destinationLabel = cpInfo ? `${cpInfo.name}, ${cpInfo.city} - ${cpInfo.pincode}` : 'Central QC Warehouse';
    const destinationPincode = cpInfo?.pincode || null;

    const shipmentPublicId = generatePublicId('shp');
    const shipmentNumber = generateImmutableRef('SHP');
    const packageCount = Math.max(1, Number(input.packageCount || 1));
    const deviceCount = uniqueItemIds.length;

    // Optional real courier API booking if partner supports API booking & no manual AWB supplied
    let finalAwb = input.awbNumber?.trim() || null;
    let bookingRef: string | null = null;
    let bookingStatus: string | null = null;
    if (courier && courier.supportsApiBooking === 1 && !finalAwb && input.shipmentMode === 'COURIER_PICKUP') {
      const bookingResult = await this.courierIntegration.bookShipmentWithPartner({
        courier,
        shipmentNumber,
        orderNumber: order.order_number,
        pickupPincode: originPincode,
        pickupCity: originCity,
        pickupState: originState,
        destinationPincode,
        destinationCity: cpInfo?.city || null,
        packageCount,
        deviceCount,
      });
      bookingRef = bookingResult.bookingRef;
      bookingStatus = bookingResult.bookingStatus;
      if (bookingResult.awbNumber) {
        finalAwb = bookingResult.awbNumber;
        trackingUrl = bookingResult.trackingUrl;
      }
    }

    const initialStatus: ShipmentStatus = input.awaitingDispatch
      ? 'AWAITING_DISPATCH'
      : input.shipmentMode === 'COURIER_PICKUP' && !finalAwb
        ? 'AWAITING_DISPATCH'
        : 'IN_TRANSIT';

    const etaDate = input.expectedDeliveryAt
      ? input.expectedDeliveryAt
      : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    return this.db.transaction(() => {
      const shipRes = this.db
        .prepare(`
          INSERT INTO shipments (
            public_id, shipment_number, sell_order_id, seller_id, checkpoint_id, branch_id,
            courier_partner_id, shipment_mode, awb_number, tracking_url,
            status, origin_label, origin_pincode, destination_label, destination_pincode,
            package_count, device_count, self_dispatch_courier_name,
            pickup_scheduled_at, dispatched_at, expected_delivery_at,
            courier_booking_ref, courier_booking_status, notes,
            created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          shipmentPublicId,
          shipmentNumber,
          order.id,
          order.seller_id,
          checkpointId,
          resolvedBranchId,
          courier?.id ?? null,
          input.shipmentMode,
          finalAwb,
          trackingUrl,
          initialStatus,
          originLabel,
          originPincode,
          destinationLabel,
          destinationPincode,
          packageCount,
          deviceCount,
          input.selfDispatchCourierName?.trim() || null,
          input.shipmentMode === 'COURIER_PICKUP' ? new Date().toISOString() : null,
          initialStatus === 'IN_TRANSIT' ? new Date().toISOString() : null,
          etaDate,
          bookingRef,
          bookingStatus,
          input.notes?.trim() || null,
          actorUserId,
          actorUserId
        );

      const shipmentId = Number(shipRes.lastInsertRowid);

      for (const itemPubId of uniqueItemIds) {
        const item = this.db
          .prepare('SELECT id, device_id, item_status FROM sell_order_items WHERE public_id = ? AND sell_order_id = ?')
          .get(itemPubId, order.id) as { id: number; device_id: number; item_status: string } | undefined;

        if (!item) {
          throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', `Order item ${itemPubId} not found`);
        }
        // Prevent duplicate active shipment for the same item while allowing multiple shipments per order
        const existingActiveShip = this.db
          .prepare(`
            SELECT s.shipment_number AS shipmentNumber
            FROM shipment_items si
            JOIN shipments s ON s.id = si.shipment_id
            WHERE si.sell_order_item_id = ? AND s.status NOT IN ('CANCELLED', 'RETURNED')
            LIMIT 1
          `)
          .get(item.id) as { shipmentNumber: string } | undefined;

        if (existingActiveShip) {
          throw new ApiError(
            409,
            'ITEM_ALREADY_IN_SHIPMENT',
            `Item ${itemPubId} is already assigned to active shipment ${existingActiveShip.shipmentNumber}`
          );
        }

        if (!['SELLER_ACCEPTED', 'DISPATCH_AUTHORIZED', 'FINAL_APPROVED_BY_SELLER'].includes(item.item_status)) {
          throw new ApiError(
            400,
            'ITEM_NOT_ACCEPTED',
            `Item ${itemPubId} must be accepted by seller or authorized for dispatch (current: ${item.item_status})`
          );
        }

        this.db
          .prepare('INSERT INTO shipment_items (shipment_id, sell_order_item_id, device_id) VALUES (?, ?, ?)')
          .run(shipmentId, item.id, item.device_id);

        if (initialStatus === 'IN_TRANSIT') {
          this.db
            .prepare("UPDATE sell_order_items SET item_status = 'IN_TRANSIT', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
            .run(actorUserId, item.id);

          this.db
            .prepare(`
              INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
              VALUES (?, ?, ?, 'IN_TRANSIT', ?, ?)
            `)
            .run(order.id, item.id, item.item_status, actorUserId, `Dispatched via shipment ${shipmentNumber}`);
        }
      }

      this.db
        .prepare(`
          INSERT INTO shipment_tracking_events (
            shipment_id, event_code, event_description, location, confirmation_source, confirmed_at, recorded_by
          )
          VALUES (?, ?, ?, ?, ?, datetime('now'), ?)
        `)
        .run(
          shipmentId,
          initialStatus,
          initialStatus === 'AWAITING_DISPATCH'
            ? 'Shipment manifest created; awaiting pickup/dispatch confirmation'
            : 'Shipment created and marked in transit',
          originLabel,
          actorType === 'ADMIN' ? 'ADMIN_CONFIRMED' : 'SELLER_CONFIRMED',
          actorUserId
        );

      if (initialStatus === 'IN_TRANSIT' && order.status !== 'DISPATCHED') {
        this.db
          .prepare("UPDATE sell_orders SET status = 'DISPATCHED', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(actorUserId, order.id);

        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, 'DISPATCHED', ?, ?)
          `)
          .run(order.id, order.status, actorUserId, `Shipment ${shipmentNumber} dispatched`);
      }

      this.audit.record({
        actorUserId,
        actorType,
        action: 'SHIPMENT_CREATED',
        entityType: 'shipments',
        entityId: shipmentPublicId,
        after: {
          shipmentNumber,
          awbNumber: finalAwb,
          itemCount: deviceCount,
          packageCount,
          status: initialStatus,
          courierBookingStatus: bookingStatus,
        },
      });

      const sellerOwner = this.db
        .prepare('SELECT user_id FROM seller_profiles WHERE id = ?')
        .get(order.seller_id) as { user_id: number } | undefined;

      if (sellerOwner) {
        this.communication.notifyEvent({
          userId: sellerOwner.user_id,
          eventType: 'SHIPMENT_UPDATED',
          category: 'LOGISTICS',
          title: `Shipment Created: ${shipmentNumber}`,
          body: `Shipment ${shipmentNumber} (${initialStatus.replaceAll('_', ' ')}) created for order ${order.order_number}${finalAwb ? ` · AWB: ${finalAwb}` : ''}.`,
          referenceType: 'shipments',
          referenceId: shipmentPublicId,
        });
      }

      return {
        publicId: shipmentPublicId,
        shipmentNumber,
        status: initialStatus,
        awbNumber: finalAwb,
        trackingUrl,
        originLabel,
        destinationLabel,
        packageCount,
        deviceCount,
        expectedDeliveryAt: etaDate,
        courierBookingRef: bookingRef,
        courierBookingStatus: bookingStatus,
      };
    })();
  }

  updateShipmentStatus(
    actorUserId: number,
    actorType: 'SELLER' | 'ADMIN' | 'SYSTEM',
    shipmentPublicId: string,
    input: {
      status: string;
      description?: string;
      location?: string;
      awbNumber?: string;
      courierPartnerPublicId?: string;
      expectedDeliveryAt?: string;
      confirmationSource: 'STAFF_VERIFIED' | 'COURIER_API' | 'COURIER_WEBHOOK' | 'SELLER_DISPATCH_PROOF';
      externalEventCode?: string;
    }
  ) {
    if (!(ALL_SHIPMENT_STATUSES as readonly string[]).includes(input.status)) {
      throw new ApiError(400, 'INVALID_SHIPMENT_STATUS', `Unsupported shipment status: ${input.status}`);
    }
    const targetStatus = input.status as ShipmentStatus;

    // Never report a shipment as delivered or received without reliable confirmation
    if (
      ['DELIVERED', 'RECEIVED_AT_CHECKPOINT', 'RECEIVED_AT_WAREHOUSE', 'ARRIVED_AT_CHECKPOINT'].includes(targetStatus) &&
      input.confirmationSource === 'SELLER_DISPATCH_PROOF'
    ) {
      throw new ApiError(
        400,
        'UNRELIABLE_DELIVERY_CONFIRMATION',
        'Shipment cannot be marked delivered or received without courier API/webhook or verified checkpoint staff confirmation'
      );
    }

    const shipment = this.db
      .prepare(`
        SELECT s.id, s.shipment_number, s.sell_order_id, s.status, s.courier_partner_id, s.awb_number, s.tracking_url
        FROM shipments s
        WHERE s.public_id = ?
      `)
      .get(shipmentPublicId) as
      | {
          id: number;
          shipment_number: string;
          sell_order_id: number;
          status: string;
          courier_partner_id: number | null;
          awb_number: string | null;
          tracking_url: string | null;
        }
      | undefined;

    if (!shipment) {
      throw new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found');
    }

    let courierId = shipment.courier_partner_id;
    let trackingTemplate: string | null = null;
    if (input.courierPartnerPublicId) {
      const cur = this.getCourierRecordByPublicId(input.courierPartnerPublicId);
      if (!cur) throw new ApiError(404, 'COURIER_NOT_FOUND', 'Courier partner not found');
      courierId = cur.id;
      trackingTemplate = cur.trackingUrlTemplate;
    } else if (courierId) {
      const curRow = this.db.prepare('SELECT tracking_url_template FROM courier_partners WHERE id = ?').get(courierId) as
        | { tracking_url_template: string | null }
        | undefined;
      trackingTemplate = curRow?.tracking_url_template ?? null;
    }

    const nextAwb = input.awbNumber?.trim() || shipment.awb_number;
    const nextTrackingUrl = nextAwb && trackingTemplate ? this.courierIntegration.buildTrackingUrl(trackingTemplate, nextAwb) : shipment.tracking_url;
    const isDispatchStage = ['DISPATCHED', 'PICKED_UP', 'IN_TRANSIT'].includes(targetStatus);
    const isDeliveryStage = ['DELIVERED', 'RECEIVED_AT_CHECKPOINT', 'RECEIVED_AT_WAREHOUSE', 'ARRIVED_AT_CHECKPOINT'].includes(targetStatus);

    return this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE shipments
          SET status = ?,
              courier_partner_id = ?,
              awb_number = ?,
              tracking_url = ?,
              expected_delivery_at = COALESCE(?, expected_delivery_at),
              dispatched_at = CASE WHEN ? = 1 AND dispatched_at IS NULL THEN datetime('now') ELSE dispatched_at END,
              delivered_at = CASE WHEN ? = 1 AND delivered_at IS NULL THEN datetime('now') ELSE delivered_at END,
              actual_delivery_at = CASE WHEN ? = 1 AND actual_delivery_at IS NULL THEN datetime('now') ELSE actual_delivery_at END,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          targetStatus,
          courierId,
          nextAwb,
          nextTrackingUrl,
          input.expectedDeliveryAt ?? null,
          isDispatchStage ? 1 : 0,
          isDeliveryStage ? 1 : 0,
          isDeliveryStage ? 1 : 0,
          actorUserId || null,
          shipment.id
        );

      this.db
        .prepare(`
          INSERT INTO shipment_tracking_events (
            shipment_id, event_code, event_description, location,
            confirmation_source, external_event_code, confirmed_at, recorded_by
          ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)
        `)
        .run(
          shipment.id,
          targetStatus,
          input.description?.trim() || `Status updated to ${targetStatus.replaceAll('_', ' ')}`,
          input.location?.trim() || null,
          input.confirmationSource,
          input.externalEventCode ?? null,
          actorUserId || null
        );

      if (isDispatchStage) {
        this.db
          .prepare(`
            UPDATE sell_order_items
            SET item_status = 'IN_TRANSIT', version = version + 1, updated_at = datetime('now')
            WHERE id IN (SELECT sell_order_item_id FROM shipment_items WHERE shipment_id = ?)
              AND item_status IN ('SELLER_ACCEPTED', 'DISPATCH_AUTHORIZED', 'FINAL_APPROVED_BY_SELLER')
          `)
          .run(shipment.id);
      }

      if (targetStatus === 'RETURNED') {
        this.db
          .prepare(`
            UPDATE sell_order_items
            SET item_status = 'RETURNED', version = version + 1, updated_at = datetime('now')
            WHERE id IN (SELECT sell_order_item_id FROM shipment_items WHERE shipment_id = ?)
          `)
          .run(shipment.id);
      }

      this.audit.record({
        actorUserId: actorUserId || undefined,
        actorType,
        action: 'SHIPMENT_STATUS_UPDATED',
        entityType: 'shipments',
        entityId: shipmentPublicId,
        before: { status: shipment.status },
        after: { status: targetStatus, confirmationSource: input.confirmationSource, awbNumber: nextAwb },
      });

      const sellerOwner = this.db
        .prepare(`
          SELECT sp.user_id AS sellerUserId, so.order_number AS orderNumber
          FROM sell_orders so
          JOIN seller_profiles sp ON sp.id = so.seller_id
          WHERE so.id = ?
        `)
        .get(shipment.sell_order_id) as { sellerUserId: number; orderNumber: string } | undefined;

      if (sellerOwner) {
        this.communication.notifyEvent({
          userId: sellerOwner.sellerUserId,
          eventType: 'SHIPMENT_UPDATED',
          category: 'LOGISTICS',
          title: `Shipment ${shipment.shipment_number}: ${targetStatus.replaceAll('_', ' ')}`,
          body:
            input.description?.trim() ||
            `Shipment for order ${sellerOwner.orderNumber} is now ${targetStatus.replaceAll('_', ' ')}${nextAwb ? ` (AWB: ${nextAwb})` : ''}.`,
          referenceType: 'shipments',
          referenceId: shipmentPublicId,
        });
      }

      return {
        publicId: shipmentPublicId,
        shipmentNumber: shipment.shipment_number,
        previousStatus: shipment.status,
        status: targetStatus,
        awbNumber: nextAwb,
        trackingUrl: nextTrackingUrl,
      };
    })();
  }

  async syncShipmentTracking(actorUserId: number, actorType: 'SELLER' | 'ADMIN', shipmentPublicId: string, sellerIdFilter?: number) {
    const row = this.db
      .prepare(`
        SELECT s.id, s.seller_id, s.awb_number, s.courier_partner_id
        FROM shipments s
        WHERE s.public_id = ?
      `)
      .get(shipmentPublicId) as
      | { id: number; seller_id: number; awb_number: string | null; courier_partner_id: number | null }
      | undefined;
    if (!row) throw new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found');
    if (sellerIdFilter !== undefined && row.seller_id !== sellerIdFilter) {
      throw new ApiError(403, 'FORBIDDEN', 'Shipment does not belong to this seller');
    }
    if (!row.courier_partner_id || !row.awb_number) {
      return {
        synced: false,
        message: 'Courier partner and AWB number are required before querying live carrier tracking.',
        eventsAdded: 0,
      };
    }

    const courier = this.db
      .prepare(`
        SELECT id, public_id AS publicId, name, code, api_provider AS apiProvider,
               api_base_url AS apiBaseUrl, api_key_env_var AS apiKeyEnvVar,
               tracking_url_template AS trackingUrlTemplate,
               contact_person AS contactPerson, contact_phone AS contactPhone,
               contact_email AS contactEmail, support_url AS supportUrl,
               supports_pickup AS supportsPickup, supports_self_ship AS supportsSelfShip,
               supports_api_booking AS supportsApiBooking, status_mapping_json AS statusMappingJson,
               notes, is_active AS isActive
        FROM courier_partners WHERE id = ?
      `)
      .get(row.courier_partner_id) as CourierPartnerRecord;

    const live = await this.courierIntegration.fetchLiveTracking({ courier, awbNumber: row.awb_number });
    this.db.prepare("UPDATE shipments SET last_tracking_sync_at = datetime('now') WHERE id = ?").run(row.id);

    if (!live.available || live.events.length === 0) {
      return { synced: false, message: live.message, eventsAdded: 0 };
    }

    let added = 0;
    for (const ev of live.events) {
      const exists = this.db
        .prepare('SELECT id FROM shipment_tracking_events WHERE shipment_id = ? AND external_event_code = ? AND occurred_at = ?')
        .get(row.id, ev.externalEventCode, ev.occurredAt);
      if (exists) continue;
      if (ev.mappedStatus) {
        this.updateShipmentStatus(actorUserId, actorType, shipmentPublicId, {
          status: ev.mappedStatus,
          description: ev.description,
          location: ev.location || undefined,
          confirmationSource: 'COURIER_API',
          externalEventCode: ev.externalEventCode,
        });
      } else {
        this.db
          .prepare(`
            INSERT INTO shipment_tracking_events (
              shipment_id, event_code, event_description, location, occurred_at,
              confirmation_source, external_event_code, raw_summary_json, confirmed_at
            ) VALUES (?, ?, ?, ?, ?, 'COURIER_API', ?, ?, datetime('now'))
          `)
          .run(row.id, ev.externalEventCode, ev.description, ev.location, ev.occurredAt, ev.externalEventCode, JSON.stringify(ev.raw));
      }
      added++;
    }

    return { synced: true, message: live.message, eventsAdded: added };
  }

  ingestCourierWebhook(
    courierCode: string,
    rawBody: string,
    signatureHeader: string | undefined,
    payload: {
      awbNumber: string;
      eventCode: string;
      description?: string;
      location?: string;
      occurredAt?: string;
    }
  ) {
    if (!this.courierIntegration.verifyWebhookSignature(rawBody, signatureHeader)) {
      throw new ApiError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Courier webhook signature verification failed');
    }

    const courier = this.db
      .prepare(`
        SELECT id, public_id AS publicId, name, code, status_mapping_json AS statusMappingJson
        FROM courier_partners WHERE UPPER(code) = UPPER(?) AND is_active = 1
      `)
      .get(courierCode) as (Pick<CourierPartnerRecord, 'id' | 'publicId' | 'name' | 'code' | 'statusMappingJson'>) | undefined;
    if (!courier) throw new ApiError(404, 'COURIER_NOT_FOUND', `Active courier partner ${courierCode} not found`);

    const shipment = this.db
      .prepare('SELECT public_id FROM shipments WHERE awb_number = ? AND (courier_partner_id = ? OR courier_partner_id IS NULL) ORDER BY id DESC LIMIT 1')
      .get(payload.awbNumber.trim(), courier.id) as { public_id: string } | undefined;
    if (!shipment) {
      throw new ApiError(404, 'SHIPMENT_NOT_FOUND_FOR_AWB', `No shipment matches AWB ${payload.awbNumber}`);
    }

    const mapped = this.courierIntegration.mapExternalStatus(courier, payload.eventCode);
    if (!mapped) {
      throw new ApiError(400, 'UNMAPPED_COURIER_EVENT', `External status "${payload.eventCode}" is not mapped for ${courier.code}`);
    }

    return this.updateShipmentStatus(0, 'SYSTEM', shipment.public_id, {
      status: mapped,
      description: payload.description || `${courier.name}: ${payload.eventCode}`,
      location: payload.location,
      confirmationSource: 'COURIER_WEBHOOK',
      externalEventCode: payload.eventCode,
    });
  }

  getShipmentTimeline(shipmentPublicId: string, sellerIdFilter?: number) {
    const shipment = this.db
      .prepare(`
        SELECT s.id, s.public_id AS publicId, s.shipment_number AS shipmentNumber,
               s.sell_order_id AS sellOrderId, s.seller_id AS sellerId,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sp.full_name AS sellerName,
               s.shipment_mode AS shipmentMode, s.awb_number AS awbNumber,
               s.tracking_url AS trackingUrl, s.status,
               s.origin_label AS originLabel, s.origin_pincode AS originPincode,
               s.destination_label AS destinationLabel, s.destination_pincode AS destinationPincode,
               s.package_count AS packageCount, s.device_count AS deviceCount,
               s.self_dispatch_courier_name AS selfDispatchCourierName,
               s.dispatched_at AS dispatchedAt, s.expected_delivery_at AS expectedDeliveryAt,
               s.delivered_at AS deliveredAt, s.actual_delivery_at AS actualDeliveryAt,
               s.courier_booking_ref AS courierBookingRef, s.courier_booking_status AS courierBookingStatus,
               s.last_tracking_sync_at AS lastTrackingSyncAt,
               cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               cur.public_id AS courierPublicId, COALESCE(cur.name, s.self_dispatch_courier_name) AS courierName,
               cur.code AS courierCode
        FROM shipments s
        JOIN sell_orders so ON so.id = s.sell_order_id
        JOIN seller_profiles sp ON sp.id = s.seller_id
        LEFT JOIN checkpoints cp ON cp.id = s.checkpoint_id
        LEFT JOIN courier_partners cur ON cur.id = s.courier_partner_id
        WHERE s.public_id = ?
      `)
      .get(shipmentPublicId) as Record<string, unknown> | undefined;

    if (!shipment) throw new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found');
    if (sellerIdFilter !== undefined && Number(shipment.sellerId) !== sellerIdFilter) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this shipment');
    }

    const items = this.db
      .prepare(`
        SELECT soi.public_id AS itemPublicId, soi.item_status AS itemStatus,
               d.public_id AS devicePublicId, b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, di.imei_1 AS imei1, di.imei_2 AS imei2
        FROM shipment_items si
        JOIN sell_order_items soi ON soi.id = si.sell_order_item_id
        JOIN devices d ON d.id = si.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE si.shipment_id = ?
      `)
      .all(shipment.id);

    const trackingEvents = this.db
      .prepare(`
        SELECT event_code AS eventCode, event_description AS eventDescription,
               location, confirmation_source AS confirmationSource,
               external_event_code AS externalEventCode, occurred_at AS occurredAt, confirmed_at AS confirmedAt
        FROM shipment_tracking_events
        WHERE shipment_id = ?
        ORDER BY id DESC
      `)
      .all(shipment.id);

    const receivingReports = this.db
      .prepare(`
        SELECT public_id AS publicId, report_number AS reportNumber, arrival_at AS arrivalAt,
               package_condition AS packageCondition, package_seal_intact AS packageSealIntact,
               expected_device_count AS expectedDeviceCount, received_device_count AS receivedDeviceCount,
               shortage_count AS shortageCount, mismatch_count AS mismatchCount,
               handover_confirmed AS handoverConfirmed, handover_confirmed_at AS handoverConfirmedAt
        FROM shipment_receiving_reports
        WHERE shipment_id = ?
        ORDER BY id DESC
      `)
      .all(shipment.id);

    const { id: _id, sellOrderId: _oid, sellerId: _sid, ...clean } = shipment;
    return { ...clean, items, trackingEvents, receivingReports };
  }

  lookupForReceiving(query: string) {
    const q = query.trim();
    if (!q) {
      throw new ApiError(400, 'QUERY_REQUIRED', 'Enter Order ID, Shipment ID, AWB, or IMEI to search');
    }
    const likeQ = `%${q}%`;

    const shipments = this.db
      .prepare(`
        SELECT DISTINCT s.id, s.public_id AS publicId, s.shipment_number AS shipmentNumber,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               s.shipment_mode AS shipmentMode, s.awb_number AS awbNumber,
               s.status, s.package_count AS packageCount, s.device_count AS deviceCount,
               s.origin_label AS originLabel, s.destination_label AS destinationLabel,
               s.dispatched_at AS dispatchedAt, s.expected_delivery_at AS expectedDeliveryAt,
               cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               COALESCE(cur.name, s.self_dispatch_courier_name) AS courierName
        FROM shipments s
        JOIN sell_orders so ON so.id = s.sell_order_id
        JOIN seller_profiles sp ON sp.id = s.seller_id
        LEFT JOIN checkpoints cp ON cp.id = s.checkpoint_id
        LEFT JOIN courier_partners cur ON cur.id = s.courier_partner_id
        LEFT JOIN shipment_items si ON si.shipment_id = s.id
        LEFT JOIN device_imeis di ON di.device_id = si.device_id
        WHERE s.shipment_number LIKE ? OR s.public_id = ? OR s.awb_number LIKE ?
           OR so.order_number LIKE ? OR so.public_id = ? OR di.imei_1 LIKE ? OR di.imei_2 LIKE ?
        ORDER BY s.id DESC
        LIMIT 20
      `)
      .all(likeQ, q, likeQ, likeQ, q, likeQ, likeQ) as Array<Record<string, unknown>>;

    const getItems = this.db.prepare(`
      SELECT soi.public_id AS itemPublicId, soi.item_status AS itemStatus,
             d.public_id AS devicePublicId, b.name AS brandName, dm.model_name AS modelName,
             dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, di.imei_1 AS imei1, di.imei_2 AS imei2,
             drr.public_id AS existingReceivingPublicId, drr.recorded_imei_1 AS recordedImei1,
             drr.imei_matched AS imeiMatched, drr.received_status AS receivedStatus
      FROM shipment_items si
      JOIN sell_order_items soi ON soi.id = si.sell_order_item_id
      JOIN devices d ON d.id = si.device_id
      JOIN brands b ON b.id = d.brand_id
      JOIN device_models dm ON dm.id = d.model_id
      JOIN device_variants dv ON dv.id = d.variant_id
      JOIN device_imeis di ON di.device_id = d.id
      LEFT JOIN device_receiving_records drr ON drr.sell_order_item_id = soi.id
      WHERE si.shipment_id = ?
    `);

    return shipments.map((s) => {
      const items = getItems.all(s.id);
      const { id: _id, ...rest } = s;
      return { ...rest, items };
    });
  }

  async recordDeviceReceiving(
    adminUserId: number,
    shipmentPublicId: string,
    input: {
      checkpointPublicId: string;
      packageCondition?: 'INTACT' | 'MINOR_DAMAGE' | 'TAMPERED' | 'OPENED' | 'WET_DAMAGED';
      packageSealIntact?: boolean;
      expectedPackageCount?: number;
      receivedPackageCount?: number;
      receivedPhoneCount?: number;
      photoFileIds?: string[];
      confirmHandover?: boolean;
      handoverNotes?: string;
      summaryNotes?: string;
      items: Array<{
        itemPublicId: string;
        packageSealIntact: boolean;
        physicalMatch: boolean;
        recordedImei1?: string;
        recordedImei2?: string;
        receivedStatus?: 'RECEIVED' | 'SHORTAGE_MISSING' | 'IMEI_MISMATCH' | 'DAMAGED_IN_TRANSIT';
        mismatchType?: string;
        photoFileIds?: string[];
        notes?: string;
      }>;
    }
  ) {
    const shipment = this.db
      .prepare('SELECT id, shipment_number, sell_order_id, status, package_count, device_count FROM shipments WHERE public_id = ?')
      .get(shipmentPublicId) as
      | { id: number; shipment_number: string; sell_order_id: number; status: string; package_count: number; device_count: number }
      | undefined;
    if (!shipment) {
      throw new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found');
    }

    const cp = this.db
      .prepare('SELECT id, public_id, code, name, city, branch_id FROM checkpoints WHERE public_id = ?')
      .get(input.checkpointPublicId) as { id: number; public_id: string; code: string; name: string; city: string; branch_id: number | null } | undefined;
    if (!cp) {
      throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Checkpoint not found');
    }

    const shipmentItemsCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM shipment_items WHERE shipment_id = ?')
      .get(shipment.id) as { cnt: number };
    const expectedDeviceCount = Math.max(shipmentItemsCountRow.cnt, shipment.device_count || input.items.length);
    const expectedPackageCount = input.expectedPackageCount ?? shipment.package_count ?? 1;
    const receivedPackageCount = input.receivedPackageCount ?? expectedPackageCount;

    const topSealIntact =
      input.packageSealIntact !== undefined
        ? input.packageSealIntact
        : input.items.every((i) => i.packageSealIntact);
    const packageCondition = input.packageCondition || (topSealIntact ? 'INTACT' : 'TAMPERED');
    const reportPhotoIds = Array.from(new Set(input.photoFileIds || []));

    const result = this.db.transaction(() => {
      const reportPublicId = generatePublicId('rcr');
      const reportNumber = generateImmutableRef('RCV');

      // Insert preliminary report row so FK references work cleanly
      const repRes = this.db
        .prepare(`
          INSERT INTO shipment_receiving_reports (
            public_id, report_number, shipment_id, sell_order_id, checkpoint_id,
            received_by, package_condition, package_seal_intact,
            expected_package_count, received_package_count,
            expected_device_count, received_device_count, shortage_count, mismatch_count,
            handover_confirmed, handover_confirmed_by, handover_confirmed_at, handover_notes,
            photo_file_ids_json, summary_notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          reportPublicId,
          reportNumber,
          shipment.id,
          shipment.sell_order_id,
          cp.id,
          adminUserId,
          packageCondition,
          topSealIntact ? 1 : 0,
          expectedPackageCount,
          receivedPackageCount,
          expectedDeviceCount,
          input.confirmHandover ? 1 : 0,
          input.confirmHandover ? adminUserId : null,
          input.confirmHandover ? new Date().toISOString() : null,
          input.handoverNotes?.trim() || null,
          JSON.stringify(reportPhotoIds),
          input.summaryNotes?.trim() || null
        );
      const reportId = Number(repRes.lastInsertRowid);

      const records: Array<{
        receivingPublicId: string;
        itemPublicId: string;
        imeiMatched: boolean;
        receivedStatus: string;
        mismatchType: string | null;
      }> = [];

      let receivedCount = 0;
      let mismatchCount = 0;
      let shortageCount = 0;

      for (const entry of input.items) {
        const item = this.db
          .prepare(`
            SELECT soi.id, soi.device_id, soi.item_status, di.imei_1, di.imei_2
            FROM sell_order_items soi
            JOIN shipment_items si ON si.sell_order_item_id = soi.id
            JOIN device_imeis di ON di.device_id = soi.device_id
            WHERE soi.public_id = ? AND si.shipment_id = ?
          `)
          .get(entry.itemPublicId, shipment.id) as
          | { id: number; device_id: number; item_status: string; imei_1: string; imei_2: string | null }
          | undefined;

        if (!item) {
          throw new ApiError(404, 'SHIPMENT_ITEM_NOT_FOUND', `Item ${entry.itemPublicId} not in shipment`);
        }

        const recordedImei1 = entry.recordedImei1?.trim() || null;
        const recordedImei2 = entry.recordedImei2?.trim() || null;
        let imeiMatched = true;
        if (recordedImei1 && recordedImei1 !== item.imei_1 && recordedImei1 !== item.imei_2) {
          imeiMatched = false;
        }
        if (recordedImei2 && recordedImei2 !== item.imei_2 && recordedImei2 !== item.imei_1) {
          imeiMatched = false;
        }

        const receivedStatus =
          entry.receivedStatus ||
          (!imeiMatched ? 'IMEI_MISMATCH' : !entry.physicalMatch ? 'DAMAGED_IN_TRANSIT' : 'RECEIVED');

        if (receivedStatus === 'SHORTAGE_MISSING') {
          shortageCount++;
        } else {
          receivedCount++;
          if (!imeiMatched || !entry.physicalMatch || !entry.packageSealIntact || receivedStatus !== 'RECEIVED') {
            mismatchCount++;
          }
        }

        const mismatchType =
          entry.mismatchType?.trim() ||
          (!imeiMatched
            ? 'IMEI_MISMATCH'
            : receivedStatus === 'SHORTAGE_MISSING'
              ? 'SHORTAGE'
              : !entry.physicalMatch
                ? 'PHYSICAL_MISMATCH'
                : !entry.packageSealIntact
                  ? 'SEAL_BROKEN'
                  : null);

        const existingRec = this.db
          .prepare('SELECT id, public_id FROM device_receiving_records WHERE sell_order_item_id = ?')
          .get(item.id) as { id: number; public_id: string } | undefined;

        let recPublicId: string;
        if (existingRec) {
          recPublicId = existingRec.public_id;
          this.db
            .prepare(`
              UPDATE device_receiving_records
              SET shipment_id = ?, checkpoint_id = ?, branch_id = ?, received_by = ?, receiving_report_id = ?,
                  package_seal_intact = ?, physical_match = ?,
                  recorded_imei_1 = ?, recorded_imei_2 = ?, imei_matched = ?,
                  received_status = ?, mismatch_type = ?, photo_file_ids_json = ?,
                  received_at = datetime('now'), notes = ?
              WHERE id = ?
            `)
            .run(
              shipment.id,
              cp.id,
              cp.branch_id ?? null,
              adminUserId,
              reportId,
              entry.packageSealIntact ? 1 : 0,
              entry.physicalMatch ? 1 : 0,
              recordedImei1,
              recordedImei2,
              imeiMatched ? 1 : 0,
              receivedStatus,
              mismatchType,
              JSON.stringify(entry.photoFileIds || []),
              entry.notes ?? null,
              existingRec.id
            );
        } else {
          recPublicId = generatePublicId('rcv');
          this.db
            .prepare(`
              INSERT INTO device_receiving_records (
                public_id, shipment_id, sell_order_item_id, device_id,
                checkpoint_id, branch_id, received_by, receiving_report_id,
                package_seal_intact, physical_match,
                recorded_imei_1, recorded_imei_2, imei_matched,
                received_status, mismatch_type, photo_file_ids_json, notes
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .run(
              recPublicId,
              shipment.id,
              item.id,
              item.device_id,
              cp.id,
              cp.branch_id ?? null,
              adminUserId,
              reportId,
              entry.packageSealIntact ? 1 : 0,
              entry.physicalMatch ? 1 : 0,
              recordedImei1,
              recordedImei2,
              imeiMatched ? 1 : 0,
              receivedStatus,
              mismatchType,
              JSON.stringify(entry.photoFileIds || []),
              entry.notes ?? null
            );
        }

        const nextItemStatus =
          receivedStatus === 'SHORTAGE_MISSING' || receivedStatus === 'IMEI_MISMATCH'
            ? 'UNDER_INVESTIGATION'
            : 'RECEIVED';

        this.db
          .prepare(`
            UPDATE sell_order_items
            SET item_status = ?,
                investigation_reason = CASE WHEN ? = 'UNDER_INVESTIGATION' THEN COALESCE(?, investigation_reason) ELSE investigation_reason END,
                version = version + 1,
                updated_by = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(nextItemStatus, nextItemStatus, mismatchType || 'Receiving discrepancy flagged', adminUserId, item.id);

        this.db
          .prepare(`
            INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(
            shipment.sell_order_id,
            item.id,
            item.item_status,
            nextItemStatus,
            adminUserId,
            nextItemStatus === 'UNDER_INVESTIGATION'
              ? `Flagged during receiving (${mismatchType || receivedStatus})`
              : `Received at QC checkpoint ${cp.code}`
          );

        records.push({
          receivingPublicId: recPublicId,
          itemPublicId: entry.itemPublicId,
          imeiMatched,
          receivedStatus,
          mismatchType,
        });
      }

      const finalReceivedDevices =
        input.receivedPhoneCount !== undefined ? input.receivedPhoneCount : receivedCount;
      const computedShortage = Math.max(shortageCount, Math.max(0, expectedDeviceCount - finalReceivedDevices));

      this.db
        .prepare(`
          UPDATE shipment_receiving_reports
          SET received_device_count = ?, shortage_count = ?, mismatch_count = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(finalReceivedDevices, computedShortage, mismatchCount, reportId);

      const nextShipmentStatus: ShipmentStatus =
        computedShortage > 0 || packageCondition === 'TAMPERED' || packageCondition === 'WET_DAMAGED'
          ? 'EXCEPTION'
          : 'RECEIVED_AT_CHECKPOINT';

      this.db
        .prepare(`
          UPDATE shipments
          SET status = ?,
              checkpoint_id = ?,
              delivered_at = COALESCE(delivered_at, datetime('now')),
              actual_delivery_at = COALESCE(actual_delivery_at, datetime('now')),
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(nextShipmentStatus, cp.id, adminUserId, shipment.id);

      this.db
        .prepare(`
          INSERT INTO shipment_tracking_events (
            shipment_id, event_code, event_description, location,
            confirmation_source, confirmed_at, recorded_by
          )
          VALUES (?, ?, ?, ?, 'STAFF_VERIFIED', datetime('now'), ?)
        `)
        .run(
          shipment.id,
          nextShipmentStatus,
          `Receiving report ${reportNumber}: ${finalReceivedDevices}/${expectedDeviceCount} device(s) logged (shortage: ${computedShortage}, mismatches: ${mismatchCount})`,
          `${cp.name}, ${cp.city}`,
          adminUserId
        );

      const order = this.db
        .prepare('SELECT status FROM sell_orders WHERE id = ?')
        .get(shipment.sell_order_id) as { status: string };

      if (!['RECEIVED', 'RECEIVED_AT_CHECKPOINT', 'UNDER_INSPECTION', 'PURCHASE_APPROVED', 'CLOSED'].includes(order.status)) {
        this.db
          .prepare("UPDATE sell_orders SET status = 'RECEIVED_AT_CHECKPOINT', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(adminUserId, shipment.sell_order_id);

        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, 'RECEIVED_AT_CHECKPOINT', ?, ?)
          `)
          .run(shipment.sell_order_id, order.status, adminUserId, `Shipment ${shipment.shipment_number} received at ${cp.code} (${reportNumber})`);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'SHIPMENT_RECEIVED_REPORT_LOGGED',
        entityType: 'shipment_receiving_reports',
        entityId: reportPublicId,
        after: {
          reportNumber,
          shipmentPublicId,
          checkpointCode: cp.code,
          expectedDeviceCount,
          receivedDeviceCount: finalReceivedDevices,
          shortageCount: computedShortage,
          mismatchCount,
          handoverConfirmed: Boolean(input.confirmHandover),
        },
      });

      const orderWithSeller = this.db
        .prepare(`
          SELECT so.public_id AS orderPublicId, so.order_number AS orderNumber, sp.user_id AS sellerUserId
          FROM sell_orders so
          JOIN seller_profiles sp ON sp.id = so.seller_id
          WHERE so.id = ?
        `)
        .get(shipment.sell_order_id) as { orderPublicId: string; orderNumber: string; sellerUserId: number } | undefined;

      if (orderWithSeller) {
        this.communication.notifyEvent({
          userId: orderWithSeller.sellerUserId,
          eventType: 'DEVICE_RECEIVED',
          category: 'LOGISTICS',
          title: `Devices Received at ${cp.name} (${orderWithSeller.orderNumber})`,
          body: `Receiving report ${reportNumber}: ${finalReceivedDevices}/${expectedDeviceCount} device(s) logged at checkpoint ${cp.code}.`,
          referenceType: 'sell_orders',
          referenceId: orderWithSeller.orderPublicId,
        });
      }

      return {
        shipmentPublicId,
        receivingReportPublicId: reportPublicId,
        reportNumber,
        shipmentStatus: nextShipmentStatus,
        expectedDeviceCount,
        receivedDeviceCount: finalReceivedDevices,
        shortageCount: computedShortage,
        mismatchCount,
        handoverConfirmed: Boolean(input.confirmHandover),
        receivedItems: records,
      };
    })();

    const trig = await this.docAutomation.triggerStageDocuments(
      adminUserId,
      'PHYSICAL_RECEIPT',
      { shipmentPublicId, receivingReportPublicId: result.receivingReportPublicId },
      { automatic: true }
    );

    return {
      ...result,
      triggeredDocuments: trig.triggered,
    };
  }

  listReceivingReports(pagination: { limit: number; offset: number }, checkpointPublicId?: string) {
    const conds = ['1=1'];
    const params: unknown[] = [];
    if (checkpointPublicId) {
      conds.push('cp.public_id = ?');
      params.push(checkpointPublicId);
    }
    const where = conds.join(' AND ');
    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM shipment_receiving_reports r
        JOIN checkpoints cp ON cp.id = r.checkpoint_id
        WHERE ${where}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT r.public_id AS publicId, r.report_number AS reportNumber,
               s.public_id AS shipmentPublicId, s.shipment_number AS shipmentNumber,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sp.full_name AS sellerName,
               cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               r.arrival_at AS arrivalAt, r.package_condition AS packageCondition,
               r.package_seal_intact AS packageSealIntact,
               r.expected_package_count AS expectedPackageCount, r.received_package_count AS receivedPackageCount,
               r.expected_device_count AS expectedDeviceCount, r.received_device_count AS receivedDeviceCount,
               r.shortage_count AS shortageCount, r.mismatch_count AS mismatchCount,
               r.handover_confirmed AS handoverConfirmed, r.handover_confirmed_at AS handoverConfirmedAt,
               au.employee_code AS receivedByCode
        FROM shipment_receiving_reports r
        JOIN shipments s ON s.id = r.shipment_id
        JOIN sell_orders so ON so.id = r.sell_order_id
        JOIN seller_profiles sp ON sp.id = so.seller_id
        JOIN checkpoints cp ON cp.id = r.checkpoint_id
        LEFT JOIN admin_users au ON au.user_id = r.received_by
        WHERE ${where}
        ORDER BY r.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset) as Array<Record<string, unknown>>;

    return {
      items: items.map((r) => ({
        ...r,
        packageSealIntact: Number(r.packageSealIntact) === 1,
        handoverConfirmed: Number(r.handoverConfirmed) === 1,
      })),
      total: countRow.cnt,
    };
  }

  getReceivingReport(reportPublicId: string) {
    const report = this.db
      .prepare(`
        SELECT r.id, r.public_id AS publicId, r.report_number AS reportNumber,
               s.public_id AS shipmentPublicId, s.shipment_number AS shipmentNumber,
               s.awb_number AS awbNumber, s.shipment_mode AS shipmentMode,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               cp.city AS checkpointCity, cp.state AS checkpointState, cp.phone AS checkpointPhone,
               r.arrival_at AS arrivalAt, r.package_condition AS packageCondition,
               r.package_seal_intact AS packageSealIntact,
               r.expected_package_count AS expectedPackageCount, r.received_package_count AS receivedPackageCount,
               r.expected_device_count AS expectedDeviceCount, r.received_device_count AS receivedDeviceCount,
               r.shortage_count AS shortageCount, r.mismatch_count AS mismatchCount,
               r.handover_confirmed AS handoverConfirmed, r.handover_confirmed_at AS handoverConfirmedAt,
               r.handover_notes AS handoverNotes, r.photo_file_ids_json AS photoFileIdsJson,
               r.summary_notes AS summaryNotes,
               au.employee_code AS receivedByCode, hc.employee_code AS handoverConfirmedByCode
        FROM shipment_receiving_reports r
        JOIN shipments s ON s.id = r.shipment_id
        JOIN sell_orders so ON so.id = r.sell_order_id
        JOIN seller_profiles sp ON sp.id = so.seller_id
        JOIN checkpoints cp ON cp.id = r.checkpoint_id
        LEFT JOIN admin_users au ON au.user_id = r.received_by
        LEFT JOIN admin_users hc ON hc.user_id = r.handover_confirmed_by
        WHERE r.public_id = ?
      `)
      .get(reportPublicId) as Record<string, unknown> | undefined;

    if (!report) throw new ApiError(404, 'RECEIVING_REPORT_NOT_FOUND', 'Receiving report not found');

    const itemRecords = this.db
      .prepare(`
        SELECT drr.public_id AS receivingPublicId, soi.public_id AS itemPublicId,
               b.name AS brandName, dm.model_name AS modelName, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
               di.imei_1 AS declaredImei1, di.imei_2 AS declaredImei2,
               drr.recorded_imei_1 AS recordedImei1, drr.recorded_imei_2 AS recordedImei2,
               drr.imei_matched AS imeiMatched, drr.package_seal_intact AS packageSealIntact,
               drr.physical_match AS physicalMatch, drr.received_status AS receivedStatus,
               drr.mismatch_type AS mismatchType, drr.photo_file_ids_json AS photoFileIdsJson,
               drr.notes
        FROM device_receiving_records drr
        JOIN sell_order_items soi ON soi.id = drr.sell_order_item_id
        JOIN devices d ON d.id = drr.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE drr.receiving_report_id = ?
        ORDER BY drr.id ASC
      `)
      .all(report.id) as Array<Record<string, unknown>>;

    const reportPhotoIds = safeJsonParse<string[]>(report.photoFileIdsJson as string, []);
    const photos = reportPhotoIds.map((fid) => ({
      filePublicId: fid,
      signedUrl: this.storage.createSignedDownloadUrl(fid, 600).url,
    }));

    const { id: _id, photoFileIdsJson: _pJson, ...rest } = report;
    return {
      ...rest,
      packageSealIntact: Number(report.packageSealIntact) === 1,
      handoverConfirmed: Number(report.handoverConfirmed) === 1,
      photos,
      items: itemRecords.map(({ photoFileIdsJson, ...itemRest }) => {
        const ids = safeJsonParse<string[]>(photoFileIdsJson as string, []);
        return {
          ...itemRest,
          imeiMatched: Number(itemRest.imeiMatched) === 1,
          packageSealIntact: Number(itemRest.packageSealIntact) === 1,
          physicalMatch: Number(itemRest.physicalMatch) === 1,
          photos: ids.map((fid) => ({
            filePublicId: fid,
            signedUrl: this.storage.createSignedDownloadUrl(fid, 600).url,
          })),
        };
      }),
    };
  }

  buildReceivingReportPdfBuffer(reportPublicId: string) {
    const data = this.getReceivingReport(reportPublicId) as unknown as Record<string, unknown> & {
      reportNumber: string;
      orderNumber: string;
      shipmentNumber: string;
      awbNumber?: string | null;
      sellerName: string;
      checkpointCode: string;
      checkpointName: string;
      arrivalAt: string;
      packageCondition: string;
      packageSealIntact: boolean;
      expectedPackageCount: number;
      receivedPackageCount: number;
      expectedDeviceCount: number;
      receivedDeviceCount: number;
      shortageCount: number;
      mismatchCount: number;
      handoverConfirmed: boolean;
      handoverConfirmedAt?: string | null;
      handoverNotes?: string | null;
      summaryNotes?: string | null;
      receivedByCode?: string | null;
      items: Array<Record<string, unknown>>;
    };

    const lines: string[] = [
      `Order Number: ${data.orderNumber}   |   Shipment: ${data.shipmentNumber}`,
      `AWB Number: ${data.awbNumber || 'N/A'}   |   Seller: ${data.sellerName}`,
      `Checkpoint: ${data.checkpointName} (${data.checkpointCode})`,
      `Arrival Time: ${data.arrivalAt}   |   Staff: ${data.receivedByCode || 'ADMIN'}`,
      `Package Condition: ${data.packageCondition}   |   Seal Intact: ${data.packageSealIntact ? 'YES' : 'NO'}`,
      `Packages Expected / Received: ${data.expectedPackageCount} / ${data.receivedPackageCount}`,
      `Devices Expected / Received: ${data.expectedDeviceCount} / ${data.receivedDeviceCount}   |   Shortages: ${data.shortageCount}   |   Mismatches: ${data.mismatchCount}`,
      `Handover Confirmed: ${data.handoverConfirmed ? `YES (${data.handoverConfirmedAt || ''})` : 'PENDING'}`,
      data.handoverNotes ? `Handover Notes: ${data.handoverNotes}` : '',
      data.summaryNotes ? `Summary Notes: ${data.summaryNotes}` : '',
      '------------------------------------------------------------------------',
      'ITEM-LEVEL RECEIVING & IMEI VERIFICATION:',
    ].filter((x) => x !== '');

    for (const item of data.items) {
      lines.push(
        `- ${item.brandName} ${item.modelName} (${item.ramGb}/${item.storageGb}GB) | Status: ${item.receivedStatus}`
      );
      lines.push(
        `  Declared IMEI: ${item.declaredImei1} | Recorded IMEI: ${item.recordedImei1 || 'Not scanned'} | Match: ${item.imeiMatched ? 'YES' : 'MISMATCH'}${item.mismatchType ? ` | Flag: ${item.mismatchType}` : ''}`
      );
      if (item.notes) {
        lines.push(`  Notes: ${item.notes}`);
      }
    }

    const buffer = buildLegalDocumentPdf({
      title: 'Checkpoint Shipment Receiving & Handover Report',
      documentNumber: data.reportNumber,
      subtitle: `${data.checkpointCode} - ${data.orderNumber}`,
      bodyLines: lines,
      footerNote: `Shipment ${data.shipmentNumber} | Checkpoint ${data.checkpointCode}`,
    });

    return {
      filename: `${data.reportNumber}.pdf`,
      buffer,
    };
  }
}
