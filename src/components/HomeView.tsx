import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Database,
  FileSpreadsheet,
  FolderPlus,
  GitFork,
  Layers,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatBytesHuman } from '../lib/bigFileStream';
import type { NavSection, Project, UserAccount } from '../types/bi';

interface HomeViewProps {
  project: Project;
  projects: Project[];
  user: UserAccount;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string, description: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  project,
  projects,
  user,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onNavigate,
}) => {
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');

  const totalRows = project.datasets.reduce(
    (sum, d) => sum + (d.totalRowsOnDisk ?? d.rowCount),
    0
  );
  const totalBytes = project.datasets.reduce((sum, d) => sum + (d.fileSizeBytes ?? 0), 0);
  const avgCompleteness =
    project.datasets.length > 0
      ? (
          project.datasets.reduce((s, d) => s + d.profile.completenessPercent, 0) /
          project.datasets.length
        ).toFixed(1)
      : '100.0';

  // Compute small data-driven bar heights for the dataset volume indicator from actual loaded tables
  const maxDsRows = Math.max(
    ...project.datasets.map((d) => d.totalRowsOnDisk ?? d.rowCount),
    1
  );
  const volumeBars = project.datasets
    .slice(0, 8)
    .map((d) => Math.max(18, Math.round(((d.totalRowsOnDisk ?? d.rowCount) / maxDsRows) * 100)));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setErr('');
    try {
      await onCreateProject(newName.trim(), newDesc.trim());
      setNewName('');
      setNewDesc('');
      setShowNew(false);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Executive Visual Hero Banner */}
      <div className="card-elevated relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
        <img
          src="/src/assets/images/meridian_bi_hero_1797502077539.jpg"
          alt="DataVance geometric analytics banner"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-right opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/35" />

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-medium text-blue-300/90">
              DataVance ·{' '}
              {project.datasets.some((d) => d.isSample)
                ? 'Demonstration Retail & Distribution Model'
                : 'Enterprise Workspace'}
              {totalBytes > 0 ? ` · ${formatBytesHuman(totalBytes)} Indexed` : ''}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl text-balance">
              {project.name}
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">{project.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-4 w-4" />
              New Project
            </button>
            <button
              onClick={() => onNavigate('data-sources')}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-md shadow-blue-950/40 transition-all hover:from-blue-500 hover:to-indigo-500 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4" />
              Import Data
            </button>
          </div>
        </div>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create BI Workspace Project
          </h2>
          {err && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{err}</p>}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Project Name
              </label>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Q4 Supply Chain & Margin Analysis"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Description
              </label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional analytical scope and data sources"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {/* 4-Column Architectural KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-elevated relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-blue-600 to-sky-400" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Datasets Loaded
              </div>
              <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-slate-50">
                {project.datasets.length}
              </div>
            </div>
            {volumeBars.length > 0 && (
              <div className="flex h-9 items-end gap-1 pt-1" aria-hidden="true">
                {volumeBars.map((h, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${h}%` }}
                    className="w-1.5 rounded-t bg-blue-500/80 dark:bg-blue-400/80"
                  />
                ))}
              </div>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {totalRows.toLocaleString()} total records indexed
          </div>
        </div>

        <div className="card-elevated relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-400" />
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Data Completeness
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-slate-50">
            {avgCompleteness}%
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${Math.min(100, Number(avgCompleteness))}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {project.relationships.filter((r) => r.active).length} active model relationships
          </div>
        </div>

        <div className="card-elevated relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-indigo-500 to-violet-500" />
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Semantic Measures
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-slate-50">
            {project.measures.length}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {project.calculatedColumns.length} calculated columns · {project.hierarchies.length} hierarchies
          </div>
        </div>

        <div className="card-elevated relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-amber-500 to-orange-500" />
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Dashboards &amp; Databases
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-slate-50">
            {project.dashboards.length} · {project.databases.length}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {project.sqlHistory.length} SQL queries executed
          </div>
        </div>
      </div>

      {/* Analytical Workflows */}
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Analytical Workflows
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            {
              title: 'Ingest & Stream Data (200GB+)',
              desc: 'Upload Excel, CSV, JSONL, XML, PDF, SQLite, or stream >200GB files with automatic schema profiling.',
              icon: FileSpreadsheet,
              accent: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
              nav: 'data-sources' as NavSection,
            },
            {
              title: 'Prepare & Transform (ETL)',
              desc: 'Clean duplicates, impute nulls, merge tables, or describe transformations in plain English.',
              icon: Layers,
              accent: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
              nav: 'data-prep' as NavSection,
            },
            {
              title: 'Model Relationships',
              desc: 'Design star schemas, validate cycles, generate Date dimensions, and manage cardinality.',
              icon: GitFork,
              accent: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
              nav: 'data-model' as NavSection,
            },
            {
              title: 'Ask the AI Data Analyst',
              desc: 'Query your live data in natural language with verified SQL/DAX execution and chart generation.',
              icon: Bot,
              accent: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
              nav: 'ai-analyst' as NavSection,
            },
            {
              title: 'Design Interactive Dashboards',
              desc: 'Build drag-and-drop multi-visual dashboards with slicers, cross-filtering, and AI layouts.',
              icon: BarChart3,
              accent: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
              nav: 'dashboards' as NavSection,
            },
            {
              title: 'SQL Studio & RDBMS',
              desc: 'Manage SQLite tables, indexes, views, triggers, ER diagrams, and execute SQL queries.',
              icon: Terminal,
              accent: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
              nav: 'sql-studio' as NavSection,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                onClick={() => onNavigate(item.nav)}
                className="card-elevated group flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:border-blue-500/80 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${item.accent}`}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-blue-600" />
                  </div>
                  <h3 className="mt-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Datasets & Workspace Projects Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="card-elevated rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Active Project Datasets
            </h2>
            <button
              onClick={() => onNavigate('data-sources')}
              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Manage Sources
            </button>
          </div>
          {project.datasets.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No datasets loaded in this project yet.
              </p>
              <button
                onClick={() => onNavigate('data-sources')}
                className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Upload First Dataset
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium">Dataset</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium text-right">Rows</th>
                    <th className="px-4 py-3 font-medium text-right">Columns</th>
                    <th className="px-4 py-3 font-medium text-right">Completeness</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {project.datasets.map((ds) => (
                    <tr
                      key={ds.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {ds.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {ds.tableName} · {ds.sourceType.toUpperCase()}
                          {ds.fileSizeBytes ? ` · ${formatBytesHuman(ds.fileSizeBytes)}` : ''}
                          {ds.isSample ? ' · Sample' : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-300">
                        {ds.role}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {(ds.totalRowsOnDisk ?? ds.rowCount).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {ds.columns.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {ds.profile.completenessPercent}%
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => onNavigate('data-prep')}
                          className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Transform
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* All Projects List */}
        <div className="card-elevated rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              All Projects ({projects.length})
            </h2>
            <Sparkles className="h-4 w-4 text-blue-500" />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {projects.map((p) => {
              const active = p.id === project.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-5 py-3.5 ${
                    active ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                  }`}
                >
                  <button
                    onClick={() => onSelectProject(p.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {p.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {p.datasets.length} tables · {p.dashboards.length} dashboards
                    </div>
                  </button>
                  <div className="ml-3 flex items-center gap-2 shrink-0">
                    {active ? (
                      <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        Active
                      </span>
                    ) : (
                      <button
                        onClick={() => onSelectProject(p.id)}
                        className="text-xs font-medium text-slate-600 hover:text-blue-600 dark:text-slate-400"
                      >
                        Open
                      </button>
                    )}
                    {user.role === 'Admin' && projects.length > 1 && (
                      <button
                        onClick={() => onDeleteProject(p.id)}
                        title="Delete project"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="border-t border-slate-200 px-5 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Database className="h-3.5 w-3.5" />
              <span>SQLite RDBMS synced automatically per project</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
