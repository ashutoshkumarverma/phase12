import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { BulkUploadService } from '../services/bulk-upload.service.ts';
import type { GrowthAutomationService } from '../services/growth-automation.service.ts';
import type { LogisticsService } from '../services/logistics.service.ts';
import type { OrderService } from '../services/order.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import { ApiError, asyncHandler, parsePagination, sendCreated, sendOk, sendPaginated, validateBody } from '../utils/http.ts';

const createOrderSchema = z.object({
  devicePublicIds: z.array(z.string().min(5)).min(1).max(250),
  fulfillmentMode: z.enum(['CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELF_SHIP']),
  submissionType: z.enum(['SINGLE', 'MULTI_DEVICE', 'BULK']).optional(),
  strictPhotoCheck: z.boolean().optional(),
  pickupAddressPublicId: z.string().min(5).optional(),
  assignedCheckpointPublicId: z.string().min(5).optional(),
  sellerNotes: z.string().max(1000).optional(),
});

const bulkCommitSchema = z.object({
  batchPublicId: z.string().min(5),
  fulfillmentMode: z.enum(['CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELF_SHIP']),
  pickupAddressPublicId: z.string().min(5).optional(),
  assignedCheckpointPublicId: z.string().min(5).optional(),
  sellerNotes: z.string().max(1000).optional(),
  ownershipDeclaration: z.boolean(),
  importValidOnly: z.boolean().optional(),
});

const createOfferSchema = z.object({
  offerStage: z.enum(['INITIAL', 'POST_INSPECTION', 'REVISED']),
  offeredAmountPaise: z.number().int().min(0),
  remarks: z.string().max(500).optional(),
  reason: z.string().max(500).optional(),
  validHours: z.number().int().min(1).max(720).optional(),
  expectedVersion: z.number().int().positive().optional(),
  pricingBreakdown: z.record(z.string(), z.unknown()).optional(),
});

const offerDecisionSchema = z.object({
  decisions: z
    .array(
      z.object({
        offerPublicId: z.string().min(5),
        decision: z.enum(['ACCEPTED', 'REJECTED', 'CLARIFICATION_REQUESTED']),
        message: z.string().max(1000).optional(),
      })
    )
    .min(1),
});

const clarifyOfferSchema = z.object({
  message: z.string().min(4).max(1000),
});

const respondClarificationSchema = z.object({
  responseText: z.string().min(2).max(2000),
  revisedOfferAmountPaise: z.number().int().min(0).optional(),
  validHours: z.number().int().min(1).max(720).optional(),
});

const cancelOrderSchema = z.object({
  reason: z.string().min(4).max(1000),
  expectedVersion: z.number().int().positive().optional(),
});

const disputeSchema = z.object({
  itemPublicId: z.string().min(5).optional(),
  disputeType: z.enum(['PRICING_MISMATCH', 'INSPECTION_DISPUTE', 'REJECTION_DISPUTE', 'RETURN_ISSUE', 'PAYMENT_DISPUTE', 'OTHER']),
  reason: z.string().min(5).max(2000),
});

const selectCheckpointSchema = z.object({
  checkpointPublicId: z.string().min(5),
  pincode: z.string().regex(/^\d{6}$/).optional(),
  notes: z.string().max(500).optional(),
});

const repeatOrderSchema = z.object({
  devicePublicIds: z.array(z.string().min(5)).min(1).max(250),
  fulfillmentMode: z.enum(['CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELF_SHIP']).optional(),
  pickupAddressPublicId: z.string().min(5).optional(),
  assignedCheckpointPublicId: z.string().min(5).optional(),
  branchPublicId: z.string().min(5).optional(),
  sellerNotes: z.string().max(1000).optional(),
});

const bulkOfferIssueSchema = z.object({
  offerStage: z.enum(['INITIAL', 'POST_INSPECTION', 'REVISED']),
  validHours: z.number().int().min(1).max(720).optional(),
  remarks: z.string().max(500).optional(),
  items: z
    .array(
      z.object({
        itemPublicId: z.string().min(5),
        offeredAmountPaise: z.number().int().min(0),
        remarks: z.string().max(500).optional(),
      })
    )
    .min(1),
});

