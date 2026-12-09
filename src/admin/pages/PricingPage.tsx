import { useCallback, useEffect, useState } from 'react';
import { Calculator, Edit3, Plus, RefreshCw } from 'lucide-react';
import { apiRequest, formatDateTime, formatInrFromPaise } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  Button,
  Card,
  ColumnDef,
  DataTable,
  Input,
  Modal,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '../components/ui.tsx';

interface VariantRow {
  variantPublicId: string;
  brandPublicId: string;
  brandName: string;
  modelPublicId: string;
  modelName: string;
  ramGb: number;
  storageGb: number;
  color: string;
  baseProcurementPricePaise: number;
  marketReferencePaise: number | null;
  adminAdjustmentPaise: number;
  isActive: number;
  updatedAt: string;
}

interface PricingRuleRow {
  publicId: string;
  ruleType: string;
  ruleKey: string;
  label: string;
  deductionType: 'PERCENT' | 'FLAT_PAISE';
  deductionValue: number;
  adjustmentDirection: 'DEDUCT' | 'ADD';
  brandPublicId: string | null;
  brandName: string | null;
  modelPublicId: string | null;
  modelName: string | null;
  variantPublicId: string | null;
  storageGb: number | null;
  minBatteryPct: number | null;
  maxBatteryPct: number | null;
  factorMatchValue: string | null;
  priority: number;
  isActive: boolean;
  updatedAt: string;
}

interface PriceHistoryRow {
  publicId: string;
  targetType: string;
  targetPublicId: string;
  targetLabel: string;
  previousValue: number;
  newValue: number;
  reason: string;
  createdAt: string;
  changedBy: string;
}

interface SimulatedQuoteResult {
  variantPublicId: string;
  deviceLabel: string;
  basePricePaise: number;
  marketReferencePaise: number | null;
  gradeDeductionPaise: number;
  displayDeductionPaise: number;
  repairDeductionPaise: number;
  batteryDeductionPaise: number;
  brandModelStorageVariantDeltaPaise: number;
  marketAdjustmentPaise: number;
  adminAdjustmentPaise: number;
  estimatedPricePaise: number;
  isIndicative: boolean;
  guaranteedPurchasePrice: boolean;
  disclaimer: string;
  appliedRules: Array<{
    ruleKey: string;
    ruleType: string;
    label: string;
    direction: 'DEDUCT' | 'ADD';
    deductionPaise: number;
    signedDeltaPaise: number;
  }>;
}

const FACTOR_OPTIONS = [
  { value: 'BRAND_FACTOR', label: 'Brand Factor' },
  { value: 'MODEL_FACTOR', label: 'Model Factor' },
  { value: 'STORAGE_FACTOR', label: 'Storage Capacity Factor' },
  { value: 'VARIANT_FACTOR', label: 'Variant Factor' },
  { value: 'CONDITION_GRADE', label: 'Device Condition Grade' },
  { value: 'DISPLAY_CONDITION', label: 'Display Condition' },
  { value: 'BATTERY_DEDUCTION', label: 'Battery Health' },
  { value: 'REPAIR_HISTORY', label: 'Repair History' },
  { value: 'REPAIR_DEDUCTION', label: 'Repair / Component Fault' },
  { value: 'MARKET_REFERENCE', label: 'Market Reference' },
  { value: 'ADMIN_ADJUSTMENT', label: 'Administrative Adjustment' },
];

