import { Router } from 'express';
import { z } from 'zod';
import type { AuthService } from '../services/auth.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/auth.ts';
import { asyncHandler, sendCreated, sendOk, validateBody } from '../utils/http.ts';

const mobileSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Must be a valid Indian 10-digit mobile number (optional +91 prefix)');

const registerSchema = z
  .object({
    mobileNumber: mobileSchema,
    email: z.string().email().optional(),
    password: z.string().min(8).max(128).optional(),
    fullName: z.string().min(2).max(120),
    sellerCategory: z.enum(['INDIVIDUAL', 'SHOP', 'BULK']),
    addressLine1: z.string().min(3).max(200).optional(),
    addressLine2: z.string().max(200).optional(),
    landmark: z.string().max(120).optional(),
    city: z.string().min(2).max(80).optional(),
    district: z.string().max(80).optional(),
    state: z.string().min(2).max(80).optional(),
    pincode: z.string().regex(/^\d{6}$/, 'Invalid 6-digit Indian pincode').optional(),
  })
  .superRefine((data, ctx) => {
    const hasAnyAddress = Boolean(data.addressLine1 || data.city || data.state || data.pincode);
    if (hasAnyAddress) {
      if (!data.addressLine1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['addressLine1'], message: 'Address line 1 is required' });
      }
      if (!data.city) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['city'], message: 'City is required' });
      }
      if (!data.state) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['state'], message: 'State is required' });
      }
      if (!data.pincode) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pincode'], message: 'PIN code is required' });
      }
    }
  });

const verifyRegOtpSchema = z.object({
  mobileNumber: mobileSchema,
  otpCode: z.string().regex(/^\d{6}$/),
  deviceId: z.string().max(120).optional(),
  deviceName: z.string().max(120).optional(),
});

const otpRequestSchema = z.object({
  mobileNumber: mobileSchema,
  purpose: z.enum(['REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'DOCUMENT_ESIGN', 'BANK_UPDATE']),
});

const passwordLoginSchema = z.object({
  mobileNumber: mobileSchema,
  password: z.string().min(1),
  deviceId: z.string().max(120).optional(),
  deviceName: z.string().max(120).optional(),
});

const otpLoginSchema = z.object({
  mobileNumber: mobileSchema,
  otpCode: z.string().regex(/^\d{6}$/),
  deviceId: z.string().max(120).optional(),
  deviceName: z.string().max(120).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const passwordResetConfirmSchema = z.object({
  mobileNumber: mobileSchema,
  otpCode: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128),
});

const bootstrapSchema = z.object({
  mobileNumber: mobileSchema,
  email: z.string().email(),
  password: z.string().min(10).max(128),
  employeeCode: z.string().min(3).max(40),
  bootstrapSecret: z.string().optional(),
});

export function createAuthRoutes(
  authService: AuthService,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const router = Router();
  const authRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

  router.post(
    '/register',
    authRateLimit,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.registerSeller(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendCreated(res, result);
    })
  );

  router.post(
    '/register/verify-otp',
    authRateLimit,
    validateBody(verifyRegOtpSchema),
    asyncHandler((req, res) => {
      const result = authService.verifyRegistrationOtp(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendOk(res, result);
    })
  );

  router.post(
    '/otp/request',
    authRateLimit,
    validateBody(otpRequestSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.requestOtp(req.body.mobileNumber, req.body.purpose, req.ip);
      return sendOk(res, result);
    })
  );

  router.post(
    '/login',
    authRateLimit,
    validateBody(passwordLoginSchema),
    asyncHandler((req, res) => {
      const result = authService.loginWithPassword(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendOk(res, result);
    })
  );

  router.post(
    '/otp/login',
    authRateLimit,
    validateBody(otpLoginSchema),
    asyncHandler((req, res) => {
      const result = authService.loginWithOtp(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendOk(res, result);
    })
  );

  router.post(
    '/refresh',
    authRateLimit,
    validateBody(refreshSchema),
    asyncHandler((req, res) => {
      const result = authService.refreshTokens(req.body.refreshToken, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendOk(res, result);
    })
  );

  router.post(
    '/password/reset-confirm',
    authRateLimit,
    validateBody(passwordResetConfirmSchema),
    asyncHandler((req, res) => {
      const result = authService.resetPasswordConfirm(
        req.body.mobileNumber,
        req.body.otpCode,
        req.body.newPassword
      );
      return sendOk(res, result);
    })
  );

  router.post(
    '/logout',
    authMw.authenticate,
    asyncHandler((req, res) => {
      authService.logoutSession(req.auth!.userId, req.auth!.sessionId);
      return sendOk(res, { loggedOut: true });
    })
  );

  router.post(
    '/logout-all',
    authMw.authenticate,
    asyncHandler((req, res) => {
      authService.logoutAllSessions(req.auth!.userId);
      return sendOk(res, { loggedOutAll: true });
    })
  );

  router.get(
    '/me',
    authMw.authenticate,
    asyncHandler((req, res) => {
      return sendOk(res, authService.getAuthenticatedProfile(req.auth!.userId));
    })
  );

  router.get(
    '/sessions',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const sessions = authService.listSessions(req.auth!.userId);
      return sendOk(res, sessions);
    })
  );

  router.post(
    '/sessions/:sessionPublicId/revoke',
    authMw.authenticate,
    asyncHandler((req, res) => {
      authService.logoutSession(req.auth!.userId, String(req.params.sessionPublicId));
      return sendOk(res, { revoked: true, sessionId: req.params.sessionPublicId });
    })
  );

  router.get(
    '/admin/bootstrap-status',
    asyncHandler((_req, res) => {
      return sendOk(res, authService.getBootstrapStatus());
    })
  );

  router.post(
    '/admin/bootstrap',
    authRateLimit,
    validateBody(bootstrapSchema),
    asyncHandler((req, res) => {
      const result = authService.bootstrapSuperAdmin(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendCreated(res, result);
    })
  );

  return router;
}
