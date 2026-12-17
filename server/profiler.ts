import type {
  ColumnDataType,
  ColumnProfile,
  DataRow,
  DatasetQualityReport,
} from '../src/types/bi.ts';

export function sanitizeIdentifier(raw: string, fallback = 'col'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function isValidIsoOrDateString(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || /^\d+$/.test(trimmed)) return false;
  // Common date patterns: YYYY-MM-DD, MM/DD/YYYY, ISO timestamps
  if (
    !/^\d{4}-\d{2}-\d{2}/.test(trimmed) &&
    !/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(trimmed) &&
    !/^[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}/.test(trimmed)
  ) {
    return false;
  }
  const parsed = Date.parse(trimmed);
  return !Number.isNaN(parsed);
}

export function inferColumnType(values: unknown[]): ColumnDataType {
  const nonNull = values.filter(
    (v) => v !== null && v !== undefined && String(v).trim() !== ''
  );
  if (nonNull.length === 0) return 'string';

  let allBool = true;
  let allInt = true;
  let allNum = true;
  let allDate = true;

  for (const v of nonNull.slice(0, 500)) {
    const str = String(v).trim();
    const lower = str.toLowerCase();

    if (
      typeof v !== 'boolean' &&
      !['true', 'false', 'yes', 'no'].includes(lower)
    ) {
      allBool = false;
    }

    const num = typeof v === 'number' ? v : Number(str.replace(/[$,%]/g, ''));
    if (str === '' || Number.isNaN(num) || !Number.isFinite(num)) {
      allNum = false;
      allInt = false;
    } else if (!Number.isInteger(num)) {
      allInt = false;
    }

    if (!(v instanceof Date) && !isValidIsoOrDateString(str)) {
      allDate = false;
    }
  }

  if (allBool) return 'boolean';
  if (allInt) return 'integer';
  if (allNum) return 'number';
  if (allDate) return 'date';
  return 'string';
}

export function coerceValue(
  val: unknown,
  targetType: ColumnDataType
): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;

  if (targetType === 'boolean') {
    if (typeof val === 'boolean') return val;
    const lower = String(val).trim().toLowerCase();
    if (['true', '1', 'yes'].includes(lower)) return true;
    if (['false', '0', 'no'].includes(lower)) return false;
    return null;
  }

  if (targetType === 'integer') {
    const num =
      typeof val === 'number'
        ? val
        : Number(String(val).replace(/[$,%\s,]/g, ''));
    return Number.isFinite(num) ? Math.round(num) : null;
  }

  if (targetType === 'number') {
    const num =
      typeof val === 'number'
        ? val
        : Number(String(val).replace(/[$,%\s,]/g, ''));
    return Number.isFinite(num) ? Number(num.toFixed(6)) : null;
  }

  if (targetType === 'date') {
    const d = val instanceof Date ? val : new Date(String(val).trim());
    if (Number.isNaN(d.getTime())) return String(val).trim();
    return d.toISOString().slice(0, 10);
  }

  return String(val);
}

