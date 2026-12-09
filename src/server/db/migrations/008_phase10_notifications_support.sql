-- ============================================================================
-- PHASE 10: CENTRALIZED NOTIFICATION CENTRE, FCM PUSH, EMAIL/SMS AUDIT,
-- AND ENHANCED SUPPORT WORKSPACE WITH ATTACHMENTS & ORDER LINKING
-- ============================================================================

-- 1. Enrich notifications table with event classification, deep links, and metadata
ALTER TABLE notifications ADD COLUMN event_type TEXT;
ALTER TABLE notifications ADD COLUMN deep_link TEXT;
ALTER TABLE notifications ADD COLUMN metadata_json TEXT;

CREATE INDEX IF NOT EXISTS idx_notifications_user_cat ON notifications(user_id, category, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_event ON notifications(event_type, created_at);

-- 2. Registered FCM push tokens per user/device
CREATE TABLE IF NOT EXISTS user_push_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fcm_token TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
  device_id TEXT,
  device_name TEXT,
  app_version TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_delivery_status TEXT,
  last_delivery_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, fcm_token)
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_active ON user_push_tokens(user_id, is_active);

-- 3. Truthful per-channel delivery attempt & provider receipt log
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  notification_id INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('IN_APP', 'PUSH', 'EMAIL', 'SMS')),
  provider_name TEXT NOT NULL,
  recipient_masked TEXT,
  delivery_status TEXT NOT NULL CHECK (
    delivery_status IN ('DELIVERED', 'FAILED', 'SKIPPED_UNCONFIGURED', 'REJECTED_INVALID_TOKEN')
  ),
  provider_message_id TEXT,
  http_status INTEGER,
  error_code TEXT,
  error_message TEXT,
  attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_notif_deliveries_notif ON notification_deliveries(notification_id, channel);
CREATE INDEX IF NOT EXISTS idx_notif_deliveries_status ON notification_deliveries(channel, delivery_status, attempted_at);
CREATE INDEX IF NOT EXISTS idx_notif_deliveries_user ON notification_deliveries(user_id, attempted_at);

-- 4. Rebuild support_tickets to support all Phase 10 categories & resolution workflow
CREATE TABLE support_tickets_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  seller_id INTEGER REFERENCES seller_profiles(id),
  sell_order_id INTEGER REFERENCES sell_orders(id),
  subject TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'REGISTRATION', 'KYC', 'SELL_ORDERS', 'ORDER', 'PRICING',
      'COURIER', 'LOGISTICS', 'INSPECTION', 'PAYMENT', 'DOCUMENTS',
      'ACCOUNT', 'OTHER'
    )
  ),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_SELLER', 'RESOLVED', 'CLOSED')),
  assigned_to INTEGER REFERENCES users(id),
  assigned_at TEXT,
  resolution_notes TEXT,
  resolved_at TEXT,
  resolved_by INTEGER REFERENCES users(id),
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO support_tickets_v2 (
  id, public_id, ticket_number, user_id, seller_id, sell_order_id,
  subject, category, priority, status, assigned_to, created_at, updated_at
)
SELECT
  id, public_id, ticket_number, user_id, seller_id, sell_order_id,
  subject, category, priority, status, assigned_to, created_at, updated_at
FROM support_tickets;

DROP TABLE support_tickets;
ALTER TABLE support_tickets_v2 RENAME TO support_tickets;

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_order ON support_tickets(sell_order_id);

-- 5. Support attachments linking private stored_files to tickets and messages
CREATE TABLE IF NOT EXISTS support_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  message_id INTEGER REFERENCES support_messages(id) ON DELETE SET NULL,
  stored_file_id INTEGER NOT NULL REFERENCES stored_files(id) ON DELETE CASCADE,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket ON support_attachments(ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_support_attachments_msg ON support_attachments(message_id);

-- 6. Default non-secret notification channel toggles in system_settings
INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, is_public) VALUES
  ('notifications.in_app_enabled', 'true', 'Master toggle for creating in-app notifications', 1),
  ('notifications.push_enabled', 'true', 'Master toggle for Firebase Cloud Messaging push dispatches', 0),
  ('notifications.email_enabled', 'true', 'Master toggle for transactional email dispatches', 0),
  ('notifications.sms_enabled', 'true', 'Master toggle for transactional SMS dispatches', 0);
