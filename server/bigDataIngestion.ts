import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import type { ColumnDataType, DataRow, DatasetQualityReport } from '../src/types/bi.ts';
import {
  coerceValue,
  inferColumnType,
  normalizeRowsAndColumns,
  profileDataset,
  sanitizeIdentifier,
} from './profiler.ts';
import type { ParsedPreviewTable } from './ingestion.ts';

const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const SESSIONS_FILE = path.join(UPLOAD_DIR, 'sessions.json');

export interface UploadSession {
  id: string;
  projectId: string;
  fileName: string;
  filePath: string;
  totalBytes: number;
  uploadedBytes: number;
  chunkSize: number;
  status: 'uploading' | 'completed' | 'cancelled' | 'error';
  createdAt: string;
  updatedAt: string;
}

const sessionMap = new Map<string, UploadSession>();

function ensureUploadDir(): void {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function loadSessionsOnce(): void {
  ensureUploadDir();
  if (sessionMap.size === 0 && fs.existsSync(SESSIONS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8')) as UploadSession[];
      for (const s of parsed) {
        sessionMap.set(s.id, s);
      }
    } catch {
      // ignore corrupted session metadata
    }
  }
}

function persistSessions(): void {
  ensureUploadDir();
  fs.writeFileSync(
    SESSIONS_FILE,
    JSON.stringify(Array.from(sessionMap.values()), null, 2)
  );
}

function safeUploadPath(sessionId: string, fileName: string): string {
  const safeBase = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(UPLOAD_DIR, `${sessionId}_${safeBase}`);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload path');
  }
  return resolved;
}

