import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ColumnDataType,
  DataRow,
  Dataset,
  Project,
  TransformStep,
  TransformType,
} from '../src/types/bi.ts';
import {
  coerceValue,
  inferColumnType,
  profileDataset,
  sanitizeIdentifier,
} from './profiler.ts';

function evaluateSafeExpression(expr: string, row: DataRow): string | number | boolean | null {
  // Replace [col_name] or bare column identifiers safely without eval/Function injection risk
  // Parse simple arithmetic (+, -, *, /), string concat (&), or numeric literals
  const replaced = expr.replace(/\[([^\]]+)\]/g, (_, col) => {
    const val = row[col.trim()];
    if (val === null || val === undefined) return '0';
    if (typeof val === 'number') return String(val);
    return JSON.stringify(String(val));
  });

  // Allow only numbers, operators, parentheses, spaces, quoted strings, and comparisons
  const tokens = replaced.match(/"[^"]*"|'[^']*'|\d+(?:\.\d+)?|[+\-*/()><=!&|.]+|\b(?:true|false)\b/gi);
  if (!tokens) return null;

  // Safe arithmetic evaluator for numeric expressions
  const cleanArithmetic = replaced.replace(/\s+/g, '');
  if (/^[0-9+\-*/().]+$/.test(cleanArithmetic)) {
    try {
      const fn = new Function(`"use strict"; return (${cleanArithmetic});`);
      const res = fn();
      return typeof res === 'number' && Number.isFinite(res)
        ? Number(res.toFixed(6))
        : null;
    } catch {
      return null;
    }
  }

  // String concatenation with & or +
  if (expr.includes('&')) {
    return expr
      .split('&')
      .map((part) => {
        const p = part.trim();
        const colMatch = p.match(/^\[([^\]]+)\]$/);
        if (colMatch) return String(row[colMatch[1].trim()] ?? '');
        if ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'"))) {
          return p.slice(1, -1);
        }
        return String(row[p] ?? p);
      })
      .join('');
  }

  return null;
}

function toTitleCase(str: string): string {
  return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
}

