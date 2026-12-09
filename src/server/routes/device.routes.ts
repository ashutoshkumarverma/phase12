import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { IMEI_FORMAT_DISCLAIMER, PHASE5_PHOTO_CATEGORIES, type DeviceService } from '../services/device.service.ts';
import { detectMagicMimeType, type StorageService } from '../services/storage.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import type { FileCategory } from '../models/types.ts';
import { ApiError, asyncHandler, parsePagination, sendCreated, sendOk, sendPaginated, validateBody } from '../utils/http.ts';

const conditionSchema = z.object({
  screenCondition: z.enum(['FLAWLESS', 'MINOR_SCRATCHES', 'CRACKED', 'DEAD_DISPLAY']).optional(),
  bodyCondition: z.enum(['FLAWLESS', 'MINOR_DENTS', 'HEAVY_WEAR', 'BENT_BROKEN']).optional(),
  displayCondition: z.enum(['ORIGINAL', 'REPLACED', 'SCRATCHED', 'BROKEN', 'NOT_WORKING']).optional(),
  touchCondition: z.enum(['WORKING', 'PARTIALLY_WORKING', 'NOT_WORKING']).optional(),
  batteryCondition: z.enum(['GOOD', 'AVERAGE', 'POOR']).optional(),
  batteryHealthPct: z.number().int().min(0).max(100).optional(),
  bodyGrade: z.enum(['EXCELLENT', 'GOOD', 'AVERAGE', 'DAMAGED']).optional(),
  backGlassCondition: z.enum(['EXCELLENT', 'GOOD', 'SCRATCHED', 'CRACKED', 'NOT_APPLICABLE']).optional(),
  componentChecks: z
    .object({
      frontCamera: z.boolean().optional(),
      rearCamera: z.boolean().optional(),
      speaker: z.boolean().optional(),
      microphone: z.boolean().optional(),
      chargingPort: z.boolean().optional(),
      network: z.boolean().optional(),
      wifi: z.boolean().optional(),
      bluetooth: z.boolean().optional(),
      buttons: z.boolean().optional(),
      fingerprint: z.boolean().optional(),
      faceId: z.boolean().nullable().optional(),
    })
    .optional(),
  waterDamage: z.boolean().optional(),
  repairHistory: z.string().max(1000).optional(),
  additionalRemarks: z.string().max(1000).optional(),
  powerOn: z.boolean(),
  icloudFrpClear: z.boolean(),
  functionalIssues: z.array(z.string()).optional(),
});

const registerDeviceSchema = z.object({
  brandPublicId: z.string().min(5),
  modelPublicId: z.string().min(5),
  variantPublicId: z.string().min(5),
  imei1: z.string().regex(/^\d{15}$/, 'IMEI 1 must be 15 digits'),
  imei2: z.string().regex(/^\d{15}$/, 'IMEI 2 must be 15 digits').optional(),
  serialNumber: z.string().max(80).optional(),
  networkCompatibility: z.string().max(40).optional(),
  purchaseDate: z.string().max(32).optional(),
  originalPurchasePricePaise: z.number().int().min(0).optional(),
  originalInvoiceFileId: z.string().min(5).optional(),
  expectedPricePaise: z.number().int().min(0).optional(),
  ocrExtractedImei1: z.string().max(20).optional(),
  ocrExtractedImei2: z.string().max(20).optional(),
  ocrExtractedSerialNumber: z.string().max(80).optional(),
  ocrExtractedModel: z.string().max(120).optional(),
  ocrConfidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).optional(),
  ocrProvider: z.string().max(80).optional(),
  ocrRawText: z.string().max(2000).optional(),
  ocrConfirmedBySeller: z.boolean().optional(),
  submissionSource: z.enum(['SINGLE_SUBMISSION', 'MULTI_DEVICE', 'BULK_UPLOAD']).optional(),
  declaredConditionGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED']),
  ownershipDeclaration: z.boolean(),
  boxAvailable: z.boolean().optional(),
  billAvailable: z.boolean().optional(),
  chargerAvailable: z.boolean().optional(),
  condition: conditionSchema,
});

