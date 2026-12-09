import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  Paperclip,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Shield,
  Upload,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthorizedCsv,
  downloadAuthorizedFile,
  formatDateTime,
  formatInrFromPaise,
} from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { AdminRouteId } from '../components/AdminLayout.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  Drawer,
  Input,
  Modal,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

interface StaffRow {
  adminPublicId: string;
  employeeCode: string;
  department: string;
  designation: string;
  isSuperAdmin: boolean;
  isActive: boolean;
  mobileNumber: string;
  email: string;
  accountStatus: string;
  roles: Array<{ code: string; name: string }>;
}

interface RoleRow {
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
}

interface PermissionCatalogRow {
  code: string;
  module: string;
  description: string;
}

interface SupportAttachmentItem {
  publicId: string;
  filePublicId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface SupportTicketRow {
  publicId: string;
  ticketNumber: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  orderPublicId?: string | null;
  orderNumber?: string | null;
  sellerPublicId?: string | null;
  sellerName?: string | null;
  requesterMobile?: string;
  requesterEmail?: string | null;
  assignedAdminPublicId?: string | null;
  assignedEmployeeCode?: string | null;
  assignedDesignation?: string | null;
  resolutionNotes?: string | null;
  resolvedAt?: string | null;
  messageCount?: number;
  attachmentCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface NotificationRow {
  publicId: string;
  channel: string;
  category: string;
  eventType?: string | null;
  title: string;
  body: string;
  referenceType?: string | null;
  referenceId?: string | null;
  deepLink?: string | null;
  isRead: boolean | number;
  createdAt: string;
}

interface DeliveryAuditRow {
  publicId: string;
  eventType: string;
  channel: string;
  providerName: string;
  recipientMasked: string | null;
  deliveryStatus: string;
  providerMessageId: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptedAt: string;
  deliveredAt: string | null;
  userPublicId: string | null;
  userType: string | null;
  notificationTitle: string | null;
}

interface ProviderStatusSafe {
  inApp: { configured: boolean; enabled: boolean; provider: string };
  push: { configured: boolean; enabled: boolean; provider: string; projectIdConfigured?: boolean };
  email: { configured: boolean; enabled: boolean; provider: string; senderConfigured?: boolean };
  sms: { configured: boolean; enabled: boolean; provider: string; senderConfigured?: boolean };
}

interface SettingRow {
  settingKey: string;
  value: unknown;
  description: string | null;
  isPublic: boolean;
  updatedAt: string;
}

interface AuditLogRow {
  publicId: string;
  actorType: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

const SUPPORT_CATEGORY_OPTIONS = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'REGISTRATION', label: 'Registration' },
  { value: 'KYC', label: 'KYC Verification' },
  { value: 'SELL_ORDERS', label: 'Sell Orders' },
  { value: 'PRICING', label: 'Pricing & Offers' },
  { value: 'COURIER', label: 'Courier & Shipping' },
  { value: 'INSPECTION', label: 'Device Inspection' },
  { value: 'PAYMENT', label: 'Payments & Settlement' },
  { value: 'DOCUMENTS', label: 'Legal Documents & PDFs' },
  { value: 'ORDER', label: 'Sell Orders (Legacy)' },
  { value: 'LOGISTICS', label: 'Logistics (Legacy)' },
  { value: 'ACCOUNT', label: 'Account' },
  { value: 'OTHER', label: 'Other' },
];

export function GovernancePage({
  section,
  onOpenOrder,
  onOpenSeller,
  onNavigate,
}: {
  section: 'reports' | 'notifications' | 'support' | 'staff' | 'settings';
  onOpenOrder?: (orderPublicId: string) => void;
  onOpenSeller?: (sellerPublicId: string) => void;
  onNavigate?: (route: AdminRouteId) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Reports State
  const [reportSummary, setReportSummary] = useState<{
    kpis: Record<string, number>;
    charts: { topSellingModels: Array<{ brandName: string; modelName: string; count: number; valuePaise: number }> };
  } | null>(null);
  const [logisticsReports, setLogisticsReports] = useState<{
    checkpointReceipts: Array<{
      checkpointPublicId: string;
      checkpointCode: string;
      checkpointName: string;
      city: string;
      state: string;
      receivingReportsCount: number;
      expectedDevices: number;
      receivedDevices: number;
      shortageDevices: number;
      mismatchCount: number;
    }>;
    dailyArrivals: Array<{
      arrivalDate: string;
      shipmentCount: number;
      receivedPackages: number;
      expectedDevices: number;
      receivedDevices: number;
      shortageCount: number;
      mismatchCount: number;
    }>;
    pendingShipments: Array<{
      publicId: string;
      shipmentNumber: string;
      orderNumber: string;
      sellerName: string;
      status: string;
      courierName: string | null;
      awbNumber: string | null;
      deviceCount: number;
      expectedDeliveryAt: string | null;
    }>;
    delayedShipments: Array<{
      publicId: string;
      shipmentNumber: string;
      orderNumber: string;
      sellerName: string;
      status: string;
      courierName: string | null;
      checkpointName: string | null;
      expectedDeliveryAt: string;
      delayHours: number;
      deviceCount: number;
    }>;
    capacityUtilization: Array<{
      checkpointPublicId: string;
      checkpointCode: string;
      checkpointName: string;
      city: string;
      status: string;
      capacityPerDay: number;
      usedToday: number;
      availableToday: number;
      utilizationPct: number;
      loadLast7Days: number;
    }>;
    courierPerformance: Array<{
      courierPublicId: string;
      courierCode: string;
      courierName: string;
      isActive: boolean;
      totalShipments: number;
      deliveredCount: number;
      exceptionCount: number;
      delayedDeliveriesCount: number;
      avgTransitHours: number | null;
      onTimeRatePct: number | null;
    }>;
  } | null>(null);
  const [logisticsReportTab, setLogisticsReportTab] = useState<
    'RECEIPTS' | 'ARRIVALS' | 'PENDING' | 'DELAYED' | 'CAPACITY' | 'COURIERS'
  >('RECEIPTS');

  // Notifications State
  const [notifTab, setNotifTab] = useState<'inbox' | 'deliveries'>('inbox');
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifCategory, setNotifCategory] = useState('ALL');
  const [notifUnreadOnly, setNotifUnreadOnly] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatusSafe | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<DeliveryAuditRow[]>([]);
  const [deliverySummary, setDeliverySummary] = useState<Record<string, number>>({});
  const [deliveryChannelFilter, setDeliveryChannelFilter] = useState('ALL');
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState('ALL');
  const [testTitle, setTestTitle] = useState('ReCom Operations Dispatch Check');
  const [testBody, setTestBody] = useState('Verifying push, email, and SMS notification gateway readiness.');
  const [testTargetUserPublicId, setTestTargetUserPublicId] = useState('');

  // Support State
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [supportSearch, setSupportSearch] = useState('');
  const [supportCategoryFilter, setSupportCategoryFilter] = useState('ALL');
  const [supportStatusFilter, setSupportStatusFilter] = useState('ALL');
  const [supportPriorityFilter, setSupportPriorityFilter] = useState('ALL');
  const [ticketDetail, setTicketDetail] = useState<{
    ticket: SupportTicketRow & { requesterMobile: string; requesterEmail: string | null };
    attachments: SupportAttachmentItem[];
    messages: Array<{
      messageBody: string;
      isInternalNote: boolean | number;
      createdAt: string;
      senderType: string;
      senderLabel: string;
      attachments?: SupportAttachmentItem[];
    }>;
  } | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);
  const [replyStatus, setReplyStatus] = useState('IN_PROGRESS');
  const [resolutionDraft, setResolutionDraft] = useState('');
  const [priorityDraft, setPriorityDraft] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [assignDraft, setAssignDraft] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Staff & Roles State
  const [staffTab, setStaffTab] = useState<'users' | 'matrix' | 'audit'>('users');
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permCatalog, setPermCatalog] = useState<PermissionCatalogRow[]>([]);
  const [selectedRoleCode, setSelectedRoleCode] = useState('INSPECTOR');
  const [rolePermsDraft, setRolePermsDraft] = useState<Set<string>>(new Set());
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditTotalPages, setAuditTotalPages] = useState(1);

  const [createStaffModal, setCreateStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({
    mobileNumber: '',
    email: '',
    password: '',
    employeeCode: '',
    department: 'Operations',
    designation: 'Specialist',
    roleCode: 'INSPECTOR',
  });
  const [assignRoleModal, setAssignRoleModal] = useState<StaffRow | null>(null);
  const [assignRoleCode, setAssignRoleCode] = useState('KYC_OFFICER');

  // Settings State
  const [settingsList, setSettingsList] = useState<SettingRow[]>([]);
  const [editSetting, setEditSetting] = useState<SettingRow | null>(null);
  const [settingValStr, setSettingValStr] = useState('');
  const [settingDesc, setSettingDesc] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, logRes] = await Promise.all([
        apiRequest<typeof reportSummary>('/api/v1/admin/ops/dashboard'),
        apiRequest<typeof logisticsReports>('/api/v1/admin/ops/reports/logistics'),
      ]);
      setReportSummary(dashRes.data);
      setLogisticsReports(logRes.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: '1', limit: '50' });
      if (notifCategory !== 'ALL') qs.set('category', notifCategory);
      if (notifUnreadOnly) qs.set('unreadOnly', 'true');

      const res = await apiRequest<NotificationRow[]>(`/api/v1/notifications?${qs.toString()}`);
      setNotifications(res.data);
      const meta = res.meta as { unreadCount?: number } | undefined;
      setUnreadCount(meta?.unreadCount ?? res.data.filter((x) => !x.isRead).length);

      if (hasPermission('support:read')) {
        const dQs = new URLSearchParams({ page: '1', limit: '50' });
        if (deliveryChannelFilter !== 'ALL') dQs.set('channel', deliveryChannelFilter);
        if (deliveryStatusFilter !== 'ALL') dQs.set('status', deliveryStatusFilter);

        const [provRes, delivRes] = await Promise.all([
          apiRequest<ProviderStatusSafe>('/api/v1/admin/ops/notifications/providers-status'),
          apiRequest<DeliveryAuditRow[]>(`/api/v1/admin/ops/notifications/deliveries?${dQs.toString()}`),
        ]);
        setProviderStatus(provRes.data);
        setDeliveryLogs(delivRes.data);
        const dMeta = delivRes.meta as { summary?: Record<string, number> } | undefined;
        setDeliverySummary(dMeta?.summary || {});
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [notifCategory, notifUnreadOnly, deliveryChannelFilter, deliveryStatusFilter, hasPermission]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: '1', limit: '50' });
      if (supportCategoryFilter !== 'ALL') qs.set('category', supportCategoryFilter);
      if (supportStatusFilter !== 'ALL') qs.set('status', supportStatusFilter);
      if (supportPriorityFilter !== 'ALL') qs.set('priority', supportPriorityFilter);
      if (supportSearch.trim()) qs.set('search', supportSearch.trim());

      const res = await apiRequest<SupportTicketRow[]>(`/api/v1/admin/ops/support?${qs.toString()}`);
      setTickets(res.data);

      if (hasPermission('admin:roles') && staff.length === 0) {
        try {
          const sRes = await apiRequest<StaffRow[]>('/api/v1/admin/ops/staff');
          setStaff(sRes.data);
        } catch {
          // ignore if missing admin:roles
        }
      }
    } finally {
      setLoading(false);
    }
  }, [supportCategoryFilter, supportStatusFilter, supportPriorityFilter, supportSearch, hasPermission, staff.length]);

  const loadStaffAndRoles = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, rRes, pRes] = await Promise.all([
        apiRequest<StaffRow[]>('/api/v1/admin/ops/staff'),
        apiRequest<RoleRow[]>('/api/v1/admin/roles'),
        apiRequest<PermissionCatalogRow[]>('/api/v1/admin/ops/permissions'),
      ]);
      setStaff(sRes.data);
      setRoles(rRes.data);
      setPermCatalog(pRes.data);
      const current = rRes.data.find((r) => r.code === selectedRoleCode);
      if (current) {
        setRolePermsDraft(new Set(current.permissions));
      }
    } finally {
      setLoading(false);
    }
  }, [selectedRoleCode]);

  const loadAuditLogs = useCallback(async () => {
    if (!hasPermission('admin:audit')) return;
    try {
      const res = await apiRequest<AuditLogRow[]>(`/api/v1/admin/audit-logs?page=${auditPage}&limit=25`);
      setAuditLogs(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setAuditTotal(meta?.total ?? res.data.length);
      setAuditTotalPages(meta?.totalPages ?? 1);
    } catch {
      // ignore
    }
  }, [auditPage, hasPermission]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SettingRow[]>('/api/v1/admin/settings');
      setSettingsList(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'reports') loadReports();
    if (section === 'notifications') loadNotifications();
    if (section === 'support') loadTickets();
    if (section === 'staff') {
      loadStaffAndRoles();
      loadAuditLogs();
    }
    if (section === 'settings') loadSettings();
  }, [section, loadReports, loadNotifications, loadTickets, loadStaffAndRoles, loadAuditLogs, loadSettings]);

  // REPORTS SECTION
  if (section === 'reports') {
    const datasets: Array<{
      key:
        | 'orders'
        | 'sellers'
        | 'purchases'
        | 'payments'
        | 'inventory'
        | 'checkpoint_receipts'
        | 'daily_arrivals'
        | 'pending_shipments'
        | 'delayed_shipments'
        | 'capacity_utilization'
        | 'courier_performance';
      title: string;
      desc: string;
    }> = [
      { key: 'orders', title: 'Sell Orders Report', desc: 'All submitted sell orders, statuses, values, and priorities' },
      { key: 'sellers', title: 'Sellers Directory Report', desc: 'Registered individual, shop, and bulk sellers with KYC & volume' },
      { key: 'purchases', title: 'Approved Purchases Register', desc: 'Purchase numbers, item counts, and procurement spend' },
      { key: 'payments', title: 'Payments & UTR Ledger', desc: 'Bank transfer modes, payment references, UTR numbers, and statuses' },
      { key: 'inventory', title: 'Procured Device Inventory', desc: 'Acquired devices, IMEIs, QC grades, and checkpoint stock' },
      { key: 'checkpoint_receipts', title: 'Checkpoint-Wise Receipts', desc: 'Devices expected, received, shortages, and mismatches per hub' },
      { key: 'daily_arrivals', title: 'Daily Hub Arrivals', desc: 'Day-by-day shipment package and device receiving totals' },
      { key: 'pending_shipments', title: 'Pending Shipments', desc: 'In-transit, picked-up, and awaiting-dispatch shipments' },
      { key: 'delayed_shipments', title: 'Delayed Shipments', desc: 'Active shipments past expected delivery timestamp with delay hours' },
      { key: 'capacity_utilization', title: 'Checkpoint Capacity Utilization', desc: 'Daily capacity, current usage, available slots, and 7-day load' },
      { key: 'courier_performance', title: 'Courier Partner Performance', desc: 'Total shipments, deliveries, exceptions, avg transit hours, and SLA %' },
    ];

    const exportMap: Record<typeof logisticsReportTab, string> = {
      RECEIPTS: 'checkpoint_receipts',
      ARRIVALS: 'daily_arrivals',
      PENDING: 'pending_shipments',
      DELAYED: 'delayed_shipments',
      CAPACITY: 'capacity_utilization',
      COURIERS: 'courier_performance',
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Procurement & Logistics Reports</h1>
            <p className="text-xs text-slate-500">Live checkpoint, courier, SLA analytics and Excel-compatible UTF-8 CSV exports</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={loadReports} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print / Export PDF Summary
            </Button>
          </div>
        </div>

        {reportSummary && (
          <Card title="Live Executive Procurement Snapshot">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
              <div className="rounded border border-slate-200 p-3">
                <p className="text-slate-500">Total Sellers</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900">{reportSummary.kpis.totalSellers}</p>
              </div>
              <div className="rounded border border-slate-200 p-3">
                <p className="text-slate-500">Completed Purchases</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900">{reportSummary.kpis.completedPurchases}</p>
              </div>
              <div className="rounded border border-slate-200 p-3">
                <p className="text-slate-500">Pending Payouts</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900">{reportSummary.kpis.pendingPayments}</p>
              </div>
              <div className="rounded border border-slate-200 p-3">
                <p className="text-slate-500">Total Spend</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
                  {formatInrFromPaise(reportSummary.kpis.totalPurchaseValuePaise)}
                </p>
              </div>
            </div>
          </Card>
        )}

        {logisticsReports && (
          <Card
            title="Checkpoint & Courier Logistics Analytics"
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadAuthorizedCsv(
                    `/api/v1/admin/ops/reports/export?dataset=${exportMap[logisticsReportTab]}`,
                    `${exportMap[logisticsReportTab]}.csv`
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                Export Current View CSV
              </Button>
            }
          >
            <div className="space-y-4">
              <Tabs
                active={logisticsReportTab}
                onChange={(k) => setLogisticsReportTab(k as typeof logisticsReportTab)}
                tabs={[
                  { id: 'RECEIPTS', label: 'Checkpoint Receipts', count: logisticsReports.checkpointReceipts.length },
                  { id: 'ARRIVALS', label: 'Daily Arrivals', count: logisticsReports.dailyArrivals.length },
                  { id: 'PENDING', label: 'Pending Shipments', count: logisticsReports.pendingShipments.length },
                  { id: 'DELAYED', label: 'Delayed Shipments', count: logisticsReports.delayedShipments.length },
                  { id: 'CAPACITY', label: 'Capacity Utilization', count: logisticsReports.capacityUtilization.length },
                  { id: 'COURIERS', label: 'Courier Performance', count: logisticsReports.courierPerformance.length },
                ]}
              />

              {logisticsReportTab === 'RECEIPTS' && (
                <DataTable
                  data={logisticsReports.checkpointReceipts}
                  rowKey={(r) => r.checkpointPublicId}
                  emptyTitle="No checkpoint receiving data yet"
                  columns={[
                    { key: 'hub', header: 'Checkpoint', render: (r) => <span className="font-medium text-slate-900">{r.checkpointCode} · {r.checkpointName}</span> },
                    { key: 'city', header: 'City / State', render: (r) => `${r.city}, ${r.state}` },
                    { key: 'reports', header: 'Reports', align: 'right', render: (r) => r.receivingReportsCount },
                    { key: 'expected', header: 'Expected', align: 'right', render: (r) => r.expectedDevices },
                    { key: 'received', header: 'Received', align: 'right', render: (r) => <span className="font-mono font-semibold">{r.receivedDevices}</span> },
                    { key: 'shortage', header: 'Shortages', align: 'right', render: (r) => <span className={r.shortageDevices > 0 ? 'font-semibold text-red-700' : ''}>{r.shortageDevices}</span> },
                    { key: 'mismatch', header: 'Mismatches', align: 'right', render: (r) => <span className={r.mismatchCount > 0 ? 'font-semibold text-amber-700' : ''}>{r.mismatchCount}</span> },
                  ]}
                />
              )}

              {logisticsReportTab === 'ARRIVALS' && (
                <DataTable
                  data={logisticsReports.dailyArrivals}
                  rowKey={(r) => r.arrivalDate}
                  emptyTitle="No daily arrivals recorded yet"
                  columns={[
                    { key: 'date', header: 'Arrival Date', render: (r) => <span className="font-mono">{r.arrivalDate}</span> },
                    { key: 'shipments', header: 'Shipments', align: 'right', render: (r) => r.shipmentCount },
                    { key: 'packages', header: 'Packages', align: 'right', render: (r) => r.receivedPackages },
                    { key: 'expected', header: 'Expected Devices', align: 'right', render: (r) => r.expectedDevices },
                    { key: 'received', header: 'Received Devices', align: 'right', render: (r) => r.receivedDevices },
                    { key: 'shortages', header: 'Shortages', align: 'right', render: (r) => r.shortageCount },
                    { key: 'mismatches', header: 'Mismatches', align: 'right', render: (r) => r.mismatchCount },
                  ]}
                />
              )}

              {logisticsReportTab === 'PENDING' && (
                <DataTable
                  data={logisticsReports.pendingShipments}
                  rowKey={(r) => r.publicId}
                  emptyTitle="No pending shipments"
                  columns={[
                    { key: 'sh', header: 'Shipment #', render: (r) => <span className="font-mono font-semibold">{r.shipmentNumber}</span> },
                    { key: 'order', header: 'Order', render: (r) => r.orderNumber },
                    { key: 'seller', header: 'Seller', render: (r) => r.sellerName },
                    { key: 'courier', header: 'Courier / AWB', render: (r) => `${r.courierName || 'Self'} ${r.awbNumber ? `· ${r.awbNumber}` : ''}` },
                    { key: 'devices', header: 'Devices', align: 'right', render: (r) => r.deviceCount },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                    { key: 'eta', header: 'ETA', render: (r) => (r.expectedDeliveryAt ? formatDateTime(r.expectedDeliveryAt) : '—') },
                  ]}
                />
              )}

              {logisticsReportTab === 'DELAYED' && (
                <DataTable
                  data={logisticsReports.delayedShipments}
                  rowKey={(r) => r.publicId}
                  emptyTitle="No delayed shipments"
                  columns={[
                    { key: 'sh', header: 'Shipment #', render: (r) => <span className="font-mono font-semibold">{r.shipmentNumber}</span> },
                    { key: 'order', header: 'Order', render: (r) => r.orderNumber },
                    { key: 'courier', header: 'Courier', render: (r) => r.courierName || 'Self-Dispatch' },
                    { key: 'cp', header: 'Checkpoint', render: (r) => r.checkpointName || '—' },
                    { key: 'eta', header: 'Expected', render: (r) => formatDateTime(r.expectedDeliveryAt) },
                    { key: 'delay', header: 'Delay (hrs)', align: 'right', render: (r) => <span className="font-mono font-semibold text-red-700">+{r.delayHours}h</span> },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  ]}
                />
              )}

              {logisticsReportTab === 'CAPACITY' && (
                <DataTable
                  data={logisticsReports.capacityUtilization}
                  rowKey={(r) => r.checkpointPublicId}
                  emptyTitle="No checkpoints found"
                  columns={[
                    { key: 'hub', header: 'Checkpoint', render: (r) => `${r.checkpointCode} · ${r.checkpointName}` },
                    { key: 'city', header: 'City', render: (r) => r.city },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                    { key: 'cap', header: 'Daily Cap', align: 'right', render: (r) => r.capacityPerDay },
                    { key: 'used', header: 'Used Today', align: 'right', render: (r) => r.usedToday },
                    { key: 'avail', header: 'Available', align: 'right', render: (r) => r.availableToday },
                    { key: 'pct', header: 'Utilization %', align: 'right', render: (r) => <span className="font-mono font-semibold">{r.utilizationPct}%</span> },
                    { key: 'week', header: '7d Load', align: 'right', render: (r) => r.loadLast7Days },
                  ]}
                />
              )}

              {logisticsReportTab === 'COURIERS' && (
                <DataTable
                  data={logisticsReports.courierPerformance}
                  rowKey={(r) => r.courierPublicId}
                  emptyTitle="No courier partners configured"
                  columns={[
                    { key: 'name', header: 'Courier', render: (r) => `${r.courierCode} · ${r.courierName}` },
                    { key: 'active', header: 'Status', render: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
                    { key: 'total', header: 'Total Shipments', align: 'right', render: (r) => r.totalShipments },
                    { key: 'deliv', header: 'Delivered', align: 'right', render: (r) => r.deliveredCount },
                    { key: 'exc', header: 'Exceptions', align: 'right', render: (r) => r.exceptionCount },
                    { key: 'transit', header: 'Avg Transit (hrs)', align: 'right', render: (r) => (r.avgTransitHours != null ? `${r.avgTransitHours}h` : '—') },
                    { key: 'sla', header: 'On-Time %', align: 'right', render: (r) => (r.onTimeRatePct != null ? `${r.onTimeRatePct}%` : '—') },
                  ]}
                />
              )}
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 no-print">
          {datasets.map((ds) => (
            <Card key={ds.key} title={ds.title}>
              <p className="mb-4 text-xs text-slate-500">{ds.desc}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => downloadAuthorizedCsv(`/api/v1/admin/ops/reports/export?dataset=${ds.key}`, `${ds.key}-export.csv`)}
              >
                <Download className="h-3.5 w-3.5" />
                Download CSV (Excel)
              </Button>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // NOTIFICATIONS SECTION
  if (section === 'notifications') {
    const handleMarkRead = async (id: string) => {
      await apiRequest(`/api/v1/notifications/${id}/read`, { method: 'POST' });
      loadNotifications();
    };

    const handleMarkAllRead = async () => {
      setSaving(true);
      try {
        await apiRequest('/api/v1/notifications/read-all', {
          method: 'POST',
          body: JSON.stringify(notifCategory !== 'ALL' ? { category: notifCategory } : {}),
        });
        toast({ type: 'success', title: 'Notifications marked as read' });
        loadNotifications();
      } catch (err) {
        toast({ type: 'error', title: 'Action failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleOpenDeepLink = (n: NotificationRow) => {
      if (n.referenceType === 'sell_orders' && n.referenceId && onOpenOrder) {
        onOpenOrder(n.referenceId);
        return;
      }
      if (n.referenceType === 'seller_kyc' && onNavigate) {
        onNavigate('kyc');
        return;
      }
      if (n.referenceType === 'shipments' && onNavigate) {
        onNavigate('shipments');
        return;
      }
      if (n.referenceType === 'documents' && onNavigate) {
        onNavigate('documents');
        return;
      }
      if (n.referenceType === 'payments' && onNavigate) {
        onNavigate('payments');
        return;
      }
      if (n.referenceType === 'support_tickets' && onNavigate) {
        onNavigate('support');
      }
    };

    const handleTestDispatch = async () => {
      if (!testTitle.trim() || !testBody.trim()) return;
      setSaving(true);
      try {
        const res = await apiRequest<{ deliveries: Array<{ channel: string; status: string; providerName: string }> }>(
          '/api/v1/admin/ops/notifications/test-dispatch',
          {
            method: 'POST',
            body: JSON.stringify({
              title: testTitle.trim(),
              body: testBody.trim(),
              ...(testTargetUserPublicId.trim() ? { targetUserPublicId: testTargetUserPublicId.trim() } : {}),
            }),
          }
        );
        const summary = res.data.deliveries.map((d) => `${d.channel}: ${d.status}`).join(' · ');
        toast({ type: 'info', title: 'Test dispatch completed', description: summary });
        loadNotifications();
      } catch (err) {
        toast({ type: 'error', title: 'Test dispatch failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const deliveryCols: ColumnDef<DeliveryAuditRow>[] = [
      { key: 'event', header: 'Event', render: (r) => <span className="font-mono text-xs font-semibold">{r.eventType}</span> },
      { key: 'channel', header: 'Channel', render: (r) => <StatusBadge status={r.channel} /> },
      { key: 'provider', header: 'Provider', render: (r) => <span className="text-xs text-slate-700">{r.providerName}</span> },
      { key: 'recipient', header: 'Recipient', render: (r) => <span className="font-mono text-xs text-slate-600">{r.recipientMasked || '—'}</span> },
      { key: 'status', header: 'Gateway Status', render: (r) => <StatusBadge status={r.deliveryStatus} /> },
      {
        key: 'receipt',
        header: 'Receipt / Error',
        render: (r) => (
          <span className="text-xs text-slate-600">
            {r.providerMessageId ? (
              <span className="font-mono text-emerald-700">{r.providerMessageId}</span>
            ) : r.errorMessage ? (
              <span className="text-red-700">{r.errorCode ? `${r.errorCode}: ` : ''}{r.errorMessage}</span>
            ) : (
              '—'
            )}
          </span>
        ),
      },
      { key: 'time', header: 'Attempted', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.attemptedAt)}</span> },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Notifications & Communications Center</h1>
            <p className="text-xs text-slate-500">
              In-app operational inbox with deep links plus verified Push, Email, and SMS gateway audit logs
            </p>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <Button variant="secondary" size="sm" onClick={handleMarkAllRead} loading={saving}>
                <CheckCheck className="h-3.5 w-3.5" />
                Mark All Read ({unreadCount})
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={loadNotifications} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        <Tabs
          active={notifTab}
          onChange={(t) => setNotifTab(t as 'inbox' | 'deliveries')}
          tabs={[
            { id: 'inbox', label: 'Notification Inbox', count: unreadCount },
            ...(hasPermission('support:read')
              ? [{ id: 'deliveries', label: 'Delivery Audit & Providers', count: deliveryLogs.length }]
              : []),
          ]}
        />

        {notifTab === 'inbox' && (
          <div className="space-y-4">
            <Card>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-52">
                  <Select
                    label="Category"
                    value={notifCategory}
                    onChange={(e) => setNotifCategory(e.target.value)}
                    options={[
                      { value: 'ALL', label: 'All Categories' },
                      { value: 'ORDER', label: 'Sell Orders' },
                      { value: 'OFFER', label: 'Price Offers' },
                      { value: 'KYC', label: 'KYC Updates' },
                      { value: 'LOGISTICS', label: 'Logistics & Shipments' },
                      { value: 'INSPECTION', label: 'Inspections' },
                      { value: 'PURCHASE', label: 'Purchases' },
                      { value: 'PAYMENT', label: 'Payments' },
                      { value: 'DOCUMENTS', label: 'Documents' },
                      { value: 'SUPPORT', label: 'Support Desk' },
                      { value: 'ACCOUNT', label: 'Account & Security' },
                      { value: 'SECURITY_ALERT', label: 'Security Alerts' },
                    ]}
                  />
                </div>
                <label className="flex items-center gap-2 pb-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifUnreadOnly}
                    onChange={(e) => setNotifUnreadOnly(e.target.checked)}
                  />
                  Unread Only
                </label>
              </div>
            </Card>

            <Card>
              {notifications.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">No notifications matching filter criteria.</div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {notifications.map((n) => {
                    const isUnread = n.isRead === false || n.isRead === 0;
                    const canOpenLink = Boolean(
                      (n.referenceType === 'sell_orders' && n.referenceId && onOpenOrder) ||
                        (n.referenceType && ['seller_kyc', 'shipments', 'documents', 'payments', 'support_tickets'].includes(n.referenceType) && onNavigate)
                    );
                    return (
                      <div key={n.publicId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Bell className={`h-3.5 w-3.5 ${isUnread ? 'text-blue-600' : 'text-slate-400'}`} />
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            {isUnread && <StatusBadge status="NEW" />}
                            {n.eventType && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{n.eventType}</span>}
                          </div>
                          <p className="mt-1 text-slate-600">{n.body}</p>
                          <p className="mt-0.5 text-slate-400">
                            {n.category} {n.deepLink ? `· ${n.deepLink}` : ''} · {formatDateTime(n.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {canOpenLink && (
                            <Button variant="secondary" size="sm" onClick={() => handleOpenDeepLink(n)}>
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open
                            </Button>
                          )}
                          {isUnread && (
                            <Button variant="secondary" size="sm" onClick={() => handleMarkRead(n.publicId)}>
                              <Check className="h-3.5 w-3.5" />
                              Mark Read
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        )}

        {notifTab === 'deliveries' && (
          <div className="space-y-4">
            {providerStatus && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4 text-xs">
                <Card title="In-App Inbox">
                  <p className="font-mono text-slate-700">{providerStatus.inApp.provider}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <StatusBadge status={providerStatus.inApp.enabled ? 'ACTIVE' : 'INACTIVE'} />
                  </div>
                </Card>
                <Card title="FCM Push">
                  <p className="font-mono text-slate-700">{providerStatus.push.provider}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <StatusBadge status={providerStatus.push.configured ? 'VERIFIED' : 'UNCONFIGURED'} />
                    <span className="text-slate-500">{providerStatus.push.enabled ? 'Enabled' : 'Disabled'}</span>
                  </div>
                </Card>
                <Card title="Email Gateway">
                  <p className="font-mono text-slate-700">{providerStatus.email.provider}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <StatusBadge status={providerStatus.email.configured ? 'VERIFIED' : 'UNCONFIGURED'} />
                    <span className="text-slate-500">{providerStatus.email.enabled ? 'Enabled' : 'Disabled'}</span>
                  </div>
                </Card>
                <Card title="SMS Gateway">
                  <p className="font-mono text-slate-700">{providerStatus.sms.provider}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <StatusBadge status={providerStatus.sms.configured ? 'VERIFIED' : 'UNCONFIGURED'} />
                    <span className="text-slate-500">{providerStatus.sms.enabled ? 'Enabled' : 'Disabled'}</span>
                  </div>
                </Card>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded border border-slate-200 bg-white p-3">
                <p className="text-slate-500">Verified Delivered</p>
                <p className="mt-1 font-mono text-lg font-semibold text-emerald-700">{deliverySummary.DELIVERED || 0}</p>
              </div>
              <div className="rounded border border-slate-200 bg-white p-3">
                <p className="text-slate-500">Gateway Failed</p>
                <p className="mt-1 font-mono text-lg font-semibold text-red-700">{deliverySummary.FAILED || 0}</p>
              </div>
              <div className="rounded border border-slate-200 bg-white p-3">
                <p className="text-slate-500">Rejected Invalid Token</p>
                <p className="mt-1 font-mono text-lg font-semibold text-amber-700">{deliverySummary.REJECTED_INVALID_TOKEN || 0}</p>
              </div>
              <div className="rounded border border-slate-200 bg-white p-3">
                <p className="text-slate-500">Skipped Unconfigured</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-700">{deliverySummary.SKIPPED_UNCONFIGURED || 0}</p>
              </div>
            </div>

            {hasPermission('admin:settings') && (
              <Card title="Send Truthful Multi-Channel Test Dispatch" subtitle="Records exact provider receipts or configuration gaps without synthetic success">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    label="Title"
                    value={testTitle}
                    onChange={(e) => setTestTitle(e.target.value)}
                  />
                  <Input
                    label="Message Body"
                    value={testBody}
                    onChange={(e) => setTestBody(e.target.value)}
                  />
                  <Input
                    label="Target User ID (Optional)"
                    placeholder="Defaults to your admin account"
                    value={testTargetUserPublicId}
                    onChange={(e) => setTestTargetUserPublicId(e.target.value)}
                  />
                </div>
                <div className="mt-3">
                  <Button size="sm" onClick={handleTestDispatch} loading={saving}>
                    <Send className="h-3.5 w-3.5" />
                    Dispatch Test Notification
                  </Button>
                </div>
              </Card>
            )}

            <Card
              title="Delivery Attempts Ledger"
              actions={
                <div className="flex items-center gap-2">
                  <select
                    value={deliveryChannelFilter}
                    onChange={(e) => setDeliveryChannelFilter(e.target.value)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">All Channels</option>
                    <option value="IN_APP">IN APP</option>
                    <option value="PUSH">FCM PUSH</option>
                    <option value="EMAIL">EMAIL</option>
                    <option value="SMS">SMS</option>
                  </select>
                  <select
                    value={deliveryStatusFilter}
                    onChange={(e) => setDeliveryStatusFilter(e.target.value)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="DELIVERED">DELIVERED</option>
                    <option value="FAILED">FAILED</option>
                    <option value="REJECTED_INVALID_TOKEN">REJECTED INVALID TOKEN</option>
                    <option value="SKIPPED_UNCONFIGURED">SKIPPED UNCONFIGURED</option>
                  </select>
                </div>
              }
            >
              <DataTable
                columns={deliveryCols}
                data={deliveryLogs}
                loading={loading}
                rowKey={(r) => r.publicId}
                emptyTitle="No notification deliveries logged yet"
              />
            </Card>
          </div>
        )}
      </div>
    );
  }

  // SUPPORT SECTION
  if (section === 'support') {
    const openTicket = async (tktPublicId: string) => {
      const res = await apiRequest<typeof ticketDetail>(`/api/v1/admin/ops/support/${tktPublicId}`);
      setTicketDetail(res.data);
      setReplyStatus(res.data?.ticket.status || 'IN_PROGRESS');
      setResolutionDraft(res.data?.ticket.resolutionNotes || '');
      setPriorityDraft((res.data?.ticket.priority as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT') || 'MEDIUM');
      setAssignDraft(res.data?.ticket.assignedAdminPublicId || '');
    };

    const handleReply = async () => {
      if (!ticketDetail || !replyBody.trim()) return;
      setSaving(true);
      try {
        await apiRequest(`/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}/reply`, {
          method: 'POST',
          body: JSON.stringify({
            messageBody: replyBody.trim(),
            isInternalNote: replyInternal,
            nextStatus: replyStatus,
            ...(resolutionDraft.trim() ? { resolutionNotes: resolutionDraft.trim() } : {}),
          }),
        });
        toast({ type: 'success', title: 'Support response recorded' });
        setReplyBody('');
        openTicket(ticketDetail.ticket.publicId);
        loadTickets();
      } catch (err) {
        toast({ type: 'error', title: 'Failed to reply', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleAssignTicket = async (assignedAdminPublicId: string) => {
      if (!ticketDetail) return;
      setSaving(true);
      try {
        await apiRequest(`/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}/assign`, {
          method: 'PATCH',
          body: JSON.stringify({ assignedAdminPublicId: assignedAdminPublicId || null }),
        });
        toast({ type: 'success', title: assignedAdminPublicId ? 'Staff assigned to ticket' : 'Staff unassigned' });
        openTicket(ticketDetail.ticket.publicId);
        loadTickets();
      } catch (err) {
        toast({ type: 'error', title: 'Assignment failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleUpdateTicketMeta = async () => {
      if (!ticketDetail) return;
      setSaving(true);
      try {
        await apiRequest(`/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: replyStatus,
            priority: priorityDraft,
            resolutionNotes: resolutionDraft.trim(),
          }),
        });
        toast({ type: 'success', title: 'Ticket details & resolution saved' });
        openTicket(ticketDetail.ticket.publicId);
        loadTickets();
      } catch (err) {
        toast({ type: 'error', title: 'Update failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleUploadAttachment = async (file: File | null) => {
      if (!ticketDetail || !file) return;
      setUploadingAttachment(true);
      try {
        const fd = new FormData();
        fd.append('file', file);
        await apiRequest(`/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}/attachments`, {
          method: 'POST',
          body: fd,
        });
        toast({ type: 'success', title: `Attached ${file.name}` });
        openTicket(ticketDetail.ticket.publicId);
        loadTickets();
      } catch (err) {
        toast({ type: 'error', title: 'Upload failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setUploadingAttachment(false);
      }
    };

    const openTicketsCount = tickets.filter((t) => t.status === 'OPEN' || t.status === 'WAITING_SELLER').length;
    const inProgressCount = tickets.filter((t) => t.status === 'IN_PROGRESS').length;
    const resolvedCount = tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length;

    const tktCols: ColumnDef<SupportTicketRow>[] = [
      { key: 'num', header: 'Ticket #', render: (r) => <span className="font-mono text-xs font-semibold">{r.ticketNumber}</span> },
      {
        key: 'subj',
        header: 'Subject & Seller',
        render: (r) => (
          <div>
            <p className="font-medium text-slate-900">{r.subject}</p>
            <p className="text-[11px] text-slate-500">
              {r.sellerName || r.requesterMobile || 'Seller'}
              {r.orderNumber ? ` · Order ${r.orderNumber}` : ''}
              {Number(r.attachmentCount || 0) > 0 ? ` · ${r.attachmentCount} file(s)` : ''}
            </p>
          </div>
        ),
      },
      { key: 'cat', header: 'Category', render: (r) => <span className="text-xs">{r.category.replaceAll('_', ' ')}</span> },
      { key: 'prio', header: 'Priority', render: (r) => <StatusBadge status={r.priority} /> },
      {
        key: 'staff',
        header: 'Assigned Staff',
        render: (r) => <span className="text-xs text-slate-600">{r.assignedEmployeeCode || 'Unassigned'}</span>,
      },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      { key: 'upd', header: 'Updated', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.updatedAt)}</span> },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Seller Support Desk</h1>
            <p className="text-xs text-slate-500">
              Controlled seller–staff communication, order-linked disputes, attachments, staff assignment, and resolution tracking
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={loadTickets} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded border border-slate-200 bg-white p-3">
            <p className="text-slate-500">Loaded Tickets</p>
            <p className="mt-1 font-mono text-lg font-semibold text-slate-900">{tickets.length}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-3">
            <p className="text-slate-500">Needs Response</p>
            <p className="mt-1 font-mono text-lg font-semibold text-amber-700">{openTicketsCount}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-3">
            <p className="text-slate-500">In Progress</p>
            <p className="mt-1 font-mono text-lg font-semibold text-blue-700">{inProgressCount}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-3">
            <p className="text-slate-500">Resolved / Closed</p>
            <p className="mt-1 font-mono text-lg font-semibold text-emerald-700">{resolvedCount}</p>
          </div>
        </div>

        <Card>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Input
              label="Search Tickets"
              placeholder="Ticket #, subject, seller, order #"
              value={supportSearch}
              onChange={(e) => setSupportSearch(e.target.value)}
            />
            <Select
              label="Category"
              value={supportCategoryFilter}
              onChange={(e) => setSupportCategoryFilter(e.target.value)}
              options={SUPPORT_CATEGORY_OPTIONS}
            />
            <Select
              label="Status"
              value={supportStatusFilter}
              onChange={(e) => setSupportStatusFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'OPEN', label: 'OPEN' },
                { value: 'IN_PROGRESS', label: 'IN PROGRESS' },
                { value: 'WAITING_SELLER', label: 'WAITING SELLER' },
                { value: 'RESOLVED', label: 'RESOLVED' },
                { value: 'CLOSED', label: 'CLOSED' },
              ]}
            />
            <Select
              label="Priority"
              value={supportPriorityFilter}
              onChange={(e) => setSupportPriorityFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Priorities' },
                { value: 'URGENT', label: 'URGENT' },
                { value: 'HIGH', label: 'HIGH' },
                { value: 'MEDIUM', label: 'MEDIUM' },
                { value: 'LOW', label: 'LOW' },
              ]}
            />
          </div>
        </Card>

        <Card className="overflow-hidden p-0!">
          <DataTable
            columns={tktCols}
            data={tickets}
            loading={loading}
            rowKey={(r) => r.publicId}
            onRowClick={(r) => openTicket(r.publicId)}
            emptyTitle="No support tickets matching filter criteria"
            emptyDescription="Seller inquiries and staff-assigned threads will appear here."
          />
        </Card>

        <Drawer
          open={Boolean(ticketDetail)}
          onClose={() => setTicketDetail(null)}
          title={ticketDetail ? `${ticketDetail.ticket.ticketNumber}: ${ticketDetail.ticket.subject}` : 'Ticket'}
          subtitle={
            ticketDetail
              ? `${ticketDetail.ticket.sellerName || ticketDetail.ticket.requesterMobile} · ${ticketDetail.ticket.category}`
              : undefined
          }
        >
          {ticketDetail && (
            <div className="space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={ticketDetail.ticket.status} />
                  <StatusBadge status={ticketDetail.ticket.priority} />
                  {ticketDetail.ticket.orderNumber && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                      Order: {ticketDetail.ticket.orderNumber}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {ticketDetail.ticket.orderPublicId && onOpenOrder && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenOrder(ticketDetail.ticket.orderPublicId!)}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View Order
                    </Button>
                  )}
                  {ticketDetail.ticket.sellerPublicId && onOpenSeller && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenSeller(ticketDetail.ticket.sellerPublicId!)}
                    >
                      View Seller
                    </Button>
                  )}
                </div>
              </div>

              {hasPermission('support:manage') && (
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                  <Select
                    label="Assign Staff Handler"
                    value={assignDraft}
                    onChange={(e) => {
                      setAssignDraft(e.target.value);
                      handleAssignTicket(e.target.value);
                    }}
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...staff.map((s) => ({
                        value: s.adminPublicId,
                        label: `${s.employeeCode} · ${s.designation}`,
                      })),
                    ]}
                  />
                  <Select
                    label="Priority"
                    value={priorityDraft}
                    onChange={(e) => setPriorityDraft(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')}
                    options={[
                      { value: 'LOW', label: 'LOW' },
                      { value: 'MEDIUM', label: 'MEDIUM' },
                      { value: 'HIGH', label: 'HIGH' },
                      { value: 'URGENT', label: 'URGENT' },
                    ]}
                  />
                  <div className="sm:col-span-2">
                    <Textarea
                      label="Resolution Notes"
                      rows={2}
                      placeholder="Summarize root cause, corrective action, or settlement resolution..."
                      value={resolutionDraft}
                      onChange={(e) => setResolutionDraft(e.target.value)}
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {ticketDetail.ticket.resolvedAt ? `Resolved: ${formatDateTime(ticketDetail.ticket.resolvedAt)}` : 'Not marked resolved yet'}
                      </span>
                      <Button variant="secondary" size="sm" onClick={handleUpdateTicketMeta} loading={saving}>
                        Save Priority & Resolution
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <p className="font-semibold text-slate-700">Conversation Thread ({ticketDetail.messages.length})</p>
                {ticketDetail.messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded border p-3 ${
                      m.isInternalNote ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-semibold text-slate-800">
                        {m.senderLabel} ({m.senderType}) {m.isInternalNote ? '· INTERNAL NOTE' : ''}
                      </span>
                      <span>{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-700">{m.messageBody}</p>
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {m.attachments.map((att) => (
                          <button
                            key={att.publicId}
                            type="button"
                            onClick={() =>
                              downloadAuthorizedFile(
                                `/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}/attachments/${att.filePublicId}/download`,
                                att.filename
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-slate-100"
                          >
                            <Paperclip className="h-3 w-3" />
                            {att.filename}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-700">
                    Ticket Attachments ({ticketDetail.attachments?.length || 0})
                  </p>
                  {hasPermission('support:manage') && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingAttachment ? 'Uploading...' : 'Attach Image / PDF'}
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        className="hidden"
                        disabled={uploadingAttachment}
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          handleUploadAttachment(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
                {ticketDetail.attachments && ticketDetail.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {ticketDetail.attachments.map((att) => (
                      <Button
                        key={att.publicId}
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          downloadAuthorizedFile(
                            `/api/v1/admin/ops/support/${ticketDetail.ticket.publicId}/attachments/${att.filePublicId}/download`,
                            att.filename
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        {att.filename}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400">No files attached to this ticket.</p>
                )}
              </div>

              {hasPermission('support:manage') && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <Textarea label="Reply / Internal Note" rows={3} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Select
                      label="Update Ticket Status"
                      value={replyStatus}
                      onChange={(e) => setReplyStatus(e.target.value)}
                      options={[
                        { value: 'OPEN', label: 'OPEN' },
                        { value: 'IN_PROGRESS', label: 'IN PROGRESS' },
                        { value: 'WAITING_SELLER', label: 'WAITING SELLER' },
                        { value: 'RESOLVED', label: 'RESOLVED' },
                        { value: 'CLOSED', label: 'CLOSED' },
                      ]}
                    />
                    <div className="flex items-end pb-2">
                      <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={replyInternal} onChange={(e) => setReplyInternal(e.target.checked)} />
                        Internal Staff Note Only
                      </label>
                    </div>
                  </div>
                  <Button onClick={handleReply} loading={saving}>Send Response</Button>
                </div>
              )}
            </div>
          )}
        </Drawer>
      </div>
    );
  }

  // STAFF & PERMISSIONS SECTION
  if (section === 'staff') {
    const handleCreateStaff = async () => {
      setSaving(true);
      try {
        await apiRequest('/api/v1/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            mobileNumber: staffForm.mobileNumber,
            email: staffForm.email,
            password: staffForm.password,
            employeeCode: staffForm.employeeCode,
            department: staffForm.department,
            designation: staffForm.designation,
            roleCodes: [staffForm.roleCode],
          }),
        });
        toast({ type: 'success', title: 'Admin staff member created' });
        setCreateStaffModal(false);
        setStaffForm({ mobileNumber: '', email: '', password: '', employeeCode: '', department: 'Operations', designation: 'Specialist', roleCode: 'INSPECTOR' });
        loadStaffAndRoles();
      } catch (err) {
        toast({ type: 'error', title: 'Failed to create staff', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleAssignRole = async () => {
      if (!assignRoleModal) return;
      setSaving(true);
      try {
        await apiRequest(`/api/v1/admin/users/${assignRoleModal.adminPublicId}/roles/${assignRoleCode}`, {
          method: 'POST',
        });
        toast({ type: 'success', title: `Assigned ${assignRoleCode} role` });
        setAssignRoleModal(null);
        loadStaffAndRoles();
      } catch (err) {
        toast({ type: 'error', title: 'Assignment failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const handleSaveRoleMatrix = async () => {
      setSaving(true);
      try {
        await apiRequest(`/api/v1/admin/ops/roles/${selectedRoleCode}/permissions`, {
          method: 'PUT',
          body: JSON.stringify({ permissionCodes: Array.from(rolePermsDraft) }),
        });
        toast({ type: 'success', title: `Permissions updated for ${selectedRoleCode}` });
        loadStaffAndRoles();
      } catch (err) {
        toast({ type: 'error', title: 'Matrix update failed', description: err instanceof Error ? err.message : 'Error' });
      } finally {
        setSaving(false);
      }
    };

    const staffCols: ColumnDef<StaffRow>[] = [
      { key: 'code', header: 'Employee Code', render: (r) => <span className="font-mono text-xs font-semibold">{r.employeeCode}</span> },
      { key: 'email', header: 'Email & Mobile', render: (r) => <div className="text-xs"><p className="font-medium text-slate-900">{r.email}</p><p className="font-mono text-slate-500">{r.mobileNumber}</p></div> },
      { key: 'dept', header: 'Department', render: (r) => <span className="text-xs">{r.department} · {r.designation}</span> },
      { key: 'roles', header: 'Assigned Roles', render: (r) => <div className="flex flex-wrap gap-1">{r.roles.map((rl) => <StatusBadge key={rl.code} status={rl.code} />)}</div> },
      { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.accountStatus} /> },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) => (
          <Button variant="secondary" size="sm" onClick={() => setAssignRoleModal(r)}>
            Assign Role
          </Button>
        ),
      },
    ];

    const auditCols: ColumnDef<AuditLogRow>[] = [
      { key: 'action', header: 'Action', render: (r) => <span className="font-mono text-xs font-semibold">{r.action}</span> },
      { key: 'actor', header: 'Actor Type', render: (r) => <StatusBadge status={r.actorType} /> },
      { key: 'entity', header: 'Entity', render: (r) => <span className="font-mono text-xs">{r.entityType} · {r.entityId}</span> },
      { key: 'time', header: 'Timestamp', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</span> },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Staff, Roles & RBAC Governance</h1>
            <p className="text-xs text-slate-500">Provision internal operators, enforce least-privilege RBAC matrices, and inspect audit trails</p>
          </div>
          <Button size="sm" onClick={() => setCreateStaffModal(true)}>
            <Plus className="h-3.5 w-3.5" />
            Create Staff User
          </Button>
        </div>

        <Tabs
          active={staffTab}
          onChange={(t) => setStaffTab(t as typeof staffTab)}
          tabs={[
            { id: 'users', label: 'Admin Staff Users', count: staff.length },
            { id: 'matrix', label: 'Role Permissions Matrix', count: roles.length },
            ...(hasPermission('admin:audit') ? [{ id: 'audit', label: 'Immutable Audit Logs', count: auditTotal }] : []),
          ]}
        />

        {staffTab === 'users' && (
          <Card className="overflow-hidden p-0!">
            <DataTable columns={staffCols} data={staff} loading={loading} rowKey={(r) => r.adminPublicId} />
          </Card>
        )}

        {staffTab === 'matrix' && (
          <Card
            title="Role Permissions Matrix"
            subtitle="Select a role to view and configure granular backend permission enforcement"
            actions={
              <div className="flex items-center gap-2">
                <select
                  value={selectedRoleCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setSelectedRoleCode(code);
                    const found = roles.find((r) => r.code === code);
                    setRolePermsDraft(new Set(found?.permissions || []));
                  }}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium"
                >
                  {roles.map((r) => (
                    <option key={r.code} value={r.code}>{r.name} ({r.code})</option>
                  ))}
                </select>
                {selectedRoleCode !== 'SUPER_ADMIN' && (
                  <Button size="sm" onClick={handleSaveRoleMatrix} loading={saving}>
                    <Shield className="h-3.5 w-3.5" />
                    Save Role Matrix
                  </Button>
                )}
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {permCatalog.map((p) => {
                const checked = selectedRoleCode === 'SUPER_ADMIN' || rolePermsDraft.has(p.code);
                return (
                  <label
                    key={p.code}
                    className={`flex items-start gap-2.5 rounded border p-3 cursor-pointer ${
                      checked ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={selectedRoleCode === 'SUPER_ADMIN'}
                      checked={checked}
                      onChange={() =>
                        setRolePermsDraft((prev) => {
                          const next = new Set(prev);
                          if (next.has(p.code)) next.delete(p.code);
                          else next.add(p.code);
                          return next;
                        })
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{p.code}</p>
                      <p className="text-slate-500">{p.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </Card>
        )}

        {staffTab === 'audit' && (
          <Card className="overflow-hidden p-0!">
            <DataTable columns={auditCols} data={auditLogs} rowKey={(r) => r.publicId} />
            <Pagination page={auditPage} totalPages={auditTotalPages} total={auditTotal} limit={25} onPageChange={setAuditPage} />
          </Card>
        )}

        <Modal open={createStaffModal} onClose={() => setCreateStaffModal(false)} title="Provision Admin Staff Account">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Employee Code" placeholder="EMP-FIN-02" value={staffForm.employeeCode} onChange={(e) => setStaffForm((f) => ({ ...f, employeeCode: e.target.value }))} />
            <Input label="Mobile Number" placeholder="+919800001111" value={staffForm.mobileNumber} onChange={(e) => setStaffForm((f) => ({ ...f, mobileNumber: e.target.value }))} />
            <Input label="Email" type="email" value={staffForm.email} onChange={(e) => setStaffForm((f) => ({ ...f, email: e.target.value }))} />
            <Input label="Password (min 10 chars)" type="password" value={staffForm.password} onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))} />
            <Input label="Department" value={staffForm.department} onChange={(e) => setStaffForm((f) => ({ ...f, department: e.target.value }))} />
            <Input label="Designation" value={staffForm.designation} onChange={(e) => setStaffForm((f) => ({ ...f, designation: e.target.value }))} />
            <div className="sm:col-span-2">
              <Select
                label="Initial Role"
                value={staffForm.roleCode}
                onChange={(e) => setStaffForm((f) => ({ ...f, roleCode: e.target.value }))}
                options={roles.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))}
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateStaffModal(false)}>Cancel</Button>
            <Button onClick={handleCreateStaff} loading={saving}>Create Staff Account</Button>
          </div>
        </Modal>

        <Modal open={Boolean(assignRoleModal)} onClose={() => setAssignRoleModal(null)} title="Assign Role to Staff" subtitle={assignRoleModal?.employeeCode}>
          <div className="space-y-3">
            <Select
              label="Role"
              value={assignRoleCode}
              onChange={(e) => setAssignRoleCode(e.target.value)}
              options={roles.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAssignRoleModal(null)}>Cancel</Button>
              <Button onClick={handleAssignRole} loading={saving}>Assign Role</Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // SYSTEM SETTINGS SECTION
  const handleSaveSetting = async () => {
    if (!editSetting) return;
    setSaving(true);
    try {
      let parsed: unknown = settingValStr;
      try {
        parsed = JSON.parse(settingValStr);
      } catch {
        parsed = settingValStr;
      }
      await apiRequest(`/api/v1/admin/settings/${encodeURIComponent(editSetting.settingKey)}`, {
        method: 'PUT',
        body: JSON.stringify({ value: parsed, description: settingDesc || undefined }),
      });
      toast({ type: 'success', title: `Setting ${editSetting.settingKey} saved` });
      setEditSetting(null);
      loadSettings();
    } catch (err) {
      toast({ type: 'error', title: 'Update failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const settingCols: ColumnDef<SettingRow>[] = [
    { key: 'key', header: 'Setting Key', render: (r) => <span className="font-mono text-xs font-semibold">{r.settingKey}</span> },
    { key: 'val', header: 'Configured Value', render: (r) => <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">{JSON.stringify(r.value)}</code> },
    { key: 'desc', header: 'Description', render: (r) => <span className="text-xs text-slate-600">{r.description || '—'}</span> },
    { key: 'upd', header: 'Updated', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.updatedAt)}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setEditSetting(r);
            setSettingValStr(JSON.stringify(r.value));
            setSettingDesc(r.description || '');
          }}
        >
          Configure
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Configurable Business Rules & Settings</h1>
          <p className="text-xs text-slate-500">Adjust mandatory QC checks, bulk order thresholds, KYC gates, and quote expiry windows</p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadSettings} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Card className="overflow-hidden p-0!">
        <DataTable columns={settingCols} data={settingsList} loading={loading} rowKey={(r) => r.settingKey} />
      </Card>

      <Modal open={Boolean(editSetting)} onClose={() => setEditSetting(null)} title="Update System Setting" subtitle={editSetting?.settingKey}>
        <div className="space-y-3">
          <Input label="JSON / Primitive Value" value={settingValStr} onChange={(e) => setSettingValStr(e.target.value)} hint='Examples: true, false, 72, "INR"' />
          <Input label="Description" value={settingDesc} onChange={(e) => setSettingDesc(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditSetting(null)}>Cancel</Button>
            <Button onClick={handleSaveSetting} loading={saving}>Save Rule</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
