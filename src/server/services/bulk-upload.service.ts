import ExcelJS from 'exceljs';
import type { AppDatabase } from '../db/database.ts';
import { getConfig, type AppConfig } from '../config/env.ts';
import type { SellerCategory } from '../models/types.ts';
import { generateImmutableRef, generatePublicId, isValidImei } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';
import { EXPECTED_PRICE_DISCLAIMER, IMEI_FORMAT_DISCLAIMER } from './device.service.ts';
import { SettingsService } from './settings.service.ts';

export const BULK_TEMPLATE_COLUMNS = [
  'Brand',
  'Model',
  'Variant',
  'IMEI 1',
  'IMEI 2',
  'Serial number',
  'Colour',
  'Condition',
  'Expected price',
] as const;

export type BulkErrorCategory = 'DUPLICATE_IMEI' | 'INVALID_IMEI' | 'MISSING_DATA' | 'UNSUPPORTED_MODEL' | 'INVALID_VALUE';

export interface BulkRowError {
  code: string;
  category: BulkErrorCategory;
  message: string;
}

export interface BulkPreviewRow {
  rowNumber: number;
  raw: {
    brand: string;
    model: string;
    variant: string;
    imei1: string;
    imei2: string;
    serialNumber: string;
    colour: string;
    condition: string;
    expectedPrice: string;
  };
  normalized?: {
    brandId: number;
    brandName: string;
    modelId: number;
    modelName: string;
    variantId: number;
    ramGb: number;
    storageGb: number;
    variantColor: string;
    baseProcurementPricePaise: number;
    imei1: string;
    imei2: string | null;
    serialNumber: string | null;
    conditionGrade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED';
    expectedPricePaise: number | null;
    systemEstimatePaise: number;
  };
  status: 'VALID' | 'INVALID';
  errors: BulkRowError[];
}

const CONDITION_ALIASES: Record<string, 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED'> = {
  A_MINT: 'A_MINT',
  MINT: 'A_MINT',
  EXCELLENT: 'A_MINT',
  A: 'A_MINT',
  B_GOOD: 'B_GOOD',
  GOOD: 'B_GOOD',
  B: 'B_GOOD',
  C_FAIR: 'C_FAIR',
  FAIR: 'C_FAIR',
  AVERAGE: 'C_FAIR',
  C: 'C_FAIR',
  D_DAMAGED: 'D_DAMAGED',
  DAMAGED: 'D_DAMAGED',
  POOR: 'D_DAMAGED',
  D: 'D_DAMAGED',
};

const GRADE_MULTIPLIER: Record<string, number> = {
  A_MINT: 0.92,
  B_GOOD: 0.78,
  C_FAIR: 0.6,
  D_DAMAGED: 0.35,
};

function normalizeCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if ('text' in (val as Record<string, unknown>)) {
      return String((val as { text: unknown }).text ?? '').trim();
    }
    if ('result' in (val as Record<string, unknown>)) {
      return String((val as { result: unknown }).result ?? '').trim();
    }
  }
  return String(val).trim();
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      current = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current !== '' || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function parseVariantSpec(rawVariant: string): { ramGb?: number; storageGb?: number } {
  const cleaned = rawVariant.toUpperCase().replace(/\s+/g, '');
  const twoPart = cleaned.match(/(\d+)(?:GB)?[\/\-X](\d+)(?:GB)?/);
  if (twoPart) {
    return { ramGb: Number(twoPart[1]), storageGb: Number(twoPart[2]) };
  }
  const singleStorage = cleaned.match(/^(\d+)(?:GB)?$/);
  if (singleStorage) {
    return { storageGb: Number(singleStorage[1]) };
  }
  return {};
}

