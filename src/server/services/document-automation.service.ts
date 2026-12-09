import crypto from 'node:crypto';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import type { CanonicalDocumentType, DocumentWorkflowStage } from '../models/types.ts';
import { formatInrAmountInWords, formatInrCurrency } from '../utils/amount-words.ts';
import { generateImmutableRef, generatePublicId, hmacSha256, sha256Hex, timingSafeEqualStrings } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import {
  buildPhase8LegalPdf,
  type LegalPdfBranding,
  type LegalPdfDeviceRow,
  type LegalPdfSignatureRecord,
} from '../utils/pdf.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { SettingsService } from './settings.service.ts';
import { StorageService } from './storage.service.ts';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  SELLER_DECLARATION: 'Seller Declaration',
  SELLER_INDEMNITY_VOUCHER: 'Seller Indemnity Voucher',
  SELLER_AGREEMENT: 'Seller Agreement & Terms',
  DELIVERY_CHALLAN: 'Delivery Challan',
  DEVICE_RECEIVING_REPORT: 'Device Receiving Report',
  PURCHASE_RECEIPT: 'Purchase Receipt',
  PAYMENT_RECEIPT: 'Payment Receipt',
  FINAL_TRANSACTION_STATEMENT: 'Final Transaction Statement',
  DEVICE_RETURN_ACKNOWLEDGEMENT: 'Device Return Acknowledgement',
  DEVICE_OWNERSHIP_DECLARATION: 'Ownership Declaration',
  OWNERSHIP_DECLARATION: 'Ownership Declaration',
  FINAL_SETTLEMENT: 'Final Settlement',
  KYC_CONSENT: 'KYC Consent',
};

const TYPE_ALIAS_MAP: Record<string, string[]> = {
  SELLER_DECLARATION: ['SELLER_DECLARATION', 'DEVICE_OWNERSHIP_DECLARATION', 'OWNERSHIP_DECLARATION'],
  FINAL_TRANSACTION_STATEMENT: ['FINAL_TRANSACTION_STATEMENT', 'FINAL_SETTLEMENT'],
};

export interface ParsedTemplateResult {
  sourceFormat: 'DOCX' | 'PDF' | 'TEXT';
  extractedBodyText: string;
  detectedVariables: string[];
  pdfFieldNames: string[];
  pageCount?: number;
}

