import type { Dataset } from '../src/types/bi.ts';

export interface DescriptiveStatsResult {
  column: string;
  count: number;
  mean: number;
  median: number;
  stdDev: number;
  variance: number;
  min: number;
  q1: number;
  q3: number;
  iqr: number;
  max: number;
  skewness: number;
}

export function computeDescriptiveStats(dataset: Dataset): DescriptiveStatsResult[] {
  const numericCols = dataset.columns.filter(
    (c) => c.type === 'number' || c.type === 'integer'
  );
  const results: DescriptiveStatsResult[] = [];

  for (const col of numericCols) {
    const vals = dataset.rows
      .map((r) => Number(r[col.name]))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);

    if (vals.length === 0) continue;
    const n = vals.length;
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
    const stdDev = Math.sqrt(variance);
    const median = n % 2 === 0 ? (vals[n / 2 - 1] + vals[n / 2]) / 2 : vals[Math.floor(n / 2)];
    const q1 = vals[Math.floor(n * 0.25)];
    const q3 = vals[Math.floor(n * 0.75)];
    const iqr = q3 - q1;
    const skewness =
      stdDev > 0
        ? vals.reduce((a, b) => a + ((b - mean) / stdDev) ** 3, 0) / n
        : 0;

    results.push({
      column: col.name,
      count: n,
      mean: Number(mean.toFixed(4)),
      median: Number(median.toFixed(4)),
      stdDev: Number(stdDev.toFixed(4)),
      variance: Number(variance.toFixed(4)),
      min: vals[0],
      q1: Number(q1.toFixed(4)),
      q3: Number(q3.toFixed(4)),
      iqr: Number(iqr.toFixed(4)),
      max: vals[n - 1],
      skewness: Number(skewness.toFixed(4)),
    });
  }

  return results;
}

export function computeCorrelationMatrix(dataset: Dataset): {
  columns: string[];
  matrix: number[][];
} {
  const numCols = dataset.columns
    .filter((c) => c.type === 'number' || c.type === 'integer')
    .map((c) => c.name);

  const matrix: number[][] = [];
  for (let i = 0; i < numCols.length; i++) {
    const row: number[] = [];
    for (let j = 0; j < numCols.length; j++) {
      if (i === j) {
        row.push(1);
        continue;
      }
      const pairs: Array<[number, number]> = [];
      for (const r of dataset.rows) {
        const x = Number(r[numCols[i]]);
        const y = Number(r[numCols[j]]);
        if (Number.isFinite(x) && Number.isFinite(y)) pairs.push([x, y]);
      }
      if (pairs.length < 2) {
        row.push(0);
        continue;
      }
      const mx = pairs.reduce((a, p) => a + p[0], 0) / pairs.length;
      const my = pairs.reduce((a, p) => a + p[1], 0) / pairs.length;
      let num = 0;
      let dx = 0;
      let dy = 0;
      for (const [x, y] of pairs) {
        num += (x - mx) * (y - my);
        dx += (x - mx) ** 2;
        dy += (y - my) ** 2;
      }
      const denom = Math.sqrt(dx * dy);
      row.push(denom > 0 ? Number((num / denom).toFixed(4)) : 0);
    }
    matrix.push(row);
  }
  return { columns: numCols, matrix };
}

export function computeLinearRegression(
  dataset: Dataset,
  xCol: string,
  yCol: string
) {
  const points: Array<{ x: number; y: number }> = [];
  for (const r of dataset.rows) {
    const x = Number(r[xCol]);
    const y = Number(r[yCol]);
    if (Number.isFinite(x) && Number.isFinite(y)) points.push({ x, y });
  }
  if (points.length < 2) {
    throw new Error('At least 2 numeric pairs are required for regression.');
  }

  const n = points.length;
  const mx = points.reduce((a, p) => a + p.x, 0) / n;
  const my = points.reduce((a, p) => a + p.y, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }

  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;

  let ssTot = 0;
  let ssRes = 0;
  for (const p of points) {
    const pred = slope * p.x + intercept;
    ssTot += (p.y - my) ** 2;
    ssRes += (p.y - pred) ** 2;
  }

  const rSquared = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  const rmse = Math.sqrt(ssRes / n);

  const samplePoints = points.slice(0, 120).map((p) => ({
    x: p.x,
    y: p.y,
    predicted: Number((slope * p.x + intercept).toFixed(4)),
  }));

  return {
    xCol,
    yCol,
    n,
    slope: Number(slope.toFixed(4)),
    intercept: Number(intercept.toFixed(4)),
    rSquared: Number(rSquared.toFixed(4)),
    rmse: Number(rmse.toFixed(4)),
    points: samplePoints,
  };
}

