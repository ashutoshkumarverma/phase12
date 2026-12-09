import type { AppDatabase } from '../db/database.ts';
import type { SellerCategory } from '../models/types.ts';

export type KycProgressStage =
  | 'NOT_STARTED'
  | 'INCOMPLETE'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFO_REQUESTED'
  | 'APPROVED'
  | 'REJECTED';

export interface KycProgressStep {
  key: string;
  label: string;
  completed: boolean;
  active: boolean;
}

export interface KycProgressTracker {
  currentStage: KycProgressStage;
  stageLabel: string;
  missingRequirements: string[];
  actionInstructions: string;
  manualFallbackEligible: boolean;
  dobRequired: boolean;
  declarationsAccepted: boolean;
  steps: KycProgressStep[];
}

export function computeKycProgressTracker(db: AppDatabase, sellerId: number): KycProgressTracker {
  const profile = db
    .prepare(`
      SELECT id, seller_category, full_name, pan_masked, date_of_birth,
             declarations_accepted_at, onboarding_status, kyc_status
      FROM seller_profiles
      WHERE id = ? AND deleted_at IS NULL
    `)
    .get(sellerId) as
    | {
        id: number;
        seller_category: SellerCategory;
        full_name: string;
        pan_masked: string | null;
        date_of_birth: string | null;
        declarations_accepted_at: string | null;
        onboarding_status: string;
        kyc_status: string;
      }
    | undefined;

  if (!profile) {
    return {
      currentStage: 'NOT_STARTED',
      stageLabel: 'Not started',
      missingRequirements: ['Create seller profile'],
      actionInstructions: 'Complete registration to begin KYC verification.',
      manualFallbackEligible: false,
      dobRequired: false,
      declarationsAccepted: false,
      steps: [],
    };
  }

  const dobSetting = db
    .prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'kyc.dob_required_for_individual'")
    .get() as { setting_value_json: string } | undefined;
  const dobRequired =
    profile.seller_category === 'INDIVIDUAL' &&
    Boolean(dobSetting && dobSetting.setting_value_json === 'true');

  const allowFallbackSetting = db
    .prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'kyc.allow_manual_review_fallback'")
    .get() as { setting_value_json: string } | undefined;
  const allowManualFallback = !allowFallbackSetting || allowFallbackSetting.setting_value_json !== 'false';

  const business = db
    .prepare(`
      SELECT business_name, owner_name, authorized_rep_name, gst_applicable, gstin,
             shop_license_number, trade_registration_no
      FROM seller_businesses
      WHERE seller_id = ? AND deleted_at IS NULL
    `)
    .get(sellerId) as
    | {
        business_name: string;
        owner_name: string | null;
        authorized_rep_name: string | null;
        gst_applicable: number;
        gstin: string | null;
        shop_license_number: string | null;
        trade_registration_no: string | null;
      }
    | undefined;

  const addrRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM seller_addresses WHERE seller_id = ? AND deleted_at IS NULL')
    .get(sellerId) as { cnt: number };

  const payoutRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM seller_bank_accounts WHERE seller_id = ? AND deleted_at IS NULL')
    .get(sellerId) as { cnt: number };

  const docsRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM seller_documents WHERE seller_id = ? AND deleted_at IS NULL')
    .get(sellerId) as { cnt: number };

  const rejectedDocsRow = db
    .prepare("SELECT COUNT(*) AS cnt, GROUP_CONCAT(document_type, ', ') AS types FROM seller_documents WHERE seller_id = ? AND verification_status = 'REJECTED' AND deleted_at IS NULL")
    .get(sellerId) as { cnt: number; types: string | null };

  const latestKyc = db
    .prepare(`
      SELECT id, kyc_method, status, provider_status, provider_failure_reason,
             manual_fallback_used, rejection_reason, additional_info_message
      FROM seller_kyc
      WHERE seller_id = ? AND deleted_at IS NULL
      ORDER BY id DESC LIMIT 1
    `)
    .get(sellerId) as
    | {
        id: number;
        kyc_method: string;
        status: string;
        provider_status: string;
        provider_failure_reason: string | null;
        manual_fallback_used: number;
        rejection_reason: string | null;
        additional_info_message: string | null;
      }
    | undefined;

  const historyCountRow = latestKyc
    ? (db
        .prepare("SELECT COUNT(*) AS cnt FROM kyc_review_history WHERE seller_kyc_id = ? AND action != 'SUBMITTED'")
        .get(latestKyc.id) as { cnt: number })
    : { cnt: 0 };

  const missing: string[] = [];
  if (addrRow.cnt === 0) missing.push('Add primary address with city, state, and 6-digit PIN code');
  if (dobRequired && !profile.date_of_birth) missing.push('Add date of birth to your personal profile');
  if (!profile.pan_masked) missing.push('Provide PAN details in your profile or KYC form');
  if (payoutRow.cnt === 0) missing.push('Link a bank account or UPI ID for purchase payouts');
  if (!profile.declarations_accepted_at) missing.push('Accept required seller ownership & compliance declarations');

  if (profile.seller_category === 'SHOP') {
    if (!business) {
      missing.push('Complete Shop Owner business profile');
    } else if (business.gst_applicable === 1 && !business.gstin) {
      missing.push('Provide valid GSTIN (marked GST applicable)');
    }
  } else if (profile.seller_category === 'BULK') {
    if (!business) {
      missing.push('Complete Bulk Seller business profile');
    } else {
      if (!business.authorized_rep_name) missing.push('Add authorized representative name');
      if (business.gst_applicable === 1 && !business.gstin) {
        missing.push('Provide valid GSTIN (marked GST applicable)');
      }
    }
  }

  if (docsRow.cnt === 0) {
    missing.push('Upload at least one supporting KYC document (PAN card, address proof, or business registration)');
  }
  if (rejectedDocsRow.cnt > 0) {
    missing.push(`Re-upload rejected document(s): ${rejectedDocsRow.types}`);
  }

  let currentStage: KycProgressStage = 'NOT_STARTED';
  let stageLabel = 'Not started';
  let actionInstructions = 'Complete your profile, payout method, and submit identity verification to unlock selling.';

  if (profile.kyc_status === 'VERIFIED' || latestKyc?.status === 'VERIFIED') {
    currentStage = 'APPROVED';
    stageLabel = 'Approved';
    actionInstructions = 'Your identity and onboarding are verified. You can sell phones and receive direct payouts.';
  } else if (profile.kyc_status === 'REJECTED' || latestKyc?.status === 'REJECTED') {
    currentStage = 'REJECTED';
    stageLabel = 'Rejected';
    actionInstructions =
      latestKyc?.rejection_reason ||
      'Your KYC application was rejected. Review the compliance reason, update your documents, and resubmit.';
  } else if (latestKyc?.status === 'ADDITIONAL_INFO_REQUESTED') {
    currentStage = 'ADDITIONAL_INFO_REQUESTED';
    stageLabel = 'Additional details required';
    actionInstructions =
      latestKyc.additional_info_message ||
      'Compliance staff requested additional details or clearer documents. Update and resubmit your verification.';
  } else if (
    latestKyc &&
    ['FAILED', 'MISMATCH', 'UNAVAILABLE'].includes(latestKyc.provider_status) &&
    latestKyc.manual_fallback_used === 0
  ) {
    currentStage = 'INCOMPLETE';
    stageLabel = 'Incomplete';
    actionInstructions =
      latestKyc.provider_failure_reason ||
      'Automated KYC verification could not complete. Retry verification or switch to Manual Document Review.';
  } else if (latestKyc && latestKyc.status === 'PENDING_REVIEW') {
    if (
      latestKyc.manual_fallback_used === 1 ||
      latestKyc.kyc_method === 'MANUAL_DOCUMENT_REVIEW' ||
      historyCountRow.cnt > 0
    ) {
      currentStage = 'UNDER_REVIEW';
      stageLabel = 'Under review';
      actionInstructions =
        'Our compliance team is reviewing your documents and verification records. We will notify you once completed.';
    } else {
      currentStage = 'SUBMITTED';
      stageLabel = 'Submitted';
      actionInstructions =
        'Your KYC verification has been submitted and queued for compliance verification.';
    }
  } else if (
    profile.pan_masked ||
    business ||
    payoutRow.cnt > 0 ||
    docsRow.cnt > 0 ||
    profile.declarations_accepted_at
  ) {
    currentStage = 'INCOMPLETE';
    stageLabel = 'Incomplete';
    actionInstructions =
      missing.length > 0
        ? `Complete remaining items: ${missing[0]}.`
        : 'All profile details are ready. Submit identity verification with consent to proceed.';
  }

  const stageOrder: KycProgressStage[] = [
    'NOT_STARTED',
    'INCOMPLETE',
    'SUBMITTED',
    'UNDER_REVIEW',
    'APPROVED',
  ];
  const currentIdx =
    currentStage === 'ADDITIONAL_INFO_REQUESTED' || currentStage === 'REJECTED'
      ? 3
      : Math.max(0, stageOrder.indexOf(currentStage));

  const steps: KycProgressStep[] = [
    {
      key: 'NOT_STARTED',
      label: 'Profile Created',
      completed: currentStage !== 'NOT_STARTED',
      active: currentStage === 'NOT_STARTED',
    },
    {
      key: 'INCOMPLETE',
      label: 'Details & Docs',
      completed: currentIdx >= 2,
      active: currentStage === 'INCOMPLETE',
    },
    {
      key: 'SUBMITTED',
      label: 'Submitted',
      completed: currentIdx >= 2 && currentStage !== 'INCOMPLETE',
      active: currentStage === 'SUBMITTED',
    },
    {
      key: 'UNDER_REVIEW',
      label:
        currentStage === 'ADDITIONAL_INFO_REQUESTED'
          ? 'Additional Details Required'
          : 'Under Review',
      completed: currentStage === 'APPROVED',
      active: currentStage === 'UNDER_REVIEW' || currentStage === 'ADDITIONAL_INFO_REQUESTED',
    },
    {
      key: currentStage === 'REJECTED' ? 'REJECTED' : 'APPROVED',
      label: currentStage === 'REJECTED' ? 'Rejected' : 'Approved',
      completed: currentStage === 'APPROVED',
      active: currentStage === 'APPROVED' || currentStage === 'REJECTED',
    },
  ];

  const manualFallbackEligible =
    allowManualFallback &&
    currentStage !== 'APPROVED' &&
    docsRow.cnt > 0 &&
    (!latestKyc ||
      ['FAILED', 'MISMATCH', 'UNAVAILABLE'].includes(latestKyc.provider_status) ||
      latestKyc.status === 'ADDITIONAL_INFO_REQUESTED' ||
      latestKyc.status === 'REJECTED');

  return {
    currentStage,
    stageLabel,
    missingRequirements: missing,
    actionInstructions,
    manualFallbackEligible,
    dobRequired,
    declarationsAccepted: Boolean(profile.declarations_accepted_at),
    steps,
  };
}
