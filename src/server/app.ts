import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import type { AppDatabase } from './db/database.ts';
import { getConfig, type AppConfig } from './config/env.ts';
import { createAuthMiddleware } from './middleware/auth.ts';
import { AdminService } from './services/admin.service.ts';
import { AdminOpsService } from './services/admin-ops.service.ts';
import { AuthService } from './services/auth.service.ts';
import { BranchAnalyticsService } from './services/branch-analytics.service.ts';
import { BulkUploadService } from './services/bulk-upload.service.ts';
import { CommunicationService, type NotificationProviders } from './services/communication.service.ts';
import { DeviceService } from './services/device.service.ts';
import { DocumentAutomationService } from './services/document-automation.service.ts';
import { GrowthAutomationService } from './services/growth-automation.service.ts';
import { InspectionService } from './services/inspection.service.ts';
import { LogisticsService } from './services/logistics.service.ts';
import { MapProviderService } from './services/map-provider.service.ts';
import type { IImeiOcrExtractor } from './services/ocr.service.ts';
import { OtpService, type IOtpProvider } from './services/otp.service.ts';
import type { IKycProviderAdapter } from './services/kyc-provider.service.ts';
import { OrderService } from './services/order.service.ts';
import { ProcurementService } from './services/procurement.service.ts';
import { SellerService } from './services/seller.service.ts';
import { SellerPortalService } from './services/seller-portal.service.ts';
import { SettingsService } from './services/settings.service.ts';
import { StorageService } from './services/storage.service.ts';
import { createAuthRoutes } from './routes/auth.routes.ts';
import { createSellerRoutes } from './routes/seller.routes.ts';
import { createCatalogRoutes, createDeviceRoutes, createFileRoutes } from './routes/device.routes.ts';
import { createOrderRoutes } from './routes/order.routes.ts';
import { createOperationsRoutes } from './routes/operations.routes.ts';
import { createAdminOpsRoutes } from './routes/admin-ops.routes.ts';
import { createDocsRoutes } from './routes/docs.routes.ts';
import { ApiError, sendOk } from './utils/http.ts';

export interface AppDependencies {
  db: AppDatabase;
  config?: AppConfig;
  otpProvider?: IOtpProvider;
  kycProviderAdapter?: IKycProviderAdapter;
  imeiOcrExtractor?: IImeiOcrExtractor;
  notificationProviders?: NotificationProviders;
}

