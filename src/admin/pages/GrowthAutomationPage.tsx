import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Building2,
  CheckCircle2,
  ExternalLink,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest, formatDateTime, formatInrFromPaise } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  DatePicker,
  Drawer,
  Input,
  Modal,
  Select,
  StatusBadge,
  SvgBarChart,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

export type GrowthSection = 'analytics' | 'loyalty' | 'bulk_sellers' | 'branches';

interface BranchRow {
  publicId: string;
  branchCode: string;
  name: string;
  region: string | null;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  createdAt: string;
  managerStaffPublicId: string | null;
  managerEmployeeCode: string | null;
  managerEmail: string | null;
  assignedStaffCount: number;
  checkpointsCount: number;
  ordersCount: number;
  purchasesCount: number;
  inventoryCount: number;
  totalProcurementPaise: number;
}

interface BranchOverviewData {
  branch: BranchRow;
  staff: Array<{
    staffPublicId: string;
    employeeCode: string;
    department: string;
    designation: string;
    email: string;
    mobileNumber: string;
    branchRole: string;
    isPrimary: boolean;
    restrictToAssignedBranches: boolean;
    assignedAt: string;
  }>;
  checkpoints: Array<{
    publicId: string;
    code: string;
    name: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    capacityPerDay: number;
    status: string;
    isActive: boolean;
  }>;
  receiving: Array<{
    publicId: string;
    receivedStatus: string;
    imeiMatched: number;
    packageSealIntact: number;
    physicalMatch: number;
    receivedAt: string;
    checkpointName: string;
    imei1: string;
    brandName: string;
    modelName: string;
  }>;
  purchases: Array<{
    publicId: string;
    purchaseNumber: string;
    orderNumber: string;
    sellerName: string;
    totalItems: number;
    totalAmountPaise: number;
    status: string;
    approvedAt: string | null;
    completedAt: string | null;
  }>;
  inventorySummary: Array<{
    status: string;
    count: number;
    totalCostPaise: number;
  }>;
  inventoryItems: Array<{
    publicId: string;
    inventoryCode: string;
    imei1: string;
    brandName: string;
    modelName: string;
    variantLabel: string;
    purchaseNumber: string;
    purchaseCostPaise: number;
    conditionGrade: string;
    receivingLocation: string;
    inventoryStatus: string;
    acquiredAt: string;
  }>;
  reports: {
    totalOrders: number;
    totalReceivedDevices: number;
    totalPurchases: number;
    totalPurchasedDevices: number;
    totalProcurementPaise: number;
    totalInventoryUnits: number;
  };
}

interface StaffOptionRow {
  publicId: string;
  employeeCode: string;
  email: string;
  designation: string;
  department: string;
  isActive: boolean;
  restrictToAssignedBranches?: boolean;
  branches?: Array<{
    branchPublicId: string;
    branchCode: string;
    branchName: string;
    branchRole: string;
    isPrimary: boolean;
  }>;
}

interface GrowthAnalyticsResponse {
  sellerAcquisitionTrends: Array<{
    period: string;
    newSellers: number;
    verifiedSellers: number;
    individualCount: number;
    businessAndBulkCount: number;
  }>;
  repeatSellerRate: {
    activeSellingSellers: number;
    repeatSellers: number;
    repeatSellerRatePct: number;
    totalQualifiedOrders: number;
    explicitRepeatOrders: number;
  };
  averageProcurementValue: {
    totalPurchaseOrders: number;
    totalProcuredDevices: number;
    totalProcurementPaise: number;
    avgPurchaseOrderValuePaise: number;
    avgDevicePurchaseValuePaise: number;
  };
  modelWiseProcurement: Array<{
    brandName: string;
    modelName: string;
    devicesProcured: number;
    totalCostPaise: number;
    avgCostPaise: number;
  }>;
  conditionWiseDeductions: Array<{
    conditionGrade: string;
    deviceCount: number;
    avgInitialQuotePaise: number;
    avgFinalOfferPaise: number;
    avgDeductionPaise: number;
    avgDeductionPct: number;
  }>;
  checkpointPerformance: Array<{
    checkpointPublicId: string;
    checkpointCode: string;
    checkpointName: string;
    city: string;
    branchName: string | null;
    assignedOrders: number;
    receivedDevices: number;
    inspectionsCompleted: number;
    failedInspections: number;
    approvedPurchases: number;
  }>;
  purchaseExecutivePerformance: Array<{
    staffPublicId: string | null;
    employeeCode: string | null;
    email: string;
    designation: string | null;
    approvedPurchasesCount: number;
    totalDevicesProcured: number;
    totalProcurementPaise: number;
    avgPurchaseValuePaise: number;
  }>;
  paymentTurnaround: {
    completedPaymentsCount: number;
    avgTurnaroundHours: number;
    minTurnaroundHours: number;
    maxTurnaroundHours: number;
  };
  rejectionReasons: Array<{
    reason: string;
    count: number;
  }>;
}

interface LoyaltyOverviewResponse {
  summary: {
    totalRewards: number;
    totalRewardValuePaise: number;
    creditedValuePaise: number;
    blockedSelfReferrals: number;
    rewardedReferrals: number;
  };
  campaigns: Array<{
    publicId: string;
    code: string;
    title: string;
    description: string | null;
    campaignType: 'MILESTONE' | 'REPEAT_SELLER' | 'REFERRAL_PROGRAM' | 'PROMO_CAMPAIGN';
    sellerCategoryScope: 'ALL' | 'INDIVIDUAL' | 'SHOP' | 'BULK';
    minCompletedOrders: number;
    minDevicesSold: number;
    minOrderValuePaise: number;
    rewardType: 'FLAT_BONUS_PAISE' | 'PERCENT_BONUS' | 'POINTS';
    rewardValue: number;
    maxRewardPaise: number | null;
    referrerRewardPaise: number;
    refereeRewardPaise: number;
    isActive: boolean;
    createdAt: string;
  }>;
  rewards: Array<{
    publicId: string;
    sellerPublicId: string;
    sellerName: string;
    sellerCategory: string;
    rewardSource: string;
    milestoneKey: string | null;
    amountPaise: number;
    points: number;
    status: string;
    notes: string | null;
    creditedAt: string | null;
    createdAt: string;
    campaignTitle: string | null;
    orderNumber: string | null;
  }>;
  referrals: Array<{
    publicId: string;
    referralCodeUsed: string;
    status: string;
    fraudReason: string | null;
    referrerRewardPaise: number;
    refereeRewardPaise: number;
    rewardedAt: string | null;
    createdAt: string;
    referrerPublicId: string;
    referrerName: string;
    refereePublicId: string;
    refereeName: string;
  }>;
}

interface BulkDashboardResponse {
  kpis: {
    businessAndBulkSellers: number;
    totalBulkBatches: number;
    bulkOrdersCount: number;
    repeatOrdersCount: number;
    bulkDevicesSubmitted: number;
    bulkProcurementPaise: number;
  };
  pendingBulkOfferOrders: Array<{
    orderPublicId: string;
    orderNumber: string;
    status: string;
    submissionType: string;
    isRepeatOrder: number;
    totalDevices: number;
    createdAt: string;
    sellerPublicId: string;
    sellerName: string;
    sellerCategory: string;
    branchName: string | null;
    itemsReadyForOffer: number;
    itemsAwaitingSellerDecision: number;
  }>;
  sellerReports: Array<{
    sellerPublicId: string;
    sellerName: string;
    sellerCategory: string;
    kycStatus: string;
    mobileNumber: string;
    totalOrders: number;
    bulkOrders: number;
    repeatOrders: number;
    totalDevices: number;
    acceptedDevices: number;
    rejectedDevices: number;
    approvedSpendPaise: number;
  }>;
  recentBatches: Array<{
    publicId: string;
    filename: string;
    status: string;
    totalRows: number;
    validRows: number;
    errorRows: number;
    createdAt: string;
    sellerPublicId: string;
    sellerName: string;
  }>;
}

interface BulkOrderOfferItemDraft {
  itemPublicId: string;
  brandName: string;
  modelName: string;
  ramGb: number;
  storageGb: number;
  imei1: string;
  itemStatus: string;
  initialQuotePaise: number;
  currentOfferPaise: number;
  approvedPricePaise: number | null;
  offeredInr: string;
  remarks: string;
}

