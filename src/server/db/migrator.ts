import fs from 'node:fs';
import path from 'node:path';
import type { AppDatabase } from './database.ts';

export function runMigrations(db: AppDatabase, migrationsDir?: string): string[] {
  const dir = migrationsDir || path.resolve(process.cwd(), 'src', 'server', 'db', 'migrations');
  if (!fs.existsSync(dir)) {
    throw new Error(`Migrations directory not found: ${dir}`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const applied = new Set<string>(
    db
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map((row) => (row as { version: string }).version)
  );

  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    db.pragma('foreign_keys = OFF');
    try {
      const applyMigration = db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(file);
      });
      applyMigration();

      const fkViolations = db.pragma('foreign_key_check') as unknown[];
      if (Array.isArray(fkViolations) && fkViolations.length > 0) {
        throw new Error(`Foreign key check failed after migration ${file}: ${JSON.stringify(fkViolations)}`);
      }
    } finally {
      db.pragma('foreign_keys = ON');
    }
    newlyApplied.push(file);
  }

  return newlyApplied;
}
