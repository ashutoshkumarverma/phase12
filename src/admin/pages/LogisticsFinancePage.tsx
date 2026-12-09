import { useCallback, useEffect, useState } from 'react';
import {
  BadgeIndianRupee,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthorizedCsv,
  downloadAuthorizedFile,
  formatDateTime,
  formatInrFromPaise,
} from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DocumentAutomationSection } from '../components/DocumentAutomationSection.tsx';
import { LogisticsMap, type PincodeCentroidPin } from '../components/LogisticsMap.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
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

interface ServiceablePinRow {
  id: number;
  pincode: string;
  city: string;
  state: string;
  pickupSupported: number;
  dropSupported: number;
  slaDays?: number;
  deliverySupported?: number;
  estimatedDays?: number;
  isActive: number;
}

interface CheckpointRow {
  publicId: string;
  code: string;
  name: string;
  branchCompany: string | null;
  contactPerson: string | null;
  email: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  country: string;
  pincode: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  operatingHours: string;
  operatingDays: string[];
  capacityPerDay: number;
  usedCapacityToday: number;
  availableCapacityToday: number;
  supportedDevices: string[];
  handlingChargePaise: number;
  instructions: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  isActive: boolean;
  serviceablePincodes: ServiceablePinRow[];
  courierPartners: Array<{ publicId: string; name: string; code: string; priority?: number }>;
}

interface CourierAdminRow {
  publicId: string;
  name: string;
  code: string;
  apiProvider: string | null;
  apiBaseUrl: string | null;
  apiKeyEnvVar: string | null;
  trackingUrlTemplate: string | null;
  contactPerson: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  supportUrl: string | null;
  supportsPickup: boolean;
  supportsSelfShip: boolean;
  supportsApiBooking: boolean;
  statusMapping: Record<string, string>;
  notes: string | null;
  isActive: boolean;
  serviceablePincodes: ServiceablePinRow[];
}

interface AssignmentResult {
  pincode: string;
  pincodeLocation: PincodeCentroidPin | null;
  totalEligible: number;
  filteringSummary: {
    activeServiceableMatched: number;
    excludedForCapacity: number;
    excludedForFulfillmentMode: number;
    excludedForDeviceType: number;
  };
  checkpoints: Array<
    CheckpointRow & {
      rank: number;
      recommended: boolean;
      isOperatingNow: boolean;
      availabilityStatus: string;
      slaDays: number;
      geoDistanceKm: number | null;
      roadDistanceKm: number | null;
      roadDurationMinutes: number | null;
      distanceSource: string;
      mapUrl: string | null;
    }
  >;
}

interface ShipmentRow {
  publicId: string;
  shipmentNumber: string;
  orderPublicId: string;
  orderNumber: string;
  sellerPublicId: string;
  sellerName: string;
  shipmentMode: string;
  originLabel: string | null;
  originPincode: string | null;
  destinationLabel: string | null;
  destinationPincode: string | null;
  packageCount: number;
  deviceCount: number;
  awbNumber: string | null;
  trackingUrl: string | null;
  status: string;
  checkpointPublicId: string | null;
  checkpointCode: string | null;
  checkpointName: string | null;
  courierPublicId: string | null;
  courierName: string | null;
  dispatchedAt: string | null;
  expectedDeliveryAt: string | null;
  deliveredAt: string | null;
  actualDeliveryAt: string | null;
  courierBookingStatus: string | null;
  itemPublicIdsCsv: string | null;
  latestReceivingReportPublicId: string | null;
}

interface ShipmentTimelineDetail extends ShipmentRow {
  items: Array<{
    itemPublicId: string;
    itemStatus: string;
    brandName: string;
    modelName: string;
    ramGb: number;
    storageGb: number;
    imei1: string;
    imei2: string | null;
  }>;
  trackingEvents: Array<{
    eventCode: string;
    eventDescription: string;
    location: string | null;
    confirmationSource: string | null;
    externalEventCode: string | null;
    occurredAt: string;
    confirmedAt: string | null;
  }>;
  receivingReports: Array<{
    publicId: string;
    reportNumber: string;
    arrivalAt: string;
    packageCondition: string;
    expectedDeviceCount: number;
    receivedDeviceCount: number;
    shortageCount: number;
    mismatchCount: number;
    handoverConfirmed: number;
  }>;
}

interface ReceivingLookupRow {
  publicId: string;
  shipmentNumber: string;
  orderPublicId: string;
  orderNumber: string;
  sellerName: string;
  shipmentMode: string;
  awbNumber: string | null;
  status: string;
  packageCount: number;
  deviceCount: number;
  originLabel: string | null;
  destinationLabel: string | null;
  checkpointPublicId: string | null;
  checkpointCode: string | null;
  checkpointName: string | null;
  courierName: string | null;
  items: Array<{
    itemPublicId: string;
    itemStatus: string;
    brandName: string;
    modelName: string;
    ramGb: number;
    storageGb: number;
    imei1: string;
    imei2: string | null;
    existingReceivingPublicId: string | null;
    recordedImei1: string | null;
    imeiMatched: number | null;
    receivedStatus: string | null;
  }>;
}

interface ReceivingReportRow {
  publicId: string;
  reportNumber: string;
  shipmentPublicId: string;
  shipmentNumber: string;
  orderPublicId: string;
  orderNumber: string;
  sellerName: string;
  checkpointCode: string;
  checkpointName: string;
  arrivalAt: string;
  packageCondition: string;
  packageSealIntact: boolean;
  expectedPackageCount: number;
  receivedPackageCount: number;
  expectedDeviceCount: number;
  receivedDeviceCount: number;
  shortageCount: number;
  mismatchCount: number;
  handoverConfirmed: boolean;
  receivedByCode: string | null;
}

interface PurchaseRow {
  publicId: string;
  purchaseNumber: string;
  orderPublicId: string;
  orderNumber: string;
  orderDeclaredDevices: number;
  sellerPublicId: string;
  sellerName: string;
  totalItems: number;
  totalAmountPaise: number;
  status: string;
  approvedAt: string;
  completedAt: string | null;
}

interface ReadyPurchaseRow {
  orderPublicId: string;
  orderNumber: string;
  sellerPublicId: string;
  sellerName: string;
  sellerKycStatus: string;
  readyItemsCount: number;
  totalReadyAmountPaise: number;
}

interface PaymentRow {
  publicId: string;
  paymentReference: string;
  purchasePublicId: string;
  purchaseNumber: string;
  sellerPublicId: string;
  sellerName: string;
  paymentMode: string;
  amountPaise: number;
  status: string;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
  bankAccountMasked: string | null;
  ifscCode: string | null;
  utrNumber: string | null;
  allocationCount: number;
}

interface PaymentQueueRow {
  purchasePublicId: string;
  purchaseNumber: string;
  sellerPublicId: string;
  sellerName: string;
  totalItems: number;
  totalAmountPaise: number;
  paidSoFarPaise?: number;
  remainingBalancePaise?: number;
  purchaseStatus: string;
  primaryBankPublicId: string | null;
  primaryBankMasked: string | null;
}

