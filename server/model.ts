import crypto from 'crypto';
import type {
  Dataset,
  Project,
  Relationship,
} from '../src/types/bi.ts';
import { profileDataset } from './profiler.ts';

export interface ModelValidationReport {
  hasCircularDependencies: boolean;
  cycles: string[][];
  ambiguousPaths: string[];
  orphanTables: string[];
  tableRoles: Array<{ tableName: string; recommendedRole: 'fact' | 'dimension'; reason: string }>;
  suggestedRelationships: Relationship[];
  recommendDateDimension: boolean;
  dateRange?: { min: string; max: string };
}

export function validateAndRecommendModel(project: Project): ModelValidationReport {
  const activeRels = project.relationships.filter((r) => r.active);
  const adj = new Map<string, Set<string>>();

  for (const ds of project.datasets) {
    adj.set(ds.tableName, new Set());
  }

  for (const r of activeRels) {
    if (!adj.has(r.fromTable)) adj.set(r.fromTable, new Set());
    if (!adj.has(r.toTable)) adj.set(r.toTable, new Set());
    adj.get(r.fromTable)!.add(r.toTable);
    if (r.crossFilterDirection === 'both') {
      adj.get(r.toTable)!.add(r.fromTable);
    }
  }

  // Detect cycles in directed filter propagation graph
  const visited = new Set<string>();
  const stack = new Set<string>();
  const cycles: string[][] = [];

  function dfs(node: string, pathArr: string[]) {
    visited.add(node);
    stack.add(node);
    for (const nbr of adj.get(node) ?? []) {
      if (!visited.has(nbr)) {
        dfs(nbr, [...pathArr, nbr]);
      } else if (stack.has(nbr)) {
        const idx = pathArr.indexOf(nbr);
        cycles.push(pathArr.slice(Math.max(0, idx)).concat(nbr));
      }
    }
    stack.delete(node);
  }

  for (const t of adj.keys()) {
    if (!visited.has(t)) dfs(t, [t]);
  }

  // Detect multiple active relationships between same pair of tables
  const pairCounts = new Map<string, number>();
  const ambiguousPaths: string[] = [];
  for (const r of activeRels) {
    const pair = [r.fromTable, r.toTable].sort().join(' <-> ');
    pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);
  }
  for (const [pair, cnt] of pairCounts.entries()) {
    if (cnt > 1) {
      ambiguousPaths.push(`Multiple active relationships between ${pair}`);
    }
  }

  // Orphan tables
  const connected = new Set<string>();
  for (const r of activeRels) {
    connected.add(r.fromTable);
    connected.add(r.toTable);
  }
  const orphanTables = project.datasets
    .map((d) => d.tableName)
    .filter((t) => project.datasets.length > 1 && !connected.has(t));

  // Recommend Fact vs Dimension roles
  const tableRoles = project.datasets.map((ds) => {
    const numericCols = ds.columns.filter((c) => c.type === 'number' || c.type === 'integer').length;
    const dateCols = ds.columns.filter((c) => c.type === 'date').length;
    const pkCount = ds.profile.columns.filter((c) => c.isPrimaryKeyCandidate).length;
    const isFact = (dateCols > 0 && numericCols >= 2) || ds.rowCount > 100 || (pkCount === 0 && numericCols >= 2);
    return {
      tableName: ds.tableName,
      recommendedRole: (isFact ? 'fact' : 'dimension') as 'fact' | 'dimension',
      reason: isFact
        ? `Contains ${numericCols} numeric measures${dateCols > 0 ? ' and date keys' : ''} (${ds.rowCount} rows).`
        : `Has ${pkCount > 0 ? 'unique key candidate(s)' : 'descriptive attributes'} (${ds.rowCount} rows).`,
    };
  });

  // Recommend matching relationships based on column name & value overlap
  const existingKeys = new Set(
    project.relationships.map((r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`)
  );
  const reverseKeys = new Set(
    project.relationships.map((r) => `${r.toTable}.${r.toColumn}->${r.fromTable}.${r.fromColumn}`)
  );

  const suggestedRelationships: Relationship[] = [];
  for (let i = 0; i < project.datasets.length; i++) {
    for (let j = i + 1; j < project.datasets.length; j++) {
      const dsA = project.datasets[i];
      const dsB = project.datasets[j];
      for (const colA of dsA.columns) {
        for (const colB of dsB.columns) {
          const nameMatch =
            colA.name.toLowerCase() === colB.name.toLowerCase() &&
            (colA.name.toLowerCase().endsWith('_id') ||
              colA.name.toLowerCase() === 'id' ||
              colA.name.toLowerCase().endsWith('_key') ||
              colA.name.toLowerCase().includes('code'));

          if (!nameMatch) continue;

          const sig1 = `${dsA.tableName}.${colA.name}->${dsB.tableName}.${colB.name}`;
          const sig2 = `${dsB.tableName}.${colB.name}->${dsA.tableName}.${colA.name}`;
          if (existingKeys.has(sig1) || reverseKeys.has(sig1)) continue;

          const setA = new Set(dsA.rows.map((r) => String(r[colA.name] ?? '')).filter(Boolean));
          const setB = new Set(dsB.rows.map((r) => String(r[colB.name] ?? '')).filter(Boolean));
          if (setA.size === 0 || setB.size === 0) continue;

          let overlap = 0;
          for (const v of setA) {
            if (setB.has(v)) overlap++;
          }
          const overlapRatio = overlap / Math.min(setA.size, setB.size);
          if (overlapRatio < 0.3) continue;

          const aUnique = setA.size === dsA.rows.length;
          const bUnique = setB.size === dsB.rows.length;

          let fromTable = dsA.tableName;
          let fromColumn = colA.name;
          let toTable = dsB.tableName;
          let toColumn = colB.name;
          let cardinality: Relationship['cardinality'] = 'N:M';

          if (aUnique && bUnique) {
            cardinality = '1:1';
          } else if (bUnique && !aUnique) {
            cardinality = 'N:1';
          } else if (aUnique && !bUnique) {
            fromTable = dsB.tableName;
            fromColumn = colB.name;
            toTable = dsA.tableName;
            toColumn = colA.name;
            cardinality = 'N:1';
          }

          suggestedRelationships.push({
            id: `rel_rec_${crypto.randomBytes(4).toString('hex')}`,
            fromTable,
            fromColumn,
            toTable,
            toColumn,
            cardinality,
            crossFilterDirection: 'single',
            active: true,
            isAiRecommended: true,
            confidence: Number(overlapRatio.toFixed(2)),
            reason: `${Math.round(overlapRatio * 100)}% key overlap on "${colA.name}"`,
          });
        }
      }
    }
  }

  // Date dimension check
  const hasDimDate = project.datasets.some((d) => d.tableName === 'dim_date');
  const allDates: string[] = [];
  for (const ds of project.datasets) {
    for (const col of ds.columns) {
      if (col.type === 'date') {
        for (const r of ds.rows) {
          const val = r[col.name];
          if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) {
            allDates.push(val.slice(0, 10));
          }
        }
      }
    }
  }
  allDates.sort();

  return {
    hasCircularDependencies: cycles.length > 0,
    cycles,
    ambiguousPaths,
    orphanTables,
    tableRoles,
    suggestedRelationships,
    recommendDateDimension: !hasDimDate && allDates.length > 0,
    dateRange: allDates.length > 0 ? { min: allDates[0], max: allDates[allDates.length - 1] } : undefined,
  };
}

export function generateDateDimensionDataset(minDate: string, maxDate: string): Dataset {
  const start = new Date(`${minDate}T00:00:00Z`);
  const end = new Date(`${maxDate}T00:00:00Z`);
  const rows: Array<Record<string, string | number | boolean | null>> = [];

  const cur = new Date(start);
  let safety = 0;
  while (cur <= end && safety < 3660) {
    safety++;
    const iso = cur.toISOString().slice(0, 10);
    const year = cur.getUTCFullYear();
    const monthNum = cur.getUTCMonth() + 1;
    const quarter = `Q${Math.floor((monthNum - 1) / 3) + 1}`;
    const monthName = cur.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const weekday = cur.toLocaleString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const isWeekend = cur.getUTCDay() === 0 || cur.getUTCDay() === 6;

    rows.push({
      date_key: iso,
      year,
      quarter,
      year_quarter: `${year}-${quarter}`,
      month_num: monthNum,
      month_name: monthName,
      year_month: iso.slice(0, 7),
      day_of_month: cur.getUTCDate(),
      weekday,
      is_weekend: isWeekend,
    });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  const columns: Dataset['columns'] = [
    { name: 'date_key', type: 'date' },
    { name: 'year', type: 'integer' },
    { name: 'quarter', type: 'string' },
    { name: 'year_quarter', type: 'string' },
    { name: 'month_num', type: 'integer' },
    { name: 'month_name', type: 'string' },
    { name: 'year_month', type: 'string' },
    { name: 'day_of_month', type: 'integer' },
    { name: 'weekday', type: 'string' },
    { name: 'is_weekend', type: 'boolean' },
  ];

  const now = new Date().toISOString();
  return {
    id: `ds_dim_date_${crypto.randomBytes(3).toString('hex')}`,
    name: 'Date Dimension',
    tableName: 'dim_date',
    sourceType: 'generated',
    role: 'dimension',
    primaryKey: ['date_key'],
    columns,
    rows,
    rowCount: rows.length,
    profile: profileDataset(columns, rows),
    transforms: [],
    undoSnapshots: [],
    redoSnapshots: [],
    lineage: {
      sourceType: 'Generated Star-Schema Dimension',
      importedAt: now,
      importedBy: 'Model Designer',
      refreshHistory: [
        {
          timestamp: now,
          rowsLoaded: rows.length,
          mode: 'full',
          note: `Generated calendar from ${minDate} to ${maxDate}`,
        },
      ],
    },
    createdAt: now,
    updatedAt: now,
  };
}
