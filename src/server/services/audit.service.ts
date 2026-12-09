import type { AppDatabase } from '../db/database.ts';
import { generatePublicId } from '../utils/crypto.ts';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'otp',
  'otpHash',
  'otp_hash',
  'aadhaar',
  'aadhaarNumber',
  'accountNumber',
  'account_number_encrypted',
  'refreshToken',
  'refresh_token_hash',
  'accessToken',
]);

function sanitizeAuditValue(input: unknown): unknown {
  if (input === null || input === undefined) {
    return null;
  }
  if (Array.isArray(input)) {
    return input.map(sanitizeAuditValue);
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditValue(v);
      }
    }
    return out;
  }
  return input;
}

export interface AuditEntryInput {
  actorUserId?: number | null;
  actorType: 'SELLER' | 'ADMIN' | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export class AuditService {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  record(entry: AuditEntryInput): void {
    const beforeJson = entry.before !== undefined ? JSON.stringify(sanitizeAuditValue(entry.before)) : null;
    const afterJson = entry.after !== undefined ? JSON.stringify(sanitizeAuditValue(entry.after)) : null;

    this.db
      .prepare(`
        INSERT INTO audit_logs (
          public_id, actor_user_id, actor_type, action, entity_type, entity_id,
          before_json, after_json, ip_address, user_agent, request_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        generatePublicId('aud'),
        entry.actorUserId ?? null,
        entry.actorType,
        entry.action,
        entry.entityType,
        entry.entityId,
        beforeJson,
        afterJson,
        entry.ipAddress ?? null,
        entry.userAgent ?? null,
        entry.requestId ?? null
      );
  }
}
