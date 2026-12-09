import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  Flag,
  History,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedCsv, formatDateTime, formatInrFromPaise } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  Drawer,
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

interface DeviceRow {
  publicId: string;
  brandName: string;
  modelName: string;
  ramGb: number;
  storageGb: number;
  color: string;
  imei1: string;
  imei2: string | null;
  isActiveLock: number;
  serialNumber: string | null;
  networkCompatibility: string | null;
  expectedPricePaise: number | null;
  ocrConfirmedBySeller: number;
  declaredConditionGrade: string;
  status: string;
  reviewStatus: string | null;
  reviewRemarks: string | null;
  isSuspicious: number;
  suspiciousReason: string | null;
  sellerPublicId: string;
  sellerName: string;
  photoCount: number;
  suspiciousFlags: number;
  imeiCheckStatus: string | null;
  orderPublicId: string | null;
  orderNumber: string | null;
  createdAt: string;
}

interface DeviceDetailAdmin {
  publicId: string;
  sellerPublicId: string;
  sellerName: string;
  sellerMobile: string;
  brandName: string;
  modelName: string;
  modelCode: string | null;
  ramGb: number;
  storageGb: number;
  color: string;
  baseProcurementPricePaise: number;
  imei1: string;
  imei2: string | null;
  luhnValidImei1: boolean;
  luhnValidImei2: boolean | null;
  isActiveLock: boolean;
  serialNumber: string | null;
  networkCompatibility: string | null;
  purchaseDate: string | null;
  originalPurchasePricePaise: number | null;
  originalInvoiceFileId: string | null;
  originalInvoiceFilename: string | null;
  originalInvoiceSignedUrl: string | null;
  expectedPricePaise: number | null;
  ocrExtractedImei1: string | null;
  ocrExtractedImei2: string | null;
  ocrExtractedSerialNumber?: string | null;
  ocrExtractedModel?: string | null;
  ocrConfidence?: string | null;
  ocrProvider?: string | null;
  ocrConfirmedBySeller: boolean;
  ocrConfirmedByAdmin?: boolean;
  ocrConfirmedByAdminAt?: string | null;
  declaredConditionGrade: string;
  boxAvailable: boolean;
  billAvailable: boolean;
  chargerAvailable: boolean;
  status: string;
  reviewStatus: string | null;
  reviewRemarks: string | null;
  isSuspicious: boolean;
  suspiciousReason: string | null;
  reviewedAt: string | null;
  orderPublicId: string | null;
  orderNumber: string | null;
  itemPublicId: string | null;
  condition: {
    screenCondition: string;
    bodyCondition: string;
    batteryHealthPct: number | null;
    powerOn: boolean;
    icloudFrpClear: boolean;
    displayCondition: string | null;
    touchCondition: string | null;
    batteryCondition: string | null;
    bodyGrade: string | null;
    backGlassCondition: string | null;
    waterDamage: boolean;
    repairHistory: string | null;
    additionalRemarks: string | null;
    functionalIssues: string[];
    componentChecks: Record<string, boolean | null>;
  } | null;
  photos: Array<{
    publicId: string;
    imageType: string;
    ocrExtractedText: string | null;
    notes: string | null;
    filePublicId: string;
    originalFilename: string;
    mimeType: string;
    signedUrl: string;
  }>;
  verifications: Array<{
    publicId: string;
    imeiNumber: string;
    imeiSlot: number;
    verificationSource: string;
    providerName?: string | null;
    checkType: string;
    verificationReference: string;
    requestReference?: string | null;
    resultStatus: string;
    errorResponse?: string | null;
    manualReviewOutcome?: string | null;
    manualReviewedAt?: string | null;
    evidenceNotes?: string | null;
    isReliableEvidence?: number | boolean;
    notes: string | null;
    verifiedAt: string;
    verifiedBy: string | null;
  }>;
  duplicateAlerts: Array<{
    publicId: string;
    imeiNumber: string;
    source: string;
    status: string;
    notes: string | null;
    createdAt: string;
  }>;
}

interface DuplicateAlertRow {
  publicId: string;
  imeiNumber: string;
  source: string;
  status: string;
  notes: string | null;
  createdAt: string;
  resolvedAt: string | null;
  attemptedSellerPublicId: string;
  attemptedSellerName: string;
  existingDevicePublicId: string | null;
  existingDeviceStatus: string | null;
  existingSellerPublicId: string | null;
  existingSellerName: string | null;
}

interface InventoryRow {
  publicId: string;
  inventoryCode: string;
  devicePublicId: string;
  brandName: string;
  modelName: string;
  variantLabel: string;
  imei1: string;
  inventoryStatus: string;
  status: string;
  conditionGrade: string | null;
  inspectedGrade: string | null;
  purchaseNumber: string | null;
  purchaseCostPaise: number | null;
  costPaise: number | null;
  receivingLocation: string | null;
  checkpointLocation: string | null;
  branchPublicId: string | null;
  branchCode: string | null;
  branchName: string | null;
  acquiredAt: string | null;
}

interface InventoryDetailData extends InventoryRow {
  notes: string | null;
  updatedAt: string;
  isResaleMarketplace: boolean;
  disclaimer: string;
  movements: Array<{
    publicId: string;
    movementType: string;
    fromStatus: string | null;
    toStatus: string;
    fromBranchName: string | null;
    toBranchName: string | null;
    fromLocation: string | null;
    toLocation: string | null;
    reason: string;
    performedBy: string;
    createdAt: string;
  }>;
}

interface BranchOption {
  publicId: string;
  branchCode: string;
  name: string;
}

interface ImeiLookupResult {
  imei: string;
  luhnValid: boolean;
  activeDuplicateDetected: boolean;
  matches: Array<{
    devicePublicId: string;
    imei1: string;
    imei2: string | null;
    isActiveLock: number;
    status: string;
    reviewStatus?: string;
    brandName: string;
    modelName: string;
    sellerPublicId: string;
    sellerName: string;
    orderNumber: string | null;
  }>;
  verifications: Array<{
    publicId: string;
    verificationSource: string;
    checkType: string;
    verificationReference: string;
    resultStatus: string;
    notes?: string | null;
    verifiedAt: string;
  }>;
}

interface AdminBrandItem {
  publicId: string;
  name: string;
  slug: string;
  sortOrder?: number;
  isActive?: boolean;
}

interface AdminModelItem {
  publicId: string;
  brandPublicId?: string;
  brandName?: string;
  modelName: string;
  modelCode?: string | null;
  releaseYear?: number | null;
  is5g?: boolean;
  isActive?: boolean;
}

interface AdminVariantItem {
  publicId: string;
  modelPublicId?: string;
  ramGb: number;
  storageGb: number;
  color: string;
  baseProcurementPricePaise: number;
  isActive?: boolean;
}

interface CatalogAuditRow {
  publicId: string;
  entityType: string;
  entityPublicId: string;
  action: string;
  beforeJson: string | null;
  afterJson: string | null;
  reason: string | null;
  createdAt: string;
  changedBy: string | null;
}

const ALL_CONFIGURABLE_PHOTO_CATEGORIES = [
  { code: 'FRONT', label: 'Front' },
  { code: 'BACK', label: 'Back' },
  { code: 'LEFT_SIDE', label: 'Left side' },
  { code: 'RIGHT_SIDE', label: 'Right side' },
  { code: 'SCREEN_CONDITION', label: 'Screen condition' },
  { code: 'IMEI', label: 'IMEI' },
  { code: 'BOX_LABEL', label: 'Box label' },
  { code: 'OTHER_DEFECTS', label: 'Other defects' },
];

const COMPONENT_LABELS: Array<{ key: string; label: string }> = [
  { key: 'frontCamera', label: 'Front Camera' },
  { key: 'rearCamera', label: 'Rear Camera' },
  { key: 'speaker', label: 'Speaker' },
  { key: 'microphone', label: 'Microphone' },
  { key: 'chargingPort', label: 'Charging Port' },
  { key: 'network', label: 'Cellular Network' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'bluetooth', label: 'Bluetooth' },
  { key: 'buttons', label: 'Buttons' },
  { key: 'fingerprint', label: 'Fingerprint' },
  { key: 'faceId', label: 'Face ID' },
];

