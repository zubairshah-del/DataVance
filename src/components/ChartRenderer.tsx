import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Funnel,
  FunnelChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { formatMetricValue } from '../lib/api';
import type { AggregatedPoint } from '../lib/chartData';
import type { DashboardWidget, Dataset } from '../types/bi';

const PALETTES: Record<string, string[]> = {
  meridian: ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#6366F1', '#EC4899'],
  slate: ['#334155', '#64748B', '#0284C7', '#0D9488', '#D97706', '#475569'],
  emerald: ['#059669', '#10B981', '#0EA5E9', '#14B8A6', '#F59E0B', '#6366F1'],
  midnight: ['#3B82F6', '#38BDF8', '#34D399', '#FBBF24', '#A78BFA', '#F472B6'],
};

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: '#0F172A',
  border: '1px solid #1E293B',
  borderRadius: '10px',
  color: '#F8FAFC',
  fontSize: '12px',
  boxShadow: '0 10px 25px -5px rgba(2, 6, 23, 0.45)',
};

interface ChartRendererProps {
  widget: DashboardWidget;
  points: AggregatedPoint[];
  kpiValue: number;
  yFields: string[];
  dataset?: Dataset;
  theme?: string;
  onCrossFilter?: (field: string, value: string) => void;
  activeCrossValue?: string | null;
}

