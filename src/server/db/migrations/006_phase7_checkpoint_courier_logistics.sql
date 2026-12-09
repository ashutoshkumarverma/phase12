-- Migration 006: Phase 7 Checkpoint, Location, Assignment Engine, Courier & Receiving Logistics

-- 1. Extend checkpoints with all 22 operational, geographic, capacity, and instruction fields
ALTER TABLE checkpoints ADD COLUMN branch_company TEXT;
ALTER TABLE checkpoints ADD COLUMN contact_person TEXT;
ALTER TABLE checkpoints ADD COLUMN email TEXT;
ALTER TABLE checkpoints ADD COLUMN country TEXT NOT NULL DEFAULT 'India';
ALTER TABLE checkpoints ADD COLUMN latitude REAL;
ALTER TABLE checkpoints ADD COLUMN longitude REAL;
ALTER TABLE checkpoints ADD COLUMN operating_hours TEXT NOT NULL DEFAULT '10:00-19:00';
ALTER TABLE checkpoints ADD COLUMN operating_days_json TEXT NOT NULL DEFAULT '["MON","TUE","WED","THU","FRI","SAT"]';
ALTER TABLE checkpoints ADD COLUMN supported_devices_json TEXT NOT NULL DEFAULT '["SMARTPHONE","FEATURE_PHONE","TABLET","BULK_PARCEL"]';
ALTER TABLE checkpoints ADD COLUMN handling_charge_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE checkpoints ADD COLUMN instructions TEXT;
ALTER TABLE checkpoints ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'
  CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE'));

UPDATE checkpoints
SET
  status = CASE WHEN is_active = 1 THEN 'ACTIVE' ELSE 'INACTIVE' END,
  branch_company = COALESCE(branch_company, 'ReCom Hub Operations Pvt Ltd'),
  country = 'India'
WHERE branch_company IS NULL OR status IS NULL;

-- Backfill coordinates and operating details for initial seeded hubs if present
UPDATE checkpoints
SET
  latitude = 12.9352,
  longitude = 77.6245,
  contact_person = 'Arjun Menon',
  email = 'blr-hub@recom-procurement.local',
  operating_hours = '10:00-19:00',
  operating_days_json = '["MON","TUE","WED","THU","FRI","SAT"]',
  instructions = 'Bring original government photo ID and unlock Find My / Google FRP before physical inspection.'
WHERE code = 'BLR-HUB-01' AND latitude IS NULL;

UPDATE checkpoints
SET
  latitude = 28.5494,
  longitude = 77.2519,
  contact_person = 'Vikram Malhotra',
  email = 'del-hub@recom-procurement.local',
  operating_hours = '10:00-19:00',
  operating_days_json = '["MON","TUE","WED","THU","FRI","SAT"]',
  instructions = 'Report to Reception Desk B with order number; seal bulk parcels prior to drop-off.'
WHERE code = 'DEL-HUB-01' AND latitude IS NULL;

UPDATE checkpoints
SET
  latitude = 19.1136,
  longitude = 72.8697,
  contact_person = 'Sneha Kulkarni',
  email = 'bom-hub@recom-procurement.local',
  operating_hours = '09:30-18:30',
  operating_days_json = '["MON","TUE","WED","THU","FRI","SAT"]',
  instructions = 'Carry seller authorization letter for shop/bulk shipments exceeding 5 devices.'
WHERE code = 'BOM-HUB-01' AND latitude IS NULL;

CREATE INDEX IF NOT EXISTS idx_checkpoints_status_pin ON checkpoints(status, is_active, pincode);

-- 2. Checkpoint <-> Courier Partner assignments
CREATE TABLE IF NOT EXISTS checkpoint_courier_partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
  courier_partner_id INTEGER NOT NULL REFERENCES courier_partners(id) ON DELETE CASCADE,
  priority INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(checkpoint_id, courier_partner_id)
);

-- 3. Extend courier_partners with contact, serviceability, API integration & status mapping
ALTER TABLE courier_partners ADD COLUMN api_base_url TEXT;
ALTER TABLE courier_partners ADD COLUMN api_key_env_var TEXT;
ALTER TABLE courier_partners ADD COLUMN contact_person TEXT;
ALTER TABLE courier_partners ADD COLUMN contact_phone TEXT;
ALTER TABLE courier_partners ADD COLUMN contact_email TEXT;
ALTER TABLE courier_partners ADD COLUMN support_url TEXT;
ALTER TABLE courier_partners ADD COLUMN supports_pickup INTEGER NOT NULL DEFAULT 1;
ALTER TABLE courier_partners ADD COLUMN supports_self_ship INTEGER NOT NULL DEFAULT 1;
ALTER TABLE courier_partners ADD COLUMN supports_api_booking INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courier_partners ADD COLUMN status_mapping_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE courier_partners ADD COLUMN notes TEXT;

