import { Router } from 'express';
import { z } from 'zod';
import type { GrowthAutomationService } from '../services/growth-automation.service.ts';
import type { SellerService } from '../services/seller.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import { ApiError, asyncHandler, parsePagination, sendCreated, sendOk, sendPaginated, validateBody } from '../utils/http.ts';

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  displayName: z.string().min(2).max(120).optional(),
  alternatePhone: z.string().regex(/^(\+91)?[6-9]\d{9}$/).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD').optional(),
  panNumber: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/i, 'Invalid PAN format').optional(),
  declarationsAccepted: z.boolean().optional(),
  declarationVersion: z.string().max(20).optional(),
  business: z
    .object({
      businessName: z.string().min(2).max(150),
      legalEntityName: z.string().max(150).optional(),
      businessType: z.enum(['PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PVT_LTD', 'UNREGISTERED_SHOP']),
      gstApplicable: z.boolean().optional(),
      gstin: z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i, 'Invalid GSTIN format').optional(),
      shopLicenseNumber: z.string().max(80).optional(),
      tradeRegistrationNo: z.string().max(80).optional(),
      establishedYear: z.number().int().min(1950).max(2030).optional(),
      monthlyVolumeEstimate: z.number().int().min(1).max(100000).optional(),
      ownerName: z.string().max(120).optional(),
      authorizedRepName: z.string().max(120).optional(),
      authorizedRepDesignation: z.string().max(80).optional(),
      authorizedRepPhone: z.string().regex(/^(\+91)?[6-9]\d{9}$/).optional(),
      businessContactPhone: z.string().regex(/^(\+91)?[6-9]\d{9}$/).optional(),
      businessContactEmail: z.string().email().optional(),
    })
    .optional(),
});

const declarationsSchema = z.object({
  accepted: z.boolean(),
  version: z.string().max(20).optional(),
});

const addressSchema = z.object({
  addressType: z.enum(['RESIDENTIAL', 'SHOP', 'WAREHOUSE', 'PICKUP']),
  line1: z.string().min(3).max(200),
  line2: z.string().max(200).optional(),
  landmark: z.string().max(120).optional(),
  city: z.string().min(2).max(80),
  district: z.string().max(80).optional(),
  state: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/, 'Invalid 6-digit Indian pincode'),
  isPrimary: z.boolean().optional(),
});

const categoryChangeRequestSchema = z.object({
  requestedCategory: z.enum(['INDIVIDUAL', 'SHOP', 'BULK']),
  reason: z.string().min(5).max(500),
});

const categoryApproveSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  remarks: z.string().max(500).optional(),
});

const kycSubmitSchema = z
  .object({
    kycMethod: z.enum(['DIGILOCKER', 'UIDAI_AUTHORIZED_GATEWAY', 'PAN_GST_VERIFICATION', 'MANUAL_DOCUMENT_REVIEW']),
    verificationReference: z.string().min(6).max(120),
    aadhaarLast4: z.string().regex(/^\d{4}$/).optional(),
    panNumber: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/i).optional(),
    gstinVerified: z.string().max(20).optional(),
    consentText: z.string().min(10).max(2000),
    consentVersion: z.string().min(1).max(20),
  })
  .passthrough();

const kycInitiateSchema = z
  .object({
    kycMethod: z.enum(['DIGILOCKER', 'UIDAI_AUTHORIZED_GATEWAY', 'PAN_GST_VERIFICATION', 'MANUAL_DOCUMENT_REVIEW']),
    aadhaarLast4: z.string().regex(/^\d{4}$/).optional(),
    panNumber: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/i).optional(),
    gstinVerified: z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i).optional(),
    digilockerAuthCode: z.string().max(200).optional(),
    consentAccepted: z.boolean(),
    consentText: z.string().min(10).max(2000),
    consentVersion: z.string().min(1).max(20),
    fallbackToManualOnFailure: z.boolean().optional(),
  })
  .passthrough();

const kycManualFallbackSchema = z.object({
  consentText: z.string().min(10).max(2000).optional(),
  consentVersion: z.string().min(1).max(20).optional(),
  remarks: z.string().max(500).optional(),
});

const kycReviewSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  rejectionReason: z.string().max(500).optional(),
});

const bankAccountSchema = z
  .object({
    payoutMethod: z.enum(['BANK', 'UPI']).default('BANK'),
    accountHolderName: z.string().min(2).max(120),
    accountNumber: z.string().regex(/^\d{9,18}$/, 'Account number must be 9-18 digits').optional(),
    ifscCode: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/i, 'Invalid IFSC code').optional(),
    bankName: z.string().min(2).max(100).optional(),
    branchName: z.string().max(100).optional(),
    accountType: z.enum(['SAVINGS', 'CURRENT']).default('SAVINGS'),
    upiId: z.string().regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/, 'Invalid UPI ID').optional(),
    isPrimary: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.payoutMethod === 'UPI') {
      if (!data.upiId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['upiId'], message: 'UPI ID is required for UPI payout method' });
      }
    } else {
      if (!data.accountNumber) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['accountNumber'], message: 'Account number is required' });
      }
      if (!data.ifscCode) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ifscCode'], message: 'IFSC code is required' });
      }
      if (!data.bankName) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bankName'], message: 'Bank name is required' });
      }
    }
  });

