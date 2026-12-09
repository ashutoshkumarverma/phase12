import type { AppDatabase } from '../db/database.ts';
import { generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import type { AppConfig } from '../config/env.ts';
import { AuditService } from './audit.service.ts';
import { CommunicationService } from './communication.service.ts';

export class InspectionService {
  private readonly db: AppDatabase;
  private readonly audit: AuditService;
  private readonly communication: CommunicationService;

  constructor(db: AppDatabase, config?: AppConfig, communication?: CommunicationService) {
    this.db = db;
    this.audit = new AuditService(db);
    this.communication = communication || new CommunicationService(db, config);
  }

  recordInspection(
    inspectorUserId: number,
    input: {
      itemPublicId: string;
      checkpointPublicId?: string;
      inspectionStage: 'INITIAL' | 'CHECKPOINT_PHYSICAL' | 'FINAL_QC';
      physicalGrade: 'A_MINT' | 'B_GOOD' | 'C_FAIR' | 'D_DAMAGED' | 'FAILED';
      functionalChecklist: Record<string, boolean | string>;
      componentResults?: Record<string, string>;
      verifiedImei1?: string;
      verifiedImei2?: string;
      imeiMatched: boolean;
      lockCheckPassed: boolean;
      recommendedPricePaise: number;
      status: 'PASSED' | 'FAILED' | 'REVISED_OFFER_NEEDED';
      notes?: string;
      inspectionPhotoFileIds?: string[];
    }
  ) {
    const item = this.db
      .prepare(`
        SELECT soi.id, soi.sell_order_id, soi.device_id, soi.item_status,
               so.status AS order_status, so.public_id AS order_public_id,
               so.order_number AS order_number, sp.user_id AS seller_user_id
        FROM sell_order_items soi
        JOIN sell_orders so ON so.id = soi.sell_order_id
        JOIN seller_profiles sp ON sp.id = so.seller_id
        WHERE soi.public_id = ?
      `)
      .get(input.itemPublicId) as
      | {
          id: number;
          sell_order_id: number;
          device_id: number;
          item_status: string;
          order_status: string;
          order_public_id: string;
          order_number: string;
          seller_user_id: number;
        }
      | undefined;

    if (!item) {
      throw new ApiError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found');
    }

    const allowedReceivedStates = [
      'RECEIVED',
      'UNDER_INSPECTION',
      'INSPECTION_PASSED',
      'REVISED_OFFER_SENT',
      'UNDER_INVESTIGATION',
      'FINAL_OFFER_GENERATED',
      'AWAITING_FINAL_SELLER_APPROVAL',
    ];
    if (input.inspectionStage !== 'INITIAL' && !allowedReceivedStates.includes(item.item_status)) {
      throw new ApiError(
        400,
        'ITEM_NOT_RECEIVED',
        `Device must be received at checkpoint before ${input.inspectionStage} inspection`
      );
    }

    let checkpointId: number | null = null;
    if (input.checkpointPublicId) {
      const cp = this.db
        .prepare('SELECT id FROM checkpoints WHERE public_id = ?')
        .get(input.checkpointPublicId) as { id: number } | undefined;
      if (!cp) throw new ApiError(404, 'CHECKPOINT_NOT_FOUND', 'Checkpoint not found');
      checkpointId = cp.id;
    }

    const inspectionPublicId = generatePublicId('ins');

    return this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO device_inspections (
            public_id, sell_order_item_id, device_id, inspector_id, checkpoint_id,
            inspection_stage, physical_grade, functional_checklist_json,
            verified_imei_1, verified_imei_2, component_results_json, inspection_photo_file_ids_json,
            imei_matched, lock_check_passed, recommended_price_paise, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          inspectionPublicId,
          item.id,
          item.device_id,
          inspectorUserId,
          checkpointId,
          input.inspectionStage,
          input.physicalGrade,
          JSON.stringify(input.functionalChecklist),
          input.verifiedImei1 ?? null,
          input.verifiedImei2 ?? null,
          JSON.stringify(input.componentResults || input.functionalChecklist || {}),
          JSON.stringify(input.inspectionPhotoFileIds || []),
          input.imeiMatched ? 1 : 0,
          input.lockCheckPassed ? 1 : 0,
          input.recommendedPricePaise,
          input.status,
          input.notes ?? null
        );

      const nextItemStatus =
        input.status === 'PASSED'
          ? 'INSPECTION_PASSED'
          : input.status === 'FAILED'
          ? 'INSPECTION_FAILED'
          : 'REVISED_OFFER_SENT';

      this.db
        .prepare(`
          UPDATE sell_order_items
          SET item_status = ?,
              approved_price_paise = CASE WHEN ? = 'PASSED' THEN ? ELSE approved_price_paise END,
              version = version + 1,
              updated_by = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(nextItemStatus, input.status, input.recommendedPricePaise, inspectorUserId, item.id);

      this.db
        .prepare(`
          INSERT INTO item_status_history (sell_order_id, sell_order_item_id, from_status, to_status, changed_by, change_reason)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(
          item.sell_order_id,
          item.id,
          item.item_status,
          nextItemStatus,
          inspectorUserId,
          input.notes || `Inspection recorded (${input.status})`
        );

      const nextDeviceStatus = input.status === 'FAILED' ? 'REJECTED' : 'UNDER_INSPECTION';
      this.db
        .prepare("UPDATE devices SET status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
        .run(nextDeviceStatus, inspectorUserId, item.device_id);

      if (item.order_status !== 'INSPECTION_IN_PROGRESS') {
        this.db
          .prepare("UPDATE sell_orders SET status = 'INSPECTION_IN_PROGRESS', version = version + 1, updated_by = ?, updated_at = datetime('now') WHERE id = ?")
          .run(inspectorUserId, item.sell_order_id);

        this.db
          .prepare(`
            INSERT INTO order_status_history (sell_order_id, from_status, to_status, changed_by, change_reason)
            VALUES (?, ?, 'INSPECTION_IN_PROGRESS', ?, 'Device inspection recorded')
          `)
          .run(item.sell_order_id, item.order_status, inspectorUserId);
      }

      this.audit.record({
        actorUserId: inspectorUserId,
        actorType: 'ADMIN',
        action: 'DEVICE_INSPECTION_RECORDED',
        entityType: 'device_inspections',
        entityId: inspectionPublicId,
        after: {
          itemPublicId: input.itemPublicId,
          status: input.status,
          physicalGrade: input.physicalGrade,
          recommendedPricePaise: input.recommendedPricePaise,
        },
      });

      this.communication.notifyEvent({
        userId: item.seller_user_id,
        eventType: 'INSPECTION_RESULT',
        category: 'INSPECTION',
        title: `Inspection ${input.status.replaceAll('_', ' ')} (${item.order_number})`,
        body: `Physical QC (${input.inspectionStage.replaceAll('_', ' ')}) graded device as ${input.physicalGrade} · Recommended INR ${(input.recommendedPricePaise / 100).toFixed(2)}.`,
        referenceType: 'sell_orders',
        referenceId: item.order_public_id,
      });

      return {
        publicId: inspectionPublicId,
        itemPublicId: input.itemPublicId,
        status: input.status,
        physicalGrade: input.physicalGrade,
        recommendedPricePaise: input.recommendedPricePaise,
      };
    })();
  }
}