-- 4. Courier PIN code serviceability
CREATE TABLE IF NOT EXISTS courier_serviceability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  courier_partner_id INTEGER NOT NULL REFERENCES courier_partners(id) ON DELETE CASCADE,
  pincode TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pickup_supported INTEGER NOT NULL DEFAULT 1,
  delivery_supported INTEGER NOT NULL DEFAULT 1,
  estimated_days INTEGER NOT NULL DEFAULT 3,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(courier_partner_id, pincode)
);

CREATE INDEX IF NOT EXISTS idx_courier_serviceability_pin ON courier_serviceability(pincode, is_active);

-- 5. PIN code geographic coordinates & route distance cache (for geo/road distance calculation)
CREATE TABLE IF NOT EXISTS pincode_coordinates (
  pincode TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  district TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  source TEXT NOT NULL DEFAULT 'POSTAL_MASTER',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS route_distance_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origin_key TEXT NOT NULL,
  dest_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  geo_distance_km REAL NOT NULL,
  road_distance_km REAL,
  road_duration_minutes INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(origin_key, dest_key, provider)
);

-- 6. Extend sell_orders with seller checkpoint confirmation & override history
ALTER TABLE sell_orders ADD COLUMN checkpoint_confirmed_at TEXT;
ALTER TABLE sell_orders ADD COLUMN checkpoint_assignment_meta_json TEXT;

CREATE TABLE IF NOT EXISTS checkpoint_override_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  previous_checkpoint_id INTEGER REFERENCES checkpoints(id),
  new_checkpoint_id INTEGER REFERENCES checkpoints(id),
  overridden_by INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  is_admin_override INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_checkpoint_override_order ON checkpoint_override_history(sell_order_id, created_at);

