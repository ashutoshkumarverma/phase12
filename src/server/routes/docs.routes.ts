import { Router } from 'express';
import type { AppDatabase } from '../db/database.ts';
import { asyncHandler, sendOk } from '../utils/http.ts';

export function buildOpenApiSpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'ReCom Used Mobile Procurement Platform API',
      version: '1.0.0',
      description:
        'Centralized REST API for India used mobile phone procurement across Flutter seller mobile apps and the enterprise web admin panel.',
    },
    servers: [{ url: '/api/v1', description: 'API v1 Base Path' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    tags: [
      { name: 'System', description: 'Health, schema metadata, and OpenAPI specification' },
      { name: 'Auth', description: 'Mobile registration, OTP, password login, token refresh, sessions, admin bootstrap' },
      { name: 'Sellers', description: 'Seller profiles, addresses, category validation/upgrades, KYC, bank accounts' },
      { name: 'Catalog & Devices', description: 'Brands, models, variants, IMEI uniqueness registration, images' },
      { name: 'Files', description: 'Private file uploads with magic-byte checks and time-limited signed URLs' },
      { name: 'Orders & Offers', description: 'Multi-device sell orders, per-item offers, partial acceptance' },
      { name: 'Logistics', description: 'Checkpoints, serviceability, couriers, shipments, receiving records' },
      { name: 'Inspections', description: 'Device QC inspection and IMEI lock checks' },
      { name: 'Purchases & Payments', description: 'Transactional purchase approval, payouts, registers, documents' },
      { name: 'Communication & Admin', description: 'Notifications, support tickets, RBAC roles/permissions, audit logs' },
    ],
    paths: {
      '/health': { get: { tags: ['System'], summary: 'Health & database connectivity status', responses: { '200': { description: 'Healthy' } } } },
      '/docs/schema-summary': { get: { tags: ['System'], summary: 'Live relational database tables, indexes, and row counts', responses: { '200': { description: 'Schema summary' } } } },
      '/auth/register': { post: { tags: ['Auth'], summary: 'Register seller (INDIVIDUAL | SHOP | BULK) & send OTP', responses: { '201': { description: 'Registered' } } } },
      '/auth/register/verify-otp': { post: { tags: ['Auth'], summary: 'Verify registration OTP and activate account', responses: { '200': { description: 'Verified' } } } },
      '/auth/otp/request': { post: { tags: ['Auth'], summary: 'Request OTP for LOGIN, PASSWORD_RESET, DOCUMENT_ESIGN, or BANK_UPDATE', responses: { '200': { description: 'OTP issued' } } } },
      '/auth/login': { post: { tags: ['Auth'], summary: 'Login with mobile number and password', responses: { '200': { description: 'Authenticated' } } } },
      '/auth/otp/login': { post: { tags: ['Auth'], summary: 'Login with mobile number and OTP', responses: { '200': { description: 'Authenticated' } } } },
      '/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh token & issue new access token', responses: { '200': { description: 'Rotated' } } } },
      '/auth/password/reset-confirm': { post: { tags: ['Auth'], summary: 'Confirm password reset using OTP', responses: { '200': { description: 'Reset complete' } } } },
      '/auth/logout': { post: { tags: ['Auth'], summary: 'Revoke current session', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Logged out' } } } },
      '/auth/logout-all': { post: { tags: ['Auth'], summary: 'Revoke all active sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'All sessions revoked' } } } },
      '/auth/sessions': { get: { tags: ['Auth'], summary: 'List active device sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Session list' } } } },
      '/auth/admin/bootstrap-status': { get: { tags: ['Auth'], summary: 'Check whether super admin has been initialized', responses: { '200': { description: 'Bootstrap status' } } } },
      '/auth/admin/bootstrap': { post: { tags: ['Auth'], summary: 'One-time Super Admin bootstrap', responses: { '201': { description: 'Super Admin created' } } } },
      '/sellers/me': {
        get: { tags: ['Sellers'], summary: 'Get current seller profile', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Profile' } } },
        put: { tags: ['Sellers'], summary: 'Update seller & business profile with category validation', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' } } },
      },
      '/sellers/me/addresses': { post: { tags: ['Sellers'], summary: 'Add seller residential/shop/warehouse/pickup address', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
      '/sellers/me/category-change': { post: { tags: ['Sellers'], summary: 'Request seller category upgrade/change', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Requested' } } } },
      '/sellers/me/kyc': { post: { tags: ['Sellers'], summary: 'Submit authorized KYC reference & consent', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Submitted' } } } },
      '/sellers/me/bank-accounts': {
        get: { tags: ['Sellers'], summary: 'List masked seller bank accounts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'List' } } },
        post: { tags: ['Sellers'], summary: 'Add encrypted & masked seller bank account', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Added' } } },
      },
      '/sellers': { get: { tags: ['Sellers'], summary: 'Admin: Paginated seller directory', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Paginated sellers' } } } },
      '/sellers/{sellerPublicId}/category-change/review': { post: { tags: ['Sellers'], summary: 'Admin: Approve or reject category change', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Reviewed' } } } },
      '/sellers/kyc/{kycPublicId}/review': { post: { tags: ['Sellers'], summary: 'Admin: Verify or reject KYC submission', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Reviewed' } } } },
      '/catalog/brands': { get: { tags: ['Catalog & Devices'], summary: 'List active device brands', responses: { '200': { description: 'Brands' } } } },
      '/catalog/brands/{brandPublicId}/models': { get: { tags: ['Catalog & Devices'], summary: 'List models for a brand', responses: { '200': { description: 'Models' } } } },
      '/catalog/models/{modelPublicId}/variants': { get: { tags: ['Catalog & Devices'], summary: 'List RAM/storage variants & base prices', responses: { '200': { description: 'Variants' } } } },
      '/devices': {
        get: { tags: ['Catalog & Devices'], summary: 'List seller devices (paginated)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Devices' } } },
        post: { tags: ['Catalog & Devices'], summary: 'Register device with Luhn IMEI validation & duplicate check', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Device registered' } } },
      },
      '/devices/{devicePublicId}/images': { post: { tags: ['Catalog & Devices'], summary: 'Attach private photo to device', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Attached' } } } },
      '/devices/{devicePublicId}/verify-imei': { post: { tags: ['Catalog & Devices'], summary: 'Admin: Run external IMEI verification check', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Checked' } } } },
      '/files/upload': { post: { tags: ['Files'], summary: 'Upload private file (JPEG/PNG/WEBP/PDF verified by magic bytes)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Uploaded' } } } },
      '/files/{filePublicId}/signed-url': { post: { tags: ['Files'], summary: 'Generate time-limited HMAC signed download URL', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Signed URL' } } } },
      '/files/{filePublicId}/download': { get: { tags: ['Files'], summary: 'Download private file via signed link', responses: { '200': { description: 'Binary file' } } } },
      '/orders': {
        get: { tags: ['Orders & Offers'], summary: 'List sell orders (paginated)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Orders' } } },
        post: { tags: ['Orders & Offers'], summary: 'Create single, multi-device, or bulk sell order', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      },
      '/orders/{orderPublicId}': { get: { tags: ['Orders & Offers'], summary: 'Get order details, items, offers, and timeline', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Order detail' } } } },
      '/orders/{orderPublicId}/items/{itemPublicId}/offers': { post: { tags: ['Orders & Offers'], summary: 'Admin: Issue initial or revised price offer for an item', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Offer created' } } } },
      '/orders/{orderPublicId}/offers/respond': { post: { tags: ['Orders & Offers'], summary: 'Seller: Accept or reject item offers (supports partial acceptance)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Recorded' } } } },
      '/checkpoints': { get: { tags: ['Logistics'], summary: 'List checkpoints (filterable by serviceable pincode)', responses: { '200': { description: 'Checkpoints' } } } },
      '/checkpoints/couriers': { get: { tags: ['Logistics'], summary: 'List active courier partners', responses: { '200': { description: 'Couriers' } } } },
      '/shipments': { post: { tags: ['Logistics'], summary: 'Create shipment for accepted order items', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Shipment created' } } } },
      '/shipments/{shipmentPublicId}/receive': { post: { tags: ['Logistics'], summary: 'Admin/Inspector: Record device receiving at checkpoint', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Received' } } } },
      '/inspections': { post: { tags: ['Inspections'], summary: 'Inspector: Record per-device QC inspection result', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Inspection recorded' } } } },
      '/purchases/approve': { post: { tags: ['Purchases & Payments'], summary: 'Admin: Transactionally approve purchase after workflow preconditions', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Purchase approved' } } } },
      '/payments': { post: { tags: ['Purchases & Payments'], summary: 'Finance: Record payout, allocations, UTR, and purchase register entry', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Payment recorded' } } } },
      '/documents/generate': { post: { tags: ['Purchases & Payments'], summary: 'Generate agreement or receipt from template', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Generated' } } } },
      '/documents/{documentPublicId}/sign': { post: { tags: ['Purchases & Payments'], summary: 'Record document signature and consent', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Signed' } } } },
      '/notifications': { get: { tags: ['Communication & Admin'], summary: 'List user notifications (paginated)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Notifications' } } } },
      '/notifications/{notificationPublicId}/read': { post: { tags: ['Communication & Admin'], summary: 'Mark notification read', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Read' } } } },
      '/support/tickets': {
        get: { tags: ['Communication & Admin'], summary: 'List support tickets', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Tickets' } } },
        post: { tags: ['Communication & Admin'], summary: 'Create support ticket', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      },
      '/admin/roles': { get: { tags: ['Communication & Admin'], summary: 'List RBAC roles and permissions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Roles' } } } },
      '/admin/users': { post: { tags: ['Communication & Admin'], summary: 'Create admin staff user with RBAC roles', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
      '/admin/users/{adminPublicId}/roles/{roleCode}': { post: { tags: ['Communication & Admin'], summary: 'Assign RBAC role to admin user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Assigned' } } } },
      '/admin/audit-logs': { get: { tags: ['Communication & Admin'], summary: 'Query immutable audit logs', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Audit logs' } } } },
      '/admin/settings': { get: { tags: ['Communication & Admin'], summary: 'List configurable business rules & security settings', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Settings' } } } },
      '/admin/settings/{key}': { put: { tags: ['Communication & Admin'], summary: 'Update configurable system setting', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' } } } },
    },
  };
}

export function createDocsRoutes(db: AppDatabase): Router {
  const router = Router();

  router.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  router.get(
    '/schema-summary',
    asyncHandler((_req, res) => {
      const tables = db
        .prepare(`
          SELECT name
          FROM sqlite_master
          WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
          ORDER BY name ASC
        `)
        .all() as Array<{ name: string }>;

      const indexes = db
        .prepare(`
          SELECT COUNT(*) AS cnt
          FROM sqlite_master
          WHERE type = 'index' AND name NOT LIKE 'sqlite_%'
        `)
        .get() as { cnt: number };

      const migrations = db
        .prepare('SELECT version, applied_at AS appliedAt FROM schema_migrations ORDER BY version ASC')
        .all();

      const tableStats = tables.map((t) => {
        const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${t.name}"`).get() as { cnt: number };
        return { name: t.name, rowCount: countRow.cnt };
      });

      return sendOk(res, {
        tableCount: tables.length,
        indexCount: indexes.cnt,
        migrations,
        tables: tableStats,
      });
    })
  );

  return router;
}
