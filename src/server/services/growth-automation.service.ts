import type { AppDatabase } from '../db/database.ts';
import type { AuthenticatedContext, SellerCategory } from '../models/types.ts';
import { generateImmutableRef, generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';

export const INVENTORY_STATUSES = [
  'IN_STOCK',
  'UNDER_TESTING',
  'REFURBISHMENT',
  'READY_FOR_RESALE',
  'SOLD',
  'RETURNED',
  'DAMAGED',
  'WRITTEN_OFF',
] as const;

export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export const INTERNAL_INVENTORY_DISCLAIMER =
  'Internal procurement inventory & movement tracking ledger only — this system does not provide or imply a customer-facing resale marketplace.';

export function assertBranchAccess(auth: AuthenticatedContext | undefined, branchId: number | null | undefined) {
  if (!auth || auth.userType !== 'ADMIN') return;
  if (auth.isSuperAdmin || !auth.restrictToAssignedBranches) return;
  const allowed = auth.assignedBranchIds || [];
  if (branchId === null || branchId === undefined || !allowed.includes(branchId)) {
    throw new ApiError(
      403,
      'BRANCH_ACCESS_DENIED',
      'Your staff account is restricted to assigned branches and cannot access records from this branch'
    );
  }
}

export function buildBranchFilterSql(
  auth: AuthenticatedContext | undefined,
  columnExpr: string,
  requestedBranchPublicId?: string,
  db?: AppDatabase
): { sql: string; params: unknown[] } {
  const conds: string[] = [];
  const params: unknown[] = [];

  if (requestedBranchPublicId && db) {
    const br = db.prepare('SELECT id FROM branches WHERE public_id = ?').get(requestedBranchPublicId) as
      | { id: number }
      | undefined;
    if (!br) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Requested branch not found');
    }
    assertBranchAccess(auth, br.id);
    conds.push(`${columnExpr} = ?`);
    params.push(br.id);
  } else if (auth && auth.userType === 'ADMIN' && !auth.isSuperAdmin && auth.restrictToAssignedBranches) {
    const allowed = auth.assignedBranchIds || [];
    if (allowed.length === 0) {
      conds.push('1 = 0');
    } else {
      conds.push(`${columnExpr} IN (${allowed.map(() => '?').join(', ')})`);
      params.push(...allowed);
    }
  }

  return {
    sql: conds.length > 0 ? conds.join(' AND ') : '1=1',
    params,
  };
}