export function GrowthAutomationPage({
  section,
  onOpenOrder,
  onOpenSeller,
}: {
  section: GrowthSection;
  onOpenOrder: (orderPublicId: string) => void;
  onOpenSeller: (sellerPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // 1. Analytics state
  const [analyticsBranch, setAnalyticsBranch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [analytics, setAnalytics] = useState<GrowthAnalyticsResponse | null>(null);

  // 2. Loyalty state
  const [loyaltyTab, setLoyaltyTab] = useState<'CAMPAIGNS' | 'REWARDS' | 'REFERRALS'>('CAMPAIGNS');
  const [loyalty, setLoyalty] = useState<LoyaltyOverviewResponse | null>(null);
  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [campaignForm, setCampaignForm] = useState({
    code: '',
    title: '',
    description: '',
    campaignType: 'PROMO_CAMPAIGN' as 'MILESTONE' | 'REPEAT_SELLER' | 'REFERRAL_PROGRAM' | 'PROMO_CAMPAIGN',
    sellerCategoryScope: 'ALL' as 'ALL' | 'INDIVIDUAL' | 'SHOP' | 'BULK',
    minCompletedOrders: '1',
    minDevicesSold: '0',
    minOrderValueInr: '0',
    rewardType: 'FLAT_BONUS_PAISE' as 'FLAT_BONUS_PAISE' | 'PERCENT_BONUS' | 'POINTS',
    rewardValueInput: '500',
    maxRewardInr: '',
    referrerRewardInr: '500',
    refereeRewardInr: '250',
  });
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantForm, setGrantForm] = useState({
    sellerPublicId: '',
    amountInr: '500',
    points: '0',
    notes: '',
  });

  // 3. Bulk seller hub state
  const [bulkBranch, setBulkBranch] = useState('');
  const [bulkTab, setBulkTab] = useState<'ORDERS' | 'REPORTS' | 'BATCHES'>('ORDERS');
  const [sellerCatFilter, setSellerCatFilter] = useState('');
  const [bulkData, setBulkData] = useState<BulkDashboardResponse | null>(null);
  const [bulkOfferOrder, setBulkOfferOrder] = useState<{
    orderPublicId: string;
    orderNumber: string;
    sellerName: string;
    items: BulkOrderOfferItemDraft[];
  } | null>(null);
  const [bulkOfferStage, setBulkOfferStage] = useState<'INITIAL' | 'POST_INSPECTION' | 'REVISED'>('INITIAL');
  const [bulkOfferRemarks, setBulkOfferRemarks] = useState('');
  const [bulkOfferLoading, setBulkOfferLoading] = useState(false);

  // 4. Multi-branch ops state
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [branchOverview, setBranchOverview] = useState<BranchOverviewData | null>(null);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchRow | null>(null);
  const [branchForm, setBranchForm] = useState({
    branchCode: '',
    name: '',
    region: '',
    addressLine1: '',
    city: '',
    state: '',
    pincode: '',
    phone: '',
    email: '',
    managerStaffPublicId: '',
    isActive: true,
  });
  const [staffCatalog, setStaffCatalog] = useState<StaffOptionRow[]>([]);
  const [staffDrawerOpen, setStaffDrawerOpen] = useState(false);
  const [assignStaffForm, setAssignStaffForm] = useState({
    staffPublicId: '',
    branchRole: 'STAFF' as 'BRANCH_MANAGER' | 'STAFF' | 'INSPECTOR' | 'FINANCE' | 'VIEWER',
    isPrimary: true,
    restrictToAssignedBranches: true,
  });

  const canManageLoyalty = hasPermission('loyalty:manage');
  const canIssueBulkOffers = hasPermission('offers:create');
  const canManageBranches = hasPermission('branches:manage');
  const canReadBranches = hasPermission('branches:read') || hasPermission('checkpoints:read');

  const loadBranchesList = useCallback(async () => {
    if (!canReadBranches) return [] as BranchRow[];
    try {
      const res = await apiRequest<BranchRow[]>('/api/v1/admin/ops/branches?includeInactive=true');
      setBranches(res.data);
      return res.data;
    } catch {
      return [] as BranchRow[];
    }
  }, [canReadBranches]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (analyticsBranch) qs.set('branchPublicId', analyticsBranch);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      const [anRes] = await Promise.all([
        apiRequest<GrowthAnalyticsResponse>(`/api/v1/admin/ops/analytics/growth?${qs.toString()}`),
        loadBranchesList(),
      ]);
      setAnalytics(anRes.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load growth analytics',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  }, [analyticsBranch, dateFrom, dateTo, loadBranchesList, toast]);

  const loadLoyalty = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<LoyaltyOverviewResponse>('/api/v1/admin/ops/loyalty');
      setLoyalty(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load loyalty overview',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadBulkHub = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (bulkBranch) qs.set('branchPublicId', bulkBranch);
      const [res] = await Promise.all([
        apiRequest<BulkDashboardResponse>(`/api/v1/admin/ops/bulk-sellers/dashboard?${qs.toString()}`),
        loadBranchesList(),
      ]);
      setBulkData(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load bulk seller hub',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  }, [bulkBranch, loadBranchesList, toast]);

  const loadBranchOverview = useCallback(
    async (branchPublicId: string) => {
      if (!branchPublicId) {
        setBranchOverview(null);
        return;
      }
      try {
        const res = await apiRequest<BranchOverviewData>(
          `/api/v1/admin/ops/branches/${branchPublicId}/overview`
        );
        setBranchOverview(res.data);
      } catch (err) {
        toast({
          type: 'error',
          title: 'Failed to load branch overview',
          description: err instanceof Error ? err.message : 'Error',
        });
      }
    },
    [toast]
  );

  const loadBranchesWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const list = await loadBranchesList();
      if (hasPermission('admin:roles')) {
        try {
          const staffRes = await apiRequest<StaffOptionRow[]>('/api/v1/admin/ops/staff');
          setStaffCatalog(staffRes.data);
        } catch {
          setStaffCatalog([]);
        }
      }
      const nextId =
        selectedBranchId && list.some((b) => b.publicId === selectedBranchId)
          ? selectedBranchId
          : list[0]?.publicId || '';
      if (nextId) {
        setSelectedBranchId(nextId);
        await loadBranchOverview(nextId);
      } else {
        setBranchOverview(null);
      }
    } finally {
      setLoading(false);
    }
  }, [hasPermission, loadBranchOverview, loadBranchesList, selectedBranchId]);

  useEffect(() => {
    if (section === 'analytics') loadAnalytics();
    if (section === 'loyalty') loadLoyalty();
    if (section === 'bulk_sellers') loadBulkHub();
    if (section === 'branches') loadBranchesWorkspace();
  }, [section, loadAnalytics, loadLoyalty, loadBulkHub, loadBranchesWorkspace]);

  const branchOptions = useMemo(
    () => [
      { value: '', label: 'All Accessible Branches' },
      ...branches.map((b) => ({
        value: b.publicId,
        label: `${b.branchCode} — ${b.name} (${b.city})`,
      })),
    ],
    [branches]
  );

  // =========================================================================
  // LOYALTY HANDLERS
  // =========================================================================
  const handleCreateCampaign = async () => {
    setSaving(true);
    try {
      const rewardRaw = Number(campaignForm.rewardValueInput || 0);
      const rewardValue =
        campaignForm.rewardType === 'FLAT_BONUS_PAISE' ? Math.round(rewardRaw * 100) : Math.round(rewardRaw);

      await apiRequest('/api/v1/admin/ops/loyalty/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          code: campaignForm.code.trim().toUpperCase(),
          title: campaignForm.title.trim(),
          description: campaignForm.description.trim() || undefined,
          campaignType: campaignForm.campaignType,
          sellerCategoryScope: campaignForm.sellerCategoryScope,
          minCompletedOrders: Math.max(0, Number(campaignForm.minCompletedOrders || 0)),
          minDevicesSold: Math.max(0, Number(campaignForm.minDevicesSold || 0)),
          minOrderValuePaise: Math.max(0, Math.round(Number(campaignForm.minOrderValueInr || 0) * 100)),
          rewardType: campaignForm.rewardType,
          rewardValue,
          maxRewardPaise: campaignForm.maxRewardInr.trim()
            ? Math.round(Number(campaignForm.maxRewardInr) * 100)
            : undefined,
          referrerRewardPaise: Math.max(0, Math.round(Number(campaignForm.referrerRewardInr || 0) * 100)),
          refereeRewardPaise: Math.max(0, Math.round(Number(campaignForm.refereeRewardInr || 0) * 100)),
          isActive: true,
        }),
      });
      toast({ type: 'success', title: 'Loyalty campaign created' });
      setCampaignModalOpen(false);
      setCampaignForm({
        code: '',
        title: '',
        description: '',
        campaignType: 'PROMO_CAMPAIGN',
        sellerCategoryScope: 'ALL',
        minCompletedOrders: '1',
        minDevicesSold: '0',
        minOrderValueInr: '0',
        rewardType: 'FLAT_BONUS_PAISE',
        rewardValueInput: '500',
        maxRewardInr: '',
        referrerRewardInr: '500',
        refereeRewardInr: '250',
      });
      loadLoyalty();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to create campaign',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCampaign = async (c: LoyaltyOverviewResponse['campaigns'][number]) => {
    try {
      await apiRequest(`/api/v1/admin/ops/loyalty/campaigns/${c.publicId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !c.isActive }),
      });
      toast({ type: 'success', title: `Campaign ${c.code} ${!c.isActive ? 'activated' : 'paused'}` });
      loadLoyalty();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to update campaign',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleUpdateRewardStatus = async (
    rewardPublicId: string,
    status: 'APPROVED' | 'CREDITED' | 'REVOKED'
  ) => {
    try {
      await apiRequest(`/api/v1/admin/ops/loyalty/rewards/${rewardPublicId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast({ type: 'success', title: `Reward marked ${status}` });
      loadLoyalty();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Reward status update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleGrantManualReward = async () => {
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/ops/loyalty/rewards', {
        method: 'POST',
        body: JSON.stringify({
          sellerPublicId: grantForm.sellerPublicId.trim(),
          amountPaise: Math.max(0, Math.round(Number(grantForm.amountInr || 0) * 100)),
          points: Math.max(0, Math.round(Number(grantForm.points || 0))),
          notes: grantForm.notes.trim(),
        }),
      });
      toast({ type: 'success', title: 'Manual loyalty reward approved' });
      setGrantModalOpen(false);
      setGrantForm({ sellerPublicId: '', amountInr: '500', points: '0', notes: '' });
      loadLoyalty();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to grant reward',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  // =========================================================================
  // BULK OFFER REVIEW HANDLERS
  // =========================================================================
  const openBulkOfferModal = async (orderRow: BulkDashboardResponse['pendingBulkOfferOrders'][number]) => {
    setBulkOfferLoading(true);
    setBulkOfferRemarks('');
    setBulkOfferStage('INITIAL');
    try {
      const res = await apiRequest<{
        order: { publicId: string; orderNumber: string; sellerName: string };
        items: Array<{
          itemPublicId: string;
          brandName: string;
          modelName: string;
          ramGb: number;
          storageGb: number;
          imei1: string;
          itemStatus: string;
          initialQuotePaise: number;
          currentOfferPaise: number;
          approvedPricePaise: number | null;
        }>;
      }>(`/api/v1/admin/ops/orders/${orderRow.orderPublicId}`);

      setBulkOfferOrder({
        orderPublicId: res.data.order.publicId,
        orderNumber: res.data.order.orderNumber,
        sellerName: res.data.order.sellerName,
        items: res.data.items.map((it) => {
          const base = it.currentOfferPaise || it.initialQuotePaise || 0;
          return {
            ...it,
            offeredInr: String(Math.round(base / 100)),
            remarks: '',
          };
        }),
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to load order items',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setBulkOfferLoading(false);
    }
  };

  const handleSubmitBulkOffers = async () => {
    if (!bulkOfferOrder) return;
    setSaving(true);
    try {
      const payload = {
        offerStage: bulkOfferStage,
        validHours: 72,
        remarks: bulkOfferRemarks.trim() || undefined,
        items: bulkOfferOrder.items.map((it) => ({
          itemPublicId: it.itemPublicId,
          offeredAmountPaise: Math.max(100, Math.round(Number(it.offeredInr || 0) * 100)),
          remarks: it.remarks.trim() || undefined,
        })),
      };
      await apiRequest(`/api/v1/admin/ops/bulk-sellers/orders/${bulkOfferOrder.orderPublicId}/bulk-offers`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast({
        type: 'success',
        title: `Bulk offers issued for ${bulkOfferOrder.orderNumber}`,
        description: `${payload.items.length} device offer(s) dispatched to seller.`,
      });
      setBulkOfferOrder(null);
      loadBulkHub();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Bulk offer submission failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  // =========================================================================
  // MULTI-BRANCH HANDLERS
  // =========================================================================
  const openCreateBranch = () => {
    setEditingBranch(null);
    setBranchForm({
      branchCode: '',
      name: '',
      region: '',
      addressLine1: '',
      city: '',
      state: '',
      pincode: '',
      phone: '',
      email: '',
      managerStaffPublicId: '',
      isActive: true,
    });
    setBranchModalOpen(true);
  };

  const openEditBranch = (b: BranchRow) => {
    setEditingBranch(b);
    setBranchForm({
      branchCode: b.branchCode,
      name: b.name,
      region: b.region || '',
      addressLine1: b.addressLine1,
      city: b.city,
      state: b.state,
      pincode: b.pincode,
      phone: b.phone || '',
      email: b.email || '',
      managerStaffPublicId: b.managerStaffPublicId || '',
      isActive: b.isActive,
    });
    setBranchModalOpen(true);
  };

  const handleSaveBranch = async () => {
    setSaving(true);
    try {
      const payload = {
        name: branchForm.name.trim(),
        region: branchForm.region.trim() || undefined,
        addressLine1: branchForm.addressLine1.trim(),
        city: branchForm.city.trim(),
        state: branchForm.state.trim(),
        pincode: branchForm.pincode.trim(),
        phone: branchForm.phone.trim() || undefined,
        email: branchForm.email.trim() || undefined,
        managerStaffPublicId: branchForm.managerStaffPublicId || undefined,
        isActive: branchForm.isActive,
      };
      if (editingBranch) {
        await apiRequest(`/api/v1/admin/ops/branches/${editingBranch.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast({ type: 'success', title: `Branch ${editingBranch.branchCode} updated` });
      } else {
        const res = await apiRequest<{ publicId: string }>('/api/v1/admin/ops/branches', {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            branchCode: branchForm.branchCode.trim().toUpperCase(),
          }),
        });
        toast({ type: 'success', title: 'Branch created' });
        setSelectedBranchId(res.data.publicId);
      }
      setBranchModalOpen(false);
      await loadBranchesWorkspace();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to save branch',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAssignStaff = async () => {
    if (!branchOverview || !assignStaffForm.staffPublicId.trim()) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/branches/${branchOverview.branch.publicId}/staff`, {
        method: 'POST',
        body: JSON.stringify({
          staffPublicId: assignStaffForm.staffPublicId.trim(),
          branchRole: assignStaffForm.branchRole,
          isPrimary: assignStaffForm.isPrimary,
          restrictToAssignedBranches: assignStaffForm.restrictToAssignedBranches,
        }),
      });
      toast({ type: 'success', title: 'Staff assigned to branch' });
      setAssignStaffForm((prev) => ({ ...prev, staffPublicId: '' }));
      await loadBranchesWorkspace();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Staff assignment failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStaffBranchScope = async (staffPublicId: string, nextRestricted: boolean) => {
    try {
      await apiRequest(`/api/v1/admin/ops/staff/${staffPublicId}/branch-scope`, {
        method: 'PATCH',
        body: JSON.stringify({ restrictToAssignedBranches: nextRestricted }),
      });
      toast({
        type: 'success',
        title: nextRestricted ? 'Branch restriction enforced' : 'Unrestricted cross-branch access enabled',
      });
      await loadBranchesWorkspace();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to update branch scope',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleRemoveStaffFromBranch = async (staffPublicId: string) => {
    if (!branchOverview) return;
    try {
      await apiRequest(
        `/api/v1/admin/ops/branches/${branchOverview.branch.publicId}/staff/${staffPublicId}`,
        { method: 'DELETE' }
      );
      toast({ type: 'success', title: 'Staff removed from branch' });
      await loadBranchesWorkspace();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to remove staff',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  // =========================================================================
  // SECTION 1: GROWTH ANALYTICS (9 REAL SQL DATASETS)
  // =========================================================================
  if (section === 'analytics') {
    const modelColumns: ColumnDef<GrowthAnalyticsResponse['modelWiseProcurement'][number]>[] = [
      {
        key: 'model',
        header: 'Brand & Model',
        render: (r) => <span className="font-medium text-slate-900">{r.brandName} {r.modelName}</span>,
      },
      {
        key: 'devicesProcured',
        header: 'Units Procured',
        align: 'right',
        render: (r) => <span className="font-mono">{r.devicesProcured}</span>,
      },
      {
        key: 'avgCostPaise',
        header: 'Avg Device Cost',
        align: 'right',
        render: (r) => <span className="font-mono">{formatInrFromPaise(r.avgCostPaise)}</span>,
      },
      {
        key: 'totalCostPaise',
        header: 'Total Spend',
        align: 'right',
        render: (r) => <span className="font-mono font-semibold text-slate-900">{formatInrFromPaise(r.totalCostPaise)}</span>,
      },
    ];

    const deductionColumns: ColumnDef<GrowthAnalyticsResponse['conditionWiseDeductions'][number]>[] = [
      {
        key: 'conditionGrade',
        header: 'Declared Condition',
        render: (r) => <StatusBadge status={r.conditionGrade} />,
      },
      {
        key: 'deviceCount',
        header: 'Devices',
        align: 'right',
        render: (r) => <span className="font-mono">{r.deviceCount}</span>,
      },
      {
        key: 'avgInitialQuotePaise',
        header: 'Avg Indicative Quote',
        align: 'right',
        render: (r) => <span className="font-mono">{formatInrFromPaise(r.avgInitialQuotePaise)}</span>,
      },
      {
        key: 'avgFinalOfferPaise',
        header: 'Avg Final/Approved',
        align: 'right',
        render: (r) => <span className="font-mono">{formatInrFromPaise(r.avgFinalOfferPaise)}</span>,
      },
      {
        key: 'avgDeductionPaise',
        header: 'Avg Deduction',
        align: 'right',
        render: (r) => (
          <span className="font-mono text-amber-700">
            {formatInrFromPaise(r.avgDeductionPaise)} ({r.avgDeductionPct}%)
          </span>
        ),
      },
    ];

    const checkpointColumns: ColumnDef<GrowthAnalyticsResponse['checkpointPerformance'][number]>[] = [
      {
        key: 'cp',
        header: 'Checkpoint',
        render: (r) => (
          <div>
            <p className="font-medium text-slate-900">{r.checkpointName}</p>
            <p className="font-mono text-xs text-slate-500">
              {r.checkpointCode} · {r.city} {r.branchName ? `· ${r.branchName}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'assignedOrders',
        header: 'Assigned Orders',
        align: 'right',
        render: (r) => <span className="font-mono">{r.assignedOrders}</span>,
      },
      {
        key: 'receivedDevices',
        header: 'Received',
        align: 'right',
        render: (r) => <span className="font-mono">{r.receivedDevices}</span>,
      },
      {
        key: 'inspections',
        header: 'Inspections / Failed',
        align: 'right',
        render: (r) => (
          <span className="font-mono">
            {r.inspectionsCompleted} / <span className="text-red-600">{r.failedInspections}</span>
          </span>
        ),
      },
      {
        key: 'approvedPurchases',
        header: 'Purchases',
        align: 'right',
        render: (r) => <span className="font-mono font-semibold text-emerald-700">{r.approvedPurchases}</span>,
      },
    ];

    const execColumns: ColumnDef<GrowthAnalyticsResponse['purchaseExecutivePerformance'][number]>[] = [
      {
        key: 'staff',
        header: 'Purchase Executive',
        render: (r) => (
          <div>
            <p className="font-mono text-xs font-semibold text-slate-900">{r.employeeCode || r.email}</p>
            <p className="text-xs text-slate-500">{r.designation || r.email}</p>
          </div>
        ),
      },
      {
        key: 'approvedPurchasesCount',
        header: 'Approved Orders',
        align: 'right',
        render: (r) => <span className="font-mono">{r.approvedPurchasesCount}</span>,
      },
      {
        key: 'totalDevicesProcured',
        header: 'Devices',
        align: 'right',
        render: (r) => <span className="font-mono">{r.totalDevicesProcured}</span>,
      },
      {
        key: 'avgPurchaseValuePaise',
        header: 'Avg Purchase',
        align: 'right',
        render: (r) => <span className="font-mono">{formatInrFromPaise(r.avgPurchaseValuePaise)}</span>,
      },
      {
        key: 'totalProcurementPaise',
        header: 'Total Value',
        align: 'right',
        render: (r) => <span className="font-mono font-semibold text-slate-900">{formatInrFromPaise(r.totalProcurementPaise)}</span>,
      },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Growth & Procurement Analytics</h1>
            <p className="text-xs text-slate-500">
              Real-time SQL metrics across seller acquisition, repeat sellers, model mix, condition deductions, checkpoints, executives, payment turnaround, and rejections.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={loadAnalytics} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Analytics
          </Button>
        </div>

        <Card>
          <div className="grid gap-3 md:grid-cols-4 items-end">
            <Select
              label="Branch Scope"
              value={analyticsBranch}
              onChange={(e) => setAnalyticsBranch(e.target.value)}
              options={branchOptions}
            />
            <DatePicker label="Date From" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <DatePicker label="Date To" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onClick={loadAnalytics}>
                <BarChart3 className="h-3.5 w-3.5" />
                Apply Filters
              </Button>
              {(analyticsBranch || dateFrom || dateTo) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setAnalyticsBranch('');
                    setDateFrom('');
                    setDateTo('');
                  }}
                >
                  Reset
                </Button>
              )}
            </div>
          </div>
        </Card>

        {analytics && (
          <>
            {/* Top KPI strip: Repeat Seller Rate, Average Procurement Value, Payment Turnaround */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <p className="text-xs font-medium text-slate-500">Repeat Seller Rate</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                  {analytics.repeatSellerRate.repeatSellerRatePct}%
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {analytics.repeatSellerRate.repeatSellers} / {analytics.repeatSellerRate.activeSellingSellers} sellers ·{' '}
                  {analytics.repeatSellerRate.explicitRepeatOrders} repeat orders
                </p>
              </Card>

              <Card>
                <p className="text-xs font-medium text-slate-500">Avg Procurement Order Value</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                  {formatInrFromPaise(analytics.averageProcurementValue.avgPurchaseOrderValuePaise)}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  Avg Device: {formatInrFromPaise(analytics.averageProcurementValue.avgDevicePurchaseValuePaise)}
                </p>
              </Card>

              <Card>
                <p className="text-xs font-medium text-slate-500">Total Procured Value</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                  {formatInrFromPaise(analytics.averageProcurementValue.totalProcurementPaise)}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {analytics.averageProcurementValue.totalPurchaseOrders} POs ·{' '}
                  {analytics.averageProcurementValue.totalProcuredDevices} units
                </p>
              </Card>

              <Card>
                <p className="text-xs font-medium text-slate-500">Avg Payment Turnaround</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                  {analytics.paymentTurnaround.avgTurnaroundHours} hrs
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {analytics.paymentTurnaround.completedPaymentsCount} settled · Min {analytics.paymentTurnaround.minTurnaroundHours}h / Max{' '}
                  {analytics.paymentTurnaround.maxTurnaroundHours}h
                </p>
              </Card>
            </div>

            {/* Seller Acquisition Trends & Rejection Reasons Charts */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card
                title="Seller Acquisition Trends (Monthly)"
                subtitle="New verified, individual, and shop/bulk sellers registered"
              >
                <SvgBarChart
                  data={analytics.sellerAcquisitionTrends.map((t) => ({
                    label: t.period,
                    value: t.newSellers,
                    secondary: `${t.verifiedSellers} KYC verified · ${t.businessAndBulkCount} bulk/shop`,
                  }))}
                  valueFormatter={(v) => `${v} sellers`}
                  emptyLabel="No seller acquisition data in selected window"
                />
              </Card>

              <Card
                title="Device Rejection Reasons"
                subtitle="Aggregated inspection, IMEI, and lock rejection causes"
              >
                <SvgBarChart
                  data={analytics.rejectionReasons.map((r) => ({
                    label: r.reason,
                    value: r.count,
                  }))}
                  valueFormatter={(v) => `${v} devices`}
                  emptyLabel="No rejection records in selected scope"
                />
              </Card>
            </div>

            {/* Model-wise Procurement & Condition-wise Deductions */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Model-Wise Procurement" subtitle="Units procured and average purchase price by model">
                <DataTable
                  columns={modelColumns}
                  data={analytics.modelWiseProcurement}
                  rowKey={(r) => `${r.brandName}-${r.modelName}`}
                  emptyTitle="No model procurement records"
                  emptyDescription="Approved purchases will populate model-wise procurement metrics."
                />
              </Card>

              <Card
                title="Condition-Wise Deductions"
                subtitle="Variance between initial indicative quote and final approved price"
              >
                <DataTable
                  columns={deductionColumns}
                  data={analytics.conditionWiseDeductions}
                  rowKey={(r) => r.conditionGrade}
                  emptyTitle="No condition variance data"
                  emptyDescription="Submitted sell order items populate condition-wise deduction metrics."
                />
              </Card>
            </div>

            {/* Checkpoint Performance & Purchase Executive Performance */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Checkpoint Performance" subtitle="Receiving, inspection pass/fail, and purchase conversion">
                <DataTable
                  columns={checkpointColumns}
                  data={analytics.checkpointPerformance}
                  rowKey={(r) => r.checkpointPublicId}
                  emptyTitle="No checkpoint metrics"
                  emptyDescription="Assign checkpoints and process orders to track hub throughput."
                />
              </Card>

              <Card
                title="Purchase Executive Performance"
                subtitle="Purchase approvals, unit volume, and spend by staff executive"
              >
                <DataTable
                  columns={execColumns}
                  data={analytics.purchaseExecutivePerformance}
                  rowKey={(r) => r.staffPublicId || r.email}
                  emptyTitle="No purchase executive metrics"
                  emptyDescription="Approved purchase records will appear here."
                />
              </Card>
            </div>
          </>
        )}
      </div>
    );
  }

  // =========================================================================
  // SECTION 2: SELLER LOYALTY, REFERRALS & PROMOTIONAL CAMPAIGNS
  // =========================================================================
  if (section === 'loyalty') {
    const campaignColumns: ColumnDef<LoyaltyOverviewResponse['campaigns'][number]>[] = [
      {
        key: 'code',
        header: 'Campaign',
        render: (c) => (
          <div>
            <p className="font-semibold text-slate-900">{c.title}</p>
            <p className="font-mono text-xs text-slate-500">
              {c.code} · {c.campaignType} · Scope: {c.sellerCategoryScope}
            </p>
          </div>
        ),
      },
      {
        key: 'criteria',
        header: 'Qualification Thresholds',
        render: (c) => (
          <div className="font-mono text-xs text-slate-600">
            <p>
              Orders &ge; {c.minCompletedOrders} · Devices &ge; {c.minDevicesSold}
            </p>
            {c.minOrderValuePaise > 0 && <p>Min PO: {formatInrFromPaise(c.minOrderValuePaise)}</p>}
          </div>
        ),
      },
      {
        key: 'reward',
        header: 'Reward Structure',
        render: (c) => (
          <div className="font-mono text-xs text-slate-900">
            {c.campaignType === 'REFERRAL_PROGRAM' ? (
              <span>
                Referrer: {formatInrFromPaise(c.referrerRewardPaise)} · Referee: {formatInrFromPaise(c.refereeRewardPaise)}
              </span>
            ) : c.rewardType === 'FLAT_BONUS_PAISE' ? (
              <span>Flat {formatInrFromPaise(c.rewardValue)}</span>
            ) : c.rewardType === 'PERCENT_BONUS' ? (
              <span>
                {c.rewardValue}% bonus {c.maxRewardPaise ? `(cap ${formatInrFromPaise(c.maxRewardPaise)})` : ''}
              </span>
            ) : (
              <span>{c.rewardValue} pts</span>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (c) => <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />,
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (c) =>
          canManageLoyalty ? (
            <Button variant="secondary" size="sm" onClick={() => handleToggleCampaign(c)}>
              {c.isActive ? 'Pause' : 'Activate'}
            </Button>
          ) : (
            <span className="text-xs text-slate-400">Read-only</span>
          ),
      },
    ];

    const rewardColumns: ColumnDef<LoyaltyOverviewResponse['rewards'][number]>[] = [
      {
        key: 'seller',
        header: 'Seller',
        render: (r) => (
          <button
            type="button"
            onClick={() => onOpenSeller(r.sellerPublicId)}
            className="text-left hover:underline cursor-pointer"
          >
            <p className="font-medium text-blue-700">{r.sellerName}</p>
            <p className="font-mono text-xs text-slate-500">
              {r.sellerPublicId} · {r.sellerCategory}
            </p>
          </button>
        ),
      },
      {
        key: 'source',
        header: 'Source / Milestone',
        render: (r) => (
          <div>
            <p className="font-mono text-xs font-semibold text-slate-900">{r.rewardSource}</p>
            <p className="text-xs text-slate-500">
              {r.campaignTitle || r.milestoneKey || '—'} {r.orderNumber ? `· ${r.orderNumber}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'value',
        header: 'Bonus / Points',
        align: 'right',
        render: (r) => (
          <div className="font-mono text-xs">
            <p className="font-semibold text-slate-900">{formatInrFromPaise(r.amountPaise)}</p>
            {r.points > 0 && <p className="text-slate-500">{r.points} pts</p>}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (r) => <StatusBadge status={r.status} />,
      },
      {
        key: 'createdAt',
        header: 'Issued',
        render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.createdAt)}</span>,
      },
      {
        key: 'actions',
        header: 'Settlement Actions',
        align: 'right',
        render: (r) =>
          canManageLoyalty ? (
            <div className="flex justify-end gap-1.5">
              {r.status === 'EARNED' && (
                <Button variant="secondary" size="sm" onClick={() => handleUpdateRewardStatus(r.publicId, 'APPROVED')}>
                  Approve
                </Button>
              )}
              {(r.status === 'EARNED' || r.status === 'APPROVED') && (
                <Button variant="primary" size="sm" onClick={() => handleUpdateRewardStatus(r.publicId, 'CREDITED')}>
                  Credit
                </Button>
              )}
              {r.status !== 'REVOKED' && r.status !== 'CREDITED' && (
                <Button variant="ghost" size="sm" onClick={() => handleUpdateRewardStatus(r.publicId, 'REVOKED')}>
                  Revoke
                </Button>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-400">Read-only</span>
          ),
      },
    ];

    const referralColumns: ColumnDef<LoyaltyOverviewResponse['referrals'][number]>[] = [
      {
        key: 'code',
        header: 'Referral Code',
        render: (r) => <span className="font-mono text-xs font-semibold text-slate-900">{r.referralCodeUsed}</span>,
      },
      {
        key: 'referrer',
        header: 'Referrer',
        render: (r) => (
          <button type="button" onClick={() => onOpenSeller(r.referrerPublicId)} className="text-left hover:underline cursor-pointer">
            <p className="text-sm font-medium text-blue-700">{r.referrerName}</p>
            <p className="font-mono text-xs text-slate-500">{r.referrerPublicId}</p>
          </button>
        ),
      },
      {
        key: 'referee',
        header: 'Referee Seller',
        render: (r) => (
          <button type="button" onClick={() => onOpenSeller(r.refereePublicId)} className="text-left hover:underline cursor-pointer">
            <p className="text-sm font-medium text-blue-700">{r.refereeName}</p>
            <p className="font-mono text-xs text-slate-500">{r.refereePublicId}</p>
          </button>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (r) => <StatusBadge status={r.status} />,
      },
      {
        key: 'notes',
        header: 'Reward / Fraud Audit',
        render: (r) =>
          r.status === 'BLOCKED_FRAUD' ? (
            <span className="text-xs font-medium text-red-700">{r.fraudReason || 'Self-referral conflict blocked'}</span>
          ) : (
            <span className="font-mono text-xs text-slate-600">
              Referrer {formatInrFromPaise(r.referrerRewardPaise)} / Referee {formatInrFromPaise(r.refereeRewardPaise)}
            </span>
          ),
      },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Seller Loyalty, Referrals & Campaigns</h1>
            <p className="text-xs text-slate-500">
              Manage transaction milestones, repeat seller bonuses, promotional campaigns, and anti-self-referral fraud enforcement.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={loadLoyalty} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {canManageLoyalty && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setGrantModalOpen(true)}>
                  <Award className="h-3.5 w-3.5" />
                  Grant Bonus
                </Button>
                <Button variant="primary" size="sm" onClick={() => setCampaignModalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  New Campaign
                </Button>
              </>
            )}
          </div>
        </div>

        {loyalty && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <p className="text-xs font-medium text-slate-500">Total Active Rewards</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                  {loyalty.summary.totalRewards}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  Value: {formatInrFromPaise(loyalty.summary.totalRewardValuePaise)}
                </p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Credited Payouts</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                  {formatInrFromPaise(loyalty.summary.creditedValuePaise)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Disbursed to verified sellers</p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Rewarded Referrals</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                  {loyalty.summary.rewardedReferrals}
                </p>
                <p className="mt-1 text-xs text-slate-500">Qualified post-purchase referrals</p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Blocked Self-Referrals</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700">
                  {loyalty.summary.blockedSelfReferrals}
                </p>
                <p className="mt-1 text-xs text-slate-500">Matched mobile, PAN, Aadhaar, GSTIN, or payout account</p>
              </Card>
            </div>

            <Tabs
              tabs={[
                { id: 'CAMPAIGNS', label: 'Configurable Campaigns', count: loyalty.campaigns.length },
                { id: 'REWARDS', label: 'Rewards Ledger', count: loyalty.rewards.length },
                { id: 'REFERRALS', label: 'Referrals & Fraud Log', count: loyalty.referrals.length },
              ]}
              active={loyaltyTab}
              onChange={(id) => setLoyaltyTab(id as typeof loyaltyTab)}
            />

            {loyaltyTab === 'CAMPAIGNS' && (
              <Card>
                <DataTable
                  columns={campaignColumns}
                  data={loyalty.campaigns}
                  rowKey={(c) => c.publicId}
                  loading={loading}
                  emptyTitle="No loyalty campaigns configured"
                  emptyDescription="Create a milestone, repeat-seller, promotional, or referral program campaign."
                />
              </Card>
            )}

            {loyaltyTab === 'REWARDS' && (
              <Card padding={false}>
                <DataTable
                  columns={rewardColumns}
                  data={loyalty.rewards}
                  rowKey={(r) => r.publicId}
                  loading={loading}
                  emptyTitle="No loyalty rewards recorded"
                  emptyDescription="Rewards are created automatically on qualifying purchases or manually by admins."
                />
              </Card>
            )}

            {loyaltyTab === 'REFERRALS' && (
              <Card padding={false}>
                <DataTable
                  columns={referralColumns}
                  data={loyalty.referrals}
                  rowKey={(r) => r.publicId}
                  loading={loading}
                  emptyTitle="No referral activity yet"
                  emptyDescription="Seller referral redemptions and anti-self-referral fraud checks appear here."
                />
              </Card>
            )}
          </>
        )}

        {/* Create Campaign Modal */}
        <Modal
          open={campaignModalOpen}
          onClose={() => setCampaignModalOpen(false)}
          title="Create Loyalty / Promotional Campaign"
          subtitle="Configure automated milestone, repeat-seller, referral, or promotional rules"
          maxWidth="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Campaign Code"
                placeholder="e.g. REPEAT_3RD_ORDER"
                value={campaignForm.code}
                onChange={(e) => setCampaignForm((f) => ({ ...f, code: e.target.value }))}
              />
              <Input
                label="Campaign Title"
                placeholder="e.g. Repeat Seller 3rd Order Bonus"
                value={campaignForm.title}
                onChange={(e) => setCampaignForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Campaign Type"
                value={campaignForm.campaignType}
                onChange={(e) =>
                  setCampaignForm((f) => ({
                    ...f,
                    campaignType: e.target.value as typeof f.campaignType,
                  }))
                }
                options={[
                  { value: 'MILESTONE', label: 'MILESTONE (One-time threshold)' },
                  { value: 'REPEAT_SELLER', label: 'REPEAT_SELLER (Per qualifying repeat PO)' },
                  { value: 'PROMO_CAMPAIGN', label: 'PROMO_CAMPAIGN (Promotional bonus)' },
                  { value: 'REFERRAL_PROGRAM', label: 'REFERRAL_PROGRAM (Referrer & Referee)' },
                ]}
              />
              <Select
                label="Seller Category Scope"
                value={campaignForm.sellerCategoryScope}
                onChange={(e) =>
                  setCampaignForm((f) => ({
                    ...f,
                    sellerCategoryScope: e.target.value as typeof f.sellerCategoryScope,
                  }))
                }
                options={[
                  { value: 'ALL', label: 'All Sellers' },
                  { value: 'INDIVIDUAL', label: 'Individual Sellers' },
                  { value: 'SHOP', label: 'Shop / Dealer Partners' },
                  { value: 'BULK', label: 'Bulk Sellers' },
                ]}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Min Completed Orders"
                type="number"
                value={campaignForm.minCompletedOrders}
                onChange={(e) => setCampaignForm((f) => ({ ...f, minCompletedOrders: e.target.value }))}
              />
              <Input
                label="Min Devices Sold"
                type="number"
                value={campaignForm.minDevicesSold}
                onChange={(e) => setCampaignForm((f) => ({ ...f, minDevicesSold: e.target.value }))}
              />
              <Input
                label="Min PO Value (INR)"
                type="number"
                value={campaignForm.minOrderValueInr}
                onChange={(e) => setCampaignForm((f) => ({ ...f, minOrderValueInr: e.target.value }))}
              />
            </div>

            {campaignForm.campaignType === 'REFERRAL_PROGRAM' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Referrer Reward (INR)"
                  type="number"
                  value={campaignForm.referrerRewardInr}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, referrerRewardInr: e.target.value }))}
                />
                <Input
                  label="Referee Welcome Bonus (INR)"
                  type="number"
                  value={campaignForm.refereeRewardInr}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, refereeRewardInr: e.target.value }))}
                />
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Select
                  label="Reward Type"
                  value={campaignForm.rewardType}
                  onChange={(e) =>
                    setCampaignForm((f) => ({
                      ...f,
                      rewardType: e.target.value as typeof f.rewardType,
                    }))
                  }
                  options={[
                    { value: 'FLAT_BONUS_PAISE', label: 'Flat Bonus (INR)' },
                    { value: 'PERCENT_BONUS', label: 'Percentage (% of PO)' },
                    { value: 'POINTS', label: 'Loyalty Points' },
                  ]}
                />
                <Input
                  label={
                    campaignForm.rewardType === 'FLAT_BONUS_PAISE'
                      ? 'Bonus Amount (INR)'
                      : campaignForm.rewardType === 'PERCENT_BONUS'
                      ? 'Bonus Percentage (%)'
                      : 'Points'
                  }
                  type="number"
                  value={campaignForm.rewardValueInput}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, rewardValueInput: e.target.value }))}
                />
                <Input
                  label="Max Bonus Cap (INR, optional)"
                  type="number"
                  value={campaignForm.maxRewardInr}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, maxRewardInr: e.target.value }))}
                />
              </div>
            )}

            <Textarea
              label="Description"
              rows={2}
              value={campaignForm.description}
              onChange={(e) => setCampaignForm((f) => ({ ...f, description: e.target.value }))}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCampaignModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={saving} onClick={handleCreateCampaign}>
                Create Campaign
              </Button>
            </div>
          </div>
        </Modal>

        {/* Manual Grant Reward Modal */}
        <Modal
          open={grantModalOpen}
          onClose={() => setGrantModalOpen(false)}
          title="Grant Manual Loyalty Reward"
          subtitle="Approve an administrative bonus or loyalty adjustment for a verified seller"
        >
          <div className="space-y-4">
            <Input
              label="Seller Public ID"
              placeholder="e.g. sel_..."
              value={grantForm.sellerPublicId}
              onChange={(e) => setGrantForm((f) => ({ ...f, sellerPublicId: e.target.value }))}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Bonus Amount (INR)"
                type="number"
                value={grantForm.amountInr}
                onChange={(e) => setGrantForm((f) => ({ ...f, amountInr: e.target.value }))}
              />
              <Input
                label="Loyalty Points"
                type="number"
                value={grantForm.points}
                onChange={(e) => setGrantForm((f) => ({ ...f, points: e.target.value }))}
              />
            </div>
            <Textarea
              label="Approval Reason / Audit Notes"
              rows={2}
              placeholder="Minimum 3 characters..."
              value={grantForm.notes}
              onChange={(e) => setGrantForm((f) => ({ ...f, notes: e.target.value }))}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setGrantModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={saving} onClick={handleGrantManualReward}>
                Approve Loyalty Bonus
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 3: BULK SELLER HUB & BULK OFFER REVIEW
  // =========================================================================
  if (section === 'bulk_sellers') {
    const filteredSellerReports = useMemo(() => {
      if (!bulkData) return [];
      if (!sellerCatFilter) return bulkData.sellerReports;
      return bulkData.sellerReports.filter((s) => s.sellerCategory === sellerCatFilter);
    }, [bulkData, sellerCatFilter]);

    const orderColumns: ColumnDef<BulkDashboardResponse['pendingBulkOfferOrders'][number]>[] = [
      {
        key: 'orderNumber',
        header: 'Order',
        render: (o) => (
          <div>
            <button
              type="button"
              onClick={() => onOpenOrder(o.orderPublicId)}
              className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              {o.orderNumber}
              <ExternalLink className="h-3 w-3" />
            </button>
            <p className="font-mono text-[11px] text-slate-500">
              {o.submissionType} {o.isRepeatOrder ? '· REPEAT' : ''} {o.branchName ? `· ${o.branchName}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'seller',
        header: 'Seller',
        render: (o) => (
          <button
            type="button"
            onClick={() => onOpenSeller(o.sellerPublicId)}
            className="text-left hover:underline cursor-pointer"
          >
            <p className="text-sm font-medium text-slate-900">{o.sellerName}</p>
            <p className="font-mono text-xs text-slate-500">{o.sellerCategory}</p>
          </button>
        ),
      },
      {
        key: 'counts',
        header: 'Device Offer Queue',
        render: (o) => (
          <div className="font-mono text-xs text-slate-600">
            <span className="font-semibold text-slate-900">{o.totalDevices}</span> total ·{' '}
            <span className="text-blue-700">{o.itemsReadyForOffer} ready</span> ·{' '}
            <span className="text-amber-700">{o.itemsAwaitingSellerDecision} pending</span>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Order Status',
        render: (o) => <StatusBadge status={o.status} />,
      },
      {
        key: 'actions',
        header: 'Bulk Offer Actions',
        align: 'right',
        render: (o) =>
          canIssueBulkOffers ? (
            <Button
              variant="primary"
              size="sm"
              loading={bulkOfferLoading}
              onClick={() => openBulkOfferModal(o)}
            >
              <Layers className="h-3.5 w-3.5" />
              Bulk Review Offers
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => onOpenOrder(o.orderPublicId)}>
              Inspect Order
            </Button>
          ),
      },
    ];

    const sellerReportColumns: ColumnDef<BulkDashboardResponse['sellerReports'][number]>[] = [
      {
        key: 'seller',
        header: 'Seller / Partner',
        render: (s) => (
          <button
            type="button"
            onClick={() => onOpenSeller(s.sellerPublicId)}
            className="text-left hover:underline cursor-pointer"
          >
            <p className="font-medium text-blue-700">{s.sellerName}</p>
            <p className="font-mono text-xs text-slate-500">
              {s.sellerCategory} · {s.mobileNumber}
            </p>
          </button>
        ),
      },
      {
        key: 'kycStatus',
        header: 'KYC',
        render: (s) => <StatusBadge status={s.kycStatus} />,
      },
      {
        key: 'orders',
        header: 'Orders (Bulk / Repeat)',
        align: 'right',
        render: (s) => (
          <span className="font-mono text-xs">
            {s.totalOrders} ({s.bulkOrders} bulk / {s.repeatOrders} repeat)
          </span>
        ),
      },
      {
        key: 'devices',
        header: 'Units (Acc / Rej)',
        align: 'right',
        render: (s) => (
          <span className="font-mono text-xs">
            {s.totalDevices} (<span className="text-emerald-700">{s.acceptedDevices}</span> /{' '}
            <span className="text-red-600">{s.rejectedDevices}</span>)
          </span>
        ),
      },
      {
        key: 'spend',
        header: 'Approved Procurement',
        align: 'right',
        render: (s) => (
          <span className="font-mono font-semibold text-slate-900">{formatInrFromPaise(s.approvedSpendPaise)}</span>
        ),
      },
    ];

    const batchColumns: ColumnDef<BulkDashboardResponse['recentBatches'][number]>[] = [
      {
        key: 'file',
        header: 'Excel Batch File',
        render: (b) => (
          <div>
            <p className="font-medium text-slate-900">{b.filename}</p>
            <p className="font-mono text-xs text-slate-500">{b.publicId}</p>
          </div>
        ),
      },
      {
        key: 'seller',
        header: 'Seller',
        render: (b) => (
          <button type="button" onClick={() => onOpenSeller(b.sellerPublicId)} className="text-blue-700 hover:underline cursor-pointer">
            {b.sellerName}
          </button>
        ),
      },
      {
        key: 'rows',
        header: 'Rows (Valid / Errors)',
        align: 'right',
        render: (b) => (
          <span className="font-mono text-xs">
            {b.totalRows} (<span className="text-emerald-700">{b.validRows}</span> /{' '}
            <span className="text-red-600">{b.errorRows}</span>)
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (b) => <StatusBadge status={b.status} />,
      },
      {
        key: 'createdAt',
        header: 'Uploaded',
        render: (b) => <span className="font-mono text-xs text-slate-500">{formatDateTime(b.createdAt)}</span>,
      },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Bulk Seller Hub & Offer Desk</h1>
            <p className="text-xs text-slate-500">
              Review bulk Excel batches, issue item-level offers across multi-device orders, and track seller-wise procurement reports.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={bulkBranch} onChange={(e) => setBulkBranch(e.target.value)} options={branchOptions} />
            <Button variant="secondary" size="sm" onClick={loadBulkHub} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        {bulkData && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <p className="text-xs font-medium text-slate-500">Bulk & Shop Partners</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                  {bulkData.kpis.businessAndBulkSellers}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {bulkData.kpis.totalBulkBatches} Excel upload batches
                </p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Bulk Orders</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                  {bulkData.kpis.bulkOrdersCount}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {bulkData.kpis.bulkDevicesSubmitted} submitted devices
                </p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Repeat Orders</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                  {bulkData.kpis.repeatOrdersCount}
                </p>
                <p className="mt-1 text-xs text-slate-500">Cloned from prior orders</p>
              </Card>
              <Card>
                <p className="text-xs font-medium text-slate-500">Bulk Procurement Spend</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                  {formatInrFromPaise(bulkData.kpis.bulkProcurementPaise)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Approved bulk purchases</p>
              </Card>
            </div>

            <Tabs
              tabs={[
                { id: 'ORDERS', label: 'Bulk & Multi-Device Orders', count: bulkData.pendingBulkOfferOrders.length },
                { id: 'REPORTS', label: 'Seller-Wise Reports', count: filteredSellerReports.length },
                { id: 'BATCHES', label: 'Recent Excel Batches', count: bulkData.recentBatches.length },
              ]}
              active={bulkTab}
              onChange={(id) => setBulkTab(id as typeof bulkTab)}
            />

            {bulkTab === 'ORDERS' && (
              <Card padding={false}>
                <DataTable
                  columns={orderColumns}
                  data={bulkData.pendingBulkOfferOrders}
                  rowKey={(o) => o.orderPublicId}
                  loading={loading}
                  emptyTitle="No bulk or multi-device orders found"
                  emptyDescription="Bulk Excel orders and shop/dealer multi-device submissions appear here."
                />
              </Card>
            )}

            {bulkTab === 'REPORTS' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="w-56">
                    <Select
                      value={sellerCatFilter}
                      onChange={(e) => setSellerCatFilter(e.target.value)}
                      options={[
                        { value: '', label: 'All Seller Categories' },
                        { value: 'BULK', label: 'Bulk Sellers' },
                        { value: 'SHOP', label: 'Shop / Dealers' },
                        { value: 'INDIVIDUAL', label: 'Individual Sellers' },
                      ]}
                    />
                  </div>
                </div>
                <Card padding={false}>
                  <DataTable
                    columns={sellerReportColumns}
                    data={filteredSellerReports}
                    rowKey={(s) => s.sellerPublicId}
                    loading={loading}
                    emptyTitle="No seller report rows"
                    emptyDescription="Verified partner and active selling accounts appear in seller-wise reporting."
                  />
                </Card>
              </div>
            )}

            {bulkTab === 'BATCHES' && (
              <Card padding={false}>
                <DataTable
                  columns={batchColumns}
                  data={bulkData.recentBatches}
                  rowKey={(b) => b.publicId}
                  loading={loading}
                  emptyTitle="No Excel upload batches yet"
                  emptyDescription="Sellers uploading bulk .xlsx/.csv sheets populate batch history here."
                />
              </Card>
            )}
          </>
        )}

        {/* Bulk Offer Issuance Modal */}
        <Modal
          open={Boolean(bulkOfferOrder)}
          onClose={() => setBulkOfferOrder(null)}
          title={bulkOfferOrder ? `Issue Bulk Offers — ${bulkOfferOrder.orderNumber}` : 'Bulk Offer Review'}
          subtitle={bulkOfferOrder ? `Seller: ${bulkOfferOrder.sellerName} · Edit per-device offers below` : undefined}
          maxWidth="max-w-4xl"
        >
          {bulkOfferOrder && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Offer Stage"
                  value={bulkOfferStage}
                  onChange={(e) => setBulkOfferStage(e.target.value as typeof bulkOfferStage)}
                  options={[
                    { value: 'INITIAL', label: 'INITIAL (Pre-dispatch batch offer)' },
                    { value: 'POST_INSPECTION', label: 'POST_INSPECTION (Final post-QC offer)' },
                    { value: 'REVISED', label: 'REVISED (Negotiated counter-offer)' },
                  ]}
                />
                <Input
                  label="Batch Remarks (optional)"
                  placeholder="e.g. Bulk Q4 pricing revision applied"
                  value={bulkOfferRemarks}
                  onChange={(e) => setBulkOfferRemarks(e.target.value)}
                />
              </div>

              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Device & IMEI</th>
                      <th className="px-3 py-2">Item Status</th>
                      <th className="px-3 py-2 text-right">Indicative Quote</th>
                      <th className="px-3 py-2">Offer (INR)</th>
                      <th className="px-3 py-2">Item Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkOfferOrder.items.map((item, idx) => (
                      <tr key={item.itemPublicId}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-900">
                            {item.brandName} {item.modelName} ({item.ramGb}/{item.storageGb}GB)
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{item.imei1}</p>
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={item.itemStatus} />
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">
                          {formatInrFromPaise(item.initialQuotePaise)}
                        </td>
                        <td className="px-3 py-2 w-32">
                          <input
                            type="number"
                            value={item.offeredInr}
                            onChange={(e) =>
                              setBulkOfferOrder((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((x, i) =>
                                        i === idx ? { ...x, offeredInr: e.target.value } : x
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            placeholder="Optional note..."
                            value={item.remarks}
                            onChange={(e) =>
                              setBulkOfferOrder((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((x, i) =>
                                        i === idx ? { ...x, remarks: e.target.value } : x
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <p className="font-mono text-xs text-slate-600">
                  Batch Offer Total:{' '}
                  <span className="font-semibold text-slate-900">
                    {formatInrFromPaise(
                      bulkOfferOrder.items.reduce((sum, it) => sum + Math.round(Number(it.offeredInr || 0) * 100), 0)
                    )}
                  </span>{' '}
                  across {bulkOfferOrder.items.length} device(s)
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setBulkOfferOrder(null)}>
                    Cancel
                  </Button>
                  <Button variant="primary" loading={saving} onClick={handleSubmitBulkOffers}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Issue Batch Offers
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 4: MULTI-BRANCH MANAGEMENT & BRANCH SCOPING
  // =========================================================================
  const branchColumns: ColumnDef<BranchRow>[] = [
    {
      key: 'branch',
      header: 'Branch',
      render: (b) => (
        <div>
          <p className="font-medium text-slate-900">{b.name}</p>
          <p className="font-mono text-xs text-slate-500">
            {b.branchCode} · {b.city}, {b.state} {b.pincode}
          </p>
        </div>
      ),
    },
    {
      key: 'staff',
      header: 'Staff / Hubs',
      align: 'right',
      render: (b) => (
        <span className="font-mono text-xs">
          {b.assignedStaffCount} staff · {b.checkpointsCount} checkpoints
        </span>
      ),
    },
    {
      key: 'activity',
      header: 'Orders / Purchases / Inv',
      align: 'right',
      render: (b) => (
        <span className="font-mono text-xs">
          {b.ordersCount} / {b.purchasesCount} / {b.inventoryCount}
        </span>
      ),
    },
    {
      key: 'spend',
      header: 'Procurement',
      align: 'right',
      render: (b) => (
        <span className="font-mono font-semibold text-slate-900">{formatInrFromPaise(b.totalProcurementPaise)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) => <StatusBadge status={b.isActive ? 'ACTIVE' : 'INACTIVE'} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (b) => (
        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button
            variant={selectedBranchId === b.publicId ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setSelectedBranchId(b.publicId);
              loadBranchOverview(b.publicId);
            }}
          >
            Inspect
          </Button>
          {canManageBranches && (
            <Button variant="ghost" size="sm" onClick={() => openEditBranch(b)}>
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Multi-Branch Operations & Access Control</h1>
          <p className="text-xs text-slate-500">
            Manage regional branches, inspect branch-wise staff, checkpoints, receiving, purchases, inventory, and enforce branch-level staff restrictions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadBranchesWorkspace} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          {canManageBranches && (
            <Button variant="primary" size="sm" onClick={openCreateBranch}>
              <Plus className="h-3.5 w-3.5" />
              New Branch
            </Button>
          )}
        </div>
      </div>

      <Card padding={false}>
        <DataTable
          columns={branchColumns}
          data={branches}
          rowKey={(b) => b.publicId}
          loading={loading}
          onRowClick={(b) => {
            setSelectedBranchId(b.publicId);
            loadBranchOverview(b.publicId);
          }}
          emptyTitle="No branches accessible"
          emptyDescription="Create a branch or contact a super administrator for branch assignment."
        />
      </Card>

      {branchOverview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  {branchOverview.branch.name} ({branchOverview.branch.branchCode})
                </h2>
                <StatusBadge status={branchOverview.branch.isActive ? 'ACTIVE' : 'INACTIVE'} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {branchOverview.branch.addressLine1}, {branchOverview.branch.city}, {branchOverview.branch.state}{' '}
                {branchOverview.branch.pincode}
              </p>
            </div>
            {canManageBranches && (
              <Button variant="secondary" size="sm" onClick={() => setStaffDrawerOpen(true)}>
                <UserPlus className="h-3.5 w-3.5" />
                Manage Branch Staff & Scoping
              </Button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Card>
              <p className="text-xs text-slate-500">Orders</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">{branchOverview.reports.totalOrders}</p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Received Devices</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {branchOverview.reports.totalReceivedDevices}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Purchases</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {branchOverview.reports.totalPurchases}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Purchased Devices</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {branchOverview.reports.totalPurchasedDevices}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Inventory Units</p>
              <p className="mt-1 font-mono text-xl font-bold text-blue-700">
                {branchOverview.reports.totalInventoryUnits}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">Procurement Value</p>
              <p className="mt-1 font-mono text-lg font-bold text-emerald-700">
                {formatInrFromPaise(branchOverview.reports.totalProcurementPaise)}
              </p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Assigned Staff & Scoping" subtitle="Staff members attached to this branch">
              {branchOverview.staff.length === 0 ? (
                <p className="text-xs text-slate-500">No staff assigned to this branch yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {branchOverview.staff.map((st) => (
                    <div key={st.staffPublicId} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {st.employeeCode} · {st.branchRole} {st.isPrimary ? '(Primary)' : ''}
                        </p>
                        <p className="text-slate-500">
                          {st.email} · {st.designation}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium ${
                            st.restrictToAssignedBranches
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {st.restrictToAssignedBranches ? 'Branch-Locked' : 'Unrestricted'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Branch Checkpoints & Inventory Mix" subtitle="Local receiving hubs and internal stock status breakdown">
              <div className="space-y-4 text-xs">
                <div>
                  <p className="mb-1.5 font-semibold text-slate-700">Checkpoints ({branchOverview.checkpoints.length})</p>
                  {branchOverview.checkpoints.length === 0 ? (
                    <p className="text-slate-500">No checkpoints mapped to this branch.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {branchOverview.checkpoints.map((cp) => (
                        <div key={cp.publicId} className="flex items-center justify-between rounded border border-slate-200 px-3 py-1.5">
                          <span>
                            <span className="font-mono font-semibold text-slate-900">{cp.code}</span> · {cp.name} ({cp.city})
                          </span>
                          <StatusBadge status={cp.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <p className="mb-1.5 font-semibold text-slate-700">Internal Inventory Breakdown</p>
                  {branchOverview.inventorySummary.length === 0 ? (
                    <p className="text-slate-500">No inventory units booked at this branch yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {branchOverview.inventorySummary.map((s) => (
                        <div key={s.status} className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1.5">
                          <StatusBadge status={s.status} />
                          <span className="font-mono font-semibold text-slate-900">{s.count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Recent Branch Purchases" subtitle="Latest approved purchases in this branch">
              {branchOverview.purchases.length === 0 ? (
                <p className="text-xs text-slate-500">No purchases recorded for this branch yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {branchOverview.purchases.slice(0, 8).map((p) => (
                    <div key={p.publicId} className="flex items-center justify-between py-2">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {p.purchaseNumber} · {p.orderNumber}
                        </p>
                        <p className="text-slate-500">
                          {p.sellerName} · {p.totalItems} unit(s)
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-slate-900">
                          {formatInrFromPaise(p.totalAmountPaise)}
                        </p>
                        <StatusBadge status={p.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Recent Branch Receiving" subtitle="Physical receiving records at branch hubs">
              {branchOverview.receiving.length === 0 ? (
                <p className="text-xs text-slate-500">No receiving logs at this branch yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {branchOverview.receiving.slice(0, 8).map((r) => (
                    <div key={r.publicId} className="flex items-center justify-between py-2">
                      <div>
                        <p className="font-medium text-slate-900">
                          {r.brandName} {r.modelName}
                        </p>
                        <p className="font-mono text-slate-500">
                          {r.imei1} · {r.checkpointName}
                        </p>
                      </div>
                      <StatusBadge status={r.receivedStatus} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Create/Edit Branch Modal */}
      <Modal
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title={editingBranch ? `Edit Branch — ${editingBranch.branchCode}` : 'Create Business Branch'}
        subtitle="Configure regional hub address, contact details, and active status"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Branch Code"
              placeholder="e.g. BLR-SOUTH-01"
              disabled={Boolean(editingBranch)}
              value={branchForm.branchCode}
              onChange={(e) => setBranchForm((f) => ({ ...f, branchCode: e.target.value }))}
            />
            <Input
              label="Branch Name"
              placeholder="e.g. Bengaluru South Hub"
              value={branchForm.name}
              onChange={(e) => setBranchForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Region"
              placeholder="e.g. SOUTH"
              value={branchForm.region}
              onChange={(e) => setBranchForm((f) => ({ ...f, region: e.target.value }))}
            />
            <Input
              label="Address Line 1"
              placeholder="Street / Sector"
              value={branchForm.addressLine1}
              onChange={(e) => setBranchForm((f) => ({ ...f, addressLine1: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="City"
              value={branchForm.city}
              onChange={(e) => setBranchForm((f) => ({ ...f, city: e.target.value }))}
            />
            <Input
              label="State"
              value={branchForm.state}
              onChange={(e) => setBranchForm((f) => ({ ...f, state: e.target.value }))}
            />
            <Input
              label="Pincode"
              value={branchForm.pincode}
              onChange={(e) => setBranchForm((f) => ({ ...f, pincode: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Phone"
              value={branchForm.phone}
              onChange={(e) => setBranchForm((f) => ({ ...f, phone: e.target.value }))}
            />
            <Input
              label="Email"
              value={branchForm.email}
              onChange={(e) => setBranchForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>

          {staffCatalog.length > 0 && (
            <Select
              label="Branch Manager (optional)"
              value={branchForm.managerStaffPublicId}
              onChange={(e) => setBranchForm((f) => ({ ...f, managerStaffPublicId: e.target.value }))}
              options={[
                { value: '', label: 'Unassigned' },
                ...staffCatalog.map((s) => ({
                  value: s.publicId,
                  label: `${s.employeeCode} — ${s.email}`,
                })),
              ]}
            />
          )}

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={branchForm.isActive}
              onChange={(e) => setBranchForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Branch is active for checkpoint, order, purchase, and inventory routing
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setBranchModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleSaveBranch}>
              {editingBranch ? 'Save Branch Changes' : 'Create Branch'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Branch Staff Assignment & Permission Scope Drawer */}
      <Drawer
        open={staffDrawerOpen}
        onClose={() => setStaffDrawerOpen(false)}
        title={branchOverview ? `Staff & Scoping — ${branchOverview.branch.branchCode}` : 'Branch Staff'}
        subtitle="Assign staff to this branch and enforce branch-level isolation"
      >
        {branchOverview && (
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <p className="text-xs font-semibold text-slate-900">Assign Staff Member to Branch</p>
              {staffCatalog.length > 0 ? (
                <Select
                  label="Select Staff Profile"
                  value={assignStaffForm.staffPublicId}
                  onChange={(e) => setAssignStaffForm((f) => ({ ...f, staffPublicId: e.target.value }))}
                  options={[
                    { value: '', label: 'Choose a staff member...' },
                    ...staffCatalog.map((s) => ({
                      value: s.publicId,
                      label: `${s.employeeCode} (${s.designation}) — ${s.email}`,
                    })),
                  ]}
                />
              ) : (
                <Input
                  label="Staff Public ID"
                  placeholder="e.g. adm_..."
                  value={assignStaffForm.staffPublicId}
                  onChange={(e) => setAssignStaffForm((f) => ({ ...f, staffPublicId: e.target.value }))}
                />
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Branch Role"
                  value={assignStaffForm.branchRole}
                  onChange={(e) =>
                    setAssignStaffForm((f) => ({
                      ...f,
                      branchRole: e.target.value as typeof f.branchRole,
                    }))
                  }
                  options={[
                    { value: 'BRANCH_MANAGER', label: 'BRANCH_MANAGER' },
                    { value: 'STAFF', label: 'STAFF' },
                    { value: 'INSPECTOR', label: 'INSPECTOR' },
                    { value: 'FINANCE', label: 'FINANCE' },
                    { value: 'VIEWER', label: 'VIEWER' },
                  ]}
                />
                <div className="flex flex-col justify-end gap-2 pb-1 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignStaffForm.isPrimary}
                      onChange={(e) => setAssignStaffForm((f) => ({ ...f, isPrimary: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    Set as primary branch
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignStaffForm.restrictToAssignedBranches}
                      onChange={(e) =>
                        setAssignStaffForm((f) => ({ ...f, restrictToAssignedBranches: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    Enforce branch-only access
                  </label>
                </div>
              </div>

              <div className="flex justify-end">
                <Button variant="primary" size="sm" loading={saving} onClick={handleAssignStaff}>
                  <UserPlus className="h-3.5 w-3.5" />
                  Assign to Branch
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Currently Assigned ({branchOverview.staff.length})
              </h4>
              {branchOverview.staff.length === 0 ? (
                <p className="text-xs text-slate-500">No staff assigned yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {branchOverview.staff.map((st) => (
                    <div key={st.staffPublicId} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {st.employeeCode} · {st.branchRole}
                        </p>
                        <p className="text-slate-500">{st.email}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleToggleStaffBranchScope(st.staffPublicId, !st.restrictToAssignedBranches)
                          }
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {st.restrictToAssignedBranches ? 'Unlock Cross-Branch' : 'Lock to Branch'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveStaffFromBranch(st.staffPublicId)}
                          aria-label={`Remove ${st.employeeCode}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