export function normalizeRowsAndColumns(
  rawRows: Record<string, unknown>[],
  explicitTypes?: Record<string, ColumnDataType>
): { columns: Array<{ name: string; type: ColumnDataType }>; rows: DataRow[] } {
  if (!rawRows || rawRows.length === 0) {
    return { columns: [], rows: [] };
  }

  const keySet = new Set<string>();
  for (const r of rawRows.slice(0, 250)) {
    if (r && typeof r === 'object') {
      for (const k of Object.keys(r)) {
        keySet.add(k);
      }
    }
  }

  const rawKeys = Array.from(keySet);
  const usedNames = new Set<string>();
  const keyMap = new Map<string, string>();
  for (const k of rawKeys) {
    let base = sanitizeIdentifier(k, 'column');
    let candidate = base;
    let idx = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_${idx++}`;
    }
    usedNames.add(candidate);
    keyMap.set(k, candidate);
  }

  const columns: Array<{ name: string; type: ColumnDataType }> = rawKeys.map(
    (rk) => {
      const colName = keyMap.get(rk)!;
      const sampleVals = rawRows.slice(0, 500).map((r) => r?.[rk]);
      const inferred = explicitTypes?.[colName] ?? inferColumnType(sampleVals);
      return { name: colName, type: inferred };
    }
  );

  const rows: DataRow[] = rawRows.map((r) => {
    const obj: DataRow = {};
    for (const rk of rawKeys) {
      const colName = keyMap.get(rk)!;
      const colDef = columns.find((c) => c.name === colName)!;
      obj[colName] = coerceValue(r?.[rk], colDef.type);
    }
    return obj;
  });

  return { columns, rows };
}

export function profileDataset(
  columns: Array<{ name: string; type: ColumnDataType }>,
  rows: DataRow[]
): DatasetQualityReport {
  const rowCount = rows.length;
  const seenRowKeys = new Set<string>();
  let duplicateRows = 0;

  for (const row of rows) {
    const sig = JSON.stringify(row);
    if (seenRowKeys.has(sig)) {
      duplicateRows++;
    } else {
      seenRowKeys.add(sig);
    }
  }

  let totalMissingCells = 0;
  const colProfiles: ColumnProfile[] = columns.map((col) => {
    let nullCount = 0;
    const freq = new Map<string, number>();
    const nums: number[] = [];
    const dates: string[] = [];
    const sampleValues: Array<string | number | boolean | null> = [];

    for (const r of rows) {
      const v = r[col.name];
      if (v === null || v === undefined || v === '') {
        nullCount++;
        totalMissingCells++;
      } else {
        if (sampleValues.length < 5) sampleValues.push(v);
        const key = String(v);
        freq.set(key, (freq.get(key) ?? 0) + 1);
        if (col.type === 'number' || col.type === 'integer') {
          const n = Number(v);
          if (Number.isFinite(n)) nums.push(n);
        } else if (col.type === 'date') {
          dates.push(String(v));
        }
      }
    }

    const distinctCount = freq.size;
    const nullPercent =
      rowCount > 0 ? Number(((nullCount / rowCount) * 100).toFixed(2)) : 0;

    let min: number | string | null = null;
    let max: number | string | null = null;
    let mean: number | null = null;
    let median: number | null = null;
    let stdDev: number | null = null;

    if (nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      min = sorted[0];
      max = sorted[sorted.length - 1];
      const sum = sorted.reduce((acc, x) => acc + x, 0);
      mean = Number((sum / sorted.length).toFixed(4));
      const mid = Math.floor(sorted.length / 2);
      median =
        sorted.length % 2 === 0
          ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(4))
          : sorted[mid];
      const variance =
        sorted.reduce((acc, x) => acc + (x - mean!) ** 2, 0) / sorted.length;
      stdDev = Number(Math.sqrt(variance).toFixed(4));
    } else if (dates.length > 0) {
      const sorted = [...dates].sort();
      min = sorted[0];
      max = sorted[sorted.length - 1];
    }

    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([value, count]) => ({ value, count }));

    const isPrimaryKeyCandidate =
      rowCount > 0 &&
      nullCount === 0 &&
      distinctCount === rowCount &&
      (col.type === 'integer' || col.type === 'string');

    return {
      name: col.name,
      type: col.type,
      nullable: nullCount > 0,
      nullCount,
      nullPercent,
      distinctCount,
      min,
      max,
      mean,
      median,
      stdDev,
      topValues,
      sampleValues,
      isPrimaryKeyCandidate,
    };
  });

  const totalCells = rowCount * Math.max(columns.length, 1);
  const completenessPercent =
    totalCells > 0
      ? Number((((totalCells - totalMissingCells) / totalCells) * 100).toFixed(2))
      : 100;

  return {
    rowCount,
    columnCount: columns.length,
    duplicateRows,
    totalMissingCells,
    completenessPercent,
    columns: colProfiles,
  };
}
