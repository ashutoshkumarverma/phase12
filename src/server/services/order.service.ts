import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import type { SellerCategory } from '../models/types.ts';
import { generateImmutableRef, generatePublicId, isValidImei } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { EXPECTED_PRICE_DISCLAIMER, normalizePhotoCategoryForRequirement } from './device.service.ts';
import { DocumentAutomationService } from './document-automation.service.ts';
import { PricingEngineService } from './pricing-engine.service.ts';
import { SettingsService } from './settings.service.ts';
import { StorageService } from './storage.service.ts';
import { MapProviderService, haversineDistanceKm } from './map-provider.service.ts';

const GRADE_MULTIPLIER: Record<string, number> = {
  A_MINT: 0.92,
  B_GOOD: 0.78,
  C_FAIR: 0.6,
  D_DAMAGED: 0.35,
};

export class OrderService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly storage: StorageService;
  private readonly maps: MapProviderService;
  private readonly docAutomation: DocumentAutomationService;
  private readonly communication: CommunicationService;
  private readonly pricingEngine: PricingEngineService;

  constructor(
    db: AppDatabase,
    config?: AppConfig,
    docAutomation?: DocumentAutomationService,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    const resolvedConfig = config || getConfig();
    this.storage = new StorageService(db, resolvedConfig);
    this.maps = new MapProviderService(db, resolvedConfig, this.settings);
    this.docAutomation = docAutomation || new DocumentAutomationService(db, resolvedConfig);
    this.communication = communication || new CommunicationService(db, resolvedConfig);
    this.pricingEngine = new PricingEngineService(db);
  }

  createSellOrder(
    userId: number,
    sellerId: number,
    sellerCategory: SellerCategory,
    input: {
      devicePublicIds: string[];
      submissionType?: 'SINGLE' | 'MULTI_DEVICE' | 'BULK';
      fulfillmentMode: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP';
      pickupAddressPublicId?: string;
      assignedCheckpointPublicId?: string;
      sellerNotes?: string;
      strictPhotoCheck?: boolean;
    }
  ) {
    // 1. Check seller eligibility
    const sellerEligibility = this.db
      .prepare(`
        SELECT sp.id, sp.full_name, sp.onboarding_status, sp.kyc_status, u.account_status
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        WHERE sp.id = ? AND sp.deleted_at IS NULL
      `)
      .get(sellerId) as
      | {
          id: number;
          full_name: string;
          onboarding_status: string;
          kyc_status: string;
          account_status: string;
        }
      | undefined;

    if (!sellerEligibility) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller profile not found');
    }
    if (sellerEligibility.account_status !== 'ACTIVE') {
      throw new ApiError(403, 'SELLER_ACCOUNT_INACTIVE', 'Seller account is not active');
    }
    if (sellerEligibility.onboarding_status === 'REJECTED' || sellerEligibility.onboarding_status === 'SUSPENDED') {
      throw new ApiError(
        403,
        'SELLER_NOT_ELIGIBLE',
        `Seller account onboarding status (${sellerEligibility.onboarding_status}) is not eligible to submit orders`
      );
    }
    const requireApprovedSeller = this.settings.getBoolean('orders.require_approved_seller_for_submission', false);
    if (requireApprovedSeller && sellerEligibility.onboarding_status !== 'APPROVED') {
      throw new ApiError(403, 'SELLER_APPROVAL_REQUIRED', 'Seller onboarding must be approved before submitting orders');
    }

    const uniqueDeviceIds = Array.from(new Set(input.devicePublicIds));
    if (uniqueDeviceIds.length === 0) {
      throw new ApiError(400, 'EMPTY_ORDER_DEVICES', 'At least one device is required to create a sell order');
    }

    const bulkMin = this.settings.getNumber('orders.bulk_min_devices', 5);
    let orderType: 'SINGLE' | 'MULTI_DEVICE' | 'BULK';
    if (input.submissionType === 'BULK' || uniqueDeviceIds.length >= bulkMin) {
      orderType = 'BULK';
    } else if (input.submissionType === 'MULTI_DEVICE' || uniqueDeviceIds.length > 1) {
      orderType = 'MULTI_DEVICE';
    } else {
      orderType = 'SINGLE';
    }

    if (orderType === 'BULK' && sellerCategory === 'INDIVIDUAL') {
      throw new ApiError(
        403,
        'BULK_ORDER_CATEGORY_RESTRICTED',
        `Individual sellers cannot submit bulk orders without SHOP or BULK category approval (bulk threshold: ${bulkMin}+ devices)`
      );
    }

    let pickupAddressId: number | null = null;
    if (input.pickupAddressPublicId) {
      const addr = this.db
        .prepare('SELECT id FROM seller_addresses WHERE public_id = ? AND seller_id = ? AND deleted_at IS NULL')
        .get(input.pickupAddressPublicId, sellerId) as { id: number } | undefined;
      if (!addr) {
        throw new ApiError(404, 'PICKUP_ADDRESS_NOT_FOUND', 'Pickup address not found for this seller');
      }
      pickupAddressId = addr.id;
    } else if (input.fulfillmentMode === 'COURIER_PICKUP') {
      throw new ApiError(400, 'PICKUP_ADDRESS_REQUIRED', 'Pickup address is required for courier pickup');
    }

    let checkpointId: number | null = null;
    let branchId: number | null = null;
    if (input.assignedCheckpointPublicId) {
      const cp = this.db
        .prepare("SELECT id, branch_id FROM checkpoints WHERE public_id = ? AND is_active = 1 AND status = 'ACTIVE'")
        .get(input.assignedCheckpointPublicId) as { id: number; branch_id: number | null } | undefined;
      if (!cp) {
        throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Assigned checkpoint not found or inactive');
      }
      checkpointId = cp.id;
      branchId = cp.branch_id ?? null;
    }
    if (!branchId) {
      const hq = this.db.prepare("SELECT id FROM branches WHERE branch_code = 'BLR-HQ'").get() as { id: number } | undefined;
      branchId = hq?.id ?? null;
    }

    const enforcePhotos =
      input.strictPhotoCheck === true || this.settings.getBoolean('devices.enforce_required_photos_on_submit', false);
    const requiredPhotoCategories = this.settings.getJson<string[]>('devices.required_photo_categories', [
      'FRONT',
      'BACK',
      'LEFT_SIDE',
      'RIGHT_SIDE',
      'SCREEN_CONDITION',
      'IMEI',
    ]);

    const orderPublicId = generatePublicId('ord');
    const orderNumber = generateImmutableRef('ORD');

    const result = this.db.transaction(() => {
      const deviceRows: Array<{
        id: number;
        public_id: string;
        status: string;
        ownership_declaration: number;
        declared_condition_grade: string;
        expected_price_paise: number | null;
        base_procurement_price_paise: number;
        imei_1: string;
        imei_2: string | null;
        ocr_extracted_imei1: string | null;
        ocr_extracted_imei2: string | null;
        ocr_confirmed_by_seller: number;
      }> = [];

      const seenBatchImeis = new Map<string, string>();

      for (const devPubId of uniqueDeviceIds) {
        const dev = this.db
          .prepare(`
            SELECT d.id, d.public_id, d.status, d.ownership_declaration,
                   d.declared_condition_grade, d.expected_price_paise,
                   dv.base_procurement_price_paise,
                   di.imei_1, di.imei_2,
                   d.ocr_extracted_imei1, d.ocr_extracted_imei2, d.ocr_confirmed_by_seller
            FROM devices d
            JOIN device_variants dv ON dv.id = d.variant_id
            JOIN device_imeis di ON di.device_id = d.id
            WHERE d.public_id = ? AND d.seller_id = ? AND d.deleted_at IS NULL
          `)
          .get(devPubId, sellerId) as
          | {
              id: number;
              public_id: string;
              status: string;
              ownership_declaration: number;
              declared_condition_grade: string;
              expected_price_paise: number | null;
              base_procurement_price_paise: number;
              imei_1: string;
              imei_2: string | null;
              ocr_extracted_imei1: string | null;
              ocr_extracted_imei2: string | null;
              ocr_confirmed_by_seller: number;
            }
          | undefined;

        if (!dev) {
          throw new ApiError(404, 'DEVICE_NOT_FOUND', `Device ${devPubId} not found for seller`);
        }
        if (dev.status !== 'DRAFT') {
          throw new ApiError(409, 'DEVICE_ALREADY_IN_ORDER', `Device ${devPubId} is already in status ${dev.status}`);
        }
        if (dev.ownership_declaration !== 1) {
          throw new ApiError(400, 'OWNERSHIP_DECLARATION_REQUIRED', `Device ${devPubId} lacks ownership declaration`);
        }
        if (!isValidImei(dev.imei_1) || (dev.imei_2 && !isValidImei(dev.imei_2))) {
          throw new ApiError(400, 'INVALID_IMEI', `Device ${devPubId} has an invalid IMEI`);
        }
        if ((dev.ocr_extracted_imei1 || dev.ocr_extracted_imei2) && dev.ocr_confirmed_by_seller !== 1) {
          throw new ApiError(
            400,
            'OCR_CONFIRMATION_REQUIRED',
            `Device ${devPubId} requires seller confirmation of OCR-extracted IMEI`
          );
        }

        // Intra-order duplicate IMEI check
        if (seenBatchImeis.has(dev.imei_1)) {
          throw new ApiError(
            409,
            'DUPLICATE_IMEI_IN_ORDER',
            `IMEI ${dev.imei_1} appears more than once in this order (${seenBatchImeis.get(dev.imei_1)} and ${dev.public_id})`
          );
        }
        seenBatchImeis.set(dev.imei_1, dev.public_id);
        if (dev.imei_2) {
          if (seenBatchImeis.has(dev.imei_2)) {
            throw new ApiError(
              409,
              'DUPLICATE_IMEI_IN_ORDER',
              `IMEI ${dev.imei_2} appears more than once in this order`
            );
          }
          seenBatchImeis.set(dev.imei_2, dev.public_id);
        }

        // Cross-order active IMEI duplicate check (excluding this draft device itself)
        const activeConflict = this.db
          .prepare(`
            SELECT d2.public_id AS conflictingDevicePublicId
            FROM device_imeis di2
            JOIN devices d2 ON d2.id = di2.device_id
            WHERE di2.is_active_lock = 1 AND d2.id != ? AND d2.deleted_at IS NULL
              AND (di2.imei_1 = ? OR di2.imei_2 = ? OR (? IS NOT NULL AND (di2.imei_1 = ? OR di2.imei_2 = ?)))
            LIMIT 1
          `)
          .get(dev.id, dev.imei_1, dev.imei_1, dev.imei_2 ?? null, dev.imei_2 ?? null, dev.imei_2 ?? null) as
          | { conflictingDevicePublicId: string }
          | undefined;

        if (activeConflict) {
          throw new ApiError(
            409,
            'DUPLICATE_IMEI',
            `IMEI for device ${devPubId} conflicts with active device ${activeConflict.conflictingDevicePublicId}`
          );
        }

        // Configurable required photos validation
        if (enforcePhotos && requiredPhotoCategories.length > 0) {
          const uploadedTypes = (
            this.db
              .prepare('SELECT image_type AS imageType FROM device_images WHERE device_id = ? AND deleted_at IS NULL')
              .all(dev.id) as Array<{ imageType: string }>
          ).map((r) => normalizePhotoCategoryForRequirement(r.imageType));

          const uploadedSet = new Set(uploadedTypes);
          const missing = requiredPhotoCategories.filter((cat) => !uploadedSet.has(cat));
          if (missing.length > 0) {
            throw new ApiError(
              400,
              'MISSING_REQUIRED_PHOTOS',
              `Device ${devPubId} is missing required photographs: ${missing.join(', ')}`,
              { devicePublicId: devPubId, missingCategories: missing }
            );
          }
        }

        deviceRows.push(dev);
      }

      let expectedTotalPaise = 0;
      let sellerExpectedTotalSum = 0;
      let hasAnySellerExpectedPrice = false;

      const itemQuotes = deviceRows.map((d) => {
        const multiplier = GRADE_MULTIPLIER[d.declared_condition_grade] ?? 0.5;
        const quote = Math.round(d.base_procurement_price_paise * multiplier);
        expectedTotalPaise += quote;
        if (d.expected_price_paise != null) {
          hasAnySellerExpectedPrice = true;
          sellerExpectedTotalSum += d.expected_price_paise;
        } else {
          sellerExpectedTotalSum += quote;
        }
        return { device: d, quote };
      });

      const sellerExpectedTotalPaise = hasAnySellerExpectedPrice ? sellerExpectedTotalSum : null;

      const orderRes = this.db
        .prepare(`
          INSERT INTO sell_orders (
            public_id, order_number, seller_id, order_type, fulfillment_mode,
            pickup_address_id, assigned_checkpoint_id, branch_id, status,
            total_declared_devices, expected_total_paise, seller_expected_total_paise,
            seller_notes, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, ?, ?)
        `)
        .run(
          orderPublicId,
          orderNumber,
          sellerId,
          orderType,
          input.fulfillmentMode,
          pickupAddressId,
          checkpointId,
          branchId,
          deviceRows.length,
          expectedTotalPaise,
          sellerExpectedTotalPaise,
          input.sellerNotes ?? null,
          userId,
          userId
        );

      const orderId = Number(orderRes.lastInsertRowid);

      const createdItems: Array<{
        itemPublicId: string;
        devicePublicId: string;
        initialQuotePaise: number;
        sellerExpectedPricePaise: number | null;
      }> = [];

      for (const entry of itemQuotes) {
        const itemPublicId = generatePublicId('oit');
        this.db
          .prepare(`
            INSERT INTO sell_order_items (
              public_id, sell_order_id, device_id, item_status,
              initial_quote_paise, current_offer_paise, seller_expected_price_paise
            ) VALUES (?, ?, ?, 'SUBMITTED', ?, ?, ?)
          `)
          .run(
            itemPublicId,
            orderId,
            entry.device.id,
            entry.quote,
            entry.quote,
            entry.device.expected_price_paise ?? null
          );

        this.db
          .prepare("UPDATE devices SET status = 'SUBMITTED', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(userId, entry.device.id);

        createdItems.push({
          itemPublicId,
          devicePublicId: entry.device.public_id,
          initialQuotePaise: entry.quote,
          sellerExpectedPricePaise: entry.device.expected_price_paise ?? null,
        });
      }

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, NULL, 'SUBMITTED', ?, 'Seller submitted sell order')
        `)
        .run(orderId, userId);

      this.communication.notifyEvent({
        userId,
        eventType: 'ORDER_CREATED',
        category: 'ORDER',
        title: `Sell Order Submitted: ${orderNumber}`,
        body: `Your ${orderType.replaceAll('_', ' ').toLowerCase()} sell order with ${deviceRows.length} device(s) has been submitted for verification.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.communication.notifyActiveAdmins({
        eventType: 'ORDER_CREATED',
        category: 'ORDER',
        title: `New ${orderType} Sell Order: ${orderNumber}`,
        body: `${sellerEligibility.full_name} submitted ${deviceRows.length} device(s) for review.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'SELL_ORDER_CREATED',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        after: {
          orderNumber,
          orderType,
          deviceCount: deviceRows.length,
          expectedTotalPaise,
          sellerExpectedTotalPaise,
        },
      });

      return {
        publicId: orderPublicId,
        orderNumber,
        orderType,
        status: 'SUBMITTED',
        expectedTotalPaise,
        sellerExpectedTotalPaise,
        priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
        items: createdItems,
      };
    })();

    return result;
  }

  calculateFinalOfferRecommendation(
    itemPublicId: string,
    overrides?: {
      physicalGrade?: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED';
      batteryHealthPct?: number;
      displayStatus?: string;
      cameraStatus?: string;
      networkStatus?: string;
      customDeductionPaise?: number;
    }
  ) {
    const row = this.db
      .prepare(`
        SELECT soi.id, soi.public_id AS itemPublicId, soi.initial_quote_paise AS initialQuotePaise,
               soi.current_offer_paise AS currentOfferPaise, soi.seller_expected_price_paise AS sellerExpectedPricePaise,
               d.declared_condition_grade AS declaredConditionGrade,
               dv.public_id AS variantPublicId,
               dv.base_procurement_price_paise AS baseProcurementPricePaise,
               b.name AS brandName, dm.model_name AS modelName, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
               dc.battery_health_pct AS declaredBatteryPct,
               dc.repair_history AS declaredRepairHistory,
               dc.water_damage AS declaredWaterDamage
        FROM sell_order_items soi
        JOIN devices d ON d.id = soi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        LEFT JOIN device_conditions dc ON dc.device_id = d.id
        WHERE soi.public_id = ?
      `)
      .get(itemPublicId) as
      | {
          id: number;
          itemPublicId: string;
          initialQuotePaise: number;
          currentOfferPaise: number;
          sellerExpectedPricePaise: number | null;
          declaredConditionGrade: string;
          variantPublicId: string;
          baseProcurementPricePaise: number;
          brandName: string;
          modelName: string;
          ramGb: number;
          storageGb: number;
          declaredBatteryPct: number | null;
          declaredRepairHistory: string | null;
          declaredWaterDamage: number | null;
        }
      | undefined;

    if (!row) {
      throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found');
    }

    const latestIns = this.db
      .prepare(`
        SELECT physical_grade AS physicalGrade, battery_health_pct AS batteryHealthPct,
               display_status AS displayStatus, camera_status AS cameraStatus,
               network_status AS networkStatus, repair_history_notes AS repairHistoryNotes,
               recommended_deduction_paise AS recommendedDeductionPaise
        FROM device_inspections
        WHERE sell_order_item_id = ?
        ORDER BY id DESC LIMIT 1
      `)
      .get(row.id) as
      | {
          physicalGrade: string;
          batteryHealthPct: number | null;
          displayStatus: string | null;
          cameraStatus: string | null;
          networkStatus: string | null;
          repairHistoryNotes: string | null;
          recommendedDeductionPaise: number | null;
        }
      | undefined;

    const effectiveGrade =
      (overrides?.physicalGrade ||
        (latestIns?.physicalGrade && latestIns.physicalGrade !== 'FAILED'
          ? latestIns.physicalGrade
          : row.declaredConditionGrade)) as 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED';
    const effectiveBattery = overrides?.batteryHealthPct ?? latestIns?.batteryHealthPct ?? row.declaredBatteryPct ?? 90;
    const effectiveDisplay = (overrides?.displayStatus ?? latestIns?.displayStatus ?? 'ORIGINAL').toUpperCase();
    const effectiveCamera = (overrides?.cameraStatus ?? latestIns?.cameraStatus ?? 'WORKING').toUpperCase();
    const effectiveNetwork = (overrides?.networkStatus ?? latestIns?.networkStatus ?? 'WORKING').toUpperCase();
    const customDeductionPaise = Math.max(0, overrides?.customDeductionPaise ?? latestIns?.recommendedDeductionPaise ?? 0);

    const functionalIssues: string[] = [];
    if (['FAULT', 'NOT_WORKING', 'BROKEN', 'DEFECT', 'FAIL'].some((k) => effectiveCamera.includes(k))) {
      functionalIssues.push('CAMERA');
    }
    if (['FAULT', 'NOT_WORKING', 'NO_SIGNAL', 'LOCKED', 'FAIL'].some((k) => effectiveNetwork.includes(k))) {
      functionalIssues.push('NETWORK');
    }

    const pricing = this.pricingEngine.estimateIndicativePrice({
      variantPublicId: row.variantPublicId,
      declaredConditionGrade: effectiveGrade,
      displayCondition: effectiveDisplay,
      batteryHealthPct: effectiveBattery,
      repairHistory: latestIns?.repairHistoryNotes || row.declaredRepairHistory || undefined,
      waterDamage: row.declaredWaterDamage === 1,
      functionalIssues,
      customDeductionPaise,
    });

    const deductions = pricing.appliedRules.map((r) => ({
      ruleKey: r.ruleKey,
      label: r.label,
      amountPaise: r.signedDeltaPaise < 0 ? r.deductionPaise : -r.signedDeltaPaise,
    }));
    const totalDeductionsPaise = deductions.reduce((sum, d) => sum + d.amountPaise, 0);

    return {
      itemPublicId: row.itemPublicId,
      deviceLabel: `${row.brandName} ${row.modelName} (${row.ramGb}/${row.storageGb}GB)`,
      basePricePaise: row.baseProcurementPricePaise,
      initialQuotePaise: row.initialQuotePaise,
      currentOfferPaise: row.currentOfferPaise,
      sellerExpectedPricePaise: row.sellerExpectedPricePaise,
      effectiveGrade,
      effectiveBatteryPct: effectiveBattery,
      deductions,
      totalDeductionsPaise,
      recommendedFinalOfferPaise: pricing.estimatedPricePaise,
      isIndicative: pricing.isIndicative,
      guaranteedPurchasePrice: pricing.guaranteedPurchasePrice,
      disclaimer: pricing.disclaimer,
      factorBreakdown: pricing.factorBreakdown,
    };
  }

  createItemPriceOffer(
    adminUserId: number,
    orderPublicId: string,
    itemPublicId: string,
    input: {
      offerStage: 'INITIAL' | 'POST_INSPECTION' | 'REVISED';
      offeredAmountPaise: number;
      remarks?: string;
      reason?: string;
      validHours?: number;
      expectedVersion?: number;
      pricingBreakdown?: Record<string, unknown>;
    }
  ) {
    const order = this.db
      .prepare(`
        SELECT so.id, so.public_id, so.order_number, so.status, so.version, sp.user_id AS sellerUserId
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE so.public_id = ? AND so.deleted_at IS NULL
      `)
      .get(orderPublicId) as
      | { id: number; public_id: string; order_number: string; status: string; version: number; sellerUserId: number }
      | undefined;
    if (!order) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }
    if (input.expectedVersion !== undefined && order.version !== input.expectedVersion) {
      throw new ApiError(
        409,
        'CONCURRENT_MODIFICATION',
        `Order ${orderPublicId} was modified concurrently (expected v${input.expectedVersion}, actual v${order.version})`
      );
    }

    const item = this.db
      .prepare('SELECT id, public_id, current_offer_paise, item_status, version FROM sell_order_items WHERE public_id = ? AND sell_order_id = ?')
      .get(itemPublicId, order.id) as
      | { id: number; public_id: string; current_offer_paise: number; item_status: string; version: number }
      | undefined;
    if (!item) {
      throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', 'Sell order item not found');
    }

    let effectiveReason = (input.reason || input.remarks || '').trim();
    const validHours = input.validHours ?? this.settings.getNumber('orders.offer_validity_hours', 72);
    const validUntil = new Date(Date.now() + validHours * 3600 * 1000).toISOString();
    const offerPublicId = generatePublicId('ofr');

    return this.db.transaction(() => {
      const roundRow = this.db
        .prepare('SELECT COALESCE(MAX(offer_round), 0) AS maxRound FROM price_offers WHERE sell_order_item_id = ?')
        .get(item.id) as { maxRound: number };
      const nextRound = roundRow.maxRound + 1;

      if (
        input.reason === undefined &&
        input.remarks === undefined &&
        input.offerStage === 'POST_INSPECTION'
      ) {
        const passedQc = this.db
          .prepare("SELECT id FROM device_inspections WHERE sell_order_item_id = ? AND status = 'PASSED' ORDER BY id DESC LIMIT 1")
          .get(item.id);
        if (passedQc) {
          effectiveReason = 'Post-inspection offer confirmed per physical QC inspection';
        }
      }

      const isRevision = input.offerStage !== 'INITIAL' || nextRound > 1;
      if (isRevision && effectiveReason.length < 4) {
        throw new ApiError(
          400,
          'REVISION_REASON_REQUIRED',
          'A clear pricing reason (at least 4 characters) is mandatory when revising or issuing a final post-inspection offer'
        );
      }

      let pricingBreakdown = input.pricingBreakdown;
      if (!pricingBreakdown && input.offerStage !== 'INITIAL') {
        try {
          pricingBreakdown = this.calculateFinalOfferRecommendation(itemPublicId);
        } catch {
          pricingBreakdown = undefined;
        }
      }

      const prevPending = this.db
        .prepare("SELECT id, offered_amount_paise FROM price_offers WHERE sell_order_item_id = ? AND status IN ('PENDING', 'CLARIFICATION_REQUESTED')")
        .all(item.id) as Array<{ id: number; offered_amount_paise: number }>;

      for (const p of prevPending) {
        this.db.prepare("UPDATE price_offers SET status = 'SUPERSEDED', updated_at = datetime('now') WHERE id = ?").run(p.id);
        this.db
          .prepare(`
            INSERT INTO offer_history (price_offer_id, sell_order_item_id, action, previous_amount_paise, new_amount_paise, actor_user_id, reason)
            VALUES (?, ?, 'SUPERSEDED', ?, ?, ?, 'Superseded by newer offer round')
          `)
          .run(p.id, item.id, p.offered_amount_paise, input.offeredAmountPaise, adminUserId);
      }

      const offerRes = this.db
        .prepare(`
          INSERT INTO price_offers (
            public_id, sell_order_id, sell_order_item_id, offer_round, offer_stage,
            offered_amount_paise, valid_until, status, offered_by, remarks, pricing_breakdown_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
        `)
        .run(
          offerPublicId,
          order.id,
          item.id,
          nextRound,
          input.offerStage,
          input.offeredAmountPaise,
          validUntil,
          adminUserId,
          effectiveReason || input.remarks || null,
          pricingBreakdown ? JSON.stringify(pricingBreakdown) : null
        );

      const offerId = Number(offerRes.lastInsertRowid);

      this.db
        .prepare(`
          INSERT INTO offer_history (price_offer_id, sell_order_item_id, action, previous_amount_paise, new_amount_paise, actor_user_id, reason)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          offerId,
          item.id,
          nextRound > 1 ? 'REVISED' : 'CREATED',
          item.current_offer_paise,
          input.offeredAmountPaise,
          adminUserId,
          effectiveReason || null
        );

      const nextItemStatus = input.offerStage === 'INITIAL' ? 'OFFER_SENT' : 'REVISED_OFFER_SENT';
      this.db
        .prepare(`
          UPDATE sell_order_items
          SET current_offer_paise = ?, item_status = ?, version = version + 1, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(input.offeredAmountPaise, nextItemStatus, adminUserId, item.id);

      this.db
        .prepare(`
          INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(
          order.id,
          item.id,
          item.item_status,
          nextItemStatus,
          adminUserId,
          effectiveReason || `${input.offerStage} offer round ${nextRound} issued`
        );

      const nextOrderStatus = input.offerStage === 'INITIAL' ? 'OFFER_SENT' : 'FINAL_OFFER_PENDING';
      if (order.status !== nextOrderStatus) {
        this.db
          .prepare("UPDATE sell_orders SET status = ?, version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(nextOrderStatus, adminUserId, order.id);

        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, ?, ?)
          `)
          .run(order.id, order.status, nextOrderStatus, adminUserId, `Offer round ${nextRound} (${input.offerStage}) issued`);
      } else {
        this.db
          .prepare("UPDATE sell_orders SET version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(adminUserId, order.id);
      }

      const offerEventType =
        input.offerStage === 'INITIAL' && nextRound === 1
          ? 'INITIAL_OFFER_SENT'
          : input.offerStage === 'POST_INSPECTION'
          ? 'FINAL_OFFER_SENT'
          : 'REVISED_OFFER_SENT';

      this.communication.notifyEvent({
        userId: order.sellerUserId,
        eventType: offerEventType,
        category: 'OFFER',
        title: `${
          offerEventType === 'INITIAL_OFFER_SENT'
            ? 'Initial Offer'
            : offerEventType === 'FINAL_OFFER_SENT'
            ? 'Final Offer'
            : 'Revised Offer'
        } Received (${order.order_number})`,
        body: `Offer of INR ${(input.offeredAmountPaise / 100).toFixed(2)} issued for item ${itemPublicId}.${effectiveReason ? ` Note: ${effectiveReason}` : ''}`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'PRICE_OFFER_CREATED',
        entityType: 'price_offers',
        entityId: offerPublicId,
        after: {
          orderPublicId,
          itemPublicId,
          offerRound: nextRound,
          offerStage: input.offerStage,
          offeredAmountPaise: input.offeredAmountPaise,
          reason: effectiveReason,
        },
      });

      return {
        publicId: offerPublicId,
        offerPublicId,
        offerRound: nextRound,
        offerStage: input.offerStage,
        offeredAmountPaise: input.offeredAmountPaise,
        validUntil,
        status: 'PENDING',
        remarks: effectiveReason || null,
        pricingBreakdown: pricingBreakdown || null,
      };
    })();
  }

  async respondToOffers(
    userId: number,
    sellerId: number,
    orderPublicId: string,
    decisions: Array<{
      offerPublicId: string;
      decision: 'ACCEPTED' | 'REJECTED' | 'CLARIFICATION_REQUESTED';
      message?: string;
    }>,
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const order = this.db
      .prepare('SELECT id, public_id, order_number, seller_id, status FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; public_id: string; order_number: string; seller_id: number; status: string }
      | undefined;

    if (!order || order.seller_id !== sellerId) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found for seller');
    }

    const result = this.db.transaction(() => {
      const totalItemsRow = this.db
        .prepare('SELECT COUNT(*) as cnt FROM sell_order_items WHERE sell_order_id = ?')
        .get(order.id) as { cnt: number };

      const scope: 'FULL_ORDER' | 'PARTIAL_ITEMS' =
        decisions.length >= totalItemsRow.cnt && decisions.every((d) => d.decision === 'ACCEPTED')
          ? 'FULL_ORDER'
          : 'PARTIAL_ITEMS';

      for (const entry of decisions) {
        const offer = this.db
          .prepare(`
            SELECT po.id, po.public_id, po.sell_order_item_id, po.offer_stage,
                   po.offered_amount_paise, po.valid_until, po.status,
                   soi.item_status AS currentItemStatus
            FROM price_offers po
            JOIN sell_order_items soi ON soi.id = po.sell_order_item_id
            WHERE po.public_id = ? AND po.sell_order_id = ?
          `)
          .get(entry.offerPublicId, order.id) as
          | {
              id: number;
              public_id: string;
              sell_order_item_id: number;
              offer_stage: string;
              offered_amount_paise: number;
              valid_until: string;
              status: string;
              currentItemStatus: string;
            }
          | undefined;

        if (!offer) {
          throw new ApiError(404, 'OFFER_NOT_FOUND', `Offer ${entry.offerPublicId} not found in order`);
        }
        if (offer.status !== 'PENDING' && offer.status !== 'CLARIFICATION_REQUESTED') {
          throw new ApiError(409, 'OFFER_NOT_PENDING', `Offer ${entry.offerPublicId} is already ${offer.status}`);
        }
        if (new Date(offer.valid_until).getTime() <= Date.now()) {
          this.db.prepare("UPDATE price_offers SET status = 'EXPIRED' WHERE id = ?").run(offer.id);
          throw new ApiError(400, 'OFFER_EXPIRED', `Offer ${entry.offerPublicId} has expired`);
        }
        if (entry.decision === 'CLARIFICATION_REQUESTED' && (!entry.message || entry.message.trim().length < 4)) {
          throw new ApiError(400, 'CLARIFICATION_MESSAGE_REQUIRED', 'Please enter a clarification question (at least 4 characters)');
        }

        this.db
          .prepare("UPDATE price_offers SET status = ?, updated_at = datetime('now') WHERE id = ?")
          .run(entry.decision, offer.id);

        this.db
          .prepare(`
            INSERT INTO offer_history (price_offer_id, sell_order_item_id, action, previous_amount_paise, new_amount_paise, actor_user_id, reason)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            offer.id,
            offer.sell_order_item_id,
            entry.decision,
            offer.offered_amount_paise,
            offer.offered_amount_paise,
            userId,
            entry.message?.trim() || `Seller ${entry.decision.toLowerCase()} offer (${offer.offer_stage})`
          );

        const isPostInspectionStage = offer.offer_stage === 'POST_INSPECTION' || offer.offer_stage === 'REVISED';
        const hasInspectionRecord = Boolean(
          this.db
            .prepare('SELECT id FROM device_inspections WHERE sell_order_item_id = ? LIMIT 1')
            .get(offer.sell_order_item_id)
        );

        const nextItemStatus =
          entry.decision === 'CLARIFICATION_REQUESTED'
            ? 'CLARIFICATION_REQUESTED'
            : entry.decision === 'ACCEPTED'
            ? isPostInspectionStage && hasInspectionRecord
              ? 'FINAL_APPROVED_BY_SELLER'
              : 'SELLER_ACCEPTED'
            : 'SELLER_REJECTED';

        this.db
          .prepare(`
            UPDATE sell_order_items
            SET item_status = ?,
                approved_price_paise = CASE WHEN ? = 'ACCEPTED' THEN ? WHEN ? = 'REJECTED' THEN 0 ELSE approved_price_paise END,
                version = version + 1,
                updated_by = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(nextItemStatus, entry.decision, offer.offered_amount_paise, entry.decision, userId, offer.sell_order_item_id);

        this.db
          .prepare(`
            INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(
            order.id,
            offer.sell_order_item_id,
            offer.currentItemStatus,
            nextItemStatus,
            userId,
            entry.message?.trim() || `Seller ${entry.decision.toLowerCase()} ${offer.offer_stage} offer`
          );

        if (entry.decision === 'CLARIFICATION_REQUESTED') {
          this.db
            .prepare(`
              INSERT INTO offer_clarifications (
                public_id, price_offer_id, sell_order_id, sell_order_item_id, asked_by_user_id, question
              ) VALUES (?, ?, ?, ?, ?, ?)
            `)
            .run(
              generatePublicId('clr'),
              offer.id,
              order.id,
              offer.sell_order_item_id,
              userId,
              entry.message!.trim()
            );

          const admins = this.db
            .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
            .all() as Array<{ id: number }>;
          for (const adm of admins) {
            this.db
              .prepare(`
                INSERT INTO notifications (public_id, user_id, channel, category, title, body, reference_type, reference_id)
                VALUES (?, ?, 'IN_APP', 'OFFER', ?, ?, 'sell_orders', ?)
              `)
              .run(
                generatePublicId('ntf'),
                adm.id,
                `Offer Clarification Requested: ${order.order_number}`,
                `Seller asked: "${entry.message!.trim()}"`,
                order.public_id
              );
          }
        }

        this.db
          .prepare(`
            INSERT INTO seller_order_acceptances (
              public_id, sell_order_id, sell_order_item_id, price_offer_id,
              seller_id, decision, acceptance_scope, ip_address, user_agent, consent_reference,
              offer_stage, seller_message
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            generatePublicId('acc'),
            order.id,
            offer.sell_order_item_id,
            offer.id,
            sellerId,
            entry.decision,
            scope,
            meta.ipAddress ?? null,
            meta.userAgent ?? null,
            generatePublicId('cnsref'),
            offer.offer_stage,
            entry.message?.trim() ?? null
          );
      }

      const counts = this.db
        .prepare(`
          SELECT
            SUM(CASE WHEN item_status IN ('SELLER_ACCEPTED', 'FINAL_APPROVED_BY_SELLER', 'INSPECTION_PASSED', 'APPROVED_FOR_PURCHASE', 'PURCHASED') THEN 1 ELSE 0 END) AS acceptedCnt,
            SUM(CASE WHEN item_status = 'FINAL_APPROVED_BY_SELLER' THEN 1 ELSE 0 END) AS finalApprovedCnt,
            SUM(CASE WHEN item_status IN ('SELLER_REJECTED', 'REJECTED', 'RETURN_REQUIRED', 'RETURNED') THEN 1 ELSE 0 END) AS rejectedCnt,
            SUM(CASE WHEN item_status = 'CLARIFICATION_REQUESTED' THEN 1 ELSE 0 END) AS clarificationCnt,
            COUNT(*) AS totalCnt
          FROM sell_order_items WHERE sell_order_id = ?
        `)
        .get(order.id) as {
        acceptedCnt: number;
        finalApprovedCnt: number;
        rejectedCnt: number;
        clarificationCnt: number;
        totalCnt: number;
      };

      let newOrderStatus = order.status;
      if (counts.clarificationCnt > 0 && counts.acceptedCnt === 0) {
        newOrderStatus = 'ADDITIONAL_INFO_REQUIRED';
      } else if (counts.rejectedCnt === counts.totalCnt) {
        newOrderStatus = 'REJECTED';
      } else if (counts.acceptedCnt === counts.totalCnt) {
        newOrderStatus =
          counts.finalApprovedCnt > 0 && ['FINAL_OFFER_PENDING', 'FINAL_OFFER_GENERATED', 'AWAITING_FINAL_SELLER_APPROVAL'].includes(order.status)
            ? 'SELLER_ACCEPTED'
            : 'ACCEPTED';
      } else if (counts.acceptedCnt > 0) {
        newOrderStatus = 'PARTIALLY_ACCEPTED';
      }

      if (newOrderStatus !== order.status) {
        this.db
          .prepare("UPDATE sell_orders SET status = ?, version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(newOrderStatus, userId, order.id);

        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, ?, 'Seller responded to price offer(s)')
          `)
          .run(order.id, order.status, newOrderStatus, userId);
      } else {
        this.db
          .prepare("UPDATE sell_orders SET version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(userId, order.id);
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'SELLER_OFFER_DECISION',
        entityType: 'sell_orders',
        entityId: order.public_id,
        after: { newOrderStatus, decisionsCount: decisions.length },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return { orderPublicId: order.public_id, orderStatus: newOrderStatus, acceptedCount: counts.acceptedCnt };
    })();

    if (result.acceptedCount > 0) {
      this.communication.notifyEvent({
        userId,
        eventType: 'OFFER_ACCEPTED',
        category: 'OFFER',
        title: `Offer Accepted (${order.order_number})`,
        body: `Your offer acceptance for ${result.acceptedCount} device(s) in order ${order.order_number} has been recorded.`,
        referenceType: 'sell_orders',
        referenceId: result.orderPublicId,
      });
      this.communication.notifyActiveAdmins({
        eventType: 'OFFER_ACCEPTED',
        category: 'OFFER',
        title: `Seller Accepted Offer (${order.order_number})`,
        body: `Seller accepted offer for ${result.acceptedCount} device(s) in order ${order.order_number}.`,
        referenceType: 'sell_orders',
        referenceId: result.orderPublicId,
      });
    }

    let triggeredDocuments: Array<{ documentNumber: string; documentType: string; publicId: string }> = [];
    if (result.acceptedCount > 0) {
      const trig = await this.docAutomation.triggerStageDocuments(
        userId,
        'PRE_PURCHASE_CONFIRMATION',
        { orderPublicId: result.orderPublicId },
        { automatic: true }
      );
      triggeredDocuments = trig.triggered;
    }

    return { ...result, triggeredDocuments };
  }

  respondToOfferClarification(
    adminUserId: number,
    clarificationPublicId: string,
    input: { responseText: string; revisedOfferAmountPaise?: number; validHours?: number }
  ) {
    const clr = this.db
      .prepare(`
        SELECT oc.id, oc.public_id, oc.price_offer_id, oc.sell_order_id, oc.sell_order_item_id,
               oc.asked_by_user_id, oc.status, so.public_id AS orderPublicId, so.order_number AS orderNumber,
               soi.public_id AS itemPublicId, po.offer_stage AS offerStage, po.offered_amount_paise AS offeredAmountPaise
        FROM offer_clarifications oc
        JOIN sell_orders so ON so.id = oc.sell_order_id
        JOIN sell_order_items soi ON soi.id = oc.sell_order_item_id
        JOIN price_offers po ON po.id = oc.price_offer_id
        WHERE oc.public_id = ?
      `)
      .get(clarificationPublicId) as
      | {
          id: number;
          public_id: string;
          price_offer_id: number;
          sell_order_id: number;
          sell_order_item_id: number;
          asked_by_user_id: number;
          status: string;
          orderPublicId: string;
          orderNumber: string;
          itemPublicId: string;
          offerStage: 'INITIAL' | 'POST_INSPECTION' | 'REVISED';
          offeredAmountPaise: number;
        }
      | undefined;

    if (!clr) {
      throw new ApiError(404, 'CLARIFICATION_NOT_FOUND', 'Offer clarification request not found');
    }

    return this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE offer_clarifications
          SET response_text = ?, responded_by_user_id = ?, responded_at = datetime('now'), status = 'RESPONDED'
          WHERE id = ?
        `)
        .run(input.responseText.trim(), adminUserId, clr.id);

      this.db
        .prepare(`
          INSERT INTO offer_history (price_offer_id, sell_order_item_id, action, previous_amount_paise, new_amount_paise, actor_user_id, reason)
          VALUES (?, ?, 'CLARIFICATION_RESPONDED', ?, ?, ?, ?)
        `)
        .run(
          clr.price_offer_id,
          clr.sell_order_item_id,
          clr.offeredAmountPaise,
          input.revisedOfferAmountPaise ?? clr.offeredAmountPaise,
          adminUserId,
          input.responseText.trim()
        );

      let revisedOffer: unknown = null;
      if (input.revisedOfferAmountPaise !== undefined) {
        const hasInspectionRecord = Boolean(
          this.db
            .prepare('SELECT id FROM device_inspections WHERE sell_order_item_id = ? LIMIT 1')
            .get(clr.sell_order_item_id)
        );
        revisedOffer = this.createItemPriceOffer(adminUserId, clr.orderPublicId, clr.itemPublicId, {
          offerStage: hasInspectionRecord ? 'POST_INSPECTION' : clr.offerStage,
          offeredAmountPaise: input.revisedOfferAmountPaise,
          reason: input.responseText.trim(),
          validHours: input.validHours,
        });
      } else {
        // Restore pending offer status so seller can accept or reject after reading answer
        this.db.prepare("UPDATE price_offers SET status = 'PENDING', updated_at = datetime('now') WHERE id = ?").run(clr.price_offer_id);
        const restoreItemStatus = clr.offerStage === 'INITIAL' ? 'OFFER_SENT' : 'REVISED_OFFER_SENT';
        this.db
          .prepare("UPDATE sell_order_items SET item_status = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?")
          .run(restoreItemStatus, clr.sell_order_item_id);
        this.communication.notifyEvent({
          userId: clr.asked_by_user_id,
          eventType: 'REVISED_OFFER_SENT',
          category: 'OFFER',
          title: `Clarification Answered (${clr.orderNumber})`,
          body: input.responseText.trim(),
          referenceType: 'sell_orders',
          referenceId: clr.orderPublicId,
        });
      }

      return { clarificationPublicId, status: 'RESPONDED', revisedOffer };
    })();
  }

  cancelOrder(
    userId: number,
    sellerId: number,
    orderPublicId: string,
    reason: string,
    expectedVersion?: number
  ) {
    const order = this.db
      .prepare('SELECT id, public_id, order_number, seller_id, status, version FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; public_id: string; order_number: string; seller_id: number; status: string; version: number }
      | undefined;

    if (!order || order.seller_id !== sellerId) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found for seller');
    }
    if (expectedVersion !== undefined && order.version !== expectedVersion) {
      throw new ApiError(409, 'CONCURRENT_MODIFICATION', 'Order was updated concurrently; refresh before cancelling');
    }

    const blockedStatuses = [
      'APPROVED_FOR_PURCHASE',
      'PURCHASE_APPROVED',
      'PURCHASE_COMPLETED',
      'PAYMENT_PENDING',
      'PAID',
      'COMPLETED',
      'CLOSED',
      'CANCELLED',
    ];
    if (blockedStatuses.includes(order.status)) {
      throw new ApiError(400, 'ORDER_CANNOT_BE_CANCELLED', `Cannot cancel order in status ${order.status}`);
    }

    const existingPurchase = this.db
      .prepare("SELECT id FROM purchase_records WHERE sell_order_id = ? AND status != 'CANCELLED' LIMIT 1")
      .get(order.id);
    if (existingPurchase) {
      throw new ApiError(409, 'ORDER_ALREADY_PURCHASED', 'Cannot cancel order after a purchase approval has been recorded');
    }

    return this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE sell_orders
          SET status = 'CANCELLED', cancelled_at = datetime('now'), cancellation_reason = ?,
              version = version + 1, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(reason.trim(), userId, order.id);

      const items = this.db
        .prepare('SELECT id, device_id, item_status FROM sell_order_items WHERE sell_order_id = ?')
        .all(order.id) as Array<{ id: number; device_id: number; item_status: string }>;

      for (const item of items) {
        if (!['REJECTED', 'RETURNED', 'CANCELLED'].includes(item.item_status)) {
          this.db
            .prepare("UPDATE sell_order_items SET item_status = 'CANCELLED', rejection_reason = ?, version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
            .run(reason.trim(), userId, item.id);
          this.db
            .prepare(`
              INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
              VALUES (?, ?, ?, 'CANCELLED', ?, ?)
            `)
            .run(order.id, item.id, item.item_status, userId, reason.trim());
        }
        this.db.prepare("UPDATE devices SET status = 'REJECTED', updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(userId, item.device_id);
        this.db.prepare("UPDATE device_imeis SET is_active_lock = 0, updated_by = ?, updated_at = datetime('now') WHERE device_id = ?").run(userId, item.device_id);
      }

      this.db
        .prepare("UPDATE price_offers SET status = 'SUPERSEDED', updated_at = datetime('now') WHERE sell_order_id = ? AND status IN ('PENDING', 'CLARIFICATION_REQUESTED')")
        .run(order.id);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, 'CANCELLED', ?, ?)
        `)
        .run(order.id, order.status, userId, reason.trim());

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'ORDER_CANCELLED_BY_SELLER',
        entityType: 'sell_orders',
        entityId: order.public_id,
        before: { status: order.status },
        after: { status: 'CANCELLED', reason: reason.trim() },
      });

      return { orderPublicId: order.public_id, status: 'CANCELLED' };
    })();
  }

  raiseOrderDispute(
    userId: number,
    sellerId: number,
    orderPublicId: string,
    input: {
      itemPublicId?: string;
      disputeType: 'PRICING_MISMATCH' | 'INSPECTION_DISPUTE' | 'REJECTION_DISPUTE' | 'RETURN_ISSUE' | 'PAYMENT_DISPUTE' | 'OTHER';
      reason: string;
    }
  ) {
    const order = this.db
      .prepare('SELECT id, public_id, order_number, seller_id, status FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; public_id: string; order_number: string; seller_id: number; status: string }
      | undefined;

    if (!order || order.seller_id !== sellerId) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found for seller');
    }

    let itemId: number | null = null;
    if (input.itemPublicId) {
      const it = this.db
        .prepare('SELECT id, item_status FROM sell_order_items WHERE public_id = ? AND sell_order_id = ?')
        .get(input.itemPublicId, order.id) as { id: number; item_status: string } | undefined;
      if (!it) throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found');
      itemId = it.id;
    }

    const disputePublicId = generatePublicId('dsp');
    const ticketPublicId = generatePublicId('tkt');
    const ticketNumber = generateImmutableRef('TKT');

    return this.db.transaction(() => {
      const tktRes = this.db
        .prepare(`
          INSERT INTO support_tickets (public_id, ticket_number, user_id, seller_id, sell_order_id, subject, category, priority, status)
          VALUES (?, ?, ?, ?, ?, ?, 'ORDER', 'HIGH', 'OPEN')
        `)
        .run(
          ticketPublicId,
          ticketNumber,
          userId,
          sellerId,
          order.id,
          `Dispute on ${order.order_number}: ${input.disputeType.replaceAll('_', ' ')}`
        );
      const ticketId = Number(tktRes.lastInsertRowid);

      this.db
        .prepare('INSERT INTO support_messages (ticket_id, sender_user_id, message_body, is_internal_note) VALUES (?, ?, ?, 0)')
        .run(ticketId, userId, input.reason.trim());

      this.db
        .prepare(`
          INSERT INTO order_disputes (
            public_id, sell_order_id, sell_order_item_id, seller_id, raised_by_user_id,
            dispute_type, reason, status, support_ticket_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
        `)
        .run(disputePublicId, order.id, itemId, sellerId, userId, input.disputeType, input.reason.trim(), ticketId);

      if (itemId) {
        this.db.prepare("UPDATE device_rejections SET closure_status = 'DISPUTED', updated_at = datetime('now') WHERE sell_order_item_id = ?").run(itemId);
      }

      if (order.status !== 'DISPUTED' && !['CLOSED', 'COMPLETED', 'PAID'].includes(order.status)) {
        this.db
          .prepare("UPDATE sell_orders SET status = 'DISPUTED', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(userId, order.id);
        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, 'DISPUTED', ?, ?)
          `)
          .run(order.id, order.status, userId, `Seller raised dispute (${input.disputeType}): ${input.reason.trim()}`);
      }

      const admins = this.db
        .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
        .all() as Array<{ id: number }>;
      for (const adm of admins) {
        this.db
          .prepare(`
            INSERT INTO notifications (public_id, user_id, channel, category, title, body, reference_type, reference_id)
            VALUES (?, ?, 'IN_APP', 'ORDER', ?, ?, 'sell_orders', ?)
          `)
          .run(
            generatePublicId('ntf'),
            adm.id,
            `Dispute Raised on ${order.order_number}`,
            input.reason.trim(),
            order.public_id
          );
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'ORDER_DISPUTE_RAISED',
        entityType: 'order_disputes',
        entityId: disputePublicId,
        after: { orderPublicId, itemPublicId: input.itemPublicId, disputeType: input.disputeType },
      });

      return {
        disputePublicId,
        ticketPublicId,
        ticketNumber,
        status: 'OPEN',
      };
    })();
  }

  getOrderDetails(orderPublicId: string, sellerIdFilter?: number) {
    const order = this.db
      .prepare(`
        SELECT so.id, so.public_id AS publicId, so.order_number AS orderNumber,
               so.seller_id AS sellerId, sp.public_id AS sellerPublicId,
               so.order_type AS orderType, so.fulfillment_mode AS fulfillmentMode,
               so.assigned_checkpoint_id AS assignedCheckpointId,
               so.checkpoint_confirmed_at AS checkpointConfirmedAt,
               so.pickup_address_id AS pickupAddressId,
               so.status, so.priority, so.version,
               so.total_declared_devices AS totalDeclaredDevices,
               so.expected_total_paise AS expectedTotalPaise,
               so.seller_expected_total_paise AS sellerExpectedTotalPaise,
               so.final_approved_total_paise AS finalApprovedTotalPaise,
               so.seller_notes AS sellerNotes,
               so.dispatch_authorized_at AS dispatchAuthorizedAt,
               so.closed_at AS closedAt, so.cancelled_at AS cancelledAt,
               so.cancellation_reason AS cancellationReason,
               so.submitted_at AS submittedAt, so.created_at AS createdAt,
               so.updated_at AS updatedAt
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE so.public_id = ? AND so.deleted_at IS NULL
      `)
      .get(orderPublicId) as Record<string, unknown> | undefined;

    if (!order) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }
    if (sellerIdFilter !== undefined && order.sellerId !== sellerIdFilter) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this sell order');
    }

    const rawItems = this.db
      .prepare(`
        SELECT soi.id AS internalItemId, soi.public_id AS itemPublicId, d.id AS internalDeviceId, d.public_id AS devicePublicId,
               b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               di.imei_1 AS imei1, di.imei_2 AS imei2,
               d.serial_number AS serialNumber, d.network_compatibility AS networkCompatibility,
               d.purchase_date AS purchaseDate, d.original_purchase_price_paise AS originalPurchasePricePaise,
               d.expected_price_paise AS deviceExpectedPricePaise,
               d.ocr_confirmed_by_seller AS ocrConfirmedBySeller,
               d.review_status AS reviewStatus, d.review_remarks AS reviewRemarks,
               d.is_suspicious AS isSuspicious, d.suspicious_reason AS suspiciousReason,
               soi.item_status AS itemStatus, soi.version, soi.rejection_reason AS rejectionReason,
               soi.investigation_reason AS investigationReason,
               d.declared_condition_grade AS declaredConditionGrade,
               soi.initial_quote_paise AS initialQuotePaise,
               soi.seller_expected_price_paise AS sellerExpectedPricePaise,
               soi.current_offer_paise AS currentOfferPaise,
               soi.approved_price_paise AS approvedPricePaise,
               dc.display_condition AS displayCondition, dc.touch_condition AS touchCondition,
               dc.battery_condition AS batteryCondition, dc.battery_health_pct AS batteryHealthPct,
               dc.body_grade AS bodyGrade, dc.back_glass_condition AS backGlassCondition,
               dc.component_checks_json AS componentChecksJson,
               dc.water_damage AS waterDamage, dc.repair_history AS repairHistory,
               dc.additional_remarks AS additionalRemarks,
               pi.final_price_paise AS purchasedFinalPricePaise,
               pi.net_payable_paise AS purchasedNetPayablePaise,
               pur.purchase_number AS purchaseNumber, pur.status AS purchaseStatus,
               COALESCE((SELECT SUM(pa.allocated_amount_paise) FROM payment_allocations pa JOIN payment_records pr ON pr.id = pa.payment_record_id WHERE pa.purchase_item_id = pi.id AND pr.status = 'COMPLETED'), 0) AS paidAmountPaise
        FROM sell_order_items soi
        JOIN devices d ON d.id = soi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        LEFT JOIN device_conditions dc ON dc.device_id = d.id
        LEFT JOIN purchase_items pi ON pi.sell_order_item_id = soi.id
        LEFT JOIN purchase_records pur ON pur.id = pi.purchase_record_id
        WHERE soi.sell_order_id = ?
      `)
      .all(order.id) as Array<Record<string, unknown>>;

    const rawPhotos = this.db
      .prepare(`
        SELECT dimg.public_id AS publicId, dimg.device_id AS deviceId, d.public_id AS devicePublicId,
               dimg.image_type AS imageType, sf.public_id AS filePublicId,
               sf.original_filename AS originalFilename
        FROM device_images dimg
        JOIN devices d ON d.id = dimg.device_id
        JOIN sell_order_items soi ON soi.device_id = d.id
        JOIN stored_files sf ON sf.id = dimg.storage_file_id
        WHERE soi.sell_order_id = ? AND dimg.deleted_at IS NULL
      `)
      .all(order.id) as Array<Record<string, unknown>>;

    const photosByDeviceId = new Map<number, Array<Record<string, unknown>>>();
    for (const p of rawPhotos) {
      const devId = Number(p.deviceId);
      const list = photosByDeviceId.get(devId) || [];
      list.push({
        publicId: p.publicId,
        imageType: p.imageType,
        filePublicId: p.filePublicId,
        originalFilename: p.originalFilename,
        signedUrl: this.storage.createSignedDownloadUrl(String(p.filePublicId), 600).url,
      });
      photosByDeviceId.set(devId, list);
    }

    const items = rawItems.map(({ internalItemId: _ii, internalDeviceId, componentChecksJson, ...rest }) => {
      let componentChecks: Record<string, unknown> = {};
      try {
        componentChecks = componentChecksJson ? (JSON.parse(String(componentChecksJson)) as Record<string, unknown>) : {};
      } catch {
        componentChecks = {};
      }
      return {
        ...rest,
        componentChecks,
        ocrConfirmedBySeller: rest.ocrConfirmedBySeller === 1,
        isSuspicious: rest.isSuspicious === 1,
        waterDamage: rest.waterDamage === 1,
        photos: photosByDeviceId.get(Number(internalDeviceId)) || [],
      };
    });

    const rawOffers = this.db
      .prepare(`
        SELECT po.public_id AS offerPublicId, soi.public_id AS itemPublicId,
               po.offer_round AS offerRound, po.offer_stage AS offerStage,
               po.offered_amount_paise AS offeredAmountPaise,
               po.valid_until AS validUntil, po.status, po.remarks,
               po.pricing_breakdown_json AS pricingBreakdownJson,
               po.created_at AS createdAt
        FROM price_offers po
        JOIN sell_order_items soi ON soi.id = po.sell_order_item_id
        WHERE po.sell_order_id = ?
        ORDER BY po.id DESC
      `)
      .all(order.id) as Array<Record<string, unknown>>;

    const offers = rawOffers.map(({ pricingBreakdownJson, ...rest }) => {
      let pricingBreakdown: unknown = null;
      try {
        pricingBreakdown = pricingBreakdownJson ? JSON.parse(String(pricingBreakdownJson)) : null;
      } catch {
        pricingBreakdown = null;
      }
      return { ...rest, pricingBreakdown };
    });

    const clarifications = this.db
      .prepare(`
        SELECT oc.public_id AS publicId, po.public_id AS offerPublicId, soi.public_id AS itemPublicId,
               oc.question, oc.response_text AS responseText, oc.status,
               oc.responded_at AS respondedAt, oc.created_at AS createdAt
        FROM offer_clarifications oc
        JOIN price_offers po ON po.id = oc.price_offer_id
        JOIN sell_order_items soi ON soi.id = oc.sell_order_item_id
        WHERE oc.sell_order_id = ?
        ORDER BY oc.id DESC
      `)
      .all(order.id);

    const rawInspections = this.db
      .prepare(`
        SELECT di.public_id AS inspectionPublicId, soi.public_id AS itemPublicId,
               di.inspection_stage AS inspectionStage, di.physical_grade AS physicalGrade,
               di.display_status AS displayStatus, di.camera_status AS cameraStatus,
               di.network_status AS networkStatus, di.battery_health_pct AS batteryHealthPct,
               di.repair_history_notes AS repairHistoryNotes,
               di.verified_imei_1 AS verifiedImei1, di.verified_imei_2 AS verifiedImei2,
               di.functional_checklist_json AS functionalChecklistJson,
               di.component_results_json AS componentResultsJson,
               di.inspection_photo_file_ids_json AS inspectionPhotoFileIdsJson,
               di.is_suspicious AS isSuspicious, di.suspicious_reason AS suspiciousReason,
               di.imei_matched AS imeiMatched, di.lock_check_passed AS lockCheckPassed,
               di.recommended_deduction_paise AS recommendedDeductionPaise,
               di.recommended_price_paise AS recommendedPricePaise,
               di.status, di.notes, di.inspected_at AS inspectedAt
        FROM device_inspections di
        JOIN sell_order_items soi ON soi.id = di.sell_order_item_id
        WHERE soi.sell_order_id = ?
        ORDER BY di.id DESC
      `)
      .all(order.id) as Array<Record<string, unknown>>;

    const inspections = rawInspections.map(
      ({ functionalChecklistJson, componentResultsJson, inspectionPhotoFileIdsJson, ...rest }) => {
        let functionalChecklist: Record<string, unknown> = {};
        let componentResults: Record<string, unknown> = {};
        let photoIds: string[] = [];
        try {
          functionalChecklist = functionalChecklistJson ? JSON.parse(String(functionalChecklistJson)) : {};
        } catch {
          functionalChecklist = {};
        }
        try {
          componentResults = componentResultsJson ? JSON.parse(String(componentResultsJson)) : {};
        } catch {
          componentResults = {};
        }
        try {
          photoIds = inspectionPhotoFileIdsJson ? JSON.parse(String(inspectionPhotoFileIdsJson)) : [];
        } catch {
          photoIds = [];
        }
        const photos = photoIds.map((fid) => ({
          filePublicId: fid,
          signedUrl: this.storage.createSignedDownloadUrl(String(fid), 600).url,
        }));
        return {
          ...rest,
          imeiMatched: rest.imeiMatched === 1,
          lockCheckPassed: rest.lockCheckPassed === 1,
          isSuspicious: rest.isSuspicious === 1,
          functionalChecklist,
          componentResults,
          photos,
        };
      }
    );

    const rawRejections = this.db
      .prepare(`
        SELECT dr.public_id AS publicId, soi.public_id AS itemPublicId,
               dr.rejection_reason AS rejectionReason, dr.evidence_file_ids_json AS evidenceFileIdsJson,
               dr.return_required AS returnRequired, dr.return_courier_name AS returnCourierName,
               dr.return_awb_number AS returnAwbNumber, dr.return_tracking_url AS returnTrackingUrl,
               dr.return_status AS returnStatus, dr.closure_status AS closureStatus,
               dr.notified_at AS notifiedAt, dr.closed_at AS closedAt, dr.created_at AS createdAt
        FROM device_rejections dr
        JOIN sell_order_items soi ON soi.id = dr.sell_order_item_id
        WHERE dr.sell_order_id = ?
        ORDER BY dr.id DESC
      `)
      .all(order.id) as Array<Record<string, unknown>>;

    const deviceRejections = rawRejections.map(({ evidenceFileIdsJson, ...rest }) => {
      let evidenceIds: string[] = [];
      try {
        evidenceIds = evidenceFileIdsJson ? JSON.parse(String(evidenceFileIdsJson)) : [];
      } catch {
        evidenceIds = [];
      }
      return {
        ...rest,
        returnRequired: rest.returnRequired === 1,
        evidencePhotos: evidenceIds.map((fid) => ({
          filePublicId: fid,
          signedUrl: this.storage.createSignedDownloadUrl(String(fid), 600).url,
        })),
      };
    });

    const disputes = this.db
      .prepare(`
        SELECT od.public_id AS publicId, soi.public_id AS itemPublicId,
               od.dispute_type AS disputeType, od.reason, od.status,
               od.resolution_notes AS resolutionNotes, st.public_id AS ticketPublicId,
               st.ticket_number AS ticketNumber, od.resolved_at AS resolvedAt, od.created_at AS createdAt
        FROM order_disputes od
        LEFT JOIN sell_order_items soi ON soi.id = od.sell_order_item_id
        LEFT JOIN support_tickets st ON st.id = od.support_ticket_id
        WHERE od.sell_order_id = ?
        ORDER BY od.id DESC
      `)
      .all(order.id);

    const timeline = this.db
      .prepare(`
        SELECT from_status AS fromStatus, to_status AS toStatus,
               change_reason AS changeReason, created_at AS createdAt
        FROM order_status_history
        WHERE sell_order_id = ?
        ORDER BY id ASC
      `)
      .all(order.id);

    const itemStatusHistory = this.db
      .prepare(`
        SELECT soi.public_id AS itemPublicId, ish.from_status AS fromStatus, ish.to_status AS toStatus,
               ish.change_reason AS changeReason, ish.created_at AS createdAt
        FROM item_status_history ish
        JOIN sell_order_items soi ON soi.id = ish.sell_order_item_id
        WHERE ish.sell_order_id = ?
        ORDER BY ish.id ASC
      `)
      .all(order.id);

    const pickupAddress = order.pickupAddressId
      ? (this.db
          .prepare(`
            SELECT public_id AS publicId, address_type AS addressType, line1, line2,
                   landmark, city, state, pincode
            FROM seller_addresses
            WHERE id = ?
          `)
          .get(order.pickupAddressId) as Record<string, unknown> | undefined)
      : null;

    const rawCp = order.assignedCheckpointId
      ? (this.db
          .prepare(`
            SELECT public_id AS publicId, code, name, branch_company AS branchCompany,
                   contact_person AS contactPerson, email,
                   address_line1 AS addressLine1, address_line2 AS addressLine2,
                   city, state, country, pincode, phone,
                   latitude, longitude, operating_hours AS operatingHours,
                   operating_days_json AS operatingDaysJson, instructions,
                   handling_charge_paise AS handlingChargePaise, status
            FROM checkpoints
            WHERE id = ?
          `)
          .get(order.assignedCheckpointId) as Record<string, unknown> | undefined)
      : undefined;

    let assignedCheckpoint: Record<string, unknown> | null = null;
    if (rawCp) {
      let operatingDays: string[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      try {
        operatingDays = rawCp.operatingDaysJson ? JSON.parse(String(rawCp.operatingDaysJson)) : operatingDays;
      } catch {
        // default
      }
      const cpLat = rawCp.latitude !== null && rawCp.latitude !== undefined ? Number(rawCp.latitude) : null;
      const cpLng = rawCp.longitude !== null && rawCp.longitude !== undefined ? Number(rawCp.longitude) : null;
      let geoDistanceKm: number | null = null;
      if (cpLat !== null && cpLng !== null && pickupAddress?.pincode) {
        const pinCoord = this.db
          .prepare('SELECT latitude, longitude FROM pincode_coordinates WHERE pincode = ?')
          .get(String(pickupAddress.pincode)) as { latitude: number; longitude: number } | undefined;
        if (pinCoord) {
          geoDistanceKm = haversineDistanceKm(pinCoord.latitude, pinCoord.longitude, cpLat, cpLng);
        }
      }
      const { operatingDaysJson: _odj, ...cpRest } = rawCp;
      assignedCheckpoint = {
        ...cpRest,
        latitude: cpLat,
        longitude: cpLng,
        operatingDays,
        handlingChargePaise: Number(rawCp.handlingChargePaise || 0),
        confirmedAt: order.checkpointConfirmedAt || null,
        geoDistanceKm,
        mapUrl: this.maps.buildDirectionsUrl(cpLat, cpLng, String(rawCp.name)),
      };
    }

    const shipments = this.db
      .prepare(`
        SELECT s.public_id AS publicId, s.shipment_number AS shipmentNumber,
               s.shipment_mode AS shipmentMode, s.awb_number AS awbNumber,
               s.tracking_url AS trackingUrl, s.status,
               s.origin_label AS originLabel, s.origin_pincode AS originPincode,
               s.destination_label AS destinationLabel, s.destination_pincode AS destinationPincode,
               s.package_count AS packageCount, s.device_count AS deviceCount,
               s.expected_delivery_at AS expectedDeliveryAt, s.actual_delivery_at AS actualDeliveryAt,
               s.dispatched_at AS dispatchedAt, s.delivered_at AS deliveredAt,
               COALESCE(cur.name, s.self_dispatch_courier_name) AS courierName, cur.code AS courierCode,
               (SELECT GROUP_CONCAT(soi.public_id) FROM shipment_items si JOIN sell_order_items soi ON soi.id = si.sell_order_item_id WHERE si.shipment_id = s.id) AS itemPublicIdsCsv
        FROM shipments s
        LEFT JOIN courier_partners cur ON cur.id = s.courier_partner_id
        WHERE s.sell_order_id = ?
        ORDER BY s.id DESC
      `)
      .all(order.id);

    const {
      id: _internalId,
      sellerId: _internalSellerId,
      assignedCheckpointId: _cpId,
      pickupAddressId: _paId,
      ...publicOrder
    } = order;

    return {
      ...publicOrder,
      priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
      assignedCheckpoint: assignedCheckpoint || null,
      pickupAddress: pickupAddress || null,
      items,
      offers,
      clarifications,
      inspections,
      deviceRejections,
      disputes,
      shipments,
      timeline,
      itemStatusHistory,
    };
  }

  listOrders(pagination: { limit: number; offset: number }, sellerIdFilter?: number, statusFilter?: string) {
    const conditions: string[] = ['so.deleted_at IS NULL'];
    const params: unknown[] = [];

    if (sellerIdFilter !== undefined) {
      conditions.push('so.seller_id = ?');
      params.push(sellerIdFilter);
    }
    if (statusFilter) {
      conditions.push('so.status = ?');
      params.push(statusFilter);
    }

    const where = conditions.join(' AND ');
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM sell_orders so WHERE ${where}`)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT so.public_id AS publicId, so.order_number AS orderNumber,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               so.order_type AS orderType, so.fulfillment_mode AS fulfillmentMode,
               so.status, so.version, so.total_declared_devices AS totalDeclaredDevices,
               so.expected_total_paise AS expectedTotalPaise,
               so.seller_expected_total_paise AS sellerExpectedTotalPaise,
               so.final_approved_total_paise AS finalApprovedTotalPaise,
               so.submitted_at AS submittedAt, so.updated_at AS updatedAt
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE ${where}
        ORDER BY so.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    return { items, total: countRow.cnt };
  }
}
