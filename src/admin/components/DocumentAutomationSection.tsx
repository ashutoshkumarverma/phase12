import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FlaskConical,
  History,
  Play,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthorizedFile,
  formatDateTime,
} from '../lib/api.ts';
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
} from './ui.tsx';

export const DOCUMENT_TYPE_OPTIONS = [
  { value: 'SELLER_DECLARATION', label: 'Seller Declaration' },
  { value: 'SELLER_INDEMNITY_VOUCHER', label: 'Seller Indemnity Voucher' },
  { value: 'SELLER_AGREEMENT', label: 'Seller Agreement & Terms' },
  { value: 'DELIVERY_CHALLAN', label: 'Delivery Challan' },
  { value: 'DEVICE_RECEIVING_REPORT', label: 'Device Receiving Report' },
  { value: 'PURCHASE_RECEIPT', label: 'Purchase Receipt' },
  { value: 'PAYMENT_RECEIPT', label: 'Payment Receipt' },
  { value: 'FINAL_TRANSACTION_STATEMENT', label: 'Final Transaction Statement' },
  { value: 'DEVICE_RETURN_ACKNOWLEDGEMENT', label: 'Device Return Acknowledgement' },
] as const;

export const WORKFLOW_STAGE_OPTIONS = [
  { value: 'PRE_PURCHASE_CONFIRMATION', label: 'Before Purchase Confirmation' },
  { value: 'DISPATCH_AUTHORIZED', label: 'When Dispatch Authorized' },
  { value: 'PHYSICAL_RECEIPT', label: 'After Physical Receipt' },
  { value: 'PRE_PURCHASE_COMPLETION', label: 'Before Purchase Completion' },
  { value: 'PURCHASE_CONFIRMED', label: 'After Confirmed Purchase' },
  { value: 'PAYMENT_RECORDED', label: 'After Payment Recorded' },
  { value: 'ORDER_COMPLETED', label: 'After Order Completed' },
  { value: 'DEVICE_RETURNED', label: 'When Device Returned' },
  { value: 'MANUAL', label: 'Manual Trigger Only' },
] as const;

const SYSTEM_FIELD_SUGGESTIONS = [
  'seller_name',
  'seller_id',
  'seller_address',
  'seller_mobile',
  'order_id',
  'purchase_date',
  'device_brand',
  'device_model',
  'device_variant',
  'imei_1',
  'imei_2',
  'serial_number',
  'device_condition',
  'quantity',
  'purchase_amount',
  'amount_in_words',
  'checkpoint_name',
  'payment_reference',
  'payment_date',
];

const DOC_TYPE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  DOCUMENT_TYPE_OPTIONS.map((o) => [o.value, o.label])
);

const STAGE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  WORKFLOW_STAGE_OPTIONS.map((o) => [o.value, o.label])
);

interface DocumentRow {
  publicId: string;
  documentNumber: string;
  documentType: string;
  status: string;
  contentHash: string;
  pdfSha256Hash?: string | null;
  qrVerificationToken?: string | null;
  templateVersion: number;
  templateVersionLabel?: string | null;
  triggerStage?: string | null;
  generatedAt: string;
  templateCode: string;
  templateTitle: string;
  sourceFormat?: string;
  sellerPublicId: string;
  sellerName: string;
  orderPublicId?: string | null;
  orderNumber: string | null;
  purchasePublicId?: string | null;
  purchaseNumber: string | null;
  paymentPublicId?: string | null;
  paymentReference?: string | null;
  signatureCount: number;
  lastSignedAt?: string | null;
}

interface TemplateRow {
  publicId: string;
  templateCode: string;
  templateName: string;
  title: string;
  documentCategory: string;
  documentType?: string;
  version: number;
  versionLabel: string;
  effectiveDate: string;
  status: string;
  sourceFormat: string;
  sourceFilePublicId: string | null;
  sourceFilename: string | null;
  applicableStage: string;
  mandatoryFields: string[];
  detectedVariables: string[];
  requiresSellerSignature: boolean;
  requiresAdminSignature: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TemplateDetail extends TemplateRow {
  bodyTemplate: string;
  fieldMapping: Record<string, string>;
  versionHistory: Array<{
    publicId: string;
    version: number;
    versionLabel: string;
    effectiveDate: string;
    status: string;
    sourceFormat: string;
    createdAt: string;
  }>;
}

interface DocumentDetail extends DocumentRow {
  requiresSellerSignature: boolean;
  requiresAdminSignature: boolean;
  renderedBody: string;
  fieldValues: Record<string, string>;
  voidReason?: string | null;
  signatures: Array<{
    publicId: string;
    signerRole: string;
    signerIdentityRef?: string | null;
    signatureMethod: string;
    signatureProvider?: string | null;
    signatureReference: string;
    consentVersion?: string | null;
    consentText?: string | null;
    documentVersion?: number | null;
    documentHash?: string | null;
    ipAddress?: string | null;
    signedAt: string;
  }>;
  versions: Array<{
    versionNumber: number;
    contentHash: string;
    createdAt: string;
  }>;
  auditTrail: Array<{
    publicId: string;
    actorType: string;
    action: string;
    afterJson: string | null;
    createdAt: string;
  }>;
}

interface GenerationRuleRow {
  ruleCode: string;
  documentType: string;
  triggerStage: string;
  isEnabled: boolean;
  autoGenerate: boolean;
  requireSignature: boolean;
  blockingBeforeNextStage: boolean;
  updatedAt: string;
}

export function DocumentAutomationSection({
  onOpenOrder,
  onOpenSeller,
}: {
  onOpenOrder?: (orderPublicId: string) => void;
  onOpenSeller?: (sellerPublicId: string) => void;
}) {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const canGenerate = hasPermission('documents:generate');
  const canRead = hasPermission('documents:read');

  const [activeTab, setActiveTab] = useState<'DOCUMENTS' | 'TEMPLATES' | 'RULES'>('DOCUMENTS');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Documents Vault State
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [docPage, setDocPage] = useState(1);
  const [docTotal, setDocTotal] = useState(0);
  const [docTotalPages, setDocTotalPages] = useState(1);
  const [docSearch, setDocSearch] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('ALL');
  const [docStatusFilter, setDocStatusFilter] = useState('ALL');

  // Templates State
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [tplTypeFilter, setTplTypeFilter] = useState('ALL');
  const [tplStatusFilter, setTplStatusFilter] = useState('ALL');

  // Rules State
  const [rules, setRules] = useState<GenerationRuleRow[]>([]);
  const [autoTriggerEnabled, setAutoTriggerEnabled] = useState(true);

  // Document Detail Drawer & QR Verification
  const [detailDrawer, setDetailDrawer] = useState<DocumentDetail | null>(null);
  const [qrVerificationResult, setQrVerificationResult] = useState<Record<string, unknown> | null>(null);

  // Sign / Void / Generate / Trigger Modals
  const [signModalDoc, setSignModalDoc] = useState<DocumentRow | null>(null);
  const [signForm, setSignForm] = useState({
    signatureMethod: 'ADMIN_DIGITAL_SIGN',
    signatureProvider: 'RECOM_DIGITAL_VAULT',
    signatureReference: 'ADMIN-AUTH-EXEC',
    consentVersion: '2026.1',
    consentText: 'I confirm verification of this document and authorize digital execution on behalf of the company.',
  });

  const [voidModalDoc, setVoidModalDoc] = useState<DocumentRow | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [genModalOpen, setGenModalOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    documentType: 'SELLER_DECLARATION',
    templateCode: '',
    sellerPublicId: '',
    orderPublicId: '',
    purchasePublicId: '',
    paymentPublicId: '',
    remarks: '',
  });

  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [triggerForm, setTriggerForm] = useState({
    stage: 'PURCHASE_CONFIRMED',
    orderPublicId: '',
    purchasePublicId: '',
    paymentPublicId: '',
    shipmentPublicId: '',
    strict: true,
    forceRegenerate: false,
  });

