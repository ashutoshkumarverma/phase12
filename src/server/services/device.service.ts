import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import { generatePublicId, isValidImei } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { assertSafeExternalHttpUrl } from '../utils/url-safety.ts';
import { AuditService } from './audit.service.ts';
import { SettingsService } from './settings.service.ts';
import { StorageService } from './storage.service.ts';
import { ConfigurableImeiOcrExtractor, OCR_DISCLAIMER, type IImeiOcrExtractor } from './ocr.service.ts';

export const IMEI_FORMAT_DISCLAIMER =
  'Format and Luhn checksum validation confirms syntax only — it does NOT certify that the device is genuine, clean on stolen/blacklist registries, or legally owned.';

export const EXPECTED_PRICE_DISCLAIMER =
  'Seller expected selling price is indicative only and is NOT the final confirmed purchase price. Final pricing is determined after physical inspection and verification.';

export const PHASE5_PHOTO_CATEGORIES = [
  'FRONT',
  'BACK',
  'LEFT_SIDE',
  'RIGHT_SIDE',
  'SCREEN_CONDITION',
  'IMEI',
  'IMEI_STICKER',
  'BOX_LABEL',
  'BOX',
  'BILL',
  'OTHER_DEFECTS',
  'DEFECT',
  'OTHER',
] as const;

export type DeviceImageCategory = (typeof PHASE5_PHOTO_CATEGORIES)[number];

export interface ComponentChecksInput {
  frontCamera?: boolean;
  rearCamera?: boolean;
  speaker?: boolean;
  microphone?: boolean;
  chargingPort?: boolean;
  network?: boolean;
  wifi?: boolean;
  bluetooth?: boolean;
  buttons?: boolean;
  fingerprint?: boolean;
  faceId?: boolean | null;
}

export interface RegisterDeviceInput {
  brandPublicId: string;
  modelPublicId: string;
  variantPublicId: string;
  imei1: string;
  imei2?: string;
  serialNumber?: string;
  networkCompatibility?: string;
  purchaseDate?: string;
  originalPurchasePricePaise?: number;
  originalInvoiceFileId?: string;
  expectedPricePaise?: number;
  ocrExtractedImei1?: string;
  ocrExtractedImei2?: string;
  ocrExtractedSerialNumber?: string;
  ocrExtractedModel?: string;
  ocrConfidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  ocrProvider?: string;
  ocrRawText?: string;
  ocrConfirmedBySeller?: boolean;
  submissionSource?: 'SINGLE_SUBMISSION' | 'MULTI_DEVICE' | 'BULK_UPLOAD';
  declaredConditionGrade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED';
  ownershipDeclaration: boolean;
  boxAvailable?: boolean;
  billAvailable?: boolean;
  chargerAvailable?: boolean;
  condition: {
    screenCondition?: 'FLAWLESS' | 'MINOR_SCRATCHES' | 'CRACKED' | 'DEAD_DISPLAY';
    bodyCondition?: 'FLAWLESS' | 'MINOR_DENTS' | 'HEAVY_WEAR' | 'BENT_BROKEN';
    displayCondition?: 'ORIGINAL' | 'REPLACED' | 'SCRATCHED' | 'BROKEN' | 'NOT_WORKING';
    touchCondition?: 'WORKING' | 'PARTIALLY_WORKING' | 'NOT_WORKING';
    batteryCondition?: 'GOOD' | 'AVERAGE' | 'POOR';
    batteryHealthPct?: number;
    bodyGrade?: 'EXCELLENT' | 'GOOD' | 'AVERAGE' | 'DAMAGED';
    backGlassCondition?: 'EXCELLENT' | 'GOOD' | 'SCRATCHED' | 'CRACKED' | 'NOT_APPLICABLE';
    componentChecks?: ComponentChecksInput;
    waterDamage?: boolean;
    repairHistory?: string;
    additionalRemarks?: string;
    powerOn: boolean;
    icloudFrpClear: boolean;
    functionalIssues?: string[];
  };
}

function mapDisplayToLegacyScreen(
  displayCondition?: string,
  screenCondition?: 'FLAWLESS' | 'MINOR_SCRATCHES' | 'CRACKED' | 'DEAD_DISPLAY'
): 'FLAWLESS' | 'MINOR_SCRATCHES' | 'CRACKED' | 'DEAD_DISPLAY' {
  if (screenCondition) return screenCondition;
  switch (displayCondition) {
    case 'ORIGINAL':
      return 'FLAWLESS';
    case 'SCRATCHED':
    case 'REPLACED':
      return 'MINOR_SCRATCHES';
    case 'BROKEN':
      return 'CRACKED';
    case 'NOT_WORKING':
      return 'DEAD_DISPLAY';
    default:
      return 'FLAWLESS';
  }
}

function mapBodyGradeToLegacyBody(
  bodyGrade?: string,
  bodyCondition?: 'FLAWLESS' | 'MINOR_DENTS' | 'HEAVY_WEAR' | 'BENT_BROKEN'
): 'FLAWLESS' | 'MINOR_DENTS' | 'HEAVY_WEAR' | 'BENT_BROKEN' {
  if (bodyCondition) return bodyCondition;
  switch (bodyGrade) {
    case 'EXCELLENT':
      return 'FLAWLESS';
    case 'GOOD':
      return 'MINOR_DENTS';
    case 'AVERAGE':
      return 'HEAVY_WEAR';
    case 'DAMAGED':
      return 'BENT_BROKEN';
    default:
      return 'FLAWLESS';
  }
}

function deriveLegacyFunctionalIssues(cond: RegisterDeviceInput['condition']): string[] {
  const issues = new Set<string>(cond.functionalIssues || []);
  const c = cond.componentChecks;
  if (c) {
    if (c.frontCamera === false || c.rearCamera === false) issues.add('CAMERA');
    if (c.network === false || c.wifi === false || c.bluetooth === false) issues.add('NETWORK');
    if (c.speaker === false || c.microphone === false) issues.add('SPEAKER');
    if (c.fingerprint === false || c.faceId === false) issues.add('BIOMETRIC');
    if (c.chargingPort === false) issues.add('CHARGING_PORT');
    if (c.buttons === false) issues.add('BUTTONS');
  }
  if (cond.waterDamage) issues.add('WATER_DAMAGE');
  if (cond.touchCondition && cond.touchCondition !== 'WORKING') issues.add('TOUCH_ISSUE');
  return Array.from(issues);
}

const CATEGORY_LABELS: Record<string, string> = {
  FRONT: 'Front',
  BACK: 'Back',
  LEFT_SIDE: 'Left side',
  RIGHT_SIDE: 'Right side',
  SCREEN_CONDITION: 'Screen condition',
  IMEI: 'IMEI',
  IMEI_STICKER: 'IMEI sticker',
  BOX_LABEL: 'Box label',
  BOX: 'Box',
  BILL: 'Invoice / Bill',
  OTHER_DEFECTS: 'Other defects',
  DEFECT: 'Defect close-up',
  OTHER: 'Other',
};

export function normalizePhotoCategoryForRequirement(imageType: string): string {
  if (imageType === 'IMEI_STICKER') return 'IMEI';
  if (imageType === 'BOX') return 'BOX_LABEL';
  if (imageType === 'DEFECT') return 'OTHER_DEFECTS';
  return imageType;
}

