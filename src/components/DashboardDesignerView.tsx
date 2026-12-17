import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Filter,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { computeWidgetData } from '../lib/chartData';
import type {
  AggregationType,
  ChartType,
  DashboardPage,
  DashboardWidget,
  Project,
} from '../types/bi';
import { ChartRenderer } from './ChartRenderer';

const TEMPLATES = [
  'Executive Dashboard',
  'Sales Performance Dashboard',
  'Financial Dashboard',
  'HR Analytics Dashboard',
  'Supply Chain Dashboard',
  'Inventory Dashboard',
  'Distributor Performance Dashboard',
  'Retail Analytics Dashboard',
  'Operational Excellence Dashboard',
  'Customer Analytics Dashboard',
];

const CHART_TYPES: Array<{ id: ChartType; label: string }> = [
  { id: 'kpi', label: 'KPI Card' },
  { id: 'column', label: 'Column Chart' },
  { id: 'bar', label: 'Bar Chart' },
  { id: 'stacked_bar', label: 'Stacked Bar' },
  { id: 'stacked_100', label: '100% Stacked' },
  { id: 'line', label: 'Line Chart' },
  { id: 'area', label: 'Area Chart' },
  { id: 'combo', label: 'Combo (Bar + Line)' },
  { id: 'pie', label: 'Pie Chart' },
  { id: 'donut', label: 'Donut Chart' },
  { id: 'scatter', label: 'Scatter Plot' },
  { id: 'bubble', label: 'Bubble Chart' },
  { id: 'waterfall', label: 'Waterfall Chart' },
  { id: 'funnel', label: 'Funnel Chart' },
  { id: 'treemap', label: 'Treemap' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'radar', label: 'Radar Chart' },
  { id: 'gauge', label: 'Gauge / Target' },
  { id: 'bullet', label: 'Bullet Chart' },
  { id: 'pareto', label: 'Pareto 80/20' },
  { id: 'decomposition', label: 'Decomposition Tree' },
  { id: 'geo_map', label: 'Geographic Map' },
  { id: 'table', label: 'Summary Table' },
];

