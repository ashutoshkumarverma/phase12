import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ALL_DOCUMENT_CATEGORIES,
  DOCUMENT_WORKFLOW_STAGES,
  type CanonicalDocumentType,
  type DocumentWorkflowStage,
} from '../models/types.ts';
import type { AdminOpsService } from '../services/admin-ops.service.ts';
import type { BranchAnalyticsService } from '../services/branch-analytics.service.ts';
import type { CommunicationService } from '../services/communication.service.ts';
import type { DocumentAutomationService } from '../services/document-automation.service.ts';
import { INVENTORY_STATUSES, type GrowthAutomationService } from '../services/growth-automation.service.ts';
import type { LogisticsService } from '../services/logistics.service.ts';
import { PRICING_RULE_TYPES } from '../services/pricing-engine.service.ts';
import type { StorageService } from '../services/storage.service.ts';
import type { createAuthMiddleware } from '../middleware/auth.ts';
import { ApiError, asyncHandler, parsePagination, sendCreated, sendOk, sendPaginated, validateBody } from '../utils/http.ts';

const templateUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const sellerAdminUpdateSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  displayName: z.string().min(2).max(120).optional(),
  alternatePhone: z.string().max(20).optional(),
  onboardingStatus: z.enum(['INCOMPLETE', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED']).optional(),
  accountStatus: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  internalRemarks: z.string().max(1000).optional(),
});

const noteSchema = z.object({
  noteBody: z.string().min(2).max(2000),
  isPinned: z.boolean().optional(),
});

const kycReviewExtendedSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED', 'ADDITIONAL_INFO_REQUESTED']),
  reason: z.string().max(1000).optional(),
});

const kycDocumentReviewSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  remarks: z.string().max(500).optional(),
});