export function DevicesInventoryPage({
  mode,
  onOpenSeller,
}: {
  mode: 'devices' | 'imei' | 'inventory';
  onOpenSeller: (sellerPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState<'devices' | 'alerts' | 'imei' | 'catalog' | 'inventory'>(
    mode === 'imei' ? 'imei' : mode === 'inventory' ? 'inventory' : 'devices'
  );

  useEffect(() => {
    setTab(mode === 'imei' ? 'imei' : mode === 'inventory' ? 'inventory' : 'devices');
  }, [mode]);

  // Devices State
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [devLoading, setDevLoading] = useState(false);
  const [devPage, setDevPage] = useState(1);
  const [devTotal, setDevTotal] = useState(0);
  const [devTotalPages, setDevTotalPages] = useState(1);
  const [devSearch, setDevSearch] = useState('');
  const [devStatus, setDevStatus] = useState('');
  const [devReviewStatus, setDevReviewStatus] = useState('');
  const [devBrand, setDevBrand] = useState('');
  const [onlySuspicious, setOnlySuspicious] = useState(false);

  // Device Detail & Review Drawer State
  const [deviceDetail, setDeviceDetail] = useState<DeviceDetailAdmin | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewActionModal, setReviewActionModal] = useState<
    'APPROVE_INITIAL' | 'FLAG_SUSPICIOUS' | 'REQUEST_ADDITIONAL_INFO' | 'REJECT' | null
  >(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [visualCheckNotes, setVisualCheckNotes] = useState('');
  const [visualCheckSlot, setVisualCheckSlot] = useState<1 | 2>(1);
  const [visualCheckSaving, setVisualCheckSaving] = useState(false);
  const [photoPreviewModal, setPhotoPreviewModal] = useState<{ title: string; url: string } | null>(null);

  // Duplicate IMEI Alerts State
  const [alerts, setAlerts] = useState<DuplicateAlertRow[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertFilter, setAlertFilter] = useState('');
  const [resolveAlertModal, setResolveAlertModal] = useState<DuplicateAlertRow | null>(null);
  const [resolveAlertStatus, setResolveAlertStatus] = useState<'REVIEWED' | 'DISMISSED'>('REVIEWED');
  const [resolveAlertNotes, setResolveAlertNotes] = useState('');
  const [resolveSaving, setResolveSaving] = useState(false);

  // Inventory State
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [invLoading, setInvLoading] = useState(false);
  const [invPage, setInvPage] = useState(1);
  const [invTotal, setInvTotal] = useState(0);
  const [invTotalPages, setInvTotalPages] = useState(1);
  const [invSearch, setInvSearch] = useState('');
  const [invStatusFilter, setInvStatusFilter] = useState('ALL');
  const [invBranchFilter, setInvBranchFilter] = useState('');
  const [invStatusCounts, setInvStatusCounts] = useState<Array<{ status: string; count: number; totalCostPaise: number }>>([]);
  const [invDisclaimer, setInvDisclaimer] = useState(
    'Internal procurement inventory & movement tracking ledger only — this system does not provide or imply a customer-facing resale marketplace.'
  );
  const [branchOptions, setBranchOptions] = useState<BranchOption[]>([]);
  const [invDetail, setInvDetail] = useState<InventoryDetailData | null>(null);
  const [invDetailLoading, setInvDetailLoading] = useState(false);
  const [moveToStatus, setMoveToStatus] = useState('IN_STOCK');
  const [moveToBranch, setMoveToBranch] = useState('');
  const [moveToLocation, setMoveToLocation] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [moveSaving, setMoveSaving] = useState(false);

  // Admin OCR & Manual Verification Outcome State
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrConfirmForm, setOcrConfirmForm] = useState({
    imei1: '',
    imei2: '',
    serialNumber: '',
    deviceModel: '',
    notes: '',
  });
  const [ocrConfirmSaving, setOcrConfirmSaving] = useState(false);
  const [manualOutcomeModal, setManualOutcomeModal] = useState<DeviceDetailAdmin['verifications'][number] | null>(null);
  const [manualOutcomeValue, setManualOutcomeValue] = useState('REQUIRES_OFFICIAL_CHECK');
  const [manualOutcomeNotes, setManualOutcomeNotes] = useState('');
  const [manualOutcomeSaving, setManualOutcomeSaving] = useState(false);

  // IMEI Lookup State
  const [imeiInput, setImeiInput] = useState('');
  const [imeiResult, setImeiResult] = useState<ImeiLookupResult | null>(null);
  const [imeiLoading, setImeiLoading] = useState(false);
  const [verifyType, setVerifyType] = useState<'BLACKLIST' | 'STOLEN' | 'WARRANTY' | 'CARRIER_LOCK'>('BLACKLIST');

  // Catalog State
  const [brands, setBrands] = useState<AdminBrandItem[]>([]);
  const [allModels, setAllModels] = useState<AdminModelItem[]>([]);
  const [allVariants, setAllVariants] = useState<AdminVariantItem[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [selectedModelId, setSelectedModelId] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [variantFilter, setVariantFilter] = useState('');
  const [showInactiveCatalog, setShowInactiveCatalog] = useState(true);
  const [catalogAudit, setCatalogAudit] = useState<CatalogAuditRow[]>([]);

  // Required Photo Categories Config State
  const [requiredPhotoCats, setRequiredPhotoCats] = useState<string[]>([
    'FRONT',
    'BACK',
    'LEFT_SIDE',
    'RIGHT_SIDE',
    'SCREEN_CONDITION',
    'IMEI',
  ]);
  const [enforcePhotosOnSubmit, setEnforcePhotosOnSubmit] = useState(false);
  const [savingPhotoConfig, setSavingPhotoConfig] = useState(false);

  // Create/Edit Modals for Catalog
  const [brandModal, setBrandModal] = useState<{ mode: 'create' | 'edit'; item?: AdminBrandItem } | null>(null);
  const [brandForm, setBrandForm] = useState({ name: '', slug: '', sortOrder: '10', isActive: true, reason: '' });

  const [modelModal, setModelModal] = useState<{ mode: 'create' | 'edit'; item?: AdminModelItem } | null>(null);
  const [modelForm, setModelForm] = useState({
    brandPublicId: '',
    modelName: '',
    modelCode: '',
    releaseYear: '2024',
    is5g: true,
    isActive: true,
    reason: '',
  });

  const [variantModal, setVariantModal] = useState<{ mode: 'create' | 'edit'; item?: AdminVariantItem } | null>(null);
  const [variantForm, setVariantForm] = useState({
    modelPublicId: '',
    ramGb: '8',
    storageGb: '128',
    color: 'Black',
    basePriceInr: '25000',
    isActive: true,
    reason: '',
  });
  const [catalogSaving, setCatalogSaving] = useState(false);

  const canManageCatalog = hasPermission('catalog:manage');
  const canVerifyImei = hasPermission('devices:verify_imei');
  const canReviewDevice = canVerifyImei || hasPermission('orders:manage');
  const canManageInventory = hasPermission('inventory:manage');

  const loadCatalog = useCallback(async () => {
    try {
      if (canManageCatalog) {
        const [allRes, auditRes] = await Promise.all([
          apiRequest<{ brands: AdminBrandItem[]; models: AdminModelItem[]; variants: AdminVariantItem[] }>(
            '/api/v1/admin/ops/catalog/all'
          ),
          apiRequest<CatalogAuditRow[]>('/api/v1/admin/ops/catalog/audit-history?limit=40'),
        ]);
        setBrands(allRes.data.brands);
        setAllModels(allRes.data.models);
        setAllVariants(allRes.data.variants);
        setCatalogAudit(auditRes.data);
        if (!selectedBrandId && allRes.data.brands[0]) {
          setSelectedBrandId(allRes.data.brands[0].publicId);
        }
      } else {
        const bRes = await apiRequest<AdminBrandItem[]>('/api/v1/catalog/brands');
        setBrands(bRes.data);
        if (!selectedBrandId && bRes.data[0]) {
          setSelectedBrandId(bRes.data[0].publicId);
        }
      }

      const photoReq = await apiRequest<{
        enforceOnSubmit: boolean;
        requiredCategories: Array<{ code: string }>;
      }>('/api/v1/catalog/photo-requirements');
      setRequiredPhotoCats(photoReq.data.requiredCategories.map((c) => c.code));
      setEnforcePhotosOnSubmit(photoReq.data.enforceOnSubmit);
    } catch {
      // ignore initial background failure
    }
  }, [canManageCatalog, selectedBrandId]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Fallback public models/variants when user lacks catalog:manage
  useEffect(() => {
    if (canManageCatalog || !selectedBrandId) return;
    apiRequest<AdminModelItem[]>(`/api/v1/catalog/brands/${selectedBrandId}/models`)
      .then((r) => {
        setAllModels(r.data.map((m) => ({ ...m, brandPublicId: selectedBrandId, isActive: true })));
        setSelectedModelId(r.data[0]?.publicId || '');
      })
      .catch(() => {});
  }, [canManageCatalog, selectedBrandId]);

  useEffect(() => {
    if (canManageCatalog || !selectedModelId) return;
    apiRequest<AdminVariantItem[]>(`/api/v1/catalog/models/${selectedModelId}/variants`)
      .then((r) => setAllVariants(r.data.map((v) => ({ ...v, modelPublicId: selectedModelId, isActive: true }))))
      .catch(() => {});
  }, [canManageCatalog, selectedModelId]);

  // Keep selectedModelId aligned with selectedBrandId when using catalog:manage
  const filteredBrands = brands.filter((b) => {
    if (!showInactiveCatalog && b.isActive === false) return false;
    if (!brandFilter.trim()) return true;
    const q = brandFilter.trim().toLowerCase();
    return b.name.toLowerCase().includes(q) || b.slug.toLowerCase().includes(q);
  });

  const modelsForSelectedBrand = allModels.filter((m) => {
    if (selectedBrandId && m.brandPublicId !== selectedBrandId) return false;
    if (!showInactiveCatalog && m.isActive === false) return false;
    if (!modelFilter.trim()) return true;
    const q = modelFilter.trim().toLowerCase();
    return m.modelName.toLowerCase().includes(q) || (m.modelCode || '').toLowerCase().includes(q);
  });

  useEffect(() => {
    if (modelsForSelectedBrand.length > 0 && !modelsForSelectedBrand.some((m) => m.publicId === selectedModelId)) {
      setSelectedModelId(modelsForSelectedBrand[0].publicId);
    } else if (modelsForSelectedBrand.length === 0) {
      setSelectedModelId('');
    }
  }, [selectedBrandId, modelsForSelectedBrand, selectedModelId]);

  const variantsForSelectedModel = allVariants.filter((v) => {
    if (selectedModelId && v.modelPublicId !== selectedModelId) return false;
    if (!showInactiveCatalog && v.isActive === false) return false;
    if (!variantFilter.trim()) return true;
    const q = variantFilter.trim().toLowerCase();
    return `${v.ramGb}/${v.storageGb} ${v.color}`.toLowerCase().includes(q);
  });

  const loadDevices = useCallback(async () => {
    setDevLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(devPage), limit: '20' });
      if (devSearch) qs.set('search', devSearch);
      if (devStatus) qs.set('status', devStatus);
      if (devReviewStatus) qs.set('reviewStatus', devReviewStatus);
      if (devBrand) qs.set('brandPublicId', devBrand);
      if (onlySuspicious) qs.set('onlySuspicious', 'true');
      const res = await apiRequest<DeviceRow[]>(`/api/v1/admin/ops/devices?${qs.toString()}`);
      setDevices(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setDevTotal(meta?.total ?? res.data.length);
      setDevTotalPages(meta?.totalPages ?? 1);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load devices',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setDevLoading(false);
    }
  }, [devPage, devSearch, devStatus, devReviewStatus, devBrand, onlySuspicious, toast]);

  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const qs = alertFilter ? `?status=${encodeURIComponent(alertFilter)}` : '';
      const res = await apiRequest<DuplicateAlertRow[]>(`/api/v1/admin/ops/devices/duplicate-alerts${qs}`);
      setAlerts(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load duplicate IMEI alerts',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setAlertsLoading(false);
    }
  }, [alertFilter, toast]);

  const loadInventory = useCallback(async () => {
    setInvLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(invPage), limit: '20' });
      if (invSearch) qs.set('search', invSearch);
      if (invStatusFilter && invStatusFilter !== 'ALL') qs.set('status', invStatusFilter);
      if (invBranchFilter) qs.set('branchPublicId', invBranchFilter);
      const res = await apiRequest<InventoryRow[]>(`/api/v1/admin/ops/inventory?${qs.toString()}`);
      setInventory(res.data);
      const meta = res.meta as
        | {
            total?: number;
            totalPages?: number;
            statusCounts?: Array<{ status: string; count: number; totalCostPaise: number }>;
            disclaimer?: string;
          }
        | undefined;
      setInvTotal(meta?.total ?? res.data.length);
      setInvTotalPages(meta?.totalPages ?? 1);
      if (meta?.statusCounts) setInvStatusCounts(meta.statusCounts);
      if (meta?.disclaimer) setInvDisclaimer(meta.disclaimer);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load inventory',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setInvLoading(false);
    }
  }, [invPage, invSearch, invStatusFilter, invBranchFilter, toast]);

  useEffect(() => {
    if (tab === 'devices') loadDevices();
    if (tab === 'alerts') loadAlerts();
    if (tab === 'inventory') {
      loadInventory();
      if (branchOptions.length === 0) {
        apiRequest<BranchOption[]>('/api/v1/admin/ops/branches?includeInactive=false')
          .then((r) => setBranchOptions(r.data))
          .catch(() => {});
      }
    }
  }, [tab, loadDevices, loadAlerts, loadInventory, branchOptions.length]);

  // Also load open alert count initially
  useEffect(() => {
    apiRequest<DuplicateAlertRow[]>('/api/v1/admin/ops/devices/duplicate-alerts?status=OPEN')
      .then((r) => setAlerts((prev) => (prev.length === 0 ? r.data : prev)))
      .catch(() => {});
  }, []);

  const openDeviceDetail = async (devicePublicId: string) => {
    setDetailLoading(true);
    setDeviceDetail(null);
    try {
      const res = await apiRequest<DeviceDetailAdmin>(`/api/v1/admin/ops/devices/${devicePublicId}`);
      setDeviceDetail(res.data);
      setOcrConfirmForm({
        imei1: res.data.ocrExtractedImei1 || res.data.imei1 || '',
        imei2: res.data.ocrExtractedImei2 || res.data.imei2 || '',
        serialNumber: res.data.ocrExtractedSerialNumber || res.data.serialNumber || '',
        deviceModel: res.data.ocrExtractedModel || `${res.data.brandName} ${res.data.modelName}`,
        notes: '',
      });
      setVisualCheckSlot(1);
      setVisualCheckNotes('');
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to load device details',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const openInventoryDetail = async (inventoryOrDevicePublicId: string) => {
    setInvDetailLoading(true);
    setInvDetail(null);
    try {
      const res = await apiRequest<InventoryDetailData>(`/api/v1/admin/ops/inventory/${inventoryOrDevicePublicId}`);
      setInvDetail(res.data);
      setMoveToStatus(res.data.inventoryStatus || 'IN_STOCK');
      setMoveToBranch(res.data.branchPublicId || '');
      setMoveToLocation(res.data.receivingLocation || '');
      setMoveReason('');
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to load inventory item',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setInvDetailLoading(false);
    }
  };

  const handleMoveInventory = async () => {
    if (!invDetail) return;
    if (moveReason.trim().length < 4) {
      toast({ type: 'warning', title: 'Movement or status change reason required (min 4 characters)' });
      return;
    }
    setMoveSaving(true);
    try {
      const res = await apiRequest<InventoryDetailData>(`/api/v1/admin/ops/inventory/${invDetail.publicId}/move`, {
        method: 'POST',
        body: JSON.stringify({
          toStatus: moveToStatus,
          toBranchPublicId: moveToBranch || undefined,
          toLocation: moveToLocation.trim() || undefined,
          reason: moveReason.trim(),
        }),
      });
      setInvDetail(res.data);
      setMoveReason('');
      toast({ type: 'success', title: `Inventory updated to ${moveToStatus.replaceAll('_', ' ')}` });
      loadInventory();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Inventory movement failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setMoveSaving(false);
    }
  };

  const handleRunAdminOcr = async () => {
    if (!deviceDetail) return;
    setOcrRunning(true);
    try {
      const res = await apiRequest<{
        imei1: string | null;
        imei2: string | null;
        serialNumber: string | null;
        deviceModel: string | null;
        provider: string;
        confidence: string;
      }>(`/api/v1/devices/${deviceDetail.publicId}/admin-ocr`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast({
        type: 'info',
        title: `OCR extracted (${res.data.provider}, ${res.data.confidence} confidence)`,
        description: 'Confirm extracted digits visually — OCR is never official verification.',
      });
      await openDeviceDetail(deviceDetail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Admin OCR extraction failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setOcrRunning(false);
    }
  };

  const handleConfirmAdminOcr = async (confirmed: boolean) => {
    if (!deviceDetail) return;
    setOcrConfirmSaving(true);
    try {
      await apiRequest(`/api/v1/devices/${deviceDetail.publicId}/admin-ocr/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          confirmed,
          imei1: ocrConfirmForm.imei1.trim() || undefined,
          imei2: ocrConfirmForm.imei2.trim() || undefined,
          serialNumber: ocrConfirmForm.serialNumber.trim() || undefined,
          deviceModel: ocrConfirmForm.deviceModel.trim() || undefined,
          notes: ocrConfirmForm.notes.trim() || undefined,
        }),
      });
      toast({
        type: confirmed ? 'success' : 'warning',
        title: confirmed ? 'Admin OCR values confirmed' : 'OCR mismatch flagged',
      });
      await openDeviceDetail(deviceDetail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to save OCR confirmation',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setOcrConfirmSaving(false);
    }
  };

  const handleSaveManualOutcome = async () => {
    if (!deviceDetail || !manualOutcomeModal) return;
    setManualOutcomeSaving(true);
    try {
      await apiRequest(
        `/api/v1/devices/${deviceDetail.publicId}/verifications/${manualOutcomeModal.publicId}/manual-outcome`,
        {
          method: 'POST',
          body: JSON.stringify({
            outcome: manualOutcomeValue,
            evidenceNotes: manualOutcomeNotes.trim() || undefined,
          }),
        }
      );
      toast({ type: 'success', title: `Manual review outcome saved (${manualOutcomeValue.replaceAll('_', ' ')})` });
      setManualOutcomeModal(null);
      setManualOutcomeNotes('');
      await openDeviceDetail(deviceDetail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to record manual review outcome',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setManualOutcomeSaving(false);
    }
  };

  const handleReviewDevice = async () => {
    if (!deviceDetail || !reviewActionModal) return;
    if (reviewActionModal !== 'APPROVE_INITIAL' && !reviewReason.trim()) {
      toast({ type: 'warning', title: 'Reason or seller instructions required' });
      return;
    }
    setReviewSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/devices/${deviceDetail.publicId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: reviewActionModal,
          reason: reviewReason.trim() || undefined,
          remarks: reviewReason.trim() || undefined,
        }),
      });
      toast({ type: 'success', title: `Device review updated (${reviewActionModal.replaceAll('_', ' ')})` });
      setReviewActionModal(null);
      setReviewReason('');
      await openDeviceDetail(deviceDetail.publicId);
      loadDevices();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Device review update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setReviewSaving(false);
    }
  };

  const handleManualVisualCheck = async (resultStatus: 'MATCHED' | 'MISMATCHED') => {
    if (!deviceDetail) return;
    setVisualCheckSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/devices/${deviceDetail.publicId}/imei-verifications`, {
        method: 'POST',
        body: JSON.stringify({
          imeiSlot: visualCheckSlot,
          checkType: 'ADMIN_VISUAL_MATCH',
          resultStatus,
          notes:
            visualCheckNotes.trim() ||
            (resultStatus === 'MATCHED'
              ? `Admin visually matched IMEI slot ${visualCheckSlot} against uploaded IMEI photograph`
              : `Admin flagged mismatch between entered IMEI slot ${visualCheckSlot} and uploaded photograph`),
        }),
      });
      toast({
        type: resultStatus === 'MATCHED' ? 'success' : 'warning',
        title: `Visual IMEI comparison recorded: ${resultStatus}`,
      });
      setVisualCheckNotes('');
      await openDeviceDetail(deviceDetail.publicId);
      loadDevices();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to record visual IMEI check',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setVisualCheckSaving(false);
    }
  };

  const runImeiLookup = async (targetImei?: string) => {
    const q = (targetImei ?? imeiInput).trim();
    if (!q) return;
    setImeiInput(q);
    setImeiLoading(true);
    try {
      const res = await apiRequest<ImeiLookupResult>(
        `/api/v1/admin/ops/devices/imei-lookup?imei=${encodeURIComponent(q)}`
      );
      setImeiResult(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'IMEI lookup failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setImeiLoading(false);
    }
  };

  const runExternalVerify = async (devicePublicId: string) => {
    try {
      const res = await apiRequest<{ checkType: string; resultStatus: string; publicId?: string }>(
        `/api/v1/devices/${devicePublicId}/verify-imei`,
        {
          method: 'POST',
          body: JSON.stringify({ checkType: verifyType }),
        }
      );
      toast({
        type: 'success',
        title: `IMEI ${res.data.checkType}: ${res.data.resultStatus}`,
      });
      if (imeiResult) runImeiLookup(imeiResult.imei);
      if (deviceDetail?.publicId === devicePublicId) openDeviceDetail(devicePublicId);
      loadDevices();
    } catch (err) {
      toast({
        type: 'error',
        title: 'External IMEI verification failed',
        description: err instanceof Error ? err.message : 'Gateway unavailable or permission denied',
      });
    }
  };

  const handleResolveAlert = async () => {
    if (!resolveAlertModal) return;
    setResolveSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/devices/duplicate-alerts/${resolveAlertModal.publicId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          status: resolveAlertStatus,
          notes: resolveAlertNotes.trim() || undefined,
        }),
      });
      toast({ type: 'success', title: `Duplicate IMEI alert marked ${resolveAlertStatus}` });
      setResolveAlertModal(null);
      setResolveAlertNotes('');
      loadAlerts();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to update duplicate alert',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setResolveSaving(false);
    }
  };

  const handleSaveBrand = async () => {
    if (!brandModal) return;
    setCatalogSaving(true);
    try {
      if (brandModal.mode === 'create') {
        await apiRequest('/api/v1/admin/ops/catalog/brands', {
          method: 'POST',
          body: JSON.stringify({
            name: brandForm.name,
            slug: brandForm.slug,
            sortOrder: Number(brandForm.sortOrder || 0),
          }),
        });
        toast({ type: 'success', title: 'Brand created' });
      } else if (brandModal.item) {
        await apiRequest(`/api/v1/admin/ops/catalog/brands/${brandModal.item.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: brandForm.name,
            slug: brandForm.slug,
            sortOrder: Number(brandForm.sortOrder || 0),
            isActive: brandForm.isActive,
            reason: brandForm.reason.trim() || undefined,
          }),
        });
        toast({ type: 'success', title: 'Brand updated & audited' });
      }
      setBrandModal(null);
      await loadCatalog();
    } catch (err) {
      toast({ type: 'error', title: 'Brand save failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setCatalogSaving(false);
    }
  };

  const handleSaveModel = async () => {
    if (!modelModal) return;
    setCatalogSaving(true);
    try {
      if (modelModal.mode === 'create') {
        await apiRequest('/api/v1/admin/ops/catalog/models', {
          method: 'POST',
          body: JSON.stringify({
            brandPublicId: modelForm.brandPublicId || selectedBrandId,
            modelName: modelForm.modelName,
            modelCode: modelForm.modelCode || undefined,
            releaseYear: modelForm.releaseYear ? Number(modelForm.releaseYear) : undefined,
            is5g: modelForm.is5g,
          }),
        });
        toast({ type: 'success', title: 'Model created' });
      } else if (modelModal.item) {
        await apiRequest(`/api/v1/admin/ops/catalog/models/${modelModal.item.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            modelName: modelForm.modelName,
            modelCode: modelForm.modelCode || null,
            releaseYear: modelForm.releaseYear ? Number(modelForm.releaseYear) : null,
            is5g: modelForm.is5g,
            isActive: modelForm.isActive,
            reason: modelForm.reason.trim() || undefined,
          }),
        });
        toast({ type: 'success', title: 'Model updated & audited' });
      }
      setModelModal(null);
      await loadCatalog();
    } catch (err) {
      toast({ type: 'error', title: 'Model save failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setCatalogSaving(false);
    }
  };

  const handleSaveVariant = async () => {
    if (!variantModal) return;
    setCatalogSaving(true);
    try {
      const paise = Math.round(Number(variantForm.basePriceInr) * 100);
      if (variantModal.mode === 'create') {
        await apiRequest('/api/v1/admin/ops/catalog/variants', {
          method: 'POST',
          body: JSON.stringify({
            modelPublicId: variantForm.modelPublicId || selectedModelId,
            ramGb: Number(variantForm.ramGb),
            storageGb: Number(variantForm.storageGb),
            color: variantForm.color,
            baseProcurementPricePaise: paise,
          }),
        });
        toast({ type: 'success', title: 'Variant created & audited' });
      } else if (variantModal.item) {
        await apiRequest(`/api/v1/admin/ops/catalog/variants/${variantModal.item.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ramGb: Number(variantForm.ramGb),
            storageGb: Number(variantForm.storageGb),
            color: variantForm.color,
            baseProcurementPricePaise: paise,
            isActive: variantForm.isActive,
            reason: variantForm.reason.trim() || undefined,
          }),
        });
        toast({ type: 'success', title: 'Variant updated & audited' });
      }
      setVariantModal(null);
      await loadCatalog();
    } catch (err) {
      toast({ type: 'error', title: 'Variant save failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setCatalogSaving(false);
    }
  };

  const handleSavePhotoConfig = async () => {
    setSavingPhotoConfig(true);
    try {
      await apiRequest('/api/v1/admin/settings/devices.required_photo_categories', {
        method: 'PUT',
        body: JSON.stringify({
          value: requiredPhotoCats,
          description: 'Configurable required photograph categories per submitted device',
          isPublic: true,
        }),
      });
      await apiRequest('/api/v1/admin/settings/devices.enforce_required_photos_on_submit', {
        method: 'PUT',
        body: JSON.stringify({
          value: enforcePhotosOnSubmit,
          description: 'Require all configured device photo categories before order submission',
          isPublic: true,
        }),
      });
      toast({ type: 'success', title: 'Required photograph categories updated' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to update photo configuration',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSavingPhotoConfig(false);
    }
  };

  const deviceCols: ColumnDef<DeviceRow>[] = [
    {
      key: 'publicId',
      header: 'Device & Specs',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {r.brandName} {r.modelName}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.ramGb}/{r.storageGb}GB · {r.color} · {r.networkCompatibility || '5G'}
          </p>
          <p className="font-mono text-[11px] text-slate-400">
            {r.publicId} {r.serialNumber ? `· S/N ${r.serialNumber}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'imei',
      header: 'IMEI 1 / 2',
      render: (r) => (
        <div className="font-mono text-xs">
          <p className="text-slate-900">{r.imei1}</p>
          {r.imei2 && <p className="text-slate-400">{r.imei2}</p>}
          {r.ocrConfirmedBySeller === 1 && (
            <span className="text-[10px] font-medium text-blue-700">OCR Seller Confirmed</span>
          )}
        </div>
      ),
    },
    {
      key: 'seller',
      header: 'Seller / Order',
      render: (r) => (
        <div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSeller(r.sellerPublicId);
            }}
            className="text-left font-medium text-blue-700 hover:underline cursor-pointer"
          >
            {r.sellerName}
          </button>
          <p className="font-mono text-[11px] text-slate-500">{r.orderNumber || 'Draft (No order)'}</p>
        </div>
      ),
    },
    {
      key: 'expectedPrice',
      header: 'Seller Exp. / Grade',
      align: 'right',
      render: (r) => (
        <div className="text-right">
          <p className="font-mono text-xs font-medium text-slate-900">
            {r.expectedPricePaise !== null && r.expectedPricePaise !== undefined
              ? formatInrFromPaise(r.expectedPricePaise)
              : '—'}
          </p>
          <p className="font-mono text-[11px] text-slate-400">
            {r.declaredConditionGrade} · {r.photoCount} photo(s)
          </p>
        </div>
      ),
    },
    {
      key: 'reviewStatus',
      header: 'Initial Review',
      render: (r) => (
        <div className="space-y-1">
          <StatusBadge status={r.isSuspicious === 1 ? 'FLAGGED_SUSPICIOUS' : r.reviewStatus || 'PENDING_REVIEW'} />
          <div>
            <StatusBadge status={r.status} />
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="primary" size="sm" onClick={() => openDeviceDetail(r.publicId)}>
            <Eye className="h-3.5 w-3.5" />
            Review & Compare
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setTab('imei');
              runImeiLookup(r.imei1);
            }}
          >
            Lookup
          </Button>
        </div>
      ),
    },
  ];

  const alertCols: ColumnDef<DuplicateAlertRow>[] = [
    {
      key: 'imeiNumber',
      header: 'Duplicate IMEI',
      render: (r) => (
        <div>
          <p className="font-mono font-semibold text-slate-900">{r.imeiNumber}</p>
          <p className="font-mono text-[11px] text-slate-400">
            {r.publicId} · {r.source.replaceAll('_', ' ')}
          </p>
        </div>
      ),
    },
    {
      key: 'attemptedSeller',
      header: 'Attempted By',
      render: (r) => (
        <button
          type="button"
          onClick={() => onOpenSeller(r.attemptedSellerPublicId)}
          className="text-left font-medium text-blue-700 hover:underline cursor-pointer"
        >
          {r.attemptedSellerName}
        </button>
      ),
    },
    {
      key: 'existingDevice',
      header: 'Existing Active Device',
      render: (r) =>
        r.existingDevicePublicId ? (
          <div>
            <button
              type="button"
              onClick={() => openDeviceDetail(r.existingDevicePublicId!)}
              className="font-mono text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              {r.existingDevicePublicId}
            </button>
            <p className="text-[11px] text-slate-500">
              {r.existingSellerName} ({r.existingDeviceStatus})
            </p>
          </div>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Alert Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'createdAt',
      header: 'Detected At',
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setTab('imei');
              runImeiLookup(r.imeiNumber);
            }}
          >
            Lookup
          </Button>
          {r.status === 'OPEN' && canVerifyImei && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setResolveAlertModal(r);
                setResolveAlertStatus('REVIEWED');
                setResolveAlertNotes('');
              }}
            >
              Resolve
            </Button>
          )}
        </div>
      ),
    },
  ];

  const inventoryCols: ColumnDef<InventoryRow>[] = [
    {
      key: 'inventoryCode',
      header: 'Inventory ID',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.inventoryCode || r.publicId}</p>
          <p className="font-mono text-[11px] text-slate-400">{r.publicId || r.devicePublicId}</p>
        </div>
      ),
    },
    {
      key: 'device',
      header: 'Procured Device',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {r.brandName} {r.modelName}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.variantLabel} · IMEI {r.imei1}
          </p>
        </div>
      ),
    },
    {
      key: 'inspectedGrade',
      header: 'Condition',
      render: (r) => <span className="font-mono text-xs">{r.conditionGrade || r.inspectedGrade || '—'}</span>,
    },
    {
      key: 'purchaseNumber',
      header: 'Purchase Ref',
      render: (r) => <span className="font-mono text-xs">{r.purchaseNumber || '—'}</span>,
    },
    {
      key: 'costPaise',
      header: 'Purchase Cost',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900">
          {r.purchaseCostPaise || r.costPaise ? formatInrFromPaise(r.purchaseCostPaise ?? r.costPaise ?? 0) : '—'}
        </span>
      ),
    },
    {
      key: 'checkpointLocation',
      header: 'Location & Branch',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800">{r.receivingLocation || r.checkpointLocation || 'Central Hub'}</p>
          <p className="font-mono text-[11px] text-slate-400">{r.branchName || r.branchCode || 'HQ'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.inventoryStatus || r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            openInventoryDetail(r.publicId || r.devicePublicId);
          }}
        >
          Inspect & Move
        </Button>
      ),
    },
  ];

  const openAlertsCount = alerts.filter((a) => a.status === 'OPEN').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {tab === 'imei'
              ? 'IMEI Verification & Lookup'
              : tab === 'alerts'
              ? 'Duplicate IMEI Alerts'
              : tab === 'inventory'
              ? 'Procured Device Inventory'
              : 'Device Review, IMEI Verification & Catalog'}
          </h1>
          <p className="text-xs text-slate-500">
            Compare submitted IMEIs against device photos, flag suspicious entries, resolve duplicate attempts, and audit catalog edits
          </p>
        </div>
        {tab === 'inventory' && hasPermission('reports:read') && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadAuthorizedCsv('/api/v1/admin/ops/reports/export?dataset=inventory', 'inventory.csv')}
          >
            <Download className="h-3.5 w-3.5" />
            Export Inventory CSV
          </Button>
        )}
      </div>

      <Tabs
        active={tab}
        onChange={(t) => setTab(t as typeof tab)}
        tabs={[
          { id: 'devices', label: 'Submitted Devices' },
          { id: 'alerts', label: 'Duplicate IMEI Alerts', count: openAlertsCount > 0 ? openAlertsCount : undefined },
          { id: 'imei', label: 'IMEI Lookup & External Checks' },
          { id: 'catalog', label: 'Catalog & Photo Rules' },
          ...(hasPermission('inventory:read') ? [{ id: 'inventory', label: 'Acquired Inventory' }] : []),
        ]}
      />

      {tab === 'devices' && (
        <div className="space-y-4">
          <Card>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Search Devices</label>
                <SearchInput
                  value={devSearch}
                  onChange={(v) => {
                    setDevPage(1);
                    setDevSearch(v);
                  }}
                  placeholder="IMEI, serial #, model, device ID, or seller..."
                />
              </div>
              <Select
                label="Brand"
                value={devBrand}
                onChange={(e) => {
                  setDevPage(1);
                  setDevBrand(e.target.value);
                }}
                options={[{ value: '', label: 'All Brands' }, ...brands.map((b) => ({ value: b.publicId, label: b.name }))]}
              />
              <Select
                label="Lifecycle Status"
                value={devStatus}
                onChange={(e) => {
                  setDevPage(1);
                  setDevStatus(e.target.value);
                }}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'DRAFT', label: 'Draft' },
                  { value: 'SUBMITTED', label: 'Submitted' },
                  { value: 'UNDER_INSPECTION', label: 'Under Inspection' },
                  { value: 'APPROVED', label: 'Approved' },
                  { value: 'PURCHASED', label: 'Purchased' },
                  { value: 'REJECTED', label: 'Rejected' },
                  { value: 'RETURNED', label: 'Returned' },
                ]}
              />
              <Select
                label="Initial Review Status"
                value={devReviewStatus}
                onChange={(e) => {
                  setDevPage(1);
                  setDevReviewStatus(e.target.value);
                }}
                options={[
                  { value: '', label: 'All Reviews' },
                  { value: 'PENDING_REVIEW', label: 'Pending Review' },
                  { value: 'INITIAL_APPROVED', label: 'Initial Approved' },
                  { value: 'ADDITIONAL_INFO_REQUESTED', label: 'Info Requested' },
                  { value: 'FLAGGED_SUSPICIOUS', label: 'Flagged Suspicious' },
                  { value: 'REJECTED', label: 'Rejected' },
                ]}
              />
              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-red-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlySuspicious}
                    onChange={(e) => {
                      setDevPage(1);
                      setOnlySuspicious(e.target.checked);
                    }}
                    className="h-4 w-4 rounded border-red-300 text-red-600"
                  />
                  Suspicious Only
                </label>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={deviceCols}
              data={devices}
              loading={devLoading}
              rowKey={(r) => r.publicId}
              onRowClick={(r) => openDeviceDetail(r.publicId)}
              emptyTitle="No devices matched"
              emptyDescription="Adjust filters or await seller device submissions."
            />
            <Pagination page={devPage} totalPages={devTotalPages} total={devTotal} limit={20} onPageChange={setDevPage} />
          </Card>
        </div>
      )}

      {tab === 'alerts' && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-60">
                <Select
                  label="Alert Status"
                  value={alertFilter}
                  onChange={(e) => setAlertFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Alerts' },
                    { value: 'OPEN', label: 'Open Alerts' },
                    { value: 'REVIEWED', label: 'Reviewed' },
                    { value: 'DISMISSED', label: 'Dismissed' },
                  ]}
                />
              </div>
              <Button variant="secondary" size="sm" onClick={loadAlerts} loading={alertsLoading}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Alerts
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={alertCols}
              data={alerts}
              loading={alertsLoading}
              rowKey={(r) => r.publicId}
              emptyTitle="No duplicate IMEI alerts"
              emptyDescription="Blocked duplicate IMEI attempts across single, multi-device, and bulk submissions appear here."
            />
          </Card>
        </div>
      )}

      {tab === 'imei' && (
        <div className="space-y-4">
          <Card
            title="IMEI Check & Duplicate Lock Tool"
            subtitle="Syntax (Luhn) validation checks digit formatting only — never certifies authenticity, blacklist status, or lawful ownership."
          >
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1">
                <Input
                  label="15-Digit IMEI Number"
                  placeholder="e.g. 356938035643809"
                  value={imeiInput}
                  onChange={(e) => setImeiInput(e.target.value)}
                />
              </div>
              <Select
                label="External Check Type"
                value={verifyType}
                onChange={(e) => setVerifyType(e.target.value as typeof verifyType)}
                options={[
                  { value: 'BLACKLIST', label: 'Blacklist Check' },
                  { value: 'STOLEN', label: 'Stolen / Lost Registry' },
                  { value: 'CARRIER_LOCK', label: 'Carrier Lock' },
                  { value: 'WARRANTY', label: 'Warranty Status' },
                ]}
              />
              <Button onClick={() => runImeiLookup()} loading={imeiLoading}>
                <ScanBarcode className="h-4 w-4" />
                Run IMEI Lookup
              </Button>
            </div>
          </Card>

          {imeiResult && (
            <Card title={`Lookup Summary for IMEI ${imeiResult.imei}`}>
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-3">
                  <div
                    className={`flex items-center gap-2 rounded border px-3 py-2 ${
                      imeiResult.luhnValid ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    {imeiResult.luhnValid ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    <span>Luhn Format Check: {imeiResult.luhnValid ? 'SYNTAX VALID (Not Ownership Proof)' : 'INVALID FORMAT'}</span>
                  </div>
                  <div
                    className={`flex items-center gap-2 rounded border px-3 py-2 ${
                      imeiResult.activeDuplicateDetected ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {imeiResult.activeDuplicateDetected
                        ? `${imeiResult.matches.length} Registry Match(es) Found`
                        : 'No Duplicate IMEI Conflict'}
                    </span>
                  </div>
                </div>

                {imeiResult.matches.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-800">Matching Device Records</p>
                    {imeiResult.matches.map((m) => (
                      <div key={m.devicePublicId} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-3">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {m.brandName} {m.modelName} · <span className="font-mono">{m.devicePublicId}</span>
                          </p>
                          <p className="text-slate-600">
                            Seller: {m.sellerName} · Order: {m.orderNumber || 'Not ordered'} · Active Lock:{' '}
                            {m.isActiveLock ? 'LOCKED' : 'Released'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={m.status} />
                          <Button variant="secondary" size="sm" onClick={() => openDeviceDetail(m.devicePublicId)}>
                            Review Device
                          </Button>
                          {canVerifyImei && (
                            <Button size="sm" onClick={() => runExternalVerify(m.devicePublicId)}>
                              Run {verifyType}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="font-semibold text-slate-800">Verification Audit Trail ({imeiResult.verifications.length})</p>
                  {imeiResult.verifications.length === 0 ? (
                    <p className="text-slate-500">No verification records logged for this IMEI yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
                      {imeiResult.verifications.map((v) => (
                        <div key={v.publicId} className="flex items-center justify-between py-2">
                          <div>
                            <p className="font-medium text-slate-900">
                              {v.checkType} via {v.verificationSource}
                            </p>
                            {v.notes && <p className="text-slate-600">{v.notes}</p>}
                            <p className="font-mono text-slate-400">
                              Ref {v.verificationReference} · {formatDateTime(v.verifiedAt)}
                            </p>
                          </div>
                          <StatusBadge status={v.resultStatus} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === 'catalog' && (
        <div className="space-y-5">
          {canManageCatalog && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs">
              <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactiveCatalog}
                  onChange={(e) => setShowInactiveCatalog(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Show deactivated catalog entries
              </label>
              <Button variant="secondary" size="sm" onClick={loadCatalog}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Catalog & Audit Trail
              </Button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="1. Brands"
              actions={
                canManageCatalog && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setBrandForm({ name: '', slug: '', sortOrder: '10', isActive: true, reason: '' });
                      setBrandModal({ mode: 'create' });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Brand
                  </Button>
                )
              }
            >
              <div className="mb-3">
                <SearchInput value={brandFilter} onChange={setBrandFilter} placeholder="Filter brands..." />
              </div>
              <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
                {filteredBrands.map((b) => (
                  <div
                    key={b.publicId}
                    className={`flex items-center justify-between gap-2 px-2 py-2.5 ${
                      selectedBrandId === b.publicId ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedBrandId(b.publicId)}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <span className={selectedBrandId === b.publicId ? 'font-semibold text-blue-800' : 'font-medium text-slate-900'}>
                        {b.name}
                      </span>
                      {b.isActive === false && <span className="ml-2 text-[10px] font-semibold text-red-600">INACTIVE</span>}
                      <p className="font-mono text-[11px] text-slate-400">{b.slug}</p>
                    </button>
                    {canManageCatalog && (
                      <button
                        type="button"
                        onClick={() => {
                          setBrandForm({
                            name: b.name,
                            slug: b.slug,
                            sortOrder: String(b.sortOrder ?? 0),
                            isActive: b.isActive !== false,
                            reason: '',
                          });
                          setBrandModal({ mode: 'edit', item: b });
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                        aria-label={`Edit brand ${b.name}`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </Card>

            <Card
              title="2. Device Models"
              actions={
                canManageCatalog && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setModelForm({
                        brandPublicId: selectedBrandId,
                        modelName: '',
                        modelCode: '',
                        releaseYear: '2024',
                        is5g: true,
                        isActive: true,
                        reason: '',
                      });
                      setModelModal({ mode: 'create' });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Model
                  </Button>
                )
              }
            >
              <div className="mb-3">
                <SearchInput value={modelFilter} onChange={setModelFilter} placeholder="Filter models..." />
              </div>
              <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
                {modelsForSelectedBrand.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">No models match this brand/filter.</p>
                ) : (
                  modelsForSelectedBrand.map((m) => (
                    <div
                      key={m.publicId}
                      className={`flex items-center justify-between gap-2 px-2 py-2.5 ${
                        selectedModelId === m.publicId ? 'bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedModelId(m.publicId)}
                        className="flex-1 text-left cursor-pointer"
                      >
                        <span className={selectedModelId === m.publicId ? 'font-semibold text-blue-800' : 'font-medium text-slate-900'}>
                          {m.modelName}
                        </span>
                        {m.isActive === false && <span className="ml-2 text-[10px] font-semibold text-red-600">INACTIVE</span>}
                        <p className="font-mono text-[11px] text-slate-400">
                          {m.modelCode || '—'} · {m.releaseYear || '—'} · {m.is5g !== false ? '5G' : '4G'}
                        </p>
                      </button>
                      {canManageCatalog && (
                        <button
                          type="button"
                          onClick={() => {
                            setModelForm({
                              brandPublicId: m.brandPublicId || selectedBrandId,
                              modelName: m.modelName,
                              modelCode: m.modelCode || '',
                              releaseYear: m.releaseYear ? String(m.releaseYear) : '',
                              is5g: m.is5g !== false,
                              isActive: m.isActive !== false,
                              reason: '',
                            });
                            setModelModal({ mode: 'edit', item: m });
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                          aria-label={`Edit model ${m.modelName}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card
              title="3. RAM / Storage / Colour Variants"
              actions={
                canManageCatalog && selectedModelId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setVariantForm({
                        modelPublicId: selectedModelId,
                        ramGb: '8',
                        storageGb: '128',
                        color: 'Black',
                        basePriceInr: '25000',
                        isActive: true,
                        reason: '',
                      });
                      setVariantModal({ mode: 'create' });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Variant
                  </Button>
                )
              }
            >
              <div className="mb-3">
                <SearchInput value={variantFilter} onChange={setVariantFilter} placeholder="Filter RAM/storage/colour..." />
              </div>
              <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
                {variantsForSelectedModel.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">Select a model to view variants.</p>
                ) : (
                  variantsForSelectedModel.map((v) => (
                    <div key={v.publicId} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-medium text-slate-900">
                          {v.ramGb}GB / {v.storageGb}GB · {v.color}
                          {v.isActive === false && <span className="ml-2 text-[10px] font-semibold text-red-600">INACTIVE</span>}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">{v.publicId}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {formatInrFromPaise(v.baseProcurementPricePaise)}
                        </span>
                        {canManageCatalog && (
                          <button
                            type="button"
                            onClick={() => {
                              setVariantForm({
                                modelPublicId: v.modelPublicId || selectedModelId,
                                ramGb: String(v.ramGb),
                                storageGb: String(v.storageGb),
                                color: v.color,
                                basePriceInr: String(Math.round(v.baseProcurementPricePaise / 100)),
                                isActive: v.isActive !== false,
                                reason: '',
                              });
                              setVariantModal({ mode: 'edit', item: v });
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                            aria-label="Edit variant"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Configurable Required Photo Categories & Audit History */}
          {canManageCatalog && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card
                title="Configurable Required Device Photographs"
                subtitle="Control which image angles sellers must capture per phone"
                actions={
                  <Button size="sm" onClick={handleSavePhotoConfig} loading={savingPhotoConfig}>
                    Save Photo Rules
                  </Button>
                }
              >
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    {ALL_CONFIGURABLE_PHOTO_CATEGORIES.map((cat) => {
                      const checked = requiredPhotoCats.includes(cat.code);
                      return (
                        <label
                          key={cat.code}
                          className={`flex items-center gap-2 rounded border px-3 py-2 cursor-pointer ${
                            checked ? 'border-blue-300 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setRequiredPhotoCats((prev) => Array.from(new Set([...prev, cat.code])));
                              } else {
                                setRequiredPhotoCats((prev) => prev.filter((c) => c !== cat.code));
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-blue-700"
                          />
                          <span className="font-medium">{cat.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enforcePhotosOnSubmit}
                      onChange={(e) => setEnforcePhotosOnSubmit(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-400 text-amber-700"
                    />
                    <span>Strictly block single/multi-device order submission if required photos are missing</span>
                  </label>
                </div>
              </Card>

              <Card
                title="Catalog Audit History"
                subtitle="Every brand, model, and variant edit is permanently logged"
                actions={<History className="h-4 w-4 text-slate-400" />}
              >
                {catalogAudit.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No catalog edits recorded yet.</p>
                ) : (
                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-xs">
                    {catalogAudit.map((row) => (
                      <div key={row.publicId} className="py-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">
                            {row.entityType} {row.action}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</span>
                        </div>
                        <p className="text-slate-600">
                          {row.reason || 'Catalog update'} · by <span className="font-mono">{row.changedBy || 'Admin'}</span> ({row.entityPublicId})
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-4">
          <div className="rounded-md border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs text-slate-700">
            <strong>Internal Stock Ledger Notice:</strong> {invDisclaimer}
          </div>

          {invStatusCounts.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {invStatusCounts.map((sc) => (
                <button
                  key={sc.status}
                  type="button"
                  onClick={() => {
                    setInvPage(1);
                    setInvStatusFilter((prev) => (prev === sc.status ? 'ALL' : sc.status));
                  }}
                  className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    invStatusFilter === sc.status
                      ? 'border-blue-600 bg-blue-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <p className="text-[11px] font-medium text-slate-500 truncate">{sc.status.replaceAll('_', ' ')}</p>
                  <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">{sc.count}</p>
                </button>
              ))}
            </div>
          )}

          <Card>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Search Procured Stock</label>
                <SearchInput
                  value={invSearch}
                  onChange={(v) => {
                    setInvPage(1);
                    setInvSearch(v);
                  }}
                  placeholder="Inventory ID, IMEI, model, or purchase #..."
                />
              </div>
              <Select
                label="Inventory Status"
                value={invStatusFilter}
                onChange={(e) => {
                  setInvPage(1);
                  setInvStatusFilter(e.target.value);
                }}
                options={[
                  { value: 'ALL', label: 'All 8 Statuses' },
                  { value: 'IN_STOCK', label: 'In Stock' },
                  { value: 'UNDER_TESTING', label: 'Under Testing' },
                  { value: 'REFURBISHMENT', label: 'Refurbishment' },
                  { value: 'READY_FOR_RESALE', label: 'Ready For Resale (Stock State)' },
                  { value: 'SOLD', label: 'Sold' },
                  { value: 'RETURNED', label: 'Returned' },
                  { value: 'DAMAGED', label: 'Damaged' },
                  { value: 'WRITTEN_OFF', label: 'Written Off' },
                ]}
              />
              <Select
                label="Branch Location"
                value={invBranchFilter}
                onChange={(e) => {
                  setInvPage(1);
                  setInvBranchFilter(e.target.value);
                }}
                options={[
                  { value: '', label: 'All Assigned Branches' },
                  ...branchOptions.map((b) => ({ value: b.publicId, label: `${b.branchCode} · ${b.name}` })),
                ]}
              />
              <Button variant="secondary" size="sm" onClick={loadInventory} loading={invLoading}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={inventoryCols}
              data={inventory}
              loading={invLoading}
              rowKey={(r) => r.publicId || r.devicePublicId}
              onRowClick={(r) => openInventoryDetail(r.publicId || r.devicePublicId)}
              emptyTitle="No procured inventory matched"
              emptyDescription="Devices automatically enter internal inventory upon purchase approval."
            />
            <Pagination page={invPage} totalPages={invTotalPages} total={invTotal} limit={20} onPageChange={setInvPage} />
          </Card>
        </div>
      )}

      {/* Device Review & IMEI Photo Comparison Drawer */}
      <Drawer
        open={Boolean(deviceDetail || detailLoading)}
        onClose={() => setDeviceDetail(null)}
        title={deviceDetail ? `${deviceDetail.brandName} ${deviceDetail.modelName}` : 'Loading Device...'}
        subtitle={
          deviceDetail
            ? `${deviceDetail.ramGb}GB/${deviceDetail.storageGb}GB · ${deviceDetail.color} · ${deviceDetail.publicId}`
            : undefined
        }
      >
        {detailLoading && !deviceDetail ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading submitted device dossier...</div>
        ) : deviceDetail ? (
          <div className="space-y-5 text-xs">
            {/* Review Status & Action Bar */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    Seller:{' '}
                    <button
                      type="button"
                      onClick={() => onOpenSeller(deviceDetail.sellerPublicId)}
                      className="text-blue-700 hover:underline cursor-pointer"
                    >
                      {deviceDetail.sellerName}
                    </button>{' '}
                    ({deviceDetail.sellerMobile})
                  </p>
                  <p className="font-mono text-slate-500">
                    Order: {deviceDetail.orderNumber || 'Not ordered yet'} · Grade {deviceDetail.declaredConditionGrade}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={deviceDetail.status} />
                  <StatusBadge status={deviceDetail.isSuspicious ? 'FLAGGED_SUSPICIOUS' : deviceDetail.reviewStatus || 'PENDING_REVIEW'} />
                </div>
              </div>

              {deviceDetail.reviewRemarks && (
                <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                  <strong>Latest Review Note:</strong> {deviceDetail.reviewRemarks}
                </div>
              )}

              {canReviewDevice && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                  <Button
                    size="sm"
                    onClick={() => {
                      setReviewReason('');
                      setReviewActionModal('APPROVE_INITIAL');
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve Initial Review
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setReviewReason('');
                      setReviewActionModal('REQUEST_ADDITIONAL_INFO');
                    }}
                  >
                    <MessageSquareWarning className="h-3.5 w-3.5" />
                    Request Additional Info
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setReviewReason('');
                      setReviewActionModal('FLAG_SUSPICIOUS');
                    }}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Flag Suspicious
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setReviewReason('');
                      setReviewActionModal('REJECT');
                    }}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject Device
                  </Button>
                </div>
              )}
            </div>

            {/* Side-by-Side IMEI Number & Photo Comparison */}
            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900">IMEI Comparison & Verification</h4>
                <span className="font-mono text-[11px] text-slate-500">
                  Lock: {deviceDetail.isActiveLock ? 'ACTIVE LOCK' : 'RELEASED'}
                </span>
              </div>

              <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Luhn format validation checks syntax only — it does not prove authenticity, clean registry status, or lawful ownership. Compare IMEI digits visually with submitted photographs before approval.
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <span className="text-slate-500">IMEI 1</span>
                    <div className="flex items-center gap-2">
                      <p className="font-mono text-sm font-bold text-slate-900">{deviceDetail.imei1}</p>
                      <span className={`text-[11px] font-semibold ${deviceDetail.luhnValidImei1 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {deviceDetail.luhnValidImei1 ? 'Luhn OK' : 'Invalid Luhn'}
                      </span>
                    </div>
                  </div>
                  {deviceDetail.imei2 && (
                    <div>
                      <span className="text-slate-500">IMEI 2</span>
                      <div className="flex items-center gap-2">
                        <p className="font-mono text-sm font-bold text-slate-900">{deviceDetail.imei2}</p>
                        <span className={`text-[11px] font-semibold ${deviceDetail.luhnValidImei2 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {deviceDetail.luhnValidImei2 ? 'Luhn OK' : 'Invalid Luhn'}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="border-t border-slate-200 pt-2 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-700">OCR Extraction Aid (Never Official Proof)</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {deviceDetail.ocrProvider || 'OCR'} {deviceDetail.ocrConfidence ? `· ${deviceDetail.ocrConfidence}` : ''}
                      </span>
                    </div>
                    <p className="font-mono text-slate-800">
                      IMEI1: {deviceDetail.ocrExtractedImei1 || '—'} · IMEI2: {deviceDetail.ocrExtractedImei2 || '—'}
                    </p>
                    <p className="font-mono text-slate-700">
                      S/N: {deviceDetail.ocrExtractedSerialNumber || '—'} · Model: {deviceDetail.ocrExtractedModel || '—'}
                    </p>
                    <div className="flex flex-wrap gap-3 text-[11px]">
                      <span className={deviceDetail.ocrConfirmedBySeller ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        Seller: {deviceDetail.ocrConfirmedBySeller ? 'Confirmed' : 'Pending'}
                      </span>
                      <span className={deviceDetail.ocrConfirmedByAdmin ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                        Admin: {deviceDetail.ocrConfirmedByAdmin ? 'Confirmed' : 'Not yet confirmed'}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Serial Number</span>
                    <p className="font-mono font-medium text-slate-900">{deviceDetail.serialNumber || 'Not provided'}</p>
                  </div>
                </div>

                {/* IMEI & Box Label Photos */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-slate-700">Submitted IMEI & Label Photos</p>
                    {canReviewDevice && (
                      <Button size="sm" variant="secondary" loading={ocrRunning} onClick={handleRunAdminOcr}>
                        <ScanBarcode className="h-3.5 w-3.5" />
                        Run OCR
                      </Button>
                    )}
                  </div>
                  {deviceDetail.photos.filter((p) => ['IMEI', 'IMEI_STICKER', 'BOX_LABEL'].includes(p.imageType)).length === 0 ? (
                    <div className="flex h-28 items-center justify-center rounded border border-dashed border-slate-300 text-slate-400">
                      No dedicated IMEI photo uploaded
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {deviceDetail.photos
                        .filter((p) => ['IMEI', 'IMEI_STICKER', 'BOX_LABEL'].includes(p.imageType))
                        .map((p) => (
                          <button
                            key={p.publicId}
                            type="button"
                            onClick={() => setPhotoPreviewModal({ title: `${p.imageType} — ${p.originalFilename}`, url: p.signedUrl })}
                            className="overflow-hidden rounded border border-slate-200 text-left hover:border-blue-500 cursor-pointer"
                          >
                            <img src={p.signedUrl} alt={p.imageType} className="h-24 w-full object-cover bg-slate-100" />
                            <div className="px-2 py-1 text-[10px] font-medium text-slate-700 truncate">{p.imageType}</div>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {canReviewDevice && (
                <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-800">Admin OCR Confirmation (Confirm Extracted Fields)</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      label="IMEI 1"
                      value={ocrConfirmForm.imei1}
                      onChange={(e) => setOcrConfirmForm((f) => ({ ...f, imei1: e.target.value }))}
                    />
                    <Input
                      label="IMEI 2 (Optional)"
                      value={ocrConfirmForm.imei2}
                      onChange={(e) => setOcrConfirmForm((f) => ({ ...f, imei2: e.target.value }))}
                    />
                    <Input
                      label="Serial Number"
                      value={ocrConfirmForm.serialNumber}
                      onChange={(e) => setOcrConfirmForm((f) => ({ ...f, serialNumber: e.target.value }))}
                    />
                    <Input
                      label="Extracted Model"
                      value={ocrConfirmForm.deviceModel}
                      onChange={(e) => setOcrConfirmForm((f) => ({ ...f, deviceModel: e.target.value }))}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" loading={ocrConfirmSaving} onClick={() => handleConfirmAdminOcr(true)}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm OCR Match
                    </Button>
                    <Button size="sm" variant="danger" loading={ocrConfirmSaving} onClick={() => handleConfirmAdminOcr(false)}>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Flag OCR Mismatch
                    </Button>
                  </div>
                </div>
              )}

              {canVerifyImei && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Select
                      label="IMEI Slot"
                      value={String(visualCheckSlot)}
                      onChange={(e) => setVisualCheckSlot(Number(e.target.value) as 1 | 2)}
                      options={[
                        { value: '1', label: `IMEI 1 (${deviceDetail.imei1})` },
                        ...(deviceDetail.imei2 ? [{ value: '2', label: `IMEI 2 (${deviceDetail.imei2})` }] : []),
                      ]}
                    />
                    <div className="sm:col-span-2">
                      <Input
                        label="Visual Comparison Notes"
                        placeholder="e.g. Verified *#06# screenshot matches declared IMEI 1"
                        value={visualCheckNotes}
                        onChange={(e) => setVisualCheckNotes(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" loading={visualCheckSaving} onClick={() => handleManualVisualCheck('MATCHED')}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm Visual Match
                    </Button>
                    <Button size="sm" variant="danger" loading={visualCheckSaving} onClick={() => handleManualVisualCheck('MISMATCHED')}>
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Flag Visual Mismatch
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => runExternalVerify(deviceDetail.publicId)}>
                      Run External {verifyType}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Specs & Pricing Expectations */}
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-4">
              <div>
                <span className="text-slate-500">Network</span>
                <p className="font-medium text-slate-900">{deviceDetail.networkCompatibility || '—'}</p>
              </div>
              <div>
                <span className="text-slate-500">Purchase Date</span>
                <p className="font-medium text-slate-900">{deviceDetail.purchaseDate || '—'}</p>
              </div>
              <div>
                <span className="text-slate-500">Original Purchase Price</span>
                <p className="font-mono font-medium text-slate-900">
                  {deviceDetail.originalPurchasePricePaise ? formatInrFromPaise(deviceDetail.originalPurchasePricePaise) : '—'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Catalog Base Price</span>
                <p className="font-mono font-medium text-slate-900">
                  {formatInrFromPaise(deviceDetail.baseProcurementPricePaise)}
                </p>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Seller Expected Price (Indicative Only — Not Final)</span>
                <p className="font-mono text-sm font-semibold text-blue-800">
                  {deviceDetail.expectedPricePaise !== null && deviceDetail.expectedPricePaise !== undefined
                    ? formatInrFromPaise(deviceDetail.expectedPricePaise)
                    : 'Not specified'}
                </p>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Original Invoice & Accessories</span>
                <p className="text-slate-800">
                  {[
                    deviceDetail.boxAvailable ? 'Box' : null,
                    deviceDetail.chargerAvailable ? 'Charger' : null,
                    deviceDetail.billAvailable ? 'Invoice Declared' : null,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'No accessories'}
                  {deviceDetail.originalInvoiceSignedUrl && (
                    <>
                      {' · '}
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoPreviewModal({
                            title: `Original Invoice (${deviceDetail.originalInvoiceFilename || 'file'})`,
                            url: deviceDetail.originalInvoiceSignedUrl!,
                          })
                        }
                        className="font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        View Uploaded Invoice
                      </button>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Condition & 11-Component Checklist */}
            {deviceDetail.condition && (
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900">Declared Condition & 11-Component Checklist</h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500">Display</span>
                    <p className="font-medium text-slate-900">
                      {deviceDetail.condition.displayCondition || deviceDetail.condition.screenCondition}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Touch</span>
                    <p className="font-medium text-slate-900">{deviceDetail.condition.touchCondition || '—'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Battery</span>
                    <p className="font-medium text-slate-900">
                      {deviceDetail.condition.batteryCondition || '—'}
                      {deviceDetail.condition.batteryHealthPct !== null ? ` (${deviceDetail.condition.batteryHealthPct}%)` : ''}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Body / Back Glass</span>
                    <p className="font-medium text-slate-900">
                      {deviceDetail.condition.bodyGrade || deviceDetail.condition.bodyCondition} /{' '}
                      {deviceDetail.condition.backGlassCondition || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Water Damage</span>
                    <p className={`font-medium ${deviceDetail.condition.waterDamage ? 'text-red-700' : 'text-emerald-700'}`}>
                      {deviceDetail.condition.waterDamage ? 'Yes (Reported)' : 'No'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Power / Lock Clean</span>
                    <p className="font-medium text-slate-900">
                      {deviceDetail.condition.powerOn ? 'Powers On' : 'Dead'} ·{' '}
                      {deviceDetail.condition.icloudFrpClear ? 'FRP/iCloud Clear' : 'Locked'}
                    </p>
                  </div>
                </div>

                {deviceDetail.condition.componentChecks && Object.keys(deviceDetail.condition.componentChecks).length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2 sm:grid-cols-3">
                    {COMPONENT_LABELS.map((c) => {
                      const val = deviceDetail.condition!.componentChecks[c.key];
                      if (val === undefined) return null;
                      return (
                        <div
                          key={c.key}
                          className={`flex items-center justify-between rounded border px-2 py-1 ${
                            val === null
                              ? 'border-slate-200 bg-slate-50 text-slate-500'
                              : val
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-red-200 bg-red-50 text-red-800'
                          }`}
                        >
                          <span>{c.label}</span>
                          <span className="font-semibold">{val === null ? 'N/A' : val ? 'OK' : 'Fault'}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {(deviceDetail.condition.repairHistory || deviceDetail.condition.additionalRemarks) && (
                  <div className="space-y-1 border-t border-slate-100 pt-2 text-slate-700">
                    {deviceDetail.condition.repairHistory && (
                      <p>
                        <strong>Repair History:</strong> {deviceDetail.condition.repairHistory}
                      </p>
                    )}
                    {deviceDetail.condition.additionalRemarks && (
                      <p>
                        <strong>Seller Remarks:</strong> {deviceDetail.condition.additionalRemarks}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* All Categorized Device Photographs */}
            <div className="rounded-lg border border-slate-200 p-4 space-y-2">
              <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Camera className="h-4 w-4 text-slate-500" />
                Submitted Photographs ({deviceDetail.photos.length})
              </h4>
              {deviceDetail.photos.length === 0 ? (
                <p className="text-slate-500">No photographs uploaded for this device yet.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {deviceDetail.photos.map((p) => (
                    <button
                      key={p.publicId}
                      type="button"
                      onClick={() => setPhotoPreviewModal({ title: `${p.imageType} — ${p.originalFilename}`, url: p.signedUrl })}
                      className="overflow-hidden rounded border border-slate-200 text-left hover:border-blue-500 cursor-pointer"
                    >
                      <img src={p.signedUrl} alt={p.imageType} className="h-24 w-full object-cover bg-slate-100" />
                      <div className="p-1.5">
                        <p className="font-semibold text-slate-800 truncate">{p.imageType}</p>
                        <p className="text-[10px] text-slate-400 truncate">{p.originalFilename}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Verification History */}
            <div className="rounded-lg border border-slate-200 p-4 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                External & Manual IMEI Verification Ledger ({deviceDetail.verifications.length})
              </h4>
              <div className="divide-y divide-slate-100">
                {deviceDetail.verifications.map((v) => (
                  <div key={v.publicId} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium text-slate-900">
                        Slot {v.imeiSlot} · {v.checkType} ({v.providerName || v.verificationSource})
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Req Ref: {v.requestReference || v.verificationReference} · Verif Ref: {v.verificationReference}
                      </p>
                      {v.errorResponse && (
                        <p className="text-red-700">
                          <strong>Provider Error:</strong> {v.errorResponse}
                        </p>
                      )}
                      {v.evidenceNotes && (
                        <p className="text-slate-700">
                          <strong>Evidence:</strong> {v.evidenceNotes}
                        </p>
                      )}
                      {v.notes && <p className="text-slate-600">{v.notes}</p>}
                      <p className="font-mono text-[11px] text-slate-400">
                        {v.verifiedBy ? `${v.verifiedBy} · ` : ''}
                        {formatDateTime(v.verifiedAt)} · Reliable Evidence: {v.isReliableEvidence ? 'YES' : 'NO'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <StatusBadge status={v.resultStatus} />
                      {v.manualReviewOutcome && <StatusBadge status={v.manualReviewOutcome} />}
                      {canVerifyImei && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setManualOutcomeModal(v);
                            setManualOutcomeValue(v.manualReviewOutcome || 'REQUIRES_OFFICIAL_CHECK');
                            setManualOutcomeNotes(v.evidenceNotes || '');
                          }}
                        >
                          Manual Review
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Inventory Detail & Movement History Drawer */}
      <Drawer
        open={Boolean(invDetail || invDetailLoading)}
        onClose={() => setInvDetail(null)}
        title={invDetail ? `${invDetail.inventoryCode} — ${invDetail.brandName} ${invDetail.modelName}` : 'Loading Stock Record...'}
        subtitle={invDetail ? `${invDetail.variantLabel} · IMEI ${invDetail.imei1}` : undefined}
      >
        {invDetailLoading && !invDetail ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading inventory item & movement ledger...</div>
        ) : invDetail ? (
          <div className="space-y-5 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50 p-3 text-slate-700">
              {invDetail.disclaimer}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-3">
              <div>
                <span className="text-slate-500">Status</span>
                <div className="mt-1">
                  <StatusBadge status={invDetail.inventoryStatus} />
                </div>
              </div>
              <div>
                <span className="text-slate-500">Purchase Cost</span>
                <p className="mt-1 font-mono font-semibold text-slate-900">
                  {invDetail.purchaseCostPaise ? formatInrFromPaise(invDetail.purchaseCostPaise) : '—'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Condition Grade</span>
                <p className="mt-1 font-mono font-semibold text-slate-900">{invDetail.conditionGrade || '—'}</p>
              </div>
              <div>
                <span className="text-slate-500">Purchase Ref</span>
                <p className="mt-1 font-mono text-slate-900">{invDetail.purchaseNumber || '—'}</p>
              </div>
              <div>
                <span className="text-slate-500">Receiving Location</span>
                <p className="mt-1 text-slate-900">{invDetail.receivingLocation || 'Central Hub'}</p>
              </div>
              <div>
                <span className="text-slate-500">Branch</span>
                <p className="mt-1 font-medium text-slate-900">
                  {invDetail.branchName || 'HQ'} {invDetail.branchCode ? `(${invDetail.branchCode})` : ''}
                </p>
              </div>
            </div>

            {canManageInventory && (
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900">Update Inventory Status or Transfer Location</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="Target Status"
                    value={moveToStatus}
                    onChange={(e) => setMoveToStatus(e.target.value)}
                    options={[
                      { value: 'IN_STOCK', label: 'In Stock' },
                      { value: 'UNDER_TESTING', label: 'Under Testing' },
                      { value: 'REFURBISHMENT', label: 'Refurbishment' },
                      { value: 'READY_FOR_RESALE', label: 'Ready For Resale (Stock State)' },
                      { value: 'SOLD', label: 'Sold' },
                      { value: 'RETURNED', label: 'Returned' },
                      { value: 'DAMAGED', label: 'Damaged' },
                      { value: 'WRITTEN_OFF', label: 'Written Off' },
                    ]}
                  />
                  <Select
                    label="Target Branch"
                    value={moveToBranch}
                    onChange={(e) => setMoveToBranch(e.target.value)}
                    options={[
                      { value: '', label: 'Keep Current Branch' },
                      ...branchOptions.map((b) => ({ value: b.publicId, label: `${b.branchCode} · ${b.name}` })),
                    ]}
                  />
                </div>
                <Input
                  label="Location / Bin / Lab Desk"
                  value={moveToLocation}
                  onChange={(e) => setMoveToLocation(e.target.value)}
                />
                <Textarea
                  label="Mandatory Movement / Audit Reason *"
                  rows={2}
                  placeholder="e.g. Moved to QC diagnostic bench or transferred to Delhi branch..."
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                />
                <Button onClick={handleMoveInventory} loading={moveSaving}>
                  Record Inventory Movement
                </Button>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 p-4 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Movement History ({invDetail.movements.length})
              </h4>
              <div className="divide-y divide-slate-100">
                {invDetail.movements.map((m) => (
                  <div key={m.publicId} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{m.movementType.replaceAll('_', ' ')}</span>
                      <span className="font-mono text-[11px] text-slate-400">{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-700">
                      Status: {m.fromStatus || 'NEW'} → {m.toStatus}
                      {(m.fromLocation || m.toLocation) ? ` · Location: ${m.fromLocation || '—'} → ${m.toLocation || '—'}` : ''}
                    </p>
                    <p className="text-slate-600">{m.reason} · by {m.performedBy}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Manual Verification Outcome Modal */}
      <Modal
        open={Boolean(manualOutcomeModal)}
        onClose={() => setManualOutcomeModal(null)}
        title="Record Manual IMEI Verification Outcome"
        subtitle={manualOutcomeModal ? `${manualOutcomeModal.checkType} · ${manualOutcomeModal.verificationReference}` : undefined}
      >
        <div className="space-y-3">
          <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Devices cannot be marked clean without reliable external verification evidence. OCR and Luhn checks can never confirm a clean status.
          </div>
          <Select
            label="Manual Review Outcome"
            value={manualOutcomeValue}
            onChange={(e) => setManualOutcomeValue(e.target.value)}
            options={[
              { value: 'PENDING_REVIEW', label: 'Pending Review' },
              { value: 'CONFIRMED_CLEAN_WITH_EVIDENCE', label: 'Confirmed Clean With Official Evidence' },
              { value: 'REQUIRES_OFFICIAL_CHECK', label: 'Requires Official Registry Check' },
              { value: 'FLAGGED_SUSPICIOUS', label: 'Flagged Suspicious' },
              { value: 'BLACKLIST_CONFIRMED', label: 'Blacklist / Stolen Confirmed' },
            ]}
          />
          <Textarea
            label="Official Verification Evidence / Notes *"
            rows={3}
            placeholder="Record GSMA / CEIR / carrier reference, certificate ID, or review findings..."
            value={manualOutcomeNotes}
            onChange={(e) => setManualOutcomeNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setManualOutcomeModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveManualOutcome} loading={manualOutcomeSaving}>
              Save Review Outcome
            </Button>
          </div>
        </div>
      </Modal>

      {/* Admin Device Review Reason Modal */}
      <Modal
        open={Boolean(reviewActionModal)}
        onClose={() => setReviewActionModal(null)}
        title={
          reviewActionModal === 'APPROVE_INITIAL'
            ? 'Approve Initial Device Review'
            : reviewActionModal === 'FLAG_SUSPICIOUS'
            ? 'Flag Device as Suspicious'
            : reviewActionModal === 'REQUEST_ADDITIONAL_INFO'
            ? 'Request Additional Device Information'
            : 'Reject Device & Release IMEI Lock'
        }
        subtitle={deviceDetail ? `${deviceDetail.brandName} ${deviceDetail.modelName} (${deviceDetail.imei1})` : undefined}
      >
        <div className="space-y-3">
          {reviewActionModal === 'REJECT' && (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              Rejecting this device marks it as REJECTED and releases its active IMEI submission lock.
            </div>
          )}
          <Textarea
            label={reviewActionModal === 'APPROVE_INITIAL' ? 'Review Remarks (Optional)' : 'Reason / Instructions for Seller'}
            rows={3}
            placeholder={
              reviewActionModal === 'REQUEST_ADDITIONAL_INFO'
                ? 'e.g. Please upload a clearer *#06# IMEI photo and original invoice.'
                : 'Enter verification notes or rejection reason...'
            }
            value={reviewReason}
            onChange={(e) => setReviewReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReviewActionModal(null)}>
              Cancel
            </Button>
            <Button
              variant={reviewActionModal === 'REJECT' ? 'danger' : 'primary'}
              onClick={handleReviewDevice}
              loading={reviewSaving}
            >
              Confirm Decision
            </Button>
          </div>
        </div>
      </Modal>

      {/* Photo Preview Lightbox Modal */}
      <Modal
        open={Boolean(photoPreviewModal)}
        onClose={() => setPhotoPreviewModal(null)}
        title={photoPreviewModal?.title || 'Document Preview'}
        maxWidth="max-w-3xl"
      >
        {photoPreviewModal && (
          <div className="space-y-3">
            <div className="flex justify-center rounded border border-slate-200 bg-slate-100 p-2">
              <img src={photoPreviewModal.url} alt={photoPreviewModal.title} className="max-h-[65vh] object-contain" />
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setPhotoPreviewModal(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Duplicate Alert Resolve Modal */}
      <Modal
        open={Boolean(resolveAlertModal)}
        onClose={() => setResolveAlertModal(null)}
        title="Resolve Duplicate IMEI Alert"
        subtitle={resolveAlertModal ? `IMEI ${resolveAlertModal.imeiNumber}` : undefined}
      >
        <div className="space-y-3">
          <Select
            label="Resolution Status"
            value={resolveAlertStatus}
            onChange={(e) => setResolveAlertStatus(e.target.value as 'REVIEWED' | 'DISMISSED')}
            options={[
              { value: 'REVIEWED', label: 'Marked Reviewed (Confirmed Duplicate)' },
              { value: 'DISMISSED', label: 'Dismissed (False Alarm / Cancelled Previous)' },
            ]}
          />
          <Textarea
            label="Resolution Notes"
            rows={3}
            placeholder="Record verification findings..."
            value={resolveAlertNotes}
            onChange={(e) => setResolveAlertNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResolveAlertModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleResolveAlert} loading={resolveSaving}>
              Save Resolution
            </Button>
          </div>
        </div>
      </Modal>

      {/* Catalog Brand Create/Edit Modal */}
      <Modal
        open={Boolean(brandModal)}
        onClose={() => setBrandModal(null)}
        title={brandModal?.mode === 'edit' ? 'Edit Device Brand' : 'Create Device Brand'}
      >
        <div className="space-y-3">
          <Input
            label="Brand Name"
            value={brandForm.name}
            onChange={(e) =>
              setBrandForm((f) => ({
                ...f,
                name: e.target.value,
                slug: brandModal?.mode === 'create' ? e.target.value.toLowerCase().replace(/\s+/g, '-') : f.slug,
              }))
            }
          />
          <Input label="Slug" value={brandForm.slug} onChange={(e) => setBrandForm((f) => ({ ...f, slug: e.target.value }))} />
          <Input
            label="Sort Order"
            type="number"
            value={brandForm.sortOrder}
            onChange={(e) => setBrandForm((f) => ({ ...f, sortOrder: e.target.value }))}
          />
          {brandModal?.mode === 'edit' && (
            <>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandForm.isActive}
                  onChange={(e) => setBrandForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Brand Active in Seller Catalog
              </label>
              <Input
                label="Audit Reason"
                placeholder="Reason for edit..."
                value={brandForm.reason}
                onChange={(e) => setBrandForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setBrandModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveBrand} loading={catalogSaving}>
              {brandModal?.mode === 'edit' ? 'Save Brand Changes' : 'Create Brand'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Catalog Model Create/Edit Modal */}
      <Modal
        open={Boolean(modelModal)}
        onClose={() => setModelModal(null)}
        title={modelModal?.mode === 'edit' ? 'Edit Device Model' : 'Create Device Model'}
      >
        <div className="space-y-3">
          {modelModal?.mode === 'create' && (
            <Select
              label="Brand"
              value={modelForm.brandPublicId || selectedBrandId}
              onChange={(e) => setModelForm((f) => ({ ...f, brandPublicId: e.target.value }))}
              options={brands.map((b) => ({ value: b.publicId, label: b.name }))}
            />
          )}
          <Input
            label="Model Name"
            value={modelForm.modelName}
            onChange={(e) => setModelForm((f) => ({ ...f, modelName: e.target.value }))}
          />
          <Input
            label="Model Code (Optional)"
            value={modelForm.modelCode}
            onChange={(e) => setModelForm((f) => ({ ...f, modelCode: e.target.value }))}
          />
          <Input
            label="Release Year"
            type="number"
            value={modelForm.releaseYear}
            onChange={(e) => setModelForm((f) => ({ ...f, releaseYear: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={modelForm.is5g}
              onChange={(e) => setModelForm((f) => ({ ...f, is5g: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Supports 5G
          </label>
          {modelModal?.mode === 'edit' && (
            <>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={modelForm.isActive}
                  onChange={(e) => setModelForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Model Active in Seller Catalog
              </label>
              <Input
                label="Audit Reason"
                placeholder="Reason for edit..."
                value={modelForm.reason}
                onChange={(e) => setModelForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModelModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveModel} loading={catalogSaving}>
              {modelModal?.mode === 'edit' ? 'Save Model Changes' : 'Create Model'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Catalog Variant Create/Edit Modal */}
      <Modal
        open={Boolean(variantModal)}
        onClose={() => setVariantModal(null)}
        title={variantModal?.mode === 'edit' ? 'Edit Device Variant' : 'Create Device Variant'}
      >
        <div className="space-y-3">
          <Input
            label="RAM (GB)"
            type="number"
            value={variantForm.ramGb}
            onChange={(e) => setVariantForm((f) => ({ ...f, ramGb: e.target.value }))}
          />
          <Input
            label="Storage (GB)"
            type="number"
            value={variantForm.storageGb}
            onChange={(e) => setVariantForm((f) => ({ ...f, storageGb: e.target.value }))}
          />
          <Input
            label="Colour"
            value={variantForm.color}
            onChange={(e) => setVariantForm((f) => ({ ...f, color: e.target.value }))}
          />
          <Input
            label="Base Procurement Price (INR)"
            type="number"
            value={variantForm.basePriceInr}
            onChange={(e) => setVariantForm((f) => ({ ...f, basePriceInr: e.target.value }))}
          />
          {variantModal?.mode === 'edit' && (
            <>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={variantForm.isActive}
                  onChange={(e) => setVariantForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Variant Active in Seller Catalog
              </label>
              <Input
                label="Audit Reason"
                placeholder="Reason for edit..."
                value={variantForm.reason}
                onChange={(e) => setVariantForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVariantModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveVariant} loading={catalogSaving}>
              {variantModal?.mode === 'edit' ? 'Save Variant Changes' : 'Create Variant'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
