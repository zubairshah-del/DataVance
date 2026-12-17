import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatMetricValue, getCurrencyMeta } from '../lib/api';
import type { DaxMeasure, Project } from '../types/bi';

interface DaxFunc {
  name: string;
  category: string;
  support: 'Full' | 'Partial' | 'Planned';
  syntax: string;
  description: string;
}

interface DaxStudioViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DaxStudioView: React.FC<DaxStudioViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const [functions, setFunctions] = useState<DaxFunc[]>([]);
  const [expression, setExpression] = useState(
    project.measures[0]?.expression ?? 'SUM(sales_transactions[revenue])'
  );
  const [measureName, setMeasureName] = useState('New Measure');
  const [targetTable, setTargetTable] = useState(
    project.datasets[0]?.tableName ?? ''
  );
  const [format, setFormat] = useState<DaxMeasure['format']>('currency');
  const [groupByTable, setGroupByTable] = useState(
    project.datasets[0]?.tableName ?? ''
  );
  const [groupByColumn, setGroupByColumn] = useState(
    project.datasets[0]?.columns.find((c) => c.type === 'string')?.name ?? ''
  );

  const [evalResult, setEvalResult] = useState<{
    scalarResult: unknown;
    breakdown?: Array<{ dimension: string; value: unknown }>;
    durationMs: number;
    usedFunctions: string[];
  } | null>(null);
  const [evalError, setEvalError] = useState('');
  const [running, setRunning] = useState(false);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiExplanation, setAiExplanation] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);

  useEffect(() => {
    void apiFetch<{ functions: DaxFunc[] }>('/api/dax/functions').then((res) =>
      setFunctions(res.functions)
    );
  }, []);

  const handleEvaluate = async () => {
    setRunning(true);
    setEvalError('');
    try {
      const res = await apiFetch<{ result: typeof evalResult }>(
        `/api/projects/${project.id}/dax/evaluate`,
        {
          method: 'POST',
          body: JSON.stringify({
            expression,
            groupByTable: groupByColumn ? groupByTable : undefined,
            groupByColumn: groupByColumn || undefined,
          }),
        }
      );
      setEvalResult(res.result);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleSaveMeasure = async () => {
    setEvalError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/dax/measures`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: measureName,
            tableName: targetTable,
            expression,
            format,
            description: aiExplanation || undefined,
          }),
        }
      );
      onProjectUpdated(res.project);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveCalcCol = async () => {
    if (!targetTable || !measureName.trim()) return;
    setEvalError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/dax/calculated-column`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: measureName,
            tableName: targetTable,
            expression,
          }),
        }
      );
      onProjectUpdated(res.project);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteMeasure = async (id: string) => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/dax/measures/${id}`,
      { method: 'DELETE' }
    );
    onProjectUpdated(res.project);
  };

  const handleAiGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setEvalError('');
    try {
      const res = await apiFetch<{
        generated: {
          measureName: string;
          tableName: string;
          expression: string;
          format: DaxMeasure['format'];
          explanation: string;
        };
      }>(`/api/projects/${project.id}/dax/ai-generate`, {
        method: 'POST',
        body: JSON.stringify({ requirement: aiPrompt }),
      });
      setMeasureName(res.generated.measureName);
      setTargetTable(res.generated.tableName || targetTable);
      setExpression(res.generated.expression);
      setFormat(res.generated.format || 'number');
      setAiExplanation(res.generated.explanation);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const activeGroupDs = project.datasets.find((d) => d.tableName === groupByTable);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            DAX, Measures &amp; Calculated Columns Studio
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Write, validate, and execute DAX formulas with VAR/RETURN, filter context transitions, and time intelligence.
          </p>
        </div>
        <button
          onClick={() => setShowCatalog((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <BookOpen className="h-3.5 w-3.5" />
          {showCatalog ? 'Hide Function Matrix' : `DAX Support Matrix (${functions.length})`}
        </button>
      </div>

      {/* AI Formula Assistant */}
      <form
        onSubmit={handleAiGenerate}
        className="card-elevated rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
            <Sparkles className="h-4 w-4" />
            AI DAX Assistant
          </div>
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='e.g., "Calculate year-to-date revenue and compare with same period last year"'
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={aiLoading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {aiLoading ? 'Generating...' : 'Generate DAX'}
          </button>
        </div>
        {aiExplanation && (
          <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
            {aiExplanation}
          </p>
        )}
      </form>

      {showCatalog && (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-slate-800">
            Implemented DAX Function Compatibility
          </div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="px-4 py-2">Function</th>
                  <th className="px-4 py-2">Category</th>
                  <th className="px-4 py-2">Support</th>
                  <th className="px-4 py-2">Syntax</th>
                  <th className="px-4 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {functions.map((f) => (
                  <tr
                    key={f.name}
                    onClick={() => setExpression((prev) => `${prev ? prev + ' ' : ''}${f.syntax}`)}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {f.name}
                    </td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{f.category}</td>
                    <td className="px-4 py-2 font-medium text-emerald-700 dark:text-emerald-400">
                      {f.support}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px]">{f.syntax}</td>
                    <td className="px-4 py-2 text-slate-500">{f.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Saved Measures & Schema References */}
        <div className="space-y-4 lg:col-span-4">
          <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-slate-800">
              Saved Measures ({project.measures.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {project.measures.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-2.5">
                  <button
                    onClick={() => {
                      setMeasureName(m.name);
                      setTargetTable(m.tableName);
                      setExpression(m.expression);
                      setFormat(m.format);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                      {m.name}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {m.expression}
                    </div>
                  </button>
                  <button
                    onClick={() => handleDeleteMeasure(m.id)}
                    className="ml-2 rounded p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-slate-800">
              Click Column to Insert
            </div>
            <div className="max-h-60 space-y-2 overflow-y-auto p-3">
              {project.datasets.map((ds) => (
                <div key={ds.id}>
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    {ds.tableName}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {ds.columns.map((c) => (
                      <button
                        key={c.name}
                        onClick={() =>
                          setExpression((prev) => `${prev}${ds.tableName}[${c.name}]`)
                        }
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                      >
                        [{c.name}]
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Formula Editor & Results */}
        <div className="space-y-4 lg:col-span-8">
          <div className="card-elevated rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500">
                  Measure / Column Name
                </label>
                <input
                  value={measureName}
                  onChange={(e) => setMeasureName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Home Table</label>
                <select
                  value={targetTable}
                  onChange={(e) => setTargetTable(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {project.datasets.map((d) => (
                    <option key={d.id} value={d.tableName}>{d.tableName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Display Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as DaxMeasure['format'])}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="currency">Currency ({getCurrencyMeta().symbol})</option>
                  <option value="percent">Percentage (%)</option>
                  <option value="number">Decimal Number</option>
                  <option value="integer">Whole Integer</option>
                </select>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3.5 py-2 text-[11px] font-mono text-slate-300">
                <span>DAX Formula · {targetTable || 'Model'}</span>
                <span className="text-slate-400">VAR / RETURN &amp; Time Intelligence</span>
              </div>
              <textarea
                value={expression}
                onChange={(e) => setExpression(e.target.value)}
                rows={5}
                spellCheck={false}
                placeholder="e.g., VAR actual = SUM(sales_transactions[revenue])&#10;RETURN DIVIDE(actual, COUNTROWS(sales_transactions), 0)"
                className="w-full bg-slate-950 p-3.5 font-mono text-xs text-slate-100 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Evaluate by:</span>
                <select
                  value={groupByTable}
                  onChange={(e) => {
                    setGroupByTable(e.target.value);
                    setGroupByColumn('');
                  }}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {project.datasets.map((d) => (
                    <option key={d.id} value={d.tableName}>{d.tableName}</option>
                  ))}
                </select>
                <select
                  value={groupByColumn}
                  onChange={(e) => setGroupByColumn(e.target.value)}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">(Scalar Only)</option>
                  {activeGroupDs?.columns.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleEvaluate}
                  disabled={running}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {running ? 'Evaluating...' : 'Execute DAX'}
                </button>
                <button
                  onClick={handleSaveMeasure}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save Measure
                </button>
                <button
                  onClick={handleSaveCalcCol}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Add Calc Column
                </button>
              </div>
            </div>
          </div>

          {evalError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {evalError}
            </div>
          )}

          {evalResult && (
            <div className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <div className="text-xs text-slate-500">Scalar Evaluation Result</div>
                  <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                    {formatMetricValue(evalResult.scalarResult as number, format)}
                  </div>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <div>Executed in {evalResult.durationMs} ms</div>
                  <div className="font-mono text-[11px]">
                    Functions: {evalResult.usedFunctions.join(', ') || 'Expression'}
                  </div>
                </div>
              </div>

              {evalResult.breakdown && evalResult.breakdown.length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2 font-medium">{groupByColumn}</th>
                        <th className="py-2 text-right font-medium">{measureName}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {evalResult.breakdown.map((row) => (
                        <tr key={row.dimension}>
                          <td className="py-2 text-slate-800 dark:text-slate-200">
                            {row.dimension}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMetricValue(row.value as number, format)}
                          </td>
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