const updateDeviceSchema = z.object({
  serialNumber: z.string().max(80).optional(),
  networkCompatibility: z.string().max(40).optional(),
  purchaseDate: z.string().max(32).optional(),
  originalPurchasePricePaise: z.number().int().min(0).optional(),
  originalInvoiceFileId: z.string().min(5).optional(),
  expectedPricePaise: z.number().int().min(0).optional(),
  boxAvailable: z.boolean().optional(),
  billAvailable: z.boolean().optional(),
  chargerAvailable: z.boolean().optional(),
  declaredConditionGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED']).optional(),
  condition: conditionSchema.optional(),
});

const attachImageSchema = z.object({
  imageType: z.enum(PHASE5_PHOTO_CATEGORIES),
  filePublicId: z.string().min(5),
  notes: z.string().max(500).optional(),
  ocrExtractedText: z.string().max(200).optional(),
});

const checkImeiSchema = z.object({
  imei1: z.string().min(1).max(32),
  imei2: z.string().max(32).optional(),
});

const imeiVerifySchema = z.object({
  checkType: z.enum(['BLACKLIST', 'STOLEN', 'WARRANTY', 'CARRIER_LOCK']),
});

const adminOcrConfirmSchema = z.object({
  confirmed: z.boolean(),
  imei1: z.string().max(20).optional(),
  imei2: z.string().max(20).optional(),
  serialNumber: z.string().max(80).optional(),
  deviceModel: z.string().max(120).optional(),
  notes: z.string().max(1000).optional(),
});

const manualVerifOutcomeSchema = z.object({
  outcome: z.enum([
    'PENDING_REVIEW',
    'CONFIRMED_CLEAN_WITH_EVIDENCE',
    'FLAGGED_SUSPICIOUS',
    'BLACKLIST_CONFIRMED',
    'REQUIRES_OFFICIAL_CHECK',
  ]),
  evidenceNotes: z.string().max(2000).optional(),
});

const estimateSchema = z.object({
  variantPublicId: z.string().min(5),
  declaredConditionGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED']),
  screenCondition: z.enum(['FLAWLESS', 'MINOR_SCRATCHES', 'CRACKED', 'DEAD_DISPLAY']).optional(),
  displayCondition: z.string().max(80).optional(),
  bodyCondition: z.enum(['FLAWLESS', 'MINOR_DENTS', 'HEAVY_WEAR', 'BENT_BROKEN']).optional(),
  batteryHealthPct: z.number().int().min(0).max(100).optional(),
  repairHistory: z.string().max(120).optional(),
  waterDamage: z.boolean().optional(),
  powerOn: z.boolean().optional(),
  icloudFrpClear: z.boolean().optional(),
  functionalIssues: z.array(z.string()).optional(),
});

export function createCatalogRoutes(
  deviceService: DeviceService,
  sellerPortal?: import('../services/seller-portal.service.ts').SellerPortalService
): Router {
  const router = Router();

  router.get(
    '/brands',
    asyncHandler((req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      return sendOk(res, deviceService.listBrands(q));
    })
  );

  router.get(
    '/brands/:brandPublicId/models',
    asyncHandler((req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      return sendOk(res, deviceService.listModelsByBrand(String(req.params.brandPublicId), q));
    })
  );

  router.get(
    '/models/:modelPublicId/variants',
    asyncHandler((req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      return sendOk(res, deviceService.listVariantsByModel(String(req.params.modelPublicId), q));
    })
  );

  router.get(
    '/search',
    asyncHandler((req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      return sendOk(res, deviceService.searchCatalog(q));
    })
  );

  router.get(
    '/photo-requirements',
    asyncHandler((_req, res) => {
      return sendOk(res, deviceService.getPhotoRequirements());
    })
  );

  router.post(
    '/estimate',
    validateBody(estimateSchema),
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(res, sellerPortal.estimateQuote(req.body));
    })
  );

  return router;
}

