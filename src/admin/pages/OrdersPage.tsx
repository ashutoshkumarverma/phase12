import { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthorizedCsv,
  formatDateTime,
  formatInrFromPaise,
} from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Drawer,
  FileUploader,
  Input,
  Modal,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

interface OrderRow {
  publicId: string;
  orderNumber: string;
  sellerPublicId: string;
  sellerName: string;
  sellerCategory: string;
  orderType: string;
  fulfillmentMode: string;
  totalDeclaredDevices: number;
  expectedTotalPaise: number;
  sellerExpectedTotalPaise?: number | null;
  finalApprovedTotalPaise: number | null;
  location: string | null;
  createdAt: string;
  status: string;
  priority: string;
  assignedStaffPublicId: string | null;
  assignedStaffCode: string;
}

interface OrderDetailFull {
  order: {
    publicId: string;
    orderNumber: string;
    sellerPublicId: string;
    sellerName: string;
    sellerCategory: string;
    sellerKycStatus: string;
    sellerMobile: string;
    sellerEmail: string | null;
    orderType: string;
    fulfillmentMode: string;
    status: string;
    priority: string;
    version: number;
    totalDeclaredDevices: number;
    expectedTotalPaise: number;
    sellerExpectedTotalPaise?: number | null;
    finalApprovedTotalPaise: number | null;
    sellerNotes: string | null;
    submittedAt: string;
    dispatchAuthorizedAt?: string | null;
    closedAt?: string | null;
    cancelledAt?: string | null;
    cancellationReason?: string | null;
    assignedStaffPublicId: string | null;
    assignedStaffCode: string | null;
    verificationStaffPublicId?: string | null;
    verificationStaffCode?: string | null;
    purchaseExecutivePublicId?: string | null;
    purchaseExecutiveCode?: string | null;
    inspectorStaffPublicId?: string | null;
    inspectorStaffCode?: string | null;
    accountsStaffPublicId?: string | null;
    accountsStaffCode?: string | null;
    checkpointPublicId: string | null;
    checkpointCode?: string | null;
    checkpointName: string | null;
    checkpointCity: string | null;
    checkpointState?: string | null;
    checkpointPincode?: string | null;
    checkpointPhone?: string | null;
    checkpointOperatingHours?: string | null;
    checkpointConfirmedAt?: string | null;
  };
  items: Array<{
    itemPublicId: string;
    devicePublicId: string;
    brandName: string;
    modelName: string;
    ramGb: number;
    storageGb: number;
    color: string;
    basePricePaise: number;
    imei1: string;
    imei2: string | null;
    serialNumber?: string | null;
    networkCompatibility?: string | null;
    purchaseDate?: string | null;
    originalPurchasePricePaise?: number | null;
    deviceExpectedPricePaise?: number | null;
    ocrExtractedImei1?: string | null;
    ocrConfirmedBySeller?: number;
    reviewStatus?: string | null;
    reviewRemarks?: string | null;
    isSuspicious?: number;
    suspiciousReason?: string | null;
    declaredConditionGrade: string;
    boxAvailable: number;
    billAvailable: number;
    chargerAvailable: number;
    screenCondition: string | null;
    bodyCondition: string | null;
    displayCondition?: string | null;
    touchCondition?: string | null;
    batteryCondition?: string | null;
    bodyGrade?: string | null;
    backGlassCondition?: string | null;
    waterDamage?: number | null;
    repairHistory?: string | null;
    additionalRemarks?: string | null;
    declaredBatteryPct: number | null;
    powerOn: number | null;
    icloudFrpClear: number | null;
    itemStatus: string;
    version?: number;
    rejectionReason?: string | null;
    investigationReason?: string | null;
    initialQuotePaise: number;
    sellerExpectedPricePaise?: number | null;
    currentOfferPaise: number;
    approvedPricePaise: number | null;
    purchasedFinalPricePaise?: number | null;
    purchasedNetPayablePaise?: number | null;
    purchasePublicId?: string | null;
    purchaseNumber?: string | null;
    purchaseStatus?: string | null;
    paidAmountPaise?: number | null;
  }>;
  photos: Array<{
    publicId: string;
    devicePublicId: string;
    imageType: string;
    originalFilename: string;
    signedUrl: string;
  }>;
  kyc: {
    publicId: string;
    kycMethod: string;
    verificationReference: string;
    status: string;
    verifiedAt: string | null;
  } | null;
  offers: Array<{
    offerPublicId: string;
    itemPublicId: string;
    offerRound: number;
    offerStage: string;
    offeredAmountPaise: number;
    validUntil: string | null;
    status: string;
    remarks: string | null;
    pricingBreakdown?: {
      basePricePaise?: number;
      totalDeductionsPaise?: number;
      recommendedFinalOfferPaise?: number;
      deductions?: Array<{ ruleKey: string; label: string; amountPaise: number }>;
    } | null;
    createdAt: string;
  }>;
  clarifications?: Array<{
    publicId: string;
    offerPublicId: string;
    itemPublicId: string;
    question: string;
    responseText: string | null;
    status: string;
    respondedAt: string | null;
    createdAt: string;
  }>;
  inspections: Array<{
    publicId: string;
    itemPublicId: string;
    inspectionStage: string;
    physicalGrade: string;
    verifiedImei1?: string | null;
    verifiedImei2?: string | null;
    componentResults?: Record<string, string>;
    photos?: Array<{ filePublicId: string; signedUrl: string }>;
    imeiMatched: number;
    lockCheckPassed: number;
    batteryHealthPct: number | null;
    displayStatus: string | null;
    cameraStatus: string | null;
    networkStatus: string | null;
    repairHistoryNotes: string | null;
    isSuspicious: number;
    suspiciousReason: string | null;
    recommendedDeductionPaise: number;
    recommendedPricePaise: number;
    status: string;
    notes: string | null;
    inspectedAt: string;
  }>;
  logistics: {
    shipments: Array<{
      publicId: string;
      shipmentNumber: string;
      shipmentMode: string;
      awbNumber: string | null;
      trackingUrl: string | null;
      status: string;
      originLabel?: string | null;
      originPincode?: string | null;
      destinationLabel?: string | null;
      destinationPincode?: string | null;
      packageCount?: number | null;
      deviceCount?: number | null;
      expectedDeliveryAt?: string | null;
      actualDeliveryAt?: string | null;
      dispatchedAt: string | null;
      deliveredAt: string | null;
      checkpointName: string | null;
      courierName?: string | null;
      itemPublicIdsCsv?: string | null;
    }>;
    receivingRecords: Array<{
      publicId: string;
      itemPublicId: string;
      packageSealIntact: number;
      physicalMatch: number;
      receivedAt: string;
      notes: string | null;
      checkpointName: string;
    }>;
    checkpointOverrideHistory?: Array<{
      publicId: string;
      previousCheckpointCode: string | null;
      previousCheckpointName: string | null;
      newCheckpointCode: string | null;
      newCheckpointName: string | null;
      overriddenByCode: string | null;
      reason: string;
      createdAt: string;
    }>;
  };
  purchase: {
    publicId: string;
    purchaseNumber: string;
    totalItems: number;
    totalAmountPaise: number;
    status: string;
    approvedAt: string;
    completedAt: string | null;
  } | null;
  purchases?: Array<{
    publicId: string;
    purchaseNumber: string;
    totalItems: number;
    totalAmountPaise: number;
    status: string;
    approvedAt: string;
    completedAt: string | null;
  }>;
  payments: Array<{
    publicId: string;
    paymentReference: string;
    purchaseNumber?: string;
    paymentMode: string;
    amountPaise: number;
    status: string;
    paidAt: string | null;
  }>;
  documents: Array<{
    publicId: string;
    documentNumber: string;
    documentType: string;
    status: string;
    generatedAt: string;
  }>;
  deviceRejections?: Array<{
    publicId: string;
    itemPublicId: string;
    rejectionReason: string;
    returnRequired: boolean;
    returnCourierName: string | null;
    returnAwbNumber: string | null;
    returnTrackingUrl: string | null;
    returnStatus: string;
    closureStatus: string;
    evidencePhotos?: Array<{ filePublicId: string; signedUrl: string }>;
    notifiedAt: string | null;
    closedAt: string | null;
    createdAt: string;
  }>;
  disputes?: Array<{
    publicId: string;
    itemPublicId: string | null;
    disputeType: string;
    reason: string;
    status: string;
    resolutionNotes: string | null;
    ticketPublicId: string | null;
    ticketNumber: string | null;
    resolvedAt: string | null;
    createdAt: string;
  }>;
  assignmentHistory?: Array<{
    publicId: string;
    assignmentRole: string;
    previousStaffCode: string | null;
    newStaffCode: string | null;
    assignedByCode: string | null;
    reason: string | null;
    createdAt: string;
  }>;
  timeline: Array<{
    fromStatus: string | null;
    toStatus: string;
    changeReason: string | null;
    createdAt: string;
  }>;
  itemStatusHistory?: Array<{
    itemPublicId: string;
    fromStatus: string | null;
    toStatus: string;
    changeReason: string | null;
    createdAt: string;
  }>;
  internalNotes: Array<{
    publicId: string;
    noteBody: string;
    createdAt: string;
    authorName: string;
  }>;
}

interface DisputeRow {
  publicId: string;
  orderPublicId: string;
  orderNumber: string;
  itemPublicId: string | null;
  sellerName: string;
  disputeType: string;
  reason: string;
  status: string;
  resolutionNotes: string | null;
  ticketNumber: string | null;
  createdAt: string;
}

interface RuleCalcBreakdown {
  basePricePaise: number;
  deductions: Array<{ ruleKey: string; label: string; amountPaise: number }>;
  totalDeductionsPaise: number;
  recommendedFinalOfferPaise: number;
}

interface SavedFilterRow {
  publicId: string;
  module: string;
  filterName: string;
  filterJson: string;
}

interface StaffOption {
  adminPublicId: string;
  employeeCode: string;
  designation: string;
}

interface BrandOption {
  publicId: string;
  name: string;
}

interface ModelOption {
  publicId: string;
  modelName: string;
}

const EMPTY_FILTERS = {
  search: '',
  status: '',
  sellerCategory: '',
  city: '',
  state: '',
  brandPublicId: '',
  modelPublicId: '',
  minValueInr: '',
  maxValueInr: '',
  assignedStaffPublicId: '',
  dateFrom: '',
  dateTo: '',
  sortBy: 'createdAt',
  sortDir: 'desc' as 'asc' | 'desc',
};

