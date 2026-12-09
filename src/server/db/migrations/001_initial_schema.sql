-- Migration 001: Complete Normalized Relational Schema for Used Mobile Procurement Platform

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 1. USER, AUTHENTICATION & SELLER MANAGEMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  mobile_number TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  user_type TEXT NOT NULL CHECK (user_type IN ('SELLER', 'ADMIN')),
  account_status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION'
    CHECK (account_status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'LOCKED', 'DEACTIVATED')),
  mobile_verified_at TEXT,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_mobile ON users(mobile_number);
CREATE INDEX IF NOT EXISTS idx_users_type_status ON users(user_type, account_status);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  mobile_number TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'DOCUMENT_ESIGN', 'BANK_UPDATE')),
  otp_hash TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  provider_message_id TEXT,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  resend_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  consumed_at TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_mobile_purpose ON otp_verifications(mobile_number, purpose, created_at);

CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_family_id TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT,
  device_name TEXT,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  revoke_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_sessions_family ON user_sessions(token_family_id);

CREATE TABLE IF NOT EXISTS stored_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN (
    'KYC', 'IMEI_PHOTO', 'DEVICE_PHOTO', 'INVOICE',
    'AGREEMENT', 'GENERATED_PDF', 'PAYMENT_EVIDENCE', 'SUPPORT_ATTACHMENT'
  )),
  original_filename TEXT NOT NULL,
  detected_mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  sha256_hash TEXT NOT NULL,
  relative_storage_path TEXT NOT NULL UNIQUE,
  is_private INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_stored_files_owner ON stored_files(owner_user_id, category);

CREATE TABLE IF NOT EXISTS seller_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  seller_category TEXT NOT NULL CHECK (seller_category IN ('INDIVIDUAL', 'SHOP', 'BULK')),
  requested_category TEXT CHECK (requested_category IN ('INDIVIDUAL', 'SHOP', 'BULK')),
  category_change_status TEXT NOT NULL DEFAULT 'NONE'
    CHECK (category_change_status IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED')),
  category_change_reason TEXT,
  full_name TEXT NOT NULL,
  display_name TEXT,
  alternate_phone TEXT,
  pan_masked TEXT,
  onboarding_status TEXT NOT NULL DEFAULT 'INCOMPLETE'
    CHECK (onboarding_status IN ('INCOMPLETE', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  kyc_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
    CHECK (kyc_status IN ('NOT_SUBMITTED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED')),
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_seller_profiles_category ON seller_profiles(seller_category, onboarding_status);

CREATE TABLE IF NOT EXISTS seller_businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL UNIQUE REFERENCES seller_profiles(id),
  business_name TEXT NOT NULL,
  legal_entity_name TEXT,
  business_type TEXT NOT NULL CHECK (business_type IN ('PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PVT_LTD', 'UNREGISTERED_SHOP')),
  gstin TEXT,
  shop_license_number TEXT,
  trade_registration_no TEXT,
  established_year INTEGER,
  monthly_volume_estimate INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS seller_addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  address_type TEXT NOT NULL CHECK (address_type IN ('RESIDENTIAL', 'SHOP', 'WAREHOUSE', 'PICKUP')),
  line1 TEXT NOT NULL,
  line2 TEXT,
  landmark TEXT,
  city TEXT NOT NULL,
  district TEXT,
  state TEXT NOT NULL,
  pincode TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_seller_addresses_seller ON seller_addresses(seller_id, pincode);

CREATE TABLE IF NOT EXISTS seller_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  consent_type TEXT NOT NULL CHECK (consent_type IN (
    'TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'KYC_VERIFICATION_CONSENT',
    'DEVICE_OWNERSHIP_CONSENT', 'PAYOUT_TERMS'
  )),
  consent_version TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 1 CHECK (accepted IN (0, 1)),
  accepted_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_address TEXT,
  user_agent TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_seller_consents_seller ON seller_consents(seller_id, consent_type);

CREATE TABLE IF NOT EXISTS seller_kyc (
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
    CHECK (status IN ('PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED')),
  provider_response_summary_json TEXT,
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  rejection_reason TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_seller_kyc_seller_status ON seller_kyc(seller_id, status);

CREATE TABLE IF NOT EXISTS seller_bank_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  account_holder_name TEXT NOT NULL,
  account_number_masked TEXT NOT NULL,
  account_number_encrypted TEXT NOT NULL,
  ifsc_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  branch_name TEXT,
  account_type TEXT NOT NULL DEFAULT 'SAVINGS' CHECK (account_type IN ('SAVINGS', 'CURRENT')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'FAILED')),
  penny_drop_reference TEXT,
  verified_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_seller_banks_seller ON seller_bank_accounts(seller_id, is_primary);

CREATE TABLE IF NOT EXISTS seller_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  document_type TEXT NOT NULL CHECK (document_type IN (
    'PAN_CARD', 'GST_CERTIFICATE', 'SHOP_LICENSE', 'CANCELLED_CHEQUE', 'ADDRESS_PROOF', 'AUTHORIZED_KYC_EXTRACT'
  )),
  storage_file_id INTEGER NOT NULL REFERENCES stored_files(id),
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  remarks TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- ============================================================================
-- 2. DEVICE CATALOG, DEVICES, IMEI & INSPECTIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS device_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  model_name TEXT NOT NULL,
  model_code TEXT,
  release_year INTEGER,
  is_5g INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(brand_id, model_name)
);

CREATE INDEX IF NOT EXISTS idx_models_brand ON device_models(brand_id, is_active);

CREATE TABLE IF NOT EXISTS device_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  model_id INTEGER NOT NULL REFERENCES device_models(id),
  ram_gb INTEGER NOT NULL,
  storage_gb INTEGER NOT NULL,
  color TEXT,
  base_procurement_price_paise INTEGER NOT NULL CHECK (base_procurement_price_paise >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(model_id, ram_gb, storage_gb, color)
);

CREATE INDEX IF NOT EXISTS idx_variants_model ON device_variants(model_id, is_active);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  model_id INTEGER NOT NULL REFERENCES device_models(id),
  variant_id INTEGER NOT NULL REFERENCES device_variants(id),
  declared_condition_grade TEXT NOT NULL CHECK (declared_condition_grade IN ('A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED')),
  ownership_declaration INTEGER NOT NULL DEFAULT 1 CHECK (ownership_declaration IN (0, 1)),
  box_available INTEGER NOT NULL DEFAULT 0,
  bill_available INTEGER NOT NULL DEFAULT 0,
  charger_available INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'UNDER_INSPECTION', 'APPROVED', 'PURCHASED', 'REJECTED', 'RETURNED')),
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_devices_seller_status ON devices(seller_id, status);