export class DeviceService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly storage: StorageService;
  private readonly ocrExtractor: IImeiOcrExtractor;

  constructor(db: AppDatabase, config: AppConfig, ocrExtractor?: IImeiOcrExtractor) {
    this.db = db;
    this.config = config;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.storage = new StorageService(db, config);
    this.ocrExtractor = ocrExtractor ?? new ConfigurableImeiOcrExtractor(config);
  }

  listBrands(q?: string) {
    const clean = q?.trim();
    if (clean) {
      const like = `%${clean}%`;
      return this.db
        .prepare(
          `SELECT public_id AS publicId, name, slug, sort_order AS sortOrder
           FROM brands
           WHERE is_active = 1 AND (name LIKE ? OR slug LIKE ?)
           ORDER BY sort_order ASC, name ASC`
        )
        .all(like, like);
    }
    return this.db
      .prepare('SELECT public_id AS publicId, name, slug, sort_order AS sortOrder FROM brands WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
      .all();
  }

  listModelsByBrand(brandPublicId: string, q?: string) {
    const clean = q?.trim();
    if (clean) {
      const like = `%${clean}%`;
      return this.db
        .prepare(`
          SELECT dm.public_id AS publicId, dm.model_name AS modelName, dm.model_code AS modelCode,
                 dm.release_year AS releaseYear, dm.is_5g AS is5g
          FROM device_models dm
          JOIN brands b ON b.id = dm.brand_id
          WHERE b.public_id = ? AND dm.is_active = 1
            AND (dm.model_name LIKE ? OR COALESCE(dm.model_code, '') LIKE ?)
          ORDER BY dm.release_year DESC, dm.model_name ASC
        `)
        .all(brandPublicId, like, like);
    }
    return this.db
      .prepare(`
        SELECT dm.public_id AS publicId, dm.model_name AS modelName, dm.model_code AS modelCode,
               dm.release_year AS releaseYear, dm.is_5g AS is5g
        FROM device_models dm
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.public_id = ? AND dm.is_active = 1
        ORDER BY dm.release_year DESC, dm.model_name ASC
      `)
      .all(brandPublicId);
  }

  listVariantsByModel(modelPublicId: string, q?: string) {
    const clean = q?.trim();
    if (clean) {
      const like = `%${clean}%`;
      return this.db
        .prepare(`
          SELECT dv.public_id AS publicId, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
                 dv.color, dv.base_procurement_price_paise AS baseProcurementPricePaise
          FROM device_variants dv
          JOIN device_models dm ON dm.id = dv.model_id
          WHERE dm.public_id = ? AND dv.is_active = 1
            AND (CAST(dv.ram_gb AS TEXT) LIKE ? OR CAST(dv.storage_gb AS TEXT) LIKE ? OR COALESCE(dv.color, '') LIKE ?)
          ORDER BY dv.storage_gb ASC
        `)
        .all(modelPublicId, like, like, like);
    }
    return this.db
      .prepare(`
        SELECT dv.public_id AS publicId, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
               dv.color, dv.base_procurement_price_paise AS baseProcurementPricePaise
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        WHERE dm.public_id = ? AND dv.is_active = 1
        ORDER BY dv.storage_gb ASC
      `)
      .all(modelPublicId);
  }

  searchCatalog(query: string) {
    const clean = query.trim();
    if (!clean) {
      return [];
    }
    const like = `%${clean}%`;
    return this.db
      .prepare(`
        SELECT b.public_id AS brandPublicId, b.name AS brandName,
               dm.public_id AS modelPublicId, dm.model_name AS modelName,
               dm.model_code AS modelCode, dm.release_year AS releaseYear, dm.is_5g AS is5g,
               dv.public_id AS variantPublicId, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
               dv.color, dv.base_procurement_price_paise AS baseProcurementPricePaise
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.is_active = 1 AND dm.is_active = 1 AND dv.is_active = 1
          AND (
            b.name LIKE ? OR dm.model_name LIKE ? OR COALESCE(dm.model_code, '') LIKE ?
            OR (b.name || ' ' || dm.model_name) LIKE ? OR COALESCE(dv.color, '') LIKE ?
          )
        ORDER BY b.sort_order ASC, dm.release_year DESC, dm.model_name ASC, dv.storage_gb ASC
        LIMIT 40
      `)
      .all(like, like, like, like, like);
  }

  getPhotoRequirements() {
    const requiredCategories = this.settings.getJson<string[]>('devices.required_photo_categories', [
      'FRONT',
      'BACK',
      'LEFT_SIDE',
      'RIGHT_SIDE',
      'SCREEN_CONDITION',
      'IMEI',
    ]);
    const optionalCategories = this.settings.getJson<string[]>('devices.optional_photo_categories', [
      'BOX_LABEL',
      'OTHER_DEFECTS',
    ]);
    const enforceOnSubmit = this.settings.getBoolean('devices.enforce_required_photos_on_submit', false);

    return {
      enforceOnSubmit,
      requiredCategories: requiredCategories.map((code) => ({
        code,
        label: CATEGORY_LABELS[code] || code,
        required: true,
      })),
      optionalCategories: optionalCategories.map((code) => ({
        code,
        label: CATEGORY_LABELS[code] || code,
        required: false,
      })),
      allCategories: [
        ...requiredCategories.map((code) => ({ code, label: CATEGORY_LABELS[code] || code, required: true })),
        ...optionalCategories.map((code) => ({ code, label: CATEGORY_LABELS[code] || code, required: false })),
      ],
    };
  }

  isOcrConfigured(): boolean {
    return this.ocrExtractor.isConfigured();
  }

  async extractImeiWithOcr(userId: number, sellerId: number, buffer: Buffer, mimeType: string) {
    const result = await this.ocrExtractor.extractFromImage({ buffer, mimeType });
    this.audit.record({
      actorUserId: userId,
      actorType: 'SELLER',
      action: 'DEVICE_IMEI_OCR_ASSISTED',
      entityType: 'seller_profiles',
      entityId: String(sellerId),
      after: {
        provider: result.provider,
        confidence: result.confidence,
        imei1Found: Boolean(result.imei1),
        imei2Found: Boolean(result.imei2),
        serialNumberFound: Boolean(result.serialNumber),
        deviceModelFound: Boolean(result.deviceModel),
        isOfficialVerification: false,
      },
    });
    return result;
  }

  async extractDeviceOcrForAdmin(
    adminUserId: number,
    devicePublicId: string,
    params: { imagePublicId?: string; buffer?: Buffer; mimeType?: string }
  ) {
    const dev = this.db
      .prepare('SELECT id, public_id FROM devices WHERE public_id = ? AND deleted_at IS NULL')
      .get(devicePublicId) as { id: number; public_id: string } | undefined;
    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    }

    let buffer = params.buffer;
    let mimeType = params.mimeType;

    if (!buffer) {
      const imgRow = params.imagePublicId
        ? (this.db
            .prepare(`
              SELECT sf.relative_storage_path AS path, sf.detected_mime_type AS mimeType
              FROM device_images dimg
              JOIN stored_files sf ON sf.id = dimg.storage_file_id
              WHERE dimg.device_id = ? AND dimg.public_id = ? AND dimg.deleted_at IS NULL
            `)
            .get(dev.id, params.imagePublicId) as { path: string; mimeType: string } | undefined)
        : (this.db
            .prepare(`
              SELECT sf.relative_storage_path AS path, sf.detected_mime_type AS mimeType
              FROM device_images dimg
              JOIN stored_files sf ON sf.id = dimg.storage_file_id
              WHERE dimg.device_id = ? AND dimg.deleted_at IS NULL
              ORDER BY CASE WHEN dimg.image_type IN ('IMEI', 'IMEI_STICKER', 'BOX_LABEL', 'SCREEN_CONDITION') THEN 0 ELSE 1 END, dimg.id DESC
              LIMIT 1
            `)
            .get(dev.id) as { path: string; mimeType: string } | undefined);

      if (!imgRow) {
        throw new ApiError(400, 'IMAGE_REQUIRED_FOR_OCR', 'No device image uploaded or selected for OCR extraction');
      }
      buffer = this.storage.readPrivateFileBuffer(imgRow.path);
      mimeType = imgRow.mimeType;
    }

    const result = await this.ocrExtractor.extractFromImage({
      buffer,
      mimeType: mimeType || 'image/jpeg',
    });

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE devices
          SET ocr_extracted_imei1 = COALESCE(?, ocr_extracted_imei1),
              ocr_extracted_imei2 = COALESCE(?, ocr_extracted_imei2),
              ocr_extracted_serial_number = COALESCE(?, ocr_extracted_serial_number),
              ocr_extracted_model = COALESCE(?, ocr_extracted_model),
              ocr_confidence = ?,
              ocr_provider = ?,
              ocr_raw_text = ?,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          result.imei1,
          result.imei2,
          result.serialNumber,
          result.deviceModel,
          result.confidence,
          result.provider,
          result.rawText,
          adminUserId,
          dev.id
        );

      this.db
        .prepare(`
          INSERT INTO device_verification_records (
            public_id, device_id, imei_number, imei_slot, verification_source, provider_name,
            check_type, verification_reference, request_reference, result_status,
            raw_summary_json, manual_review_outcome, is_reliable_evidence, notes, verified_at, created_by
          ) VALUES (?, ?, ?, 1, 'OCR_ASSISTED_ADMIN', ?, 'OCR_EXTRACTION', ?, ?, 'CONFIRMED', ?, 'REQUIRES_OFFICIAL_CHECK', 0, ?, datetime('now'), ?)
        `)
        .run(
          generatePublicId('imv'),
          dev.id,
          result.imei1 || 'UNREADABLE',
          result.provider,
          `OCR-ADM-${devicePublicId}`,
          `OCR-ADM-${Date.now()}`,
          JSON.stringify(result),
          OCR_DISCLAIMER,
          adminUserId
        );

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'ADMIN_DEVICE_OCR_EXTRACTED',
        entityType: 'devices',
        entityId: devicePublicId,
        after: {
          provider: result.provider,
          confidence: result.confidence,
          imei1: result.imei1,
          imei2: result.imei2,
          serialNumber: result.serialNumber,
          deviceModel: result.deviceModel,
          isOfficialVerification: false,
        },
      });
    })();

    return {
      devicePublicId,
      ...result,
      isOfficialVerification: false as const,
      requiresConfirmation: true as const,
    };
  }

  confirmDeviceOcrAdmin(
    adminUserId: number,
    devicePublicId: string,
    input: {
      confirmed: boolean;
      imei1?: string;
      imei2?: string;
      serialNumber?: string;
      deviceModel?: string;
      notes?: string;
    }
  ) {
    const dev = this.db
      .prepare(`
        SELECT d.id, d.public_id, di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber
        FROM devices d
        JOIN device_imeis di ON di.device_id = d.id
        WHERE d.public_id = ? AND d.deleted_at IS NULL
      `)
      .get(devicePublicId) as
      | { id: number; public_id: string; imei1: string; imei2: string | null; serialNumber: string | null }
      | undefined;

    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    }

    const recPublicId = generatePublicId('imv');
    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE devices
          SET ocr_confirmed_by_admin = ?,
              ocr_confirmed_by_admin_user_id = ?,
              ocr_confirmed_by_admin_at = datetime('now'),
              ocr_extracted_imei1 = COALESCE(?, ocr_extracted_imei1),
              ocr_extracted_imei2 = COALESCE(?, ocr_extracted_imei2),
              ocr_extracted_serial_number = COALESCE(?, ocr_extracted_serial_number),
              ocr_extracted_model = COALESCE(?, ocr_extracted_model),
              serial_number = COALESCE(?, serial_number),
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          input.confirmed ? 1 : 0,
          adminUserId,
          input.imei1?.trim() || null,
          input.imei2?.trim() || null,
          input.serialNumber?.trim() || null,
          input.deviceModel?.trim() || null,
          input.confirmed && input.serialNumber?.trim() ? input.serialNumber.trim() : null,
          adminUserId,
          dev.id
        );

      this.db
        .prepare(`
          INSERT INTO device_verification_records (
            public_id, device_id, imei_number, imei_slot, verification_source, provider_name,
            check_type, verification_reference, request_reference, result_status,
            raw_summary_json, manual_review_outcome, is_reliable_evidence, notes, verified_at, created_by
          ) VALUES (?, ?, ?, 1, 'ADMIN_OCR_CONFIRMATION', 'ADMIN_VISUAL_INSPECTION', 'ADMIN_VISUAL_MATCH', ?, ?, ?, ?, 'REQUIRES_OFFICIAL_CHECK', 0, ?, datetime('now'), ?)
        `)
        .run(
          recPublicId,
          dev.id,
          input.imei1?.trim() || dev.imei1,
          `OCR-CONF-${recPublicId}`,
          recPublicId,
          input.confirmed ? 'MATCHED' : 'MISMATCHED',
          JSON.stringify({
            confirmed: input.confirmed,
            imei1: input.imei1 || dev.imei1,
            imei2: input.imei2 || dev.imei2,
            serialNumber: input.serialNumber || dev.serialNumber,
            deviceModel: input.deviceModel || null,
            isOfficialVerification: false,
          }),
          input.notes?.trim() ||
            (input.confirmed
              ? 'Admin confirmed OCR-extracted IMEI/serial/model visually; official external verification still required to mark device clean.'
              : 'Admin flagged mismatch between OCR output and submitted device data.'),
          adminUserId
        );

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: input.confirmed ? 'ADMIN_OCR_CONFIRMED' : 'ADMIN_OCR_MISMATCH_FLAGGED',
        entityType: 'devices',
        entityId: devicePublicId,
        after: { ...input, isOfficialVerification: false },
      });
    })();

    return {
      devicePublicId,
      ocrConfirmedByAdmin: input.confirmed,
      verificationRecordPublicId: recPublicId,
      isOfficialVerification: false as const,
    };
  }

  checkImeiAvailability(imei1: string, imei2?: string) {
    const clean1 = imei1.trim();
    const clean2 = imei2?.trim() || undefined;
    const imei1FormatValid = isValidImei(clean1);
    const imei2FormatValid = clean2 ? isValidImei(clean2) : null;
    const slotsIdentical = Boolean(clean2 && clean1 === clean2);

    const dup = this.db
      .prepare(`
        SELECT di.imei_1 AS imei1, di.imei_2 AS imei2, d.public_id AS devicePublicId
        FROM device_imeis di
        JOIN devices d ON d.id = di.device_id
        WHERE di.is_active_lock = 1 AND d.deleted_at IS NULL
          AND (di.imei_1 = ? OR di.imei_2 = ? OR (? IS NOT NULL AND (di.imei_1 = ? OR di.imei_2 = ?)))
        LIMIT 1
      `)
      .get(clean1, clean1, clean2 ?? null, clean2 ?? null, clean2 ?? null) as
      | { imei1: string; imei2: string | null; devicePublicId: string }
      | undefined;

    return {
      imei1: clean1,
      imei2: clean2 ?? null,
      imei1FormatValid,
      imei2FormatValid,
      slotsIdentical,
      duplicateDetected: Boolean(dup),
      availableForSubmission: imei1FormatValid && (imei2FormatValid !== false) && !slotsIdentical && !dup,
      disclaimer: IMEI_FORMAT_DISCLAIMER,
    };
  }

  private recordDuplicateImeiAlert(params: {
    imeiNumber: string;
    sellerId: number;
    userId: number;
    existingDeviceId: number;
    source: 'SINGLE_SUBMISSION' | 'MULTI_DEVICE' | 'BULK_UPLOAD';
  }) {
    const alertPublicId = generatePublicId('dpa');
    this.db
      .prepare(`
        INSERT INTO duplicate_imei_alerts (
          public_id, imei_number, attempted_seller_id, attempted_user_id, existing_device_id, source, status
        ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN')
      `)
      .run(
        alertPublicId,
        params.imeiNumber,
        params.sellerId,
        params.userId,
        params.existingDeviceId,
        params.source
      );

    // Notify admins of duplicate IMEI alert
    const admins = this.db
      .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
      .all() as Array<{ id: number }>;
    for (const adm of admins) {
      this.db
        .prepare(`
          INSERT INTO notifications (public_id, user_id, channel, category, title, body, reference_type, reference_id)
          VALUES (?, ?, 'IN_APP', 'SECURITY_ALERT', ?, ?, 'duplicate_imei_alerts', ?)
        `)
        .run(
          generatePublicId('ntf'),
          adm.id,
          'Duplicate IMEI Attempt Detected',
          `IMEI ending in ${params.imeiNumber.slice(-4)} was submitted again via ${params.source.replaceAll('_', ' ')}.`,
          alertPublicId
        );
    }
    return alertPublicId;
  }

  registerDevice(userId: number, sellerId: number, input: RegisterDeviceInput) {
    if (!input.ownershipDeclaration) {
      throw new ApiError(400, 'OWNERSHIP_DECLARATION_REQUIRED', 'Seller must declare lawful ownership of the device');
    }

    const imei1 = input.imei1.trim();
    const imei2 = input.imei2?.trim() || undefined;

    if (!isValidImei(imei1)) {
      throw new ApiError(400, 'INVALID_IMEI_1', 'IMEI 1 must be a valid 15-digit Luhn-verified IMEI');
    }
    if (imei2) {
      if (!isValidImei(imei2)) {
        throw new ApiError(400, 'INVALID_IMEI_2', 'IMEI 2 must be a valid 15-digit Luhn-verified IMEI');
      }
      if (imei1 === imei2) {
        throw new ApiError(400, 'DUPLICATE_IMEI_SLOTS', 'IMEI 1 and IMEI 2 cannot be identical');
      }
    }

    if (
      (input.ocrExtractedImei1 || input.ocrExtractedImei2 || input.ocrExtractedSerialNumber || input.ocrExtractedModel) &&
      input.ocrConfirmedBySeller !== true
    ) {
      throw new ApiError(
        400,
        'OCR_CONFIRMATION_REQUIRED',
        'OCR-extracted IMEI, serial number, or model details must be explicitly confirmed by the seller before device submission'
      );
    }

    const brand = this.db.prepare('SELECT id FROM brands WHERE public_id = ? AND is_active = 1').get(input.brandPublicId) as
      | { id: number }
      | undefined;
    if (!brand) {
      throw new ApiError(404, 'BRAND_NOT_FOUND', 'Device brand not found');
    }

    const model = this.db
      .prepare('SELECT id FROM device_models WHERE public_id = ? AND brand_id = ? AND is_active = 1')
      .get(input.modelPublicId, brand.id) as { id: number } | undefined;
    if (!model) {
      throw new ApiError(404, 'MODEL_NOT_FOUND', 'Device model not found for the selected brand');
    }

    const variant = this.db
      .prepare('SELECT id, base_procurement_price_paise FROM device_variants WHERE public_id = ? AND model_id = ? AND is_active = 1')
      .get(input.variantPublicId, model.id) as { id: number; base_procurement_price_paise: number } | undefined;
    if (!variant) {
      throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Device variant not found for the selected model');
    }

    let invoiceFileId: number | null = null;
    if (input.originalInvoiceFileId) {
      const invFile = this.db
        .prepare('SELECT id, owner_user_id FROM stored_files WHERE public_id = ? AND deleted_at IS NULL')
        .get(input.originalInvoiceFileId) as { id: number; owner_user_id: number } | undefined;
      if (!invFile || invFile.owner_user_id !== userId) {
        throw new ApiError(404, 'INVOICE_FILE_NOT_FOUND', 'Uploaded invoice file not found for seller');
      }
      invoiceFileId = invFile.id;
    }

    // Check active duplicate IMEI across imei_1 or imei_2
    const dupImei = this.db
      .prepare(`
        SELECT di.id, d.id AS deviceId, d.public_id AS devicePublicId, di.imei_1 AS existingImei1, di.imei_2 AS existingImei2
        FROM device_imeis di
        JOIN devices d ON d.id = di.device_id
        WHERE di.is_active_lock = 1 AND d.deleted_at IS NULL
          AND (di.imei_1 = ? OR di.imei_2 = ? OR (? IS NOT NULL AND (di.imei_1 = ? OR di.imei_2 = ?)))
      `)
      .get(imei1, imei1, imei2 ?? null, imei2 ?? null, imei2 ?? null) as
      | { id: number; deviceId: number; devicePublicId: string; existingImei1: string; existingImei2: string | null }
      | undefined;

    if (dupImei) {
      const matchedImei =
        dupImei.existingImei1 === imei1 || dupImei.existingImei2 === imei1 ? imei1 : imei2 || imei1;
      const alertPublicId = this.recordDuplicateImeiAlert({
        imeiNumber: matchedImei,
        sellerId,
        userId,
        existingDeviceId: dupImei.deviceId,
        source: input.submissionSource || 'SINGLE_SUBMISSION',
      });
      throw new ApiError(409, 'DUPLICATE_IMEI', 'A device with this IMEI is already registered in active procurement', {
        alertPublicId,
      });
    }

    const legacyScreen = mapDisplayToLegacyScreen(input.condition.displayCondition, input.condition.screenCondition);
    const legacyBody = mapBodyGradeToLegacyBody(input.condition.bodyGrade, input.condition.bodyCondition);
    const legacyIssues = deriveLegacyFunctionalIssues(input.condition);

    const devicePublicId = generatePublicId('dev');
    const imeiPublicId = generatePublicId('imi');
    const condPublicId = generatePublicId('cnd');

    this.db.transaction(() => {
      const devRes = this.db
        .prepare(`
          INSERT INTO devices (
            public_id, seller_id, brand_id, model_id, variant_id,
            serial_number, network_compatibility, purchase_date,
            original_purchase_price_paise, original_invoice_file_id, expected_price_paise,
            ocr_extracted_imei1, ocr_extracted_imei2,
            ocr_extracted_serial_number, ocr_extracted_model, ocr_confidence, ocr_provider, ocr_raw_text,
            ocr_confirmed_by_seller,
            declared_condition_grade, ownership_declaration,
            box_available, bill_available, charger_available,
            status, review_status, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'DRAFT', 'PENDING_REVIEW', ?, ?)
        `)
        .run(
          devicePublicId,
          sellerId,
          brand.id,
          model.id,
          variant.id,
          input.serialNumber?.trim() || null,
          input.networkCompatibility?.trim() || '5G',
          input.purchaseDate?.trim() || null,
          input.originalPurchasePricePaise ?? null,
          invoiceFileId,
          input.expectedPricePaise ?? null,
          input.ocrExtractedImei1?.trim() || null,
          input.ocrExtractedImei2?.trim() || null,
          input.ocrExtractedSerialNumber?.trim() || null,
          input.ocrExtractedModel?.trim() || null,
          input.ocrConfidence || null,
          input.ocrProvider?.trim() || null,
          input.ocrRawText?.slice(0, 1000) || null,
          input.ocrConfirmedBySeller ? 1 : 0,
          input.declaredConditionGrade,
          input.boxAvailable ? 1 : 0,
          input.billAvailable ? 1 : 0,
          input.chargerAvailable ? 1 : 0,
          userId,
          userId
        );

      const deviceId = Number(devRes.lastInsertRowid);

      this.db
        .prepare(`
          INSERT INTO device_imeis (
            public_id, device_id, imei_1, imei_2, imei_slot_count, is_active_lock, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
        `)
        .run(imeiPublicId, deviceId, imei1, imei2 ?? null, imei2 ? 2 : 1, userId, userId);

      this.db
        .prepare(`
          INSERT INTO device_conditions (
            public_id, device_id, screen_condition, body_condition, battery_health_pct,
            power_on, icloud_frp_clear, functional_issues_json,
            display_condition, touch_condition, battery_condition, body_grade,
            back_glass_condition, component_checks_json, water_damage, repair_history,
            additional_remarks, declared_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          condPublicId,
          deviceId,
          legacyScreen,
          legacyBody,
          input.condition.batteryHealthPct ?? null,
          input.condition.powerOn ? 1 : 0,
          input.condition.icloudFrpClear ? 1 : 0,
          JSON.stringify(legacyIssues),
          input.condition.displayCondition ?? null,
          input.condition.touchCondition ?? null,
          input.condition.batteryCondition ?? null,
          input.condition.bodyGrade ?? null,
          input.condition.backGlassCondition ?? null,
          JSON.stringify(input.condition.componentChecks || {}),
          input.condition.waterDamage ? 1 : 0,
          input.condition.repairHistory?.trim() || null,
          input.condition.additionalRemarks?.trim() || null,
          userId
        );

      // Log initial format/Luhn verification record (strictly syntax only — never 'CLEAN')
      this.db
        .prepare(`
          INSERT INTO device_verification_records (
            public_id, device_id, imei_number, imei_slot, verification_source,
            check_type, verification_reference, result_status, raw_summary_json,
            notes, verified_at, created_by
          ) VALUES (?, ?, ?, 1, 'INTERNAL_LUHN_VALIDATOR', 'FORMAT_LUHN', ?, 'CONFIRMED', ?, ?, datetime('now'), ?)
        `)
        .run(
          generatePublicId('imv'),
          deviceId,
          imei1,
          `LUHN-${devicePublicId}`,
          JSON.stringify({ luhnValid: true, imei2Present: Boolean(imei2) }),
          IMEI_FORMAT_DISCLAIMER,
          userId
        );

      if (input.ocrExtractedImei1 || input.ocrExtractedImei2 || input.ocrExtractedSerialNumber || input.ocrExtractedModel) {
        this.db
          .prepare(`
            INSERT INTO device_verification_records (
              public_id, device_id, imei_number, imei_slot, verification_source, provider_name,
              check_type, verification_reference, request_reference, result_status, raw_summary_json,
              manual_review_outcome, is_reliable_evidence, notes, verified_at, created_by
            ) VALUES (?, ?, ?, 1, 'OCR_ASSISTED_SELLER_CONFIRMED', ?, 'OCR_EXTRACTION', ?, ?, 'CONFIRMED', ?, 'REQUIRES_OFFICIAL_CHECK', 0, ?, datetime('now'), ?)
          `)
          .run(
            generatePublicId('imv'),
            deviceId,
            imei1,
            input.ocrProvider || 'ASSISTED_OCR',
            `OCR-${devicePublicId}`,
            `OCR-${devicePublicId}`,
            JSON.stringify({
              ocrExtractedImei1: input.ocrExtractedImei1 || null,
              ocrExtractedImei2: input.ocrExtractedImei2 || null,
              ocrExtractedSerialNumber: input.ocrExtractedSerialNumber || null,
              ocrExtractedModel: input.ocrExtractedModel || null,
              ocrConfidence: input.ocrConfidence || null,
              sellerConfirmed: true,
              matchesEnteredImei1: input.ocrExtractedImei1 === imei1,
              isOfficialVerification: false,
            }),
            'OCR output confirmed by seller; NOT an official registry verification. Pending admin confirmation & external verification.',
            userId
          );
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'DEVICE_REGISTERED',
        entityType: 'devices',
        entityId: devicePublicId,
        after: {
          imei1Suffix: imei1.slice(-4),
          grade: input.declaredConditionGrade,
          expectedPricePaise: input.expectedPricePaise ?? null,
        },
      });
    })();

    return {
      publicId: devicePublicId,
      imei1,
      imei2: imei2 ?? null,
      serialNumber: input.serialNumber?.trim() || null,
      networkCompatibility: input.networkCompatibility?.trim() || '5G',
      purchaseDate: input.purchaseDate?.trim() || null,
      declaredConditionGrade: input.declaredConditionGrade,
      estimatedBasePricePaise: variant.base_procurement_price_paise,
      expectedPricePaise: input.expectedPricePaise ?? null,
      status: 'DRAFT',
      reviewStatus: 'PENDING_REVIEW',
      imeiDisclaimer: IMEI_FORMAT_DISCLAIMER,
      priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
    };
  }

  getSellerDeviceDetail(sellerId: number, devicePublicId: string) {
    const dev = this.db
      .prepare(`
        SELECT d.id, d.public_id AS publicId, d.seller_id AS sellerId,
               b.public_id AS brandPublicId, b.name AS brandName,
               dm.public_id AS modelPublicId, dm.model_name AS modelName, dm.model_code AS modelCode,
               dv.public_id AS variantPublicId, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               dv.base_procurement_price_paise AS baseProcurementPricePaise,
               di.imei_1 AS imei1, di.imei_2 AS imei2, di.is_active_lock AS isActiveLock,
               d.serial_number AS serialNumber, d.network_compatibility AS networkCompatibility,
               d.purchase_date AS purchaseDate, d.original_purchase_price_paise AS originalPurchasePricePaise,
               inv.public_id AS originalInvoiceFileId, inv.original_filename AS originalInvoiceFilename,
               d.expected_price_paise AS expectedPricePaise,
               d.ocr_extracted_imei1 AS ocrExtractedImei1, d.ocr_extracted_imei2 AS ocrExtractedImei2,
               d.ocr_extracted_serial_number AS ocrExtractedSerialNumber, d.ocr_extracted_model AS ocrExtractedModel,
               d.ocr_confidence AS ocrConfidence, d.ocr_provider AS ocrProvider, d.ocr_raw_text AS ocrRawText,
               d.ocr_confirmed_by_seller AS ocrConfirmedBySeller,
               d.ocr_confirmed_by_admin AS ocrConfirmedByAdmin,
               d.ocr_confirmed_by_admin_at AS ocrConfirmedByAdminAt,
               d.declared_condition_grade AS declaredConditionGrade,
               d.box_available AS boxAvailable, d.bill_available AS billAvailable, d.charger_available AS chargerAvailable,
               d.status, d.review_status AS reviewStatus, d.review_remarks AS reviewRemarks,
               d.is_suspicious AS isSuspicious, d.suspicious_reason AS suspiciousReason,
               d.created_at AS createdAt, d.updated_at AS updatedAt
        FROM devices d
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        LEFT JOIN stored_files inv ON inv.id = d.original_invoice_file_id
        WHERE d.public_id = ? AND d.seller_id = ? AND d.deleted_at IS NULL
      `)
      .get(devicePublicId, sellerId) as Record<string, unknown> | undefined;

    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for this seller');
    }

    const deviceId = Number(dev.id);
    const condition = this.db
      .prepare(`
        SELECT screen_condition AS screenCondition, body_condition AS bodyCondition,
               battery_health_pct AS batteryHealthPct, power_on AS powerOn,
               icloud_frp_clear AS icloudFrpClear, functional_issues_json AS functionalIssuesJson,
               display_condition AS displayCondition, touch_condition AS touchCondition,
               battery_condition AS batteryCondition, body_grade AS bodyGrade,
               back_glass_condition AS backGlassCondition, component_checks_json AS componentChecksJson,
               water_damage AS waterDamage, repair_history AS repairHistory,
               additional_remarks AS additionalRemarks
        FROM device_conditions
        WHERE device_id = ?
      `)
      .get(deviceId) as Record<string, unknown> | undefined;

    const images = this.db
      .prepare(`
        SELECT dimg.public_id AS publicId, dimg.image_type AS imageType,
               dimg.ocr_extracted_text AS ocrExtractedText, dimg.notes,
               dimg.created_at AS createdAt,
               sf.public_id AS filePublicId, sf.original_filename AS originalFilename,
               sf.detected_mime_type AS mimeType
        FROM device_images dimg
        JOIN stored_files sf ON sf.id = dimg.storage_file_id
        WHERE dimg.device_id = ? AND dimg.deleted_at IS NULL
        ORDER BY dimg.id ASC
      `)
      .all(deviceId) as Array<Record<string, unknown>>;

    const verifications = this.db
      .prepare(`
        SELECT public_id AS publicId, imei_number AS imeiNumber, imei_slot AS imeiSlot,
               verification_source AS verificationSource, provider_name AS providerName,
               check_type AS checkType, verification_reference AS verificationReference,
               request_reference AS requestReference, result_status AS resultStatus,
               error_response AS errorResponse, manual_review_outcome AS manualReviewOutcome,
               manual_reviewed_at AS manualReviewedAt, evidence_notes AS evidenceNotes,
               is_reliable_evidence AS isReliableEvidence,
               notes, verified_at AS verifiedAt, created_at AS createdAt
        FROM device_verification_records
        WHERE device_id = ?
        ORDER BY id DESC
      `)
      .all(deviceId) as Array<Record<string, unknown>>;

    const { id: _id, sellerId: _sid, ...publicDevice } = dev;
    return {
      ...publicDevice,
      boxAvailable: dev.boxAvailable === 1,
      billAvailable: dev.billAvailable === 1,
      chargerAvailable: dev.chargerAvailable === 1,
      ocrConfirmedBySeller: dev.ocrConfirmedBySeller === 1,
      ocrConfirmedByAdmin: dev.ocrConfirmedByAdmin === 1,
      isSuspicious: dev.isSuspicious === 1,
      isActiveLock: dev.isActiveLock === 1,
      originalInvoiceSignedUrl: dev.originalInvoiceFileId
        ? this.storage.createSignedDownloadUrl(String(dev.originalInvoiceFileId), 600).url
        : null,
      condition: condition
        ? {
            ...condition,
            powerOn: condition.powerOn === 1,
            icloudFrpClear: condition.icloudFrpClear === 1,
            waterDamage: condition.waterDamage === 1,
            functionalIssues: JSON.parse(String(condition.functionalIssuesJson || '[]')),
            componentChecks: JSON.parse(String(condition.componentChecksJson || '{}')),
          }
        : null,
      images: images.map((img) => ({
        ...img,
        signedUrl: this.storage.createSignedDownloadUrl(String(img.filePublicId), 600).url,
      })),
      verifications: verifications.map((v) => ({
        ...v,
        isReliableEvidence: v.isReliableEvidence === 1,
      })),
      imeiDisclaimer: IMEI_FORMAT_DISCLAIMER,
      priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
    };
  }

  updateDevice(
    userId: number,
    sellerId: number,
    devicePublicId: string,
    input: {
      serialNumber?: string;
      networkCompatibility?: string;
      purchaseDate?: string;
      originalPurchasePricePaise?: number;
      originalInvoiceFileId?: string;
      expectedPricePaise?: number;
      boxAvailable?: boolean;
      billAvailable?: boolean;
      chargerAvailable?: boolean;
      declaredConditionGrade?: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED';
      condition?: RegisterDeviceInput['condition'];
    }
  ) {
    const dev = this.db
      .prepare('SELECT id, seller_id, status, review_status FROM devices WHERE public_id = ? AND deleted_at IS NULL')
      .get(devicePublicId) as
      | { id: number; seller_id: number; status: string; review_status: string }
      | undefined;

    if (!dev || dev.seller_id !== sellerId) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for this seller');
    }

    if (dev.status !== 'DRAFT' && dev.review_status !== 'ADDITIONAL_INFO_REQUESTED') {
      throw new ApiError(
        409,
        'DEVICE_NOT_EDITABLE',
        'Device details can only be updated while DRAFT or when admin requested additional information'
      );
    }

    let invoiceFileId: number | undefined = undefined;
    if (input.originalInvoiceFileId) {
      const invFile = this.db
        .prepare('SELECT id, owner_user_id FROM stored_files WHERE public_id = ? AND deleted_at IS NULL')
        .get(input.originalInvoiceFileId) as { id: number; owner_user_id: number } | undefined;
      if (!invFile || invFile.owner_user_id !== userId) {
        throw new ApiError(404, 'INVOICE_FILE_NOT_FOUND', 'Uploaded invoice file not found');
      }
      invoiceFileId = invFile.id;
    }

    this.db.transaction(() => {
      const wasAdditionalInfo = dev.review_status === 'ADDITIONAL_INFO_REQUESTED';

      this.db
        .prepare(`
          UPDATE devices
          SET serial_number = COALESCE(?, serial_number),
              network_compatibility = COALESCE(?, network_compatibility),
              purchase_date = COALESCE(?, purchase_date),
              original_purchase_price_paise = COALESCE(?, original_purchase_price_paise),
              original_invoice_file_id = COALESCE(?, original_invoice_file_id),
              expected_price_paise = COALESCE(?, expected_price_paise),
              box_available = COALESCE(?, box_available),
              bill_available = COALESCE(?, bill_available),
              charger_available = COALESCE(?, charger_available),
              declared_condition_grade = COALESCE(?, declared_condition_grade),
              review_status = CASE WHEN ? = 1 THEN 'PENDING_REVIEW' ELSE review_status END,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          input.serialNumber?.trim() ?? null,
          input.networkCompatibility?.trim() ?? null,
          input.purchaseDate?.trim() ?? null,
          input.originalPurchasePricePaise ?? null,
          invoiceFileId ?? null,
          input.expectedPricePaise ?? null,
          input.boxAvailable === undefined ? null : input.boxAvailable ? 1 : 0,
          input.billAvailable === undefined ? null : input.billAvailable ? 1 : 0,
          input.chargerAvailable === undefined ? null : input.chargerAvailable ? 1 : 0,
          input.declaredConditionGrade ?? null,
          wasAdditionalInfo ? 1 : 0,
          userId,
          dev.id
        );

      if (input.condition) {
        const legacyScreen = mapDisplayToLegacyScreen(input.condition.displayCondition, input.condition.screenCondition);
        const legacyBody = mapBodyGradeToLegacyBody(input.condition.bodyGrade, input.condition.bodyCondition);
        const legacyIssues = deriveLegacyFunctionalIssues(input.condition);

        this.db
          .prepare(`
            UPDATE device_conditions
            SET screen_condition = ?,
                body_condition = ?,
                battery_health_pct = COALESCE(?, battery_health_pct),
                power_on = ?,
                icloud_frp_clear = ?,
                functional_issues_json = ?,
                display_condition = COALESCE(?, display_condition),
                touch_condition = COALESCE(?, touch_condition),
                battery_condition = COALESCE(?, battery_condition),
                body_grade = COALESCE(?, body_grade),
                back_glass_condition = COALESCE(?, back_glass_condition),
                component_checks_json = COALESCE(?, component_checks_json),
                water_damage = COALESCE(?, water_damage),
                repair_history = COALESCE(?, repair_history),
                additional_remarks = COALESCE(?, additional_remarks),
                updated_at = datetime('now')
            WHERE device_id = ?
          `)
          .run(
            legacyScreen,
            legacyBody,
            input.condition.batteryHealthPct ?? null,
            input.condition.powerOn ? 1 : 0,
            input.condition.icloudFrpClear ? 1 : 0,
            JSON.stringify(legacyIssues),
            input.condition.displayCondition ?? null,
            input.condition.touchCondition ?? null,
            input.condition.batteryCondition ?? null,
            input.condition.bodyGrade ?? null,
            input.condition.backGlassCondition ?? null,
            input.condition.componentChecks ? JSON.stringify(input.condition.componentChecks) : null,
            input.condition.waterDamage === undefined ? null : input.condition.waterDamage ? 1 : 0,
            input.condition.repairHistory?.trim() ?? null,
            input.condition.additionalRemarks?.trim() ?? null,
            dev.id
          );
      }

      if (wasAdditionalInfo) {
        const admins = this.db
          .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
          .all() as Array<{ id: number }>;
        for (const adm of admins) {
          this.db
            .prepare(`
              INSERT INTO notifications (public_id, user_id, channel, category, title, body, reference_type, reference_id)
              VALUES (?, ?, 'IN_APP', 'DEVICE_REVIEW', ?, ?, 'devices', ?)
            `)
            .run(
              generatePublicId('ntf'),
              adm.id,
              'Seller Updated Device Information',
              `Seller provided additional details for device ${devicePublicId}. Ready for re-review.`,
              devicePublicId
            );
        }
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'DEVICE_UPDATED',
        entityType: 'devices',
        entityId: devicePublicId,
        after: { resubmittedAfterInfoRequest: wasAdditionalInfo },
      });
    })();

    return this.getSellerDeviceDetail(sellerId, devicePublicId);
  }

  attachDeviceImage(
    userId: number,
    sellerId: number,
    devicePublicId: string,
    imageType: DeviceImageCategory,
    filePublicId: string,
    options?: { notes?: string; ocrExtractedText?: string }
  ) {
    const device = this.db
      .prepare('SELECT id, seller_id, status, review_status FROM devices WHERE public_id = ? AND deleted_at IS NULL')
      .get(devicePublicId) as { id: number; seller_id: number; status: string; review_status: string } | undefined;

    if (!device || device.seller_id !== sellerId) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for this seller');
    }

    const file = this.db
      .prepare('SELECT id, owner_user_id FROM stored_files WHERE public_id = ? AND deleted_at IS NULL')
      .get(filePublicId) as { id: number; owner_user_id: number } | undefined;

    if (!file || file.owner_user_id !== userId) {
      throw new ApiError(404, 'FILE_NOT_FOUND', 'Uploaded file not found');
    }

    const imagePublicId = generatePublicId('img');
    this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO device_images (public_id, device_id, image_type, storage_file_id, ocr_extracted_text, notes, uploaded_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          imagePublicId,
          device.id,
          imageType,
          file.id,
          options?.ocrExtractedText ?? null,
          options?.notes ?? null,
          userId
        );

      if (device.review_status === 'ADDITIONAL_INFO_REQUESTED') {
        this.db
          .prepare("UPDATE devices SET review_status = 'PENDING_REVIEW', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(userId, device.id);
      }
    })();

    return {
      publicId: imagePublicId,
      devicePublicId,
      imageType,
      filePublicId,
      signedUrl: this.storage.createSignedDownloadUrl(filePublicId, 600).url,
    };
  }

  removeDeviceImage(userId: number, sellerId: number, devicePublicId: string, imagePublicId: string) {
    const row = this.db
      .prepare(`
        SELECT dimg.id, d.status, d.review_status
        FROM device_images dimg
        JOIN devices d ON d.id = dimg.device_id
        WHERE dimg.public_id = ? AND d.public_id = ? AND d.seller_id = ? AND dimg.deleted_at IS NULL AND d.deleted_at IS NULL
      `)
      .get(imagePublicId, devicePublicId, sellerId) as
      | { id: number; status: string; review_status: string }
      | undefined;

    if (!row) {
      throw new ApiError(404, 'DEVICE_IMAGE_NOT_FOUND', 'Device image not found for seller');
    }
    if (row.status !== 'DRAFT' && row.review_status !== 'ADDITIONAL_INFO_REQUESTED') {
      throw new ApiError(409, 'IMAGE_LOCKED', 'Cannot remove photographs once device submission is under review');
    }

    this.db.prepare("UPDATE device_images SET deleted_at = datetime('now') WHERE id = ?").run(row.id);
    this.audit.record({
      actorUserId: userId,
      actorType: 'SELLER',
      action: 'DEVICE_IMAGE_REMOVED',
      entityType: 'device_images',
      entityId: imagePublicId,
    });
    return { removed: true, imagePublicId };
  }

  async verifyImeiExternal(
    adminUserId: number,
    devicePublicId: string,
    checkType: 'BLACKLIST' | 'STOLEN' | 'WARRANTY' | 'CARRIER_LOCK'
  ) {
    const device = this.db
      .prepare(`
        SELECT d.id, di.imei_1
        FROM devices d
        JOIN device_imeis di ON di.device_id = d.id
        WHERE d.public_id = ? AND d.deleted_at IS NULL
      `)
      .get(devicePublicId) as { id: number; imei_1: string } | undefined;

    if (!device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    }

    const gatewayUrl = this.config.imeiCheckApiUrl || this.config.imeiVerifyApiUrl || '';
    const gatewayApiKey = this.config.imeiCheckApiKey || this.config.imeiVerifyApiKey || '';

    if (!gatewayUrl || !gatewayApiKey) {
      throw new ApiError(
        503,
        'IMEI_GATEWAY_NOT_CONFIGURED',
        'External IMEI verification gateway (IMEI_CHECK_API_URL, IMEI_CHECK_API_KEY) is not configured.'
      );
    }

    assertSafeExternalHttpUrl(gatewayUrl, 'External IMEI verification gateway URL');

    const providerName = this.config.imeiCheckProviderName || 'AUTHORIZED_IMEI_REGISTRY';
    const requestReference = generatePublicId('req');
    const recPublicId = generatePublicId('imv');

    const recordErrorAttempt = (errorMessage: string) => {
      this.db
        .prepare(`
          INSERT INTO device_verification_records (
            public_id, device_id, imei_number, imei_slot, verification_source, provider_name,
            check_type, verification_reference, request_reference, result_status,
            error_response, manual_review_outcome, is_reliable_evidence, notes, verified_at, created_by
          ) VALUES (?, ?, ?, 1, 'EXTERNAL_IMEI_API', ?, ?, ?, ?, 'ERROR', ?, 'REQUIRES_OFFICIAL_CHECK', 0, ?, datetime('now'), ?)
        `)
        .run(
          recPublicId,
          device.id,
          device.imei_1,
          providerName,
          checkType,
          requestReference,
          requestReference,
          errorMessage,
          'External verification request failed; device CANNOT be treated as clean without reliable verification evidence.',
          adminUserId
        );
      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'EXTERNAL_IMEI_VERIFICATION_ERROR',
        entityType: 'device_verification_records',
        entityId: recPublicId,
        after: { devicePublicId, providerName, requestReference, checkType, errorMessage },
      });
    };

    let response: globalThis.Response;
    try {
      response = await fetch(gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gatewayApiKey}`,
          'X-Request-Reference': requestReference,
        },
        body: JSON.stringify({ imei: device.imei_1, checkType, requestReference }),
      });
    } catch (err) {
      const msg = `External IMEI verification gateway unreachable: ${err instanceof Error ? err.message : 'network error'}`;
      recordErrorAttempt(msg);
      throw new ApiError(502, 'IMEI_GATEWAY_ERROR', msg);
    }

    if (!response.ok) {
      let errText = `HTTP ${response.status}`;
      try {
        const bodyText = await response.text();
        if (bodyText) errText = `${errText}: ${bodyText.slice(0, 300)}`;
      } catch {
        // ignore body read error
      }
      recordErrorAttempt(errText);
      return {
        publicId: recPublicId,
        imei: device.imei_1,
        checkType,
        providerName,
        requestReference,
        verificationReference: requestReference,
        status: 'ERROR' as const,
        resultStatus: 'ERROR' as const,
        errorResponse: errText,
        isReliableEvidence: false,
        manualReviewOutcome: 'REQUIRES_OFFICIAL_CHECK' as const,
      };
    }

    let payload: {
      reference?: string;
      requestReference?: string;
      requestId?: string;
      provider?: string;
      status?: 'CLEAN' | 'FLAGGED' | 'UNAVAILABLE' | 'INCONCLUSIVE' | 'ERROR';
      evidence?: string;
      notes?: string;
    };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      const errText = 'Malformed JSON response from external IMEI provider';
      recordErrorAttempt(errText);
      return {
        publicId: recPublicId,
        imei: device.imei_1,
        checkType,
        providerName,
        requestReference,
        verificationReference: requestReference,
        status: 'ERROR' as const,
        resultStatus: 'ERROR' as const,
        errorResponse: errText,
        isReliableEvidence: false,
        manualReviewOutcome: 'REQUIRES_OFFICIAL_CHECK' as const,
      };
    }

    const resultStatus = payload.status || 'INCONCLUSIVE';
    const resolvedProvider = payload.provider || providerName;
    const verificationRef = payload.reference || recPublicId;
    const resolvedReqRef = payload.requestReference || payload.requestId || requestReference;
    const hasEvidence =
      (resultStatus === 'CLEAN' || resultStatus === 'FLAGGED') && Boolean(payload.reference || payload.evidence);
    const isReliableEvidence = hasEvidence ? 1 : 0;
    const manualOutcome =
      resultStatus === 'CLEAN' && isReliableEvidence === 1
        ? 'CONFIRMED_CLEAN_WITH_EVIDENCE'
        : resultStatus === 'FLAGGED'
        ? 'FLAGGED_SUSPICIOUS'
        : 'REQUIRES_OFFICIAL_CHECK';

    this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO device_verification_records (
            public_id, device_id, imei_number, imei_slot, verification_source, provider_name,
            check_type, verification_reference, request_reference, result_status,
            raw_summary_json, error_response, manual_review_outcome, evidence_notes,
            is_reliable_evidence, notes, verified_at, created_by
          ) VALUES (?, ?, ?, 1, 'EXTERNAL_IMEI_API', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, datetime('now'), ?)
        `)
        .run(
          recPublicId,
          device.id,
          device.imei_1,
          resolvedProvider,
          checkType,
          verificationRef,
          resolvedReqRef,
          resultStatus,
          JSON.stringify(payload),
          manualOutcome,
          payload.evidence || payload.notes || `Provider ref ${verificationRef}`,
          isReliableEvidence,
          payload.notes || null,
          adminUserId
        );

      if (resultStatus === 'FLAGGED') {
        this.db
          .prepare(`
            UPDATE devices
            SET is_suspicious = 1,
                suspicious_reason = COALESCE(suspicious_reason, ?),
                review_status = 'FLAGGED_SUSPICIOUS',
                updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(`External ${checkType} check flagged by ${resolvedProvider} (ref ${verificationRef})`, adminUserId, device.id);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'EXTERNAL_IMEI_VERIFICATION_RECORDED',
        entityType: 'device_verification_records',
        entityId: recPublicId,
        after: {
          devicePublicId,
          providerName: resolvedProvider,
          requestReference: resolvedReqRef,
          verificationReference: verificationRef,
          checkType,
          resultStatus,
          isReliableEvidence: isReliableEvidence === 1,
        },
      });
    })();

    return {
      publicId: recPublicId,
      imei: device.imei_1,
      checkType,
      providerName: resolvedProvider,
      requestReference: resolvedReqRef,
      verificationReference: verificationRef,
      status: resultStatus,
      resultStatus,
      errorResponse: null,
      isReliableEvidence: isReliableEvidence === 1,
      manualReviewOutcome: manualOutcome,
    };
  }

  recordManualVerificationOutcome(
    adminUserId: number,
    devicePublicId: string,
    verificationPublicId: string,
    input: {
      outcome:
        | 'PENDING_REVIEW'
        | 'CONFIRMED_CLEAN_WITH_EVIDENCE'
        | 'FLAGGED_SUSPICIOUS'
        | 'BLACKLIST_CONFIRMED'
        | 'REQUIRES_OFFICIAL_CHECK';
      evidenceNotes?: string;
    }
  ) {
    const rec = this.db
      .prepare(`
        SELECT dvr.id, dvr.device_id, dvr.check_type, dvr.verification_source, dvr.result_status, dvr.verification_reference
        FROM device_verification_records dvr
        JOIN devices d ON d.id = dvr.device_id
        WHERE dvr.public_id = ? AND d.public_id = ? AND d.deleted_at IS NULL
      `)
      .get(verificationPublicId, devicePublicId) as
      | {
          id: number;
          device_id: number;
          check_type: string;
          verification_source: string;
          result_status: string;
          verification_reference: string;
        }
      | undefined;

    if (!rec) {
      throw new ApiError(404, 'VERIFICATION_RECORD_NOT_FOUND', 'Verification record not found for this device');
    }

    const cleanEvidence = input.evidenceNotes?.trim() || '';
    if (input.outcome === 'CONFIRMED_CLEAN_WITH_EVIDENCE') {
      if (rec.check_type === 'OCR_EXTRACTION') {
        throw new ApiError(
          400,
          'OCR_CANNOT_CONFIRM_CLEAN',
          'OCR extraction is NEVER official verification evidence and cannot mark a device clean.'
        );
      }
      if (rec.check_type === 'FORMAT_LUHN') {
        throw new ApiError(
          400,
          'RELIABLE_EVIDENCE_REQUIRED',
          'Luhn format validation is NEVER reliable verification evidence and cannot mark a device clean.'
        );
      }
      if (['ERROR', 'UNAVAILABLE', 'FLAGGED', 'MISMATCHED'].includes(rec.result_status)) {
        throw new ApiError(
          400,
          'RELIABLE_EVIDENCE_REQUIRED',
          `Cannot mark verification outcome clean when provider check status is ${rec.result_status}`
        );
      }
      if (cleanEvidence.length < 10) {
        throw new ApiError(
          400,
          'RELIABLE_EVIDENCE_REQUIRED',
          'Provide specific official verification evidence details (at least 10 characters) before confirming a device clean.'
        );
      }
    }

    const isReliable = input.outcome === 'CONFIRMED_CLEAN_WITH_EVIDENCE' ? 1 : 0;

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE device_verification_records
          SET manual_review_outcome = ?,
              evidence_notes = COALESCE(?, evidence_notes),
              is_reliable_evidence = CASE WHEN ? = 1 THEN 1 ELSE is_reliable_evidence END,
              manual_reviewed_by = ?,
              manual_reviewed_at = datetime('now')
          WHERE id = ?
        `)
        .run(input.outcome, cleanEvidence || null, isReliable, adminUserId, rec.id);

      if (input.outcome === 'FLAGGED_SUSPICIOUS' || input.outcome === 'BLACKLIST_CONFIRMED') {
        this.db
          .prepare(`
            UPDATE devices
            SET is_suspicious = 1,
                suspicious_reason = COALESCE(?, suspicious_reason),
                review_status = 'FLAGGED_SUSPICIOUS',
                updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(cleanEvidence || `Manual review marked ${input.outcome}`, adminUserId, rec.device_id);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'VERIFICATION_MANUAL_OUTCOME_RECORDED',
        entityType: 'device_verification_records',
        entityId: verificationPublicId,
        after: { devicePublicId, outcome: input.outcome, isReliableEvidence: isReliable === 1, evidenceNotes: cleanEvidence },
      });
    })();

    return {
      verificationPublicId,
      devicePublicId,
      manualReviewOutcome: input.outcome,
      isReliableEvidence: isReliable === 1,
      evidenceNotes: cleanEvidence || null,
    };
  }

  listSellerDevices(sellerId: number, pagination: { limit: number; offset: number }) {
    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM devices WHERE seller_id = ? AND deleted_at IS NULL')
      .get(sellerId) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT d.public_id AS publicId, b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               di.imei_1 AS imei1, di.imei_2 AS imei2,
               d.serial_number AS serialNumber, d.network_compatibility AS networkCompatibility,
               d.expected_price_paise AS expectedPricePaise,
               d.declared_condition_grade AS declaredConditionGrade,
               d.status, d.review_status AS reviewStatus, d.review_remarks AS reviewRemarks,
               d.is_suspicious AS isSuspicious, d.created_at AS createdAt
        FROM devices d
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE d.seller_id = ? AND d.deleted_at IS NULL
        ORDER BY d.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(sellerId, pagination.limit, pagination.offset);

    return { items, total: countRow.cnt };
  }
}
