import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import { generateImmutableRef, generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { DocumentAutomationService } from './document-automation.service.ts';
import { GrowthAutomationService } from './growth-automation.service.ts';
import { SettingsService } from './settings.service.ts';

export class ProcurementService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly docAutomation: DocumentAutomationService;
  private readonly communication: CommunicationService;
  private readonly growthAutomation: GrowthAutomationService;

  constructor(
    db: AppDatabase,
    config?: AppConfig,
    docAutomation?: DocumentAutomationService,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.docAutomation = docAutomation || new DocumentAutomationService(db, config || getConfig());
    this.communication = communication || new CommunicationService(db, config);
    this.growthAutomation = new GrowthAutomationService(db, this.communication);
  }

  async approvePurchaseOrder(
    adminUserId: number,
    orderPublicId: string,
    itemPublicIds?: string[],
    expectedVersion?: number
  ) {
    const order = this.db
      .prepare(`
        SELECT so.id, so.public_id, so.order_number, so.seller_id, so.status, so.version,
               so.branch_id AS orderBranchId, so.assigned_checkpoint_id AS assignedCheckpointId,
               sp.kyc_status, sp.user_id AS seller_user_id
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE so.public_id = ? AND so.deleted_at IS NULL
      `)
      .get(orderPublicId) as
      | {
          id: number;
          public_id: string;
          order_number: string;
          seller_id: number;
          status: string;
          version: number;
          orderBranchId: number | null;
          assignedCheckpointId: number | null;
          kyc_status: string;
          seller_user_id: number;
        }
      | undefined;

    if (!order) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }
    if (expectedVersion !== undefined && order.version !== expectedVersion) {
      throw new ApiError(
        409,
        'CONCURRENT_MODIFICATION',
        `Order ${orderPublicId} was modified concurrently (expected v${expectedVersion}, actual v${order.version})`
      );
    }

    const requireKyc = this.settings.getBoolean('orders.require_kyc_for_purchase', true);
    if (requireKyc && order.kyc_status !== 'VERIFIED') {
      throw new ApiError(
        400,
        'KYC_NOT_VERIFIED',
        'Seller KYC must be VERIFIED before approving a purchase'
      );
    }

    const requireInspection = this.settings.getBoolean('orders.require_inspection_for_purchase', true);
    const requireFinalApproval = this.settings.getBoolean('orders.require_final_offer_seller_approval', true);

    const result = this.db.transaction(() => {
      const candidateItems = this.db
        .prepare(`
          SELECT soi.id, soi.public_id, soi.device_id, soi.item_status,
                 soi.approved_price_paise, soi.current_offer_paise,
                 EXISTS(SELECT 1 FROM purchase_items pi WHERE pi.sell_order_item_id = soi.id) AS alreadyPurchased
          FROM sell_order_items soi
          WHERE soi.sell_order_id = ?
        `)
        .all(order.id) as Array<{
        id: number;
        public_id: string;
        device_id: number;
        item_status: string;
        approved_price_paise: number;
        current_offer_paise: number;
        alreadyPurchased: number;
      }>;

      let selectedItems: typeof candidateItems;
      if (itemPublicIds?.length) {
        selectedItems = [];
        for (const pubId of itemPublicIds) {
          const found = candidateItems.find((i) => i.public_id === pubId);
          if (!found) {
            throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', `Item ${pubId} not found in order`);
          }
          if (found.alreadyPurchased === 1) {
            throw new ApiError(409, 'DUPLICATE_PURCHASE', `Item ${pubId} has already been included in an approved purchase record`);
          }
          selectedItems.push(found);
        }
      } else {
        selectedItems = candidateItems.filter(
          (i) => i.alreadyPurchased === 0 && ['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(i.item_status)
        );
      }

      if (selectedItems.length === 0) {
        throw new ApiError(
          400,
          'NO_ELIGIBLE_ITEMS_FOR_PURCHASE',
          'No remaining items meet the required workflow state (INSPECTION_PASSED or FINAL_APPROVED_BY_SELLER) for purchase approval'
        );
      }

      // Enforce mandatory workflow preconditions on EVERY item
      for (const item of selectedItems) {
        if (!['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(item.item_status)) {
          throw new ApiError(
            400,
            'WORKFLOW_PRECONDITION_FAILED',
            `Item ${item.public_id} cannot be purchased from status ${item.item_status}; inspection & seller acceptance required`
          );
        }

        const dupDevicePurchase = this.db
          .prepare('SELECT id FROM purchase_items WHERE device_id = ? LIMIT 1')
          .get(item.device_id);
        if (dupDevicePurchase) {
          throw new ApiError(409, 'DUPLICATE_PURCHASE', `Device for item ${item.public_id} already has an immutable purchase record`);
        }

        if (requireInspection) {
          const receiving = this.db
            .prepare('SELECT id FROM device_receiving_records WHERE sell_order_item_id = ?')
            .get(item.id);
          if (!receiving) {
            throw new ApiError(
              400,
              'RECEIVING_RECORD_MISSING',
              `Item ${item.public_id} lacks a checkpoint receiving record`
            );
          }

          const latestIns = this.db
            .prepare('SELECT id, status, imei_matched, lock_check_passed FROM device_inspections WHERE sell_order_item_id = ? ORDER BY id DESC LIMIT 1')
            .get(item.id) as
            | { id: number; status: string; imei_matched: number; lock_check_passed: number }
            | undefined;

          if (!latestIns || !['PASSED', 'REVISED_OFFER_NEEDED'].includes(latestIns.status)) {
            throw new ApiError(
              400,
              'MANDATORY_INSPECTION_MISSING',
              `Item ${item.public_id} requires a completed physical checkpoint inspection before purchase`
            );
          }
          if (latestIns.imei_matched !== 1 || latestIns.lock_check_passed !== 1) {
            throw new ApiError(
              400,
              'INSPECTION_VERIFICATION_FAILED',
              `Item ${item.public_id} failed IMEI or device lock verification at inspection`
            );
          }
          if (
            requireFinalApproval &&
            latestIns.status === 'REVISED_OFFER_NEEDED' &&
            item.item_status !== 'FINAL_APPROVED_BY_SELLER'
          ) {
            throw new ApiError(
              400,
              'FINAL_OFFER_APPROVAL_REQUIRED',
              `Item ${item.public_id} requires seller acceptance of the revised post-inspection offer before purchase`
            );
          }
        }

        // Check if a post-inspection / revised offer was issued; if so, seller MUST have explicitly accepted it
        const latestFinalOffer = this.db
          .prepare(`
            SELECT id, status FROM price_offers
            WHERE sell_order_item_id = ? AND offer_stage IN ('POST_INSPECTION', 'REVISED')
            ORDER BY id DESC LIMIT 1
          `)
          .get(item.id) as { id: number; status: string } | undefined;

        if (requireFinalApproval && latestFinalOffer && latestFinalOffer.status !== 'ACCEPTED') {
          throw new ApiError(
            400,
            'FINAL_OFFER_APPROVAL_REQUIRED',
            `Item ${item.public_id} has a ${latestFinalOffer.status} final/revised offer that must be explicitly accepted by the seller`
          );
        }

        const acceptance = this.db
          .prepare("SELECT id FROM seller_order_acceptances WHERE sell_order_item_id = ? AND decision = 'ACCEPTED' ORDER BY id DESC LIMIT 1")
          .get(item.id);
        if (!acceptance) {
          throw new ApiError(
            400,
            'SELLER_ACCEPTANCE_MISSING',
            `Item ${item.public_id} lacks recorded seller price acceptance`
          );
        }

        const devCompliance = this.db
          .prepare(`
            SELECT review_status, is_suspicious, suspicious_reason,
                   ocr_extracted_imei1, ocr_extracted_imei2, ocr_confirmed_by_seller
            FROM devices WHERE id = ?
          `)
          .get(item.device_id) as
          | {
              review_status: string;
              is_suspicious: number;
              suspicious_reason: string | null;
              ocr_extracted_imei1: string | null;
              ocr_extracted_imei2: string | null;
              ocr_confirmed_by_seller: number;
            }
          | undefined;

        if (!devCompliance || devCompliance.review_status === 'REJECTED') {
          throw new ApiError(
            400,
            'DEVICE_REJECTED',
            `Item ${item.public_id} device has been rejected during review and cannot be purchased`
          );
        }
        if (devCompliance.is_suspicious === 1) {
          throw new ApiError(
            400,
            'DEVICE_FLAGGED_SUSPICIOUS',
            `Item ${item.public_id} is flagged suspicious (${devCompliance.suspicious_reason || 'review required'}) and cannot be approved for purchase`
          );
        }
        if ((devCompliance.ocr_extracted_imei1 || devCompliance.ocr_extracted_imei2) && devCompliance.ocr_confirmed_by_seller !== 1) {
          throw new ApiError(
            400,
            'OCR_IMEI_UNCONFIRMED',
            `Item ${item.public_id} has OCR-extracted IMEIs that were not confirmed by the seller`
          );
        }
      }

      let batchAmountPaise = 0;
      for (const item of selectedItems) {
        batchAmountPaise += item.approved_price_paise || item.current_offer_paise;
      }

      const purchasePublicId = generatePublicId('pur');
      const purchaseNumber = generateImmutableRef('PUR');

      let resolvedBranchId = order.orderBranchId;
      if (!resolvedBranchId && order.assignedCheckpointId) {
        const cpBr = this.db.prepare('SELECT branch_id FROM checkpoints WHERE id = ?').get(order.assignedCheckpointId) as
          | { branch_id: number | null }
          | undefined;
        resolvedBranchId = cpBr?.branch_id ?? null;
      }
      if (!resolvedBranchId) {
        const hqBr = this.db.prepare("SELECT id FROM branches WHERE branch_code = 'BLR-HQ'").get() as { id: number } | undefined;
        resolvedBranchId = hqBr?.id ?? null;
      }

      const purRes = this.db
        .prepare(`
          INSERT INTO purchase_records (
            public_id, purchase_number, sell_order_id, seller_id, approved_by,
            total_items, total_amount_paise, branch_id, status, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?)
        `)
        .run(
          purchasePublicId,
          purchaseNumber,
          order.id,
          order.seller_id,
          adminUserId,
          selectedItems.length,
          batchAmountPaise,
          resolvedBranchId,
          adminUserId,
          adminUserId
        );

      const purchaseRecordId = Number(purRes.lastInsertRowid);

      for (const item of selectedItems) {
        const finalPrice = item.approved_price_paise || item.current_offer_paise;
        this.db
          .prepare(`
            INSERT INTO purchase_items (
              public_id, purchase_record_id, sell_order_item_id, device_id,
              final_price_paise, tax_amount_paise, net_payable_paise
            ) VALUES (?, ?, ?, ?, ?, 0, ?)
          `)
          .run(generatePublicId('pit'), purchaseRecordId, item.id, item.device_id, finalPrice, finalPrice);

        this.db
          .prepare(`
            UPDATE sell_order_items
            SET item_status = 'APPROVED_FOR_PURCHASE', approved_price_paise = ?,
                version = version + 1, updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(finalPrice, adminUserId, item.id);

        this.db
          .prepare(`
            INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, 'APPROVED_FOR_PURCHASE', ?, ?)
          `)
          .run(order.id, item.id, item.item_status, adminUserId, `Approved under purchase ${purchaseNumber}`);

        this.db
          .prepare("UPDATE devices SET status = 'APPROVED', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(adminUserId, item.device_id);
      }

      const totalOrderApprovedRow = this.db
        .prepare(`
          SELECT COALESCE(SUM(pi.net_payable_paise), 0) AS totalApproved
          FROM purchase_items pi
          JOIN purchase_records pr ON pr.id = pi.purchase_record_id
          WHERE pr.sell_order_id = ? AND pr.status != 'CANCELLED'
        `)
        .get(order.id) as { totalApproved: number };

      this.db
        .prepare(`
          UPDATE sell_orders
          SET status = 'APPROVED_FOR_PURCHASE', final_approved_total_paise = ?,
              version = version + 1, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(totalOrderApprovedRow.totalApproved, adminUserId, order.id);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, 'APPROVED_FOR_PURCHASE', ?, ?)
        `)
        .run(order.id, order.status, adminUserId, `Purchase ${purchaseNumber} approved (${selectedItems.length} item(s))`);

      this.communication.notifyEvent({
        userId: order.seller_user_id,
        eventType: 'PURCHASE_COMPLETED',
        category: 'PURCHASE',
        title: `Purchase Approved: ${purchaseNumber}`,
        body: `${selectedItems.length} device(s) in order ${order.order_number} approved for payout of INR ${(batchAmountPaise / 100).toFixed(2)}.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'PURCHASE_APPROVED',
        entityType: 'purchase_records',
        entityId: purchasePublicId,
        after: { purchaseNumber, totalItems: selectedItems.length, totalAmountPaise: batchAmountPaise },
      });

      const inventoryIntake = this.growthAutomation.intakePurchasedDevices(adminUserId, purchaseRecordId);
      const loyaltyRes = this.growthAutomation.evaluatePurchaseLoyaltyRewards(
        adminUserId,
        order.seller_id,
        order.id,
        purchaseRecordId,
        batchAmountPaise
      );

      return {
        publicId: purchasePublicId,
        purchaseNumber,
        status: 'APPROVED',
        totalItems: selectedItems.length,
        totalAmountPaise: batchAmountPaise,
        inventoryIntake,
        loyaltyRewardsAwarded: loyaltyRes.awarded,
      };
    })();

    const indemnityRes = await this.docAutomation.triggerStageDocuments(
      adminUserId,
      'PRE_PURCHASE_COMPLETION',
      { orderPublicId, purchasePublicId: result.publicId },
      { automatic: true }
    );
    const purchaseRes = await this.docAutomation.triggerStageDocuments(
      adminUserId,
      'PURCHASE_CONFIRMED',
      { orderPublicId, purchasePublicId: result.publicId },
      { automatic: true }
    );

    return {
      ...result,
      triggeredDocuments: [...indemnityRes.triggered, ...purchaseRes.triggered],
    };
  }

  async recordPayment(
    adminUserId: number,
    input: {
      purchasePublicId: string;
      bankAccountPublicId?: string;
      paymentMode: 'IMPS' | 'NEFT' | 'RTGS' | 'UPI' | 'CASH_AT_CHECKPOINT';
      amountPaise: number;
      utrNumber?: string;
      providerName?: string;
      markCompleted: boolean;
    }
  ) {
    const purchase = this.db
      .prepare('SELECT id, public_id, sell_order_id, seller_id, total_amount_paise, status FROM purchase_records WHERE public_id = ?')
      .get(input.purchasePublicId) as
      | {
          id: number;
          public_id: string;
          sell_order_id: number;
          seller_id: number;
          total_amount_paise: number;
          status: string;
        }
      | undefined;

    if (!purchase) {
      throw new ApiError(404, 'PURCHASE_NOT_FOUND', 'Purchase record not found');
    }
    if (!['APPROVED', 'PAYMENT_INITIATED'].includes(purchase.status)) {
      throw new ApiError(400, 'INVALID_PURCHASE_STATUS', `Cannot record payment for purchase in status ${purchase.status}`);
    }

    const allocatedSummary = this.db
      .prepare(`
        SELECT COALESCE(SUM(amount_paise), 0) AS allocatedPaise
        FROM payment_records
        WHERE purchase_record_id = ? AND status NOT IN ('FAILED', 'REVERSED')
      `)
      .get(purchase.id) as { allocatedPaise: number };

    const remainingPayablePaise = purchase.total_amount_paise - allocatedSummary.allocatedPaise;
    if (input.amountPaise > remainingPayablePaise) {
      throw new ApiError(
        400,
        'PAYMENT_EXCEEDS_PURCHASE_VALUE',
        `Payment amount (${input.amountPaise} paise) exceeds remaining approved purchase balance (${remainingPayablePaise} paise)`
      );
    }

    let bankAccountId: number | null = null;
    if (input.bankAccountPublicId) {
      const bank = this.db
        .prepare('SELECT id FROM seller_bank_accounts WHERE public_id = ? AND seller_id = ? AND deleted_at IS NULL')
        .get(input.bankAccountPublicId, purchase.seller_id) as { id: number } | undefined;
      if (!bank) throw new ApiError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found for seller');
      bankAccountId = bank.id;
    } else if (input.paymentMode !== 'CASH_AT_CHECKPOINT') {
      const primary = this.db
        .prepare('SELECT id FROM seller_bank_accounts WHERE seller_id = ? AND deleted_at IS NULL ORDER BY is_primary DESC, id DESC LIMIT 1')
        .get(purchase.seller_id) as { id: number } | undefined;
      if (!primary) {
        throw new ApiError(400, 'BANK_ACCOUNT_REQUIRED', 'Seller bank account is required for non-cash payouts');
      }
      bankAccountId = primary.id;
    }

    const paymentPublicId = generatePublicId('pay');
    const paymentRef = generateImmutableRef('PAY');

    const result = this.db.transaction(() => {
      const paymentStatus = input.markCompleted ? 'COMPLETED' : 'INITIATED';
      const payRes = this.db
        .prepare(`
          INSERT INTO payment_records (
            public_id, payment_reference, purchase_record_id, seller_id, bank_account_id,
            payment_mode, amount_paise, status, initiated_by, approved_by, paid_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'COMPLETED' THEN datetime('now') ELSE NULL END)
        `)
        .run(
          paymentPublicId,
          paymentRef,
          purchase.id,
          purchase.seller_id,
          bankAccountId,
          input.paymentMode,
          input.amountPaise,
          paymentStatus,
          adminUserId,
          input.markCompleted ? adminUserId : null,
          paymentStatus
        );

      const paymentRecordId = Number(payRes.lastInsertRowid);

      const purItems = this.db
        .prepare('SELECT id, sell_order_item_id, device_id, net_payable_paise FROM purchase_items WHERE purchase_record_id = ?')
        .all(purchase.id) as Array<{ id: number; sell_order_item_id: number; device_id: number; net_payable_paise: number }>;

      let remaining = input.amountPaise;
      for (const pi of purItems) {
        if (remaining <= 0) break;
        const alreadyItemAllocRow = this.db
          .prepare(`
            SELECT COALESCE(SUM(pa.allocated_amount_paise), 0) AS alloc
            FROM payment_allocations pa
            JOIN payment_records pr ON pr.id = pa.payment_record_id
            WHERE pa.purchase_item_id = ? AND pr.status NOT IN ('FAILED', 'REVERSED')
          `)
          .get(pi.id) as { alloc: number };
        const itemRemaining = Math.max(0, pi.net_payable_paise - alreadyItemAllocRow.alloc);
        const alloc = Math.min(remaining, itemRemaining);
        remaining -= alloc;
        this.db
          .prepare('INSERT INTO payment_allocations (payment_record_id, purchase_item_id, allocated_amount_paise) VALUES (?, ?, ?)')
          .run(paymentRecordId, pi.id, alloc);
      }

      if (input.utrNumber) {
        this.db
          .prepare('INSERT INTO payment_references (payment_record_id, provider_name, utr_number) VALUES (?, ?, ?)')
          .run(paymentRecordId, input.providerName || 'MANUAL_BANK_TRANSFER', input.utrNumber);
      }

      if (input.markCompleted) {
        const completedPaidRow = this.db
          .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS paidTotal FROM payment_records WHERE purchase_record_id = ? AND status = 'COMPLETED'")
          .get(purchase.id) as { paidTotal: number };

        if (completedPaidRow.paidTotal >= purchase.total_amount_paise) {
          const now = new Date();
          const fyStart = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
          const fy = `${fyStart}-${String(fyStart + 1).slice(-2)}`;

          this.db
            .prepare(`
              INSERT OR IGNORE INTO purchase_registers (
                public_id, register_entry_number, purchase_record_id, payment_record_id,
                seller_id, entry_date, gross_amount_paise, deductions_paise, net_amount_paise,
                gst_amount_paise, financial_year, recorded_by
              ) VALUES (?, ?, ?, ?, ?, date('now'), ?, 0, ?, 0, ?, ?)
            `)
            .run(
              generatePublicId('reg'),
              generateImmutableRef('REG'),
              purchase.id,
              paymentRecordId,
              purchase.seller_id,
              purchase.total_amount_paise,
              purchase.total_amount_paise,
              fy,
              adminUserId
            );

          this.db
            .prepare("UPDATE purchase_records SET status = 'PAID', completed_at = datetime('now'), updated_by = ?, updated_at = datetime('now') WHERE id = ?")
            .run(adminUserId, purchase.id);

          for (const pi of purItems) {
            this.db
              .prepare("UPDATE sell_order_items SET item_status = 'PURCHASED', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
              .run(adminUserId, pi.sell_order_item_id);
            this.db.prepare("UPDATE devices SET status = 'PURCHASED', updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(adminUserId, pi.device_id);
          }

          const orderRow = this.db.prepare('SELECT status FROM sell_orders WHERE id = ?').get(purchase.sell_order_id) as { status: string };
          this.db
            .prepare("UPDATE sell_orders SET status = 'COMPLETED', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
            .run(adminUserId, purchase.sell_order_id);

          this.db
            .prepare(`
              INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
              VALUES (?, ?, 'COMPLETED', ?, ?)
            `)
            .run(purchase.sell_order_id, orderRow.status, adminUserId, `Payment ${paymentRef} completed`);
        } else {
          this.db
            .prepare("UPDATE purchase_records SET status = 'PAYMENT_INITIATED', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
            .run(adminUserId, purchase.id);
        }
      } else {
        this.db
          .prepare("UPDATE purchase_records SET status = 'PAYMENT_INITIATED', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(adminUserId, purchase.id);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: `PAYMENT_${paymentStatus}`,
        entityType: 'payment_records',
        entityId: paymentPublicId,
        after: { paymentReference: paymentRef, amountPaise: input.amountPaise, paymentMode: input.paymentMode },
      });

      const sellerOwner = this.db
        .prepare('SELECT user_id FROM seller_profiles WHERE id = ?')
        .get(purchase.seller_id) as { user_id: number } | undefined;

      if (sellerOwner) {
        this.communication.notifyEvent({
          userId: sellerOwner.user_id,
          eventType: 'PAYMENT_UPDATED',
          category: 'PAYMENT',
          title:
            paymentStatus === 'COMPLETED'
              ? `Payment Completed (${paymentRef})`
              : `Payment Initiated (${paymentRef})`,
          body: `Payout of INR ${(input.amountPaise / 100).toFixed(2)} via ${input.paymentMode} is ${paymentStatus.toLowerCase()}.${input.utrNumber ? ` UTR: ${input.utrNumber}` : ''}`,
          referenceType: 'payments',
          referenceId: paymentPublicId,
        });
      }

      return {
        publicId: paymentPublicId,
        paymentReference: paymentRef,
        status: paymentStatus,
        amountPaise: input.amountPaise,
      };
    })();

    let triggeredDocuments: Array<{ documentNumber: string; documentType: string; publicId: string }> = [];
    if (result.status === 'COMPLETED') {
      const trig = await this.docAutomation.triggerStageDocuments(
        adminUserId,
        'PAYMENT_RECORDED',
        { purchasePublicId: input.purchasePublicId, paymentPublicId: result.publicId },
        { automatic: true }
      );
      triggeredDocuments = trig.triggered;
    }

    return { ...result, triggeredDocuments };
  }

  async completeOrder(
    adminUserId: number,
    orderPublicId: string,
    input: { targetStatus?: 'CLOSED' | 'PURCHASE_COMPLETED'; notes?: string; expectedVersion?: number }
  ) {
    const order = this.db
      .prepare('SELECT id, public_id, order_number, seller_id, status, version FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
      .get(orderPublicId) as
      | { id: number; public_id: string; order_number: string; seller_id: number; status: string; version: number }
      | undefined;

    if (!order) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }
    if (input.expectedVersion !== undefined && order.version !== input.expectedVersion) {
      throw new ApiError(
        409,
        'CONCURRENT_MODIFICATION',
        `Order ${orderPublicId} was modified concurrently (expected v${input.expectedVersion}, actual v${order.version})`
      );
    }

    const requireSignedDocs = this.settings.getBoolean('orders.require_signed_docs_for_completion', true);
    if (requireSignedDocs) {
      const signedDoc = this.db
        .prepare(`
          SELECT d.id FROM documents d
          LEFT JOIN purchase_records pr ON pr.id = d.purchase_record_id
          WHERE d.status = 'SIGNED'
            AND (d.sell_order_id = ? OR pr.sell_order_id = ?)
          LIMIT 1
        `)
        .get(order.id, order.id);

      if (!signedDoc) {
        throw new ApiError(
          400,
          'SIGNED_DOCUMENTATION_REQUIRED',
          'At least one signed legal procurement document (Agreement, Ownership Declaration, or Purchase Receipt) is required before completing/closing this order'
        );
      }
    }

    const unpaidPurchases = this.db
      .prepare("SELECT purchase_number FROM purchase_records WHERE sell_order_id = ? AND status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYMENT_INITIATED')")
      .all(order.id) as Array<{ purchase_number: string }>;

    if (unpaidPurchases.length > 0) {
      throw new ApiError(
        400,
        'UNPAID_PURCHASES_REMAIN',
        `Cannot close order while purchase(s) remain unpaid: ${unpaidPurchases.map((p) => p.purchase_number).join(', ')}`
      );
    }

    const targetStatus = input.targetStatus || 'CLOSED';
    const result = this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE sell_orders
          SET status = ?, closed_at = datetime('now'), version = version + 1, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(targetStatus, adminUserId, order.id);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(order.id, order.status, targetStatus, adminUserId, input.notes?.trim() || `Order marked ${targetStatus}`);

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: `ORDER_${targetStatus}`,
        entityType: 'sell_orders',
        entityId: orderPublicId,
        before: { status: order.status },
        after: { status: targetStatus, notes: input.notes },
      });

      const sellerOwner = this.db
        .prepare('SELECT user_id FROM seller_profiles WHERE id = ?')
        .get(order.seller_id) as { user_id: number } | undefined;

      if (sellerOwner) {
        this.communication.notifyEvent({
          userId: sellerOwner.user_id,
          eventType: 'PURCHASE_COMPLETED',
          category: 'PURCHASE',
          title: `Order Completed: ${order.order_number}`,
          body: `Your sell order ${order.order_number} has been finalized (${targetStatus.replaceAll('_', ' ')}).`,
          referenceType: 'sell_orders',
          referenceId: orderPublicId,
        });
      }

      return { orderPublicId, status: targetStatus };
    })();

    const trig = await this.docAutomation.triggerStageDocuments(
      adminUserId,
      'ORDER_COMPLETED',
      { orderPublicId },
      { automatic: true }
    );

    return { ...result, triggeredDocuments: trig.triggered };
  }

  async generateDocument(
    actorUserId: number,
    input: {
      templatePublicId?: string;
      templateCode?: string;
      documentType?: string;
      sellerPublicId?: string;
      orderPublicId?: string;
      purchasePublicId?: string;
      paymentPublicId?: string;
      shipmentPublicId?: string;
      receivingReportPublicId?: string;
      fields?: Record<string, string>;
    }
  ) {
    return this.docAutomation.generateDocument(actorUserId, input);
  }

  async signDocument(
    userId: number,
    signerRole: 'SELLER' | 'ADMIN' | 'WITNESS',
    documentPublicId: string,
    input: {
      signatureMethod: 'OTP_E_SIGN' | 'DRAWN_SIGNATURE' | 'AADHAAR_ESIGN_REF' | 'ADMIN_DIGITAL_SIGN' | 'ELECTRONIC_CONSENT';
      signatureReference: string;
      consentText: string;
      consentVersion?: string;
      signatureProvider?: string;
    },
    meta: { ipAddress?: string; userAgent?: string; sellerIdFilter?: number }
  ) {
    return this.docAutomation.signDocument(userId, signerRole, documentPublicId, input, meta);
  }
}