export async function extractTemplateVariablesAndContent(
  buffer: Buffer,
  sourceFormat: 'DOCX' | 'PDF'
): Promise<ParsedTemplateResult> {
  if (sourceFormat === 'DOCX') {
    const [mammothRes, zip] = await Promise.all([
      mammoth.extractRawText({ buffer }),
      JSZip.loadAsync(buffer),
    ]);

    const xmlTexts: string[] = [mammothRes.value || ''];
    const xmlFileNames = Object.keys(zip.files).filter(
      (name) => name === 'word/document.xml' || /^word\/(header|footer)\d*\.xml$/i.test(name)
    );
    for (const fileName of xmlFileNames) {
      const xml = await zip.file(fileName)?.async('text');
      if (xml) {
        // Strip XML tags within paragraphs so Word split runs like <w:t>{{seller</w:t><w:t>_name}}</w:t> are coalesced cleanly
        const plainFromXml = xml
          .replace(/<\/w:p>/g, '\n')
          .replace(/<w:tab\/>/g, ' ')
          .replace(/<[^>]+>/g, '');
        xmlTexts.push(plainFromXml);
      }
    }

    const combinedForVars = xmlTexts.join('\n');
    const vars = new Set<string>();
    for (const match of combinedForVars.matchAll(/\{\{([#\/]?[a-zA-Z0-9_.-]+)\}\}/g)) {
      const token = match[1].replace(/^[#\/]/, '');
      if (token && token !== 'devices' && token !== 'index') {
        vars.add(token);
      }
    }

    return {
      sourceFormat: 'DOCX',
      extractedBodyText: (mammothRes.value || '').trim() || combinedForVars.trim(),
      detectedVariables: Array.from(vars),
      pdfFieldNames: [],
    };
  }

  // PDF inspection via pdf-lib
  const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const pageCount = pdfDoc.getPageCount();
  let pdfFieldNames: string[] = [];
  try {
    pdfFieldNames = pdfDoc
      .getForm()
      .getFields()
      .map((f) => f.getName())
      .filter(Boolean);
  } catch {
    pdfFieldNames = [];
  }

  // Fallback raw stream ASCII scan for {{placeholder}} in uncompressed PDF streams
  const rawAscii = buffer.toString('latin1');
  const vars = new Set<string>(pdfFieldNames);
  for (const m of rawAscii.matchAll(/\{\{([a-zA-Z0-9_.-]+)\}\}/g)) {
    if (m[1]) vars.add(m[1]);
  }

  return {
    sourceFormat: 'PDF',
    extractedBodyText:
      pdfFieldNames.length > 0
        ? `Uploaded Official PDF Template (${pageCount} page(s), AcroForm fields: ${pdfFieldNames.join(', ')}). Preserves client PDF layout and appends verification annexure.`
        : `Uploaded Official PDF Template (${pageCount} page(s)). Preserves client PDF layout verbatim and appends verified device schedule, QR verification code, and e-signature block.`,
    detectedVariables: Array.from(vars),
    pdfFieldNames,
    pageCount,
  };
}

interface DeviceContextEntry {
  index: number;
  devicePublicId: string;
  brand: string;
  model: string;
  variant: string;
  imei1: string;
  imei2: string | null;
  serialNumber: string | null;
  condition: string;
  amountPaise: number;
  amountFormatted: string;
  rejectionReason?: string | null;
}

export class DocumentAutomationService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly storage: StorageService;
  private readonly communication: CommunicationService;

  constructor(db: AppDatabase, config?: AppConfig, communication?: CommunicationService) {
    this.db = db;
    this.config = config || getConfig();
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.storage = new StorageService(db, this.config);
    this.communication = communication || new CommunicationService(db, this.config);
  }

  getBrandingConfig(): LegalPdfBranding {
    const raw = this.settings.getJson<Partial<LegalPdfBranding>>('documents.branding', {});
    return {
      companyLegalName: raw.companyLegalName || 'ReCom Procurement Core Pvt. Ltd.',
      brandSubtitle: raw.brandSubtitle || 'Authorized Pre-Owned Mobile Procurement Division',
      gstin: raw.gstin || '29AABCR1234M1Z5',
      cin: raw.cin || 'U51909KA2024PTC189042',
      registeredAddress:
        raw.registeredAddress || '4th Floor, Prestige Tech Bay, Koramangala 4th Block, Bengaluru - 560034',
      supportEmail: raw.supportEmail || 'compliance@recom-procurement.local',
      authorizedSignatoryLabel: raw.authorizedSignatoryLabel || 'Authorized Procurement Signatory',
    };
  }

  // --------------------------------------------------------------------------
  // 1. ADMIN TEMPLATE MANAGEMENT (Upload DOCX/PDF, Map Fields, Versioning)
  // --------------------------------------------------------------------------

  listTemplates(filters?: { category?: string; status?: string; templateCode?: string }) {
    const conds = ['1=1'];
    const params: unknown[] = [];

    if (filters?.category && filters.category !== 'ALL') {
      conds.push('dt.document_category = ?');
      params.push(filters.category);
    }
    if (filters?.status && filters.status !== 'ALL') {
      conds.push('dt.status = ?');
      params.push(filters.status);
    }
    if (filters?.templateCode) {
      conds.push('dt.template_code = ?');
      params.push(filters.templateCode);
    }

    const rows = this.db
      .prepare(`
        SELECT dt.id, dt.public_id AS publicId, dt.template_code AS templateCode,
               dt.title, COALESCE(NULLIF(dt.template_name, ''), dt.title) AS templateName,
               dt.document_category AS documentType, dt.document_category AS category,
               dt.version, dt.version_label AS versionLabel, dt.effective_date AS effectiveDate,
               dt.status, dt.source_format AS sourceFormat,
               sf.public_id AS sourceFilePublicId, sf.original_filename AS sourceFilename,
               dt.body_template AS bodyTemplate,
               dt.field_mapping_json AS fieldMappingJson,
               dt.mandatory_fields_json AS mandatoryFieldsJson,
               dt.detected_variables_json AS detectedVariablesJson,
               dt.applicable_stage AS applicableStage,
               dt.trigger_rule_json AS triggerRuleJson,
               dt.requires_seller_signature AS requiresSellerSignature,
               dt.requires_admin_signature AS requiresAdminSignature,
               dt.is_active AS isActive,
               dt.created_at AS createdAt, dt.updated_at AS updatedAt,
               (SELECT COUNT(*) FROM documents d WHERE d.template_id = dt.id AND d.is_sample = 0) AS generatedCount
        FROM document_templates dt
        LEFT JOIN stored_files sf ON sf.id = dt.source_file_id
        WHERE ${conds.join(' AND ')}
        ORDER BY dt.document_category ASC, dt.template_code ASC, dt.version DESC
      `)
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      publicId: r.publicId,
      templateCode: r.templateCode,
      title: r.title,
      templateName: r.templateName,
      documentType: r.documentType,
      documentCategory: r.documentType,
      category: r.category,
      version: Number(r.version),
      versionLabel: r.versionLabel,
      effectiveDate: r.effectiveDate,
      status: r.status,
      sourceFormat: r.sourceFormat,
      sourceFilePublicId: r.sourceFilePublicId || null,
      sourceFilename: r.sourceFilename || null,
      bodyTemplate: r.bodyTemplate,
      fieldMapping: safeJsonParse<Record<string, string>>(String(r.fieldMappingJson || '{}'), {}),
      mandatoryFields: safeJsonParse<string[]>(String(r.mandatoryFieldsJson || '[]'), []),
      detectedVariables: safeJsonParse<string[]>(String(r.detectedVariablesJson || '[]'), []),
      applicableStage: r.applicableStage,
      triggerRule: safeJsonParse<Record<string, unknown>>(String(r.triggerRuleJson || '{}'), {}),
      requiresSellerSignature: Number(r.requiresSellerSignature) === 1,
      requiresAdminSignature: Number(r.requiresAdminSignature) === 1,
      isActive: Number(r.isActive) === 1,
      generatedCount: Number(r.generatedCount || 0),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  async createOrUploadTemplate(
    adminUserId: number,
    input: {
      templateCode: string;
      templateName: string;
      documentType: string;
      versionLabel?: string;
      effectiveDate?: string;
      status?: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
      applicableStage?: DocumentWorkflowStage;
      bodyTemplate?: string;
      fieldMapping?: Record<string, string>;
      mandatoryFields?: string[];
      requiresSellerSignature?: boolean;
      requiresAdminSignature?: boolean;
      triggerRule?: Record<string, unknown>;
      fileBuffer?: Buffer;
      originalFilename?: string;
    }
  ) {
    const cleanCode = input.templateCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (cleanCode.length < 3) {
      throw new ApiError(400, 'INVALID_TEMPLATE_CODE', 'Template code must be at least 3 characters');
    }

    let sourceFormat: 'TEXT' | 'DOCX' | 'PDF' = 'TEXT';
    let sourceFileId: number | null = null;
    let bodyTemplate = (input.bodyTemplate || '').trim();
    const detectedVars = new Set<string>();

    if (input.fileBuffer && input.originalFilename) {
      const saved = await this.storage.savePrivateTemplateFile({
        ownerUserId: adminUserId,
        createdByUserId: adminUserId,
        originalFilename: input.originalFilename,
        buffer: input.fileBuffer,
      });
      sourceFileId = saved.id;
      sourceFormat = saved.sourceFormat;

      const parsed = await extractTemplateVariablesAndContent(input.fileBuffer, saved.sourceFormat);
      for (const v of parsed.detectedVariables) detectedVars.add(v);
      if (!bodyTemplate) {
        bodyTemplate = parsed.extractedBodyText;
      }
    }

    if (!bodyTemplate) {
      throw new ApiError(
        400,
        'TEMPLATE_CONTENT_REQUIRED',
        'Either upload a non-empty DOCX/PDF template or supply preserved legal template text'
      );
    }

    for (const m of bodyTemplate.matchAll(/\{\{([#\/]?[a-zA-Z0-9_.-]+)\}\}/g)) {
      const tok = m[1].replace(/^[#\/]/, '');
      if (tok && tok !== 'devices' && tok !== 'index') {
        detectedVars.add(tok);
      }
    }

    const existingLatest = this.db
      .prepare('SELECT id, version FROM document_templates WHERE template_code = ? ORDER BY version DESC LIMIT 1')
      .get(cleanCode) as { id: number; version: number } | undefined;

    const nextVersion = existingLatest ? existingLatest.version + 1 : 1;
    const versionLabel = input.versionLabel?.trim() || `v${nextVersion}.0`;
    const effectiveDate = input.effectiveDate?.trim() || new Date().toISOString().slice(0, 10);
    const status = input.status || 'ACTIVE';
    const isActiveInt = status === 'ACTIVE' ? 1 : 0;
    const publicId = generatePublicId('tpl');

    return this.db.transaction(() => {
      if (status === 'ACTIVE') {
        this.db
          .prepare(`
            UPDATE document_templates
            SET status = CASE WHEN status = 'ACTIVE' THEN 'ARCHIVED' ELSE status END,
                is_active = 0,
                updated_by = ?,
                updated_at = datetime('now')
            WHERE template_code = ? AND is_active = 1
          `)
          .run(adminUserId, cleanCode);
      }

      this.db
        .prepare(`
          INSERT INTO document_templates (
            public_id, template_code, title, template_name, document_category,
            version, version_label, effective_date, status, source_format, source_file_id,
            body_template, field_mapping_json, mandatory_fields_json, detected_variables_json,
            applicable_stage, trigger_rule_json, requires_seller_signature, requires_admin_signature,
            parent_template_id, is_active, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          publicId,
          cleanCode,
          input.templateName.trim(),
          input.templateName.trim(),
          input.documentType,
          nextVersion,
          versionLabel,
          effectiveDate,
          status,
          sourceFormat,
          sourceFileId,
          bodyTemplate,
          JSON.stringify(input.fieldMapping || {}),
          JSON.stringify(input.mandatoryFields || []),
          JSON.stringify(Array.from(detectedVars)),
          input.applicableStage || 'MANUAL',
          JSON.stringify(input.triggerRule || { enabled: true, autoGenerate: false, requireSignature: true }),
          input.requiresSellerSignature === false ? 0 : 1,
          input.requiresAdminSignature ? 1 : 0,
          existingLatest?.id ?? null,
          isActiveInt,
          adminUserId,
          adminUserId
        );

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: existingLatest ? 'DOCUMENT_TEMPLATE_VERSION_CREATED' : 'DOCUMENT_TEMPLATE_CREATED',
        entityType: 'document_templates',
        entityId: publicId,
        after: {
          templateCode: cleanCode,
          version: nextVersion,
          versionLabel,
          documentType: input.documentType,
          sourceFormat,
          status,
        },
      });

      return this.getTemplateDetail(publicId);
    })();
  }

  getTemplateDetail(templatePublicId: string) {
    const row = this.db
      .prepare(`
        SELECT dt.id, dt.public_id AS publicId, dt.template_code AS templateCode,
               dt.title, COALESCE(NULLIF(dt.template_name, ''), dt.title) AS templateName,
               dt.document_category AS documentType, dt.version, dt.version_label AS versionLabel,
               dt.effective_date AS effectiveDate, dt.status, dt.source_format AS sourceFormat,
               sf.public_id AS sourceFilePublicId, sf.original_filename AS sourceFilename,
               dt.body_template AS bodyTemplate,
               dt.field_mapping_json AS fieldMappingJson,
               dt.mandatory_fields_json AS mandatoryFieldsJson,
               dt.detected_variables_json AS detectedVariablesJson,
               dt.applicable_stage AS applicableStage,
               dt.trigger_rule_json AS triggerRuleJson,
               dt.requires_seller_signature AS requiresSellerSignature,
               dt.requires_admin_signature AS requiresAdminSignature,
               dt.is_active AS isActive,
               dt.created_at AS createdAt, dt.updated_at AS updatedAt
        FROM document_templates dt
        LEFT JOIN stored_files sf ON sf.id = dt.source_file_id
        WHERE dt.public_id = ?
      `)
      .get(templatePublicId) as Record<string, unknown> | undefined;

    if (!row) {
      throw new ApiError(404, 'TEMPLATE_NOT_FOUND', 'Document template not found');
    }

    const versionHistory = this.db
      .prepare(`
        SELECT public_id AS publicId, version, version_label AS versionLabel,
               effective_date AS effectiveDate, status, source_format AS sourceFormat,
               is_active AS isActive, created_at AS createdAt
        FROM document_templates
        WHERE template_code = ?
        ORDER BY version DESC
      `)
      .all(row.templateCode);

    return {
      publicId: row.publicId,
      templateCode: row.templateCode,
      title: row.title,
      templateName: row.templateName,
      documentType: row.documentType,
      documentCategory: row.documentType,
      version: Number(row.version),
      versionLabel: row.versionLabel,
      effectiveDate: row.effectiveDate,
      status: row.status,
      sourceFormat: row.sourceFormat,
      sourceFilePublicId: row.sourceFilePublicId || null,
      sourceFilename: row.sourceFilename || null,
      bodyTemplate: row.bodyTemplate,
      fieldMapping: safeJsonParse<Record<string, string>>(String(row.fieldMappingJson || '{}'), {}),
      mandatoryFields: safeJsonParse<string[]>(String(row.mandatoryFieldsJson || '[]'), []),
      detectedVariables: safeJsonParse<string[]>(String(row.detectedVariablesJson || '[]'), []),
      applicableStage: row.applicableStage,
      triggerRule: safeJsonParse<Record<string, unknown>>(String(row.triggerRuleJson || '{}'), {}),
      requiresSellerSignature: Number(row.requiresSellerSignature) === 1,
      requiresAdminSignature: Number(row.requiresAdminSignature) === 1,
      isActive: Number(row.isActive) === 1,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      versionHistory,
    };
  }

  getTemplateSourceFileBuffer(templatePublicId: string): {
    filename: string;
    mimeType: string;
    buffer: Buffer;
  } {
    const row = this.db
      .prepare(`
        SELECT sf.relative_storage_path AS relativePath,
               sf.original_filename AS originalFilename,
               sf.detected_mime_type AS mimeType
        FROM document_templates dt
        JOIN stored_files sf ON sf.id = dt.source_file_id
        WHERE dt.public_id = ? AND sf.deleted_at IS NULL
      `)
      .get(templatePublicId) as
      | { relativePath: string; originalFilename: string; mimeType: string }
      | undefined;

    if (!row) {
      throw new ApiError(404, 'SOURCE_FILE_NOT_FOUND', 'This template does not have an uploaded binary DOCX/PDF source file');
    }

    return {
      filename: row.originalFilename,
      mimeType: row.mimeType,
      buffer: this.storage.readPrivateFileBuffer(row.relativePath),
    };
  }

  updateTemplateMapping(
    adminUserId: number,
    templatePublicId: string,
    input: {
      templateName?: string;
      effectiveDate?: string;
      fieldMapping?: Record<string, string>;
      mandatoryFields?: string[];
      applicableStage?: DocumentWorkflowStage;
      requiresSellerSignature?: boolean;
      requiresAdminSignature?: boolean;
      triggerRule?: Record<string, unknown>;
    }
  ) {
    const existing = this.db
      .prepare('SELECT id, template_code, version FROM document_templates WHERE public_id = ?')
      .get(templatePublicId) as { id: number; template_code: string; version: number } | undefined;

    if (!existing) {
      throw new ApiError(404, 'TEMPLATE_NOT_FOUND', 'Document template not found');
    }

    this.db
      .prepare(`
        UPDATE document_templates
        SET title = COALESCE(?, title),
            template_name = COALESCE(?, template_name),
            effective_date = COALESCE(?, effective_date),
            field_mapping_json = COALESCE(?, field_mapping_json),
            mandatory_fields_json = COALESCE(?, mandatory_fields_json),
            applicable_stage = COALESCE(?, applicable_stage),
            trigger_rule_json = COALESCE(?, trigger_rule_json),
            requires_seller_signature = COALESCE(?, requires_seller_signature),
            requires_admin_signature = COALESCE(?, requires_admin_signature),
            updated_by = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(
        input.templateName?.trim() || null,
        input.templateName?.trim() || null,
        input.effectiveDate?.trim() || null,
        input.fieldMapping ? JSON.stringify(input.fieldMapping) : null,
        input.mandatoryFields ? JSON.stringify(input.mandatoryFields) : null,
        input.applicableStage || null,
        input.triggerRule ? JSON.stringify(input.triggerRule) : null,
        input.requiresSellerSignature === undefined ? null : input.requiresSellerSignature ? 1 : 0,
        input.requiresAdminSignature === undefined ? null : input.requiresAdminSignature ? 1 : 0,
        adminUserId,
        existing.id
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'DOCUMENT_TEMPLATE_MAPPING_UPDATED',
      entityType: 'document_templates',
      entityId: templatePublicId,
      after: input,
    });

    return this.getTemplateDetail(templatePublicId);
  }

  toggleTemplateStatus(
    adminUserId: number,
    templatePublicId: string,
    status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'DRAFT'
  ) {
    const tpl = this.db
      .prepare('SELECT id, template_code, status FROM document_templates WHERE public_id = ?')
      .get(templatePublicId) as { id: number; template_code: string; status: string } | undefined;

    if (!tpl) {
      throw new ApiError(404, 'TEMPLATE_NOT_FOUND', 'Document template not found');
    }

    this.db.transaction(() => {
      if (status === 'ACTIVE') {
        this.db
          .prepare(`
            UPDATE document_templates
            SET status = CASE WHEN status = 'ACTIVE' THEN 'ARCHIVED' ELSE status END,
                is_active = 0,
                updated_by = ?,
                updated_at = datetime('now')
            WHERE template_code = ? AND id != ? AND is_active = 1
          `)
          .run(adminUserId, tpl.template_code, tpl.id);
      }

      this.db
        .prepare(`
          UPDATE document_templates
          SET status = ?, is_active = ?, updated_by = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(status, status === 'ACTIVE' ? 1 : 0, adminUserId, tpl.id);

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: `DOCUMENT_TEMPLATE_${status}`,
        entityType: 'document_templates',
        entityId: templatePublicId,
        before: { status: tpl.status },
        after: { status },
      });
    })();

    return this.getTemplateDetail(templatePublicId);
  }

  // --------------------------------------------------------------------------
  // 2. CONFIGURABLE STAGE RULES
  // --------------------------------------------------------------------------

  listGenerationRules() {
    const autoTriggerMaster = this.settings.getBoolean('documents.auto_trigger_enabled', true);
    const rules = this.db
      .prepare(`
        SELECT public_id AS publicId, rule_code AS ruleCode, document_type AS documentType,
               trigger_stage AS triggerStage, is_enabled AS isEnabled,
               auto_generate AS autoGenerate, require_signature AS requireSignature,
               blocking_before_next_stage AS blockingBeforeNextStage,
               description, updated_at AS updatedAt
        FROM document_generation_rules
        ORDER BY id ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return {
      autoTriggerEnabled: autoTriggerMaster,
      rules: rules.map((r) => ({
        ...r,
        isEnabled: Number(r.isEnabled) === 1,
        autoGenerate: Number(r.autoGenerate) === 1,
        requireSignature: Number(r.requireSignature) === 1,
        blockingBeforeNextStage: Number(r.blockingBeforeNextStage) === 1,
      })),
    };
  }

  updateGenerationRule(
    adminUserId: number,
    ruleCode: string,
    input: {
      isEnabled?: boolean;
      autoGenerate?: boolean;
      requireSignature?: boolean;
      blockingBeforeNextStage?: boolean;
      triggerStage?: DocumentWorkflowStage;
    }
  ) {
    const existing = this.db
      .prepare('SELECT id, rule_code FROM document_generation_rules WHERE rule_code = ?')
      .get(ruleCode) as { id: number; rule_code: string } | undefined;

    if (!existing) {
      throw new ApiError(404, 'RULE_NOT_FOUND', 'Document generation rule not found');
    }

    this.db
      .prepare(`
        UPDATE document_generation_rules
        SET is_enabled = COALESCE(?, is_enabled),
            auto_generate = COALESCE(?, auto_generate),
            require_signature = COALESCE(?, require_signature),
            blocking_before_next_stage = COALESCE(?, blocking_before_next_stage),
            trigger_stage = COALESCE(?, trigger_stage),
            updated_by = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(
        input.isEnabled === undefined ? null : input.isEnabled ? 1 : 0,
        input.autoGenerate === undefined ? null : input.autoGenerate ? 1 : 0,
        input.requireSignature === undefined ? null : input.requireSignature ? 1 : 0,
        input.blockingBeforeNextStage === undefined ? null : input.blockingBeforeNextStage ? 1 : 0,
        input.triggerStage ?? null,
        adminUserId,
        existing.id
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'DOCUMENT_GENERATION_RULE_UPDATED',
      entityType: 'document_generation_rules',
      entityId: ruleCode,
      after: input,
    });

    return this.listGenerationRules();
  }

  // --------------------------------------------------------------------------
  // 3. DYNAMIC CONTEXT & FIELD RESOLUTION + STRICT MANDATORY VALIDATION
  // --------------------------------------------------------------------------

  private buildResolvedContext(input: {
    documentNumber: string;
    sellerPublicId?: string;
    orderPublicId?: string;
    purchasePublicId?: string;
    paymentPublicId?: string;
    shipmentPublicId?: string;
    receivingReportPublicId?: string;
    fieldOverrides?: Record<string, string>;
    fieldMapping?: Record<string, string>;
    useSampleData?: boolean;
  }): {
    sellerInternalId: number;
    orderInternalId: number | null;
    purchaseInternalId: number | null;
    paymentInternalId: number | null;
    shipmentInternalId: number | null;
    receivingReportInternalId: number | null;
    orderNumber: string | null;
    purchaseNumber: string | null;
    paymentReference: string | null;
    checkpointName: string | null;
    totalAmountPaise: number;
    seller: { publicId: string; name: string; mobile: string; address: string; category: string };
    devices: DeviceContextEntry[];
    variables: Record<string, string>;
  } {
    if (input.useSampleData) {
      const sampleDevices: DeviceContextEntry[] = [
        {
          index: 1,
          devicePublicId: 'dev_sample_01',
          brand: 'Apple',
          model: 'iPhone 15 Pro',
          variant: '8GB/256GB Natural Titanium',
          imei1: '356789012345671',
          imei2: '356789012345672',
          serialNumber: 'C8QMX12SAMPLE',
          condition: 'A_MINT',
          amountPaise: 6250000,
          amountFormatted: formatInrCurrency(6250000),
        },
        {
          index: 2,
          devicePublicId: 'dev_sample_02',
          brand: 'Samsung',
          model: 'Galaxy S24 Ultra',
          variant: '12GB/256GB Titanium Gray',
          imei1: '358912345678903',
          imei2: null,
          serialNumber: 'R5CX901SAMPLE',
          condition: 'B_GOOD',
          amountPaise: 5400000,
          amountFormatted: formatInrCurrency(5400000),
        },
      ];
      const totalPaise = 11650000;
      const sampleVars: Record<string, string> = {
        document_number: input.documentNumber,
        documentNumber: input.documentNumber,
        seller_name: 'Aarav Electronics & Mobile Hub Pvt. Ltd.',
        sellerName: 'Aarav Electronics & Mobile Hub Pvt. Ltd.',
        seller_id: 'slr_sample_001',
        sellerId: 'slr_sample_001',
        seller_address: 'Shop 14, MG Road Mobile Plaza, Bengaluru, Karnataka - 560001',
        seller_mobile: '+919876500001',
        sellerCategory: 'SHOP',
        order_id: 'ORD-SAMPLE-2026',
        order_number: 'ORD-SAMPLE-2026',
        orderNumber: 'ORD-SAMPLE-2026',
        purchase_number: 'PUR-SAMPLE-2026',
        purchaseNumber: 'PUR-SAMPLE-2026',
        purchase_date: '2026-12-08',
        device_brand: 'Apple / Samsung (2 Units)',
        device_model: 'iPhone 15 Pro, Galaxy S24 Ultra',
        device_variant: '256GB Mixed Variants',
        imei_1: '356789012345671',
        imei_2: '356789012345672',
        serial_number: 'C8QMX12SAMPLE',
        device_condition: 'A_MINT / B_GOOD',
        quantity: '2',
        totalItems: '2',
        purchase_amount: formatInrCurrency(totalPaise),
        totalAmountInr: formatInrCurrency(totalPaise),
        amount_in_words: formatInrAmountInWords(totalPaise),
        checkpoint_name: 'BLR-HUB-01 · Bengaluru Koramangala Hub',
        payment_reference: 'PAY-SAMPLE-8821',
        payment_date: '2026-12-08',
        payment_mode: 'IMPS',
        utr_number: 'HDFC261208991100',
        bank_account_masked: 'XXXX4421',
        shipment_number: 'SHP-SAMPLE-104',
        awb_number: 'DLV998877665',
        courier_name: 'Delhivery Express',
        receiving_report_number: 'RCV-SAMPLE-209',
        received_count: '2',
        shortage_count: '0',
        return_courier_name: 'BlueDart Return',
        return_awb_number: 'BD88771122',
        generated_at: new Date().toISOString().slice(0, 10),
        generatedAt: new Date().toISOString(),
        deviceSummary: 'iPhone 15 Pro (356789012345671), Galaxy S24 Ultra (358912345678903)',
        kycMethod: 'DIGILOCKER',
        ...(input.fieldOverrides || {}),
      };

      return {
        sellerInternalId: 0,
        orderInternalId: null,
        purchaseInternalId: null,
        paymentInternalId: null,
        shipmentInternalId: null,
        receivingReportInternalId: null,
        orderNumber: 'ORD-SAMPLE-2026',
        purchaseNumber: 'PUR-SAMPLE-2026',
        paymentReference: 'PAY-SAMPLE-8821',
        checkpointName: 'BLR-HUB-01 · Bengaluru Koramangala Hub',
        totalAmountPaise: totalPaise,
        seller: {
          publicId: 'slr_sample_001',
          name: sampleVars.seller_name,
          mobile: sampleVars.seller_mobile,
          address: sampleVars.seller_address,
          category: 'SHOP',
        },
        devices: sampleDevices,
        variables: sampleVars,
      };
    }

    // Real DB context loading
    let purchaseRow:
      | {
          id: number;
          public_id: string;
          purchase_number: string;
          sell_order_id: number;
          seller_id: number;
          total_items: number;
          total_amount_paise: number;
          approved_at: string;
        }
      | undefined;

    let paymentRow:
      | {
          id: number;
          public_id: string;
          payment_reference: string;
          purchase_record_id: number;
          seller_id: number;
          payment_mode: string;
          amount_paise: number;
          paid_at: string | null;
          created_at: string;
          bank_account_masked: string | null;
          utr_number: string | null;
        }
      | undefined;

    if (input.paymentPublicId) {
      paymentRow = this.db
        .prepare(`
          SELECT pay.id, pay.public_id, pay.payment_reference, pay.purchase_record_id,
                 pay.seller_id, pay.payment_mode, pay.amount_paise, pay.paid_at, pay.created_at,
                 sba.account_number_masked AS bank_account_masked,
                 (SELECT pref.utr_number FROM payment_references pref WHERE pref.payment_record_id = pay.id LIMIT 1) AS utr_number
          FROM payment_records pay
          LEFT JOIN seller_bank_accounts sba ON sba.id = pay.bank_account_id
          WHERE pay.public_id = ?
        `)
        .get(input.paymentPublicId) as typeof paymentRow;
      if (!paymentRow) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found');
    }

    if (input.purchasePublicId || paymentRow) {
      purchaseRow = this.db
        .prepare(`
          SELECT id, public_id, purchase_number, sell_order_id, seller_id,
                 total_items, total_amount_paise, approved_at
          FROM purchase_records
          WHERE ${input.purchasePublicId ? 'public_id = ?' : 'id = ?'}
        `)
        .get(input.purchasePublicId || paymentRow!.purchase_record_id) as typeof purchaseRow;
      if (!purchaseRow) throw new ApiError(404, 'PURCHASE_NOT_FOUND', 'Purchase record not found');
    }

    let receivingRow:
      | {
          id: number;
          public_id: string;
          report_number: string;
          shipment_id: number;
          sell_order_id: number;
          checkpoint_id: number;
          received_device_count: number;
          shortage_count: number;
          arrival_at: string;
        }
      | undefined;
    if (input.receivingReportPublicId) {
      receivingRow = this.db
        .prepare(`
          SELECT id, public_id, report_number, shipment_id, sell_order_id, checkpoint_id,
                 received_device_count, shortage_count, arrival_at
          FROM shipment_receiving_reports WHERE public_id = ?
        `)
        .get(input.receivingReportPublicId) as typeof receivingRow;
      if (!receivingRow) throw new ApiError(404, 'RECEIVING_REPORT_NOT_FOUND', 'Receiving report not found');
    }

    let shipmentRow:
      | {
          id: number;
          public_id: string;
          shipment_number: string;
          sell_order_id: number;
          seller_id: number;
          checkpoint_id: number | null;
          awb_number: string | null;
          courier_name: string | null;
          self_dispatch_courier_name: string | null;
        }
      | undefined;
    if (input.shipmentPublicId || receivingRow) {
      shipmentRow = this.db
        .prepare(`
          SELECT s.id, s.public_id, s.shipment_number, s.sell_order_id, s.seller_id,
                 s.checkpoint_id, s.awb_number, s.self_dispatch_courier_name,
                 cur.name AS courier_name
          FROM shipments s
          LEFT JOIN courier_partners cur ON cur.id = s.courier_partner_id
          WHERE ${input.shipmentPublicId ? 's.public_id = ?' : 's.id = ?'}
        `)
        .get(input.shipmentPublicId || receivingRow!.shipment_id) as typeof shipmentRow;
      if (!shipmentRow) throw new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment not found');
    }

    let orderRow:
      | {
          id: number;
          public_id: string;
          order_number: string;
          seller_id: number;
          assigned_checkpoint_id: number | null;
          total_declared_devices: number;
          expected_total_paise: number;
          final_approved_total_paise: number;
          submitted_at: string;
        }
      | undefined;

    const resolvedOrderLookup = input.orderPublicId
      ? { col: 'public_id', val: input.orderPublicId }
      : purchaseRow
      ? { col: 'id', val: purchaseRow.sell_order_id }
      : shipmentRow
      ? { col: 'id', val: shipmentRow.sell_order_id }
      : null;

    if (resolvedOrderLookup) {
      orderRow = this.db
        .prepare(`
          SELECT id, public_id, order_number, seller_id, assigned_checkpoint_id,
                 total_declared_devices, expected_total_paise, final_approved_total_paise, submitted_at
          FROM sell_orders
          WHERE ${resolvedOrderLookup.col} = ? AND deleted_at IS NULL
        `)
        .get(resolvedOrderLookup.val) as typeof orderRow;
      if (!orderRow) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Sell order not found');
    }

    const sellerLookupVal = input.sellerPublicId
      ? { col: 'sp.public_id', val: input.sellerPublicId }
      : orderRow
      ? { col: 'sp.id', val: orderRow.seller_id }
      : purchaseRow
      ? { col: 'sp.id', val: purchaseRow.seller_id }
      : shipmentRow
      ? { col: 'sp.id', val: shipmentRow.seller_id }
      : null;

    if (!sellerLookupVal) {
      throw new ApiError(400, 'SELLER_OR_ORDER_REQUIRED', 'Either sellerPublicId or orderPublicId is required');
    }

    const sellerRow = this.db
      .prepare(`
        SELECT sp.id, sp.public_id, sp.full_name, sp.seller_category,
               u.mobile_number, sb.business_name, sb.gstin
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        LEFT JOIN seller_businesses sb ON sb.seller_id = sp.id AND sb.deleted_at IS NULL
        WHERE ${sellerLookupVal.col} = ? AND sp.deleted_at IS NULL
      `)
      .get(sellerLookupVal.val) as
      | {
          id: number;
          public_id: string;
          full_name: string;
          seller_category: string;
          mobile_number: string;
          business_name: string | null;
          gstin: string | null;
        }
      | undefined;

    if (!sellerRow) {
      throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller profile not found');
    }

    const addrRow = this.db
      .prepare(`
        SELECT line1, line2, city, state, pincode
        FROM seller_addresses
        WHERE seller_id = ? AND deleted_at IS NULL
        ORDER BY is_primary DESC, id ASC
        LIMIT 1
      `)
      .get(sellerRow.id) as
      | { line1: string; line2: string | null; city: string; state: string; pincode: string }
      | undefined;

    const sellerAddress = addrRow
      ? [addrRow.line1, addrRow.line2, addrRow.city, addrRow.state, addrRow.pincode].filter(Boolean).join(', ')
      : '';

    const checkpointId = receivingRow?.checkpoint_id ?? shipmentRow?.checkpoint_id ?? orderRow?.assigned_checkpoint_id ?? null;
    let checkpointName = '';
    if (checkpointId) {
      const cp = this.db
        .prepare('SELECT code, name, city FROM checkpoints WHERE id = ?')
        .get(checkpointId) as { code: string; name: string; city: string } | undefined;
      if (cp) checkpointName = `${cp.code} · ${cp.name} (${cp.city})`;
    }

    // Fetch devices associated with purchase, shipment, or order
    let rawDevices: Array<{
      devicePublicId: string;
      brand: string;
      model: string;
      ramGb: number;
      storageGb: number;
      color: string | null;
      imei1: string;
      imei2: string | null;
      serialNumber: string | null;
      condition: string;
      pricePaise: number;
      rejectionReason: string | null;
      returnCourierName: string | null;
      returnAwbNumber: string | null;
    }> = [];

    if (purchaseRow) {
      rawDevices = this.db
        .prepare(`
          SELECT d.public_id AS devicePublicId, b.name AS brand, dm.model_name AS model,
                 dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
                 di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber,
                 d.declared_condition_grade AS condition,
                 pi.net_payable_paise AS pricePaise,
                 NULL AS rejectionReason, NULL AS returnCourierName, NULL AS returnAwbNumber
          FROM purchase_items pi
          JOIN devices d ON d.id = pi.device_id
          JOIN brands b ON b.id = d.brand_id
          JOIN device_models dm ON dm.id = d.model_id
          JOIN device_variants dv ON dv.id = d.variant_id
          JOIN device_imeis di ON di.device_id = d.id
          WHERE pi.purchase_record_id = ?
          ORDER BY pi.id ASC
        `)
        .all(purchaseRow.id) as typeof rawDevices;
    } else if (shipmentRow) {
      rawDevices = this.db
        .prepare(`
          SELECT d.public_id AS devicePublicId, b.name AS brand, dm.model_name AS model,
                 dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
                 di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber,
                 d.declared_condition_grade AS condition,
                 COALESCE(NULLIF(soi.approved_price_paise, 0), NULLIF(soi.current_offer_paise, 0), soi.initial_quote_paise, 0) AS pricePaise,
                 dr.rejection_reason AS rejectionReason,
                 dr.return_courier_name AS returnCourierName,
                 dr.return_awb_number AS returnAwbNumber
          FROM shipment_items si
          JOIN sell_order_items soi ON soi.id = si.sell_order_item_id
          JOIN devices d ON d.id = si.device_id
          JOIN brands b ON b.id = d.brand_id
          JOIN device_models dm ON dm.id = d.model_id
          JOIN device_variants dv ON dv.id = d.variant_id
          JOIN device_imeis di ON di.device_id = d.id
          LEFT JOIN device_rejections dr ON dr.sell_order_item_id = soi.id
          WHERE si.shipment_id = ?
          ORDER BY si.id ASC
        `)
        .all(shipmentRow.id) as typeof rawDevices;
    } else if (orderRow) {
      rawDevices = this.db
        .prepare(`
          SELECT d.public_id AS devicePublicId, b.name AS brand, dm.model_name AS model,
                 dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
                 di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber,
                 d.declared_condition_grade AS condition,
                 COALESCE(NULLIF(soi.approved_price_paise, 0), NULLIF(soi.current_offer_paise, 0), soi.initial_quote_paise, 0) AS pricePaise,
                 dr.rejection_reason AS rejectionReason,
                 dr.return_courier_name AS returnCourierName,
                 dr.return_awb_number AS returnAwbNumber
          FROM sell_order_items soi
          JOIN devices d ON d.id = soi.device_id
          JOIN brands b ON b.id = d.brand_id
          JOIN device_models dm ON dm.id = d.model_id
          JOIN device_variants dv ON dv.id = d.variant_id
          JOIN device_imeis di ON di.device_id = d.id
          LEFT JOIN device_rejections dr ON dr.sell_order_item_id = soi.id
          WHERE soi.sell_order_id = ?
          ORDER BY soi.id ASC
        `)
        .all(orderRow.id) as typeof rawDevices;
    }

    const devices: DeviceContextEntry[] = rawDevices.map((d, idx) => ({
      index: idx + 1,
      devicePublicId: d.devicePublicId,
      brand: d.brand,
      model: d.model,
      variant: `${d.ramGb}GB/${d.storageGb}GB${d.color ? ` ${d.color}` : ''}`,
      imei1: d.imei1,
      imei2: d.imei2,
      serialNumber: d.serialNumber,
      condition: d.condition,
      amountPaise: Number(d.pricePaise || 0),
      amountFormatted: formatInrCurrency(Number(d.pricePaise || 0)),
      rejectionReason: d.rejectionReason,
    }));

    const totalAmountPaise =
      paymentRow?.amount_paise ??
      purchaseRow?.total_amount_paise ??
      (orderRow ? orderRow.final_approved_total_paise || orderRow.expected_total_paise : 0);

    const firstDevice = devices[0];
    const quantity = devices.length || orderRow?.total_declared_devices || 0;
    const purchaseDateRaw = purchaseRow?.approved_at || orderRow?.submitted_at || '';
    const purchaseDate = purchaseDateRaw ? purchaseDateRaw.slice(0, 10) : '';
    const paymentDateRaw = paymentRow?.paid_at || paymentRow?.created_at || '';
    const paymentDate = paymentDateRaw ? paymentDateRaw.slice(0, 10) : '';
    const formattedAmount = totalAmountPaise > 0 ? formatInrCurrency(totalAmountPaise) : '';
    const amountWords = totalAmountPaise > 0 ? formatInrAmountInWords(totalAmountPaise) : '';

    const firstReturn = rawDevices.find((d) => d.returnCourierName || d.returnAwbNumber || d.rejectionReason);

    const baseVariables: Record<string, string> = {
      document_number: input.documentNumber,
      documentNumber: input.documentNumber,
      seller_name: sellerRow.full_name,
      sellerName: sellerRow.full_name,
      seller_id: sellerRow.public_id,
      sellerId: sellerRow.public_id,
      seller_address: sellerAddress,
      seller_mobile: sellerRow.mobile_number,
      sellerCategory: sellerRow.seller_category,
      seller_business_name: sellerRow.business_name || '',
      seller_gstin: sellerRow.gstin || '',
      order_id: orderRow?.order_number || '',
      order_number: orderRow?.order_number || '',
      orderNumber: orderRow?.order_number || '',
      purchase_number: purchaseRow?.purchase_number || '',
      purchaseNumber: purchaseRow?.purchase_number || '',
      purchase_date: purchaseDate,
      approvedAt: purchaseDateRaw,
      device_brand:
        devices.length > 1
          ? `${firstDevice?.brand || ''} (+${devices.length - 1} more)`
          : firstDevice?.brand || '',
      device_model:
        devices.length > 1
          ? `${firstDevice?.model || ''} (+${devices.length - 1} more)`
          : firstDevice?.model || '',
      device_variant: firstDevice?.variant || '',
      imei_1: firstDevice?.imei1 || '',
      imei_2: firstDevice?.imei2 || '',
      serial_number: firstDevice?.serialNumber || '',
      device_condition: firstDevice?.condition || '',
      quantity: quantity > 0 ? String(quantity) : '',
      totalItems: quantity > 0 ? String(quantity) : '',
      purchase_amount: formattedAmount,
      totalAmountInr: formattedAmount,
      totalAmount: formattedAmount,
      amount_in_words: amountWords,
      checkpoint_name: checkpointName,
      payment_reference: paymentRow?.payment_reference || '',
      payment_date: paymentDate,
      payment_mode: paymentRow?.payment_mode || '',
      utr_number: paymentRow?.utr_number || '',
      bank_account_masked: paymentRow?.bank_account_masked || '',
      shipment_number: shipmentRow?.shipment_number || '',
      awb_number: shipmentRow?.awb_number || '',
      courier_name: shipmentRow?.courier_name || shipmentRow?.self_dispatch_courier_name || '',
      receiving_report_number: receivingRow?.report_number || '',
      received_count: receivingRow ? String(receivingRow.received_device_count) : '',
      shortage_count: receivingRow ? String(receivingRow.shortage_count) : '',
      return_courier_name: firstReturn?.returnCourierName || '',
      return_awb_number: firstReturn?.returnAwbNumber || '',
      rejection_reason: firstReturn?.rejectionReason || '',
      generated_at: new Date().toISOString().slice(0, 10),
      generatedAt: new Date().toISOString(),
      deviceSummary: devices.map((d) => `${d.brand} ${d.model} (${d.imei1})`).join(', '),
      kycMethod: 'VERIFIED_ON_FILE',
    };

    // Apply explicit overrides first
    if (input.fieldOverrides) {
      for (const [k, v] of Object.entries(input.fieldOverrides)) {
        if (v !== undefined && v !== null) {
          baseVariables[k] = String(v);
        }
      }
    }

    // Apply template custom field mappings (e.g., vendor_name -> seller_name or literal value)
    if (input.fieldMapping) {
      for (const [customKey, sourceRef] of Object.entries(input.fieldMapping)) {
        if (baseVariables[customKey] && baseVariables[customKey].trim() !== '') continue;
        if (typeof sourceRef === 'string' && sourceRef.length > 0) {
          if (baseVariables[sourceRef] !== undefined) {
            baseVariables[customKey] = baseVariables[sourceRef];
          } else {
            baseVariables[customKey] = sourceRef;
          }
        }
      }
    }

    return {
      sellerInternalId: sellerRow.id,
      orderInternalId: orderRow?.id ?? null,
      purchaseInternalId: purchaseRow?.id ?? null,
      paymentInternalId: paymentRow?.id ?? null,
      shipmentInternalId: shipmentRow?.id ?? null,
      receivingReportInternalId: receivingRow?.id ?? null,
      orderNumber: orderRow?.order_number ?? null,
      purchaseNumber: purchaseRow?.purchase_number ?? null,
      paymentReference: paymentRow?.payment_reference ?? null,
      checkpointName: checkpointName || null,
      totalAmountPaise,
      seller: {
        publicId: sellerRow.public_id,
        name: baseVariables.seller_name || sellerRow.full_name,
        mobile: baseVariables.seller_mobile || sellerRow.mobile_number,
        address: baseVariables.seller_address || sellerAddress,
        category: sellerRow.seller_category,
      },
      devices,
      variables: baseVariables,
    };
  }

  private renderTemplateText(
    bodyTemplate: string,
    variables: Record<string, string>,
    devices: DeviceContextEntry[],
    mandatoryFields: string[]
  ): { renderedText: string; missingMandatoryFields: string[]; usedVariables: Record<string, string> } {
    const missingSet = new Set<string>();
    const mandatorySet = new Set(mandatoryFields);

    // 1. Validate mandatory fields explicitly before substituting
    for (const mf of mandatoryFields) {
      const val = variables[mf];
      if (val === undefined || val === null || String(val).trim() === '') {
        missingSet.add(mf);
      }
    }

    // 2. Render repeated {{#devices}} ... {{/devices}} blocks cleanly
    let rendered = bodyTemplate.replace(
      /\{\{#devices\}\}([\s\S]*?)\{\{\/devices\}\}/g,
      (_full, innerTpl: string) => {
        if (devices.length === 0) {
          if (mandatorySet.has('imei_1') || mandatorySet.has('device_brand')) {
            missingSet.add('devices');
          }
          return '[No devices listed]';
        }
        return devices
          .map((d) => {
            let rowStr = innerTpl;
            const rowVars: Record<string, string> = {
              ...variables,
              index: String(d.index),
              device_brand: d.brand,
              device_model: d.model,
              device_variant: d.variant,
              imei_1: d.imei1,
              imei_2: d.imei2 || 'N/A',
              serial_number: d.serialNumber || 'N/A',
              device_condition: d.condition,
              device_price: d.amountFormatted,
              rejection_reason: d.rejectionReason || 'N/A',
            };
            for (const [k, v] of Object.entries(rowVars)) {
              rowStr = rowStr.replaceAll(`{{${k}}}`, v);
            }
            return rowStr.trim();
          })
          .join('\n');
      }
    );

    // Optional {{device_rows}} / {{device_table}} shortcut
    if (rendered.includes('{{device_rows}}') || rendered.includes('{{device_table}}')) {
      const tableText = devices
        .map(
          (d) =>
            `${d.index}. ${d.brand} ${d.model} (${d.variant}) | IMEI 1: ${d.imei1}${d.imei2 ? ` | IMEI 2: ${d.imei2}` : ''} | Cond: ${d.condition} | ${d.amountFormatted}`
        )
        .join('\n');
      rendered = rendered.replaceAll('{{device_rows}}', tableText).replaceAll('{{device_table}}', tableText);
    }

    // 3. Replace scalar placeholders
    const usedVariables: Record<string, string> = {};
    rendered = rendered.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_m, key: string) => {
      const val = variables[key];
      if (val !== undefined && String(val).trim() !== '') {
        usedVariables[key] = String(val);
        return String(val);
      }
      if (mandatorySet.has(key)) {
        missingSet.add(key);
        return `{{MISSING:${key}}}`;
      }
      usedVariables[key] = 'N/A';
      return 'N/A';
    });

    for (const [k, v] of Object.entries(variables)) {
      if (v !== undefined && String(v).trim() !== '') {
        usedVariables[k] = String(v);
      }
    }

    return {
      renderedText: rendered,
      missingMandatoryFields: Array.from(missingSet),
      usedVariables,
    };
  }

  private resolveTemplateRow(input: { templatePublicId?: string; templateCode?: string; documentType?: string }) {
    if (input.templatePublicId) {
      return this.db
        .prepare('SELECT * FROM document_templates WHERE public_id = ?')
        .get(input.templatePublicId) as Record<string, unknown> | undefined;
    }
    if (input.templateCode) {
      return this.db
        .prepare("SELECT * FROM document_templates WHERE template_code = ? AND is_active = 1 AND status = 'ACTIVE' ORDER BY version DESC LIMIT 1")
        .get(input.templateCode) as Record<string, unknown> | undefined;
    }
    if (input.documentType) {
      return this.db
        .prepare("SELECT * FROM document_templates WHERE document_category = ? AND is_active = 1 AND status = 'ACTIVE' ORDER BY version DESC LIMIT 1")
        .get(input.documentType) as Record<string, unknown> | undefined;
    }
    return undefined;
  }

  // --------------------------------------------------------------------------
  // 4. DOCUMENT GENERATION & SAMPLE TESTING
  // --------------------------------------------------------------------------

  async generateDocument(
    actorUserId: number,
    input: {
      templatePublicId?: string;
      templateCode?: string;
      documentType?: string;
      sellerPublicId?: string;
      orderPublicId?: string;
      purchasePublicId?: string;
      paymentPublicId?: string;
      shipmentPublicId?: string;
      receivingReportPublicId?: string;
      triggerStage?: DocumentWorkflowStage;
      fields?: Record<string, string>;
      allowInactiveTemplateForSample?: boolean;
      isSample?: boolean;
    }
  ) {
    let tpl = this.resolveTemplateRow(input);
    if (!tpl && input.allowInactiveTemplateForSample && input.templatePublicId) {
      tpl = this.db
        .prepare('SELECT * FROM document_templates WHERE public_id = ?')
        .get(input.templatePublicId) as Record<string, unknown> | undefined;
    }
    if (!tpl) {
      throw new ApiError(404, 'TEMPLATE_NOT_FOUND', 'No active document template found for the requested code/type');
    }

    if (!input.isSample && tpl.status !== 'ACTIVE') {
      throw new ApiError(
        400,
        'TEMPLATE_NOT_ACTIVE',
        `Template ${String(tpl.template_code)} v${String(tpl.version)} is ${String(tpl.status)} and cannot generate binding legal documents`
      );
    }

    const docNumber = input.isSample ? `SAMPLE-${Date.now()}` : generateImmutableRef('DOC');
    const fieldMapping = safeJsonParse<Record<string, string>>(String(tpl.field_mapping_json || '{}'), {});
    const mandatoryFields = safeJsonParse<string[]>(String(tpl.mandatory_fields_json || '[]'), []);

    const useSampleData = Boolean(input.isSample && !input.sellerPublicId && !input.orderPublicId && !input.purchasePublicId);
    const ctx = this.buildResolvedContext({
      documentNumber: docNumber,
      sellerPublicId: input.sellerPublicId,
      orderPublicId: input.orderPublicId,
      purchasePublicId: input.purchasePublicId,
      paymentPublicId: input.paymentPublicId,
      shipmentPublicId: input.shipmentPublicId,
      receivingReportPublicId: input.receivingReportPublicId,
      fieldOverrides: input.fields,
      fieldMapping,
      useSampleData,
    });

    const { renderedText, missingMandatoryFields, usedVariables } = this.renderTemplateText(
      String(tpl.body_template),
      ctx.variables,
      ctx.devices,
      mandatoryFields
    );

    if (missingMandatoryFields.length > 0 && !input.isSample) {
      throw new ApiError(
        400,
        'MISSING_MANDATORY_DOCUMENT_FIELDS',
        `Cannot generate legal document (${String(tpl.document_category)}): missing mandatory field(s): ${missingMandatoryFields.join(', ')}`,
        { missingFields: missingMandatoryFields, documentType: tpl.document_category }
      );
    }

    const verificationToken = crypto.randomBytes(16).toString('hex');
    const snapshotPayload = {
      documentNumber: docNumber,
      templateCode: tpl.template_code,
      templateVersion: Number(tpl.version),
      documentType: tpl.document_category,
      variables: usedVariables,
      devices: ctx.devices,
      renderedText,
    };
    const contentHash = sha256Hex(JSON.stringify(snapshotPayload));

    let sourcePdfBuffer: Buffer | null = null;
    if (tpl.source_format === 'PDF' && tpl.source_file_id) {
      const sf = this.db
        .prepare('SELECT relative_storage_path FROM stored_files WHERE id = ? AND deleted_at IS NULL')
        .get(Number(tpl.source_file_id)) as { relative_storage_path: string } | undefined;
      if (sf) {
        sourcePdfBuffer = this.storage.readPrivateFileBuffer(sf.relative_storage_path);
      }
    }

    const requiresSellerSig = Number(tpl.requires_seller_signature) === 1;
    const requiresAdminSig = Number(tpl.requires_admin_signature) === 1;
    const initialStatus = requiresSellerSig || requiresAdminSig ? 'PENDING_SIGNATURE' : 'GENERATED';
    const generatedAt = new Date().toISOString();

    const pdfDevices: LegalPdfDeviceRow[] = ctx.devices.map((d) => ({
      index: d.index,
      brand: d.brand,
      model: d.model,
      variant: d.variant,
      imei1: d.imei1,
      imei2: d.imei2,
      serialNumber: d.serialNumber,
      condition: d.condition,
      quantity: 1,
      amountFormatted: d.amountFormatted,
    }));

    const pdfBuffer = await buildPhase8LegalPdf({
      branding: this.getBrandingConfig(),
      title: String(tpl.title || tpl.template_name),
      documentType: String(tpl.document_category),
      documentNumber: docNumber,
      templateVersionLabel: String(tpl.version_label || `v${tpl.version}.0`),
      effectiveDate: String(tpl.effective_date || ''),
      status: initialStatus,
      isSample: input.isSample,
      generatedAt: generatedAt.slice(0, 19).replace('T', ' '),
      orderNumber: ctx.orderNumber,
      purchaseNumber: ctx.purchaseNumber,
      paymentReference: ctx.paymentReference,
      checkpointName: ctx.checkpointName,
      seller: ctx.seller,
      devices: pdfDevices,
      renderedLegalBody: renderedText,
      totalAmountFormatted: ctx.totalAmountPaise > 0 ? formatInrCurrency(ctx.totalAmountPaise) : undefined,
      amountInWords: ctx.totalAmountPaise > 0 ? formatInrAmountInWords(ctx.totalAmountPaise) : undefined,
      requiresSellerSignature: requiresSellerSig,
      requiresAdminSignature: requiresAdminSig,
      signatures: [],
      contentHash,
      verificationToken,
      sourcePdfBuffer,
      fieldValuesMap: usedVariables,
    });

    if (input.isSample) {
      return {
        isSample: true,
        documentNumber: docNumber,
        templatePublicId: String(tpl.public_id),
        templateCode: String(tpl.template_code),
        templateVersion: Number(tpl.version),
        documentType: String(tpl.document_category),
        missingMandatoryFields,
        renderedPreview: renderedText,
        resolvedVariables: usedVariables,
        deviceCount: ctx.devices.length,
        pdfBase64: pdfBuffer.toString('base64'),
        pdfByteLength: pdfBuffer.length,
      };
    }

    const sellerOwnerRow = this.db
      .prepare('SELECT user_id FROM seller_profiles WHERE id = ?')
      .get(ctx.sellerInternalId) as { user_id: number } | undefined;

    const savedPdf = this.storage.savePrivateFile({
      ownerUserId: sellerOwnerRow?.user_id ?? actorUserId,
      createdByUserId: actorUserId,
      category: 'GENERATED_PDF',
      originalFilename: `${docNumber}.pdf`,
      buffer: pdfBuffer,
    });

    const docPublicId = generatePublicId('doc');

    return this.db.transaction(() => {
      const docRes = this.db
        .prepare(`
          INSERT INTO documents (
            public_id, document_number, template_id, template_version, template_version_label,
            seller_id, sell_order_id, purchase_record_id, payment_record_id, shipment_id, receiving_report_id,
            document_type, status, storage_file_id, generated_pdf_file_id,
            content_hash, pdf_sha256_hash, qr_verification_token,
            field_values_snapshot_json, rendered_body_snapshot, trigger_stage,
            is_immutable, is_sample, generated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
        `)
        .run(
          docPublicId,
          docNumber,
          Number(tpl.id),
          Number(tpl.version),
          String(tpl.version_label || `v${tpl.version}.0`),
          ctx.sellerInternalId,
          ctx.orderInternalId,
          ctx.purchaseInternalId,
          ctx.paymentInternalId,
          ctx.shipmentInternalId,
          ctx.receivingReportInternalId,
          String(tpl.document_category),
          initialStatus,
          savedPdf.id,
          savedPdf.id,
          contentHash,
          savedPdf.sha256,
          verificationToken,
          JSON.stringify(usedVariables),
          renderedText,
          input.triggerStage || String(tpl.applicable_stage || 'MANUAL'),
          actorUserId
        );

      const documentId = Number(docRes.lastInsertRowid);
      const insertField = this.db.prepare(
        'INSERT INTO document_fields (document_id, field_key, field_value) VALUES (?, ?, ?)'
      );
      for (const [k, v] of Object.entries(usedVariables)) {
        insertField.run(documentId, k, String(v));
      }

      this.db
        .prepare(
          'INSERT INTO document_versions (document_id, version_number, storage_file_id, content_hash, created_by) VALUES (?, 1, ?, ?, ?)'
        )
        .run(documentId, savedPdf.id, contentHash, actorUserId);

      this.audit.record({
        actorUserId,
        actorType: 'ADMIN',
        action: 'DOCUMENT_GENERATED',
        entityType: 'documents',
        entityId: docPublicId,
        after: {
          documentNumber: docNumber,
          documentType: tpl.document_category,
          templateCode: tpl.template_code,
          templateVersion: Number(tpl.version),
          status: initialStatus,
          contentHash,
          pdfSha256: savedPdf.sha256,
          triggerStage: input.triggerStage || tpl.applicable_stage,
        },
      });

      if (sellerOwnerRow?.user_id) {
        const docLabel = DOCUMENT_TYPE_LABELS[String(tpl.document_category)] || String(tpl.document_category);
        this.communication.notifyEvent({
          userId: sellerOwnerRow.user_id,
          eventType: 'DOCUMENT_AVAILABLE',
          category: 'DOCUMENTS',
          title: `Document Available: ${docLabel} (${docNumber})`,
          body: `${docLabel} ${docNumber}${ctx.orderNumber ? ` for order ${ctx.orderNumber}` : ''} is ready in your Document Library${requiresSellerSig ? ' and awaits your e-signature.' : '.'}`,
          referenceType: 'documents',
          referenceId: docPublicId,
          deepLink: `/documents/${docPublicId}`,
        });
      }

      return {
        publicId: docPublicId,
        documentNumber: docNumber,
        documentType: String(tpl.document_category),
        templateCode: String(tpl.template_code),
        templateVersion: Number(tpl.version),
        templateVersionLabel: String(tpl.version_label || `v${tpl.version}.0`),
        status: initialStatus,
        contentHash,
        pdfSha256: savedPdf.sha256,
        verificationToken,
        deviceCount: ctx.devices.length,
        renderedPreview: renderedText,
      };
    })();
  }

  async triggerStageDocuments(
    actorUserId: number,
    stage: DocumentWorkflowStage,
    refs: {
      sellerPublicId?: string;
      orderPublicId?: string;
      purchasePublicId?: string;
      paymentPublicId?: string;
      shipmentPublicId?: string;
      receivingReportPublicId?: string;
    },
    options?: { automatic?: boolean; strict?: boolean; forceRegenerate?: boolean }
  ) {
    const masterEnabled = this.settings.getBoolean('documents.auto_trigger_enabled', true);
    if (options?.automatic && !masterEnabled) {
      return { triggered: [], skipped: ['AUTO_TRIGGER_DISABLED'], blocked: [] };
    }

    const rules = this.db
      .prepare(`
        SELECT rule_code AS ruleCode, document_type AS documentType,
               auto_generate AS autoGenerate, blocking_before_next_stage AS blocking
        FROM document_generation_rules
        WHERE trigger_stage = ? AND is_enabled = 1
      `)
      .all(stage) as Array<{ ruleCode: string; documentType: string; autoGenerate: number; blocking: number }>;

    const triggered: Array<{ documentNumber: string; documentType: string; publicId: string }> = [];
    const skipped: string[] = [];
    const blocked: Array<{ documentType: string; reason: string; missingFields?: string[] }> = [];

    for (const rule of rules) {
      if (options?.automatic && rule.autoGenerate !== 1) {
        skipped.push(`${rule.documentType}:AUTO_OFF`);
        continue;
      }

      // Check idempotency if not forceRegenerate
      if (!options?.forceRegenerate) {
        const orderRow = refs.orderPublicId
          ? (this.db.prepare('SELECT id FROM sell_orders WHERE public_id = ?').get(refs.orderPublicId) as { id: number } | undefined)
          : undefined;
        const purchaseRow = refs.purchasePublicId
          ? (this.db.prepare('SELECT id FROM purchase_records WHERE public_id = ?').get(refs.purchasePublicId) as { id: number } | undefined)
          : undefined;
        const paymentRow = refs.paymentPublicId
          ? (this.db.prepare('SELECT id FROM payment_records WHERE public_id = ?').get(refs.paymentPublicId) as { id: number } | undefined)
          : undefined;

        let dupSql = "SELECT public_id FROM documents WHERE document_type = ? AND status != 'VOID' AND is_sample = 0";
        const dupParams: unknown[] = [rule.documentType];
        if (paymentRow) {
          dupSql += ' AND payment_record_id = ?';
          dupParams.push(paymentRow.id);
        } else if (purchaseRow) {
          dupSql += ' AND purchase_record_id = ?';
          dupParams.push(purchaseRow.id);
        } else if (orderRow) {
          dupSql += ' AND sell_order_id = ?';
          dupParams.push(orderRow.id);
        } else {
          dupSql += ' AND 1=0';
        }
        const existing = this.db.prepare(dupSql).get(...dupParams) as { public_id: string } | undefined;
        if (existing) {
          skipped.push(`${rule.documentType}:ALREADY_EXISTS`);
          continue;
        }
      }

      try {
        const generated = await this.generateDocument(actorUserId, {
          documentType: rule.documentType,
          triggerStage: stage,
          ...refs,
        });
        if ('publicId' in generated) {
          triggered.push({
            publicId: generated.publicId,
            documentNumber: generated.documentNumber,
            documentType: generated.documentType,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && (options?.strict || rule.blocking === 1)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'Generation blocked';
        const missingFields =
          err instanceof ApiError && err.details && typeof err.details === 'object' && 'missingFields' in err.details
            ? ((err.details as { missingFields?: string[] }).missingFields ?? [])
            : undefined;
        blocked.push({ documentType: rule.documentType, reason: msg, missingFields });
        this.audit.record({
          actorUserId,
          actorType: 'SYSTEM',
          action: 'DOCUMENT_AUTO_GENERATION_SKIPPED',
          entityType: 'document_generation_rules',
          entityId: rule.ruleCode,
          after: { stage, reason: msg, missingFields },
        });
      }
    }

    return { triggered, skipped, blocked };
  }

  // --------------------------------------------------------------------------
  // 5. ELECTRONIC SIGNATURES, CONSENT & IMMUTABLE PDF SNAPSHOT REFRESH
  // --------------------------------------------------------------------------

  async signDocument(
    userId: number,
    signerRole: 'SELLER' | 'ADMIN' | 'WITNESS',
    documentPublicId: string,
    input: {
      signatureMethod: 'OTP_E_SIGN' | 'DRAWN_SIGNATURE' | 'AADHAAR_ESIGN_REF' | 'ADMIN_DIGITAL_SIGN' | 'ELECTRONIC_CONSENT';
      signatureReference: string;
      consentText: string;
      consentVersion?: string;
      signatureProvider?: string;
    },
    meta: { ipAddress?: string; userAgent?: string; sellerIdFilter?: number }
  ) {
    const doc = this.db
      .prepare(`
        SELECT d.id, d.public_id, d.document_number, d.seller_id, d.template_id, d.template_version,
               d.template_version_label, d.document_type, d.status, d.content_hash, d.qr_verification_token,
               d.rendered_body_snapshot, d.field_values_snapshot_json, d.sell_order_id, d.purchase_record_id,
               d.payment_record_id, d.generated_at,
               dt.title AS templateTitle, dt.effective_date AS effectiveDate, dt.source_format AS sourceFormat,
               dt.source_file_id AS sourceFileId, dt.requires_seller_signature AS requiresSellerSig,
               dt.requires_admin_signature AS requiresAdminSig
        FROM documents d
        JOIN document_templates dt ON dt.id = d.template_id
        WHERE d.public_id = ?
      `)
      .get(documentPublicId) as Record<string, unknown> | undefined;

    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }
    if (meta.sellerIdFilter !== undefined && Number(doc.seller_id) !== meta.sellerIdFilter) {
      throw new ApiError(403, 'FORBIDDEN', 'Document does not belong to this seller');
    }
    if (doc.status === 'VOID') {
      throw new ApiError(400, 'DOCUMENT_VOID', 'Void document cannot be signed');
    }

    const userRow = this.db
      .prepare(`
        SELECT u.public_id, u.mobile_number, u.email, au.employee_code
        FROM users u
        LEFT JOIN admin_users au ON au.user_id = u.id
        WHERE u.id = ?
      `)
      .get(userId) as
      | { public_id: string; mobile_number: string; email: string | null; employee_code: string | null }
      | undefined;

    const signerIdentityRef = userRow?.employee_code
      ? `${userRow.employee_code} (${userRow.public_id})`
      : `${userRow?.mobile_number || 'verified-user'} (${userRow?.public_id || userId})`;

    const consentVersion =
      input.consentVersion?.trim() ||
      this.settings.getJson<string>('documents.consent_version', '2026.1') ||
      '2026.1';
    const provider =
      input.signatureProvider?.trim() ||
      (input.signatureMethod === 'AADHAAR_ESIGN_REF'
        ? 'NSDL_PROTEAN_ESIGN'
        : input.signatureMethod === 'OTP_E_SIGN'
        ? 'RECOM_OTP_ESIGN_GATEWAY'
        : 'RECOM_DIGITAL_VAULT');

    const sigPublicId = generatePublicId('sig');
    const docVersionRow = this.db
      .prepare('SELECT COALESCE(MAX(version_number), 1) AS maxVer FROM document_versions WHERE document_id = ?')
      .get(Number(doc.id)) as { maxVer: number };
    const currentDocVersion = Number(docVersionRow.maxVer || 1);

    this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO document_signatures (
            public_id, document_id, document_version, document_hash,
            signer_user_id, signer_role, signer_identity_ref,
            signature_method, signature_provider, signature_reference,
            consent_version, consent_text_snapshot, ip_address, user_agent, audit_metadata_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          sigPublicId,
          Number(doc.id),
          currentDocVersion,
          String(doc.content_hash),
          userId,
          signerRole,
          signerIdentityRef,
          input.signatureMethod,
          provider,
          input.signatureReference.trim(),
          consentVersion,
          input.consentText.trim(),
          meta.ipAddress ?? null,
          meta.userAgent ?? null,
          JSON.stringify({
            signedAtIso: new Date().toISOString(),
            documentNumber: doc.document_number,
            templateVersion: doc.template_version,
          })
        );

      this.db
        .prepare(
          'INSERT INTO document_consents (document_id, user_id, consent_text, consent_version, agreed, ip_address, user_agent) VALUES (?, ?, ?, ?, 1, ?, ?)'
        )
        .run(Number(doc.id), userId, input.consentText.trim(), consentVersion, meta.ipAddress ?? null, meta.userAgent ?? null);

      this.db
        .prepare("UPDATE documents SET status = 'SIGNED', updated_at = datetime('now') WHERE id = ?")
        .run(Number(doc.id));

      this.audit.record({
        actorUserId: userId,
        actorType: signerRole === 'SELLER' ? 'SELLER' : 'ADMIN',
        action: 'DOCUMENT_SIGNED',
        entityType: 'documents',
        entityId: documentPublicId,
        after: {
          signaturePublicId: sigPublicId,
          signerRole,
          signatureMethod: input.signatureMethod,
          signatureProvider: provider,
          consentVersion,
          documentHash: doc.content_hash,
        },
      });
    })();

    // Refresh stored PDF snapshot so downloaded PDFs embed the live cryptographic signature block
    try {
      await this.rebuildAndStoreDocumentPdf(Number(doc.id), userId);
    } catch {
      // Non-fatal if rebuilding PDF dynamically on download succeeds anyway
    }

    return {
      signaturePublicId: sigPublicId,
      documentPublicId,
      documentNumber: String(doc.document_number),
      status: 'SIGNED',
      documentHash: String(doc.content_hash),
      signerIdentityRef,
      consentVersion,
      signatureProvider: provider,
    };
  }

  voidDocument(adminUserId: number, documentPublicId: string, reason: string) {
    const doc = this.db
      .prepare('SELECT id, status, document_number FROM documents WHERE public_id = ?')
      .get(documentPublicId) as { id: number; status: string; document_number: string } | undefined;

    if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    if (doc.status === 'VOID') throw new ApiError(400, 'ALREADY_VOID', 'Document is already void');

    this.db
      .prepare("UPDATE documents SET status = 'VOID', void_reason = ?, updated_at = datetime('now') WHERE id = ?")
      .run(reason.trim(), doc.id);

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'DOCUMENT_VOIDED',
      entityType: 'documents',
      entityId: documentPublicId,
      before: { status: doc.status },
      after: { status: 'VOID', reason: reason.trim() },
    });

    return { publicId: documentPublicId, documentNumber: doc.document_number, status: 'VOID' };
  }

  // --------------------------------------------------------------------------
  // 6. PRIVATE PDF BUILD / RENDER / SECURITY & QR VERIFICATION
  // --------------------------------------------------------------------------

  private async buildPdfForDocumentId(documentId: number): Promise<{ filename: string; buffer: Buffer }> {
    const doc = this.db
      .prepare(`
        SELECT d.*, dt.title AS templateTitle, dt.template_name AS templateName,
               dt.body_template AS bodyTemplate, dt.effective_date AS effectiveDate,
               dt.source_format AS sourceFormat, dt.source_file_id AS sourceFileId,
               dt.requires_seller_signature AS requiresSellerSig,
               dt.requires_admin_signature AS requiresAdminSig,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               sp.seller_category AS sellerCategory, u.mobile_number AS sellerMobile,
               so.order_number AS orderNumber, pr.purchase_number AS purchaseNumber,
               pay.payment_reference AS paymentReference
        FROM documents d
        JOIN document_templates dt ON dt.id = d.template_id
        JOIN seller_profiles sp ON sp.id = d.seller_id
        JOIN users u ON u.id = sp.user_id
        LEFT JOIN sell_orders so ON so.id = d.sell_order_id
        LEFT JOIN purchase_records pr ON pr.id = d.purchase_record_id
        LEFT JOIN payment_records pay ON pay.id = d.payment_record_id
        WHERE d.id = ?
      `)
      .get(documentId) as Record<string, unknown> | undefined;

    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    const fieldMap = safeJsonParse<Record<string, string>>(String(doc.field_values_snapshot_json || '{}'), {});
    let renderedBody = doc.rendered_body_snapshot ? String(doc.rendered_body_snapshot) : '';
    if (!renderedBody) {
      renderedBody = String(doc.bodyTemplate || '');
      const fieldRows = this.db
        .prepare('SELECT field_key, field_value FROM document_fields WHERE document_id = ?')
        .all(documentId) as Array<{ field_key: string; field_value: string }>;
      for (const f of fieldRows) {
        fieldMap[f.field_key] = f.field_value;
        renderedBody = renderedBody.replaceAll(`{{${f.field_key}}}`, f.field_value);
      }
    }

    const signatures = this.db
      .prepare(`
        SELECT signer_role AS signerRole, signer_identity_ref AS signerIdentityRef,
               signature_method AS signatureMethod, signature_provider AS signatureProvider,
               signature_reference AS signatureReference, consent_version AS consentVersion,
               document_version AS documentVersion, document_hash AS documentHash,
               signed_at AS signedAt
        FROM document_signatures
        WHERE document_id = ?
        ORDER BY id ASC
      `)
      .all(documentId) as LegalPdfSignatureRecord[];

    let devices: LegalPdfDeviceRow[] = [];
    if (doc.purchase_record_id) {
      const rows = this.db
        .prepare(`
          SELECT b.name AS brand, dm.model_name AS model, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
                 di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber,
                 d.declared_condition_grade AS condition, pi.net_payable_paise AS amountPaise
          FROM purchase_items pi
          JOIN devices d ON d.id = pi.device_id
          JOIN brands b ON b.id = d.brand_id
          JOIN device_models dm ON dm.id = d.model_id
          JOIN device_variants dv ON dv.id = d.variant_id
          JOIN device_imeis di ON di.device_id = d.id
          WHERE pi.purchase_record_id = ?
          ORDER BY pi.id ASC
        `)
        .all(Number(doc.purchase_record_id)) as Array<Record<string, unknown>>;
      devices = rows.map((r, i) => ({
        index: i + 1,
        brand: String(r.brand),
        model: String(r.model),
        variant: `${r.ramGb}GB/${r.storageGb}GB`,
        imei1: String(r.imei1),
        imei2: r.imei2 ? String(r.imei2) : null,
        serialNumber: r.serialNumber ? String(r.serialNumber) : null,
        condition: String(r.condition),
        amountFormatted: formatInrCurrency(Number(r.amountPaise || 0)),
      }));
    } else if (doc.sell_order_id) {
      const rows = this.db
        .prepare(`
          SELECT b.name AS brand, dm.model_name AS model, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
                 di.imei_1 AS imei1, di.imei_2 AS imei2, d.serial_number AS serialNumber,
                 d.declared_condition_grade AS condition,
                 COALESCE(NULLIF(soi.approved_price_paise, 0), NULLIF(soi.current_offer_paise, 0), soi.initial_quote_paise, 0) AS amountPaise
          FROM sell_order_items soi
          JOIN devices d ON d.id = soi.device_id
          JOIN brands b ON b.id = d.brand_id
          JOIN device_models dm ON dm.id = d.model_id
          JOIN device_variants dv ON dv.id = d.variant_id
          JOIN device_imeis di ON di.device_id = d.id
          WHERE soi.sell_order_id = ?
          ORDER BY soi.id ASC
        `)
        .all(Number(doc.sell_order_id)) as Array<Record<string, unknown>>;
      devices = rows.map((r, i) => ({
        index: i + 1,
        brand: String(r.brand),
        model: String(r.model),
        variant: `${r.ramGb}GB/${r.storageGb}GB`,
        imei1: String(r.imei1),
        imei2: r.imei2 ? String(r.imei2) : null,
        serialNumber: r.serialNumber ? String(r.serialNumber) : null,
        condition: String(r.condition),
        amountFormatted: formatInrCurrency(Number(r.amountPaise || 0)),
      }));
    }

    let sourcePdfBuffer: Buffer | null = null;
    if (doc.sourceFormat === 'PDF' && doc.sourceFileId) {
      const sf = this.db
        .prepare('SELECT relative_storage_path FROM stored_files WHERE id = ? AND deleted_at IS NULL')
        .get(Number(doc.sourceFileId)) as { relative_storage_path: string } | undefined;
      if (sf) {
        sourcePdfBuffer = this.storage.readPrivateFileBuffer(sf.relative_storage_path);
      }
    }

    const buffer = await buildPhase8LegalPdf({
      branding: this.getBrandingConfig(),
      title: String(doc.templateTitle || doc.templateName || doc.document_type),
      documentType: String(doc.document_type),
      documentNumber: String(doc.document_number),
      templateVersionLabel: String(doc.template_version_label || `v${doc.template_version || 1}.0`),
      effectiveDate: doc.effectiveDate ? String(doc.effectiveDate) : undefined,
      status: String(doc.status),
      generatedAt: String(doc.generated_at),
      orderNumber: (doc.orderNumber as string | null) || fieldMap.order_id || null,
      purchaseNumber: (doc.purchaseNumber as string | null) || fieldMap.purchase_number || null,
      paymentReference: (doc.paymentReference as string | null) || fieldMap.payment_reference || null,
      checkpointName: fieldMap.checkpoint_name || null,
      seller: {
        publicId: String(doc.sellerPublicId),
        name: fieldMap.seller_name || String(doc.sellerName),
        mobile: fieldMap.seller_mobile || String(doc.sellerMobile),
        address: fieldMap.seller_address || 'On file',
        category: String(doc.sellerCategory || ''),
      },
      devices,
      renderedLegalBody: renderedBody,
      totalAmountFormatted: fieldMap.purchase_amount || fieldMap.totalAmountInr || undefined,
      amountInWords: fieldMap.amount_in_words || undefined,
      requiresSellerSignature: Number(doc.requiresSellerSig) === 1,
      requiresAdminSignature: Number(doc.requiresAdminSig) === 1,
      signatures,
      contentHash: String(doc.content_hash),
      verificationToken: doc.qr_verification_token ? String(doc.qr_verification_token) : null,
      sourcePdfBuffer,
      fieldValuesMap: fieldMap,
    });

    return { filename: `${String(doc.document_number)}.pdf`, buffer };
  }

  private async rebuildAndStoreDocumentPdf(documentId: number, actorUserId: number) {
    const { filename, buffer } = await this.buildPdfForDocumentId(documentId);
    const docMeta = this.db
      .prepare(`
        SELECT d.seller_id, sp.user_id AS sellerUserId
        FROM documents d JOIN seller_profiles sp ON sp.id = d.seller_id
        WHERE d.id = ?
      `)
      .get(documentId) as { seller_id: number; sellerUserId: number } | undefined;

    const saved = this.storage.savePrivateFile({
      ownerUserId: docMeta?.sellerUserId ?? actorUserId,
      createdByUserId: actorUserId,
      category: 'GENERATED_PDF',
      originalFilename: filename,
      buffer,
    });

    const maxVer = this.db
      .prepare('SELECT COALESCE(MAX(version_number), 0) AS m FROM document_versions WHERE document_id = ?')
      .get(documentId) as { m: number };
    const nextVer = Number(maxVer.m) + 1;

    this.db
      .prepare('UPDATE documents SET generated_pdf_file_id = ?, pdf_sha256_hash = ? WHERE id = ?')
      .run(saved.id, saved.sha256, documentId);

    this.db
      .prepare('INSERT INTO document_versions (document_id, version_number, storage_file_id, content_hash, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(documentId, nextVer, saved.id, saved.sha256, actorUserId);
  }

  async getDocumentPdfForActor(
    documentPublicId: string,
    actor: { userId: number; userType: 'SELLER' | 'ADMIN'; sellerId?: number; permissions: string[]; isSuperAdmin?: boolean }
  ): Promise<{ filename: string; buffer: Buffer }> {
    const doc = this.db
      .prepare('SELECT id, seller_id AS sellerId, document_number AS documentNumber, generated_pdf_file_id AS pdfFileId FROM documents WHERE public_id = ?')
      .get(documentPublicId) as
      | { id: number; sellerId: number; documentNumber: string; pdfFileId: number | null }
      | undefined;

    if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');

    if (actor.userType === 'SELLER') {
      if (doc.sellerId !== actor.sellerId) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this document');
      }
    } else if (!actor.isSuperAdmin && !actor.permissions.includes('documents:read')) {
      throw new ApiError(403, 'PERMISSION_DENIED', 'Missing documents:read permission');
    }

    if (doc.pdfFileId) {
      const sf = this.db
        .prepare('SELECT relative_storage_path FROM stored_files WHERE id = ? AND deleted_at IS NULL')
        .get(doc.pdfFileId) as { relative_storage_path: string } | undefined;
      if (sf) {
        try {
          const buf = this.storage.readPrivateFileBuffer(sf.relative_storage_path);
          return { filename: `${doc.documentNumber}.pdf`, buffer: buf };
        } catch {
          // Rebuild cleanly if missing on disk
        }
      }
    }

    return this.buildPdfForDocumentId(doc.id);
  }

  createSignedDocumentUrl(
    documentPublicId: string,
    actor: { userId: number; userType: 'SELLER' | 'ADMIN'; sellerId?: number; permissions: string[]; isSuperAdmin?: boolean },
    ttlSeconds = 300
  ) {
    const doc = this.db
      .prepare('SELECT id, seller_id AS sellerId, document_number AS documentNumber FROM documents WHERE public_id = ?')
      .get(documentPublicId) as { id: number; sellerId: number; documentNumber: string } | undefined;

    if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    if (actor.userType === 'SELLER') {
      if (doc.sellerId !== actor.sellerId) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this document');
      }
    } else if (!actor.isSuperAdmin && !actor.permissions.includes('documents:read')) {
      throw new ApiError(403, 'PERMISSION_DENIED', 'Missing documents:read permission');
    }

    const boundedTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 30), 3600);
    const expiresEpoch = Math.floor(Date.now() / 1000) + boundedTtl;
    const sig = hmacSha256(`doc:${documentPublicId}:${expiresEpoch}`, this.config.fileUrlSecret);

    return {
      url: `/api/v1/documents/${documentPublicId}/download?expires=${expiresEpoch}&sig=${sig}`,
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
      documentNumber: doc.documentNumber,
    };
  }

  async downloadBySignedUrl(documentPublicId: string, expires: string, sig: string) {
    const expiresEpoch = Number(expires);
    if (!Number.isFinite(expiresEpoch) || expiresEpoch < Math.floor(Date.now() / 1000)) {
      throw new ApiError(403, 'INVALID_OR_EXPIRED_SIGNATURE', 'Signed document link is invalid or expired');
    }
    const expected = hmacSha256(`doc:${documentPublicId}:${expiresEpoch}`, this.config.fileUrlSecret);
    if (!timingSafeEqualStrings(sig, expected)) {
      throw new ApiError(403, 'INVALID_OR_EXPIRED_SIGNATURE', 'Signed document signature mismatch');
    }

    const doc = this.db
      .prepare('SELECT id, document_number AS documentNumber, generated_pdf_file_id AS pdfFileId FROM documents WHERE public_id = ?')
      .get(documentPublicId) as { id: number; documentNumber: string; pdfFileId: number | null } | undefined;
    if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');

    if (doc.pdfFileId) {
      const sf = this.db
        .prepare('SELECT relative_storage_path FROM stored_files WHERE id = ? AND deleted_at IS NULL')
        .get(doc.pdfFileId) as { relative_storage_path: string } | undefined;
      if (sf) {
        try {
          return { filename: `${doc.documentNumber}.pdf`, buffer: this.storage.readPrivateFileBuffer(sf.relative_storage_path) };
        } catch {
          // Fall through to build
        }
      }
    }
    return this.buildPdfForDocumentId(doc.id);
  }

  verifyDocumentByToken(verificationToken: string) {
    const doc = this.db
      .prepare(`
        SELECT d.id, d.public_id AS publicId, d.document_number AS documentNumber,
               d.document_type AS documentType, d.status, d.template_version AS templateVersion,
               d.template_version_label AS templateVersionLabel, d.content_hash AS contentHash,
               d.pdf_sha256_hash AS pdfSha256Hash, d.generated_at AS generatedAt,
               dt.title AS templateTitle, so.order_number AS orderNumber
        FROM documents d
        JOIN document_templates dt ON dt.id = d.template_id
        LEFT JOIN sell_orders so ON so.id = d.sell_order_id
        WHERE d.qr_verification_token = ?
      `)
      .get(verificationToken) as Record<string, unknown> | undefined;

    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_VERIFICATION_NOT_FOUND', 'Document verification token is invalid');
    }

    const signatures = this.db
      .prepare(`
        SELECT signer_role AS signerRole, signature_method AS signatureMethod,
               signature_provider AS signatureProvider, consent_version AS consentVersion,
               signed_at AS signedAt
        FROM document_signatures
        WHERE document_id = ?
        ORDER BY id ASC
      `)
      .all(Number(doc.id));

    return {
      verified: doc.status !== 'VOID',
      publicId: doc.publicId,
      documentNumber: doc.documentNumber,
      documentType: doc.documentType,
      templateTitle: doc.templateTitle,
      templateVersionLabel: doc.templateVersionLabel,
      status: doc.status,
      orderNumber: doc.orderNumber || null,
      contentHash: doc.contentHash,
      pdfSha256Hash: doc.pdfSha256Hash || null,
      generatedAt: doc.generatedAt,
      isSigned: doc.status === 'SIGNED' && signatures.length > 0,
      signatureCount: signatures.length,
      signatures,
    };
  }

  // --------------------------------------------------------------------------
  // 7. ADMIN & SELLER QUERIES
  // --------------------------------------------------------------------------

  listDocumentsAdmin(
    pagination: { limit: number; offset: number },
    filters?: { documentType?: string; status?: string; search?: string; sellerPublicId?: string; orderPublicId?: string }
  ) {
    const conds = ['doc.is_sample = 0'];
    const params: unknown[] = [];

    if (filters?.documentType && filters.documentType !== 'ALL') {
      const aliases = TYPE_ALIAS_MAP[filters.documentType];
      if (aliases) {
        conds.push(`doc.document_type IN (${aliases.map(() => '?').join(',')})`);
        params.push(...aliases);
      } else {
        conds.push('doc.document_type = ?');
        params.push(filters.documentType);
      }
    }
    if (filters?.status && filters.status !== 'ALL') {
      conds.push('doc.status = ?');
      params.push(filters.status);
    }
    if (filters?.sellerPublicId) {
      conds.push('sp.public_id = ?');
      params.push(filters.sellerPublicId);
    }
    if (filters?.orderPublicId) {
      conds.push('so.public_id = ?');
      params.push(filters.orderPublicId);
    }
    if (filters?.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      conds.push('(doc.document_number LIKE ? OR sp.full_name LIKE ? OR COALESCE(so.order_number, \'\') LIKE ? OR COALESCE(pr.purchase_number, \'\') LIKE ?)');
      params.push(like, like, like, like);
    }

    const where = conds.join(' AND ');
    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM documents doc
        JOIN seller_profiles sp ON sp.id = doc.seller_id
        LEFT JOIN sell_orders so ON so.id = doc.sell_order_id
        LEFT JOIN purchase_records pr ON pr.id = doc.purchase_record_id
        WHERE ${where}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT doc.public_id AS publicId, doc.document_number AS documentNumber,
               doc.document_type AS documentType, doc.status, doc.content_hash AS contentHash,
               doc.pdf_sha256_hash AS pdfSha256Hash, doc.qr_verification_token AS qrVerificationToken,
               doc.template_version AS templateVersion, doc.template_version_label AS templateVersionLabel,
               doc.trigger_stage AS triggerStage, doc.generated_at AS generatedAt,
               dt.template_code AS templateCode, dt.title AS templateTitle, dt.source_format AS sourceFormat,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               pr.public_id AS purchasePublicId, pr.purchase_number AS purchaseNumber,
               pay.public_id AS paymentPublicId, pay.payment_reference AS paymentReference,
               (SELECT COUNT(*) FROM document_signatures ds WHERE ds.document_id = doc.id) AS signatureCount,
               (SELECT MAX(ds.signed_at) FROM document_signatures ds WHERE ds.document_id = doc.id) AS lastSignedAt
        FROM documents doc
        JOIN document_templates dt ON dt.id = doc.template_id
        JOIN seller_profiles sp ON sp.id = doc.seller_id
        LEFT JOIN sell_orders so ON so.id = doc.sell_order_id
        LEFT JOIN purchase_records pr ON pr.id = doc.purchase_record_id
        LEFT JOIN payment_records pay ON pay.id = doc.payment_record_id
        WHERE ${where}
        ORDER BY doc.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    const templates = this.listTemplates();
    const rules = this.listGenerationRules();

    return { items, total: countRow.cnt, templates, rules };
  }

  getDocumentDetailFull(
    documentPublicId: string,
    actor: { userId: number; userType: 'SELLER' | 'ADMIN'; sellerId?: number; permissions: string[]; isSuperAdmin?: boolean }
  ) {
    const doc = this.db
      .prepare(`
        SELECT d.id, d.public_id AS publicId, d.document_number AS documentNumber,
               d.seller_id AS sellerId, d.document_type AS documentType,
               d.status, d.content_hash AS contentHash, d.pdf_sha256_hash AS pdfSha256Hash,
               d.qr_verification_token AS qrVerificationToken,
               d.template_version AS templateVersion, d.template_version_label AS templateVersionLabel,
               d.trigger_stage AS triggerStage, d.rendered_body_snapshot AS renderedBodySnapshot,
               d.field_values_snapshot_json AS fieldValuesSnapshotJson,
               d.void_reason AS voidReason, d.generated_at AS generatedAt,
               dt.template_code AS templateCode, dt.title AS templateTitle,
               dt.body_template AS bodyTemplate, dt.source_format AS sourceFormat,
               dt.requires_seller_signature AS requiresSellerSignature,
               dt.requires_admin_signature AS requiresAdminSignature,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               pr.public_id AS purchasePublicId, pr.purchase_number AS purchaseNumber,
               pay.public_id AS paymentPublicId, pay.payment_reference AS paymentReference,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName, sp.seller_category AS sellerCategory
        FROM documents d
        JOIN document_templates dt ON dt.id = d.template_id
        JOIN seller_profiles sp ON sp.id = d.seller_id
        LEFT JOIN sell_orders so ON so.id = d.sell_order_id
        LEFT JOIN purchase_records pr ON pr.id = d.purchase_record_id
        LEFT JOIN payment_records pay ON pay.id = d.payment_record_id
        WHERE d.public_id = ?
      `)
      .get(documentPublicId) as Record<string, unknown> | undefined;

    if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');

    if (actor.userType === 'SELLER') {
      if (Number(doc.sellerId) !== actor.sellerId) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this document');
      }
    } else if (!actor.isSuperAdmin && !actor.permissions.includes('documents:read')) {
      throw new ApiError(403, 'PERMISSION_DENIED', 'Missing documents:read permission');
    }

    let renderedBody = doc.renderedBodySnapshot ? String(doc.renderedBodySnapshot) : String(doc.bodyTemplate || '');
    const fields = this.db
      .prepare('SELECT field_key AS fieldKey, field_value AS fieldValue FROM document_fields WHERE document_id = ?')
      .all(Number(doc.id)) as Array<{ fieldKey: string; fieldValue: string }>;

    if (!doc.renderedBodySnapshot) {
      for (const f of fields) {
        renderedBody = renderedBody.replaceAll(`{{${f.fieldKey}}}`, f.fieldValue);
      }
    }

    const signatures = this.db
      .prepare(`
        SELECT public_id AS publicId, signer_role AS signerRole, signer_identity_ref AS signerIdentityRef,
               signature_method AS signatureMethod, signature_provider AS signatureProvider,
               signature_reference AS signatureReference, consent_version AS consentVersion,
               consent_text_snapshot AS consentText, document_version AS documentVersion,
               document_hash AS documentHash, ip_address AS ipAddress, signed_at AS signedAt
        FROM document_signatures
        WHERE document_id = ?
        ORDER BY id ASC
      `)
      .all(Number(doc.id));

    const versions = this.db
      .prepare(`
        SELECT version_number AS versionNumber, content_hash AS contentHash, created_at AS createdAt
        FROM document_versions
        WHERE document_id = ?
        ORDER BY version_number DESC
      `)
      .all(Number(doc.id));

    const auditTrail = this.db
      .prepare(`
        SELECT public_id AS publicId, actor_type AS actorType, action, after_json AS afterJson, created_at AS createdAt
        FROM audit_logs
        WHERE entity_type = 'documents' AND entity_id = ?
        ORDER BY id DESC
      `)
      .all(documentPublicId);

    const { id: _id, sellerId: _sid, bodyTemplate: _bt, renderedBodySnapshot: _rbs, fieldValuesSnapshotJson, ...rest } = doc;
    return {
      ...rest,
      requiresSellerSignature: Number(doc.requiresSellerSignature) === 1,
      requiresAdminSignature: Number(doc.requiresAdminSignature) === 1,
      renderedBody,
      fieldValues: safeJsonParse<Record<string, string>>(String(fieldValuesSnapshotJson || '{}'), {}),
      signatures,
      versions,
      auditTrail,
    };
  }
}