export function PricingPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState('variants');
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [rules, setRules] = useState<PricingRuleRow[]>([]);
  const [history, setHistory] = useState<PriceHistoryRow[]>([]);
  const [disclaimer, setDisclaimer] = useState(
    'Estimated prices are indicative only and are NOT guaranteed purchase prices.'
  );
  const [loading, setLoading] = useState(true);

  const [editVariant, setEditVariant] = useState<VariantRow | null>(null);
  const [variantInr, setVariantInr] = useState('');
  const [variantMarketInr, setVariantMarketInr] = useState('');
  const [variantAdminAdjInr, setVariantAdminAdjInr] = useState('0');
  const [variantReason, setVariantReason] = useState('');

  const [editRule, setEditRule] = useState<PricingRuleRow | null>(null);
  const [ruleValue, setRuleValue] = useState('');
  const [ruleDirection, setRuleDirection] = useState<'DEDUCT' | 'ADD'>('DEDUCT');
  const [rulePriority, setRulePriority] = useState('100');
  const [ruleActive, setRuleActive] = useState(true);
  const [ruleReason, setRuleReason] = useState('');

  const [createRuleOpen, setCreateRuleOpen] = useState(false);
  const [newRule, setNewRule] = useState({
    ruleType: 'STORAGE_FACTOR',
    ruleKey: '',
    label: '',
    deductionType: 'PERCENT' as 'PERCENT' | 'FLAT_PAISE',
    deductionValue: '5',
    adjustmentDirection: 'ADD' as 'DEDUCT' | 'ADD',
    storageGb: '',
    minBatteryPct: '',
    maxBatteryPct: '',
    factorMatchValue: '',
    priority: '100',
    reason: 'New configurable pricing factor',
  });

  const [overrideItemId, setOverrideItemId] = useState('');
  const [overrideInr, setOverrideInr] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [saving, setSaving] = useState(false);

  // Simulator state
  const [simVariantId, setSimVariantId] = useState('');
  const [simGrade, setSimGrade] = useState('A_MINT');
  const [simDisplay, setSimDisplay] = useState('ORIGINAL');
  const [simBattery, setSimBattery] = useState('92');
  const [simRepairHistory, setSimRepairHistory] = useState('');
  const [simWaterDamage, setSimWaterDamage] = useState(false);
  const [simCameraFault, setSimCameraFault] = useState(false);
  const [simNetworkFault, setSimNetworkFault] = useState(false);
  const [simResult, setSimResult] = useState<SimulatedQuoteResult | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  const loadPricing = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        variants: VariantRow[];
        rules: PricingRuleRow[];
        history: PriceHistoryRow[];
        disclaimer?: string;
      }>('/api/v1/admin/ops/pricing');
      setVariants(res.data.variants);
      setRules(res.data.rules);
      setHistory(res.data.history);
      if (res.data.disclaimer) setDisclaimer(res.data.disclaimer);
      if (!simVariantId && res.data.variants[0]) {
        setSimVariantId(res.data.variants[0].variantPublicId);
      }
    } catch (err) {
      toast({
        type: 'error',
        title: 'Failed to load pricing catalog',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, simVariantId]);

  useEffect(() => {
    loadPricing();
  }, [loadPricing]);

  const handleSaveVariantPrice = async () => {
    if (!editVariant) return;
    if (variantReason.trim().length < 4) {
      toast({ type: 'warning', title: 'Audit reason required (min 4 characters)' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/pricing/variants/${editVariant.variantPublicId}`, {
        method: 'PUT',
        body: JSON.stringify({
          newPricePaise: Math.max(0, Math.round(Number(variantInr) * 100)),
          marketReferencePaise: variantMarketInr.trim() ? Math.max(0, Math.round(Number(variantMarketInr) * 100)) : null,
          adminAdjustmentPaise: Math.round(Number(variantAdminAdjInr || 0) * 100),
          reason: variantReason.trim(),
        }),
      });
      toast({ type: 'success', title: 'Variant pricing & benchmarks updated' });
      setEditVariant(null);
      setVariantReason('');
      loadPricing();
    } catch (err) {
      toast({ type: 'error', title: 'Update failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRule = async () => {
    if (!newRule.ruleKey.trim() || !newRule.label.trim()) {
      toast({ type: 'warning', title: 'Rule key and label are required' });
      return;
    }
    setSaving(true);
    try {
      const val =
        newRule.deductionType === 'FLAT_PAISE'
          ? Math.max(0, Math.round(Number(newRule.deductionValue) * 100))
          : Math.max(0, Math.round(Number(newRule.deductionValue)));
      await apiRequest('/api/v1/admin/ops/pricing/rules', {
        method: 'POST',
        body: JSON.stringify({
          ruleType: newRule.ruleType,
          ruleKey: newRule.ruleKey.trim(),
          label: newRule.label.trim(),
          deductionType: newRule.deductionType,
          deductionValue: val,
          adjustmentDirection: newRule.adjustmentDirection,
          storageGb: newRule.storageGb ? Number(newRule.storageGb) : undefined,
          minBatteryPct: newRule.minBatteryPct ? Number(newRule.minBatteryPct) : undefined,
          maxBatteryPct: newRule.maxBatteryPct ? Number(newRule.maxBatteryPct) : undefined,
          factorMatchValue: newRule.factorMatchValue.trim() || undefined,
          priority: Number(newRule.priority || 100),
          isActive: true,
          reason: newRule.reason.trim() || 'Created 10-factor pricing rule',
        }),
      });
      toast({ type: 'success', title: 'Pricing factor rule created' });
      setCreateRuleOpen(false);
      setNewRule({
        ruleType: 'STORAGE_FACTOR',
        ruleKey: '',
        label: '',
        deductionType: 'PERCENT',
        deductionValue: '5',
        adjustmentDirection: 'ADD',
        storageGb: '',
        minBatteryPct: '',
        maxBatteryPct: '',
        factorMatchValue: '',
        priority: '100',
        reason: 'New configurable pricing factor',
      });
      loadPricing();
    } catch (err) {
      toast({ type: 'error', title: 'Create rule failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRule = async () => {
    if (!editRule) return;
    if (ruleReason.trim().length < 4) {
      toast({ type: 'warning', title: 'Audit reason required (min 4 characters)' });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/pricing/rules/${editRule.publicId}`, {
        method: 'PUT',
        body: JSON.stringify({
          deductionValue:
            editRule.deductionType === 'FLAT_PAISE'
              ? Math.max(0, Math.round(Number(ruleValue) * 100))
              : Math.max(0, Math.round(Number(ruleValue))),
          adjustmentDirection: ruleDirection,
          priority: Number(rulePriority || 100),
          isActive: ruleActive,
          reason: ruleReason.trim(),
        }),
      });
      toast({ type: 'success', title: 'Pricing rule updated' });
      setEditRule(null);
      setRuleReason('');
      loadPricing();
    } catch (err) {
      toast({ type: 'error', title: 'Update failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleManualOverride = async () => {
    if (!overrideItemId.trim() || overrideReason.trim().length < 4) {
      toast({
        type: 'warning',
        title: 'Item Public ID and audit reason required',
        description: 'Manual price overrides require a documented reason (min 4 chars).',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/pricing/items/${overrideItemId.trim()}/override`, {
        method: 'POST',
        body: JSON.stringify({
          newPricePaise: Math.max(0, Math.round(Number(overrideInr) * 100)),
          reason: overrideReason.trim(),
        }),
      });
      toast({ type: 'success', title: 'Item price overridden & logged to price history' });
      setOverrideItemId('');
      setOverrideInr('');
      setOverrideReason('');
      loadPricing();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Override failed',
        description: err instanceof Error ? err.message : 'Verify item Public ID',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSimulateQuote = async () => {
    if (!simVariantId) return;
    setSimRunning(true);
    try {
      const issues: string[] = [];
      if (simCameraFault) issues.push('CAMERA');
      if (simNetworkFault) issues.push('NETWORK');
      const res = await apiRequest<SimulatedQuoteResult>('/api/v1/admin/ops/pricing/simulate', {
        method: 'POST',
        body: JSON.stringify({
          variantPublicId: simVariantId,
          declaredConditionGrade: simGrade,
          displayCondition: simDisplay,
          batteryHealthPct: simBattery ? Number(simBattery) : undefined,
          repairHistory: simRepairHistory.trim() || undefined,
          waterDamage: simWaterDamage,
          functionalIssues: issues,
        }),
      });
      setSimResult(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Quote simulation failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSimRunning(false);
    }
  };

  const canManage = hasPermission('pricing:manage');

  const variantCols: ColumnDef<VariantRow>[] = [
    {
      key: 'model',
      header: 'Brand & Model',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {r.brandName} {r.modelName}
          </p>
          <p className="font-mono text-[11px] text-slate-400">{r.variantPublicId}</p>
        </div>
      ),
    },
    {
      key: 'spec',
      header: 'Variant',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.ramGb}GB / {r.storageGb}GB · {r.color}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Base Price',
      align: 'right',
      render: (r) => (
        <span className="font-mono font-semibold text-slate-900">{formatInrFromPaise(r.baseProcurementPricePaise)}</span>
      ),
    },
    {
      key: 'market',
      header: 'Market Ref',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600">
          {r.marketReferencePaise ? formatInrFromPaise(r.marketReferencePaise) : '—'}
        </span>
      ),
    },
    {
      key: 'adminAdj',
      header: 'Admin Adj',
      align: 'right',
      render: (r) => (
        <span
          className={`font-mono text-xs font-medium ${
            r.adminAdjustmentPaise > 0
              ? 'text-emerald-700'
              : r.adminAdjustmentPaise < 0
              ? 'text-red-700'
              : 'text-slate-400'
          }`}
        >
          {r.adminAdjustmentPaise === 0
            ? '—'
            : `${r.adminAdjustmentPaise > 0 ? '+' : ''}${formatInrFromPaise(r.adminAdjustmentPaise)}`}
        </span>
      ),
    },
    {
      key: 'updated',
      header: 'Last Updated',
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditVariant(r);
              setVariantInr(String(Math.round(r.baseProcurementPricePaise / 100)));
              setVariantMarketInr(r.marketReferencePaise ? String(Math.round(r.marketReferencePaise / 100)) : '');
              setVariantAdminAdjInr(String(Math.round((r.adminAdjustmentPaise || 0) / 100)));
              setVariantReason('');
            }}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Pricing
          </Button>
        ) : null,
    },
  ];

  const ruleCols: ColumnDef<PricingRuleRow>[] = [
    {
      key: 'type',
      header: 'Pricing Factor',
      render: (r) => <StatusBadge status={r.ruleType} />,
    },
    {
      key: 'label',
      header: 'Rule & Match Criteria',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.label}</p>
          <p className="font-mono text-[11px] text-slate-400">
            {r.ruleKey} · priority {r.priority}
            {r.factorMatchValue ? ` · match "${r.factorMatchValue}"` : ''}
            {r.storageGb ? ` · ${r.storageGb}GB` : ''}
            {r.minBatteryPct !== null || r.maxBatteryPct !== null
              ? ` · battery ${r.minBatteryPct ?? 0}-${r.maxBatteryPct ?? 100}%`
              : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Adjustment',
      align: 'right',
      render: (r) => (
        <span
          className={`font-mono font-semibold ${
            r.adjustmentDirection === 'ADD' ? 'text-emerald-700' : 'text-slate-900'
          }`}
        >
          {r.adjustmentDirection === 'ADD' ? '+' : '-'}
          {r.deductionType === 'PERCENT' ? `${r.deductionValue}%` : formatInrFromPaise(r.deductionValue)}
        </span>
      ),
    },
    {
      key: 'active',
      header: 'State',
      render: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'SUSPENDED'} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditRule(r);
              setRuleValue(
                r.deductionType === 'FLAT_PAISE' ? String(Math.round(r.deductionValue / 100)) : String(r.deductionValue)
              );
              setRuleDirection(r.adjustmentDirection || 'DEDUCT');
              setRulePriority(String(r.priority ?? 100));
              setRuleActive(Boolean(r.isActive));
              setRuleReason('');
            }}
          >
            Edit Rule
          </Button>
        ) : null,
    },
  ];

  const historyCols: ColumnDef<PriceHistoryRow>[] = [
    {
      key: 'target',
      header: 'Target',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.targetLabel}</p>
          <p className="font-mono text-[11px] text-slate-400">
            {r.targetType} · {r.targetPublicId}
          </p>
        </div>
      ),
    },
    {
      key: 'prev',
      header: 'Previous',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-500">
          {r.targetType === 'PRICING_RULE' ? String(r.previousValue) : formatInrFromPaise(r.previousValue)}
        </span>
      ),
    },
    {
      key: 'next',
      header: 'New Value',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900">
          {r.targetType === 'PRICING_RULE' ? String(r.newValue) : formatInrFromPaise(r.newValue)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Mandatory Audit Reason',
      render: (r) => <span className="text-xs text-slate-700">{r.reason}</span>,
    },
    {
      key: 'changedBy',
      header: 'Changed By',
      render: (r) => (
        <div className="text-xs">
          <p className="font-mono font-medium text-slate-900">{r.changedBy}</p>
          <p className="text-slate-500">{formatDateTime(r.createdAt)}</p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">10-Factor Pricing Engine & Valuation Rules</h1>
          <p className="text-xs text-slate-500">
            Configure Brand, Model, Storage, Variant, Condition, Display, Battery, Repair History, Market Reference & Admin Adjustments
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <Button size="sm" onClick={() => setCreateRuleOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Pricing Rule
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={loadPricing} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <strong>Indicative Valuation Policy:</strong> {disclaimer}
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'variants', label: 'Variants & Benchmarks', count: variants.length },
          { id: 'rules', label: '10-Factor Rules Matrix', count: rules.length },
          { id: 'simulator', label: 'Indicative Quote Simulator' },
          { id: 'override', label: 'Manual Item Price Override' },
          { id: 'history', label: 'Immutable Price History', count: history.length },
        ]}
      />

      {tab === 'variants' && (
        <Card className="overflow-hidden p-0!">
          <DataTable columns={variantCols} data={variants} loading={loading} rowKey={(r) => r.variantPublicId} />
        </Card>
      )}

      {tab === 'rules' && (
        <Card className="overflow-hidden p-0!">
          <DataTable columns={ruleCols} data={rules} loading={loading} rowKey={(r) => r.publicId} />
        </Card>
      )}

      {tab === 'simulator' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card
            title="Test 10-Factor Quote Calculation"
            subtitle="Evaluate how active rules, market reference, and admin adjustments combine"
          >
            <div className="space-y-3">
              <Select
                label="Brand / Model / Variant"
                value={simVariantId}
                onChange={(e) => setSimVariantId(e.target.value)}
                options={variants.map((v) => ({
                  value: v.variantPublicId,
                  label: `${v.brandName} ${v.modelName} (${v.ramGb}/${v.storageGb}GB ${v.color}) — Base ${formatInrFromPaise(
                    v.baseProcurementPricePaise
                  )}`,
                }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Device Condition Grade"
                  value={simGrade}
                  onChange={(e) => setSimGrade(e.target.value)}
                  options={[
                    { value: 'A_MINT', label: 'Grade A (Mint)' },
                    { value: 'B_GOOD', label: 'Grade B (Good)' },
                    { value: 'C_FAIR', label: 'Grade C (Fair)' },
                    { value: 'D_DAMAGED', label: 'Grade D (Damaged)' },
                  ]}
                />
                <Select
                  label="Display Condition"
                  value={simDisplay}
                  onChange={(e) => setSimDisplay(e.target.value)}
                  options={[
                    { value: 'ORIGINAL', label: 'Original OEM' },
                    { value: 'SCRATCHED', label: 'Scratched Glass' },
                    { value: 'REPLACED', label: 'Aftermarket Replaced' },
                    { value: 'CRACKED', label: 'Cracked / Broken' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Battery Health (%)"
                  type="number"
                  min={0}
                  max={100}
                  value={simBattery}
                  onChange={(e) => setSimBattery(e.target.value)}
                />
                <Input
                  label="Repair History"
                  placeholder="e.g. motherboard repair, battery replaced"
                  value={simRepairHistory}
                  onChange={(e) => setSimRepairHistory(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simWaterDamage}
                    onChange={(e) => setSimWaterDamage(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Water / Liquid Damage
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simCameraFault}
                    onChange={(e) => setSimCameraFault(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Camera Fault
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simNetworkFault}
                    onChange={(e) => setSimNetworkFault(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Network / SIM Fault
                </label>
              </div>
              <Button onClick={handleSimulateQuote} loading={simRunning}>
                <Calculator className="h-4 w-4" />
                Calculate Indicative Quote
              </Button>
            </div>
          </Card>

          <Card title="Quote Factor Breakdown" subtitle="Indicative only — subject to physical inspection">
            {!simResult ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Select device parameters and click Calculate Indicative Quote.
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium text-slate-600">{simResult.deviceLabel}</span>
                    <span className="font-semibold text-amber-700">INDICATIVE ESTIMATE</span>
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {formatInrFromPaise(simResult.estimatedPricePaise)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">{simResult.disclaimer}</p>
                </div>

                <div className="divide-y divide-slate-100">
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Base Variant Price</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatInrFromPaise(simResult.basePricePaise)}
                    </span>
                  </div>
                  {simResult.appliedRules.map((ar) => (
                    <div key={`${ar.ruleKey}-${ar.label}`} className="flex justify-between py-2">
                      <div>
                        <p className="font-medium text-slate-800">{ar.label}</p>
                        <p className="font-mono text-[10px] text-slate-400">
                          {ar.ruleType} · {ar.ruleKey}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          ar.signedDeltaPaise >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {ar.signedDeltaPaise >= 0 ? '+' : '-'}
                        {formatInrFromPaise(Math.abs(ar.signedDeltaPaise))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'override' && (
        <Card
          title="Manual Item Price Override"
          subtitle="Directly adjust an order item offer/approved price. Requires mandatory audit justification."
        >
          {!canManage ? (
            <p className="text-xs text-slate-500">You need pricing:manage permission to perform manual overrides.</p>
          ) : (
            <div className="max-w-lg space-y-3">
              <Input
                label="Order Item Public ID *"
                placeholder="e.g. soi_..."
                value={overrideItemId}
                onChange={(e) => setOverrideItemId(e.target.value)}
              />
              <Input
                label="Override Final Price (INR) *"
                type="number"
                placeholder="32000"
                value={overrideInr}
                onChange={(e) => setOverrideInr(e.target.value)}
              />
              <Textarea
                label="Mandatory Override Reason *"
                rows={3}
                placeholder="Explain approval justification or customer retention match..."
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
              />
              <Button onClick={handleManualOverride} loading={saving}>
                Apply Audited Override
              </Button>
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card className="overflow-hidden p-0!">
          <DataTable columns={historyCols} data={history} loading={loading} rowKey={(r) => r.publicId} />
        </Card>
      )}

      {/* Edit Variant Price Modal */}
      <Modal
        open={Boolean(editVariant)}
        onClose={() => setEditVariant(null)}
        title="Update Variant Base Price & Benchmarks"
        subtitle={
          editVariant
            ? `${editVariant.brandName} ${editVariant.modelName} (${editVariant.ramGb}/${editVariant.storageGb}GB)`
            : undefined
        }
      >
        <div className="space-y-3">
          <Input
            label="Base Procurement Price (INR) *"
            type="number"
            value={variantInr}
            onChange={(e) => setVariantInr(e.target.value)}
          />
          <Input
            label="Market Reference Benchmark (INR, optional)"
            type="number"
            placeholder="Leave blank to clear"
            value={variantMarketInr}
            onChange={(e) => setVariantMarketInr(e.target.value)}
          />
          <Input
            label="Administrative Adjustment (INR, signed +/-)"
            type="number"
            value={variantAdminAdjInr}
            onChange={(e) => setVariantAdminAdjInr(e.target.value)}
          />
          <Textarea
            label="Mandatory Change Reason *"
            rows={3}
            placeholder="Market resale revision or seasonal adjustment..."
            value={variantReason}
            onChange={(e) => setVariantReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditVariant(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveVariantPrice} loading={saving}>
              Update Variant Pricing
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Rule Modal */}
      <Modal
        open={Boolean(editRule)}
        onClose={() => setEditRule(null)}
        title="Edit Pricing Factor Rule"
        subtitle={editRule ? `${editRule.ruleType} · ${editRule.label}` : undefined}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={editRule?.deductionType === 'PERCENT' ? 'Value (%)' : 'Flat Amount (INR)'}
              type="number"
              value={ruleValue}
              onChange={(e) => setRuleValue(e.target.value)}
            />
            <Select
              label="Direction"
              value={ruleDirection}
              onChange={(e) => setRuleDirection(e.target.value as 'DEDUCT' | 'ADD')}
              options={[
                { value: 'DEDUCT', label: 'DEDUCT (-)' },
                { value: 'ADD', label: 'ADD (+)' },
              ]}
            />
          </div>
          <Input
            label="Priority (Lower runs earlier)"
            type="number"
            value={rulePriority}
            onChange={(e) => setRulePriority(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={ruleActive}
              onChange={(e) => setRuleActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Rule Active in Valuation Engine
          </label>
          <Textarea
            label="Mandatory Reason *"
            rows={3}
            value={ruleReason}
            onChange={(e) => setRuleReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditRule(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveRule} loading={saving}>
              Save Rule
            </Button>
          </div>
        </div>
      </Modal>

      {/* Create Rule Modal */}
      <Modal open={createRuleOpen} onClose={() => setCreateRuleOpen(false)} title="Create Pricing Factor Rule">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Pricing Factor *"
              value={newRule.ruleType}
              onChange={(e) => setNewRule((f) => ({ ...f, ruleType: e.target.value }))}
              options={FACTOR_OPTIONS}
            />
            <Input
              label="Rule Key *"
              placeholder="e.g. STORAGE_512_BONUS"
              value={newRule.ruleKey}
              onChange={(e) => setNewRule((f) => ({ ...f, ruleKey: e.target.value }))}
            />
          </div>
          <Input
            label="Rule Label *"
            placeholder="e.g. 512GB High-Storage Demand Bonus"
            value={newRule.label}
            onChange={(e) => setNewRule((f) => ({ ...f, label: e.target.value }))}
          />
          <div className="grid grid-cols-3 gap-3">
            <Select
              label="Type"
              value={newRule.deductionType}
              onChange={(e) => setNewRule((f) => ({ ...f, deductionType: e.target.value as 'PERCENT' | 'FLAT_PAISE' }))}
              options={[
                { value: 'PERCENT', label: 'Percent (%)' },
                { value: 'FLAT_PAISE', label: 'Flat INR' },
              ]}
            />
            <Input
              label={newRule.deductionType === 'PERCENT' ? 'Value (%)' : 'Amount (INR)'}
              type="number"
              value={newRule.deductionValue}
              onChange={(e) => setNewRule((f) => ({ ...f, deductionValue: e.target.value }))}
            />
            <Select
              label="Direction"
              value={newRule.adjustmentDirection}
              onChange={(e) => setNewRule((f) => ({ ...f, adjustmentDirection: e.target.value as 'DEDUCT' | 'ADD' }))}
              options={[
                { value: 'DEDUCT', label: 'DEDUCT (-)' },
                { value: 'ADD', label: 'ADD (+)' },
              ]}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Storage GB (optional)"
              type="number"
              value={newRule.storageGb}
              onChange={(e) => setNewRule((f) => ({ ...f, storageGb: e.target.value }))}
            />
            <Input
              label="Min Battery %"
              type="number"
              value={newRule.minBatteryPct}
              onChange={(e) => setNewRule((f) => ({ ...f, minBatteryPct: e.target.value }))}
            />
            <Input
              label="Max Battery %"
              type="number"
              value={newRule.maxBatteryPct}
              onChange={(e) => setNewRule((f) => ({ ...f, maxBatteryPct: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Match Value (e.g. Apple, REPLACED, WATER_DAMAGE)"
              value={newRule.factorMatchValue}
              onChange={(e) => setNewRule((f) => ({ ...f, factorMatchValue: e.target.value }))}
            />
            <Input
              label="Priority"
              type="number"
              value={newRule.priority}
              onChange={(e) => setNewRule((f) => ({ ...f, priority: e.target.value }))}
            />
          </div>
          <Input
            label="Audit Reason"
            value={newRule.reason}
            onChange={(e) => setNewRule((f) => ({ ...f, reason: e.target.value }))}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateRuleOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateRule} loading={saving}>
              Create Pricing Rule
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