CREATE TABLE IF NOT EXISTS device_imeis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL UNIQUE REFERENCES devices(id),
  imei_1 TEXT NOT NULL,
  imei_2 TEXT,
  imei_slot_count INTEGER NOT NULL DEFAULT 1 CHECK (imei_slot_count IN (1, 2)),
  is_active_lock INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Enforce duplicate IMEI prevention across active non-released devices
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_imei1
  ON device_imeis(imei_1) WHERE is_active_lock = 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_imei2
  ON device_imeis(imei_2) WHERE imei_2 IS NOT NULL AND is_active_lock = 1;

CREATE TABLE IF NOT EXISTS device_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  image_type TEXT NOT NULL CHECK (image_type IN ('FRONT', 'BACK', 'IMEI_STICKER', 'BOX', 'BILL', 'DEFECT', 'OTHER')),
  storage_file_id INTEGER NOT NULL REFERENCES stored_files(id),
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_device_images_device ON device_images(device_id);

CREATE TABLE IF NOT EXISTS device_conditions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL UNIQUE REFERENCES devices(id),
  screen_condition TEXT NOT NULL CHECK (screen_condition IN ('FLAWLESS', 'MINOR_SCRATCHES', 'CRACKED', 'DEAD_DISPLAY')),
  body_condition TEXT NOT NULL CHECK (body_condition IN ('FLAWLESS', 'MINOR_DENTS', 'HEAVY_WEAR', 'BENT_BROKEN')),
  battery_health_pct INTEGER CHECK (battery_health_pct BETWEEN 0 AND 100),
  power_on INTEGER NOT NULL DEFAULT 1,
  icloud_frp_clear INTEGER NOT NULL DEFAULT 1,
  functional_issues_json TEXT NOT NULL DEFAULT '[]',
  declared_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS device_verification_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  imei_number TEXT NOT NULL,
  verification_source TEXT NOT NULL,
  check_type TEXT NOT NULL CHECK (check_type IN ('BLACKLIST', 'STOLEN', 'WARRANTY', 'CARRIER_LOCK')),
  verification_reference TEXT NOT NULL,
  result_status TEXT NOT NULL CHECK (result_status IN ('PENDING', 'CLEAN', 'FLAGGED', 'UNAVAILABLE')),
  raw_summary_json TEXT,
  verified_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_device_verif_imei ON device_verification_records(imei_number, check_type);

-- ============================================================================
-- 3. LOGISTICS & CHECKPOINTS (defined before orders for FK references)
-- ============================================================================