export function computeTimeSeriesForecast(
  dataset: Dataset,
  dateCol: string,
  valueCol: string,
  horizonMonths = 6
) {
  const monthlyMap = new Map<string, number>();
  for (const r of dataset.rows) {
    const dStr = String(r[dateCol] ?? '');
    const val = Number(r[valueCol]);
    if (!dStr || !Number.isFinite(val)) continue;
    const ym = dStr.slice(0, 7);
    monthlyMap.set(ym, (monthlyMap.get(ym) ?? 0) + val);
  }

  const sorted = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, actual]) => ({ period, actual: Number(actual.toFixed(2)) }));

  if (sorted.length < 3) {
    throw new Error('At least 3 historical time periods are required for forecasting.');
  }

  const n = sorted.length;
  const xs = sorted.map((_, idx) => idx);
  const ys = sorted.map((s) => s.actual);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;

  // Residual std dev for confidence interval
  const residuals = ys.map((y, i) => y - (slope * i + intercept));
  const resStd = Math.sqrt(
    residuals.reduce((a, r) => a + r ** 2, 0) / Math.max(1, n - 2)
  );

  // Additive seasonal adjustment by month-of-year if >= 12 periods
  const seasonalOffsets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const m = Number(sorted[i].period.slice(5, 7)) || (i % 12) + 1;
    const list = seasonalOffsets.get(m) ?? [];
    list.push(residuals[i]);
    seasonalOffsets.set(m, list);
  }

  const series: Array<{
    period: string;
    actual?: number;
    forecast: number;
    lowerBound?: number;
    upperBound?: number;
  }> = sorted.map((s, idx) => ({
    period: s.period,
    actual: s.actual,
    forecast: Number((slope * idx + intercept).toFixed(2)),
  }));

  const lastPeriod = sorted[sorted.length - 1].period;
  let curYear = Number(lastPeriod.slice(0, 4)) || 2026;
  let curMonth = Number(lastPeriod.slice(5, 7)) || 1;

  for (let h = 1; h <= horizonMonths; h++) {
    curMonth++;
    if (curMonth > 12) {
      curMonth = 1;
      curYear++;
    }
    const nextPeriod = `${curYear}-${String(curMonth).padStart(2, '0')}`;
    const idx = n - 1 + h;
    const monthOffsets = seasonalOffsets.get(curMonth) ?? [0];
    const seasonal =
      n >= 12
        ? monthOffsets.reduce((a, b) => a + b, 0) / monthOffsets.length
        : 0;
    const pred = Math.max(0, slope * idx + intercept + seasonal * 0.5);
    const margin = 1.96 * resStd * Math.sqrt(1 + h / n);

    series.push({
      period: nextPeriod,
      forecast: Number(pred.toFixed(2)),
      lowerBound: Number(Math.max(0, pred - margin).toFixed(2)),
      upperBound: Number((pred + margin).toFixed(2)),
    });
  }

  return {
    dateCol,
    valueCol,
    trendSlopePerPeriod: Number(slope.toFixed(2)),
    residualStdDev: Number(resStd.toFixed(2)),
    series,
  };
}

export function computeParetoAbc(
  dataset: Dataset,
  categoryCol: string,
  valueCol: string
) {
  const agg = new Map<string, number>();
  for (const r of dataset.rows) {
    const key = String(r[categoryCol] ?? 'Unknown');
    const val = Number(r[valueCol] ?? 0);
    if (Number.isFinite(val)) {
      agg.set(key, (agg.get(key) ?? 0) + val);
    }
  }

  const sorted = Array.from(agg.entries())
    .map(([label, value]) => ({ label, value: Number(value.toFixed(2)) }))
    .sort((a, b) => b.value - a.value);

  const total = sorted.reduce((a, b) => a + b.value, 0);
  let cumulative = 0;
  return sorted.map((item) => {
    cumulative += item.value;
    const sharePct = total > 0 ? Number(((item.value / total) * 100).toFixed(2)) : 0;
    const cumulativePct = total > 0 ? Number(((cumulative / total) * 100).toFixed(2)) : 0;
    const abcClass = cumulativePct <= 80 ? 'A' : cumulativePct <= 95 ? 'B' : 'C';
    return {
      ...item,
      sharePct,
      cumulativePct,
      abcClass,
    };
  });
}

