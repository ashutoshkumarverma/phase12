import type { AppDatabase } from '../db/database.ts';
import type { AuthenticatedContext } from '../models/types.ts';
import { generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { assertBranchAccess, buildBranchFilterSql } from './growth-automation.service.ts';

export class BranchAnalyticsService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;

  constructor(db: AppDatabase) {
    this.db = db;
    this.audit = new AuditService(db);
  }

  // ==========================================================================
  // 1. MULTI-BRANCH MANAGEMENT & ENFORCED STAFF SCOPING
  // ==========================================================================

  listBranches(auth?: AuthenticatedContext, includeInactive = true) {
    const conds: string[] = [];
    const params: unknown[] = [];

    if (!includeInactive) {
      conds.push('br.is_active = 1');
    }

    if (auth && auth.userType === 'ADMIN' && !auth.isSuperAdmin && auth.restrictToAssignedBranches) {
      const allowed = auth.assignedBranchIds || [];
      if (allowed.length === 0) {
        conds.push('1 = 0');
      } else {
        conds.push(`br.id IN (${allowed.map(() => '?').join(', ')})`);
        params.push(...allowed);
      }
    }

    const where = conds.length > 0 ? conds.join(' AND ') : '1=1';

    const rows = this.db
      .prepare(`
        SELECT br.id, br.public_id AS publicId, br.branch_code AS branchCode, br.name, br.region,
               br.address_line1 AS addressLine1, br.city, br.state, br.pincode,
               br.phone, br.email, br.is_active AS isActive, br.created_at AS createdAt,
               au.public_id AS managerStaffPublicId, au.employee_code AS managerEmployeeCode,
               u.email AS managerEmail,
               (SELECT COUNT(*) FROM admin_user_branches aub WHERE aub.branch_id = br.id AND aub.is_active = 1) AS assignedStaffCount,
               (SELECT COUNT(*) FROM checkpoints cp WHERE cp.branch_id = br.id AND cp.is_active = 1) AS checkpointsCount,
               (SELECT COUNT(*) FROM sell_orders so WHERE so.branch_id = br.id AND so.deleted_at IS NULL) AS ordersCount,
               (SELECT COUNT(*) FROM purchase_records pr WHERE pr.branch_id = br.id) AS purchasesCount,
               (SELECT COUNT(*) FROM device_inventory inv WHERE inv.branch_id = br.id) AS inventoryCount,
               (SELECT COALESCE(SUM(pr.total_amount_paise), 0) FROM purchase_records pr WHERE pr.branch_id = br.id AND pr.status != 'CANCELLED') AS totalProcurementPaise
        FROM branches br
        LEFT JOIN users u ON u.id = br.manager_user_id
        LEFT JOIN admin_users au ON au.user_id = u.id
        WHERE ${where}
        ORDER BY br.is_active DESC, br.id ASC
      `)
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => ({ ...r, isActive: r.isActive === 1 }));
  }

  createBranch(
    adminUserId: number,
    input: {
      branchCode: string;
      name: string;
      region?: string;
      addressLine1: string;
      city: string;
      state: string;
      pincode: string;
      phone?: string;
      email?: string;
      managerStaffPublicId?: string;
      isActive?: boolean;
    }
  ) {
    const cleanCode = input.branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const dup = this.db.prepare('SELECT id FROM branches WHERE branch_code = ?').get(cleanCode);
    if (dup) {
      throw new ApiError(409, 'BRANCH_CODE_EXISTS', `Branch code ${cleanCode} already exists`);
    }

    let managerUserId: number | null = null;
    if (input.managerStaffPublicId) {
      const mgr = this.db
        .prepare('SELECT user_id FROM admin_users WHERE public_id = ? AND is_active = 1')
        .get(input.managerStaffPublicId) as { user_id: number } | undefined;
      if (!mgr) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Manager staff profile not found');
      managerUserId = mgr.user_id;
    }

    const publicId = generatePublicId('brn');
    this.db
      .prepare(`
        INSERT INTO branches (
          public_id, branch_code, name, region, address_line1, city, state, pincode,
          phone, email, manager_user_id, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        publicId,
        cleanCode,
        input.name.trim(),
        input.region?.trim() || null,
        input.addressLine1.trim(),
        input.city.trim(),
        input.state.trim(),
        input.pincode.trim(),
        input.phone?.trim() || null,
        input.email?.trim() || null,
        managerUserId,
        input.isActive === false ? 0 : 1,
        adminUserId
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'BRANCH_CREATED',
      entityType: 'branches',
      entityId: publicId,
      after: { branchCode: cleanCode, name: input.name.trim(), city: input.city.trim() },
    });

    return { publicId, branchCode: cleanCode, name: input.name.trim() };
  }

  updateBranch(
    adminUserId: number,
    branchPublicId: string,
    input: {
      name?: string;
      region?: string;
      addressLine1?: string;
      city?: string;
      state?: string;
      pincode?: string;
      phone?: string;
      email?: string;
      managerStaffPublicId?: string | null;
      isActive?: boolean;
    }
  ) {
    const br = this.db.prepare('SELECT id, branch_code, name FROM branches WHERE public_id = ?').get(branchPublicId) as
      | { id: number; branch_code: string; name: string }
      | undefined;
    if (!br) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found');

    let managerUserIdUpdate: number | null | undefined;
    if (input.managerStaffPublicId === null) {
      managerUserIdUpdate = null;
    } else if (input.managerStaffPublicId) {
      const mgr = this.db
        .prepare('SELECT user_id FROM admin_users WHERE public_id = ? AND is_active = 1')
        .get(input.managerStaffPublicId) as { user_id: number } | undefined;
      if (!mgr) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Manager staff profile not found');
      managerUserIdUpdate = mgr.user_id;
    }

    this.db
      .prepare(`
        UPDATE branches
        SET name = COALESCE(?, name),
            region = COALESCE(?, region),
            address_line1 = COALESCE(?, address_line1),
            city = COALESCE(?, city),
            state = COALESCE(?, state),
            pincode = COALESCE(?, pincode),
            phone = COALESCE(?, phone),
            email = COALESCE(?, email),
            manager_user_id = CASE WHEN ? = 1 THEN ? ELSE manager_user_id END,
            is_active = COALESCE(?, is_active),
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(
        input.name?.trim() ?? null,
        input.region?.trim() ?? null,
        input.addressLine1?.trim() ?? null,
        input.city?.trim() ?? null,
        input.state?.trim() ?? null,
        input.pincode?.trim() ?? null,
        input.phone?.trim() ?? null,
        input.email?.trim() ?? null,
        managerUserIdUpdate !== undefined ? 1 : 0,
        managerUserIdUpdate ?? null,
        input.isActive === undefined ? null : input.isActive ? 1 : 0,
        br.id
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'BRANCH_UPDATED',
      entityType: 'branches',
      entityId: branchPublicId,
      after: input,
    });

    return { publicId: branchPublicId, updated: true };
  }

  assignStaffToBranch(
    adminUserId: number,
    branchPublicId: string,
    input: {
      staffPublicId: string;
      branchRole?: 'BRANCH_MANAGER' | 'STAFF' | 'INSPECTOR' | 'FINANCE' | 'VIEWER';
      isPrimary?: boolean;
      restrictToAssignedBranches?: boolean;
    }
  ) {
    const br = this.db.prepare('SELECT id, branch_code, name FROM branches WHERE public_id = ?').get(branchPublicId) as
      | { id: number; branch_code: string; name: string }
      | undefined;
    if (!br) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found');

    const staff = this.db
      .prepare('SELECT id, user_id, employee_code FROM admin_users WHERE public_id = ? AND is_active = 1')
      .get(input.staffPublicId) as { id: number; user_id: number; employee_code: string } | undefined;
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Active staff member not found');

    this.db.transaction(() => {
      if (input.isPrimary) {
        this.db
          .prepare('UPDATE admin_user_branches SET is_primary = 0 WHERE admin_user_id = ?')
          .run(staff.id);
      }

      this.db
        .prepare(`
          INSERT INTO admin_user_branches (
            admin_user_id, branch_id, branch_role, is_primary, is_active, assigned_by
          ) VALUES (?, ?, ?, ?, 1, ?)
          ON CONFLICT(admin_user_id, branch_id) DO UPDATE SET
            branch_role = excluded.branch_role,
            is_primary = excluded.is_primary,
            is_active = 1,
            assigned_by = excluded.assigned_by,
            assigned_at = datetime('now')
        `)
        .run(staff.id, br.id, input.branchRole || 'STAFF', input.isPrimary ? 1 : 0, adminUserId);

      if (input.restrictToAssignedBranches !== undefined) {
        this.db
          .prepare('UPDATE admin_users SET restrict_to_assigned_branches = ?, updated_at = datetime(\'now\') WHERE id = ?')
          .run(input.restrictToAssignedBranches ? 1 : 0, staff.id);
      }

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'BRANCH_STAFF_ASSIGNED',
        entityType: 'branches',
        entityId: branchPublicId,
        after: {
          staffPublicId: input.staffPublicId,
          employeeCode: staff.employee_code,
          branchRole: input.branchRole || 'STAFF',
          isPrimary: Boolean(input.isPrimary),
          restrictToAssignedBranches: input.restrictToAssignedBranches,
        },
      });
    })();

    return {
      branchPublicId,
      branchCode: br.branch_code,
      staffPublicId: input.staffPublicId,
      employeeCode: staff.employee_code,
      branchRole: input.branchRole || 'STAFF',
    };
  }

  removeStaffFromBranch(adminUserId: number, branchPublicId: string, staffPublicId: string) {
    const br = this.db.prepare('SELECT id FROM branches WHERE public_id = ?').get(branchPublicId) as
      | { id: number }
      | undefined;
    if (!br) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found');

    const staff = this.db.prepare('SELECT id FROM admin_users WHERE public_id = ?').get(staffPublicId) as
      | { id: number }
      | undefined;
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found');

    this.db
      .prepare('UPDATE admin_user_branches SET is_active = 0 WHERE admin_user_id = ? AND branch_id = ?')
      .run(staff.id, br.id);

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'BRANCH_STAFF_REMOVED',
      entityType: 'branches',
      entityId: branchPublicId,
      after: { staffPublicId },
    });

    return { branchPublicId, staffPublicId, removed: true };
  }

  setStaffBranchScope(
    adminUserId: number,
    staffPublicId: string,
    restrictToAssignedBranches: boolean
  ) {
    const staff = this.db
      .prepare('SELECT id, employee_code FROM admin_users WHERE public_id = ?')
      .get(staffPublicId) as { id: number; employee_code: string } | undefined;
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found');

    this.db
      .prepare("UPDATE admin_users SET restrict_to_assigned_branches = ?, updated_at = datetime('now') WHERE id = ?")
      .run(restrictToAssignedBranches ? 1 : 0, staff.id);

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'STAFF_BRANCH_SCOPE_UPDATED',
      entityType: 'admin_users',
      entityId: staffPublicId,
      after: { employeeCode: staff.employee_code, restrictToAssignedBranches },
    });

    return { staffPublicId, restrictToAssignedBranches };
  }

  getBranchOverview(auth: AuthenticatedContext | undefined, branchPublicId: string) {
    const branch = this.db
      .prepare(`
        SELECT br.id, br.public_id AS publicId, br.branch_code AS branchCode, br.name, br.region,
               br.address_line1 AS addressLine1, br.city, br.state, br.pincode,
               br.phone, br.email, br.is_active AS isActive, br.created_at AS createdAt,
               au.public_id AS managerStaffPublicId, au.employee_code AS managerEmployeeCode, u.email AS managerEmail
        FROM branches br
        LEFT JOIN users u ON u.id = br.manager_user_id
        LEFT JOIN admin_users au ON au.user_id = u.id
        WHERE br.public_id = ?
      `)
      .get(branchPublicId) as (Record<string, unknown> & { id: number }) | undefined;

    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
    }

    assertBranchAccess(auth, branch.id);

    const staff = this.db
      .prepare(`
        SELECT au.public_id AS staffPublicId, au.employee_code AS employeeCode,
               au.department, au.designation, au.restrict_to_assigned_branches AS restrictToAssignedBranches,
               u.email, u.mobile_number AS mobileNumber,
               aub.branch_role AS branchRole, aub.is_primary AS isPrimary, aub.assigned_at AS assignedAt
        FROM admin_user_branches aub
        JOIN admin_users au ON au.id = aub.admin_user_id
        JOIN users u ON u.id = au.user_id
        WHERE aub.branch_id = ? AND aub.is_active = 1
        ORDER BY aub.is_primary DESC, au.employee_code ASC
      `)
      .all(branch.id) as Array<Record<string, unknown>>;

    const checkpoints = this.db
      .prepare(`
        SELECT public_id AS publicId, code, name, city, state, pincode, phone,
               capacity_per_day AS capacityPerDay, status, is_active AS isActive
        FROM checkpoints
        WHERE branch_id = ?
        ORDER BY name ASC
      `)
      .all(branch.id) as Array<Record<string, unknown>>;

    const receiving = this.db
      .prepare(`
        SELECT rcv.public_id AS publicId, rcv.received_status AS receivedStatus,
               rcv.imei_matched AS imeiMatched, rcv.package_seal_intact AS packageSealIntact,
               rcv.physical_match AS physicalMatch, rcv.received_at AS receivedAt,
               cp.name AS checkpointName, di.imei_1 AS imei1,
               b.name AS brandName, dm.model_name AS modelName
        FROM device_receiving_records rcv
        JOIN checkpoints cp ON cp.id = rcv.checkpoint_id
        JOIN devices d ON d.id = rcv.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        JOIN device_imeis di ON di.device_id = d.id
        WHERE COALESCE(rcv.branch_id, cp.branch_id) = ?
        ORDER BY rcv.id DESC
        LIMIT 50
      `)
      .all(branch.id);

    const purchases = this.db
      .prepare(`
        SELECT pr.public_id AS publicId, pr.purchase_number AS purchaseNumber,
               so.order_number AS orderNumber, sp.full_name AS sellerName,
               pr.total_items AS totalItems, pr.total_amount_paise AS totalAmountPaise,
               pr.status, pr.approved_at AS approvedAt, pr.completed_at AS completedAt
        FROM purchase_records pr
        JOIN sell_orders so ON so.id = pr.sell_order_id
        JOIN seller_profiles sp ON sp.id = pr.seller_id
        WHERE COALESCE(pr.branch_id, so.branch_id) = ?
        ORDER BY pr.id DESC
        LIMIT 50
      `)
      .all(branch.id);

    const inventorySummary = this.db
      .prepare(`
        SELECT inventory_status AS status, COUNT(*) AS count, COALESCE(SUM(purchase_cost_paise), 0) AS totalCostPaise
        FROM device_inventory
        WHERE branch_id = ?
        GROUP BY inventory_status
      `)
      .all(branch.id);

    const inventoryItems = this.db
      .prepare(`
        SELECT public_id AS publicId, inventory_code AS inventoryCode, imei_1 AS imei1,
               brand_name AS brandName, model_name AS modelName, variant_label AS variantLabel,
               purchase_number AS purchaseNumber, purchase_cost_paise AS purchaseCostPaise,
               condition_grade AS conditionGrade, receiving_location AS receivingLocation,
               inventory_status AS inventoryStatus, acquired_at AS acquiredAt
        FROM device_inventory
        WHERE branch_id = ?
        ORDER BY id DESC
        LIMIT 50
      `)
      .all(branch.id);

    const reports = this.db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM sell_orders so WHERE so.branch_id = ? AND so.deleted_at IS NULL) AS totalOrders,
          (SELECT COUNT(*) FROM device_receiving_records rcv LEFT JOIN checkpoints cp ON cp.id = rcv.checkpoint_id WHERE COALESCE(rcv.branch_id, cp.branch_id) = ?) AS totalReceivedDevices,
          (SELECT COUNT(*) FROM purchase_records pr LEFT JOIN sell_orders so ON so.id = pr.sell_order_id WHERE COALESCE(pr.branch_id, so.branch_id) = ? AND pr.status != 'CANCELLED') AS totalPurchases,
          (SELECT COALESCE(SUM(pr.total_items), 0) FROM purchase_records pr LEFT JOIN sell_orders so ON so.id = pr.sell_order_id WHERE COALESCE(pr.branch_id, so.branch_id) = ? AND pr.status != 'CANCELLED') AS totalPurchasedDevices,
          (SELECT COALESCE(SUM(pr.total_amount_paise), 0) FROM purchase_records pr LEFT JOIN sell_orders so ON so.id = pr.sell_order_id WHERE COALESCE(pr.branch_id, so.branch_id) = ? AND pr.status != 'CANCELLED') AS totalProcurementPaise,
          (SELECT COUNT(*) FROM device_inventory inv WHERE inv.branch_id = ?) AS totalInventoryUnits
      `)
      .get(branch.id, branch.id, branch.id, branch.id, branch.id, branch.id);

    const { id: _id, ...branchRest } = branch;
    return {
      branch: { ...branchRest, isActive: branch.isActive === 1 },
      staff: staff.map((s) => ({
        ...s,
        isPrimary: s.isPrimary === 1,
        restrictToAssignedBranches: s.restrictToAssignedBranches === 1,
      })),
      checkpoints: checkpoints.map((c) => ({ ...c, isActive: c.isActive === 1 })),
      receiving,
      purchases,
      inventorySummary,
      inventoryItems,
      reports,
    };
  }

  // ==========================================================================
  // 2. PHASE 11 REAL SQL ANALYTICS (9 REQUIRED DATASETS)
  // ==========================================================================

  getGrowthAnalytics(
    auth: AuthenticatedContext | undefined,
    filters?: { branchPublicId?: string; dateFrom?: string; dateTo?: string }
  ) {
    const orderBr = buildBranchFilterSql(auth, 'so.branch_id', filters?.branchPublicId, this.db);
    const purBr = buildBranchFilterSql(auth, 'COALESCE(pr.branch_id, so.branch_id)', filters?.branchPublicId, this.db);
    const cpBr = buildBranchFilterSql(auth, 'cp.branch_id', filters?.branchPublicId, this.db);

    const dateCondOrder: string[] = [orderBr.sql, 'so.deleted_at IS NULL'];
    const dateParamsOrder: unknown[] = [...orderBr.params];
    if (filters?.dateFrom) {
      dateCondOrder.push('date(so.submitted_at) >= date(?)');
      dateParamsOrder.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      dateCondOrder.push('date(so.submitted_at) <= date(?)');
      dateParamsOrder.push(filters.dateTo);
    }

    const sellerDateConds = ['sp.deleted_at IS NULL'];
    const sellerDateParams: unknown[] = [];
    if (filters?.dateFrom) {
      sellerDateConds.push('date(sp.created_at) >= date(?)');
      sellerDateParams.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      sellerDateConds.push('date(sp.created_at) <= date(?)');
      sellerDateParams.push(filters.dateTo);
    }

    // 1. Seller acquisition trends (grouped by month)
    const sellerAcquisitionTrends = this.db
      .prepare(`
        SELECT strftime('%Y-%m', sp.created_at) AS period,
               COUNT(*) AS newSellers,
               SUM(CASE WHEN sp.kyc_status = 'VERIFIED' THEN 1 ELSE 0 END) AS verifiedSellers,
               SUM(CASE WHEN sp.seller_category = 'INDIVIDUAL' THEN 1 ELSE 0 END) AS individualCount,
               SUM(CASE WHEN sp.seller_category IN ('SHOP', 'BULK') THEN 1 ELSE 0 END) AS businessAndBulkCount
        FROM seller_profiles sp
        WHERE ${sellerDateConds.join(' AND ')}
        GROUP BY strftime('%Y-%m', sp.created_at)
        ORDER BY period DESC
        LIMIT 24
      `)
      .all(...sellerDateParams);

    // 2. Repeat seller rate
    const repeatRow = this.db
      .prepare(`
        SELECT
          COUNT(DISTINCT CASE WHEN orderCnt >= 1 THEN seller_id END) AS activeSellingSellers,
          COUNT(DISTINCT CASE WHEN orderCnt >= 2 THEN seller_id END) AS repeatSellers,
          COALESCE(SUM(orderCnt), 0) AS totalQualifiedOrders,
          COALESCE(SUM(repeatFlagCnt), 0) AS explicitRepeatOrders
        FROM (
          SELECT so.seller_id,
                 COUNT(*) AS orderCnt,
                 SUM(CASE WHEN so.is_repeat_order = 1 THEN 1 ELSE 0 END) AS repeatFlagCnt
          FROM sell_orders so
          WHERE ${dateCondOrder.join(' AND ')}
            AND so.status != 'CANCELLED'
          GROUP BY so.seller_id
        )
      `)
      .get(...dateParamsOrder) as {
      activeSellingSellers: number;
      repeatSellers: number;
      totalQualifiedOrders: number;
      explicitRepeatOrders: number;
    };

    const repeatSellerRate = {
      activeSellingSellers: repeatRow.activeSellingSellers || 0,
      repeatSellers: repeatRow.repeatSellers || 0,
      repeatSellerRatePct:
        repeatRow.activeSellingSellers > 0
          ? Number(((repeatRow.repeatSellers / repeatRow.activeSellingSellers) * 100).toFixed(2))
          : 0,
      totalQualifiedOrders: repeatRow.totalQualifiedOrders || 0,
      explicitRepeatOrders: repeatRow.explicitRepeatOrders || 0,
    };

    // 3. Average procurement value
    const purConds = ["pr.status != 'CANCELLED'", purBr.sql];
    const purParams: unknown[] = [...purBr.params];
    if (filters?.dateFrom) {
      purConds.push('date(pr.approved_at) >= date(?)');
      purParams.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      purConds.push('date(pr.approved_at) <= date(?)');
      purParams.push(filters.dateTo);
    }

    const avgProcRow = this.db
      .prepare(`
        SELECT
          COUNT(*) AS totalPurchaseOrders,
          COALESCE(SUM(pr.total_items), 0) AS totalProcuredDevices,
          COALESCE(SUM(pr.total_amount_paise), 0) AS totalProcurementPaise,
          COALESCE(ROUND(AVG(pr.total_amount_paise)), 0) AS avgPurchaseOrderValuePaise
        FROM purchase_records pr
        JOIN sell_orders so ON so.id = pr.sell_order_id
        WHERE ${purConds.join(' AND ')}
      `)
      .get(...purParams) as {
      totalPurchaseOrders: number;
      totalProcuredDevices: number;
      totalProcurementPaise: number;
      avgPurchaseOrderValuePaise: number;
    };

    const averageProcurementValue = {
      totalPurchaseOrders: avgProcRow.totalPurchaseOrders || 0,
      totalProcuredDevices: avgProcRow.totalProcuredDevices || 0,
      totalProcurementPaise: avgProcRow.totalProcurementPaise || 0,
      avgPurchaseOrderValuePaise: avgProcRow.avgPurchaseOrderValuePaise || 0,
      avgDevicePurchaseValuePaise:
        avgProcRow.totalProcuredDevices > 0
          ? Math.round(avgProcRow.totalProcurementPaise / avgProcRow.totalProcuredDevices)
          : 0,
    };

    // 4. Model-wise procurement
    const modelWiseProcurement = this.db
      .prepare(`
        SELECT b.name AS brandName, dm.model_name AS modelName,
               COUNT(pi.id) AS devicesProcured,
               COALESCE(SUM(pi.net_payable_paise), 0) AS totalCostPaise,
               COALESCE(ROUND(AVG(pi.net_payable_paise)), 0) AS avgCostPaise
        FROM purchase_items pi
        JOIN purchase_records pr ON pr.id = pi.purchase_record_id
        JOIN sell_orders so ON so.id = pr.sell_order_id
        JOIN devices d ON d.id = pi.device_id
        JOIN brands b ON b.id = d.brand_id
        JOIN device_models dm ON dm.id = d.model_id
        WHERE ${purConds.join(' AND ')}
        GROUP BY b.id, dm.id
        ORDER BY devicesProcured DESC, totalCostPaise DESC
        LIMIT 30
      `)
      .all(...purParams);

    // 5. Condition-wise deductions (initial quote vs actual approved / post-inspection price)
    const conditionWiseDeductions = this.db
      .prepare(`
        SELECT
          d.declared_condition_grade AS conditionGrade,
          COUNT(*) AS deviceCount,
          COALESCE(ROUND(AVG(soi.initial_quote_paise)), 0) AS avgInitialQuotePaise,
          COALESCE(ROUND(AVG(CASE WHEN soi.approved_price_paise > 0 THEN soi.approved_price_paise ELSE soi.current_offer_paise END)), 0) AS avgFinalOfferPaise,
          COALESCE(ROUND(AVG(MAX(0, soi.initial_quote_paise - CASE WHEN soi.approved_price_paise > 0 THEN soi.approved_price_paise ELSE soi.current_offer_paise END))), 0) AS avgDeductionPaise,
          ROUND(AVG(CASE WHEN soi.initial_quote_paise > 0 THEN MAX(0.0, (soi.initial_quote_paise - CASE WHEN soi.approved_price_paise > 0 THEN soi.approved_price_paise ELSE soi.current_offer_paise END) * 100.0 / soi.initial_quote_paise) ELSE 0.0 END), 2) AS avgDeductionPct
        FROM sell_order_items soi
        JOIN sell_orders so ON so.id = soi.sell_order_id
        JOIN devices d ON d.id = soi.device_id
        WHERE ${dateCondOrder.join(' AND ')}
          AND soi.item_status NOT IN ('DRAFT', 'CANCELLED')
        GROUP BY d.declared_condition_grade
        ORDER BY deviceCount DESC
      `)
      .all(...dateParamsOrder);

    // 6. Checkpoint performance
    const checkpointPerformance = this.db
      .prepare(`
        SELECT cp.public_id AS checkpointPublicId, cp.code AS checkpointCode, cp.name AS checkpointName,
               cp.city, br.name AS branchName,
               (SELECT COUNT(*) FROM sell_orders so WHERE so.assigned_checkpoint_id = cp.id AND so.deleted_at IS NULL) AS assignedOrders,
               (SELECT COUNT(*) FROM device_receiving_records rcv WHERE rcv.checkpoint_id = cp.id) AS receivedDevices,
               (SELECT COUNT(*) FROM device_inspections ins WHERE ins.checkpoint_id = cp.id) AS inspectionsCompleted,
               (SELECT COUNT(*) FROM device_inspections ins WHERE ins.checkpoint_id = cp.id AND ins.status = 'FAILED') AS failedInspections,
               (SELECT COUNT(DISTINCT pr.id) FROM purchase_records pr JOIN sell_orders so2 ON so2.id = pr.sell_order_id WHERE so2.assigned_checkpoint_id = cp.id AND pr.status != 'CANCELLED') AS approvedPurchases
        FROM checkpoints cp
        LEFT JOIN branches br ON br.id = cp.branch_id
        WHERE ${cpBr.sql}
        ORDER BY assignedOrders DESC, receivedDevices DESC
      `)
      .all(...cpBr.params);

    // 7. Purchase executive performance
    const purchaseExecutivePerformance = this.db
      .prepare(`
        SELECT au.public_id AS staffPublicId, au.employee_code AS employeeCode,
               u.email, au.designation,
               COUNT(DISTINCT pr.id) AS approvedPurchasesCount,
               COALESCE(SUM(pr.total_items), 0) AS totalDevicesProcured,
               COALESCE(SUM(pr.total_amount_paise), 0) AS totalProcurementPaise,
               COALESCE(ROUND(AVG(pr.total_amount_paise)), 0) AS avgPurchaseValuePaise
        FROM purchase_records pr
        JOIN sell_orders so ON so.id = pr.sell_order_id
        JOIN users u ON u.id = pr.approved_by
        LEFT JOIN admin_users au ON au.user_id = u.id
        WHERE ${purConds.join(' AND ')}
        GROUP BY pr.approved_by
        ORDER BY totalProcurementPaise DESC, approvedPurchasesCount DESC
      `)
      .all(...purParams);

    // 8. Payment turnaround (approval to payment completion in hours)
    const payTurnaroundRow = this.db
      .prepare(`
        SELECT
          COUNT(*) AS completedPaymentsCount,
          ROUND(AVG((julianday(pay.paid_at) - julianday(pr.approved_at)) * 24.0), 2) AS avgTurnaroundHours,
          ROUND(MIN((julianday(pay.paid_at) - julianday(pr.approved_at)) * 24.0), 2) AS minTurnaroundHours,
          ROUND(MAX((julianday(pay.paid_at) - julianday(pr.approved_at)) * 24.0), 2) AS maxTurnaroundHours
        FROM payment_records pay
        JOIN purchase_records pr ON pr.id = pay.purchase_record_id
        JOIN sell_orders so ON so.id = pr.sell_order_id
        WHERE pay.status = 'COMPLETED' AND pay.paid_at IS NOT NULL AND (${purBr.sql})
      `)
      .get(...purBr.params) as {
      completedPaymentsCount: number;
      avgTurnaroundHours: number | null;
      minTurnaroundHours: number | null;
      maxTurnaroundHours: number | null;
    };

    const paymentTurnaround = {
      completedPaymentsCount: payTurnaroundRow.completedPaymentsCount || 0,
      avgTurnaroundHours: payTurnaroundRow.avgTurnaroundHours ?? 0,
      minTurnaroundHours: payTurnaroundRow.minTurnaroundHours ?? 0,
      maxTurnaroundHours: payTurnaroundRow.maxTurnaroundHours ?? 0,
    };

    // 9. Rejection reasons
    const rejectionReasons = this.db
      .prepare(`
        SELECT reason, COUNT(*) AS count
        FROM (
          SELECT dr.rejection_reason AS reason
          FROM device_rejections dr
          JOIN sell_orders so ON so.id = dr.sell_order_id
          WHERE ${orderBr.sql}
          UNION ALL
          SELECT soi.rejection_reason AS reason
          FROM sell_order_items soi
          JOIN sell_orders so ON so.id = soi.sell_order_id
          WHERE soi.rejection_reason IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM device_rejections dr2 WHERE dr2.sell_order_item_id = soi.id)
            AND ${orderBr.sql}
          UNION ALL
          SELECT COALESCE(NULLIF(TRIM(ins.notes), ''), NULLIF(TRIM(ins.suspicious_reason), ''), 'Inspection QC failed') AS reason
          FROM device_inspections ins
          JOIN sell_order_items soi ON soi.id = ins.sell_order_item_id
          JOIN sell_orders so ON so.id = soi.sell_order_id
          WHERE ins.status = 'FAILED'
            AND soi.rejection_reason IS NULL
            AND NOT EXISTS (SELECT 1 FROM device_rejections dr3 WHERE dr3.sell_order_item_id = soi.id)
            AND ${orderBr.sql}
        )
        GROUP BY reason
        ORDER BY count DESC
        LIMIT 25
      `)
      .all(...orderBr.params, ...orderBr.params, ...orderBr.params);

    return {
      filters: filters || {},
      sellerAcquisitionTrends,
      repeatSellerRate,
      averageProcurementValue,
      modelWiseProcurement,
      conditionWiseDeductions,
      checkpointPerformance,
      purchaseExecutivePerformance,
      paymentTurnaround,
      rejectionReasons,
    };
  }
}