export class GrowthAutomationService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly communication: CommunicationService;

  constructor(db: AppDatabase, communication?: CommunicationService) {
    this.db = db;
    this.audit = new AuditService(db);
    this.communication = communication || new CommunicationService(db);
  }

  // ==========================================================================
  // 1. SELLER LOYALTY, MILESTONES, REFERRALS & PROMOTIONAL CAMPAIGNS
  // ==========================================================================

  getOrCreateReferralCode(sellerId: number): string {
    const existing = this.db
      .prepare('SELECT referral_code FROM seller_referral_codes WHERE seller_id = ?')
      .get(sellerId) as { referral_code: string } | undefined;
    if (existing) return existing.referral_code;

    const seller = this.db
      .prepare('SELECT public_id, full_name FROM seller_profiles WHERE id = ?')
      .get(sellerId) as { public_id: string; full_name: string } | undefined;
    if (!seller) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller profile not found');
    }

    const prefix = seller.full_name
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4)
      .padEnd(4, 'X');
    const suffix = seller.public_id.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-5);
    const code = `RC${prefix}${suffix}`;

    this.db
      .prepare('INSERT OR IGNORE INTO seller_referral_codes (seller_id, referral_code) VALUES (?, ?)')
      .run(sellerId, code);

    const row = this.db
      .prepare('SELECT referral_code FROM seller_referral_codes WHERE seller_id = ?')
      .get(sellerId) as { referral_code: string };
    return row.referral_code;
  }

  private detectSelfReferralConflict(referrerSellerId: number, refereeSellerId: number): string | null {
    if (referrerSellerId === refereeSellerId) {
      return 'Self-referral attempted on the same seller profile';
    }

    const getIdentityMarkers = (sid: number) => {
      const profile = this.db
        .prepare(`
          SELECT sp.id, sp.user_id, sp.full_name, sp.pan_masked,
                 u.mobile_number, LOWER(COALESCE(u.email, '')) AS email
          FROM seller_profiles sp
          JOIN users u ON u.id = sp.user_id
          WHERE sp.id = ?
        `)
        .get(sid) as
        | {
            id: number;
            user_id: number;
            full_name: string;
            pan_masked: string | null;
            mobile_number: string;
            email: string;
          }
        | undefined;
      if (!profile) return null;

      const kycRows = this.db
        .prepare('SELECT pan_number_masked, aadhaar_last4_masked, gstin_verified FROM seller_kyc WHERE seller_id = ? AND deleted_at IS NULL')
        .all(sid) as Array<{ pan_number_masked: string | null; aadhaar_last4_masked: string | null; gstin_verified: string | null }>;

      const biz = this.db
        .prepare('SELECT gstin FROM seller_businesses WHERE seller_id = ? AND deleted_at IS NULL')
        .all(sid) as Array<{ gstin: string | null }>;

      const banks = this.db
        .prepare('SELECT account_number_encrypted, upi_id_masked FROM seller_bank_accounts WHERE seller_id = ? AND deleted_at IS NULL')
        .all(sid) as Array<{ account_number_encrypted: string; upi_id_masked: string | null }>;

      const panSet = new Set<string>();
      const gstinSet = new Set<string>();
      const bankAccSet = new Set<string>();
      const upiSet = new Set<string>();

      if (profile.pan_masked) panSet.add(profile.pan_masked.toUpperCase());
      for (const k of kycRows) {
        if (k.pan_number_masked) panSet.add(k.pan_number_masked.toUpperCase());
        if (k.gstin_verified) gstinSet.add(k.gstin_verified.toUpperCase());
      }
      for (const b of biz) {
        if (b.gstin) gstinSet.add(b.gstin.toUpperCase());
      }
      for (const bk of banks) {
        if (bk.account_number_encrypted && bk.account_number_encrypted !== 'UPI') {
          bankAccSet.add(bk.account_number_encrypted);
        }
        if (bk.upi_id_masked) upiSet.add(bk.upi_id_masked.toLowerCase());
      }

      return { profile, panSet, gstinSet, bankAccSet, upiSet };
    };

    const a = getIdentityMarkers(referrerSellerId);
    const b = getIdentityMarkers(refereeSellerId);
    if (!a || !b) return null;

    if (a.profile.user_id === b.profile.user_id) return 'Same user account cannot refer itself';
    if (a.profile.mobile_number === b.profile.mobile_number) return 'Matching registered mobile number detected';
    if (a.profile.email && b.profile.email && a.profile.email === b.profile.email) return 'Matching email address detected';

    for (const p of a.panSet) {
      if (b.panSet.has(p)) return 'Matching PAN identity detected across accounts';
    }
    for (const g of a.gstinSet) {
      if (b.gstinSet.has(g)) return 'Matching GSTIN detected across accounts';
    }
    for (const acc of a.bankAccSet) {
      if (b.bankAccSet.has(acc)) return 'Matching bank payout account detected across accounts';
    }
    for (const upi of a.upiSet) {
      if (b.upiSet.has(upi)) return 'Matching UPI payout ID detected across accounts';
    }

    return null;
  }

  applyReferralCode(sellerId: number, referralCodeInput: string) {
    const cleanCode = referralCodeInput.trim().toUpperCase();
    const refOwner = this.db
      .prepare('SELECT seller_id AS referrerSellerId, referral_code FROM seller_referral_codes WHERE UPPER(referral_code) = ?')
      .get(cleanCode) as { referrerSellerId: number; referral_code: string } | undefined;

    if (!refOwner) {
      throw new ApiError(404, 'REFERRAL_CODE_NOT_FOUND', 'Invalid referral code');
    }

    const existing = this.db
      .prepare('SELECT public_id, status, fraud_reason FROM seller_referrals WHERE referee_seller_id = ?')
      .get(sellerId) as { public_id: string; status: string; fraud_reason: string | null } | undefined;

    if (existing) {
      if (existing.status === 'BLOCKED_FRAUD') {
        throw new ApiError(403, 'SELF_REFERRAL_FRAUD_BLOCKED', existing.fraud_reason || 'Self-referral is prohibited');
      }
      throw new ApiError(409, 'REFERRAL_ALREADY_APPLIED', 'A referral code has already been applied to this seller account');
    }

    const campaign = this.db
      .prepare("SELECT id, referrer_reward_paise, referee_reward_paise FROM loyalty_campaigns WHERE campaign_type = 'REFERRAL_PROGRAM' AND is_active = 1 ORDER BY id DESC LIMIT 1")
      .get() as { id: number; referrer_reward_paise: number; referee_reward_paise: number } | undefined;

    const fraudReason = this.detectSelfReferralConflict(refOwner.referrerSellerId, sellerId);
    if (fraudReason) {
      const fraudPub = generatePublicId('ref');
      if (refOwner.referrerSellerId !== sellerId) {
        this.db
          .prepare(`
            INSERT OR IGNORE INTO seller_referrals (
              public_id, referrer_seller_id, referee_seller_id, referral_code_used, campaign_id,
              status, fraud_reason, referrer_reward_paise, referee_reward_paise
            ) VALUES (?, ?, ?, ?, ?, 'BLOCKED_FRAUD', ?, 0, 0)
          `)
          .run(fraudPub, refOwner.referrerSellerId, sellerId, refOwner.referral_code, campaign?.id ?? null, fraudReason);
      }
      this.audit.record({
        actorType: 'SELLER',
        action: 'SELF_REFERRAL_BLOCKED',
        entityType: 'seller_profiles',
        entityId: String(sellerId),
        after: { referralCode: cleanCode, referrerSellerId: refOwner.referrerSellerId, fraudReason },
      });
      throw new ApiError(
        403,
        'SELF_REFERRAL_FRAUD_BLOCKED',
        `Referral rejected: ${fraudReason}. Fraudulent self-referrals are strictly prohibited.`
      );
    }

    const publicId = generatePublicId('ref');
    this.db
      .prepare(`
        INSERT INTO seller_referrals (
          public_id, referrer_seller_id, referee_seller_id, referral_code_used, campaign_id,
          status, referrer_reward_paise, referee_reward_paise
        ) VALUES (?, ?, ?, ?, ?, 'REGISTERED', ?, ?)
      `)
      .run(
        publicId,
        refOwner.referrerSellerId,
        sellerId,
        refOwner.referral_code,
        campaign?.id ?? null,
        campaign?.referrer_reward_paise ?? 50000,
        campaign?.referee_reward_paise ?? 25000
      );

    this.audit.record({
      actorType: 'SELLER',
      action: 'REFERRAL_CODE_APPLIED',
      entityType: 'seller_referrals',
      entityId: publicId,
      after: { referrerSellerId: refOwner.referrerSellerId, refereeSellerId: sellerId, code: refOwner.referral_code },
    });

    return {
      publicId,
      referralCodeUsed: refOwner.referral_code,
      status: 'REGISTERED',
      referrerRewardPaise: campaign?.referrer_reward_paise ?? 50000,
      refereeRewardPaise: campaign?.referee_reward_paise ?? 25000,
    };
  }

  evaluatePurchaseLoyaltyRewards(
    actorUserId: number,
    sellerId: number,
    sellOrderId: number,
    purchaseRecordId: number,
    purchaseAmountPaise: number
  ) {
    const seller = this.db
      .prepare('SELECT id, user_id, seller_category, kyc_status FROM seller_profiles WHERE id = ?')
      .get(sellerId) as { id: number; user_id: number; seller_category: SellerCategory; kyc_status: string } | undefined;
    if (!seller) return { awarded: [] };

    const stats = this.db
      .prepare(`
        SELECT
          COUNT(DISTINCT pr.sell_order_id) AS completedOrders,
          COALESCE(SUM(pr.total_items), 0) AS acceptedDevices,
          COALESCE(SUM(pr.total_amount_paise), 0) AS totalProcurementPaise
        FROM purchase_records pr
        WHERE pr.seller_id = ? AND pr.status IN ('APPROVED', 'PAYMENT_INITIATED', 'PAID')
      `)
      .get(sellerId) as { completedOrders: number; acceptedDevices: number; totalProcurementPaise: number };

    const campaigns = this.db
      .prepare(`
        SELECT * FROM loyalty_campaigns
        WHERE is_active = 1
          AND (seller_category_scope = 'ALL' OR seller_category_scope = ?)
          AND (starts_at IS NULL OR datetime(starts_at) <= datetime('now'))
          AND (ends_at IS NULL OR datetime(ends_at) >= datetime('now'))
      `)
      .all(seller.seller_category) as Array<{
      id: number;
      code: string;
      title: string;
      campaign_type: 'MILESTONE' | 'REPEAT_SELLER' | 'REFERRAL_PROGRAM' | 'PROMO_CAMPAIGN';
      min_completed_orders: number;
      min_devices_sold: number;
      min_order_value_paise: number;
      reward_type: 'FLAT_BONUS_PAISE' | 'PERCENT_BONUS' | 'POINTS';
      reward_value: number;
      max_reward_paise: number | null;
      referrer_reward_paise: number;
      referee_reward_paise: number;
    }>;

    const awarded: Array<{ publicId: string; rewardSource: string; amountPaise: number; points: number }> = [];

    const calcReward = (c: (typeof campaigns)[number]) => {
      if (c.reward_type === 'POINTS') {
        return { amountPaise: 0, points: c.reward_value };
      }
      if (c.reward_type === 'PERCENT_BONUS') {
        const raw = Math.round((purchaseAmountPaise * c.reward_value) / 100);
        const capped = c.max_reward_paise ? Math.min(raw, c.max_reward_paise) : raw;
        return { amountPaise: capped, points: 0 };
      }
      return { amountPaise: c.reward_value, points: 0 };
    };

    for (const c of campaigns) {
      if (c.campaign_type === 'REFERRAL_PROGRAM') continue;
      if (stats.completedOrders < c.min_completed_orders) continue;
      if (stats.acceptedDevices < c.min_devices_sold) continue;
      if (purchaseAmountPaise < c.min_order_value_paise) continue;

      if (c.campaign_type === 'MILESTONE') {
        const dup = this.db
          .prepare('SELECT id FROM seller_loyalty_rewards WHERE seller_id = ? AND campaign_id = ? LIMIT 1')
          .get(sellerId, c.id);
        if (dup) continue;
      } else {
        const dup = this.db
          .prepare('SELECT id FROM seller_loyalty_rewards WHERE seller_id = ? AND campaign_id = ? AND sell_order_id = ? LIMIT 1')
          .get(sellerId, c.id, sellOrderId);
        if (dup) continue;
      }

      const rw = calcReward(c);
      if (rw.amountPaise === 0 && rw.points === 0) continue;

      const rewardPubId = generatePublicId('loy');
      const source =
        c.campaign_type === 'MILESTONE'
          ? 'MILESTONE'
          : c.campaign_type === 'REPEAT_SELLER'
          ? 'REPEAT_SELLER'
          : 'PROMO_CAMPAIGN';

      this.db
        .prepare(`
          INSERT INTO seller_loyalty_rewards (
            public_id, seller_id, campaign_id, reward_source, milestone_key,
            sell_order_id, purchase_record_id, amount_paise, points, status, notes, granted_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'EARNED', ?, ?)
        `)
        .run(
          rewardPubId,
          sellerId,
          c.id,
          source,
          c.code,
          sellOrderId,
          purchaseRecordId,
          rw.amountPaise,
          rw.points,
          `Triggered automatically by ${c.title}`,
          actorUserId
        );

      awarded.push({ publicId: rewardPubId, rewardSource: source, amountPaise: rw.amountPaise, points: rw.points });
    }

    // Qualify & reward pending referral if this seller is a referee
    const pendingRef = this.db
      .prepare("SELECT * FROM seller_referrals WHERE referee_seller_id = ? AND status = 'REGISTERED'")
      .get(sellerId) as
      | {
          id: number;
          public_id: string;
          referrer_seller_id: number;
          campaign_id: number | null;
          referrer_reward_paise: number;
          referee_reward_paise: number;
        }
      | undefined;

    if (pendingRef) {
      const fraudCheck = this.detectSelfReferralConflict(pendingRef.referrer_seller_id, sellerId);
      if (fraudCheck) {
        this.db
          .prepare("UPDATE seller_referrals SET status = 'BLOCKED_FRAUD', fraud_reason = ?, updated_at = datetime('now') WHERE id = ?")
          .run(fraudCheck, pendingRef.id);
      } else {
        this.db
          .prepare(`
            UPDATE seller_referrals
            SET status = 'REWARDED', qualifying_order_id = ?, rewarded_at = datetime('now'), updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(sellOrderId, pendingRef.id);

        if (pendingRef.referrer_reward_paise > 0) {
          const refRwId = generatePublicId('loy');
          this.db
            .prepare(`
              INSERT INTO seller_loyalty_rewards (
                public_id, seller_id, campaign_id, reward_source, milestone_key,
                sell_order_id, purchase_record_id, amount_paise, points, status, notes, granted_by
              ) VALUES (?, ?, ?, 'REFERRAL_REFERRER', ?, ?, ?, ?, 0, 'EARNED', ?, ?)
            `)
            .run(
              refRwId,
              pendingRef.referrer_seller_id,
              pendingRef.campaign_id,
              pendingRef.public_id,
              sellOrderId,
              purchaseRecordId,
              pendingRef.referrer_reward_paise,
              'Referral reward earned on referred seller qualifying purchase',
              actorUserId
            );
        }

        if (pendingRef.referee_reward_paise > 0) {
          const rfeRwId = generatePublicId('loy');
          this.db
            .prepare(`
              INSERT INTO seller_loyalty_rewards (
                public_id, seller_id, campaign_id, reward_source, milestone_key,
                sell_order_id, purchase_record_id, amount_paise, points, status, notes, granted_by
              ) VALUES (?, ?, ?, 'REFERRAL_REFEREE', ?, ?, ?, ?, 0, 'EARNED', ?, ?)
            `)
            .run(
              rfeRwId,
              sellerId,
              pendingRef.campaign_id,
              pendingRef.public_id,
              sellOrderId,
              purchaseRecordId,
              pendingRef.referee_reward_paise,
              'Welcome referral bonus earned on first qualifying purchase',
              actorUserId
            );
          awarded.push({
            publicId: rfeRwId,
            rewardSource: 'REFERRAL_REFEREE',
            amountPaise: pendingRef.referee_reward_paise,
            points: 0,
          });
        }
      }
    }

    if (awarded.length > 0) {
      this.communication.notifyEvent({
        userId: seller.user_id,
        eventType: 'LOYALTY_REWARD_EARNED',
        category: 'LOYALTY',
        title: 'Loyalty Reward Earned',
        body: `You earned ${awarded.length} loyalty reward(s) on your approved procurement purchase.`,
        referenceType: 'seller_profiles',
        referenceId: String(sellerId),
      });
    }

    return { awarded };
  }

  getSellerLoyaltySummary(sellerId: number) {
    const seller = this.db
      .prepare('SELECT public_id, seller_category FROM seller_profiles WHERE id = ?')
      .get(sellerId) as { public_id: string; seller_category: SellerCategory } | undefined;
    if (!seller) throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller not found');

    const referralCode = this.getOrCreateReferralCode(sellerId);

    const progress = this.db
      .prepare(`
        SELECT
          COUNT(DISTINCT pr.sell_order_id) AS completedOrders,
          COALESCE(SUM(pr.total_items), 0) AS acceptedDevices,
          COALESCE(SUM(pr.total_amount_paise), 0) AS totalProcurementPaise
        FROM purchase_records pr
        WHERE pr.seller_id = ? AND pr.status IN ('APPROVED', 'PAYMENT_INITIATED', 'PAID')
      `)
      .get(sellerId) as { completedOrders: number; acceptedDevices: number; totalProcurementPaise: number };

    const rewards = this.db
      .prepare(`
        SELECT r.public_id AS publicId, r.reward_source AS rewardSource, r.milestone_key AS milestoneKey,
               r.amount_paise AS amountPaise, r.points, r.status, r.notes,
               r.credited_at AS creditedAt, r.created_at AS createdAt,
               c.title AS campaignTitle, so.order_number AS orderNumber
        FROM seller_loyalty_rewards r
        LEFT JOIN loyalty_campaigns c ON c.id = r.campaign_id
        LEFT JOIN sell_orders so ON so.id = r.sell_order_id
        WHERE r.seller_id = ?
        ORDER BY r.id DESC
      `)
      .all(sellerId) as Array<Record<string, unknown>>;

    const totals = this.db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN status = 'EARNED' THEN amount_paise ELSE 0 END), 0) AS earnedPendingPaise,
          COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN amount_paise ELSE 0 END), 0) AS approvedPaise,
          COALESCE(SUM(CASE WHEN status = 'CREDITED' THEN amount_paise ELSE 0 END), 0) AS creditedPaise,
          COALESCE(SUM(CASE WHEN status != 'REVOKED' THEN points ELSE 0 END), 0) AS totalPoints
        FROM seller_loyalty_rewards
        WHERE seller_id = ?
      `)
      .get(sellerId) as Record<string, number>;

    const referralsMade = this.db
      .prepare(`
        SELECT sr.public_id AS publicId, sr.referral_code_used AS referralCodeUsed,
               sr.status, sr.fraud_reason AS fraudReason,
               sr.referrer_reward_paise AS referrerRewardPaise,
               sr.rewarded_at AS rewardedAt, sr.created_at AS createdAt,
               sp.public_id AS refereeSellerPublicId, sp.full_name AS refereeName
        FROM seller_referrals sr
        JOIN seller_profiles sp ON sp.id = sr.referee_seller_id
        WHERE sr.referrer_seller_id = ?
        ORDER BY sr.id DESC
      `)
      .all(sellerId);

    const activeCampaigns = this.db
      .prepare(`
        SELECT public_id AS publicId, code, title, description, campaign_type AS campaignType,
               seller_category_scope AS sellerCategoryScope, min_completed_orders AS minCompletedOrders,
               min_devices_sold AS minDevicesSold, min_order_value_paise AS minOrderValuePaise,
               reward_type AS rewardType, reward_value AS rewardValue, max_reward_paise AS maxRewardPaise,
               referrer_reward_paise AS referrerRewardPaise, referee_reward_paise AS refereeRewardPaise,
               starts_at AS startsAt, ends_at AS endsAt
        FROM loyalty_campaigns
        WHERE is_active = 1
          AND (seller_category_scope = 'ALL' OR seller_category_scope = ?)
        ORDER BY id ASC
      `)
      .all(seller.seller_category);

    return {
      sellerPublicId: seller.public_id,
      referralCode,
      progress,
      totals,
      rewards,
      referralsMade,
      activeCampaigns,
    };
  }

  listLoyaltyOverviewAdmin() {
    const campaigns = this.db
      .prepare(`
        SELECT public_id AS publicId, code, title, description, campaign_type AS campaignType,
               seller_category_scope AS sellerCategoryScope, min_completed_orders AS minCompletedOrders,
               min_devices_sold AS minDevicesSold, min_order_value_paise AS minOrderValuePaise,
               reward_type AS rewardType, reward_value AS rewardValue, max_reward_paise AS maxRewardPaise,
               referrer_reward_paise AS referrerRewardPaise, referee_reward_paise AS refereeRewardPaise,
               starts_at AS startsAt, ends_at AS endsAt, is_active AS isActive, created_at AS createdAt
        FROM loyalty_campaigns
        ORDER BY id DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const rewards = this.db
      .prepare(`
        SELECT r.public_id AS publicId, sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               sp.seller_category AS sellerCategory, r.reward_source AS rewardSource,
               r.milestone_key AS milestoneKey, r.amount_paise AS amountPaise, r.points,
               r.status, r.notes, r.credited_at AS creditedAt, r.created_at AS createdAt,
               c.title AS campaignTitle, so.order_number AS orderNumber
        FROM seller_loyalty_rewards r
        JOIN seller_profiles sp ON sp.id = r.seller_id
        LEFT JOIN loyalty_campaigns c ON c.id = r.campaign_id
        LEFT JOIN sell_orders so ON so.id = r.sell_order_id
        ORDER BY r.id DESC
        LIMIT 100
      `)
      .all();

    const referrals = this.db
      .prepare(`
        SELECT sr.public_id AS publicId, sr.referral_code_used AS referralCodeUsed, sr.status,
               sr.fraud_reason AS fraudReason, sr.referrer_reward_paise AS referrerRewardPaise,
               sr.referee_reward_paise AS refereeRewardPaise, sr.rewarded_at AS rewardedAt,
               sr.created_at AS createdAt,
               ref.public_id AS referrerPublicId, ref.full_name AS referrerName,
               rfe.public_id AS refereePublicId, rfe.full_name AS refereeName
        FROM seller_referrals sr
        JOIN seller_profiles ref ON ref.id = sr.referrer_seller_id
        JOIN seller_profiles rfe ON rfe.id = sr.referee_seller_id
        ORDER BY sr.id DESC
        LIMIT 100
      `)
      .all();

    const summary = this.db
      .prepare(`
        SELECT
          COUNT(*) AS totalRewards,
          COALESCE(SUM(CASE WHEN status != 'REVOKED' THEN amount_paise ELSE 0 END), 0) AS totalRewardValuePaise,
          COALESCE(SUM(CASE WHEN status = 'CREDITED' THEN amount_paise ELSE 0 END), 0) AS creditedValuePaise,
          (SELECT COUNT(*) FROM seller_referrals WHERE status = 'BLOCKED_FRAUD') AS blockedSelfReferrals,
          (SELECT COUNT(*) FROM seller_referrals WHERE status = 'REWARDED') AS rewardedReferrals
        FROM seller_loyalty_rewards
      `)
      .get();

    return {
      summary,
      campaigns: campaigns.map((c) => ({ ...c, isActive: c.isActive === 1 })),
      rewards,
      referrals,
    };
  }

  createCampaign(
    adminUserId: number,
    input: {
      code: string;
      title: string;
      description?: string;
      campaignType: 'MILESTONE' | 'REPEAT_SELLER' | 'REFERRAL_PROGRAM' | 'PROMO_CAMPAIGN';
      sellerCategoryScope?: 'ALL' | 'INDIVIDUAL' | 'SHOP' | 'BULK';
      minCompletedOrders?: number;
      minDevicesSold?: number;
      minOrderValuePaise?: number;
      rewardType: 'FLAT_BONUS_PAISE' | 'PERCENT_BONUS' | 'POINTS';
      rewardValue: number;
      maxRewardPaise?: number;
      referrerRewardPaise?: number;
      refereeRewardPaise?: number;
      startsAt?: string;
      endsAt?: string;
      isActive?: boolean;
    }
  ) {
    const cleanCode = input.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const dup = this.db.prepare('SELECT id FROM loyalty_campaigns WHERE code = ?').get(cleanCode);
    if (dup) throw new ApiError(409, 'CAMPAIGN_CODE_EXISTS', `Campaign code ${cleanCode} already exists`);

    const publicId = generatePublicId('cmp');
    this.db
      .prepare(`
        INSERT INTO loyalty_campaigns (
          public_id, code, title, description, campaign_type, seller_category_scope,
          min_completed_orders, min_devices_sold, min_order_value_paise,
          reward_type, reward_value, max_reward_paise, referrer_reward_paise, referee_reward_paise,
          starts_at, ends_at, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        publicId,
        cleanCode,
        input.title.trim(),
        input.description?.trim() || null,
        input.campaignType,
        input.sellerCategoryScope || 'ALL',
        input.minCompletedOrders ?? 1,
        input.minDevicesSold ?? 0,
        input.minOrderValuePaise ?? 0,
        input.rewardType,
        input.rewardValue,
        input.maxRewardPaise ?? null,
        input.referrerRewardPaise ?? 0,
        input.refereeRewardPaise ?? 0,
        input.startsAt ?? null,
        input.endsAt ?? null,
        input.isActive === false ? 0 : 1,
        adminUserId
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'LOYALTY_CAMPAIGN_CREATED',
      entityType: 'loyalty_campaigns',
      entityId: publicId,
      after: { ...input, code: cleanCode },
    });

    return { publicId, code: cleanCode, title: input.title.trim() };
  }

  updateCampaign(
    adminUserId: number,
    campaignPublicId: string,
    input: {
      title?: string;
      description?: string;
      rewardValue?: number;
      minCompletedOrders?: number;
      minDevicesSold?: number;
      isActive?: boolean;
    }
  ) {
    const cmp = this.db
      .prepare('SELECT id FROM loyalty_campaigns WHERE public_id = ?')
      .get(campaignPublicId) as { id: number } | undefined;
    if (!cmp) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Loyalty campaign not found');

    this.db
      .prepare(`
        UPDATE loyalty_campaigns
        SET title = COALESCE(?, title),
            description = COALESCE(?, description),
            reward_value = COALESCE(?, reward_value),
            min_completed_orders = COALESCE(?, min_completed_orders),
            min_devices_sold = COALESCE(?, min_devices_sold),
            is_active = COALESCE(?, is_active),
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(
        input.title?.trim() ?? null,
        input.description?.trim() ?? null,
        input.rewardValue ?? null,
        input.minCompletedOrders ?? null,
        input.minDevicesSold ?? null,
        input.isActive === undefined ? null : input.isActive ? 1 : 0,
        cmp.id
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'LOYALTY_CAMPAIGN_UPDATED',
      entityType: 'loyalty_campaigns',
      entityId: campaignPublicId,
      after: input,
    });

    return { publicId: campaignPublicId, updated: true };
  }

  updateLoyaltyRewardStatus(
    adminUserId: number,
    rewardPublicId: string,
    status: 'APPROVED' | 'CREDITED' | 'REVOKED',
    notes?: string
  ) {
    const rw = this.db
      .prepare('SELECT id, seller_id, status, amount_paise FROM seller_loyalty_rewards WHERE public_id = ?')
      .get(rewardPublicId) as { id: number; seller_id: number; status: string; amount_paise: number } | undefined;
    if (!rw) throw new ApiError(404, 'LOYALTY_REWARD_NOT_FOUND', 'Loyalty reward not found');

    this.db
      .prepare(`
        UPDATE seller_loyalty_rewards
        SET status = ?,
            notes = COALESCE(?, notes),
            credited_at = CASE WHEN ? = 'CREDITED' THEN datetime('now') ELSE credited_at END,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(status, notes?.trim() || null, status, rw.id);

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: `LOYALTY_REWARD_${status}`,
      entityType: 'seller_loyalty_rewards',
      entityId: rewardPublicId,
      before: { status: rw.status },
      after: { status, notes },
    });

    return { publicId: rewardPublicId, status };
  }

  grantManualLoyaltyReward(
    adminUserId: number,
    input: { sellerPublicId: string; amountPaise: number; points?: number; notes: string }
  ) {
    const seller = this.db
      .prepare('SELECT id, user_id FROM seller_profiles WHERE public_id = ? AND deleted_at IS NULL')
      .get(input.sellerPublicId) as { id: number; user_id: number } | undefined;
    if (!seller) throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller not found');

    const publicId = generatePublicId('loy');
    this.db
      .prepare(`
        INSERT INTO seller_loyalty_rewards (
          public_id, seller_id, reward_source, milestone_key, amount_paise, points, status, notes, granted_by
        ) VALUES (?, ?, 'ADMIN_BONUS', 'ADMIN_GRANT', ?, ?, 'APPROVED', ?, ?)
      `)
      .run(publicId, seller.id, input.amountPaise, input.points ?? 0, input.notes.trim(), adminUserId);

    this.communication.notifyEvent({
      userId: seller.user_id,
      eventType: 'LOYALTY_REWARD_EARNED',
      category: 'LOYALTY',
      title: 'Loyalty Bonus Granted',
      body: `An administrative loyalty reward of INR ${(input.amountPaise / 100).toFixed(2)} has been approved: ${input.notes.trim()}.`,
      referenceType: 'seller_loyalty_rewards',
      referenceId: publicId,
    });

    return { publicId, sellerPublicId: input.sellerPublicId, amountPaise: input.amountPaise, status: 'APPROVED' };
  }

  // ==========================================================================
  // 2. BULK SELLER TOOLS, BULK OFFER REVIEW, REPEAT ORDERS & SELLER REPORTS
  // ==========================================================================

  getSellerBulkDashboard(sellerId: number) {
    const metrics = this.db
      .prepare(`
        SELECT
          COUNT(*) AS totalOrders,
          SUM(CASE WHEN order_type = 'BULK' THEN 1 ELSE 0 END) AS bulkOrders,
          SUM(CASE WHEN is_repeat_order = 1 THEN 1 ELSE 0 END) AS repeatOrders,
          COALESCE(SUM(total_declared_devices), 0) AS totalSubmittedDevices,
          COALESCE(SUM(expected_total_paise), 0) AS totalQuotedPaise,
          COALESCE(SUM(final_approved_total_paise), 0) AS totalApprovedPaise
        FROM sell_orders
        WHERE seller_id = ? AND deleted_at IS NULL
      `)
      .get(sellerId) as Record<string, number>;

    const deviceBreakdown = this.db
      .prepare(`
        SELECT
          COUNT(*) AS totalItems,
          SUM(CASE WHEN soi.item_status IN ('APPROVED_FOR_PURCHASE', 'PURCHASED', 'PURCHASE_COMPLETED', 'PAID') THEN 1 ELSE 0 END) AS acceptedItems,
          SUM(CASE WHEN soi.item_status IN ('INSPECTION_FAILED', 'REJECTED', 'RETURNED') THEN 1 ELSE 0 END) AS rejectedItems,
          SUM(CASE WHEN soi.item_status IN ('OFFER_SENT', 'INITIAL_OFFER_GENERATED', 'REVISED_OFFER_SENT', 'FINAL_OFFER_GENERATED', 'AWAITING_SELLER_ACCEPTANCE', 'AWAITING_FINAL_SELLER_APPROVAL') THEN 1 ELSE 0 END) AS pendingOfferReviewItems
        FROM sell_order_items soi
        JOIN sell_orders so ON so.id = soi.sell_order_id
        WHERE so.seller_id = ? AND so.deleted_at IS NULL
      `)
      .get(sellerId) as Record<string, number>;

    const pendingOffers = this.db
      .prepare(`
        SELECT po.public_id AS offerPublicId, po.offer_stage AS offerStage,
               po.offered_amount_paise AS offeredAmountPaise, po.valid_until AS validUntil,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               soi.public_id AS itemPublicId,
               b.name AS brandName, dm.model_name AS modelName, di.imei_1 AS imei1
        FROM price_offers po
        JOIN sell_order_items soi ON soi.id = po.sell_order_item_id
        JOIN sell_orders so ON so.id = po.sell_order_id
        JOIN devices d ON d.id = soi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE so.seller_id = ? AND po.status = 'PENDING' AND so.deleted_at IS NULL
        ORDER BY po.id DESC
        LIMIT 100
      `)
      .all(sellerId);

    const recentBulkBatches = this.db
      .prepare(`
        SELECT public_id AS publicId, original_filename AS filename, status,
               total_rows AS totalRows, valid_rows AS validRows,
               (invalid_rows + duplicate_rows) AS errorRows,
               created_at AS createdAt
        FROM bulk_upload_batches
        WHERE seller_id = ?
        ORDER BY id DESC
        LIMIT 20
      `)
      .all(sellerId);

    const recentOrders = this.db
      .prepare(`
        SELECT public_id AS publicId, order_number AS orderNumber, order_type AS submissionType,
               fulfillment_mode AS fulfillmentMode, is_repeat_order AS isRepeatOrder,
               status, total_declared_devices AS totalDevices,
               expected_total_paise AS totalInitialQuotePaise,
               final_approved_total_paise AS finalApprovedTotalPaise,
               created_at AS createdAt
        FROM sell_orders
        WHERE seller_id = ? AND deleted_at IS NULL
        ORDER BY id DESC
        LIMIT 20
      `)
      .all(sellerId) as Array<Record<string, unknown>>;

    return {
      metrics,
      deviceBreakdown,
      pendingOffers,
      recentBulkBatches,
      recentOrders: recentOrders.map((o) => ({ ...o, isRepeatOrder: o.isRepeatOrder === 1 })),
    };
  }

  getSellerWiseReports(auth?: AuthenticatedContext, filters?: { sellerCategory?: string; branchPublicId?: string }) {
    const brFilter = buildBranchFilterSql(auth, 'so.branch_id', filters?.branchPublicId, this.db);
    const conds = ['sp.deleted_at IS NULL'];
    const params: unknown[] = [];

    if (filters?.sellerCategory) {
      conds.push('sp.seller_category = ?');
      params.push(filters.sellerCategory);
    }

    const rows = this.db
      .prepare(`
        SELECT
          sp.public_id AS sellerPublicId,
          sp.full_name AS sellerName,
          sp.seller_category AS sellerCategory,
          sp.kyc_status AS kycStatus,
          u.mobile_number AS mobileNumber,
          COUNT(DISTINCT CASE WHEN so.id IS NOT NULL AND (${brFilter.sql}) THEN so.id END) AS totalOrders,
          COUNT(DISTINCT CASE WHEN so.order_type = 'BULK' AND (${brFilter.sql}) THEN so.id END) AS bulkOrders,
          COUNT(DISTINCT CASE WHEN so.is_repeat_order = 1 AND (${brFilter.sql}) THEN so.id END) AS repeatOrders,
          COUNT(CASE WHEN soi.id IS NOT NULL AND (${brFilter.sql}) THEN soi.id END) AS totalDevices,
          SUM(CASE WHEN soi.item_status IN ('APPROVED_FOR_PURCHASE', 'PURCHASED', 'PURCHASE_COMPLETED', 'PAID') AND (${brFilter.sql}) THEN 1 ELSE 0 END) AS acceptedDevices,
          SUM(CASE WHEN soi.item_status IN ('INSPECTION_FAILED', 'REJECTED', 'RETURNED') AND (${brFilter.sql}) THEN 1 ELSE 0 END) AS rejectedDevices,
          COALESCE(SUM(CASE WHEN soi.item_status IN ('APPROVED_FOR_PURCHASE', 'PURCHASED', 'PURCHASE_COMPLETED', 'PAID') AND (${brFilter.sql}) THEN soi.approved_price_paise ELSE 0 END), 0) AS approvedSpendPaise
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        LEFT JOIN sell_orders so ON so.seller_id = sp.id AND so.deleted_at IS NULL
        LEFT JOIN sell_order_items soi ON soi.sell_order_id = so.id
        WHERE ${conds.join(' AND ')}
        GROUP BY sp.id
        HAVING totalOrders > 0 OR sp.seller_category IN ('SHOP', 'BULK')
        ORDER BY approvedSpendPaise DESC, totalOrders DESC
      `)
      .all(
        ...brFilter.params,
        ...brFilter.params,
        ...brFilter.params,
        ...brFilter.params,
        ...brFilter.params,
        ...brFilter.params,
        ...brFilter.params,
        ...params
      );

    return rows;
  }

  getBulkSellerDashboardAdmin(auth?: AuthenticatedContext, branchPublicId?: string) {
    const brFilter = buildBranchFilterSql(auth, 'so.branch_id', branchPublicId, this.db);

    const kpis = this.db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM seller_profiles WHERE seller_category IN ('BULK', 'SHOP') AND deleted_at IS NULL) AS businessAndBulkSellers,
          (SELECT COUNT(*) FROM bulk_upload_batches) AS totalBulkBatches,
          COUNT(DISTINCT CASE WHEN so.order_type = 'BULK' THEN so.id END) AS bulkOrdersCount,
          COUNT(DISTINCT CASE WHEN so.is_repeat_order = 1 THEN so.id END) AS repeatOrdersCount,
          COALESCE(SUM(CASE WHEN so.order_type = 'BULK' THEN so.total_declared_devices ELSE 0 END), 0) AS bulkDevicesSubmitted,
          COALESCE(SUM(CASE WHEN so.order_type = 'BULK' THEN so.final_approved_total_paise ELSE 0 END), 0) AS bulkProcurementPaise
        FROM sell_orders so
        WHERE so.deleted_at IS NULL AND ${brFilter.sql}
      `)
      .get(...brFilter.params);

    const pendingBulkOfferOrders = this.db
      .prepare(`
        SELECT so.public_id AS orderPublicId, so.order_number AS orderNumber, so.status,
               so.order_type AS submissionType, so.is_repeat_order AS isRepeatOrder,
               so.total_declared_devices AS totalDevices, so.created_at AS createdAt,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName, sp.seller_category AS sellerCategory,
               br.name AS branchName,
               SUM(CASE WHEN soi.item_status IN ('SUBMITTED', 'RECEIVED', 'INSPECTION_PASSED') THEN 1 ELSE 0 END) AS itemsReadyForOffer,
               SUM(CASE WHEN soi.item_status IN ('OFFER_SENT', 'INITIAL_OFFER_GENERATED', 'REVISED_OFFER_SENT', 'FINAL_OFFER_GENERATED') THEN 1 ELSE 0 END) AS itemsAwaitingSellerDecision
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        JOIN sell_order_items soi ON soi.sell_order_id = so.id
        LEFT JOIN branches br ON br.id = so.branch_id
        WHERE so.deleted_at IS NULL AND (${brFilter.sql})
          AND (so.order_type IN ('BULK', 'MULTI_DEVICE') OR sp.seller_category IN ('BULK', 'SHOP'))
        GROUP BY so.id
        ORDER BY so.id DESC
        LIMIT 50
      `)
      .all(...brFilter.params);

    const sellerReports = this.getSellerWiseReports(auth, { branchPublicId });

    const recentBatches = this.db
      .prepare(`
        SELECT b.public_id AS publicId, b.original_filename AS filename, b.status,
               b.total_rows AS totalRows, b.valid_rows AS validRows,
               (b.invalid_rows + b.duplicate_rows) AS errorRows,
               b.created_at AS createdAt, sp.public_id AS sellerPublicId, sp.full_name AS sellerName
        FROM bulk_upload_batches b
        JOIN seller_profiles sp ON sp.id = b.seller_id
        ORDER BY b.id DESC
        LIMIT 30
      `)
      .all();

    return {
      kpis,
      pendingBulkOfferOrders,
      sellerReports,
      recentBatches,
    };
  }

  exportSellerReportCsv(sellerId: number): { filename: string; csv: string } {
    const rows = this.db
      .prepare(`
        SELECT so.order_number AS orderNumber, so.order_type AS submissionType,
               so.is_repeat_order AS isRepeatOrder, so.status AS orderStatus,
               so.created_at AS orderDate,
               b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb || 'GB/' || dv.storage_gb || 'GB' AS variantLabel,
               di.imei_1 AS imei1, soi.item_status AS itemStatus,
               soi.initial_quote_paise AS initialQuotePaise,
               soi.current_offer_paise AS currentOfferPaise,
               soi.approved_price_paise AS approvedPricePaise
        FROM sell_order_items soi
        JOIN sell_orders so ON so.id = soi.sell_order_id
        JOIN devices d ON d.id = soi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE so.seller_id = ? AND so.deleted_at IS NULL
        ORDER BY so.id DESC, soi.id ASC
      `)
      .all(sellerId) as Array<Record<string, unknown>>;

    const escapeCsv = (v: unknown) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = [
      'Order Number',
      'Submission Type',
      'Repeat Order',
      'Order Status',
      'Order Date',
      'Brand',
      'Model',
      'Variant',
      'IMEI 1',
      'Item Status',
      'Initial Quote (INR)',
      'Current Offer (INR)',
      'Approved Price (INR)',
    ];

    const lines = [headers.join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.orderNumber,
          r.submissionType,
          r.isRepeatOrder === 1 ? 'YES' : 'NO',
          r.orderStatus,
          r.orderDate,
          r.brandName,
          r.modelName,
          r.variantLabel,
          r.imei1,
          r.itemStatus,
          (Number(r.initialQuotePaise || 0) / 100).toFixed(2),
          (Number(r.currentOfferPaise || 0) / 100).toFixed(2),
          (Number(r.approvedPricePaise || 0) / 100).toFixed(2),
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    return {
      filename: `seller-procurement-report-${sellerId}.csv`,
      csv: lines.join('\n'),
    };
  }

  issueBulkOrderOffers(
    adminUserId: number,
    orderPublicId: string,
    input: {
      offerStage: 'INITIAL' | 'POST_INSPECTION' | 'REVISED';
      validHours?: number;
      remarks?: string;
      items: Array<{ itemPublicId: string; offeredAmountPaise: number; remarks?: string }>;
    }
  ) {
    const order = this.db
      .prepare(`
        SELECT so.id, so.order_number, so.status, sp.user_id AS sellerUserId
        FROM sell_orders so
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE so.public_id = ? AND so.deleted_at IS NULL
      `)
      .get(orderPublicId) as { id: number; order_number: string; status: string; sellerUserId: number } | undefined;

    if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');

    const validHours = input.validHours ?? 72;
    const targetItemStatus =
      input.offerStage === 'INITIAL'
        ? 'OFFER_SENT'
        : input.offerStage === 'POST_INSPECTION'
        ? 'FINAL_OFFER_GENERATED'
        : 'REVISED_OFFER_SENT';

    const issued: Array<{ itemPublicId: string; offerPublicId: string; offeredAmountPaise: number }> = [];

    this.db.transaction(() => {
      for (const reqItem of input.items) {
        const item = this.db
          .prepare('SELECT id, current_offer_paise, item_status FROM sell_order_items WHERE public_id = ? AND sell_order_id = ?')
          .get(reqItem.itemPublicId, order.id) as
          | { id: number; current_offer_paise: number; item_status: string }
          | undefined;

        if (!item) {
          throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', `Item ${reqItem.itemPublicId} not found in order ${orderPublicId}`);
        }

        const roundRow = this.db
          .prepare('SELECT COALESCE(MAX(offer_round), 0) AS maxRound FROM price_offers WHERE sell_order_item_id = ?')
          .get(item.id) as { maxRound: number };
        const offerRound = roundRow.maxRound + 1;

        const offerPublicId = generatePublicId('ofr');
        this.db
          .prepare("UPDATE price_offers SET status = 'SUPERSEDED' WHERE sell_order_item_id = ? AND status = 'PENDING'")
          .run(item.id);

        const offerRes = this.db
          .prepare(`
            INSERT INTO price_offers (
              public_id, sell_order_id, sell_order_item_id, offer_round, offer_stage,
              offered_amount_paise, valid_until, status, offered_by, remarks
            ) VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?), 'PENDING', ?, ?)
          `)
          .run(
            offerPublicId,
            order.id,
            item.id,
            offerRound,
            input.offerStage,
            reqItem.offeredAmountPaise,
            `+${validHours} hours`,
            adminUserId,
            reqItem.remarks || input.remarks || null
          );

        this.db
          .prepare(`
            INSERT INTO offer_history (price_offer_id, sell_order_item_id, action, previous_amount_paise, new_amount_paise, actor_user_id, reason)
            VALUES (?, ?, 'CREATED', ?, ?, ?, ?)
          `)
          .run(
            Number(offerRes.lastInsertRowid),
            item.id,
            item.current_offer_paise,
            reqItem.offeredAmountPaise,
            adminUserId,
            reqItem.remarks || input.remarks || `Bulk ${input.offerStage} offer`
          );

        this.db
          .prepare(`
            UPDATE sell_order_items
            SET current_offer_paise = ?,
                approved_price_paise = CASE WHEN ? IN ('POST_INSPECTION', 'REVISED') THEN ? ELSE approved_price_paise END,
                item_status = ?,
                version = version + 1, updated_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(reqItem.offeredAmountPaise, input.offerStage, reqItem.offeredAmountPaise, targetItemStatus, adminUserId, item.id);

        this.db
          .prepare(`
            INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(order.id, item.id, item.item_status, targetItemStatus, adminUserId, `Bulk ${input.offerStage} offer issued`);

        issued.push({
          itemPublicId: reqItem.itemPublicId,
          offerPublicId,
          offeredAmountPaise: reqItem.offeredAmountPaise,
        });
      }

      const nextOrderStatus =
        input.offerStage === 'INITIAL' ? 'OFFER_SENT' : 'AWAITING_FINAL_SELLER_APPROVAL';
      this.db
        .prepare("UPDATE sell_orders SET status = ?, version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
        .run(nextOrderStatus, adminUserId, order.id);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(order.id, order.status, nextOrderStatus, adminUserId, `Bulk offer issued across ${issued.length} device(s)`);

      this.communication.notifyEvent({
        userId: order.sellerUserId,
        eventType: input.offerStage === 'REVISED' ? 'REVISED_OFFER_SENT' : 'INITIAL_OFFER_SENT',
        category: 'OFFER',
        title: `Bulk Offer Issued (${order.order_number})`,
        body: `${issued.length} device offer(s) have been issued for review on order ${order.order_number}.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'BULK_OFFERS_ISSUED',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        after: { offerStage: input.offerStage, itemCount: issued.length },
      });
    })();

    return { orderPublicId, offerStage: input.offerStage, issuedCount: issued.length, issued };
  }

  createRepeatOrder(
    userId: number,
    sellerId: number,
    sellerCategory: SellerCategory,
    sourceOrderPublicId: string,
    input: {
      devicePublicIds: string[];
      fulfillmentMode?: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP';
      pickupAddressPublicId?: string;
      assignedCheckpointPublicId?: string;
      branchPublicId?: string;
      sellerNotes?: string;
    }
  ) {
    const source = this.db
      .prepare(`
        SELECT id, public_id, order_number, fulfillment_mode, pickup_address_id,
               assigned_checkpoint_id, branch_id, order_type
        FROM sell_orders
        WHERE public_id = ? AND seller_id = ? AND deleted_at IS NULL
      `)
      .get(sourceOrderPublicId, sellerId) as
      | {
          id: number;
          public_id: string;
          order_number: string;
          fulfillment_mode: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP';
          pickup_address_id: number | null;
          assigned_checkpoint_id: number | null;
          branch_id: number | null;
          order_type: string;
        }
      | undefined;

    if (!source) {
      throw new ApiError(404, 'SOURCE_ORDER_NOT_FOUND', 'Previous sell order not found for this seller');
    }

    if (!input.devicePublicIds.length) {
      throw new ApiError(400, 'DEVICES_REQUIRED', 'Select or register at least one DRAFT device for the repeat order');
    }

    const fulfillmentMode = input.fulfillmentMode || source.fulfillment_mode;
    let pickupAddressId = source.pickup_address_id;
    if (input.pickupAddressPublicId) {
      const addr = this.db
        .prepare('SELECT id FROM seller_addresses WHERE public_id = ? AND seller_id = ? AND deleted_at IS NULL')
        .get(input.pickupAddressPublicId, sellerId) as { id: number } | undefined;
      if (!addr) throw new ApiError(404, 'ADDRESS_NOT_FOUND', 'Pickup address not found');
      pickupAddressId = addr.id;
    }

    let checkpointId = source.assigned_checkpoint_id;
    let branchId = source.branch_id;
    if (input.assignedCheckpointPublicId) {
      const cp = this.db
        .prepare("SELECT id, branch_id FROM checkpoints WHERE public_id = ? AND is_active = 1 AND status = 'ACTIVE'")
        .get(input.assignedCheckpointPublicId) as { id: number; branch_id: number | null } | undefined;
      if (!cp) throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Checkpoint not found or inactive');
      checkpointId = cp.id;
      branchId = cp.branch_id ?? branchId;
    }
    if (input.branchPublicId) {
      const br = this.db.prepare('SELECT id FROM branches WHERE public_id = ? AND is_active = 1').get(input.branchPublicId) as
        | { id: number }
        | undefined;
      if (!br) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found or inactive');
      branchId = br.id;
    }
    if (!branchId && checkpointId) {
      const cp = this.db.prepare('SELECT branch_id FROM checkpoints WHERE id = ?').get(checkpointId) as
        | { branch_id: number | null }
        | undefined;
      branchId = cp?.branch_id ?? null;
    }
    if (!branchId) {
      const hq = this.db.prepare("SELECT id FROM branches WHERE branch_code = 'BLR-HQ'").get() as { id: number } | undefined;
      branchId = hq?.id ?? null;
    }

    const resolvedDevices: Array<{
      id: number;
      public_id: string;
      expected_price_paise: number | null;
      base_procurement_price_paise: number;
      declared_condition_grade: string;
    }> = [];

    for (const dpId of input.devicePublicIds) {
      const dev = this.db
        .prepare(`
          SELECT d.id, d.public_id, d.status, d.expected_price_paise, d.declared_condition_grade,
                 dv.base_procurement_price_paise
          FROM devices d
          JOIN device_variants dv ON dv.id = d.variant_id
          WHERE d.public_id = ? AND d.seller_id = ? AND d.deleted_at IS NULL
        `)
        .get(dpId, sellerId) as
        | {
            id: number;
            public_id: string;
            status: string;
            expected_price_paise: number | null;
            declared_condition_grade: string;
            base_procurement_price_paise: number;
          }
        | undefined;
      if (!dev) throw new ApiError(404, 'DEVICE_NOT_FOUND', `Device ${dpId} not found for seller`);
      if (dev.status !== 'DRAFT') {
        throw new ApiError(400, 'DEVICE_ALREADY_IN_ORDER', `Device ${dpId} is already in status ${dev.status}`);
      }
      resolvedDevices.push(dev);
    }

    const gradeMult: Record<string, number> = { A_MINT: 0.92, B_GOOD: 0.78, C_FAIR: 0.6, D_DAMAGED: 0.35 };
    const orderPublicId = generatePublicId('ord');
    const orderNumber = generateImmutableRef('ORD');
    const orderType =
      sellerCategory === 'BULK' || resolvedDevices.length >= 5
        ? 'BULK'
        : resolvedDevices.length > 1
        ? 'MULTI_DEVICE'
        : 'SINGLE';

    let totalInitialQuotePaise = 0;

    this.db.transaction(() => {
      const res = this.db
        .prepare(`
          INSERT INTO sell_orders (
            public_id, order_number, seller_id, order_type,
            fulfillment_mode, status, pickup_address_id, assigned_checkpoint_id, branch_id,
            source_repeat_order_id, is_repeat_order,
            total_declared_devices, expected_total_paise, seller_notes, submitted_at, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, 1, ?, 0, ?, datetime('now'), ?, ?)
        `)
        .run(
          orderPublicId,
          orderNumber,
          sellerId,
          orderType,
          fulfillmentMode,
          pickupAddressId,
          checkpointId,
          branchId,
          source.id,
          resolvedDevices.length,
          input.sellerNotes?.trim() || `Repeat order based on ${source.order_number}`,
          userId,
          userId
        );

      const orderId = Number(res.lastInsertRowid);

      for (const dev of resolvedDevices) {
        const quote = Math.round(dev.base_procurement_price_paise * (gradeMult[dev.declared_condition_grade] ?? 0.6));
        totalInitialQuotePaise += quote;
        const itemPublicId = generatePublicId('oit');

        const itemRes = this.db
          .prepare(`
            INSERT INTO sell_order_items (
              public_id, sell_order_id, device_id, initial_quote_paise, current_offer_paise,
              seller_expected_price_paise, item_status, updated_by
            ) VALUES (?, ?, ?, ?, ?, ?, 'SUBMITTED', ?)
          `)
          .run(itemPublicId, orderId, dev.id, quote, quote, dev.expected_price_paise, userId);

        this.db
          .prepare(`
            INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, 'DRAFT', 'SUBMITTED', ?, ?)
          `)
          .run(orderId, Number(itemRes.lastInsertRowid), userId, `Repeat order from ${source.order_number}`);

        this.db
          .prepare("UPDATE devices SET status = 'SUBMITTED', updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(userId, dev.id);
      }

      this.db
        .prepare('UPDATE sell_orders SET expected_total_paise = ? WHERE id = ?')
        .run(totalInitialQuotePaise, orderId);

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, 'DRAFT', 'SUBMITTED', ?, ?)
        `)
        .run(orderId, userId, `Repeat order created from ${source.order_number}`);

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'REPEAT_SELL_ORDER_CREATED',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        after: { sourceOrderPublicId, totalDevices: resolvedDevices.length, totalInitialQuotePaise },
      });
    })();

    return {
      publicId: orderPublicId,
      orderNumber,
      sourceRepeatOrderPublicId: sourceOrderPublicId,
      isRepeatOrder: true,
      submissionType: orderType,
      status: 'SUBMITTED',
      totalDevices: resolvedDevices.length,
      totalInitialQuotePaise,
    };
  }

  // ==========================================================================
  // 3. PERSISTENT DEVICE INVENTORY & MOVEMENT HISTORY (INTERNAL STOCK ONLY)
  // ==========================================================================

  intakePurchasedDevices(adminUserId: number, purchaseRecordId: number) {
    const pur = this.db
      .prepare(`
        SELECT pr.id, pr.purchase_number, pr.sell_order_id, pr.branch_id AS purBranchId,
               so.assigned_checkpoint_id, so.branch_id AS orderBranchId
        FROM purchase_records pr
        JOIN sell_orders so ON so.id = pr.sell_order_id
        WHERE pr.id = ?
      `)
      .get(purchaseRecordId) as
      | {
          id: number;
          purchase_number: string;
          sell_order_id: number;
          purBranchId: number | null;
          assigned_checkpoint_id: number | null;
          orderBranchId: number | null;
        }
      | undefined;

    if (!pur) return [];

    const hq = this.db.prepare("SELECT id FROM branches WHERE branch_code = 'BLR-HQ'").get() as { id: number } | undefined;

    const items = this.db
      .prepare(`
        SELECT pi.device_id AS deviceId, pi.sell_order_item_id AS sellOrderItemId,
               pi.net_payable_paise AS costPaise,
               di.imei_1 AS imei1, b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb || 'GB / ' || dv.storage_gb || 'GB · ' || COALESCE(dv.color, 'Standard') AS variantLabel,
               d.declared_condition_grade AS declaredGrade,
               (SELECT ins.physical_grade FROM device_inspections ins WHERE ins.device_id = d.id ORDER BY ins.id DESC LIMIT 1) AS inspectedGrade,
               (SELECT rcv.checkpoint_id FROM device_receiving_records rcv WHERE rcv.sell_order_item_id = pi.sell_order_item_id ORDER BY rcv.id DESC LIMIT 1) AS receivingCheckpointId,
               (SELECT rcv.branch_id FROM device_receiving_records rcv WHERE rcv.sell_order_item_id = pi.sell_order_item_id ORDER BY rcv.id DESC LIMIT 1) AS receivingBranchId
        FROM purchase_items pi
        JOIN devices d ON d.id = pi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_variants dv ON dv.id = d.variant_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE pi.purchase_record_id = ?
      `)
      .all(purchaseRecordId) as Array<{
      deviceId: number;
      sellOrderItemId: number;
      costPaise: number;
      imei1: string;
      brandName: string;
      modelName: string;
      variantLabel: string;
      declaredGrade: string;
      inspectedGrade: string | null;
      receivingCheckpointId: number | null;
      receivingBranchId: number | null;
    }>;

    const created: Array<{ publicId: string; inventoryCode: string; deviceId: number }> = [];

    for (const item of items) {
      const existing = this.db.prepare('SELECT id FROM device_inventory WHERE device_id = ?').get(item.deviceId);
      if (existing) continue;

      const cpId = item.receivingCheckpointId ?? pur.assigned_checkpoint_id;
      const cpInfo = cpId
        ? (this.db.prepare('SELECT name, branch_id FROM checkpoints WHERE id = ?').get(cpId) as
            | { name: string; branch_id: number | null }
            | undefined)
        : undefined;

      const branchId =
        item.receivingBranchId ?? cpInfo?.branch_id ?? pur.purBranchId ?? pur.orderBranchId ?? hq?.id ?? null;
      const locationLabel = cpInfo?.name || 'Central Procurement Hub';

      const invPublicId = generatePublicId('inv');
      const invCode = generateImmutableRef('INV');

      const res = this.db
        .prepare(`
          INSERT INTO device_inventory (
            public_id, inventory_code, device_id, imei_1, brand_name, model_name, variant_label,
            purchase_record_id, purchase_number, purchase_cost_paise, condition_grade,
            checkpoint_id, branch_id, receiving_location, inventory_status, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_STOCK', ?)
        `)
        .run(
          invPublicId,
          invCode,
          item.deviceId,
          item.imei1,
          item.brandName,
          item.modelName,
          item.variantLabel,
          pur.id,
          pur.purchase_number,
          item.costPaise,
          item.inspectedGrade || item.declaredGrade,
          cpId,
          branchId,
          locationLabel,
          adminUserId
        );

      const invId = Number(res.lastInsertRowid);
      this.db
        .prepare(`
          INSERT INTO inventory_movements (
            public_id, inventory_id, movement_type, from_status, to_status,
            to_branch_id, to_location, reason, performed_by
          ) VALUES (?, ?, 'PURCHASE_INTAKE', NULL, 'IN_STOCK', ?, ?, ?, ?)
        `)
        .run(
          generatePublicId('mov'),
          invId,
          branchId,
          locationLabel,
          `Intake from approved purchase ${pur.purchase_number}`,
          adminUserId
        );

      created.push({ publicId: invPublicId, inventoryCode: invCode, deviceId: item.deviceId });
    }

    return created;
  }

  listInventory(
    auth: AuthenticatedContext | undefined,
    pagination: { limit: number; offset: number },
    filters?: { search?: string; status?: string; branchPublicId?: string; conditionGrade?: string }
  ) {
    const brFilter = buildBranchFilterSql(auth, 'inv.branch_id', filters?.branchPublicId, this.db);
    const conds = ['d.deleted_at IS NULL', brFilter.sql];
    const params: unknown[] = [...brFilter.params];

    if (filters?.status && filters.status !== 'ALL') {
      conds.push('inv.inventory_status = ?');
      params.push(filters.status);
    }
    if (filters?.conditionGrade && filters.conditionGrade !== 'ALL') {
      conds.push('inv.condition_grade = ?');
      params.push(filters.conditionGrade);
    }
    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conds.push(
        '(inv.inventory_code LIKE ? OR inv.imei_1 LIKE ? OR inv.model_name LIKE ? OR inv.brand_name LIKE ? OR COALESCE(inv.purchase_number, \'\') LIKE ? OR d.public_id LIKE ?)'
      );
      params.push(like, like, like, like, like, like);
    }

    const where = conds.join(' AND ');
    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM device_inventory inv
        JOIN devices d ON d.id = inv.device_id
        WHERE ${where}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT inv.public_id AS publicId,
               inv.inventory_code AS inventoryCode,
               d.public_id AS devicePublicId,
               inv.brand_name AS brandName,
               inv.model_name AS modelName,
               inv.variant_label AS variantLabel,
               inv.imei_1 AS imei1,
               inv.inventory_status AS inventoryStatus,
               inv.inventory_status AS status,
               inv.condition_grade AS conditionGrade,
               inv.condition_grade AS inspectedGrade,
               inv.purchase_number AS purchaseNumber,
               pr.public_id AS purchasePublicId,
               inv.purchase_cost_paise AS purchaseCostPaise,
               inv.purchase_cost_paise AS costPaise,
               inv.receiving_location AS receivingLocation,
               inv.receiving_location AS checkpointLocation,
               br.public_id AS branchPublicId,
               br.branch_code AS branchCode,
               br.name AS branchName,
               inv.notes,
               inv.acquired_at AS acquiredAt,
               inv.updated_at AS updatedAt
        FROM device_inventory inv
        JOIN devices d ON d.id = inv.device_id
        LEFT JOIN purchase_records pr ON pr.id = inv.purchase_record_id
        LEFT JOIN branches br ON br.id = inv.branch_id
        WHERE ${where}
        ORDER BY inv.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    const statusCounts = this.db
      .prepare(`
        SELECT inv.inventory_status AS status, COUNT(*) AS count, COALESCE(SUM(inv.purchase_cost_paise), 0) AS totalCostPaise
        FROM device_inventory inv
        JOIN devices d ON d.id = inv.device_id
        WHERE d.deleted_at IS NULL AND (${brFilter.sql})
        GROUP BY inv.inventory_status
      `)
      .all(...brFilter.params);

    return {
      items,
      total: countRow.cnt,
      statusCounts,
      supportedStatuses: INVENTORY_STATUSES,
      isResaleMarketplace: false as const,
      disclaimer: INTERNAL_INVENTORY_DISCLAIMER,
    };
  }

  getInventoryDetail(auth: AuthenticatedContext | undefined, inventoryOrDevicePublicId: string) {
    const item = this.db
      .prepare(`
        SELECT inv.*, d.public_id AS devicePublicId, pr.public_id AS purchasePublicId,
               br.public_id AS branchPublicId, br.branch_code AS branchCode, br.name AS branchName
        FROM device_inventory inv
        JOIN devices d ON d.id = inv.device_id
        LEFT JOIN purchase_records pr ON pr.id = inv.purchase_record_id
        LEFT JOIN branches br ON br.id = inv.branch_id
        WHERE (inv.public_id = ? OR d.public_id = ?) AND d.deleted_at IS NULL
      `)
      .get(inventoryOrDevicePublicId, inventoryOrDevicePublicId) as
      | (Record<string, unknown> & { id: number; branch_id: number | null })
      | undefined;

    if (!item) {
      throw new ApiError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Inventory item not found');
    }

    assertBranchAccess(auth, item.branch_id);

    const movements = this.db
      .prepare(`
        SELECT m.public_id AS publicId, m.movement_type AS movementType,
               m.from_status AS fromStatus, m.to_status AS toStatus,
               fb.name AS fromBranchName, tb.name AS toBranchName,
               m.from_location AS fromLocation, m.to_location AS toLocation,
               m.reason, m.created_at AS createdAt,
               COALESCE(au.employee_code, u.email, 'SYSTEM') AS performedBy
        FROM inventory_movements m
        LEFT JOIN branches fb ON fb.id = m.from_branch_id
        LEFT JOIN branches tb ON tb.id = m.to_branch_id
        LEFT JOIN users u ON u.id = m.performed_by
        LEFT JOIN admin_users au ON au.user_id = u.id
        WHERE m.inventory_id = ?
        ORDER BY m.id DESC
      `)
      .all(item.id);

    return {
      publicId: item.public_id,
      inventoryCode: item.inventory_code,
      devicePublicId: item.devicePublicId,
      imei1: item.imei_1,
      brandName: item.brand_name,
      modelName: item.model_name,
      variantLabel: item.variant_label,
      purchasePublicId: item.purchasePublicId,
      purchaseNumber: item.purchase_number,
      purchaseCostPaise: item.purchase_cost_paise,
      conditionGrade: item.condition_grade,
      branchPublicId: item.branchPublicId,
      branchCode: item.branchCode,
      branchName: item.branchName,
      receivingLocation: item.receiving_location,
      inventoryStatus: item.inventory_status,
      notes: item.notes,
      acquiredAt: item.acquired_at,
      updatedAt: item.updated_at,
      movements,
      movementHistory: movements,
      isResaleMarketplace: false as const,
      disclaimer: INTERNAL_INVENTORY_DISCLAIMER,
    };
  }

  moveInventoryItem(
    auth: AuthenticatedContext,
    inventoryPublicId: string,
    input: {
      toStatus: InventoryStatus;
      toBranchPublicId?: string;
      toLocation?: string;
      reason: string;
    }
  ) {
    const item = this.db
      .prepare('SELECT id, public_id, inventory_status, branch_id, receiving_location FROM device_inventory WHERE public_id = ?')
      .get(inventoryPublicId) as
      | {
          id: number;
          public_id: string;
          inventory_status: InventoryStatus;
          branch_id: number | null;
          receiving_location: string | null;
        }
      | undefined;

    if (!item) {
      throw new ApiError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Inventory item not found');
    }

    assertBranchAccess(auth, item.branch_id);

    let nextBranchId = item.branch_id;
    let nextLocation = input.toLocation?.trim() || item.receiving_location;

    if (input.toBranchPublicId) {
      const targetBr = this.db
        .prepare('SELECT id, name FROM branches WHERE public_id = ? AND is_active = 1')
        .get(input.toBranchPublicId) as { id: number; name: string } | undefined;
      if (!targetBr) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Target branch not found or inactive');
      assertBranchAccess(auth, targetBr.id);
      nextBranchId = targetBr.id;
      if (!input.toLocation) {
        nextLocation = targetBr.name;
      }
    }

    const movementType =
      input.toStatus === 'WRITTEN_OFF'
        ? 'WRITE_OFF'
        : input.toStatus === 'RETURNED'
        ? 'RETURN_DISPATCH'
        : nextBranchId !== item.branch_id || nextLocation !== item.receiving_location
        ? 'LOCATION_TRANSFER'
        : 'STATUS_CHANGE';

    const movementPublicId = generatePublicId('mov');

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE device_inventory
          SET inventory_status = ?,
              branch_id = ?,
              receiving_location = ?,
              notes = ?,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(input.toStatus, nextBranchId, nextLocation, input.reason.trim(), auth.userId, item.id);

      this.db
        .prepare(`
          INSERT INTO inventory_movements (
            public_id, inventory_id, movement_type, from_status, to_status,
            from_branch_id, to_branch_id, from_location, to_location, reason, performed_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          movementPublicId,
          item.id,
          movementType,
          item.inventory_status,
          input.toStatus,
          item.branch_id,
          nextBranchId,
          item.receiving_location,
          nextLocation,
          input.reason.trim(),
          auth.userId
        );

      this.audit.record({
        actorUserId: auth.userId,
        actorType: 'ADMIN',
        action: `INVENTORY_${movementType}`,
        entityType: 'device_inventory',
        entityId: inventoryPublicId,
        before: { status: item.inventory_status, branchId: item.branch_id, location: item.receiving_location },
        after: { status: input.toStatus, branchId: nextBranchId, location: nextLocation, reason: input.reason.trim() },
      });
    })();

    return this.getInventoryDetail(auth, inventoryPublicId);
  }
}
