import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Database,
  FileCode2,
  Lock,
  Search,
  Server,
  ShieldCheck,
} from 'lucide-react';

interface OpenApiSpec {
  info: { title: string; version: string; description: string };
  tags: Array<{ name: string; description: string }>;
  paths: Record<
    string,
    Record<
      string,
      {
        tags?: string[];
        summary?: string;
        security?: Array<Record<string, string[]>>;
      }
    >
  >;
}

interface SchemaSummary {
  tableCount: number;
  indexCount: number;
  migrations: Array<{ version: string; appliedAt: string }>;
  tables: Array<{ name: string; rowCount: number }>;
}

interface HealthResponse {
  status: string;
  service: string;
  apiVersion: string;
  database: string;
}

const METHOD_BADGE: Record<string, string> = {
  GET: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  POST: 'bg-sky-50 text-sky-700 border-sky-200',
  PUT: 'bg-amber-50 text-amber-700 border-amber-200',
  DELETE: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function ApiExplorerView({ onBack }: { onBack: () => void }) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [schema, setSchema] = useState<SchemaSummary | null>(null);
  const [activeTab, setActiveTab] = useState<'endpoints' | 'schema' | 'try'>('endpoints');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [tryPath, setTryPath] = useState('/api/v1/catalog/brands');
  const [tryResponse, setTryResponse] = useState<string>('');
  const [tryLoading, setTryLoading] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch('/api/v1/health').then((r) => r.json()),
      fetch('/api/v1/docs/openapi.json').then((r) => r.json()),
      fetch('/api/v1/docs/schema-summary').then((r) => r.json()),
    ])
      .then(([healthJson, specJson, schemaJson]) => {
        if (healthJson?.data) setHealth(healthJson.data);
        if (specJson?.paths) setSpec(specJson);
        if (schemaJson?.data) setSchema(schemaJson.data);
      })
      .catch(() => {});
  }, []);

  const endpoints = useMemo(() => {
    if (!spec) return [];
    const list: Array<{ path: string; method: string; tag: string; summary: string; requiresAuth: boolean }> = [];
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        list.push({
          path,
          method: method.toUpperCase(),
          tag: op.tags?.[0] || 'General',
          summary: op.summary || '',
          requiresAuth: Boolean(op.security && op.security.length > 0),
        });
      }
    }
    return list.filter((item) => {
      const matchesTag = selectedTag === 'ALL' || item.tag === selectedTag;
      const q = query.trim().toLowerCase();
      return (
        matchesTag &&
        (!q ||
          item.path.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.tag.toLowerCase().includes(q))
      );
    });
  }, [spec, selectedTag, query]);

  const runSampleGet = async (endpoint: string) => {
    setTryLoading(true);
    setTryPath(endpoint);
    try {
      const res = await fetch(endpoint);
      const json = await res.json();
      setTryResponse(JSON.stringify(json, null, 2));
    } catch (err) {
      setTryResponse(String(err));
    } finally {
      setTryLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900">ReCom API Reference & Schema Inspector</h1>
              <p className="text-xs text-slate-500">REST API v1, Normalized Relational Schema & Live Endpoint Tester</p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <a
              href="/api/v1/docs/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              OpenAPI JSON
            </a>
            {health && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-700">
                API {health.apiVersion} · {health.database}
              </span>
            )}
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Admin Console
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Database className="h-3.5 w-3.5" /> Relational Tables
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{schema?.tableCount ?? '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <BookOpen className="h-3.5 w-3.5" /> API Endpoints
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{spec ? Object.keys(spec.paths).length : '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5" /> Schema Indexes
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{schema?.indexCount ?? '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Lock className="h-3.5 w-3.5" /> Applied Migrations
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{schema?.migrations.length ?? '—'}</div>
          </div>
        </div>

        <div className="mb-6 flex items-center gap-2 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('endpoints')}
            className={`border-b-2 px-4 py-2.5 text-sm font-medium cursor-pointer ${
              activeTab === 'endpoints' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            API Reference
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('schema')}
            className={`border-b-2 px-4 py-2.5 text-sm font-medium cursor-pointer ${
              activeTab === 'schema' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            Database Schema ({schema?.tableCount ?? 0} Tables)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('try')}
            className={`border-b-2 px-4 py-2.5 text-sm font-medium cursor-pointer ${
              activeTab === 'try' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            Live GET Tester
          </button>
        </div>

        {activeTab === 'endpoints' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter endpoints..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm"
                />
              </div>
              <select
                value={selectedTag}
                onChange={(e) => setSelectedTag(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All Modules</option>
                {spec?.tags.map((t) => (
                  <option key={t.name} value={t.name}>{t.name}</option>
                ))}
              </select>
            </div>
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
              {endpoints.map((ep) => (
                <div key={`${ep.method}:${ep.path}`} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <span className={`inline-flex w-16 justify-center rounded border px-2 py-0.5 font-mono text-xs font-semibold ${METHOD_BADGE[ep.method] || 'bg-slate-100'}`}>
                      {ep.method}
                    </span>
                    <code className="font-mono text-xs font-medium text-slate-900">/api/v1{ep.path}</code>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span>{ep.summary}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium">{ep.tag}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'schema' && schema && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {schema.tables.map((t) => (
              <div key={t.name} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
                <code className="font-mono text-xs font-medium text-slate-800">{t.name}</code>
                <span className="font-mono text-xs text-slate-500">{t.rowCount} rows</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'try' && (
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap gap-2">
              {['/api/v1/health', '/api/v1/catalog/brands', '/api/v1/checkpoints', '/api/v1/auth/admin/bootstrap-status'].map((ep) => (
                <button key={ep} type="button" onClick={() => runSampleGet(ep)} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs cursor-pointer">
                  <ChevronRight className="h-3 w-3" /> {ep}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={tryPath} onChange={(e) => setTryPath(e.target.value)} className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
              <button type="button" onClick={() => runSampleGet(tryPath)} disabled={tryLoading} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">
                {tryLoading ? 'Executing...' : 'Send GET'}
              </button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-100">{tryResponse || 'Select an endpoint above.'}</pre>
          </div>
        )}
      </main>
    </div>
  );
}