export function initUploadSession(params: {
  projectId: string;
  fileName: string;
  totalBytes: number;
  chunkSize?: number;
}): UploadSession {
  loadSessionsOnce();
  if (!params.fileName || !Number.isFinite(params.totalBytes) || params.totalBytes <= 0) {
    throw new Error('Valid fileName and positive totalBytes are required.');
  }
  // Supports multi-hundred-gigabyte and terabyte files (up to 5 TB)
  const MAX_SUPPORTED_BYTES = 5 * 1024 * 1024 * 1024 * 1024;
  if (params.totalBytes > MAX_SUPPORTED_BYTES) {
    throw new Error('File exceeds the 5 TB maximum single-object ingestion limit.');
  }

  const id = `upl_${crypto.randomBytes(6).toString('hex')}`;
  const filePath = safeUploadPath(id, params.fileName);
  ensureUploadDir();

  // Create sparse/empty file handle without pre-allocating 200GB synchronously in RAM
  const fd = fs.openSync(filePath, 'w');
  fs.closeSync(fd);

  const session: UploadSession = {
    id,
    projectId: params.projectId,
    fileName: params.fileName,
    filePath,
    totalBytes: params.totalBytes,
    uploadedBytes: 0,
    chunkSize: params.chunkSize ?? 8 * 1024 * 1024,
    status: 'uploading',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  sessionMap.set(id, session);
  persistSessions();
  return session;
}

export function getUploadSession(sessionId: string): UploadSession | undefined {
  loadSessionsOnce();
  return sessionMap.get(sessionId);
}

export function writeUploadChunk(
  sessionId: string,
  offset: number,
  chunkBuffer: Buffer
): UploadSession {
  loadSessionsOnce();
  const session = sessionMap.get(sessionId);
  if (!session) {
    throw new Error('Upload session not found.');
  }
  if (session.status === 'cancelled') {
    throw new Error('Upload session was cancelled.');
  }
  if (!Number.isFinite(offset) || offset < 0) {
    throw new Error('Invalid byte offset.');
  }

  const fd = fs.openSync(session.filePath, 'r+');
  try {
    fs.writeSync(fd, chunkBuffer, 0, chunkBuffer.length, offset);
  } finally {
    fs.closeSync(fd);
  }

  session.uploadedBytes = Math.max(session.uploadedBytes, offset + chunkBuffer.length);
  session.updatedAt = new Date().toISOString();
  sessionMap.set(session.id, session);
  persistSessions();
  return session;
}

export function cancelUploadSession(sessionId: string): boolean {
  loadSessionsOnce();
  const session = sessionMap.get(sessionId);
  if (!session) return false;
  if (fs.existsSync(session.filePath)) {
    try {
      fs.unlinkSync(session.filePath);
    } catch {
      // ignore
    }
  }
  sessionMap.delete(sessionId);
  persistSessions();
  return true;
}

export function listProjectUploads(projectId: string): Array<UploadSession & { existsOnDisk: boolean; diskBytes: number }> {
  loadSessionsOnce();
  const out: Array<UploadSession & { existsOnDisk: boolean; diskBytes: number }> = [];
  for (const s of sessionMap.values()) {
    if (s.projectId !== projectId || s.status === 'cancelled') continue;
    let existsOnDisk = false;
    let diskBytes = 0;
    try {
      if (fs.existsSync(s.filePath)) {
        existsOnDisk = true;
        diskBytes = fs.statSync(s.filePath).size;
      }
    } catch {
      // ignore
    }
    out.push({ ...s, existsOnDisk, diskBytes });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteUploadedDiskFile(diskPath: string): boolean {
  if (!diskPath) return false;
  loadSessionsOnce();
  const resolved = path.resolve(diskPath);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return false;
  }
  let deleted = false;
  if (fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
      deleted = true;
    } catch {
      // ignore
    }
  }
  let changed = false;
  for (const [id, session] of sessionMap.entries()) {
    if (path.resolve(session.filePath) === resolved) {
      sessionMap.delete(id);
      changed = true;
    }
  }
  if (changed) {
    persistSessions();
  }
  return deleted || changed;
}

function detectDelimiter(headerLine: string): string {
  const candidates = [',', '\t', '|', ';'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < headerLine.length; i++) {
      const ch = headerLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function flattenSimple(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}_${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      Object.assign(out, flattenSimple(v as Record<string, unknown>, key));
    } else if (Array.isArray(v)) {
      out[key] = JSON.stringify(v);
    } else {
      out[key] = v;
    }
  }
  return out;
}

export async function streamDiskFileToPreview(
  session: UploadSession
): Promise<{
  preview: ParsedPreviewTable;
  profile: DatasetQualityReport;
}> {
  const ext = path.extname(session.fileName).toLowerCase();
  const baseName = path.basename(session.fileName, ext);
  const MAX_WORKING_SAMPLE = 5000;

  if (!['.csv', '.tsv', '.txt', '.jsonl', '.ndjson'].includes(ext)) {
    // Fallback for moderate XML/JSON/XLSX/SQLite files saved via chunked uploader (<250MB)
    const stat = fs.statSync(session.filePath);
    if (stat.size <= 250 * 1024 * 1024) {
      const { parseUploadedFile } = await import('./ingestion.ts');
      const buf = fs.readFileSync(session.filePath);
      const parsed = await parseUploadedFile(session.fileName, buf, session.projectId);
      if (parsed.unsupportedReason) {
        throw new Error(parsed.unsupportedReason);
      }
      const first = parsed.tables[0];
      if (!first) throw new Error('No tabular data parsed from uploaded file.');
      first.fileSizeBytes = stat.size;
      first.storageMode = 'streaming_disk';
      first.diskPath = session.filePath;
      first.totalRowsOnDisk = first.rowCount;
      return {
        preview: first,
        profile: profileDataset(first.columns, first.rows),
      };
    }
    throw new Error(
      `Files over 250 MB must be line-oriented streaming formats (.csv, .tsv, .txt, .jsonl, .ndjson) so DataVance can stream 200GB+ out-of-core.`
    );
  }

  const stat = fs.statSync(session.filePath);
  const stream = fs.createReadStream(session.filePath, {
    encoding: 'utf-8',
    highWaterMark: 1024 * 1024,
  });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let isHeaderRead = false;
  let delim = ',';
  let rawHeaders: string[] = [];
  let sanitizedCols: Array<{ name: string; type: ColumnDataType }> = [];
  const headRawRows: Record<string, unknown>[] = [];
  const reservoir: Record<string, unknown>[] = [];
  let totalRows = 0;

  const isJsonl = ext === '.jsonl' || ext === '.ndjson';

  for await (const line of rl) {
    if (!line || line.trim().length === 0) continue;

    if (isJsonl) {
      let parsedObj: Record<string, unknown>;
      try {
        const raw = JSON.parse(line);
        parsedObj =
          raw && typeof raw === 'object'
            ? flattenSimple(raw as Record<string, unknown>)
            : { value: raw };
      } catch {
        continue;
      }

      totalRows++;
      if (headRawRows.length < 300) {
        headRawRows.push(parsedObj);
      }
      if (reservoir.length < MAX_WORKING_SAMPLE) {
        reservoir.push(parsedObj);
      } else {
        const j = Math.floor(Math.random() * totalRows);
        if (j < MAX_WORKING_SAMPLE) reservoir[j] = parsedObj;
      }
      continue;
    }

    // Delimited text / CSV / TSV
    if (!isHeaderRead) {
      delim = ext === '.tsv' ? '\t' : detectDelimiter(line);
      rawHeaders = parseDelimitedLine(line, delim).map((h) => h.trim());
      isHeaderRead = true;
      continue;
    }

    const parts = parseDelimitedLine(line, delim);
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < rawHeaders.length; i++) {
      obj[rawHeaders[i] || `col_${i + 1}`] = parts[i] ?? null;
    }
    totalRows++;
    if (headRawRows.length < 300) {
      headRawRows.push(obj);
    }
    if (reservoir.length < MAX_WORKING_SAMPLE) {
      reservoir.push(obj);
    } else {
      const j = Math.floor(Math.random() * totalRows);
      if (j < MAX_WORKING_SAMPLE) reservoir[j] = obj;
    }
  }

  if (reservoir.length === 0) {
    throw new Error(`No parseable records were found in "${session.fileName}".`);
  }

  const normalized = normalizeRowsAndColumns(reservoir);
  sanitizedCols = normalized.columns;
  const rows: DataRow[] = normalized.rows;

  const profile = profileDataset(sanitizedCols, rows);
  profile.rowCount = totalRows;

  session.status = 'completed';
  session.updatedAt = new Date().toISOString();
  sessionMap.set(session.id, session);
  persistSessions();

  const sampleRatio = totalRows > 0 ? Number((rows.length / totalRows).toFixed(6)) : 1;

  return {
    preview: {
      name: baseName,
      columns: sanitizedCols,
      rows,
      rowCount: rows.length,
      sourceType: isJsonl ? 'jsonl' : 'csv',
      fileName: session.fileName,
      storageMode: 'streaming_disk',
      fileSizeBytes: stat.size,
      totalRowsOnDisk: totalRows,
      diskPath: session.filePath,
      sampleRatio,
    },
    profile,
  };
}