CREATE TABLE IF NOT EXISTS checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address_line1 TEXT NOT NULL,
  address_line2 TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pincode TEXT NOT NULL,
  phone TEXT NOT NULL,
  capacity_per_day INTEGER NOT NULL DEFAULT 100,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS courier_partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  api_provider TEXT,
  tracking_url_template TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 4. SELL ORDERS, ITEMS, OFFERS & PROCUREMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS sell_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  order_number TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  order_type TEXT NOT NULL CHECK (order_type IN ('SINGLE', 'MULTI_DEVICE', 'BULK')),
  fulfillment_mode TEXT NOT NULL CHECK (fulfillment_mode IN ('CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELF_SHIP')),
  pickup_address_id INTEGER REFERENCES seller_addresses(id),
  assigned_checkpoint_id INTEGER REFERENCES checkpoints(id),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN (
    'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'OFFER_SENT', 'PARTIALLY_ACCEPTED',
    'ACCEPTED', 'DISPATCHED', 'RECEIVED_AT_CHECKPOINT', 'INSPECTION_IN_PROGRESS',
    'FINAL_OFFER_PENDING', 'APPROVED_FOR_PURCHASE', 'COMPLETED', 'CANCELLED', 'REJECTED'
  )),
  total_declared_devices INTEGER NOT NULL CHECK (total_declared_devices > 0),
  expected_total_paise INTEGER NOT NULL DEFAULT 0,
  final_approved_total_paise INTEGER NOT NULL DEFAULT 0,
  seller_notes TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sell_orders_seller_status ON sell_orders(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_sell_orders_checkpoint ON sell_orders(assigned_checkpoint_id, status);

CREATE TABLE IF NOT EXISTS sell_order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  device_id INTEGER NOT NULL REFERENCES devices(id),
  item_status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (item_status IN (
    'SUBMITTED', 'OFFER_SENT', 'SELLER_ACCEPTED', 'SELLER_REJECTED',
    'IN_TRANSIT', 'RECEIVED', 'INSPECTION_PASSED', 'INSPECTION_FAILED',
    'REVISED_OFFER_SENT', 'APPROVED_FOR_PURCHASE', 'PURCHASED', 'RETURNED', 'CANCELLED'
  )),
  initial_quote_paise INTEGER NOT NULL DEFAULT 0,
  current_offer_paise INTEGER NOT NULL DEFAULT 0,
  approved_price_paise INTEGER NOT NULL DEFAULT 0,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(sell_order_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON sell_order_items(sell_order_id, item_status);

CREATE TABLE IF NOT EXISTS price_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  offer_round INTEGER NOT NULL DEFAULT 1,
  offer_stage TEXT NOT NULL CHECK (offer_stage IN ('INITIAL', 'POST_INSPECTION', 'REVISED')),
  offered_amount_paise INTEGER NOT NULL CHECK (offered_amount_paise >= 0),
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED')),
  offered_by INTEGER NOT NULL REFERENCES users(id),
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_price_offers_item ON price_offers(sell_order_item_id, status);

CREATE TABLE IF NOT EXISTS offer_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  price_offer_id INTEGER NOT NULL REFERENCES price_offers(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  action TEXT NOT NULL CHECK (action IN ('CREATED', 'REVISED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED')),
  previous_amount_paise INTEGER,
  new_amount_paise INTEGER NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by INTEGER NOT NULL REFERENCES users(id),
  change_reason TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history(sell_order_id, created_at);

CREATE TABLE IF NOT EXISTS seller_order_acceptances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  price_offer_id INTEGER NOT NULL REFERENCES price_offers(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  decision TEXT NOT NULL CHECK (decision IN ('ACCEPTED', 'REJECTED')),
  acceptance_scope TEXT NOT NULL CHECK (acceptance_scope IN ('FULL_ORDER', 'PARTIAL_ITEMS')),
  decided_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_address TEXT,
  user_agent TEXT,
  consent_reference TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS device_inspections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  device_id INTEGER NOT NULL REFERENCES devices(id),
  inspector_id INTEGER NOT NULL REFERENCES users(id),
  checkpoint_id INTEGER REFERENCES checkpoints(id),
  inspection_stage TEXT NOT NULL CHECK (inspection_stage IN ('INITIAL', 'CHECKPOINT_PHYSICAL', 'FINAL_QC')),
  physical_grade TEXT NOT NULL CHECK (physical_grade IN ('A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED', 'FAILED')),
  functional_checklist_json TEXT NOT NULL,
  imei_matched INTEGER NOT NULL CHECK (imei_matched IN (0, 1)),
  lock_check_passed INTEGER NOT NULL CHECK (lock_check_passed IN (0, 1)),
  recommended_price_paise INTEGER NOT NULL CHECK (recommended_price_paise >= 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'IN_PROGRESS', 'PASSED', 'FAILED', 'REVISED_OFFER_NEEDED')),
  notes TEXT,
  inspected_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inspections_item ON device_inspections(sell_order_item_id, status);

CREATE TABLE IF NOT EXISTS purchase_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  purchase_number TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL UNIQUE REFERENCES sell_orders(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  approved_by INTEGER NOT NULL REFERENCES users(id),
  total_items INTEGER NOT NULL CHECK (total_items > 0),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'APPROVED'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYMENT_INITIATED', 'PAID', 'CANCELLED')),
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  purchase_record_id INTEGER NOT NULL REFERENCES purchase_records(id),
  sell_order_item_id INTEGER NOT NULL UNIQUE REFERENCES sell_order_items(id),
  device_id INTEGER NOT NULL UNIQUE REFERENCES devices(id),
  final_price_paise INTEGER NOT NULL CHECK (final_price_paise >= 0),
  tax_amount_paise INTEGER NOT NULL DEFAULT 0,
  net_payable_paise INTEGER NOT NULL CHECK (net_payable_paise >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 5. ADMINISTRATION, RBAC & AUDIT LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  employee_code TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL,
  designation TEXT NOT NULL,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS admin_user_roles (
  admin_user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (admin_user_id, role_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  actor_user_id INTEGER REFERENCES users(id),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('SELLER', 'ADMIN', 'SYSTEM')),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  ip_address TEXT,
  user_agent TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, created_at);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value_json TEXT NOT NULL,
  description TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 6. LOGISTICS: CHECKPOINT STAFF, SERVICEABILITY, SHIPMENTS & RECEIVING
-- ============================================================================

CREATE TABLE IF NOT EXISTS checkpoint_staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id),
  admin_user_id INTEGER NOT NULL REFERENCES admin_users(id),
  role_at_checkpoint TEXT NOT NULL CHECK (role_at_checkpoint IN ('MANAGER', 'RECEIVER', 'INSPECTOR', 'DISPATCHER')),
  is_active INTEGER NOT NULL DEFAULT 1,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(checkpoint_id, admin_user_id)
);

CREATE TABLE IF NOT EXISTS checkpoint_serviceability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id),
  pincode TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pickup_supported INTEGER NOT NULL DEFAULT 1,
  drop_supported INTEGER NOT NULL DEFAULT 1,
  sla_days INTEGER NOT NULL DEFAULT 2,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(checkpoint_id, pincode)
);

CREATE INDEX IF NOT EXISTS idx_serviceability_pincode ON checkpoint_serviceability(pincode, is_active);

CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  shipment_number TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  checkpoint_id INTEGER REFERENCES checkpoints(id),
  courier_partner_id INTEGER REFERENCES courier_partners(id),
  shipment_mode TEXT NOT NULL CHECK (shipment_mode IN ('CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELLER_SELF_SHIP')),
  awb_number TEXT,
  tracking_url TEXT,
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PICKUP_SCHEDULED', 'IN_TRANSIT', 'ARRIVED_AT_CHECKPOINT',
    'DELIVERED', 'RETURN_INITIATED', 'RETURNED', 'CANCELLED'
  )),
  dispatched_at TEXT,
  delivered_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(sell_order_id, status);

