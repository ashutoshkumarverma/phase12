import type { AppDatabase } from '../db/database.ts';

export class SettingsService {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  getNumber(key: string, fallback: number): number {
    const row = this.db
      .prepare('SELECT setting_value_json FROM system_settings WHERE setting_key = ?')
      .get(key) as { setting_value_json: string } | undefined;
    if (!row) return fallback;
    try {
      const parsed = JSON.parse(row.setting_value_json);
      return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  getBoolean(key: string, fallback: boolean): boolean {
    const row = this.db
      .prepare('SELECT setting_value_json FROM system_settings WHERE setting_key = ?')
      .get(key) as { setting_value_json: string } | undefined;
    if (!row) return fallback;
    try {
      const parsed = JSON.parse(row.setting_value_json);
      if (typeof parsed === 'boolean') return parsed;
      if (parsed === 'true') return true;
      if (parsed === 'false') return false;
      return fallback;
    } catch {
      return fallback;
    }
  }

  getJson<T>(key: string, fallback: T): T {
    const row = this.db
      .prepare('SELECT setting_value_json FROM system_settings WHERE setting_key = ?')
      .get(key) as { setting_value_json: string } | undefined;
    if (!row) return fallback;
    try {
      let parsed: unknown = JSON.parse(row.setting_value_json);
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          // keep string if not nested JSON
        }
      }
      return (parsed ?? fallback) as T;
    } catch {
      return fallback;
    }
  }

  listAll(onlyPublic = false) {
    const sql = onlyPublic
      ? 'SELECT setting_key, setting_value_json, description, is_public, updated_at FROM system_settings WHERE is_public = 1 ORDER BY setting_key'
      : 'SELECT setting_key, setting_value_json, description, is_public, updated_at FROM system_settings ORDER BY setting_key';
    const rows = this.db.prepare(sql).all() as Array<{
      setting_key: string;
      setting_value_json: string;
      description: string | null;
      is_public: number;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      key: r.setting_key,
      value: JSON.parse(r.setting_value_json),
      description: r.description,
      isPublic: r.is_public === 1,
      updatedAt: r.updated_at,
    }));
  }

  upsert(key: string, value: unknown, updatedBy: number, description?: string, isPublic?: boolean) {
    this.db
      .prepare(`
        INSERT INTO system_settings (setting_key, setting_value_json, description, is_public, updated_by, updated_at)
        VALUES (?, ?, COALESCE(?, ''), COALESCE(?, 0), ?, datetime('now'))
        ON CONFLICT(setting_key) DO UPDATE SET
          setting_value_json = excluded.setting_value_json,
          description = COALESCE(?, system_settings.description),
          is_public = COALESCE(?, system_settings.is_public),
          updated_by = excluded.updated_by,
          updated_at = datetime('now')
      `)
      .run(
        key,
        JSON.stringify(value),
        description ?? null,
        typeof isPublic === 'boolean' ? (isPublic ? 1 : 0) : null,
        updatedBy,
        description ?? null,
        typeof isPublic === 'boolean' ? (isPublic ? 1 : 0) : null
      );
  }
}
