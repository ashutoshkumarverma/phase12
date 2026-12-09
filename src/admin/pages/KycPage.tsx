import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileX2,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  Drawer,
  Input,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

interface KycQueueRow {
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
  submittedAt: string;
  verifiedAt: string | null;
  sellerPublicId: string;
  sellerName: string;
  sellerCategory: string;
  mobileNumber: string;
}

interface KycDetail {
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
  providerSummaryJson: string | null;
  rejectionReason: string | null;
  additionalInfoMessage: string | null;
  verifiedAt: string | null;
  submittedAt: string;
  sellerPublicId: string;
  sellerName: string;
  sellerCategory: string;
  dateOfBirth: string | null;
  declarationsAcceptedAt: string | null;
  mobileNumber: string;
  email: string | null;
  consentType: string;
  consentVersion: string;
  consentAccepted: number;
  consentAcceptedAt: string;
  business: {
    businessName: string;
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
  } | null;
  primaryAddress: {
    addressType: string;
    line1: string;
    line2: string | null;
    city: string;
    district: string | null;
    state: string;
    pincode: string;
  } | null;
  kycProgress: {
    currentStage: string;
    stageLabel: string;
    missingRequirements: string[];
    actionInstructions: string;
  };
  documents: Array<{
    publicId: string;
    documentType: string;
    verificationStatus: string;
    remarks: string | null;
    verifiedAt: string | null;
    filePublicId: string;
    originalFilename: string;
    mimeType: string;
    signedUrl: string;
    createdAt: string;
  }>;
  reviewHistory: Array<{
    publicId: string;
    action: string;
    previousStatus: string;
    newStatus: string;
    remarks: string | null;
    createdAt: string;
    reviewedBy: string;
  }>;
  internalNotes: Array<{
    publicId: string;
    noteBody: string;
    createdAt: string;
    authorName: string;
  }>;
}

