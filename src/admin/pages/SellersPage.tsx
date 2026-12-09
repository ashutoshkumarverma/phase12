import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserX,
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

interface SellerRow {
  publicId: string;
  fullName: string;
  businessName: string | null;
  sellerCategory: string;
  requestedCategory: string | null;
  categoryChangeStatus: string | null;
  mobileNumber: string;
  email: string | null;
  city: string | null;
  kycStatus: string;
  onboardingStatus: string;
  accountStatus: string;
  registrationDate: string;
  totalDevicesSold: number;
  totalPurchasePaise: number;
}

interface SellerDetail360 {
  profile: {
    publicId: string;
    sellerCategory: string;
    requestedCategory: string | null;
    categoryChangeStatus: string | null;
    categoryChangeReason: string | null;
    fullName: string;
    displayName: string | null;
    alternatePhone: string | null;
    panMasked: string | null;
    dateOfBirth: string | null;
    declarationsAcceptedAt: string | null;
    declarationsAccepted?: boolean;
    kycProgressStage?: string;
    onboardingStatus: string;
    kycStatus: string;
    internalRemarks: string | null;
    approvedAt: string | null;
    createdAt: string;
    updatedAt: string;
    mobileNumber: string;
    email: string | null;
    accountStatus: string;
    lastLoginAt: string | null;
  };
  business: {
    publicId: string;
    businessName: string;
    legalEntityName: string | null;
    businessType: string;
    ownerName: string | null;
    authorizedRepName: string | null;
    authorizedRepDesignation: string | null;
    authorizedRepPhone: string | null;
    businessContactPhone: string | null;
    businessContactEmail: string | null;
    gstApplicable: number;
    gstin: string | null;
    shopLicenseNumber: string | null;
    tradeRegistrationNo: string | null;
    establishedYear: number | null;
    monthlyVolumeEstimate: number | null;
    verificationStatus: string;
  } | null;
  addresses: Array<{
    publicId: string;
    addressType: string;
    line1: string;
    line2: string | null;
    landmark: string | null;
    city: string;
    district: string | null;
    state: string;
    pincode: string;
    isPrimary: number;
  }>;
  kycSubmissions: Array<{
    publicId: string;
    kycMethod: string;
    verificationReference: string;
    aadhaarLast4Masked: string | null;
    panNumberMasked: string | null;
    gstinVerified: string | null;
    status: string;
    providerName: string | null;
    providerStatus: string | null;
    providerFailureReason: string | null;
    manualFallbackUsed: number;
    rejectionReason: string | null;
    additionalInfoMessage: string | null;
    verifiedAt: string | null;
    createdAt: string;
  }>;
  sellerDocuments: Array<{
    publicId: string;
    documentType: string;
    verificationStatus: string;
    remarks: string | null;
    filePublicId: string;
    originalFilename: string;
    mimeType: string;
    signedUrl: string;
    createdAt: string;
  }>;
  bankAccounts: Array<{
    publicId: string;
    payoutMethod: string;
    accountHolderName: string;
    accountNumberMasked: string;
    upiIdMasked: string | null;
    ifscCode: string;
    bankName: string;
    branchName: string | null;
    accountType: string;
    isPrimary: number;
    verificationStatus: string;
    createdAt: string;
  }>;
  sellOrders: Array<{
    publicId: string;
    orderNumber: string;
    orderType: string;
    fulfillmentMode: string;
    status: string;
    totalDeclaredDevices: number;
    expectedTotalPaise: number;
    finalApprovedTotalPaise: number | null;
    submittedAt: string;
  }>;
  devicesSold: Array<{
    devicePublicId: string;
    brandName: string;
    modelName: string;
    ramGb: number;
    storageGb: number;
    imei1: string;
    declaredConditionGrade: string;
    status: string;
    netPayablePaise: number | null;
    purchaseNumber: string | null;
  }>;
  payments: Array<{
    publicId: string;
    paymentReference: string;
    paymentMode: string;
    amountPaise: number;
    status: string;
    paidAt: string | null;
    createdAt: string;
    purchaseNumber: string;
  }>;
  generatedDocuments: Array<{
    publicId: string;
    documentNumber: string;
    documentType: string;
    status: string;
    generatedAt: string;
  }>;
  activityTimeline: Array<{
    publicId: string;
    actorType: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  }>;
  internalNotes: Array<{
    publicId: string;
    noteBody: string;
    isPinned: number;
    createdAt: string;
    authorName: string;
  }>;
}

