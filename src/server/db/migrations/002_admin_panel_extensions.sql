-- Migration 002: Enterprise Admin Panel Extensions (Pricing Rules, Price History, Notes, KYC History, Saved Filters)

-- Expand seller_kyc status CHECK constraint to support ADDITIONAL_INFO_REQUESTED
CREATE TABLE IF NOT EXISTS seller_kyc_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  kyc_method TEXT NOT NULL CHECK (kyc_method IN (
    'DIGILOCKER', 'UIDAI_AUTHORIZED_GATEWAY', 'PAN_GST_VERIFICATION', 'MANUAL_DOCUMENT_REVIEW'
  )),
  verification_reference TEXT NOT NULL UNIQUE,
  aadhaar_last4_masked TEXT,
  pan_number_masked TEXT,
  gstin_verified TEXT,
  consent_id INTEGER NOT NULL REFERENCES seller_consents(id),
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (status IN ('PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'ADDITIONAL_INFO_REQUESTED', 'EXPIRED')),
  provider_response_summary_json TEXT,
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  rejection_reason TEXT,
  additional_info_message TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

INSERT INTO seller_kyc_v2 (
  id, public_id, seller_id, kyc_method, verification_reference,
  aadhaar_last4_masked, pan_number_masked, gstin_verified, consent_id,
  status, provider_response_summary_json, verified_by, verified_at,
  rejection_reason, created_by, updated_by, created_at, updated_at, deleted_at
)
SELECT
  id, public_id, seller_id, kyc_method, verification_reference,
  aadhaar_last4_masked, pan_number_masked, gstin_verified, consent_id,
  status, provider_response_summary_json, verified_by, verified_at,
  rejection_reason, created_by, updated_by, created_at, updated_at, deleted_at
FROM seller_kyc;

DROP TABLE seller_kyc;
ALTER TABLE seller_kyc_v2 RENAME TO seller_kyc;
CREATE INDEX IF NOT EXISTS idx_seller_kyc_seller_status ON seller_kyc(seller_id, status);

CREATE TABLE IF NOT EXISTS kyc_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_kyc_id INTEGER NOT NULL REFERENCES seller_kyc(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('SUBMITTED', 'VERIFIED', 'REJECTED', 'ADDITIONAL_INFO_REQUESTED', 'NOTE_ADDED')),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  remarks TEXT,
  reviewed_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_kyc_history_kyc ON kyc_review_history(seller_kyc_id, created_at);

CREATE TABLE IF NOT EXISTS internal_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('SELLER', 'ORDER', 'KYC', 'DEVICE', 'PURCHASE')),
  entity_public_id TEXT NOT NULL,
  author_user_id INTEGER NOT NULL REFERENCES users(id),
  note_body TEXT NOT NULL,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_internal_notes_entity ON internal_notes(entity_type, entity_public_id, created_at);

CREATE TABLE IF NOT EXISTS pricing_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('CONDITION_GRADE', 'REPAIR_DEDUCTION', 'BATTERY_DEDUCTION')),
  rule_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  deduction_type TEXT NOT NULL CHECK (deduction_type IN ('PERCENT', 'FLAT_PAISE')),
  deduction_value INTEGER NOT NULL CHECK (deduction_value >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  target_type TEXT NOT NULL CHECK (target_type IN ('VARIANT_BASE', 'PRICING_RULE', 'MANUAL_OVERRIDE')),
  target_public_id TEXT NOT NULL,
  target_label TEXT NOT NULL,
  previous_value INTEGER NOT NULL,
  new_value INTEGER NOT NULL,
  reason TEXT NOT NULL,
  changed_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_price_history_target ON price_history(target_type, target_public_id, created_at);

CREATE TABLE IF NOT EXISTS saved_filters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  admin_user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  filter_name TEXT NOT NULL,
  filter_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Extend sell_orders with priority & assigned staff
ALTER TABLE sell_orders ADD COLUMN priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT'));
ALTER TABLE sell_orders ADD COLUMN assigned_staff_user_id INTEGER REFERENCES users(id);

-- Extend seller_profiles with internal remarks
ALTER TABLE seller_profiles ADD COLUMN internal_remarks TEXT;

-- Extend device_inspections with detailed hardware QC metrics & suspicious flags
ALTER TABLE device_inspections ADD COLUMN battery_health_pct INTEGER;
ALTER TABLE device_inspections ADD COLUMN display_status TEXT;
ALTER TABLE device_inspections ADD COLUMN camera_status TEXT;
ALTER TABLE device_inspections ADD COLUMN network_status TEXT;
ALTER TABLE device_inspections ADD COLUMN repair_history_notes TEXT;
ALTER TABLE device_inspections ADD COLUMN is_suspicious INTEGER NOT NULL DEFAULT 0;
ALTER TABLE device_inspections ADD COLUMN suspicious_reason TEXT;
ALTER TABLE device_inspections ADD COLUMN recommended_deduction_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE device_inspections ADD COLUMN inspection_photo_file_ids_json TEXT NOT NULL DEFAULT '[]';
