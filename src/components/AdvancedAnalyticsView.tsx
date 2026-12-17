import React, { useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  Bar,
} from 'recharts';
import { apiFetch } from '../lib/api';
import type { Project } from '../types/bi';

interface AdvancedAnalyticsViewProps {
  project: Project;
}

export const AdvancedAnalyticsView: React.FC<AdvancedAnalyticsViewProps> = ({
  project,
}) => {
  const [dsId, setDsId] = useState(project.datasets[0]?.id ?? '');
  const ds = project.datasets.find((d) => d.id === dsId) ?? project.datasets[0];

  const [method, setMethod] = useState<
    'descriptive' | 'correlation' | 'regression' | 'forecast' | 'pareto' | 'outliers' | 'clustering' | 'whatif'
  >('forecast');

  const numCols = ds?.columns.filter((c) => c.type === 'number' || c.type === 'integer') ?? [];
  const strCols = ds?.columns.filter((c) => c.type === 'string') ?? [];
  const dateCols = ds?.columns.filter((c) => c.type === 'date') ?? [];

  const [xCol, setXCol] = useState(numCols[0]?.name ?? '');
  const [yCol, setYCol] = useState(numCols[1]?.name ?? numCols[0]?.name ?? '');
  const [dateCol, setDateCol] = useState(dateCols[0]?.name ?? '');
  const [catCol, setCatCol] = useState(strCols[0]?.name ?? '');
  const [horizon, setHorizon] = useState(6);
  const [clusters, setClusters] = useState(3);

  // What-if sliders
  const [priceDeltaPct, setPriceDeltaPct] = useState(0);
  const [volumeDeltaPct, setVolumeDeltaPct] = useState(0);
  const [costDeltaPct, setCostDeltaPct] = useState(0);

  const [result, setResult] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  if (!ds) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-500">Import a dataset to run statistical &amp; predictive models.</p>
      </div>
    );
  }

  const runAnalysis = async () => {
    setLoading(true);
    setErr('');
    try {
      const res = await apiFetch<{ result: unknown }>(
        `/api/projects/${project.id}/analytics/run`,
        {
          method: 'POST',
          body: JSON.stringify({
            datasetId: ds.id,
            method,
            params: {
              xCol: xCol || numCols[0]?.name,
              yCol: yCol || numCols[1]?.name || numCols[0]?.name,
              dateCol: dateCol || dateCols[0]?.name,
              valueCol: yCol || numCols[0]?.name,
              categoryCol: catCol || strCols[0]?.name,
              colName: yCol || numCols[0]?.name,
              featureX: xCol || numCols[0]?.name,
              featureY: yCol || numCols[1]?.name || numCols[0]?.name,
              horizon,
              k: clusters,
            },
          }),
        }
      );
      setResult(res.result);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  // Compute live What-If metrics directly from dataset numeric columns
  const baseRevenue = ds.rows.reduce((s, r) => s + Number(r[yCol || numCols[0]?.name] ?? 0), 0);
  const baseCost = ds.rows.reduce((s, r) => s + Number(r['cogs'] ?? r[xCol] ?? 0), 0);
  const simulatedRevenue = baseRevenue * (1 + priceDeltaPct / 100) * (1 + volumeDeltaPct / 100);
  const simulatedCost = baseCost * (1 + volumeDeltaPct / 100) * (1 + costDeltaPct / 100);
  const simulatedNet = simulatedRevenue - simulatedCost;
  const baseNet = baseRevenue - baseCost;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Advanced Statistical Analytics &amp; Forecasting
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Descriptive stats, correlation matrices, regression, seasonal forecasting, Pareto ABC, K-Means clustering, outlier detection, and What-If modeling.
          </p>
        </div>

        <select
          value={ds.id}
          onChange={(e) => {
            setDsId(e.target.value);
            setResult(null);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
        >
          {project.datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.rowCount} rows)
            </option>
          ))}
        </select>
      </div>

      {/* Method Selector */}
      <div className="card-elevated flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
        {[
          { id: 'forecast', label: 'Time-Series Forecast' },
          { id: 'descriptive', label: 'Descriptive Stats' },
          { id: 'correlation', label: 'Correlation Matrix' },
          { id: 'regression', label: 'Linear Regression' },
          { id: 'pareto', label: 'Pareto & ABC' },
          { id: 'clustering', label: 'K-Means Clustering' },
          { id: 'outliers', label: 'Outlier Detection' },
          { id: 'whatif', label: 'What-If Sensitivity' },
        ].map((m) => (
          <button
            key={m.id}
            onClick={() => {
              setMethod(m.id as typeof method);
              setResult(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              method === m.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Parameter Bar */}
      {method !== 'whatif' && (
        <div className="card-elevated flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          {method === 'forecast' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Date Column</label>
                <select
                  value={dateCol || dateCols[0]?.name || ''}
                  onChange={(e) => setDateCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {dateCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Metric Column</label>
                <select
                  value={yCol || numCols[0]?.name || ''}
                  onChange={(e) => setYCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {numCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Horizon (Months)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={horizon}
                  onChange={(e) => setHorizon(Number(e.target.value))}
                  className="mt-1 w-24 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </>
          )}

          {(method === 'regression' || method === 'clustering') && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Feature X</label>
                <select
                  value={xCol || numCols[0]?.name || ''}
                  onChange={(e) => setXCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {numCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Feature Y</label>
                <select
                  value={yCol || numCols[1]?.name || ''}
                  onChange={(e) => setYCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {numCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              {method === 'clustering' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">Clusters (K)</label>
                  <input
                    type="number"
                    min={2}
                    max={6}
                    value={clusters}
                    onChange={(e) => setClusters(Number(e.target.value))}
                    className="mt-1 w-20 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              )}
            </>
          )}

          {method === 'pareto' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Category Column</label>
                <select
                  value={catCol || strCols[0]?.name || ''}
                  onChange={(e) => setCatCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {strCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Value Column</label>
                <select
                  value={yCol || numCols[0]?.name || ''}
                  onChange={(e) => setYCol(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {numCols.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {method === 'outliers' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Numeric Column</label>
              <select
                value={yCol || numCols[0]?.name || ''}
                onChange={(e) => setYCol(e.target.value)}
                className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {numCols.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          <button
            onClick={runAnalysis}
            disabled={loading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Computing...' : 'Run Model'}
          </button>
        </div>
      )}

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {err}
        </div>
      )}

      {/* What-If Simulator */}
      {method === 'whatif' && (
        <div className="grid grid-cols-1 gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <div className="space-y-4">
            <h2 className="text-sm font-semibold">Scenario Parameters</h2>
            <div>
              <div className="flex justify-between text-xs">
                <span>Unit Price Adjustment</span>
                <span className="font-mono font-semibold">{priceDeltaPct > 0 ? `+${priceDeltaPct}%` : `${priceDeltaPct}%`}</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                value={priceDeltaPct}
                onChange={(e) => setPriceDeltaPct(Number(e.target.value))}
                className="mt-1 w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs">
                <span>Demand Volume Shift</span>
                <span className="font-mono font-semibold">{volumeDeltaPct > 0 ? `+${volumeDeltaPct}%` : `${volumeDeltaPct}%`}</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                value={volumeDeltaPct}
                onChange={(e) => setVolumeDeltaPct(Number(e.target.value))}
                className="mt-1 w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs">
                <span>Unit Cost Inflation</span>
                <span className="font-mono font-semibold">{costDeltaPct > 0 ? `+${costDeltaPct}%` : `${costDeltaPct}%`}</span>
              </div>
              <input
                type="range"
                min={-20}
                max={30}
                value={costDeltaPct}
                onChange={(e) => setCostDeltaPct(Number(e.target.value))}
                className="mt-1 w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs text-slate-500">Baseline Gross Revenue</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
                ${Math.round(baseRevenue).toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20">
              <div className="text-xs text-blue-700 dark:text-blue-300">Simulated Revenue</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
                ${Math.round(simulatedRevenue).toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs text-slate-500">Baseline Net Margin</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
                ${Math.round(baseNet).toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
              <div className="text-xs text-emerald-700 dark:text-emerald-300">Simulated Net Margin</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
                ${Math.round(simulatedNet).toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Results Viewers */}
      {Boolean(result) && method === 'forecast' && (
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {(() => {
            const r = result as {
              trendSlopePerPeriod: number;
              residualStdDev: number;
              series: Array<{ period: string; actual?: number; forecast: number; lowerBound?: number; upperBound?: number }>;
            };
            return (
              <>
                <div className="mb-4 flex items-center justify-between text-xs text-slate-500">
                  <span>Seasonal Linear Trend Forecast ({r.series.length} periods)</span>
                  <span className="font-mono">
                    Slope: {r.trendSlopePerPeriod}/mo · Residual SD: {r.residualStdDev}
                  </span>
                </div>
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={r.series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="actual" stroke="#2563EB" strokeWidth={2} name="Actual" />
                    <Line type="monotone" dataKey="forecast" stroke="#10B981" strokeDasharray="5 4" strokeWidth={2} name="Forecast" />
                    <Line type="monotone" dataKey="upperBound" stroke="#94A3B8" dot={false} strokeDasharray="2 2" name="Upper 95% CI" />
                    <Line type="monotone" dataKey="lowerBound" stroke="#94A3B8" dot={false} strokeDasharray="2 2" name="Lower 95% CI" />
                  </ComposedChart>
                </ResponsiveContainer>
              </>
            );
          })()}
        </div>
      )}

      {Boolean(result) && method === 'descriptive' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="px-4 py-3">Column</th>
                <th className="px-3 py-3 text-right">Count</th>
                <th className="px-3 py-3 text-right">Mean</th>
                <th className="px-3 py-3 text-right">Median</th>
                <th className="px-3 py-3 text-right">Std Dev</th>
                <th className="px-3 py-3 text-right">Min</th>
                <th className="px-3 py-3 text-right">Q1 / Q3</th>
                <th className="px-3 py-3 text-right">Max</th>
                <th className="px-4 py-3 text-right">Skewness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
              {(result as Array<Record<string, number | string>>).map((row) => (
                <tr key={String(row.column)}>
                  <td className="px-4 py-2.5 font-semibold">{row.column}</td>
                  <td className="px-3 py-2.5 text-right">{row.count}</td>
                  <td className="px-3 py-2.5 text-right">{row.mean}</td>
                  <td className="px-3 py-2.5 text-right">{row.median}</td>
                  <td className="px-3 py-2.5 text-right">{row.stdDev}</td>
                  <td className="px-3 py-2.5 text-right">{row.min}</td>
                  <td className="px-3 py-2.5 text-right">{row.q1} / {row.q3}</td>
                  <td className="px-3 py-2.5 text-right">{row.max}</td>
                  <td className="px-4 py-2.5 text-right">{row.skewness}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {Boolean(result) && method === 'correlation' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          {(() => {
            const c = result as { columns: string[]; matrix: number[][] };
            return (
              <table className="w-full text-center font-mono text-xs tabular-nums">
                <thead>
                  <tr>
                    <th className="p-2 text-left">Variable</th>
                    {c.columns.map((col) => (
                      <th key={col} className="p-2">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {c.columns.map((col, i) => (
                    <tr key={col}>
                      <td className="p-2 text-left font-semibold">{col}</td>
                      {c.matrix[i].map((val, j) => (
                        <td
                          key={j}
                          style={{
                            backgroundColor:
                              val >= 0
                                ? `rgba(37, 99, 235, ${Math.abs(val) * 0.45})`
                                : `rgba(220, 38, 38, ${Math.abs(val) * 0.45})`,
                          }}
                          className="border border-slate-100 p-2 dark:border-slate-800"
                        >
                          {val.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}
        </div>
      )}

      {Boolean(result) && method === 'regression' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {(() => {
            const reg = result as {
              xCol: string;
              yCol: string;
              slope: number;
              intercept: number;
              rSquared: number;
              rmse: number;
              points: Array<{ x: number; y: number; predicted: number }>;
            };
            return (
              <>
                <div className="mb-3 flex flex-wrap gap-6 text-xs">
                  <span>Equation: <strong className="font-mono">y = {reg.slope}x + {reg.intercept}</strong></span>
                  <span>R²: <strong className="font-mono">{reg.rSquared}</strong></span>
                  <span>RMSE: <strong className="font-mono">{reg.rmse}</strong></span>
                </div>
                <ResponsiveContainer width="100%" height={280}>
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis type="number" dataKey="x" name={reg.xCol} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name={reg.yCol} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Scatter name="Observed" data={reg.points} fill="#2563EB" />
                  </ScatterChart>
                </ResponsiveContainer>
              </>
            );
          })()}
        </div>
      )}

      {Boolean(result) && method === 'pareto' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {(() => {
            const items = result as Array<{
              label: string;
              value: number;
              sharePct: number;
              cumulativePct: number;
              abcClass: string;
            }>;
            return (
              <>
                <ResponsiveContainer width="100%" height={260}>
                  <ComposedChart data={items.slice(0, 15)}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar yAxisId="left" dataKey="value" fill="#2563EB" />
                    <Line yAxisId="right" dataKey="cumulativePct" stroke="#16A34A" strokeWidth={2} />
                  </ComposedChart>
                </ResponsiveContainer>
                <div className="max-h-60 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2">Item</th>
                        <th className="py-2 text-right">Value</th>
                        <th className="py-2 text-right">Share %</th>
                        <th className="py-2 text-right">Cumulative %</th>
                        <th className="py-2 text-right">ABC Tier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                      {items.map((it) => (
                        <tr key={it.label}>
                          <td className="py-1.5 font-sans">{it.label}</td>
                          <td className="py-1.5 text-right">{it.value.toLocaleString()}</td>
                          <td className="py-1.5 text-right">{it.sharePct}%</td>
                          <td className="py-1.5 text-right">{it.cumulativePct}%</td>
                          <td className="py-1.5 text-right font-semibold">{it.abcClass}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {Boolean(result) && method === 'clustering' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <ResponsiveContainer width="100%" height={280}>
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" dataKey="x" name={xCol} tick={{ fontSize: 11 }} />
              <YAxis type="number" dataKey="y" name={yCol} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Scatter name="Clusters" data={result as Array<Record<string, unknown>>} fill="#2563EB" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}

      {Boolean(result) && method === 'outliers' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {(() => {
            const ol = result as {
              mean: number;
              stdDev: number;
              lowerFence: number;
              upperFence: number;
              outliers: Array<{ rowIndex: number; value: number; zScore: number; isIqrOutlier: boolean }>;
            };
            return (
              <>
                <div className="mb-3 text-xs text-slate-500 font-mono">
                  Mean: {ol.mean} · SD: {ol.stdDev} · IQR Fences: [{ol.lowerFence}, {ol.upperFence}] · Flagged: {ol.outliers.length}
                </div>
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <th className="py-2">Row #</th>
                      <th className="py-2 text-right">Value</th>
                      <th className="py-2 text-right">Z-Score</th>
                      <th className="py-2 text-right">IQR Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ol.outliers.map((o) => (
                      <tr key={o.rowIndex}>
                        <td className="py-1.5">#{o.rowIndex}</td>
                        <td className="py-1.5 text-right">{o.value}</td>
                        <td className="py-1.5 text-right text-amber-600">{o.zScore}</td>
                        <td className="py-1.5 text-right">{o.isIqrOutlier ? 'Outlier' : 'Z-Alert'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