export function detectOutliers(dataset: Dataset, colName: string) {
  const values: Array<{ rowIndex: number; row: Record<string, unknown>; value: number }> = [];
  dataset.rows.forEach((r, idx) => {
    const v = Number(r[colName]);
    if (Number.isFinite(v)) values.push({ rowIndex: idx + 1, row: r, value: v });
  });

  if (values.length < 4) return { mean: 0, stdDev: 0, lowerFence: 0, upperFence: 0, outliers: [] };

  const sorted = [...values].sort((a, b) => a.value - b.value);
  const q1 = sorted[Math.floor(sorted.length * 0.25)].value;
  const q3 = sorted[Math.floor(sorted.length * 0.75)].value;
  const iqr = q3 - q1;
  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;

  const mean = values.reduce((a, v) => a + v.value, 0) / values.length;
  const stdDev = Math.sqrt(
    values.reduce((a, v) => a + (v.value - mean) ** 2, 0) / values.length
  );

  const outliers = values
    .map((v) => {
      const zScore = stdDev > 0 ? (v.value - mean) / stdDev : 0;
      const isIqrOutlier = v.value < lowerFence || v.value > upperFence;
      return { ...v, zScore: Number(zScore.toFixed(2)), isIqrOutlier };
    })
    .filter((v) => Math.abs(v.zScore) >= 2.0 || v.isIqrOutlier)
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore))
    .slice(0, 40);

  return {
    mean: Number(mean.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
    lowerFence: Number(lowerFence.toFixed(2)),
    upperFence: Number(upperFence.toFixed(2)),
    outliers,
  };
}

export function computeKMeansClusters(
  dataset: Dataset,
  featureX: string,
  featureY: string,
  k = 3
) {
  const pts: Array<{ label: string; x: number; y: number }> = [];
  const labelCol = dataset.columns.find((c) => c.type === 'string')?.name || dataset.columns[0]?.name;

  for (const r of dataset.rows) {
    const x = Number(r[featureX]);
    const y = Number(r[featureY]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ label: String(r[labelCol] ?? ''), x, y });
    }
  }

  if (pts.length < k) {
    throw new Error(`Need at least ${k} valid points for K-Means clustering.`);
  }

  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x)) || 1;
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y)) || 1;
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const norm = pts.map((p) => ({
    nx: (p.x - minX) / spanX,
    ny: (p.y - minY) / spanY,
  }));

  let centroids = Array.from({ length: k }, (_, i) => {
    const idx = Math.floor((i * norm.length) / k);
    return { nx: norm[idx].nx, ny: norm[idx].ny };
  });

  let assignments = new Array<number>(pts.length).fill(0);
  for (let iter = 0; iter < 15; iter++) {
    assignments = norm.map((p) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (p.nx - centroids[c].nx) ** 2 + (p.ny - centroids[c].ny) ** 2;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      return bestIdx;
    });

    const nextCentroids = Array.from({ length: k }, () => ({ sx: 0, sy: 0, cnt: 0 }));
    assignments.forEach((cIdx, i) => {
      nextCentroids[cIdx].sx += norm[i].nx;
      nextCentroids[cIdx].sy += norm[i].ny;
      nextCentroids[cIdx].cnt++;
    });

    centroids = nextCentroids.map((nc, i) =>
      nc.cnt > 0
        ? { nx: nc.sx / nc.cnt, ny: nc.sy / nc.cnt }
        : centroids[i]
    );
  }

  return pts.map((p, i) => ({
    ...p,
    cluster: `Cluster ${assignments[i] + 1}`,
    clusterId: assignments[i],
  }));
}