const orderAssignSchema = z.object({
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  assignedStaffPublicId: z.string().nullable().optional(),
  assignmentRole: z
    .enum(['PRIMARY_HANDLER', 'VERIFICATION_STAFF', 'PURCHASE_EXECUTIVE', 'INSPECTION_STAFF', 'ACCOUNTS_STAFF'])
    .optional(),
  reason: z.string().max(500).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const orderTransitionSchema = z.object({
  toStatus: z.string().min(2).max(60),
  reason: z.string().min(3).max(500),
  expectedVersion: z.number().int().positive().optional(),
});

const authorizeDispatchSchema = z.object({
  checkpointPublicId: z.string().min(5).optional(),
  itemPublicIds: z.array(z.string().min(5)).optional(),
  notes: z.string().max(500).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const investigateItemSchema = z.object({
  reason: z.string().min(4).max(1000),
  expectedVersion: z.number().int().positive().optional(),
});

const resolveInvestigationSchema = z.object({
  outcome: z.enum(['APPROVE_FOR_PURCHASE_READY', 'REJECT']),
  notes: z.string().min(4).max(1000),
  returnRequired: z.boolean().optional(),
  evidenceFileIds: z.array(z.string()).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const rejectItemSchema = z.object({
  reason: z.string().min(4).max(1000),
  inspectionPublicId: z.string().min(5).optional(),
  evidenceFileIds: z.array(z.string()).optional(),
  returnRequired: z.boolean().default(true),
  returnCourierName: z.string().max(120).optional(),
  returnAwbNumber: z.string().max(120).optional(),
  returnTrackingUrl: z.string().max(500).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const returnTrackingSchema = z.object({
  returnStatus: z.enum(['NO_RETURN_REQUIRED', 'PENDING_RETURN', 'RETURN_DISPATCHED', 'RETURN_DELIVERED']),
  returnCourierName: z.string().max(120).optional(),
  returnAwbNumber: z.string().max(120).optional(),
  returnTrackingUrl: z.string().max(500).optional(),
  closureStatus: z.enum(['OPEN', 'CLOSED', 'DISPUTED']).optional(),
});

const resolveDisputeSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'RESOLVED', 'DISMISSED']),
  resolutionNotes: z.string().min(4).max(2000),
});

const orderBulkSchema = z.object({
  orderPublicIds: z.array(z.string().min(5)).min(1),
  action: z.enum(['SET_PRIORITY', 'ASSIGN_STAFF', 'CANCEL']),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  assignedStaffPublicId: z.string().optional(),
  reason: z.string().max(500).optional(),
});

const brandSchema = z.object({
  name: z.string().min(1).max(80),
  slug: z.string().min(1).max(80),
  sortOrder: z.number().int().optional(),
});

const modelSchema = z.object({
  brandPublicId: z.string().min(5),
  modelName: z.string().min(1).max(120),
  modelCode: z.string().max(60).optional(),
  releaseYear: z.number().int().min(2010).max(2035).optional(),
  is5g: z.boolean().optional(),
});

const variantSchema = z.object({
  modelPublicId: z.string().min(5),
  ramGb: z.number().int().min(1).max(64),
  storageGb: z.number().int().min(8).max(4096),
  color: z.string().min(1).max(60),
  baseProcurementPricePaise: z.number().int().min(0),
});

const brandUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  slug: z.string().min(1).max(80).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().max(500).optional(),
});

const modelUpdateSchema = z.object({
  modelName: z.string().min(1).max(120).optional(),
  modelCode: z.string().max(60).nullable().optional(),
  releaseYear: z.number().int().min(2010).max(2035).nullable().optional(),
  is5g: z.boolean().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().max(500).optional(),
});

const variantUpdateSchema = z.object({
  ramGb: z.number().int().min(1).max(64).optional(),
  storageGb: z.number().int().min(8).max(4096).optional(),
  color: z.string().min(1).max(60).optional(),
  baseProcurementPricePaise: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  reason: z.string().max(500).optional(),
});

const deviceReviewSchema = z.object({
  action: z.enum(['APPROVE_INITIAL', 'FLAG_SUSPICIOUS', 'REQUEST_ADDITIONAL_INFO', 'REJECT']),
  reason: z.string().max(1000).optional(),
  remarks: z.string().max(1000).optional(),
});

const manualImeiCheckSchema = z.object({
  imeiSlot: z.union([z.literal(1), z.literal(2)]).optional(),
  checkType: z.enum(['ADMIN_VISUAL_MATCH', 'DUPLICATE_CHECK', 'BLACKLIST', 'STOLEN', 'CARRIER_LOCK', 'WARRANTY']),
  resultStatus: z.enum(['MATCHED', 'MISMATCHED', 'CLEAN', 'FLAGGED', 'UNAVAILABLE', 'CONFIRMED']),
  notes: z.string().max(1000).optional(),
});

const duplicateAlertResolveSchema = z.object({
  status: z.enum(['REVIEWED', 'DISMISSED']),
  notes: z.string().max(1000).optional(),
});

const extendedInspectionSchema = z.object({
  itemPublicId: z.string().min(5),
  checkpointPublicId: z.string().min(5).optional(),
  inspectionStage: z.enum(['INITIAL', 'CHECKPOINT_PHYSICAL', 'FINAL_QC']),
  physicalGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED', 'FAILED']),
  displayStatus: z.string().min(1).max(80),
  cameraStatus: z.string().min(1).max(80),
  networkStatus: z.string().min(1).max(80),
  batteryHealthPct: z.number().int().min(0).max(100),
  repairHistoryNotes: z.string().max(1000).optional(),
  verifiedImei1: z.string().max(20).optional(),
  verifiedImei2: z.string().max(20).optional(),
  componentResults: z.record(z.string(), z.string()).optional(),
  isSuspicious: z.boolean().default(false),
  suspiciousReason: z.string().max(500).optional(),
  recommendedDeductionPaise: z.number().int().min(0).default(0),
  recommendedPricePaise: z.number().int().min(0),
  imeiMatched: z.boolean(),
  lockCheckPassed: z.boolean(),
  status: z.enum(['PASSED', 'FAILED', 'REVISED_OFFER_NEEDED']),
  notes: z.string().max(1000).optional(),
  inspectionPhotoFileIds: z.array(z.string()).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const priceUpdateSchema = z.object({
  newPricePaise: z.number().int().min(0),
  marketReferencePaise: z.number().int().min(0).nullable().optional(),
  adminAdjustmentPaise: z.number().int().optional(),
  reason: z.string().min(4).max(500),
});

const ruleUpdateSchema = z.object({
  deductionValue: z.number().int().min(0),
  isActive: z.boolean(),
  reason: z.string().min(4).max(500),
  label: z.string().min(2).max(160).optional(),
  deductionType: z.enum(['PERCENT', 'FLAT_PAISE']).optional(),
  adjustmentDirection: z.enum(['DEDUCT', 'ADD']).optional(),
  storageGb: z.number().int().min(1).max(4096).nullable().optional(),
  minBatteryPct: z.number().int().min(0).max(100).nullable().optional(),
  maxBatteryPct: z.number().int().min(0).max(100).nullable().optional(),
  factorMatchValue: z.string().max(120).nullable().optional(),
  priority: z.number().int().min(1).max(10000).optional(),
});

const createRuleSchema = z.object({
  ruleType: z.enum(PRICING_RULE_TYPES),
  ruleKey: z.string().min(2).max(80),
  label: z.string().min(2).max(160),
  deductionType: z.enum(['PERCENT', 'FLAT_PAISE']),
  deductionValue: z.number().int().min(0),
  adjustmentDirection: z.enum(['DEDUCT', 'ADD']).optional(),
  brandPublicId: z.string().min(5).optional(),
  modelPublicId: z.string().min(5).optional(),
  variantPublicId: z.string().min(5).optional(),
  storageGb: z.number().int().min(1).max(4096).optional(),
  minBatteryPct: z.number().int().min(0).max(100).optional(),
  maxBatteryPct: z.number().int().min(0).max(100).optional(),
  factorMatchValue: z.string().max(120).optional(),
  priority: z.number().int().min(1).max(10000).optional(),
  isActive: z.boolean().optional(),
  reason: z.string().min(3).max(500).optional(),
});

const simulatePricingSchema = z.object({
  variantPublicId: z.string().min(5),
  declaredConditionGrade: z.enum(['A_MINT', 'B_GOOD', 'C_FAIR', 'D_DAMAGED', 'FAILED']),
  screenCondition: z.enum(['FLAWLESS', 'MINOR_SCRATCHES', 'CRACKED', 'DEAD_DISPLAY']).optional(),
  displayCondition: z.string().max(80).optional(),
  bodyCondition: z.enum(['FLAWLESS', 'MINOR_DENTS', 'HEAVY_WEAR', 'BENT_BROKEN']).optional(),
  batteryHealthPct: z.number().int().min(0).max(100).optional(),
  repairHistory: z.string().max(120).optional(),
  waterDamage: z.boolean().optional(),
  powerOn: z.boolean().optional(),
  icloudFrpClear: z.boolean().optional(),
  functionalIssues: z.array(z.string()).optional(),
  customDeductionPaise: z.number().int().min(0).optional(),
});

const checkpointSchema = z.object({
  code: z.string().min(3).max(30),
  name: z.string().min(3).max(120),
  branchPublicId: z.string().min(5).optional(),
  branchCompany: z.string().max(120).optional(),
  contactPerson: z.string().max(120).optional(),
  email: z.string().email().optional().or(z.literal('')),
  addressLine1: z.string().min(4).max(200),
  addressLine2: z.string().max(200).optional(),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  country: z.string().max(60).optional(),
  pincode: z.string().regex(/^\d{6}$/),
  phone: z.string().min(8).max(20),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  operatingHours: z.string().max(80).optional(),
  operatingDays: z.array(z.string().min(2).max(10)).optional(),
  capacityPerDay: z.number().int().min(1).max(5000).optional(),
  supportedDevices: z.array(z.string().min(2).max(40)).optional(),
  handlingChargePaise: z.number().int().min(0).max(500000).optional(),
  instructions: z.string().max(1500).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']).optional(),
  serviceablePincodes: z.array(z.string().regex(/^\d{6}$/)).optional(),
  courierPartnerPublicIds: z.array(z.string().min(5)).optional(),
});

const checkpointUpdateSchema = z.object({
  name: z.string().min(3).max(120).optional(),
  branchPublicId: z.string().min(5).optional(),
  branchCompany: z.string().max(120).nullable().optional(),
  contactPerson: z.string().max(120).nullable().optional(),
  email: z.string().email().nullable().optional().or(z.literal('')),
  addressLine1: z.string().min(4).max(200).optional(),
  addressLine2: z.string().max(200).nullable().optional(),
  city: z.string().min(2).max(80).optional(),
  state: z.string().min(2).max(80).optional(),
  country: z.string().max(60).optional(),
  pincode: z.string().regex(/^\d{6}$/).optional(),
  phone: z.string().min(8).max(20).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  operatingHours: z.string().max(80).optional(),
  operatingDays: z.array(z.string().min(2).max(10)).optional(),
  capacityPerDay: z.number().int().min(1).max(5000).optional(),
  supportedDevices: z.array(z.string().min(2).max(40)).optional(),
  handlingChargePaise: z.number().int().min(0).max(500000).optional(),
  instructions: z.string().max(1500).nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']).optional(),
  courierPartnerPublicIds: z.array(z.string().min(5)).optional(),
});

const inventoryMoveSchema = z.object({
  toStatus: z.enum(INVENTORY_STATUSES),
  toBranchPublicId: z.string().min(5).optional(),
  toLocation: z.string().max(120).optional(),
  reason: z.string().min(3).max(500),
});

const loyaltyCampaignSchema = z.object({
  code: z.string().min(2).max(60),
  title: z.string().min(2).max(160),
  description: z.string().max(1000).optional(),
  campaignType: z.enum(['MILESTONE', 'REPEAT_SELLER', 'REFERRAL_PROGRAM', 'PROMO_CAMPAIGN']),
  sellerCategoryScope: z.enum(['ALL', 'INDIVIDUAL', 'SHOP', 'BULK']).optional(),
  minCompletedOrders: z.number().int().min(0).optional(),
  minDevicesSold: z.number().int().min(0).optional(),
  minOrderValuePaise: z.number().int().min(0).optional(),
  rewardType: z.enum(['FLAT_BONUS_PAISE', 'PERCENT_BONUS', 'POINTS']),
  rewardValue: z.number().int().min(0),
  maxRewardPaise: z.number().int().min(0).optional(),
  referrerRewardPaise: z.number().int().min(0).optional(),
  refereeRewardPaise: z.number().int().min(0).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  isActive: z.boolean().optional(),
});

const loyaltyCampaignUpdateSchema = z.object({
  title: z.string().min(2).max(160).optional(),
  description: z.string().max(1000).optional(),
  rewardValue: z.number().int().min(0).optional(),
  minCompletedOrders: z.number().int().min(0).optional(),
  minDevicesSold: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const manualLoyaltyRewardSchema = z.object({
  sellerPublicId: z.string().min(5),
  amountPaise: z.number().int().min(0),
  points: z.number().int().min(0).optional(),
  notes: z.string().min(2).max(1000),
});

const loyaltyRewardStatusSchema = z.object({
  status: z.enum(['APPROVED', 'CREDITED', 'REVOKED']),
  notes: z.string().max(1000).optional(),
});

const bulkOfferIssueSchema = z.object({
  offerStage: z.enum(['INITIAL', 'POST_INSPECTION', 'REVISED']),
  validHours: z.number().int().min(1).max(720).optional(),
  remarks: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        itemPublicId: z.string().min(5),
        offeredAmountPaise: z.number().int().positive(),
        remarks: z.string().max(500).optional(),
      })
    )
    .min(1),
});

const branchCreateSchema = z.object({
  branchCode: z.string().min(2).max(32),
  name: z.string().min(2).max(120),
  region: z.string().max(80).optional(),
  addressLine1: z.string().min(4).max(200),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/),
  phone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('')),
  managerStaffPublicId: z.string().min(5).optional(),
  isActive: z.boolean().optional(),
});

const branchUpdateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  region: z.string().max(80).optional(),
  addressLine1: z.string().min(4).max(200).optional(),
  city: z.string().min(2).max(80).optional(),
  state: z.string().min(2).max(80).optional(),
  pincode: z.string().regex(/^\d{6}$/).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('')),
  managerStaffPublicId: z.string().min(5).nullable().optional(),
  isActive: z.boolean().optional(),
});

const assignBranchStaffSchema = z.object({
  staffPublicId: z.string().min(5),
  branchRole: z.enum(['BRANCH_MANAGER', 'STAFF', 'INSPECTOR', 'FINANCE', 'VIEWER']).optional(),
  isPrimary: z.boolean().optional(),
  restrictToAssignedBranches: z.boolean().optional(),
});

const staffBranchScopeSchema = z.object({
  restrictToAssignedBranches: z.boolean(),
});

const checkpointStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']),
  reason: z.string().max(500).optional(),
});

const checkpointCouriersSchema = z.object({
  courierPartnerPublicIds: z.array(z.string().min(5)),
});

const overrideCheckpointSchema = z.object({
  checkpointPublicId: z.string().min(5),
  reason: z.string().min(5).max(500),
});

