import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { apiRequest, formatDateTime, formatInrFromPaise } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  Drawer,
  FileUploader,
  Input,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

interface InspectionRow {
  itemPublicId: string;
  orderPublicId: string;
  orderNumber: string;
  orderVersion?: number;
  devicePublicId: string;
  brandName: string;
  modelName: string;
  ramGb: number;
  storageGb: number;
  baseProcurementPricePaise?: number;
  imei1: string;
  imei2?: string | null;
  itemStatus: string;
  currentOfferPaise: number;
  sellerExpectedPricePaise?: number | null;
  declaredGrade: string;
  declaredScreen: string | null;
  declaredBody: string | null;
  declaredDisplay?: string | null;
  declaredTouch?: string | null;
  declaredBatteryCondition?: string | null;
  declaredBodyGrade?: string | null;
  declaredBackGlass?: string | null;
  declaredWaterDamage?: boolean;
  declaredRepairHistory?: string | null;
  declaredComponentChecks?: Record<string, unknown>;
  declaredBatteryPct: number | null;
  declaredPowerOn: number | null;
  declaredIcloudClear: number | null;
  inspectionPublicId: string | null;
  inspectionStage: string | null;
  actualGrade: string | null;
  actualBatteryPct: number | null;
  displayStatus: string | null;
  cameraStatus: string | null;
  networkStatus: string | null;
  verifiedImei1?: string | null;
  verifiedImei2?: string | null;
  componentResults?: Record<string, string>;
  repairHistoryNotes: string | null;
  isSuspicious: number | null;
  suspiciousReason: string | null;
  recommendedDeductionPaise: number | null;
  recommendedPricePaise: number | null;
  imeiMatched: number | null;
  lockCheckPassed: number | null;
  inspectionStatus: string | null;
  inspectionNotes: string | null;
  inspectedAt: string | null;
  sellerPhotos?: Array<{ imageType: string; filePublicId: string; signedUrl: string }>;
  inspectorPhotos?: Array<{ filePublicId: string; signedUrl: string }>;
}

interface PricingCalcResult {
  basePricePaise: number;
  deductions: Array<{ ruleKey: string; label: string; amountPaise: number }>;
  totalDeductionsPaise: number;
  recommendedFinalOfferPaise: number;
}

const QC_COMPONENTS = [
  { key: 'frontCamera', label: 'Front Camera' },
  { key: 'rearCamera', label: 'Rear Camera' },
  { key: 'speaker', label: 'Speaker' },
  { key: 'microphone', label: 'Microphone' },
  { key: 'chargingPort', label: 'Charging Port' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'bluetooth', label: 'Bluetooth' },
  { key: 'buttons', label: 'Physical Buttons' },
  { key: 'fingerprint', label: 'Fingerprint' },
  { key: 'faceId', label: 'Face ID' },
  { key: 'touch', label: 'Touch Response' },
  { key: 'backGlass', label: 'Back Glass' },
];

interface CheckpointOption {
  publicId: string;
  name: string;
  city: string;
}

