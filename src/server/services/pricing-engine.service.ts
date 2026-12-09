import type { AppDatabase } from '../db/database.ts';
import { generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';

export const INDICATIVE_PRICING_DISCLAIMER =
  'Estimated prices are indicative only and are NOT guaranteed purchase prices. Final confirmed purchase pricing is determined after physical checkpoint inspection and official device verification.';

export const PRICING_RULE_TYPES = [
  'BRAND_FACTOR',
  'MODEL_FACTOR',
  'STORAGE_FACTOR',
  'VARIANT_FACTOR',
  'CONDITION_GRADE',
  'DISPLAY_CONDITION',
  'BATTERY_DEDUCTION',
  'REPAIR_HISTORY',
  'REPAIR_DEDUCTION',
  'MARKET_REFERENCE',
  'ADMIN_ADJUSTMENT',
] as const;

export type PricingRuleType = (typeof PRICING_RULE_TYPES)[number];

export interface IndicativeQuoteInput {
  variantPublicId: string;
  declaredConditionGrade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED';
  screenCondition?: 'FLAWLESS' | 'MINOR_SCRATCHES' | 'CRACKED' | 'DEAD_DISPLAY';
  displayCondition?: string;
  bodyCondition?: 'FLAWLESS' | 'MINOR_DENTS' | 'HEAVY_WEAR' | 'BENT_BROKEN';
  batteryHealthPct?: number;
  repairHistory?: string;
  waterDamage?: boolean;
  powerOn?: boolean;
  icloudFrpClear?: boolean;
  functionalIssues?: string[];
  customDeductionPaise?: number;
}

interface PricingRuleRow {
  id: number;
  public_id: string;
  rule_type: PricingRuleType;
  rule_key: string;
  label: string;
  deduction_type: 'PERCENT' | 'FLAT_PAISE';
  deduction_value: number;
  adjustment_direction: 'DEDUCT' | 'ADD';
  brand_id: number | null;
  model_id: number | null;
  variant_id: number | null;
  storage_gb: number | null;
  min_battery_pct: number | null;
  max_battery_pct: number | null;
  factor_match_value: string | null;
  priority: number;
  is_active: number;
}

export class PricingEngineService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;

  constructor(db: AppDatabase) {
    this.db = db;
    this.audit = new AuditService(db);
  }

  estimateIndicativePrice(input: IndicativeQuoteInput) {
    const variant = this.db
      .prepare(`
        SELECT dv.id AS variantId, dv.public_id AS variantPublicId,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               dv.base_procurement_price_paise AS basePricePaise,
               dv.market_reference_paise AS marketReferencePaise,
               dv.admin_adjustment_paise AS adminAdjustmentPaise,
               dm.id AS modelId, dm.public_id AS modelPublicId, dm.model_name AS modelName,
               b.id AS brandId, b.public_id AS brandPublicId, b.name AS brandName
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE dv.public_id = ? AND dv.is_active = 1
      `)
      .get(input.variantPublicId) as
      | {
          variantId: number;
          variantPublicId: string;
          ramGb: number;
          storageGb: number;
          color: string | null;
          basePricePaise: number;
          marketReferencePaise: number | null;
          adminAdjustmentPaise: number;
          modelId: number;
          modelPublicId: string;
          modelName: string;
          brandId: number;
          brandPublicId: string;
          brandName: string;
        }
      | undefined;

    if (!variant) {
      throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Device variant not found');
    }

    const rules = this.db
      .prepare('SELECT * FROM pricing_rules WHERE is_active = 1 ORDER BY priority ASC, id ASC')
      .all() as PricingRuleRow[];

    const ruleByKey = new Map(rules.map((r) => [r.rule_key, r]));
    const appliedRules: Array<{
      ruleKey: string;
      ruleType: string;
      label: string;
      direction: 'DEDUCT' | 'ADD';
      deductionPaise: number;
      signedDeltaPaise: number;
    }> = [];

    const computeSignedDelta = (r: {
      deduction_type: 'PERCENT' | 'FLAT_PAISE';
      deduction_value: number;
      adjustment_direction: 'DEDUCT' | 'ADD';
    }) => {
      const mag =
        r.deduction_type === 'PERCENT'
          ? Math.round((variant.basePricePaise * r.deduction_value) / 100)
          : r.deduction_value;
      return {
        magnitude: mag,
        signed: r.adjustment_direction === 'ADD' ? mag : -mag,
      };
    };

    let brandModelStorageVariantDeltaPaise = 0;
    let gradeDeductionPaise = 0;
    let displayDeductionPaise = 0;
    let batteryDeductionPaise = 0;
    let repairDeductionPaise = 0;
    let marketAdjustmentPaise = 0;
    let adminAdjustmentPaise = 0;

    // 1-4. Brand, Model, Storage, Variant targeted rules
    for (const r of rules) {
      if (r.rule_type === 'BRAND_FACTOR') {
        const matchesBrand =
          (r.brand_id !== null && r.brand_id === variant.brandId) ||
          (r.factor_match_value &&
            (r.factor_match_value.toLowerCase() === variant.brandName.toLowerCase() ||
              r.factor_match_value === variant.brandPublicId));
        if (matchesBrand) {
          const d = computeSignedDelta(r);
          brandModelStorageVariantDeltaPaise += d.signed;
          appliedRules.push({
            ruleKey: r.rule_key,
            ruleType: r.rule_type,
            label: r.label,
            direction: r.adjustment_direction,
            deductionPaise: d.signed < 0 ? d.magnitude : 0,
            signedDeltaPaise: d.signed,
          });
        }
      } else if (r.rule_type === 'MODEL_FACTOR') {
        const matchesModel =
          (r.model_id !== null && r.model_id === variant.modelId) ||
          (r.factor_match_value &&
            (r.factor_match_value.toLowerCase() === variant.modelName.toLowerCase() ||
              r.factor_match_value === variant.modelPublicId));
        if (matchesModel) {
          const d = computeSignedDelta(r);
          brandModelStorageVariantDeltaPaise += d.signed;
          appliedRules.push({
            ruleKey: r.rule_key,
            ruleType: r.rule_type,
            label: r.label,
            direction: r.adjustment_direction,
            deductionPaise: d.signed < 0 ? d.magnitude : 0,
            signedDeltaPaise: d.signed,
          });
        }
      } else if (r.rule_type === 'STORAGE_FACTOR') {
        const matchesStorage =
          (r.storage_gb !== null && r.storage_gb === variant.storageGb) ||
          (r.factor_match_value && Number(r.factor_match_value) === variant.storageGb);
        if (matchesStorage && (r.brand_id === null || r.brand_id === variant.brandId) && (r.model_id === null || r.model_id === variant.modelId)) {
          const d = computeSignedDelta(r);
          brandModelStorageVariantDeltaPaise += d.signed;
          appliedRules.push({
            ruleKey: r.rule_key,
            ruleType: r.rule_type,
            label: r.label,
            direction: r.adjustment_direction,
            deductionPaise: d.signed < 0 ? d.magnitude : 0,
            signedDeltaPaise: d.signed,
          });
        }
      } else if (r.rule_type === 'VARIANT_FACTOR') {
        const matchesVariant =
          (r.variant_id !== null && r.variant_id === variant.variantId) ||
          (r.factor_match_value && r.factor_match_value === variant.variantPublicId);
        if (matchesVariant) {
          const d = computeSignedDelta(r);
          brandModelStorageVariantDeltaPaise += d.signed;
          appliedRules.push({
            ruleKey: r.rule_key,
            ruleType: r.rule_type,
            label: r.label,
            direction: r.adjustment_direction,
            deductionPaise: d.signed < 0 ? d.magnitude : 0,
            signedDeltaPaise: d.signed,
          });
        }
      }
    }

    // 5. Device Condition Grade
    if (input.declaredConditionGrade === 'FAILED') {
      gradeDeductionPaise = variant.basePricePaise;
      appliedRules.push({
        ruleKey: 'GRADE_FAILED',
        ruleType: 'CONDITION_GRADE',
        label: 'Failed Inspection Grade',
        direction: 'DEDUCT',
        deductionPaise: gradeDeductionPaise,
        signedDeltaPaise: -gradeDeductionPaise,
      });
    } else {
      const gradeRuleKey = `GRADE_${input.declaredConditionGrade}`;
      const gradeRule = ruleByKey.get(gradeRuleKey);
      const defaultGradePercent: Record<string, number> = { A_MINT: 8, B_GOOD: 22, C_FAIR: 40, D_DAMAGED: 65 };
      const gradeMag = gradeRule
        ? computeSignedDelta(gradeRule).magnitude
        : Math.round((variant.basePricePaise * (defaultGradePercent[input.declaredConditionGrade] ?? 30)) / 100);
      gradeDeductionPaise = gradeMag;
      appliedRules.push({
        ruleKey: gradeRuleKey,
        ruleType: 'CONDITION_GRADE',
        label: gradeRule?.label || `Condition Grade (${input.declaredConditionGrade})`,
        direction: 'DEDUCT',
        deductionPaise: gradeDeductionPaise,
        signedDeltaPaise: -gradeDeductionPaise,
      });
    }

    // 6. Display Condition
    const effectiveDisplay = (input.displayCondition || input.screenCondition || 'ORIGINAL').toUpperCase();
    if (['CRACKED', 'BROKEN', 'DEAD_DISPLAY', 'NOT_WORKING', 'FAULTY', 'REPLACED_POOR'].some((k) => effectiveDisplay.includes(k))) {
      const r = ruleByKey.get('CRACKED_DISPLAY');
      const val = r ? computeSignedDelta(r).magnitude : 450000;
      repairDeductionPaise += val;
      displayDeductionPaise += val;
      appliedRules.push({
        ruleKey: 'CRACKED_DISPLAY',
        ruleType: 'DISPLAY_CONDITION',
        label: r?.label || 'Display Damage',
        direction: 'DEDUCT',
        deductionPaise: val,
        signedDeltaPaise: -val,
      });
    } else {
      for (const r of rules) {
        if (r.rule_type !== 'DISPLAY_CONDITION' || r.deduction_value === 0) continue;
        const matchVal = (r.factor_match_value || '').toUpperCase();
        if (matchVal && effectiveDisplay.includes(matchVal)) {
          const d = computeSignedDelta(r);
          displayDeductionPaise += d.signed < 0 ? d.magnitude : -d.magnitude;
          appliedRules.push({
            ruleKey: r.rule_key,
            ruleType: 'DISPLAY_CONDITION',
            label: r.label,
            direction: r.adjustment_direction,
            deductionPaise: d.signed < 0 ? d.magnitude : 0,
            signedDeltaPaise: d.signed,
          });
        }
      }
    }

    // 7. Battery Health
    if (typeof input.batteryHealthPct === 'number') {
      const rangedBatteryRules = rules.filter(
        (r) =>
          r.rule_type === 'BATTERY_DEDUCTION' &&
          (r.min_battery_pct !== null || r.max_battery_pct !== null)
      );
      if (rangedBatteryRules.length > 0) {
        for (const r of rangedBatteryRules) {
          const minOk = r.min_battery_pct === null || input.batteryHealthPct >= r.min_battery_pct;
          const maxOk = r.max_battery_pct === null || input.batteryHealthPct <= r.max_battery_pct;
          if (minOk && maxOk && r.deduction_value > 0) {
            const d = computeSignedDelta(r);
            batteryDeductionPaise += d.signed < 0 ? d.magnitude : -d.magnitude;
            appliedRules.push({
              ruleKey: r.rule_key,
              ruleType: 'BATTERY_DEDUCTION',
              label: r.label,
              direction: r.adjustment_direction,
              deductionPaise: d.signed < 0 ? d.magnitude : 0,
              signedDeltaPaise: d.signed,
            });
          }
        }
      } else if (input.batteryHealthPct < 80) {
        const r = ruleByKey.get('BATTERY_BELOW_80');
        const val = r ? computeSignedDelta(r).magnitude : 180000;
        batteryDeductionPaise += val;
        appliedRules.push({
          ruleKey: 'BATTERY_BELOW_80',
          ruleType: 'BATTERY_DEDUCTION',
          label: r?.label || 'Battery Below 80%',
          direction: 'DEDUCT',
          deductionPaise: val,
          signedDeltaPaise: -val,
        });
      } else if (input.batteryHealthPct <= 85) {
        const r = ruleByKey.get('BATTERY_80_TO_85');
        const val = r ? computeSignedDelta(r).magnitude : 90000;
        batteryDeductionPaise += val;
        appliedRules.push({
          ruleKey: 'BATTERY_80_TO_85',
          ruleType: 'BATTERY_DEDUCTION',
          label: r?.label || 'Battery 80-85%',
          direction: 'DEDUCT',
          deductionPaise: val,
          signedDeltaPaise: -val,
        });
      }
    }

    // 8. Repair History & Functional Issues
    const issues = (input.functionalIssues || []).map((x) => x.toUpperCase());
    if (issues.includes('CAMERA')) {
      const r = ruleByKey.get('CAMERA_MODULE_FAULT');
      const val = r ? computeSignedDelta(r).magnitude : 280000;
      repairDeductionPaise += val;
      appliedRules.push({
        ruleKey: 'CAMERA_MODULE_FAULT',
        ruleType: 'REPAIR_DEDUCTION',
        label: r?.label || 'Camera Fault',
        direction: 'DEDUCT',
        deductionPaise: val,
        signedDeltaPaise: -val,
      });
    }
    if (issues.includes('NETWORK') || issues.includes('SIM')) {
      const r = ruleByKey.get('NETWORK_BASEBAND_FAULT');
      const val = r ? computeSignedDelta(r).magnitude : 320000;
      repairDeductionPaise += val;
      appliedRules.push({
        ruleKey: 'NETWORK_BASEBAND_FAULT',
        ruleType: 'REPAIR_DEDUCTION',
        label: r?.label || 'Network / SIM Fault',
        direction: 'DEDUCT',
        deductionPaise: val,
        signedDeltaPaise: -val,
      });
    }

    const repairText = (input.repairHistory || '').toUpperCase();
    for (const r of rules) {
      if (r.rule_type !== 'REPAIR_HISTORY' || r.deduction_value === 0) continue;
      const matchVal = (r.factor_match_value || '').toUpperCase();
      const matchedWater = input.waterDamage && (matchVal === 'WATER_DAMAGE' || repairText.includes('WATER'));
      const matchedText =
        matchVal &&
        (repairText.includes(matchVal.replaceAll('_', ' ')) ||
          repairText.includes(matchVal) ||
          issues.includes(matchVal));
      if (matchedWater || matchedText) {
        const d = computeSignedDelta(r);
        repairDeductionPaise += d.signed < 0 ? d.magnitude : -d.magnitude;
        appliedRules.push({
          ruleKey: r.rule_key,
          ruleType: 'REPAIR_HISTORY',
          label: r.label,
          direction: r.adjustment_direction,
          deductionPaise: d.signed < 0 ? d.magnitude : 0,
          signedDeltaPaise: d.signed,
        });
      }
    }

    // 9. Market Reference
    if (typeof variant.marketReferencePaise === 'number' && variant.marketReferencePaise > 0) {
      const diff = Math.round((variant.marketReferencePaise - variant.basePricePaise) * 0.25);
      if (diff !== 0) {
        marketAdjustmentPaise += diff;
        appliedRules.push({
          ruleKey: 'VARIANT_MARKET_REFERENCE',
          ruleType: 'MARKET_REFERENCE',
          label: 'Variant Market Reference Benchmark',
          direction: diff >= 0 ? 'ADD' : 'DEDUCT',
          deductionPaise: diff < 0 ? Math.abs(diff) : 0,
          signedDeltaPaise: diff,
        });
      }
    }
    for (const r of rules) {
      if (r.rule_type !== 'MARKET_REFERENCE' || r.deduction_value === 0) continue;
      if (
        (r.brand_id && r.brand_id !== variant.brandId) ||
        (r.model_id && r.model_id !== variant.modelId) ||
        (r.variant_id && r.variant_id !== variant.variantId)
      ) {
        continue;
      }
      const d = computeSignedDelta(r);
      marketAdjustmentPaise += d.signed;
      appliedRules.push({
        ruleKey: r.rule_key,
        ruleType: 'MARKET_REFERENCE',
        label: r.label,
        direction: r.adjustment_direction,
        deductionPaise: d.signed < 0 ? d.magnitude : 0,
        signedDeltaPaise: d.signed,
      });
    }

    // 10. Administrative Adjustment
    if (variant.adminAdjustmentPaise !== 0) {
      adminAdjustmentPaise += variant.adminAdjustmentPaise;
      appliedRules.push({
        ruleKey: 'VARIANT_ADMIN_ADJUSTMENT',
        ruleType: 'ADMIN_ADJUSTMENT',
        label: 'Variant Administrative Adjustment',
        direction: variant.adminAdjustmentPaise >= 0 ? 'ADD' : 'DEDUCT',
        deductionPaise: variant.adminAdjustmentPaise < 0 ? Math.abs(variant.adminAdjustmentPaise) : 0,
        signedDeltaPaise: variant.adminAdjustmentPaise,
      });
    }
    for (const r of rules) {
      if (r.rule_type !== 'ADMIN_ADJUSTMENT' || r.deduction_value === 0) continue;
      if (
        (r.brand_id && r.brand_id !== variant.brandId) ||
        (r.model_id && r.model_id !== variant.modelId) ||
        (r.variant_id && r.variant_id !== variant.variantId)
      ) {
        continue;
      }
      const d = computeSignedDelta(r);
      adminAdjustmentPaise += d.signed;
      appliedRules.push({
        ruleKey: r.rule_key,
        ruleType: 'ADMIN_ADJUSTMENT',
        label: r.label,
        direction: r.adjustment_direction,
        deductionPaise: d.signed < 0 ? d.magnitude : 0,
        signedDeltaPaise: d.signed,
      });
    }

    const customDed = Math.max(0, input.customDeductionPaise || 0);
    if (customDed > 0) {
      appliedRules.push({
        ruleKey: 'INSPECTOR_ADDITIONAL',
        ruleType: 'ADMIN_ADJUSTMENT',
        label: 'Inspector physical QC deduction',
        direction: 'DEDUCT',
        deductionPaise: customDed,
        signedDeltaPaise: -customDed,
      });
    }

    const netSignedRulesDelta = appliedRules.reduce((sum, r) => sum + r.signedDeltaPaise, 0);
    const minFloor =
      input.declaredConditionGrade === 'FAILED' ? 0 : Math.round(variant.basePricePaise * 0.15);
    const estimatedPricePaise = Math.max(minFloor, variant.basePricePaise + netSignedRulesDelta);

    return {
      variantPublicId: variant.variantPublicId,
      deviceLabel: `${variant.brandName} ${variant.modelName} (${variant.ramGb}GB/${variant.storageGb}GB)`,
      basePricePaise: variant.basePricePaise,
      marketReferencePaise: variant.marketReferencePaise,
      gradeDeductionPaise,
      displayDeductionPaise,
      repairDeductionPaise,
      batteryDeductionPaise,
      brandModelStorageVariantDeltaPaise,
      marketAdjustmentPaise,
      adminAdjustmentPaise,
      estimatedPricePaise,
      indicativeQuotePaise: estimatedPricePaise,
      isIndicative: true as const,
      guaranteedPurchasePrice: false as const,
      disclaimer: INDICATIVE_PRICING_DISCLAIMER,
      appliedRules,
      factorsEvaluated: [
        { factor: 'BRAND', value: variant.brandName },
        { factor: 'MODEL', value: variant.modelName },
        { factor: 'STORAGE', value: `${variant.storageGb}GB` },
        { factor: 'VARIANT', value: `${variant.ramGb}GB/${variant.storageGb}GB${variant.color ? ` ${variant.color}` : ''}` },
        { factor: 'CONDITION_GRADE', value: input.declaredConditionGrade, deductionPaise: gradeDeductionPaise },
        { factor: 'DISPLAY_CONDITION', value: effectiveDisplay, deductionPaise: displayDeductionPaise },
        { factor: 'BATTERY_HEALTH', value: input.batteryHealthPct ?? null, deductionPaise: batteryDeductionPaise },
        { factor: 'REPAIR_HISTORY', value: input.repairHistory || (input.waterDamage ? 'WATER_DAMAGE' : 'NONE'), deductionPaise: repairDeductionPaise },
        { factor: 'MARKET_REFERENCE', value: variant.marketReferencePaise, adjustmentPaise: marketAdjustmentPaise },
        { factor: 'ADMIN_ADJUSTMENT', value: variant.adminAdjustmentPaise, adjustmentPaise: adminAdjustmentPaise - customDed },
      ],
      factorBreakdown: {
        brand: variant.brandName,
        model: variant.modelName,
        storageGb: variant.storageGb,
        variant: `${variant.ramGb}GB/${variant.storageGb}GB${variant.color ? ` ${variant.color}` : ''}`,
        conditionGrade: input.declaredConditionGrade,
        displayCondition: effectiveDisplay,
        batteryHealthPct: input.batteryHealthPct ?? null,
        repairHistory: input.repairHistory || null,
        marketReferencePaise: variant.marketReferencePaise,
        adminAdjustmentPaise,
      },
    };
  }

  getPricingOverview() {
    const variants = this.db
      .prepare(`
        SELECT dv.public_id AS variantPublicId, b.public_id AS brandPublicId, b.name AS brandName,
               dm.public_id AS modelPublicId, dm.model_name AS modelName,
               dv.ram_gb AS ramGb, dv.storage_gb AS storageGb, dv.color,
               dv.base_procurement_price_paise AS baseProcurementPricePaise,
               dv.market_reference_paise AS marketReferencePaise,
               dv.admin_adjustment_paise AS adminAdjustmentPaise,
               dv.is_active AS isActive, dv.updated_at AS updatedAt
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        ORDER BY b.sort_order ASC, dm.model_name ASC, dv.storage_gb ASC
      `)
      .all();

    const rules = this.db
      .prepare(`
        SELECT pr.public_id AS publicId, pr.rule_type AS ruleType, pr.rule_key AS ruleKey, pr.label,
               pr.deduction_type AS deductionType, pr.deduction_value AS deductionValue,
               pr.adjustment_direction AS adjustmentDirection,
               b.public_id AS brandPublicId, b.name AS brandName,
               dm.public_id AS modelPublicId, dm.model_name AS modelName,
               dv.public_id AS variantPublicId,
               pr.storage_gb AS storageGb, pr.min_battery_pct AS minBatteryPct, pr.max_battery_pct AS maxBatteryPct,
               pr.factor_match_value AS factorMatchValue, pr.priority,
               pr.is_active AS isActive, pr.updated_at AS updatedAt
        FROM pricing_rules pr
        LEFT JOIN brands b ON b.id = pr.brand_id
        LEFT JOIN device_models dm ON dm.id = pr.model_id
        LEFT JOIN device_variants dv ON dv.id = pr.variant_id
        ORDER BY pr.priority ASC, pr.rule_type ASC, pr.id ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const history = this.db
      .prepare(`
        SELECT ph.public_id AS publicId, ph.target_type AS targetType, ph.target_public_id AS targetPublicId,
               ph.target_label AS targetLabel, ph.previous_value AS previousValue, ph.new_value AS newValue,
               ph.reason, ph.created_at AS createdAt, COALESCE(au.employee_code, u.email) AS changedBy
        FROM price_history ph
        JOIN users u ON u.id = ph.changed_by
        LEFT JOIN admin_users au ON au.user_id = u.id
        ORDER BY ph.id DESC
        LIMIT 50
      `)
      .all();

    return {
      variants,
      rules: rules.map((r) => ({ ...r, isActive: r.isActive === 1 })),
      history,
      supportedFactors: PRICING_RULE_TYPES,
      disclaimer: INDICATIVE_PRICING_DISCLAIMER,
    };
  }

  createRule(
    adminUserId: number,
    input: {
      ruleType: PricingRuleType;
      ruleKey: string;
      label: string;
      deductionType: 'PERCENT' | 'FLAT_PAISE';
      deductionValue: number;
      adjustmentDirection?: 'DEDUCT' | 'ADD';
      brandPublicId?: string;
      modelPublicId?: string;
      variantPublicId?: string;
      storageGb?: number;
      minBatteryPct?: number;
      maxBatteryPct?: number;
      factorMatchValue?: string;
      priority?: number;
      isActive?: boolean;
      reason?: string;
    }
  ) {
    const cleanKey = input.ruleKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const existing = this.db.prepare('SELECT id FROM pricing_rules WHERE rule_key = ?').get(cleanKey);
    if (existing) {
      throw new ApiError(409, 'PRICING_RULE_KEY_EXISTS', `Pricing rule key ${cleanKey} already exists`);
    }

    const brand = input.brandPublicId
      ? (this.db.prepare('SELECT id FROM brands WHERE public_id = ?').get(input.brandPublicId) as { id: number } | undefined)
      : undefined;
    if (input.brandPublicId && !brand) throw new ApiError(404, 'BRAND_NOT_FOUND', 'Brand not found');

    const model = input.modelPublicId
      ? (this.db.prepare('SELECT id FROM device_models WHERE public_id = ?').get(input.modelPublicId) as { id: number } | undefined)
      : undefined;
    if (input.modelPublicId && !model) throw new ApiError(404, 'MODEL_NOT_FOUND', 'Model not found');

    const variant = input.variantPublicId
      ? (this.db.prepare('SELECT id FROM device_variants WHERE public_id = ?').get(input.variantPublicId) as { id: number } | undefined)
      : undefined;
    if (input.variantPublicId && !variant) throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Variant not found');

    const publicId = generatePublicId('pr');
    this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO pricing_rules (
            public_id, rule_type, rule_key, label, deduction_type, deduction_value,
            adjustment_direction, brand_id, model_id, variant_id, storage_gb,
            min_battery_pct, max_battery_pct, factor_match_value, priority, is_active, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          publicId,
          input.ruleType,
          cleanKey,
          input.label.trim(),
          input.deductionType,
          input.deductionValue,
          input.adjustmentDirection || 'DEDUCT',
          brand?.id ?? null,
          model?.id ?? null,
          variant?.id ?? null,
          input.storageGb ?? null,
          input.minBatteryPct ?? null,
          input.maxBatteryPct ?? null,
          input.factorMatchValue?.trim() || null,
          input.priority ?? 100,
          input.isActive === false ? 0 : 1,
          adminUserId
        );

      this.db
        .prepare(`
          INSERT INTO price_history (public_id, target_type, target_public_id, target_label, previous_value, new_value, reason, changed_by)
          VALUES (?, 'PRICING_RULE', ?, ?, 0, ?, ?, ?)
        `)
        .run(generatePublicId('ph'), publicId, input.label.trim(), input.deductionValue, input.reason || 'Created pricing rule', adminUserId);

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'PRICING_RULE_CREATED',
        entityType: 'pricing_rules',
        entityId: publicId,
        after: { ...input, ruleKey: cleanKey },
      });
    })();

    return { publicId, ruleKey: cleanKey, ruleType: input.ruleType, label: input.label.trim() };
  }

  updateRule(
    adminUserId: number,
    rulePublicId: string,
    input: {
      deductionValue: number;
      isActive: boolean;
      reason: string;
      label?: string;
      deductionType?: 'PERCENT' | 'FLAT_PAISE';
      adjustmentDirection?: 'DEDUCT' | 'ADD';
      storageGb?: number | null;
      minBatteryPct?: number | null;
      maxBatteryPct?: number | null;
      factorMatchValue?: string | null;
      priority?: number;
    }
  ) {
    const row = this.db
      .prepare('SELECT id, label, deduction_value FROM pricing_rules WHERE public_id = ?')
      .get(rulePublicId) as { id: number; label: string; deduction_value: number } | undefined;
    if (!row) throw new ApiError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found');

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE pricing_rules
          SET label = COALESCE(?, label),
              deduction_type = COALESCE(?, deduction_type),
              deduction_value = ?,
              adjustment_direction = COALESCE(?, adjustment_direction),
              storage_gb = CASE WHEN ? IS NOT NULL THEN ? ELSE storage_gb END,
              min_battery_pct = CASE WHEN ? IS NOT NULL THEN ? ELSE min_battery_pct END,
              max_battery_pct = CASE WHEN ? IS NOT NULL THEN ? ELSE max_battery_pct END,
              factor_match_value = COALESCE(?, factor_match_value),
              priority = COALESCE(?, priority),
              is_active = ?,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          input.label?.trim() || null,
          input.deductionType || null,
          input.deductionValue,
          input.adjustmentDirection || null,
          input.storageGb ?? null,
          input.storageGb ?? null,
          input.minBatteryPct ?? null,
          input.minBatteryPct ?? null,
          input.maxBatteryPct ?? null,
          input.maxBatteryPct ?? null,
          input.factorMatchValue?.trim() || null,
          input.priority ?? null,
          input.isActive ? 1 : 0,
          adminUserId,
          row.id
        );

      this.db
        .prepare(`
          INSERT INTO price_history (public_id, target_type, target_public_id, target_label, previous_value, new_value, reason, changed_by)
          VALUES (?, 'PRICING_RULE', ?, ?, ?, ?, ?, ?)
        `)
        .run(generatePublicId('ph'), rulePublicId, input.label?.trim() || row.label, row.deduction_value, input.deductionValue, input.reason, adminUserId);

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'PRICING_RULE_UPDATED',
        entityType: 'pricing_rules',
        entityId: rulePublicId,
        before: { deductionValue: row.deduction_value },
        after: input,
      });
    })();

    return { rulePublicId, deductionValue: input.deductionValue, isActive: input.isActive };
  }

  updateVariantPricingMeta(
    adminUserId: number,
    variantPublicId: string,
    input: {
      baseProcurementPricePaise?: number;
      marketReferencePaise?: number | null;
      adminAdjustmentPaise?: number;
      reason: string;
    }
  ) {
    const row = this.db
      .prepare(`
        SELECT dv.id, dv.base_procurement_price_paise, dv.market_reference_paise, dv.admin_adjustment_paise,
               b.name || ' ' || dm.model_name || ' (' || dv.ram_gb || '/' || dv.storage_gb || 'GB)' AS label
        FROM device_variants dv
        JOIN device_models dm ON dm.id = dv.model_id
        JOIN brands b ON b.id = dm.brand_id
        WHERE dv.public_id = ?
      `)
      .get(variantPublicId) as
      | {
          id: number;
          base_procurement_price_paise: number;
          market_reference_paise: number | null;
          admin_adjustment_paise: number;
          label: string;
        }
      | undefined;

    if (!row) throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Device variant not found');

    const nextBase = input.baseProcurementPricePaise ?? row.base_procurement_price_paise;
    const nextMarket =
      input.marketReferencePaise === undefined ? row.market_reference_paise : input.marketReferencePaise;
    const nextAdminAdj = input.adminAdjustmentPaise ?? row.admin_adjustment_paise;

    this.db.transaction(() => {
      this.db
        .prepare(`
          UPDATE device_variants
          SET base_procurement_price_paise = ?,
              market_reference_paise = ?,
              admin_adjustment_paise = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(nextBase, nextMarket, nextAdminAdj, row.id);

      this.db
        .prepare(`
          INSERT INTO price_history (public_id, target_type, target_public_id, target_label, previous_value, new_value, reason, changed_by)
          VALUES (?, 'VARIANT_BASE', ?, ?, ?, ?, ?, ?)
        `)
        .run(
          generatePublicId('ph'),
          variantPublicId,
          row.label,
          row.base_procurement_price_paise,
          nextBase,
          input.reason,
          adminUserId
        );

      this.audit.record({
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        action: 'VARIANT_PRICING_META_UPDATED',
        entityType: 'device_variants',
        entityId: variantPublicId,
        before: {
          baseProcurementPricePaise: row.base_procurement_price_paise,
          marketReferencePaise: row.market_reference_paise,
          adminAdjustmentPaise: row.admin_adjustment_paise,
        },
        after: { baseProcurementPricePaise: nextBase, marketReferencePaise: nextMarket, adminAdjustmentPaise: nextAdminAdj, reason: input.reason },
      });
    })();

    return {
      variantPublicId,
      baseProcurementPricePaise: nextBase,
      marketReferencePaise: nextMarket,
      adminAdjustmentPaise: nextAdminAdj,
    };
  }
}
