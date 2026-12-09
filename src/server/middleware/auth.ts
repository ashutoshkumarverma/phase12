import type { Request, Response, NextFunction } from 'express';
import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { AuthenticatedContext, PermissionCode } from '../models/types.ts';
import { verifyAccessToken } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
    }
  }
}

export function createAuthMiddleware(db: AppDatabase, config: AppConfig) {
  const authenticate = (req: Request, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Missing Bearer access token'));
      return;
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token, config.authTokenSecret);
    if (!payload) {
      next(new ApiError(401, 'INVALID_OR_EXPIRED_TOKEN', 'Access token is invalid or expired'));
      return;
    }

    const user = db
      .prepare('SELECT id, public_id, user_type, account_status FROM users WHERE id = ? AND deleted_at IS NULL')
      .get(payload.uid) as
      | { id: number; public_id: string; user_type: 'SELLER' | 'ADMIN'; account_status: string }
      | undefined;

    if (!user || user.account_status !== 'ACTIVE') {
      next(new ApiError(403, 'ACCOUNT_INACTIVE', 'Account is not active'));
      return;
    }

    const session = db
      .prepare('SELECT id, revoked_at FROM user_sessions WHERE public_id = ? AND user_id = ?')
      .get(payload.sessionId, user.id) as { id: number; revoked_at: string | null } | undefined;

    if (!session || session.revoked_at) {
      next(new ApiError(401, 'SESSION_REVOKED', 'Session has been revoked'));
      return;
    }

    const ctx: AuthenticatedContext = {
      userId: user.id,
      userPublicId: user.public_id,
      userType: user.user_type,
      sessionId: payload.sessionId,
      permissions: [],
    };

    if (user.user_type === 'SELLER') {
      const seller = db
        .prepare('SELECT id, public_id, seller_category FROM seller_profiles WHERE user_id = ? AND deleted_at IS NULL')
        .get(user.id) as { id: number; public_id: string; seller_category: 'INDIVIDUAL' | 'SHOP' | 'BULK' } | undefined;
      if (seller) {
        ctx.sellerId = seller.id;
        ctx.sellerPublicId = seller.public_id;
        ctx.sellerCategory = seller.seller_category;
      }
    } else if (user.user_type === 'ADMIN') {
      const admin = db
        .prepare('SELECT id, is_super_admin, is_active, restrict_to_assigned_branches FROM admin_users WHERE user_id = ?')
        .get(user.id) as { id: number; is_super_admin: number; is_active: number; restrict_to_assigned_branches?: number } | undefined;
      if (!admin || admin.is_active !== 1) {
        next(new ApiError(403, 'ADMIN_DISABLED', 'Admin profile is inactive'));
        return;
      }
      ctx.adminUserId = admin.id;
      ctx.isSuperAdmin = admin.is_super_admin === 1;
      ctx.restrictToAssignedBranches = admin.is_super_admin !== 1 && admin.restrict_to_assigned_branches === 1;

      const branchRows = db
        .prepare('SELECT branch_id FROM admin_user_branches WHERE admin_user_id = ? AND is_active = 1')
        .all(admin.id) as Array<{ branch_id: number }>;
      ctx.assignedBranchIds = branchRows.map((b) => b.branch_id);

      const permRows = db
        .prepare(`
          SELECT DISTINCT p.code
          FROM admin_user_roles aur
          JOIN role_permissions rp ON rp.role_id = aur.role_id
          JOIN permissions p ON p.id = rp.permission_id
          WHERE aur.admin_user_id = ?
        `)
        .all(admin.id) as Array<{ code: string }>;
      ctx.permissions = permRows.map((p) => p.code);
    }

    req.auth = ctx;
    next();
  };

  const requireSeller = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth || req.auth.userType !== 'SELLER' || !req.auth.sellerId) {
      next(new ApiError(403, 'SELLER_ONLY', 'This endpoint is restricted to seller accounts'));
      return;
    }
    next();
  };

  const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth || req.auth.userType !== 'ADMIN' || !req.auth.adminUserId) {
      next(new ApiError(403, 'ADMIN_ONLY', 'This endpoint is restricted to administrator accounts'));
      return;
    }
    next();
  };

  const requirePermission = (permission: PermissionCode) => {
    return (req: Request, _res: Response, next: NextFunction) => {
      if (!req.auth || req.auth.userType !== 'ADMIN') {
        next(new ApiError(403, 'FORBIDDEN', 'Administrator access required'));
        return;
      }
      if (req.auth.isSuperAdmin || req.auth.permissions.includes(permission)) {
        next();
        return;
      }
      next(new ApiError(403, 'PERMISSION_DENIED', `Missing required permission: ${permission}`));
    };
  };

  return {
    authenticate,
    requireSeller,
    requireAdmin,
    requirePermission,
  };
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, _res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV === 'test' && req.headers['x-enable-rate-limit'] !== 'true') {
      next();
      return;
    }
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (bucket.count >= options.maxRequests) {
      next(new ApiError(429, 'TOO_MANY_REQUESTS', 'Rate limit exceeded. Please try again later.'));
      return;
    }

    bucket.count += 1;
    next();
  };
}
