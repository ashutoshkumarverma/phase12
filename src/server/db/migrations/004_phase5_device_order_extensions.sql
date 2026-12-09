-- Migration 004: Phase 5 Complete Device Submission, IMEI Management, Bulk Upload & Catalog Audit

-- 1. Extend devices with full specs, expected selling price, OCR confirmation, and admin pre-QC review state
ALTER TABLE devices ADD COLUMN serial_number TEXT;
ALTER TABLE devices ADD COLUMN network_compatibility TEXT DEFAULT '5G';
ALTER TABLE devices ADD COLUMN purchase_date TEXT;
ALTER TABLE devices ADD COLUMN original_purchase_price_paise INTEGER;
ALTER TABLE devices ADD COLUMN original_invoice_file_id INTEGER REFERENCES stored_files(id);
ALTER TABLE devices ADD COLUMN expected_price_paise INTEGER;
ALTER TABLE devices ADD COLUMN ocr_extracted_imei1 TEXT;
ALTER TABLE devices ADD COLUMN ocr_extracted_imei2 TEXT;
ALTER TABLE devices ADD COLUMN ocr_confirmed_by_seller INTEGER NOT NULL DEFAULT 0;
ALTER TABLE devices ADD COLUMN review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW'
  CHECK (review_status IN ('PENDING_REVIEW', 'INITIAL_APPROVED', 'ADDITIONAL_INFO_REQUESTED', 'FLAGGED_SUSPICIOUS', 'REJECTED'));
ALTER TABLE devices ADD COLUMN review_remarks TEXT;
ALTER TABLE devices ADD COLUMN is_suspicious INTEGER NOT NULL DEFAULT 0;
ALTER TABLE devices ADD COLUMN suspicious_reason TEXT;
ALTER TABLE devices ADD COLUMN reviewed_by INTEGER REFERENCES users(id);
ALTER TABLE devices ADD COLUMN reviewed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_devices_review_status ON devices(review_status, is_suspicious);

-- 2. Extend device_conditions with Phase 5 comprehensive hardware checklist
ALTER TABLE device_conditions ADD COLUMN display_condition TEXT;
ALTER TABLE device_conditions ADD COLUMN touch_condition TEXT;
ALTER TABLE device_conditions ADD COLUMN battery_condition TEXT;
ALTER TABLE device_conditions ADD COLUMN body_grade TEXT;
ALTER TABLE device_conditions ADD COLUMN back_glass_condition TEXT;
ALTER TABLE device_conditions ADD COLUMN component_checks_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE device_conditions ADD COLUMN water_damage INTEGER NOT NULL DEFAULT 0;
ALTER TABLE device_conditions ADD COLUMN repair_history TEXT;
ALTER TABLE device_conditions ADD COLUMN additional_remarks TEXT;

-- 3. Rebuild device_images to support all configurable Phase 5 image categories
CREATE TABLE IF NOT EXISTS device_images_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  image_type TEXT NOT NULL CHECK (image_type IN (
    'FRONT', 'BACK', 'LEFT_SIDE', 'RIGHT_SIDE', 'SCREEN_CONDITION',
    'IMEI', 'IMEI_STICKER', 'BOX_LABEL', 'BOX', 'BILL',
    'OTHER_DEFECTS', 'DEFECT', 'OTHER'
  )),
  storage_file_id INTEGER NOT NULL REFERENCES stored_files(id),
  ocr_extracted_text TEXT,
  notes TEXT,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

INSERT INTO device_images_v2 (id, public_id, device_id, image_type, storage_file_id, uploaded_by, created_at, deleted_at)
SELECT id, public_id, device_id, image_type, storage_file_id, uploaded_by, created_at, deleted_at
FROM device_images;

DROP TABLE device_images;
ALTER TABLE device_images_v2 RENAME TO device_images;
CREATE INDEX IF NOT EXISTS idx_device_images_device ON device_images(device_id, deleted_at);

-- 4. Rebuild device_verification_records to support manual visual comparison, duplicate checks, Luhn & OCR tracking
CREATE TABLE IF NOT EXISTS device_verification_records_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  imei_number TEXT NOT NULL,
  imei_slot INTEGER NOT NULL DEFAULT 1,
  verification_source TEXT NOT NULL,
  check_type TEXT NOT NULL CHECK (check_type IN (
    'BLACKLIST', 'STOLEN', 'WARRANTY', 'CARRIER_LOCK',
    'FORMAT_LUHN', 'DUPLICATE_CHECK', 'ADMIN_VISUAL_MATCH', 'OCR_EXTRACTION'
  )),
  verification_reference TEXT NOT NULL,
  result_status TEXT NOT NULL CHECK (result_status IN (
    'PENDING', 'CLEAN', 'FLAGGED', 'UNAVAILABLE', 'MATCHED', 'MISMATCHED', 'CONFIRMED'
  )),
  raw_summary_json TEXT,
  notes TEXT,
  verified_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO device_verification_records_v2 (
  id, public_id, device_id, imei_number, verification_source, check_type,
  verification_reference, result_status, raw_summary_json, verified_at, created_by, created_at
)
SELECT
  id, public_id, device_id, imei_number, verification_source, check_type,
  verification_reference, result_status, raw_summary_json, verified_at, created_by, created_at
FROM device_verification_records;

DROP TABLE device_verification_records;
ALTER TABLE device_verification_records_v2 RENAME TO device_verification_records;
CREATE INDEX IF NOT EXISTS idx_device_verif_imei ON device_verification_records(imei_number, check_type);
CREATE INDEX IF NOT EXISTS idx_device_verif_device ON device_verification_records(device_id, id);

-- 5. Duplicate IMEI alerts for admin security visibility
CREATE TABLE IF NOT EXISTS duplicate_imei_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  imei_number TEXT NOT NULL,
  attempted_seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  attempted_user_id INTEGER NOT NULL REFERENCES users(id),
  existing_device_id INTEGER REFERENCES devices(id),
  source TEXT NOT NULL CHECK (source IN ('SINGLE_SUBMISSION', 'MULTI_DEVICE', 'BULK_UPLOAD')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED')),
  notes TEXT,
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dup_imei_alerts_status ON duplicate_imei_alerts(status, created_at);

-- 6. Catalog audit history for brand, model, and variant edits
CREATE TABLE IF NOT EXISTS catalog_audit_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('BRAND', 'MODEL', 'VARIANT')),
  entity_public_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('CREATED', 'UPDATED', 'ACTIVATED', 'DEACTIVATED')),
  before_json TEXT,
  after_json TEXT NOT NULL,
  reason TEXT,
  changed_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_catalog_audit_entity ON catalog_audit_history(entity_type, entity_public_id, created_at);

-- 7. Extend sell orders & items with explicit seller expected selling price
ALTER TABLE sell_orders ADD COLUMN seller_expected_total_paise INTEGER;
ALTER TABLE sell_order_items ADD COLUMN seller_expected_price_paise INTEGER;

-- 8. Bulk spreadsheet preview & import batches
CREATE TABLE IF NOT EXISTS bulk_upload_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  original_filename TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  valid_rows INTEGER NOT NULL,
  invalid_rows INTEGER NOT NULL,
  duplicate_rows INTEGER NOT NULL,
  preview_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PREVIEWED' CHECK (status IN ('PREVIEWED', 'COMMITTED', 'PARTIAL_COMMITTED')),
  created_order_id INTEGER REFERENCES sell_orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bulk_batches_seller ON bulk_upload_batches(seller_id, created_at);