const sellerDocumentSchema = z.object({
  documentType: z.enum([
    'PAN_CARD',
    'GST_CERTIFICATE',
    'SHOP_LICENSE',
    'CANCELLED_CHEQUE',
    'ADDRESS_PROOF',
    'AUTHORIZED_KYC_EXTRACT',
  ]),
  filePublicId: z.string().min(5),
});

const preferencesSchema = z.object({
  smsEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  whatsappEnabled: z.boolean(),
});

const applyReferralSchema = z.object({
  referralCode: z.string().min(4).max(32),
});

export function createSellerRoutes(
  sellerService: SellerService,
  authMw: ReturnType<typeof createAuthMiddleware>,
  sellerPortal?: import('../services/seller-portal.service.ts').SellerPortalService,
  growthAutomation?: GrowthAutomationService
): Router {
  const router = Router();

  router.get(
    '/me',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      return sendOk(res, sellerService.getSellerProfileByUserId(req.auth!.userId));
    })
  );

  router.get(
    '/me/dashboard',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(res, sellerPortal.getDashboard(req.auth!.userId, req.auth!.sellerId!));
    })
  );

  router.get(
    '/me/kyc',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(res, sellerPortal.getSellerKycDetails(req.auth!.sellerId!));
    })
  );

  router.post(
    '/me/kyc/initiate',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(kycInitiateSchema),
    asyncHandler(async (req, res) => {
      const result = await sellerService.initiateAuthorizedKyc(req.auth!.userId, req.auth!.sellerId!, req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return sendCreated(res, result);
    })
  );

  router.post(
    '/me/kyc/manual-fallback',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(kycManualFallbackSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        sellerService.requestManualReviewFallback(req.auth!.userId, req.auth!.sellerId!, req.body, {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        })
      );
    })
  );

  router.post(
    '/me/documents',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(sellerDocumentSchema),
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendCreated(
        res,
        sellerPortal.attachSellerDocument(req.auth!.userId, req.auth!.sellerId!, req.body)
      );
    })
  );

  router.get(
    '/me/preferences',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(res, sellerPortal.getNotificationPreferences(req.auth!.userId));
    })
  );

  router.put(
    '/me/preferences',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(preferencesSchema),
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(res, sellerPortal.updateNotificationPreferences(req.auth!.userId, req.body));
    })
  );

  router.put(
    '/me',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(updateProfileSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        sellerService.updateSellerProfile(req.auth!.userId, req.auth!.sellerId!, req.body, {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        })
      );
    })
  );

  router.post(
    '/me/declarations',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(declarationsSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        sellerService.acceptDeclarations(req.auth!.userId, req.auth!.sellerId!, req.body, {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        })
      );
    })
  );

  router.post(
    '/me/addresses',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(addressSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, sellerService.addAddress(req.auth!.userId, req.auth!.sellerId!, req.body));
    })
  );

  router.post(
    '/me/category-change',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(categoryChangeRequestSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        sellerService.requestCategoryChange(
          req.auth!.userId,
          req.auth!.sellerId!,
          req.body.requestedCategory,
          req.body.reason
        )
      );
    })
  );

  router.post(
    '/me/kyc',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(kycSubmitSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        sellerService.submitKyc(req.auth!.userId, req.auth!.sellerId!, req.body, {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        })
      );
    })
  );

  router.post(
    '/me/bank-accounts',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(bankAccountSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, sellerService.addBankAccount(req.auth!.userId, req.auth!.sellerId!, req.body));
    })
  );

  router.get(
    '/me/bank-accounts',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      return sendOk(res, sellerService.listBankAccounts(req.auth!.sellerId!));
    })
  );

  router.get(
    '/me/loyalty',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!growthAutomation) throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation unavailable');
      return sendOk(res, growthAutomation.getSellerLoyaltySummary(req.auth!.sellerId!));
    })
  );

  router.post(
    '/me/referrals/apply',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(applyReferralSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation unavailable');
      return sendCreated(res, growthAutomation.applyReferralCode(req.auth!.sellerId!, req.body.referralCode));
    })
  );

  router.get(
    '/me/bulk-dashboard',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!growthAutomation) throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation unavailable');
      return sendOk(res, growthAutomation.getSellerBulkDashboard(req.auth!.sellerId!));
    })
  );

  router.get(
    '/me/reports/export',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!growthAutomation) throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation unavailable');
      const rep = growthAutomation.exportSellerReportCsv(req.auth!.sellerId!);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${rep.filename}"`);
      return res.status(200).send(rep.csv);
    })
  );

  // Admin seller management endpoints
  router.get(
    '/',
    authMw.authenticate,
    authMw.requirePermission('sellers:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = sellerService.listSellers(pagination, {
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        kycStatus: typeof req.query.kycStatus === 'string' ? req.query.kycStatus : undefined,
      });
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.post(
    '/:sellerPublicId/category-change/review',
    authMw.authenticate,
    authMw.requirePermission('sellers:approve_category'),
    validateBody(categoryApproveSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        sellerService.approveCategoryChange(
          req.auth!.userId,
          String(req.params.sellerPublicId),
          req.body.decision,
          req.body.remarks
        )
      );
    })
  );

  router.post(
    '/kyc/:kycPublicId/review',
    authMw.authenticate,
    authMw.requirePermission('kyc:review'),
    validateBody(kycReviewSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        sellerService.reviewKyc(
          req.auth!.userId,
          String(req.params.kycPublicId),
          req.body.decision,
          req.body.rejectionReason
        )
      );
    })
  );

  return router;
}