-- 7. Rebuild stored_files to add RECEIVING_PHOTO category
CREATE TABLE IF NOT EXISTS stored_files_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN (
    'KYC', 'IMEI_PHOTO', 'DEVICE_PHOTO', 'INVOICE',
    'AGREEMENT', 'GENERATED_PDF', 'PAYMENT_EVIDENCE', 'SUPPORT_ATTACHMENT',
    'RECEIVING_PHOTO'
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

INSERT INTO stored_files_v2 (
  id, public_id, owner_user_id, category, original_filename, detected_mime_type,
  file_size_bytes, sha256_hash, relative_storage_path, is_private, created_by, created_at, deleted_at
)
SELECT
  id, public_id, owner_user_id, category, original_filename, detected_mime_type,
  file_size_bytes, sha256_hash, relative_storage_path, is_private, created_by, created_at, deleted_at
FROM stored_files;

DROP TABLE stored_files;
ALTER TABLE stored_files_v2 RENAME TO stored_files;
CREATE INDEX IF NOT EXISTS idx_stored_files_owner ON stored_files(owner_user_id, category);

-- 8. Rebuild shipments with all 11 Phase 7 statuses + legacy statuses, multi-package/device counts, origin/dest, ETA, courier booking refs
CREATE TABLE IF NOT EXISTS shipments_v2 (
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
  status TEXT NOT NULL DEFAULT 'AWAITING_DISPATCH' CHECK (status IN (
    'AWAITING_DISPATCH', 'DISPATCHED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY',
    'DELIVERED', 'RECEIVED_AT_CHECKPOINT', 'RECEIVED_AT_WAREHOUSE', 'EXCEPTION',
    'LOST_DAMAGED', 'RETURNED',
    'CREATED', 'PICKUP_SCHEDULED', 'ARRIVED_AT_CHECKPOINT', 'RETURN_INITIATED', 'CANCELLED'
  )),
  origin_label TEXT,
  origin_pincode TEXT,
  destination_label TEXT,
  destination_pincode TEXT,
  package_count INTEGER NOT NULL DEFAULT 1 CHECK (package_count >= 1),
  device_count INTEGER NOT NULL DEFAULT 1 CHECK (device_count >= 1),
  self_dispatch_courier_name TEXT,
  pickup_scheduled_at TEXT,
  dispatched_at TEXT,
  expected_delivery_at TEXT,
  delivered_at TEXT,
  actual_delivery_at TEXT,
  courier_booking_ref TEXT,
  courier_booking_status TEXT,
  last_tracking_sync_at TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO shipments_v2 (
  id, public_id, shipment_number, sell_order_id, seller_id, checkpoint_id, courier_partner_id,
  shipment_mode, awb_number, tracking_url, status, dispatched_at, delivered_at,
  actual_delivery_at, created_by, updated_by, created_at, updated_at
)
SELECT
  id, public_id, shipment_number, sell_order_id, seller_id, checkpoint_id, courier_partner_id,
  shipment_mode, awb_number, tracking_url, status, dispatched_at, delivered_at,
  delivered_at, created_by, updated_by, created_at, updated_at
FROM shipments;

DROP TABLE shipments;
ALTER TABLE shipments_v2 RENAME TO shipments;
CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(sell_order_id, status);
CREATE INDEX IF NOT EXISTS idx_shipments_checkpoint ON shipments(checkpoint_id, status);
CREATE INDEX IF NOT EXISTS idx_shipments_awb ON shipments(awb_number);

-- 9. Extend shipment_tracking_events with confirmation provenance & external provider code
ALTER TABLE shipment_tracking_events ADD COLUMN confirmation_source TEXT NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE shipment_tracking_events ADD COLUMN external_event_code TEXT;
ALTER TABLE shipment_tracking_events ADD COLUMN raw_summary_json TEXT;
ALTER TABLE shipment_tracking_events ADD COLUMN confirmed_at TEXT;

-- 10. Checkpoint receiving reports & extended per-device receiving verification records
CREATE TABLE IF NOT EXISTS shipment_receiving_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  report_number TEXT NOT NULL UNIQUE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  sell_order_id INTEGER NOT NULL REFERENCES sell_orders(id) ON DELETE CASCADE,
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id),
  received_by INTEGER NOT NULL REFERENCES users(id),
  arrival_at TEXT NOT NULL DEFAULT (datetime('now')),
  package_condition TEXT NOT NULL DEFAULT 'INTACT'
    CHECK (package_condition IN ('INTACT', 'MINOR_DAMAGE', 'TAMPERED', 'OPENED', 'WET_DAMAGED')),
  package_seal_intact INTEGER NOT NULL DEFAULT 1 CHECK (package_seal_intact IN (0, 1)),
  expected_package_count INTEGER NOT NULL DEFAULT 1,
  received_package_count INTEGER NOT NULL DEFAULT 1,
  expected_device_count INTEGER NOT NULL DEFAULT 1,
  received_device_count INTEGER NOT NULL DEFAULT 0,
  shortage_count INTEGER NOT NULL DEFAULT 0,
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  handover_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (handover_confirmed IN (0, 1)),
  handover_confirmed_by INTEGER REFERENCES users(id),
  handover_confirmed_at TEXT,
  handover_notes TEXT,
  photo_file_ids_json TEXT NOT NULL DEFAULT '[]',
  summary_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_receiving_reports_shipment ON shipment_receiving_reports(shipment_id);
CREATE INDEX IF NOT EXISTS idx_receiving_reports_checkpoint ON shipment_receiving_reports(checkpoint_id, arrival_at);

ALTER TABLE device_receiving_records ADD COLUMN receiving_report_id INTEGER REFERENCES shipment_receiving_reports(id);
ALTER TABLE device_receiving_records ADD COLUMN recorded_imei_1 TEXT;
ALTER TABLE device_receiving_records ADD COLUMN recorded_imei_2 TEXT;
ALTER TABLE device_receiving_records ADD COLUMN imei_matched INTEGER NOT NULL DEFAULT 1;
ALTER TABLE device_receiving_records ADD COLUMN received_status TEXT NOT NULL DEFAULT 'RECEIVED'
  CHECK (received_status IN ('RECEIVED', 'SHORTAGE_MISSING', 'IMEI_MISMATCH', 'DAMAGED_IN_TRANSIT', 'EXTRA_UNEXPECTED'));
ALTER TABLE device_receiving_records ADD COLUMN mismatch_type TEXT;
ALTER TABLE device_receiving_records ADD COLUMN photo_file_ids_json TEXT NOT NULL DEFAULT '[]';