const serviceabilitySchema = z.object({
  pincode: z.string().regex(/^\d{6}$/),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pickupSupported: z.boolean(),
  dropSupported: z.boolean(),
  slaDays: z.number().int().min(1).max(15),
});

const bulkServiceabilitySchema = z.object({
  pincodes: z.array(z.string().regex(/^\d{6}$/)).min(1).max(500),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pickupSupported: z.boolean().default(true),
  dropSupported: z.boolean().default(true),
  slaDays: z.number().int().min(1).max(15).default(2),
});

const courierCreateSchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(40),
  apiProvider: z.string().max(60).optional(),
  apiBaseUrl: z.string().max(500).optional(),
  apiKeyEnvVar: z.string().max(64).optional(),
  trackingUrlTemplate: z.string().max(500).optional(),
  contactPerson: z.string().max(120).optional(),
  contactPhone: z.string().max(30).optional(),
  contactEmail: z.string().email().optional().or(z.literal('')),
  supportUrl: z.string().max(500).optional(),
  supportsPickup: z.boolean().optional(),
  supportsSelfShip: z.boolean().optional(),
  supportsApiBooking: z.boolean().optional(),
  statusMapping: z.record(z.string(), z.string()).optional(),
  notes: z.string().max(1000).optional(),
  isActive: z.boolean().optional(),
  serviceablePincodes: z.array(z.string().regex(/^\d{6}$/)).optional(),
  city: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
});

const courierUpdateSchema = courierCreateSchema.partial().omit({ code: true, serviceablePincodes: true, city: true, state: true });

const courierServiceabilitySchema = z.object({
  pincodes: z.array(z.string().regex(/^\d{6}$/)).min(1).max(500),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pickupSupported: z.boolean().default(true),
  deliverySupported: z.boolean().default(true),
  estimatedDays: z.number().int().min(1).max(20).default(3),
});

const shipmentStatusUpdateSchema = z.object({
  status: z.string().min(2).max(60),
  description: z.string().max(500).optional(),
  location: z.string().max(160).optional(),
  awbNumber: z.string().max(80).optional(),
  courierPartnerPublicId: z.string().min(5).optional(),
  expectedDeliveryAt: z.string().max(64).optional(),
  confirmationSource: z.enum(['STAFF_VERIFIED', 'COURIER_API', 'COURIER_WEBHOOK']).default('STAFF_VERIFIED'),
});

const paymentStatusSchema = z.object({
  status: z.enum(['COMPLETED', 'FAILED']),
  utrNumber: z.string().max(64).optional(),
  failureReason: z.string().max(500).optional(),
});

const bulkPaymentSchema = z.object({
  purchasePublicIds: z.array(z.string().min(5)).min(1),
  paymentMode: z.enum(['IMPS', 'NEFT', 'RTGS', 'UPI']),
  batchReferencePrefix: z.string().min(3).max(40),
});

const rolePermsSchema = z.object({
  permissionCodes: z.array(z.string().min(3)),
});

const supportReplySchema = z.object({
  messageBody: z.string().min(2).max(2000),
  isInternalNote: z.boolean().default(false),
  nextStatus: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_SELLER', 'RESOLVED', 'CLOSED']).optional(),
  resolutionNotes: z.string().max(2000).optional(),
  attachmentFileIds: z.array(z.string().min(4)).max(10).optional(),
});

const supportAssignSchema = z.object({
  assignedAdminPublicId: z.string().min(4).nullable(),
});

const supportUpdateSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_SELLER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  resolutionNotes: z.string().max(2000).optional(),
});

const testNotificationSchema = z.object({
  targetUserPublicId: z.string().min(4).optional(),
  title: z.string().min(2).max(160),
  body: z.string().min(2).max(1000),
  channels: z.array(z.enum(['PUSH', 'EMAIL', 'SMS'])).min(1).optional(),
});

const savedFilterSchema = z.object({
  module: z.string().min(2).max(50),
  filterName: z.string().min(2).max(80),
  filterObj: z.record(z.string(), z.unknown()),
});

const docCategoryEnum = z.enum([...ALL_DOCUMENT_CATEGORIES] as [string, ...string[]]);
const docStageEnum = z.enum([...DOCUMENT_WORKFLOW_STAGES] as [string, ...string[]]);

const updateTemplateSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  templateName: z.string().min(3).max(160).optional(),
  versionLabel: z.string().min(1).max(40).optional(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  bodyTemplate: z.string().min(10).optional(),
  fieldMapping: z.record(z.string(), z.string()).optional(),
  mandatoryFields: z.array(z.string().min(1)).optional(),
  applicableStage: docStageEnum.optional(),
  requiresSellerSignature: z.boolean().optional(),
  requiresAdminSignature: z.boolean().optional(),
});

const templateStatusSchema = z.object({
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED']),
});

const updateRuleSchema = z.object({
  triggerStage: docStageEnum.optional(),
  isEnabled: z.boolean().optional(),
  autoGenerate: z.boolean().optional(),
  requireSignature: z.boolean().optional(),
  blockingBeforeNextStage: z.boolean().optional(),
});

const triggerStageSchema = z.object({
  stage: docStageEnum,
  sellerPublicId: z.string().min(5).optional(),
  orderPublicId: z.string().min(5).optional(),
  purchasePublicId: z.string().min(5).optional(),
  paymentPublicId: z.string().min(5).optional(),
  shipmentPublicId: z.string().min(5).optional(),
  receivingReportPublicId: z.string().min(5).optional(),
  strict: z.boolean().optional(),
  forceRegenerate: z.boolean().optional(),
});

const adminGenerateDocSchema = z.object({
  templatePublicId: z.string().min(5).optional(),
  templateCode: z.string().min(3).optional(),
  documentType: z.string().min(3).optional(),
  sellerPublicId: z.string().min(5).optional(),
  orderPublicId: z.string().min(5).optional(),
  purchasePublicId: z.string().min(5).optional(),
  paymentPublicId: z.string().min(5).optional(),
  shipmentPublicId: z.string().min(5).optional(),
  receivingReportPublicId: z.string().min(5).optional(),
  fields: z.record(z.string(), z.string()).optional(),
});

const voidDocSchema = z.object({
  reason: z.string().min(5).max(500),
});

function parseFieldMappingInput(raw: unknown): Record<string, string> | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
      }
    } catch {
      throw new ApiError(400, 'INVALID_FIELD_MAPPING', 'fieldMapping must be valid JSON object');
    }
  }
  return undefined;
}

function parseMandatoryFieldsInput(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown[];
        if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
      } catch {
        throw new ApiError(400, 'INVALID_MANDATORY_FIELDS', 'mandatoryFields JSON array is invalid');
      }
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return undefined;
}

function parseBoolInput(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (raw === 'true' || raw === '1' || raw === 1) return true;
  if (raw === 'false' || raw === '0' || raw === 0) return false;
  return fallback;
}