export function applyTransformStep(
  dataset: Dataset,
  project: Project,
  type: TransformType,
  params: Record<string, unknown>,
  label?: string
): Dataset {
  const snapshot = {
    rows: dataset.rows.map((r) => ({ ...r })),
    columns: dataset.columns.map((c) => ({ ...c })),
    transforms: [...dataset.transforms],
  };

  let columns = dataset.columns.map((c) => ({ ...c }));
  let rows = dataset.rows.map((r) => ({ ...r }));
  const rowsBefore = rows.length;

  switch (type) {
    case 'remove_duplicates': {
      const targetCols = (params.columns as string[] | undefined)?.filter(Boolean);
      const seen = new Set<string>();
      rows = rows.filter((r) => {
        const key =
          targetCols && targetCols.length > 0
            ? JSON.stringify(targetCols.map((c) => r[c] ?? null))
            : JSON.stringify(r);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      break;
    }

    case 'drop_missing': {
      const col = params.column as string | undefined;
      rows = rows.filter((r) => {
        if (col) {
          const v = r[col];
          return v !== null && v !== undefined && String(v).trim() !== '';
        }
        return columns.every((c) => {
          const v = r[c.name];
          return v !== null && v !== undefined && String(v).trim() !== '';
        });
      });
      break;
    }

    case 'fill_missing': {
      const col = String(params.column || '');
      const strategy = String(params.strategy || 'value'); // 'value' | 'mean' | 'median' | 'mode'
      const customValue = params.value;
      let fillVal: string | number | boolean | null =
        customValue !== undefined ? (customValue as string | number | boolean) : '';

      if (strategy === 'mean' || strategy === 'median') {
        const nums = rows
          .map((r) => Number(r[col]))
          .filter((n) => Number.isFinite(n))
          .sort((a, b) => a - b);
        if (nums.length > 0) {
          fillVal =
            strategy === 'mean'
              ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4))
              : nums[Math.floor(nums.length / 2)];
        }
      } else if (strategy === 'mode') {
        const counts = new Map<string, number>();
        for (const r of rows) {
          const v = r[col];
          if (v !== null && v !== undefined && v !== '') {
            counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
          }
        }
        let best = '';
        let bestCount = -1;
        for (const [k, c] of counts.entries()) {
          if (c > bestCount) {
            best = k;
            bestCount = c;
          }
        }
        fillVal = best;
      }

      const colDef = columns.find((c) => c.name === col);
      const coerced = colDef ? coerceValue(fillVal, colDef.type) : fillVal;
      rows = rows.map((r) => {
        const cur = r[col];
        if (cur === null || cur === undefined || String(cur).trim() === '') {
          return { ...r, [col]: coerced };
        }
        return r;
      });
      break;
    }

    case 'replace_values': {
      const col = String(params.column || '');
      const findVal = String(params.find ?? '');
      const replaceVal = String(params.replace ?? '');
      const matchMode = String(params.mode || 'exact'); // 'exact' | 'substring'
      const colDef = columns.find((c) => c.name === col);
      rows = rows.map((r) => {
        const cur = r[col];
        if (cur === null || cur === undefined) return r;
        const s = String(cur);
        if (matchMode === 'exact' && s === findVal) {
          return { ...r, [col]: colDef ? coerceValue(replaceVal, colDef.type) : replaceVal };
        }
        if (matchMode === 'substring' && s.includes(findVal)) {
          const next = s.split(findVal).join(replaceVal);
          return { ...r, [col]: colDef ? coerceValue(next, colDef.type) : next };
        }
        return r;
      });
      break;
    }

    case 'trim_case': {
      const col = String(params.column || '');
      const mode = String(params.mode || 'trim'); // 'trim' | 'upper' | 'lower' | 'title'
      rows = rows.map((r) => {
        const v = r[col];
        if (typeof v !== 'string') return r;
        let next = v.trim();
        if (mode === 'upper') next = next.toUpperCase();
        else if (mode === 'lower') next = next.toLowerCase();
        else if (mode === 'title') next = toTitleCase(next);
        return { ...r, [col]: next };
      });
      break;
    }

    case 'split_column': {
      const col = String(params.column || '');
      const delimiter = String(params.delimiter || ',');
      const part1Name = sanitizeIdentifier(String(params.part1 || `${col}_1`));
      const part2Name = sanitizeIdentifier(String(params.part2 || `${col}_2`));
      if (!columns.some((c) => c.name === part1Name)) {
        columns.push({ name: part1Name, type: 'string' });
      }
      if (!columns.some((c) => c.name === part2Name)) {
        columns.push({ name: part2Name, type: 'string' });
      }
      rows = rows.map((r) => {
        const s = String(r[col] ?? '');
        const idx = s.indexOf(delimiter);
        const p1 = idx >= 0 ? s.slice(0, idx).trim() : s.trim();
        const p2 = idx >= 0 ? s.slice(idx + delimiter.length).trim() : '';
        return { ...r, [part1Name]: p1, [part2Name]: p2 };
      });
      break;
    }

    case 'combine_columns': {
      const cols = (params.columns as string[] | undefined) ?? [];
      const separator = String(params.separator ?? ' ');
      const newName = sanitizeIdentifier(String(params.newName || 'combined_col'));
      if (!columns.some((c) => c.name === newName)) {
        columns.push({ name: newName, type: 'string' });
      }
      rows = rows.map((r) => ({
        ...r,
        [newName]: cols.map((c) => r[c] ?? '').join(separator).trim(),
      }));
      break;
    }

    case 'change_type': {
      const col = String(params.column || '');
      const targetType = (params.targetType as ColumnDataType) || 'string';
      columns = columns.map((c) => (c.name === col ? { ...c, type: targetType } : c));
      rows = rows.map((r) => ({
        ...r,
        [col]: coerceValue(r[col], targetType),
      }));
      break;
    }

    case 'filter_rows': {
      const col = String(params.column || '');
      const op = String(params.operator || 'equals');
      const val = params.value;
      rows = rows.filter((r) => {
        const cur = r[col];
        if (op === 'is_null') return cur === null || cur === undefined || cur === '';
        if (op === 'not_null') return cur !== null && cur !== undefined && cur !== '';
        if (op === 'contains') return String(cur ?? '').toLowerCase().includes(String(val ?? '').toLowerCase());
        if (op === 'equals') return String(cur ?? '') === String(val ?? '');
        if (op === 'not_equals') return String(cur ?? '') !== String(val ?? '');
        const numCur = Number(cur);
        const numVal = Number(val);
        if (!Number.isFinite(numCur) || !Number.isFinite(numVal)) return false;
        if (op === 'gt') return numCur > numVal;
        if (op === 'gte') return numCur >= numVal;
        if (op === 'lt') return numCur < numVal;
        if (op === 'lte') return numCur <= numVal;
        return true;
      });
      break;
    }

    case 'rename_column': {
      const oldName = String(params.column || '');
      const newName = sanitizeIdentifier(String(params.newName || oldName));
      if (oldName !== newName) {
        columns = columns.map((c) => (c.name === oldName ? { ...c, name: newName } : c));
        rows = rows.map((r) => {
          const copy = { ...r };
          copy[newName] = copy[oldName] ?? null;
          delete copy[oldName];
          return copy;
        });
      }
      break;
    }

    case 'drop_column': {
      const col = String(params.column || '');
      columns = columns.filter((c) => c.name !== col);
      rows = rows.map((r) => {
        const copy = { ...r };
        delete copy[col];
        return copy;
      });
      break;
    }

    case 'calculated_column': {
      const newName = sanitizeIdentifier(String(params.newName || 'calculated'));
      const expression = String(params.expression || '');
      rows = rows.map((r) => ({
        ...r,
        [newName]: evaluateSafeExpression(expression, r),
      }));
      const inferredType = inferColumnType(rows.map((r) => r[newName]));
      if (!columns.some((c) => c.name === newName)) {
        columns.push({ name: newName, type: inferredType });
      }
      break;
    }

    case 'conditional_column': {
      const newName = sanitizeIdentifier(String(params.newName || 'tier'));
      const col = String(params.column || '');
      const op = String(params.operator || 'gt');
      const threshold = params.threshold;
      const trueVal = params.trueValue ?? 'High';
      const falseVal = params.falseValue ?? 'Standard';

      rows = rows.map((r) => {
        const cur = r[col];
        let cond = false;
        if (op === 'equals') cond = String(cur ?? '') === String(threshold ?? '');
        else if (op === 'contains') cond = String(cur ?? '').toLowerCase().includes(String(threshold ?? '').toLowerCase());
        else {
          const n1 = Number(cur);
          const n2 = Number(threshold);
          if (Number.isFinite(n1) && Number.isFinite(n2)) {
            if (op === 'gt') cond = n1 > n2;
            else if (op === 'gte') cond = n1 >= n2;
            else if (op === 'lt') cond = n1 < n2;
            else if (op === 'lte') cond = n1 <= n2;
          }
        }
        return { ...r, [newName]: cond ? String(trueVal) : String(falseVal) };
      });
      if (!columns.some((c) => c.name === newName)) {
        columns.push({ name: newName, type: 'string' });
      }
      break;
    }

    case 'date_extract': {
      const col = String(params.column || '');
      const part = String(params.part || 'year_month'); // 'year' | 'quarter' | 'month' | 'year_month' | 'weekday'
      const newName = sanitizeIdentifier(String(params.newName || `${col}_${part}`));
      rows = rows.map((r) => {
        const d = new Date(String(r[col] ?? ''));
        let out: string | number | null = null;
        if (!Number.isNaN(d.getTime())) {
          if (part === 'year') out = d.getUTCFullYear();
          else if (part === 'quarter') out = `Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
          else if (part === 'month') out = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
          else if (part === 'year_month') out = d.toISOString().slice(0, 7);
          else if (part === 'weekday') out = d.toLocaleString('en-US', { weekday: 'short', timeZone: 'UTC' });
        }
        return { ...r, [newName]: out };
      });
      const type: ColumnDataType = part === 'year' ? 'integer' : 'string';
      if (!columns.some((c) => c.name === newName)) {
        columns.push({ name: newName, type });
      }
      break;
    }

    case 'group_aggregate': {
      const groupBy = String(params.groupBy || columns[0]?.name || '');
      const valueCol = String(params.valueColumn || '');
      const agg = String(params.aggregation || 'sum'); // 'sum' | 'avg' | 'count' | 'min' | 'max'
      const groups = new Map<string, number[]>();
      const counts = new Map<string, number>();

      for (const r of rows) {
        const key = String(r[groupBy] ?? 'Unknown');
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const n = Number(r[valueCol]);
        if (!groups.has(key)) groups.set(key, []);
        if (Number.isFinite(n)) groups.get(key)!.push(n);
      }

      const aggColName = `${agg}_${valueCol || 'rows'}`;
      columns = [
        { name: groupBy, type: 'string' },
        { name: aggColName, type: 'number' },
      ];
      rows = Array.from(counts.entries()).map(([k, cnt]) => {
        const vals = groups.get(k) ?? [];
        let res = cnt;
        if (agg === 'sum') res = vals.reduce((a, b) => a + b, 0);
        else if (agg === 'avg') res = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
        else if (agg === 'min') res = vals.length > 0 ? Math.min(...vals) : 0;
        else if (agg === 'max') res = vals.length > 0 ? Math.max(...vals) : 0;
        return {
          [groupBy]: k,
          [aggColName]: Number(res.toFixed(4)),
        };
      });
      break;
    }

    case 'unpivot': {
      const idCol = String(params.idColumn || columns[0]?.name || '');
      const attrName = sanitizeIdentifier(String(params.attributeColumn || 'attribute'));
      const valName = sanitizeIdentifier(String(params.valueColumn || 'value'));
      const valueCols = columns.map((c) => c.name).filter((n) => n !== idCol);
      const nextRows: DataRow[] = [];
      for (const r of rows) {
        for (const vc of valueCols) {
          nextRows.push({
            [idCol]: r[idCol] ?? null,
            [attrName]: vc,
            [valName]: r[vc] ?? null,
          });
        }
      }
      columns = [
        columns.find((c) => c.name === idCol) ?? { name: idCol, type: 'string' },
        { name: attrName, type: 'string' },
        { name: valName, type: inferColumnType(nextRows.map((r) => r[valName])) },
      ];
      rows = nextRows;
      break;
    }

    case 'pivot': {
      const rowKeyCol = String(params.rowColumn || '');
      const pivotCol = String(params.pivotColumn || '');
      const valCol = String(params.valueColumn || '');
      const distinctPivotVals = Array.from(
        new Set(rows.map((r) => String(r[pivotCol] ?? 'Other')))
      ).slice(0, 20);

      const map = new Map<string, DataRow>();
      for (const r of rows) {
        const rk = String(r[rowKeyCol] ?? 'Unknown');
        if (!map.has(rk)) {
          const base: DataRow = { [rowKeyCol]: rk };
          for (const pv of distinctPivotVals) base[sanitizeIdentifier(pv)] = 0;
          map.set(rk, base);
        }
        const pvKey = sanitizeIdentifier(String(r[pivotCol] ?? 'Other'));
        const cur = Number(map.get(rk)![pvKey] ?? 0);
        const add = Number(r[valCol] ?? 0);
        if (Number.isFinite(add)) {
          map.get(rk)![pvKey] = Number((cur + add).toFixed(4));
        }
      }
      columns = [
        { name: rowKeyCol, type: 'string' },
        ...distinctPivotVals.map((pv) => ({
          name: sanitizeIdentifier(pv),
          type: 'number' as ColumnDataType,
        })),
      ];
      rows = Array.from(map.values());
      break;
    }

    case 'merge_join': {
      const rightDatasetId = String(params.rightDatasetId || '');
      const leftKey = String(params.leftKey || '');
      const rightKey = String(params.rightKey || '');
      const joinType = String(params.joinType || 'left'); // 'left' | 'inner'
      const rightDs = project.datasets.find((d) => d.id === rightDatasetId);
      if (!rightDs) {
        throw new Error('Target dataset for merge not found.');
      }

      const rightIndex = new Map<string, DataRow>();
      for (const rr of rightDs.rows) {
        const k = String(rr[rightKey] ?? '');
        if (!rightIndex.has(k)) rightIndex.set(k, rr);
      }

      const extraCols = rightDs.columns.filter(
        (rc) => rc.name !== rightKey && !columns.some((lc) => lc.name === rc.name)
      );
      columns = [...columns, ...extraCols];

      const merged: DataRow[] = [];
      for (const lr of rows) {
        const k = String(lr[leftKey] ?? '');
        const match = rightIndex.get(k);
        if (joinType === 'inner' && !match) continue;
        const combined: DataRow = { ...lr };
        for (const ec of extraCols) {
          combined[ec.name] = match ? (match[ec.name] ?? null) : null;
        }
        merged.push(combined);
      }
      rows = merged;
      break;
    }

    case 'append_union': {
      const targetDatasetId = String(params.targetDatasetId || '');
      const otherDs = project.datasets.find((d) => d.id === targetDatasetId);
      if (!otherDs) {
        throw new Error('Target dataset for append not found.');
      }
      for (const oc of otherDs.columns) {
        if (!columns.some((c) => c.name === oc.name)) {
          columns.push(oc);
        }
      }
      const appended = otherDs.rows.map((r) => {
        const norm: DataRow = {};
        for (const c of columns) {
          norm[c.name] = r[c.name] ?? null;
        }
        return norm;
      });
      rows = [
        ...rows.map((r) => {
          const norm: DataRow = {};
          for (const c of columns) norm[c.name] = r[c.name] ?? null;
          return norm;
        }),
        ...appended,
      ];
      break;
    }
  }

  const step: TransformStep = {
    id: `tr_${crypto.randomBytes(4).toString('hex')}`,
    type,
    label: label || `${type.replace(/_/g, ' ')}`,
    params,
    appliedAt: new Date().toISOString(),
    rowsBefore,
    rowsAfter: rows.length,
  };

  const profile = profileDataset(columns, rows);
  const now = new Date().toISOString();

  return {
    ...dataset,
    columns,
    rows,
    rowCount: rows.length,
    profile,
    transforms: [...dataset.transforms, step],
    undoSnapshots: [...(dataset.undoSnapshots ?? []).slice(-9), snapshot],
    redoSnapshots: [],
    lineage: {
      ...dataset.lineage,
      refreshHistory: [
        {
          timestamp: now,
          rowsLoaded: rows.length,
          mode: 'transform',
          note: step.label,
        },
        ...dataset.lineage.refreshHistory.slice(0, 19),
      ],
    },
    updatedAt: now,
  };
}

export function undoDatasetTransform(dataset: Dataset): Dataset {
  const undoStack = [...(dataset.undoSnapshots ?? [])];
  const prev = undoStack.pop();
  if (!prev) throw new Error('Nothing to undo.');

  const currentSnapshot = {
    rows: dataset.rows.map((r) => ({ ...r })),
    columns: dataset.columns.map((c) => ({ ...c })),
    transforms: [...dataset.transforms],
  };

  return {
    ...dataset,
    columns: prev.columns,
    rows: prev.rows,
    rowCount: prev.rows.length,
    profile: profileDataset(prev.columns, prev.rows),
    transforms: prev.transforms,
    undoSnapshots: undoStack,
    redoSnapshots: [...(dataset.redoSnapshots ?? []), currentSnapshot],
    updatedAt: new Date().toISOString(),
  };
}

export function redoDatasetTransform(dataset: Dataset): Dataset {
  const redoStack = [...(dataset.redoSnapshots ?? [])];
  const next = redoStack.pop();
  if (!next) throw new Error('Nothing to redo.');

  const currentSnapshot = {
    rows: dataset.rows.map((r) => ({ ...r })),
    columns: dataset.columns.map((c) => ({ ...c })),
    transforms: [...dataset.transforms],
  };

  return {
    ...dataset,
    columns: next.columns,
    rows: next.rows,
    rowCount: next.rows.length,
    profile: profileDataset(next.columns, next.rows),
    transforms: next.transforms,
    undoSnapshots: [...(dataset.undoSnapshots ?? []), currentSnapshot],
    redoSnapshots: redoStack,
    updatedAt: new Date().toISOString(),
  };
}

export async function planAiTransformSteps(
  instruction: string,
  dataset: Dataset,
  project: Project
): Promise<Array<{ type: TransformType; label: string; params: Record<string, unknown> }>> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required for natural-language AI transformation planning.');
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const schemaDesc = project.datasets.map((d) => ({
    id: d.id,
    name: d.name,
    tableName: d.tableName,
    columns: d.columns.map((c) => `${c.name} (${c.type})`),
  }));

  const prompt = `Translate the user's data preparation request into an ordered list of ETL transformation steps for the active dataset "${dataset.name}" (id: "${dataset.id}", tableName: "${dataset.tableName}").

Available datasets in project:
${JSON.stringify(schemaDesc, null, 2)}

Supported step "type" values and their exact "params":
- remove_duplicates: { "columns": ["col1"] }
- drop_missing: { "column": "col_name" }
- fill_missing: { "column": "col_name", "strategy": "mean|median|mode|value", "value": "optional" }
- replace_values: { "column": "col_name", "find": "old", "replace": "new", "mode": "exact|substring" }
- trim_case: { "column": "col_name", "mode": "trim|upper|lower|title" }
- split_column: { "column": "col_name", "delimiter": ",", "part1": "col_a", "part2": "col_b" }
- combine_columns: { "columns": ["col1", "col2"], "separator": " ", "newName": "combined" }
- change_type: { "column": "col_name", "targetType": "string|number|integer|date|boolean" }
- filter_rows: { "column": "col_name", "operator": "equals|not_equals|contains|gt|gte|lt|lte|is_null|not_null", "value": "..." }
- rename_column: { "column": "old_name", "newName": "new_name" }
- drop_column: { "column": "col_name" }
- calculated_column: { "newName": "col_name", "expression": "[col_a] - [col_b]" }
- conditional_column: { "newName": "col_name", "column": "source_col", "operator": "gt|gte|lt|lte|equals|contains", "threshold": 100, "trueValue": "Yes", "falseValue": "No" }
- date_extract: { "column": "date_col", "part": "year|quarter|month|year_month|weekday", "newName": "out_col" }
- merge_join: { "rightDatasetId": "ds_id", "leftKey": "col", "rightKey": "col", "joinType": "left|inner" }
- append_union: { "targetDatasetId": "ds_id" }

User instruction: "${instruction}"`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string' },
                label: { type: 'string' },
                paramsJson: { type: 'string', description: 'JSON-encoded params object' },
              },
              required: ['type', 'label', 'paramsJson'],
            },
          },
        },
        required: ['steps'],
      },
    },
    store: false,
  });

  const raw = JSON.parse(interaction.output_text || '{"steps":[]}') as {
    steps: Array<{ type: TransformType; label: string; paramsJson: string }>;
  };

  return (raw.steps ?? []).map((s) => ({
    type: s.type,
    label: s.label,
    params: JSON.parse(s.paramsJson || '{}') as Record<string, unknown>,
  }));
}
