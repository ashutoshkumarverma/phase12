-- Migration 005: Phase 6 Complete Procurement Workflow, Admin Inspection, Multi-Batch Partial Purchase, Rejections, Clarifications & Disputes

-- 1. Rebuild sell_orders with all 23 Phase 6 lifecycle states + backwards-compatible legacy states, role assignments, and optimistic locking version
CREATE TABLE IF NOT EXISTS sell_orders_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  order_number TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  order_type TEXT NOT NULL CHECK (order_type IN ('SINGLE', 'MULTI_DEVICE', 'BULK')),
  fulfillment_mode TEXT NOT NULL CHECK (fulfillment_mode IN ('CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELF_SHIP')),
  pickup_address_id INTEGER REFERENCES seller_addresses(id),
  assigned_checkpoint_id INTEGER REFERENCES checkpoints(id),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN (
    'DRAFT', 'SUBMITTED', 'KYC_PENDING', 'UNDER_INITIAL_REVIEW', 'ADDITIONAL_INFO_REQUIRED',
    'INITIAL_OFFER_GENERATED', 'AWAITING_SELLER_ACCEPTANCE', 'SELLER_ACCEPTED', 'SELLER_REJECTED',
    'DISPATCH_AUTHORIZED', 'IN_TRANSIT', 'RECEIVED', 'UNDER_INSPECTION',
    'FINAL_OFFER_GENERATED', 'AWAITING_FINAL_SELLER_APPROVAL',
    'PURCHASE_APPROVED', 'PURCHASE_COMPLETED', 'PAYMENT_PENDING', 'PAID',
    'CLOSED', 'CANCELLED', 'REJECTED', 'DISPUTED',
    'UNDER_REVIEW', 'OFFER_SENT', 'PARTIALLY_ACCEPTED', 'ACCEPTED',
    'DISPATCHED', 'RECEIVED_AT_CHECKPOINT', 'INSPECTION_IN_PROGRESS',
    'FINAL_OFFER_PENDING', 'APPROVED_FOR_PURCHASE', 'COMPLETED', 'PARTIAL_PURCHASE'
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
  deleted_at TEXT,
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  assigned_staff_user_id INTEGER REFERENCES users(id),
  seller_expected_total_paise INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  verification_staff_user_id INTEGER REFERENCES users(id),
  purchase_executive_user_id INTEGER REFERENCES users(id),
  inspector_staff_user_id INTEGER REFERENCES users(id),
  accounts_staff_user_id INTEGER REFERENCES users(id),
  dispatch_authorized_at TEXT,
  closed_at TEXT,
  cancelled_at TEXT,
  cancellation_reason TEXT
);

INSERT INTO sell_orders_v2 (
  id, public_id, order_number, seller_id, order_type, fulfillment_mode,
  pickup_address_id, assigned_checkpoint_id, status, total_declared_devices,
  expected_total_paise, final_approved_total_paise, seller_notes, submitted_at,
  created_by, updated_by, created_at, updated_at, deleted_at, priority,
  assigned_staff_user_id, seller_expected_total_paise
)
SELECT
  id, public_id, order_number, seller_id, order_type, fulfillment_mode,
  pickup_address_id, assigned_checkpoint_id, status, total_declared_devices,
  expected_total_paise, final_approved_total_paise, seller_notes, submitted_at,
  created_by, updated_by, created_at, updated_at, deleted_at, priority,
  assigned_staff_user_id, seller_expected_total_paise
FROM sell_orders;

DROP TABLE sell_orders;
ALTER TABLE sell_orders_v2 RENAME TO sell_orders;
CREATE INDEX IF NOT EXISTS idx_sell_orders_seller_status ON sell_orders(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_sell_orders_checkpoint ON sell_orders(assigned_checkpoint_id, status);

-- 2. Rebuild sell_order_items with device-level Phase 6 states + version & investigation reason
CREATE TABLE IF NOT EXISTS sell_order_items_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  device_id INTEGER NOT NULL REFERENCES devices(id),
  item_status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (item_status IN (
    'DRAFT', 'SUBMITTED', 'UNDER_INITIAL_REVIEW', 'ADDITIONAL_INFO_REQUESTED',
    'OFFER_SENT', 'INITIAL_OFFER_GENERATED', 'AWAITING_SELLER_ACCEPTANCE',
    'CLARIFICATION_REQUESTED', 'SELLER_ACCEPTED', 'SELLER_REJECTED',
    'DISPATCH_AUTHORIZED', 'IN_TRANSIT', 'RECEIVED', 'UNDER_INSPECTION',
    'INSPECTION_PASSED', 'INSPECTION_FAILED', 'UNDER_INVESTIGATION',
    'FINAL_OFFER_GENERATED', 'REVISED_OFFER_SENT', 'AWAITING_FINAL_SELLER_APPROVAL',
    'FINAL_APPROVED_BY_SELLER', 'APPROVED_FOR_PURCHASE',
    'PURCHASE_COMPLETED', 'PURCHASED', 'PAYMENT_PENDING', 'PAID',
    'RETURN_REQUIRED', 'RETURNED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DISPUTED'
  )),
  initial_quote_paise INTEGER NOT NULL DEFAULT 0,
  current_offer_paise INTEGER NOT NULL DEFAULT 0,
  approved_price_paise INTEGER NOT NULL DEFAULT 0,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  seller_expected_price_paise INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  investigation_reason TEXT,
  updated_by INTEGER REFERENCES users(id),
  UNIQUE(sell_order_id, device_id)
);

