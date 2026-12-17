import React, { useState } from 'react';
import {
  Check,
  Redo2,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ColumnDataType, Dataset, Project, TransformType } from '../types/bi';

interface DataPrepViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DataPrepView: React.FC<DataPrepViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [selectedDsId, setSelectedDsId] = useState(project.datasets[0]?.id ?? '');
  const dataset: Dataset | undefined =
    project.datasets.find((d) => d.id === selectedDsId) ?? project.datasets[0];

  const [activeOp, setActiveOp] = useState<TransformType>('remove_duplicates');
  const [col, setCol] = useState(dataset?.columns[0]?.name ?? '');
  const [paramA, setParamA] = useState('');
  const [paramB, setParamB] = useState('');
  const [paramC, setParamC] = useState('');
  const [targetDsId, setTargetDsId] = useState(
    project.datasets.find((d) => d.id !== dataset?.id)?.id ?? ''
  );

  const [aiInstruction, setAiInstruction] = useState('');
  const [plannedSteps, setPlannedSteps] = useState<
    Array<{ type: TransformType; label: string; params: Record<string, unknown> }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!dataset) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Import at least one dataset in Data Sources to begin ETL transformations.
        </p>
      </div>
    );
  }

  const activeCol = dataset.columns.some((c) => c.name === col)
    ? col
    : dataset.columns[0]?.name ?? '';

  const runTransform = async (
    type: TransformType,
    params: Record<string, unknown>,
    label?: string
  ) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/datasets/${dataset.id}/transform`,
        {
          method: 'POST',
          body: JSON.stringify({ type, params, label }),
        }
      );
      onProjectUpdated(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyForm = async (e: React.FormEvent) => {
    e.preventDefault();
    let params: Record<string, unknown> = {};
    let label = `${activeOp.replace(/_/g, ' ')} on ${activeCol}`;

    switch (activeOp) {
      case 'remove_duplicates':
        params = { columns: activeCol ? [activeCol] : [] };
        break;
      case 'drop_missing':
        params = { column: activeCol };
        break;
      case 'fill_missing':
        params = { column: activeCol, strategy: paramA || 'mean', value: paramB };
        break;
      case 'replace_values':
        params = { column: activeCol, find: paramA, replace: paramB, mode: paramC || 'exact' };
        break;
      case 'trim_case':
        params = { column: activeCol, mode: paramA || 'title' };
        break;
      case 'split_column':
        params = { column: activeCol, delimiter: paramA || ',', part1: paramB || `${activeCol}_1`, part2: paramC || `${activeCol}_2` };
        break;
      case 'combine_columns':
        params = { columns: [activeCol, paramA].filter(Boolean), separator: paramB || ' ', newName: paramC || 'combined_col' };
        break;
      case 'change_type':
        params = { column: activeCol, targetType: (paramA as ColumnDataType) || 'number' };
        break;
      case 'filter_rows':
        params = { column: activeCol, operator: paramA || 'equals', value: paramB };
        break;
      case 'rename_column':
        params = { column: activeCol, newName: paramA || `${activeCol}_renamed` };
        break;
      case 'drop_column':
        params = { column: activeCol };
        break;
      case 'calculated_column':
        params = { newName: paramA || 'calc_col', expression: paramB || `[${activeCol}] * 1` };
        label = `Calculated column ${paramA || 'calc_col'}`;
        break;
      case 'conditional_column':
        params = { newName: paramA || 'tier', column: activeCol, operator: 'gt', threshold: Number(paramB || 0), trueValue: paramC || 'High', falseValue: 'Standard' };
        break;
      case 'date_extract':
        params = { column: activeCol, part: paramA || 'year_month', newName: paramB || `${activeCol}_${paramA || 'ym'}` };
        break;
      case 'group_aggregate':
        params = { groupBy: activeCol, valueColumn: paramA || dataset.columns.find((c) => c.type === 'number')?.name, aggregation: paramB || 'sum' };
        break;
      case 'merge_join':
        params = { rightDatasetId: targetDsId, leftKey: activeCol, rightKey: paramA || activeCol, joinType: paramB || 'left' };
        label = `Merge with dataset on ${activeCol}`;
        break;
      case 'append_union':
        params = { targetDatasetId: targetDsId };
        label = `Append rows from target dataset`;
        break;
      case 'unpivot':
        params = { idColumn: activeCol };
        break;
      case 'pivot':
        params = { rowColumn: activeCol, pivotColumn: paramA, valueColumn: paramB };
        break;
    }

    await runTransform(activeOp, params, label);
  };

  const handleUndo = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/datasets/${dataset.id}/undo`,
        { method: 'POST' }
      );
      onProjectUpdated(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRedo = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/datasets/${dataset.id}/redo`,
        { method: 'POST' }
      );
      onProjectUpdated(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAiPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiInstruction.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        steps: Array<{ type: TransformType; label: string; params: Record<string, unknown> }>;
      }>(`/api/projects/${project.id}/datasets/${dataset.id}/ai-transform-plan`, {
        method: 'POST',
        body: JSON.stringify({ instruction: aiInstruction }),
      });
      setPlannedSteps(res.steps);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyAiPlan = async () => {
    if (plannedSteps.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/datasets/${dataset.id}/transform`,
        {
          method: 'POST',
          body: JSON.stringify({ steps: plannedSteps }),
        }
      );
      onProjectUpdated(res.project);
      setPlannedSteps([]);
      setAiInstruction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Data Preparation &amp; Visual ETL
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Power Query-style transformations, table joins, calculated columns, and natural-language AI pipelines.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={dataset.id}
            onChange={(e) => setSelectedDsId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {project.datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.rowCount} rows)
              </option>
            ))}
          </select>

          <button
            onClick={handleUndo}
            disabled={busy || !(dataset.undoSnapshots && dataset.undoSnapshots.length > 0)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            onClick={handleRedo}
            disabled={busy || !(dataset.redoSnapshots && dataset.redoSnapshots.length > 0)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Redo2 className="h-3.5 w-3.5" />
            Redo
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Natural-Language AI Transformation Bar */}
      <form
        onSubmit={handleAiPlan}
        className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
            <Sparkles className="h-4 w-4" />
            AI ETL Assistant
          </div>
          <input
            value={aiInstruction}
            onChange={(e) => setAiInstruction(e.target.value)}
            placeholder='e.g., "Remove duplicate order_id rows, standardize region to title case, and add calculated column margin_pct = [profit] / [revenue]"'
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Wand2 className="h-3.5 w-3.5" />
            Preview AI Steps
          </button>
        </div>

        {plannedSteps.length > 0 && (
          <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Planned Transformation Pipeline ({plannedSteps.length} steps)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlannedSteps([])}
                  className="text-xs text-slate-500 hover:underline"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyAiPlan}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  Apply All Steps
                </button>
              </div>
            </div>
            <div className="mt-2 space-y-1.5">
              {plannedSteps.map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {idx + 1}. {s.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {s.type} {JSON.stringify(s.params)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Main Split: Visual Transform Controls + Data Grid + Applied Steps */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Visual Transform Builder */}
        <form
          onSubmit={handleApplyForm}
          className="card-elevated rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3"
        >
          <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Visual Transformation Step
          </h2>
          <div>
            <label className="block text-[11px] font-medium text-slate-500">Operation</label>
            <select
              value={activeOp}
              onChange={(e) => {
                setActiveOp(e.target.value as TransformType);
                setParamA('');
                setParamB('');
                setParamC('');
              }}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="remove_duplicates">Remove Duplicates</option>
              <option value="drop_missing">Drop Missing Rows</option>
              <option value="fill_missing">Fill Missing Values</option>
              <option value="replace_values">Replace Values</option>
              <option value="trim_case">Trim &amp; Text Case</option>
              <option value="split_column">Split Column</option>
              <option value="combine_columns">Combine Columns</option>
              <option value="change_type">Change Data Type</option>
              <option value="filter_rows">Filter Rows</option>
              <option value="rename_column">Rename Column</option>
              <option value="drop_column">Drop Column</option>
              <option value="calculated_column">Calculated Column</option>
              <option value="conditional_column">Conditional Column</option>
              <option value="date_extract">Extract Date Part</option>
              <option value="group_aggregate">Group &amp; Aggregate</option>
              <option value="pivot">Pivot Table</option>
              <option value="unpivot">Unpivot Columns</option>
              <option value="merge_join">Merge / Join Dataset</option>
              <option value="append_union">Append / Union Dataset</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500">
              Primary Column
            </label>
            <select
              value={activeCol}
              onChange={(e) => setCol(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {dataset.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
          </div>

          {activeOp === 'fill_missing' && (
            <>
              <select
                value={paramA || 'mean'}
                onChange={(e) => setParamA(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="mean">Fill with Mean</option>
                <option value="median">Fill with Median</option>
                <option value="mode">Fill with Mode</option>
                <option value="value">Fill with Custom Value</option>
              </select>
              {paramA === 'value' && (
                <input
                  value={paramB}
                  onChange={(e) => setParamB(e.target.value)}
                  placeholder="Custom value"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              )}
            </>
          )}

          {activeOp === 'replace_values' && (
            <>
              <input
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                placeholder="Find value"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="Replace with"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'trim_case' && (
            <select
              value={paramA || 'title'}
              onChange={(e) => setParamA(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="trim">Trim Whitespace</option>
              <option value="title">Title Case</option>
              <option value="upper">UPPERCASE</option>
              <option value="lower">lowercase</option>
            </select>
          )}

          {activeOp === 'split_column' && (
            <>
              <input
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                placeholder="Delimiter (default ,)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="Part 1 column name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramC}
                onChange={(e) => setParamC(e.target.value)}
                placeholder="Part 2 column name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'combine_columns' && (
            <>
              <select
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select second column</option>
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="Separator (e.g. ' - ')"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramC}
                onChange={(e) => setParamC(e.target.value)}
                placeholder="New column name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'change_type' && (
            <select
              value={paramA || 'number'}
              onChange={(e) => setParamA(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="string">string</option>
              <option value="integer">integer</option>
              <option value="number">number</option>
              <option value="date">date</option>
              <option value="boolean">boolean</option>
            </select>
          )}

          {activeOp === 'filter_rows' && (
            <>
              <select
                value={paramA || 'equals'}
                onChange={(e) => setParamA(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="equals">Equals</option>
                <option value="not_equals">Not Equals</option>
                <option value="contains">Contains</option>
                <option value="gt">Greater Than</option>
                <option value="lt">Less Than</option>
                <option value="not_null">Is Not Null</option>
              </select>
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="Filter value"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'rename_column' && (
            <input
              value={paramA}
              onChange={(e) => setParamA(e.target.value)}
              placeholder="New column name"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          )}

          {activeOp === 'calculated_column' && (
            <>
              <input
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                placeholder="New column name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="e.g., [revenue] - [cogs]"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'conditional_column' && (
            <>
              <input
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                placeholder="New column name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramB}
                onChange={(e) => setParamB(e.target.value)}
                placeholder="Threshold (greater than)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                value={paramC}
                onChange={(e) => setParamC(e.target.value)}
                placeholder="True label (e.g. Enterprise)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </>
          )}

          {activeOp === 'date_extract' && (
            <select
              value={paramA || 'year_month'}
              onChange={(e) => setParamA(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="year_month">Year-Month (YYYY-MM)</option>
              <option value="year">Year</option>
              <option value="quarter">Quarter (Q1-Q4)</option>
              <option value="month">Month Name</option>
              <option value="weekday">Weekday</option>
            </select>
          )}

          {(activeOp === 'merge_join' || activeOp === 'append_union') && (
            <>
              <select
                value={targetDsId}
                onChange={(e) => setTargetDsId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {project.datasets
                  .filter((d) => d.id !== dataset.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
              {activeOp === 'merge_join' && (
                <input
                  value={paramA}
                  onChange={(e) => setParamA(e.target.value)}
                  placeholder={`Right join key (default ${activeCol})`}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              )}
            </>
          )}

          {activeOp === 'group_aggregate' && (
            <>
              <select
                value={paramA}
                onChange={(e) => setParamA(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>Value: {c.name}</option>
                ))}
              </select>
              <select
                value={paramB || 'sum'}
                onChange={(e) => setParamB(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="sum">SUM</option>
                <option value="avg">AVG</option>
                <option value="count">COUNT</option>
                <option value="min">MIN</option>
                <option value="max">MAX</option>
              </select>
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? 'Applying...' : 'Apply Transformation'}
          </button>

          {/* Applied Steps History */}
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              Applied Steps ({dataset.transforms.length})
            </div>
            {dataset.transforms.length === 0 ? (
              <div className="mt-1.5 text-[11px] text-slate-400">
                Source table unmodified.
              </div>
            ) : (
              <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                {dataset.transforms.map((t, i) => (
                  <div
                    key={t.id}
                    className="rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {i + 1}. {t.label}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {t.rowsBefore} → {t.rowsAfter} rows
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Live Data Grid */}
        <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-9">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {dataset.name} · Showing first {Math.min(100, dataset.rows.length)} of{' '}
              {dataset.rowCount.toLocaleString()} rows
            </div>
            <div className="text-xs text-slate-500">
              {dataset.columns.length} columns · {dataset.profile.completenessPercent}% complete
            </div>
          </div>
          <div className="max-h-[540px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950">
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  {dataset.columns.map((c) => (
                    <th
                      key={c.name}
                      onClick={() => setCol(c.name)}
                      className={`cursor-pointer px-3 py-2.5 font-medium whitespace-nowrap ${
                        c.name === activeCol ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : ''
                      }`}
                    >
                      <div>{c.name}</div>
                      <div className="font-mono text-[10px] text-slate-400">{c.type}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dataset.rows.slice(0, 100).map((r, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {dataset.columns.map((c) => (
                      <td
                        key={c.name}
                        className={`px-3 py-2 font-mono text-[11px] tabular-nums whitespace-nowrap ${
                          c.type === 'number' || c.type === 'integer'
                            ? 'text-right text-slate-800 dark:text-slate-200'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {r[c.name] === null || r[c.name] === undefined ? (
                          <span className="text-amber-600">NULL</span>
                        ) : (
                          String(r[c.name])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
