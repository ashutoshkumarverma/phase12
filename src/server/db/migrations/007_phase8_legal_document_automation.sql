-- Migration 007: Phase 8 Automated Legal Document & PDF Generation System

-- 1. Rebuild stored_files to allow private DOCUMENT_TEMPLATE uploads (DOCX/PDF)
CREATE TABLE IF NOT EXISTS stored_files_v3 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN (
    'KYC', 'IMEI_PHOTO', 'DEVICE_PHOTO', 'INVOICE',
    'AGREEMENT', 'GENERATED_PDF', 'PAYMENT_EVIDENCE', 'SUPPORT_ATTACHMENT',
    'RECEIVING_PHOTO', 'DOCUMENT_TEMPLATE'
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

INSERT INTO stored_files_v3 (
  id, public_id, owner_user_id, category, original_filename, detected_mime_type,
  file_size_bytes, sha256_hash, relative_storage_path, is_private, created_by, created_at, deleted_at
)
SELECT
  id, public_id, owner_user_id, category, original_filename, detected_mime_type,
  file_size_bytes, sha256_hash, relative_storage_path, is_private, created_by, created_at, deleted_at
FROM stored_files;

DROP TABLE stored_files;
ALTER TABLE stored_files_v3 RENAME TO stored_files;
CREATE INDEX IF NOT EXISTS idx_stored_files_owner ON stored_files(owner_user_id, category);

-- 2. Rebuild document_templates with full Phase 8 metadata, DOCX/PDF source tracking, field mappings, stage rules & versioning
CREATE TABLE IF NOT EXISTS document_templates_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  template_code TEXT NOT NULL,
  title TEXT NOT NULL,
  template_name TEXT NOT NULL DEFAULT '',
  document_category TEXT NOT NULL CHECK (document_category IN (
    'SELLER_DECLARATION',
    'SELLER_INDEMNITY_VOUCHER',
    'SELLER_AGREEMENT',
    'DELIVERY_CHALLAN',
    'DEVICE_RECEIVING_REPORT',
    'PURCHASE_RECEIPT',
    'PAYMENT_RECEIPT',
    'FINAL_TRANSACTION_STATEMENT',
    'DEVICE_RETURN_ACKNOWLEDGEMENT',
    'DEVICE_OWNERSHIP_DECLARATION',
    'OWNERSHIP_DECLARATION',
    'FINAL_SETTLEMENT',
    'INVOICE',
    'KYC_CONSENT'
  )),
  version INTEGER NOT NULL DEFAULT 1,
  version_label TEXT NOT NULL DEFAULT 'v1.0',
  effective_date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED')),
  source_format TEXT NOT NULL DEFAULT 'TEXT' CHECK (source_format IN ('TEXT', 'DOCX', 'PDF')),
  source_file_id INTEGER REFERENCES stored_files(id),
  body_template TEXT NOT NULL,
  field_mapping_json TEXT NOT NULL DEFAULT '{}',
  mandatory_fields_json TEXT NOT NULL DEFAULT '[]',
  detected_variables_json TEXT NOT NULL DEFAULT '[]',
  applicable_stage TEXT NOT NULL DEFAULT 'MANUAL' CHECK (applicable_stage IN (
    'MANUAL',
    'ORDER_SUBMISSION',
    'PRE_PURCHASE_CONFIRMATION',
    'DISPATCH_AUTHORIZED',
    'PHYSICAL_RECEIPT',
    'PURCHASE_CONFIRMED',
    'PRE_PURCHASE_COMPLETION',
    'PAYMENT_RECORDED',
    'ORDER_COMPLETED',
    'DEVICE_RETURNED'
  )),
  trigger_rule_json TEXT NOT NULL DEFAULT '{"enabled":true,"autoGenerate":false,"requireSignature":true}',
  requires_seller_signature INTEGER NOT NULL DEFAULT 1,
  requires_admin_signature INTEGER NOT NULL DEFAULT 0,
  parent_template_id INTEGER REFERENCES document_templates_v2(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(template_code, version)
);

INSERT INTO document_templates_v2 (
  id, public_id, template_code, title, template_name, document_category, version, version_label,
  effective_date, status, source_format, body_template, is_active, created_by, created_at
)
SELECT
  id, public_id, template_code, title, title, document_category, version,
  'v' || version || '.0',
  date(created_at),
  CASE WHEN is_active = 1 THEN 'ACTIVE' ELSE 'INACTIVE' END,
  'TEXT',
  body_template,
  is_active,
  created_by,
  created_at
FROM document_templates;

DROP TABLE document_templates;
ALTER TABLE document_templates_v2 RENAME TO document_templates;
CREATE INDEX IF NOT EXISTS idx_doc_templates_category_status ON document_templates(document_category, status, is_active);

-- 3. Rebuild documents table with immutability snapshots, private PDF reference, QR token, payment/shipment/receiving associations
CREATE TABLE IF NOT EXISTS documents_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  document_number TEXT NOT NULL UNIQUE,
  template_id INTEGER NOT NULL REFERENCES document_templates(id),
  template_version INTEGER NOT NULL DEFAULT 1,
  template_version_label TEXT NOT NULL DEFAULT 'v1.0',
  seller_id INTEGER NOT NULL REFERENCES seller_profiles(id),
  sell_order_id INTEGER REFERENCES sell_orders(id),
  purchase_record_id INTEGER REFERENCES purchase_records(id),
  payment_record_id INTEGER REFERENCES payment_records(id),
  shipment_id INTEGER REFERENCES shipments(id),
  receiving_report_id INTEGER REFERENCES shipment_receiving_reports(id),
  document_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'GENERATED'
    CHECK (status IN ('DRAFT', 'GENERATED', 'PENDING_SIGNATURE', 'PARTIALLY_SIGNED', 'SIGNED', 'VOID')),
  storage_file_id INTEGER REFERENCES stored_files(id),
  generated_pdf_file_id INTEGER REFERENCES stored_files(id),
  content_hash TEXT NOT NULL,
  pdf_sha256_hash TEXT,
  qr_verification_token TEXT UNIQUE,
  field_values_snapshot_json TEXT NOT NULL DEFAULT '{}',
  rendered_body_snapshot TEXT,
  trigger_stage TEXT,
  is_immutable INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT,
  generated_by INTEGER NOT NULL REFERENCES users(id),
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO documents_v2 (
  id, public_id, document_number, template_id, seller_id, sell_order_id, purchase_record_id,
  document_type, status, storage_file_id, content_hash, generated_by, generated_at, created_at, updated_at
)
SELECT
  id, public_id, document_number, template_id, seller_id, sell_order_id, purchase_record_id,
  document_type, status, storage_file_id, content_hash, generated_by, generated_at, created_at, updated_at
FROM documents;

DROP TABLE documents;
ALTER TABLE documents_v2 RENAME TO documents;
CREATE INDEX IF NOT EXISTS idx_documents_seller ON documents(seller_id, document_type);
CREATE INDEX IF NOT EXISTS idx_documents_order ON documents(sell_order_id);
CREATE INDEX IF NOT EXISTS idx_documents_purchase ON documents(purchase_record_id);
CREATE INDEX IF NOT EXISTS idx_documents_payment ON documents(payment_record_id);
CREATE INDEX IF NOT EXISTS idx_documents_qr_token ON documents(qr_verification_token);

-- 4. Rebuild document_signatures to record exact signed document version, document hash, consent version, provider & audit trail
CREATE TABLE IF NOT EXISTS document_signatures_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  document_version INTEGER NOT NULL DEFAULT 1,
  document_hash TEXT,
  signer_user_id INTEGER NOT NULL REFERENCES users(id),
  signer_role TEXT NOT NULL CHECK (signer_role IN ('SELLER', 'ADMIN', 'WITNESS')),
  signer_identity_ref TEXT,
  signature_method TEXT NOT NULL CHECK (signature_method IN ('OTP_E_SIGN', 'DRAWN_SIGNATURE', 'AADHAAR_ESIGN_REF', 'ADMIN_DIGITAL_SIGN', 'ELECTRONIC_CONSENT')),
  signature_provider TEXT NOT NULL DEFAULT 'INTERNAL_ESIGN_VAULT',
  signature_reference TEXT NOT NULL,
  consent_version TEXT NOT NULL DEFAULT '1.0',
  consent_text_snapshot TEXT,
  ip_address TEXT,
  user_agent TEXT,
  audit_metadata_json TEXT NOT NULL DEFAULT '{}',
  signed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO document_signatures_v2 (
  id, public_id, document_id, signer_user_id, signer_role,
  signature_method, signature_reference, ip_address, user_agent, signed_at
)
SELECT
  id, public_id, document_id, signer_user_id, signer_role,
  signature_method, signature_reference, ip_address, user_agent, signed_at
FROM document_signatures;

DROP TABLE document_signatures;
ALTER TABLE document_signatures_v2 RENAME TO document_signatures;
CREATE INDEX IF NOT EXISTS idx_doc_signatures_doc ON document_signatures(document_id, signed_at);

-- 5. Extend document_consents with consent_version & user_agent
ALTER TABLE document_consents ADD COLUMN consent_version TEXT NOT NULL DEFAULT '1.0';
ALTER TABLE document_consents ADD COLUMN user_agent TEXT;

-- 6. Configurable Transaction Stage Document Generation Rules
CREATE TABLE IF NOT EXISTS document_generation_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  rule_code TEXT NOT NULL UNIQUE,
  document_type TEXT NOT NULL,
  trigger_stage TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  auto_generate INTEGER NOT NULL DEFAULT 1,
  require_signature INTEGER NOT NULL DEFAULT 1,
  blocking_before_next_stage INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_doc_gen_rules_stage ON document_generation_rules(trigger_stage, is_enabled);

INSERT OR IGNORE INTO document_generation_rules (
  public_id, rule_code, document_type, trigger_stage, is_enabled, auto_generate, require_signature, blocking_before_next_stage, description
) VALUES
  ('dgr_seller_decl', 'RULE_SELLER_DECLARATION', 'SELLER_DECLARATION', 'PRE_PURCHASE_CONFIRMATION', 1, 1, 1, 0, 'Generate Seller Ownership & Compliance Declaration before purchase confirmation'),
  ('dgr_seller_indem', 'RULE_SELLER_INDEMNITY', 'SELLER_INDEMNITY_VOUCHER', 'PRE_PURCHASE_COMPLETION', 1, 1, 1, 0, 'Generate Seller Indemnity Voucher before purchase completion'),
  ('dgr_seller_agree', 'RULE_SELLER_AGREEMENT', 'SELLER_AGREEMENT', 'PRE_PURCHASE_CONFIRMATION', 1, 1, 1, 0, 'Generate Seller Agreement & Terms before purchase confirmation'),
  ('dgr_deliv_challan', 'RULE_DELIVERY_CHALLAN', 'DELIVERY_CHALLAN', 'DISPATCH_AUTHORIZED', 1, 1, 0, 0, 'Generate Delivery Challan when seller dispatch is authorized'),
  ('dgr_recv_report', 'RULE_RECEIVING_REPORT', 'DEVICE_RECEIVING_REPORT', 'PHYSICAL_RECEIPT', 1, 1, 0, 0, 'Generate Device Receiving Report after physical arrival verification at checkpoint'),
  ('dgr_purch_receipt', 'RULE_PURCHASE_RECEIPT', 'PURCHASE_RECEIPT', 'PURCHASE_CONFIRMED', 1, 1, 1, 0, 'Generate Official Purchase Receipt after confirmed purchase approval'),
  ('dgr_pay_receipt', 'RULE_PAYMENT_RECEIPT', 'PAYMENT_RECEIPT', 'PAYMENT_RECORDED', 1, 1, 0, 0, 'Generate Payment Receipt after seller payout is completed/recorded'),
  ('dgr_final_stmt', 'RULE_FINAL_STATEMENT', 'FINAL_TRANSACTION_STATEMENT', 'ORDER_COMPLETED', 1, 1, 0, 0, 'Generate Final Transaction Statement on order completion/closure'),
  ('dgr_return_ack', 'RULE_RETURN_ACK', 'DEVICE_RETURN_ACKNOWLEDGEMENT', 'DEVICE_RETURNED', 1, 1, 1, 0, 'Generate Device Return Acknowledgement when rejected device is returned');

-- 7. Seed default official document branding & verification URL base in system_settings
INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, is_public)
VALUES
  (
    'documents.branding',
    '{"companyLegalName":"ReCom Procurement Core Pvt. Ltd.","brandSubtitle":"Authorized Pre-Owned Mobile Procurement Division","gstin":"29AABCR1234M1Z5","cin":"U51909KA2024PTC189042","registeredAddress":"4th Floor, Prestige Tech Bay, Koramangala 4th Block, Bengaluru, Karnataka - 560034","supportEmail":"compliance@recom-procurement.local","authorizedSignatoryLabel":"Authorized Procurement Signatory"}',
    'Official client legal branding printed on generated procurement PDFs',
    0
  ),
  (
    'documents.auto_trigger_enabled',
    'true',
    'Master switch enabling configurable automatic document generation at transaction stages',
    0
  ),
  (
    'documents.consent_version',
    '"2026.1"',
    'Current legal electronic consent text version stored with every document signature',
    1
  );