INSERT INTO sell_order_items_v2 (
  id, public_id, sell_order_id, device_id, item_status,
  initial_quote_paise, current_offer_paise, approved_price_paise,
  rejection_reason, created_at, updated_at, seller_expected_price_paise
)
SELECT
  id, public_id, sell_order_id, device_id, item_status,
  initial_quote_paise, current_offer_paise, approved_price_paise,
  rejection_reason, created_at, updated_at, seller_expected_price_paise
FROM sell_order_items;

DROP TABLE sell_order_items;
ALTER TABLE sell_order_items_v2 RENAME TO sell_order_items;
CREATE INDEX IF NOT EXISTS idx_order_items_order ON sell_order_items(sell_order_id, item_status);

-- 3. Rebuild price_offers with CLARIFICATION_REQUESTED status & itemized pricing_breakdown_json
CREATE TABLE IF NOT EXISTS price_offers_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  offer_round INTEGER NOT NULL DEFAULT 1,
  offer_stage TEXT NOT NULL CHECK (offer_stage IN ('INITIAL', 'POST_INSPECTION', 'REVISED')),
  offered_amount_paise INTEGER NOT NULL CHECK (offered_amount_paise >= 0),
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED', 'CLARIFICATION_REQUESTED')),
  offered_by INTEGER NOT NULL REFERENCES users(id),
  remarks TEXT,
  pricing_breakdown_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO price_offers_v2 (
  id, public_id, sell_order_id, sell_order_item_id, offer_round, offer_stage,
  offered_amount_paise, valid_until, status, offered_by, remarks, created_at, updated_at
)
SELECT
  id, public_id, sell_order_id, sell_order_item_id, offer_round, offer_stage,
  offered_amount_paise, valid_until, status, offered_by, remarks, created_at, updated_at
FROM price_offers;

DROP TABLE price_offers;
ALTER TABLE price_offers_v2 RENAME TO price_offers;
CREATE INDEX IF NOT EXISTS idx_price_offers_item ON price_offers(sell_order_item_id, status);

-- 4. Rebuild offer_history to track clarifications
CREATE TABLE IF NOT EXISTS offer_history_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  price_offer_id INTEGER NOT NULL REFERENCES price_offers(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  action TEXT NOT NULL CHECK (action IN (
    'CREATED', 'REVISED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED',
    'CLARIFICATION_REQUESTED', 'CLARIFICATION_RESPONDED'
  )),
  previous_amount_paise INTEGER,
  new_amount_paise INTEGER NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO offer_history_v2 (
  id, price_offer_id, sell_order_item_id, action,
  previous_amount_paise, new_amount_paise, actor_user_id, reason, created_at
)
SELECT
  id, price_offer_id, sell_order_item_id, action,
  previous_amount_paise, new_amount_paise, actor_user_id, reason, created_at
FROM offer_history;

DROP TABLE offer_history;
ALTER TABLE offer_history_v2 RENAME TO offer_history;
CREATE INDEX IF NOT EXISTS idx_offer_history_item ON offer_history(sell_order_item_id, created_at);

-- 5. Rebuild seller_order_acceptances to record clarification requests & offer stage
CREATE TABLE IF NOT EXISTS seller_order_acceptances_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id),
  price_offer_id INTEGER NOT NULL REFERENCES price_offers(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  decision TEXT NOT NULL CHECK (decision IN ('ACCEPTED', 'REJECTED', 'CLARIFICATION_REQUESTED')),
  acceptance_scope TEXT NOT NULL CHECK (acceptance_scope IN ('FULL_ORDER', 'PARTIAL_ITEMS')),
  decided_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_address TEXT,
  user_agent TEXT,
  consent_reference TEXT NOT NULL,
  offer_stage TEXT,
  seller_message TEXT
);

INSERT INTO seller_order_acceptances_v2 (
  id, public_id, sell_order_id, sell_order_item_id, price_offer_id, seller_id,
  decision, acceptance_scope, decided_at, ip_address, user_agent, consent_reference
)
SELECT
  id, public_id, sell_order_id, sell_order_item_id, price_offer_id, seller_id,
  decision, acceptance_scope, decided_at, ip_address, user_agent, consent_reference
FROM seller_order_acceptances;

DROP TABLE seller_order_acceptances;
ALTER TABLE seller_order_acceptances_v2 RENAME TO seller_order_acceptances;
CREATE INDEX IF NOT EXISTS idx_seller_acceptances_order ON seller_order_acceptances(sell_order_id, sell_order_item_id);

