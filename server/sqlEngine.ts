import fs from 'fs';
import path from 'path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { ColumnDataType, DataRow, Dataset } from '../src/types/bi.ts';
import { sanitizeIdentifier } from './profiler.ts';

const DB_DIR = path.resolve(process.cwd(), 'data', 'dbs');

let sqlJsInstance: SqlJsStatic | null = null;
const openDbs = new Map<string, Database>();

export async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsInstance) {
    fs.mkdirSync(DB_DIR, { recursive: true });
    sqlJsInstance = await initSqlJs();
  }
  return sqlJsInstance;
}

function resolveSafeDbPath(fileName: string): string {
  const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(DB_DIR, safeName);
  if (!resolved.startsWith(DB_DIR + path.sep)) {
    throw new Error('Invalid database file path');
  }
  return resolved;
}

export async function getOrOpenDatabase(fileName: string): Promise<Database> {
  const filePath = resolveSafeDbPath(fileName);
  const existing = openDbs.get(filePath);
  if (existing) return existing;

  const SQL = await getSqlJs();
  let db: Database;
  if (fs.existsSync(filePath)) {
    const buffer = fs.readFileSync(filePath);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    saveDatabaseToDisk(db, fileName);
  }
  db.run('PRAGMA foreign_keys = ON;');
  openDbs.set(filePath, db);
  return db;
}

export function saveDatabaseToDisk(db: Database, fileName: string): void {
  const filePath = resolveSafeDbPath(fileName);
  fs.mkdirSync(DB_DIR, { recursive: true });
  const data = db.export();
  fs.writeFileSync(filePath, Buffer.from(data));
}

export async function exportDatabaseBuffer(fileName: string): Promise<Buffer> {
  const db = await getOrOpenDatabase(fileName);
  return Buffer.from(db.export());
}

export async function importDatabaseBuffer(
  fileName: string,
  buffer: Buffer
): Promise<{ tables: string[] }> {
  const SQL = await getSqlJs();
  const filePath = resolveSafeDbPath(fileName);
  const db = new SQL.Database(buffer);
  db.run('PRAGMA foreign_keys = ON;');
  openDbs.set(filePath, db);
  saveDatabaseToDisk(db, fileName);
  const schema = await inspectDatabaseSchema(fileName);
  return { tables: schema.tables.map((t) => t.name) };
}

function toSqliteType(t: ColumnDataType): string {
  switch (t) {
    case 'integer':
      return 'INTEGER';
    case 'number':
      return 'REAL';
    case 'boolean':
      return 'INTEGER';
    case 'date':
      return 'TEXT';
    default:
      return 'TEXT';
  }
}

export async function syncDatasetToSqlite(
  fileName: string,
  dataset: Dataset
): Promise<void> {
  const db = await getOrOpenDatabase(fileName);
  const table = sanitizeIdentifier(dataset.tableName, 'dataset');
  if (dataset.columns.length === 0) return;

  const colDefs = dataset.columns
    .map((c) => `"${sanitizeIdentifier(c.name)}" ${toSqliteType(c.type)}`)
    .join(', ');

  db.run(`DROP TABLE IF EXISTS "${table}";`);
  db.run(`CREATE TABLE "${table}" (${colDefs});`);

  if (dataset.rows.length > 0) {
    const colNames = dataset.columns.map((c) => `"${sanitizeIdentifier(c.name)}"`).join(', ');
    const placeholders = dataset.columns.map(() => '?').join(', ');
    const stmt = db.prepare(`INSERT INTO "${table}" (${colNames}) VALUES (${placeholders});`);

    db.run('BEGIN TRANSACTION;');
    try {
      for (const row of dataset.rows) {
        const vals = dataset.columns.map((c) => {
          const v = row[c.name];
          if (v === undefined || v === null) return null;
          if (typeof v === 'boolean') return v ? 1 : 0;
          return v;
        });
        stmt.run(vals);
      }
      db.run('COMMIT;');
    } catch (err) {
      db.run('ROLLBACK;');
      throw err;
    } finally {
      stmt.free();
    }
  }

  saveDatabaseToDisk(db, fileName);
}

export interface SqlExecutionResult {
  columns: string[];
  rows: DataRow[];
  rowCount: number;
  rowsModified: number;
  durationMs: number;
  statementCount: number;
}