export function createAdminOpsRoutes(
  ops: AdminOpsService,
  authMw: ReturnType<typeof createAuthMiddleware>,
  logistics?: LogisticsService,
  docAutomation?: DocumentAutomationService,
  communication?: CommunicationService,
  storage?: StorageService,
  growthAutomation?: GrowthAutomationService,
  branchAnalytics?: BranchAnalyticsService
): Router {
  const router = Router();

  // All routes require an authenticated ADMIN account
  router.use(authMw.authenticate, authMw.requireAdmin);

  // Dashboard & Global Search
  router.get(
    '/dashboard',
    asyncHandler((req, res) => {
      const data = ops.getDashboardAnalytics({
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        sellerCategory: typeof req.query.sellerCategory === 'string' ? req.query.sellerCategory : undefined,
        orderStatus: typeof req.query.orderStatus === 'string' ? req.query.orderStatus : undefined,
      });
      return sendOk(res, data);
    })
  );

  router.get(
    '/search',
    asyncHandler((req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      return sendOk(res, ops.globalSearch(q));
    })
  );

  // Seller Directory & 360 Detail
  router.get(
    '/sellers',
    authMw.requirePermission('sellers:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listSellersDirectory(pagination, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        kycStatus: typeof req.query.kycStatus === 'string' ? req.query.kycStatus : undefined,
        accountStatus: typeof req.query.accountStatus === 'string' ? req.query.accountStatus : undefined,
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
      });
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.get(
    '/sellers/:sellerPublicId',
    authMw.requirePermission('sellers:read'),
    asyncHandler((req, res) => {
      return sendOk(res, ops.getSellerDetail360(String(req.params.sellerPublicId)));
    })
  );

  router.patch(
    '/sellers/:sellerPublicId',
    authMw.requirePermission('sellers:manage'),
    validateBody(sellerAdminUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.updateSellerByAdmin(req.auth!.userId, String(req.params.sellerPublicId), req.body));
    })
  );

  router.post(
    '/sellers/:sellerPublicId/notes',
    authMw.requirePermission('sellers:read'),
    validateBody(noteSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.addInternalNote(req.auth!.userId, 'SELLER', String(req.params.sellerPublicId), req.body.noteBody, req.body.isPinned)
      );
    })
  );

  router.get(
    '/sellers/:sellerPublicId/bank-accounts/:bankPublicId/reveal',
    authMw.requirePermission('payments:manage'),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.revealBankAccount(
          req.auth!.userId,
          String(req.params.sellerPublicId),
          String(req.params.bankPublicId)
        )
      );
    })
  );

  // KYC Verification Workspace
  router.get(
    '/kyc',
    authMw.requirePermission('kyc:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total, statusCounts } = ops.listKycQueue(pagination, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        sellerCategory: typeof req.query.sellerCategory === 'string' ? req.query.sellerCategory : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        statusCounts,
      });
    })
  );

  router.get(
    '/kyc/:kycPublicId',
    authMw.requirePermission('kyc:read'),
    asyncHandler((req, res) => {
      return sendOk(res, ops.getKycDetail(String(req.params.kycPublicId)));
    })
  );

  router.post(
    '/kyc/:kycPublicId/review',
    authMw.requirePermission('kyc:review'),
    validateBody(kycReviewExtendedSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.reviewKycExtended(req.auth!.userId, String(req.params.kycPublicId), req.body));
    })
  );

  router.post(
    '/kyc/:kycPublicId/documents/:docPublicId/review',
    authMw.requirePermission('kyc:review'),
    validateBody(kycDocumentReviewSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.reviewKycDocument(
          req.auth!.userId,
          String(req.params.kycPublicId),
          String(req.params.docPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/kyc/:kycPublicId/notes',
    authMw.requirePermission('kyc:read'),
    validateBody(noteSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.addInternalNote(req.auth!.userId, 'KYC', String(req.params.kycPublicId), req.body.noteBody, req.body.isPinned)
      );
    })
  );

  // Orders Management
  router.get(
    '/orders',
    authMw.requirePermission('orders:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listOrdersAdmin(pagination, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        sellerCategory: typeof req.query.sellerCategory === 'string' ? req.query.sellerCategory : undefined,
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        brandPublicId: typeof req.query.brandPublicId === 'string' ? req.query.brandPublicId : undefined,
        modelPublicId: typeof req.query.modelPublicId === 'string' ? req.query.modelPublicId : undefined,
        minValuePaise: typeof req.query.minValuePaise === 'string' && req.query.minValuePaise !== '' ? Number(req.query.minValuePaise) : undefined,
        maxValuePaise: typeof req.query.maxValuePaise === 'string' && req.query.maxValuePaise !== '' ? Number(req.query.maxValuePaise) : undefined,
        assignedStaffPublicId: typeof req.query.assignedStaffPublicId === 'string' ? req.query.assignedStaffPublicId : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
      });
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.get(
    '/orders/:orderPublicId',
    authMw.requirePermission('orders:read'),
    asyncHandler((req, res) => {
      return sendOk(res, ops.getOrderDetailFull(String(req.params.orderPublicId)));
    })
  );

  router.patch(
    '/orders/:orderPublicId',
    authMw.requirePermission('orders:manage'),
    validateBody(orderAssignSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.assignOrderStaffAndPriority(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/transition',
    authMw.requirePermission('orders:manage'),
    validateBody(orderTransitionSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.transitionOrderStatus(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/authorize-dispatch',
    authMw.requirePermission('orders:manage'),
    validateBody(authorizeDispatchSchema),
    asyncHandler(async (req, res) => {
      return sendOk(
        res,
        await ops.authorizeDispatch(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/override-checkpoint',
    authMw.requirePermission('orders:manage'),
    validateBody(overrideCheckpointSchema),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      return sendOk(
        res,
        logistics.overrideOrderCheckpoint(req.auth!.userId, String(req.params.orderPublicId), req.body)
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/items/:itemPublicId/investigate',
    authMw.requirePermission('orders:manage'),
    validateBody(investigateItemSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.holdItemUnderInvestigation(
          req.auth!.userId,
          String(req.params.orderPublicId),
          String(req.params.itemPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/items/:itemPublicId/resolve-investigation',
    authMw.requirePermission('orders:manage'),
    validateBody(resolveInvestigationSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.resolveItemInvestigation(
          req.auth!.userId,
          String(req.params.orderPublicId),
          String(req.params.itemPublicId),
          req.body
        )
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/items/:itemPublicId/reject',
    authMw.requirePermission('orders:manage'),
    validateBody(rejectItemSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.rejectOrderItem(
          req.auth!.userId,
          String(req.params.orderPublicId),
          String(req.params.itemPublicId),
          req.body
        )
      );
    })
  );

  router.patch(
    '/rejections/:rejectionPublicId/return-tracking',
    validateBody(returnTrackingSchema),
    asyncHandler(async (req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('shipments:manage') ||
        req.auth!.permissions.includes('orders:manage');
      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing shipments:manage or orders:manage permission' },
        });
      }
      return sendOk(
        res,
        await ops.updateDeviceReturnTracking(req.auth!.userId, String(req.params.rejectionPublicId), req.body)
      );
    })
  );

  router.post(
    '/orders/:orderPublicId/notes',
    authMw.requirePermission('orders:read'),
    validateBody(noteSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.addInternalNote(req.auth!.userId, 'ORDER', String(req.params.orderPublicId), req.body.noteBody, req.body.isPinned)
      );
    })
  );

  router.post(
    '/orders/bulk-action',
    authMw.requirePermission('orders:manage'),
    validateBody(orderBulkSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.bulkUpdateOrders(req.auth!.userId, req.body));
    })
  );

  router.get(
    '/disputes',
    asyncHandler((req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('orders:read') ||
        req.auth!.permissions.includes('support:read');
      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing orders:read or support:read permission' },
        });
      }
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listDisputes(
        pagination,
        typeof req.query.status === 'string' ? req.query.status : undefined
      );
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.post(
    '/disputes/:disputePublicId/resolve',
    asyncHandler((req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('orders:manage') ||
        req.auth!.permissions.includes('support:manage');
      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing orders:manage or support:manage permission' },
        });
      }
      return validateBody(resolveDisputeSchema)(req, res, () => {
        return sendOk(res, ops.resolveDispute(req.auth!.userId, String(req.params.disputePublicId), req.body));
      });
    })
  );

  // Catalog, Devices, IMEI & Inventory
  router.get(
    '/catalog/all',
    authMw.requirePermission('catalog:manage'),
    asyncHandler((_req, res) => {
      return sendOk(res, ops.listCatalogAllAdmin());
    })
  );

  router.get(
    '/catalog/audit-history',
    authMw.requirePermission('catalog:manage'),
    asyncHandler((req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit || 60)));
      return sendOk(res, ops.listCatalogAuditHistory(limit));
    })
  );

  router.post(
    '/catalog/brands',
    authMw.requirePermission('catalog:manage'),
    validateBody(brandSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, ops.createBrand(req.body.name, req.body.slug, req.body.sortOrder, req.auth!.userId));
    })
  );

  router.patch(
    '/catalog/brands/:brandPublicId',
    authMw.requirePermission('catalog:manage'),
    validateBody(brandUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.updateBrand(req.auth!.userId, String(req.params.brandPublicId), req.body));
    })
  );

  router.post(
    '/catalog/models',
    authMw.requirePermission('catalog:manage'),
    validateBody(modelSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.createModel(
          req.body.brandPublicId,
          req.body.modelName,
          req.body.modelCode,
          req.body.releaseYear,
          req.body.is5g,
          req.auth!.userId
        )
      );
    })
  );

  router.patch(
    '/catalog/models/:modelPublicId',
    authMw.requirePermission('catalog:manage'),
    validateBody(modelUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.updateModel(req.auth!.userId, String(req.params.modelPublicId), req.body));
    })
  );

  router.post(
    '/catalog/variants',
    authMw.requirePermission('catalog:manage'),
    validateBody(variantSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.createVariant(
          req.auth!.userId,
          req.body.modelPublicId,
          req.body.ramGb,
          req.body.storageGb,
          req.body.color,
          req.body.baseProcurementPricePaise
        )
      );
    })
  );

  router.patch(
    '/catalog/variants/:variantPublicId',
    authMw.requirePermission('catalog:manage'),
    validateBody(variantUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.updateVariant(req.auth!.userId, String(req.params.variantPublicId), req.body));
    })
  );

  router.get(
    '/devices',
    authMw.requirePermission('devices:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listDevicesAdmin(pagination, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        reviewStatus: typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus : undefined,
        brandPublicId: typeof req.query.brandPublicId === 'string' ? req.query.brandPublicId : undefined,
        onlySuspicious: req.query.onlySuspicious === 'true',
      });
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.get(
    '/devices/imei-lookup',
    authMw.requirePermission('devices:read'),
    asyncHandler((req, res) => {
      const imei = typeof req.query.imei === 'string' ? req.query.imei : '';
      return sendOk(res, ops.lookupImei(imei));
    })
  );

  router.get(
    '/devices/duplicate-alerts',
    authMw.requirePermission('devices:read'),
    asyncHandler((req, res) => {
      const status = typeof req.query.status === 'string' && req.query.status !== '' ? req.query.status : undefined;
      return sendOk(res, ops.listDuplicateImeiAlerts(status));
    })
  );

  router.post(
    '/devices/duplicate-alerts/:alertPublicId/resolve',
    authMw.requirePermission('devices:verify_imei'),
    validateBody(duplicateAlertResolveSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.resolveDuplicateImeiAlert(req.auth!.userId, String(req.params.alertPublicId), req.body)
      );
    })
  );

  router.get(
    '/devices/:devicePublicId',
    authMw.requirePermission('devices:read'),
    asyncHandler((req, res) => {
      return sendOk(res, ops.getDeviceDetailAdmin(String(req.params.devicePublicId)));
    })
  );

  router.post(
    '/devices/:devicePublicId/review',
    asyncHandler((req, res) => {
      const hasAccess =
        req.auth!.isSuperAdmin ||
        req.auth!.permissions.includes('devices:verify_imei') ||
        req.auth!.permissions.includes('orders:manage');
      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: 'Missing devices:verify_imei or orders:manage permission' },
        });
      }
      return validateBody(deviceReviewSchema)(req, res, () => {
        return sendOk(
          res,
          ops.reviewDeviceAdmin(req.auth!.userId, String(req.params.devicePublicId), req.body)
        );
      });
    })
  );

  router.post(
    '/devices/:devicePublicId/imei-verifications',
    authMw.requirePermission('devices:verify_imei'),
    validateBody(manualImeiCheckSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.recordManualImeiCheck(req.auth!.userId, String(req.params.devicePublicId), req.body)
      );
    })
  );

  router.get(
    '/inventory',
    authMw.requirePermission('inventory:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const result = ops.listInventory(
        pagination,
        typeof req.query.search === 'string' ? req.query.search : undefined,
        req.auth,
        {
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          branchPublicId: typeof req.query.branchPublicId === 'string' ? req.query.branchPublicId : undefined,
          conditionGrade: typeof req.query.conditionGrade === 'string' ? req.query.conditionGrade : undefined,
        }
      );
      return sendOk(res, result.items, {
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / pagination.limit)),
        statusCounts: result.statusCounts,
        supportedStatuses: result.supportedStatuses,
        isResaleMarketplace: result.isResaleMarketplace,
        disclaimer: result.disclaimer,
      });
    })
  );

  router.get(
    '/inventory/:inventoryPublicId',
    authMw.requirePermission('inventory:read'),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendOk(res, growthAutomation.getInventoryDetail(req.auth, String(req.params.inventoryPublicId)));
    })
  );

  router.post(
    '/inventory/:inventoryPublicId/move',
    authMw.requirePermission('inventory:manage'),
    validateBody(inventoryMoveSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendOk(
        res,
        growthAutomation.moveInventoryItem(req.auth!, String(req.params.inventoryPublicId), req.body)
      );
    })
  );

  // Extended Inspections Workspace
  router.get(
    '/inspections',
    authMw.requirePermission('inspections:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listInspectionsWorkspace(
        pagination,
        typeof req.query.status === 'string' ? req.query.status : undefined
      );
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.post(
    '/inspections',
    authMw.requirePermission('inspections:write'),
    validateBody(extendedInspectionSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, ops.recordExtendedInspection(req.auth!.userId, req.body));
    })
  );

  // Price Management
  router.get(
    '/pricing',
    authMw.requirePermission('pricing:read'),
    asyncHandler((_req, res) => {
      return sendOk(res, ops.getPricingOverview());
    })
  );

  router.post(
    '/pricing/simulate',
    authMw.requirePermission('pricing:read'),
    validateBody(simulatePricingSchema),
    asyncHandler((req, res) => {
      return sendOk(res, ops.simulateIndicativeQuote(req.body));
    })
  );

  router.put(
    '/pricing/variants/:variantPublicId',
    authMw.requirePermission('pricing:manage'),
    validateBody(priceUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.updateVariantPrice(
          req.auth!.userId,
          String(req.params.variantPublicId),
          req.body.newPricePaise,
          req.body.reason,
          {
            marketReferencePaise: req.body.marketReferencePaise,
            adminAdjustmentPaise: req.body.adminAdjustmentPaise,
          }
        )
      );
    })
  );

  router.post(
    '/pricing/rules',
    authMw.requirePermission('pricing:manage'),
    validateBody(createRuleSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, ops.createPricingRule(req.auth!.userId, req.body));
    })
  );

  router.put(
    '/pricing/rules/:rulePublicId',
    authMw.requirePermission('pricing:manage'),
    validateBody(ruleUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.updatePricingRule(
          req.auth!.userId,
          String(req.params.rulePublicId),
          req.body.deductionValue,
          req.body.isActive,
          req.body.reason,
          {
            label: req.body.label,
            deductionType: req.body.deductionType,
            adjustmentDirection: req.body.adjustmentDirection,
            storageGb: req.body.storageGb,
            minBatteryPct: req.body.minBatteryPct,
            maxBatteryPct: req.body.maxBatteryPct,
            factorMatchValue: req.body.factorMatchValue,
            priority: req.body.priority,
          }
        )
      );
    })
  );

  router.post(
    '/pricing/items/:itemPublicId/override',
    authMw.requirePermission('pricing:manage'),
    validateBody(priceUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.manualOverrideItemPrice(
          req.auth!.userId,
          String(req.params.itemPublicId),
          req.body.newPricePaise,
          req.body.reason
        )
      );
    })
  );

  // Checkpoints, Couriers, Shipments & Receiving
  router.get(
    '/checkpoints',
    authMw.requirePermission('checkpoints:read'),
    asyncHandler((req, res) => {
      const includeInactive = req.query.includeInactive !== 'false';
      const branchPublicId = typeof req.query.branchPublicId === 'string' ? req.query.branchPublicId : undefined;
      return sendOk(res, ops.listCheckpointsAdmin(includeInactive, req.auth, branchPublicId));
    })
  );

  router.post(
    '/checkpoints',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(checkpointSchema),
    asyncHandler((req, res) => {
      const cleaned = { ...req.body, email: req.body.email === '' ? undefined : req.body.email };
      return sendCreated(res, ops.createCheckpoint(req.auth!.userId, cleaned));
    })
  );

  router.patch(
    '/checkpoints/:checkpointPublicId',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(checkpointUpdateSchema),
    asyncHandler((req, res) => {
      const cleaned = { ...req.body, email: req.body.email === '' ? null : req.body.email };
      return sendOk(res, ops.updateCheckpoint(req.auth!.userId, String(req.params.checkpointPublicId), cleaned));
    })
  );

  router.post(
    '/checkpoints/:checkpointPublicId/status',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(checkpointStatusSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.toggleCheckpointStatus(
          req.auth!.userId,
          String(req.params.checkpointPublicId),
          req.body.status,
          req.body.reason
        )
      );
    })
  );

  router.put(
    '/checkpoints/:checkpointPublicId/couriers',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(checkpointCouriersSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.setCheckpointCouriers(
          req.auth!.userId,
          String(req.params.checkpointPublicId),
          req.body.courierPartnerPublicIds
        )
      );
    })
  );

  router.post(
    '/checkpoints/:checkpointPublicId/serviceability',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(serviceabilitySchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.addCheckpointServiceability(String(req.params.checkpointPublicId), req.body)
      );
    })
  );

  router.post(
    '/checkpoints/:checkpointPublicId/serviceability/bulk',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(bulkServiceabilitySchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.bulkAddCheckpointServiceability(String(req.params.checkpointPublicId), req.body)
      );
    })
  );

  router.delete(
    '/checkpoints/:checkpointPublicId/serviceability/:pincode',
    authMw.requirePermission('checkpoints:manage'),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.deleteCheckpointServiceability(String(req.params.checkpointPublicId), String(req.params.pincode))
      );
    })
  );

  router.get(
    '/couriers',
    authMw.requirePermission('checkpoints:read'),
    asyncHandler((req, res) => {
      const includeInactive = req.query.includeInactive !== 'false';
      return sendOk(res, ops.listCouriersAdmin(includeInactive));
    })
  );

  router.post(
    '/couriers',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(courierCreateSchema),
    asyncHandler((req, res) => {
      const cleaned = { ...req.body, contactEmail: req.body.contactEmail === '' ? undefined : req.body.contactEmail };
      return sendCreated(res, ops.createCourierPartner(req.auth!.userId, cleaned));
    })
  );

  router.patch(
    '/couriers/:courierPublicId',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(courierUpdateSchema),
    asyncHandler((req, res) => {
      const cleaned = { ...req.body, contactEmail: req.body.contactEmail === '' ? null : req.body.contactEmail };
      return sendOk(res, ops.updateCourierPartner(req.auth!.userId, String(req.params.courierPublicId), cleaned));
    })
  );

  router.post(
    '/couriers/:courierPublicId/serviceability',
    authMw.requirePermission('checkpoints:manage'),
    validateBody(courierServiceabilitySchema),
    asyncHandler((req, res) => {
      return sendCreated(res, ops.addCourierServiceability(String(req.params.courierPublicId), req.body));
    })
  );

  router.delete(
    '/couriers/:courierPublicId/serviceability/:pincode',
    authMw.requirePermission('checkpoints:manage'),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.deleteCourierServiceability(String(req.params.courierPublicId), String(req.params.pincode))
      );
    })
  );

  router.get(
    '/shipments',
    authMw.requirePermission('shipments:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listShipmentsAdmin(
        pagination,
        typeof req.query.status === 'string' ? req.query.status : undefined,
        {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          checkpointPublicId: typeof req.query.checkpointPublicId === 'string' ? req.query.checkpointPublicId : undefined,
          courierPublicId: typeof req.query.courierPublicId === 'string' ? req.query.courierPublicId : undefined,
        }
      );
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.post(
    '/shipments/:shipmentPublicId/status',
    authMw.requirePermission('shipments:manage'),
    validateBody(shipmentStatusUpdateSchema),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      return sendOk(
        res,
        logistics.updateShipmentStatus(req.auth!.userId, 'ADMIN', String(req.params.shipmentPublicId), req.body)
      );
    })
  );

  router.get(
    '/receiving/lookup',
    authMw.requirePermission('shipments:read'),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      return sendOk(res, logistics.lookupForReceiving(q));
    })
  );

  router.get(
    '/receiving/reports',
    authMw.requirePermission('shipments:read'),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      const pagination = parsePagination(req.query);
      const cp = typeof req.query.checkpointPublicId === 'string' ? req.query.checkpointPublicId : undefined;
      const { items, total } = logistics.listReceivingReports(pagination, cp);
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.get(
    '/receiving/reports/:reportPublicId',
    authMw.requirePermission('shipments:read'),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      return sendOk(res, logistics.getReceivingReport(String(req.params.reportPublicId)));
    })
  );

  router.get(
    '/receiving/reports/:reportPublicId/pdf',
    authMw.requirePermission('shipments:read'),
    asyncHandler((req, res) => {
      if (!logistics) throw new ApiError(500, 'LOGISTICS_UNAVAILABLE', 'Logistics service not initialized');
      const { filename, buffer } = logistics.buildReceivingReportPdfBuffer(String(req.params.reportPublicId));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(buffer);
    })
  );

  // Purchases, Payments & Documents
  router.get(
    '/purchases',
    authMw.requirePermission('purchases:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total, readyForApproval } = ops.listPurchasesAdmin(
        pagination,
        typeof req.query.filter === 'string' ? req.query.filter : undefined
      );
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        readyForApproval,
      });
    })
  );

  router.get(
    '/payments',
    authMw.requirePermission('payments:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total, paymentQueue } = ops.listPaymentsAdmin(
        pagination,
        typeof req.query.status === 'string' ? req.query.status : undefined
      );
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        paymentQueue,
      });
    })
  );

  router.post(
    '/payments/bulk',
    authMw.requirePermission('payments:manage'),
    validateBody(bulkPaymentSchema),
    asyncHandler((req, res) => {
      return sendCreated(res, ops.processBulkPayments(req.auth!.userId, req.body));
    })
  );

  router.post(
    '/payments/:paymentPublicId/status',
    authMw.requirePermission('payments:manage'),
    validateBody(paymentStatusSchema),
    asyncHandler(async (req, res) => {
      return sendOk(res, await ops.updatePaymentStatus(req.auth!.userId, String(req.params.paymentPublicId), req.body));
    })
  );

  // Legal Document Templates, Stage Triggers, & Generated Documents Vault
  router.get(
    '/documents/templates',
    authMw.requirePermission('documents:read'),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const items = docAutomation.listTemplates({
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        templateCode: typeof req.query.templateCode === 'string' ? req.query.templateCode : undefined,
      });
      return sendOk(res, items);
    })
  );

  router.post(
    '/documents/templates',
    authMw.requirePermission('documents:generate'),
    templateUpload.single('file'),
    asyncHandler(async (req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const reqWithFile = req as Request & { file?: { buffer: Buffer; originalname: string } };
      const body = (req.body || {}) as Record<string, unknown>;

      const templateCode = String(body.templateCode || '').trim();
      const templateName = String(body.templateName || body.title || '').trim();
      const title = String(body.title || templateName).trim();
      const categoryRaw = String(body.documentCategory || '').trim();

      if (!templateCode || templateCode.length < 3) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'templateCode (min 3 chars) is required');
      }
      if (!templateName || templateName.length < 3) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'templateName (min 3 chars) is required');
      }
      const parsedCategory = docCategoryEnum.safeParse(categoryRaw);
      if (!parsedCategory.success) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Invalid documentCategory: ${categoryRaw}`);
      }

      const stageRaw = body.applicableStage ? String(body.applicableStage) : 'MANUAL';
      const parsedStage = docStageEnum.safeParse(stageRaw);
      if (!parsedStage.success) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Invalid applicableStage: ${stageRaw}`);
      }

      const effectiveDate = body.effectiveDate ? String(body.effectiveDate).trim() : new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'effectiveDate must be YYYY-MM-DD');
      }

      const result = await docAutomation.createOrUploadTemplate(req.auth!.userId, {
        templateCode,
        templateName,
        documentType: parsedCategory.data as CanonicalDocumentType,
        versionLabel: body.versionLabel ? String(body.versionLabel).trim() : undefined,
        effectiveDate,
        applicableStage: parsedStage.data as DocumentWorkflowStage,
        status:
          body.status === 'ACTIVE' || body.status === 'INACTIVE' || body.status === 'DRAFT'
            ? body.status
            : 'ACTIVE',
        bodyTemplate: typeof body.bodyTemplate === 'string' ? body.bodyTemplate : undefined,
        fieldMapping: parseFieldMappingInput(body.fieldMapping),
        mandatoryFields: parseMandatoryFieldsInput(body.mandatoryFields),
        requiresSellerSignature: parseBoolInput(body.requiresSellerSignature, true),
        requiresAdminSignature: parseBoolInput(body.requiresAdminSignature, false),
        fileBuffer: reqWithFile.file?.buffer,
        originalFilename: reqWithFile.file?.originalname,
      });

      return sendCreated(res, result);
    })
  );

  router.get(
    '/documents/templates/:templatePublicId',
    authMw.requirePermission('documents:read'),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(res, docAutomation.getTemplateDetail(String(req.params.templatePublicId)));
    })
  );

  router.patch(
    '/documents/templates/:templatePublicId',
    authMw.requirePermission('documents:generate'),
    validateBody(updateTemplateSchema),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(
        res,
        docAutomation.updateTemplateMapping(req.auth!.userId, String(req.params.templatePublicId), {
          ...req.body,
          templateName: req.body.templateName || req.body.title,
          applicableStage: req.body.applicableStage as DocumentWorkflowStage | undefined,
        })
      );
    })
  );

  router.post(
    '/documents/templates/:templatePublicId/status',
    authMw.requirePermission('documents:generate'),
    validateBody(templateStatusSchema),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(
        res,
        docAutomation.toggleTemplateStatus(req.auth!.userId, String(req.params.templatePublicId), req.body.status)
      );
    })
  );

  router.post(
    '/documents/templates/:templatePublicId/test-sample',
    authMw.requirePermission('documents:generate'),
    asyncHandler(async (req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const body = (req.body || {}) as {
        sellerPublicId?: string;
        orderPublicId?: string;
        purchasePublicId?: string;
        fields?: Record<string, string>;
        returnPdf?: boolean;
      };
      const generated = await docAutomation.generateDocument(req.auth!.userId, {
        templatePublicId: String(req.params.templatePublicId),
        sellerPublicId: body.sellerPublicId,
        orderPublicId: body.orderPublicId,
        purchasePublicId: body.purchasePublicId,
        fields: body.fields,
        allowInactiveTemplateForSample: true,
        isSample: true,
      });

      if ('pdfBase64' in generated) {
        const buffer = Buffer.from(generated.pdfBase64, 'base64');
        if (body.returnPdf) {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `attachment; filename="SAMPLE-${generated.documentNumber}.pdf"`);
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).send(buffer);
        }

        return sendOk(res, {
          ...generated,
          pdfSizeBytes: generated.pdfByteLength,
        });
      }

      const pdfRes = await docAutomation.getDocumentPdfForActor(generated.publicId, req.auth!);
      if (body.returnPdf) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="SAMPLE-${pdfRes.filename}"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(pdfRes.buffer);
      }

      return sendOk(res, {
        ...generated,
        pdfBase64: pdfRes.buffer.toString('base64'),
        pdfSizeBytes: pdfRes.buffer.length,
      });
    })
  );

  router.get(
    '/documents/templates/:templatePublicId/source-download',
    authMw.requirePermission('documents:read'),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const file = docAutomation.getTemplateSourceFileBuffer(String(req.params.templatePublicId));
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(file.buffer);
    })
  );

  router.get(
    '/documents/rules',
    authMw.requirePermission('documents:read'),
    asyncHandler((_req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(res, docAutomation.listGenerationRules());
    })
  );

  router.patch(
    '/documents/rules/:ruleCode',
    authMw.requirePermission('documents:generate'),
    validateBody(updateRuleSchema),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(
        res,
        docAutomation.updateGenerationRule(req.auth!.userId, String(req.params.ruleCode), {
          ...req.body,
          triggerStage: req.body.triggerStage as DocumentWorkflowStage | undefined,
        })
      );
    })
  );

  router.post(
    '/documents/trigger-stage',
    authMw.requirePermission('documents:generate'),
    validateBody(triggerStageSchema),
    asyncHandler(async (req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      const result = await docAutomation.triggerStageDocuments(
        req.auth!.userId,
        req.body.stage as DocumentWorkflowStage,
        {
          sellerPublicId: req.body.sellerPublicId,
          orderPublicId: req.body.orderPublicId,
          purchasePublicId: req.body.purchasePublicId,
          paymentPublicId: req.body.paymentPublicId,
          shipmentPublicId: req.body.shipmentPublicId,
          receivingReportPublicId: req.body.receivingReportPublicId,
        },
        {
          automatic: false,
          strict: Boolean(req.body.strict),
          forceRegenerate: Boolean(req.body.forceRegenerate),
        }
      );
      return sendOk(res, result);
    })
  );

  router.post(
    '/documents/generate',
    authMw.requirePermission('documents:generate'),
    validateBody(adminGenerateDocSchema),
    asyncHandler(async (req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendCreated(res, await docAutomation.generateDocument(req.auth!.userId, req.body));
    })
  );

  router.get(
    '/documents',
    authMw.requirePermission('documents:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total, templates } = ops.listDocumentsAdmin(pagination, {
        documentType: typeof req.query.documentType === 'string' ? req.query.documentType : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        sellerPublicId: typeof req.query.sellerPublicId === 'string' ? req.query.sellerPublicId : undefined,
        orderPublicId: typeof req.query.orderPublicId === 'string' ? req.query.orderPublicId : undefined,
      });
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        templates,
      });
    })
  );

  router.get(
    '/documents/:documentPublicId',
    authMw.requirePermission('documents:read'),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(res, docAutomation.getDocumentDetailFull(String(req.params.documentPublicId), req.auth!));
    })
  );

  router.post(
    '/documents/:documentPublicId/void',
    authMw.requirePermission('documents:generate'),
    validateBody(voidDocSchema),
    asyncHandler((req, res) => {
      if (!docAutomation) throw new ApiError(500, 'DOC_SERVICE_UNAVAILABLE', 'Document automation unavailable');
      return sendOk(res, docAutomation.voidDocument(req.auth!.userId, String(req.params.documentPublicId), req.body.reason));
    })
  );

  // Staff, Permissions, Support, Reports, Saved Filters
  router.get(
    '/staff',
    authMw.requirePermission('admin:roles'),
    asyncHandler((_req, res) => {
      return sendOk(res, ops.listStaffUsers());
    })
  );

  router.get(
    '/permissions',
    authMw.requirePermission('admin:roles'),
    asyncHandler((_req, res) => {
      return sendOk(res, ops.listPermissionsCatalog());
    })
  );

  router.put(
    '/roles/:roleCode/permissions',
    authMw.requirePermission('admin:roles'),
    validateBody(rolePermsSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.updateRolePermissions(req.auth!.userId, String(req.params.roleCode), req.body.permissionCodes)
      );
    })
  );

  router.get(
    '/support',
    authMw.requirePermission('support:read'),
    asyncHandler((req, res) => {
      const pagination = parsePagination(req.query);
      const { items, total } = ops.listSupportTicketsAdmin(pagination, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
        assignedAdminPublicId: typeof req.query.assignedAdminPublicId === 'string' ? req.query.assignedAdminPublicId : undefined,
        orderPublicId: typeof req.query.orderPublicId === 'string' ? req.query.orderPublicId : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      return sendPaginated(res, items, total, pagination);
    })
  );

  router.patch(
    '/support/:ticketPublicId/assign',
    authMw.requirePermission('support:manage'),
    validateBody(supportAssignSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.assignSupportTicket(
          req.auth!.userId,
          String(req.params.ticketPublicId),
          req.body.assignedAdminPublicId
        )
      );
    })
  );

  router.patch(
    '/support/:ticketPublicId',
    authMw.requirePermission('support:manage'),
    validateBody(supportUpdateSchema),
    asyncHandler((req, res) => {
      return sendOk(
        res,
        ops.updateSupportTicketAdmin(req.auth!.userId, String(req.params.ticketPublicId), req.body)
      );
    })
  );

  router.get(
    '/support/:ticketPublicId',
    authMw.requirePermission('support:read'),
    asyncHandler((req, res) => {
      return sendOk(res, ops.getTicketMessages(String(req.params.ticketPublicId)));
    })
  );

  router.post(
    '/support/:ticketPublicId/reply',
    authMw.requirePermission('support:manage'),
    validateBody(supportReplySchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.replySupportTicket(
          req.auth!.userId,
          String(req.params.ticketPublicId),
          req.body.messageBody,
          req.body.isInternalNote,
          req.body.nextStatus,
          req.body.attachmentFileIds,
          req.body.resolutionNotes
        )
      );
    })
  );

  router.post(
    '/support/:ticketPublicId/attachments',
    authMw.requirePermission('support:manage'),
    templateUpload.single('file'),
    asyncHandler((req, res) => {
      if (!communication || !storage) {
        throw new ApiError(500, 'COMM_SERVICE_UNAVAILABLE', 'Communication or storage service unavailable');
      }
      if (!req.file) {
        throw new ApiError(400, 'FILE_REQUIRED', 'Multipart attachment file is required');
      }
      return sendCreated(
        res,
        communication.uploadTicketAttachment(
          storage,
          { userId: req.auth!.userId, isAdmin: true },
          String(req.params.ticketPublicId),
          req.file
        )
      );
    })
  );

  router.get(
    '/support/:ticketPublicId/attachments/:filePublicId/download',
    authMw.requirePermission('support:read'),
    asyncHandler((req, res) => {
      if (!communication || !storage) {
        throw new ApiError(500, 'COMM_SERVICE_UNAVAILABLE', 'Communication or storage service unavailable');
      }
      const att = communication.getAuthorizedAttachmentDownload(
        storage,
        String(req.params.ticketPublicId),
        String(req.params.filePublicId),
        { userId: req.auth!.userId, isAdmin: true }
      );
      res.setHeader('Content-Type', att.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${att.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(att.buffer);
    })
  );

  router.get(
    '/notifications/providers-status',
    authMw.requirePermission('support:read'),
    asyncHandler((_req, res) => {
      if (!communication) {
        throw new ApiError(500, 'COMM_SERVICE_UNAVAILABLE', 'Communication service unavailable');
      }
      return sendOk(res, communication.getProviderStatusSafe());
    })
  );

  router.get(
    '/notifications/deliveries',
    authMw.requirePermission('support:read'),
    asyncHandler((req, res) => {
      if (!communication) {
        throw new ApiError(500, 'COMM_SERVICE_UNAVAILABLE', 'Communication service unavailable');
      }
      const pagination = parsePagination(req.query);
      const { items, total, summary } = communication.listDeliveryLogs(pagination, {
        channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
        userPublicId: typeof req.query.userPublicId === 'string' ? req.query.userPublicId : undefined,
      });
      return sendOk(res, items, {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
        summary,
      });
    })
  );

  router.post(
    '/notifications/test-dispatch',
    authMw.requirePermission('admin:settings'),
    validateBody(testNotificationSchema),
    asyncHandler(async (req, res) => {
      if (!communication) {
        throw new ApiError(500, 'COMM_SERVICE_UNAVAILABLE', 'Communication service unavailable');
      }
      return sendCreated(res, await communication.sendAdminTestNotification(req.auth!.userId, req.body));
    })
  );

  router.get(
    '/saved-filters',
    asyncHandler((req, res) => {
      const mod = typeof req.query.module === 'string' ? req.query.module : undefined;
      return sendOk(res, ops.listSavedFilters(req.auth!.adminUserId!, mod));
    })
  );

  router.post(
    '/saved-filters',
    validateBody(savedFilterSchema),
    asyncHandler((req, res) => {
      return sendCreated(
        res,
        ops.createSavedFilter(req.auth!.adminUserId!, req.body.module, req.body.filterName, req.body.filterObj)
      );
    })
  );

  router.delete(
    '/saved-filters/:filterPublicId',
    asyncHandler((req, res) => {
      return sendOk(res, ops.deleteSavedFilter(req.auth!.adminUserId!, String(req.params.filterPublicId)));
    })
  );

  router.get(
    '/reports/logistics',
    authMw.requirePermission('reports:read'),
    asyncHandler((req, res) => {
      const data = ops.getLogisticsReports({
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        checkpointPublicId: typeof req.query.checkpointPublicId === 'string' ? req.query.checkpointPublicId : undefined,
        courierPublicId: typeof req.query.courierPublicId === 'string' ? req.query.courierPublicId : undefined,
      });
      return sendOk(res, data);
    })
  );

  router.get(
    '/reports/export',
    authMw.requirePermission('reports:read'),
    asyncHandler((req, res) => {
      const dsRaw = String(req.query.dataset || 'orders');
      const allowed = new Set([
        'sellers',
        'orders',
        'purchases',
        'payments',
        'inventory',
        'checkpoint_receipts',
        'daily_arrivals',
        'pending_shipments',
        'delayed_shipments',
        'capacity_utilization',
        'courier_performance',
      ]);
      if (!allowed.has(dsRaw)) {
        throw new ApiError(400, 'INVALID_EXPORT_DATASET', `Unsupported report export dataset: ${dsRaw}`);
      }
      const { filename, csv } = ops.exportDatasetCsv(
        dsRaw as Parameters<AdminOpsService['exportDatasetCsv']>[0]
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(csv);
    })
  );

  // =========================================================================
  // PHASE 11: LOYALTY, REFERRALS & PROMOTIONAL CAMPAIGNS
  // =========================================================================
  router.get(
    '/loyalty',
    authMw.requirePermission('loyalty:read'),
    asyncHandler((_req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendOk(res, growthAutomation.listLoyaltyOverviewAdmin());
    })
  );

  router.post(
    '/loyalty/campaigns',
    authMw.requirePermission('loyalty:manage'),
    validateBody(loyaltyCampaignSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendCreated(res, growthAutomation.createCampaign(req.auth!.userId, req.body));
    })
  );

  router.patch(
    '/loyalty/campaigns/:campaignPublicId',
    authMw.requirePermission('loyalty:manage'),
    validateBody(loyaltyCampaignUpdateSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendOk(
        res,
        growthAutomation.updateCampaign(req.auth!.userId, String(req.params.campaignPublicId), req.body)
      );
    })
  );

  router.post(
    '/loyalty/rewards',
    authMw.requirePermission('loyalty:manage'),
    validateBody(manualLoyaltyRewardSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendCreated(res, growthAutomation.grantManualLoyaltyReward(req.auth!.userId, req.body));
    })
  );

  router.patch(
    '/loyalty/rewards/:rewardPublicId/status',
    authMw.requirePermission('loyalty:manage'),
    validateBody(loyaltyRewardStatusSchema),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      return sendOk(
        res,
        growthAutomation.updateLoyaltyRewardStatus(
          req.auth!.userId,
          String(req.params.rewardPublicId),
          req.body.status,
          req.body.notes
        )
      );
    })
  );

  // =========================================================================
  // PHASE 11: BULK SELLER HUB & SELLER-WISE REPORTS
  // =========================================================================
  router.get(
    '/bulk-sellers/dashboard',
    authMw.requirePermission('orders:read'),
    asyncHandler((req, res) => {
      if (!growthAutomation) {
        throw new ApiError(500, 'GROWTH_SERVICE_UNAVAILABLE', 'Growth automation service is not initialized');
      }
      const branchPublicId = typeof req.query.branchPublicId === 'string' ? req.query.branchPublicId : undefined;
      return sendOk(res, growthAutomation.getBulkSellerDashboardAdmin(req.auth, branchPublicId));
    })
  );

  router.post(
    '/bulk-sellers/orders/:orderPublicId/bulk-offers',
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

  // =========================================================================
  // PHASE 11: REAL SQL GROWTH ANALYTICS
  // =========================================================================
  router.get(
    '/analytics/growth',
    authMw.requirePermission('reports:read'),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      return sendOk(
        res,
        branchAnalytics.getGrowthAnalytics(req.auth, {
          branchPublicId: typeof req.query.branchPublicId === 'string' ? req.query.branchPublicId : undefined,
          dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
          dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        })
      );
    })
  );

  // =========================================================================
  // PHASE 11: MULTI-BRANCH MANAGEMENT & BRANCH-SCOPED PERMISSIONS
  // =========================================================================
  router.get(
    '/branches',
    authMw.requirePermission('branches:read'),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      const includeInactive = req.query.includeInactive !== 'false';
      return sendOk(res, branchAnalytics.listBranches(req.auth, includeInactive));
    })
  );

  router.post(
    '/branches',
    authMw.requirePermission('branches:manage'),
    validateBody(branchCreateSchema),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      const cleaned = {
        ...req.body,
        email: req.body.email === '' ? undefined : req.body.email,
      };
      return sendCreated(res, branchAnalytics.createBranch(req.auth!.userId, cleaned));
    })
  );

  router.patch(
    '/branches/:branchPublicId',
    authMw.requirePermission('branches:manage'),
    validateBody(branchUpdateSchema),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      const cleaned = {
        ...req.body,
        email: req.body.email === '' ? undefined : req.body.email,
      };
      return sendOk(
        res,
        branchAnalytics.updateBranch(req.auth!.userId, String(req.params.branchPublicId), cleaned)
      );
    })
  );

  router.get(
    '/branches/:branchPublicId/overview',
    authMw.requirePermission('branches:read'),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      return sendOk(
        res,
        branchAnalytics.getBranchOverview(req.auth, String(req.params.branchPublicId))
      );
    })
  );

  router.post(
    '/branches/:branchPublicId/staff',
    authMw.requirePermission('branches:manage'),
    validateBody(assignBranchStaffSchema),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      return sendCreated(
        res,
        branchAnalytics.assignStaffToBranch(req.auth!.userId, String(req.params.branchPublicId), req.body)
      );
    })
  );

  router.delete(
    '/branches/:branchPublicId/staff/:staffPublicId',
    authMw.requirePermission('branches:manage'),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      return sendOk(
        res,
        branchAnalytics.removeStaffFromBranch(
          req.auth!.userId,
          String(req.params.branchPublicId),
          String(req.params.staffPublicId)
        )
      );
    })
  );

  router.patch(
    '/staff/:staffPublicId/branch-scope',
    authMw.requirePermission('branches:manage'),
    validateBody(staffBranchScopeSchema),
    asyncHandler((req, res) => {
      if (!branchAnalytics) {
        throw new ApiError(500, 'BRANCH_ANALYTICS_UNAVAILABLE', 'Branch analytics service is not initialized');
      }
      return sendOk(
        res,
        branchAnalytics.setStaffBranchScope(
          req.auth!.userId,
          String(req.params.staffPublicId),
          req.body.restrictToAssignedBranches
        )
      );
    })
  );

  return router;
}
