import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { SellerCategory } from '../models/types.ts';
import {
  encryptSensitiveText,
  generatePublicId,
  maskAccountNumber,
  maskAadhaarLast4,
  maskPan,
  maskUpiId,
  sha256Hex,
} from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import {
  AuthorizedHttpKycAdapter,
  assertNoUnauthorizedAadhaarData,
  type IKycProviderAdapter,
  type KycVerificationMethod,
} from './kyc-provider.service.ts';
import { computeKycProgressTracker } from './kyc-tracker.ts';
import { CommunicationService } from './communication.service.ts';
import { SettingsService } from './settings.service.ts';

export class SellerService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly kycAdapter: IKycProviderAdapter;
  private readonly communication: CommunicationService;

  constructor(
    db: AppDatabase,
    config: AppConfig,
    customKycAdapter?: IKycProviderAdapter,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.config = config;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.communication = communication || new CommunicationService(db, config);
    this.kycAdapter =
      customKycAdapter ||
      new AuthorizedHttpKycAdapter(
        config,
        this.settings.getNumber('kyc.provider_timeout_ms', 8000)
      );
  }

  getSellerProfileByUserId(userId: number) {
    const profile = this.db
      .prepare(`
        SELECT sp.id, sp.public_id AS publicId, sp.seller_category AS sellerCategory,
               sp.requested_category AS requestedCategory,
               sp.category_change_status AS categoryChangeStatus,
               sp.full_name AS fullName, sp.display_name AS displayName,
               sp.alternate_phone AS alternatePhone, sp.pan_masked AS panMasked,
               sp.date_of_birth AS dateOfBirth,
               sp.declarations_accepted_at AS declarationsAcceptedAt,
               sp.onboarding_status AS onboardingStatus, sp.kyc_status AS kycStatus,
               sp.created_at AS createdAt, sp.updated_at AS updatedAt,
               u.mobile_number AS mobileNumber, u.email, u.account_status AS accountStatus
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        WHERE sp.user_id = ? AND sp.deleted_at IS NULL
      `)
      .get(userId) as Record<string, unknown> | undefined;

    if (!profile) {
      throw new ApiError(404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile not found');
    }

    const sellerId = Number(profile.id);

    const bizRow = this.db
      .prepare(`
        SELECT public_id AS publicId, business_name AS businessName, legal_entity_name AS legalEntityName,
               business_type AS businessType, gst_applicable AS gstApplicable,
               gstin, shop_license_number AS shopLicenseNumber,
               trade_registration_no AS tradeRegistrationNo, established_year AS establishedYear,
               monthly_volume_estimate AS monthlyVolumeEstimate,
               owner_name AS ownerName, authorized_rep_name AS authorizedRepName,
               authorized_rep_designation AS authorizedRepDesignation,
               authorized_rep_phone AS authorizedRepPhone,
               business_contact_phone AS businessContactPhone,
               business_contact_email AS businessContactEmail,
               verification_status AS verificationStatus
        FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL
      `)
      .get(sellerId) as Record<string, unknown> | undefined;

    const business = bizRow
      ? { ...bizRow, gstApplicable: Number(bizRow.gstApplicable) === 1 }
      : null;

    const addresses = this.db
      .prepare(`
        SELECT public_id AS publicId, address_type AS addressType, line1, line2, landmark,
               city, district, state, pincode, is_primary AS isPrimary
        FROM seller_addresses WHERE seller_id = ? AND deleted_at IS NULL
      `)
      .all(sellerId);

    const declarations = this.db
      .prepare(`
        SELECT public_id AS publicId, consent_type AS consentType, consent_version AS consentVersion,
               accepted, accepted_at AS acceptedAt
        FROM seller_consents
        WHERE seller_id = ? AND revoked_at IS NULL
        ORDER BY id DESC
      `)
      .all(sellerId);

    const kycProgress = computeKycProgressTracker(this.db, sellerId);
    const { id: _id, ...publicProfile } = profile;

    return {
      ...publicProfile,
      dobRequired: kycProgress.dobRequired,
      declarationsAccepted: Boolean(profile.declarationsAcceptedAt),
      kycProgressStage: kycProgress.currentStage,
      kycProgress,
      business,
      addresses,
      declarations,
    };
  }

  updateSellerProfile(
    userId: number,
    sellerId: number,
    input: {
      fullName?: string;
      displayName?: string;
      alternatePhone?: string;
      dateOfBirth?: string;
      panNumber?: string;
      declarationsAccepted?: boolean;
      declarationVersion?: string;
      business?: {
        businessName: string;
        legalEntityName?: string;
        businessType: 'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PVT_LTD' | 'UNREGISTERED_SHOP';
        gstApplicable?: boolean;
        gstin?: string;
        shopLicenseNumber?: string;
        tradeRegistrationNo?: string;
        establishedYear?: number;
        monthlyVolumeEstimate?: number;
        ownerName?: string;
        authorizedRepName?: string;
        authorizedRepDesignation?: string;
        authorizedRepPhone?: string;
        businessContactPhone?: string;
        businessContactEmail?: string;
      };
    },
    meta?: { ipAddress?: string; userAgent?: string }
  ) {
    const existing = this.db
      .prepare('SELECT * FROM seller_profiles WHERE id = ? AND deleted_at IS NULL')
      .get(sellerId) as
      | {
          id: number;
          public_id: string;
          seller_category: SellerCategory;
          full_name: string;
          date_of_birth: string | null;
        }
      | undefined;

    if (!existing) {
      throw new ApiError(404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile not found');
    }

    const dobRequired =
      existing.seller_category === 'INDIVIDUAL' &&
      this.settings.getBoolean('kyc.dob_required_for_individual', false);

    if (dobRequired && !input.dateOfBirth && !existing.date_of_birth) {
      throw new ApiError(400, 'DOB_REQUIRED', 'Date of birth is required by compliance settings');
    }

    // Category-specific validation rules (GSTIN strictly conditional on applicability)
    if (input.business) {
      if (existing.seller_category === 'INDIVIDUAL') {
        throw new ApiError(
          400,
          'CATEGORY_BUSINESS_NOT_ALLOWED',
          'Individual sellers cannot register business profiles without requesting SHOP or BULK category upgrade'
        );
      }

      const gstApplicable =
        input.business.gstApplicable !== undefined
          ? input.business.gstApplicable
          : Boolean(input.business.gstin);

      if (gstApplicable && !input.business.gstin) {
        throw new ApiError(
          400,
          'GSTIN_REQUIRED_WHEN_APPLICABLE',
          'GSTIN is required when GST registration is marked applicable'
        );
      }

      if (
        existing.seller_category === 'SHOP' &&
        input.business.gstApplicable === undefined &&
        input.business.businessType !== 'UNREGISTERED_SHOP' &&
        !input.business.shopLicenseNumber &&
        !input.business.gstin &&
        !input.business.tradeRegistrationNo
      ) {
        throw new ApiError(
          400,
          'SHOP_DOC_REQUIRED',
          'Shop owners must provide a shop license / trade registration number, GSTIN, or mark GST as not applicable'
        );
      }
    }

    this.db.transaction(() => {
      const panMasked = input.panNumber ? maskPan(input.panNumber) : undefined;
      this.db
        .prepare(`
          UPDATE seller_profiles
          SET full_name = COALESCE(?, full_name),
              display_name = COALESCE(?, display_name),
              alternate_phone = COALESCE(?, alternate_phone),
              date_of_birth = COALESCE(?, date_of_birth),
              pan_masked = COALESCE(?, pan_masked),
              declarations_accepted_at = CASE WHEN ? = 1 THEN COALESCE(declarations_accepted_at, datetime('now')) ELSE declarations_accepted_at END,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          input.fullName ?? null,
          input.displayName ?? null,
          input.alternatePhone ?? null,
          input.dateOfBirth ?? null,
          panMasked ?? null,
          input.declarationsAccepted ? 1 : 0,
          userId,
          sellerId
        );

      if (input.declarationsAccepted) {
        this.recordRequiredDeclarations(
          userId,
          sellerId,
          input.declarationVersion || 'v1.0',
          meta
        );
      }

      if (input.business) {
        const gstApplicableFlag =
          input.business.gstApplicable !== undefined
            ? input.business.gstApplicable
              ? 1
              : 0
            : input.business.gstin
              ? 1
              : 0;
        const normalizedGstin =
          gstApplicableFlag === 1 && input.business.gstin
            ? input.business.gstin.toUpperCase()
            : null;

        const existingBiz = this.db
          .prepare('SELECT id FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL')
          .get(sellerId) as { id: number } | undefined;

        if (existingBiz) {
          this.db
            .prepare(`
              UPDATE seller_businesses
              SET business_name = ?, legal_entity_name = ?, business_type = ?,
                  gst_applicable = ?, gstin = ?, shop_license_number = ?,
                  trade_registration_no = ?, established_year = ?, monthly_volume_estimate = ?,
                  owner_name = ?, authorized_rep_name = ?, authorized_rep_designation = ?,
                  authorized_rep_phone = ?, business_contact_phone = ?, business_contact_email = ?,
                  updated_by = ?, updated_at = datetime('now')
              WHERE id = ?
            `)
            .run(
              input.business.businessName,
              input.business.legalEntityName ?? null,
              input.business.businessType,
              gstApplicableFlag,
              normalizedGstin,
              input.business.shopLicenseNumber ?? null,
              input.business.tradeRegistrationNo ?? null,
              input.business.establishedYear ?? null,
              input.business.monthlyVolumeEstimate ?? null,
              input.business.ownerName ?? null,
              input.business.authorizedRepName ?? null,
              input.business.authorizedRepDesignation ?? null,
              input.business.authorizedRepPhone ?? null,
              input.business.businessContactPhone ?? null,
              input.business.businessContactEmail ?? null,
              userId,
              existingBiz.id
            );
        } else {
          this.db
            .prepare(`
              INSERT INTO seller_businesses (
                public_id, seller_id, business_name, legal_entity_name, business_type,
                gst_applicable, gstin, shop_license_number, trade_registration_no,
                established_year, monthly_volume_estimate,
                owner_name, authorized_rep_name, authorized_rep_designation,
                authorized_rep_phone, business_contact_phone, business_contact_email,
                created_by, updated_by
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .run(
              generatePublicId('biz'),
              sellerId,
              input.business.businessName,
              input.business.legalEntityName ?? null,
              input.business.businessType,
              gstApplicableFlag,
              normalizedGstin,
              input.business.shopLicenseNumber ?? null,
              input.business.tradeRegistrationNo ?? null,
              input.business.establishedYear ?? null,
              input.business.monthlyVolumeEstimate ?? null,
              input.business.ownerName ?? null,
              input.business.authorizedRepName ?? null,
              input.business.authorizedRepDesignation ?? null,
              input.business.authorizedRepPhone ?? null,
              input.business.businessContactPhone ?? null,
              input.business.businessContactEmail ?? null,
              userId,
              userId
            );
        }
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'SELLER_PROFILE_UPDATED',
        entityType: 'seller_profiles',
        entityId: existing.public_id,
        before: { fullName: existing.full_name },
        after: {
          fullName: input.fullName,
          hasBusiness: Boolean(input.business),
          declarationsAccepted: Boolean(input.declarationsAccepted),
        },
      });
    })();

    return this.getSellerProfileByUserId(userId);
  }

  private recordRequiredDeclarations(
    userId: number,
    sellerId: number,
    version: string,
    meta?: { ipAddress?: string; userAgent?: string }
  ) {
    const declarations: Array<{
      type: 'TERMS_OF_SERVICE' | 'DEVICE_OWNERSHIP_CONSENT' | 'PAYOUT_TERMS';
      text: string;
    }> = [
      {
        type: 'TERMS_OF_SERVICE',
        text: 'I confirm all seller profile details are accurate and comply with ReCom Procurement Terms.',
      },
      {
        type: 'DEVICE_OWNERSHIP_CONSENT',
        text: 'I declare that any mobile device submitted for sale is legally owned or authorized for trade.',
      },
      {
        type: 'PAYOUT_TERMS',
        text: 'I authorize procurement payouts solely to my verified bank account or UPI handle.',
      },
    ];

    for (const d of declarations) {
      this.db
        .prepare(`
          INSERT INTO seller_consents (
            public_id, seller_id, user_id, consent_type, consent_version,
            consent_text_hash, accepted, ip_address, user_agent
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
        `)
        .run(
          generatePublicId('cns'),
          sellerId,
          userId,
          d.type,
          version,
          sha256Hex(d.text),
          meta?.ipAddress ?? null,
          meta?.userAgent ?? null
        );
    }
  }

  acceptDeclarations(
    userId: number,
    sellerId: number,
    input: { version?: string; accepted: boolean },
    meta?: { ipAddress?: string; userAgent?: string }
  ) {
    if (!input.accepted) {
      throw new ApiError(400, 'DECLARATION_REQUIRED', 'Seller declarations must be accepted to continue onboarding');
    }

    const seller = this.db
      .prepare('SELECT public_id FROM seller_profiles WHERE id = ? AND deleted_at IS NULL')
      .get(sellerId) as { public_id: string } | undefined;

    if (!seller) {
      throw new ApiError(404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile not found');
    }

    this.db.transaction(() => {
      this.recordRequiredDeclarations(userId, sellerId, input.version || 'v1.0', meta);
      this.db
        .prepare("UPDATE seller_profiles SET declarations_accepted_at = COALESCE(declarations_accepted_at, datetime('now')), updated_by = ?, updated_at = datetime('now') WHERE id = ?")
        .run(userId, sellerId);
      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'SELLER_DECLARATIONS_ACCEPTED',
        entityType: 'seller_profiles',
        entityId: seller.public_id,
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    })();

    return this.getSellerProfileByUserId(userId);
  }

  addAddress(
    userId: number,
    sellerId: number,
    input: {
      addressType: 'RESIDENTIAL' | 'SHOP' | 'WAREHOUSE' | 'PICKUP';
      line1: string;
      line2?: string;
      landmark?: string;
      city: string;
      district?: string;
      state: string;
      pincode: string;
      isPrimary?: boolean;
    }
  ) {
    const publicId = generatePublicId('adr');
    this.db.transaction(() => {
      if (input.isPrimary) {
        this.db
          .prepare('UPDATE seller_addresses SET is_primary = 0 WHERE seller_id = ?')
          .run(sellerId);
      }
      this.db
        .prepare(`
          INSERT INTO seller_addresses (
            public_id, seller_id, address_type, line1, line2, landmark,
            city, district, state, pincode, is_primary, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          publicId,
          sellerId,
          input.addressType,
          input.line1,
          input.line2 ?? null,
          input.landmark ?? null,
          input.city,
          input.district ?? null,
          input.state,
          input.pincode,
          input.isPrimary ? 1 : 0,
          userId,
          userId
        );
    })();
    return { publicId, ...input };
  }

  requestCategoryChange(userId: number, sellerId: number, requestedCategory: SellerCategory, reason: string) {
    const seller = this.db
      .prepare('SELECT public_id, seller_category FROM seller_profiles WHERE id = ?')
      .get(sellerId) as { public_id: string; seller_category: SellerCategory };

    if (seller.seller_category === requestedCategory) {
      throw new ApiError(400, 'SAME_CATEGORY', 'Seller already belongs to the requested category');
    }

    this.db
      .prepare(`
        UPDATE seller_profiles
        SET requested_category = ?, category_change_status = 'PENDING',
            category_change_reason = ?, updated_by = ?, updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(requestedCategory, reason, userId, sellerId);

    this.audit.record({
      actorUserId: userId,
      actorType: 'SELLER',
      action: 'SELLER_CATEGORY_CHANGE_REQUESTED',
      entityType: 'seller_profiles',
      entityId: seller.public_id,
      before: { sellerCategory: seller.seller_category },
      after: { requestedCategory, reason },
    });

    return { sellerPublicId: seller.public_id, requestedCategory, status: 'PENDING' };
  }

  approveCategoryChange(
    adminUserId: number,
    sellerPublicId: string,
    decision: 'APPROVED' | 'REJECTED',
    remarks?: string
  ) {
    const seller = this.db
      .prepare('SELECT id, public_id, seller_category, requested_category, category_change_status FROM seller_profiles WHERE public_id = ?')
      .get(sellerPublicId) as
      | {
          id: number;
          public_id: string;
          seller_category: SellerCategory;
          requested_category: SellerCategory | null;
          category_change_status: string;
        }
      | undefined;

    if (!seller) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller not found');
    }
    if (seller.category_change_status !== 'PENDING' || !seller.requested_category) {
      throw new ApiError(400, 'NO_PENDING_CATEGORY_CHANGE', 'No pending category change request exists');
    }

    this.db.transaction(() => {
      if (decision === 'APPROVED') {
        this.db
          .prepare(`
            UPDATE seller_profiles
            SET seller_category = ?, requested_category = NULL,
                category_change_status = 'APPROVED', updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(seller.requested_category, adminUserId, seller.id);
      } else {
        this.db
          .prepare(`
            UPDATE seller_profiles
            SET category_change_status = 'REJECTED', category_change_reason = COALESCE(?, category_change_reason),
                updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(remarks ?? null, adminUserId, seller.id);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: `SELLER_CATEGORY_CHANGE_${decision}`,
        entityType: 'seller_profiles',
        entityId: seller.public_id,
        before: { sellerCategory: seller.seller_category, requestedCategory: seller.requested_category },
        after: { decision, remarks },
      });
    })();

    return { sellerPublicId: seller.public_id, decision };
  }

  /**
   * Integration-ready KYC verification request:
   * Captures consent, invokes authorized provider gateway, stores masked extract & reference,
   * handles provider failure gracefully, and supports manual compliance fallback.
   */
  async initiateAuthorizedKyc(
    userId: number,
    sellerId: number,
    input: {
      kycMethod: KycVerificationMethod;
      aadhaarLast4?: string;
      panNumber?: string;
      gstinVerified?: string;
      digilockerAuthCode?: string;
      consentAccepted: boolean;
      consentText: string;
      consentVersion: string;
      fallbackToManualOnFailure?: boolean;
    },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    assertNoUnauthorizedAadhaarData(input as unknown as Record<string, unknown>);

    if (!input.consentAccepted) {
      throw new ApiError(400, 'KYC_CONSENT_REQUIRED', 'Explicit seller consent is required before KYC verification');
    }
    if (input.aadhaarLast4 && !/^\d{4}$/.test(input.aadhaarLast4)) {
      throw new ApiError(400, 'INVALID_AADHAAR_LAST4', 'Only the last 4 digits of Aadhaar may be referenced');
    }

    const seller = this.db
      .prepare('SELECT id, public_id, seller_category, full_name FROM seller_profiles WHERE id = ? AND deleted_at IS NULL')
      .get(sellerId) as { id: number; public_id: string; seller_category: SellerCategory; full_name: string } | undefined;

    if (!seller) {
      throw new ApiError(404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile not found');
    }

    const biz = this.db
      .prepare('SELECT gst_applicable, gstin FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL')
      .get(sellerId) as { gst_applicable: number; gstin: string | null } | undefined;

    const effectiveGstin = input.gstinVerified || biz?.gstin || undefined;

    if (biz?.gst_applicable === 1 && !effectiveGstin) {
      throw new ApiError(400, 'GSTIN_REQUIRED_WHEN_APPLICABLE', 'GSTIN is required because GST registration is marked applicable');
    }

    const consentPublicId = generatePublicId('cns');
    const consentId = this.db.transaction(() => {
      const consentRes = this.db
        .prepare(`
          INSERT INTO seller_consents (
            public_id, seller_id, user_id, consent_type, consent_version,
            consent_text_hash, accepted, ip_address, user_agent
          ) VALUES (?, ?, ?, 'KYC_VERIFICATION_CONSENT', ?, ?, 1, ?, ?)
        `)
        .run(
          consentPublicId,
          sellerId,
          userId,
          input.consentVersion,
          sha256Hex(input.consentText),
          meta.ipAddress ?? null,
          meta.userAgent ?? null
        );
      return Number(consentRes.lastInsertRowid);
    })();

    const providerResult = await this.kycAdapter.verify({
      sellerPublicId: seller.public_id,
      sellerCategory: seller.seller_category,
      fullName: seller.full_name,
      kycMethod: input.kycMethod,
      panNumber: input.panNumber,
      gstin: effectiveGstin,
      aadhaarLast4: input.aadhaarLast4,
      digilockerAuthCode: input.digilockerAuthCode,
      consentReference: consentPublicId,
    });

    const allowFallback = this.settings.getBoolean('kyc.allow_manual_review_fallback', true);
    const docsCount = (
      this.db
        .prepare('SELECT COUNT(*) AS cnt FROM seller_documents WHERE seller_id = ? AND deleted_at IS NULL')
        .get(sellerId) as { cnt: number }
    ).cnt;

    const useFallback =
      !providerResult.ok &&
      Boolean(input.fallbackToManualOnFailure) &&
      allowFallback &&
      docsCount > 0;

    const finalMethod: KycVerificationMethod = useFallback ? 'MANUAL_DOCUMENT_REVIEW' : input.kycMethod;
    const finalProviderStatus = useFallback ? 'MANUAL_FALLBACK' : providerResult.providerStatus;
    const manualFallbackUsed = useFallback || input.kycMethod === 'MANUAL_DOCUMENT_REVIEW' ? 1 : 0;

    // Never auto-verify KYC solely from automated check or uploaded docs; compliance queue / review finalizes VERIFIED
    const submissionActive = providerResult.ok || useFallback;
    const kycPublicId = generatePublicId('kyc');
    const panMasked = input.panNumber ? maskPan(input.panNumber) : null;

    this.db.transaction(() => {
      const kycInsert = this.db
        .prepare(`
          INSERT INTO seller_kyc (
            public_id, seller_id, kyc_method, verification_reference,
            aadhaar_last4_masked, pan_number_masked, gstin_verified,
            consent_id, status, provider_name, provider_status,
            provider_failure_reason, manual_fallback_used,
            provider_response_summary_json, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          kycPublicId,
          sellerId,
          finalMethod,
          providerResult.verificationReference,
          input.aadhaarLast4 ? maskAadhaarLast4(input.aadhaarLast4) : null,
          panMasked,
          effectiveGstin ? effectiveGstin.toUpperCase() : null,
          consentId,
          providerResult.providerName,
          finalProviderStatus,
          providerResult.failureReason ?? null,
          manualFallbackUsed,
          JSON.stringify(providerResult.maskedSummary),
          userId,
          userId
        );

      const sellerKycId = Number(kycInsert.lastInsertRowid);

      if (panMasked) {
        this.db
          .prepare("UPDATE seller_profiles SET pan_masked = COALESCE(pan_masked, ?), updated_at = datetime('now') WHERE id = ?")
          .run(panMasked, sellerId);
      }

      if (submissionActive) {
        this.db
          .prepare("UPDATE seller_profiles SET kyc_status = 'PENDING_REVIEW', onboarding_status = 'PENDING_REVIEW', updated_at = datetime('now') WHERE id = ?")
          .run(sellerId);
      }

      this.db
        .prepare(`
          INSERT INTO kyc_review_history (public_id, seller_kyc_id, action, previous_status, new_status, remarks, reviewed_by)
          VALUES (?, ?, 'SUBMITTED', 'NOT_SUBMITTED', 'PENDING_REVIEW', ?, ?)
        `)
        .run(
          generatePublicId('krh'),
          sellerKycId,
          useFallback
            ? `Provider check (${providerResult.failureCode}) fell back to manual document review`
            : providerResult.ok
              ? `Submitted via ${finalMethod} (${finalProviderStatus})`
              : `Provider check failed (${providerResult.failureCode || 'FAILED'}): ${providerResult.failureReason || 'Verification failed'}`,
          userId
        );

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: providerResult.ok ? 'KYC_PROVIDER_VERIFICATION_SUBMITTED' : 'KYC_PROVIDER_VERIFICATION_FAILED',
        entityType: 'seller_kyc',
        entityId: kycPublicId,
        after: {
          kycMethod: finalMethod,
          providerName: providerResult.providerName,
          providerStatus: finalProviderStatus,
          manualFallbackUsed: manualFallbackUsed === 1,
          verificationReference: providerResult.verificationReference,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    })();

    if (submissionActive) {
      this.communication.notifyEvent({
        userId,
        eventType: 'KYC_SUBMITTED',
        category: 'KYC',
        title: 'KYC Submitted for Review',
        body: `Your KYC verification (${finalMethod.replaceAll('_', ' ')}) has been submitted and queued for compliance review.`,
        referenceType: 'seller_kyc',
        referenceId: kycPublicId,
      });
      this.communication.notifyActiveAdmins({
        eventType: 'KYC_SUBMITTED',
        category: 'KYC',
        title: `New KYC Submission: ${seller.full_name}`,
        body: `${seller.seller_category} seller submitted KYC (${finalMethod}) for compliance review.`,
        referenceType: 'seller_kyc',
        referenceId: kycPublicId,
      });
    }

    const progress = computeKycProgressTracker(this.db, sellerId);

    return {
      kycPublicId,
      consentPublicId,
      kycMethod: finalMethod,
      verificationReference: providerResult.verificationReference,
      providerName: providerResult.providerName,
      providerStatus: finalProviderStatus,
      providerSuccess: providerResult.ok,
      failureCode: providerResult.failureCode ?? null,
      failureReason: providerResult.failureReason ?? null,
      manualFallbackUsed: manualFallbackUsed === 1,
      manualFallbackEligible: progress.manualFallbackEligible,
      status: submissionActive ? 'PENDING_REVIEW' : 'INCOMPLETE',
      kycProgressStage: progress.currentStage,
    };
  }

  requestManualReviewFallback(
    userId: number,
    sellerId: number,
    input: {
      consentText?: string;
      consentVersion?: string;
      remarks?: string;
    },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    if (!this.settings.getBoolean('kyc.allow_manual_review_fallback', true)) {
      throw new ApiError(403, 'MANUAL_FALLBACK_DISABLED', 'Manual document review fallback is disabled by system policy');
    }

    const docsRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM seller_documents WHERE seller_id = ? AND deleted_at IS NULL')
      .get(sellerId) as { cnt: number };

    if (docsRow.cnt === 0) {
      throw new ApiError(
        400,
        'KYC_DOCUMENTS_REQUIRED',
        'Upload at least one supporting identity or business document before requesting manual compliance review'
      );
    }

    const seller = this.db
      .prepare('SELECT public_id, pan_masked FROM seller_profiles WHERE id = ? AND deleted_at IS NULL')
      .get(sellerId) as { public_id: string; pan_masked: string | null } | undefined;

    if (!seller) {
      throw new ApiError(404, 'SELLER_PROFILE_NOT_FOUND', 'Seller profile not found');
    }

    const latestKyc = this.db
      .prepare('SELECT id, public_id, status FROM seller_kyc WHERE seller_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(sellerId) as { id: number; public_id: string; status: string } | undefined;

    let resultKycPublicId = '';

    this.db.transaction(() => {
      if (latestKyc && latestKyc.status !== 'VERIFIED') {
        resultKycPublicId = latestKyc.public_id;
        this.db
          .prepare(`
            UPDATE seller_kyc
            SET kyc_method = 'MANUAL_DOCUMENT_REVIEW',
                provider_name = 'MANUAL_REVIEW_FALLBACK',
                provider_status = 'MANUAL_FALLBACK',
                manual_fallback_used = 1,
                status = 'PENDING_REVIEW',
                updated_by = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(userId, latestKyc.id);

        this.db
          .prepare(`
            INSERT INTO kyc_review_history (public_id, seller_kyc_id, action, previous_status, new_status, remarks, reviewed_by)
            VALUES (?, ?, 'SUBMITTED', ?, 'PENDING_REVIEW', ?, ?)
          `)
          .run(
            generatePublicId('krh'),
            latestKyc.id,
            latestKyc.status,
            input.remarks || 'Seller opted for manual compliance document review fallback',
            userId
          );
      } else {
        const consentPublicId = generatePublicId('cns');
        const consentText =
          input.consentText ||
          'I authorize manual compliance review of my uploaded KYC documents and masked identifiers.';
        const consentRes = this.db
          .prepare(`
            INSERT INTO seller_consents (
              public_id, seller_id, user_id, consent_type, consent_version,
              consent_text_hash, accepted, ip_address, user_agent
            ) VALUES (?, ?, ?, 'KYC_VERIFICATION_CONSENT', ?, ?, 1, ?, ?)
          `)
          .run(
            consentPublicId,
            sellerId,
            userId,
            input.consentVersion || 'v1.0',
            sha256Hex(consentText),
            meta.ipAddress ?? null,
            meta.userAgent ?? null
          );

        resultKycPublicId = generatePublicId('kyc');
        const ref = `MREV-${Date.now().toString(36).toUpperCase()}`;
        const kycRes = this.db
          .prepare(`
            INSERT INTO seller_kyc (
              public_id, seller_id, kyc_method, verification_reference,
              pan_number_masked, consent_id, status,
              provider_name, provider_status, manual_fallback_used,
              provider_response_summary_json, created_by, updated_by
            ) VALUES (?, ?, 'MANUAL_DOCUMENT_REVIEW', ?, ?, ?, 'PENDING_REVIEW', 'MANUAL_REVIEW_FALLBACK', 'MANUAL_FALLBACK', 1, ?, ?, ?)
          `)
          .run(
            resultKycPublicId,
            sellerId,
            ref,
            seller.pan_masked,
            Number(consentRes.lastInsertRowid),
            JSON.stringify({ mode: 'MANUAL_DOCUMENT_REVIEW', remarks: input.remarks ?? null }),
            userId,
            userId
          );

        this.db
          .prepare(`
            INSERT INTO kyc_review_history (public_id, seller_kyc_id, action, previous_status, new_status, remarks, reviewed_by)
            VALUES (?, ?, 'SUBMITTED', 'NOT_SUBMITTED', 'PENDING_REVIEW', ?, ?)
          `)
          .run(
            generatePublicId('krh'),
            Number(kycRes.lastInsertRowid),
            input.remarks || 'Submitted for manual compliance document review',
            userId
          );
      }

      this.db
        .prepare("UPDATE seller_profiles SET kyc_status = 'PENDING_REVIEW', onboarding_status = 'PENDING_REVIEW', updated_at = datetime('now') WHERE id = ?")
        .run(sellerId);

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'KYC_MANUAL_FALLBACK_REQUESTED',
        entityType: 'seller_kyc',
        entityId: resultKycPublicId,
        after: { manualFallbackUsed: true, remarks: input.remarks ?? null },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    })();

    this.communication.notifyEvent({
      userId,
      eventType: 'KYC_SUBMITTED',
      category: 'KYC',
      title: 'KYC Submitted for Manual Compliance Review',
      body: 'Your KYC documents have been submitted for manual compliance review.',
      referenceType: 'seller_kyc',
      referenceId: resultKycPublicId,
    });
    this.communication.notifyActiveAdmins({
      eventType: 'KYC_SUBMITTED',
      category: 'KYC',
      title: 'Manual KYC Review Requested',
      body: `Seller submitted KYC ${resultKycPublicId} for manual document compliance review.`,
      referenceType: 'seller_kyc',
      referenceId: resultKycPublicId,
    });

    const progress = computeKycProgressTracker(this.db, sellerId);
    return {
      kycPublicId: resultKycPublicId,
      status: 'PENDING_REVIEW',
      providerStatus: 'MANUAL_FALLBACK',
      manualFallbackUsed: true,
      kycProgressStage: progress.currentStage,
    };
  }

  submitKyc(
    userId: number,
    sellerId: number,
    input: {
      kycMethod: KycVerificationMethod;
      verificationReference: string;
      aadhaarLast4?: string;
      panNumber?: string;
      gstinVerified?: string;
      consentText: string;
      consentVersion: string;
    },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    assertNoUnauthorizedAadhaarData(input as unknown as Record<string, unknown>);

    if (input.aadhaarLast4 && !/^\d{4}$/.test(input.aadhaarLast4)) {
      throw new ApiError(400, 'INVALID_AADHAAR_LAST4', 'Only the last 4 digits of Aadhaar may be referenced');
    }

    const seller = this.db
      .prepare('SELECT id, public_id, seller_category FROM seller_profiles WHERE id = ?')
      .get(sellerId) as { id: number; public_id: string; seller_category: SellerCategory };

    const biz = this.db
      .prepare('SELECT gst_applicable, gstin FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL')
      .get(sellerId) as { gst_applicable: number; gstin: string | null } | undefined;

    const effectiveGstin = input.gstinVerified || biz?.gstin || undefined;

    if (biz?.gst_applicable === 1 && !effectiveGstin) {
      throw new ApiError(
        400,
        'GSTIN_REQUIRED_WHEN_APPLICABLE',
        'GSTIN is required because GST registration is marked applicable for this business'
      );
    }

    const kycPublicId = generatePublicId('kyc');
    const consentPublicId = generatePublicId('cns');
    const panMasked = input.panNumber ? maskPan(input.panNumber) : null;
    const providerName =
      input.kycMethod === 'MANUAL_DOCUMENT_REVIEW'
        ? 'MANUAL_REVIEW_FALLBACK'
        : input.kycMethod;
    const providerStatus =
      input.kycMethod === 'MANUAL_DOCUMENT_REVIEW' ? 'MANUAL_FALLBACK' : 'PENDING';
    const manualFallbackUsed = input.kycMethod === 'MANUAL_DOCUMENT_REVIEW' ? 1 : 0;

    this.db.transaction(() => {
      const consentRes = this.db
        .prepare(`
          INSERT INTO seller_consents (
            public_id, seller_id, user_id, consent_type, consent_version,
            consent_text_hash, accepted, ip_address, user_agent
          ) VALUES (?, ?, ?, 'KYC_VERIFICATION_CONSENT', ?, ?, 1, ?, ?)
        `)
        .run(
          consentPublicId,
          sellerId,
          userId,
          input.consentVersion,
          sha256Hex(input.consentText),
          meta.ipAddress ?? null,
          meta.userAgent ?? null
        );

      const consentId = Number(consentRes.lastInsertRowid);

      this.db
        .prepare(`
          INSERT INTO seller_kyc (
            public_id, seller_id, kyc_method, verification_reference,
            aadhaar_last4_masked, pan_number_masked, gstin_verified,
            consent_id, status, provider_name, provider_status,
            manual_fallback_used, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?, ?, ?, ?, ?)
        `)
        .run(
          kycPublicId,
          sellerId,
          input.kycMethod,
          input.verificationReference,
          input.aadhaarLast4 ? maskAadhaarLast4(input.aadhaarLast4) : null,
          panMasked,
          effectiveGstin ? effectiveGstin.toUpperCase() : null,
          consentId,
          providerName,
          providerStatus,
          manualFallbackUsed,
          userId,
          userId
        );

      if (panMasked) {
        this.db
          .prepare("UPDATE seller_profiles SET pan_masked = COALESCE(pan_masked, ?), updated_at = datetime('now') WHERE id = ?")
          .run(panMasked, sellerId);
      }

      this.db
        .prepare("UPDATE seller_profiles SET kyc_status = 'PENDING_REVIEW', onboarding_status = 'PENDING_REVIEW', updated_at = datetime('now') WHERE id = ?")
        .run(sellerId);

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'KYC_SUBMITTED',
        entityType: 'seller_kyc',
        entityId: kycPublicId,
        after: {
          kycMethod: input.kycMethod,
          verificationReference: input.verificationReference,
          sellerCategory: seller.seller_category,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    })();

    this.communication.notifyEvent({
      userId,
      eventType: 'KYC_SUBMITTED',
      category: 'KYC',
      title: 'KYC Submitted for Review',
      body: `Your KYC submission (${input.kycMethod.replaceAll('_', ' ')}) is under compliance review.`,
      referenceType: 'seller_kyc',
      referenceId: kycPublicId,
    });
    this.communication.notifyActiveAdmins({
      eventType: 'KYC_SUBMITTED',
      category: 'KYC',
      title: `New KYC Submission (${seller.seller_category})`,
      body: `Seller KYC ${kycPublicId} is ready for compliance review.`,
      referenceType: 'seller_kyc',
      referenceId: kycPublicId,
    });

    return {
      kycPublicId,
      consentPublicId,
      status: 'PENDING_REVIEW',
    };
  }

  reviewKyc(
    adminUserId: number,
    kycPublicId: string,
    decision: 'VERIFIED' | 'REJECTED',
    rejectionReason?: string
  ) {
    const kyc = this.db
      .prepare('SELECT id, seller_id, status FROM seller_kyc WHERE public_id = ? AND deleted_at IS NULL')
      .get(kycPublicId) as { id: number; seller_id: number; status: string } | undefined;

    if (!kyc) {
      throw new ApiError(404, 'KYC_NOT_FOUND', 'KYC submission not found');
    }

    if (decision === 'REJECTED' && !rejectionReason) {
      throw new ApiError(400, 'REJECTION_REASON_REQUIRED', 'Rejection reason is required when rejecting KYC');
    }

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE seller_kyc
          SET status = ?, verified_by = ?, verified_at = datetime('now'),
              rejection_reason = ?, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(decision, adminUserId, rejectionReason ?? null, adminUserId, kyc.id);

      const onboardingStatus = decision === 'VERIFIED' ? 'APPROVED' : 'REJECTED';
      this.db
        .prepare(`
          UPDATE seller_profiles
          SET kyc_status = ?, onboarding_status = ?, approved_by = ?,
              approved_at = CASE WHEN ? = 'VERIFIED' THEN datetime('now') ELSE approved_at END,
              updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(decision, onboardingStatus, adminUserId, decision, adminUserId, kyc.seller_id);

      this.db
        .prepare(`
          INSERT INTO kyc_review_history (public_id, seller_kyc_id, action, previous_status, new_status, remarks, reviewed_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          generatePublicId('krh'),
          kyc.id,
          decision,
          kyc.status,
          decision,
          rejectionReason ?? null,
          adminUserId
        );

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: `KYC_${decision}`,
        entityType: 'seller_kyc',
        entityId: kycPublicId,
        before: { status: kyc.status },
        after: { status: decision, rejectionReason },
      });
    })();

    const kycOwner = this.db
      .prepare('SELECT user_id FROM seller_profiles WHERE id = ?')
      .get(kyc.seller_id) as { user_id: number } | undefined;

    if (kycOwner) {
      this.communication.notifyEvent({
        userId: kycOwner.user_id,
        eventType: decision === 'VERIFIED' ? 'KYC_APPROVED' : 'KYC_REJECTED',
        category: 'KYC',
        title: decision === 'VERIFIED' ? 'KYC Verified & Approved' : 'KYC Verification Rejected',
        body:
          decision === 'VERIFIED'
            ? 'Your KYC verification is approved. You can now submit sell orders and receive procurement payouts.'
            : `Your KYC verification was rejected: ${rejectionReason || 'Please re-submit valid KYC details.'}`,
        referenceType: 'seller_kyc',
        referenceId: kycPublicId,
      });
    }

    return { kycPublicId, status: decision };
  }

  addBankAccount(
    userId: number,
    sellerId: number,
    input: {
      payoutMethod?: 'BANK' | 'UPI';
      accountHolderName: string;
      accountNumber?: string;
      ifscCode?: string;
      bankName?: string;
      branchName?: string;
      accountType?: 'SAVINGS' | 'CURRENT';
      upiId?: string;
      isPrimary?: boolean;
    }
  ) {
    const payoutMethod = input.payoutMethod || (input.upiId && !input.accountNumber ? 'UPI' : 'BANK');
    const publicId = generatePublicId('bnk');

    let masked = '';
    let encrypted = '';
    let ifsc = '';
    let bankName = '';
    let upiMasked: string | null = null;
    const accountType = input.accountType || 'SAVINGS';

    if (payoutMethod === 'UPI') {
      const cleanedUpi = (input.upiId || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,256}@[a-z]{2,64}$/i.test(cleanedUpi)) {
        throw new ApiError(400, 'INVALID_UPI_ID', 'Enter a valid UPI ID (e.g. name@okaxis)');
      }
      upiMasked = maskUpiId(cleanedUpi);
      masked = upiMasked;
      encrypted = encryptSensitiveText(cleanedUpi, this.config.dataEncryptionKey);
      ifsc = 'UPI';
      bankName = input.bankName?.trim() || 'UPI VPA';
    } else {
      if (!input.accountNumber || !input.ifscCode || !input.bankName) {
        throw new ApiError(400, 'BANK_DETAILS_REQUIRED', 'Account number, IFSC code, and bank name are required');
      }
      masked = maskAccountNumber(input.accountNumber);
      encrypted = encryptSensitiveText(input.accountNumber, this.config.dataEncryptionKey);
      ifsc = input.ifscCode.toUpperCase();
      bankName = input.bankName;
    }

    this.db.transaction(() => {
      if (input.isPrimary) {
        this.db.prepare('UPDATE seller_bank_accounts SET is_primary = 0 WHERE seller_id = ?').run(sellerId);
      }
      this.db
        .prepare(`
          INSERT INTO seller_bank_accounts (
            public_id, seller_id, payout_method, upi_id_masked,
            account_holder_name, account_number_masked,
            account_number_encrypted, ifsc_code, bank_name, branch_name,
            account_type, is_primary, verification_status, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
        `)
        .run(
          publicId,
          sellerId,
          payoutMethod,
          upiMasked,
          input.accountHolderName,
          masked,
          encrypted,
          ifsc,
          bankName,
          input.branchName ?? null,
          accountType,
          input.isPrimary ? 1 : 0,
          userId,
          userId
        );

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: payoutMethod === 'UPI' ? 'UPI_PAYOUT_ADDED' : 'BANK_ACCOUNT_ADDED',
        entityType: 'seller_bank_accounts',
        entityId: publicId,
        after: { payoutMethod, accountNumberMasked: masked, ifscCode: ifsc },
      });
    })();

    return {
      publicId,
      payoutMethod,
      upiIdMasked: upiMasked,
      accountHolderName: input.accountHolderName,
      accountNumberMasked: masked,
      ifscCode: ifsc,
      bankName,
      accountType,
      isPrimary: input.isPrimary ? 1 : 0,
      verificationStatus: 'PENDING',
    };
  }

  listBankAccounts(sellerId: number) {
    return this.db
      .prepare(`
        SELECT public_id AS publicId, payout_method AS payoutMethod,
               upi_id_masked AS upiIdMasked,
               account_holder_name AS accountHolderName,
               account_number_masked AS accountNumberMasked, ifsc_code AS ifscCode,
               bank_name AS bankName, branch_name AS branchName,
               account_type AS accountType, is_primary AS isPrimary,
               verification_status AS verificationStatus, created_at AS createdAt
        FROM seller_bank_accounts
        WHERE seller_id = ? AND deleted_at IS NULL
        ORDER BY is_primary DESC, id DESC
      `)
      .all(sellerId);
  }

  listSellers(pagination: { limit: number; offset: number }, filters?: { category?: string; kycStatus?: string }) {
    const conditions: string[] = ['sp.deleted_at IS NULL'];
    const params: unknown[] = [];

    if (filters?.category) {
      conditions.push('sp.seller_category = ?');
      params.push(filters.category);
    }
    if (filters?.kycStatus) {
      conditions.push('sp.kyc_status = ?');
      params.push(filters.kycStatus);
    }

    const where = conditions.join(' AND ');
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM seller_profiles sp WHERE ${where}`)
      .get(...params) as { cnt: number };

    const rows = this.db
      .prepare(`
        SELECT sp.public_id AS publicId, sp.seller_category AS sellerCategory,
               sp.full_name AS fullName, sp.onboarding_status AS onboardingStatus,
               sp.kyc_status AS kycStatus, sp.category_change_status AS categoryChangeStatus,
               u.mobile_number AS mobileNumber, u.account_status AS accountStatus,
               sp.created_at AS createdAt
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        WHERE ${where}
        ORDER BY sp.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    return { items: rows, total: countRow.cnt };
  }
}