-- 6. Rebuild purchase_records allowing multiple partial purchase batches per sell_order while purchase_items enforces per-device/item uniqueness
CREATE TABLE IF NOT EXISTS purchase_records_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  purchase_number TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id),
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  approved_by INTEGER NOT NULL REFERENCES users(id),
  total_items INTEGER NOT NULL CHECK (total_items > 0),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'APPROVED'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYMENT_INITIATED', 'PAID', 'COMPLETED', 'CANCELLED')),
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO purchase_records_v2 (
  id, public_id, purchase_number, sell_order_id, seller_id, approved_by,
  total_items, total_amount_paise, status, approved_at, completed_at,
  created_by, updated_by, created_at, updated_at
)
SELECT
  id, public_id, purchase_number, sell_order_id, seller_id, approved_by,
  total_items, total_amount_paise, status, approved_at, completed_at,
  created_by, updated_by, created_at, updated_at
FROM purchase_records;

DROP TABLE purchase_records;
ALTER TABLE purchase_records_v2 RENAME TO purchase_records;
CREATE INDEX IF NOT EXISTS idx_purchase_records_order ON purchase_records(sell_order_id, status);

-- 7. Extend device_inspections with verified IMEIs & itemized physical component results
ALTER TABLE device_inspections ADD COLUMN verified_imei_1 TEXT;
ALTER TABLE device_inspections ADD COLUMN verified_imei_2 TEXT;
ALTER TABLE device_inspections ADD COLUMN component_results_json TEXT NOT NULL DEFAULT '{}';

-- 8. Order assignment audit history (Verification, Purchase Executive, Inspector, Accounts, Primary)
CREATE TABLE IF NOT EXISTS order_assignment_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  assignment_role TEXT NOT NULL CHECK (assignment_role IN (
    'PRIMARY_HANDLER', 'VERIFICATION_STAFF', 'PURCHASE_EXECUTIVE', 'INSPECTION_STAFF', 'ACCOUNTS_STAFF'
  )),
  previous_staff_user_id INTEGER REFERENCES users(id),
  new_staff_user_id INTEGER REFERENCES users(id),
  assigned_by INTEGER NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_assignments_order ON order_assignment_history(sell_order_id, created_at);

-- 9. Device/item-level status audit history
CREATE TABLE IF NOT EXISTS item_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by INTEGER NOT NULL REFERENCES users(id),
  change_reason TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_item_status_history_item ON item_status_history(sell_order_item_id, created_at);

-- 10. Offer clarification threads
CREATE TABLE IF NOT EXISTS offer_clarifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  price_offer_id INTEGER NOT NULL REFERENCES price_offers(id) ON DELETE CASCADE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  sell_order_item_id INTEGER NOT NULL REFERENCES sell_order_items(id) ON DELETE CASCADE,
  asked_by_user_id INTEGER NOT NULL REFERENCES users(id),
  question TEXT NOT NULL,
  response_text TEXT,
  responded_by_user_id INTEGER REFERENCES users(id),
  responded_at TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESPONDED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_offer_clarifications_order ON offer_clarifications(sell_order_id, status);

-- 11. Device rejection & return tracking records
CREATE TABLE IF NOT EXISTS device_rejections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  sell_order_item_id INTEGER NOT NULL UNIQUE REFERENCES sell_order_items(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL REFERENCES devices(id),
  rejection_reason TEXT NOT NULL,
  inspection_id INTEGER REFERENCES device_inspections(id),
  evidence_file_ids_json TEXT NOT NULL DEFAULT '[]',
  return_required INTEGER NOT NULL DEFAULT 1 CHECK (return_required IN (0, 1)),
  return_courier_name TEXT,
  return_awb_number TEXT,
  return_tracking_url TEXT,
  return_status TEXT NOT NULL DEFAULT 'PENDING_RETURN'
    CHECK (return_status IN ('NO_RETURN_REQUIRED', 'PENDING_RETURN', 'RETURN_DISPATCHED', 'RETURN_DELIVERED')),
  closure_status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (closure_status IN ('OPEN', 'CLOSED', 'DISPUTED')),
  rejected_by INTEGER NOT NULL REFERENCES users(id),
  notified_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_device_rejections_order ON device_rejections(sell_order_id, closure_status);

-- 12. Order & item disputes
CREATE TABLE IF NOT EXISTS order_disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  sell_order_item_id INTEGER REFERENCES sell_order_items(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  raised_by_user_id INTEGER NOT NULL REFERENCES users(id),
  dispute_type TEXT NOT NULL CHECK (dispute_type IN (
    'PRICING_MISMATCH', 'INSPECTION_DISPUTE', 'REJECTION_DISPUTE', 'RETURN_ISSUE', 'PAYMENT_DISPUTE', 'OTHER'
  )),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED')),
  resolution_notes TEXT,
  support_ticket_id INTEGER REFERENCES support_tickets(id),
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_disputes_order ON order_disputes(sell_order_id, status);