export function createOrderRoutes(
  orderService: OrderService,
  authMw: ReturnType<typeof createAuthMiddleware>,
  bulkUploadService?: BulkUploadService,
  maxUploadBytes = 10 * 1024 * 1024,
  logisticsService?: LogisticsService,
  growthAutomation?: GrowthAutomationService
): Router {
  const router = Router();
  const spreadsheetUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  // Bulk Excel/CSV endpoints must be registered BEFORE GET /:orderPublicId
  router.get(
    '/bulk/template',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler(async (req, res) => {
      if (!bulkUploadService) {
        throw new ApiError(500, 'BULK_SERVICE_UNAVAILABLE', 'Bulk upload service is not initialized');
      }
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      if (format === 'csv') {
        const csv = bulkUploadService.generateTemplateCsv();
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="bulk-devices-template.csv"');
        return res.status(200).send(csv);
      }
      const xlsx = await bulkUploadService.generateTemplateXlsx();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="bulk-devices-template.xlsx"');
      return res.status(200).send(xlsx);
    })
  );

  router.post(
    '/bulk/preview',
    authMw.authenticate,
    authMw.requireSeller,
    spreadsheetUpload.single('file'),
    asyncHandler(async (req, res) => {
      if (!bulkUploadService) {
        throw new ApiError(500, 'BULK_SERVICE_UNAVAILABLE', 'Bulk upload service is not initialized');
      }
      if (!req.file) {
        throw new ApiError(400, 'FILE_REQUIRED', 'Multipart form field "file" (.xlsx or .csv) is required');
      }
      const name = req.file.originalname.toLowerCase();
      const isZip = req.file.buffer.length >= 2 && req.file.buffer[0] === 0x50 && req.file.buffer[1] === 0x4b;
      if (!name.endsWith('.xlsx') && !name.endsWith('.csv') && !isZip) {
        throw new ApiError(400, 'UNSUPPORTED_SPREADSHEET', 'Upload must be an .xlsx or .csv spreadsheet');
      }
      const preview = await bulkUploadService.previewSpreadsheet(
        req.auth!.userId,
        req.auth!.sellerId!,
        req.file.originalname,
        req.file.buffer
      );
      return sendCreated(res, preview);
    })
  );

  router.get(
    '/bulk/:batchPublicId/error-report',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler(async (req, res) => {
      if (!bulkUploadService) {
        throw new ApiError(500, 'BULK_SERVICE_UNAVAILABLE', 'Bulk upload service is not initialized');
      }
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const report = await bulkUploadService.generateErrorReport(
        req.auth!.sellerId!,
        String(req.params.batchPublicId),
        format
      );
      res.setHeader('Content-Type', report.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
      return res.status(200).send(report.data);
    })
  );

  router.post(
    '/bulk/commit',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(bulkCommitSchema),
    asyncHandler((req, res) => {
      if (!bulkUploadService) {
        throw new ApiError(500, 'BULK_SERVICE_UNAVAILABLE', 'Bulk upload service is not initialized');
      }
      return sendCreated(
        res,
        bulkUploadService.commitBulkBatch(
          req.auth!.userId,
          req.auth!.sellerId!,
          req.auth!.sellerCategory!,
          req.body
        )
      );
    })
  );

  router.post(
    '/',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(createOrderSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        orderService.createSellOrder(
          req.auth!.userId,
          req.auth!.sellerId!,
          req.auth!.sellerCategory!,
          req.body
        )
      );
    })
  );

  router.get(
    '/',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const isSeller = req.auth!.userType === 'SELLER';
      if (!isSeller && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('orders:read')) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing required permission: orders:read' },
        });
      }
      const { items, total } = orderService.listOrders(
        pagination,
        isSeller ? req.auth!.sellerId : undefined,
        typeof req.query.status === 'string' ? req.query.status : undefined
      );
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.post(
    '/clarifications/:clarificationPublicId/respond',
    authMw.authenticate,
    authMw.requirePermission('offers:create'),
    validateBody(respondClarificationSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        orderService.respondToOfferClarification(
          req.auth!.userId,
          String(req.params.clarificationPublicId),
          req.body
        )
      );
    })
  );

  router.get(
    '/:orderPublicId',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const isSeller = req.auth!.userType === 'SELLER';
      if (!isSeller && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('orders:read')) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing required permission: orders:read' },
        });
      }
      return sendOk(
        res,
        orderService.getOrderDetails(
          String(req.params.orderPublicId),
          isSeller ? req.auth!.sellerId : undefined
        )
      );
    })
  );

  router.get(
    '/:orderPublicId/items/:itemPublicId/final-offer-calculation',
    authMw.authenticate,
    asyncHandler((req, res) => {
      if (
        !req.auth!.isSuperAdmin &&
        !req.auth!.permissions.includes('offers:create') &&
        !req.auth!.permissions.includes('pricing:read') &&
        !req.auth!.permissions.includes('orders:read')
      ) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing required permission: offers:create or pricing:read' },
        });
      }
      const overrides: Parameters<OrderService['calculateFinalOfferRecommendation']>[1] = {};
      if (typeof req.query.physicalGrade === 'string' && req.query.physicalGrade) {
        overrides.physicalGrade = req.query.physicalGrade as 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED';
      }
      if (typeof req.query.batteryHealthPct === 'string' && req.query.batteryHealthPct !== '') {
        overrides.batteryHealthPct = Number(req.query.batteryHealthPct);
      }
      if (typeof req.query.displayStatus === 'string' && req.query.displayStatus) {
        overrides.displayStatus = req.query.displayStatus;
      }
      if (typeof req.query.cameraStatus === 'string' && req.query.cameraStatus) {
        overrides.cameraStatus = req.query.cameraStatus;
      }
      if (typeof req.query.networkStatus === 'string' && req.query.networkStatus) {
        overrides.networkStatus = req.query.networkStatus;
      }
      if (typeof req.query.customDeductionPaise === 'string' && req.query.customDeductionPaise !== '') {
        overrides.customDeductionPaise = Number(req.query.customDeductionPaise);
      }
      return sendOk(res, orderService.calculateFinalOfferRecommendation(String(req.params.itemPublicId), overrides));
    })
  );

  router.post(
    '/:orderPublicId/items/:itemPublicId/offers',
    authMw.authenticate,
    authMw.requirePermission('offers:create'),
    validateBody(createOfferSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        orderService.createItemPriceOffer(
          req.auth!.userId,
          String(req.params.orderPublicId),
          String(req.params.itemPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/offers/respond',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(offerDecisionSchema),
    asyncHandler(async (req, res) => {
      return sendOk(
        res,
        await orderService.respondToOffers(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.orderPublicId),
          req.body.decisions,
          { ipAddress: req.ip, userAgent: req.get('user-agent') }
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/offers/:offerPublicId/clarify',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(clarifyOfferSchema),
    asyncHandler(async (req, res) => {
      return sendOk(
        res,
        await orderService.respondToOffers(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.orderPublicId),
          [
            {
              offerPublicId: String(req.params.offerPublicId),
              decision: 'CLARIFICATION_REQUESTED',
              message: req.body.message,
            },
          ],
          { ipAddress: req.ip, userAgent: req.get('user-agent') }
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/cancel',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(cancelOrderSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        orderService.cancelOrder(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.orderPublicId),
          req.body.reason,
          req.body.expectedVersion
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/select-checkpoint',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(selectCheckpointSchema),
    asyncHandler((req, res) => {
      if (!logisticsService) {
        throw new ApiError(500, 'LOGISTICS_SERVICE_UNAVAILABLE', 'Logistics service is not initialized');
      }
      return sendOk(
        res,
        logisticsService.confirmOrderCheckpoint(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.orderPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/repeat',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(repeatOrderSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendCreated(
        res,
        growthAutomation.createRepeatOrder(
          req.auth!.userId,
          req.auth!.sellerId!,
          req.auth!.sellerCategory!,
          String(req.params.orderPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/:orderPublicId/offers/bulk',
    authMw.authenticate,
    authMw.requirePermission('offers:create'),
    validateBody(bulkOfferIssueSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendCreated(
        res,
        growthAutomation.issueBulkOrderOffers(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  router.post(
    '/:orderPublicId/disputes',
    authMw.authenticate,
    authMw.requireSeller,
    validateBody(disputeSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        orderService.raiseOrderDispute(
          req.auth!.userId,
          req.auth!.sellerId!,
          String(req.params.orderPublicId),
          req.body
        )
      );
    })
  );

  return router;
}
