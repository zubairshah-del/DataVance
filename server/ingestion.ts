import crypto from 'crypto';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { XMLParser } from 'fast-xml-parser';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { ColumnDataType, Dataset } from '../src/types/bi.ts';
import {
  normalizeRowsAndColumns,
  profileDataset,
  sanitizeIdentifier,
} from './profiler.ts';
import {
  importDatabaseBuffer,
  inspectDatabaseSchema,
  readTableAsDatasetRows,
} from './sqlEngine.ts';

export interface ParsedPreviewTable {
  name: string;
  columns: Array<{ name: string; type: ColumnDataType }>;
  rows: Record<string, string | number | boolean | null>[];
  rowCount: number;
  sourceType: Dataset['sourceType'];
  fileName: string;
  storageMode?: Dataset['storageMode'];
  fileSizeBytes?: number;
  totalRowsOnDisk?: number;
  diskPath?: string;
  sampleRatio?: number;
}

export interface FileParseResult {
  tables: ParsedPreviewTable[];
  unsupportedReason?: string;
  conversionOptions?: string[];
}

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function flattenObject(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}_${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      Object.assign(out, flattenObject(v as Record<string, unknown>, key));
    } else if (Array.isArray(v)) {
      out[key] = JSON.stringify(v);
    } else {
      out[key] = v;
    }
  }
  return out;
}

function extractArrayFromJson(parsed: unknown): Record<string, unknown>[] {
  if (Array.isArray(parsed)) {
    return parsed.map((item) =>
      item && typeof item === 'object'
        ? flattenObject(item as Record<string, unknown>)
        : { value: item }
    );
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const val of Object.values(obj)) {
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
        return val.map((item) =>
          flattenObject(item as Record<string, unknown>)
        );
      }
    }
    return [flattenObject(obj)];
  }
  return [{ value: parsed }];
}

function extractArrayFromXml(xmlText: string): Record<string, unknown>[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseAttributeValue: true,
    parseTagValue: true,
  });
  const obj = parser.parse(xmlText);
  const queue: unknown[] = [obj];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (Array.isArray(cur) && cur.length > 0 && typeof cur[0] === 'object') {
      return cur.map((item) => flattenObject(item as Record<string, unknown>));
    }
    if (cur && typeof cur === 'object') {
      for (const v of Object.values(cur as Record<string, unknown>)) {
        queue.push(v);
      }
    }
  }
  return [flattenObject(obj as Record<string, unknown>)];
}

