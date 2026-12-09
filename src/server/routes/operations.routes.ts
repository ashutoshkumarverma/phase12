import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { LogisticsService } from '../services/logistics.service.ts';
import type { InspectionService } from '../services/inspection.service.ts';
import type { ProcurementService } from '../services/procurement.service.ts';
import { SUPPORT_TICKET_CATEGORIES, type CommunicationService } from '../services/communication.service.ts';
import type { AdminService } from '../services/admin.service.ts';
import type { SettingsService } from '../services/settings.service.ts';
import type { DocumentAutomationService } from '../services/document-automation.service.ts';
import type { StorageService } from '../services/storage.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import { ApiError, asyncHandler, parsePagination, sendCreated, sendOk, sendPaginated, validateBody } from '../utils/http.ts';

const createShipmentSchema = z.object({
  orderPublicId: z.string().min(5),
  itemPublicIds: z.array(z.string().min(5)).min(1),
  shipmentMode: z.enum(['CHECKPOINT_DROP', 'COURIER_PICKUP', 'SELLER_SELF_SHIP']),
  checkpointPublicId: z.string().min(5).optional(),
  courierPartnerPublicId: z.string().min(5).optional(),
  selfDispatchCourierName: z.string().max(120).optional(),
  awbNumber: z.string().max(80).optional(),
  packageCount: z.number().int().min(1).max(500).optional(),
  originPincode: z.string().regex(/^\d{6}$/).optional(),
  expectedDeliveryAt: z.string().max(64).optional(),
  awaitingDispatch: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
});

const receivingSchema = z.object({
  checkpointPublicId: z.string().min(5),
  packageCondition: z.enum(['INTACT', 'MINOR_DAMAGE', 'TAMPERED', 'OPENED', 'WET_DAMAGED']).optional(),
  packageSealIntact: z.boolean().optional(),
  expectedPackageCount: z.number().int().min(1).max(500).optional(),
  receivedPackageCount: z.number().int().min(0).max(500).optional(),
  receivedPhoneCount: z.number().int().min(0).max(5000).optional(),
  photoFileIds: z.array(z.string().min(4)).optional(),
  confirmHandover: z.boolean().optional(),
  handoverNotes: z.string().max(1000).optional(),
  summaryNotes: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        itemPublicId: z.string().min(5),
        packageSealIntact: z.boolean(),
        physicalMatch: z.boolean(),
        recordedImei1: z.string().max(24).optional(),
        recordedImei2: z.string().max(24).optional(),
        receivedStatus: z.enum(['RECEIVED', 'SHORTAGE_MISSING', 'IMEI_MISMATCH', 'DAMAGED_IN_TRANSIT']).optional(),
        mismatchType: z.string().max(80).optional(),
        photoFileIds: z.array(z.string().min(4)).optional(),
        notes: z.string().max(500).optional(),
      })
    )
    .min(1),
});

const inspectionSchema = z.object({
  itemPublicId: z.string().min(5),
  checkpointPublicId: z.string().min(5).optional(),
  inspectionStage: z.enum(['INITIAL', 'CHECKPOINT_PHYSICAL', 'FINAL_QC']),
  physicalGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED', 'FAILED']),
  functionalChecklist: z.record(z.string(), z.union([z.boolean(), z.string()])),
  componentResults: z.record(z.string(), z.string()).optional(),
  verifiedImei1: z.string().max(20).optional(),
  verifiedImei2: z.string().max(20).optional(),
  imeiMatched: z.boolean(),
  lockCheckPassed: z.boolean(),
  recommendedPricePaise: z.number().int().min(0),
  status: z.enum(['PASSED', 'FAILED', 'REVISED_OFFER_NEEDED']),
  notes: z.string().max(1000).optional(),
  inspectionPhotoFileIds: z.array(z.string()).optional(),
});