const DESTRUCTIVE_PATTERN = /\b(DROP\s+TABLE|DROP\s+DATABASE|DROP\s+VIEW|TRUNCATE|ALTER\s+TABLE\s+.*\s+DROP)\b/i;
const UNFILTERED_DELETE_PATTERN = /\bDELETE\s+FROM\s+[a-zA-Z0-9_"`]+\s*(;|$)/i;

export async function executeSql(
  fileName: string,
  sql: string,
  options: { readOnly?: boolean; allowDestructive?: boolean } = {}
): Promise<SqlExecutionResult> {
  const trimmed = sql.trim();
  if (!trimmed) {
    throw new Error('SQL query cannot be empty.');
  }

  if (options.readOnly) {
    const firstWord = trimmed.replace(/^(--[^\n]*\n|\s)+/, '').split(/\s+/)[0]?.toUpperCase();
    if (!['SELECT', 'WITH', 'PRAGMA', 'EXPLAIN'].includes(firstWord)) {
      throw new Error('Read-only mode: only SELECT, WITH, PRAGMA, and EXPLAIN statements are permitted for your role.');
    }
  }

  if (!options.allowDestructive) {
    if (DESTRUCTIVE_PATTERN.test(trimmed)) {
      throw new Error(
        'SAFE_MODE_BLOCKED: Destructive DDL statement (DROP / TRUNCATE) requires explicit confirmation.'
      );
    }
    if (UNFILTERED_DELETE_PATTERN.test(trimmed)) {
      throw new Error(
        'SAFE_MODE_BLOCKED: DELETE without a WHERE clause requires explicit confirmation.'
      );
    }
  }

  const db = await getOrOpenDatabase(fileName);
  const start = performance.now();

  const results = db.exec(trimmed);
  const durationMs = Number((performance.now() - start).toFixed(2));
  const rowsModified = db.getRowsModified();

  // Persist if any mutation likely ran
  if (/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|REPLACE)\b/i.test(trimmed)) {
    saveDatabaseToDisk(db, fileName);
  }

  if (results.length === 0) {
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      rowsModified,
      durationMs,
      statementCount: 1,
    };
  }

  const lastResult = results[results.length - 1];
  const columns = lastResult.columns;
  const rows: DataRow[] = lastResult.values.map((vals) => {
    const row: DataRow = {};
    columns.forEach((col, i) => {
      const val = vals[i];
      row[col] = val instanceof Uint8Array ? `[BLOB ${val.length}B]` : (val as string | number | null);
    });
    return row;
  });

  return {
    columns,
    rows,
    rowCount: rows.length,
    rowsModified,
    durationMs,
    statementCount: results.length,
  };
}

export interface DbTableSchema {
  name: string;
  type: 'table' | 'view';
  sql: string;
  rowCount: number;
  columns: Array<{
    cid: number;
    name: string;
    type: string;
    notnull: boolean;
    dflt_value: string | null;
    pk: number;
  }>;
  foreignKeys: Array<{
    id: number;
    table: string;
    from: string;
    to: string;
    on_update: string;
    on_delete: string;
  }>;
  indexes: Array<{ name: string; unique: boolean; sql: string }>;
}

export interface DatabaseSchemaInfo {
  tables: DbTableSchema[];
  views: Array<{ name: string; sql: string }>;
  triggers: Array<{ name: string; tbl_name: string; sql: string }>;
  sizeBytes: number;
}

export async function inspectDatabaseSchema(
  fileName: string
): Promise<DatabaseSchemaInfo> {
  const db = await getOrOpenDatabase(fileName);
  const masterRes = db.exec(
    `SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name;`
  );

  const tables: DbTableSchema[] = [];
  const views: Array<{ name: string; sql: string }> = [];
  const triggers: Array<{ name: string; tbl_name: string; sql: string }> = [];
  const indexMap = new Map<string, Array<{ name: string; unique: boolean; sql: string }>>();

  if (masterRes.length > 0) {
    for (const row of masterRes[0].values) {
      const type = String(row[0]);
      const name = String(row[1]);
      const tblName = String(row[2]);
      const sql = String(row[3] ?? '');

      if (type === 'index') {
        const list = indexMap.get(tblName) ?? [];
        list.push({ name, unique: /CREATE\s+UNIQUE\s+INDEX/i.test(sql), sql });
        indexMap.set(tblName, list);
      } else if (type === 'view') {
        views.push({ name, sql });
      } else if (type === 'trigger') {
        triggers.push({ name, tbl_name: tblName, sql });
      }
    }

    for (const row of masterRes[0].values) {
      const type = String(row[0]);
      const name = String(row[1]);
      const sql = String(row[3] ?? '');
      if (type !== 'table' && type !== 'view') continue;

      const safeName = name.replace(/"/g, '""');
      const colInfo = db.exec(`PRAGMA table_info("${safeName}");`);
      const columns =
        colInfo.length > 0
          ? colInfo[0].values.map((c) => ({
              cid: Number(c[0]),
              name: String(c[1]),
              type: String(c[2] || 'TEXT'),
              notnull: Boolean(c[3]),
              dflt_value: c[4] !== null ? String(c[4]) : null,
              pk: Number(c[5]),
            }))
          : [];

      const fkInfo = db.exec(`PRAGMA foreign_key_list("${safeName}");`);
      const foreignKeys =
        fkInfo.length > 0
          ? fkInfo[0].values.map((f) => ({
              id: Number(f[0]),
              table: String(f[2]),
              from: String(f[3]),
              to: String(f[4]),
              on_update: String(f[5]),
              on_delete: String(f[6]),
            }))
          : [];

      let rowCount = 0;
      try {
        const cntRes = db.exec(`SELECT COUNT(*) FROM "${safeName}";`);
        rowCount = Number(cntRes[0]?.values[0]?.[0] ?? 0);
      } catch {
        rowCount = 0;
      }

      tables.push({
        name,
        type: type as 'table' | 'view',
        sql,
        rowCount,
        columns,
        foreignKeys,
        indexes: indexMap.get(name) ?? [],
      });
    }
  }

  const filePath = resolveSafeDbPath(fileName);
  const sizeBytes = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;

  return { tables, views, triggers, sizeBytes };
}

export async function readTableAsDatasetRows(
  fileName: string,
  tableName: string,
  limit = 10000
): Promise<DataRow[]> {
  const safeName = tableName.replace(/"/g, '""');
  const res = await executeSql(
    fileName,
    `SELECT * FROM "${safeName}" LIMIT ${Math.min(Math.max(1, limit), 50000)};`,
    { readOnly: true }
  );
  return res.rows;
}