export function createDeviceRoutes(
  deviceService: DeviceService,
  authMw: ReturnType<typeof createAuthMiddleware>,
  maxUploadBytes = 10 * 1024 * 1024
): Router {
  const router = Router();
  const ocrUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  router.get(
    '/ocr-status',
    authMw.authenticate,
    asyncHandler((_req, res) => {
      return sendOk(res, {
        configured: deviceService.isOcrConfigured(),
        disclaimer: IMEI_FORMAT_DISCLAIMER,
      });
    })
  );

  router.post(
    '/imei-ocr',
    authMw.authenticate,
    authMw.requireSeller,
    ocrUpload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new ApiError(400, 'FILE_REQUIRED', 'Multipart form field "file" is required for IMEI OCR');
      }
      const detected = detectMagicMimeType(req.file.buffer);
      if (!detected || detected.mimeType === 'application/pdf') {
        throw new ApiError(400, 'UNSUPPORTED_FILE_TYPE', 'IMEI OCR requires a JPEG, PNG, or WEBP image');
      }
      const result = await deviceService.extractImeiWithOcr(
        req.auth!.userId,
        req.auth!.sellerId!,
        req.file.buffer,
        detected.mimeType
      );
      return sendOk(res, result);
    })
  );

  router.post(
    '/check-imei',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(checkImeiSchema),
    asyncHandler((req, res) => {
      return sendOk(res, deviceService.checkImeiAvailability(req.body.imei1, req.body.imei2));
    })
  );

  router.post(
    '/',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(registerDeviceSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, deviceService.registerDevice(req.auth!.userId, req.auth!.sellerId!, req.body));
    })
  );

  router.get(
    '/',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = deviceService.listSellerDevices(req.auth!.sellerId!, pagination);
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.get(
    '/:devicePublicId',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      return sendOk(
        res,
        deviceService.getSellerDeviceDetail(req.auth!.sellerId!, String(req.params.devicePublicId))
      );
    })
  );

  router.patch(
    '/:devicePublicId',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(updateDeviceSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        deviceService.updateDevice(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.devicePublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/:devicePublicId/images',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(attachImageSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        deviceService.attachDeviceImage(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.devicePublicId),
          req.body.imageType,
          req.body.filePublicId,
          { notes: req.body.notes, ocrExtractedText: req.body.ocrExtractedText }
        )
      );
    })
  );

  router.delete(
    '/:devicePublicId/images/:imagePublicId',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      return sendOk(
        res,
        deviceService.removeDeviceImage(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.devicePublicId),
          String(req.params.imagePublicId)
        )
      );
    })
  );

  router.post(
    '/:devicePublicId/verify-imei',
    authMw.authenticate,
    authMw.requirePermission('devices:verify_imei'),
    validateBody(imeiVerifySchema),
    asyncHandler(async (req, res) => {
      const result = await deviceService.verifyImeiExternal(
        req.auth!.userId,
        String(req.params.devicePublicId),
        req.body.checkType
      );
      return sendCreated(res, result);
    })
  );

  router.post(
    '/:devicePublicId/admin-ocr',
    authMw.authenticate,
    authMw.requireAdmin,
    ocrUpload.single('file'),
    asyncHandler(async (req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('devices:read') ||
        req.auth!.permissions.includes('devices:verify_imei');
      if (!hasAccess) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing devices:read or devices:verify_imei permission');
      }
      let buffer: Buffer | undefined;
      let mimeType: string | undefined;
      if (req.file) {
        const detected = detectMagicMimeType(req.file.buffer);
        if (!detected || detected.mimeType === 'application/pdf') {
          throw new ApiError(400, 'UNSUPPORTED_FILE_TYPE', 'IMEI OCR requires a JPEG, PNG, or WEBP image');
        }
        buffer = req.file.buffer;
        mimeType = detected.mimeType;
      }
      const result = await deviceService.extractDeviceOcrForAdmin(
        req.auth!.userId,
        String(req.params.devicePublicId),
        {
          imagePublicId: typeof req.body?.imagePublicId === 'string' ? req.body.imagePublicId : undefined,
          buffer,
          mimeType,
        }
      );
      return sendOk(res, result);
    })
  );

  router.post(
    '/:devicePublicId/admin-ocr/confirm',
    authMw.authenticate,
    authMw.requireAdmin,
    validateBody(adminOcrConfirmSchema),
    asyncHandler((req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('devices:verify_imei') ||
        req.auth!.permissions.includes('orders:manage');
      if (!hasAccess) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing devices:verify_imei or orders:manage permission');
      }
      return sendOk(
        res,
        deviceService.confirmDeviceOcrAdmin(req.auth!.userId, String(req.params.devicePublicId), req.body)
      );
    })
  );

  router.post(
    '/:devicePublicId/verifications/:verifPublicId/manual-outcome',
    authMw.authenticate,
    authMw.requirePermission('devices:verify_imei'),
    validateBody(manualVerifOutcomeSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        deviceService.recordManualVerificationOutcome(
          req.auth!.userId,
          String(req.params.devicePublicId),
          String(req.params.verifPublicId),
          req.body
        )
      );
    })
  );

  return router;
}