export async function queryStreamingDiskDataset(params: {
  diskPath: string;
  sourceType: string;
  groupByColumn?: string;
  metricColumn?: string;
  filterColumn?: string;
  filterValue?: string;
  limit?: number;
}): Promise<{
  scannedRows: number;
  matchedRows: number;
  rows: DataRow[];
  durationMs: number;
}> {
  if (!fs.existsSync(params.diskPath)) {
    throw new Error('Disk-backed data file is no longer present on storage.');
  }

  const start = performance.now();
  const stream = fs.createReadStream(params.diskPath, {
    encoding: 'utf-8',
    highWaterMark: 1024 * 1024,
  });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  const isJsonl = params.sourceType === 'jsonl';
  let isHeaderRead = false;
  let delim = ',';
  let headers: string[] = [];
  let scannedRows = 0;
  let matchedRows = 0;

  const groups = new Map<string, { count: number; sum: number; min: number; max: number }>();
  const sampleOut: DataRow[] = [];
  const maxOut = Math.min(params.limit ?? 200, 1000);

  for await (const line of rl) {
    if (!line || line.trim().length === 0) continue;

    let record: Record<string, unknown>;
    if (isJsonl) {
      try {
        record = flattenSimple(JSON.parse(line) as Record<string, unknown>);
      } catch {
        continue;
      }
    } else {
      if (!isHeaderRead) {
        delim = detectDelimiter(line);
        headers = parseDelimitedLine(line, delim).map((h) => sanitizeIdentifier(h.trim()));
        isHeaderRead = true;
        continue;
      }
      const parts = parseDelimitedLine(line, delim);
      record = {};
      for (let i = 0; i < headers.length; i++) {
        record[headers[i]] = parts[i] ?? null;
      }
    }

    scannedRows++;

    if (params.filterColumn && params.filterValue) {
      const val = String(record[params.filterColumn] ?? '').toLowerCase();
      if (!val.includes(params.filterValue.toLowerCase())) continue;
    }

    matchedRows++;

    if (params.groupByColumn) {
      const grpKey = String(record[params.groupByColumn] ?? '(Blank)');
      const numVal = params.metricColumn
        ? Number(String(record[params.metricColumn] ?? '').replace(/[$,%\s,]/g, ''))
        : 1;
      const cur = groups.get(grpKey) ?? {
        count: 0,
        sum: 0,
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      };
      cur.count++;
      if (Number.isFinite(numVal)) {
        cur.sum += numVal;
        if (numVal < cur.min) cur.min = numVal;
        if (numVal > cur.max) cur.max = numVal;
      }
      groups.set(grpKey, cur);
    } else if (sampleOut.length < maxOut) {
      const coerced: DataRow = {};
      for (const [k, v] of Object.entries(record)) {
        coerced[k] = coerceValue(v, typeof v === 'number' ? 'number' : 'string');
      }
      sampleOut.push(coerced);
    }
  }

  const rows: DataRow[] = params.groupByColumn
    ? Array.from(groups.entries())
        .map(([key, agg]) => ({
          [params.groupByColumn!]: key,
          record_count: agg.count,
          sum_value: Number(agg.sum.toFixed(2)),
          avg_value: Number((agg.sum / Math.max(agg.count, 1)).toFixed(2)),
          min_value: agg.min === Number.POSITIVE_INFINITY ? 0 : agg.min,
          max_value: agg.max === Number.NEGATIVE_INFINITY ? 0 : agg.max,
        }))
        .sort((a, b) => Number(b.sum_value) - Number(a.sum_value))
        .slice(0, maxOut)
    : sampleOut;

  return {
    scannedRows,
    matchedRows,
    rows,
    durationMs: Number((performance.now() - start).toFixed(2)),
  };
}