  // Upload Template Modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadForm, setUploadForm] = useState({
    templateCode: '',
    templateName: '',
    documentCategory: 'SELLER_DECLARATION',
    versionLabel: 'v1.0',
    effectiveDate: new Date().toISOString().slice(0, 10),
    applicableStage: 'PRE_PURCHASE_CONFIRMATION',
    status: 'ACTIVE' as 'ACTIVE' | 'DRAFT' | 'INACTIVE',
    mandatoryFieldsRaw: 'seller_name, order_id',
    requiresSellerSignature: true,
    requiresAdminSignature: false,
    bodyTemplate: '',
  });

  // Template Preview, Mapping & History Drawer
  const [tplDetail, setTplDetail] = useState<TemplateDetail | null>(null);
  const [mappingDraft, setMappingDraft] = useState<Array<{ templateVar: string; systemField: string }>>([]);
  const [tplMandatoryDraft, setTplMandatoryDraft] = useState('');
  const [tplStageDraft, setTplStageDraft] = useState('MANUAL');
  const [tplNameDraft, setTplNameDraft] = useState('');
  const [tplEffectiveDateDraft, setTplEffectiveDateDraft] = useState('');
  const [tplReqSellerSig, setTplReqSellerSig] = useState(true);
  const [tplReqAdminSig, setTplReqAdminSig] = useState(false);

  // Sample Generation Modal
  const [sampleTpl, setSampleTpl] = useState<TemplateRow | null>(null);
  const [sampleForm, setSampleForm] = useState({
    sellerPublicId: '',
    orderPublicId: '',
    purchasePublicId: '',
  });
  const [sampleResult, setSampleResult] = useState<{
    documentNumber: string;
    renderedPreview: string;
    pdfBase64: string;
    pdfSizeBytes: number;
  } | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(docPage), limit: '20' });
      if (docTypeFilter !== 'ALL') qs.set('documentType', docTypeFilter);
      if (docStatusFilter !== 'ALL') qs.set('status', docStatusFilter);
      if (docSearch.trim()) qs.set('search', docSearch.trim());

      const res = await apiRequest<DocumentRow[]>(`/api/v1/admin/ops/documents?${qs.toString()}`);
      setDocs(res.data);
      const meta = res.meta as { total?: number; totalPages?: number; templates?: TemplateRow[] };
      setDocTotal(meta?.total ?? res.data.length);
      setDocTotalPages(meta?.totalPages ?? 1);
      if (meta?.templates && templates.length === 0) {
        setTemplates(meta.templates);
      }
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load documents', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [docPage, docTypeFilter, docStatusFilter, docSearch, templates.length, toast]);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tplTypeFilter !== 'ALL') qs.set('category', tplTypeFilter);
      if (tplStatusFilter !== 'ALL') qs.set('status', tplStatusFilter);
      const res = await apiRequest<TemplateRow[]>(`/api/v1/admin/ops/documents/templates?${qs.toString()}`);
      setTemplates(res.data);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load templates', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [tplTypeFilter, tplStatusFilter, toast]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, pubSettingsRes] = await Promise.all([
        apiRequest<{ autoTriggerEnabled?: boolean; rules: GenerationRuleRow[] } | GenerationRuleRow[]>(
          '/api/v1/admin/ops/documents/rules'
        ),
        apiRequest<Record<string, unknown>>('/api/v1/settings/public').catch(() => ({ data: {} as Record<string, unknown> })),
      ]);
      if (Array.isArray(rulesRes.data)) {
        setRules(rulesRes.data);
      } else {
        setRules(rulesRes.data?.rules || []);
        if (typeof rulesRes.data?.autoTriggerEnabled === 'boolean') {
          setAutoTriggerEnabled(rulesRes.data.autoTriggerEnabled);
        }
      }
      if (pubSettingsRes.data && typeof pubSettingsRes.data['documents.auto_trigger_enabled'] === 'boolean') {
        setAutoTriggerEnabled(Boolean(pubSettingsRes.data['documents.auto_trigger_enabled']));
      }
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load stage rules', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!canRead) return;
    if (activeTab === 'DOCUMENTS') loadDocuments();
    if (activeTab === 'TEMPLATES') loadTemplates();
    if (activeTab === 'RULES') loadRules();
  }, [activeTab, canRead, loadDocuments, loadTemplates, loadRules]);

  const openDocumentDetail = async (docPublicId: string) => {
    setQrVerificationResult(null);
    try {
      const res = await apiRequest<DocumentDetail>(`/api/v1/admin/ops/documents/${docPublicId}`);
      setDetailDrawer(res.data);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to load document details', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleVerifyQr = async (token: string) => {
    try {
      const res = await apiRequest<Record<string, unknown>>(`/api/v1/documents/verify/${encodeURIComponent(token)}`);
      setQrVerificationResult(res.data);
      toast({ type: 'success', title: 'QR verification verified against ledger' });
    } catch (err) {
      toast({ type: 'error', title: 'QR verification failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleGenerateDocument = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ publicId: string; documentNumber: string }>(
        '/api/v1/admin/ops/documents/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            documentType: genForm.templateCode ? undefined : genForm.documentType,
            templateCode: genForm.templateCode || undefined,
            sellerPublicId: genForm.sellerPublicId.trim() || undefined,
            orderPublicId: genForm.orderPublicId.trim() || undefined,
            purchasePublicId: genForm.purchasePublicId.trim() || undefined,
            paymentPublicId: genForm.paymentPublicId.trim() || undefined,
            fields: genForm.remarks.trim() ? { remarks: genForm.remarks.trim() } : {},
          }),
        }
      );
      toast({ type: 'success', title: `Generated ${res.data.documentNumber}` });
      setGenModalOpen(false);
      loadDocuments();
      openDocumentDetail(res.data.publicId);
    } catch (err) {
      toast({ type: 'error', title: 'Generation blocked', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerStage = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{
        triggered: Array<{ documentNumber: string; documentType: string }>;
        skipped: string[];
        blocked: Array<{ documentType: string; reason: string }>;
      }>('/api/v1/admin/ops/documents/trigger-stage', {
        method: 'POST',
        body: JSON.stringify({
          stage: triggerForm.stage,
          orderPublicId: triggerForm.orderPublicId.trim() || undefined,
          purchasePublicId: triggerForm.purchasePublicId.trim() || undefined,
          paymentPublicId: triggerForm.paymentPublicId.trim() || undefined,
          shipmentPublicId: triggerForm.shipmentPublicId.trim() || undefined,
          strict: triggerForm.strict,
          forceRegenerate: triggerForm.forceRegenerate,
        }),
      });
      toast({
        type: 'success',
        title: `Stage triggered: ${res.data.triggered.length} generated`,
        description: res.data.skipped.length ? `Skipped: ${res.data.skipped.join(', ')}` : undefined,
      });
      setTriggerModalOpen(false);
      loadDocuments();
    } catch (err) {
      toast({ type: 'error', title: 'Stage trigger blocked', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleAdminSign = async () => {
    if (!signModalDoc) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/documents/${signModalDoc.publicId}/sign`, {
        method: 'POST',
        body: JSON.stringify(signForm),
      });
      toast({ type: 'success', title: `Signed ${signModalDoc.documentNumber}` });
      const refreshedId = signModalDoc.publicId;
      setSignModalDoc(null);
      loadDocuments();
      if (detailDrawer?.publicId === refreshedId) openDocumentDetail(refreshedId);
    } catch (err) {
      toast({ type: 'error', title: 'Signing failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleVoidDocument = async () => {
    if (!voidModalDoc) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/admin/ops/documents/${voidModalDoc.publicId}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      toast({ type: 'success', title: `${voidModalDoc.documentNumber} voided` });
      const refreshedId = voidModalDoc.publicId;
      setVoidModalDoc(null);
      setVoidReason('');
      loadDocuments();
      if (detailDrawer?.publicId === refreshedId) openDocumentDetail(refreshedId);
    } catch (err) {
      toast({ type: 'error', title: 'Void failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadTemplate = async () => {
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('templateCode', uploadForm.templateCode.trim().toUpperCase());
      fd.append('templateName', uploadForm.templateName.trim());
      fd.append('title', uploadForm.templateName.trim());
      fd.append('documentCategory', uploadForm.documentCategory);
      fd.append('versionLabel', uploadForm.versionLabel.trim() || 'v1.0');
      fd.append('effectiveDate', uploadForm.effectiveDate);
      fd.append('applicableStage', uploadForm.applicableStage);
      fd.append('status', uploadForm.status);
      fd.append('mandatoryFields', uploadForm.mandatoryFieldsRaw);
      fd.append('requiresSellerSignature', String(uploadForm.requiresSellerSignature));
      fd.append('requiresAdminSignature', String(uploadForm.requiresAdminSignature));
      if (uploadForm.bodyTemplate.trim()) {
        fd.append('bodyTemplate', uploadForm.bodyTemplate.trim());
      }
      if (uploadFile) {
        fd.append('file', uploadFile);
      }

      const res = await apiRequest<{ publicId: string; versionLabel: string }>(
        '/api/v1/admin/ops/documents/templates',
        { method: 'POST', body: fd }
      );
      toast({ type: 'success', title: `Template uploaded (${res.data.versionLabel})` });
      setUploadModalOpen(false);
      setUploadFile(null);
      setUploadForm((f) => ({ ...f, templateCode: '', templateName: '', bodyTemplate: '' }));
      loadTemplates();
    } catch (err) {
      toast({ type: 'error', title: 'Template upload failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const openTemplateDetail = async (tplPublicId: string) => {
    try {
      const res = await apiRequest<TemplateDetail>(`/api/v1/admin/ops/documents/templates/${tplPublicId}`);
      const t = res.data;
      setTplDetail(t);
      const mergedVars = Array.from(new Set([...(t.detectedVariables || []), ...Object.keys(t.fieldMapping || {})]));
      setMappingDraft(
        mergedVars.map((v) => ({
          templateVar: v,
          systemField: (t.fieldMapping || {})[v] || (SYSTEM_FIELD_SUGGESTIONS.includes(v) ? v : ''),
        }))
      );
      setTplMandatoryDraft((t.mandatoryFields || []).join(', '));
      setTplStageDraft(t.applicableStage || 'MANUAL');
      setTplNameDraft(t.templateName || t.title);
      setTplEffectiveDateDraft(t.effectiveDate || new Date().toISOString().slice(0, 10));
      setTplReqSellerSig(t.requiresSellerSignature);
      setTplReqAdminSig(t.requiresAdminSignature);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to inspect template', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleSaveTemplateMapping = async () => {
    if (!tplDetail) return;
    setSaving(true);
    try {
      const fieldMapping: Record<string, string> = {};
      for (const row of mappingDraft) {
        if (row.templateVar.trim() && row.systemField.trim()) {
          fieldMapping[row.templateVar.trim()] = row.systemField.trim();
        }
      }
      const mandatoryFields = tplMandatoryDraft
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      await apiRequest(`/api/v1/admin/ops/documents/templates/${tplDetail.publicId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          templateName: tplNameDraft.trim(),
          effectiveDate: tplEffectiveDateDraft,
          applicableStage: tplStageDraft,
          fieldMapping,
          mandatoryFields,
          requiresSellerSignature: tplReqSellerSig,
          requiresAdminSignature: tplReqAdminSig,
        }),
      });
      toast({ type: 'success', title: 'Template mapping & rules saved' });
      loadTemplates();
      openTemplateDetail(tplDetail.publicId);
    } catch (err) {
      toast({ type: 'error', title: 'Failed to save mapping', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTemplateStatus = async (tpl: TemplateRow, nextStatus: 'ACTIVE' | 'INACTIVE') => {
    try {
      await apiRequest(`/api/v1/admin/ops/documents/templates/${tpl.publicId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast({ type: 'success', title: `${tpl.templateCode} ${tpl.versionLabel} marked ${nextStatus}` });
      loadTemplates();
      if (tplDetail?.publicId === tpl.publicId) openTemplateDetail(tpl.publicId);
    } catch (err) {
      toast({ type: 'error', title: 'Status change failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleRunTestSample = async () => {
    if (!sampleTpl) return;
    setSaving(true);
    try {
      const res = await apiRequest<{
        documentNumber: string;
        renderedPreview: string;
        pdfBase64: string;
        pdfSizeBytes: number;
      }>(`/api/v1/admin/ops/documents/templates/${sampleTpl.publicId}/test-sample`, {
        method: 'POST',
        body: JSON.stringify({
          sellerPublicId: sampleForm.sellerPublicId.trim() || undefined,
          orderPublicId: sampleForm.orderPublicId.trim() || undefined,
          purchasePublicId: sampleForm.purchasePublicId.trim() || undefined,
        }),
      });
      setSampleResult(res.data);
      toast({ type: 'success', title: 'Sample PDF rendered cleanly' });
    } catch (err) {
      toast({ type: 'error', title: 'Sample test failed', description: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSaving(false);
    }
  };

  const downloadBase64Pdf = (base64: string, filename: string) => {
    const byteChars = atob(base64);
    const bytes = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleToggleRuleFlag = async (
    rule: GenerationRuleRow,
    patch: Partial<Pick<GenerationRuleRow, 'isEnabled' | 'autoGenerate' | 'requireSignature' | 'blockingBeforeNextStage' | 'triggerStage'>>
  ) => {
    try {
      await apiRequest(`/api/v1/admin/ops/documents/rules/${rule.ruleCode}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      toast({ type: 'success', title: `Updated rule ${rule.ruleCode}` });
      loadRules();
    } catch (err) {
      toast({ type: 'error', title: 'Rule update failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleToggleGlobalAutoTrigger = async () => {
    const nextVal = !autoTriggerEnabled;
    try {
      await apiRequest('/api/v1/admin/settings/documents.auto_trigger_enabled', {
        method: 'PUT',
        body: JSON.stringify({
          value: nextVal,
          description: 'Master switch for automatic stage-based legal document generation',
          isPublic: true,
        }),
      });
      setAutoTriggerEnabled(nextVal);
      toast({ type: 'success', title: `Auto document triggers ${nextVal ? 'enabled' : 'paused'}` });
    } catch (err) {
      toast({ type: 'error', title: 'Setting update failed', description: err instanceof Error ? err.message : 'Error' });
    }
  };

  // Column Definitions
  const docCols: ColumnDef<DocumentRow>[] = [
    {
      key: 'num',
      header: 'Document #',
      render: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold text-slate-900">{r.documentNumber}</span>
          <p className="text-[11px] text-slate-500">
            {r.templateCode} · {r.templateVersionLabel || `v${r.templateVersion}.0`}
          </p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Document Type',
      render: (r) => (
        <div>
          <span className="text-xs font-medium text-slate-800">{DOC_TYPE_LABEL_MAP[r.documentType] || r.documentType}</span>
          {r.triggerStage && <p className="text-[11px] text-slate-500">{STAGE_LABEL_MAP[r.triggerStage] || r.triggerStage}</p>}
        </div>
      ),
    },
    {
      key: 'seller',
      header: 'Seller',
      render: (r) =>
        onOpenSeller ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSeller(r.sellerPublicId);
            }}
            className="text-left text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            {r.sellerName}
          </button>
        ) : (
          <span className="text-xs">{r.sellerName}</span>
        ),
    },
    {
      key: 'refs',
      header: 'Transaction Refs',
      render: (r) => (
        <div className="space-y-0.5 font-mono text-xs">
          {r.orderNumber &&
            (onOpenOrder && r.orderPublicId ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenOrder(r.orderPublicId!);
                }}
                className="block text-blue-700 hover:underline cursor-pointer"
              >
                {r.orderNumber}
              </button>
            ) : (
              <span className="block">{r.orderNumber}</span>
            ))}
          {r.purchaseNumber && <span className="block text-slate-500">{r.purchaseNumber}</span>}
          {r.paymentReference && <span className="block text-emerald-700">{r.paymentReference}</span>}
          {!r.orderNumber && !r.purchaseNumber && !r.paymentReference && <span className="text-slate-400">—</span>}
        </div>
      ),
    },
    {
      key: 'sigs',
      header: 'Signatures',
      align: 'right',
      render: (r) => <span className="font-mono text-xs font-semibold">{r.signatureCount}</span>,
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'gen', header: 'Issued', render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.generatedAt)}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="secondary" size="sm" onClick={() => openDocumentDetail(r.publicId)}>
            <Eye className="h-3.5 w-3.5" />
            View
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadAuthorizedFile(`/api/v1/documents/${r.publicId}/pdf`, `${r.documentNumber}.pdf`)}
          >
            <Download className="h-3.5 w-3.5" />
            PDF
          </Button>
          {r.status !== 'SIGNED' && r.status !== 'VOID' && (
            <Button variant="secondary" size="sm" onClick={() => setSignModalDoc(r)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Sign
            </Button>
          )}
        </div>
      ),
    },
  ];

  const tplCols: ColumnDef<TemplateRow>[] = [
    {
      key: 'name',
      header: 'Template & Code',
      render: (t) => (
        <div>
          <p className="text-xs font-semibold text-slate-900">{t.templateName || t.title}</p>
          <p className="font-mono text-[11px] text-slate-500">{t.templateCode}</p>
        </div>
      ),
    },
    {
      key: 'cat',
      header: 'Document Type',
      render: (t) => {
        const cat = t.documentCategory || t.documentType || '';
        return <span className="text-xs font-medium">{DOC_TYPE_LABEL_MAP[cat] || cat}</span>;
      },
    },
    {
      key: 'ver',
      header: 'Version / Date',
      render: (t) => (
        <div className="text-xs">
          <span className="font-mono font-semibold text-slate-900">{t.versionLabel}</span>
          <span className="mx-1 text-slate-300">·</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{t.sourceFormat}</span>
          <p className="text-[11px] text-slate-500">Eff. {t.effectiveDate}</p>
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Trigger Stage',
      render: (t) => <span className="text-xs text-slate-600">{STAGE_LABEL_MAP[t.applicableStage] || t.applicableStage}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (t) => <StatusBadge status={t.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) => (
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openTemplateDetail(t.publicId)}>
            <Sliders className="h-3.5 w-3.5" />
            Map & Preview
          </Button>
          {canGenerate && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSampleResult(null);
                setSampleTpl(t);
              }}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Test Sample
            </Button>
          )}
          {canGenerate && t.status !== 'ARCHIVED' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleToggleTemplateStatus(t, t.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
            >
              {t.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
            </Button>
          )}
          {t.sourceFilePublicId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                downloadAuthorizedFile(
                  `/api/v1/admin/ops/documents/templates/${t.publicId}/source-download`,
                  t.sourceFilename || `${t.templateCode}.${t.sourceFormat.toLowerCase()}`
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const ruleCols: ColumnDef<GenerationRuleRow>[] = [
    {
      key: 'doc',
      header: 'Legal Document Type',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900">{DOC_TYPE_LABEL_MAP[r.documentType] || r.documentType}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.ruleCode}</p>
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Transaction Trigger Stage',
      render: (r) => (
        <Select
          value={r.triggerStage}
          disabled={!canGenerate}
          onChange={(e) => handleToggleRuleFlag(r, { triggerStage: e.target.value })}
          options={[...WORKFLOW_STAGE_OPTIONS]}
        />
      ),
    },
    {
      key: 'enabled',
      header: 'Rule Active',
      render: (r) => (
        <input
          type="checkbox"
          disabled={!canGenerate}
          checked={r.isEnabled}
          onChange={(e) => handleToggleRuleFlag(r, { isEnabled: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
        />
      ),
    },
    {
      key: 'auto',
      header: 'Auto-Generate',
      render: (r) => (
        <input
          type="checkbox"
          disabled={!canGenerate}
          checked={r.autoGenerate}
          onChange={(e) => handleToggleRuleFlag(r, { autoGenerate: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
        />
      ),
    },
    {
      key: 'sig',
      header: 'Requires Signature',
      render: (r) => (
        <input
          type="checkbox"
          disabled={!canGenerate}
          checked={r.requireSignature}
          onChange={(e) => handleToggleRuleFlag(r, { requireSignature: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
        />
      ),
    },
    {
      key: 'block',
      header: 'Blocking Gate',
      render: (r) => (
        <input
          type="checkbox"
          disabled={!canGenerate}
          checked={r.blockingBeforeNextStage}
          onChange={(e) => handleToggleRuleFlag(r, { blockingBeforeNextStage: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
        />
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Automated Legal Document & PDF System</h1>
          <p className="text-xs text-slate-500">
            Manage approved DOCX/PDF templates, variable field mappings, workflow triggers, QR verification, and signed legal records
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canGenerate && activeTab === 'TEMPLATES' && (
            <Button size="sm" onClick={() => setUploadModalOpen(true)}>
              <Upload className="h-3.5 w-3.5" />
              Upload DOCX / PDF Template
            </Button>
          )}
          {canGenerate && activeTab === 'DOCUMENTS' && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setTriggerModalOpen(true)}>
                <Play className="h-3.5 w-3.5" />
                Trigger Stage
              </Button>
              <Button size="sm" onClick={() => setGenModalOpen(true)}>
                <FilePlus2 className="h-3.5 w-3.5" />
                Generate Document
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeTab === 'DOCUMENTS') loadDocuments();
              if (activeTab === 'TEMPLATES') loadTemplates();
              if (activeTab === 'RULES') loadRules();
            }}
            loading={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs
        active={activeTab}
        onChange={(t) => setActiveTab(t as typeof activeTab)}
        tabs={[
          { id: 'DOCUMENTS', label: 'Generated Documents', count: docTotal },
          { id: 'TEMPLATES', label: 'Templates & Versioning', count: templates.length },
          { id: 'RULES', label: 'Workflow Stage Rules', count: rules.length },
        ]}
      />

      {/* TAB 1: GENERATED DOCUMENTS */}
      {activeTab === 'DOCUMENTS' && (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <div className="md:col-span-2">
              <SearchInput
                value={docSearch}
                onChange={(val) => {
                  setDocPage(1);
                  setDocSearch(val);
                }}
                placeholder="Search document #, seller name, order #, purchase #..."
              />
            </div>
            <Select
              value={docTypeFilter}
              onChange={(e) => {
                setDocPage(1);
                setDocTypeFilter(e.target.value);
              }}
              options={[{ value: 'ALL', label: 'All Document Types' }, ...DOCUMENT_TYPE_OPTIONS]}
            />
            <Select
              value={docStatusFilter}
              onChange={(e) => {
                setDocPage(1);
                setDocStatusFilter(e.target.value);
              }}
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'GENERATED', label: 'Generated' },
                { value: 'PENDING_SIGNATURE', label: 'Pending Signature' },
                { value: 'PARTIALLY_SIGNED', label: 'Partially Signed' },
                { value: 'SIGNED', label: 'Signed' },
                { value: 'VOID', label: 'Void' },
              ]}
            />
          </div>

          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={docCols}
              data={docs}
              loading={loading}
              rowKey={(r) => r.publicId}
              onRowClick={(r) => openDocumentDetail(r.publicId)}
              emptyTitle="No legal documents found"
              emptyDescription="Generate a document manually or progress an order through workflow stages."
            />
            <Pagination page={docPage} totalPages={docTotalPages} total={docTotal} limit={20} onPageChange={setDocPage} />
          </Card>
        </>
      )}

      {/* TAB 2: TEMPLATES & VERSIONING */}
      {activeTab === 'TEMPLATES' && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <Select
              value={tplTypeFilter}
              onChange={(e) => setTplTypeFilter(e.target.value)}
              options={[{ value: 'ALL', label: 'All Document Types' }, ...DOCUMENT_TYPE_OPTIONS]}
            />
            <Select
              value={tplStatusFilter}
              onChange={(e) => setTplStatusFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Template Statuses' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'DRAFT', label: 'Draft' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'ARCHIVED', label: 'Archived' },
              ]}
            />
            <div className="flex items-center justify-end text-xs text-slate-500">
              <span>Uploading under an existing Template Code creates an immutable new version automatically.</span>
            </div>
          </div>

          <Card className="overflow-hidden p-0!">
            <DataTable
              columns={tplCols}
              data={templates}
              loading={loading}
              rowKey={(t) => t.publicId}
              emptyTitle="No templates match filter"
              emptyDescription="Upload a client-approved DOCX or PDF template to get started."
            />
          </Card>
        </>
      )}

      {/* TAB 3: WORKFLOW STAGE RULES */}
      {activeTab === 'RULES' && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Automatic Stage Document Triggering</h2>
                <p className="text-xs text-slate-500">
                  When enabled, configured legal documents auto-generate when orders reach their milestone (missing mandatory fields log warnings without creating blank documents).
                </p>
              </div>
              <Button
                variant={autoTriggerEnabled ? 'primary' : 'secondary'}
                size="sm"
                onClick={handleToggleGlobalAutoTrigger}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {autoTriggerEnabled ? 'Auto-Trigger Active' : 'Auto-Trigger Paused'}
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden p-0!">
            <DataTable columns={ruleCols} data={rules} loading={loading} rowKey={(r) => r.ruleCode} />
          </Card>
        </div>
      )}

      {/* DOCUMENT DETAIL & AUDIT TRAIL DRAWER */}
      <Drawer
        open={Boolean(detailDrawer)}
        onClose={() => setDetailDrawer(null)}
        title={detailDrawer ? `${detailDrawer.documentNumber} · ${detailDrawer.templateTitle}` : ''}
        subtitle={
          detailDrawer
            ? `${DOC_TYPE_LABEL_MAP[detailDrawer.documentType] || detailDrawer.documentType} · ${detailDrawer.templateVersionLabel || `v${detailDrawer.templateVersion}.0`}`
            : undefined
        }
      >
        {detailDrawer && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <StatusBadge status={detailDrawer.status} />
                <span className="font-mono text-xs text-slate-500">{detailDrawer.templateCode}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    downloadAuthorizedFile(`/api/v1/documents/${detailDrawer.publicId}/pdf`, `${detailDrawer.documentNumber}.pdf`)
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Immutable PDF
                </Button>
                {detailDrawer.status !== 'SIGNED' && detailDrawer.status !== 'VOID' && (
                  <Button size="sm" onClick={() => setSignModalDoc(detailDrawer)}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Sign Document
                  </Button>
                )}
                {canGenerate && detailDrawer.status !== 'VOID' && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setVoidReason('');
                      setVoidModalDoc(detailDrawer);
                    }}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Void
                  </Button>
                )}
              </div>
            </div>

            {detailDrawer.voidReason && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <span className="font-semibold">Void Reason:</span> {detailDrawer.voidReason}
              </div>
            )}

            <div className="grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-slate-500">Content SHA-256:</span>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-900">{detailDrawer.contentHash}</p>
              </div>
              <div>
                <span className="text-slate-500">PDF File SHA-256:</span>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-900">{detailDrawer.pdfSha256Hash || '—'}</p>
              </div>
              <div>
                <span className="text-slate-500">Transaction Association:</span>
                <p className="mt-0.5 font-mono text-slate-900">
                  {[detailDrawer.orderNumber, detailDrawer.purchaseNumber, detailDrawer.paymentReference].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">QR Verification Token:</span>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="truncate font-mono text-[11px] text-slate-900">{detailDrawer.qrVerificationToken || '—'}</span>
                  {detailDrawer.qrVerificationToken && (
                    <Button variant="secondary" size="sm" onClick={() => handleVerifyQr(detailDrawer.qrVerificationToken!)}>
                      <QrCode className="h-3 w-3" />
                      Verify
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {qrVerificationResult && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="font-semibold">QR Verification Response</p>
                <p className="mt-1 font-mono text-[11px]">
                  Verified: {String(qrVerificationResult.verified)} · Signed: {String(qrVerificationResult.isSigned)} · Signatures:{' '}
                  {String(qrVerificationResult.signatureCount)}
                </p>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Rendered Legal Text Snapshot</h4>
              <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                {detailDrawer.renderedBody}
              </pre>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Electronic Signatures & Consent Records ({detailDrawer.signatures.length})
              </h4>
              {detailDrawer.signatures.length === 0 ? (
                <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  No signatures recorded yet. Document remains unsigned until verified electronic acceptance.
                </p>
              ) : (
                <div className="space-y-2">
                  {detailDrawer.signatures.map((sig) => (
                    <div key={sig.publicId} className="rounded-md border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {sig.signerRole} · {sig.signerIdentityRef || sig.publicId}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{formatDateTime(sig.signedAt)}</span>
                      </div>
                      <p className="mt-1 text-slate-600">
                        Method: <span className="font-mono">{sig.signatureMethod}</span> · Provider:{' '}
                        <span className="font-mono">{sig.signatureProvider || 'RECOM'}</span> · Consent v{sig.consentVersion || '1.0'}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">Ref: {sig.signatureReference}</p>
                      {sig.consentText && <p className="mt-1 italic text-slate-600">"{sig.consentText}"</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <History className="h-3.5 w-3.5" />
                Document History & Audit Trail
              </h4>
              <div className="space-y-1.5">
                {detailDrawer.auditTrail.map((entry) => (
                  <div key={entry.publicId} className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-medium text-slate-800">
                      {entry.action} <span className="text-slate-400">({entry.actorType})</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{formatDateTime(entry.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* UPLOAD TEMPLATE MODAL */}
      <Modal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        title="Upload Client Legal Template (DOCX / PDF)"
        subtitle="Preserves client legal clauses & PDF layouts without rewriting terms"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Template Code *"
              placeholder="e.g. CLIENT_DECLARATION_2026"
              value={uploadForm.templateCode}
              onChange={(e) => setUploadForm((f) => ({ ...f, templateCode: e.target.value }))}
            />
            <Input
              label="Template Name *"
              placeholder="e.g. Official Seller Declaration"
              value={uploadForm.templateName}
              onChange={(e) => setUploadForm((f) => ({ ...f, templateName: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Document Type *"
              value={uploadForm.documentCategory}
              onChange={(e) => setUploadForm((f) => ({ ...f, documentCategory: e.target.value }))}
              options={[...DOCUMENT_TYPE_OPTIONS]}
            />
            <Input
              label="Version Label"
              value={uploadForm.versionLabel}
              onChange={(e) => setUploadForm((f) => ({ ...f, versionLabel: e.target.value }))}
            />
            <Input
              label="Effective Date *"
              type="date"
              value={uploadForm.effectiveDate}
              onChange={(e) => setUploadForm((f) => ({ ...f, effectiveDate: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Applicable Workflow Stage *"
              value={uploadForm.applicableStage}
              onChange={(e) => setUploadForm((f) => ({ ...f, applicableStage: e.target.value }))}
              options={[...WORKFLOW_STAGE_OPTIONS]}
            />
            <Select
              label="Initial Status"
              value={uploadForm.status}
              onChange={(e) => setUploadForm((f) => ({ ...f, status: e.target.value as 'ACTIVE' | 'DRAFT' | 'INACTIVE' }))}
              options={[
                { value: 'ACTIVE', label: 'ACTIVE (Publish Immediately)' },
                { value: 'DRAFT', label: 'DRAFT (Test First)' },
                { value: 'INACTIVE', label: 'INACTIVE' },
              ]}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Upload Approved DOCX or PDF File</label>
            <input
              type="file"
              accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-medium"
            />
            <p className="text-[11px] text-slate-500">
              Variables supported: {'{{seller_name}}'}, {'{{order_id}}'}, {'{{imei_1}}'}, {'{{purchase_amount}}'}, {'{{amount_in_words}}'}, and {'{{#devices}}...{{/devices}}'}.
            </p>
          </div>

          <Textarea
            label="Or Paste Legal Text Body (Optional if DOCX/PDF uploaded)"
            rows={4}
            placeholder="Paste verbatim approved clauses with {{variables}}..."
            value={uploadForm.bodyTemplate}
            onChange={(e) => setUploadForm((f) => ({ ...f, bodyTemplate: e.target.value }))}
          />

          <Input
            label="Mandatory Fields (comma-separated)"
            value={uploadForm.mandatoryFieldsRaw}
            onChange={(e) => setUploadForm((f) => ({ ...f, mandatoryFieldsRaw: e.target.value }))}
            hint="Generation refuses to create document if any mandatory field resolves blank."
          />

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadForm.requiresSellerSignature}
                onChange={(e) => setUploadForm((f) => ({ ...f, requiresSellerSignature: e.target.checked }))}
              />
              Requires Seller Signature
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadForm.requiresAdminSignature}
                onChange={(e) => setUploadForm((f) => ({ ...f, requiresAdminSignature: e.target.checked }))}
              />
              Requires Authorized Company Signature
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setUploadModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUploadTemplate} loading={saving}>
              Save & Parse Template
            </Button>
          </div>
        </div>
      </Modal>

      {/* TEMPLATE PREVIEW, FIELD MAPPING & VERSION HISTORY DRAWER */}
      <Drawer
        open={Boolean(tplDetail)}
        onClose={() => setTplDetail(null)}
        title={tplDetail ? `${tplDetail.templateCode} (${tplDetail.versionLabel})` : ''}
        subtitle={
          tplDetail
            ? `${DOC_TYPE_LABEL_MAP[tplDetail.documentCategory || tplDetail.documentType || ''] || tplDetail.documentCategory || tplDetail.documentType} · ${tplDetail.sourceFormat}`
            : undefined
        }
      >
        {tplDetail && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Template Name" value={tplNameDraft} onChange={(e) => setTplNameDraft(e.target.value)} />
              <Input label="Effective Date" type="date" value={tplEffectiveDateDraft} onChange={(e) => setTplEffectiveDateDraft(e.target.value)} />
            </div>

            <Select
              label="Applicable Workflow Stage"
              value={tplStageDraft}
              onChange={(e) => setTplStageDraft(e.target.value)}
              options={[...WORKFLOW_STAGE_OPTIONS]}
            />

            <Input
              label="Mandatory Fields (comma-separated)"
              value={tplMandatoryDraft}
              onChange={(e) => setTplMandatoryDraft(e.target.value)}
            />

            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={tplReqSellerSig} onChange={(e) => setTplReqSellerSig(e.target.checked)} />
                Requires Seller Signature
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={tplReqAdminSig} onChange={(e) => setTplReqAdminSig(e.target.checked)} />
                Requires Company Signature
              </label>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Variable Field Mapping ({mappingDraft.length})
                </h4>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setMappingDraft((prev) => [...prev, { templateVar: '', systemField: '' }])}
                >
                  + Add Mapping
                </Button>
              </div>
              <div className="space-y-2">
                {mappingDraft.map((m, idx) => (
                  <div key={`${m.templateVar}-${idx}`} className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder="Template {{variable}}"
                      value={m.templateVar}
                      onChange={(e) =>
                        setMappingDraft((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, templateVar: e.target.value } : item))
                        )
                      }
                    />
                    <Input
                      placeholder="Canonical system key (e.g. seller_name)"
                      value={m.systemField}
                      onChange={(e) =>
                        setMappingDraft((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, systemField: e.target.value } : item))
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            {canGenerate && (
              <div className="flex justify-end gap-2">
                <Button onClick={handleSaveTemplateMapping} loading={saving}>
                  Save Mapping & Rules
                </Button>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Extracted / Approved Legal Body</h4>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                {tplDetail.bodyTemplate}
              </pre>
            </div>

            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Template Version History</h4>
              <div className="space-y-1.5">
                {tplDetail.versionHistory.map((v) => (
                  <div
                    key={v.publicId}
                    className="flex items-center justify-between rounded border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-900">{v.versionLabel}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-500">{v.sourceFormat} · Eff. {v.effectiveDate}</span>
                    </div>
                    <StatusBadge status={v.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* TEST SAMPLE GENERATION MODAL */}
      <Modal
        open={Boolean(sampleTpl)}
        onClose={() => setSampleTpl(null)}
        title="Test Sample Document Generation"
        subtitle={sampleTpl ? `${sampleTpl.templateCode} (${sampleTpl.versionLabel})` : undefined}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Seller ID (Optional)"
              placeholder="slr_... (leave blank for sample)"
              value={sampleForm.sellerPublicId}
              onChange={(e) => setSampleForm((f) => ({ ...f, sellerPublicId: e.target.value }))}
            />
            <Input
              label="Order ID (Optional)"
              placeholder="ord_..."
              value={sampleForm.orderPublicId}
              onChange={(e) => setSampleForm((f) => ({ ...f, orderPublicId: e.target.value }))}
            />
            <Input
              label="Purchase ID (Optional)"
              placeholder="pur_..."
              value={sampleForm.purchasePublicId}
              onChange={(e) => setSampleForm((f) => ({ ...f, purchasePublicId: e.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSampleTpl(null)}>
              Close
            </Button>
            <Button onClick={handleRunTestSample} loading={saving}>
              <FlaskConical className="h-3.5 w-3.5" />
              Run Sample Render & PDF
            </Button>
          </div>

          {sampleResult && (
            <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-slate-800">
                  {sampleResult.documentNumber} ({(sampleResult.pdfSizeBytes / 1024).toFixed(1)} KB PDF)
                </span>
                <Button
                  size="sm"
                  onClick={() => downloadBase64Pdf(sampleResult.pdfBase64, `${sampleResult.documentNumber}.pdf`)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Sample PDF
                </Button>
              </div>
              <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                {sampleResult.renderedPreview}
              </pre>
            </div>
          )}
        </div>
      </Modal>

      {/* GENERATE DOCUMENT MODAL */}
      <Modal
        open={genModalOpen}
        onClose={() => setGenModalOpen(false)}
        title="Generate Legal Procurement Document"
        subtitle="Resolves dynamic seller, order, device, purchase, and payment fields"
      >
        <div className="space-y-3">
          <Select
            label="Document Type"
            value={genForm.documentType}
            onChange={(e) => setGenForm((f) => ({ ...f, documentType: e.target.value }))}
            options={[...DOCUMENT_TYPE_OPTIONS]}
          />
          <Select
            label="Or Specific Active Template (Optional)"
            value={genForm.templateCode}
            onChange={(e) => setGenForm((f) => ({ ...f, templateCode: e.target.value }))}
            options={[
              { value: '', label: 'Auto-select latest ACTIVE template for Document Type' },
              ...templates
                .filter((t) => t.status === 'ACTIVE')
                .map((t) => ({ value: t.templateCode, label: `${t.templateName || t.title} (${t.templateCode})` })),
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Seller Public ID"
              placeholder="slr_... (auto-inferred if Order provided)"
              value={genForm.sellerPublicId}
              onChange={(e) => setGenForm((f) => ({ ...f, sellerPublicId: e.target.value }))}
            />
            <Input
              label="Order Public ID"
              placeholder="ord_..."
              value={genForm.orderPublicId}
              onChange={(e) => setGenForm((f) => ({ ...f, orderPublicId: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Purchase Public ID"
              placeholder="pur_..."
              value={genForm.purchasePublicId}
              onChange={(e) => setGenForm((f) => ({ ...f, purchasePublicId: e.target.value }))}
            />
            <Input
              label="Payment Public ID"
              placeholder="pay_..."
              value={genForm.paymentPublicId}
              onChange={(e) => setGenForm((f) => ({ ...f, paymentPublicId: e.target.value }))}
            />
          </div>
          <Input
            label="Additional Remarks Override (Optional)"
            value={genForm.remarks}
            onChange={(e) => setGenForm((f) => ({ ...f, remarks: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setGenModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleGenerateDocument} loading={saving}>
              <FileText className="h-3.5 w-3.5" />
              Generate & Store Immutable PDF
            </Button>
          </div>
        </div>
      </Modal>

      {/* TRIGGER STAGE MODAL */}
      <Modal
        open={triggerModalOpen}
        onClose={() => setTriggerModalOpen(false)}
        title="Trigger Workflow Stage Documents"
        subtitle="Executes configured rules for the selected milestone"
      >
        <div className="space-y-3">
          <Select
            label="Workflow Stage"
            value={triggerForm.stage}
            onChange={(e) => setTriggerForm((f) => ({ ...f, stage: e.target.value }))}
            options={WORKFLOW_STAGE_OPTIONS.filter((s) => s.value !== 'MANUAL')}
          />
          <Input
            label="Order Public ID"
            placeholder="ord_..."
            value={triggerForm.orderPublicId}
            onChange={(e) => setTriggerForm((f) => ({ ...f, orderPublicId: e.target.value }))}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Purchase Public ID"
              placeholder="pur_..."
              value={triggerForm.purchasePublicId}
              onChange={(e) => setTriggerForm((f) => ({ ...f, purchasePublicId: e.target.value }))}
            />
            <Input
              label="Payment Public ID"
              placeholder="pay_..."
              value={triggerForm.paymentPublicId}
              onChange={(e) => setTriggerForm((f) => ({ ...f, paymentPublicId: e.target.value }))}
            />
          </div>
          <Input
            label="Shipment Public ID"
            placeholder="shp_..."
            value={triggerForm.shipmentPublicId}
            onChange={(e) => setTriggerForm((f) => ({ ...f, shipmentPublicId: e.target.value }))}
          />
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={triggerForm.strict}
                onChange={(e) => setTriggerForm((f) => ({ ...f, strict: e.target.checked }))}
              />
              Fail Strictly if Mandatory Fields Missing
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={triggerForm.forceRegenerate}
                onChange={(e) => setTriggerForm((f) => ({ ...f, forceRegenerate: e.target.checked }))}
              />
              Force Regenerate Even If Already Exists
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTriggerModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleTriggerStage} loading={saving}>
              Execute Stage Rules
            </Button>
          </div>
        </div>
      </Modal>

      {/* SIGN DOCUMENT MODAL */}
      <Modal
        open={Boolean(signModalDoc)}
        onClose={() => setSignModalDoc(null)}
        title="Authorized Digital Execution"
        subtitle={signModalDoc?.documentNumber}
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Signature Method"
              value={signForm.signatureMethod}
              onChange={(e) => setSignForm((f) => ({ ...f, signatureMethod: e.target.value }))}
              options={[
                { value: 'ADMIN_DIGITAL_SIGN', label: 'Admin Digital Sign' },
                { value: 'ELECTRONIC_CONSENT', label: 'Electronic Consent' },
                { value: 'AADHAAR_ESIGN_REF', label: 'Aadhaar eSign Reference' },
                { value: 'OTP_E_SIGN', label: 'OTP eSign' },
              ]}
            />
            <Input
              label="Consent Version"
              value={signForm.consentVersion}
              onChange={(e) => setSignForm((f) => ({ ...f, consentVersion: e.target.value }))}
            />
          </div>
          <Input
            label="Signature Reference *"
            value={signForm.signatureReference}
            onChange={(e) => setSignForm((f) => ({ ...f, signatureReference: e.target.value }))}
          />
          <Textarea
            label="Legal Execution Consent *"
            rows={3}
            value={signForm.consentText}
            onChange={(e) => setSignForm((f) => ({ ...f, consentText: e.target.value }))}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSignModalDoc(null)}>
              Cancel
            </Button>
            <Button onClick={handleAdminSign} loading={saving}>
              Record Authorized Signature
            </Button>
          </div>
        </div>
      </Modal>

      {/* VOID DOCUMENT MODAL */}
      <Modal
        open={Boolean(voidModalDoc)}
        onClose={() => setVoidModalDoc(null)}
        title="Void Legal Document"
        subtitle={voidModalDoc?.documentNumber}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Voiding preserves the immutable audit trail and PDF archive while marking the document invalid for execution.
          </p>
          <Textarea
            label="Reason for Voiding *"
            rows={3}
            placeholder="Explain why this document is being voided (min 5 characters)..."
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVoidModalDoc(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleVoidDocument} loading={saving} disabled={voidReason.trim().length < 5}>
              Confirm Void
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
