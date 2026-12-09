-- Migration 009: Phase 11 Advanced Procurement Automation & Business Growth Features
-- Covers: Extended IMEI OCR (IMEI 1/2, Serial, Model), External Verification Evidence Logs,
-- 10-Factor Pricing Engine, Seller Loyalty/Referrals/Campaigns, Repeat/Bulk Order Linking,
-- Persistent Device Inventory + Movement History, Multi-Branch Management & Scoping

-- ============================================================================
-- 1. MULTI-BRANCH MANAGEMENT TABLES & LINKS
-- ============================================================================

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  branch_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  region TEXT,
  address_line1 TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pincode TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  manager_user_id INTEGER REFERENCES users(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_user_branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  branch_role TEXT NOT NULL DEFAULT 'STAFF'
    CHECK (branch_role IN ('BRANCH_MANAGER', 'STAFF', 'INSPECTOR', 'FINANCE', 'VIEWER')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(admin_user_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_user_branches_admin ON admin_user_branches(admin_user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_admin_user_branches_branch ON admin_user_branches(branch_id, is_active);

ALTER TABLE admin_users ADD COLUMN restrict_to_assigned_branches INTEGER NOT NULL DEFAULT 0;
ALTER TABLE checkpoints ADD COLUMN branch_id INTEGER REFERENCES branches(id);
ALTER TABLE sell_orders ADD COLUMN branch_id INTEGER REFERENCES branches(id);
ALTER TABLE shipments ADD COLUMN branch_id INTEGER REFERENCES branches(id);
ALTER TABLE device_receiving_records ADD COLUMN branch_id INTEGER REFERENCES branches(id);
ALTER TABLE purchase_records ADD COLUMN branch_id INTEGER REFERENCES branches(id);

INSERT OR IGNORE INTO branches (
  public_id, branch_code, name, region, address_line1, city, state, pincode, phone, email, is_active
) VALUES (
  'br_hq_blr_01',
  'BLR-HQ',
  'Bengaluru Central HQ',
  'South',
  '100 Feet Road, Indiranagar',
  'Bengaluru',
  'Karnataka',
  '560038',
  '+918040001000',
  'blr-hq@recom-ops.internal',
  1
);

UPDATE checkpoints
SET branch_id = (SELECT id FROM branches WHERE branch_code = 'BLR-HQ')
WHERE branch_id IS NULL;

-- ============================================================================
-- 2. IMEI OCR & EXTERNAL DEVICE VERIFICATION EVIDENCE
-- ============================================================================

ALTER TABLE devices ADD COLUMN ocr_extracted_serial_number TEXT;
ALTER TABLE devices ADD COLUMN ocr_extracted_model TEXT;
ALTER TABLE devices ADD COLUMN ocr_confidence TEXT;
ALTER TABLE devices ADD COLUMN ocr_provider TEXT;
ALTER TABLE devices ADD COLUMN ocr_raw_text TEXT;
ALTER TABLE devices ADD COLUMN ocr_confirmed_by_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE devices ADD COLUMN ocr_confirmed_by_admin_user_id INTEGER REFERENCES users(id);
ALTER TABLE devices ADD COLUMN ocr_confirmed_by_admin_at TEXT;

CREATE TABLE IF NOT EXISTS device_verification_records_v3 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  imei_number TEXT NOT NULL,
  imei_slot INTEGER NOT NULL DEFAULT 1,
  verification_source TEXT NOT NULL,
  provider_name TEXT,
  check_type TEXT NOT NULL CHECK (check_type IN (
    'BLACKLIST', 'STOLEN', 'WARRANTY', 'CARRIER_LOCK',
    'FORMAT_LUHN', 'DUPLICATE_CHECK', 'ADMIN_VISUAL_MATCH', 'OCR_EXTRACTION'
  )),
  verification_reference TEXT NOT NULL,
  request_reference TEXT,
  result_status TEXT NOT NULL CHECK (result_status IN (
    'PENDING', 'CLEAN', 'FLAGGED', 'UNAVAILABLE', 'ERROR', 'INCONCLUSIVE',
    'MATCHED', 'MISMATCHED', 'CONFIRMED'
  )),
  raw_summary_json TEXT,
  error_response TEXT,
  manual_review_outcome TEXT CHECK (manual_review_outcome IN (
    'PENDING_REVIEW', 'CONFIRMED_CLEAN_WITH_EVIDENCE', 'FLAGGED_SUSPICIOUS',
    'BLACKLIST_CONFIRMED', 'REQUIRES_OFFICIAL_CHECK'
  )),
  manual_reviewed_by INTEGER REFERENCES users(id),
  manual_reviewed_at TEXT,
  evidence_notes TEXT,
  is_reliable_evidence INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  verified_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO device_verification_records_v3 (
  id, public_id, device_id, imei_number, imei_slot, verification_source,
  provider_name, check_type, verification_reference, request_reference,
  result_status, raw_summary_json, is_reliable_evidence, notes, verified_at,
  created_by, created_at
)
SELECT
  id, public_id, device_id, imei_number, imei_slot, verification_source,
  verification_source, check_type, verification_reference, verification_reference,
  result_status, raw_summary_json,
  CASE WHEN result_status = 'CLEAN' AND verification_source NOT IN ('OCR_ASSISTED', 'SYNTAX_ONLY') THEN 1 ELSE 0 END,
  notes, verified_at, created_by, created_at
FROM device_verification_records;

DROP TABLE device_verification_records;
ALTER TABLE device_verification_records_v3 RENAME TO device_verification_records;
CREATE INDEX IF NOT EXISTS idx_device_verif_imei ON device_verification_records(imei_number, check_type);
CREATE INDEX IF NOT EXISTS idx_device_verif_device ON device_verification_records(device_id, id);

-- ============================================================================
-- 3. CONFIGURABLE 10-FACTOR PRICING ENGINE
-- ============================================================================

ALTER TABLE device_variants ADD COLUMN market_reference_paise INTEGER;
ALTER TABLE device_variants ADD COLUMN admin_adjustment_paise INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS pricing_rules_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  rule_type TEXT NOT NULL CHECK (rule_type IN (
    'BRAND_FACTOR',
    'MODEL_FACTOR',
    'STORAGE_FACTOR',
    'VARIANT_FACTOR',
    'CONDITION_GRADE',
    'DISPLAY_CONDITION',
    'BATTERY_DEDUCTION',
    'REPAIR_HISTORY',
    'REPAIR_DEDUCTION',
    'MARKET_REFERENCE',
    'ADMIN_ADJUSTMENT'
  )),
  rule_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  deduction_type TEXT NOT NULL CHECK (deduction_type IN ('PERCENT', 'FLAT_PAISE')),
  deduction_value INTEGER NOT NULL CHECK (deduction_value >= 0),
  adjustment_direction TEXT NOT NULL DEFAULT 'DEDUCT' CHECK (adjustment_direction IN ('DEDUCT', 'ADD')),
  brand_id INTEGER REFERENCES brands(id),
  model_id INTEGER REFERENCES device_models(id),
  variant_id INTEGER REFERENCES device_variants(id),
  storage_gb INTEGER,
  min_battery_pct INTEGER,
  max_battery_pct INTEGER,
  factor_match_value TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO pricing_rules_v2 (
  id, public_id, rule_type, rule_key, label, deduction_type, deduction_value,
  adjustment_direction, is_active, updated_by, created_at, updated_at
)
SELECT
  id, public_id, rule_type, rule_key, label, deduction_type, deduction_value,
  'DEDUCT', is_active, updated_by, created_at, updated_at
FROM pricing_rules;

DROP TABLE pricing_rules;
ALTER TABLE pricing_rules_v2 RENAME TO pricing_rules;

INSERT OR IGNORE INTO pricing_rules (
  public_id, rule_type, rule_key, label, deduction_type, deduction_value, adjustment_direction, factor_match_value, is_active
) VALUES
  ('pr_disp_minor', 'DISPLAY_CONDITION', 'DISPLAY_MINOR_SCRATCHES', 'Display minor surface scratches', 'PERCENT', 5, 'DEDUCT', 'MINOR_SCRATCHES', 1),
  ('pr_disp_replaced', 'DISPLAY_CONDITION', 'DISPLAY_REPLACED_AFTERMARKET', 'Display replaced (non-OEM)', 'FLAT_PAISE', 350000, 'DEDUCT', 'REPLACED', 1),
  ('pr_rep_water', 'REPAIR_HISTORY', 'REPAIR_WATER_DAMAGE', 'Water or liquid ingress history', 'PERCENT', 35, 'DEDUCT', 'WATER_DAMAGE', 1),
  ('pr_rep_unauth', 'REPAIR_HISTORY', 'REPAIR_THIRD_PARTY', 'Third-party motherboard or component repair', 'PERCENT', 18, 'DEDUCT', 'THIRD_PARTY_REPAIR', 1),
  ('pr_mkt_ref', 'MARKET_REFERENCE', 'MARKET_INDEX_ADJ', 'Market benchmark index adjustment', 'PERCENT', 0, 'ADD', 'GLOBAL', 1),
  ('pr_admin_adj', 'ADMIN_ADJUSTMENT', 'ADMIN_PROMO_UPLIFT', 'Administrative procurement adjustment', 'FLAT_PAISE', 0, 'ADD', 'GLOBAL', 1);

-- ============================================================================
-- 4. SELLER LOYALTY, MILESTONES, REFERRALS & PROMOTIONAL CAMPAIGNS
-- ============================================================================

CREATE TABLE IF NOT EXISTS loyalty_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  campaign_type TEXT NOT NULL CHECK (campaign_type IN ('MILESTONE', 'REPEAT_SELLER', 'REFERRAL_PROGRAM', 'PROMO_CAMPAIGN')),
  seller_category_scope TEXT NOT NULL DEFAULT 'ALL' CHECK (seller_category_scope IN ('ALL', 'INDIVIDUAL', 'SHOP', 'BULK')),
  min_completed_orders INTEGER NOT NULL DEFAULT 1,
  min_devices_sold INTEGER NOT NULL DEFAULT 0,
  min_order_value_paise INTEGER NOT NULL DEFAULT 0,
  reward_type TEXT NOT NULL CHECK (reward_type IN ('FLAT_BONUS_PAISE', 'PERCENT_BONUS', 'POINTS')),
  reward_value INTEGER NOT NULL CHECK (reward_value >= 0),
  max_reward_paise INTEGER,
  referrer_reward_paise INTEGER NOT NULL DEFAULT 0,
  referee_reward_paise INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_referral_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL UNIQUE REFERENCES seller_profiles(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  referrer_seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  referee_seller_id INTEGER NOT NULL UNIQUE REFERENCES seller_profiles(id),
  referral_code_used TEXT NOT NULL,
  campaign_id INTEGER REFERENCES loyalty_campaigns(id),
  status TEXT NOT NULL DEFAULT 'REGISTERED' CHECK (status IN ('REGISTERED', 'QUALIFIED', 'REWARDED', 'BLOCKED_FRAUD')),
  fraud_reason TEXT,
  referrer_reward_paise INTEGER NOT NULL DEFAULT 0,
  referee_reward_paise INTEGER NOT NULL DEFAULT 0,
  qualifying_order_id INTEGER REFERENCES sell_orders(id),
  rewarded_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_seller_referrals_referrer ON seller_referrals(referrer_seller_id, status);

CREATE TABLE IF NOT EXISTS seller_loyalty_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  campaign_id INTEGER REFERENCES loyalty_campaigns(id),
  reward_source TEXT NOT NULL CHECK (reward_source IN (
    'MILESTONE', 'REPEAT_SELLER', 'REFERRAL_REFERRER', 'REFERRAL_REFEREE', 'PROMO_CAMPAIGN', 'ADMIN_BONUS'
  )),
  milestone_key TEXT,
  sell_order_id INTEGER REFERENCES sell_orders(id),
  purchase_record_id INTEGER REFERENCES purchase_records(id),
  amount_paise INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'EARNED' CHECK (status IN ('EARNED', 'APPROVED', 'CREDITED', 'REVOKED')),
  notes TEXT,
  granted_by INTEGER REFERENCES users(id),
  credited_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_seller ON seller_loyalty_rewards(seller_id, status, created_at);

INSERT OR IGNORE INTO loyalty_campaigns (
  public_id, code, title, description, campaign_type, seller_category_scope,
  min_completed_orders, min_devices_sold, min_order_value_paise,
  reward_type, reward_value, max_reward_paise, referrer_reward_paise, referee_reward_paise, is_active
) VALUES
  (
    'cmp_milestone_5dev',
    'MILESTONE_5_DEVICES',
    '5-Device Seller Milestone Bonus',
    'Awarded when a verified seller completes 5 accepted device sales.',
    'MILESTONE', 'ALL', 1, 5, 0, 'FLAT_BONUS_PAISE', 50000, 50000, 0, 0, 1
  ),
  (
    'cmp_repeat_2nd_order',
    'REPEAT_SELLER_BONUS',
    'Repeat Seller Loyalty Reward',
    'Bonus on second and subsequent completed sell orders.',
    'REPEAT_SELLER', 'ALL', 2, 0, 1000000, 'FLAT_BONUS_PAISE', 30000, 30000, 0, 0, 1
  ),
  (
    'cmp_referral_std',
    'REFERRAL_STANDARD',
    'Seller Referral Program',
    'Earn referral bonuses when a new verified seller completes their first qualifying sale.',
    'REFERRAL_PROGRAM', 'ALL', 1, 1, 0, 'FLAT_BONUS_PAISE', 50000, 50000, 50000, 25000, 1
  );

-- ============================================================================
-- 5. BULK & REPEAT ORDER LINKING
-- ============================================================================

ALTER TABLE sell_orders ADD COLUMN source_repeat_order_id INTEGER REFERENCES sell_orders(id);
ALTER TABLE sell_orders ADD COLUMN is_repeat_order INTEGER NOT NULL DEFAULT 0;

-- ============================================================================
-- 6. PERSISTENT DEVICE INVENTORY & MOVEMENT HISTORY
-- ============================================================================

CREATE TABLE IF NOT EXISTS device_inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  inventory_code TEXT NOT NULL UNIQUE,
  device_id INTEGER NOT NULL UNIQUE REFERENCES devices(id),
  imei_1 TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  model_name TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  purchase_record_id INTEGER REFERENCES purchase_records(id),
  purchase_number TEXT,
  purchase_cost_paise INTEGER NOT NULL DEFAULT 0,
  condition_grade TEXT,
  checkpoint_id INTEGER REFERENCES checkpoints(id),
  branch_id INTEGER REFERENCES branches(id),
  receiving_location TEXT,
  inventory_status TEXT NOT NULL DEFAULT 'IN_STOCK' CHECK (inventory_status IN (
    'IN_STOCK', 'UNDER_TESTING', 'REFURBISHMENT', 'READY_FOR_RESALE',
    'SOLD', 'RETURNED', 'DAMAGED', 'WRITTEN_OFF'
  )),
  notes TEXT,
  acquired_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_device_inventory_status_branch ON device_inventory(inventory_status, branch_id);
CREATE INDEX IF NOT EXISTS idx_device_inventory_imei ON device_inventory(imei_1);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  inventory_id INTEGER NOT NULL REFERENCES device_inventory(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('PURCHASE_INTAKE', 'STATUS_CHANGE', 'LOCATION_TRANSFER', 'WRITE_OFF', 'RETURN_DISPATCH')),
  from_status TEXT,
  to_status TEXT NOT NULL,
  from_branch_id INTEGER REFERENCES branches(id),
  to_branch_id INTEGER REFERENCES branches(id),
  from_location TEXT,
  to_location TEXT,
  reason TEXT NOT NULL,
  performed_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_inv ON inventory_movements(inventory_id, created_at);

-- Backfill already approved/purchased devices into device_inventory
INSERT OR IGNORE INTO device_inventory (
  public_id, inventory_code, device_id, imei_1, brand_name, model_name, variant_label,
  purchase_record_id, purchase_number, purchase_cost_paise, condition_grade,
  checkpoint_id, branch_id, receiving_location, inventory_status, acquired_at
)
SELECT
  'inv_' || lower(hex(randomblob(12))),
  'INV-BF-' || printf('%06d', d.id),
  d.id,
  di.imei_1,
  b.name,
  dm.model_name,
  dv.ram_gb || 'GB / ' || dv.storage_gb || 'GB · ' || COALESCE(dv.color, 'Standard'),
  pr.id,
  pr.purchase_number,
  COALESCE(pi.net_payable_paise, 0),
  COALESCE(
    (SELECT ins.physical_grade FROM device_inspections ins WHERE ins.device_id = d.id ORDER BY ins.id DESC LIMIT 1),
    d.declared_condition_grade
  ),
  (SELECT rcv.checkpoint_id FROM device_receiving_records rcv WHERE rcv.device_id = d.id ORDER BY rcv.id DESC LIMIT 1),
  COALESCE(pr.branch_id, (SELECT id FROM branches WHERE branch_code = 'BLR-HQ')),
  COALESCE(
    (SELECT cp.name FROM device_receiving_records rcv JOIN checkpoints cp ON cp.id = rcv.checkpoint_id WHERE rcv.device_id = d.id ORDER BY rcv.id DESC LIMIT 1),
    'Central Hub'
  ),
  CASE WHEN d.status = 'RETURNED' THEN 'RETURNED' ELSE 'IN_STOCK' END,
  COALESCE(pr.approved_at, d.updated_at, datetime('now'))
FROM devices d
JOIN brands b ON b.id = d.brand_id
JOIN device_models dm ON dm.id = d.model_id
JOIN device_variants dv ON dv.id = d.variant_id
JOIN device_imeis di ON di.device_id = d.id
LEFT JOIN purchase_items pi ON pi.device_id = d.id
LEFT JOIN purchase_records pr ON pr.id = pi.purchase_record_id
WHERE d.status IN ('APPROVED', 'PURCHASED', 'RETURNED') AND d.deleted_at IS NULL;

INSERT OR IGNORE INTO inventory_movements (
  public_id, inventory_id, movement_type, from_status, to_status, to_branch_id, to_location, reason
)
SELECT
  'mov_' || lower(hex(randomblob(12))),
  inv.id,
  'PURCHASE_INTAKE',
  NULL,
  inv.inventory_status,
  inv.branch_id,
  inv.receiving_location,
  'Initial inventory intake from approved purchase'
FROM device_inventory inv
WHERE NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m.inventory_id = inv.id);

-- ============================================================================
-- 7. PHASE 11 PERMISSIONS SEED
-- ============================================================================

INSERT OR IGNORE INTO permissions (code, module, description) VALUES
  ('inventory:manage', 'Inventory', 'Move inventory items across statuses and branches'),
  ('loyalty:read', 'Loyalty', 'View seller loyalty milestones, referral tracking, and campaigns'),
  ('loyalty:manage', 'Loyalty', 'Configure loyalty campaigns, referral rewards, and manual bonuses'),
  ('branches:read', 'Branches', 'View business branches and branch-wise reports'),
  ('branches:manage', 'Branches', 'Create/update branches and assign branch-scoped staff permissions');

INSERT OR IGNORE INTO roles (code, name, description, is_system) VALUES
  ('OPERATIONS_MANAGER', 'Operations Manager', 'Branch operations, inventory, loyalty, checkpoints, and reporting', 1),
  ('INVENTORY_MANAGER', 'Inventory Manager', 'Warehouse and inventory movement management', 1);

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN'
  AND p.code IN ('inventory:manage', 'loyalty:read', 'loyalty:manage', 'branches:read', 'branches:manage');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('inventory:manage', 'loyalty:read', 'loyalty:manage', 'branches:read', 'branches:manage', 'reports:read')
WHERE r.code = 'OPERATIONS_MANAGER';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('inventory:manage', 'branches:read')
WHERE r.code IN ('INVENTORY_MANAGER', 'WAREHOUSE_MANAGER');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('branches:read', 'loyalty:read')
WHERE r.code IN ('PURCHASE_EXECUTIVE', 'FINANCE_OFFICER', 'SUPPORT_AGENT');