export const ChartRenderer: React.FC<ChartRendererProps> = ({
  widget,
  points,
  kpiValue,
  yFields,
  theme = 'meridian',
  onCrossFilter,
}) => {
  const colors = PALETTES[theme] ?? PALETTES.meridian;
  const primaryY = yFields[0] || 'value';
  const isCurrency = /rev|profit|cost|price|budget|sales|amount/i.test(primaryY);
  const fmt = (v: number) => formatMetricValue(v, isCurrency ? 'currency' : 'number');
  const gradId = `biGrad_${widget.id.replace(/[^a-zA-Z0-9]/g, '')}`;

  if (widget.chartType === 'kpi') {
    return (
      <div className="flex h-full flex-col justify-between py-2">
        <div className="font-display text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-50">
          {formatMetricValue(
            kpiValue,
            widget.aggregation === 'count' || widget.aggregation === 'distinct'
              ? 'integer'
              : isCurrency
              ? 'currency'
              : 'number'
          )}
        </div>
        <div className="mt-3 space-y-1.5">
          <div className="h-1 w-14 rounded-full bg-gradient-to-r from-blue-600 to-sky-400" />
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {widget.aggregation.toUpperCase()}({primaryY})
          </div>
        </div>
      </div>
    );
  }

  if (widget.chartType === 'gauge' || widget.chartType === 'bullet') {
    const target = widget.targetValue || Math.max(kpiValue * 1.2, 100);
    const pct = Math.min(100, Math.round((kpiValue / target) * 100));
    return (
      <div className="flex h-full flex-col justify-center space-y-3 py-2">
        <div className="flex items-baseline justify-between">
          <span className="font-display text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {fmt(kpiValue)}
          </span>
          <span className="text-xs font-mono text-slate-500">
            {pct}% of {fmt(target)} target
          </span>
        </div>
        <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${pct}%`,
              background:
                pct >= 85
                  ? 'linear-gradient(90deg, #059669, #10B981)'
                  : pct >= 60
                  ? 'linear-gradient(90deg, #2563EB, #0EA5E9)'
                  : 'linear-gradient(90deg, #D97706, #F59E0B)',
            }}
          />
        </div>
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-slate-400">
        No matching records for current filter selection.
      </div>
    );
  }

  if (widget.chartType === 'table' || widget.chartType === 'matrix') {
    return (
      <div className="max-h-64 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <th className="py-2 pr-3 font-medium">{widget.xField}</th>
              {yFields.map((yf) => (
                <th key={yf} className="py-2 pl-3 text-right font-medium">
                  {yf}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {points.map((pt) => (
              <tr
                key={pt.label}
                onClick={() => onCrossFilter?.(widget.xField, pt.label)}
                className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                  {pt.label}
                </td>
                {yFields.map((yf) => (
                  <td
                    key={yf}
                    className="py-2 pl-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                  >
                    {formatMetricValue(
                      Number(pt[yf] ?? 0),
                      /rev|profit|cost|price|budget/i.test(yf) ? 'currency' : 'number'
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (widget.chartType === 'geo_map' || widget.chartType === 'filled_map') {
    const maxVal = Math.max(...points.map((p) => Number(p[primaryY] ?? 0)), 1);
    const regionCoords: Record<string, { cx: number; cy: number }> = {
      'North America': { cx: 140, cy: 95 },
      'Latin America': { cx: 195, cy: 185 },
      Europe: { cx: 315, cy: 82 },
      'Middle East': { cx: 365, cy: 118 },
      Africa: { cx: 325, cy: 165 },
      'Asia Pacific': { cx: 455, cy: 120 },
    };
    return (
      <div className="space-y-2">
        <svg viewBox="0 0 580 240" className="h-48 w-full rounded-xl bg-slate-950 border border-slate-800">
          <rect x="70" y="45" width="130" height="80" rx="12" fill="#1E293B" />
          <rect x="160" y="135" width="75" height="85" rx="12" fill="#1E293B" />
          <rect x="275" y="45" width="90" height="65" rx="10" fill="#1E293B" />
          <rect x="285" y="120" width="80" height="90" rx="12" fill="#1E293B" />
          <rect x="385" y="55" width="140" height="105" rx="14" fill="#1E293B" />
          {points.map((pt, idx) => {
            const val = Number(pt[primaryY] ?? 0);
            const r = 10 + (val / maxVal) * 22;
            const coords = regionCoords[pt.label] ?? {
              cx: 95 + (idx % 5) * 95,
              cy: 80 + Math.floor(idx / 5) * 75,
            };
            return (
              <g
                key={pt.label}
                onClick={() => onCrossFilter?.(widget.xField, pt.label)}
                className="cursor-pointer"
              >
                <circle
                  cx={coords.cx}
                  cy={coords.cy}
                  r={r + 4}
                  fill={colors[idx % colors.length]}
                  fillOpacity={0.22}
                />
                <circle
                  cx={coords.cx}
                  cy={coords.cy}
                  r={r}
                  fill={colors[idx % colors.length]}
                  fillOpacity={0.85}
                  stroke="#F8FAFC"
                  strokeWidth={1.5}
                />
                <text
                  x={coords.cx}
                  y={coords.cy + 3}
                  textAnchor="middle"
                  fontSize={9}
                  fill="#FFFFFF"
                  className="font-semibold"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          {points.slice(0, 6).map((p) => (
            <span key={p.label} className="font-mono">
              {p.label}: {fmt(Number(p[primaryY] ?? 0))}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (widget.chartType === 'heatmap') {
    const maxVal = Math.max(...points.map((p) => Number(p[primaryY] ?? 0)), 1);
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {points.slice(0, 12).map((p) => {
          const val = Number(p[primaryY] ?? 0);
          const intensity = Math.max(0.18, val / maxVal);
          return (
            <button
              key={p.label}
              onClick={() => onCrossFilter?.(widget.xField, p.label)}
              style={{ backgroundColor: `rgba(37, 99, 235, ${intensity})` }}
              className="rounded-lg p-3 text-left transition-transform hover:scale-[1.01]"
            >
              <div className={`text-xs font-medium ${intensity > 0.55 ? 'text-white' : 'text-slate-900 dark:text-slate-100'}`}>
                {p.label}
              </div>
              <div className={`mt-1 font-mono text-xs tabular-nums ${intensity > 0.55 ? 'text-blue-50' : 'text-slate-700 dark:text-slate-300'}`}>
                {fmt(val)}
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  if (widget.chartType === 'waterfall') {
    let running = 0;
    const wfData = points.slice(0, 10).map((p) => {
      const val = Number(p[primaryY] ?? 0);
      const start = running;
      running += val;
      return { label: p.label, base: start, delta: val };
    });
    return (
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={wfData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Bar dataKey="base" stackId="wf" fill="transparent" />
          <Bar dataKey="delta" stackId="wf" fill={colors[0]} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'decomposition' || widget.chartType === 'sankey' || widget.chartType === 'sunburst') {
    const total = points.reduce((s, p) => s + Number(p[primaryY] ?? 0), 0) || 1;
    return (
      <div className="space-y-2 py-1">
        <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-900 dark:bg-slate-800 dark:text-slate-100">
          Total {primaryY}: {fmt(total)}
        </div>
        <div className="space-y-1.5 pl-4 border-l border-slate-200 dark:border-slate-700">
          {points.slice(0, 7).map((p, idx) => {
            const val = Number(p[primaryY] ?? 0);
            const share = Math.round((val / total) * 100);
            return (
              <div
                key={p.label}
                onClick={() => onCrossFilter?.(widget.xField, p.label)}
                className="cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{p.label}</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {fmt(val)} ({share}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded"
                    style={{ width: `${share}%`, backgroundColor: colors[idx % colors.length] }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (widget.chartType === 'pie' || widget.chartType === 'donut') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie
            data={points}
            dataKey={primaryY}
            nameKey="label"
            innerRadius={widget.chartType === 'donut' ? 54 : 0}
            outerRadius={86}
            paddingAngle={2.5}
            onClick={(entry) => onCrossFilter?.(widget.xField, String(entry?.name ?? ''))}
          >
            {points.map((entry, idx) => (
              <Cell
                key={entry.label}
                fill={colors[idx % colors.length]}
                className="cursor-pointer"
              />
            ))}
          </Pie>
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
          {widget.showLegend !== false && <Legend wrapperStyle={{ fontSize: 11 }} />}
        </PieChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'line') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={points}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
          {widget.showLegend !== false && <Legend wrapperStyle={{ fontSize: 11 }} />}
          {yFields.map((yf, idx) => (
            <Line
              key={yf}
              type="monotone"
              dataKey={yf}
              stroke={colors[idx % colors.length]}
              strokeWidth={2.5}
              dot={{ r: 3, strokeWidth: 1.5 }}
              activeDot={{ r: 5 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'area') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={points}>
          <defs>
            {yFields.map((yf, idx) => (
              <linearGradient key={yf} id={`${gradId}_${idx}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={colors[idx % colors.length]} stopOpacity={0.38} />
                <stop offset="95%" stopColor={colors[idx % colors.length]} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
          {widget.showLegend !== false && <Legend wrapperStyle={{ fontSize: 11 }} />}
          {yFields.map((yf, idx) => (
            <Area
              key={yf}
              type="monotone"
              dataKey={yf}
              stroke={colors[idx % colors.length]}
              strokeWidth={2.2}
              fill={`url(#${gradId}_${idx})`}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'combo' || widget.chartType === 'pareto') {
    const lineKey = widget.chartType === 'pareto' ? 'cumulative_pct' : yFields[1] || primaryY;
    return (
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={points}>
          <defs>
            <linearGradient id={`${gradId}_combo`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colors[0]} stopOpacity={0.95} />
              <stop offset="100%" stopColor={colors[0]} stopOpacity={0.65} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          {widget.showLegend !== false && <Legend wrapperStyle={{ fontSize: 11 }} />}
          <Bar
            yAxisId="left"
            dataKey={primaryY}
            fill={`url(#${gradId}_combo)`}
            radius={[5, 5, 0, 0]}
            onClick={(entry) =>
              onCrossFilter?.(
                widget.xField,
                String((entry as { payload?: { label?: string } })?.payload?.label ?? '')
              )
            }
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey={lineKey}
            stroke={colors[2]}
            strokeWidth={2.2}
            dot={{ r: 2.5 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'scatter' || widget.chartType === 'bubble') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <ScatterChart>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis type="number" dataKey="x" name={widget.xField} tick={{ fontSize: 11 }} />
          <YAxis type="number" dataKey="y" name={primaryY} tick={{ fontSize: 11 }} />
          {widget.chartType === 'bubble' && <ZAxis type="number" dataKey="z" range={[40, 400]} />}
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ strokeDasharray: '3 3' }} />
          <Scatter name={widget.title} data={points} fill={colors[0]} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'radar') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <RadarChart data={points.slice(0, 8)}>
          <PolarGrid />
          <PolarAngleAxis dataKey="label" tick={{ fontSize: 10 }} />
          <Radar name={primaryY} dataKey={primaryY} stroke={colors[0]} fill={colors[0]} fillOpacity={0.35} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
        </RadarChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'funnel') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <FunnelChart>
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
          <Funnel dataKey={primaryY} data={points.slice(0, 6)} isAnimationActive={false}>
            <LabelList position="right" fill="#475569" stroke="none" dataKey="label" />
            {points.slice(0, 6).map((p, idx) => (
              <Cell key={p.label} fill={colors[idx % colors.length]} />
            ))}
          </Funnel>
        </FunnelChart>
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'treemap') {
    const treeData = points.slice(0, 12).map((p) => ({
      name: p.label,
      size: Math.max(1, Number(p[primaryY] ?? 0)),
    }));
    return (
      <ResponsiveContainer width="100%" height={240}>
        <Treemap data={treeData} dataKey="size" nameKey="name" stroke="#fff" fill={colors[0]} />
      </ResponsiveContainer>
    );
  }

  if (widget.chartType === 'bar' || widget.chartType === 'stacked_bar') {
    return (
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={points} layout="vertical">
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
          <XAxis type="number" tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="label" width={100} tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
          {widget.showLegend !== false && yFields.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
          {yFields.map((yf, idx) => (
            <Bar
              key={yf}
              dataKey={yf}
              stackId={widget.chartType === 'stacked_bar' ? 's' : undefined}
              fill={colors[idx % colors.length]}
              radius={[0, 5, 5, 0]}
              onClick={(entry) =>
                onCrossFilter?.(
                  widget.xField,
                  String((entry as { payload?: { label?: string } })?.payload?.label ?? '')
                )
              }
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={points}>
        <defs>
          {yFields.map((yf, idx) => (
            <linearGradient key={yf} id={`${gradId}_col_${idx}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colors[idx % colors.length]} stopOpacity={0.96} />
              <stop offset="100%" stopColor={colors[idx % colors.length]} stopOpacity={0.68} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fmt(Number(v ?? 0))} />
        {widget.showLegend !== false && yFields.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {yFields.map((yf, idx) => (
          <Bar
            key={yf}
            dataKey={yf}
            stackId={widget.chartType === 'stacked_100' ? 'pct' : undefined}
            fill={`url(#${gradId}_col_${idx})`}
            radius={[5, 5, 0, 0]}
            onClick={(entry) =>
              onCrossFilter?.(
                widget.xField,
                String((entry as { payload?: { label?: string } })?.payload?.label ?? '')
              )
            }
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
};