CREATE TABLE IF NOT EXISTS shipment_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  device_id INTEGER NOT NULL REFERENCES devices(id),
  condition_on_dispatch TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(shipment_id, sell_order_item_id)
);

CREATE TABLE IF NOT EXISTS shipment_tracking_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  event_code TEXT NOT NULL,
  event_description TEXT NOT NULL,
  location TEXT,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS device_receiving_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  sell_order_item_id INTEGER NOT NULL UNIQUE REFERENCES sell_order_items(id),
  device_id INTEGER NOT NULL REFERENCES devices(id),
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id),
  received_by INTEGER NOT NULL REFERENCES users(id),
  package_seal_intact INTEGER NOT NULL DEFAULT 1,
  physical_match INTEGER NOT NULL DEFAULT 1,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 7. DOCUMENTS & SIGNATURES
-- ============================================================================

CREATE TABLE IF NOT EXISTS document_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  template_code TEXT NOT NULL,
  title TEXT NOT NULL,
  document_category TEXT NOT NULL CHECK (document_category IN (
    'SELLER_AGREEMENT', 'DEVICE_OWNERSHIP_DECLARATION', 'PURCHASE_RECEIPT', 'INVOICE', 'KYC_CONSENT'
  )),
  version INTEGER NOT NULL DEFAULT 1,
  body_template TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(template_code, version)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  document_number TEXT NOT NULL UNIQUE,
  template_id INTEGER NOT NULL REFERENCES document_templates(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  sell_order_id INTEGER REFERENCES sell_orders(id),
  purchase_record_id INTEGER REFERENCES purchase_records(id),
  document_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'GENERATED'
    CHECK (status IN ('DRAFT', 'GENERATED', 'PENDING_SIGNATURE', 'SIGNED', 'VOID')),
  storage_file_id INTEGER REFERENCES stored_files(id),
  content_hash TEXT NOT NULL,
  generated_by INTEGER NOT NULL REFERENCES users(id),
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_documents_seller ON documents(seller_id, document_type);

CREATE TABLE IF NOT EXISTS document_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  field_value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS document_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  storage_file_id INTEGER REFERENCES stored_files(id),
  content_hash TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(document_id, version_number)
);

