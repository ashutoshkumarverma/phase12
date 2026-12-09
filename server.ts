import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from './src/server/config/env.ts';
import { openDatabase } from './src/server/db/database.ts';
import { runMigrations } from './src/server/db/migrator.ts';
import { seedDatabase } from './src/server/db/seed.ts';
import { createApp } from './src/server/app.ts';

async function startServer() {
  const config = getConfig();
  const db = openDatabase(config.databasePath);
  const applied = runMigrations(db);
  if (applied.length > 0) {
    console.info(`[DB] Applied migrations: ${applied.join(', ')}`);
  }
  seedDatabase(db);

  const { app } = createApp({ db, config });

  if (config.nodeEnv === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*path}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.info(`ReCom Procurement server listening on http://0.0.0.0:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