const purchaseApproveSchema = z.object({
  orderPublicId: z.string().min(5),
  itemPublicIds: z.array(z.string().min(5)).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const completeOrderSchema = z.object({
  targetStatus: z.enum(['CLOSED', 'PURCHASE_COMPLETED']).optional(),
  notes: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const paymentSchema = z.object({
  purchasePublicId: z.string().min(5),
  bankAccountPublicId: z.string().min(5).optional(),
  paymentMode: z.enum(['IMPS', 'NEFT', 'RTGS', 'UPI', 'CASH_AT_CHECKPOINT']),
  amountPaise: z.number().int().positive(),
  utrNumber: z.string().max(64).optional(),
  providerName: z.string().max(80).optional(),
  markCompleted: z.boolean().default(true),
});

const generateDocSchema = z.object({
  templatePublicId: z.string().min(5).optional(),
  templateCode: z.string().min(3).optional(),
  documentType: z.string().min(3).optional(),
  sellerPublicId: z.string().min(5).optional(),
  orderPublicId: z.string().min(5).optional(),
  purchasePublicId: z.string().min(5).optional(),
  paymentPublicId: z.string().min(5).optional(),
  shipmentPublicId: z.string().min(5).optional(),
  receivingReportPublicId: z.string().min(5).optional(),
  fields: z.record(z.string(), z.string()).default({}),
});

const signDocSchema = z.object({
  signatureMethod: z.enum([
    'OTP_E_SIGN',
    'DRAWN_SIGNATURE',
    'AADHAAR_ESIGN_REF',
    'ADMIN_DIGITAL_SIGN',
    'ELECTRONIC_CONSENT',
  ]),
  signatureReference: z.string().min(4).max(160),
  consentText: z.string().min(10).max(1000),
  consentVersion: z.string().max(40).optional(),
  signatureProvider: z.string().max(80).optional(),
});

const supportTicketSchema = z.object({
  subject: z.string().min(4).max(160),
  category: z.enum([...SUPPORT_TICKET_CATEGORIES] as [string, ...string[]]),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  orderPublicId: z.string().min(5).optional(),
  message: z.string().min(5).max(2000),
  attachmentFileIds: z.array(z.string().min(4)).max(10).optional(),
});

const createAdminSchema = z.object({
  mobileNumber: z.string().regex(/^(\+91)?[6-9]\d{9}$/),
  email: z.string().email(),
  password: z.string().min(10).max(128),
  employeeCode: z.string().min(3).max(40),
  department: z.string().min(2).max(80),
  designation: z.string().min(2).max(80),
  roleCodes: z.array(z.string().min(2)).min(1),
});

const settingSchema = z.object({
  value: z.unknown(),
  description: z.string().max(300).optional(),
  isPublic: z.boolean().optional(),
});

const sellerSupportReplySchema = z.object({
  messageBody: z.string().min(2).max(2000),
  attachmentFileIds: z.array(z.string().min(4)).max(10).optional(),
});

const pushTokenSchema = z.object({
  fcmToken: z.string().min(10).max(4096),
  platform: z.enum(['ANDROID', 'IOS', 'WEB']),
  deviceId: z.string().max(120).optional(),
  deviceName: z.string().max(120).optional(),
  appVersion: z.string().max(40).optional(),
});

const markAllReadSchema = z.object({
  category: z.string().max(60).optional(),
});

const notificationPrefsSchema = z.object({
  smsEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  whatsappEnabled: z.boolean().default(false),
});

export function createOperationsRoutes(deps: {
  logistics: LogisticsService;
  inspection: InspectionService;
  procurement: ProcurementService;
  communication: CommunicationService;
  admin: AdminService;
  settings: SettingsService;
  sellerPortal?: import('../services/seller-portal.service.ts').SellerPortalService;
  docAutomation?: DocumentAutomationService;
  storage?: StorageService;
  maxUploadBytes?: number;
  authMw: ReturnType<typeof createAuthMiddleware>;
}) {
  const {
    logistics,
    inspection,
    procurement,
    communication,
    admin,
    settings,
    sellerPortal,
    docAutomation,
    storage,
    maxUploadBytes = 10 * 1024 * 1024,
    authMw,
  } = deps;
  const attachmentUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  // Checkpoints & Logistics
  const checkpointsRouter = Router();
  checkpointsRouter.get(
    '/',
    asyncHandler((req, res) => {
      const pincode = typeof req.query.pincode === 'string' ? req.query.pincode : undefined;
      return sendOk(res, logistics.listCheckpoints(pincode));
    })
  );
  checkpointsRouter.get(
    '/assign',
    asyncHandler(async (req, res) => {
      const pincode = typeof req.query.pincode === 'string' ? req.query.pincode : '';
      const modeRaw = typeof req.query.fulfillmentMode === 'string' ? req.query.fulfillmentMode : undefined;
      const fulfillmentMode =
        modeRaw === 'CHECKPOINT_DROP' || modeRaw === 'COURIER_PICKUP' || modeRaw === 'SELF_SHIP'
          ? modeRaw
          : undefined;
      const deviceCount =
        typeof req.query.deviceCount === 'string' && req.query.deviceCount !== ''
          ? Number(req.query.deviceCount)
          : undefined;
      const deviceType = typeof req.query.deviceType === 'string' ? req.query.deviceType : undefined;
      const result = await logistics.assignCheckpointsByPincode({
        pincode,
        fulfillmentMode,
        deviceCount,
        deviceType,
      });
      return sendOk(res, result);
    })
  );
  checkpointsRouter.get(
    '/couriers',
    asyncHandler((req, res) => {
      const pincode = typeof req.query.pincode === 'string' ? req.query.pincode : undefined;
      return sendOk(res, logistics.listCouriers(pincode));
    })
  );

  const shipmentsRouter = Router();
  shipmentsRouter.get(
    '/me',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      const pagination = parsePagination(req.query);
      const { items, total } = sellerPortal.listSellerShipments(req.auth!.sellerId!, pagination);
      return sendPaginated(res, items, total, pagination);
    })
  );

  shipmentsRouter.post(
    '/',
    authMw.authenticate,
    validateBody(createShipmentSchema),
    asyncHandler(async (req, res) => {
      const isSeller = req.auth!.userType === 'SELLER';
      if (!isSeller && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('shipments:manage')) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing shipments:manage permission' },
        });
      }
      const created = await logistics.createShipment(
        req.auth!.userId,
        isSeller ? 'SELLER' : 'ADMIN',
        isSeller ? req.auth!.sellerId : undefined,
        req.body
      );
      return sendCreated(res, created);
    })
  );

  shipmentsRouter.get(
    '/:shipmentPublicId/timeline',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const isSeller = req.auth!.userType === 'SELLER';
      if (
        !isSeller &&
        !req.auth!.isSuperAdmin &&
        !req.auth!.permissions.includes('shipments:read') &&
        !req.auth!.permissions.includes('orders:read')
      ) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing shipments:read or orders:read permission' },
        });
      }
      return sendOk(
        res,
        logistics.getShipmentTimeline(
          String(req.params.shipmentPublicId),
          isSeller ? req.auth!.sellerId : undefined
        )
      );
    })
  );

  shipmentsRouter.post(
    '/:shipmentPublicId/sync-tracking',
    authMw.authenticate,
    asyncHandler(async (req, res) => {
      const isSeller = req.auth!.userType === 'SELLER';
      if (
        !isSeller &&
        !req.auth!.isSuperAdmin &&
        !req.auth!.permissions.includes('shipments:manage') &&
        !req.auth!.permissions.includes('shipments:read')
      ) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing shipments:read or shipments:manage permission' },
        });
      }
      const synced = await logistics.syncShipmentTracking(
        req.auth!.userId,
        isSeller ? 'SELLER' : 'ADMIN',
        String(req.params.shipmentPublicId),
        isSeller ? req.auth!.sellerId : undefined
      );
      return sendOk(res, synced);
    })
  );

  shipmentsRouter.post(
    '/:shipmentPublicId/receive',
    authMw.authenticate,
    authMw.requirePermission('shipments:manage'),
    validateBody(receivingSchema),
    asyncHandler(async (req, res) => {
      return sendCreated(
        res,
        await logistics.recordDeviceReceiving(req.auth!.userId, String(req.params.shipmentPublicId), req.body)
      );
    })
  );

  // Inspections
  const inspectionsRouter = Router();
  inspectionsRouter.post(
    '/',
    authMw.authenticate,
    authMw.requirePermission('inspections:write'),
    validateBody(inspectionSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, inspection.recordInspection(req.auth!.userId, req.body));
    })
  );

  // Purchases
  const purchasesRouter = Router();
  purchasesRouter.post(
    '/approve',
    authMw.authenticate,
    authMw.requirePermission('purchases:approve'),
    validateBody(purchaseApproveSchema),
    asyncHandler(async (req, res) => {
      return sendCreated(
        res,
        await procurement.approvePurchaseOrder(
          req.auth!.userId,
          req.body.orderPublicId,
          req.body.itemPublicIds,
          req.body.expectedVersion
        )
      );
    })
  );

  purchasesRouter.post(
    '/orders/:orderPublicId/complete',
    authMw.authenticate,
    authMw.requirePermission('purchases:approve'),
    validateBody(completeOrderSchema),
    asyncHandler(async (req, res) => {
      return sendOk(
        res,
        await procurement.completeOrder(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  // Payments
  const paymentsRouter = Router();
  paymentsRouter.get(
    '/me',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      const pagination = parsePagination(req.query);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const { items, total, summary } = sellerPortal.listSellerPayments(req.auth!.sellerId!, pagination, status);
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        summary,
      });
    })
  );

  paymentsRouter.post(
    '/',
    authMw.authenticate,
    authMw.requirePermission('payments:manage'),
    validateBody(paymentSchema),
    asyncHandler(async (req, res) => {
      return sendCreated(res, await procurement.recordPayment(req.auth!.userId, req.body));
    })
  );

  // Documents
  const documentsRouter = Router();
  documentsRouter.get(
    '/verify/:token',
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(res, docAutomation.verifyDocumentByToken(String(req.params.token)));
    })
  );

  documentsRouter.get(
    '/me',
    authMw.authenticate,
    authMw.requireSeller,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(
        res,
        sellerPortal.listSellerDocuments(req.auth!.sellerId!, {
          orderPublicId: typeof req.query.orderPublicId === 'string' ? req.query.orderPublicId : undefined,
          documentType: typeof req.query.documentType === 'string' ? req.query.documentType : undefined,
        })
      );
    })
  );

  documentsRouter.get(
    '/:documentPublicId/content',
    authMw.authenticate,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      return sendOk(
        res,
        sellerPortal.getDocumentRenderData(String(req.params.documentPublicId), req.auth!)
      );
    })
  );

  documentsRouter.get(
    '/:documentPublicId/pdf',
    authMw.authenticate,
    asyncHandler(async (req, res) => {
      if (!sellerPortal) throw new Error('SellerPortalService not initialized');
      const { filename, buffer } = await sellerPortal.buildDocumentPdfBuffer(
        String(req.params.documentPublicId),
        req.auth!
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buffer);
    })
  );

  documentsRouter.post(
    '/:documentPublicId/signed-url',
    authMw.authenticate,
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const ttl = Number((req.body as { ttlSeconds?: number } | undefined)?.ttlSeconds ?? 300);
      return sendOk(
        res,
        docAutomation.createSignedDocumentUrl(String(req.params.documentPublicId), req.auth!, ttl)
      );
    })
  );

  documentsRouter.get(
    '/:documentPublicId/download',
    asyncHandler(async (req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const expires = typeof req.query.expires === 'string' ? req.query.expires : '';
      const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
      if (!expires || !sig) {
        throw new ApiError(403, 'MISSING_SIGNED_PARAMS', 'Signed download token is missing');
      }
      const { filename, buffer } = await docAutomation.downloadBySignedUrl(
        String(req.params.documentPublicId),
        expires,
        sig
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buffer);
    })
  );

  documentsRouter.post(
    '/generate',
    authMw.authenticate,
    authMw.requirePermission('documents:generate'),
    validateBody(generateDocSchema),
    asyncHandler(async (req, res) => {
      return sendCreated(res, await procurement.generateDocument(req.auth!.userId, req.body));
    })
  );
  documentsRouter.post(
    '/:documentPublicId/sign',
    authMw.authenticate,
    validateBody(signDocSchema),
    asyncHandler(async (req, res) => {
      const isSeller = req.auth!.userType === 'SELLER';
      return sendOk(
        res,
        await procurement.signDocument(
          req.auth!.userId,
          isSeller ? 'SELLER' : 'ADMIN',
          String(req.params.documentPublicId),
          req.body,
          {
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
            sellerIdFilter: isSeller ? req.auth!.sellerId : undefined,
          }
        )
      );
    })
  );

  // Notifications
  const notificationsRouter = Router();
  notificationsRouter.get(
    '/',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total, unreadCount } = communication.listNotifications(req.auth!.userId, pagination, {
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        unreadOnly: req.query.unreadOnly === 'true',
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
      });
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        unreadCount,
      });
    })
  );
  notificationsRouter.post(
    '/read-all',
    authMw.authenticate,
    validateBody(markAllReadSchema),
    asyncHandler((req, res) => {
      return sendOk(res, communication.markAllNotificationsRead(req.auth!.userId, req.body?.category));
    })
  );
  notificationsRouter.post(
    '/:notificationPublicId/read',
    authMw.authenticate,
    asyncHandler((req, res) => {
      return sendOk(
        res,
        communication.markNotificationRead(req.auth!.userId, String(req.params.notificationPublicId))
      );
    })
  );
  notificationsRouter.post(
    '/push-tokens',
    authMw.authenticate,
    validateBody(pushTokenSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, communication.registerPushToken(req.auth!.userId, req.body));
    })
  );
  notificationsRouter.get(
    '/push-tokens',
    authMw.authenticate,
    asyncHandler((req, res) => {
      return sendOk(res, communication.listUserPushTokens(req.auth!.userId));
    })
  );
  notificationsRouter.delete(
    '/push-tokens/:tokenOrPublicId',
    authMw.authenticate,
    asyncHandler((req, res) => {
      return sendOk(
        res,
        communication.unregisterPushToken(req.auth!.userId, String(req.params.tokenOrPublicId))
      );
    })
  );
  notificationsRouter.get(
    '/preferences',
    authMw.authenticate,
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new ApiError(500, 'PORTAL_UNAVAILABLE', 'Notification preferences unavailable');
      return sendOk(res, sellerPortal.getNotificationPreferences(req.auth!.userId));
    })
  );
  notificationsRouter.put(
    '/preferences',
    authMw.authenticate,
    validateBody(notificationPrefsSchema),
    asyncHandler((req, res) => {
      if (!sellerPortal) throw new ApiError(500, 'PORTAL_UNAVAILABLE', 'Notification preferences unavailable');
      return sendOk(res, sellerPortal.updateNotificationPreferences(req.auth!.userId, req.body));
    })
  );

  // Support
  const supportCategoryLabels: Record<string, string> = {
    REGISTRATION: 'Registration',
    KYC: 'KYC Verification',
    SELL_ORDERS: 'Sell Orders',
    ORDER: 'Sell Orders (Legacy)',
    PRICING: 'Pricing & Offers',
    COURIER: 'Courier & Shipping',
    LOGISTICS: 'Logistics (Legacy)',
    INSPECTION: 'Device Inspection',
    PAYMENT: 'Payments & Settlement',
    DOCUMENTS: 'Legal Documents & PDFs',
    ACCOUNT: 'Account',
    OTHER: 'Other',
  };

  const supportRouter = Router();
  supportRouter.get(
    '/categories',
    asyncHandler((_req, res) => {
      return sendOk(
        res,
        SUPPORT_TICKET_CATEGORIES.map((code) => ({
          code,
          label: supportCategoryLabels[code] || code,
        }))
      );
    })
  );
  supportRouter.post(
    '/tickets',
    authMw.authenticate,
    validateBody(supportTicketSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        communication.createSupportTicket(req.auth!.userId, req.auth!.sellerId, req.body)
      );
    })
  );
  supportRouter.get(
    '/tickets',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const isSeller = req.auth!.userType === 'SELLER';
      if (!isSeller && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('support:read')) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing support:read permission' },
        });
      }
      const { items, total } = communication.listSupportTickets(
        isSeller ? req.auth!.userId : undefined,
        pagination,
        {
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
          orderPublicId: typeof req.query.orderPublicId === 'string' ? req.query.orderPublicId : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        }
      );
      return sendPaginated(res, items, total, pagination);
    })
  );
  supportRouter.get(
    '/tickets/:ticketPublicId',
    authMw.authenticate,
    asyncHandler((req, res) => {
      const isAdmin = req.auth!.userType === 'ADMIN';
      if (isAdmin && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('support:read')) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing support:read permission');
      }
      return sendOk(
        res,
        communication.getSupportTicketDetail(String(req.params.ticketPublicId), {
          userId: req.auth!.userId,
          isAdmin,
        })
      );
    })
  );
  supportRouter.post(
    '/tickets/:ticketPublicId/reply',
    authMw.authenticate,
    validateBody(sellerSupportReplySchema),
    asyncHandler((req, res) => {
      const isAdmin = req.auth!.userType === 'ADMIN';
      if (isAdmin && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('support:manage')) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing support:manage permission');
      }
      return sendCreated(
        res,
        communication.replySupportTicket(
          { userId: req.auth!.userId, isAdmin },
          String(req.params.ticketPublicId),
          {
            messageBody: req.body.messageBody,
            attachmentFileIds: req.body.attachmentFileIds,
          }
        )
      );
    })
  );
  supportRouter.post(
    '/tickets/:ticketPublicId/attachments',
    authMw.authenticate,
    attachmentUpload.single('file'),
    asyncHandler((req, res) => {
      if (!storage) {
        throw new ApiError(500, 'STORAGE_UNAVAILABLE', 'File storage service unavailable');
      }
      if (!req.file) {
        throw new ApiError(400, 'FILE_REQUIRED', 'Multipart attachment file is required');
      }
      const isAdmin = req.auth!.userType === 'ADMIN';
      if (isAdmin && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('support:manage')) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing support:manage permission');
      }
      return sendCreated(
        res,
        communication.uploadTicketAttachment(
          storage,
          { userId: req.auth!.userId, isAdmin },
          String(req.params.ticketPublicId),
          req.file
        )
      );
    })
  );
  supportRouter.get(
    '/tickets/:ticketPublicId/attachments/:filePublicId/download',
    authMw.authenticate,
    asyncHandler((req, res) => {
      if (!storage) {
        throw new ApiError(500, 'STORAGE_UNAVAILABLE', 'File storage service unavailable');
      }
      const isAdmin = req.auth!.userType === 'ADMIN';
      if (isAdmin && !req.auth!.isSuperAdmin && !req.auth!.permissions.includes('support:read')) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Missing support:read permission');
      }
      const att = communication.getAuthorizedAttachmentDownload(
        storage,
        String(req.params.ticketPublicId),
        String(req.params.filePublicId),
        { userId: req.auth!.userId, isAdmin }
      );
      res.setHeader('Content-Type', att.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${att.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(att.buffer);
    })
  );

  // Admin Governance
  const adminRouter = Router();
  adminRouter.get(
    '/roles',
    authMw.authenticate,
    authMw.requirePermission('admin:roles'),
    asyncHandler((_req, res) => {
      return sendOk(res, admin.listRoles());
    })
  );
  adminRouter.post(
    '/users',
    authMw.authenticate,
    authMw.requirePermission('admin:roles'),
    validateBody(createAdminSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, admin.createAdminStaff(req.auth!.userId, req.body));
    })
  );
  adminRouter.post(
    '/users/:adminPublicId/roles/:roleCode',
    authMw.authenticate,
    authMw.requirePermission('admin:roles'),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        admin.assignRoleToAdmin(
          req.auth!.userId,
          String(req.params.adminPublicId),
          String(req.params.roleCode)
        )
      );
    })
  );
  adminRouter.get(
    '/audit-logs',
    authMw.authenticate,
    authMw.requirePermission('admin:audit'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : undefined;
      const { items, total } = admin.listAuditLogs(pagination, entityType);
      return sendPaginated(res, items, total, pagination);
    })
  );
  adminRouter.get(
    '/settings',
    authMw.authenticate,
    authMw.requirePermission('admin:settings'),
    asyncHandler((_req, res) => {
      return sendOk(res, settings.listAll(false));
    })
  );
  adminRouter.put(
    '/settings/:key',
    authMw.authenticate,
    authMw.requirePermission('admin:settings'),
    validateBody(settingSchema),
    asyncHandler((req, res) => {
      settings.upsert(
        String(req.params.key),
        req.body.value,
        req.auth!.userId,
        req.body.description,
        req.body.isPublic
      );
      return sendOk(res, { key: req.params.key, updated: true });
    })
  );

  return {
    checkpointsRouter,
    shipmentsRouter,
    inspectionsRouter,
    purchasesRouter,
    paymentsRouter,
    documentsRouter,
    notificationsRouter,
    supportRouter,
    adminRouter,
  };
}
