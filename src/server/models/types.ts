export type UserType = 'SELLER' | 'ADMIN';
export type AccountStatus = 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'LOCKED' | 'DEACTIVATED';
export type SellerCategory = 'INDIVIDUAL' | 'SHOP' | 'BULK';
export type OtpPurpose = 'REGISTRATION' | 'LOGIN' | 'PASSWORD_RESET' | 'DOCUMENT_ESIGN' | 'BANK_UPDATE';

export type FileCategory =
  | 'KYC'
  | 'IMEI_PHOTO'
  | 'DEVICE_PHOTO'
  | 'INVOICE'
  | 'AGREEMENT'
  | 'GENERATED_PDF'
  | 'PAYMENT_EVIDENCE'
  | 'SUPPORT_ATTACHMENT'
  | 'RECEIVING_PHOTO'
  | 'DOCUMENT_TEMPLATE';

export const CANONICAL_DOCUMENT_TYPES = [
  'SELLER_DECLARATION',
  'SELLER_INDEMNITY_VOUCHER',
  'SELLER_AGREEMENT',
  'DELIVERY_CHALLAN',
  'DEVICE_RECEIVING_REPORT',
  'PURCHASE_RECEIPT',
  'PAYMENT_RECEIPT',
  'FINAL_TRANSACTION_STATEMENT',
  'DEVICE_RETURN_ACKNOWLEDGEMENT',
] as const;

export type CanonicalDocumentType = (typeof CANONICAL_DOCUMENT_TYPES)[number];

export const ALL_DOCUMENT_CATEGORIES = [
  ...CANONICAL_DOCUMENT_TYPES,
  'DEVICE_OWNERSHIP_DECLARATION',
  'OWNERSHIP_DECLARATION',
  'FINAL_SETTLEMENT',
  'INVOICE',
  'KYC_CONSENT',
] as const;

export type DocumentCategory = (typeof ALL_DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_WORKFLOW_STAGES = [
  'MANUAL',
  'ORDER_SUBMISSION',
  'PRE_PURCHASE_CONFIRMATION',
  'DISPATCH_AUTHORIZED',
  'PHYSICAL_RECEIPT',
  'PURCHASE_CONFIRMED',
  'PRE_PURCHASE_COMPLETION',
  'PAYMENT_RECORDED',
  'ORDER_COMPLETED',
  'DEVICE_RETURNED',
] as const;

export type DocumentWorkflowStage = (typeof DOCUMENT_WORKFLOW_STAGES)[number];

export const PHASE7_SHIPMENT_STATUSES = [
  'AWAITING_DISPATCH',
  'DISPATCHED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RECEIVED_AT_CHECKPOINT',
  'RECEIVED_AT_WAREHOUSE',
  'EXCEPTION',
  'LOST_DAMAGED',
  'RETURNED',
] as const;

export const LEGACY_SHIPMENT_STATUSES = [
  'CREATED',
  'PICKUP_SCHEDULED',
  'ARRIVED_AT_CHECKPOINT',
  'RETURN_INITIATED',
  'CANCELLED',
] as const;

export const ALL_SHIPMENT_STATUSES = [
  ...PHASE7_SHIPMENT_STATUSES,
  ...LEGACY_SHIPMENT_STATUSES,
] as const;

export type ShipmentStatus = (typeof ALL_SHIPMENT_STATUSES)[number];

export interface AuthenticatedContext {
  userId: number;
  userPublicId: string;
  userType: UserType;
  sessionId: string;
  sellerId?: number;
  sellerPublicId?: string;
  sellerCategory?: SellerCategory;
  adminUserId?: number;
  isSuperAdmin?: boolean;
  restrictToAssignedBranches?: boolean;
  assignedBranchIds?: number[];
  permissions: string[];
}

export const PERMISSION_CODES = [
  'sellers:read',
  'sellers:manage',
  'sellers:approve_category',
  'kyc:read',
  'kyc:review',
  'devices:read',
  'devices:verify_imei',
  'orders:read',
  'orders:manage',
  'offers:create',
  'inspections:read',
  'inspections:write',
  'checkpoints:read',
  'checkpoints:manage',
  'shipments:read',
  'shipments:manage',
  'purchases:read',
  'purchases:approve',
  'payments:read',
  'payments:manage',
  'documents:read',
  'documents:generate',
  'support:read',
  'support:manage',
  'admin:roles',
  'admin:audit',
  'admin:settings',
  'files:read_any',
  'catalog:manage',
  'pricing:read',
  'pricing:manage',
  'inventory:read',
  'inventory:manage',
  'loyalty:read',
  'loyalty:manage',
  'branches:read',
  'branches:manage',
  'reports:read',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];