interface DashboardDesignerViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DashboardDesignerView: React.FC<DashboardDesignerViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [activeDashId, setActiveDashId] = useState(
    project.dashboards[0]?.id ?? ''
  );
  const dashboard: DashboardPage | undefined =
    project.dashboards.find((d) => d.id === activeDashId) ?? project.dashboards[0];

  const [crossFilter, setCrossFilter] = useState<{
    datasetId: string;
    field: string;
    value: string;
  } | null>(null);

  const [showAddVisual, setShowAddVisual] = useState(false);
  const [newTitle, setNewTitle] = useState('Revenue by Category');
  const [newChartType, setNewChartType] = useState<ChartType>('column');
  const [newDsId, setNewDsId] = useState(project.datasets[0]?.id ?? '');
  const [newXField, setNewXField] = useState('');
  const [newYField, setNewYField] = useState('');
  const [newAgg, setNewAgg] = useState<AggregationType>('sum');
  const [newColSpan, setNewColSpan] = useState(6);

  const [aiPrompt, setAiPrompt] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(TEMPLATES[0]);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [error, setError] = useState('');

  const activeNewDs =
    project.datasets.find((d) => d.id === newDsId) ?? project.datasets[0];

  const saveDashboard = async (updated: DashboardPage) => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/dashboards/${updated.id}`,
      {
        method: 'PUT',
        body: JSON.stringify(updated),
      }
    );
    onProjectUpdated(res.project);
  };

  const handleAiBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiGenerating(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project; dashboard: DashboardPage }>(
        `/api/projects/${project.id}/dashboards/ai-generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: aiPrompt || `Create a ${selectedTemplate} from all project tables`,
            template: selectedTemplate,
          }),
        }
      );
      onProjectUpdated(res.project);
      setActiveDashId(res.dashboard.id);
      setAiPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiGenerating(false);
    }
  };

  const handleAddWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dashboard || !activeNewDs) return;
    const xCol =
      newXField ||
      activeNewDs.columns.find((c) => c.type === 'string' || c.type === 'date')?.name ||
      activeNewDs.columns[0]?.name ||
      '';
    const yCol =
      newYField ||
      activeNewDs.columns.find((c) => c.type === 'number' || c.type === 'integer')?.name ||
      activeNewDs.columns[0]?.name ||
      '';

    const w: DashboardWidget = {
      id: `w_${Date.now()}`,
      title: newTitle || `${yCol} by ${xCol}`,
      chartType: newChartType,
      datasetId: activeNewDs.id,
      xField: xCol,
      yFields: [yCol],
      aggregation: newAgg,
      sortBy: newChartType === 'line' || newChartType === 'area' ? 'label_asc' : 'value_desc',
      colSpan: newColSpan,
      showLegend: true,
      showLabels: true,
    };
    await saveDashboard({ ...dashboard, widgets: [...dashboard.widgets, w] });
    setShowAddVisual(false);
  };

  const handleMoveWidget = async (idx: number, dir: -1 | 1) => {
    if (!dashboard) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= dashboard.widgets.length) return;
    const list = [...dashboard.widgets];
    const [item] = list.splice(idx, 1);
    list.splice(nextIdx, 0, item);
    await saveDashboard({ ...dashboard, widgets: list });
  };

  const handleResizeWidget = async (wId: string, colSpan: number) => {
    if (!dashboard) return;
    const widgets = dashboard.widgets.map((w) =>
      w.id === wId ? { ...w, colSpan } : w
    );
    await saveDashboard({ ...dashboard, widgets });
  };

  const handleDeleteWidget = async (wId: string) => {
    if (!dashboard) return;
    await saveDashboard({
      ...dashboard,
      widgets: dashboard.widgets.filter((w) => w.id !== wId),
    });
  };

  const handleSlicerToggle = async (slicerId: string, val: string) => {
    if (!dashboard) return;
    const slicers = dashboard.slicers.map((s) => {
      if (s.id !== slicerId) return s;
      const exists = s.selectedValues.includes(val);
      return {
        ...s,
        selectedValues: exists
          ? s.selectedValues.filter((v) => v !== val)
          : [...s.selectedValues, val],
      };
    });
    await saveDashboard({ ...dashboard, slicers });
  };

  const handleSaveBookmark = async () => {
    if (!dashboard) return;
    const name = `View ${dashboard.bookmarks.length + 1}`;
    const slicersMap: Record<string, string[]> = {};
    dashboard.slicers.forEach((s) => {
      slicersMap[s.id] = s.selectedValues;
    });
    await saveDashboard({
      ...dashboard,
      bookmarks: [
        ...dashboard.bookmarks,
        {
          id: `bm_${Date.now()}`,
          name,
          slicers: slicersMap,
          createdAt: new Date().toISOString(),
        },
      ],
    });
  };

  const handleApplyBookmark = async (bmId: string) => {
    if (!dashboard) return;
    const bm = dashboard.bookmarks.find((b) => b.id === bmId);
    if (!bm) return;
    const slicers = dashboard.slicers.map((s) => ({
      ...s,
      selectedValues: bm.slicers[s.id] ?? [],
    }));
    await saveDashboard({ ...dashboard, slicers });
  };

  if (!dashboard) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No dashboards found. Generate one using AI below or create a blank dashboard.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {project.dashboards.map((d) => (
            <button
              key={d.id}
              onClick={() => {
                setActiveDashId(d.id);
                setCrossFilter(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                d.id === dashboard.id
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {d.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dashboard.theme}
            onChange={(e) =>
              void saveDashboard({
                ...dashboard,
                theme: e.target.value as DashboardPage['theme'],
              })
            }
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="meridian">Theme: DataVance Blue</option>
            <option value="slate">Theme: Enterprise Slate</option>
            <option value="emerald">Theme: Emerald Finance</option>
            <option value="midnight">Theme: High Contrast</option>
          </select>

          <button
            onClick={handleSaveBookmark}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Save Bookmark
          </button>

          <button
            onClick={() => setShowAddVisual((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Visual
          </button>
        </div>
      </div>

      {/* AI Visualization & Template Builder */}
      <form
        onSubmit={handleAiBuild}
        className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
            <Sparkles className="h-4 w-4" />
            AI Dashboard Generator
          </div>
          <select
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            {TEMPLATES.map((t) => (
              <option key={t} value={t}>
                Template: {t}
              </option>
            ))}
          </select>
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='e.g., "Create a complete sales performance & distributor margin dashboard"'
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={aiGenerating}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {aiGenerating ? 'Building Dashboard...' : 'Generate Dashboard'}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Add Visual Form */}
      {showAddVisual && activeNewDs && (
        <form
          onSubmit={handleAddWidget}
          className="rounded-xl border border-blue-200 bg-white p-4 dark:border-blue-900 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Configure New Visualization
            </h2>
            <button type="button" onClick={() => setShowAddVisual(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Chart Title"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              value={newChartType}
              onChange={(e) => setNewChartType(e.target.value as ChartType)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {CHART_TYPES.map((ct) => (
                <option key={ct.id} value={ct.id}>
                  {ct.label}
                </option>
              ))}
            </select>
            <select
              value={activeNewDs.id}
              onChange={(e) => {
                setNewDsId(e.target.value);
                setNewXField('');
                setNewYField('');
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {project.datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={newXField}
              onChange={(e) => setNewXField(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Dimension (X Axis)</option>
              {activeNewDs.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={newYField}
              onChange={(e) => setNewYField(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Metric (Y Axis)</option>
              {activeNewDs.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                value={newAgg}
                onChange={(e) => setNewAgg(e.target.value as AggregationType)}
                className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="sum">SUM</option>
                <option value="avg">AVG</option>
                <option value="count">COUNT</option>
                <option value="distinct">DISTINCT</option>
              </select>
              <select
                value={newColSpan}
                onChange={(e) => setNewColSpan(Number(e.target.value))}
                className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value={3}>1/4 Width</option>
                <option value={4}>1/3 Width</option>
                <option value={6}>1/2 Width</option>
                <option value={8}>2/3 Width</option>
                <option value={12}>Full Width</option>
              </select>
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Add to Canvas
            </button>
          </div>
        </form>
      )}

      {/* Interactive Slicers, Cross-Filters & Bookmarks Bar */}
      {(dashboard.slicers.length > 0 || crossFilter || dashboard.bookmarks.length > 0) && (
        <div className="card-elevated flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Filter className="h-3.5 w-3.5" />
            Slicers:
          </div>

          {dashboard.slicers.map((slc) => {
            const ds = project.datasets.find((d) => d.id === slc.datasetId);
            const vals = Array.from(
              new Set((ds?.rows ?? []).map((r) => String(r[slc.field] ?? '')).filter(Boolean))
            ).slice(0, 8);
            return (
              <div key={slc.id} className="flex flex-wrap items-center gap-1">
                <span className="text-xs font-medium text-slate-500 mr-1">{slc.label}:</span>
                {vals.map((val) => {
                  const active = slc.selectedValues.includes(val);
                  return (
                    <button
                      key={val}
                      onClick={() => handleSlicerToggle(slc.id, val)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {crossFilter && (
            <button
              onClick={() => setCrossFilter(null)}
              className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            >
              Cross-Filter: {crossFilter.field} = {crossFilter.value}
              <X className="h-3 w-3" />
            </button>
          )}

          {dashboard.bookmarks.length > 0 && (
            <div className="ml-auto flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Bookmarks:</span>
              {dashboard.bookmarks.map((bm) => (
                <button
                  key={bm.id}
                  onClick={() => handleApplyBookmark(bm.id)}
                  className="rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-blue-500 dark:border-slate-700 dark:text-slate-300"
                >
                  {bm.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 12-Column Responsive Dashboard Canvas */}
      <div className="bg-canvas-grid rounded-2xl border border-slate-200/80 bg-slate-100/50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="grid grid-cols-12 gap-4">
        {dashboard.widgets.map((widget, idx) => {
          const { points, kpiValue, yFields, dataset } = computeWidgetData(
            project,
            widget,
            dashboard.slicers,
            crossFilter
          );
          const colClass =
            widget.colSpan === 3
              ? 'col-span-12 sm:col-span-6 lg:col-span-3'
              : widget.colSpan === 4
              ? 'col-span-12 lg:col-span-4'
              : widget.colSpan === 8
              ? 'col-span-12 lg:col-span-8'
              : widget.colSpan === 12
              ? 'col-span-12'
              : 'col-span-12 lg:col-span-6';

          return (
            <div
              key={widget.id}
              className={`${colClass} card-elevated flex flex-col rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900`}
            >
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {widget.title}
                  </h3>
                  {widget.subtitle && (
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {widget.subtitle}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleMoveWidget(idx, -1)}
                    title="Move earlier"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => handleMoveWidget(idx, 1)}
                    title="Move later"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <ArrowRight className="h-3 w-3" />
                  </button>
                  <select
                    value={widget.colSpan}
                    onChange={(e) => handleResizeWidget(widget.id, Number(e.target.value))}
                    className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value={3}>3c</option>
                    <option value={4}>4c</option>
                    <option value={6}>6c</option>
                    <option value={8}>8c</option>
                    <option value={12}>12c</option>
                  </select>
                  <button
                    onClick={() => handleDeleteWidget(widget.id)}
                    title="Remove visual"
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex-1">
                <ChartRenderer
                  widget={widget}
                  points={points}
                  kpiValue={kpiValue}
                  yFields={yFields}
                  dataset={dataset}
                  theme={dashboard.theme}
                  onCrossFilter={(field, value) => {
                    if (
                      crossFilter?.field === field &&
                      crossFilter?.value === value
                    ) {
                      setCrossFilter(null);
                    } else {
                      setCrossFilter({
                        datasetId: widget.datasetId,
                        field,
                        value,
                      });
                    }
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
};