export function SellersPage({
  selectedSellerId,
  onClearSelectedSeller,
  onOpenOrder,
}: {
  selectedSellerId: string | null;
  onClearSelectedSeller: () => void;
  onOpenOrder: (orderPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [rows, setRows] = useState<SellerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 20;

  const [filters, setFilters] = useState({
    search: '',
    category: '',
    kycStatus: '',
    accountStatus: '',
    city: '',
    sortBy: 'createdAt',
    sortDir: 'desc' as 'asc' | 'desc',
  });

  // 360 Detail Drawer State
  const [detail, setDetail] = useState<SellerDetail360 | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');
  const [revealedBanks, setRevealedBanks] = useState<Record<string, string>>({});
  const [noteInput, setNoteInput] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  // Edit / Remarks Modal
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    displayName: '',
    alternatePhone: '',
    internalRemarks: '',
  });
  const [editSaving, setEditSaving] = useState(false);

  // Confirm Dialog for Approve / Reject / Suspend / Activate
  const [confirmAction, setConfirmAction] = useState<{
    sellerPublicId: string;
    title: string;
    message: string;
    danger?: boolean;
    payload: Record<string, unknown>;
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadSellers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sortBy: filters.sortBy,
        sortDir: filters.sortDir,
      });
      if (filters.search) qs.set('search', filters.search);
      if (filters.category) qs.set('category', filters.category);
      if (filters.kycStatus) qs.set('kycStatus', filters.kycStatus);
      if (filters.accountStatus) qs.set('accountStatus', filters.accountStatus);
      if (filters.city) qs.set('city', filters.city);

      const res = await apiRequest<SellerRow[]>(`/api/v1/admin/ops/sellers?${qs.toString()}`);
      setRows(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setTotal(meta?.total ?? res.data.length);
      setTotalPages(meta?.totalPages ?? 1);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load sellers',
        description: err instanceof Error ? err.message : 'Unable to fetch seller directory',
      });
    } finally {
      setLoading(false);
    }
  }, [page, filters, toast]);

  useEffect(() => {
    loadSellers();
  }, [loadSellers]);

  const openSeller360 = useCallback(
    async (sellerPublicId: string) => {
      setDetailLoading(true);
      setDetailTab('overview');
      setRevealedBanks({});
      try {
        const res = await apiRequest<SellerDetail360>(`/api/v1/admin/ops/sellers/${sellerPublicId}`);
        setDetail(res.data);
        setEditForm({
          fullName: res.data.profile.fullName || '',
          displayName: res.data.profile.displayName || '',
          alternatePhone: res.data.profile.alternatePhone || '',
          internalRemarks: res.data.profile.internalRemarks || '',
        });
      } catch (err) {
        toast({
          type: 'error',
          title: 'Could not open seller profile',
          description: err instanceof Error ? err.message : 'Lookup failed',
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (selectedSellerId) {
      openSeller360(selectedSellerId);
    }
  }, [selectedSellerId, openSeller360]);

  const handleSort = (colKey: string) => {
    setFilters((f) => ({
      ...f,
      sortBy: colKey,
      sortDir: f.sortBy === colKey && f.sortDir === 'desc' ? 'asc' : 'desc',
    }));
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    try {
      await apiRequest(`/api/v1/admin/ops/sellers/${confirmAction.sellerPublicId}`, {
        method: 'PATCH',
        body: JSON.stringify(confirmAction.payload),
      });
      toast({ type: 'success', title: 'Seller status updated' });
      setConfirmAction(null);
      loadSellers();
      if (detail?.profile.publicId === confirmAction.sellerPublicId) {
        openSeller360(confirmAction.sellerPublicId);
      }
    } catch (err) {
      toast({
        type: 'error',
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to update seller',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCategoryDecision = async (sellerPublicId: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await apiRequest(`/api/v1/sellers/${sellerPublicId}/category-change/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          remarks: decision === 'APPROVED' ? 'Approved via Admin 360 profile' : 'Rejected via Admin 360 profile',
        }),
      });
      toast({ type: 'success', title: `Category request ${decision.toLowerCase()}` });
      loadSellers();
      openSeller360(sellerPublicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Category review failed',
        description: err instanceof Error ? err.message : 'Permission or validation error',
      });
    }
  };

  const handleRevealBank = async (sellerPublicId: string, bankPublicId: string) => {
    try {
      const res = await apiRequest<{ accountNumber: string }>(
        `/api/v1/admin/ops/sellers/${sellerPublicId}/bank-accounts/${bankPublicId}/reveal`
      );
      setRevealedBanks((prev) => ({ ...prev, [bankPublicId]: res.data.accountNumber }));
      toast({ type: 'info', title: 'Bank account unmasked', description: 'Access recorded in audit log' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Reveal denied',
        description: err instanceof Error ? err.message : 'Requires payments:manage permission',
      });
    }
  };

  const handleAddNote = async () => {
    if (!detail || !noteInput.trim()) return;
    setNoteSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/sellers/${detail.profile.publicId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteBody: noteInput.trim(), isPinned: false }),
      });
      setNoteInput('');
      toast({ type: 'success', title: 'Internal note added' });
      openSeller360(detail.profile.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to save note',
        description: err instanceof Error ? err.message : 'Error saving note',
      });
    } finally {
      setNoteSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!detail) return;
    setEditSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/sellers/${detail.profile.publicId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName || undefined,
          displayName: editForm.displayName || undefined,
          alternatePhone: editForm.alternatePhone || undefined,
          internalRemarks: editForm.internalRemarks,
        }),
      });
      toast({ type: 'success', title: 'Seller details updated' });
      setEditOpen(false);
      loadSellers();
      openSeller360(detail.profile.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to save changes',
      });
    } finally {
      setEditSaving(false);
    }
  };

  const columns: ColumnDef<SellerRow>[] = [
    {
      key: 'publicId',
      header: 'Seller ID',
      render: (r) => <span className="font-mono text-xs text-slate-700">{r.publicId}</span>,
    },
    {
      key: 'fullName',
      header: 'Name / Business',
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.fullName}</p>
          {r.businessName && <p className="text-xs text-slate-500">{r.businessName}</p>}
        </div>
      ),
    },
    {
      key: 'sellerCategory',
      header: 'Category',
      render: (r) => (
        <div>
          <StatusBadge status={r.sellerCategory} />
          {r.categoryChangeStatus === 'PENDING' && (
            <p className="mt-1 text-[11px] font-medium text-amber-700">Upgrade → {r.requestedCategory}</p>
          )}
        </div>
      ),
    },
    {
      key: 'mobileNumber',
      header: 'Mobile Number',
      render: (r) => <span className="font-mono text-xs">{r.mobileNumber}</span>,
    },
    {
      key: 'city',
      header: 'City',
      render: (r) => <span>{r.city || '—'}</span>,
    },
    {
      key: 'kycStatus',
      header: 'KYC Status',
      render: (r) => <StatusBadge status={r.kycStatus} />,
    },
    {
      key: 'createdAt',
      header: 'Registered',
      sortable: true,
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.registrationDate)}</span>,
    },
    {
      key: 'devicesSold',
      header: 'Devices Sold',
      sortable: true,
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{r.totalDevicesSold}</span>,
    },
    {
      key: 'purchaseAmount',
      header: 'Purchase Value',
      sortable: true,
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{formatInrFromPaise(r.totalPurchasePaise)}</span>,
    },
    {
      key: 'accountStatus',
      header: 'Account',
      render: (r) => <StatusBadge status={r.accountStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="sm" onClick={() => openSeller360(r.publicId)}>
            View 360
          </Button>
        </div>
      ),
    },
  ];

  const canManage = hasPermission('sellers:manage');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Seller Management</h1>
          <p className="text-xs text-slate-500">
            Directory of individual sellers, mobile shop partners, and bulk wholesalers with full 360-degree audit history
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasPermission('reports:read') && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadAuthorizedCsv('/api/v1/admin/ops/reports/export?dataset=sellers', 'sellers-export.csv')}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={loadSellers} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Search Seller</label>
            <SearchInput
              value={filters.search}
              onChange={(val) => {
                setPage(1);
                setFilters((f) => ({ ...f, search: val }));
              }}
              placeholder="Search by Seller ID, name, business name, or mobile..."
            />
          </div>
          <Select
            label="Category"
            value={filters.category}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, category: e.target.value }));
            }}
            options={[
              { value: '', label: 'All Categories' },
              { value: 'INDIVIDUAL', label: 'Individual' },
              { value: 'SHOP', label: 'Mobile Shop' },
              { value: 'BULK', label: 'Bulk / Wholesaler' },
            ]}
          />
          <Select
            label="KYC Status"
            value={filters.kycStatus}
            onChange={(e) => {
              setPage(1);
              setFilters((f) => ({ ...f, kycStatus: e.target.value }));
            }}
            options={[
              { value: '', label: 'All KYC Statuses' },
              { value: 'NOT_SUBMITTED', label: 'Not Submitted' },
              { value: 'PENDING_REVIEW', label: 'Pending Review' },
              { value: 'VERIFIED', label: 'Verified' },
              { value: 'REJECTED', label: 'Rejected' },
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Account"
              value={filters.accountStatus}
              onChange={(e) => {
                setPage(1);
                setFilters((f) => ({ ...f, accountStatus: e.target.value }));
              }}
              options={[
                { value: '', label: 'All' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'SUSPENDED', label: 'Suspended' },
                { value: 'DEACTIVATED', label: 'Deactivated' },
              ]}
            />
            <Input
              label="City"
              placeholder="City"
              value={filters.city}
              onChange={(e) => {
                setPage(1);
                setFilters((f) => ({ ...f, city: e.target.value }));
              }}
            />
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden p-0!">
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          rowKey={(r) => r.publicId}
          sortBy={filters.sortBy}
          sortDir={filters.sortDir}
          onSort={handleSort}
          onRowClick={(r) => openSeller360(r.publicId)}
          emptyTitle="No sellers found"
          emptyDescription="Try clearing the search query or filter criteria."
        />
        <Pagination page={page} totalPages={totalPages} total={total} limit={limit} onPageChange={setPage} />
      </Card>

      {/* Seller 360 Drawer with 11 Tabs */}
      <Drawer
        open={Boolean(detail || detailLoading)}
        onClose={() => {
          setDetail(null);
          onClearSelectedSeller();
        }}
        title={detail ? `${detail.profile.fullName} (${detail.profile.publicId})` : 'Loading Seller Profile...'}
        subtitle={
          detail
            ? `${detail.profile.sellerCategory} · ${detail.profile.mobileNumber} · Account ${detail.profile.accountStatus}`
            : undefined
        }
      >
        {detailLoading && !detail ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading 360 seller record...</div>
        ) : detail ? (
          <div className="space-y-5">
            {/* Quick Action Bar */}
            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={detail.profile.onboardingStatus} />
                  <StatusBadge status={detail.profile.kycStatus} />
                  <StatusBadge status={detail.profile.accountStatus} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                    Edit Info / Remarks
                  </Button>
                  {detail.profile.onboardingStatus !== 'APPROVED' && (
                    <Button
                      size="sm"
                      onClick={() =>
                        setConfirmAction({
                          sellerPublicId: detail.profile.publicId,
                          title: 'Approve Seller Onboarding',
                          message: `Approve ${detail.profile.fullName} to participate in device procurement?`,
                          payload: { onboardingStatus: 'APPROVED' },
                        })
                      }
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Approve
                    </Button>
                  )}
                  {detail.profile.onboardingStatus !== 'REJECTED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setConfirmAction({
                          sellerPublicId: detail.profile.publicId,
                          title: 'Reject Seller Onboarding',
                          message: `Mark ${detail.profile.fullName} onboarding as rejected?`,
                          danger: true,
                          payload: { onboardingStatus: 'REJECTED' },
                        })
                      }
                    >
                      <UserX className="h-3.5 w-3.5" />
                      Reject
                    </Button>
                  )}
                  {detail.profile.accountStatus === 'ACTIVE' ? (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() =>
                        setConfirmAction({
                          sellerPublicId: detail.profile.publicId,
                          title: 'Suspend Seller Account',
                          message: `Suspend ${detail.profile.fullName} and revoke all active sessions immediately?`,
                          danger: true,
                          payload: { accountStatus: 'SUSPENDED' },
                        })
                      }
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Suspend
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setConfirmAction({
                          sellerPublicId: detail.profile.publicId,
                          title: 'Reactivate Seller Account',
                          message: `Restore ACTIVE account status for ${detail.profile.fullName}?`,
                          payload: { accountStatus: 'ACTIVE' },
                        })
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Activate
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Category Change Banner */}
            {detail.profile.categoryChangeStatus === 'PENDING' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <div>
                  <p className="font-semibold">
                    Category Upgrade Requested: {detail.profile.sellerCategory} → {detail.profile.requestedCategory}
                  </p>
                  <p className="mt-0.5 text-amber-700">{detail.profile.categoryChangeReason}</p>
                </div>
                {hasPermission('sellers:approve_category') && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => handleCategoryDecision(detail.profile.publicId, 'APPROVED')}>
                      Approve Upgrade
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCategoryDecision(detail.profile.publicId, 'REJECTED')}
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* 11 Tabs */}
            <Tabs
              active={detailTab}
              onChange={setDetailTab}
              tabs={[
                { id: 'overview', label: '1. Overview' },
                { id: 'personal', label: '2. Personal' },
                { id: 'business', label: '3. Business' },
                { id: 'kyc', label: '4. KYC Docs', count: detail.sellerDocuments.length },
                { id: 'bank', label: '5. Bank Details', count: detail.bankAccounts.length },
                { id: 'orders', label: '6. Sell Orders', count: detail.sellOrders.length },
                { id: 'devices', label: '7. Devices Sold', count: detail.devicesSold.length },
                { id: 'payments', label: '8. Payments', count: detail.payments.length },
                { id: 'documents', label: '9. Documents', count: detail.generatedDocuments.length },
                { id: 'timeline', label: '10. Timeline', count: detail.activityTimeline.length },
                { id: 'notes', label: '11. Internal Notes', count: detail.internalNotes.length },
              ]}
            />

            {detailTab === 'overview' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded border border-slate-200 p-3">
                    <p className="text-slate-500">Total Orders</p>
                    <p className="mt-1 font-mono text-base font-semibold text-slate-900">{detail.sellOrders.length}</p>
                  </div>
                  <div className="rounded border border-slate-200 p-3">
                    <p className="text-slate-500">Devices Registered</p>
                    <p className="mt-1 font-mono text-base font-semibold text-slate-900">{detail.devicesSold.length}</p>
                  </div>
                  <div className="rounded border border-slate-200 p-3">
                    <p className="text-slate-500">Payouts</p>
                    <p className="mt-1 font-mono text-base font-semibold text-slate-900">{detail.payments.length}</p>
                  </div>
                  <div className="rounded border border-slate-200 p-3">
                    <p className="text-slate-500">Signed Agreements</p>
                    <p className="mt-1 font-mono text-base font-semibold text-slate-900">
                      {detail.generatedDocuments.length}
                    </p>
                  </div>
                </div>
                {detail.profile.internalRemarks && (
                  <div className="rounded border border-slate-200 bg-slate-50 p-3">
                    <p className="font-semibold text-slate-700">Internal Remarks</p>
                    <p className="mt-1 text-slate-600">{detail.profile.internalRemarks}</p>
                  </div>
                )}
                <div className="rounded border border-slate-200 p-3 space-y-1.5">
                  <p className="font-semibold text-slate-800">Addresses ({detail.addresses.length})</p>
                  {detail.addresses.length === 0 ? (
                    <p className="text-slate-500">No addresses recorded.</p>
                  ) : (
                    detail.addresses.map((a) => (
                      <div key={a.publicId} className="border-t border-slate-100 pt-1.5">
                        <span className="font-semibold text-slate-700">{a.addressType}</span>
                        {a.isPrimary === 1 && <span className="ml-2 text-blue-700">(Primary)</span>}
                        <p className="text-slate-600">
                          {a.line1}
                          {a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state} - <span className="font-mono">{a.pincode}</span>
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {detailTab === 'personal' && (
              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                {[
                  ['Seller Public ID', detail.profile.publicId],
                  ['Full Name', detail.profile.fullName],
                  ['Display Name', detail.profile.displayName || '—'],
                  ['Mobile Number', detail.profile.mobileNumber],
                  ['Alternate Phone', detail.profile.alternatePhone || '—'],
                  ['Email', detail.profile.email || '—'],
                  ['Date of Birth', detail.profile.dateOfBirth || 'Not provided'],
                  ['PAN (Masked)', detail.profile.panMasked || '—'],
                  ['KYC Stage', detail.profile.kycProgressStage || detail.profile.kycStatus],
                  [
                    'Seller Declarations',
                    detail.profile.declarationsAcceptedAt
                      ? `Accepted (${formatDateTime(detail.profile.declarationsAcceptedAt)})`
                      : 'Pending acceptance',
                  ],
                  ['Registered At', formatDateTime(detail.profile.createdAt)],
                  ['Approved At', formatDateTime(detail.profile.approvedAt)],
                  ['Last Login', formatDateTime(detail.profile.lastLoginAt)],
                ].map(([label, val]) => (
                  <div key={label} className="rounded border border-slate-200 p-3">
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="mt-1 font-medium text-slate-900">{val}</dd>
                  </div>
                ))}
              </dl>
            )}

            {detailTab === 'business' && (
              <div className="text-xs">
                {!detail.business ? (
                  <p className="rounded border border-dashed border-slate-200 py-8 text-center text-slate-500">
                    Individual seller — no shop or wholesaler business profile attached.
                  </p>
                ) : (
                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      ['Business / Shop Name', detail.business.businessName],
                      ['Owner Name', detail.business.ownerName || '—'],
                      ['Authorized Representative', detail.business.authorizedRepName || '—'],
                      ['Rep Designation / Phone', [detail.business.authorizedRepDesignation, detail.business.authorizedRepPhone].filter(Boolean).join(' · ') || '—'],
                      ['Business Contact Phone', detail.business.businessContactPhone || '—'],
                      ['Business Contact Email', detail.business.businessContactEmail || '—'],
                      ['Business Type', detail.business.businessType],
                      ['GST Applicability', detail.business.gstApplicable === 1 ? 'GST Registered' : 'Not Applicable / Exempt'],
                      ['GSTIN', detail.business.gstApplicable === 1 ? detail.business.gstin || 'Pending' : 'Not Applicable'],
                      ['Shop License No', detail.business.shopLicenseNumber || '—'],
                      ['Trade Registration', detail.business.tradeRegistrationNo || '—'],
                      ['Established Year', detail.business.establishedYear ? String(detail.business.establishedYear) : '—'],
                      ['Monthly Volume Est.', detail.business.monthlyVolumeEstimate ? String(detail.business.monthlyVolumeEstimate) : '—'],
                      ['Verification Status', detail.business.verificationStatus],
                    ].map(([label, val]) => (
                      <div key={label} className="rounded border border-slate-200 p-3">
                        <dt className="text-slate-500">{label}</dt>
                        <dd className="mt-1 font-medium text-slate-900">{val}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}

            {detailTab === 'kyc' && (
              <div className="space-y-4 text-xs">
                <div className="space-y-2">
                  <p className="font-semibold text-slate-800">KYC Submissions</p>
                  {detail.kycSubmissions.length === 0 ? (
                    <p className="text-slate-500">No KYC submissions yet.</p>
                  ) : (
                    detail.kycSubmissions.map((k) => (
                      <div key={k.publicId} className="rounded border border-slate-200 p-3 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{k.publicId}</span>
                          <div className="flex items-center gap-1.5">
                            {k.providerStatus && <StatusBadge status={k.providerStatus} />}
                            <StatusBadge status={k.status} />
                          </div>
                        </div>
                        <p className="text-slate-600">
                          Method: {k.kycMethod} · Provider: {k.providerName || '—'} · Ref:{' '}
                          <span className="font-mono">{k.verificationReference}</span>
                        </p>
                        <p className="text-slate-600">
                          Aadhaar Last4: <span className="font-mono">{k.aadhaarLast4Masked || '—'}</span> · PAN:{' '}
                          <span className="font-mono">{k.panNumberMasked || '—'}</span>
                        </p>
                        {k.providerFailureReason && <p className="text-amber-700">Provider Note: {k.providerFailureReason}</p>}
                        {k.rejectionReason && <p className="text-red-700">Rejection: {k.rejectionReason}</p>}
                        {k.additionalInfoMessage && <p className="text-amber-700">Info Requested: {k.additionalInfoMessage}</p>}
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <p className="font-semibold text-slate-800">Uploaded Verification Documents (Private Signed Links)</p>
                  {detail.sellerDocuments.length === 0 ? (
                    <p className="text-slate-500">No uploaded KYC documents.</p>
                  ) : (
                    detail.sellerDocuments.map((d) => (
                      <div key={d.publicId} className="flex items-center justify-between rounded border border-slate-200 p-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-slate-900">{d.documentType}</p>
                            <StatusBadge status={d.verificationStatus} />
                          </div>
                          <p className="text-slate-500">
                            {d.originalFilename} ({d.mimeType})
                          </p>
                          {d.remarks && <p className="text-amber-800">Remark: {d.remarks}</p>}
                        </div>
                        <a
                          href={d.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-blue-700 hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Private File
                        </a>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {detailTab === 'bank' && (
              <div className="space-y-3 text-xs">
                {detail.bankAccounts.length === 0 ? (
                  <p className="rounded border border-dashed border-slate-200 py-8 text-center text-slate-500">
                    No bank accounts or UPI payout handles added by seller.
                  </p>
                ) : (
                  detail.bankAccounts.map((b) => (
                    <div key={b.publicId} className="rounded border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-slate-900">
                              {b.payoutMethod === 'UPI' ? 'UPI Payout' : b.bankName}{' '}
                              {b.isPrimary === 1 ? '(Primary)' : ''}
                            </p>
                            {b.payoutMethod === 'UPI' && <StatusBadge status="UPI" />}
                          </div>
                          <p className="text-slate-500">Holder: {b.accountHolderName}</p>
                        </div>
                        <StatusBadge status={b.verificationStatus} />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <div className="font-mono text-slate-700">
                          {b.payoutMethod === 'UPI' ? (
                            <>
                              UPI ID:{' '}
                              {revealedBanks[b.publicId]
                                ? revealedBanks[b.publicId]
                                : b.upiIdMasked || b.accountNumberMasked}
                            </>
                          ) : (
                            <>
                              A/C:{' '}
                              {revealedBanks[b.publicId]
                                ? revealedBanks[b.publicId]
                                : b.accountNumberMasked}{' '}
                              · IFSC: {b.ifscCode}
                            </>
                          )}
                        </div>
                        {hasPermission('payments:manage') && !revealedBanks[b.publicId] && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleRevealBank(detail.profile.publicId, b.publicId)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Reveal Full Details (Audit Logged)
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'orders' && (
              <div className="divide-y divide-slate-100 text-xs">
                {detail.sellOrders.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">No sell orders submitted.</p>
                ) : (
                  detail.sellOrders.map((o) => (
                    <div key={o.publicId} className="flex items-center justify-between py-2.5">
                      <div>
                        <button
                          type="button"
                          onClick={() => onOpenOrder(o.publicId)}
                          className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {o.orderNumber}
                        </button>
                        <p className="text-slate-500">
                          {o.orderType} · {o.fulfillmentMode} · {o.totalDeclaredDevices} devices ·{' '}
                          {formatDateTime(o.submittedAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={o.status} />
                        <p className="mt-1 font-mono text-slate-700">
                          {formatInrFromPaise(o.finalApprovedTotalPaise ?? o.expectedTotalPaise)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'devices' && (
              <div className="divide-y divide-slate-100 text-xs">
                {detail.devicesSold.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">No devices registered by seller.</p>
                ) : (
                  detail.devicesSold.map((d) => (
                    <div key={d.devicePublicId} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-medium text-slate-900">
                          {d.brandName} {d.modelName} ({d.ramGb}/{d.storageGb}GB)
                        </p>
                        <p className="font-mono text-slate-500">
                          IMEI: {d.imei1} · Grade {d.declaredConditionGrade}
                        </p>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={d.status} />
                        {d.netPayablePaise !== null && (
                          <p className="mt-1 font-mono text-slate-700">{formatInrFromPaise(d.netPayablePaise)}</p>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'payments' && (
              <div className="divide-y divide-slate-100 text-xs">
                {detail.payments.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">No payment records.</p>
                ) : (
                  detail.payments.map((p) => (
                    <div key={p.publicId} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{p.paymentReference}</p>
                        <p className="text-slate-500">
                          Purchase {p.purchaseNumber} · {p.paymentMode} · {formatDateTime(p.paidAt || p.createdAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={p.status} />
                        <p className="mt-1 font-mono text-slate-800">{formatInrFromPaise(p.amountPaise)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'documents' && (
              <div className="divide-y divide-slate-100 text-xs">
                {detail.generatedDocuments.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">No legal purchase documents generated.</p>
                ) : (
                  detail.generatedDocuments.map((doc) => (
                    <div key={doc.publicId} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{doc.documentNumber}</p>
                        <p className="text-slate-500">
                          {doc.documentType} · {formatDateTime(doc.generatedAt)}
                        </p>
                      </div>
                      <StatusBadge status={doc.status} />
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'timeline' && (
              <div className="divide-y divide-slate-100 text-xs">
                {detail.activityTimeline.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">No activity recorded.</p>
                ) : (
                  detail.activityTimeline.map((a) => (
                    <div key={a.publicId} className="py-2">
                      <p className="font-medium text-slate-900">{a.action.replaceAll('_', ' ')}</p>
                      <p className="text-slate-500">
                        {a.actorType} · {a.entityType} ({a.entityId}) · {formatDateTime(a.createdAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'notes' && (
              <div className="space-y-4 text-xs">
                <div className="space-y-2">
                  <Textarea
                    label="Add Internal Audit Note"
                    rows={3}
                    placeholder="Document verification findings, seller risk flags, or call summary..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                  <Button size="sm" onClick={handleAddNote} loading={noteSaving} disabled={!noteInput.trim()}>
                    Save Internal Note
                  </Button>
                </div>
                <div className="divide-y divide-slate-100">
                  {detail.internalNotes.map((n) => (
                    <div key={n.publicId} className="py-2.5">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-semibold text-slate-800">{n.authorName}</span>
                        <span>{formatDateTime(n.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-slate-700">{n.noteBody}</p>
                    </div>
                  ))}
                  {detail.internalNotes.length === 0 && (
                    <p className="py-4 text-center text-slate-500">No internal notes yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Drawer>

      {/* Edit Permitted Info & Internal Remarks Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Seller Information"
        subtitle="Update permitted contact fields and internal compliance remarks"
      >
        <div className="space-y-3">
          <Input
            label="Full Name"
            value={editForm.fullName}
            onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
          />
          <Input
            label="Display Name"
            value={editForm.displayName}
            onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
          />
          <Input
            label="Alternate Phone"
            value={editForm.alternatePhone}
            onChange={(e) => setEditForm((f) => ({ ...f, alternatePhone: e.target.value }))}
          />
          <Textarea
            label="Internal Remarks"
            rows={3}
            value={editForm.internalRemarks}
            onChange={(e) => setEditForm((f) => ({ ...f, internalRemarks: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} loading={editSaving}>
              Save Changes
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirmAction}
        title={confirmAction?.title || ''}
        message={confirmAction?.message || ''}
        danger={confirmAction?.danger}
        loading={actionLoading}
      />
    </div>
  );
}
