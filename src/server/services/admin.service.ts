import type { AppDatabase } from '../db/database.ts';
import { generatePublicId, hashPassword } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';

export class AdminService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;

  constructor(db: AppDatabase) {
    this.db = db;
    this.audit = new AuditService(db);
  }

  listRoles() {
    const roles = this.db
      .prepare('SELECT id, code, name, description, is_system AS isSystem FROM roles ORDER BY id ASC')
      .all() as Array<{ id: number; code: string; name: string; description: string; isSystem: number }>;

    return roles.map((r) => {
      const perms = this.db
        .prepare(`
          SELECT p.code
          FROM role_permissions rp
          JOIN permissions p ON p.id = rp.permission_id
          WHERE rp.role_id = ?
        `)
        .all(r.id) as Array<{ code: string }>;
      return {
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem === 1,
        permissions: perms.map((p) => p.code),
      };
    });
  }

  createAdminStaff(
    actorUserId: number,
    input: {
      mobileNumber: string;
      email: string;
      password: string;
      employeeCode: string;
      department: string;
      designation: string;
      roleCodes: string[];
    }
  ) {
    const existing = this.db
      .prepare('SELECT id FROM users WHERE mobile_number = ? OR email = ?')
      .get(input.mobileNumber, input.email);
    if (existing) {
      throw new ApiError(409, 'USER_EXISTS', 'Mobile number or email already registered');
    }

    const userPublicId = generatePublicId('usr');
    const adminPublicId = generatePublicId('adm');

    return this.db.transaction(() => {
      const userRes = this.db
        .prepare(`
          INSERT INTO users (
            public_id, mobile_number, email, password_hash, user_type,
            account_status, mobile_verified_at, created_by
          ) VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', datetime('now'), ?)
        `)
        .run(userPublicId, input.mobileNumber, input.email, hashPassword(input.password), actorUserId);

      const userId = Number(userRes.lastInsertRowid);

      const adminRes = this.db
        .prepare(`
          INSERT INTO admin_users (
            public_id, user_id, employee_code, department, designation, is_super_admin, is_active, created_by
          ) VALUES (?, ?, ?, ?, ?, 0, 1, ?)
        `)
        .run(adminPublicId, userId, input.employeeCode, input.department, input.designation, actorUserId);

      const adminUserId = Number(adminRes.lastInsertRowid);

      for (const roleCode of input.roleCodes) {
        const role = this.db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: number } | undefined;
        if (!role) {
          throw new ApiError(404, 'ROLE_NOT_FOUND', `Role ${roleCode} not found`);
        }
        this.db
          .prepare('INSERT OR IGNORE INTO admin_user_roles (admin_user_id, role_id, assigned_by) VALUES (?, ?, ?)')
          .run(adminUserId, role.id, actorUserId);
      }

      this.audit.record({
        actorUserId,
        actorType: 'ADMIN',
        action: 'ADMIN_USER_CREATED',
        entityType: 'admin_users',
        entityId: adminPublicId,
        after: { employeeCode: input.employeeCode, roleCodes: input.roleCodes },
      });

      return {
        userPublicId,
        adminPublicId,
        employeeCode: input.employeeCode,
        roles: input.roleCodes,
      };
    })();
  }

  assignRoleToAdmin(actorUserId: number, adminPublicId: string, roleCode: string) {
    const admin = this.db.prepare('SELECT id FROM admin_users WHERE public_id = ?').get(adminPublicId) as
      | { id: number }
      | undefined;
    if (!admin) throw new ApiError(404, 'ADMIN_NOT_FOUND', 'Admin user not found');

    const role = this.db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: number } | undefined;
    if (!role) throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found');

    this.db
      .prepare('INSERT OR IGNORE INTO admin_user_roles (admin_user_id, role_id, assigned_by) VALUES (?, ?, ?)')
      .run(admin.id, role.id, actorUserId);

    this.audit.record({
      actorUserId,
      actorType: 'ADMIN',
      action: 'ADMIN_ROLE_ASSIGNED',
      entityType: 'admin_users',
      entityId: adminPublicId,
      after: { roleCode },
    });

    return { adminPublicId, roleCode };
  }

  listAuditLogs(pagination: { limit: number; offset: number }, entityType?: string) {
    const where = entityType ? 'WHERE entity_type = ?' : '';
    const params = entityType ? [entityType] : [];
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM audit_logs ${where}`)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT public_id AS publicId, actor_type AS actorType, action,
               entity_type AS entityType, entity_id AS entityId,
               before_json AS beforeJson, after_json AS afterJson,
               ip_address AS ipAddress, created_at AS createdAt
        FROM audit_logs
        ${where}
        ORDER BY id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    return { items, total: countRow.cnt };
  }
}