export async function parseUploadedFile(
  fileName: string,
  buffer: Buffer,
  projectId: string
): Promise<FileParseResult> {
  const ext = path.extname(fileName).toLowerCase();
  const baseName = path.basename(fileName, ext);

  // Explicitly explain limitations & conversion paths for unsupported binary formats
  if (['.parquet', '.orc', '.mdb', '.accdb'].includes(ext)) {
    const formatLabel = ext.toUpperCase().replace('.', '');
    return {
      tables: [],
      unsupportedReason: `${formatLabel} (${ext}) binary files require native desktop or columnar C++ drivers not available in browser-hosted containers.`,
      conversionOptions: [
        ext === '.parquet' || ext === '.orc'
          ? 'Convert to CSV, JSON, or Excel (.xlsx) via DuckDB (`COPY (SELECT * FROM read_parquet("file.parquet")) TO "out.csv" (HEADER, DELIMITER ",")`) or Python (`pd.read_parquet(...).to_csv(...)`).'
          : 'Export Access tables to Excel (.xlsx), CSV, or SQLite using Microsoft Access External Data -> Export.',
        'Upload the exported CSV, JSONL, XLSX, JSON, or SQLite (.db/.sqlite) file directly into DataVance (supports >200GB streaming).',
      ],
    };
  }

  if (ext === '.csv' || ext === '.txt' || ext === '.tsv') {
    const text = buffer.toString('utf-8');
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
      delimitersToGuess: [',', '\t', '|', ';'],
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new Error(`Failed to parse ${fileName}: ${parsed.errors[0].message}`);
    }
    const { columns, rows } = normalizeRowsAndColumns(parsed.data);
    return {
      tables: [
        {
          name: baseName,
          columns,
          rows,
          rowCount: rows.length,
          sourceType: 'csv',
          fileName,
        },
      ],
    };
  }

  if (ext === '.xlsx' || ext === '.xls') {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const tables: ParsedPreviewTable[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: null,
      });
      if (rawRows.length === 0) continue;
      const { columns, rows } = normalizeRowsAndColumns(rawRows);
      tables.push({
        name:
          workbook.SheetNames.length > 1
            ? `${baseName}_${sheetName}`
            : baseName,
        columns,
        rows,
        rowCount: rows.length,
        sourceType: 'xlsx',
        fileName,
      });
    }
    if (tables.length === 0) {
      throw new Error(`Workbook "${fileName}" contains no populated sheets.`);
    }
    return { tables };
  }

  if (ext === '.jsonl' || ext === '.ndjson') {
    const text = buffer.toString('utf-8');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const rawRows = lines.map((line) => {
      const parsed = JSON.parse(line);
      return parsed && typeof parsed === 'object'
        ? flattenObject(parsed as Record<string, unknown>)
        : { value: parsed };
    });
    const { columns, rows } = normalizeRowsAndColumns(rawRows);
    return {
      tables: [
        {
          name: baseName,
          columns,
          rows,
          rowCount: rows.length,
          sourceType: 'jsonl',
          fileName,
          fileSizeBytes: buffer.byteLength,
          totalRowsOnDisk: rows.length,
        },
      ],
    };
  }

  if (ext === '.json') {
    const text = buffer.toString('utf-8');
    const parsed = JSON.parse(text);
    const rawRows = extractArrayFromJson(parsed);
    const { columns, rows } = normalizeRowsAndColumns(rawRows);
    return {
      tables: [
        {
          name: baseName,
          columns,
          rows,
          rowCount: rows.length,
          sourceType: 'json',
          fileName,
        },
      ],
    };
  }

  if (ext === '.xml') {
    const text = buffer.toString('utf-8');
    const rawRows = extractArrayFromXml(text);
    const { columns, rows } = normalizeRowsAndColumns(rawRows);
    return {
      tables: [
        {
          name: baseName,
          columns,
          rows,
          rowCount: rows.length,
          sourceType: 'xml',
          fileName,
        },
      ],
    };
  }

  if (ext === '.sqlite' || ext === '.db' || ext === '.sqlite3') {
    const tempFile = `${projectId}_upload_${Date.now()}.sqlite`;
    const { tables: tableNames } = await importDatabaseBuffer(tempFile, buffer);
    const tables: ParsedPreviewTable[] = [];
    for (const tbl of tableNames) {
      const rawRows = await readTableAsDatasetRows(tempFile, tbl, 10000);
      if (rawRows.length === 0) continue;
      const { columns, rows } = normalizeRowsAndColumns(rawRows);
      tables.push({
        name: tbl,
        columns,
        rows,
        rowCount: rows.length,
        sourceType: 'sqlite',
        fileName,
      });
    }
    return { tables };
  }

  if (ext === '.sql') {
    const sqlText = buffer.toString('utf-8');
    const tempFile = `${projectId}_sql_${Date.now()}.sqlite`;
    const { getOrOpenDatabase, saveDatabaseToDisk } = await import('./sqlEngine.ts');
    const db = await getOrOpenDatabase(tempFile);
    db.run(sqlText);
    saveDatabaseToDisk(db, tempFile);
    const schema = await inspectDatabaseSchema(tempFile);
    const tables: ParsedPreviewTable[] = [];
    for (const tbl of schema.tables) {
      const rawRows = await readTableAsDatasetRows(tempFile, tbl.name, 10000);
      const { columns, rows } = normalizeRowsAndColumns(rawRows);
      tables.push({
        name: tbl.name,
        columns,
        rows,
        rowCount: rows.length,
        sourceType: 'sql',
        fileName,
      });
    }
    if (tables.length === 0) {
      throw new Error('SQL script executed, but no tables with rows were found.');
    }
    return { tables };
  }

  if (ext === '.pdf') {
    if (!process.env.GEMINI_API_KEY) {
      return {
        tables: [],
        unsupportedReason:
          'PDF table extraction uses Gemini multimodal document intelligence, which requires GEMINI_API_KEY to be configured.',
        conversionOptions: [
          'Configure GEMINI_API_KEY in Settings > Secrets, or export PDF tables to CSV/Excel.',
        ],
      };
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: buffer.toString('base64'),
        },
        {
          type: 'text',
          text: 'Extract the primary structured data table(s) from this PDF document verbatim. Do not fabricate or extrapolate any numbers. Return a JSON object with a "tables" array where each table has "name" and "rows" (array of uniform key-value objects).',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            tables: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  rows: {
                    type: 'array',
                    items: { type: 'object' },
                  },
                },
                required: ['name', 'rows'],
              },
            },
          },
          required: ['tables'],
        },
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim() || '{"tables":[]}';
    const extracted = JSON.parse(jsonText) as {
      tables: Array<{ name: string; rows: Record<string, unknown>[] }>;
    };
    const tables: ParsedPreviewTable[] = [];
    for (const tbl of extracted.tables ?? []) {
      if (!tbl.rows || tbl.rows.length === 0) continue;
      const { columns, rows } = normalizeRowsAndColumns(tbl.rows);
      tables.push({
        name: tbl.name || baseName,
        columns,
        rows,
        rowCount: rows.length,
        sourceType: 'pdf',
        fileName,
      });
    }
    if (tables.length === 0) {
      throw new Error(`No structured tabular records could be extracted from "${fileName}".`);
    }
    return { tables };
  }

  return {
    tables: [],
    unsupportedReason: `Unsupported file extension "${ext || 'unknown'}".`,
    conversionOptions: [
      'Supported formats: CSV (.csv), Text (.txt/.tsv), Excel (.xlsx/.xls), JSON (.json), XML (.xml), PDF (.pdf), SQLite (.sqlite/.db), and SQL scripts (.sql).',
      'Convert your file to CSV, Excel, or JSON and upload again.',
    ],
  };
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

