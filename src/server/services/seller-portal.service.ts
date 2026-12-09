import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import { generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { DocumentAutomationService } from './document-automation.service.ts';
import { computeKycProgressTracker } from './kyc-tracker.ts';
import { PricingEngineService } from './pricing-engine.service.ts';

const SELLER_DOC_TYPE_ALIAS: Record<string, string[]> = {
  SELLER_DECLARATION: ['SELLER_DECLARATION', 'DEVICE_OWNERSHIP_DECLARATION', 'OWNERSHIP_DECLARATION'],
  OWNERSHIP_DECLARATION: ['SELLER_DECLARATION', 'DEVICE_OWNERSHIP_DECLARATION', 'OWNERSHIP_DECLARATION'],
  DEVICE_OWNERSHIP_DECLARATION: ['SELLER_DECLARATION', 'DEVICE_OWNERSHIP_DECLARATION', 'OWNERSHIP_DECLARATION'],
  FINAL_TRANSACTION_STATEMENT: ['FINAL_TRANSACTION_STATEMENT', 'FINAL_SETTLEMENT'],
  FINAL_SETTLEMENT: ['FINAL_TRANSACTION_STATEMENT', 'FINAL_SETTLEMENT'],
};

export class SellerPortalService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly docAutomation: DocumentAutomationService;
  private readonly communication: CommunicationService;
  private readonly pricingEngine: PricingEngineService;

  constructor(
    db: AppDatabase,
    config?: AppConfig,
    docAutomation?: DocumentAutomationService,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.audit = new AuditService(db);
    this.docAutomation = docAutomation || new DocumentAutomationService(db, config || getConfig());
    this.communication = communication || new CommunicationService(db, config);
    this.pricingEngine = new PricingEngineService(db);
  }

  getDashboard(userId: number, sellerId: number) {
    const seller = this.db
      .prepare(`
        SELECT sp.public_id AS publicId, sp.full_name AS fullName, sp.display_name AS displayName,
               sp.seller_category AS sellerCategory, sp.kyc_status AS kycStatus,
               sp.onboarding_status AS onboardingStatus, u.mobile_number AS mobileNumber,
               u.account_status AS accountStatus
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        WHERE sp.id = ? AND sp.deleted_at IS NULL
      `)
      .get(sellerId) as Record<string, unknown> | undefined;

    if (!seller) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller profile not found');
    }

    const kycProgress = computeKycProgressTracker(this.db, sellerId);

    const devicesRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM devices WHERE seller_id = ? AND deleted_at IS NULL')
      .get(sellerId) as { cnt: number };

    const activeOrdersRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM sell_orders
        WHERE seller_id = ? AND deleted_at IS NULL
          AND status NOT IN ('COMPLETED', 'CANCELLED', 'REJECTED')
      `)
      .get(sellerId) as { cnt: number };

    const completedPurchasesRow = this.db
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount_paise), 0) AS totalPaise FROM purchase_records WHERE seller_id = ? AND status = 'PAID'")
      .get(sellerId) as { cnt: number; totalPaise: number };

    const pendingPayRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt, COALESCE(SUM(pr.total_amount_paise), 0) AS totalPaise
        FROM purchase_records pr
        WHERE pr.seller_id = ? AND pr.status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYMENT_INITIATED')
      `)
      .get(sellerId) as { cnt: number; totalPaise: number };

    const pendingOffersRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM price_offers po
        JOIN sell_orders so ON so.id = po.sell_order_id
        WHERE so.seller_id = ? AND po.status = 'PENDING'
      `)
      .get(sellerId) as { cnt: number };

    const pendingSignaturesRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM documents
        WHERE seller_id = ? AND status = 'PENDING_SIGNATURE'
      `)
      .get(sellerId) as { cnt: number };

    const unreadNotifRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(userId) as { cnt: number };

    const openTicketsRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM support_tickets WHERE user_id = ? AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING_SELLER')")
      .get(userId) as { cnt: number };

    const recentOrders = this.db
      .prepare(`
        SELECT public_id AS publicId, order_number AS orderNumber, order_type AS orderType,
               fulfillment_mode AS fulfillmentMode, status,
               total_declared_devices AS totalDeclaredDevices,
               expected_total_paise AS expectedTotalPaise,
               final_approved_total_paise AS finalApprovedTotalPaise,
               submitted_at AS submittedAt, updated_at AS updatedAt
        FROM sell_orders
        WHERE seller_id = ? AND deleted_at IS NULL
        ORDER BY id DESC
        LIMIT 5
      `)
      .all(sellerId);

    return {
      seller: {
        ...seller,
        kycProgressStage: kycProgress.currentStage,
        kycStageLabel: kycProgress.stageLabel,
        kycActionInstructions: kycProgress.actionInstructions,
      },
      stats: {
        totalPhonesSubmitted: devicesRow.cnt,
        ordersInProgress: activeOrdersRow.cnt,
        completedPurchases: completedPurchasesRow.cnt,
        totalEarnedPaise: completedPurchasesRow.totalPaise,
        pendingPaymentsCount: pendingPayRow.cnt,
        pendingPaymentsTotalPaise: pendingPayRow.totalPaise,
        pendingOffersCount: pendingOffersRow.cnt,
        pendingSignaturesCount: pendingSignaturesRow.cnt,
        unreadNotificationsCount: unreadNotifRow.cnt,
        openSupportTicketsCount: openTicketsRow.cnt,
      },
      recentOrders,
    };
  }

  getSellerKycDetails(sellerId: number) {
    const profile = this.db
      .prepare(`
        SELECT kyc_status AS kycStatus, onboarding_status AS onboardingStatus,
               seller_category AS sellerCategory, pan_masked AS panMasked,
               date_of_birth AS dateOfBirth, declarations_accepted_at AS declarationsAcceptedAt
        FROM seller_profiles WHERE id = ?
      `)
      .get(sellerId) as
      | {
          kycStatus: string;
          onboardingStatus: string;
          sellerCategory: string;
          panMasked: string | null;
          dateOfBirth: string | null;
          declarationsAcceptedAt: string | null;
        }
      | undefined;

    if (!profile) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller profile not found');
    }

    const biz = this.db
      .prepare(`
        SELECT business_name AS businessName, gst_applicable AS gstApplicable, gstin
        FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL
      `)
      .get(sellerId) as { businessName: string; gstApplicable: number; gstin: string | null } | undefined;

    const latestKyc = this.db
      .prepare(`
        SELECT id, public_id AS publicId, kyc_method AS kycMethod,
               verification_reference AS verificationReference,
               aadhaar_last4_masked AS aadhaarLast4Masked,
               pan_number_masked AS panNumberMasked,
               gstin_verified AS gstinVerified,
               status, provider_name AS providerName,
               provider_status AS providerStatus,
               provider_failure_reason AS providerFailureReason,
               manual_fallback_used AS manualFallbackUsed,
               provider_response_summary_json AS providerResponseSummaryJson,
               rejection_reason AS rejectionReason,
               additional_info_message AS additionalInfoMessage,
               verified_at AS verifiedAt, created_at AS createdAt, updated_at AS updatedAt
        FROM seller_kyc
        WHERE seller_id = ? AND deleted_at IS NULL
        ORDER BY id DESC
        LIMIT 1
      `)
      .get(sellerId) as Record<string, unknown> | undefined;

    const documents = this.db
      .prepare(`
        SELECT sd.public_id AS publicId, sd.document_type AS documentType,
               sd.verification_status AS verificationStatus, sd.remarks,
               sd.verified_at AS verifiedAt, sd.created_at AS createdAt,
               sf.public_id AS filePublicId, sf.original_filename AS originalFilename,
               sf.detected_mime_type AS mimeType, sf.file_size_bytes AS fileSizeBytes
        FROM seller_documents sd
        JOIN stored_files sf ON sf.id = sd.storage_file_id
        WHERE sd.seller_id = ? AND sd.deleted_at IS NULL
        ORDER BY sd.id DESC
      `)
      .all(sellerId);

    let history: unknown[] = [];
    if (latestKyc) {
      history = this.db
        .prepare(`
          SELECT public_id AS publicId, action, previous_status AS previousStatus,
                 new_status AS newStatus, remarks, created_at AS createdAt
          FROM kyc_review_history
          WHERE seller_kyc_id = ?
          ORDER BY id DESC
        `)
        .all(latestKyc.id);
    }

    let cleanedKyc: Record<string, unknown> | null = null;
    if (latestKyc) {
      const { id: _id, manualFallbackUsed, ...rest } = latestKyc;
      cleanedKyc = {
        ...rest,
        manualFallbackUsed: Number(manualFallbackUsed) === 1,
      };
    }

    const progressTracker = computeKycProgressTracker(this.db, sellerId);

    return {
      kycStatus: profile.kycStatus,
      onboardingStatus: profile.onboardingStatus,
      sellerCategory: profile.sellerCategory,
      panMasked: profile.panMasked,
      dateOfBirth: profile.dateOfBirth,
      declarationsAccepted: Boolean(profile.declarationsAcceptedAt),
      gstApplicable: biz ? biz.gstApplicable === 1 : false,
      gstinOnProfile: biz?.gstin ?? null,
      kycProgressStage: progressTracker.currentStage,
      progressTracker,
      latestSubmission: cleanedKyc,
      documents,
      history,
    };
  }

  attachSellerDocument(
    userId: number,
    sellerId: number,
    input: {
      documentType: 'PAN_CARD' | 'GST_CERTIFICATE' | 'SHOP_LICENSE' | 'CANCELLED_CHEQUE' | 'ADDRESS_PROOF' | 'AUTHORIZED_KYC_EXTRACT';
      filePublicId: string;
    }
  ) {
    const file = this.db
      .prepare('SELECT id, owner_user_id, original_filename FROM stored_files WHERE public_id = ? AND deleted_at IS NULL')
      .get(input.filePublicId) as { id: number; owner_user_id: number; original_filename: string } | undefined;

    if (!file || file.owner_user_id !== userId) {
      throw new ApiError(404, 'FILE_NOT_FOUND', 'Uploaded file not found for this seller');
    }

    const docPublicId = generatePublicId('sdoc');
    this.db
      .prepare(`
        INSERT INTO seller_documents (
          public_id, seller_id, document_type, storage_file_id, verification_status, created_by, updated_by
        ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?)
      `)
      .run(docPublicId, sellerId, input.documentType, file.id, userId, userId);

    this.audit.record({
      actorUserId: userId,
      actorType: 'SELLER',
      action: 'SELLER_DOCUMENT_ATTACHED',
      entityType: 'seller_documents',
      entityId: docPublicId,
      after: { documentType: input.documentType, filePublicId: input.filePublicId },
    });

    return {
      publicId: docPublicId,
      documentType: input.documentType,
      filePublicId: input.filePublicId,
      originalFilename: file.original_filename,
      verificationStatus: 'PENDING',
    };
  }

  getNotificationPreferences(userId: number) {
    const row = this.db
      .prepare(`
        SELECT sms_enabled AS smsEnabled, email_enabled AS emailEnabled,
               push_enabled AS pushEnabled, whatsapp_enabled AS whatsappEnabled,
               updated_at AS updatedAt
        FROM notification_preferences
        WHERE user_id = ?
      `)
      .get(userId) as
      | { smsEnabled: number; emailEnabled: number; pushEnabled: number; whatsappEnabled: number; updatedAt: string }
      | undefined;

    if (!row) {
      return { smsEnabled: true, emailEnabled: true, pushEnabled: true, whatsappEnabled: false };
    }
    return {
      smsEnabled: row.smsEnabled === 1,
      emailEnabled: row.emailEnabled === 1,
      pushEnabled: row.pushEnabled === 1,
      whatsappEnabled: row.whatsappEnabled === 1,
      updatedAt: row.updatedAt,
    };
  }

  updateNotificationPreferences(
    userId: number,
    input: { smsEnabled: boolean; emailEnabled: boolean; pushEnabled: boolean; whatsappEnabled: boolean }
  ) {
    this.db
      .prepare(`
        INSERT INTO notification_preferences (user_id, sms_enabled, email_enabled, push_enabled, whatsapp_enabled, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(user_id) DO UPDATE SET
          sms_enabled = excluded.sms_enabled,
          email_enabled = excluded.email_enabled,
          push_enabled = excluded.push_enabled,
          whatsapp_enabled = excluded.whatsapp_enabled,
          updated_at = datetime('now')
      `)
      .run(
        userId,
        input.smsEnabled ? 1 : 0,
        input.emailEnabled ? 1 : 0,
        input.pushEnabled ? 1 : 0,
        input.whatsappEnabled ? 1 : 0
      );

    return this.getNotificationPreferences(userId);
  }

  estimateQuote(input: {
    variantPublicId: string;
    declaredConditionGrade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED';
    screenCondition?: 'FLAWLESS' | 'MINOR_SCRATCHES' | 'CRACKED' | 'DEAD_DISPLAY';
    displayCondition?: string;
    bodyCondition?: 'FLAWLESS' | 'MINOR_DENTS' | 'HEAVY_WEAR' | 'BENT_BROKEN';
    batteryHealthPct?: number;
    repairHistory?: string;
    waterDamage?: boolean;
    powerOn?: boolean;
    icloudFrpClear?: boolean;
    functionalIssues?: string[];
  }) {
    return this.pricingEngine.estimateIndicativePrice(input);
  }

  listSellerPayments(sellerId: number, pagination: { limit: number; offset: number }, statusFilter?: string) {
    const conditions = ['pr.seller_id = ?'];
    const params: unknown[] = [sellerId];
    if (statusFilter && statusFilter !== 'ALL') {
      conditions.push('pay.status = ?');
      params.push(statusFilter);
    }

    const where = conditions.join(' AND ');
    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM payment_records pay
        JOIN purchase_records pr ON pr.id = pay.purchase_record_id
        WHERE ${where}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT pay.public_id AS publicId, pay.payment_reference AS paymentReference,
               pay.payment_mode AS paymentMode, pay.amount_paise AS amountPaise,
               pay.status, pay.failure_reason AS failureReason,
               pay.paid_at AS paidAt, pay.created_at AS createdAt,
               pr.public_id AS purchasePublicId, pr.purchase_number AS purchaseNumber,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sba.bank_name AS bankName, sba.account_number_masked AS bankAccountMasked,
               sba.ifsc_code AS ifscCode,
               pref.utr_number AS utrNumber, pref.provider_name AS providerName
        FROM payment_records pay
        JOIN purchase_records pr ON pr.id = pay.purchase_record_id
        JOIN sell_orders so ON so.id = pr.sell_order_id
        LEFT JOIN seller_bank_accounts sba ON sba.id = pay.bank_account_id
        LEFT JOIN payment_references pref ON pref.payment_record_id = pay.id
        WHERE ${where}
        ORDER BY pay.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    const summary = this.db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN pay.status = 'COMPLETED' THEN pay.amount_paise ELSE 0 END), 0) AS completedTotalPaise,
          COALESCE(SUM(CASE WHEN pay.status IN ('PENDING', 'INITIATED', 'PROCESSING') THEN pay.amount_paise ELSE 0 END), 0) AS pendingTotalPaise,
          SUM(CASE WHEN pay.status = 'FAILED' THEN 1 ELSE 0 END) AS failedCount,
          COUNT(*) AS totalCount
        FROM payment_records pay
        WHERE pay.seller_id = ?
      `)
      .get(sellerId) as {
      completedTotalPaise: number;
      pendingTotalPaise: number;
      failedCount: number;
      totalCount: number;
    };

    return { items, total: countRow.cnt, summary };
  }

  listSellerDocuments(sellerId: number, filters?: { orderPublicId?: string; documentType?: string }) {
    const conditions = ['d.seller_id = ?', 'd.is_sample = 0'];
    const params: unknown[] = [sellerId];

    if (filters?.orderPublicId) {
      conditions.push('so.public_id = ?');
      params.push(filters.orderPublicId);
    }
    if (filters?.documentType && filters.documentType !== 'ALL') {
      const aliases = SELLER_DOC_TYPE_ALIAS[filters.documentType];
      if (aliases) {
        conditions.push(`d.document_type IN (${aliases.map(() => '?').join(',')})`);
        params.push(...aliases);
      } else {
        conditions.push('d.document_type = ?');
        params.push(filters.documentType);
      }
    }

    const rows = this.db
      .prepare(`
        SELECT d.id, d.public_id AS publicId, d.document_number AS documentNumber,
               d.document_type AS documentType, d.status, d.content_hash AS contentHash,
               d.pdf_sha256_hash AS pdfSha256Hash, d.qr_verification_token AS qrVerificationToken,
               d.template_version AS templateVersion, d.template_version_label AS templateVersionLabel,
               d.trigger_stage AS triggerStage,
               d.generated_at AS generatedAt, d.created_at AS createdAt,
               dt.title AS templateTitle, dt.template_code AS templateCode,
               dt.source_format AS sourceFormat,
               dt.requires_seller_signature AS requiresSellerSignature,
               dt.requires_admin_signature AS requiresAdminSignature,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               pr.public_id AS purchasePublicId, pr.purchase_number AS purchaseNumber,
               pay.public_id AS paymentPublicId, pay.payment_reference AS paymentReference
        FROM documents d
        JOIN document_templates dt ON dt.id = d.template_id
        LEFT JOIN sell_orders so ON so.id = d.sell_order_id
        LEFT JOIN purchase_records pr ON pr.id = d.purchase_record_id
        LEFT JOIN payment_records pay ON pay.id = d.payment_record_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY d.id DESC
      `)
      .all(...params) as Array<Record<string, unknown>>;

    const getSigs = this.db.prepare(`
      SELECT public_id AS publicId, signer_role AS signerRole,
             signer_identity_ref AS signerIdentityRef,
             signature_method AS signatureMethod, signature_provider AS signatureProvider,
             signature_reference AS signatureReference,
             consent_version AS consentVersion, document_version AS documentVersion,
             document_hash AS documentHash, signed_at AS signedAt
      FROM document_signatures
      WHERE document_id = ?
      ORDER BY id ASC
    `);

    return rows.map((row) => {
      const signatures = getSigs.all(row.id);
      const { id: _internalId, requiresSellerSignature, requiresAdminSignature, ...rest } = row;
      return {
        ...rest,
        requiresSellerSignature: Number(requiresSellerSignature) === 1,
        requiresAdminSignature: Number(requiresAdminSignature) === 1,
        signatures,
      };
    });
  }

  getDocumentRenderData(
    documentPublicId: string,
    actor: { userId: number; userType: 'SELLER' | 'ADMIN'; sellerId?: number; permissions: string[]; isSuperAdmin?: boolean }
  ) {
    return this.docAutomation.getDocumentDetailFull(documentPublicId, actor);
  }

  async buildDocumentPdfBuffer(
    documentPublicId: string,
    actor: { userId: number; userType: 'SELLER' | 'ADMIN'; sellerId?: number; permissions: string[]; isSuperAdmin?: boolean }
  ) {
    return this.docAutomation.getDocumentPdfForActor(documentPublicId, actor);
  }

  listSellerShipments(sellerId: number, pagination: { limit: number; offset: number }) {
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM shipments WHERE seller_id = ?')
      .get(sellerId) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT s.id, s.public_id AS publicId, s.shipment_number AS shipmentNumber,
               s.shipment_mode AS shipmentMode, s.awb_number AS awbNumber,
               s.tracking_url AS trackingUrl, s.status,
               s.origin_label AS originLabel, s.origin_pincode AS originPincode,
               s.destination_label AS destinationLabel, s.destination_pincode AS destinationPincode,
               s.package_count AS packageCount, s.device_count AS deviceCount,
               s.self_dispatch_courier_name AS selfDispatchCourierName,
               s.dispatched_at AS dispatchedAt, s.expected_delivery_at AS expectedDeliveryAt,
               s.delivered_at AS deliveredAt, s.actual_delivery_at AS actualDeliveryAt,
               s.created_at AS createdAt,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               cp.address_line1 AS checkpointAddress, cp.city AS checkpointCity,
               cp.state AS checkpointState, cp.pincode AS checkpointPincode,
               cp.phone AS checkpointPhone, cp.operating_hours AS checkpointOperatingHours,
               cp.instructions AS checkpointInstructions,
               COALESCE(cur.name, s.self_dispatch_courier_name) AS courierName, cur.code AS courierCode,
               (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id = s.id) AS itemCount,
               (SELECT GROUP_CONCAT(soi.public_id) FROM shipment_items si JOIN sell_order_items soi ON soi.id = si.sell_order_item_id WHERE si.shipment_id = s.id) AS itemPublicIdsCsv
        FROM shipments s
        JOIN sell_orders so ON so.id = s.sell_order_id
        LEFT JOIN checkpoints cp ON cp.id = s.checkpoint_id
        LEFT JOIN courier_partners cur ON cur.id = s.courier_partner_id
        WHERE s.seller_id = ?
        ORDER BY s.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(sellerId, pagination.limit, pagination.offset) as Array<Record<string, unknown>>;

    const getEvents = this.db.prepare(`
      SELECT event_code AS eventCode, event_description AS eventDescription,
             location, confirmation_source AS confirmationSource,
             external_event_code AS externalEventCode, occurred_at AS occurredAt,
             confirmed_at AS confirmedAt
      FROM shipment_tracking_events
      WHERE shipment_id = ?
      ORDER BY id DESC
    `);

    const formatted = items.map((row) => {
      const trackingEvents = getEvents.all(row.id);
      const { id: _id, ...rest } = row;
      return { ...rest, trackingEvents };
    });

    return { items: formatted, total: countRow.cnt };
  }

  getSellerSupportTicket(userId: number, ticketPublicId: string) {
    return this.communication.getSupportTicketDetail(ticketPublicId, { userId, isAdmin: false });
  }

  replySellerSupportTicket(
    userId: number,
    ticketPublicId: string,
    messageBody: string,
    attachmentFileIds?: string[]
  ) {
    return this.communication.replySupportTicket(
      { userId, isAdmin: false },
      ticketPublicId,
      { messageBody, attachmentFileIds }
    );
  }
}