export function createApp(deps: AppDependencies) {
  const config = deps.config || getConfig();
  const db = deps.db;

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allow Vite / iframe preview scripts cleanly
      crossOriginEmbedderPolicy: false,
      frameguard: false, // Allow AI Studio preview iframe embedding
    })
  );
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Instantiate services
  const settingsService = new SettingsService(db);
  const communicationService = new CommunicationService(db, config, deps.notificationProviders);
  const otpService = new OtpService(db, config, deps.otpProvider, communicationService);
  const authService = new AuthService(db, config, otpService, communicationService);
  const storageService = new StorageService(db, config);
  const docAutomationService = new DocumentAutomationService(db, config, communicationService);
  const sellerService = new SellerService(db, config, deps.kycProviderAdapter, communicationService);
  const sellerPortalService = new SellerPortalService(db, config, docAutomationService, communicationService);
  const deviceService = new DeviceService(db, config, deps.imeiOcrExtractor);
  const orderService = new OrderService(db, config, docAutomationService, communicationService);
  const bulkUploadService = new BulkUploadService(db, config, communicationService);
  const logisticsService = new LogisticsService(db, config, docAutomationService, communicationService);
  const mapProviderService = new MapProviderService(db, config, settingsService);
  const inspectionService = new InspectionService(db, config, communicationService);
  const procurementService = new ProcurementService(db, config, docAutomationService, communicationService);
  const adminService = new AdminService(db);
  const adminOpsService = new AdminOpsService(db, config, docAutomationService, communicationService);
  const growthAutomationService = new GrowthAutomationService(db, communicationService);
  const branchAnalyticsService = new BranchAnalyticsService(db);

  const authMw = createAuthMiddleware(db, config);

  const apiV1 = express.Router();

  apiV1.get('/health', (_req, res) => {
    const dbCheck = db.prepare('SELECT 1 AS ok').get() as { ok: number };
    return sendOk(res, {
      status: 'healthy',
      service: 'recom-procurement-api',
      apiVersion: 'v1',
      database: dbCheck.ok === 1 ? 'connected' : 'error',
      timestamp: new Date().toISOString(),
    });
  });

  apiV1.get('/settings/public', (_req, res) => {
    const publicMap = Object.fromEntries(
      settingsService.listAll(true).map((entry) => [entry.key, entry.value])
    );
    return sendOk(res, publicMap);
  });

  apiV1.get('/maps/config', (_req, res) => {
    return sendOk(res, mapProviderService.getPublicMapConfig());
  });

  apiV1.post('/webhooks/couriers/:courierCode', (req, res) => {
    const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
    const sig = req.get('x-courier-signature') || req.get('x-webhook-signature') || undefined;
    const body = (req.body || {}) as {
      awbNumber?: string;
      eventCode?: string;
      description?: string;
      location?: string;
      occurredAt?: string;
    };
    if (!body.awbNumber || !body.eventCode) {
      throw new ApiError(400, 'INVALID_WEBHOOK_PAYLOAD', 'awbNumber and eventCode are required');
    }
    const updated = logisticsService.ingestCourierWebhook(String(req.params.courierCode), rawBody, sig, {
      awbNumber: String(body.awbNumber),
      eventCode: String(body.eventCode),
      description: body.description ? String(body.description) : undefined,
      location: body.location ? String(body.location) : undefined,
      occurredAt: body.occurredAt ? String(body.occurredAt) : undefined,
    });
    return sendOk(res, updated);
  });

  apiV1.use('/auth', createAuthRoutes(authService, authMw));
  apiV1.use('/sellers', createSellerRoutes(sellerService, authMw, sellerPortalService, growthAutomationService));
  apiV1.use('/catalog', createCatalogRoutes(deviceService, sellerPortalService));
  apiV1.use('/devices', createDeviceRoutes(deviceService, authMw, config.maxUploadBytes));
  apiV1.use('/files', createFileRoutes(storageService, authMw, config.maxUploadBytes));
  apiV1.use('/orders', createOrderRoutes(orderService, authMw, bulkUploadService, config.maxUploadBytes, logisticsService, growthAutomationService));

  const ops = createOperationsRoutes({
    logistics: logisticsService,
    inspection: inspectionService,
    procurement: procurementService,
    communication: communicationService,
    admin: adminService,
    settings: settingsService,
    sellerPortal: sellerPortalService,
    docAutomation: docAutomationService,
    storage: storageService,
    maxUploadBytes: config.maxUploadBytes,
    authMw,
  });

  apiV1.use('/checkpoints', ops.checkpointsRouter);
  apiV1.use('/shipments', ops.shipmentsRouter);
  apiV1.use('/inspections', ops.inspectionsRouter);
  apiV1.use('/purchases', ops.purchasesRouter);
  apiV1.use('/payments', ops.paymentsRouter);
  apiV1.use('/documents', ops.documentsRouter);
  apiV1.use('/notifications', ops.notificationsRouter);
  apiV1.use('/support', ops.supportRouter);
  apiV1.use('/admin/ops', createAdminOpsRoutes(adminOpsService, authMw, logisticsService, docAutomationService, communicationService, storageService, growthAutomationService, branchAnalyticsService));
  apiV1.use('/admin', ops.adminRouter);
  apiV1.use('/docs', createDocsRoutes(db));

  apiV1.use((_req, _res, next) => {
    next(new ApiError(404, 'ENDPOINT_NOT_FOUND', 'API endpoint not found'));
  });

  app.use('/api/v1', apiV1);

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      return res.status(err.statusCode).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }

    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }

    console.error('Unhandled backend error:', err);
    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected server error occurred',
      },
    });
  });

  return { app, otpService, communicationService, db, config };
}
