import React, { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Eye,
  KeyRound,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Project } from '../types/bi';

interface FullDbSchema {
  tables: Array<{
    name: string;
    type: 'table' | 'view';
    sql: string;
    rowCount: number;
    columns: Array<{
      cid: number;
      name: string;
      type: string;
      notnull: boolean;
      dflt_value: string | null;
      pk: number;
    }>;
    foreignKeys: Array<{
      id: number;
      table: string;
      from: string;
      to: string;
    }>;
    indexes: Array<{ name: string; unique: boolean; sql: string }>;
  }>;
  views: Array<{ name: string; sql: string }>;
  triggers: Array<{ name: string; tbl_name: string; sql: string }>;
  sizeBytes: number;
}

interface DatabaseMgmtViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DatabaseMgmtView: React.FC<DatabaseMgmtViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [dbId, setDbId] = useState(project.databases[0]?.id ?? '');
  const [schema, setSchema] = useState<FullDbSchema | null>(null);
  const [newDbName, setNewDbName] = useState('');
  const [tab, setTab] = useState<'tables' | 'create-table' | 'er-diagram' | 'views-indexes'>('tables');

  // Create Table Builder State
  const [tblName, setTblName] = useState('');
  const [cols, setCols] = useState<
    Array<{ name: string; type: string; pk: boolean; notNull: boolean }>
  >([
    { name: 'id', type: 'INTEGER', pk: true, notNull: true },
    { name: 'name', type: 'TEXT', pk: false, notNull: true },
  ]);

  // Create Index / View State
  const [idxTable, setIdxTable] = useState('');
  const [idxCol, setIdxCol] = useState('');
  const [viewName, setViewName] = useState('');
  const [viewSelectSql, setViewSelectSql] = useState('');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const activeDb = project.databases.find((d) => d.id === dbId) ?? project.databases[0];

  const loadSchema = async () => {
    if (!activeDb) return;
    try {
      const res = await apiFetch<{ schema: FullDbSchema }>(
        `/api/projects/${project.id}/databases/${activeDb.id}/schema`
      );
      setSchema(res.schema);
      if (!idxTable && res.schema.tables[0]) {
        setIdxTable(res.schema.tables[0].name);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSchema();
  }, [project.id, activeDb?.id]);

  const handleCreateDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDbName.trim()) return;
    setErr('');
    try {
      const res = await apiFetch<{ project: Project; database: { id: string } }>(
        `/api/projects/${project.id}/databases`,
        {
          method: 'POST',
          body: JSON.stringify({ name: newDbName.trim() }),
        }
      );
      onProjectUpdated(res.project);
      setDbId(res.database.id);
      setNewDbName('');
      setMsg('Created new SQLite database.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDb || !tblName.trim() || cols.length === 0) return;
    setErr('');
    setMsg('');
    const colSql = cols
      .map(
        (c) =>
          `"${c.name}" ${c.type}${c.pk ? ' PRIMARY KEY' : ''}${
            c.notNull && !c.pk ? ' NOT NULL' : ''
          }`
      )
      .join(', ');
    const ddl = `CREATE TABLE "${tblName.trim()}" (${colSql});`;
    try {
      await apiFetch(`/api/projects/${project.id}/databases/${activeDb.id}/query`, {
        method: 'POST',
        body: JSON.stringify({ sql: ddl }),
      });
      setTblName('');
      setMsg(`Table "${tblName.trim()}" created.`);
      setTab('tables');
      await loadSchema();
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleDropTable = async (tableName: string) => {
    if (!activeDb) return;
    setErr('');
    try {
      await apiFetch(`/api/projects/${project.id}/databases/${activeDb.id}/query`, {
        method: 'POST',
        body: JSON.stringify({
          sql: `DROP TABLE "${tableName}";`,
          allowDestructive: true,
        }),
      });
      setMsg(`Dropped table "${tableName}".`);
      await loadSchema();
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCreateIndex = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDb || !idxTable || !idxCol) return;
    try {
      const idxName = `idx_${idxTable}_${idxCol}`;
      await apiFetch(`/api/projects/${project.id}/databases/${activeDb.id}/query`, {
        method: 'POST',
        body: JSON.stringify({
          sql: `CREATE INDEX IF NOT EXISTS "${idxName}" ON "${idxTable}" ("${idxCol}");`,
        }),
      });
      setMsg(`Index "${idxName}" created.`);
      await loadSchema();
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCreateView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDb || !viewName || !viewSelectSql) return;
    try {
      await apiFetch(`/api/projects/${project.id}/databases/${activeDb.id}/query`, {
        method: 'POST',
        body: JSON.stringify({
          sql: `CREATE VIEW IF NOT EXISTS "${viewName}" AS ${viewSelectSql};`,
        }),
      });
      setViewName('');
      setViewSelectSql('');
      setMsg(`View "${viewName}" created.`);
      await loadSchema();
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Relational Database Management (RDBMS)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Create databases, manage tables, primary/foreign keys, indexes, views, ER diagrams, and binary backups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeDb?.id ?? ''}
            onChange={(e) => setDbId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            {project.databases.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.engine.toUpperCase()})
              </option>
            ))}
          </select>

          {activeDb && (
            <a
              href={`/api/projects/${project.id}/databases/${activeDb.id}/export`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              Backup .sqlite
            </a>
          )}
        </div>
      </div>

      {/* Create New Database + Summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Tables &amp; Views</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
            {schema?.tables.length ?? 0}
          </div>
        </div>
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Database Size</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
            {schema ? `${(schema.sizeBytes / 1024).toFixed(1)} KB` : '0 KB'}
          </div>
        </div>
        <form
          onSubmit={handleCreateDatabase}
          className="card-elevated flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:col-span-2"
        >
          <Database className="h-4 w-4 text-blue-600 shrink-0" />
          <input
            value={newDbName}
            onChange={(e) => setNewDbName(e.target.value)}
            placeholder="New SQLite database name..."
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            Create DB
          </button>
        </form>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-800">
        {[
          { id: 'tables', label: 'Table Explorer' },
          { id: 'create-table', label: 'Create Table' },
          { id: 'er-diagram', label: 'ER Diagram' },
          { id: 'views-indexes', label: 'Views & Indexes' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {err}
        </div>
      )}

      {tab === 'tables' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(schema?.tables ?? []).map((tbl) => (
            <div
              key={tbl.name}
              className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {tbl.name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tbl.type.toUpperCase()} · {tbl.rowCount.toLocaleString()} rows ·{' '}
                    {tbl.indexes.length} index(es)
                  </div>
                </div>
                {tbl.type === 'table' && (
                  <button
                    onClick={() => handleDropTable(tbl.name)}
                    title="Drop table"
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 px-4 py-2 dark:divide-slate-800">
                {tbl.columns.map((c) => (
                  <div
                    key={c.name}
                    className="flex items-center justify-between py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200">
                      {c.pk > 0 && <KeyRound className="h-3 w-3 text-amber-500" />}
                      {c.name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {c.type} {c.notnull ? 'NOT NULL' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'create-table' && (
        <form
          onSubmit={handleCreateTable}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="max-w-sm">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Table Name
            </label>
            <input
              value={tblName}
              onChange={(e) => setTblName(e.target.value)}
              placeholder="e.g., warehouse_inventory"
              required
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Columns</span>
              <button
                type="button"
                onClick={() =>
                  setCols([...cols, { name: `col_${cols.length + 1}`, type: 'TEXT', pk: false, notNull: false }])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Column
              </button>
            </div>
            {cols.map((c, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <input
                  value={c.name}
                  onChange={(e) =>
                    setCols(cols.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                  }
                  placeholder="Column name"
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={c.type}
                  onChange={(e) =>
                    setCols(cols.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)))
                  }
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="INTEGER">INTEGER</option>
                  <option value="REAL">REAL</option>
                  <option value="TEXT">TEXT</option>
                  <option value="BLOB">BLOB</option>
                </select>
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={c.pk}
                    onChange={(e) =>
                      setCols(cols.map((x, i) => (i === idx ? { ...x, pk: e.target.checked } : x)))
                    }
                  />
                  Primary Key
                </label>
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={c.notNull}
                    onChange={(e) =>
                      setCols(cols.map((x, i) => (i === idx ? { ...x, notNull: e.target.checked } : x)))
                    }
                  />
                  NOT NULL
                </label>
              </div>
            ))}
          </div>

          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            Create Table
          </button>
        </form>
      )}

      {tab === 'er-diagram' && (
        <div className="bg-canvas-grid card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Entity-Relationship Schema Overview
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(schema?.tables ?? []).map((t) => (
              <div
                key={t.name}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="border-b border-slate-200 pb-1.5 font-mono text-xs font-semibold text-blue-600 dark:border-slate-800 dark:text-blue-400">
                  {t.name} ({t.rowCount})
                </div>
                <div className="mt-2 space-y-1">
                  {t.columns.map((c) => (
                    <div key={c.name} className="flex justify-between font-mono text-[11px]">
                      <span>
                        {c.pk > 0 ? 'PK ' : ''}
                        {c.name}
                      </span>
                      <span className="text-slate-400">{c.type}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'views-indexes' && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <form
            onSubmit={handleCreateIndex}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="text-xs font-semibold">Create B-Tree Index</h3>
            <select
              value={idxTable}
              onChange={(e) => setIdxTable(e.target.value)}
              className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {(schema?.tables ?? []).map((t) => (
                <option key={t.name} value={t.name}>{t.name}</option>
              ))}
            </select>
            <select
              value={idxCol}
              onChange={(e) => setIdxCol(e.target.value)}
              className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Select column</option>
              {schema?.tables
                .find((t) => t.name === idxTable)
                ?.columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
            </select>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Create Index
            </button>
          </form>

          <form
            onSubmit={handleCreateView}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Eye className="h-3.5 w-3.5 text-blue-600" />
              Create SQL View
            </div>
            <input
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="View name (e.g. v_regional_sales)"
              className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              value={viewSelectSql}
              onChange={(e) => setViewSelectSql(e.target.value)}
              rows={3}
              placeholder="SELECT region, SUM(revenue) AS total_rev FROM sales_transactions GROUP BY region"
              className="w-full rounded border border-slate-200 bg-slate-50 p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Create View
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
