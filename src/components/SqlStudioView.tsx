import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  History,
  Play,
  Sparkles,
  Table as TableIcon,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../lib/api';
import type { DataRow, Project } from '../types/bi';

interface DbSchema {
  tables: Array<{
    name: string;
    type: 'table' | 'view';
    rowCount: number;
    columns: Array<{ name: string; type: string; pk: number }>;
  }>;
  sizeBytes: number;
}

interface SqlStudioViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const SqlStudioView: React.FC<SqlStudioViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [dbId, setDbId] = useState(project.databases[0]?.id ?? '');
  const [schema, setSchema] = useState<DbSchema | null>(null);
  const [sql, setSql] = useState(
    project.datasets[0]
      ? `SELECT * FROM "${project.datasets[0].tableName}" LIMIT 50;`
      : 'SELECT name FROM sqlite_master WHERE type="table";'
  );
  const [result, setResult] = useState<{
    columns: string[];
    rows: DataRow[];
    rowCount: number;
    rowsModified: number;
    durationMs: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [safeModeBlocked, setSafeModeBlocked] = useState(false);
  const [running, setRunning] = useState(false);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTip, setAiTip] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const activeDb = project.databases.find((d) => d.id === dbId) ?? project.databases[0];

  const loadSchema = async () => {
    if (!activeDb) return;
    try {
      const res = await apiFetch<{ schema: DbSchema }>(
        `/api/projects/${project.id}/databases/${activeDb.id}/schema`
      );
      setSchema(res.schema);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSchema();
  }, [project.id, activeDb?.id, project.datasets.length]);

  const executeQuery = async (allowDestructive = false) => {
    if (!activeDb || !sql.trim()) return;
    setRunning(true);
    setError('');
    setSafeModeBlocked(false);
    try {
      const res = await apiFetch<{
        result: typeof result;
        sqlHistory: Project['sqlHistory'];
      }>(`/api/projects/${project.id}/databases/${activeDb.id}/query`, {
        method: 'POST',
        body: JSON.stringify({ sql, allowDestructive }),
      });
      setResult(res.result);
      onProjectUpdated({ ...project, sqlHistory: res.sqlHistory });
      await loadSchema();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('SAFE_MODE_BLOCKED')) {
        setSafeModeBlocked(true);
      }
      setError(msg.replace('SAFE_MODE_BLOCKED: ', ''));
    } finally {
      setRunning(false);
    }
  };

  const handleAiSql = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDb || !aiPrompt.trim()) return;
    setAiLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        generated: { sql: string; explanation: string; optimizationTip: string };
      }>(`/api/projects/${project.id}/databases/${activeDb.id}/ai-sql`, {
        method: 'POST',
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      setSql(res.generated.sql);
      setAiTip(`${res.generated.explanation} Optimization: ${res.generated.optimizationTip}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!result || result.rows.length === 0) return;
    const headers = result.columns.join(',');
    const lines = result.rows.map((r) =>
      result.columns.map((c) => JSON.stringify(r[c] ?? '')).join(',')
    );
    const blob = new Blob([[headers, ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query_results_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportXlsx = () => {
    if (!result || result.rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(result.rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'QueryResult');
    XLSX.writeFile(wb, `query_results_${Date.now()}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            SQL Studio &amp; Query Editor
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Execute SQLite queries directly against project tables with safe-mode protections, history, and AI SQL generation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={activeDb?.id ?? ''}
            onChange={(e) => setDbId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            {project.databases.map((d) => (
              <option key={d.id} value={d.id}>
                DB: {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* AI SQL Assistant */}
      <form
        onSubmit={handleAiSql}
        className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
            <Sparkles className="h-4 w-4" />
            AI SQL Assistant
          </div>
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='e.g., "Join sales_transactions with customers and rank top 10 customers by revenue"'
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={aiLoading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {aiLoading ? 'Generating...' : 'Write SQL'}
          </button>
        </div>
        {aiTip && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{aiTip}</p>
        )}
      </form>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Object Explorer */}
        <div className="space-y-4 lg:col-span-3">
          <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-slate-800">
              Object Explorer ({schema?.tables.length ?? 0})
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto p-3">
              {(schema?.tables ?? []).map((tbl) => (
                <div key={tbl.name}>
                  <button
                    onClick={() => setSql(`SELECT * FROM "${tbl.name}" LIMIT 100;`)}
                    className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-800 hover:text-blue-600 dark:text-slate-200"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <TableIcon className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                      {tbl.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {tbl.rowCount}
                    </span>
                  </button>
                  <div className="mt-1 space-y-0.5 pl-5">
                    {tbl.columns.map((c) => (
                      <button
                        key={c.name}
                        onClick={() => setSql((prev) => `${prev} "${c.name}"`)}
                        className="flex w-full items-center justify-between text-left font-mono text-[10px] text-slate-500 hover:text-blue-600"
                      >
                        <span className="truncate">{c.name}</span>
                        <span>{c.type}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-1.5 border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-slate-800">
              <History className="h-3.5 w-3.5 text-slate-400" />
              Query History
            </div>
            <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {project.sqlHistory.slice(0, 12).map((h) => (
                <button
                  key={h.id}
                  onClick={() => setSql(h.sql)}
                  className="block w-full px-4 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div className="truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {h.sql}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {h.rowCount} rows · {h.durationMs} ms
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Editor & Results */}
        <div className="space-y-4 lg:col-span-9">
          <div className="card-elevated rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3.5 py-2 text-[11px] font-mono text-slate-300">
                <span>SQL · {activeDb?.name ?? 'sqlite'}</span>
                <span className="text-slate-400">SQLite RDBMS</span>
              </div>
              <textarea
                value={sql}
                onChange={(e) => setSql(e.target.value)}
                rows={7}
                spellCheck={false}
                className="w-full bg-slate-950 p-3.5 font-mono text-xs text-slate-100 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Safe mode active · Parameterized SQLite WASM engine
              </span>
              <div className="flex items-center gap-2">
                {result && result.rows.length > 0 && (
                  <>
                    <button
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </button>
                    <button
                      onClick={handleExportXlsx}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Excel
                    </button>
                  </>
                )}
                <button
                  onClick={() => void executeQuery(false)}
                  disabled={running}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {running ? 'Running...' : 'Execute SQL'}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              {safeModeBlocked && (
                <button
                  onClick={() => void executeQuery(true)}
                  className="rounded bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700"
                >
                  Confirm &amp; Execute Anyway
                </button>
              )}
            </div>
          )}

          {result && (
            <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <span>
                  {result.rowCount.toLocaleString()} row(s) returned
                  {result.rowsModified > 0 ? ` · ${result.rowsModified} modified` : ''}
                </span>
                <span className="font-mono">{result.durationMs} ms</span>
              </div>
              {result.columns.length > 0 && (
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950">
                      <tr className="border-b border-slate-200 dark:border-slate-800">
                        {result.columns.map((c) => (
                          <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {result.rows.slice(0, 250).map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          {result.columns.map((c) => (
                            <td
                              key={c}
                              className="px-3 py-1.5 font-mono text-[11px] tabular-nums whitespace-nowrap"
                            >
                              {row[c] === null || row[c] === undefined ? 'NULL' : String(row[c])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