export function OrdersPage({
  selectedOrderId,
  onClearSelectedOrder,
  onOpenSeller,
}: {
  selectedOrderId: string | null;
  onClearSelectedOrder: () => void;
  onOpenSeller: (sellerPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [rows, setRows] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 20;

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [savedFilters, setSavedFilters] = useState<SavedFilterRow[]>([]);
  const [saveFilterModalOpen, setSaveFilterModalOpen] = useState(false);
  const [newFilterName, setNewFilterName] = useState('');

  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulkPriority, setBulkPriority] = useState<'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'>('HIGH');
  const [bulkStaff, setBulkStaff] = useState('');
  const [bulkCancelOpen, setBulkCancelOpen] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  const [detail, setDetail] = useState<OrderDetailFull | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  const [activeTab, setActiveTab] = useState<'ORDERS' | 'DISPUTES'>('ORDERS');
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
  const [disputesLoading, setDisputesLoading] = useState(false);

  // Offer Modal per device item + Rule Calculator
  const [offerModal, setOfferModal] = useState<{
    orderPublicId: string;
    itemPublicId: string;
    label: string;
    currentOfferPaise: number;
  } | null>(null);
  const [offerStage, setOfferStage] = useState<'INITIAL' | 'POST_INSPECTION' | 'REVISED'>('INITIAL');
  const [offerInr, setOfferInr] = useState('');
  const [offerRemarks, setOfferRemarks] = useState('');
  const [offerSaving, setOfferSaving] = useState(false);
  const [offerCalc, setOfferCalc] = useState<RuleCalcBreakdown | null>(null);

  // Clarification Reply Modal
  const [clarifyModal, setClarifyModal] = useState<{
    publicId: string;
    itemPublicId: string;
    question: string;
    currentOfferPaise: number;
  } | null>(null);
  const [clarifyResponse, setClarifyResponse] = useState('');
  const [clarifyReviseInr, setClarifyReviseInr] = useState('');
  const [clarifySaving, setClarifySaving] = useState(false);

  // Order Lifecycle Transition Modal
  const [transitionModal, setTransitionModal] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState('UNDER_INITIAL_REVIEW');
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionSaving, setTransitionSaving] = useState(false);

  // Investigation Hold / Resolve Modals
  const [investigateModal, setInvestigateModal] = useState<{
    itemPublicId: string;
    label: string;
    mode: 'HOLD' | 'RESOLVE';
  } | null>(null);
  const [investigateOutcome, setInvestigateOutcome] = useState<'APPROVE_FOR_PURCHASE_READY' | 'REJECT'>('APPROVE_FOR_PURCHASE_READY');
  const [investigateReason, setInvestigateReason] = useState('');
  const [investigateSaving, setInvestigateSaving] = useState(false);

  // Device Rejection & Return Modal
  const [rejectItemModal, setRejectItemModal] = useState<{ itemPublicId: string; label: string } | null>(null);
  const [rejectForm, setRejectForm] = useState({
    reason: '',
    returnRequired: true,
    returnCourierName: '',
    returnAwbNumber: '',
    returnTrackingUrl: '',
    evidenceFiles: [] as Array<{ publicId: string; originalFilename: string }>,
  });
  const [rejectSaving, setRejectSaving] = useState(false);

  // Return Tracking Update Modal
  const [returnModal, setReturnModal] = useState<{
    publicId: string;
    returnStatus: 'NO_RETURN_REQUIRED' | 'PENDING_RETURN' | 'RETURN_DISPATCHED' | 'RETURN_DELIVERED';
    returnCourierName: string;
    returnAwbNumber: string;
    returnTrackingUrl: string;
  } | null>(null);
  const [returnSaving, setReturnSaving] = useState(false);

  // Dispute Resolve Modal
  const [resolveDisputeModal, setResolveDisputeModal] = useState<{ publicId: string; reason: string } | null>(null);
  const [disputeStatus, setDisputeStatus] = useState<'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED'>('RESOLVED');
  const [disputeNotes, setDisputeNotes] = useState('');
  const [disputeSaving, setDisputeSaving] = useState(false);

  // Partial Purchase Selection Modal
  const [partialPurchaseModal, setPartialPurchaseModal] = useState(false);
  const [selectedPurchaseItems, setSelectedPurchaseItems] = useState<Set<string>>(new Set());

  // Per-device quick review modal + photo preview
  const [deviceReviewModal, setDeviceReviewModal] = useState<{
    devicePublicId: string;
    label: string;
    action: 'APPROVE_INITIAL' | 'FLAG_SUSPICIOUS' | 'REQUEST_ADDITIONAL_INFO' | 'REJECT';
  } | null>(null);
  const [deviceReviewReason, setDeviceReviewReason] = useState('');
  const [deviceReviewSaving, setDeviceReviewSaving] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<{ title: string; url: string } | null>(null);

  // Checkpoint Override Modal
  const [overrideCpModal, setOverrideCpModal] = useState(false);
  const [overrideCpId, setOverrideCpId] = useState('');
  const [overrideCpReason, setOverrideCpReason] = useState('');
  const [overrideCpSaving, setOverrideCpSaving] = useState(false);
  const [checkpointOptions, setCheckpointOptions] = useState<Array<{ publicId: string; code: string; name: string; city: string; pincode: string; status: string }>>([]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sortBy: filters.sortBy,
        sortDir: filters.sortDir,
      });
      if (filters.search) qs.set('search', filters.search);
      if (filters.status) qs.set('status', filters.status);
      if (filters.sellerCategory) qs.set('sellerCategory', filters.sellerCategory);
      if (filters.city) qs.set('city', filters.city);
      if (filters.state) qs.set('state', filters.state);
      if (filters.brandPublicId) qs.set('brandPublicId', filters.brandPublicId);
      if (filters.modelPublicId) qs.set('modelPublicId', filters.modelPublicId);
      if (filters.minValueInr) qs.set('minValuePaise', String(Math.round(Number(filters.minValueInr) * 100)));
      if (filters.maxValueInr) qs.set('maxValuePaise', String(Math.round(Number(filters.maxValueInr) * 100)));
      if (filters.assignedStaffPublicId) qs.set('assignedStaffPublicId', filters.assignedStaffPublicId);
      if (filters.dateFrom) qs.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) qs.set('dateTo', filters.dateTo);

      const res = await apiRequest<OrderRow[]>(`/api/v1/admin/ops/orders?${qs.toString()}`);
      setRows(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setTotal(meta?.total ?? res.data.length);
      setTotalPages(meta?.totalPages ?? 1);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load orders',
        description: err instanceof Error ? err.message : 'Unable to fetch orders',
      });
    } finally {
      setLoading(false);
    }
  }, [page, filters, toast]);

  const loadDisputes = useCallback(async () => {
    setDisputesLoading(true);
    try {
      const res = await apiRequest<DisputeRow[]>('/api/v1/admin/ops/disputes?limit=50');
      setDisputes(res.data);
    } catch {
      // ignore if permission not granted
    } finally {
      setDisputesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
    loadDisputes();
  }, [loadOrders, loadDisputes]);

  const loadMetadata = useCallback(() => {
    apiRequest<BrandOption[]>('/api/v1/catalog/brands').then((r) => setBrands(r.data)).catch(() => {});
    apiRequest<SavedFilterRow[]>('/api/v1/admin/ops/saved-filters?module=ORDERS')
      .then((r) => setSavedFilters(r.data))
      .catch(() => {});
    if (hasPermission('admin:roles')) {
      apiRequest<StaffOption[]>('/api/v1/admin/ops/staff').then((r) => setStaffList(r.data)).catch(() => {});
    }
  }, [hasPermission]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    if (!filters.brandPublicId) {
      setModels([]);
      return;
    }
    apiRequest<ModelOption[]>(`/api/v1/catalog/brands/${filters.brandPublicId}/models`)
      .then((r) => setModels(r.data))
      .catch(() => setModels([]));
  }, [filters.brandPublicId]);

  const openOrderDetail = useCallback(
    async (orderPublicId: string) => {
      setDetailLoading(true);
      try {
        const res = await apiRequest<OrderDetailFull>(`/api/v1/admin/ops/orders/${orderPublicId}`);
        setDetail(res.data);
      } catch (err) {
        toast({
          type: 'error',
          title: 'Failed to load order details',
          description: err instanceof Error ? err.message : 'Lookup error',
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (selectedOrderId) {
      openOrderDetail(selectedOrderId);
    }
  }, [selectedOrderId, openOrderDetail]);

  const handleSort = (key: string) => {
    setFilters((f) => ({
      ...f,
      sortBy: key,
      sortDir: f.sortBy === key && f.sortDir === 'desc' ? 'asc' : 'desc',
    }));
  };

  const handleToggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (rows.length > 0 && rows.every((r) => selectedKeys.has(r.publicId))) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(rows.map((r) => r.publicId)));
    }
  };

  const runBulkAction = async (payload: Record<string, unknown>) => {
    if (selectedKeys.size === 0) return;
    setBulkSaving(true);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/api/v1/admin/ops/orders/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ orderPublicIds: Array.from(selectedKeys), ...payload }),
      });
      toast({ type: 'success', title: `Updated ${res.data.updatedCount} orders` });
      setSelectedKeys(new Set());
      setBulkCancelOpen(false);
      setBulkCancelReason('');
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Bulk action failed',
        description: err instanceof Error ? err.message : 'Error executing bulk action',
      });
    } finally {
      setBulkSaving(false);
    }
  };

  const handleSaveFilter = async () => {
    if (!newFilterName.trim()) return;
    try {
      await apiRequest('/api/v1/admin/ops/saved-filters', {
        method: 'POST',
        body: JSON.stringify({
          module: 'ORDERS',
          filterName: newFilterName.trim(),
          filterObj: filters,
        }),
      });
      toast({ type: 'success', title: 'Filter preset saved' });
      setNewFilterName('');
      setSaveFilterModalOpen(false);
      loadMetadata();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to save filter',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleDeleteFilter = async (filterPublicId: string) => {
    try {
      await apiRequest(`/api/v1/admin/ops/saved-filters/${filterPublicId}`, { method: 'DELETE' });
      loadMetadata();
    } catch {
      // ignore
    }
  };

  const openOfferDialog = async (
    orderPublicId: string,
    item: OrderDetailFull['items'][number],
    stage: 'INITIAL' | 'POST_INSPECTION' | 'REVISED'
  ) => {
    setOfferStage(stage);
    setOfferInr(String(Math.round((item.currentOfferPaise || item.basePricePaise) / 100)));
    setOfferRemarks('');
    setOfferCalc(null);
    setOfferModal({
      orderPublicId,
      itemPublicId: item.itemPublicId,
      label: `${item.brandName} ${item.modelName} (${item.imei1})`,
      currentOfferPaise: item.currentOfferPaise,
    });
    try {
      const calcRes = await apiRequest<RuleCalcBreakdown>(
        `/api/v1/orders/${orderPublicId}/items/${item.itemPublicId}/final-offer-calculation`
      );
      setOfferCalc(calcRes.data);
      if (stage !== 'INITIAL') {
        setOfferInr(String(Math.round(calcRes.data.recommendedFinalOfferPaise / 100)));
      }
    } catch {
      // ignore if calculation unavailable
    }
  };

  const handleIssueOffer = async () => {
    if (!offerModal || !detail) return;
    const paise = Math.round(Number(offerInr) * 100);
    if (!Number.isFinite(paise) || paise < 0) {
      toast({ type: 'warning', title: 'Enter a valid offer amount in INR' });
      return;
    }
    if (offerStage !== 'INITIAL' && offerRemarks.trim().length < 4) {
      toast({ type: 'warning', title: 'Mandatory revision reason required (min 4 characters)' });
      return;
    }
    setOfferSaving(true);
    try {
      await apiRequest(`/api/v1/orders/${offerModal.orderPublicId}/items/${offerModal.itemPublicId}/offers`, {
        method: 'POST',
        body: JSON.stringify({
          offerStage,
          offeredAmountPaise: paise,
          remarks: offerRemarks.trim() || undefined,
          reason: offerRemarks.trim() || undefined,
          expectedVersion: detail.order.version,
          pricingBreakdown: offerCalc ? (offerCalc as unknown as Record<string, unknown>) : undefined,
        }),
      });
      toast({ type: 'success', title: 'Price offer issued to seller' });
      setOfferModal(null);
      setOfferRemarks('');
      loadOrders();
      openOrderDetail(offerModal.orderPublicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to issue offer',
        description: err instanceof Error ? err.message : 'Error creating offer',
      });
    } finally {
      setOfferSaving(false);
    }
  };

  const handleApproveItemPurchase = async (orderPublicId: string, itemPublicIds?: string[]) => {
    try {
      await apiRequest('/api/v1/purchases/approve', {
        method: 'POST',
        body: JSON.stringify({
          orderPublicId,
          itemPublicIds,
          expectedVersion: detail?.order.version,
        }),
      });
      toast({ type: 'success', title: 'Purchase approved and logged' });
      setPartialPurchaseModal(false);
      loadOrders();
      openOrderDetail(orderPublicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Purchase approval blocked',
        description: err instanceof Error ? err.message : 'Ensure KYC verified, seller accepted, and QC passed',
      });
    }
  };

  const handleAuthorizeDispatch = async () => {
    if (!detail) return;
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/authorize-dispatch`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: detail.order.version }),
      });
      toast({ type: 'success', title: 'Dispatch authorized for accepted items' });
      loadOrders();
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Cannot authorize dispatch',
        description: err instanceof Error ? err.message : 'Ensure at least one item is seller-accepted',
      });
    }
  };

  const handleTransitionStatus = async () => {
    if (!detail || transitionReason.trim().length < 3) {
      toast({ type: 'warning', title: 'Provide a transition reason (min 3 chars)' });
      return;
    }
    setTransitionSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          toStatus: transitionTarget,
          reason: transitionReason.trim(),
          expectedVersion: detail.order.version,
        }),
      });
      toast({ type: 'success', title: `Order transitioned to ${transitionTarget}` });
      setTransitionModal(false);
      setTransitionReason('');
      loadOrders();
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Lifecycle transition blocked',
        description: err instanceof Error ? err.message : 'Transition failed',
      });
    } finally {
      setTransitionSaving(false);
    }
  };

  const handleCompleteOrder = async () => {
    if (!detail) return;
    try {
      await apiRequest(`/api/v1/purchases/orders/${detail.order.publicId}/complete`, {
        method: 'POST',
        body: JSON.stringify({ targetStatus: 'CLOSED', expectedVersion: detail.order.version }),
      });
      toast({ type: 'success', title: 'Order verified & closed' });
      loadOrders();
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Cannot close order',
        description: err instanceof Error ? err.message : 'Ensure signed documentation & settled payouts',
      });
    }
  };

  const handleRespondClarification = async () => {
    if (!clarifyModal || !detail || clarifyResponse.trim().length < 2) return;
    setClarifySaving(true);
    try {
      await apiRequest(`/api/v1/orders/clarifications/${clarifyModal.publicId}/respond`, {
        method: 'POST',
        body: JSON.stringify({
          responseText: clarifyResponse.trim(),
          revisedOfferAmountPaise: clarifyReviseInr.trim() ? Math.round(Number(clarifyReviseInr) * 100) : undefined,
        }),
      });
      toast({ type: 'success', title: 'Clarification response sent to seller' });
      setClarifyModal(null);
      setClarifyResponse('');
      setClarifyReviseInr('');
      openOrderDetail(detail.order.publicId);
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to respond to clarification',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setClarifySaving(false);
    }
  };

  const handleInvestigationSubmit = async () => {
    if (!investigateModal || !detail || investigateReason.trim().length < 4) {
      toast({ type: 'warning', title: 'Reason/notes must be at least 4 characters' });
      return;
    }
    setInvestigateSaving(true);
    try {
      if (investigateModal.mode === 'HOLD') {
        await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/items/${investigateModal.itemPublicId}/investigate`, {
          method: 'POST',
          body: JSON.stringify({ reason: investigateReason.trim(), expectedVersion: detail.order.version }),
        });
        toast({ type: 'success', title: 'Device placed under investigation' });
      } else {
        await apiRequest(
          `/api/v1/admin/ops/orders/${detail.order.publicId}/items/${investigateModal.itemPublicId}/resolve-investigation`,
          {
            method: 'POST',
            body: JSON.stringify({
              outcome: investigateOutcome,
              notes: investigateReason.trim(),
              expectedVersion: detail.order.version,
            }),
          }
        );
        toast({ type: 'success', title: 'Investigation resolved' });
      }
      setInvestigateModal(null);
      setInvestigateReason('');
      openOrderDetail(detail.order.publicId);
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Investigation update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setInvestigateSaving(false);
    }
  };

  const handleRejectOrderItem = async () => {
    if (!rejectItemModal || !detail || rejectForm.reason.trim().length < 4) {
      toast({ type: 'warning', title: 'Rejection reason required (min 4 characters)' });
      return;
    }
    setRejectSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/items/${rejectItemModal.itemPublicId}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          reason: rejectForm.reason.trim(),
          returnRequired: rejectForm.returnRequired,
          returnCourierName: rejectForm.returnCourierName.trim() || undefined,
          returnAwbNumber: rejectForm.returnAwbNumber.trim() || undefined,
          returnTrackingUrl: rejectForm.returnTrackingUrl.trim() || undefined,
          evidenceFileIds: rejectForm.evidenceFiles.map((f) => f.publicId),
          expectedVersion: detail.order.version,
        }),
      });
      toast({ type: 'success', title: 'Device rejected & seller notified' });
      setRejectItemModal(null);
      setRejectForm({
        reason: '',
        returnRequired: true,
        returnCourierName: '',
        returnAwbNumber: '',
        returnTrackingUrl: '',
        evidenceFiles: [],
      });
      openOrderDetail(detail.order.publicId);
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Rejection failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setRejectSaving(false);
    }
  };

  const handleUpdateReturnTracking = async () => {
    if (!returnModal || !detail) return;
    setReturnSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/rejections/${returnModal.publicId}/return-tracking`, {
        method: 'PATCH',
        body: JSON.stringify({
          returnStatus: returnModal.returnStatus,
          returnCourierName: returnModal.returnCourierName.trim() || undefined,
          returnAwbNumber: returnModal.returnAwbNumber.trim() || undefined,
          returnTrackingUrl: returnModal.returnTrackingUrl.trim() || undefined,
        }),
      });
      toast({ type: 'success', title: 'Return tracking updated' });
      setReturnModal(null);
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to update return tracking',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setReturnSaving(false);
    }
  };

  const handleResolveDispute = async () => {
    if (!resolveDisputeModal || disputeNotes.trim().length < 4) {
      toast({ type: 'warning', title: 'Resolution notes required (min 4 chars)' });
      return;
    }
    setDisputeSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/disputes/${resolveDisputeModal.publicId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: disputeStatus, resolutionNotes: disputeNotes.trim() }),
      });
      toast({ type: 'success', title: `Dispute marked ${disputeStatus}` });
      setResolveDisputeModal(null);
      setDisputeNotes('');
      loadDisputes();
      if (detail) openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Dispute update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setDisputeSaving(false);
    }
  };

  const openCheckpointOverrideModal = async () => {
    if (!detail) return;
    setOverrideCpId(detail.order.checkpointPublicId || '');
    setOverrideCpReason('');
    setOverrideCpModal(true);
    try {
      const res = await apiRequest<Array<{ publicId: string; code: string; name: string; city: string; pincode: string; status: string }>>('/api/v1/checkpoints');
      setCheckpointOptions(res.data);
      if (!detail.order.checkpointPublicId && res.data.length > 0) {
        setOverrideCpId(res.data[0].publicId);
      }
    } catch {
      // ignore
    }
  };

  const handleOverrideCheckpoint = async () => {
    if (!detail || !overrideCpId || overrideCpReason.trim().length < 5) {
      toast({ type: 'warning', title: 'Select a checkpoint and enter a reason (min 5 chars)' });
      return;
    }
    setOverrideCpSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/override-checkpoint`, {
        method: 'POST',
        body: JSON.stringify({
          checkpointPublicId: overrideCpId,
          reason: overrideCpReason.trim(),
        }),
      });
      toast({ type: 'success', title: 'Assigned checkpoint overridden & logged' });
      setOverrideCpModal(false);
      setOverrideCpReason('');
      await openOrderDetail(detail.order.publicId);
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Checkpoint override failed',
        description: err instanceof Error ? err.message : 'Unable to override checkpoint',
      });
    } finally {
      setOverrideCpSaving(false);
    }
  };

  const handleQuickDeviceReview = async () => {
    if (!deviceReviewModal || !detail) return;
    if (deviceReviewModal.action !== 'APPROVE_INITIAL' && !deviceReviewReason.trim()) {
      toast({ type: 'warning', title: 'Reason or seller instructions required' });
      return;
    }
    setDeviceReviewSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/devices/${deviceReviewModal.devicePublicId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: deviceReviewModal.action,
          reason: deviceReviewReason.trim() || undefined,
          remarks: deviceReviewReason.trim() || undefined,
        }),
      });
      toast({ type: 'success', title: `Device ${deviceReviewModal.action.replaceAll('_', ' ')}` });
      setDeviceReviewModal(null);
      setDeviceReviewReason('');
      await openOrderDetail(detail.order.publicId);
      loadOrders();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Device review failed',
        description: err instanceof Error ? err.message : 'Error updating device review',
      });
    } finally {
      setDeviceReviewSaving(false);
    }
  };

  const handleUpdateOrderMeta = async (payload: {
    priority?: string;
    assignedStaffPublicId?: string | null;
    assignmentRole?: 'PRIMARY_HANDLER' | 'VERIFICATION_STAFF' | 'PURCHASE_EXECUTIVE' | 'INSPECTION_STAFF' | 'ACCOUNTS_STAFF';
  }) => {
    if (!detail) return;
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...payload, expectedVersion: detail.order.version }),
      });
      toast({ type: 'success', title: 'Order assignment updated' });
      loadOrders();
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleAddOrderNote = async () => {
    if (!detail || !noteInput.trim()) return;
    setNoteSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/orders/${detail.order.publicId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteBody: noteInput.trim() }),
      });
      setNoteInput('');
      toast({ type: 'success', title: 'Internal order note saved' });
      openOrderDetail(detail.order.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to add note',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setNoteSaving(false);
    }
  };

  const columns: ColumnDef<OrderRow>[] = [
    {
      key: 'orderNumber',
      header: 'Order ID',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.orderNumber}</p>
          <p className="font-mono text-[11px] text-slate-400">{r.publicId}</p>
        </div>
      ),
    },
    {
      key: 'sellerName',
      header: 'Seller',
      render: (r) => <span className="font-medium text-slate-900">{r.sellerName}</span>,
    },
    {
      key: 'sellerCategory',
      header: 'Category',
      render: (r) => <StatusBadge status={r.sellerCategory} />,
    },
    {
      key: 'quantity',
      header: 'Qty',
      sortable: true,
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{r.totalDeclaredDevices}</span>,
    },
    {
      key: 'expectedValue',
      header: 'Est. / Seller Exp.',
      sortable: true,
      align: 'right',
      render: (r) => (
        <div className="text-right font-mono text-xs">
          <p className="text-slate-900">{formatInrFromPaise(r.expectedTotalPaise)}</p>
          {r.sellerExpectedTotalPaise ? (
            <p className="text-[11px] text-blue-700">Ask: {formatInrFromPaise(r.sellerExpectedTotalPaise)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (r) => <span className="text-xs text-slate-600">{r.location || '—'}</span>,
    },
    {
      key: 'createdAt',
      header: 'Created Date',
      sortable: true,
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (r) => <StatusBadge status={r.priority} />,
    },
    {
      key: 'assignedStaffCode',
      header: 'Assigned Staff',
      render: (r) => <span className="font-mono text-xs text-slate-600">{r.assignedStaffCode || 'Unassigned'}</span>,
    },
  ];

  const canManageOrders = hasPermission('orders:manage');
  const canCreateOffers = hasPermission('offers:create');
  const canApprovePurchase = hasPermission('purchases:approve');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Sell Order Management</h1>
          <p className="text-xs text-slate-500">
            Track individual and bulk multi-device procurement orders, issue item-level offers, and monitor fulfillment
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setSaveFilterModalOpen(true)}>
            <Bookmark className="h-3.5 w-3.5" />
            Save Filter
          </Button>
          {hasPermission('reports:read') && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadAuthorizedCsv('/api/v1/admin/ops/reports/export?dataset=orders', 'sell-orders.csv')}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={loadOrders} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      <Tabs
        active={activeTab}
        onChange={(t) => setActiveTab(t as 'ORDERS' | 'DISPUTES')}
        tabs={[
          { id: 'ORDERS', label: 'Sell Orders', count: total },
          { id: 'DISPUTES', label: 'Seller Disputes', count: disputes.filter((d) => d.status === 'OPEN').length },
        ]}
      />

      {activeTab === 'DISPUTES' ? (
        <Card className="overflow-hidden p-0!">
          <DataTable
            columns={[
              {
                key: 'order',
                header: 'Order / Item',
                render: (d: DisputeRow) => (
                  <div>
                    <button
                      type="button"
                      onClick={() => openOrderDetail(d.orderPublicId)}
                      className="font-mono text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      {d.orderNumber}
                    </button>
                    {d.itemPublicId && <p className="font-mono text-[11px] text-slate-400">{d.itemPublicId}</p>}
                  </div>
                ),
              },
              { key: 'seller', header: 'Seller', render: (d: DisputeRow) => <span className="text-xs font-medium">{d.sellerName}</span> },
              { key: 'type', header: 'Dispute Type', render: (d: DisputeRow) => <StatusBadge status={d.disputeType} /> },
              { key: 'reason', header: 'Reason', render: (d: DisputeRow) => <span className="text-xs text-slate-700">{d.reason}</span> },
              { key: 'status', header: 'Status', render: (d: DisputeRow) => <StatusBadge status={d.status} /> },
              { key: 'date', header: 'Raised', render: (d: DisputeRow) => <span className="text-xs text-slate-500">{formatDateTime(d.createdAt)}</span> },
              {
                key: 'actions',
                header: 'Actions',
                render: (d: DisputeRow) =>
                  canManageOrders ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setResolveDisputeModal({ publicId: d.publicId, reason: d.reason });
                        setDisputeStatus('RESOLVED');
                        setDisputeNotes(d.resolutionNotes || '');
                      }}
                    >
                      Resolve
                    </Button>
                  ) : null,
              },
            ]}
            data={disputes}
            loading={disputesLoading}
            rowKey={(d) => d.publicId}
            emptyTitle="No seller disputes"
            emptyDescription="Disputes raised by sellers against pricing, inspection, or returns appear here."
          />
        </Card>
      ) : (
        <>
          {/* Saved Filter Presets */}
          {savedFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Saved Filters:</span>
              {savedFilters.map((sf) => (
                <div
                  key={sf.publicId}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(sf.filterJson) as typeof EMPTY_FILTERS;
                        setPage(1);
                        setFilters({ ...EMPTY_FILTERS, ...parsed });
                      } catch {
                        // ignore
                      }
                    }}
                    className="font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    {sf.filterName}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteFilter(sf.publicId)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Delete saved filter ${sf.filterName}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Comprehensive Filters */}
          <Card>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Search Order / Seller / IMEI</label>
                <SearchInput
                  value={filters.search}
                  onChange={(v) => {
                    setPage(1);
                    setFilters((f) => ({ ...f, search: v }));
                  }}
                  placeholder="Order #, Seller, Mobile, or 15-digit IMEI..."
                />
              </div>
              <Select
                label="Order Status"
                value={filters.status}
                onChange={(e) => {
                  setPage(1);
                  setFilters((f) => ({ ...f, status: e.target.value }));
                }}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'DRAFT', label: 'Draft' },
                  { value: 'SUBMITTED', label: 'Submitted' },
                  { value: 'KYC_PENDING', label: 'KYC Pending' },
                  { value: 'UNDER_INITIAL_REVIEW', label: 'Under Initial Review' },
                  { value: 'ADDITIONAL_INFO_REQUIRED', label: 'Additional Info Required' },
                  { value: 'INITIAL_OFFER_GENERATED', label: 'Initial Offer Generated' },
                  { value: 'AWAITING_SELLER_ACCEPTANCE', label: 'Awaiting Seller Acceptance' },
                  { value: 'OFFER_SENT', label: 'Offer Sent' },
                  { value: 'SELLER_ACCEPTED', label: 'Seller Accepted' },
                  { value: 'ACCEPTED', label: 'Accepted' },
                  { value: 'PARTIALLY_ACCEPTED', label: 'Partially Accepted' },
                  { value: 'DISPATCH_AUTHORIZED', label: 'Dispatch Authorized' },
                  { value: 'IN_TRANSIT', label: 'In Transit' },
                  { value: 'RECEIVED', label: 'Received' },
                  { value: 'UNDER_INSPECTION', label: 'Under Inspection' },
                  { value: 'FINAL_OFFER_GENERATED', label: 'Final Offer Generated' },
                  { value: 'AWAITING_FINAL_SELLER_APPROVAL', label: 'Awaiting Final Seller Approval' },
                  { value: 'FINAL_OFFER_PENDING', label: 'Final Offer Pending' },
                  { value: 'PURCHASE_APPROVED', label: 'Purchase Approved' },
                  { value: 'PARTIAL_PURCHASE', label: 'Partial Purchase' },
                  { value: 'PURCHASE_COMPLETED', label: 'Purchase Completed' },
                  { value: 'PAYMENT_PENDING', label: 'Payment Pending' },
                  { value: 'PAID', label: 'Paid' },
                  { value: 'CLOSED', label: 'Closed' },
                  { value: 'COMPLETED', label: 'Completed' },
                  { value: 'DISPUTED', label: 'Disputed' },
                  { value: 'REJECTED', label: 'Rejected' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                ]}
              />
          <Select
            label="Seller Category"
            value={filters.sellerCategory}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, sellerCategory: e.target.value }));
            }}
            options={[
              { value: '', label: 'All Categories' },
              { value: 'INDIVIDUAL', label: 'Individual' },
              { value: 'SHOP', label: 'Mobile Shop' },
              { value: 'BULK', label: 'Bulk / Wholesaler' },
            ]}
          />
          <DatePicker
            label="From Date"
            value={filters.dateFrom}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, dateFrom: e.target.value }));
            }}
          />
          <DatePicker
            label="To Date"
            value={filters.dateTo}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, dateTo: e.target.value }));
            }}
          />

          <Input
            label="City"
            placeholder="e.g. Mumbai"
            value={filters.city}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, city: e.target.value }));
            }}
          />
          <Input
            label="State"
            placeholder="e.g. Maharashtra"
            value={filters.state}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, state: e.target.value }));
            }}
          />
          <Select
            label="Brand"
            value={filters.brandPublicId}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, brandPublicId: e.target.value, modelPublicId: '' }));
            }}
            options={[{ value: '', label: 'All Brands' }, ...brands.map((b) => ({ value: b.publicId, label: b.name }))]}
          />
          <Select
            label="Model"
            value={filters.modelPublicId}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, modelPublicId: e.target.value }));
            }}
            options={[
              { value: '', label: 'All Models' },
              ...models.map((m) => ({ value: m.publicId, label: m.modelName })),
            ]}
          />
          <Input
            label="Min Value (INR)"
            type="number"
            placeholder="0"
            value={filters.minValueInr}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, minValueInr: e.target.value }));
            }}
          />
          <Input
            label="Max Value (INR)"
            type="number"
            placeholder="500000"
            value={filters.maxValueInr}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, maxValueInr: e.target.value }));
            }}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          {staffList.length > 0 ? (
            <div className="w-60">
              <Select
                label="Assigned Staff"
                value={filters.assignedStaffPublicId}
                onChange={(e) => {
                  setPage(1);
                  setFilters((f) => ({ ...f, assignedStaffPublicId: e.target.value }));
                }}
                options={[
                  { value: '', label: 'Any Staff' },
                  ...staffList.map((s) => ({ value: s.adminPublicId, label: `${s.employeeCode} (${s.designation})` })),
                ]}
              />
            </div>
          ) : (
            <div />
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setPage(1);
              setFilters(EMPTY_FILTERS);
            }}
          >
            Clear All Filters
          </Button>
        </div>
      </Card>

      {/* Bulk Actions Toolbar */}
      {selectedKeys.size > 0 && canManageOrders && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs">
          <span className="font-semibold text-blue-900 tabular-nums">{selectedKeys.size} order(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkPriority}
              onChange={(e) => setBulkPriority(e.target.value as typeof bulkPriority)}
              className="rounded border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="LOW">LOW</option>
              <option value="NORMAL">NORMAL</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
            <Button
              size="sm"
              loading={bulkSaving}
              onClick={() => runBulkAction({ action: 'SET_PRIORITY', priority: bulkPriority })}
            >
              Set Priority
            </Button>

            {staffList.length > 0 && (
              <>
                <select
                  value={bulkStaff}
                  onChange={(e) => setBulkStaff(e.target.value)}
                  className="rounded border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select Staff...</option>
                  {staffList.map((s) => (
                    <option key={s.adminPublicId} value={s.adminPublicId}>
                      {s.employeeCode}
                    </option>
                  ))}
                </select>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!bulkStaff}
                  loading={bulkSaving}
                  onClick={() => runBulkAction({ action: 'ASSIGN_STAFF', assignedStaffPublicId: bulkStaff })}
                >
                  Assign Staff
                </Button>
              </>
            )}

            <Button variant="danger" size="sm" onClick={() => setBulkCancelOpen(true)}>
              Cancel Selected
            </Button>
          </div>
        </div>
      )}

        <Card className="overflow-hidden p-0!">
          <DataTable
            columns={columns}
            data={rows}
            loading={loading}
            rowKey={(r) => r.publicId}
            sortBy={filters.sortBy}
            sortDir={filters.sortDir}
            onSort={handleSort}
            selectedKeys={canManageOrders ? selectedKeys : undefined}
            onToggleSelect={canManageOrders ? handleToggleSelect : undefined}
            onToggleSelectAll={canManageOrders ? handleToggleSelectAll : undefined}
            onRowClick={(r) => openOrderDetail(r.publicId)}
            emptyTitle="No sell orders found"
            emptyDescription="Adjust filters or await new seller submissions."
          />
          <Pagination page={page} totalPages={totalPages} total={total} limit={limit} onPageChange={setPage} />
        </Card>
        </>
      )}

      {/* 14-Section Order Detail Drawer */}
      <Drawer
        open={Boolean(detail || detailLoading)}
        onClose={() => {
          setDetail(null);
          onClearSelectedOrder();
        }}
        title={detail ? `Order ${detail.order.orderNumber}` : 'Loading Sell Order...'}
        subtitle={
          detail
            ? `${detail.order.orderType} · ${detail.order.fulfillmentMode} · ${detail.order.totalDeclaredDevices} device(s)`
            : undefined
        }
      >
        {detailLoading && !detail ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading 14-section order workspace...</div>
        ) : detail ? (
          <div className="space-y-6 text-xs">
            {/* Section 1 & 2: Seller Information + Order Summary & Assignment */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{detail.order.sellerName}</p>
                  <p className="font-mono text-slate-500">
                    {detail.order.sellerCategory} · {detail.order.sellerMobile} · KYC {detail.order.sellerKycStatus}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={detail.order.status} />
                  <StatusBadge status={detail.order.priority} />
                  <Button variant="secondary" size="sm" onClick={() => onOpenSeller(detail.order.sellerPublicId)}>
                    Seller 360
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-5">
                <div>
                  <span className="text-slate-500">System Est. Total</span>
                  <p className="font-mono font-semibold text-slate-900">
                    {formatInrFromPaise(detail.order.expectedTotalPaise)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Seller Expected (Indicative)</span>
                  <p className="font-mono font-semibold text-blue-800">
                    {detail.order.sellerExpectedTotalPaise
                      ? formatInrFromPaise(detail.order.sellerExpectedTotalPaise)
                      : 'Not entered'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Final Approved</span>
                  <p className="font-mono font-semibold text-slate-900">
                    {detail.order.finalApprovedTotalPaise
                      ? formatInrFromPaise(detail.order.finalApprovedTotalPaise)
                      : 'Pending'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Checkpoint</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-medium text-slate-900">
                      {detail.order.checkpointName
                        ? `${detail.order.checkpointCode ? `${detail.order.checkpointCode} · ` : ''}${detail.order.checkpointName}${detail.order.checkpointPincode ? ` (${detail.order.checkpointPincode})` : ''}`
                        : 'Courier / Unassigned'}
                    </p>
                    {canManageOrders && (
                      <button
                        type="button"
                        onClick={openCheckpointOverrideModal}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Override
                      </button>
                    )}
                  </div>
                  {detail.order.checkpointOperatingHours && (
                    <p className="text-[11px] text-slate-500">
                      {detail.order.checkpointOperatingHours}
                      {detail.order.checkpointPhone ? ` · ${detail.order.checkpointPhone}` : ''}
                    </p>
                  )}
                  {detail.order.checkpointConfirmedAt && (
                    <p className="text-[10px] text-emerald-700">
                      Seller confirmed {formatDateTime(detail.order.checkpointConfirmedAt)}
                    </p>
                  )}
                </div>
                <div>
                  <span className="text-slate-500">Submitted</span>
                  <p className="font-medium text-slate-900">{formatDateTime(detail.order.submittedAt)}</p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Seller expected price is indicative only and never constitutes a final confirmed purchase price.
              </p>

              {canManageOrders && (
                <div className="space-y-3 border-t border-slate-200 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setTransitionTarget(detail.order.status);
                        setTransitionReason('');
                        setTransitionModal(true);
                      }}
                    >
                      Transition Lifecycle State (v{detail.order.version})
                    </Button>
                    {detail.items.some((i) => i.itemStatus === 'SELLER_ACCEPTED') && (
                      <Button size="sm" variant="secondary" onClick={handleAuthorizeDispatch}>
                        Authorize Dispatch
                      </Button>
                    )}
                    {canApprovePurchase && detail.order.status !== 'CLOSED' && (detail.purchases?.length || detail.purchase) && (
                      <Button size="sm" onClick={handleCompleteOrder}>
                        Verify Signed Docs & Close Order
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Select
                      label="Order Priority"
                      value={detail.order.priority}
                      onChange={(e) => handleUpdateOrderMeta({ priority: e.target.value })}
                      options={[
                        { value: 'LOW', label: 'LOW' },
                        { value: 'NORMAL', label: 'NORMAL' },
                        { value: 'HIGH', label: 'HIGH' },
                        { value: 'URGENT', label: 'URGENT' },
                      ]}
                    />
                    {staffList.length > 0 && (
                      <>
                        <Select
                          label="Verification Staff"
                          value={detail.order.verificationStaffPublicId || ''}
                          onChange={(e) =>
                            handleUpdateOrderMeta({
                              assignmentRole: 'VERIFICATION_STAFF',
                              assignedStaffPublicId: e.target.value ? e.target.value : null,
                            })
                          }
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...staffList.map((s) => ({
                              value: s.adminPublicId,
                              label: `${s.employeeCode} (${s.designation})`,
                            })),
                          ]}
                        />
                        <Select
                          label="Inspection Staff"
                          value={detail.order.inspectorStaffPublicId || ''}
                          onChange={(e) =>
                            handleUpdateOrderMeta({
                              assignmentRole: 'INSPECTION_STAFF',
                              assignedStaffPublicId: e.target.value ? e.target.value : null,
                            })
                          }
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...staffList.map((s) => ({
                              value: s.adminPublicId,
                              label: `${s.employeeCode} (${s.designation})`,
                            })),
                          ]}
                        />
                        <Select
                          label="Purchase Executive"
                          value={detail.order.purchaseExecutivePublicId || ''}
                          onChange={(e) =>
                            handleUpdateOrderMeta({
                              assignmentRole: 'PURCHASE_EXECUTIVE',
                              assignedStaffPublicId: e.target.value ? e.target.value : null,
                            })
                          }
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...staffList.map((s) => ({
                              value: s.adminPublicId,
                              label: `${s.employeeCode} (${s.designation})`,
                            })),
                          ]}
                        />
                        <Select
                          label="Accounts Staff"
                          value={detail.order.accountsStaffPublicId || ''}
                          onChange={(e) =>
                            handleUpdateOrderMeta({
                              assignmentRole: 'ACCOUNTS_STAFF',
                              assignedStaffPublicId: e.target.value ? e.target.value : null,
                            })
                          }
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...staffList.map((s) => ({
                              value: s.adminPublicId,
                              label: `${s.employeeCode} (${s.designation})`,
                            })),
                          ]}
                        />
                        <Select
                          label="Primary Handler"
                          value={detail.order.assignedStaffPublicId || ''}
                          onChange={(e) =>
                            handleUpdateOrderMeta({
                              assignmentRole: 'PRIMARY_HANDLER',
                              assignedStaffPublicId: e.target.value ? e.target.value : null,
                            })
                          }
                          options={[
                            { value: '', label: 'Unassigned' },
                            ...staffList.map((s) => ({
                              value: s.adminPublicId,
                              label: `${s.employeeCode} (${s.designation})`,
                            })),
                          ]}
                        />
                      </>
                    )}
                  </div>
                </div>
              )}

              {detail.assignmentHistory && detail.assignmentHistory.length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1 text-[11px] font-semibold text-slate-600">Recent Assignment History</p>
                  <div className="space-y-1 text-[11px] text-slate-600">
                    {detail.assignmentHistory.slice(0, 4).map((ah) => (
                      <p key={ah.publicId}>
                        <span className="font-medium text-slate-800">{ah.assignmentRole.replaceAll('_', ' ')}</span>:{' '}
                        {ah.previousStaffCode || 'Unassigned'} → {ah.newStaffCode || 'Unassigned'} (by {ah.assignedByCode || 'Admin'} ·{' '}
                        {formatDateTime(ah.createdAt)})
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Section 3 & 4: Device List + Item-Level Actions + IMEI Info */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  3 & 4. Devices & IMEI Verification ({detail.items.length})
                </h4>
                {canApprovePurchase &&
                  detail.items.some(
                    (i) => !i.purchasePublicId && ['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(i.itemStatus)
                  ) && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const ready = detail.items
                            .filter((i) => !i.purchasePublicId && ['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(i.itemStatus))
                            .map((i) => i.itemPublicId);
                          setSelectedPurchaseItems(new Set(ready));
                          setPartialPurchaseModal(true);
                        }}
                      >
                        Partial Purchase Select
                      </Button>
                      <Button size="sm" onClick={() => handleApproveItemPurchase(detail.order.publicId)}>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve All Eligible Items
                      </Button>
                    </div>
                  )}
              </div>

              {detail.items.map((item) => (
                <div key={item.itemPublicId} className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {item.brandName} {item.modelName} ({item.ramGb}/{item.storageGb}GB · {item.color})
                      </p>
                      <p className="font-mono text-slate-500">
                        {item.devicePublicId} · IMEI1: {item.imei1}
                        {item.imei2 ? ` · IMEI2: ${item.imei2}` : ''}
                        {item.serialNumber ? ` · S/N: ${item.serialNumber}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Network: {item.networkCompatibility || '5G'}
                        {item.purchaseDate ? ` · Purchased ${item.purchaseDate}` : ''}
                        {item.ocrConfirmedBySeller === 1 ? ' · OCR Confirmed by Seller' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={item.isSuspicious === 1 ? 'FLAGGED_SUSPICIOUS' : item.reviewStatus || 'PENDING_REVIEW'} />
                      <StatusBadge status={item.itemStatus} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded bg-slate-50 p-2.5 sm:grid-cols-5">
                    <div>
                      <span className="text-slate-500">Declared Condition</span>
                      <p className="font-medium text-slate-800">
                        {item.declaredConditionGrade} · {item.displayCondition || item.screenCondition || '—'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Touch: {item.touchCondition || '—'} · Battery: {item.batteryCondition || '—'}{' '}
                        {item.declaredBatteryPct !== null ? `(${item.declaredBatteryPct}%)` : ''}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Base Catalog</span>
                      <p className="font-mono text-slate-800">{formatInrFromPaise(item.basePricePaise)}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Seller Expected (Non-Final)</span>
                      <p className="font-mono font-medium text-blue-800">
                        {item.sellerExpectedPricePaise !== null && item.sellerExpectedPricePaise !== undefined
                          ? formatInrFromPaise(item.sellerExpectedPricePaise)
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Current Offer</span>
                      <p className="font-mono font-semibold text-slate-900">
                        {formatInrFromPaise(item.currentOfferPaise)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Approved Price</span>
                      <p className="font-mono text-slate-800">
                        {item.approvedPricePaise ? formatInrFromPaise(item.approvedPricePaise) : '—'}
                      </p>
                    </div>
                  </div>

                  {item.reviewRemarks && (
                    <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                      Review Note: {item.reviewRemarks}
                    </p>
                  )}
                  {item.investigationReason && (
                    <p className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
                      Investigation Hold: {item.investigationReason}
                    </p>
                  )}
                  {item.rejectionReason && (
                    <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-900">
                      Rejection Reason: {item.rejectionReason}
                    </p>
                  )}
                  {item.purchaseNumber && (
                    <p className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-mono text-[11px] text-emerald-900">
                      Purchased in {item.purchaseNumber} ({item.purchaseStatus}) · Net Payable:{' '}
                      {formatInrFromPaise(item.purchasedNetPayablePaise ?? item.purchasedFinalPricePaise ?? 0)} · Paid:{' '}
                      {formatInrFromPaise(item.paidAmountPaise ?? 0)}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canManageOrders && item.reviewStatus !== 'INITIAL_APPROVED' && item.reviewStatus !== 'REJECTED' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setDeviceReviewReason('');
                          setDeviceReviewModal({
                            devicePublicId: item.devicePublicId,
                            label: `${item.brandName} ${item.modelName} (${item.imei1})`,
                            action: 'APPROVE_INITIAL',
                          });
                        }}
                      >
                        Approve Initial
                      </Button>
                    )}
                    {canManageOrders && !item.purchasePublicId && !['PURCHASED', 'RETURNED', 'REJECTED'].includes(item.itemStatus) && (
                      <>
                        {item.itemStatus === 'UNDER_INVESTIGATION' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setInvestigateOutcome('APPROVE_FOR_PURCHASE_READY');
                              setInvestigateReason('');
                              setInvestigateModal({
                                itemPublicId: item.itemPublicId,
                                label: `${item.brandName} ${item.modelName} (${item.imei1})`,
                                mode: 'RESOLVE',
                              });
                            }}
                          >
                            Resolve Investigation
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setInvestigateReason('');
                              setInvestigateModal({
                                itemPublicId: item.itemPublicId,
                                label: `${item.brandName} ${item.modelName} (${item.imei1})`,
                                mode: 'HOLD',
                              });
                            }}
                          >
                            Hold Investigation
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setRejectForm({
                              reason: '',
                              returnRequired: true,
                              returnCourierName: '',
                              returnAwbNumber: '',
                              returnTrackingUrl: '',
                              evidenceFiles: [],
                            });
                            setRejectItemModal({
                              itemPublicId: item.itemPublicId,
                              label: `${item.brandName} ${item.modelName} (${item.imei1})`,
                            });
                          }}
                        >
                          Reject & Return
                        </Button>
                      </>
                    )}
                    {canCreateOffers && !item.purchasePublicId && !['APPROVED_FOR_PURCHASE', 'PURCHASED', 'RETURNED', 'REJECTED'].includes(item.itemStatus) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          openOfferDialog(
                            detail.order.publicId,
                            item,
                            ['RECEIVED', 'UNDER_INSPECTION', 'INSPECTION_FAILED', 'INSPECTION_PASSED', 'REVISED_OFFER_SENT', 'UNDER_INVESTIGATION'].includes(
                              item.itemStatus
                            )
                              ? 'POST_INSPECTION'
                              : 'INITIAL'
                          )
                        }
                      >
                        Issue / Revise Price Offer
                      </Button>
                    )}
                    {canApprovePurchase &&
                      !item.purchasePublicId &&
                      ['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(item.itemStatus) && (
                        <Button
                          size="sm"
                          onClick={() => handleApproveItemPurchase(detail.order.publicId, [item.itemPublicId])}
                        >
                          Approve Purchase for Item
                        </Button>
                      )}
                  </div>
                </div>
              ))}
            </div>

            {/* Section 5: Uploaded Photos */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">5. Uploaded Device Photos ({detail.photos.length})</h4>
              {detail.photos.length === 0 ? (
                <p className="rounded border border-dashed border-slate-200 p-3 text-slate-500">
                  No seller device photos attached.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {detail.photos.map((p) => (
                    <button
                      key={p.publicId}
                      type="button"
                      onClick={() => setPhotoPreview({ title: `${p.imageType} — ${p.originalFilename}`, url: p.signedUrl })}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 px-3 py-2 text-left text-blue-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="truncate">
                        {p.imageType} · {p.originalFilename}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Section 6: KYC Verification */}
            <div className="rounded border border-slate-200 p-3">
              <h4 className="font-semibold text-slate-900">6. Seller KYC Verification</h4>
              {detail.kyc ? (
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-slate-600">
                    {detail.kyc.kycMethod} · Ref <span className="font-mono">{detail.kyc.verificationReference}</span>
                  </span>
                  <StatusBadge status={detail.kyc.status} />
                </div>
              ) : (
                <p className="mt-1 text-slate-500">No KYC record on file.</p>
              )}
            </div>

            {/* Section 7 & 9: Offers, Breakdowns & Clarifications */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                7 & 9. Price Offers, Revisions & Clarifications ({detail.offers.length})
              </h4>
              {detail.offers.length === 0 ? (
                <p className="text-slate-500">No price offers issued yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
                  {detail.offers.map((o) => (
                    <div key={o.offerPublicId} className="flex items-start justify-between py-2 gap-3">
                      <div className="space-y-1">
                        <p className="font-medium text-slate-800">
                          Round {o.offerRound} · {o.offerStage} · <span className="font-mono">{o.itemPublicId}</span>
                        </p>
                        {o.remarks && <p className="text-slate-500">{o.remarks}</p>}
                        {o.pricingBreakdown?.deductions && o.pricingBreakdown.deductions.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {o.pricingBreakdown.deductions.map((d) => (
                              <span key={d.ruleKey} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                                {d.label}: -{formatInrFromPaise(d.amountPaise)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <StatusBadge status={o.status} />
                        <p className="mt-0.5 font-mono font-semibold text-slate-900">
                          {formatInrFromPaise(o.offeredAmountPaise)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detail.clarifications && detail.clarifications.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="font-semibold text-amber-900">Seller Clarification Requests ({detail.clarifications.length})</p>
                  {detail.clarifications.map((c) => (
                    <div key={c.publicId} className="rounded border border-amber-200 bg-amber-50/70 p-2.5 flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">
                          Item <span className="font-mono">{c.itemPublicId}</span>: “{c.question}”
                        </p>
                        {c.responseText && <p className="mt-0.5 text-emerald-900">Reply: {c.responseText}</p>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={c.status} />
                        {canCreateOffers && c.status === 'OPEN' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setClarifyResponse('');
                              setClarifyReviseInr('');
                              setClarifyModal({
                                publicId: c.publicId,
                                itemPublicId: c.itemPublicId,
                                question: c.question,
                                currentOfferPaise:
                                  detail.items.find((i) => i.itemPublicId === c.itemPublicId)?.currentOfferPaise || 0,
                              });
                            }}
                          >
                            Reply
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 8: Inspection Details */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                8. QC Inspection Records ({detail.inspections.length})
              </h4>
              {detail.inspections.length === 0 ? (
                <p className="text-slate-500">No QC inspections recorded yet.</p>
              ) : (
                detail.inspections.map((ins) => (
                  <div key={ins.publicId} className="rounded border border-slate-200 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {ins.inspectionStage} · Grade {ins.physicalGrade} · <span className="font-mono">{ins.itemPublicId}</span>
                      </span>
                      <StatusBadge status={ins.status} />
                    </div>
                    <p className="text-slate-600">
                      Display: {ins.displayStatus || '—'} · Camera: {ins.cameraStatus || '—'} · Network:{' '}
                      {ins.networkStatus || '—'} · Battery: {ins.batteryHealthPct ?? '—'}%
                    </p>
                    {(ins.verifiedImei1 || ins.verifiedImei2) && (
                      <p className="font-mono text-slate-700">
                        Verified IMEI1: {ins.verifiedImei1 || '—'} {ins.verifiedImei2 ? `· IMEI2: ${ins.verifiedImei2}` : ''}{' '}
                        ({ins.imeiMatched ? 'Matched' : 'MISMATCH'})
                      </p>
                    )}
                    <p className="font-mono text-slate-700">
                      Recommended Price: {formatInrFromPaise(ins.recommendedPricePaise)} · Deduction:{' '}
                      {formatInrFromPaise(ins.recommendedDeductionPaise)}
                    </p>
                    {ins.componentResults && Object.keys(ins.componentResults).length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(ins.componentResults).map(([k, v]) => (
                          <span key={k} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                            {k}: <strong>{v}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {ins.photos && ins.photos.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ins.photos.map((p) => (
                          <button
                            key={p.filePublicId}
                            type="button"
                            onClick={() => setPhotoPreview({ title: `QC Photo (${ins.publicId})`, url: p.signedUrl })}
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] text-blue-700 hover:bg-slate-50 cursor-pointer"
                          >
                            View QC Photo
                          </button>
                        ))}
                      </div>
                    )}
                    {ins.isSuspicious === 1 && (
                      <p className="font-semibold text-red-700">Suspicious Flag: {ins.suspiciousReason}</p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Section 10: Logistics */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900">
                  10. Logistics & Receiving ({detail.logistics.shipments.length} shipments)
                </h4>
              </div>
              {detail.logistics.shipments.length === 0 ? (
                <p className="rounded border border-dashed border-slate-200 p-2.5 text-slate-500">
                  No shipments created yet for this order.
                </p>
              ) : (
                detail.logistics.shipments.map((s) => (
                  <div key={s.publicId} className="rounded border border-slate-200 p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{s.shipmentNumber}</p>
                        <p className="text-slate-600">
                          {s.shipmentMode}
                          {s.courierName ? ` · ${s.courierName}` : ''}
                          {s.awbNumber ? ` · AWB ${s.awbNumber}` : ''}
                          {s.checkpointName ? ` · ${s.checkpointName}` : ''}
                        </p>
                      </div>
                      <StatusBadge status={s.status} />
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                      {s.originLabel && s.destinationLabel && (
                        <span>
                          Route: {s.originLabel} → {s.destinationLabel}
                        </span>
                      )}
                      {(s.packageCount != null || s.deviceCount != null) && (
                        <span>
                          Packages: {s.packageCount ?? 1} · Devices: {s.deviceCount ?? 1}
                        </span>
                      )}
                      {s.expectedDeliveryAt && <span>ETA: {formatDateTime(s.expectedDeliveryAt)}</span>}
                      {s.actualDeliveryAt && <span>Delivered: {formatDateTime(s.actualDeliveryAt)}</span>}
                    </div>
                    {s.itemPublicIdsCsv && (
                      <p className="font-mono text-[10px] text-slate-500">Items: {s.itemPublicIdsCsv}</p>
                    )}
                  </div>
                ))
              )}
              {detail.logistics.receivingRecords.map((r) => (
                <div key={r.publicId} className="rounded border border-slate-100 bg-slate-50 p-2 text-slate-600">
                  Received {r.itemPublicId} at {r.checkpointName} · Seal {r.packageSealIntact ? 'Intact' : 'Broken'} ·{' '}
                  {formatDateTime(r.receivedAt)}
                </div>
              ))}
              {detail.logistics.checkpointOverrideHistory && detail.logistics.checkpointOverrideHistory.length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Checkpoint Override Audit Trail
                  </p>
                  {detail.logistics.checkpointOverrideHistory.map((ov) => (
                    <div key={ov.publicId} className="rounded border border-amber-200 bg-amber-50/50 p-2 text-[11px] text-slate-700">
                      <span className="font-semibold">
                        {ov.previousCheckpointCode || 'Unassigned'} → {ov.newCheckpointCode || ov.newCheckpointName}
                      </span>{' '}
                      by {ov.overriddenByCode || 'Admin'} ({formatDateTime(ov.createdAt)}): {ov.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rejections & Return Tracking + Disputes */}
            {detail.deviceRejections && detail.deviceRejections.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  Device Rejections & Return Logistics ({detail.deviceRejections.length})
                </h4>
                {detail.deviceRejections.map((rej) => (
                  <div key={rej.publicId} className="rounded border border-red-200 bg-red-50/40 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-red-900">{rej.itemPublicId}</span>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={rej.returnStatus} />
                        <StatusBadge status={rej.closureStatus} />
                      </div>
                    </div>
                    <p className="text-slate-700">{rej.rejectionReason}</p>
                    {rej.returnRequired && (
                      <p className="font-mono text-[11px] text-slate-600">
                        Courier: {rej.returnCourierName || 'Pending'} · AWB: {rej.returnAwbNumber || 'Pending'}
                      </p>
                    )}
                    {canManageOrders && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setReturnModal({
                            publicId: rej.publicId,
                            returnStatus: rej.returnStatus as 'PENDING_RETURN' | 'RETURN_DISPATCHED' | 'RETURN_DELIVERED' | 'NO_RETURN_REQUIRED',
                            returnCourierName: rej.returnCourierName || '',
                            returnAwbNumber: rej.returnAwbNumber || '',
                            returnTrackingUrl: rej.returnTrackingUrl || '',
                          })
                        }
                      >
                        Update Return Tracking
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {detail.disputes && detail.disputes.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-slate-900">Seller Disputes ({detail.disputes.length})</h4>
                {detail.disputes.map((d) => (
                  <div key={d.publicId} className="rounded border border-amber-200 bg-amber-50/50 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {d.disputeType.replaceAll('_', ' ')} {d.ticketNumber ? `(${d.ticketNumber})` : ''}
                      </span>
                      <StatusBadge status={d.status} />
                    </div>
                    <p className="text-slate-700">{d.reason}</p>
                    {d.resolutionNotes && <p className="text-emerald-900">Resolution: {d.resolutionNotes}</p>}
                    {canManageOrders && d.status !== 'RESOLVED' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setResolveDisputeModal({ publicId: d.publicId, reason: d.reason });
                          setDisputeStatus('RESOLVED');
                          setDisputeNotes(d.resolutionNotes || '');
                        }}
                      >
                        Resolve Dispute
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Section 11 & 12: Documents & Payments */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded border border-slate-200 p-3 space-y-1.5">
                <h4 className="font-semibold text-slate-900">11. Legal Documents ({detail.documents.length})</h4>
                {detail.documents.map((d) => (
                  <div key={d.publicId} className="flex items-center justify-between border-t border-slate-100 pt-1">
                    <span className="font-mono">{d.documentNumber}</span>
                    <StatusBadge status={d.status} />
                  </div>
                ))}
                {detail.documents.length === 0 && <p className="text-slate-500">None generated yet.</p>}
              </div>

              <div className="rounded border border-slate-200 p-3 space-y-1.5">
                <h4 className="font-semibold text-slate-900">
                  12. Purchases ({detail.purchases?.length ?? (detail.purchase ? 1 : 0)}) & Payments ({detail.payments.length})
                </h4>
                {(detail.purchases && detail.purchases.length > 0 ? detail.purchases : detail.purchase ? [detail.purchase] : []).map(
                  (pur) => (
                    <p key={pur.publicId} className="font-mono text-slate-700">
                      {pur.purchaseNumber} ({pur.status}) · {pur.totalItems} item(s) · {formatInrFromPaise(pur.totalAmountPaise)}
                    </p>
                  )
                )}
                {detail.payments.map((p) => (
                  <div key={p.publicId} className="flex items-center justify-between border-t border-slate-100 pt-1">
                    <span className="font-mono">{p.paymentReference}</span>
                    <StatusBadge status={p.status} />
                  </div>
                ))}
                {!detail.purchase && (!detail.purchases || detail.purchases.length === 0) && (
                  <p className="text-slate-500">No purchase approved yet.</p>
                )}
              </div>
            </div>

            {/* Section 13: Status Timeline */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">13. Order Status Timeline</h4>
              <div className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
                {detail.timeline.map((t, idx) => (
                  <div key={idx} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-semibold text-slate-800">
                        {t.fromStatus ? `${t.fromStatus} → ` : ''}
                        {t.toStatus}
                      </span>
                      {t.changeReason && <p className="text-slate-500">{t.changeReason}</p>}
                    </div>
                    <span className="text-slate-500">{formatDateTime(t.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Section 14: Internal Notes */}
            <div className="space-y-2 border-t border-slate-200 pt-4">
              <h4 className="text-sm font-semibold text-slate-900">14. Internal Operations Notes</h4>
              <Textarea
                rows={2}
                placeholder="Add internal coordination note..."
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
              />
              <Button size="sm" onClick={handleAddOrderNote} loading={noteSaving} disabled={!noteInput.trim()}>
                Add Note
              </Button>
              <div className="divide-y divide-slate-100">
                {detail.internalNotes.map((n) => (
                  <div key={n.publicId} className="py-2">
                    <p className="font-semibold text-slate-800">
                      {n.authorName} · <span className="font-normal text-slate-500">{formatDateTime(n.createdAt)}</span>
                    </p>
                    <p className="mt-0.5 text-slate-700">{n.noteBody}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Issue / Revise Offer Modal with Rule Calculator */}
      <Modal
        open={Boolean(offerModal)}
        onClose={() => setOfferModal(null)}
        title="Issue / Revise Device Price Offer"
        subtitle={offerModal?.label}
      >
        <div className="space-y-3">
          {offerCalc && (
            <div className="rounded border border-blue-200 bg-blue-50/60 p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-blue-950">Rule-Calculated Final Offer:</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-blue-900">
                    {formatInrFromPaise(offerCalc.recommendedFinalOfferPaise)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setOfferInr(String(Math.round(offerCalc.recommendedFinalOfferPaise / 100)))}
                  >
                    Use Calculated
                  </Button>
                </div>
              </div>
              {offerCalc.deductions.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {offerCalc.deductions.map((d) => (
                    <span key={d.ruleKey} className="rounded bg-white px-2 py-0.5 border border-blue-200 font-mono text-[10px]">
                      {d.label}: -{formatInrFromPaise(d.amountPaise)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <Select
            label="Offer Stage"
            value={offerStage}
            onChange={(e) => setOfferStage(e.target.value as typeof offerStage)}
            options={[
              { value: 'INITIAL', label: 'Initial Valuation Offer' },
              { value: 'POST_INSPECTION', label: 'Post-Inspection Final Offer' },
              { value: 'REVISED', label: 'Revised Offer (Requires Reason)' },
            ]}
          />
          <Input
            label="Offered Amount (INR)"
            type="number"
            value={offerInr}
            onChange={(e) => setOfferInr(e.target.value)}
          />
          <Textarea
            label={offerStage === 'INITIAL' ? 'Offer Remarks' : 'Mandatory Price Revision Reason *'}
            rows={3}
            placeholder="Condition justification or rule deduction explanation..."
            value={offerRemarks}
            onChange={(e) => setOfferRemarks(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOfferModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleIssueOffer} loading={offerSaving}>
              Send Offer to Seller
            </Button>
          </div>
        </div>
      </Modal>

      {/* Clarification Response Modal */}
      <Modal
        open={Boolean(clarifyModal)}
        onClose={() => setClarifyModal(null)}
        title="Reply to Seller Offer Clarification"
        subtitle={clarifyModal?.itemPublicId}
      >
        {clarifyModal && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <p className="font-semibold text-slate-700">Seller Question:</p>
              <p className="mt-1 text-slate-900">{clarifyModal.question}</p>
            </div>
            <Textarea
              label="Admin Explanation *"
              rows={3}
              placeholder="Explain valuation details or condition deductions..."
              value={clarifyResponse}
              onChange={(e) => setClarifyResponse(e.target.value)}
            />
            <Input
              label={`Optional Revised Offer (INR) — Current: ${formatInrFromPaise(clarifyModal.currentOfferPaise)}`}
              type="number"
              placeholder="Leave blank to keep existing offer amount"
              value={clarifyReviseInr}
              onChange={(e) => setClarifyReviseInr(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setClarifyModal(null)}>Cancel</Button>
              <Button onClick={handleRespondClarification} loading={clarifySaving} disabled={clarifyResponse.trim().length < 2}>
                Send Response
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Order Lifecycle Transition Modal */}
      <Modal
        open={transitionModal}
        onClose={() => setTransitionModal(false)}
        title="Transition Order Lifecycle Status"
        subtitle={detail?.order.orderNumber}
      >
        <div className="space-y-3">
          <Select
            label="Target Lifecycle State"
            value={transitionTarget}
            onChange={(e) => setTransitionTarget(e.target.value)}
            options={[
              { value: 'KYC_PENDING', label: 'KYC Pending' },
              { value: 'UNDER_INITIAL_REVIEW', label: 'Under Initial Review' },
              { value: 'ADDITIONAL_INFO_REQUIRED', label: 'Additional Information Required' },
              { value: 'INITIAL_OFFER_GENERATED', label: 'Initial Offer Generated' },
              { value: 'AWAITING_SELLER_ACCEPTANCE', label: 'Awaiting Seller Acceptance' },
              { value: 'SELLER_ACCEPTED', label: 'Seller Accepted' },
              { value: 'DISPATCH_AUTHORIZED', label: 'Dispatch Authorized' },
              { value: 'IN_TRANSIT', label: 'In Transit' },
              { value: 'RECEIVED', label: 'Received' },
              { value: 'UNDER_INSPECTION', label: 'Under Inspection' },
              { value: 'FINAL_OFFER_GENERATED', label: 'Final Offer Generated' },
              { value: 'AWAITING_FINAL_SELLER_APPROVAL', label: 'Awaiting Final Seller Approval' },
              { value: 'PURCHASE_APPROVED', label: 'Purchase Approved' },
              { value: 'PURCHASE_COMPLETED', label: 'Purchase Completed' },
              { value: 'PAYMENT_PENDING', label: 'Payment Pending' },
              { value: 'PAID', label: 'Paid' },
              { value: 'CLOSED', label: 'Closed' },
              { value: 'DISPUTED', label: 'Disputed' },
              { value: 'REJECTED', label: 'Rejected' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
          <Textarea
            label="Transition Reason *"
            rows={3}
            placeholder="Mandatory audit reason for changing order state..."
            value={transitionReason}
            onChange={(e) => setTransitionReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTransitionModal(false)}>Cancel</Button>
            <Button onClick={handleTransitionStatus} loading={transitionSaving}>Apply Transition</Button>
          </div>
        </div>
      </Modal>

      {/* Partial Purchase Selection Modal */}
      <Modal
        open={partialPurchaseModal}
        onClose={() => setPartialPurchaseModal(false)}
        title="Approve Partial / Selected Device Purchase"
        subtitle={detail?.order.orderNumber}
      >
        {detail && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Select the inspection-approved and seller-accepted devices to purchase in this batch. Remaining devices can remain rejected or under investigation.
            </p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {detail.items
                .filter((i) => !i.purchasePublicId && ['INSPECTION_PASSED', 'FINAL_APPROVED_BY_SELLER'].includes(i.itemStatus))
                .map((i) => (
                  <label key={i.itemPublicId} className="flex items-center justify-between rounded border border-slate-200 p-2.5 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedPurchaseItems.has(i.itemPublicId)}
                        onChange={() =>
                          setSelectedPurchaseItems((prev) => {
                            const next = new Set(prev);
                            if (next.has(i.itemPublicId)) next.delete(i.itemPublicId);
                            else next.add(i.itemPublicId);
                            return next;
                          })
                        }
                      />
                      <span className="font-medium text-slate-900">
                        {i.brandName} {i.modelName} ({i.imei1})
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatInrFromPaise(i.approvedPricePaise || i.currentOfferPaise)}
                    </span>
                  </label>
                ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPartialPurchaseModal(false)}>Cancel</Button>
              <Button
                disabled={selectedPurchaseItems.size === 0}
                onClick={() => handleApproveItemPurchase(detail.order.publicId, Array.from(selectedPurchaseItems))}
              >
                Approve Purchase ({selectedPurchaseItems.size})
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Investigation Hold / Resolve Modal */}
      <Modal
        open={Boolean(investigateModal)}
        onClose={() => setInvestigateModal(null)}
        title={investigateModal?.mode === 'HOLD' ? 'Hold Device Under Investigation' : 'Resolve Device Investigation'}
        subtitle={investigateModal?.label}
      >
        <div className="space-y-3">
          {investigateModal?.mode === 'RESOLVE' && (
            <Select
              label="Investigation Outcome"
              value={investigateOutcome}
              onChange={(e) => setInvestigateOutcome(e.target.value as typeof investigateOutcome)}
              options={[
                { value: 'APPROVE_FOR_PURCHASE_READY', label: 'Clear & Mark Ready for Purchase' },
                { value: 'REJECT', label: 'Confirm Rejection & Trigger Return' },
              ]}
            />
          )}
          <Textarea
            label={investigateModal?.mode === 'HOLD' ? 'Investigation Reason *' : 'Resolution Findings *'}
            rows={3}
            placeholder="Document IMEI check, hardware diagnostics, or verification notes..."
            value={investigateReason}
            onChange={(e) => setInvestigateReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInvestigateModal(null)}>Cancel</Button>
            <Button onClick={handleInvestigationSubmit} loading={investigateSaving}>Confirm</Button>
          </div>
        </div>
      </Modal>

      {/* Reject & Return Device Modal */}
      <Modal
        open={Boolean(rejectItemModal)}
        onClose={() => setRejectItemModal(null)}
        title="Reject Device & Record Return Logistics"
        subtitle={rejectItemModal?.label}
      >
        <div className="space-y-3">
          <Textarea
            label="Rejection Reason *"
            rows={3}
            placeholder="Describe inspection mismatch, lock issue, or hardware fault..."
            value={rejectForm.reason}
            onChange={(e) => setRejectForm((f) => ({ ...f, reason: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={rejectForm.returnRequired}
              onChange={(e) => setRejectForm((f) => ({ ...f, returnRequired: e.target.checked }))}
            />
            Physical Return to Seller Required
          </label>
          {rejectForm.returnRequired && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                label="Return Courier (Optional)"
                value={rejectForm.returnCourierName}
                onChange={(e) => setRejectForm((f) => ({ ...f, returnCourierName: e.target.value }))}
              />
              <Input
                label="Return AWB (Optional)"
                value={rejectForm.returnAwbNumber}
                onChange={(e) => setRejectForm((f) => ({ ...f, returnAwbNumber: e.target.value }))}
              />
            </div>
          )}
          <FileUploader
            category="DEVICE_PHOTO"
            label="Upload Inspection Evidence (Optional)"
            onUploaded={(file) => setRejectForm((f) => ({ ...f, evidenceFiles: [...f.evidenceFiles, file] }))}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectItemModal(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleRejectOrderItem} loading={rejectSaving}>Reject Device</Button>
          </div>
        </div>
      </Modal>

      {/* Update Return Tracking Modal */}
      <Modal
        open={Boolean(returnModal)}
        onClose={() => setReturnModal(null)}
        title="Update Rejected Device Return Tracking"
        subtitle={returnModal?.publicId}
      >
        {returnModal && (
          <div className="space-y-3">
            <Select
              label="Return Status"
              value={returnModal.returnStatus}
              onChange={(e) =>
                setReturnModal((m) => (m ? { ...m, returnStatus: e.target.value as typeof m.returnStatus } : m))
              }
              options={[
                { value: 'PENDING_RETURN', label: 'Pending Return Dispatch' },
                { value: 'RETURN_DISPATCHED', label: 'Return Dispatched' },
                { value: 'RETURN_DELIVERED', label: 'Return Delivered to Seller (Closes Case)' },
                { value: 'NO_RETURN_REQUIRED', label: 'No Return Required' },
              ]}
            />
            <Input
              label="Return Courier Name"
              value={returnModal.returnCourierName}
              onChange={(e) => setReturnModal((m) => (m ? { ...m, returnCourierName: e.target.value } : m))}
            />
            <Input
              label="Return AWB Number"
              value={returnModal.returnAwbNumber}
              onChange={(e) => setReturnModal((m) => (m ? { ...m, returnAwbNumber: e.target.value } : m))}
            />
            <Input
              label="Tracking URL (Optional)"
              value={returnModal.returnTrackingUrl}
              onChange={(e) => setReturnModal((m) => (m ? { ...m, returnTrackingUrl: e.target.value } : m))}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setReturnModal(null)}>Cancel</Button>
              <Button onClick={handleUpdateReturnTracking} loading={returnSaving}>Save Tracking</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Resolve Dispute Modal */}
      <Modal
        open={Boolean(resolveDisputeModal)}
        onClose={() => setResolveDisputeModal(null)}
        title="Resolve Seller Dispute"
        subtitle={resolveDisputeModal?.publicId}
      >
        {resolveDisputeModal && (
          <div className="space-y-3 text-xs">
            <p className="rounded border border-slate-200 bg-slate-50 p-2.5 text-slate-700">
              {resolveDisputeModal.reason}
            </p>
            <Select
              label="Resolution Status"
              value={disputeStatus}
              onChange={(e) => setDisputeStatus(e.target.value as typeof disputeStatus)}
              options={[
                { value: 'UNDER_REVIEW', label: 'Under Review' },
                { value: 'RESOLVED', label: 'Resolved' },
                { value: 'DISMISSED', label: 'Dismissed' },
              ]}
            />
            <Textarea
              label="Resolution Notes *"
              rows={3}
              placeholder="Explain outcome to seller..."
              value={disputeNotes}
              onChange={(e) => setDisputeNotes(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setResolveDisputeModal(null)}>Cancel</Button>
              <Button onClick={handleResolveDispute} loading={disputeSaving}>Save Resolution</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Save Filter Modal */}
      <Modal open={saveFilterModalOpen} onClose={() => setSaveFilterModalOpen(false)} title="Save Filter Preset">
        <div className="space-y-3">
          <Input
            label="Preset Name"
            placeholder="e.g. High Value Bulk Orders"
            value={newFilterName}
            onChange={(e) => setNewFilterName(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaveFilterModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveFilter} disabled={!newFilterName.trim()}>
              Save Filter
            </Button>
          </div>
        </div>
      </Modal>

      {/* Quick Device Review Modal */}
      <Modal
        open={Boolean(deviceReviewModal)}
        onClose={() => setDeviceReviewModal(null)}
        title={`Device Review: ${deviceReviewModal?.action.replaceAll('_', ' ') || ''}`}
        subtitle={deviceReviewModal?.label}
      >
        <div className="space-y-3">
          <Textarea
            label={deviceReviewModal?.action === 'APPROVE_INITIAL' ? 'Remarks (Optional)' : 'Reason / Instructions for Seller'}
            rows={3}
            placeholder="Provide reason or additional photo instructions..."
            value={deviceReviewReason}
            onChange={(e) => setDeviceReviewReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeviceReviewModal(null)}>
              Cancel
            </Button>
            <Button
              variant={deviceReviewModal?.action === 'REJECT' ? 'danger' : 'primary'}
              onClick={handleQuickDeviceReview}
              loading={deviceReviewSaving}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>

      {/* Photo Preview Modal */}
      <Modal
        open={Boolean(photoPreview)}
        onClose={() => setPhotoPreview(null)}
        title={photoPreview?.title || 'Device Photo'}
        maxWidth="max-w-3xl"
      >
        {photoPreview && (
          <div className="flex justify-center rounded border border-slate-200 bg-slate-100 p-2">
            <img src={photoPreview.url} alt={photoPreview.title} className="max-h-[65vh] object-contain" />
          </div>
        )}
      </Modal>

      {/* Bulk Cancel Confirm */}
      <ConfirmDialog
        open={bulkCancelOpen}
        onClose={() => setBulkCancelOpen(false)}
        onConfirm={() => runBulkAction({ action: 'CANCEL', reason: bulkCancelReason || 'Cancelled via bulk action' })}
        title="Cancel Selected Orders"
        message={`Cancel ${selectedKeys.size} selected order(s)? Completed or purchase-approved orders will be skipped safely.`}
        confirmLabel="Cancel Orders"
        danger
        loading={bulkSaving}
      />

      {/* Checkpoint Override Modal */}
      <Modal
        open={overrideCpModal}
        onClose={() => setOverrideCpModal(false)}
        title="Override Assigned Checkpoint"
        subtitle={detail?.order.orderNumber}
      >
        <div className="space-y-3 text-xs">
          <Select
            label="Target Active Checkpoint *"
            value={overrideCpId}
            onChange={(e) => setOverrideCpId(e.target.value)}
            options={
              checkpointOptions.length > 0
                ? checkpointOptions.map((c) => ({
                    value: c.publicId,
                    label: `${c.code} · ${c.name} (${c.city} - ${c.pincode})`,
                  }))
                : [{ value: '', label: 'Loading checkpoints...' }]
            }
          />
          <Textarea
            label="Override Reason (Mandatory Audit Log) *"
            rows={3}
            placeholder="e.g. Nearest hub reached daily capacity; rerouted to regional backup hub"
            value={overrideCpReason}
            onChange={(e) => setOverrideCpReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOverrideCpModal(false)}>
              Cancel
            </Button>
            <Button onClick={handleOverrideCheckpoint} loading={overrideCpSaving}>
              Confirm Override
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