export function InspectionsPage({ onOpenOrder }: { onOpenOrder: (orderPublicId: string) => void }) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState('PENDING_QC');
  const [rows, setRows] = useState<InspectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 20;

  const [checkpoints, setCheckpoints] = useState<CheckpointOption[]>([]);
  const [activeRow, setActiveRow] = useState<InspectionRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [calcResult, setCalcResult] = useState<PricingCalcResult | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);

  // QC Inspection Form State
  const [form, setForm] = useState({
    checkpointPublicId: '',
    inspectionStage: 'FINAL_QC' as 'INITIAL' | 'CHECKPOINT_PHYSICAL' | 'FINAL_QC',
    physicalGrade: 'B_GOOD' as 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED',
    displayStatus: 'ORIGINAL_INTACT',
    cameraStatus: 'ALL_LENSES_CLEAR',
    networkStatus: '5G_WIFI_BT_OK',
    batteryHealthPct: '88',
    verifiedImei1: '',
    verifiedImei2: '',
    componentResults: {} as Record<string, string>,
    repairHistoryNotes: '',
    isSuspicious: false,
    suspiciousReason: '',
    deductionInr: '0',
    recommendedInr: '0',
    imeiMatched: true,
    lockCheckPassed: true,
    status: 'PASSED' as 'PASSED' | 'FAILED' | 'REVISED_OFFER_NEEDED',
    notes: '',
    photoFileIds: [] as Array<{ publicId: string; originalFilename: string }>,
  });

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (tab !== 'ALL') qs.set('status', tab);
      const res = await apiRequest<InspectionRow[]>(`/api/v1/admin/ops/inspections?${qs.toString()}`);
      setRows(res.data);
      const meta = res.meta as { total?: number; totalPages?: number } | undefined;
      setTotal(meta?.total ?? res.data.length);
      setTotalPages(meta?.totalPages ?? 1);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load inspection queue',
        description: err instanceof Error ? err.message : 'Unable to fetch QC items',
      });
    } finally {
      setLoading(false);
    }
  }, [page, tab, toast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    apiRequest<CheckpointOption[]>('/api/v1/checkpoints')
      .then((r) => setCheckpoints(r.data))
      .catch(() => {});
  }, []);

  const openQcBench = (row: InspectionRow) => {
    setActiveRow(row);
    setCalcResult(null);
    const offerInr = Math.round((row.recommendedPricePaise ?? row.currentOfferPaise ?? 0) / 100);
    const dedInr = Math.round((row.recommendedDeductionPaise ?? 0) / 100);
    const initialComponents: Record<string, string> = {};
    for (const c of QC_COMPONENTS) {
      initialComponents[c.key] = row.componentResults?.[c.key] || 'WORKING';
    }
    setForm({
      checkpointPublicId: checkpoints[0]?.publicId || '',
      inspectionStage: row.itemStatus === 'RECEIVED' ? 'FINAL_QC' : 'CHECKPOINT_PHYSICAL',
      physicalGrade: (row.actualGrade || row.declaredGrade || 'B_GOOD') as typeof form.physicalGrade,
      displayStatus: row.displayStatus || 'ORIGINAL_INTACT',
      cameraStatus: row.cameraStatus || 'ALL_LENSES_CLEAR',
      networkStatus: row.networkStatus || '5G_WIFI_BT_OK',
      batteryHealthPct: String(row.actualBatteryPct ?? row.declaredBatteryPct ?? 85),
      verifiedImei1: row.verifiedImei1 || row.imei1,
      verifiedImei2: row.verifiedImei2 || row.imei2 || '',
      componentResults: initialComponents,
      repairHistoryNotes: row.repairHistoryNotes || '',
      isSuspicious: row.isSuspicious === 1,
      suspiciousReason: row.suspiciousReason || '',
      deductionInr: String(dedInr),
      recommendedInr: String(offerInr),
      imeiMatched: row.imeiMatched !== 0,
      lockCheckPassed: row.lockCheckPassed !== 0,
      status: (row.inspectionStatus || 'PASSED') as typeof form.status,
      notes: row.inspectionNotes || '',
      photoFileIds: [],
    });
  };

  const handleCalculateRulePrice = async () => {
    if (!activeRow) return;
    setCalcLoading(true);
    try {
      const qs = new URLSearchParams({
        physicalGrade: form.physicalGrade,
        batteryHealthPct: String(Number(form.batteryHealthPct) || 0),
        displayStatus: form.displayStatus,
        cameraStatus: form.cameraStatus,
        networkStatus: form.networkStatus,
        customDeductionPaise: String(Math.max(0, Math.round(Number(form.deductionInr || 0) * 100))),
      });
      const res = await apiRequest<PricingCalcResult>(
        `/api/v1/orders/${activeRow.orderPublicId}/items/${activeRow.itemPublicId}/final-offer-calculation?${qs.toString()}`
      );
      setCalcResult(res.data);
      setForm((f) => ({
        ...f,
        recommendedInr: String(Math.round(res.data.recommendedFinalOfferPaise / 100)),
      }));
    } catch (err) {
      toast({
        type: 'error',
        title: 'Price calculation failed',
        description: err instanceof Error ? err.message : 'Unable to compute rule deductions',
      });
    } finally {
      setCalcLoading(false);
    }
  };

  const handleSubmitQc = async () => {
    if (!activeRow) return;
    if (!form.displayStatus.trim() || !form.cameraStatus.trim() || !form.networkStatus.trim()) {
      toast({
        type: 'warning',
        title: 'Mandatory QC fields missing',
        description: 'Display, camera, and network inspection statuses are required.',
      });
      return;
    }
    if (form.isSuspicious && !form.suspiciousReason.trim()) {
      toast({
        type: 'warning',
        title: 'Suspicious reason required',
        description: 'Document why this device is flagged as suspicious.',
      });
      return;
    }

    setSaving(true);
    try {
      const existingInspectorIds = (activeRow.inspectorPhotos || []).map((p) => p.filePublicId);
      const allPhotoIds = Array.from(new Set([...existingInspectorIds, ...form.photoFileIds.map((f) => f.publicId)]));
      await apiRequest('/api/v1/admin/ops/inspections', {
        method: 'POST',
        body: JSON.stringify({
          itemPublicId: activeRow.itemPublicId,
          checkpointPublicId: form.checkpointPublicId || undefined,
          inspectionStage: form.inspectionStage,
          physicalGrade: form.physicalGrade,
          displayStatus: form.displayStatus.trim(),
          cameraStatus: form.cameraStatus.trim(),
          networkStatus: form.networkStatus.trim(),
          batteryHealthPct: Number(form.batteryHealthPct) || 0,
          verifiedImei1: form.verifiedImei1.trim() || undefined,
          verifiedImei2: form.verifiedImei2.trim() || undefined,
          componentResults: form.componentResults,
          repairHistoryNotes: form.repairHistoryNotes.trim() || undefined,
          isSuspicious: form.isSuspicious,
          suspiciousReason: form.isSuspicious ? form.suspiciousReason.trim() : undefined,
          recommendedDeductionPaise: Math.max(0, Math.round(Number(form.deductionInr || 0) * 100)),
          recommendedPricePaise: Math.max(0, Math.round(Number(form.recommendedInr || 0) * 100)),
          imeiMatched: form.imeiMatched && (!form.verifiedImei1.trim() || form.verifiedImei1.trim() === activeRow.imei1),
          lockCheckPassed: form.lockCheckPassed,
          status: form.status,
          notes: form.notes.trim() || undefined,
          inspectionPhotoFileIds: allPhotoIds,
          expectedVersion: activeRow.orderVersion,
        }),
      });
      toast({ type: 'success', title: 'QC inspection recorded' });
      setActiveRow(null);
      loadWorkspace();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Inspection submission failed',
        description: err instanceof Error ? err.message : 'Validation or precondition error',
      });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<InspectionRow>[] = [
    {
      key: 'orderNumber',
      header: 'Order / Item',
      render: (r) => (
        <div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenOrder(r.orderPublicId);
            }}
            className="font-mono text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            {r.orderNumber}
          </button>
          <p className="font-mono text-[11px] text-slate-400">{r.itemPublicId}</p>
        </div>
      ),
    },
    {
      key: 'device',
      header: 'Device Model',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {r.brandName} {r.modelName}
          </p>
          <p className="font-mono text-xs text-slate-500">IMEI: {r.imei1}</p>
        </div>
      ),
    },
    {
      key: 'grades',
      header: 'Declared vs Actual',
      render: (r) => (
        <div className="text-xs">
          <span className="text-slate-600">Declared: {r.declaredGrade}</span>
          {r.actualGrade && <p className="font-semibold text-slate-900">Actual: {r.actualGrade}</p>}
        </div>
      ),
    },
    {
      key: 'battery',
      header: 'Battery %',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {r.actualBatteryPct !== null ? `${r.actualBatteryPct}%` : r.declaredBatteryPct !== null ? `${r.declaredBatteryPct}% (est)` : '—'}
        </span>
      ),
    },
    {
      key: 'recommended',
      header: 'Offer / Recommended',
      align: 'right',
      render: (r) => (
        <div className="font-mono text-xs">
          <p>{formatInrFromPaise(r.recommendedPricePaise ?? r.currentOfferPaise)}</p>
          {Boolean(r.recommendedDeductionPaise) && (
            <p className="text-[11px] text-amber-700">-{formatInrFromPaise(r.recommendedDeductionPaise)}</p>
          )}
        </div>
      ),
    },
    {
      key: 'flags',
      header: 'Flags',
      render: (r) =>
        r.isSuspicious === 1 ? (
          <StatusBadge status="FLAGGED" />
        ) : (
          <StatusBadge status={r.inspectionStatus || r.itemStatus} />
        ),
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
            openQcBench(r);
          }}
        >
          Open QC Bench
        </Button>
      ),
    },
  ];

  const canWrite = hasPermission('inspections:write');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Device Inspection & QC Bench</h1>
          <p className="text-xs text-slate-500">
            Compare seller-declared device condition against physical checkpoint inspection results and hardware tests
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadWorkspace} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <Tabs
        active={tab}
        onChange={(next) => {
          setPage(1);
          setTab(next);
        }}
        tabs={[
          { id: 'PENDING_QC', label: 'Awaiting QC Inspection' },
          { id: 'PASSED', label: 'QC Passed' },
          { id: 'REVISED_OFFER_NEEDED', label: 'Revised Offer Needed' },
          { id: 'FAILED', label: 'QC Failed' },
          { id: 'ALL', label: 'All Inspected & Received' },
        ]}
      />

      <Card className="overflow-hidden p-0!">
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          rowKey={(r) => r.itemPublicId}
          onRowClick={openQcBench}
          emptyTitle="No devices in this QC queue"
          emptyDescription="Receive dispatched shipments at a checkpoint to populate the QC bench."
        />
        <Pagination page={page} totalPages={totalPages} total={total} limit={limit} onPageChange={setPage} />
      </Card>

      {/* Side-by-Side Inspection Comparison Drawer */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRow(null)}
        title={activeRow ? `QC Inspection: ${activeRow.brandName} ${activeRow.modelName}` : 'QC Bench'}
        subtitle={activeRow ? `IMEI ${activeRow.imei1} · Order ${activeRow.orderNumber}` : undefined}
      >
        {activeRow && (
          <div className="space-y-5 text-xs">
            {/* Side-by-Side Seller Declaration & Photos */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">Seller-Declared Condition vs Current Valuation</p>
                {activeRow.sellerExpectedPricePaise ? (
                  <span className="font-mono text-[11px] font-semibold text-blue-800">
                    Seller Ask (Indicative): {formatInrFromPaise(activeRow.sellerExpectedPricePaise)}
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <span className="text-slate-500">Declared Grade</span>
                  <p className="font-semibold text-slate-900">{activeRow.declaredGrade}</p>
                </div>
                <div>
                  <span className="text-slate-500">Display / Touch</span>
                  <p className="font-medium text-slate-800">
                    {activeRow.declaredDisplay || activeRow.declaredScreen || '—'} · {activeRow.declaredTouch || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Body / Back Glass</span>
                  <p className="font-medium text-slate-800">
                    {activeRow.declaredBodyGrade || activeRow.declaredBody || '—'} · {activeRow.declaredBackGlass || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Declared Battery</span>
                  <p className="font-mono font-medium text-slate-800">
                    {activeRow.declaredBatteryCondition || '—'}{' '}
                    {activeRow.declaredBatteryPct !== null ? `(${activeRow.declaredBatteryPct}%)` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Power / Lock / Water</span>
                  <p className="font-medium text-slate-800">
                    {activeRow.declaredPowerOn ? 'Powers On' : 'Dead'} ·{' '}
                    {activeRow.declaredIcloudClear ? 'Lock Clear' : 'Locked'}
                    {activeRow.declaredWaterDamage ? ' · WATER DMG' : ''}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Current Offer</span>
                  <p className="font-mono font-semibold text-blue-700">
                    {formatInrFromPaise(activeRow.currentOfferPaise)}
                  </p>
                </div>
              </div>

              {activeRow.declaredComponentChecks && Object.keys(activeRow.declaredComponentChecks).length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1 text-[11px] font-medium text-slate-500">Seller Component Declarations</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(activeRow.declaredComponentChecks).map(([k, v]) => (
                      <span key={k} className="rounded bg-white px-2 py-0.5 text-[11px] border border-slate-200">
                        {k}: <strong className="text-slate-800">{String(v)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeRow.sellerPhotos && activeRow.sellerPhotos.length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                    Seller Submitted Photos ({activeRow.sellerPhotos.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {activeRow.sellerPhotos.map((p) => (
                      <a
                        key={p.filePublicId}
                        href={p.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="group overflow-hidden rounded border border-slate-200 bg-white p-1 text-center hover:border-blue-500"
                      >
                        <img src={p.signedUrl} alt={p.imageType} className="h-14 w-full object-cover rounded-sm" />
                        <span className="mt-1 block truncate text-[10px] font-medium text-slate-600">{p.imageType}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {activeRow.inspectedAt && (
              <p className="text-slate-500">
                Last inspected: {formatDateTime(activeRow.inspectedAt)} · Previous status:{' '}
                <StatusBadge status={activeRow.inspectionStatus} />
              </p>
            )}

            {/* Physical IMEI Verification */}
            <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-slate-900">IMEI Physical Verification</p>
                {form.verifiedImei1.trim() && form.verifiedImei1.trim() !== activeRow.imei1 && (
                  <span className="font-semibold text-red-600">IMEI 1 MISMATCH (Declared: {activeRow.imei1})</span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={`Verified Physical IMEI 1 (Declared: ${activeRow.imei1})`}
                  value={form.verifiedImei1}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((f) => ({
                      ...f,
                      verifiedImei1: val,
                      imeiMatched: val.trim() === '' || val.trim() === activeRow.imei1,
                    }));
                  }}
                />
                <Input
                  label={`Verified Physical IMEI 2${activeRow.imei2 ? ` (Declared: ${activeRow.imei2})` : ''}`}
                  value={form.verifiedImei2}
                  onChange={(e) => setForm((f) => ({ ...f, verifiedImei2: e.target.value }))}
                  placeholder="Optional / N/A"
                />
              </div>
            </div>

            {/* Inspector QC Form */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Checkpoint"
                  value={form.checkpointPublicId}
                  onChange={(e) => setForm((f) => ({ ...f, checkpointPublicId: e.target.value }))}
                  options={[
                    { value: '', label: 'Select Checkpoint (Optional)' },
                    ...checkpoints.map((c) => ({ value: c.publicId, label: `${c.name} (${c.city})` })),
                  ]}
                />
                <Select
                  label="Inspection Stage"
                  value={form.inspectionStage}
                  onChange={(e) => setForm((f) => ({ ...f, inspectionStage: e.target.value as typeof form.inspectionStage }))}
                  options={[
                    { value: 'CHECKPOINT_PHYSICAL', label: 'Checkpoint Physical QC' },
                    { value: 'FINAL_QC', label: 'Final QC' },
                    { value: 'INITIAL', label: 'Initial Remote Check' },
                  ]}
                />
                <Select
                  label="Actual Physical Grade *"
                  value={form.physicalGrade}
                  onChange={(e) => setForm((f) => ({ ...f, physicalGrade: e.target.value as typeof form.physicalGrade }))}
                  options={[
                    { value: 'A_MINT', label: 'Grade A - Mint' },
                    { value: 'B_GOOD', label: 'Grade B - Good' },
                    { value: 'C_FAIR', label: 'Grade C - Fair' },
                    { value: 'D_DAMAGED', label: 'Grade D - Damaged' },
                    { value: 'FAILED', label: 'Failed QC' },
                  ]}
                />
                <Input
                  label="Actual Battery Health (%) *"
                  type="number"
                  min={0}
                  max={100}
                  value={form.batteryHealthPct}
                  onChange={(e) => setForm((f) => ({ ...f, batteryHealthPct: e.target.value }))}
                />
                <Input
                  label="Display Status *"
                  value={form.displayStatus}
                  onChange={(e) => setForm((f) => ({ ...f, displayStatus: e.target.value }))}
                  placeholder="e.g. ORIGINAL_INTACT / REPLACED / CRACKED"
                />
                <Input
                  label="Camera Status *"
                  value={form.cameraStatus}
                  onChange={(e) => setForm((f) => ({ ...f, cameraStatus: e.target.value }))}
                  placeholder="e.g. ALL_LENSES_CLEAR / DUST / OIS_FAULT"
                />
                <Input
                  label="Network & Connectivity Status *"
                  value={form.networkStatus}
                  onChange={(e) => setForm((f) => ({ ...f, networkStatus: e.target.value }))}
                  placeholder="e.g. 5G_WIFI_BT_OK / NO_SIM_SIGNAL"
                />
                <Select
                  label="Inspection Verdict *"
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as typeof form.status }))}
                  options={[
                    { value: 'PASSED', label: 'PASSED — Ready for Purchase' },
                    { value: 'REVISED_OFFER_NEEDED', label: 'REVISED OFFER NEEDED' },
                    { value: 'FAILED', label: 'FAILED — Reject Device' },
                  ]}
                />
                <Input
                  label="Inspector Additional Deduction (INR)"
                  type="number"
                  value={form.deductionInr}
                  onChange={(e) => {
                    const ded = Number(e.target.value || 0);
                    const base = Math.round((activeRow.currentOfferPaise || 0) / 100);
                    setForm((f) => ({
                      ...f,
                      deductionInr: e.target.value,
                      recommendedInr: String(Math.max(0, base - ded)),
                    }));
                  }}
                />
                <Input
                  label="Recommended Final Price (INR) *"
                  type="number"
                  value={form.recommendedInr}
                  onChange={(e) => setForm((f) => ({ ...f, recommendedInr: e.target.value }))}
                />
              </div>

              {/* Rule-based Price Calculation */}
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-blue-950">Rule-Based Final Valuation Engine</span>
                  <Button type="button" size="sm" variant="secondary" onClick={handleCalculateRulePrice} loading={calcLoading}>
                    Calculate From Pricing Rules
                  </Button>
                </div>
                {calcResult && (
                  <div className="space-y-1 text-[11px]">
                    <p className="font-mono text-slate-700">
                      Base Catalog Price: {formatInrFromPaise(calcResult.basePricePaise)} · Recommended Final:{' '}
                      <strong className="text-blue-900">{formatInrFromPaise(calcResult.recommendedFinalOfferPaise)}</strong>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {calcResult.deductions.map((d) => (
                        <span key={d.ruleKey} className="rounded bg-white px-2 py-0.5 border border-blue-200 font-mono">
                          {d.label}: -{formatInrFromPaise(d.amountPaise)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Granular Component Inspection Results */}
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-2">
                <p className="font-semibold text-slate-900">Component-by-Component Verification</p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {QC_COMPONENTS.map((comp) => (
                    <Select
                      key={comp.key}
                      label={comp.label}
                      value={form.componentResults[comp.key] || 'WORKING'}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          componentResults: { ...f.componentResults, [comp.key]: e.target.value },
                        }))
                      }
                      options={[
                        { value: 'WORKING', label: 'Working' },
                        { value: 'PARTIAL', label: 'Partial / Minor Issue' },
                        { value: 'FAULTY', label: 'Faulty / Replaced' },
                        { value: 'NA', label: 'N/A' },
                      ]}
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-5 rounded border border-slate-200 p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.imeiMatched}
                    onChange={(e) => setForm((f) => ({ ...f, imeiMatched: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  IMEI Physically Verified & Matched
                </label>
                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.lockCheckPassed}
                    onChange={(e) => setForm((f) => ({ ...f, lockCheckPassed: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  iCloud / FRP / MDM Lock Clear
                </label>
                <label className="flex items-center gap-2 font-medium text-red-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isSuspicious}
                    onChange={(e) => setForm((f) => ({ ...f, isSuspicious: e.target.checked }))}
                    className="h-4 w-4 rounded border-red-300 text-red-600"
                  />
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Flag as Suspicious / Tampered Device
                </label>
              </div>

              {form.isSuspicious && (
                <Input
                  label="Suspicious Flag Reason *"
                  placeholder="Describe tampering, IMEI mismatch, or blacklist evidence..."
                  value={form.suspiciousReason}
                  onChange={(e) => setForm((f) => ({ ...f, suspiciousReason: e.target.value }))}
                />
              )}

              <Textarea
                label="Repair History Notes"
                rows={2}
                placeholder="Note any third-party screen, battery, or motherboard rework..."
                value={form.repairHistoryNotes}
                onChange={(e) => setForm((f) => ({ ...f, repairHistoryNotes: e.target.value }))}
              />

              <Textarea
                label="Inspector Summary Notes"
                rows={2}
                placeholder="Overall QC comments..."
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />

              <div className="space-y-2">
                {activeRow.inspectorPhotos && activeRow.inspectorPhotos.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-slate-600">Existing Inspector QC Photos</p>
                    <div className="flex flex-wrap gap-2">
                      {activeRow.inspectorPhotos.map((p) => (
                        <a
                          key={p.filePublicId}
                          href={p.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="overflow-hidden rounded border border-slate-200 p-1 hover:border-blue-500"
                        >
                          <img src={p.signedUrl} alt="Inspector QC" className="h-14 w-14 object-cover rounded-sm" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
                <FileUploader
                  category="DEVICE_PHOTO"
                  label="Attach QC Inspection Photo"
                  onUploaded={(file) =>
                    setForm((f) => ({ ...f, photoFileIds: [...f.photoFileIds, file] }))
                  }
                />
                {form.photoFileIds.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {form.photoFileIds.map((f) => (
                      <span key={f.publicId} className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px]">
                        {f.originalFilename}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {canWrite && (
                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <Button variant="secondary" onClick={() => setActiveRow(null)}>
                    Cancel
                  </Button>
                  <Button onClick={handleSubmitQc} loading={saving}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Submit QC Inspection
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