export async function previewRemoteBigDataRange(
  urlStr: string,
  datasetName: string
): Promise<{
  preview: ParsedPreviewTable;
  profile: DatasetQualityReport;
}> {
  const parsedUrl = new URL(urlStr);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Only http:// and https:// URLs are supported for cloud stream connectors.');
  }

  const lower = parsedUrl.hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    throw new Error('Private or loopback addresses are blocked.');
  }

  // Request first 4 MB using HTTP Range header so 200GB+ remote cloud files preview instantly
  const headResp = await fetch(parsedUrl.toString(), { method: 'HEAD' }).catch(() => null);
  const contentLengthHeader = headResp?.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : undefined;

  const rangeResp = await fetch(parsedUrl.toString(), {
    headers: {
      Range: 'bytes=0-4194303',
      Accept: 'text/csv, application/x-ndjson, application/json, text/plain',
    },
  });
  if (!rangeResp.ok && rangeResp.status !== 206) {
    throw new Error(`Remote stream returned HTTP ${rangeResp.status}`);
  }

  const text = await rangeResp.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  // Drop possibly truncated last line if HTTP 206 partial content
  if (rangeResp.status === 206 && lines.length > 2) {
    lines.pop();
  }

  const isJsonl =
    parsedUrl.pathname.toLowerCase().endsWith('.jsonl') ||
    parsedUrl.pathname.toLowerCase().endsWith('.ndjson') ||
    (lines[0]?.trim().startsWith('{') && lines[1]?.trim().startsWith('{'));

  let rawRows: Record<string, unknown>[] = [];
  if (isJsonl) {
    rawRows = lines.slice(0, 2000).map((l) => flattenSimple(JSON.parse(l) as Record<string, unknown>));
  } else if (lines[0]?.trim().startsWith('[') || lines[0]?.trim().startsWith('{')) {
    const parsedJson = JSON.parse(text);
    rawRows = Array.isArray(parsedJson)
      ? parsedJson.map((r) => flattenSimple(r as Record<string, unknown>))
      : [flattenSimple(parsedJson as Record<string, unknown>)];
  } else if (lines.length >= 2) {
    const delim = detectDelimiter(lines[0]);
    const headers = parseDelimitedLine(lines[0], delim).map((h) => h.trim());
    rawRows = lines.slice(1, 2001).map((line) => {
      const parts = parseDelimitedLine(line, delim);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        obj[h || `col_${i + 1}`] = parts[i] ?? null;
      });
      return obj;
    });
  }

  const { columns, rows } = normalizeRowsAndColumns(rawRows);
  if (columns.length === 0 || rows.length === 0) {
    throw new Error('Could not parse structured tabular rows from the initial 4MB cloud range.');
  }

  const inferredColumns = columns.map((c) => ({
    name: c.name,
    type: inferColumnType(rows.map((r) => r[c.name])),
  }));

  const avgBytesPerRow = text.length / Math.max(rows.length, 1);
  const estimatedTotalRows = totalBytes
    ? Math.max(rows.length, Math.round(totalBytes / Math.max(avgBytesPerRow, 1)))
    : rows.length;

  const profile = profileDataset(inferredColumns, rows);
  profile.rowCount = estimatedTotalRows;

  return {
    preview: {
      name: datasetName || path.basename(parsedUrl.pathname, path.extname(parsedUrl.pathname)) || 'cloud_stream',
      columns: inferredColumns,
      rows,
      rowCount: rows.length,
      sourceType: isJsonl ? 'jsonl' : 'csv',
      fileName: parsedUrl.toString(),
      storageMode: 'streaming_disk',
      fileSizeBytes: totalBytes,
      totalRowsOnDisk: estimatedTotalRows,
      sampleRatio: Number((rows.length / Math.max(estimatedTotalRows, 1)).toFixed(6)),
    },
    profile,
  };
}
