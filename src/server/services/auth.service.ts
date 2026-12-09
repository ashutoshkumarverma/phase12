import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { AccountStatus, OtpPurpose, SellerCategory, UserType } from '../models/types.ts';
import {
  generatePublicId,
  hashPassword,
  hmacSha256,
  signAccessToken,
  timingSafeEqualStrings,
  verifyPassword,
} from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { OtpService } from './otp.service.ts';
import { SettingsService } from './settings.service.ts';

interface UserRow {
  id: number;
  public_id: string;
  mobile_number: string;
  email: string | null;
  password_hash: string | null;
  user_type: UserType;
  account_status: AccountStatus;
  failed_login_attempts: number;
  locked_until: string | null;
}

export class AuthService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly otpService: OtpService;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly communication: CommunicationService;

  constructor(
    db: AppDatabase,
    config: AppConfig,
    otpService: OtpService,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.config = config;
    this.otpService = otpService;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.communication = communication || new CommunicationService(db, config);
  }

  private assertAccountActive(user: UserRow): void {
    if (user.account_status === 'PENDING_VERIFICATION') {
      throw new ApiError(403, 'ACCOUNT_NOT_VERIFIED', 'Mobile number OTP verification is pending');
    }
    if (user.account_status === 'SUSPENDED' || user.account_status === 'DEACTIVATED') {
      throw new ApiError(403, 'ACCOUNT_DISABLED', `Account is ${user.account_status.toLowerCase()}`);
    }
    if (user.account_status === 'LOCKED' || (user.locked_until && new Date(user.locked_until).getTime() > Date.now())) {
      throw new ApiError(423, 'ACCOUNT_LOCKED', 'Account is temporarily locked due to failed login attempts');
    }
  }

  private createSessionTokens(
    user: UserRow,
    meta: { deviceId?: string; deviceName?: string; userAgent?: string; ipAddress?: string }
  ) {
    const sessionPublicId = generatePublicId('ses');
    const familyId = generatePublicId('fam');
    const rawRefreshToken = `${sessionPublicId}.${crypto.randomBytes(32).toString('hex')}`;
    const refreshHash = hmacSha256(rawRefreshToken, this.config.authTokenSecret);
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlSeconds * 1000).toISOString();

    this.db
      .prepare(`
        INSERT INTO user_sessions (
          public_id, user_id, token_family_id, refresh_token_hash,
          device_id, device_name, user_agent, ip_address, expires_at, last_used_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .run(
        sessionPublicId,
        user.id,
        familyId,
        refreshHash,
        meta.deviceId ?? null,
        meta.deviceName ?? null,
        meta.userAgent ?? null,
        meta.ipAddress ?? null,
        expiresAt
      );

    this.db
      .prepare("UPDATE users SET last_login_at = datetime('now'), failed_login_attempts = 0, locked_until = NULL, account_status = CASE WHEN account_status = 'LOCKED' THEN 'ACTIVE' ELSE account_status END WHERE id = ?")
      .run(user.id);

    const accessToken = signAccessToken(
      {
        sub: user.public_id,
        uid: user.id,
        userType: user.user_type,
        sessionId: sessionPublicId,
      },
      this.config.accessTokenTtlSeconds,
      this.config.authTokenSecret
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.config.accessTokenTtlSeconds,
      sessionId: sessionPublicId,
      user: {
        publicId: user.public_id,
        mobileNumber: user.mobile_number,
        email: user.email,
        userType: user.user_type,
        accountStatus: 'ACTIVE',
      },
    };
  }

  async registerSeller(
    input: {
      mobileNumber: string;
      email?: string;
      password?: string;
      fullName: string;
      sellerCategory: SellerCategory;
      addressLine1?: string;
      addressLine2?: string;
      landmark?: string;
      city?: string;
      district?: string;
      state?: string;
      pincode?: string;
    },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const existing = this.db
      .prepare('SELECT id FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(input.mobileNumber);
    if (existing) {
      throw new ApiError(409, 'MOBILE_ALREADY_REGISTERED', 'Mobile number is already registered');
    }

    if (input.email) {
      const emailExists = this.db
        .prepare('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL')
        .get(input.email);
      if (emailExists) {
        throw new ApiError(409, 'EMAIL_ALREADY_REGISTERED', 'Email address is already registered');
      }
    }

    const userPublicId = generatePublicId('usr');
    const sellerPublicId = generatePublicId('slr');
    const passwordHash = input.password ? hashPassword(input.password) : null;

    const tx = this.db.transaction(() => {
      const userRes = this.db
        .prepare(`
          INSERT INTO users (public_id, mobile_number, email, password_hash, user_type, account_status)
          VALUES (?, ?, ?, ?, 'SELLER', 'PENDING_VERIFICATION')
        `)
        .run(userPublicId, input.mobileNumber, input.email ?? null, passwordHash);

      const userId = Number(userRes.lastInsertRowid);

      const sellerRes = this.db
        .prepare(`
          INSERT INTO seller_profiles (
            public_id, user_id, seller_category, full_name, display_name,
            onboarding_status, kyc_status, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, 'INCOMPLETE', 'NOT_SUBMITTED', ?, ?)
        `)
        .run(sellerPublicId, userId, input.sellerCategory, input.fullName, input.fullName, userId, userId);

      const sellerId = Number(sellerRes.lastInsertRowid);

      if (input.addressLine1 && input.city && input.state && input.pincode) {
        const addressType =
          input.sellerCategory === 'SHOP'
            ? 'SHOP'
            : input.sellerCategory === 'BULK'
              ? 'WAREHOUSE'
              : 'RESIDENTIAL';
        this.db
          .prepare(`
            INSERT INTO seller_addresses (
              public_id, seller_id, address_type, line1, line2, landmark,
              city, district, state, pincode, is_primary, created_by, updated_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          `)
          .run(
            generatePublicId('adr'),
            sellerId,
            addressType,
            input.addressLine1,
            input.addressLine2 ?? null,
            input.landmark ?? null,
            input.city,
            input.district ?? null,
            input.state,
            input.pincode,
            userId,
            userId
          );
      }

      this.db
        .prepare('INSERT INTO notification_preferences (user_id) VALUES (?)')
        .run(userId);

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'SELLER_REGISTERED',
        entityType: 'seller_profiles',
        entityId: sellerPublicId,
        after: {
          sellerCategory: input.sellerCategory,
          fullName: input.fullName,
          city: input.city ?? null,
          state: input.state ?? null,
          pincode: input.pincode ?? null,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return userId;
    });

    tx();

    const otpMeta = await this.otpService.issueOtp(input.mobileNumber, 'REGISTRATION', meta.ipAddress);

    return {
      userPublicId,
      sellerPublicId,
      accountStatus: 'PENDING_VERIFICATION',
      otp: otpMeta,
    };
  }

  verifyRegistrationOtp(
    input: { mobileNumber: string; otpCode: string; deviceId?: string; deviceName?: string },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const user = this.db
      .prepare('SELECT * FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(input.mobileNumber) as UserRow | undefined;

    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
    }

    this.otpService.verifyAndConsumeOtp(input.mobileNumber, 'REGISTRATION', input.otpCode);

    this.db
      .prepare(`
        UPDATE users
        SET account_status = 'ACTIVE', mobile_verified_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(user.id);

    const updatedUser = this.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
    const session = this.createSessionTokens(updatedUser, {
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    this.communication.notifyEvent({
      userId: user.id,
      eventType: 'REGISTRATION_COMPLETED',
      category: 'ACCOUNT',
      title: 'Welcome to ReCom Procurement',
      body: 'Your seller account mobile number is verified and active. Complete KYC verification to start selling devices.',
      referenceType: 'users',
      referenceId: user.public_id,
      deepLink: '/kyc',
    });

    return session;
  }

  async requestOtp(mobileNumber: string, purpose: OtpPurpose, ipAddress?: string) {
    if (purpose !== 'REGISTRATION') {
      const user = this.db
        .prepare('SELECT id, account_status FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
        .get(mobileNumber) as { id: number; account_status: AccountStatus } | undefined;
      if (!user) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'No account registered with this mobile number');
      }
      if (user.account_status === 'SUSPENDED' || user.account_status === 'DEACTIVATED') {
        throw new ApiError(403, 'ACCOUNT_DISABLED', 'Account is disabled');
      }
    }
    return this.otpService.issueOtp(mobileNumber, purpose, ipAddress);
  }

  loginWithPassword(
    input: { mobileNumber: string; password: string; deviceId?: string; deviceName?: string },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const user = this.db
      .prepare('SELECT * FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(input.mobileNumber) as UserRow | undefined;

    if (!user || !user.password_hash) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid mobile number or password');
    }

    this.assertAccountActive(user);

    const maxFailures = this.settings.getNumber('auth.max_failed_login_attempts', 5);
    const lockoutMinutes = this.settings.getNumber('auth.lockout_duration_minutes', 30);

    if (!verifyPassword(input.password, user.password_hash)) {
      const nextFailures = user.failed_login_attempts + 1;
      if (nextFailures >= maxFailures) {
        const lockedUntil = new Date(Date.now() + lockoutMinutes * 60 * 1000).toISOString();
        this.db
          .prepare("UPDATE users SET failed_login_attempts = ?, account_status = 'LOCKED', locked_until = ? WHERE id = ?")
          .run(nextFailures, lockedUntil, user.id);
        this.communication.notifyEvent({
          userId: user.id,
          eventType: 'ACCOUNT_SECURITY_ALERT',
          category: 'ACCOUNT',
          title: 'Security Alert: Account Temporarily Locked',
          body: `Your account was temporarily locked for ${lockoutMinutes} minutes after ${nextFailures} failed password attempts.`,
          referenceType: 'users',
          referenceId: user.public_id,
          forceCritical: true,
        });
        throw new ApiError(423, 'ACCOUNT_LOCKED', 'Maximum failed login attempts exceeded; account temporarily locked');
      }
      this.db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(nextFailures, user.id);
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid mobile number or password');
    }

    return this.createSessionTokens(user, {
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  loginWithOtp(
    input: { mobileNumber: string; otpCode: string; deviceId?: string; deviceName?: string },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const user = this.db
      .prepare('SELECT * FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(input.mobileNumber) as UserRow | undefined;

    if (!user) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Account not found');
    }

    this.assertAccountActive(user);
    this.otpService.verifyAndConsumeOtp(input.mobileNumber, 'LOGIN', input.otpCode);

    return this.createSessionTokens(user, {
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  refreshTokens(refreshToken: string, meta: { ipAddress?: string; userAgent?: string }) {
    const refreshHash = hmacSha256(refreshToken, this.config.authTokenSecret);
    const session = this.db
      .prepare('SELECT * FROM user_sessions WHERE refresh_token_hash = ?')
      .get(refreshHash) as
      | {
          id: number;
          public_id: string;
          user_id: number;
          token_family_id: string;
          expires_at: string;
          revoked_at: string | null;
          device_id: string | null;
          device_name: string | null;
        }
      | undefined;

    if (!session) {
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
    }

    // Reuse detection: revoke entire token family
    if (session.revoked_at) {
      this.db
        .prepare("UPDATE user_sessions SET revoked_at = datetime('now'), revoke_reason = 'TOKEN_REUSE_DETECTED' WHERE token_family_id = ? AND revoked_at IS NULL")
        .run(session.token_family_id);
      throw new ApiError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token was already used; session family revoked');
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      throw new ApiError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
    }

    const user = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL')
      .get(session.user_id) as UserRow | undefined;

    if (!user) {
      throw new ApiError(401, 'USER_NOT_FOUND', 'User not found');
    }
    this.assertAccountActive(user);

    const nextSessionPublicId = generatePublicId('ses');
    const nextRawRefresh = `${nextSessionPublicId}.${crypto.randomBytes(32).toString('hex')}`;
    const nextRefreshHash = hmacSha256(nextRawRefresh, this.config.authTokenSecret);
    const nextExpiresAt = new Date(Date.now() + this.config.refreshTokenTtlSeconds * 1000).toISOString();

    this.db.transaction(() => {
      this.db
        .prepare("UPDATE user_sessions SET revoked_at = datetime('now'), revoke_reason = 'ROTATED' WHERE id = ?")
        .run(session.id);

      this.db
        .prepare(`
          INSERT INTO user_sessions (
            public_id, user_id, token_family_id, refresh_token_hash,
            device_id, device_name, user_agent, ip_address, expires_at, last_used_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `)
        .run(
          nextSessionPublicId,
          user.id,
          session.token_family_id,
          nextRefreshHash,
          session.device_id,
          session.device_name,
          meta.userAgent ?? null,
          meta.ipAddress ?? null,
          nextExpiresAt
        );
    })();

    const accessToken = signAccessToken(
      {
        sub: user.public_id,
        uid: user.id,
        userType: user.user_type,
        sessionId: nextSessionPublicId,
      },
      this.config.accessTokenTtlSeconds,
      this.config.authTokenSecret
    );

    return {
      accessToken,
      refreshToken: nextRawRefresh,
      tokenType: 'Bearer',
      expiresIn: this.config.accessTokenTtlSeconds,
      sessionId: nextSessionPublicId,
    };
  }

  resetPasswordConfirm(mobileNumber: string, otpCode: string, newPassword: string) {
    const user = this.db
      .prepare('SELECT id, public_id, user_type, account_status FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(mobileNumber) as UserRow | undefined;

    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Account not found');
    }

    this.otpService.verifyAndConsumeOtp(mobileNumber, 'PASSWORD_RESET', otpCode);
    const newHash = hashPassword(newPassword);

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE users
          SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL,
              account_status = CASE WHEN account_status = 'LOCKED' THEN 'ACTIVE' ELSE account_status END,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(newHash, user.id);

      this.db
        .prepare("UPDATE user_sessions SET revoked_at = datetime('now'), revoke_reason = 'PASSWORD_RESET' WHERE user_id = ? AND revoked_at IS NULL")
        .run(user.id);

      this.audit.record({
        actorUserId: user.id,
        actorType: user.user_type,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'users',
        entityId: user.public_id,
      });
    })();

    this.communication.notifyEvent({
      userId: user.id,
      eventType: 'ACCOUNT_SECURITY_ALERT',
      category: 'ACCOUNT',
      title: 'Password Reset Completed',
      body: 'Your account password was changed and prior active sessions were revoked. Contact support immediately if this was not you.',
      referenceType: 'users',
      referenceId: user.public_id,
      forceCritical: true,
    });

    return { reset: true };
  }

  logoutSession(userId: number, sessionPublicId: string) {
    this.db
      .prepare("UPDATE user_sessions SET revoked_at = datetime('now'), revoke_reason = 'USER_LOGOUT' WHERE user_id = ? AND public_id = ? AND revoked_at IS NULL")
      .run(userId, sessionPublicId);
  }

  logoutAllSessions(userId: number) {
    this.db
      .prepare("UPDATE user_sessions SET revoked_at = datetime('now'), revoke_reason = 'LOGOUT_ALL' WHERE user_id = ? AND revoked_at IS NULL")
      .run(userId);
  }

  listSessions(userId: number) {
    return this.db
      .prepare(`
        SELECT public_id AS sessionId, device_id AS deviceId, device_name AS deviceName,
               ip_address AS ipAddress, last_used_at AS lastUsedAt, expires_at AS expiresAt,
               created_at AS createdAt
        FROM user_sessions
        WHERE user_id = ? AND revoked_at IS NULL
        ORDER BY id DESC
      `)
      .all(userId);
  }

  getBootstrapStatus() {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM admin_users').get() as { cnt: number };
    return {
      initialized: row.cnt > 0,
      requiresSecret: Boolean(this.config.adminBootstrapSecret),
    };
  }

  bootstrapSuperAdmin(
    input: {
      mobileNumber: string;
      email: string;
      password: string;
      employeeCode: string;
      bootstrapSecret?: string;
    },
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    if (this.config.adminBootstrapSecret) {
      if (!input.bootstrapSecret || !timingSafeEqualStrings(input.bootstrapSecret, this.config.adminBootstrapSecret)) {
        throw new ApiError(403, 'INVALID_BOOTSTRAP_SECRET', 'Invalid admin bootstrap secret');
      }
    }

    return this.db.transaction(() => {
      const existingAdmins = this.db.prepare('SELECT COUNT(*) as cnt FROM admin_users').get() as { cnt: number };
      if (existingAdmins.cnt > 0) {
        throw new ApiError(409, 'ADMIN_ALREADY_INITIALIZED', 'Super admin bootstrap is locked once an admin exists');
      }

      const userPublicId = generatePublicId('usr');
      const adminPublicId = generatePublicId('adm');
      const passwordHash = hashPassword(input.password);

      const userRes = this.db
        .prepare(`
          INSERT INTO users (
            public_id, mobile_number, email, password_hash, user_type,
            account_status, mobile_verified_at
          ) VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', datetime('now'))
        `)
        .run(userPublicId, input.mobileNumber, input.email, passwordHash);

      const userId = Number(userRes.lastInsertRowid);

      const adminRes = this.db
        .prepare(`
          INSERT INTO admin_users (
            public_id, user_id, employee_code, department, designation, is_super_admin, is_active, created_by
          ) VALUES (?, ?, ?, 'Executive', 'Super Administrator', 1, 1, ?)
        `)
        .run(adminPublicId, userId, input.employeeCode, userId);

      const adminUserId = Number(adminRes.lastInsertRowid);
      const superRole = this.db.prepare("SELECT id FROM roles WHERE code = 'SUPER_ADMIN'").get() as { id: number };
      if (superRole) {
        this.db
          .prepare('INSERT INTO admin_user_roles (admin_user_id, role_id, assigned_by) VALUES (?, ?, ?)')
          .run(adminUserId, superRole.id, userId);
      }

      this.audit.record({
        actorUserId: userId,
        actorType: 'ADMIN',
        action: 'SUPER_ADMIN_BOOTSTRAPPED',
        entityType: 'admin_users',
        entityId: adminPublicId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const userRow = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
      return this.createSessionTokens(userRow, {
        deviceName: 'Admin Web Console',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    })();
  }

  getAuthenticatedProfile(userId: number) {
    const user = this.db
      .prepare(`
        SELECT public_id AS publicId, mobile_number AS mobileNumber, email,
               user_type AS userType, account_status AS accountStatus, last_login_at AS lastLoginAt
        FROM users WHERE id = ? AND deleted_at IS NULL
      `)
      .get(userId) as Record<string, unknown> | undefined;

    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
    }

    if (user.userType === 'ADMIN') {
      const admin = this.db
        .prepare(`
          SELECT id, public_id AS adminPublicId, employee_code AS employeeCode,
                 department, designation, is_super_admin AS isSuperAdmin
          FROM admin_users WHERE user_id = ?
        `)
        .get(userId) as
        | {
            id: number;
            adminPublicId: string;
            employeeCode: string;
            department: string;
            designation: string;
            isSuperAdmin: number;
          }
        | undefined;

      if (!admin) {
        throw new ApiError(403, 'ADMIN_NOT_FOUND', 'Admin profile not found');
      }

      const roles = this.db
        .prepare(`
          SELECT r.code, r.name
          FROM admin_user_roles aur
          JOIN roles r ON r.id = aur.role_id
          WHERE aur.admin_user_id = ?
        `)
        .all(admin.id) as Array<{ code: string; name: string }>;

      const permissions = this.db
        .prepare(`
          SELECT DISTINCT p.code
          FROM admin_user_roles aur
          JOIN role_permissions rp ON rp.role_id = aur.role_id
          JOIN permissions p ON p.id = rp.permission_id
          WHERE aur.admin_user_id = ?
        `)
        .all(admin.id) as Array<{ code: string }>;

      return {
        ...user,
        adminPublicId: admin.adminPublicId,
        employeeCode: admin.employeeCode,
        department: admin.department,
        designation: admin.designation,
        isSuperAdmin: admin.isSuperAdmin === 1,
        roles,
        permissions: permissions.map((p) => p.code),
      };
    }

    return {
      ...user,
      roles: [],
      permissions: [],
    };
  }
}