CREATE TABLE IF NOT EXISTS document_signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  signer_user_id INTEGER NOT NULL REFERENCES users(id),
  signer_role TEXT NOT NULL CHECK (signer_role IN ('SELLER', 'ADMIN', 'WITNESS')),
  signature_method TEXT NOT NULL CHECK (signature_method IN ('OTP_E_SIGN', 'DRAWN_SIGNATURE', 'AADHAAR_ESIGN_REF', 'ADMIN_DIGITAL_SIGN')),
  signature_reference TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  signed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS document_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  consent_text TEXT NOT NULL,
  agreed INTEGER NOT NULL DEFAULT 1 CHECK (agreed IN (0, 1)),
  agreed_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_address TEXT
);

-- ============================================================================
-- 8. ACCOUNTS & PAYMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS payment_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  payment_reference TEXT NOT NULL UNIQUE,
  purchase_record_id INTEGER NOT NULL REFERENCES purchase_records(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  bank_account_id INTEGER REFERENCES seller_bank_accounts(id),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('IMPS', 'NEFT', 'RTGS', 'UPI', 'CASH_AT_CHECKPOINT')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL DEFAULT 'INITIATED'
    CHECK (status IN ('PENDING', 'INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED')),
  evidence_file_id INTEGER REFERENCES stored_files(id),
  initiated_by INTEGER NOT NULL REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  paid_at TEXT,
  failure_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payment_records_purchase ON payment_records(purchase_record_id, status);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_record_id INTEGER NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
  purchase_item_id INTEGER NOT NULL REFERENCES purchase_items(id),
  allocated_amount_paise INTEGER NOT NULL CHECK (allocated_amount_paise >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(payment_record_id, purchase_item_id)
);

CREATE TABLE IF NOT EXISTS payment_references (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_record_id INTEGER NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
  provider_name TEXT NOT NULL,
  utr_number TEXT UNIQUE,
  gateway_txn_id TEXT UNIQUE,
  reference_payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_registers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  register_entry_number TEXT NOT NULL UNIQUE,
  purchase_record_id INTEGER NOT NULL UNIQUE REFERENCES purchase_records(id),
  payment_record_id INTEGER REFERENCES payment_records(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  entry_date TEXT NOT NULL,
  gross_amount_paise INTEGER NOT NULL CHECK (gross_amount_paise >= 0),
  deductions_paise INTEGER NOT NULL DEFAULT 0,
  net_amount_paise INTEGER NOT NULL CHECK (net_amount_paise >= 0),
  gst_amount_paise INTEGER NOT NULL DEFAULT 0,
  financial_year TEXT NOT NULL,
  recorded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 9. COMMUNICATION: NOTIFICATIONS & SUPPORT
-- ============================================================================

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  channel TEXT NOT NULL CHECK (channel IN ('IN_APP', 'SMS', 'EMAIL', 'PUSH')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  sms_enabled INTEGER NOT NULL DEFAULT 1,
  email_enabled INTEGER NOT NULL DEFAULT 1,
  push_enabled INTEGER NOT NULL DEFAULT 1,
  whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  seller_id INTEGER REFERENCES seller_profiles(id),
  sell_order_id INTEGER REFERENCES sell_orders(id),
  subject TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ORDER', 'INSPECTION', 'PAYMENT', 'KYC', 'LOGISTICS', 'ACCOUNT', 'OTHER')),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_SELLER', 'RESOLVED', 'CLOSED')),
  assigned_to INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, status);

CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_user_id INTEGER NOT NULL REFERENCES users(id),
  message_body TEXT NOT NULL,
  attachment_file_id INTEGER REFERENCES stored_files(id),
  is_internal_note INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
