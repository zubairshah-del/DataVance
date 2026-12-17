import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  GitFork,
  KeyRound,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Project, Relationship } from '../types/bi';

interface ModelValidationReport {
  hasCircularDependencies: boolean;
  cycles: string[][];
  ambiguousPaths: string[];
  orphanTables: string[];
  tableRoles: Array<{ tableName: string; recommendedRole: 'fact' | 'dimension'; reason: string }>;
  suggestedRelationships: Relationship[];
  recommendDateDimension: boolean;
  dateRange?: { min: string; max: string };
}

interface DataModelViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DataModelView: React.FC<DataModelViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [report, setReport] = useState<ModelValidationReport | null>(null);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [dragging, setDragging] = useState<{ table: string; dx: number; dy: number } | null>(null);

  // New Relationship Form
  const [fromTable, setFromTable] = useState(project.datasets[0]?.tableName ?? '');
  const [fromCol, setFromCol] = useState('');
  const [toTable, setToTable] = useState(project.datasets[1]?.tableName ?? '');
  const [toCol, setToCol] = useState('');
  const [cardinality, setCardinality] = useState<Relationship['cardinality']>('N:1');
  const [crossFilter, setCrossFilter] = useState<'single' | 'both'>('single');
  const [err, setErr] = useState('');

  const refreshValidation = async () => {
    try {
      const res = await apiFetch<{ report: ModelValidationReport }>(
        `/api/projects/${project.id}/model/validate`
      );
      setReport(res.report);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshValidation();
    const initial: Record<string, { x: number; y: number }> = {};
    project.datasets.forEach((ds, idx) => {
      if (!positions[ds.tableName]) {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        initial[ds.tableName] = { x: 40 + col * 290, y: 36 + row * 240 };
      }
    });
    if (Object.keys(initial).length > 0) {
      setPositions((prev) => ({ ...initial, ...prev }));
    }
  }, [project.id, project.datasets.length, project.relationships.length]);

  const fromDs = project.datasets.find((d) => d.tableName === fromTable);
  const toDs = project.datasets.find((d) => d.tableName === toTable);

  const handleAddRel = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!fromTable || !toTable || !fromCol || !toCol) {
      setErr('Select both tables and columns.');
      return;
    }
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/model/relationships`,
        {
          method: 'POST',
          body: JSON.stringify({
            fromTable,
            fromColumn: fromCol,
            toTable,
            toColumn: toCol,
            cardinality,
            crossFilterDirection: crossFilter,
            active: true,
          }),
        }
      );
      onProjectUpdated(res.project);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleAcceptSuggestion = async (rel: Relationship) => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/model/relationships`,
      {
        method: 'POST',
        body: JSON.stringify({ ...rel, isAiRecommended: true }),
      }
    );
    onProjectUpdated(res.project);
  };

  const handleDeleteRel = async (relId: string) => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/model/relationships/${relId}`,
      { method: 'DELETE' }
    );
    onProjectUpdated(res.project);
  };

  const handleToggleRel = async (rel: Relationship) => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/model/relationships/${rel.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ active: !rel.active }),
      }
    );
    onProjectUpdated(res.project);
  };

  const handleSetRole = async (datasetId: string, role: 'fact' | 'dimension') => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/datasets/${datasetId}/role`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }
    );
    onProjectUpdated(res.project);
  };

  const handleGenerateDateDim = async () => {
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/model/generate-date-dim`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onProjectUpdated(res.project);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Data Model &amp; Star Schema Designer
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Drag tables to arrange your model, define cardinalities and filter directions, and apply AI schema recommendations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {report?.recommendDateDimension && (
            <button
              onClick={handleGenerateDateDim}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Generate Date Dimension
            </button>
          )}
        </div>
      </div>

      {/* Validation Status Strip */}
      {report && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {report.hasCircularDependencies || report.ambiguousPaths.length > 0 ? (
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
              <span className="text-slate-900 dark:text-slate-100">Model Integrity</span>
            </div>
            <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              {report.hasCircularDependencies
                ? `Circular filter path detected: ${report.cycles[0]?.join(' -> ')}`
                : report.ambiguousPaths.length > 0
                ? report.ambiguousPaths[0]
                : 'No circular dependencies or ambiguous filter paths.'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Active Relationships
            </div>
            <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              {project.relationships.filter((r) => r.active).length} active ·{' '}
              {project.relationships.filter((r) => !r.active).length} inactive ·{' '}
              {report.orphanTables.length} unconnected table(s)
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              AI Schema Suggestions
            </div>
            <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              {report.suggestedRelationships.length > 0
                ? `${report.suggestedRelationships.length} matching key relationship(s) detected`
                : 'All detected key relationships are mapped.'}
            </div>
          </div>
        </div>
      )}

      {/* AI Recommended Relationships */}
      {report && report.suggestedRelationships.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20">
          <div className="text-xs font-semibold text-blue-900 dark:text-blue-200">
            AI Relationship Recommendations
          </div>
          <div className="mt-2 space-y-2">
            {report.suggestedRelationships.map((sug) => (
              <div
                key={sug.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs dark:bg-slate-900"
              >
                <div>
                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {sug.fromTable}.{sug.fromColumn} → {sug.toTable}.{sug.toColumn}
                  </span>
                  <span className="ml-2 text-slate-500">
                    ({sug.cardinality}) · {sug.reason}
                  </span>
                </div>
                <button
                  onClick={() => handleAcceptSuggestion(sug)}
                  className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Check className="h-3 w-3" />
                  Accept
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Visual Canvas */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div
          className="bg-canvas-grid card-elevated relative h-[520px] overflow-auto rounded-2xl border border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-950 lg:col-span-8"
          onMouseMove={(e) => {
            if (!dragging) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = Math.max(12, e.clientX - rect.left - dragging.dx + e.currentTarget.scrollLeft);
            const ny = Math.max(12, e.clientY - rect.top - dragging.dy + e.currentTarget.scrollTop);
            setPositions((prev) => ({
              ...prev,
              [dragging.table]: { x: nx, y: ny },
            }));
          }}
          onMouseUp={() => setDragging(null)}
          onMouseLeave={() => setDragging(null)}
        >
          {/* SVG Relationship Lines */}
          <svg className="pointer-events-none absolute inset-0 h-[900px] w-[1200px]">
            {project.relationships.map((rel) => {
              const p1 = positions[rel.fromTable] ?? { x: 40, y: 40 };
              const p2 = positions[rel.toTable] ?? { x: 340, y: 40 };
              const x1 = p1.x + 115;
              const y1 = p1.y + 40;
              const x2 = p2.x + 115;
              const y2 = p2.y + 40;
              const mx = (x1 + x2) / 2;
              return (
                <g key={rel.id}>
                  <path
                    d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={rel.active ? '#2563EB' : '#94A3B8'}
                    strokeWidth={rel.active ? 2 : 1.5}
                    strokeDasharray={rel.active ? undefined : '5 4'}
                  />
                  <rect
                    x={mx - 22}
                    y={(y1 + y2) / 2 - 10}
                    width={44}
                    height={20}
                    rx={4}
                    fill="#1E293B"
                  />
                  <text
                    x={mx}
                    y={(y1 + y2) / 2 + 4}
                    textAnchor="middle"
                    fill="#F8FAFC"
                    fontSize={10}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rel.cardinality}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Draggable Table Cards */}
          {project.datasets.map((ds) => {
            const pos = positions[ds.tableName] ?? { x: 40, y: 40 };
            return (
              <div
                key={ds.id}
                style={{ left: pos.x, top: pos.y }}
                className="card-elevated absolute w-[236px] select-none rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
              >
                <div
                  onMouseDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDragging({
                      table: ds.tableName,
                      dx: e.clientX - rect.left,
                      dy: e.clientY - rect.top,
                    });
                  }}
                  className={`flex cursor-grab items-center justify-between rounded-t-xl border-b px-3 py-2.5 active:cursor-grabbing ${
                    ds.role === 'fact'
                      ? 'border-blue-800/30 bg-gradient-to-r from-blue-600 to-indigo-600 text-white'
                      : ds.role === 'dimension'
                      ? 'border-emerald-700/30 bg-gradient-to-r from-emerald-600 to-teal-600 text-white'
                      : 'border-slate-200 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">
                      {ds.tableName}
                    </div>
                    <div className={`text-[10px] uppercase tracking-wider ${ds.role === 'unassigned' ? 'text-slate-500' : 'text-white/80'}`}>
                      {ds.role} · {(ds.totalRowsOnDisk ?? ds.rowCount).toLocaleString()} rows
                    </div>
                  </div>
                  <select
                    value={ds.role}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      handleSetRole(ds.id, e.target.value as 'fact' | 'dimension')
                    }
                    className="rounded border border-slate-300/70 bg-white px-1 py-0.5 text-[10px] text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="fact">Fact</option>
                    <option value="dimension">Dim</option>
                    <option value="unassigned">Auto</option>
                  </select>
                </div>
                <div className="max-h-36 overflow-y-auto px-3 py-1.5">
                  {ds.columns.map((c) => {
                    const isPk = ds.primaryKey?.includes(c.name);
                    return (
                      <div
                        key={c.name}
                        className="flex items-center justify-between py-0.5 text-[11px]"
                      >
                        <span className="flex items-center gap-1 truncate text-slate-700 dark:text-slate-300">
                          {isPk && <KeyRound className="h-3 w-3 shrink-0 text-amber-500" />}
                          {c.name}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{c.type}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Relationship Manager Panel */}
        <div className="space-y-4 lg:col-span-4">
          <form
            onSubmit={handleAddRel}
            className="card-elevated rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <GitFork className="h-4 w-4 text-blue-600" />
              Create Relationship
            </div>
            {err && <div className="text-xs text-red-600">{err}</div>}
            <div className="grid grid-cols-2 gap-2">
              <select
                value={fromTable}
                onChange={(e) => {
                  setFromTable(e.target.value);
                  setFromCol('');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {project.datasets.map((d) => (
                  <option key={d.id} value={d.tableName}>{d.tableName}</option>
                ))}
              </select>
              <select
                value={fromCol}
                onChange={(e) => setFromCol(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">From column</option>
                {fromDs?.columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
              <select
                value={toTable}
                onChange={(e) => {
                  setToTable(e.target.value);
                  setToCol('');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {project.datasets.map((d) => (
                  <option key={d.id} value={d.tableName}>{d.tableName}</option>
                ))}
              </select>
              <select
                value={toCol}
                onChange={(e) => setToCol(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">To column</option>
                {toDs?.columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
              <select
                value={cardinality}
                onChange={(e) => setCardinality(e.target.value as Relationship['cardinality'])}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="N:1">Many-to-One (N:1)</option>
                <option value="1:N">One-to-Many (1:N)</option>
                <option value="1:1">One-to-One (1:1)</option>
                <option value="N:M">Many-to-Many (N:M)</option>
              </select>
              <select
                value={crossFilter}
                onChange={(e) => setCrossFilter(e.target.value as 'single' | 'both')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="single">Single Filter</option>
                <option value="both">Bi-directional</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Relationship
            </button>
          </form>

          {/* Existing Relationships */}
          <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              Configured Relationships ({project.relationships.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {project.relationships.map((rel) => (
                <div key={rel.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {rel.fromTable}[{rel.fromColumn}] → {rel.toTable}[{rel.toColumn}]
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {rel.cardinality} · {rel.crossFilterDirection} ·{' '}
                      <button
                        onClick={() => handleToggleRel(rel)}
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {rel.active ? 'Active' : 'Inactive'}
                      </button>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteRel(rel.id)}
                    className="ml-2 rounded p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