export async function fetchRestApiDataset(
  urlStr: string,
  datasetName: string,
  headers: Record<string, string> = {}
): Promise<ParsedPreviewTable> {
  const parsedUrl = new URL(urlStr);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (isBlockedHostname(parsedUrl.hostname)) {
    throw new Error('Access to loopback, private, or link-local metadata addresses is blocked.');
  }

  const response = await fetch(parsedUrl.toString(), {
    headers: { Accept: 'application/json, text/csv', ...headers },
  });
  if (!response.ok) {
    throw new Error(`REST API returned HTTP ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || '';
  const bodyText = await response.text();
  let rawRows: Record<string, unknown>[];

  if (contentType.includes('csv') || (!bodyText.trim().startsWith('{') && !bodyText.trim().startsWith('['))) {
    const csv = Papa.parse<Record<string, unknown>>(bodyText, {
      header: true,
      skipEmptyLines: true,
    });
    rawRows = csv.data;
  } else {
    rawRows = extractArrayFromJson(JSON.parse(bodyText));
  }

  const { columns, rows } = normalizeRowsAndColumns(rawRows);
  return {
    name: datasetName || parsedUrl.hostname,
    columns,
    rows,
    rowCount: rows.length,
    sourceType: 'api',
    fileName: parsedUrl.toString(),
  };
}

export function buildDatasetFromPreview(
  preview: ParsedPreviewTable,
  importedBy: string,
  existingTableNames: string[]
): Dataset {
  const baseTable = sanitizeIdentifier(preview.name, 'dataset');
  let tableName = baseTable;
  let counter = 2;
  const taken = new Set(existingTableNames.map((t) => t.toLowerCase()));
  while (taken.has(tableName.toLowerCase())) {
    tableName = `${baseTable}_${counter++}`;
  }

  const profile = profileDataset(preview.columns, preview.rows);
  const pkCandidates = profile.columns.filter((c) => c.isPrimaryKeyCandidate);
  const now = new Date().toISOString();

  return {
    id: `ds_${crypto.randomBytes(5).toString('hex')}`,
    name: preview.name,
    tableName,
    sourceType: preview.sourceType,
    fileName: preview.fileName,
    role: pkCandidates.length > 0 && preview.rows.length < 200 ? 'dimension' : 'unassigned',
    primaryKey: pkCandidates.length > 0 ? [pkCandidates[0].name] : undefined,
    columns: preview.columns,
    rows: preview.rows,
    rowCount: preview.rows.length,
    storageMode: preview.storageMode ?? 'memory',
    fileSizeBytes: preview.fileSizeBytes,
    totalRowsOnDisk: preview.totalRowsOnDisk ?? preview.rows.length,
    diskPath: preview.diskPath,
    sampleRatio: preview.sampleRatio,
    profile,
    transforms: [],
    undoSnapshots: [],
    redoSnapshots: [],
    lineage: {
      sourceType: preview.sourceType.toUpperCase(),
      fileName: preview.fileName,
      importedAt: now,
      importedBy,
      refreshHistory: [
        {
          timestamp: now,
          rowsLoaded: preview.totalRowsOnDisk ?? preview.rows.length,
          mode: 'full',
          note:
            preview.fileSizeBytes && preview.fileSizeBytes > 50 * 1024 * 1024
              ? `Streamed ${(preview.fileSizeBytes / 1024 ** 3).toFixed(2)} GB from ${preview.fileName}`
              : `Imported from ${preview.fileName}`,
        },
      ],
    },
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };
}