export function KycPage({ onOpenSeller }: { onOpenSeller: (sellerPublicId: string) => void }) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [statusTab, setStatusTab] = useState('PENDING_REVIEW');
  const [sellerCategory, setSellerCategory] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [rows, setRows] = useState<KycQueueRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<KycDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [docRemarks, setDocRemarks] = useState<Record<string, string>>({});
  const [docActionId, setDocActionId] = useState<string | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (statusTab !== 'ALL') qs.set('status', statusTab);
      if (sellerCategory) qs.set('sellerCategory', sellerCategory);
      if (search) qs.set('search', search);

      const res = await apiRequest<KycQueueRow[]>(`/api/v1/admin/ops/kyc?${qs.toString()}`);
      setRows(res.data);
      const meta = res.meta as {
        total?: number;
        totalPages?: number;
        statusCounts?: Array<{ status: string; count: number }>;
      };
      setTotal(meta?.total ?? res.data.length);
      setTotalPages(meta?.totalPages ?? 1);
      const counts: Record<string, number> = {};
      for (const item of meta?.statusCounts || []) {
        counts[item.status] = item.count;
      }
      setStatusCounts(counts);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load KYC queue',
        description: err instanceof Error ? err.message : 'Server error',
      });
    } finally {
      setLoading(false);
    }
  }, [page, statusTab, sellerCategory, search, toast]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const openDetail = async (kycPublicId: string) => {
    setDetailLoading(true);
    setReason('');
    setDocRemarks({});
    try {
      const res = await apiRequest<KycDetail>(`/api/v1/admin/ops/kyc/${kycPublicId}`);
      setDetail(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Unable to open KYC record',
        description: err instanceof Error ? err.message : 'Lookup error',
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDecision = async (decision: 'VERIFIED' | 'REJECTED' | 'ADDITIONAL_INFO_REQUESTED') => {
    if (!detail) return;
    if ((decision === 'REJECTED' || decision === 'ADDITIONAL_INFO_REQUESTED') && !reason.trim()) {
      toast({
        type: 'warning',
        title: 'Reason required',
        description: 'Enter rejection reason or instructions for additional information.',
      });
      return;
    }

    setReviewSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/kyc/${detail.publicId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: reason.trim() || undefined }),
      });
      toast({ type: 'success', title: `KYC marked as ${decision.replaceAll('_', ' ')}` });
      setReason('');
      loadQueue();
      openDetail(detail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'KYC review failed',
        description: err instanceof Error ? err.message : 'Action rejected',
      });
    } finally {
      setReviewSaving(false);
    }
  };

  const handleDocumentReview = async (docPublicId: string, decision: 'VERIFIED' | 'REJECTED') => {
    if (!detail) return;
    const remarks = (docRemarks[docPublicId] || '').trim();
    if (decision === 'REJECTED' && remarks.length < 3) {
      toast({
        type: 'warning',
        title: 'Rejection note required',
        description: 'Specify why this document is rejected so the seller can re-upload.',
      });
      return;
    }

    setDocActionId(docPublicId);
    try {
      await apiRequest(`/api/v1/admin/ops/kyc/${detail.publicId}/documents/${docPublicId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks: remarks || undefined }),
      });
      toast({ type: 'success', title: `Document marked ${decision}` });
      openDetail(detail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Document review failed',
        description: err instanceof Error ? err.message : 'Unable to update document status',
      });
    } finally {
      setDocActionId(null);
    }
  };

  const handleAddNote = async () => {
    if (!detail || !noteBody.trim()) return;
    setNoteSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/kyc/${detail.publicId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteBody: noteBody.trim() }),
      });
      setNoteBody('');
      toast({ type: 'success', title: 'KYC internal note saved' });
      openDetail(detail.publicId);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to save note',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setNoteSaving(false);
    }
  };

  const columns: ColumnDef<KycQueueRow>[] = [
    {
      key: 'publicId',
      header: 'KYC ID',
      render: (r) => <span className="font-mono text-xs text-slate-700">{r.publicId}</span>,
    },
    {
      key: 'sellerName',
      header: 'Seller',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.sellerName}</p>
          <p className="font-mono text-xs text-slate-500">{r.mobileNumber}</p>
        </div>
      ),
    },
    {
      key: 'sellerCategory',
      header: 'Category',
      render: (r) => <StatusBadge status={r.sellerCategory} />,
    },
    {
      key: 'kycMethod',
      header: 'Provider & Method',
      render: (r) => (
        <div className="space-y-1 text-xs">
          <p className="font-medium text-slate-800">{r.kycMethod.replaceAll('_', ' ')}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {r.providerStatus && <StatusBadge status={r.providerStatus} />}
            {r.manualFallbackUsed === 1 && <StatusBadge status="MANUAL_FALLBACK" />}
          </div>
          <p className="font-mono text-slate-500">{r.verificationReference}</p>
        </div>
      ),
    },
    {
      key: 'masked',
      header: 'Masked IDs',
      render: (r) => (
        <div className="font-mono text-xs text-slate-600">
          {r.aadhaarLast4Masked ? `UID: ${r.aadhaarLast4Masked}` : 'UID: —'}
          {r.panNumberMasked ? ` · PAN: ${r.panNumberMasked}` : ''}
          {r.gstinVerified ? ` · GST: ${r.gstinVerified}` : ''}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Review Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'submittedAt',
      header: 'Submitted',
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.submittedAt)}</span>,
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
            openDetail(r.publicId);
          }}
        >
          Inspect
        </Button>
      ),
    },
  ];

  const canReview = hasPermission('kyc:review');

  const parsedProviderSummary = (() => {
    if (!detail?.providerSummaryJson) return null;
    try {
      return JSON.parse(detail.providerSummaryJson) as Record<string, unknown>;
    } catch {
      return null;
    }
  })();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">KYC Verification Dashboard</h1>
          <p className="text-xs text-slate-500">
            Review authorized KYC provider verification records, consent logs, category profiles, and private seller documents
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadQueue} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Queue
        </Button>
      </div>

      <Tabs
        active={statusTab}
        onChange={(tab) => {
          setPage(1);
          setStatusTab(tab);
        }}
        tabs={[
          { id: 'PENDING_REVIEW', label: 'Pending Review', count: statusCounts.PENDING_REVIEW ?? 0 },
          {
            id: 'ADDITIONAL_INFO_REQUESTED',
            label: 'Additional Info Requested',
            count: statusCounts.ADDITIONAL_INFO_REQUESTED ?? 0,
          },
          { id: 'VERIFIED', label: 'Verified', count: statusCounts.VERIFIED ?? 0 },
          { id: 'REJECTED', label: 'Rejected', count: statusCounts.REJECTED ?? 0 },
          { id: 'ALL', label: 'All Submissions' },
        ]}
      />

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Search Queue</label>
            <SearchInput
              value={search}
              onChange={(v) => {
                setPage(1);
                setSearch(v);
              }}
              placeholder="Search by KYC ID, reference, seller name, or mobile..."
            />
          </div>
          <Select
            label="Seller Category"
            value={sellerCategory}
            onChange={(e) => {
              setPage(1);
              setSellerCategory(e.target.value);
            }}
            options={[
              { value: '', label: 'All Categories' },
              { value: 'INDIVIDUAL', label: 'Individual' },
              { value: 'SHOP', label: 'Mobile Shop' },
              { value: 'BULK', label: 'Bulk / Wholesaler' },
            ]}
          />
        </div>
      </Card>

      <Card className="overflow-hidden p-0!">
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          rowKey={(r) => r.publicId}
          onRowClick={(r) => openDetail(r.publicId)}
          emptyTitle="No KYC submissions in this queue"
          emptyDescription="Switch tabs or adjust your search filter."
        />
        <Pagination page={page} totalPages={totalPages} total={total} limit={limit} onPageChange={setPage} />
      </Card>

      <Drawer
        open={Boolean(detail || detailLoading)}
        onClose={() => setDetail(null)}
        title={detail ? `KYC Review: ${detail.sellerName}` : 'Loading KYC Details...'}
        subtitle={detail ? `${detail.publicId} · ${detail.kycMethod.replaceAll('_', ' ')}` : undefined}
      >
        {detailLoading && !detail ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading verification record...</div>
        ) : detail ? (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={detail.status} />
                <StatusBadge status={detail.sellerCategory} />
                {detail.providerStatus && <StatusBadge status={detail.providerStatus} />}
                {detail.manualFallbackUsed === 1 && <StatusBadge status="MANUAL_FALLBACK" />}
              </div>
              <Button variant="ghost" size="sm" onClick={() => onOpenSeller(detail.sellerPublicId)}>
                Open Seller 360
              </Button>
            </div>

            {detail.providerFailureReason && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Automated Provider Diagnostic</p>
                  <p className="mt-0.5">{detail.providerFailureReason}</p>
                </div>
              </div>
            )}

            {/* Verification & Provider Summary */}
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ['Verification Reference', detail.verificationReference],
                ['Authorized Provider', detail.providerName || 'AUTHORIZED_KYC_GATEWAY'],
                ['Seller Mobile', detail.mobileNumber],
                ['Seller Email', detail.email || '—'],
                ['Date of Birth', detail.dateOfBirth || 'Not required / not provided'],
                ['Declarations Accepted', detail.declarationsAcceptedAt ? formatDateTime(detail.declarationsAcceptedAt) : 'Pending'],
                ['Aadhaar (Masked Last 4)', detail.aadhaarLast4Masked || 'Not provided'],
                ['PAN (Masked)', detail.panNumberMasked || 'Not provided'],
                ['GSTIN Verified', detail.gstinVerified || '—'],
                ['Seller Progress Stage', detail.kycProgress?.stageLabel || detail.status],
                [
                  'Consent Record',
                  `${detail.consentType} (${detail.consentVersion}) · ${detail.consentAccepted ? 'Accepted' : 'Pending'}`,
                ],
                ['Submitted At', formatDateTime(detail.submittedAt)],
                ['Verified At', formatDateTime(detail.verifiedAt)],
              ].map(([k, v]) => (
                <div key={k} className="rounded border border-slate-200 p-3">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="mt-1 font-medium text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>

            {/* Primary Address & Category Business Profile */}
            {(detail.primaryAddress || detail.business) && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {detail.primaryAddress && (
                  <div className="rounded border border-slate-200 p-3 space-y-1">
                    <p className="font-semibold text-slate-800">Primary Address ({detail.primaryAddress.addressType})</p>
                    <p className="text-slate-700">{detail.primaryAddress.line1}</p>
                    {detail.primaryAddress.line2 && <p className="text-slate-600">{detail.primaryAddress.line2}</p>}
                    <p className="text-slate-600">
                      {detail.primaryAddress.city}, {detail.primaryAddress.state} -{' '}
                      <span className="font-mono">{detail.primaryAddress.pincode}</span>
                    </p>
                  </div>
                )}
                {detail.business && (
                  <div className="rounded border border-slate-200 p-3 space-y-1">
                    <p className="font-semibold text-slate-800">
                      Business Profile ({detail.business.businessType.replaceAll('_', ' ')})
                    </p>
                    <p className="font-medium text-slate-900">{detail.business.businessName}</p>
                    {detail.business.ownerName && <p className="text-slate-600">Owner: {detail.business.ownerName}</p>}
                    {detail.business.authorizedRepName && (
                      <p className="text-slate-600">
                        Rep: {detail.business.authorizedRepName}
                        {detail.business.authorizedRepPhone ? ` (${detail.business.authorizedRepPhone})` : ''}
                      </p>
                    )}
                    <p className="text-slate-600">
                      GST: {detail.business.gstApplicable === 1 ? detail.business.gstin || 'Applicable' : 'Not Applicable'}
                    </p>
                    {(detail.business.shopLicenseNumber || detail.business.tradeRegistrationNo) && (
                      <p className="font-mono text-slate-600">
                        Reg: {detail.business.shopLicenseNumber || detail.business.tradeRegistrationNo}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Provider Response Payload */}
            {parsedProviderSummary && (
              <div className="rounded border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-600" />
                  <span>Provider Response Summary (Masked / Minimum Data)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(parsedProviderSummary).map(([k, v]) => (
                    <div key={k} className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
                      <span className="text-slate-500">{k}: </span>
                      <span className="font-mono text-slate-800">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Documents with Per-Document Verification Controls */}
            <div className="space-y-2">
              <p className="font-semibold text-slate-800">Submitted Verification Documents</p>
              {detail.documents.length === 0 ? (
                <p className="rounded border border-dashed border-slate-200 p-4 text-center text-slate-500">
                  No supporting document files uploaded by seller.
                </p>
              ) : (
                detail.documents.map((doc) => (
                  <div key={doc.publicId} className="rounded border border-slate-200 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-slate-900">{doc.documentType.replaceAll('_', ' ')}</p>
                          <StatusBadge status={doc.verificationStatus} />
                        </div>
                        <p className="mt-0.5 text-slate-500">
                          {doc.originalFilename} · {doc.mimeType}
                        </p>
                        {doc.remarks && <p className="mt-1 text-amber-800">Remark: {doc.remarks}</p>}
                      </div>
                      <a
                        href={doc.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-blue-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3 w-3" />
                        View Private File
                      </a>
                    </div>
                    {canReview && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <div className="min-w-[180px] flex-1">
                          <Input
                            placeholder="Document review note or rejection reason..."
                            value={docRemarks[doc.publicId] ?? ''}
                            onChange={(e) =>
                              setDocRemarks((prev) => ({ ...prev, [doc.publicId]: e.target.value }))
                            }
                          />
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={docActionId === doc.publicId}
                          onClick={() => handleDocumentReview(doc.publicId, 'VERIFIED')}
                        >
                          <FileCheck2 className="h-3.5 w-3.5 text-emerald-700" />
                          Verify Doc
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          loading={docActionId === doc.publicId}
                          onClick={() => handleDocumentReview(doc.publicId, 'REJECTED')}
                        >
                          <FileX2 className="h-3.5 w-3.5" />
                          Reject Doc
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Decision Form */}
            {canReview && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="font-semibold text-slate-900">Final KYC Application Decision</p>
                <Textarea
                  label="Review Reason / Correction Instructions (Required for Reject or Request Info)"
                  rows={3}
                  placeholder="Enter rejection details or specify exact corrections needed from seller..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => handleDecision('VERIFIED')} loading={reviewSaving}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve KYC
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => handleDecision('ADDITIONAL_INFO_REQUESTED')}
                    loading={reviewSaving}
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    Request Corrections
                  </Button>
                  <Button variant="danger" onClick={() => handleDecision('REJECTED')} loading={reviewSaving}>
                    <XCircle className="h-3.5 w-3.5" />
                    Reject KYC
                  </Button>
                </div>
              </div>
            )}

            {/* Review History */}
            <div className="space-y-2">
              <p className="font-semibold text-slate-800">Verification Review History</p>
              {detail.reviewHistory.length === 0 ? (
                <p className="text-slate-500">No review actions recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
                  {detail.reviewHistory.map((h) => (
                    <div key={h.publicId} className="py-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">
                          {h.action} · {h.previousStatus || 'NEW'} → {h.newStatus}
                        </span>
                        <span className="text-slate-500">{formatDateTime(h.createdAt)}</span>
                      </div>
                      <p className="text-slate-600">
                        By {h.reviewedBy}
                        {h.remarks ? ` · ${h.remarks}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Internal Notes */}
            <div className="space-y-2 border-t border-slate-200 pt-4">
              <Textarea
                label="Internal KYC Compliance Note"
                rows={2}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Add internal review note..."
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleAddNote}
                loading={noteSaving}
                disabled={!noteBody.trim()}
              >
                Save Note
              </Button>
              <div className="divide-y divide-slate-100">
                {detail.internalNotes.map((n) => (
                  <div key={n.publicId} className="py-2">
                    <p className="font-semibold text-slate-800">
                      {n.authorName} ·{' '}
                      <span className="font-normal text-slate-500">{formatDateTime(n.createdAt)}</span>
                    </p>
                    <p className="mt-0.5 text-slate-700">{n.noteBody}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
