import type {
  AggregationType,
  DashboardSlicer,
  DashboardWidget,
  DataRow,
  Dataset,
  Project,
} from '../types/bi';

export interface AggregatedPoint {
  label: string;
  [key: string]: string | number;
}

export function applySlicersAndCrossFilter(
  rows: DataRow[],
  dataset: Dataset,
  slicers: DashboardSlicer[],
  crossFilter: { datasetId: string; field: string; value: string } | null
): DataRow[] {
  let filtered = rows;

  for (const slc of slicers) {
    if (slc.datasetId === dataset.id && slc.selectedValues.length > 0) {
      const allowed = new Set(slc.selectedValues);
      filtered = filtered.filter((r) => allowed.has(String(r[slc.field] ?? '')));
    }
  }

  if (crossFilter && crossFilter.datasetId === dataset.id) {
    filtered = filtered.filter(
      (r) => String(r[crossFilter.field] ?? '') === crossFilter.value
    );
  } else if (crossFilter && dataset.columns.some((c) => c.name === crossFilter.field)) {
    filtered = filtered.filter(
      (r) => String(r[crossFilter.field] ?? '') === crossFilter.value
    );
  }

  return filtered;
}

function aggregateValues(values: unknown[], agg: AggregationType): number {
  if (agg === 'count') return values.length;
  if (agg === 'distinct') return new Set(values.filter((v) => v !== null && v !== undefined).map(String)).size;
  const nums = values.map(Number).filter(Number.isFinite);
  if (nums.length === 0) return 0;
  if (agg === 'sum') return Number(nums.reduce((a, b) => a + b, 0).toFixed(2));
  if (agg === 'avg') return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
  if (agg === 'min') return Math.min(...nums);
  if (agg === 'max') return Math.max(...nums);
  return 0;
}

export function computeWidgetData(
  project: Project,
  widget: DashboardWidget,
  slicers: DashboardSlicer[],
  crossFilter: { datasetId: string; field: string; value: string } | null
): {
  points: AggregatedPoint[];
  kpiValue: number;
  yFields: string[];
  dataset?: Dataset;
} {
  const ds = project.datasets.find((d) => d.id === widget.datasetId) ?? project.datasets[0];
  if (!ds) return { points: [], kpiValue: 0, yFields: [] };

  const rows = applySlicersAndCrossFilter(ds.rows, ds, slicers, crossFilter);
  const yFields = widget.yFields.length > 0 ? widget.yFields : [ds.columns[0]?.name || ''];

  // Scalar KPI
  if (widget.chartType === 'kpi' || widget.chartType === 'gauge' || widget.chartType === 'bullet') {
    const primaryField = yFields[0];
    const kpiValue = aggregateValues(
      rows.map((r) => r[primaryField]),
      widget.aggregation
    );
    return { points: [], kpiValue, yFields, dataset: ds };
  }

  // Scatter / Bubble raw point pairs
  if (widget.chartType === 'scatter' || widget.chartType === 'bubble') {
    const xCol = widget.xField;
    const yCol = yFields[0];
    const zCol = yFields[1];
    const points: AggregatedPoint[] = rows
      .filter((r) => Number.isFinite(Number(r[xCol])) && Number.isFinite(Number(r[yCol])))
      .slice(0, 120)
      .map((r, i) => ({
        label: String(r[ds.columns.find((c) => c.type === 'string')?.name || xCol] ?? `#${i + 1}`),
        x: Number(r[xCol]),
        y: Number(r[yCol]),
        z: zCol && Number.isFinite(Number(r[zCol])) ? Number(r[zCol]) : 10,
      }));
    return { points, kpiValue: points.length, yFields: ['y'], dataset: ds };
  }

  // Histogram binning
  if (widget.chartType === 'histogram') {
    const field = yFields[0] || widget.xField;
    const nums = rows.map((r) => Number(r[field])).filter(Number.isFinite);
    if (nums.length === 0) return { points: [], kpiValue: 0, yFields: ['frequency'], dataset: ds };
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const bins = 8;
    const step = (max - min) / bins || 1;
    const counts = new Array<number>(bins).fill(0);
    for (const n of nums) {
      const idx = Math.min(bins - 1, Math.floor((n - min) / step));
      counts[idx]++;
    }
    const points: AggregatedPoint[] = counts.map((c, i) => ({
      label: `${Math.round(min + i * step)}–${Math.round(min + (i + 1) * step)}`,
      frequency: c,
    }));
    return { points, kpiValue: nums.length, yFields: ['frequency'], dataset: ds };
  }

  // Group by xField (auto-bucketing dates to YYYY-MM if > 31 distinct dates)
  const isDateCol = ds.columns.find((c) => c.name === widget.xField)?.type === 'date';
  const distinctRawDates = isDateCol
    ? new Set(rows.map((r) => String(r[widget.xField] ?? ''))).size
    : 0;
  const bucketByMonth = isDateCol && distinctRawDates > 24;

  const grouped = new Map<string, DataRow[]>();
  for (const r of rows) {
    const rawKey = String(r[widget.xField] ?? 'Unknown');
    const key = bucketByMonth ? rawKey.slice(0, 7) : rawKey;
    const list = grouped.get(key) ?? [];
    list.push(r);
    grouped.set(key, list);
  }

  let points: AggregatedPoint[] = Array.from(grouped.entries()).map(([label, grpRows]) => {
    const pt: AggregatedPoint = { label };
    for (const yf of yFields) {
      pt[yf] = aggregateValues(
        grpRows.map((r) => r[yf]),
        widget.aggregation
      );
    }
    return pt;
  });

  // Sort
  const primaryY = yFields[0];
  if (widget.sortBy === 'value_desc') {
    points.sort((a, b) => Number(b[primaryY] ?? 0) - Number(a[primaryY] ?? 0));
  } else if (widget.sortBy === 'value_asc') {
    points.sort((a, b) => Number(a[primaryY] ?? 0) - Number(b[primaryY] ?? 0));
  } else if (widget.sortBy === 'label_asc') {
    points.sort((a, b) => a.label.localeCompare(b.label));
  } else if (widget.sortBy === 'label_desc') {
    points.sort((a, b) => b.label.localeCompare(a.label));
  }

  if (widget.limit && widget.limit > 0) {
    points = points.slice(0, widget.limit);
  } else if (points.length > 36 && !bucketByMonth) {
    points = points.slice(0, 36);
  }

  // Pareto cumulative %
  if (widget.chartType === 'pareto') {
    points.sort((a, b) => Number(b[primaryY] ?? 0) - Number(a[primaryY] ?? 0));
    const total = points.reduce((s, p) => s + Number(p[primaryY] ?? 0), 0);
    let cum = 0;
    points = points.map((p) => {
      cum += Number(p[primaryY] ?? 0);
      return {
        ...p,
        cumulative_pct: total > 0 ? Number(((cum / total) * 100).toFixed(1)) : 0,
      };
    });
  }

  // 100% stacked normalization
  if (widget.chartType === 'stacked_100' && yFields.length > 1) {
    points = points.map((p) => {
      const rowTotal = yFields.reduce((s, yf) => s + Math.max(0, Number(p[yf] ?? 0)), 0);
      const next: AggregatedPoint = { label: p.label };
      for (const yf of yFields) {
        next[yf] = rowTotal > 0 ? Number(((Number(p[yf] ?? 0) / rowTotal) * 100).toFixed(1)) : 0;
      }
      return next;
    });
  }

  const totalKpi = aggregateValues(
    rows.map((r) => r[primaryY]),
    widget.aggregation
  );

  return { points, kpiValue: totalKpi, yFields, dataset: ds };
}