export class BulkUploadService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly settings: SettingsService;
  private readonly communication: CommunicationService;

  constructor(db: AppDatabase, config?: AppConfig, communication?: CommunicationService) {
    this.db = db;
    this.audit = new AuditService(db);
    this.settings = new SettingsService(db);
    this.communication = communication || new CommunicationService(db, config || getConfig());
  }

  async generateTemplateXlsx(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'ReCom Procurement';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Bulk_Upload_Template');
    sheet.columns = [
      { header: 'Brand', key: 'brand', width: 16 },
      { header: 'Model', key: 'model', width: 24 },
      { header: 'Variant', key: 'variant', width: 16 },
      { header: 'IMEI 1', key: 'imei1', width: 20 },
      { header: 'IMEI 2', key: 'imei2', width: 20 },
      { header: 'Serial number', key: 'serialNumber', width: 20 },
      { header: 'Colour', key: 'colour', width: 16 },
      { header: 'Condition', key: 'condition', width: 16 },
      { header: 'Expected price', key: 'expectedPrice', width: 16 },
    ];

    sheet.getRow(1).font = { bold: true };
    // Force text formatting on IMEI columns to preserve 15-digit strings
    sheet.getColumn('imei1').numFmt = '@';
    sheet.getColumn('imei2').numFmt = '@';

    const sampleRow = this.db
      .prepare(`
        SELECT b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               ROUND(dv.base_procurement_price_paise * 0.78 / 100) AS expectedInr
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.is_active = 1 AND dm.is_active = 1 AND dv.is_active = 1
        ORDER BY b.sort_order ASC, dv.id ASC
        LIMIT 1
      `)
      .get() as
      | { brandName: string; modelName: string; ramGb: number; storageGb: number; color: string; expectedInr: number }
      | undefined;

    if (sampleRow) {
      sheet.addRow({
        brand: sampleRow.brandName,
        model: sampleRow.modelName,
        variant: `${sampleRow.ramGb}/${sampleRow.storageGb}GB`,
        imei1: '356938035643809',
        imei2: '',
        serialNumber: 'SN-SAMPLE-001',
        colour: sampleRow.color || 'Black',
        condition: 'B_GOOD',
        expectedPrice: String(sampleRow.expectedInr),
      });
    }

    const refSheet = workbook.addWorksheet('Catalog_Reference');
    refSheet.columns = [
      { header: 'Brand', key: 'brand', width: 16 },
      { header: 'Model', key: 'model', width: 26 },
      { header: 'Variant', key: 'variant', width: 16 },
      { header: 'Colour', key: 'color', width: 18 },
      { header: 'Base Catalog Guide (INR)', key: 'baseInr', width: 22 },
      { header: 'Accepted Conditions', key: 'conditions', width: 42 },
    ];
    refSheet.getRow(1).font = { bold: true };

    const catalogRows = this.db
      .prepare(`
        SELECT b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               ROUND(dv.base_procurement_price_paise / 100) AS baseInr
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.is_active = 1 AND dm.is_active = 1 AND dv.is_active = 1
        ORDER BY b.sort_order ASC, dm.model_name ASC, dv.storage_gb ASC
      `)
      .all() as Array<{ brandName: string; modelName: string; ramGb: number; storageGb: number; color: string; baseInr: number }>;

    catalogRows.forEach((c, idx) => {
      refSheet.addRow({
        brand: c.brandName,
        model: c.modelName,
        variant: `${c.ramGb}/${c.storageGb}GB`,
        color: c.color || '',
        baseInr: c.baseInr,
        conditions: idx === 0 ? 'A_MINT, B_GOOD, C_FAIR, D_DAMAGED' : '',
      });
    });

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }

  generateTemplateCsv(): string {
    const sample = this.db
      .prepare(`
        SELECT b.name AS brandName, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               ROUND(dv.base_procurement_price_paise * 0.78 / 100) AS expectedInr
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.is_active = 1 AND dm.is_active = 1 AND dv.is_active = 1
        ORDER BY b.sort_order ASC, dv.id ASC
        LIMIT 1
      `)
      .get() as
      | { brandName: string; modelName: string; ramGb: number; storageGb: number; color: string; expectedInr: number }
      | undefined;

    const lines = [BULK_TEMPLATE_COLUMNS.join(',')];
    if (sample) {
      lines.push(
        [
          sample.brandName,
          sample.modelName,
          `${sample.ramGb}/${sample.storageGb}GB`,
          '356938035643809',
          '',
          'SN-SAMPLE-001',
          sample.color || 'Black',
          'B_GOOD',
          sample.expectedInr,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return lines.join('\n');
  }

  private async extractSpreadsheetRows(filename: string, buffer: Buffer): Promise<{ headers: string[]; rows: string[][] }> {
    const lower = filename.toLowerCase();
    const looksZipXlsx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;

    if (lower.endsWith('.xlsx') || looksZipXlsx) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        throw new ApiError(400, 'EMPTY_SPREADSHEET', 'Uploaded Excel workbook has no worksheets');
      }

      const rawRows: string[][] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const vals: string[] = [];
        for (let colIdx = 1; colIdx <= Math.max(row.cellCount, BULK_TEMPLATE_COLUMNS.length); colIdx++) {
          vals.push(normalizeCellString(row.getCell(colIdx).value));
        }
        if (vals.some((v) => v !== '')) {
          rawRows.push(vals);
        }
      });

      if (rawRows.length < 2) {
        throw new ApiError(400, 'NO_DATA_ROWS', 'Spreadsheet must include header row and at least one device row');
      }

      return { headers: rawRows[0], rows: rawRows.slice(1) };
    }

    // CSV fallback
    const csvText = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const parsed = parseCsvLines(csvText);
    if (parsed.length < 2) {
      throw new ApiError(400, 'NO_DATA_ROWS', 'CSV file must include header row and at least one device row');
    }
    return { headers: parsed[0], rows: parsed.slice(1) };
  }

  async previewSpreadsheet(userId: number, sellerId: number, filename: string, buffer: Buffer) {
    const { headers, rows } = await this.extractSpreadsheetRows(filename, buffer);
    if (rows.length > 500) {
      throw new ApiError(400, 'BULK_ROW_LIMIT_EXCEEDED', 'Maximum 500 rows supported per bulk upload batch');
    }

    // Map header indexes flexibly (case-insensitive)
    const headerIdx = new Map<string, number>();
    headers.forEach((h, i) => {
      headerIdx.set(h.trim().toLowerCase(), i);
    });

    const getCell = (r: string[], aliases: string[], fallbackIdx: number): string => {
      for (const a of aliases) {
        const idx = headerIdx.get(a);
        if (idx !== undefined) return (r[idx] ?? '').trim();
      }
      return (r[fallbackIdx] ?? '').trim();
    };

    const getOptionalHeaderCell = (r: string[], aliases: string[]): string | undefined => {
      for (const a of aliases) {
        const idx = headerIdx.get(a);
        if (idx !== undefined) return (r[idx] ?? '').trim();
      }
      return undefined;
    };

    // Preload active catalog for fast matching
    const catalogVariants = this.db
      .prepare(`
        SELECT b.id AS brandId, b.name AS brandName,
               dm.id AS modelId, dm.model_name AS modelName,
               dv.id AS variantId, dv.ram_gb AS ramGb, dv.storage_gb AS storageGb,
               dv.color AS variantColor, dv.base_procurement_price_paise AS baseProcurementPricePaise
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE b.is_active = 1 AND dm.is_active = 1 AND dv.is_active = 1
      `)
      .all() as Array<{
      brandId: number;
      brandName: string;
      modelId: number;
      modelName: string;
      variantId: number;
      ramGb: number;
      storageGb: number;
      variantColor: string | null;
      baseProcurementPricePaise: number;
    }>;

    // Track in-file IMEI occurrences first so duplicates across rows are flagged on all duplicate rows
    const fileImeiOccurrences = new Map<string, number[]>();
    const extracted = rows.map((cols, idx) => {
      const rowNumber = idx + 2; // 1-indexed spreadsheet row (row 1 = header)
      const explicitVariant = getOptionalHeaderCell(cols, ['variant']);
      const ramCell = getOptionalHeaderCell(cols, ['ram_gb', 'ram']);
      const storageCell = getOptionalHeaderCell(cols, ['storage_gb', 'storage']);
      const resolvedVariant =
        explicitVariant !== undefined
          ? explicitVariant
          : ramCell && storageCell
          ? `${ramCell}/${storageCell}GB`
          : storageCell
          ? `${storageCell}GB`
          : (cols[2] ?? '').trim();

      const raw = {
        brand: getCell(cols, ['brand'], 0),
        model: getCell(cols, ['model'], 1),
        variant: resolvedVariant,
        imei1: getCell(cols, ['imei 1', 'imei1', 'imei_1', 'imei'], 3).replace(/\s+/g, ''),
        imei2: getCell(cols, ['imei 2', 'imei2', 'imei_2'], 4).replace(/\s+/g, ''),
        serialNumber: getCell(cols, ['serial number', 'serial', 'serial_number'], 5),
        colour: getCell(cols, ['colour', 'color'], 6),
        condition: getCell(cols, ['condition', 'grade', 'declared_condition', 'condition_grade'], 7),
        expectedPrice: getCell(cols, ['expected price', 'expected_price', 'expected_price_inr', 'price'], 8),
      };
      if (raw.imei1) {
        const list = fileImeiOccurrences.get(raw.imei1) || [];
        list.push(rowNumber);
        fileImeiOccurrences.set(raw.imei1, list);
      }
      if (raw.imei2) {
        const list = fileImeiOccurrences.get(raw.imei2) || [];
        list.push(rowNumber);
        fileImeiOccurrences.set(raw.imei2, list);
      }
      return { rowNumber, raw };
    });

    const admins = this.db
      .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
      .all() as Array<{ id: number }>;

    const previewRows: BulkPreviewRow[] = [];
    let duplicateImeiRows = 0;
    let missingDataRows = 0;
    let unsupportedModelRows = 0;
    let invalidImeiRows = 0;

    for (const item of extracted) {
      const { rowNumber, raw } = item;
      const errors: BulkRowError[] = [];

      // 1. Missing required columns
      if (!raw.brand) {
        errors.push({ code: 'MISSING_BRAND', category: 'MISSING_DATA', message: 'Brand is required' });
      }
      if (!raw.model) {
        errors.push({ code: 'MISSING_MODEL', category: 'MISSING_DATA', message: 'Model is required' });
      }
      if (!raw.variant) {
        errors.push({ code: 'MISSING_VARIANT', category: 'MISSING_DATA', message: 'Variant (e.g. 8/128GB) is required' });
      }
      if (!raw.imei1) {
        errors.push({ code: 'MISSING_IMEI_1', category: 'MISSING_DATA', message: 'IMEI 1 is required' });
      }
      if (!raw.condition) {
        errors.push({ code: 'MISSING_CONDITION', category: 'MISSING_DATA', message: 'Condition is required' });
      }

      // 2. IMEI format & Luhn validation
      if (raw.imei1 && !isValidImei(raw.imei1)) {
        errors.push({
          code: 'INVALID_IMEI_1',
          category: 'INVALID_IMEI',
          message: `IMEI 1 "${raw.imei1}" is invalid (must be 15 digits & pass Luhn checksum)`,
        });
      }
      if (raw.imei2) {
        if (!isValidImei(raw.imei2)) {
          errors.push({
            code: 'INVALID_IMEI_2',
            category: 'INVALID_IMEI',
            message: `IMEI 2 "${raw.imei2}" is invalid (must be 15 digits & pass Luhn checksum)`,
          });
        } else if (raw.imei1 && raw.imei2 === raw.imei1) {
          errors.push({
            code: 'IDENTICAL_IMEIS',
            category: 'DUPLICATE_IMEI',
            message: 'IMEI 1 and IMEI 2 cannot be identical',
          });
        }
      }

      // 3. Duplicate IMEI in uploaded spreadsheet
      if (raw.imei1) {
        const occ = fileImeiOccurrences.get(raw.imei1) || [];
        if (occ.length > 1) {
          errors.push({
            code: 'DUPLICATE_IMEI_IN_FILE',
            category: 'DUPLICATE_IMEI',
            message: `IMEI 1 "${raw.imei1}" appears multiple times in file (rows ${occ.join(', ')})`,
          });
        }
      }
      if (raw.imei2) {
        const occ2 = fileImeiOccurrences.get(raw.imei2) || [];
        if (occ2.length > 1) {
          errors.push({
            code: 'DUPLICATE_IMEI_IN_FILE',
            category: 'DUPLICATE_IMEI',
            message: `IMEI 2 "${raw.imei2}" appears multiple times in file (rows ${occ2.join(', ')})`,
          });
        }
      }

      // 4. Duplicate active IMEI in DB
      if (raw.imei1 && isValidImei(raw.imei1)) {
        const dbDup = this.db
          .prepare(`
            SELECT d.id AS deviceId, d.public_id AS devicePublicId
            FROM device_imeis di
            JOIN devices d ON d.id = di.device_id
            WHERE di.is_active_lock = 1 AND d.deleted_at IS NULL
              AND (di.imei_1 = ? OR di.imei_2 = ? OR (? != '' AND (di.imei_1 = ? OR di.imei_2 = ?)))
            LIMIT 1
          `)
          .get(raw.imei1, raw.imei1, raw.imei2, raw.imei2 || null, raw.imei2 || null) as
          | { deviceId: number; devicePublicId: string }
          | undefined;

        if (dbDup) {
          errors.push({
            code: 'DUPLICATE_ACTIVE_IMEI',
            category: 'DUPLICATE_IMEI',
            message: `IMEI "${raw.imei1}" is already locked on an active device (${dbDup.devicePublicId})`,
          });

          const alertId = generatePublicId('dpa');
          this.db
            .prepare(`
              INSERT INTO duplicate_imei_alerts (
                public_id, imei_number, attempted_seller_id, attempted_user_id, existing_device_id, source, status, notes
              ) VALUES (?, ?, ?, ?, ?, 'BULK_UPLOAD', 'OPEN', ?)
            `)
            .run(alertId, raw.imei1, sellerId, userId, dbDup.deviceId, `Detected in bulk upload ${filename} row ${rowNumber}`);

          this.communication.notifyActiveAdmins({
            eventType: 'ACCOUNT_SECURITY_ALERT',
            category: 'SECURITY_ALERT',
            title: 'Bulk Upload Duplicate IMEI Alert',
            body: `IMEI ending in ${raw.imei1.slice(-4)} collided during bulk preview (${filename} row ${rowNumber}).`,
            referenceType: 'duplicate_imei_alerts',
            referenceId: alertId,
          });
        }
      }

      // 5. Catalog match (Brand + Model + Variant + Colour)
      let matchedVariant: (typeof catalogVariants)[number] | undefined;
      if (raw.brand && raw.model && raw.variant) {
        const brandLower = raw.brand.toLowerCase();
        const modelLower = raw.model.toLowerCase();
        const spec = parseVariantSpec(raw.variant);
        const colourLower = raw.colour.toLowerCase();

        const brandModelMatches = catalogVariants.filter(
          (v) => v.brandName.toLowerCase() === brandLower && v.modelName.toLowerCase() === modelLower
        );

        if (brandModelMatches.length === 0) {
          errors.push({
            code: 'UNSUPPORTED_MODEL',
            category: 'UNSUPPORTED_MODEL',
            message: `Brand/Model "${raw.brand} ${raw.model}" is not supported in the active catalog`,
          });
        } else {
          const specMatches = brandModelMatches.filter((v) => {
            if (spec.ramGb !== undefined && spec.storageGb !== undefined) {
              return v.ramGb === spec.ramGb && v.storageGb === spec.storageGb;
            }
            if (spec.storageGb !== undefined) {
              return v.storageGb === spec.storageGb;
            }
            return false;
          });

          if (specMatches.length === 0) {
            errors.push({
              code: 'UNSUPPORTED_VARIANT',
              category: 'UNSUPPORTED_MODEL',
              message: `Variant "${raw.variant}" is not configured for ${raw.brand} ${raw.model}`,
            });
          } else if (colourLower) {
            matchedVariant =
              specMatches.find((v) => (v.variantColor || '').toLowerCase() === colourLower) || specMatches[0];
          } else {
            matchedVariant = specMatches[0];
          }
        }
      }

      // 6. Condition grade validation
      const conditionGrade = raw.condition ? CONDITION_ALIASES[raw.condition.toUpperCase().replace(/\s+/g, '_')] : undefined;
      if (raw.condition && !conditionGrade) {
        errors.push({
          code: 'INVALID_CONDITION',
          category: 'INVALID_VALUE',
          message: `Condition "${raw.condition}" invalid. Use A_MINT, B_GOOD, C_FAIR, or D_DAMAGED`,
        });
      }

      // 7. Expected price (optional, INR numeric -> paise)
      let expectedPricePaise: number | null = null;
      if (raw.expectedPrice !== '') {
        const numeric = Number(raw.expectedPrice.replace(/[₹,\s]/g, ''));
        if (!Number.isFinite(numeric) || numeric < 0) {
          errors.push({
            code: 'INVALID_EXPECTED_PRICE',
            category: 'INVALID_VALUE',
            message: `Expected price "${raw.expectedPrice}" must be a valid non-negative amount in INR`,
          });
        } else {
          expectedPricePaise = Math.round(numeric * 100);
        }
      }

      const cats = new Set(errors.map((e) => e.category));
      if (cats.has('DUPLICATE_IMEI')) duplicateImeiRows++;
      if (cats.has('MISSING_DATA')) missingDataRows++;
      if (cats.has('UNSUPPORTED_MODEL')) unsupportedModelRows++;
      if (cats.has('INVALID_IMEI')) invalidImeiRows++;

      const isValidRow = errors.length === 0 && Boolean(matchedVariant) && Boolean(conditionGrade);
      const systemEstimatePaise =
        matchedVariant && conditionGrade
          ? Math.round(matchedVariant.baseProcurementPricePaise * (GRADE_MULTIPLIER[conditionGrade] ?? 0.5))
          : 0;

      previewRows.push({
        rowNumber,
        raw,
        status: isValidRow ? 'VALID' : 'INVALID',
        errors,
        ...(isValidRow && matchedVariant && conditionGrade
          ? {
              normalized: {
                brandId: matchedVariant.brandId,
                brandName: matchedVariant.brandName,
                modelId: matchedVariant.modelId,
                modelName: matchedVariant.modelName,
                variantId: matchedVariant.variantId,
                ramGb: matchedVariant.ramGb,
                storageGb: matchedVariant.storageGb,
                variantColor: raw.colour || matchedVariant.variantColor || 'Standard',
                baseProcurementPricePaise: matchedVariant.baseProcurementPricePaise,
                imei1: raw.imei1,
                imei2: raw.imei2 || null,
                serialNumber: raw.serialNumber || null,
                conditionGrade,
                expectedPricePaise,
                systemEstimatePaise,
              },
            }
          : {}),
      });
    }

    const validRows = previewRows.filter((r) => r.status === 'VALID').length;
    const invalidRows = previewRows.length - validRows;
    const batchPublicId = generatePublicId('blk');

    this.db
      .prepare(`
        INSERT INTO bulk_upload_batches (
          public_id, seller_id, user_id, original_filename,
          total_rows, valid_rows, invalid_rows, duplicate_rows, preview_json, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PREVIEWED')
      `)
      .run(
        batchPublicId,
        sellerId,
        userId,
        filename,
        previewRows.length,
        validRows,
        invalidRows,
        duplicateImeiRows,
        JSON.stringify(previewRows)
      );

    return {
      batchPublicId,
      originalFilename: filename,
      totalRows: previewRows.length,
      validRows,
      invalidRows,
      summary: {
        totalRows: previewRows.length,
        validRows,
        invalidRows,
        duplicateImeiRows,
        missingDataRows,
        unsupportedModelRows,
        invalidImeiRows,
      },
      rows: previewRows,
      imeiDisclaimer: IMEI_FORMAT_DISCLAIMER,
      priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
    };
  }

  async generateErrorReport(
    sellerId: number,
    batchPublicId: string,
    format: 'xlsx' | 'csv' = 'xlsx'
  ): Promise<{ filename: string; contentType: string; data: Buffer | string }> {
    const batch = this.db
      .prepare('SELECT original_filename, preview_json FROM bulk_upload_batches WHERE public_id = ? AND seller_id = ?')
      .get(batchPublicId, sellerId) as { original_filename: string; preview_json: string } | undefined;

    if (!batch) {
      throw new ApiError(404, 'BULK_BATCH_NOT_FOUND', 'Bulk upload batch not found for this seller');
    }

    const rows = JSON.parse(batch.preview_json) as BulkPreviewRow[];
    const errorRows = rows.filter((r) => r.status === 'INVALID');
    const exportRows = errorRows.length > 0 ? errorRows : rows;
    const baseName = batch.original_filename.replace(/\.(xlsx|xls|csv)$/i, '');

    if (format === 'csv') {
      const headers = [
        'Row Number',
        'Validation Status',
        'Error Categories',
        'Error Details',
        ...BULK_TEMPLATE_COLUMNS,
      ];
      const lines = [headers.join(',')];
      for (const r of exportRows) {
        lines.push(
          [
            r.rowNumber,
            r.status,
            Array.from(new Set(r.errors.map((e) => e.category))).join('; '),
            r.errors.map((e) => e.message).join(' | '),
            r.raw.brand,
            r.raw.model,
            r.raw.variant,
            r.raw.imei1,
            r.raw.imei2,
            r.raw.serialNumber,
            r.raw.colour,
            r.raw.condition,
            r.raw.expectedPrice,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      return {
        filename: `${baseName}-error-report.csv`,
        contentType: 'text/csv; charset=utf-8',
        data: lines.join('\n'),
      };
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Error_Report');
    sheet.columns = [
      { header: 'Row Number', key: 'rowNumber', width: 12 },
      { header: 'Validation Status', key: 'validationStatus', width: 16 },
      { header: 'Error Categories', key: 'errorCategories', width: 24 },
      { header: 'Error Details', key: 'errorDetails', width: 46 },
      { header: 'Brand', key: 'brand', width: 14 },
      { header: 'Model', key: 'model', width: 22 },
      { header: 'Variant', key: 'variant', width: 14 },
      { header: 'IMEI 1', key: 'imei1', width: 18 },
      { header: 'IMEI 2', key: 'imei2', width: 18 },
      { header: 'Serial number', key: 'serialNumber', width: 18 },
      { header: 'Colour', key: 'colour', width: 14 },
      { header: 'Condition', key: 'condition', width: 14 },
      { header: 'Expected price', key: 'expectedPrice', width: 15 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.getColumn('imei1').numFmt = '@';
    sheet.getColumn('imei2').numFmt = '@';

    for (const r of exportRows) {
      sheet.addRow({
        rowNumber: r.rowNumber,
        validationStatus: r.status,
        errorCategories: Array.from(new Set(r.errors.map((e) => e.category))).join('; '),
        errorDetails: r.errors.map((e) => e.message).join(' | '),
        brand: r.raw.brand,
        model: r.raw.model,
        variant: r.raw.variant,
        imei1: r.raw.imei1,
        imei2: r.raw.imei2,
        serialNumber: r.raw.serialNumber,
        colour: r.raw.colour,
        condition: r.raw.condition,
        expectedPrice: r.raw.expectedPrice,
      });
    }

    const out = await workbook.xlsx.writeBuffer();
    return {
      filename: `${baseName}-error-report.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      data: Buffer.from(out),
    };
  }

  commitBulkBatch(
    userId: number,
    sellerId: number,
    sellerCategory: SellerCategory,
    input: {
      batchPublicId: string;
      fulfillmentMode: 'CHECKPOINT_DROP' | 'COURIER_PICKUP' | 'SELF_SHIP';
      pickupAddressPublicId?: string;
      assignedCheckpointPublicId?: string;
      sellerNotes?: string;
      ownershipDeclaration: boolean;
      importValidOnly?: boolean;
    }
  ) {
    if (!input.ownershipDeclaration) {
      throw new ApiError(400, 'OWNERSHIP_DECLARATION_REQUIRED', 'Seller must declare lawful ownership of all devices');
    }

    const seller = this.db
      .prepare(`
        SELECT sp.id, sp.full_name, sp.onboarding_status, u.account_status
        FROM seller_profiles sp
        JOIN users u ON u.id = sp.user_id
        WHERE sp.id = ? AND sp.deleted_at IS NULL
      `)
      .get(sellerId) as
      | { id: number; full_name: string; onboarding_status: string; account_status: string }
      | undefined;

    if (!seller || seller.account_status !== 'ACTIVE') {
      throw new ApiError(403, 'SELLER_ACCOUNT_INACTIVE', 'Seller account is not active');
    }
    if (seller.onboarding_status === 'REJECTED' || seller.onboarding_status === 'SUSPENDED') {
      throw new ApiError(403, 'SELLER_NOT_ELIGIBLE', 'Seller is not eligible to submit orders');
    }

    const batch = this.db
      .prepare(`
        SELECT id, public_id, seller_id, total_rows, valid_rows, invalid_rows, preview_json, status
        FROM bulk_upload_batches
        WHERE public_id = ? AND seller_id = ?
      `)
      .get(input.batchPublicId, sellerId) as
      | {
          id: number;
          public_id: string;
          seller_id: number;
          total_rows: number;
          valid_rows: number;
          invalid_rows: number;
          preview_json: string;
          status: string;
        }
      | undefined;

    if (!batch) {
      throw new ApiError(404, 'BULK_BATCH_NOT_FOUND', 'Bulk upload batch not found');
    }
    if (batch.status !== 'PREVIEWED') {
      throw new ApiError(409, 'BULK_BATCH_ALREADY_COMMITTED', 'This bulk upload batch has already been imported');
    }
    if (batch.invalid_rows > 0 && input.importValidOnly !== true) {
      throw new ApiError(
        400,
        'BULK_INVALID_ROWS_PRESENT',
        `Spreadsheet contains ${batch.invalid_rows} invalid row(s). Download the error report to fix them, or explicitly confirm importValidOnly=true to import only valid rows.`
      );
    }

    const allRows = JSON.parse(batch.preview_json) as BulkPreviewRow[];
    const validRows = allRows.filter((r) => r.status === 'VALID' && r.normalized);
    if (validRows.length === 0) {
      throw new ApiError(400, 'NO_VALID_ROWS_TO_IMPORT', 'No valid rows available to import');
    }

    const bulkMin = this.settings.getNumber('orders.bulk_min_devices', 5);
    const orderType: 'SINGLE' | 'MULTI_DEVICE' | 'BULK' =
      validRows.length >= bulkMin || (sellerCategory === 'BULK' && validRows.length >= 2)
        ? 'BULK'
        : validRows.length > 1
        ? 'MULTI_DEVICE'
        : 'SINGLE';

    if (orderType === 'BULK' && sellerCategory === 'INDIVIDUAL') {
      throw new ApiError(
        403,
        'BULK_ORDER_CATEGORY_RESTRICTED',
        `Individual sellers cannot submit bulk orders of ${bulkMin}+ devices without SHOP or BULK category approval`
      );
    }

    let pickupAddressId: number | null = null;
    if (input.pickupAddressPublicId) {
      const addr = this.db
        .prepare('SELECT id FROM seller_addresses WHERE public_id = ? AND seller_id = ? AND deleted_at IS NULL')
        .get(input.pickupAddressPublicId, sellerId) as { id: number } | undefined;
      if (!addr) throw new ApiError(404, 'PICKUP_ADDRESS_NOT_FOUND', 'Pickup address not found');
      pickupAddressId = addr.id;
    } else if (input.fulfillmentMode === 'COURIER_PICKUP') {
      throw new ApiError(400, 'PICKUP_ADDRESS_REQUIRED', 'Pickup address is required for courier pickup');
    }

    let checkpointId: number | null = null;
    let branchId: number | null = null;
    if (input.assignedCheckpointPublicId) {
      const cp = this.db
        .prepare('SELECT id, branch_id FROM checkpoints WHERE public_id = ? AND is_active = 1')
        .get(input.assignedCheckpointPublicId) as { id: number; branch_id: number | null } | undefined;
      if (!cp) throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Assigned checkpoint not found or inactive');
      checkpointId = cp.id;
      branchId = cp.branch_id ?? null;
    }
    if (!branchId) {
      const hq = this.db.prepare("SELECT id FROM branches WHERE branch_code = 'BLR-HQ'").get() as { id: number } | undefined;
      branchId = hq?.id ?? null;
    }

    const orderPublicId = generatePublicId('ord');
    const orderNumber = generateImmutableRef('ORD');

    return this.db.transaction(() => {
      let expectedTotalPaise = 0;
      let sellerExpectedSum = 0;
      let hasAnySellerExpected = false;

      for (const row of validRows) {
        const n = row.normalized!;
        const dup = this.db
          .prepare(`
            SELECT d.public_id AS devicePublicId
            FROM device_imeis di
            JOIN devices d ON d.id = di.device_id
            WHERE di.is_active_lock = 1 AND d.deleted_at IS NULL
              AND (di.imei_1 = ? OR di.imei_2 = ? OR (? IS NOT NULL AND (di.imei_1 = ? OR di.imei_2 = ?)))
            LIMIT 1
          `)
          .get(n.imei1, n.imei1, n.imei2, n.imei2, n.imei2) as { devicePublicId: string } | undefined;
        if (dup) {
          throw new ApiError(
            409,
            'DUPLICATE_IMEI',
            `Row ${row.rowNumber} IMEI ${n.imei1} became active on another device (${dup.devicePublicId}) before commit`
          );
        }

        expectedTotalPaise += n.systemEstimatePaise;
        if (n.expectedPricePaise !== null) {
          hasAnySellerExpected = true;
          sellerExpectedSum += n.expectedPricePaise;
        } else {
          sellerExpectedSum += n.systemEstimatePaise;
        }
      }

      const sellerExpectedTotalPaise = hasAnySellerExpected ? sellerExpectedSum : null;

      const orderRes = this.db
        .prepare(`
          INSERT INTO sell_orders (
            public_id, order_number, seller_id, order_type, fulfillment_mode,
            pickup_address_id, assigned_checkpoint_id, branch_id, status,
            total_declared_devices, expected_total_paise, seller_expected_total_paise,
            seller_notes, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, ?, ?)
        `)
        .run(
          orderPublicId,
          orderNumber,
          sellerId,
          orderType,
          input.fulfillmentMode,
          pickupAddressId,
          checkpointId,
          branchId,
          validRows.length,
          expectedTotalPaise,
          sellerExpectedTotalPaise,
          input.sellerNotes ?? `Bulk upload batch ${batch.public_id}`,
          userId,
          userId
        );

      const orderId = Number(orderRes.lastInsertRowid);
      const createdItems: Array<{ itemPublicId: string; devicePublicId: string; imei1: string; quotePaise: number }> = [];

      for (const row of validRows) {
        const n = row.normalized!;
        const devicePublicId = generatePublicId('dev');
        const devRes = this.db
          .prepare(`
            INSERT INTO devices (
              public_id, seller_id, brand_id, model_id, variant_id,
              serial_number, network_compatibility, expected_price_paise,
              declared_condition_grade, ownership_declaration,
              status, review_status, created_by, updated_by
            ) VALUES (?, ?, ?, ?, ?, ?, '5G', ?, ?, 1, 'SUBMITTED', 'PENDING_REVIEW', ?, ?)
          `)
          .run(
            devicePublicId,
            sellerId,
            n.brandId,
            n.modelId,
            n.variantId,
            n.serialNumber,
            n.expectedPricePaise,
            n.conditionGrade,
            userId,
            userId
          );

        const deviceId = Number(devRes.lastInsertRowid);

        this.db
          .prepare(`
            INSERT INTO device_imeis (
              public_id, device_id, imei_1, imei_2, imei_slot_count, is_active_lock, created_by, updated_by
            ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
          `)
          .run(generatePublicId('imi'), deviceId, n.imei1, n.imei2, n.imei2 ? 2 : 1, userId, userId);

        const screenCond =
          n.conditionGrade === 'A_MINT'
            ? 'FLAWLESS'
            : n.conditionGrade === 'D_DAMAGED'
            ? 'CRACKED'
            : 'MINOR_SCRATCHES';
        const bodyCond =
          n.conditionGrade === 'A_MINT'
            ? 'FLAWLESS'
            : n.conditionGrade === 'B_GOOD'
            ? 'MINOR_DENTS'
            : n.conditionGrade === 'C_FAIR'
            ? 'HEAVY_WEAR'
            : 'BENT_BROKEN';

        this.db
          .prepare(`
            INSERT INTO device_conditions (
              public_id, device_id, screen_condition, body_condition,
              power_on, icloud_frp_clear, functional_issues_json, declared_by
            ) VALUES (?, ?, ?, ?, 1, 1, '[]', ?)
          `)
          .run(generatePublicId('cnd'), deviceId, screenCond, bodyCond, userId);

        this.db
          .prepare(`
            INSERT INTO device_verification_records (
              public_id, device_id, imei_number, imei_slot, verification_source,
              check_type, verification_reference, result_status, raw_summary_json,
              notes, verified_at, created_by
            ) VALUES (?, ?, ?, 1, 'INTERNAL_LUHN_VALIDATOR', 'FORMAT_LUHN', ?, 'CONFIRMED', ?, ?, datetime('now'), ?)
          `)
          .run(
            generatePublicId('imv'),
            deviceId,
            n.imei1,
            `LUHN-${devicePublicId}`,
            JSON.stringify({ source: 'BULK_UPLOAD', batchPublicId: batch.public_id, rowNumber: row.rowNumber }),
            IMEI_FORMAT_DISCLAIMER,
            userId
          );

        const itemPublicId = generatePublicId('oit');
        this.db
          .prepare(`
            INSERT INTO sell_order_items (
              public_id, sell_order_id, device_id, item_status,
              initial_quote_paise, current_offer_paise, seller_expected_price_paise
            ) VALUES (?, ?, ?, 'SUBMITTED', ?, ?, ?)
          `)
          .run(itemPublicId, orderId, deviceId, n.systemEstimatePaise, n.systemEstimatePaise, n.expectedPricePaise);

        createdItems.push({
          itemPublicId,
          devicePublicId,
          imei1: n.imei1,
          quotePaise: n.systemEstimatePaise,
        });
      }

      this.db
        .prepare(`
          INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, NULL, 'SUBMITTED', ?, ?)
        `)
        .run(orderId, userId, `Seller imported ${validRows.length} device(s) from bulk spreadsheet`);

      const finalBatchStatus = batch.invalid_rows > 0 ? 'PARTIAL_COMMITTED' : 'COMMITTED';
      this.db
        .prepare(`
          UPDATE bulk_upload_batches
          SET status = ?, created_order_id = ?, updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(finalBatchStatus, orderId, batch.id);

      // Notify Seller
      this.communication.notifyEvent({
        userId,
        eventType: 'ORDER_CREATED',
        category: 'ORDER',
        title: `Bulk Sell Order Submitted: ${orderNumber}`,
        body: `Imported ${validRows.length} device(s) into sell order ${orderNumber}.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      // Notify Active Admins
      this.communication.notifyActiveAdmins({
        eventType: 'ORDER_CREATED',
        category: 'ORDER',
        title: `New Bulk Order Submitted: ${orderNumber}`,
        body: `${seller.full_name} uploaded ${validRows.length} devices via bulk spreadsheet.`,
        referenceType: 'sell_orders',
        referenceId: orderPublicId,
      });

      this.audit.record({
        actorUserId: userId,
        actorType: 'SELLER',
        action: 'BULK_UPLOAD_COMMITTED',
        entityType: 'sell_orders',
        entityId: orderPublicId,
        after: {
          batchPublicId: batch.public_id,
          importedCount: validRows.length,
          skippedInvalidCount: batch.invalid_rows,
          orderType,
        },
      });

      return {
        publicId: orderPublicId,
        orderPublicId,
        orderNumber,
        orderType,
        status: 'SUBMITTED',
        importedCount: validRows.length,
        skippedInvalidCount: batch.invalid_rows,
        expectedTotalPaise,
        sellerExpectedTotalPaise,
        priceDisclaimer: EXPECTED_PRICE_DISCLAIMER,
        items: createdItems,
      };
    })();
  }
}