export function LogisticsFinancePage({
  section,
  onOpenOrder,
  onOpenSeller,
}: {
  section: 'checkpoints' | 'shipments' | 'purchases' | 'payments' | 'documents';
  onOpenOrder: (orderPublicId: string) => void;
  onOpenSeller: (sellerPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  // Checkpoints & Couriers State
  const [cpTab, setCpTab] = useState<'DIRECTORY' | 'ASSIGNMENT' | 'COURIERS'>('DIRECTORY');
  const [checkpoints, setCheckpoints] = useState<CheckpointRow[]>([]);
  const [couriers, setCouriers] = useState<CourierAdminRow[]>([]);
  const [cpSearch, setCpSearch] = useState('');
  const [showInactiveCp, setShowInactiveCp] = useState(true);
  const [selectedMapCpId, setSelectedMapCpId] = useState<string | null>(null);

  const [cpModalOpen, setCpModalOpen] = useState(false);
  const [editingCp, setEditingCp] = useState<CheckpointRow | null>(null);
  const [cpForm, setCpForm] = useState({
    code: '',
    name: '',
    branchCompany: '',
    contactPerson: '',
    phone: '',
    email: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    country: 'India',
    pincode: '',
    latitude: '',
    longitude: '',
    operatingHours: '10:00-19:00',
    operatingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as string[],
    capacityPerDay: '100',
    supportedDevices: ['SMARTPHONE', 'TABLET', 'BULK_PARCEL'] as string[],
    handlingChargeInr: '0',
    instructions: '',
    status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE',
    serviceablePincodesRaw: '',
    courierPartnerPublicIds: [] as string[],
  });

  const [svcModal, setSvcModal] = useState<CheckpointRow | null>(null);
  const [svcBulkForm, setSvcBulkForm] = useState({
    pincodesRaw: '',
    city: '',
    state: '',
    pickupSupported: true,
    dropSupported: true,
    slaDays: '2',
  });

  // PIN Assignment Simulator State
  const [simForm, setSimForm] = useState({
    pincode: '560034',
    fulfillmentMode: 'CHECKPOINT_DROP' as 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP',
    deviceCount: '1',
    deviceType: 'SMARTPHONE',
  });
  const [simResult, setSimResult] = useState<AssignmentResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  // Courier Modal State
  const [courierModalOpen, setCourierModalOpen] = useState(false);
  const [editingCourier, setEditingCourier] = useState<CourierAdminRow | null>(null);
  const [courierForm, setCourierForm] = useState({
    name: '',
    code: '',
    apiProvider: 'WEBHOOK_CONFIGURABLE',
    apiBaseUrl: '',
    apiKeyEnvVar: '',
    trackingUrlTemplate: '',
    contactPerson: '',
    contactPhone: '',
    contactEmail: '',
    supportUrl: '',
    supportsPickup: true,
    supportsSelfShip: true,
    supportsApiBooking: false,
    statusMappingJson: '{\n  "IN_TRANSIT": "IN_TRANSIT",\n  "OUT_FOR_DELIVERY": "OUT_FOR_DELIVERY",\n  "DELIVERED": "DELIVERED",\n  "RTO": "RETURNED"\n}',
    notes: '',
    isActive: true,
    serviceablePincodesRaw: '',
  });
  const [courierSvcModal, setCourierSvcModal] = useState<CourierAdminRow | null>(null);
  const [courierSvcForm, setCourierSvcForm] = useState({
    pincodesRaw: '',
    city: '',
    state: '',
    pickupSupported: true,
    deliverySupported: true,
    estimatedDays: '3',
  });

  // Shipments & Receiving State
  const [shipTab, setShipTab] = useState<'LIST' | 'RECEIVING_DESK' | 'REPORTS'>('LIST');
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [shipStatus, setShipStatus] = useState('');
  const [shipSearch, setShipSearch] = useState('');
  const [shipCheckpointFilter, setShipCheckpointFilter] = useState('');
  const [shipPage, setShipPage] = useState(1);
  const [shipTotal, setShipTotal] = useState(0);
  const [shipTotalPages, setShipTotalPages] = useState(1);

  const [timelineDrawer, setTimelineDrawer] = useState<ShipmentTimelineDetail | null>(null);
  const [statusUpdateForm, setStatusUpdateForm] = useState({
    status: 'IN_TRANSIT',
    location: '',
    awbNumber: '',
    description: '',
  });

  // Staff Receiving Desk State
  const [receivingQuery, setReceivingQuery] = useState('');
  const [receivingResults, setReceivingResults] = useState<ReceivingLookupRow[]>([]);
  const [receivingTarget, setReceivingTarget] = useState<ReceivingLookupRow | null>(null);
  const [receivingForm, setReceivingForm] = useState({
    checkpointPublicId: '',
    packageCondition: 'INTACT' as 'INTACT' | 'MINOR_DAMAGE' | 'TAMPERED' | 'OPENED' | 'WET_DAMAGED',
    packageSealIntact: true,
    expectedPackageCount: '1',
    receivedPackageCount: '1',
    receivedPhoneCount: '1',
    confirmHandover: true,
    handoverNotes: '',
    summaryNotes: '',
    photoFileIds: [] as Array<{ publicId: string; originalFilename: string }>,
    items: [] as Array<{
      itemPublicId: string;
      label: string;
      declaredImei1: string;
      packageSealIntact: boolean;
      physicalMatch: boolean;
      recordedImei1: string;
      receivedStatus: 'RECEIVED' | 'SHORTAGE_MISSING' | 'IMEI_MISMATCH' | 'DAMAGED_IN_TRANSIT';
      notes: string;
    }>,
  });
  const [lastGeneratedReport, setLastGeneratedReport] = useState<{
    reportNumber: string;
    receivingReportPublicId: string;
    shortageCount: number;
    mismatchCount: number;
    handoverConfirmed: boolean;
  } | null>(null);
  const [receivingReports, setReceivingReports] = useState<ReceivingReportRow[]>([]);
  const [recRepPage, setRecRepPage] = useState(1);
  const [recRepTotal, setRecRepTotal] = useState(0);
  const [recRepTotalPages, setRecRepTotalPages] = useState(1);

  // Shared Loading/Saving + Finance & Documents State
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [purTab, setPurTab] = useState<'READY' | 'PAID' | 'PARTIAL' | 'ALL'>('READY');
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [readyPurchases, setReadyPurchases] = useState<ReadyPurchaseRow[]>([]);
  const [purPage, setPurPage] = useState(1);
  const [purTotal, setPurTotal] = useState(0);
  const [purTotalPages, setPurTotalPages] = useState(1);

  const [payTab, setPayTab] = useState<'QUEUE' | 'COMPLETED' | 'FAILED' | 'ALL'>('QUEUE');
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [paymentQueue, setPaymentQueue] = useState<PaymentQueueRow[]>([]);
  const [payPage, setPayPage] = useState(1);
  const [payTotal, setPayTotal] = useState(0);
  const [payTotalPages, setPayTotalPages] = useState(1);
  const [selectedQueueIds, setSelectedQueueIds] = useState<Set<string>>(new Set());
  const [singlePayModal, setSinglePayModal] = useState<PaymentQueueRow | null>(null);
  const [singlePayForm, setSinglePayForm] = useState({
    paymentMode: 'IMPS' as 'IMPS' | 'NEFT' | 'RTGS' | 'UPI' | 'CASH_AT_CHECKPOINT',
    utrNumber: '',
    markCompleted: true,
  });
  const [bulkPayModal, setBulkPayModal] = useState(false);
  const [bulkPayMode, setBulkPayMode] = useState<'IMPS' | 'NEFT' | 'RTGS' | 'UPI'>('IMPS');
  const [bulkPrefix, setBulkPrefix] = useState('BATCH-NEFT');
  const [payStatusModal, setPayStatusModal] = useState<PaymentRow | null>(null);
  const [payStatusForm, setPayStatusForm] = useState({
    status: 'COMPLETED' as 'COMPLETED' | 'FAILED',
    utrNumber: '',
    failureReason: '',
  });

  const loadCheckpoints = useCallback(async () => {
    setLoading(true);
    try {
      const [cpRes, curRes] = await Promise.all([
        apiRequest<CheckpointRow[]>(`/api/v1/admin/ops/checkpoints?includeInactive=${showInactiveCp ? 'true' : 'false'}`),
        apiRequest<CourierAdminRow[]>('/api/v1/admin/ops/couriers?includeInactive=true'),
      ]);
      setCheckpoints(cpRes.data);
      setCouriers(curRes.data);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load checkpoints', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [showInactiveCp, toast]);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(shipPage), limit: '20' });
      if (shipStatus) qs.set('status', shipStatus);
      if (shipSearch.trim()) qs.set('search', shipSearch.trim());
      if (shipCheckpointFilter) qs.set('checkpointPublicId', shipCheckpointFilter);
      const [shipRes, cpRes, curRes] = await Promise.all([
        apiRequest<ShipmentRow[]>(`/api/v1/admin/ops/shipments?${qs.toString()}`),
        apiRequest<CheckpointRow[]>('/api/v1/admin/ops/checkpoints?includeInactive=false'),
        apiRequest<CourierAdminRow[]>('/api/v1/admin/ops/couriers?includeInactive=false'),
      ]);
      setShipments(shipRes.data);
      setCheckpoints(cpRes.data);
      setCouriers(curRes.data);
      const meta = shipRes.meta as { total?: number; totalPages?: number } | undefined;
      setShipTotal(meta?.total ?? shipRes.data.length);
      setShipTotalPages(meta?.totalPages ?? 1);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load shipments', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [shipPage, shipStatus, shipSearch, shipCheckpointFilter, toast]);

  const loadReceivingReports = useCallback(async () => {
    try {
      const res = await apiRequest<ReceivingReportRow[]>(`/api/v1/admin/ops/receiving/reports?page=${recRepPage}&limit=20`);
      setReceivingReports(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setRecRepTotal(meta?.total ?? res.data.length);
      setRecRepTotalPages(meta?.totalPages ?? 1);
    } catch {
      // ignore
    }
  }, [recRepPage]);

  const loadPurchases = useCallback(async () => {
    setLoading(true);
    try {
      const filterParam = purTab === 'READY' ? 'ALL' : purTab;
      const qs = new URLSearchParams({ page: String(purPage), limit: '20', filter: filterParam });
      const res = await apiRequest<PurchaseRow[]>(`/api/v1/admin/ops/purchases?${qs.toString()}`);
      setPurchases(res.data);
      const meta = res.meta as {
        total?: number;
        totalPages?: number;
        readyForApproval?: ReadyPurchaseRow[];
      };
      setPurTotal(meta?.total ?? res.data.length);
      setPurTotalPages(meta?.totalPages ?? 1);
      setReadyPurchases(meta?.readyForApproval ?? []);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load purchases', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [purPage, purTab, toast]);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const statusParam = payTab === 'QUEUE' ? 'ALL' : payTab;
      const qs = new URLSearchParams({ page: String(payPage), limit: '20', status: statusParam });
      const res = await apiRequest<PaymentRow[]>(`/api/v1/admin/ops/payments?${qs.toString()}`);
      setPayments(res.data);
      const meta = res.meta as {
        total?: number;
        totalPages?: number;
        paymentQueue?: PaymentQueueRow[];
      };
      setPayTotal(meta?.total ?? res.data.length);
      setPayTotalPages(meta?.totalPages ?? 1);
      setPaymentQueue(meta?.paymentQueue ?? []);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load payments', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [payPage, payTab, toast]);

  useEffect(() => {
    if (section === 'checkpoints') loadCheckpoints();
    if (section === 'shipments') {
      loadShipments();
      loadReceivingReports();
    }
    if (section === 'purchases') loadPurchases();
    if (section === 'payments') loadPayments();
  }, [section, loadCheckpoints, loadShipments, loadReceivingReports, loadPurchases, loadPayments]);

  // Actions
  const openCreateCheckpoint = () => {
    setEditingCp(null);
    setCpForm({
      code: '',
      name: '',
      branchCompany: '',
      contactPerson: '',
      phone: '',
      email: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      country: 'India',
      pincode: '',
      latitude: '',
      longitude: '',
      operatingHours: '10:00-19:00',
      operatingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
      capacityPerDay: '100',
      supportedDevices: ['SMARTPHONE', 'TABLET', 'BULK_PARCEL'],
      handlingChargeInr: '0',
      instructions: '',
      status: 'ACTIVE',
      serviceablePincodesRaw: '',
      courierPartnerPublicIds: [],
    });
    setCpModalOpen(true);
  };

  const openEditCheckpoint = (cp: CheckpointRow) => {
    setEditingCp(cp);
    setCpForm({
      code: cp.code,
      name: cp.name,
      branchCompany: cp.branchCompany || '',
      contactPerson: cp.contactPerson || '',
      phone: cp.phone,
      email: cp.email || '',
      addressLine1: cp.addressLine1,
      addressLine2: cp.addressLine2 || '',
      city: cp.city,
      state: cp.state,
      country: cp.country || 'India',
      pincode: cp.pincode,
      latitude: cp.latitude !== null ? String(cp.latitude) : '',
      longitude: cp.longitude !== null ? String(cp.longitude) : '',
      operatingHours: cp.operatingHours || '10:00-19:00',
      operatingDays: cp.operatingDays?.length ? cp.operatingDays : ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
      capacityPerDay: String(cp.capacityPerDay || 100),
      supportedDevices: cp.supportedDevices?.length ? cp.supportedDevices : ['SMARTPHONE'],
      handlingChargeInr: String(Math.round((cp.handlingChargePaise || 0) / 100)),
      instructions: cp.instructions || '',
      status: cp.status || (cp.isActive ? 'ACTIVE' : 'INACTIVE'),
      serviceablePincodesRaw: cp.serviceablePincodes.map((p) => p.pincode).join(', '),
      courierPartnerPublicIds: cp.courierPartners.map((c) => c.publicId),
    });
    setCpModalOpen(true);
  };

  const handleSaveCheckpoint = async () => {
    setSaving(true);
    try {
      const latNum = cpForm.latitude.trim() !== '' ? Number(cpForm.latitude) : undefined;
      const lngNum = cpForm.longitude.trim() !== '' ? Number(cpForm.longitude) : undefined;
      const pins = cpForm.serviceablePincodesRaw
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{6}$/.test(s));

      const basePayload = {
        name: cpForm.name.trim(),
        branchCompany: cpForm.branchCompany.trim() || undefined,
        contactPerson: cpForm.contactPerson.trim() || undefined,
        email: cpForm.email.trim() || undefined,
        addressLine1: cpForm.addressLine1.trim(),
        addressLine2: cpForm.addressLine2.trim() || undefined,
        city: cpForm.city.trim(),
        state: cpForm.state.trim(),
        country: cpForm.country.trim() || 'India',
        pincode: cpForm.pincode.trim(),
        phone: cpForm.phone.trim(),
        latitude: Number.isFinite(latNum) ? latNum : undefined,
        longitude: Number.isFinite(lngNum) ? lngNum : undefined,
        operatingHours: cpForm.operatingHours.trim() || '10:00-19:00',
        operatingDays: cpForm.operatingDays,
        capacityPerDay: Number(cpForm.capacityPerDay || 100),
        supportedDevices: cpForm.supportedDevices,
        handlingChargePaise: Math.max(0, Math.round(Number(cpForm.handlingChargeInr || 0) * 100)),
        instructions: cpForm.instructions.trim() || undefined,
        status: cpForm.status,
        courierPartnerPublicIds: cpForm.courierPartnerPublicIds,
      };

      if (editingCp) {
        await apiRequest(`/api/v1/admin/ops/checkpoints/${editingCp.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify(basePayload),
        });
        toast({ type: 'success', title: `Checkpoint ${editingCp.code} updated` });
      } else {
        await apiRequest('/api/v1/admin/ops/checkpoints', {
          method: 'POST',
          body: JSON.stringify({
            ...basePayload,
            code: cpForm.code.trim().toUpperCase(),
            serviceablePincodes: pins.length > 0 ? pins : undefined,
          }),
        });
        toast({ type: 'success', title: 'Checkpoint hub created' });
      }
      setCpModalOpen(false);
      loadCheckpoints();
    } catch (err) {
      toast({ type: 'error', title: 'Failed to save checkpoint', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCheckpointStatus = async (cp: CheckpointRow, nextStatus: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE') => {
    try {
      await apiRequest(`/api/v1/admin/ops/checkpoints/${cp.publicId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, reason: `Status changed via Admin Console to ${nextStatus}` }),
      });
      toast({ type: 'success', title: `${cp.code} marked ${nextStatus}` });
      loadCheckpoints();
    } catch (err) {
      toast({ type: 'error', title: 'Status update failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleBulkAddServiceability = async () => {
    if (!svcModal) return;
    const pincodes = svcBulkForm.pincodesRaw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{6}$/.test(s));
    if (pincodes.length === 0) {
      toast({ type: 'warning', title: 'Enter at least one valid 6-digit PIN code' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ addedCount: number }>(`/api/v1/admin/ops/checkpoints/${svcModal.publicId}/serviceability/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          pincodes,
          city: svcBulkForm.city.trim(),
          state: svcBulkForm.state.trim(),
          pickupSupported: svcBulkForm.pickupSupported,
          dropSupported: svcBulkForm.dropSupported,
          slaDays: Number(svcBulkForm.slaDays || 2),
        }),
      });
      toast({ type: 'success', title: `Mapped ${res.data.addedCount} PIN code(s) to ${svcModal.code}` });
      setSvcBulkForm((f) => ({ ...f, pincodesRaw: '' }));
      await loadCheckpoints();
      setSvcModal((prev) => {
        if (!prev) return null;
        const added = pincodes.map((pin, i) => ({
          id: Date.now() + i,
          pincode: pin,
          city: svcBulkForm.city.trim(),
          state: svcBulkForm.state.trim(),
          pickupSupported: svcBulkForm.pickupSupported ? 1 : 0,
          dropSupported: svcBulkForm.dropSupported ? 1 : 0,
          slaDays: Number(svcBulkForm.slaDays || 2),
          isActive: 1,
        }));
        const existingMap = new Map(prev.serviceablePincodes.map((p) => [p.pincode, p]));
        for (const a of added) existingMap.set(a.pincode, a);
        return { ...prev, serviceablePincodes: Array.from(existingMap.values()) };
      });
    } catch (err) {
      toast({ type: 'error', title: 'Failed to map PIN codes', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveCheckpointPin = async (cpPublicId: string, pincode: string) => {
    try {
      await apiRequest(`/api/v1/admin/ops/checkpoints/${cpPublicId}/serviceability/${pincode}`, { method: 'DELETE' });
      toast({ type: 'success', title: `Removed PIN ${pincode}` });
      setSvcModal((prev) =>
        prev ? { ...prev, serviceablePincodes: prev.serviceablePincodes.filter((p) => p.pincode !== pincode) } : null
      );
      loadCheckpoints();
    } catch (err) {
      toast({ type: 'error', title: 'Removal failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleRunAssignmentSim = async () => {
    setSimLoading(true);
    try {
      const qs = new URLSearchParams({
        pincode: simForm.pincode.trim(),
        fulfillmentMode: simForm.fulfillmentMode,
        deviceCount: simForm.deviceCount || '1',
        deviceType: simForm.deviceType || 'SMARTPHONE',
      });
      const res = await apiRequest<AssignmentResult>(`/api/v1/checkpoints/assign?${qs.toString()}`);
      setSimResult(res.data);
    } catch (err) {
      toast({ type: 'error', title: 'Assignment check failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSimLoading(false);
    }
  };

  const openCourierModal = (courier?: CourierAdminRow) => {
    if (courier) {
      setEditingCourier(courier);
      setCourierForm({
        name: courier.name,
        code: courier.code,
        apiProvider: courier.apiProvider || 'WEBHOOK_CONFIGURABLE',
        apiBaseUrl: courier.apiBaseUrl || '',
        apiKeyEnvVar: courier.apiKeyEnvVar || '',
        trackingUrlTemplate: courier.trackingUrlTemplate || '',
        contactPerson: courier.contactPerson || '',
        contactPhone: courier.contactPhone || '',
        contactEmail: courier.contactEmail || '',
        supportUrl: courier.supportUrl || '',
        supportsPickup: courier.supportsPickup,
        supportsSelfShip: courier.supportsSelfShip,
        supportsApiBooking: courier.supportsApiBooking,
        statusMappingJson: JSON.stringify(courier.statusMapping || {}, null, 2),
        notes: courier.notes || '',
        isActive: courier.isActive,
        serviceablePincodesRaw: '',
      });
    } else {
      setEditingCourier(null);
      setCourierForm({
        name: '',
        code: '',
        apiProvider: 'WEBHOOK_CONFIGURABLE',
        apiBaseUrl: '',
        apiKeyEnvVar: '',
        trackingUrlTemplate: 'https://track.example.com/{awb}',
        contactPerson: '',
        contactPhone: '',
        contactEmail: '',
        supportUrl: '',
        supportsPickup: true,
        supportsSelfShip: true,
        supportsApiBooking: false,
        statusMappingJson: '{\n  "PU": "PICKED_UP",\n  "IT": "IN_TRANSIT",\n  "OFD": "OUT_FOR_DELIVERY",\n  "DL": "DELIVERED",\n  "EX": "EXCEPTION",\n  "RTO": "RETURNED"\n}',
        notes: '',
        isActive: true,
        serviceablePincodesRaw: '560001, 560034, 400001, 110001',
      });
    }
    setCourierModalOpen(true);
  };

  const handleSaveCourier = async () => {
    let statusMapping: Record<string, string> = {};
    try {
      statusMapping = JSON.parse(courierForm.statusMappingJson || '{}');
    } catch {
      toast({ type: 'error', title: 'Invalid Status Mapping JSON' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: courierForm.name.trim(),
        apiProvider: courierForm.apiProvider.trim(),
        apiBaseUrl: courierForm.apiBaseUrl.trim() || undefined,
        apiKeyEnvVar: courierForm.apiKeyEnvVar.trim() || undefined,
        trackingUrlTemplate: courierForm.trackingUrlTemplate.trim() || undefined,
        contactPerson: courierForm.contactPerson.trim() || undefined,
        contactPhone: courierForm.contactPhone.trim() || undefined,
        contactEmail: courierForm.contactEmail.trim() || undefined,
        supportUrl: courierForm.supportUrl.trim() || undefined,
        supportsPickup: courierForm.supportsPickup,
        supportsSelfShip: courierForm.supportsSelfShip,
        supportsApiBooking: courierForm.supportsApiBooking,
        statusMapping,
        notes: courierForm.notes.trim() || undefined,
        isActive: courierForm.isActive,
      };
      if (editingCourier) {
        await apiRequest(`/api/v1/admin/ops/couriers/${editingCourier.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast({ type: 'success', title: `Courier ${editingCourier.name} updated` });
      } else {
        const pins = courierForm.serviceablePincodesRaw
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter((s) => /^\d{6}$/.test(s));
        await apiRequest('/api/v1/admin/ops/couriers', {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            code: courierForm.code.trim().toUpperCase(),
            serviceablePincodes: pins.length ? pins : undefined,
          }),
        });
        toast({ type: 'success', title: 'Courier partner created' });
      }
      setCourierModalOpen(false);
      loadCheckpoints();
    } catch (err) {
      toast({ type: 'error', title: 'Failed to save courier partner', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleAddCourierPins = async () => {
    if (!courierSvcModal) return;
    const pincodes = courierSvcForm.pincodesRaw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{6}$/.test(s));
    if (!pincodes.length) {
      toast({ type: 'warning', title: 'Enter valid 6-digit PIN codes' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/couriers/${courierSvcModal.publicId}/serviceability`, {
        method: 'POST',
        body: JSON.stringify({
          pincodes,
          city: courierSvcForm.city.trim() || 'Pan-India',
          state: courierSvcForm.state.trim() || 'India',
          pickupSupported: courierSvcForm.pickupSupported,
          deliverySupported: courierSvcForm.deliverySupported,
          estimatedDays: Number(courierSvcForm.estimatedDays || 3),
        }),
      });
      toast({ type: 'success', title: `Added ${pincodes.length} PIN(s) to ${courierSvcModal.code}` });
      setCourierSvcModal(null);
      loadCheckpoints();
    } catch (err) {
      toast({ type: 'error', title: 'Failed to add courier PINs', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const openTimelineDrawer = async (shipmentPublicId: string) => {
    try {
      const res = await apiRequest<ShipmentTimelineDetail>(`/api/v1/shipments/${shipmentPublicId}/timeline`);
      setTimelineDrawer(res.data);
      setStatusUpdateForm({
        status: res.data.status,
        location: res.data.destinationLabel || '',
        awbNumber: res.data.awbNumber || '',
        description: '',
      });
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load shipment timeline', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleUpdateShipmentStatus = async () => {
    if (!timelineDrawer) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/shipments/${timelineDrawer.publicId}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: statusUpdateForm.status,
          location: statusUpdateForm.location.trim() || undefined,
          awbNumber: statusUpdateForm.awbNumber.trim() || undefined,
          description: statusUpdateForm.description.trim() || undefined,
          confirmationSource: 'STAFF_VERIFIED',
        }),
      });
      toast({ type: 'success', title: `Shipment marked ${statusUpdateForm.status}` });
      openTimelineDrawer(timelineDrawer.publicId);
      loadShipments();
    } catch (err) {
      toast({ type: 'error', title: 'Status update failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncTracking = async (shipmentPublicId: string) => {
    setSaving(true);
    try {
      const res = await apiRequest<{ synced: boolean; message: string; eventsAdded: number }>(
        `/api/v1/shipments/${shipmentPublicId}/sync-tracking`,
        { method: 'POST' }
      );
      toast({
        type: res.data.synced ? 'success' : 'info',
        title: res.data.synced ? `Synced ${res.data.eventsAdded} event(s)` : 'Carrier Sync Info',
        description: res.data.message,
      });
      if (timelineDrawer?.publicId === shipmentPublicId) {
        openTimelineDrawer(shipmentPublicId);
      }
      loadShipments();
    } catch (err) {
      toast({ type: 'error', title: 'Tracking sync failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleReceivingLookup = async () => {
    if (!receivingQuery.trim()) return;
    setLoading(true);
    try {
      const res = await apiRequest<ReceivingLookupRow[]>(
        `/api/v1/admin/ops/receiving/lookup?q=${encodeURIComponent(receivingQuery.trim())}`
      );
      setReceivingResults(res.data);
      if (res.data.length === 0) {
        toast({ type: 'info', title: 'No matching shipments found' });
      }
    } catch (err) {
      toast({ type: 'error', title: 'Lookup failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  };

  const startReceivingShipment = (row: ReceivingLookupRow) => {
    setLastGeneratedReport(null);
    setReceivingTarget(row);
    setReceivingForm({
      checkpointPublicId: row.checkpointPublicId || checkpoints[0]?.publicId || '',
      packageCondition: 'INTACT',
      packageSealIntact: true,
      expectedPackageCount: String(row.packageCount || 1),
      receivedPackageCount: String(row.packageCount || 1),
      receivedPhoneCount: String(row.items.length || row.deviceCount || 1),
      confirmHandover: true,
      handoverNotes: '',
      summaryNotes: '',
      photoFileIds: [],
      items: row.items.map((it) => ({
        itemPublicId: it.itemPublicId,
        label: `${it.brandName} ${it.modelName} (${it.ramGb}/${it.storageGb}GB)`,
        declaredImei1: it.imei1,
        packageSealIntact: true,
        physicalMatch: true,
        recordedImei1: it.recordedImei1 || it.imei1,
        receivedStatus: 'RECEIVED',
        notes: '',
      })),
    });
  };

  const handleSubmitReceivingReport = async () => {
    if (!receivingTarget || !receivingForm.checkpointPublicId) {
      toast({ type: 'warning', title: 'Select receiving checkpoint' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{
        reportNumber: string;
        receivingReportPublicId: string;
        shortageCount: number;
        mismatchCount: number;
        handoverConfirmed: boolean;
      }>(`/api/v1/shipments/${receivingTarget.publicId}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          checkpointPublicId: receivingForm.checkpointPublicId,
          packageCondition: receivingForm.packageCondition,
          packageSealIntact: receivingForm.packageSealIntact,
          expectedPackageCount: Number(receivingForm.expectedPackageCount || 1),
          receivedPackageCount: Number(receivingForm.receivedPackageCount || 1),
          receivedPhoneCount: Number(receivingForm.receivedPhoneCount || receivingForm.items.length),
          photoFileIds: receivingForm.photoFileIds.map((f) => f.publicId),
          confirmHandover: receivingForm.confirmHandover,
          handoverNotes: receivingForm.handoverNotes.trim() || undefined,
          summaryNotes: receivingForm.summaryNotes.trim() || undefined,
          items: receivingForm.items.map((it) => ({
            itemPublicId: it.itemPublicId,
            packageSealIntact: it.packageSealIntact,
            physicalMatch: it.physicalMatch,
            recordedImei1: it.recordedImei1.trim() || undefined,
            receivedStatus: it.receivedStatus,
            notes: it.notes.trim() || undefined,
          })),
        }),
      });
      setLastGeneratedReport(res.data);
      toast({
        type: 'success',
        title: `Receiving Report ${res.data.reportNumber} logged`,
        description: `Shortages: ${res.data.shortageCount} · Mismatches: ${res.data.mismatchCount}`,
      });
      setReceivingTarget(null);
      loadShipments();
      loadReceivingReports();
    } catch (err) {
      toast({ type: 'error', title: 'Receiving failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleApprovePurchase = async (orderPublicId: string) => {
    try {
      await apiRequest('/api/v1/purchases/approve', {
        method: 'POST',
        body: JSON.stringify({ orderPublicId }),
      });
      toast({ type: 'success', title: 'Purchase approved & ready for payout' });
      loadPurchases();
    } catch (err) {
      toast({ type: 'error', title: 'Approval failed', description: err instanceof Error ? err.message : 'Precondition error' });
    }
  };

  const handleSinglePayment = async () => {
    if (!singlePayModal) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/payments', {
        method: 'POST',
        body: JSON.stringify({
          purchasePublicId: singlePayModal.purchasePublicId,
          bankAccountPublicId: singlePayModal.primaryBankPublicId || undefined,
          paymentMode: singlePayForm.paymentMode,
          amountPaise: singlePayModal.remainingBalancePaise ?? singlePayModal.totalAmountPaise,
          utrNumber: singlePayForm.utrNumber.trim() || undefined,
          markCompleted: singlePayForm.markCompleted,
        }),
      });
      toast({ type: 'success', title: 'Payment recorded & purchase ledger updated' });
      setSinglePayModal(null);
      loadPayments();
    } catch (err) {
      toast({ type: 'error', title: 'Payment failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleBulkPayments = async () => {
    if (selectedQueueIds.size === 0) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ processedCount: number }>('/api/v1/admin/ops/payments/bulk', {
        method: 'POST',
        body: JSON.stringify({
          purchasePublicIds: Array.from(selectedQueueIds),
          paymentMode: bulkPayMode,
          batchReferencePrefix: bulkPrefix.trim(),
        }),
      });
      toast({ type: 'success', title: `Processed ${res.data.processedCount} bulk payouts` });
      setSelectedQueueIds(new Set());
      setBulkPayModal(false);
      loadPayments();
    } catch (err) {
      toast({ type: 'error', title: 'Bulk payout failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePaymentStatus = async () => {
    if (!payStatusModal) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/payments/${payStatusModal.publicId}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: payStatusForm.status,
          utrNumber: payStatusForm.utrNumber.trim() || undefined,
          failureReason: payStatusForm.failureReason.trim() || undefined,
        }),
      });
      toast({ type: 'success', title: `Payment marked ${payStatusForm.status}` });
      setPayStatusModal(null);
      loadPayments();
    } catch (err) {
      toast({ type: 'error', title: 'Update failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  // RENDER SECTIONS
  if (section === 'checkpoints') {
    const canManageCp = hasPermission('checkpoints:manage');
    const filteredCheckpoints = checkpoints.filter((c) => {
      if (!cpSearch.trim()) return true;
      const q = cpSearch.trim().toLowerCase();
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q) ||
        c.pincode.includes(q)
      );
    });

    const cpCols: ColumnDef<CheckpointRow>[] = [
      {
        key: 'code',
        header: 'Checkpoint ID',
        render: (r) => (
          <div>
            <p className="font-mono text-xs font-semibold text-slate-900">{r.code}</p>
            {r.branchCompany && <p className="text-[11px] text-slate-500">{r.branchCompany}</p>}
          </div>
        ),
      },
      {
        key: 'name',
        header: 'Hub & Location',
        render: (r) => (
          <div>
            <p className="font-medium text-slate-900">{r.name}</p>
            <p className="text-[11px] text-slate-500">
              {r.city}, {r.state} - {r.pincode} ({r.country || 'India'})
            </p>
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Contact & Hours',
        render: (r) => (
          <div className="text-xs">
            <p className="font-mono">{r.phone}</p>
            <p className="text-[11px] text-slate-500">
              {r.contactPerson || 'Hub Desk'} · {r.operatingHours}
            </p>
          </div>
        ),
      },
      {
        key: 'cap',
        header: 'Daily Cap.',
        align: 'right',
        render: (r) => (
          <div className="font-mono text-xs text-right">
            <p className="font-semibold text-slate-900">
              {r.usedCapacityToday} / {r.capacityPerDay}
            </p>
            <p className="text-[11px] text-slate-500">{r.availableCapacityToday} free</p>
          </div>
        ),
      },
      {
        key: 'pins',
        header: 'PINs & Couriers',
        render: (r) => (
          <div className="text-xs">
            <p>{r.serviceablePincodes.length} PINs</p>
            <p className="text-[11px] text-slate-500">
              {r.courierPartners.length ? r.courierPartners.map((c) => c.code).join(', ') : 'No linked courier'}
            </p>
          </div>
        ),
      },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) =>
          canManageCp ? (
            <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
              <Button variant="secondary" size="sm" onClick={() => openEditCheckpoint(r)}>
                Edit
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSvcModal(r);
                  setSvcBulkForm({
                    pincodesRaw: '',
                    city: r.city,
                    state: r.state,
                    pickupSupported: true,
                    dropSupported: true,
                    slaDays: '2',
                  });
                }}
              >
                PINs
              </Button>
              <Button
                variant={r.status === 'ACTIVE' ? 'danger' : 'primary'}
                size="sm"
                onClick={() => handleToggleCheckpointStatus(r, r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
              >
                {r.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          ) : null,
      },
    ];

    const courierCols: ColumnDef<CourierAdminRow>[] = [
      {
        key: 'name',
        header: 'Courier Partner',
        render: (r) => (
          <div>
            <p className="font-semibold text-slate-900">{r.name}</p>
            <p className="font-mono text-[11px] text-slate-500">{r.code} · {r.apiProvider || 'MANUAL'}</p>
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Contact Details',
        render: (r) => (
          <div className="text-xs">
            <p>{r.contactPerson || 'Partner Desk'}</p>
            <p className="font-mono text-slate-500">{r.contactPhone || r.contactEmail || '—'}</p>
          </div>
        ),
      },
      {
        key: 'modes',
        header: 'Capabilities',
        render: (r) => (
          <div className="text-[11px] space-y-0.5">
            <p>Pickup: <strong>{r.supportsPickup ? 'Yes' : 'No'}</strong> · Self-Ship: <strong>{r.supportsSelfShip ? 'Yes' : 'No'}</strong></p>
            <p>API Booking: <strong>{r.supportsApiBooking ? 'Enabled' : 'Manual/Webhook'}</strong></p>
          </div>
        ),
      },
      {
        key: 'pins',
        header: 'Supported PINs',
        render: (r) => <span className="font-mono text-xs">{r.serviceablePincodes.length} PINs</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'INACTIVE'} />,
      },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) =>
          canManageCp ? (
            <div className="flex flex-wrap gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => openCourierModal(r)}>
                Edit / Mapping
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCourierSvcModal(r);
                  setCourierSvcForm({
                    pincodesRaw: '',
                    city: 'Bengaluru',
                    state: 'Karnataka',
                    pickupSupported: true,
                    deliverySupported: true,
                    estimatedDays: '3',
                  });
                }}
              >
                Add PINs
              </Button>
            </div>
          ) : null,
      },
    ];

    const ALL_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
    const ALL_DEVICE_TYPES = ['SMARTPHONE', 'TABLET', 'SMARTWATCH', 'BULK_PARCEL'];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Checkpoints, Assignment Engine & Couriers</h1>
            <p className="text-xs text-slate-500">Manage physical QC hubs across India, PIN-code assignment rules, interactive maps, and carrier APIs</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageCp && cpTab === 'DIRECTORY' && (
              <Button size="sm" onClick={openCreateCheckpoint}>
                <Plus className="h-3.5 w-3.5" />
                Add Checkpoint
              </Button>
            )}
            {canManageCp && cpTab === 'COURIERS' && (
              <Button size="sm" onClick={() => openCourierModal()}>
                <Plus className="h-3.5 w-3.5" />
                Add Courier Partner
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={loadCheckpoints} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        <Tabs
          active={cpTab}
          onChange={(t) => setCpTab(t as typeof cpTab)}
          tabs={[
            { id: 'DIRECTORY', label: 'Checkpoints & Live Hub Map', count: checkpoints.length },
            { id: 'ASSIGNMENT', label: 'PIN Assignment Simulator' },
            { id: 'COURIERS', label: 'Courier Partners', count: couriers.length },
          ]}
        />

        {cpTab === 'DIRECTORY' && (
          <>
            <Card title="India Checkpoint Network Map" subtitle="Click any checkpoint marker to inspect location, hours, and today's receiving load">
              <LogisticsMap
                checkpoints={filteredCheckpoints}
                selectedCheckpointPublicId={selectedMapCpId}
                onSelectCheckpoint={(id) => setSelectedMapCpId(id)}
              />
            </Card>

            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SearchInput
                  value={cpSearch}
                  onChange={setCpSearch}
                  placeholder="Search checkpoint code, hub name, city, state, or PIN..."
                  className="w-full max-w-md"
                />
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInactiveCp}
                    onChange={(e) => setShowInactiveCp(e.target.checked)}
                  />
                  Include Inactive / Maintenance Hubs
                </label>
              </div>
            </Card>

            <Card className="overflow-hidden p-0!">
              <DataTable
                columns={cpCols}
                data={filteredCheckpoints}
                loading={loading}
                rowKey={(r) => r.publicId}
                onRowClick={(r) => setSelectedMapCpId(r.publicId)}
              />
            </Card>
          </>
        )}

        {cpTab === 'ASSIGNMENT' && (
          <div className="space-y-4">
            <Card title="Checkpoint Assignment Engine Simulator" subtitle="Verify which active hubs match a seller PIN code by availability, capacity, geo distance, and road distance">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 items-end">
                <Input
                  label="Seller 6-Digit PIN *"
                  placeholder="560034"
                  value={simForm.pincode}
                  onChange={(e) => setSimForm((f) => ({ ...f, pincode: e.target.value }))}
                />
                <Select
                  label="Fulfillment Mode"
                  value={simForm.fulfillmentMode}
                  onChange={(e) => setSimForm((f) => ({ ...f, fulfillmentMode: e.target.value as typeof f.fulfillmentMode }))}
                  options={[
                    { value: 'CHECKPOINT_DROP', label: 'Checkpoint Drop-Off' },
                    { value: 'COURIER_PICKUP', label: 'Courier Pickup' },
                    { value: 'SELF_SHIP', label: 'Seller Self-Ship' },
                  ]}
                />
                <Input
                  label="Device Count"
                  type="number"
                  value={simForm.deviceCount}
                  onChange={(e) => setSimForm((f) => ({ ...f, deviceCount: e.target.value }))}
                />
                <Select
                  label="Device Type"
                  value={simForm.deviceType}
                  onChange={(e) => setSimForm((f) => ({ ...f, deviceType: e.target.value }))}
                  options={ALL_DEVICE_TYPES.map((d) => ({ value: d, label: d }))}
                />
                <Button onClick={handleRunAssignmentSim} loading={simLoading}>
                  <Compass className="h-3.5 w-3.5" />
                  Run Assignment
                </Button>
              </div>
            </Card>

            {simResult && (
              <>
                <Card title={`Ranked Hubs for PIN ${simResult.pincode}`} subtitle={`Eligible: ${simResult.totalEligible} · Matched Active Serviceable: ${simResult.filteringSummary.activeServiceableMatched} · Excluded Capacity: ${simResult.filteringSummary.excludedForCapacity}`}>
                  <LogisticsMap
                    checkpoints={simResult.checkpoints}
                    pincodeCentroid={simResult.pincodeLocation}
                  />
                </Card>

                <Card className="overflow-hidden p-0!">
                  <DataTable
                    columns={[
                      { key: 'rank', header: 'Rank', render: (r) => <span className="font-mono font-semibold">#{r.rank}{r.recommended ? ' (Recommended)' : ''}</span> },
                      { key: 'hub', header: 'Checkpoint Hub', render: (r) => <div><p className="font-semibold text-slate-900">{r.name}</p><p className="font-mono text-[11px] text-slate-500">{r.code} · {r.city}, {r.pincode}</p></div> },
                      { key: 'avail', header: 'Operating Availability', render: (r) => <div><StatusBadge status={r.isOperatingNow ? 'ACTIVE' : 'INACTIVE'} /><p className="mt-0.5 text-[11px] text-slate-500">{r.availabilityStatus}</p></div> },
                      { key: 'cap', header: 'Spare Capacity', align: 'right', render: (r) => <span className="font-mono text-xs">{r.availableCapacityToday} / {r.capacityPerDay}</span> },
                      {
                        key: 'dist',
                        header: 'Distance (Geo / Road)',
                        render: (r) => (
                          <div className="font-mono text-xs">
                            <p>Geo: {r.geoDistanceKm !== null ? `${r.geoDistanceKm} km` : 'Unavailable'}</p>
                            <p className="text-[11px] text-slate-500">
                              Road: {r.roadDistanceKm !== null ? `${r.roadDistanceKm} km (${r.roadDurationMinutes ?? '—'}m)` : 'Not configured'}
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: 'map',
                        header: 'Map',
                        render: (r) =>
                          r.mapUrl ? (
                            <a href={r.mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline">
                              Directions <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : '—',
                      },
                    ]}
                    data={simResult.checkpoints}
                    rowKey={(r) => r.publicId}
                    emptyTitle="No eligible active checkpoints for this PIN"
                    emptyDescription="Inactive hubs and full-capacity hubs are strictly excluded."
                  />
                </Card>
              </>
            )}
          </div>
        )}

        {cpTab === 'COURIERS' && (
          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={courierCols}
              data={couriers}
              loading={loading}
              rowKey={(r) => r.publicId}
              emptyTitle="No courier partners configured"
              emptyDescription="Add a courier partner with tracking templates, carrier API config, and status mappings."
            />
          </Card>
        )}

        {/* Create / Edit Checkpoint Modal (All 22 Fields) */}
        <Modal
          open={cpModalOpen}
          onClose={() => setCpModalOpen(false)}
          title={editingCp ? `Edit Checkpoint: ${editingCp.code}` : 'Create QC Checkpoint Hub'}
          maxWidth="max-w-3xl"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Checkpoint ID / Code *"
              placeholder="BLR-QC-02"
              disabled={Boolean(editingCp)}
              value={cpForm.code}
              onChange={(e) => setCpForm((f) => ({ ...f, code: e.target.value }))}
            />
            <Input label="Checkpoint Name *" value={cpForm.name} onChange={(e) => setCpForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Branch / Company" placeholder="ReCom Logistics South Pvt Ltd" value={cpForm.branchCompany} onChange={(e) => setCpForm((f) => ({ ...f, branchCompany: e.target.value }))} />
            <Input label="Contact Person" value={cpForm.contactPerson} onChange={(e) => setCpForm((f) => ({ ...f, contactPerson: e.target.value }))} />
            <Input label="Phone *" value={cpForm.phone} onChange={(e) => setCpForm((f) => ({ ...f, phone: e.target.value }))} />
            <Input label="Email" type="email" value={cpForm.email} onChange={(e) => setCpForm((f) => ({ ...f, email: e.target.value }))} />
            <Input label="Address Line 1 *" value={cpForm.addressLine1} onChange={(e) => setCpForm((f) => ({ ...f, addressLine1: e.target.value }))} />
            <Input label="Address Line 2" value={cpForm.addressLine2} onChange={(e) => setCpForm((f) => ({ ...f, addressLine2: e.target.value }))} />
            <Input label="City *" value={cpForm.city} onChange={(e) => setCpForm((f) => ({ ...f, city: e.target.value }))} />
            <Input label="State *" value={cpForm.state} onChange={(e) => setCpForm((f) => ({ ...f, state: e.target.value }))} />
            <Input label="Country" value={cpForm.country} onChange={(e) => setCpForm((f) => ({ ...f, country: e.target.value }))} />
            <Input label="6-Digit PIN Code *" value={cpForm.pincode} onChange={(e) => setCpForm((f) => ({ ...f, pincode: e.target.value }))} />
            <Input label="Latitude" placeholder="12.9716" value={cpForm.latitude} onChange={(e) => setCpForm((f) => ({ ...f, latitude: e.target.value }))} />
            <Input label="Longitude" placeholder="77.5946" value={cpForm.longitude} onChange={(e) => setCpForm((f) => ({ ...f, longitude: e.target.value }))} />
            <Input label="Operating Hours (IST)" placeholder="10:00-19:00" value={cpForm.operatingHours} onChange={(e) => setCpForm((f) => ({ ...f, operatingHours: e.target.value }))} />
            <Input label="Max Daily Capacity (Devices)" type="number" value={cpForm.capacityPerDay} onChange={(e) => setCpForm((f) => ({ ...f, capacityPerDay: e.target.value }))} />
            <Input label="Handling Charges (INR)" type="number" value={cpForm.handlingChargeInr} onChange={(e) => setCpForm((f) => ({ ...f, handlingChargeInr: e.target.value }))} />
            <Select
              label="Status"
              value={cpForm.status}
              onChange={(e) => setCpForm((f) => ({ ...f, status: e.target.value as typeof f.status }))}
              options={[
                { value: 'ACTIVE', label: 'ACTIVE' },
                { value: 'INACTIVE', label: 'INACTIVE' },
                { value: 'MAINTENANCE', label: 'MAINTENANCE' },
              ]}
            />
            <div className="sm:col-span-2 space-y-1.5">
              <p className="text-xs font-medium text-slate-700">Operating Days</p>
              <div className="flex flex-wrap gap-3 text-xs">
                {ALL_DAYS.map((day) => (
                  <label key={day} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cpForm.operatingDays.includes(day)}
                      onChange={() =>
                        setCpForm((f) => ({
                          ...f,
                          operatingDays: f.operatingDays.includes(day)
                            ? f.operatingDays.filter((d) => d !== day)
                            : [...f.operatingDays, day],
                        }))
                      }
                    />
                    {day}
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <p className="text-xs font-medium text-slate-700">Supported Device Categories</p>
              <div className="flex flex-wrap gap-3 text-xs">
                {ALL_DEVICE_TYPES.map((dt) => (
                  <label key={dt} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cpForm.supportedDevices.includes(dt)}
                      onChange={() =>
                        setCpForm((f) => ({
                          ...f,
                          supportedDevices: f.supportedDevices.includes(dt)
                            ? f.supportedDevices.filter((x) => x !== dt)
                            : [...f.supportedDevices, dt],
                        }))
                      }
                    />
                    {dt}
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <p className="text-xs font-medium text-slate-700">Linked Courier Partners</p>
              <div className="flex flex-wrap gap-3 text-xs">
                {couriers.map((cur) => (
                  <label key={cur.publicId} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cpForm.courierPartnerPublicIds.includes(cur.publicId)}
                      onChange={() =>
                        setCpForm((f) => ({
                          ...f,
                          courierPartnerPublicIds: f.courierPartnerPublicIds.includes(cur.publicId)
                            ? f.courierPartnerPublicIds.filter((id) => id !== cur.publicId)
                            : [...f.courierPartnerPublicIds, cur.publicId],
                        }))
                      }
                    />
                    {cur.name} ({cur.code})
                  </label>
                ))}
              </div>
            </div>
            {!editingCp && (
              <div className="sm:col-span-2">
                <Input
                  label="Initial Serviceable PIN Codes (comma-separated)"
                  placeholder="560001, 560034, 560038"
                  value={cpForm.serviceablePincodesRaw}
                  onChange={(e) => setCpForm((f) => ({ ...f, serviceablePincodesRaw: e.target.value }))}
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <Textarea
                label="Seller Submission & Drop-off Instructions"
                rows={2}
                value={cpForm.instructions}
                onChange={(e) => setCpForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCpModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveCheckpoint} loading={saving}>
              {editingCp ? 'Save Checkpoint Changes' : 'Create Checkpoint'}
            </Button>
          </div>
        </Modal>

        {/* Manage Checkpoint Serviceable PINs Modal */}
        <Modal open={Boolean(svcModal)} onClose={() => setSvcModal(null)} title={`Serviceable PINs · ${svcModal?.code}`} subtitle={svcModal?.name} maxWidth="max-w-2xl">
          {svcModal && (
            <div className="space-y-4 text-xs">
              <div className="rounded border border-slate-200 p-3 space-y-2">
                <p className="font-semibold text-slate-800">Active Mapped PIN Codes ({svcModal.serviceablePincodes.length})</p>
                {svcModal.serviceablePincodes.length === 0 ? (
                  <p className="text-slate-500">No serviceable PIN codes mapped yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                    {svcModal.serviceablePincodes.map((p) => (
                      <span key={p.pincode} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono">
                        {p.pincode} ({p.slaDays ?? 2}d)
                        <button
                          type="button"
                          onClick={() => handleRemoveCheckpointPin(svcModal.publicId, p.pincode)}
                          className="text-red-600 hover:text-red-800 cursor-pointer"
                          title="Remove PIN"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-3">
                <Textarea
                  label="Add Bulk 6-Digit PIN Codes (comma, space, or newline separated)"
                  rows={2}
                  placeholder="560001, 560034, 560095"
                  value={svcBulkForm.pincodesRaw}
                  onChange={(e) => setSvcBulkForm((f) => ({ ...f, pincodesRaw: e.target.value }))}
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input label="City" value={svcBulkForm.city} onChange={(e) => setSvcBulkForm((f) => ({ ...f, city: e.target.value }))} />
                  <Input label="State" value={svcBulkForm.state} onChange={(e) => setSvcBulkForm((f) => ({ ...f, state: e.target.value }))} />
                  <Input label="SLA Days" type="number" value={svcBulkForm.slaDays} onChange={(e) => setSvcBulkForm((f) => ({ ...f, slaDays: e.target.value }))} />
                </div>
                <div className="flex gap-4">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={svcBulkForm.pickupSupported} onChange={(e) => setSvcBulkForm((f) => ({ ...f, pickupSupported: e.target.checked }))} />
                    Courier Pickup Supported
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={svcBulkForm.dropSupported} onChange={(e) => setSvcBulkForm((f) => ({ ...f, dropSupported: e.target.checked }))} />
                    Drop-off Supported
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setSvcModal(null)}>Close</Button>
                  <Button onClick={handleBulkAddServiceability} loading={saving}>Map PIN Codes</Button>
                </div>
              </div>
            </div>
          )}
        </Modal>

        {/* Create / Edit Courier Partner Modal */}
        <Modal
          open={courierModalOpen}
          onClose={() => setCourierModalOpen(false)}
          title={editingCourier ? `Configure Courier: ${editingCourier.code}` : 'Add Courier Partner'}
          maxWidth="max-w-2xl"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Partner Name *" value={courierForm.name} onChange={(e) => setCourierForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Code *" disabled={Boolean(editingCourier)} placeholder="DELHIVERY" value={courierForm.code} onChange={(e) => setCourierForm((f) => ({ ...f, code: e.target.value }))} />
            <Input label="API Provider" value={courierForm.apiProvider} onChange={(e) => setCourierForm((f) => ({ ...f, apiProvider: e.target.value }))} />
            <Input label="API Key Env Var Name" placeholder="DELHIVERY_API_TOKEN" value={courierForm.apiKeyEnvVar} onChange={(e) => setCourierForm((f) => ({ ...f, apiKeyEnvVar: e.target.value }))} />
            <div className="sm:col-span-2">
              <Input label="Carrier API Base URL (HTTPS)" placeholder="https://track.carrier.example/api" value={courierForm.apiBaseUrl} onChange={(e) => setCourierForm((f) => ({ ...f, apiBaseUrl: e.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <Input label="Tracking URL Template ({awb})" placeholder="https://www.delhivery.com/track/package/{awb}" value={courierForm.trackingUrlTemplate} onChange={(e) => setCourierForm((f) => ({ ...f, trackingUrlTemplate: e.target.value }))} />
            </div>
            <Input label="Contact Person" value={courierForm.contactPerson} onChange={(e) => setCourierForm((f) => ({ ...f, contactPerson: e.target.value }))} />
            <Input label="Contact Phone" value={courierForm.contactPhone} onChange={(e) => setCourierForm((f) => ({ ...f, contactPhone: e.target.value }))} />
            <Input label="Contact Email" value={courierForm.contactEmail} onChange={(e) => setCourierForm((f) => ({ ...f, contactEmail: e.target.value }))} />
            <Input label="Support URL" value={courierForm.supportUrl} onChange={(e) => setCourierForm((f) => ({ ...f, supportUrl: e.target.value }))} />
            <div className="sm:col-span-2 flex flex-wrap gap-4 text-xs py-1">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={courierForm.supportsPickup} onChange={(e) => setCourierForm((f) => ({ ...f, supportsPickup: e.target.checked }))} />
                Pickup Supported
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={courierForm.supportsSelfShip} onChange={(e) => setCourierForm((f) => ({ ...f, supportsSelfShip: e.target.checked }))} />
                Seller Self-Ship Supported
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={courierForm.supportsApiBooking} onChange={(e) => setCourierForm((f) => ({ ...f, supportsApiBooking: e.target.checked }))} />
                API Pickup Booking
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={courierForm.isActive} onChange={(e) => setCourierForm((f) => ({ ...f, isActive: e.target.checked }))} />
                Active
              </label>
            </div>
            {!editingCourier && (
              <div className="sm:col-span-2">
                <Input label="Initial Serviceable PINs (comma-separated)" value={courierForm.serviceablePincodesRaw} onChange={(e) => setCourierForm((f) => ({ ...f, serviceablePincodesRaw: e.target.value }))} />
              </div>
            )}
            <div className="sm:col-span-2">
              <Textarea label="External -> Canonical Status Mapping (JSON)" rows={4} className="font-mono text-xs" value={courierForm.statusMappingJson} onChange={(e) => setCourierForm((f) => ({ ...f, statusMappingJson: e.target.value }))} />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCourierModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveCourier} loading={saving}>Save Courier Partner</Button>
          </div>
        </Modal>

        {/* Courier Serviceability PINs Modal */}
        <Modal open={Boolean(courierSvcModal)} onClose={() => setCourierSvcModal(null)} title={`Courier PIN Coverage · ${courierSvcModal?.name}`}>
          <div className="space-y-3">
            <Textarea label="PIN Codes (comma or newline separated)" rows={3} placeholder="560001, 400001, 110001" value={courierSvcForm.pincodesRaw} onChange={(e) => setCourierSvcForm((f) => ({ ...f, pincodesRaw: e.target.value }))} />
            <div className="grid grid-cols-3 gap-2">
              <Input label="City" value={courierSvcForm.city} onChange={(e) => setCourierSvcForm((f) => ({ ...f, city: e.target.value }))} />
              <Input label="State" value={courierSvcForm.state} onChange={(e) => setCourierSvcForm((f) => ({ ...f, state: e.target.value }))} />
              <Input label="Est. Days" type="number" value={courierSvcForm.estimatedDays} onChange={(e) => setCourierSvcForm((f) => ({ ...f, estimatedDays: e.target.value }))} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCourierSvcModal(null)}>Cancel</Button>
              <Button onClick={handleAddCourierPins} loading={saving}>Add Serviceable PINs</Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  if (section === 'shipments') {
    const canManageShip = hasPermission('shipments:manage');
    const ALL_SHIP_STATUSES = [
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
    ];

    const shipCols: ColumnDef<ShipmentRow>[] = [
      { key: 'num', header: 'Shipment ID', render: (r) => <span className="font-mono text-xs font-semibold">{r.shipmentNumber}</span> },
      {
        key: 'order',
        header: 'Order & Seller',
        render: (r) => (
          <div className="text-xs">
            <button type="button" onClick={(e) => { e.stopPropagation(); onOpenOrder(r.orderPublicId); }} className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer">
              {r.orderNumber}
            </button>
            <p className="text-slate-600">{r.sellerName}</p>
          </div>
        ),
      },
      {
        key: 'route',
        header: 'Origin -> Destination',
        render: (r) => (
          <div className="text-xs">
            <p className="text-slate-700">{r.originLabel || 'Seller Origin'}</p>
            <p className="text-[11px] text-slate-500">→ {r.destinationLabel || r.checkpointName || 'Checkpoint'}</p>
          </div>
        ),
      },
      {
        key: 'courier',
        header: 'Courier & Tracking #',
        render: (r) => (
          <div className="text-xs">
            <p className="font-medium text-slate-800">{r.courierName || r.shipmentMode}</p>
            <p className="font-mono text-[11px] text-slate-500">{r.awbNumber || 'Self / Drop-off'}</p>
          </div>
        ),
      },
      {
        key: 'counts',
        header: 'Pkg / Dev',
        align: 'right',
        render: (r) => <span className="font-mono text-xs">{r.packageCount || 1}p / {r.deviceCount || 1}d</span>,
      },
      {
        key: 'dates',
        header: 'Dispatch / ETA / Deliv',
        render: (r) => (
          <div className="text-[11px] text-slate-600">
            <p>Disp: {formatDateTime(r.dispatchedAt)}</p>
            <p>ETA: {formatDateTime(r.expectedDeliveryAt)}</p>
            {r.actualDeliveryAt && <p className="text-emerald-700">Deliv: {formatDateTime(r.actualDeliveryAt)}</p>}
          </div>
        ),
      },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) => (
          <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
            <Button variant="secondary" size="sm" onClick={() => openTimelineDrawer(r.publicId)}>
              <Truck className="h-3.5 w-3.5" />
              Timeline
            </Button>
            {canManageShip && r.status !== 'RECEIVED_AT_CHECKPOINT' && r.status !== 'RECEIVED_AT_WAREHOUSE' && (
              <Button
                size="sm"
                onClick={async () => {
                  const res = await apiRequest<ReceivingLookupRow[]>(`/api/v1/admin/ops/receiving/lookup?q=${encodeURIComponent(r.shipmentNumber)}`);
                  if (res.data[0]) {
                    setShipTab('RECEIVING_DESK');
                    startReceivingShipment(res.data[0]);
                  }
                }}
              >
                <PackageCheck className="h-3.5 w-3.5" />
                Receive
              </Button>
            )}
          </div>
        ),
      },
    ];

    const recReportCols: ColumnDef<ReceivingReportRow>[] = [
      { key: 'repNum', header: 'Report #', render: (r) => <span className="font-mono text-xs font-semibold">{r.reportNumber}</span> },
      { key: 'shp', header: 'Shipment / Order', render: (r) => <div className="font-mono text-xs"><p>{r.shipmentNumber}</p><p className="text-slate-500">{r.orderNumber} · {r.sellerName}</p></div> },
      { key: 'cp', header: 'Checkpoint', render: (r) => <span className="text-xs">{r.checkpointName} ({r.checkpointCode})</span> },
      { key: 'cond', header: 'Condition', render: (r) => <StatusBadge status={r.packageCondition} /> },
      { key: 'cnt', header: 'Rec / Exp Phones', align: 'right', render: (r) => <span className="font-mono text-xs">{r.receivedDeviceCount} / {r.expectedDeviceCount}</span> },
      { key: 'flags', header: 'Shortage / Mismatch', render: (r) => <span className="font-mono text-xs">{r.shortageCount} short · {r.mismatchCount} mis</span> },
      { key: 'handover', header: 'Handover', render: (r) => <StatusBadge status={r.handoverConfirmed ? 'CONFIRMED' : 'OPEN'} /> },
      {
        key: 'pdf',
        header: 'PDF Report',
        render: (r) => (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadAuthorizedFile(`/api/v1/admin/ops/receiving/reports/${r.publicId}/pdf`, `${r.reportNumber}.pdf`)}
          >
            <Download className="h-3.5 w-3.5" />
            PDF
          </Button>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Shipments, Tracking Timeline & Checkpoint Receiving</h1>
            <p className="text-xs text-slate-500">Multi-shipment tracking across all 11 lifecycle stages and checkpoint receiving handover desk</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => { loadShipments(); loadReceivingReports(); }} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <Tabs
          active={shipTab}
          onChange={(t) => setShipTab(t as typeof shipTab)}
          tabs={[
            { id: 'LIST', label: 'All Shipments & Timeline', count: shipTotal },
            { id: 'RECEIVING_DESK', label: 'Checkpoint Receiving Desk (Staff)' },
            { id: 'REPORTS', label: 'Receiving Reports History', count: recRepTotal },
          ]}
        />

        {shipTab === 'LIST' && (
          <>
            <Card>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SearchInput
                  value={shipSearch}
                  onChange={(v) => { setShipPage(1); setShipSearch(v); }}
                  placeholder="Search shipment #, order #, AWB, or seller..."
                />
                <Select
                  value={shipStatus}
                  onChange={(e) => { setShipPage(1); setShipStatus(e.target.value); }}
                  options={[{ value: '', label: 'All 11 Shipment Statuses' }, ...ALL_SHIP_STATUSES.map((s) => ({ value: s, label: s.replaceAll('_', ' ') }))]}
                />
                <Select
                  value={shipCheckpointFilter}
                  onChange={(e) => { setShipPage(1); setShipCheckpointFilter(e.target.value); }}
                  options={[{ value: '', label: 'All Checkpoints' }, ...checkpoints.map((c) => ({ value: c.publicId, label: `${c.name} (${c.code})` }))]}
                />
              </div>
            </Card>

            <Card className="overflow-hidden p-0!">
              <DataTable columns={shipCols} data={shipments} loading={loading} rowKey={(r) => r.publicId} onRowClick={(r) => openTimelineDrawer(r.publicId)} />
              <Pagination page={shipPage} totalPages={shipTotalPages} total={shipTotal} limit={20} onPageChange={setShipPage} />
            </Card>
          </>
        )}

        {shipTab === 'RECEIVING_DESK' && (
          <div className="space-y-4">
            <Card title="Search or Scan Shipment / Order / AWB / IMEI" subtitle="Look up inbound packages arriving at your checkpoint to log physical count, photos, IMEI match, shortages, and handover confirmation">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[240px]">
                  <Input
                    label="Scan or Enter Order #, Shipment #, AWB, or IMEI *"
                    placeholder="e.g. ORD-2026-..., SHP-2026-..., AWB..., or 15-digit IMEI"
                    value={receivingQuery}
                    onChange={(e) => setReceivingQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleReceivingLookup(); }}
                  />
                </div>
                <Button onClick={handleReceivingLookup} loading={loading}>
                  <Search className="h-3.5 w-3.5" />
                  Lookup Shipment
                </Button>
              </div>
            </Card>

            {lastGeneratedReport && (
              <Card title={`Receiving Report Generated: ${lastGeneratedReport.reportNumber}`}>
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <p>Shortages Detected: <strong>{lastGeneratedReport.shortageCount}</strong> · Mismatches: <strong>{lastGeneratedReport.mismatchCount}</strong></p>
                    <p>Handover Status: <strong>{lastGeneratedReport.handoverConfirmed ? 'Confirmed' : 'Pending'}</strong></p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => downloadAuthorizedFile(`/api/v1/admin/ops/receiving/reports/${lastGeneratedReport.receivingReportPublicId}/pdf`, `${lastGeneratedReport.reportNumber}.pdf`)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF Receiving Report
                  </Button>
                </div>
              </Card>
            )}

            {receivingResults.length > 0 && !receivingTarget && (
              <Card title={`Matched Shipments (${receivingResults.length})`}>
                <div className="divide-y divide-slate-100 text-xs">
                  {receivingResults.map((row) => (
                    <div key={row.publicId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">{row.shipmentNumber}</span>
                          <StatusBadge status={row.status} />
                        </div>
                        <p className="mt-1 text-slate-600">
                          Order {row.orderNumber} · {row.sellerName} · {row.packageCount} pkg / {row.deviceCount} device(s) · Hub: {row.checkpointName || 'Unassigned'}
                        </p>
                      </div>
                      {canManageShip && (
                        <Button size="sm" onClick={() => startReceivingShipment(row)}>
                          <PackageCheck className="h-3.5 w-3.5" />
                          Open Receiving & Handover Form
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {receivingTarget && (
              <Card
                title={`Log Arrival & Receiving · ${receivingTarget.shipmentNumber}`}
                subtitle={`Order ${receivingTarget.orderNumber} · ${receivingTarget.sellerName} · Mode: ${receivingTarget.shipmentMode}`}
                actions={
                  <Button variant="secondary" size="sm" onClick={() => setReceivingTarget(null)}>
                    Back to Lookup Results
                  </Button>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Select
                      label="Receiving Checkpoint *"
                      value={receivingForm.checkpointPublicId}
                      onChange={(e) => setReceivingForm((f) => ({ ...f, checkpointPublicId: e.target.value }))}
                      options={checkpoints.map((c) => ({ value: c.publicId, label: `${c.name} (${c.code})` }))}
                    />
                    <Select
                      label="Outer Package Condition *"
                      value={receivingForm.packageCondition}
                      onChange={(e) => setReceivingForm((f) => ({ ...f, packageCondition: e.target.value as typeof f.packageCondition }))}
                      options={[
                        { value: 'INTACT', label: 'INTACT (Clean)' },
                        { value: 'MINOR_DAMAGE', label: 'MINOR DAMAGE' },
                        { value: 'OPENED', label: 'OPENED' },
                        { value: 'TAMPERED', label: 'TAMPERED (Flags Exception)' },
                        { value: 'WET_DAMAGED', label: 'WET DAMAGED (Flags Exception)' },
                      ]}
                    />
                    <div className="flex items-end pb-2">
                      <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={receivingForm.packageSealIntact}
                          onChange={(e) => setReceivingForm((f) => ({ ...f, packageSealIntact: e.target.checked }))}
                        />
                        Tamper-Evident Package Seal Intact
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Input
                      label="Expected Packages"
                      type="number"
                      value={receivingForm.expectedPackageCount}
                      onChange={(e) => setReceivingForm((f) => ({ ...f, expectedPackageCount: e.target.value }))}
                    />
                    <Input
                      label="Received Packages"
                      type="number"
                      value={receivingForm.receivedPackageCount}
                      onChange={(e) => setReceivingForm((f) => ({ ...f, receivedPackageCount: e.target.value }))}
                    />
                    <Input
                      label={`Received Phone Count (Expected: ${receivingTarget.items.length})`}
                      type="number"
                      value={receivingForm.receivedPhoneCount}
                      onChange={(e) => setReceivingForm((f) => ({ ...f, receivedPhoneCount: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-slate-800">Receiving Evidence Photos (Seal / Box / Unboxing)</p>
                    <FileUploader
                      category="RECEIVING_PHOTO"
                      label="Upload Receiving Photograph (JPEG, PNG, WEBP, PDF)"
                      onUploaded={(file) => setReceivingForm((f) => ({ ...f, photoFileIds: [...f.photoFileIds, file] }))}
                    />
                    {receivingForm.photoFileIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {receivingForm.photoFileIds.map((f) => (
                          <span key={f.publicId} className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px]">
                            {f.originalFilename}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-slate-800">Per-Device IMEI & Condition Verification ({receivingForm.items.length})</p>
                    {receivingForm.items.map((it, idx) => {
                      const imeiDiffers = it.recordedImei1.trim() !== '' && it.recordedImei1.trim() !== it.declaredImei1;
                      return (
                        <div key={it.itemPublicId} className={`rounded border p-3 space-y-2 ${imeiDiffers ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-slate-50/60'}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{it.label}</span>
                            <span className="font-mono text-[11px] text-slate-600">Declared IMEI: {it.declaredImei1}</span>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <Input
                              label="Scanned / Observed IMEI *"
                              value={it.recordedImei1}
                              onChange={(e) =>
                                setReceivingForm((f) => ({
                                  ...f,
                                  items: f.items.map((x, i) => (i === idx ? { ...x, recordedImei1: e.target.value } : x)),
                                }))
                              }
                            />
                            <Select
                              label="Receiving Item Status"
                              value={it.receivedStatus}
                              onChange={(e) =>
                                setReceivingForm((f) => ({
                                  ...f,
                                  items: f.items.map((x, i) => (i === idx ? { ...x, receivedStatus: e.target.value as typeof it.receivedStatus } : x)),
                                }))
                              }
                              options={[
                                { value: 'RECEIVED', label: 'RECEIVED' },
                                { value: 'SHORTAGE_MISSING', label: 'SHORTAGE / MISSING' },
                                { value: 'IMEI_MISMATCH', label: 'IMEI MISMATCH' },
                                { value: 'DAMAGED_IN_TRANSIT', label: 'DAMAGED IN TRANSIT' },
                              ]}
                            />
                            <Input
                              label="Item Receiving Notes"
                              value={it.notes}
                              onChange={(e) =>
                                setReceivingForm((f) => ({
                                  ...f,
                                  items: f.items.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                                }))
                              }
                            />
                          </div>
                          <div className="flex flex-wrap gap-4">
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={it.physicalMatch}
                                onChange={(e) =>
                                  setReceivingForm((f) => ({
                                    ...f,
                                    items: f.items.map((x, i) => (i === idx ? { ...x, physicalMatch: e.target.checked } : x)),
                                  }))
                                }
                              />
                              Physical Model/Color Matches Declaration
                            </label>
                            {imeiDiffers && <span className="font-semibold text-red-700">IMEI mismatch detected — will auto-flag for investigation</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded border border-slate-200 p-3 space-y-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={receivingForm.confirmHandover}
                        onChange={(e) => setReceivingForm((f) => ({ ...f, confirmHandover: e.target.checked }))}
                      />
                      Confirm Physical Custody & Handover Sign-Off
                    </label>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        label="Handover Sign-Off Notes (Courier / Seller Rep)"
                        value={receivingForm.handoverNotes}
                        onChange={(e) => setReceivingForm((f) => ({ ...f, handoverNotes: e.target.value }))}
                      />
                      <Input
                        label="Receiving Report Summary Notes"
                        value={receivingForm.summaryNotes}
                        onChange={(e) => setReceivingForm((f) => ({ ...f, summaryNotes: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" onClick={() => setReceivingTarget(null)}>Cancel</Button>
                    <Button onClick={handleSubmitReceivingReport} loading={saving}>
                      Submit Receiving & Generate Report
                    </Button>
                  </div>
                </div>
              </Card>
            )}
          </div>
        )}

        {shipTab === 'REPORTS' && (
          <Card className="overflow-hidden p-0!">
            <DataTable columns={recReportCols} data={receivingReports} rowKey={(r) => r.publicId} emptyTitle="No receiving reports logged yet" emptyDescription="Log a shipment arrival from the Checkpoint Receiving Desk to generate printable handover reports." />
            <Pagination page={recRepPage} totalPages={recRepTotalPages} total={recRepTotal} limit={20} onPageChange={setRecRepPage} />
          </Card>
        )}

        {/* Shipment Timeline & Staff Status Update Drawer */}
        <Drawer
          open={Boolean(timelineDrawer)}
          onClose={() => setTimelineDrawer(null)}
          title={timelineDrawer ? `Shipment ${timelineDrawer.shipmentNumber}` : 'Shipment Timeline'}
          subtitle={timelineDrawer ? `Order ${timelineDrawer.orderNumber} · ${timelineDrawer.sellerName}` : undefined}
        >
          {timelineDrawer && (
            <div className="space-y-5 text-xs">
              <div className="rounded border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <StatusBadge status={timelineDrawer.status} />
                  {timelineDrawer.trackingUrl && (
                    <a href={timelineDrawer.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                      Open Carrier Tracking <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-slate-500">Origin</span>
                    <p className="font-medium text-slate-900">{timelineDrawer.originLabel || '—'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Destination</span>
                    <p className="font-medium text-slate-900">{timelineDrawer.destinationLabel || timelineDrawer.checkpointName || '—'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Courier / AWB</span>
                    <p className="font-mono font-medium text-slate-900">{timelineDrawer.courierName || timelineDrawer.shipmentMode} · {timelineDrawer.awbNumber || 'N/A'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Packages / Devices</span>
                    <p className="font-mono font-medium text-slate-900">{timelineDrawer.packageCount} pkg · {timelineDrawer.deviceCount} dev</p>
                  </div>
                </div>
                {timelineDrawer.awbNumber && (
                  <div className="pt-1">
                    <Button variant="secondary" size="sm" onClick={() => handleSyncTracking(timelineDrawer.publicId)} loading={saving}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Sync Live Carrier Tracking
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="font-semibold text-slate-900">Devices in Shipment ({timelineDrawer.items.length})</h4>
                {timelineDrawer.items.map((it) => (
                  <div key={it.itemPublicId} className="flex items-center justify-between rounded border border-slate-200 p-2">
                    <div>
                      <p className="font-medium text-slate-900">{it.brandName} {it.modelName} ({it.ramGb}/{it.storageGb}GB)</p>
                      <p className="font-mono text-[11px] text-slate-500">IMEI: {it.imei1}</p>
                    </div>
                    <StatusBadge status={it.itemStatus} />
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-slate-900">Verified Status Timeline ({timelineDrawer.trackingEvents.length})</h4>
                <div className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
                  {timelineDrawer.trackingEvents.map((ev, i) => (
                    <div key={i} className="py-2 flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={ev.eventCode} />
                          {ev.confirmationSource && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{ev.confirmationSource}</span>}
                        </div>
                        <p className="mt-1 text-slate-700">{ev.eventDescription}</p>
                        {ev.location && <p className="text-[11px] text-slate-500">{ev.location}</p>}
                      </div>
                      <span className="text-slate-500 whitespace-nowrap">{formatDateTime(ev.occurredAt)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {canManageShip && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <h4 className="font-semibold text-slate-900">Record Staff-Verified Status Transition</h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Select
                      label="Next Shipment Status"
                      value={statusUpdateForm.status}
                      onChange={(e) => setStatusUpdateForm((f) => ({ ...f, status: e.target.value }))}
                      options={ALL_SHIP_STATUSES.map((s) => ({ value: s, label: s.replaceAll('_', ' ') }))}
                    />
                    <Input
                      label="AWB / Tracking # (Optional)"
                      value={statusUpdateForm.awbNumber}
                      onChange={(e) => setStatusUpdateForm((f) => ({ ...f, awbNumber: e.target.value }))}
                    />
                    <Input
                      label="Location"
                      placeholder="Hub / Transit City"
                      value={statusUpdateForm.location}
                      onChange={(e) => setStatusUpdateForm((f) => ({ ...f, location: e.target.value }))}
                    />
                    <Input
                      label="Remarks / Proof Reference"
                      value={statusUpdateForm.description}
                      onChange={(e) => setStatusUpdateForm((f) => ({ ...f, description: e.target.value }))}
                    />
                  </div>
                  <Button size="sm" onClick={handleUpdateShipmentStatus} loading={saving}>
                    Update Verified Shipment Status
                  </Button>
                </div>
              )}
            </div>
          )}
        </Drawer>
      </div>
    );
  }

  if (section === 'purchases') {
    const purCols: ColumnDef<PurchaseRow>[] = [
      { key: 'purNum', header: 'Purchase #', render: (r) => <span className="font-mono text-xs font-semibold">{r.purchaseNumber}</span> },
      {
        key: 'order',
        header: 'Order #',
        render: (r) => (
          <button type="button" onClick={() => onOpenOrder(r.orderPublicId)} className="font-mono text-xs text-blue-700 hover:underline cursor-pointer">
            {r.orderNumber}
          </button>
        ),
      },
      {
        key: 'seller',
        header: 'Seller',
        render: (r) => (
          <button type="button" onClick={() => onOpenSeller(r.sellerPublicId)} className="font-medium text-blue-700 hover:underline cursor-pointer">
            {r.sellerName}
          </button>
        ),
      },
      {
        key: 'items',
        header: 'Purchased / Order Qty',
        align: 'right',
        render: (r) => <span className="font-mono text-xs">{r.totalItems} / {r.orderDeclaredDevices}</span>,
      },
      { key: 'amount', header: 'Purchase Value', align: 'right', render: (r) => <span className="font-mono text-xs font-semibold">{formatInrFromPaise(r.totalAmountPaise)}</span> },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      { key: 'approved', header: 'Approved At', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.approvedAt)}</span> },
    ];

    const readyCols: ColumnDef<ReadyPurchaseRow>[] = [
      {
        key: 'order',
        header: 'Sell Order',
        render: (r) => (
          <button type="button" onClick={() => onOpenOrder(r.orderPublicId)} className="font-mono text-xs font-semibold text-blue-700 hover:underline cursor-pointer">
            {r.orderNumber}
          </button>
        ),
      },
      { key: 'seller', header: 'Seller', render: (r) => <span>{r.sellerName}</span> },
      { key: 'kyc', header: 'KYC Status', render: (r) => <StatusBadge status={r.sellerKycStatus} /> },
      { key: 'count', header: 'Passed QC Items', align: 'right', render: (r) => <span className="font-mono text-xs">{r.readyItemsCount}</span> },
      { key: 'total', header: 'Payable Value', align: 'right', render: (r) => <span className="font-mono text-xs font-semibold">{formatInrFromPaise(r.totalReadyAmountPaise)}</span> },
      {
        key: 'actions',
        header: 'Approve',
        render: (r) =>
          hasPermission('purchases:approve') ? (
            <Button size="sm" onClick={() => handleApprovePurchase(r.orderPublicId)}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve Purchase
            </Button>
          ) : null,
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Purchase Approvals & Register</h1>
            <p className="text-xs text-slate-500">Approve QC-passed orders into the purchase ledger and monitor partial vs full acquisitions</p>
          </div>
          <div className="flex gap-2">
            {hasPermission('reports:read') && (
              <Button variant="secondary" size="sm" onClick={() => downloadAuthorizedCsv('/api/v1/admin/ops/reports/export?dataset=purchases', 'purchases.csv')}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={loadPurchases} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        <Tabs
          active={purTab}
          onChange={(t) => {
            setPurPage(1);
            setPurTab(t as typeof purTab);
          }}
          tabs={[
            { id: 'READY', label: 'Ready for Approval', count: readyPurchases.length },
            { id: 'PAID', label: 'Completed / Paid' },
            { id: 'PARTIAL', label: 'Partial Order Purchases' },
            { id: 'ALL', label: 'All Purchase Records' },
          ]}
        />

        <Card className="overflow-hidden p-0!">
          {purTab === 'READY' ? (
            <DataTable
              columns={readyCols}
              data={readyPurchases}
              loading={loading}
              rowKey={(r) => r.orderPublicId}
              emptyTitle="No orders awaiting purchase approval"
              emptyDescription="Orders with QC-passed items appear here automatically."
            />
          ) : (
            <>
              <DataTable columns={purCols} data={purchases} loading={loading} rowKey={(r) => r.publicId} />
              <Pagination page={purPage} totalPages={purTotalPages} total={purTotal} limit={20} onPageChange={setPurPage} />
            </>
          )}
        </Card>
      </div>
    );
  }

  if (section === 'payments') {
    const canManagePay = hasPermission('payments:manage');
    const queueCols: ColumnDef<PaymentQueueRow>[] = [
      { key: 'pur', header: 'Purchase #', render: (r) => <span className="font-mono text-xs font-semibold">{r.purchaseNumber}</span> },
      {
        key: 'seller',
        header: 'Seller',
        render: (r) => (
          <button type="button" onClick={() => onOpenSeller(r.sellerPublicId)} className="font-medium text-blue-700 hover:underline cursor-pointer">
            {r.sellerName}
          </button>
        ),
      },
      { key: 'bank', header: 'Primary Bank', render: (r) => <span className="font-mono text-xs">{r.primaryBankMasked || 'No bank on file'}</span> },
      { key: 'items', header: 'Items', align: 'right', render: (r) => <span className="font-mono text-xs">{r.totalItems}</span> },
      {
        key: 'amt',
        header: 'Remaining Payable',
        align: 'right',
        render: (r) => (
          <div className="font-mono text-xs text-right">
            <p className="font-semibold text-slate-900">{formatInrFromPaise(r.remainingBalancePaise ?? r.totalAmountPaise)}</p>
            {Boolean(r.paidSoFarPaise) && (
              <p className="text-[11px] text-slate-500">of {formatInrFromPaise(r.totalAmountPaise)}</p>
            )}
          </div>
        ),
      },
      { key: 'status', header: 'Purchase Status', render: (r) => <StatusBadge status={r.purchaseStatus} /> },
      {
        key: 'actions',
        header: 'Pay',
        render: (r) =>
          canManagePay ? (
            <Button size="sm" onClick={() => setSinglePayModal(r)}>
              <BadgeIndianRupee className="h-3.5 w-3.5" />
              Record Payout
            </Button>
          ) : null,
      },
    ];

    const payCols: ColumnDef<PaymentRow>[] = [
      { key: 'ref', header: 'Payment Ref', render: (r) => <span className="font-mono text-xs font-semibold">{r.paymentReference}</span> },
      { key: 'pur', header: 'Purchase #', render: (r) => <span className="font-mono text-xs">{r.purchaseNumber}</span> },
      { key: 'seller', header: 'Seller', render: (r) => <span>{r.sellerName}</span> },
      { key: 'mode', header: 'Mode & Bank', render: (r) => <div className="text-xs"><p>{r.paymentMode}</p><p className="font-mono text-slate-500">{r.bankAccountMasked || 'Cash'}</p></div> },
      { key: 'utr', header: 'UTR / Batch Ref', render: (r) => <span className="font-mono text-xs">{r.utrNumber || '—'}</span> },
      { key: 'amt', header: 'Amount', align: 'right', render: (r) => <span className="font-mono text-xs font-semibold">{formatInrFromPaise(r.amountPaise)}</span> },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) =>
          canManagePay && r.status !== 'COMPLETED' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPayStatusModal(r);
                setPayStatusForm({ status: 'COMPLETED', utrNumber: r.utrNumber || '', failureReason: '' });
              }}
            >
              Update Status
            </Button>
          ) : null,
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Payments & Seller Settlements</h1>
            <p className="text-xs text-slate-500">Manage single and bulk payouts, UTR references, payment allocations, and failed transfers</p>
          </div>
          <div className="flex gap-2">
            {canManagePay && selectedQueueIds.size > 0 && (
              <Button size="sm" onClick={() => setBulkPayModal(true)}>
                <BadgeIndianRupee className="h-3.5 w-3.5" />
                Process Bulk Payout ({selectedQueueIds.size})
              </Button>
            )}
            {hasPermission('reports:read') && (
              <Button variant="secondary" size="sm" onClick={() => downloadAuthorizedCsv('/api/v1/admin/ops/reports/export?dataset=payments', 'payments.csv')}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={loadPayments} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        <Tabs
          active={payTab}
          onChange={(t) => {
            setPayPage(1);
            setPayTab(t as typeof payTab);
          }}
          tabs={[
            { id: 'QUEUE', label: 'Payment Queue', count: paymentQueue.length },
            { id: 'COMPLETED', label: 'Completed Payments' },
            { id: 'FAILED', label: 'Failed Payments' },
            { id: 'ALL', label: 'All Transaction History' },
          ]}
        />

        <Card className="overflow-hidden p-0!">
          {payTab === 'QUEUE' ? (
            <DataTable
              columns={queueCols}
              data={paymentQueue}
              loading={loading}
              rowKey={(r) => r.purchasePublicId}
              selectedKeys={canManagePay ? selectedQueueIds : undefined}
              onToggleSelect={
                canManagePay
                  ? (k) =>
                      setSelectedQueueIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(k)) next.delete(k);
                        else next.add(k);
                        return next;
                      })
                  : undefined
              }
              onToggleSelectAll={
                canManagePay
                  ? () => {
                      if (paymentQueue.length > 0 && paymentQueue.every((q) => selectedQueueIds.has(q.purchasePublicId))) {
                        setSelectedQueueIds(new Set());
                      } else {
                        setSelectedQueueIds(new Set(paymentQueue.map((q) => q.purchasePublicId)));
                      }
                    }
                  : undefined
              }
              emptyTitle="Payment queue is clear"
              emptyDescription="Approve QC-passed orders in Purchases to queue payouts."
            />
          ) : (
            <>
              <DataTable columns={payCols} data={payments} loading={loading} rowKey={(r) => r.publicId} />
              <Pagination page={payPage} totalPages={payTotalPages} total={payTotal} limit={20} onPageChange={setPayPage} />
            </>
          )}
        </Card>

        <Modal open={Boolean(singlePayModal)} onClose={() => setSinglePayModal(null)} title="Record Seller Payout" subtitle={singlePayModal ? `${singlePayModal.purchaseNumber} · ${formatInrFromPaise(singlePayModal.remainingBalancePaise ?? singlePayModal.totalAmountPaise)}` : undefined}>
          <div className="space-y-3">
            <Select
              label="Payment Mode"
              value={singlePayForm.paymentMode}
              onChange={(e) => setSinglePayForm((f) => ({ ...f, paymentMode: e.target.value as typeof f.paymentMode }))}
              options={[
                { value: 'IMPS', label: 'IMPS' },
                { value: 'NEFT', label: 'NEFT' },
                { value: 'RTGS', label: 'RTGS' },
                { value: 'UPI', label: 'UPI' },
                { value: 'CASH_AT_CHECKPOINT', label: 'Cash at Checkpoint' },
              ]}
            />
            <Input label="Bank UTR / Reference Number" value={singlePayForm.utrNumber} onChange={(e) => setSinglePayForm((f) => ({ ...f, utrNumber: e.target.value }))} />
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input type="checkbox" checked={singlePayForm.markCompleted} onChange={(e) => setSinglePayForm((f) => ({ ...f, markCompleted: e.target.checked }))} />
              Mark Payout Immediately Completed & Post Purchase Register
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setSinglePayModal(null)}>Cancel</Button>
              <Button onClick={handleSinglePayment} loading={saving}>Record Payment</Button>
            </div>
          </div>
        </Modal>

        <Modal open={bulkPayModal} onClose={() => setBulkPayModal(false)} title="Process Bulk Seller Payouts" subtitle={`${selectedQueueIds.size} approved purchases selected`}>
          <div className="space-y-3">
            <Select
              label="Settlement Rail"
              value={bulkPayMode}
              onChange={(e) => setBulkPayMode(e.target.value as typeof bulkPayMode)}
              options={[
                { value: 'IMPS', label: 'IMPS Batch' },
                { value: 'NEFT', label: 'NEFT Batch' },
                { value: 'RTGS', label: 'RTGS Batch' },
                { value: 'UPI', label: 'UPI Batch' },
              ]}
            />
            <Input label="UTR Batch Reference Prefix" value={bulkPrefix} onChange={(e) => setBulkPrefix(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setBulkPayModal(false)}>Cancel</Button>
              <Button onClick={handleBulkPayments} loading={saving}>Execute Bulk Payouts</Button>
            </div>
          </div>
        </Modal>

        <Modal open={Boolean(payStatusModal)} onClose={() => setPayStatusModal(null)} title="Update Payment Status" subtitle={payStatusModal?.paymentReference}>
          <div className="space-y-3">
            <Select
              label="Status"
              value={payStatusForm.status}
              onChange={(e) => setPayStatusForm((f) => ({ ...f, status: e.target.value as 'COMPLETED' | 'FAILED' }))}
              options={[
                { value: 'COMPLETED', label: 'COMPLETED' },
                { value: 'FAILED', label: 'FAILED' },
              ]}
            />
            <Input label="UTR Number" value={payStatusForm.utrNumber} onChange={(e) => setPayStatusForm((f) => ({ ...f, utrNumber: e.target.value }))} />
            {payStatusForm.status === 'FAILED' && (
              <Input label="Failure Reason" value={payStatusForm.failureReason} onChange={(e) => setPayStatusForm((f) => ({ ...f, failureReason: e.target.value }))} />
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPayStatusModal(null)}>Cancel</Button>
              <Button onClick={handleUpdatePaymentStatus} loading={saving}>Update Status</Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  return <DocumentAutomationSection onOpenOrder={onOpenOrder} onOpenSeller={onOpenSeller} />;
}