export function createFileRoutes(
  storageService: StorageService,
  authMw: ReturnType<typeof createAuthMiddleware>,
  maxUploadBytes: number
): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  const allowedCategories = new Set<FileCategory>([
    'KYC',
    'IMEI_PHOTO',
    'DEVICE_PHOTO',
    'RECEIVING_PHOTO',
    'INVOICE',
    'AGREEMENT',
    'GENERATED_PDF',
    'PAYMENT_EVIDENCE',
    'SUPPORT_ATTACHMENT',
  ]);

  router.post(
    '/upload',
    authMw.authenticate,
    upload.single('file'),
    asyncHandler((req, res) => {
      if (!req.file) {
        throw new ApiError(400, 'FILE_REQUIRED', 'Multipart form field "file" is required');
      }
      const category = String(req.body?.category || 'DEVICE_PHOTO') as FileCategory;
      if (!allowedCategories.has(category)) {
        throw new ApiError(400, 'INVALID_FILE_CATEGORY', 'Unsupported file category');
      }

      const saved = storageService.savePrivateFile({
        ownerUserId: req.auth!.userId,
        createdByUserId: req.auth!.userId,
        category,
        originalFilename: req.file.originalname,
        buffer: req.file.buffer,
      });

      const signed = storageService.createSignedDownloadUrl(saved.publicId, 300);
      return sendCreated(res, { ...saved, signedDownload: signed });
    })
  );

  router.post(
    '/:filePublicId/signed-url',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const file = storageService.getFileMetadataByPublicId(String(req.params.filePublicId));
      if (!file) {
        throw new ApiError(404, 'FILE_NOT_FOUND', 'File not found');
      }
      const canReadAny = req.auth!.userType === 'ADMIN' && (req.auth!.isSuperAdmin || req.auth!.permissions.includes('files:read_any'));
      if (file.owner_user_id !== req.auth!.userId && !canReadAny) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to access this private file');
      }
      const ttl = Number(req.body?.ttlSeconds || 300);
      return sendOk(res, storageService.createSignedDownloadUrl(file.public_id, ttl));
    })
  );

  router.get(
    '/:filePublicId/download',
    asyncHandler((req, res) => {
      const filePublicId = String(req.params.filePublicId);
      const expires = String(req.query.expires || '');
      const sig = String(req.query.sig || '');
      if (!expires || !sig || !storageService.verifySignedDownload(filePublicId, expires, sig)) {
        throw new ApiError(403, 'INVALID_OR_EXPIRED_SIGNATURE', 'Signed download link is invalid or expired');
      }

      const file = storageService.getFileMetadataByPublicId(filePublicId);
      if (!file) {
        throw new ApiError(404, 'FILE_NOT_FOUND', 'File not found');
      }

      const buffer = storageService.readPrivateFileBuffer(file.relative_storage_path);
      res.setHeader('Content-Type', file.detected_mime_type);
      res.setHeader('Content-Disposition', `private; filename="${file.original_filename.replace(/"/g, '')}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buffer);
    })
  );

  return router;
}
