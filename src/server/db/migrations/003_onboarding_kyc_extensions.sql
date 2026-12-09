-- Migration 003: Seller Onboarding, Category Profiles, Authorized KYC Provider & Review Extensions

-- 1. seller_profiles extensions (Individual optional DOB & declarations timestamp)
ALTER TABLE seller_profiles ADD COLUMN date_of_birth TEXT;
ALTER TABLE seller_profiles ADD COLUMN declarations_accepted_at TEXT;

-- 2. seller_businesses extensions (Owner/Authorized Rep, business contact, conditional GST applicability)
ALTER TABLE seller_businesses ADD COLUMN owner_name TEXT;
ALTER TABLE seller_businesses ADD COLUMN authorized_rep_name TEXT;
ALTER TABLE seller_businesses ADD COLUMN authorized_rep_designation TEXT;
ALTER TABLE seller_businesses ADD COLUMN authorized_rep_phone TEXT;
ALTER TABLE seller_businesses ADD COLUMN business_contact_phone TEXT;
ALTER TABLE seller_businesses ADD COLUMN business_contact_email TEXT;
ALTER TABLE seller_businesses ADD COLUMN gst_applicable INTEGER NOT NULL DEFAULT 0;

-- 3. seller_bank_accounts extensions (UPI payout option alongside bank account)
ALTER TABLE seller_bank_accounts ADD COLUMN payout_method TEXT NOT NULL DEFAULT 'BANK'
  CHECK (payout_method IN ('BANK', 'UPI'));
ALTER TABLE seller_bank_accounts ADD COLUMN upi_id_masked TEXT;

-- 4. seller_kyc extensions (Authorized provider metadata, failure tracking, manual review fallback)
ALTER TABLE seller_kyc ADD COLUMN provider_name TEXT;
ALTER TABLE seller_kyc ADD COLUMN provider_status TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (provider_status IN ('PENDING', 'VERIFIED_MATCH', 'MISMATCH', 'FAILED', 'UNAVAILABLE', 'MANUAL_FALLBACK'));
ALTER TABLE seller_kyc ADD COLUMN provider_failure_reason TEXT;
ALTER TABLE seller_kyc ADD COLUMN manual_fallback_used INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_seller_documents_seller_status ON seller_documents(seller_id, verification_status);

-- 5. Configurable KYC & onboarding rules in system_settings
INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, is_public) VALUES
  ('kyc.dob_required_for_individual', 'false', 'Whether Individual sellers are required to provide Date of Birth during onboarding', 1),
  ('kyc.allow_manual_review_fallback', 'true', 'Allow fallback to manual compliance document review when automated KYC provider fails or is unavailable', 1),
  ('kyc.provider_timeout_ms', '8000', 'Timeout in milliseconds for external authorized KYC verification provider requests', 0);
