import { GoogleGenAI } from '@google/genai';
import type { DataRow, Dataset, Project, Relationship } from '../src/types/bi.ts';

export interface DaxFunctionInfo {
  name: string;
  category: 'Aggregation' | 'Filter' | 'Relational' | 'Logical' | 'Table' | 'Time Intelligence' | 'Math';
  support: 'Full' | 'Partial' | 'Planned';
  syntax: string;
  description: string;
}

export const DAX_FUNCTION_CATALOG: DaxFunctionInfo[] = [
  { name: 'SUM', category: 'Aggregation', support: 'Full', syntax: 'SUM(Table[Column])', description: 'Adds all numeric values in a column under active filter context.' },
  { name: 'SUMX', category: 'Aggregation', support: 'Full', syntax: 'SUMX(Table, Expression)', description: 'Iterates row by row over a table and sums the evaluated expression.' },
  { name: 'AVERAGE', category: 'Aggregation', support: 'Full', syntax: 'AVERAGE(Table[Column])', description: 'Returns the arithmetic mean of numeric values in a column.' },
  { name: 'AVERAGEX', category: 'Aggregation', support: 'Full', syntax: 'AVERAGEX(Table, Expression)', description: 'Iterates over a table and computes the mean of an expression.' },
  { name: 'MIN', category: 'Aggregation', support: 'Full', syntax: 'MIN(Table[Column])', description: 'Returns the smallest numeric or date value in a column.' },
  { name: 'MAX', category: 'Aggregation', support: 'Full', syntax: 'MAX(Table[Column])', description: 'Returns the largest numeric or date value in a column.' },
  { name: 'COUNT', category: 'Aggregation', support: 'Full', syntax: 'COUNT(Table[Column])', description: 'Counts non-blank values in a column.' },
  { name: 'COUNTROWS', category: 'Aggregation', support: 'Full', syntax: 'COUNTROWS(Table)', description: 'Counts the number of rows in the specified table expression.' },
  { name: 'DISTINCTCOUNT', category: 'Aggregation', support: 'Full', syntax: 'DISTINCTCOUNT(Table[Column])', description: 'Counts unique non-blank values in a column.' },
  { name: 'CALCULATE', category: 'Filter', support: 'Full', syntax: 'CALCULATE(Expression, Filter1, ...)', description: 'Evaluates an expression in a modified filter context.' },
  { name: 'FILTER', category: 'Filter', support: 'Full', syntax: 'FILTER(Table, Condition)', description: 'Returns a subset of rows matching the boolean condition.' },
  { name: 'ALL', category: 'Filter', support: 'Full', syntax: 'ALL(Table | Table[Column])', description: 'Clears filters from the specified table or column.' },
  { name: 'ALLEXCEPT', category: 'Filter', support: 'Full', syntax: 'ALLEXCEPT(Table, Table[Col1], ...)', description: 'Clears all filters on a table except on specified columns.' },
  { name: 'REMOVEFILTERS', category: 'Filter', support: 'Full', syntax: 'REMOVEFILTERS(Table | Table[Column])', description: 'Removes active filters from the given table or column.' },
  { name: 'KEEPFILTERS', category: 'Filter', support: 'Full', syntax: 'KEEPFILTERS(FilterExpr)', description: 'Intersects new filter criteria with existing filters rather than overwriting.' },
  { name: 'VALUES', category: 'Table', support: 'Full', syntax: 'VALUES(Table[Column])', description: 'Returns a one-column table of distinct values in the current context.' },
  { name: 'SELECTEDVALUE', category: 'Filter', support: 'Full', syntax: 'SELECTEDVALUE(Table[Column], Alternate)', description: 'Returns the single value in context or the alternate result.' },
  { name: 'RELATED', category: 'Relational', support: 'Full', syntax: 'RELATED(DimTable[Column])', description: 'Fetches a value from a related many-to-one dimension table.' },
  { name: 'RELATEDTABLE', category: 'Relational', support: 'Full', syntax: 'RELATEDTABLE(FactTable)', description: 'Returns related rows from a one-to-many child table.' },
  { name: 'LOOKUPVALUE', category: 'Relational', support: 'Full', syntax: 'LOOKUPVALUE(ResultCol, SearchCol, SearchVal)', description: 'Looks up a value in another table by matching key columns.' },
  { name: 'USERELATIONSHIP', category: 'Relational', support: 'Partial', syntax: 'USERELATIONSHIP(Col1, Col2)', description: 'Activates an inactive relationship inside CALCULATE.' },
  { name: 'DIVIDE', category: 'Math', support: 'Full', syntax: 'DIVIDE(Numerator, Denominator, Alternate)', description: 'Safe division returning alternate result (default 0) on divide-by-zero.' },
  { name: 'IF', category: 'Logical', support: 'Full', syntax: 'IF(Condition, TrueVal, FalseVal)', description: 'Evaluates condition and returns corresponding branch.' },
  { name: 'SWITCH', category: 'Logical', support: 'Full', syntax: 'SWITCH(Expr, Val1, Res1, ..., Else)', description: 'Multi-branch conditional matching.' },
  { name: 'SUMMARIZE', category: 'Table', support: 'Full', syntax: 'SUMMARIZE(Table, GroupCol, Name, Expr)', description: 'Creates a summary table grouped by specified columns.' },
  { name: 'ADDCOLUMNS', category: 'Table', support: 'Full', syntax: 'ADDCOLUMNS(Table, Name, Expr)', description: 'Adds calculated columns to a table expression.' },
  { name: 'TOPN', category: 'Table', support: 'Full', syntax: 'TOPN(N, Table, OrderExpr)', description: 'Returns the top N rows ordered by the given expression.' },
  { name: 'RANKX', category: 'Table', support: 'Full', syntax: 'RANKX(Table, Expr)', description: 'Ranks current row within the given table expression.' },
  { name: 'TOTALYTD', category: 'Time Intelligence', support: 'Full', syntax: 'TOTALYTD(Expr, DateCol)', description: 'Evaluates expression year-to-date using the max date in context.' },
  { name: 'TOTALMTD', category: 'Time Intelligence', support: 'Full', syntax: 'TOTALMTD(Expr, DateCol)', description: 'Evaluates expression month-to-date.' },
  { name: 'TOTALQTD', category: 'Time Intelligence', support: 'Full', syntax: 'TOTALQTD(Expr, DateCol)', description: 'Evaluates expression quarter-to-date.' },
  { name: 'DATEADD', category: 'Time Intelligence', support: 'Full', syntax: 'DATEADD(DateCol, NumberOfIntervals, Interval)', description: 'Shifts dates in context by YEAR, QUARTER, MONTH, or DAY.' },
  { name: 'SAMEPERIODLASTYEAR', category: 'Time Intelligence', support: 'Full', syntax: 'SAMEPERIODLASTYEAR(DateCol)', description: 'Shifts dates in context back by exactly 1 year.' },
  { name: 'DATESYTD', category: 'Time Intelligence', support: 'Full', syntax: 'DATESYTD(DateCol)', description: 'Returns dates from Jan 1 of the active year through the max date in context.' },
  { name: 'DATESINPERIOD', category: 'Time Intelligence', support: 'Full', syntax: 'DATESINPERIOD(DateCol, StartDate, Num, Interval)', description: 'Returns a period of dates around StartDate.' },
];

type TokenType =
  | 'IDENT'
  | 'STRING'
  | 'NUMBER'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'COMMA'
  | 'OP'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

function tokenizeDax(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '-' && input[i + 1] === '-') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && input[i + 1] === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      i++;
      let s = '';
      while (i < input.length && input[i] !== '"') {
        s += input[i++];
      }
      i++;
      tokens.push({ type: 'STRING', value: s });
      continue;
    }
    if (ch === "'") {
      i++;
      let s = '';
      while (i < input.length && input[i] !== "'") {
        s += input[i++];
      }
      i++;
      tokens.push({ type: 'IDENT', value: s });
      continue;
    }
    if (ch === '[') {
      i++;
      let s = '';
      while (i < input.length && input[i] !== ']') {
        s += input[i++];
      }
      i++;
      tokens.push({ type: 'IDENT', value: `[${s}]` });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] || ''))) {
      let n = '';
      while (i < input.length && /[0-9.]/.test(input[i])) n += input[i++];
      tokens.push({ type: 'NUMBER', value: n });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',' });
      i++;
      continue;
    }
    const two = input.slice(i, i + 2);
    if (['>=', '<=', '<>', '==', '&&', '||'].includes(two)) {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/=<>!&'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < input.length && /[a-zA-Z0-9_.]/.test(input[i])) id += input[i++];
      if (input[i] === '[') {
        i++;
        let col = '';
        while (i < input.length && input[i] !== ']') col += input[i++];
        i++;
        tokens.push({ type: 'IDENT', value: `${id}[${col}]` });
      } else {
        tokens.push({ type: 'IDENT', value: id });
      }
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in DAX expression`);
  }
  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

type AstNode =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'ref'; table?: string; column?: string; raw: string }
  | { kind: 'unary'; op: string; arg: AstNode }
  | { kind: 'binary'; op: string; left: AstNode; right: AstNode }
  | { kind: 'call'; name: string; args: AstNode[] }
  | { kind: 'vars'; bindings: Array<{ name: string; expr: AstNode }>; body: AstNode };

class DaxParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'EOF', value: '' };
  }

  private consume(): Token {
    return this.tokens[this.pos++] ?? { type: 'EOF', value: '' };
  }

  parse(): AstNode {
    if (this.peek().type === 'IDENT' && this.peek().value.toUpperCase() === 'VAR') {
      const bindings: Array<{ name: string; expr: AstNode }> = [];
      while (this.peek().type === 'IDENT' && this.peek().value.toUpperCase() === 'VAR') {
        this.consume(); // VAR
        const nameTok = this.consume();
        if (this.peek().value !== '=') throw new Error(`Expected "=" after VAR ${nameTok.value}`);
        this.consume(); // =
        const expr = this.parseOr();
        bindings.push({ name: nameTok.value, expr });
      }
      if (this.peek().type !== 'IDENT' || this.peek().value.toUpperCase() !== 'RETURN') {
        throw new Error('Expected RETURN after VAR declarations');
      }
      this.consume(); // RETURN
      const body = this.parseOr();
      return { kind: 'vars', bindings, body };
    }
    return this.parseOr();
  }

  private parseOr(): AstNode {
    let left = this.parseAnd();
    while (this.peek().type === 'OP' && (this.peek().value === '||' || this.peek().value.toUpperCase() === 'OR')) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): AstNode {
    let left = this.parseComparison();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseComparison() };
    }
    return left;
  }

  private parseComparison(): AstNode {
    let left = this.parseAddSub();
    while (
      this.peek().type === 'OP' &&
      ['=', '==', '<>', '!=', '>', '<', '>=', '<='].includes(this.peek().value)
    ) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseAddSub() };
    }
    return left;
  }

  private parseAddSub(): AstNode {
    let left = this.parseMulDiv();
    while (this.peek().type === 'OP' && ['+', '-', '&'].includes(this.peek().value)) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseMulDiv() };
    }
    return left;
  }

  private parseMulDiv(): AstNode {
    let left = this.parseUnary();
    while (this.peek().type === 'OP' && ['*', '/'].includes(this.peek().value)) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): AstNode {
    if (this.peek().type === 'OP' && ['-', '+'].includes(this.peek().value)) {
      const op = this.consume().value;
      return { kind: 'unary', op, arg: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): AstNode {
    const t = this.peek();
    if (t.type === 'NUMBER') {
      this.consume();
      return { kind: 'number', value: Number(t.value) };
    }
    if (t.type === 'STRING') {
      this.consume();
      return { kind: 'string', value: t.value };
    }
    if (t.type === 'LPAREN') {
      this.consume();
      const expr = this.parse();
      if (this.peek().type !== 'RPAREN') throw new Error('Missing closing parenthesis ")"');
      this.consume();
      return expr;
    }
    if (t.type === 'IDENT') {
      this.consume();
      const upper = t.value.toUpperCase();
      if (upper === 'TRUE') return { kind: 'bool', value: true };
      if (upper === 'FALSE') return { kind: 'bool', value: false };
      if (this.peek().type === 'LPAREN') {
        this.consume();
        const args: AstNode[] = [];
        if (this.peek().type !== 'RPAREN') {
          args.push(this.parse());
          while (this.peek().type === 'COMMA') {
            this.consume();
            args.push(this.parse());
          }
        }
        if (this.peek().type !== 'RPAREN') throw new Error(`Missing closing ")" for ${t.value}()`);
        this.consume();
        return { kind: 'call', name: upper, args };
      }

      const bracketIdx = t.value.indexOf('[');
      if (bracketIdx >= 0) {
        const tbl = t.value.slice(0, bracketIdx) || undefined;
        const col = t.value.slice(bracketIdx + 1, -1);
        return { kind: 'ref', table: tbl, column: col, raw: t.value };
      }
      return { kind: 'ref', table: t.value, raw: t.value };
    }

    throw new Error(`Unexpected token "${t.value || 'EOF'}" in DAX expression`);
  }
}

interface FilterContext {
  // tableName -> Map<colName, Set<string>>
  filters: Record<string, Record<string, Set<string> | null>>;
  inactiveRelOverride?: { col1: string; col2: string };
}

interface EvalContext {
  project: Project;
  filterCtx: FilterContext;
  vars: Record<string, unknown>;
  currentTable?: string;
  currentRow?: DataRow;
}

function cloneFilterCtx(fc: FilterContext): FilterContext {
  const next: Record<string, Record<string, Set<string> | null>> = {};
  for (const [tbl, cols] of Object.entries(fc.filters)) {
    next[tbl] = {};
    for (const [c, s] of Object.entries(cols)) {
      next[tbl][c] = s ? new Set(s) : null;
    }
  }
  return { filters: next, inactiveRelOverride: fc.inactiveRelOverride };
}

function findDataset(project: Project, tableName?: string): Dataset | undefined {
  if (!tableName) return project.datasets[0];
  return (
    project.datasets.find((d) => d.tableName.toLowerCase() === tableName.toLowerCase()) ||
    project.datasets.find((d) => d.name.toLowerCase() === tableName.toLowerCase())
  );
}

function getFilteredRows(project: Project, tableName: string, filterCtx: FilterContext): DataRow[] {
  const ds = findDataset(project, tableName);
  if (!ds) return [];

  // Direct filters on this table
  let rows = ds.rows;
  const direct = filterCtx.filters[ds.tableName];
  if (direct) {
    rows = rows.filter((r) => {
      for (const [col, allowed] of Object.entries(direct)) {
        if (allowed && !allowed.has(String(r[col] ?? ''))) return false;
      }
      return true;
    });
  }

  // Propagate filters from related dimension tables (1:N / N:1)
  for (const rel of project.relationships) {
    if (!rel.active) {
      if (
        !filterCtx.inactiveRelOverride ||
        !(
          (filterCtx.inactiveRelOverride.col1 === `${rel.fromTable}[${rel.fromColumn}]` &&
            filterCtx.inactiveRelOverride.col2 === `${rel.toTable}[${rel.toColumn}]`) ||
          (filterCtx.inactiveRelOverride.col2 === `${rel.fromTable}[${rel.fromColumn}]` &&
            filterCtx.inactiveRelOverride.col1 === `${rel.toTable}[${rel.toColumn}]`)
        )
      ) {
        continue;
      }
    }

    if (rel.fromTable === ds.tableName && filterCtx.filters[rel.toTable]) {
      const dimRows = getFilteredRows(project, rel.toTable, filterCtx);
      const allowedKeys = new Set(dimRows.map((dr) => String(dr[rel.toColumn] ?? '')));
      rows = rows.filter((r) => allowedKeys.has(String(r[rel.fromColumn] ?? '')));
    } else if (
      rel.crossFilterDirection === 'both' &&
      rel.toTable === ds.tableName &&
      filterCtx.filters[rel.fromTable]
    ) {
      const factRows = getFilteredRows(project, rel.fromTable, filterCtx);
      const allowedKeys = new Set(factRows.map((fr) => String(fr[rel.fromColumn] ?? '')));
      rows = rows.filter((r) => allowedKeys.has(String(r[rel.toColumn] ?? '')));
    }
  }

  return rows;
}

function lookupRelatedValue(
  project: Project,
  sourceTable: string,
  sourceRow: DataRow,
  targetTable: string,
  targetColumn: string
): unknown {
  const rel = project.relationships.find(
    (r) => r.active && r.fromTable === sourceTable && r.toTable === targetTable
  );
  if (!rel) return null;
  const dim = findDataset(project, targetTable);
  if (!dim) return null;
  const keyVal = String(sourceRow[rel.fromColumn] ?? '');
  const match = dim.rows.find((dr) => String(dr[rel.toColumn] ?? '') === keyVal);
  return match ? match[targetColumn] : null;
}

function evalAst(node: AstNode, ctx: EvalContext): unknown {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'string':
      return node.value;
    case 'bool':
      return node.value;

    case 'vars': {
      const nextVars = { ...ctx.vars };
      for (const b of node.bindings) {
        nextVars[b.name] = evalAst(b.expr, { ...ctx, vars: nextVars });
      }
      return evalAst(node.body, { ...ctx, vars: nextVars });
    }

    case 'ref': {
      if (!node.column && node.raw in ctx.vars) {
        return ctx.vars[node.raw];
      }
      if (ctx.currentRow && node.column) {
        if (!node.table || node.table === ctx.currentTable) {
          return ctx.currentRow[node.column] ?? null;
        }
        return lookupRelatedValue(
          ctx.project,
          ctx.currentTable || '',
          ctx.currentRow,
          node.table,
          node.column
        );
      }
      // Measure reference [Measure Name]
      if (!node.table && node.column) {
        const msr = ctx.project.measures.find(
          (m) => m.name.toLowerCase() === node.column!.toLowerCase()
        );
        if (msr) {
          return evaluateDaxExpression(ctx.project, msr.expression, ctx.filterCtx, ctx.currentTable, ctx.currentRow);
        }
      }
      return node.raw;
    }

    case 'unary': {
      const v = Number(evalAst(node.arg, ctx));
      return node.op === '-' ? -v : v;
    }

    case 'binary': {
      const l = evalAst(node.left, ctx);
      const r = evalAst(node.right, ctx);
      if (node.op === '+') return Number(l ?? 0) + Number(r ?? 0);
      if (node.op === '-') return Number(l ?? 0) - Number(r ?? 0);
      if (node.op === '*') return Number(l ?? 0) * Number(r ?? 0);
      if (node.op === '/') return Number(r) === 0 ? 0 : Number(l ?? 0) / Number(r);
      if (node.op === '&') return `${l ?? ''}${r ?? ''}`;
      if (node.op === '=' || node.op === '==') return String(l ?? '') === String(r ?? '');
      if (node.op === '<>' || node.op === '!=') return String(l ?? '') !== String(r ?? '');
      if (node.op === '>') return Number(l) > Number(r);
      if (node.op === '>=') return Number(l) >= Number(r);
      if (node.op === '<') return Number(l) < Number(r);
      if (node.op === '<=') return Number(l) <= Number(r);
      if (node.op === '&&') return Boolean(l) && Boolean(r);
      if (node.op === '||' || node.op.toUpperCase() === 'OR') return Boolean(l) || Boolean(r);
      return null;
    }

    case 'call':
      return evalFunction(node.name, node.args, ctx);
  }
}

function evalTableArg(node: AstNode, ctx: EvalContext): { tableName: string; rows: DataRow[] } {
  if (node.kind === 'ref') {
    const tbl = node.table || node.raw;
    return { tableName: tbl, rows: getFilteredRows(ctx.project, tbl, ctx.filterCtx) };
  }
  if (node.kind === 'call') {
    if (node.name === 'ALL' || node.name === 'REMOVEFILTERS') {
      const arg = node.args[0];
      const tbl = arg?.kind === 'ref' ? arg.table || arg.raw : ctx.currentTable || '';
      const ds = findDataset(ctx.project, tbl);
      return { tableName: ds?.tableName || tbl, rows: ds?.rows ?? [] };
    }
    if (node.name === 'FILTER') {
      const base = evalTableArg(node.args[0], ctx);
      const cond = node.args[1];
      const filtered = base.rows.filter((row) =>
        Boolean(evalAst(cond, { ...ctx, currentTable: base.tableName, currentRow: row }))
      );
      return { tableName: base.tableName, rows: filtered };
    }
    if (node.name === 'RELATEDTABLE') {
      const target = node.args[0];
      const tbl = target?.kind === 'ref' ? target.table || target.raw : '';
      const rows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
      if (ctx.currentRow && ctx.currentTable) {
        const rel = ctx.project.relationships.find(
          (r) => r.active && r.fromTable === tbl && r.toTable === ctx.currentTable
        );
        if (rel) {
          const key = String(ctx.currentRow[rel.toColumn] ?? '');
          return { tableName: tbl, rows: rows.filter((r) => String(r[rel.fromColumn] ?? '') === key) };
        }
      }
      return { tableName: tbl, rows };
    }
    if (node.name === 'VALUES' && node.args[0]?.kind === 'ref') {
      const ref = node.args[0];
      const tbl = ref.table || ctx.currentTable || '';
      const col = ref.column || '';
      const rows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
      const uniq = Array.from(new Set(rows.map((r) => r[col]).filter((v) => v !== null && v !== undefined)));
      return { tableName: tbl, rows: uniq.map((v) => ({ [col]: v })) };
    }
    if (node.name === 'TOPN') {
      const n = Number(evalAst(node.args[0], ctx));
      const base = evalTableArg(node.args[1], ctx);
      const orderExpr = node.args[2];
      const sorted = [...base.rows].sort((a, b) => {
        const va = Number(evalAst(orderExpr, { ...ctx, currentTable: base.tableName, currentRow: a }) ?? 0);
        const vb = Number(evalAst(orderExpr, { ...ctx, currentTable: base.tableName, currentRow: b }) ?? 0);
        return vb - va;
      });
      return { tableName: base.tableName, rows: sorted.slice(0, Math.max(0, n)) };
    }
  }
  return { tableName: ctx.currentTable || '', rows: [] };
}

function evalFunction(name: string, args: AstNode[], ctx: EvalContext): unknown {
  switch (name) {
    case 'SUM':
    case 'AVERAGE':
    case 'MIN':
    case 'MAX':
    case 'COUNT':
    case 'COUNTA':
    case 'DISTINCTCOUNT': {
      const ref = args[0];
      if (ref?.kind !== 'ref' || !ref.column) {
        throw new Error(`${name}() requires a Table[Column] reference.`);
      }
      const tbl = ref.table || ctx.currentTable || ctx.project.datasets[0]?.tableName || '';
      const rows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
      const vals = rows.map((r) => r[ref.column!]).filter((v) => v !== null && v !== undefined && v !== '');
      if (name === 'COUNT' || name === 'COUNTA') return vals.length;
      if (name === 'DISTINCTCOUNT') return new Set(vals.map(String)).size;

      const nums = vals.map(Number).filter(Number.isFinite);
      if (nums.length === 0) return 0;
      if (name === 'SUM') return Number(nums.reduce((a, b) => a + b, 0).toFixed(4));
      if (name === 'AVERAGE') return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4));
      if (name === 'MIN') return Math.min(...nums);
      if (name === 'MAX') return Math.max(...nums);
      return 0;
    }

    case 'COUNTROWS': {
      const tbl = args[0] ? evalTableArg(args[0], ctx) : { tableName: ctx.currentTable || '', rows: getFilteredRows(ctx.project, ctx.currentTable || '', ctx.filterCtx) };
      return tbl.rows.length;
    }

    case 'SUMX':
    case 'AVERAGEX': {
      const base = evalTableArg(args[0], ctx);
      const expr = args[1];
      if (base.rows.length === 0) return 0;
      let sum = 0;
      for (const row of base.rows) {
        const val = Number(evalAst(expr, { ...ctx, currentTable: base.tableName, currentRow: row }) ?? 0);
        if (Number.isFinite(val)) sum += val;
      }
      return name === 'SUMX'
        ? Number(sum.toFixed(4))
        : Number((sum / base.rows.length).toFixed(4));
    }

    case 'CALCULATE': {
      const expr = args[0];
      const nextCtx = cloneFilterCtx(ctx.filterCtx);

      for (const fArg of args.slice(1)) {
        if (fArg.kind === 'call' && (fArg.name === 'ALL' || fArg.name === 'REMOVEFILTERS')) {
          const target = fArg.args[0];
          if (target?.kind === 'ref') {
            const tbl = target.table || target.raw;
            if (target.column && nextCtx.filters[tbl]) {
              delete nextCtx.filters[tbl][target.column];
            } else {
              delete nextCtx.filters[tbl];
            }
          }
        } else if (fArg.kind === 'call' && fArg.name === 'ALLEXCEPT') {
          const tblRef = fArg.args[0];
          const tbl = tblRef?.kind === 'ref' ? tblRef.table || tblRef.raw : '';
          const keepCols = new Set(
            fArg.args.slice(1).map((a) => (a.kind === 'ref' ? a.column || '' : ''))
          );
          if (nextCtx.filters[tbl]) {
            for (const col of Object.keys(nextCtx.filters[tbl])) {
              if (!keepCols.has(col)) delete nextCtx.filters[tbl][col];
            }
          }
        } else if (fArg.kind === 'call' && fArg.name === 'USERELATIONSHIP') {
          const c1 = fArg.args[0]?.kind === 'ref' ? fArg.args[0].raw : '';
          const c2 = fArg.args[1]?.kind === 'ref' ? fArg.args[1].raw : '';
          nextCtx.inactiveRelOverride = { col1: c1, col2: c2 };
        } else if (fArg.kind === 'binary' && fArg.left.kind === 'ref' && fArg.left.column) {
          const tbl = fArg.left.table || ctx.currentTable || ctx.project.datasets[0]?.tableName || '';
          const col = fArg.left.column;
          const ds = findDataset(ctx.project, tbl);
          if (ds) {
            const matching = ds.rows
              .filter((r) => {
                const lhs = r[col];
                const rhs = evalAst(fArg.right, ctx);
                if (fArg.op === '=' || fArg.op === '==') return String(lhs ?? '') === String(rhs ?? '');
                if (fArg.op === '<>' || fArg.op === '!=') return String(lhs ?? '') !== String(rhs ?? '');
                if (fArg.op === '>') return Number(lhs) > Number(rhs);
                if (fArg.op === '>=') return Number(lhs) >= Number(rhs);
                if (fArg.op === '<') return Number(lhs) < Number(rhs);
                if (fArg.op === '<=') return Number(lhs) <= Number(rhs);
                return false;
              })
              .map((r) => String(r[col] ?? ''));
            if (!nextCtx.filters[ds.tableName]) nextCtx.filters[ds.tableName] = {};
            nextCtx.filters[ds.tableName][col] = new Set(matching);
          }
        } else if (fArg.kind === 'call' && fArg.name === 'FILTER') {
          const res = evalTableArg(fArg, { ...ctx, filterCtx: nextCtx });
          const ds = findDataset(ctx.project, res.tableName);
          if (ds) {
            const pk = ds.primaryKey?.[0] || ds.columns[0]?.name;
            if (pk) {
              if (!nextCtx.filters[ds.tableName]) nextCtx.filters[ds.tableName] = {};
              nextCtx.filters[ds.tableName][pk] = new Set(res.rows.map((r) => String(r[pk] ?? '')));
            }
          }
        } else if (fArg.kind === 'call' && (fArg.name === 'SAMEPERIODLASTYEAR' || fArg.name === 'DATEADD' || fArg.name === 'DATESYTD')) {
          const dateRef = fArg.args[0];
          if (dateRef?.kind === 'ref' && dateRef.column) {
            const tbl = dateRef.table || ctx.currentTable || '';
            const curRows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
            const curDates = curRows.map((r) => String(r[dateRef.column!] ?? '')).filter(Boolean).sort();
            const ds = findDataset(ctx.project, tbl);
            if (ds && curDates.length > 0) {
              let allowedDates: string[] = [];
              if (fArg.name === 'SAMEPERIODLASTYEAR') {
                const shifted = new Set(
                  curDates.map((d) => {
                    const dt = new Date(`${d.slice(0, 10)}T00:00:00Z`);
                    dt.setUTCFullYear(dt.getUTCFullYear() - 1);
                    return dt.toISOString().slice(0, 10);
                  })
                );
                allowedDates = ds.rows
                  .map((r) => String(r[dateRef.column!] ?? '').slice(0, 10))
                  .filter((d) => shifted.has(d));
              } else if (fArg.name === 'DATESYTD') {
                const maxD = curDates[curDates.length - 1].slice(0, 10);
                const yr = maxD.slice(0, 4);
                allowedDates = ds.rows
                  .map((r) => String(r[dateRef.column!] ?? '').slice(0, 10))
                  .filter((d) => d.startsWith(yr) && d <= maxD);
              } else if (fArg.name === 'DATEADD') {
                const offset = Number(evalAst(fArg.args[1], ctx));
                const unit = (fArg.args[2]?.kind === 'ref' ? fArg.args[2].raw : String(evalAst(fArg.args[2], ctx))).toUpperCase();
                const shifted = new Set(
                  curDates.map((d) => {
                    const dt = new Date(`${d.slice(0, 10)}T00:00:00Z`);
                    if (unit === 'YEAR') dt.setUTCFullYear(dt.getUTCFullYear() + offset);
                    else if (unit === 'QUARTER') dt.setUTCMonth(dt.getUTCMonth() + offset * 3);
                    else if (unit === 'MONTH') dt.setUTCMonth(dt.getUTCMonth() + offset);
                    else dt.setUTCDate(dt.getUTCDate() + offset);
                    return dt.toISOString().slice(0, 10);
                  })
                );
                allowedDates = ds.rows
                  .map((r) => String(r[dateRef.column!] ?? '').slice(0, 10))
                  .filter((d) => shifted.has(d));
              }
              if (!nextCtx.filters[ds.tableName]) nextCtx.filters[ds.tableName] = {};
              nextCtx.filters[ds.tableName][dateRef.column] = new Set(allowedDates);
            }
          }
        }
      }

      return evalAst(expr, { ...ctx, filterCtx: nextCtx });
    }

    case 'TOTALYTD':
    case 'TOTALMTD':
    case 'TOTALQTD': {
      const expr = args[0];
      const dateRef = args[1];
      if (dateRef?.kind !== 'ref' || !dateRef.column) {
        throw new Error(`${name}() requires a date column as second argument.`);
      }
      const tbl = dateRef.table || ctx.currentTable || ctx.project.datasets[0]?.tableName || '';
      const curRows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
      const dates = curRows.map((r) => String(r[dateRef.column!] ?? '').slice(0, 10)).filter(Boolean).sort();
      if (dates.length === 0) return 0;
      const maxD = dates[dates.length - 1];
      const ds = findDataset(ctx.project, tbl);
      if (!ds) return 0;

      const maxYr = maxD.slice(0, 4);
      const maxYm = maxD.slice(0, 7);
      const maxQ = Math.floor((Number(maxD.slice(5, 7)) - 1) / 3);

      const allowed = ds.rows
        .map((r) => String(r[dateRef.column!] ?? '').slice(0, 10))
        .filter((d) => {
          if (d > maxD) return false;
          if (name === 'TOTALYTD') return d.startsWith(maxYr);
          if (name === 'TOTALMTD') return d.startsWith(maxYm);
          const q = Math.floor((Number(d.slice(5, 7)) - 1) / 3);
          return d.startsWith(maxYr) && q === maxQ;
        });

      const nextCtx = cloneFilterCtx(ctx.filterCtx);
      if (!nextCtx.filters[ds.tableName]) nextCtx.filters[ds.tableName] = {};
      nextCtx.filters[ds.tableName][dateRef.column] = new Set(allowed);
      return evalAst(expr, { ...ctx, filterCtx: nextCtx });
    }

    case 'DIVIDE': {
      const num = Number(evalAst(args[0], ctx) ?? 0);
      const den = Number(evalAst(args[1], ctx) ?? 0);
      const alt = args[2] ? evalAst(args[2], ctx) : 0;
      return den === 0 || !Number.isFinite(den) ? alt : Number((num / den).toFixed(6));
    }

    case 'IF': {
      const cond = Boolean(evalAst(args[0], ctx));
      return cond ? evalAst(args[1], ctx) : args[2] ? evalAst(args[2], ctx) : null;
    }

    case 'SWITCH': {
      const target = evalAst(args[0], ctx);
      for (let i = 1; i + 1 < args.length; i += 2) {
        if (String(evalAst(args[i], ctx)) === String(target)) {
          return evalAst(args[i + 1], ctx);
        }
      }
      return args.length % 2 === 0 ? evalAst(args[args.length - 1], ctx) : null;
    }

    case 'SELECTEDVALUE': {
      const ref = args[0];
      const alt = args[1] ? evalAst(args[1], ctx) : null;
      if (ref?.kind !== 'ref' || !ref.column) return alt;
      const tbl = ref.table || ctx.currentTable || '';
      const rows = getFilteredRows(ctx.project, tbl, ctx.filterCtx);
      const uniq = new Set(rows.map((r) => String(r[ref.column!] ?? '')).filter(Boolean));
      return uniq.size === 1 ? Array.from(uniq)[0] : alt;
    }

    case 'RELATED': {
      const ref = args[0];
      if (!ctx.currentRow || ref?.kind !== 'ref' || !ref.table || !ref.column) return null;
      return lookupRelatedValue(ctx.project, ctx.currentTable || '', ctx.currentRow, ref.table, ref.column);
    }

    case 'LOOKUPVALUE': {
      const resultRef = args[0];
      const searchColRef = args[1];
      const searchVal = evalAst(args[2], ctx);
      if (resultRef?.kind !== 'ref' || searchColRef?.kind !== 'ref') return null;
      const tbl = resultRef.table || searchColRef.table || '';
      const ds = findDataset(ctx.project, tbl);
      if (!ds) return null;
      const match = ds.rows.find((r) => String(r[searchColRef.column!] ?? '') === String(searchVal ?? ''));
      return match ? match[resultRef.column!] : null;
    }

    case 'AND':
      return args.every((a) => Boolean(evalAst(a, ctx)));
    case 'OR':
      return args.some((a) => Boolean(evalAst(a, ctx)));
    case 'NOT':
      return !Boolean(evalAst(args[0], ctx));
    case 'ISBLANK': {
      const v = evalAst(args[0], ctx);
      return v === null || v === undefined || v === '';
    }
    case 'COALESCE': {
      for (const a of args) {
        const v = evalAst(a, ctx);
        if (v !== null && v !== undefined && v !== '') return v;
      }
      return null;
    }
    case 'ROUND':
      return Number(Number(evalAst(args[0], ctx)).toFixed(Number(args[1] ? evalAst(args[1], ctx) : 0)));
    case 'ABS':
      return Math.abs(Number(evalAst(args[0], ctx)));

    case 'RANKX': {
      const base = evalTableArg(args[0], ctx);
      const expr = args[1];
      const curScore = Number(evalAst(expr, ctx) ?? 0);
      const scores = base.rows
        .map((r) => Number(evalAst(expr, { ...ctx, currentTable: base.tableName, currentRow: r }) ?? 0))
        .sort((a, b) => b - a);
      return scores.indexOf(curScore) + 1;
    }

    default:
      throw new Error(`DAX function "${name}" is not supported in this execution engine.`);
  }
}

export function evaluateDaxExpression(
  project: Project,
  expression: string,
  filterCtx: FilterContext = { filters: {} },
  currentTable?: string,
  currentRow?: DataRow
): unknown {
  const tokens = tokenizeDax(expression);
  const parser = new DaxParser(tokens);
  const ast = parser.parse();
  return evalAst(ast, {
    project,
    filterCtx,
    vars: {},
    currentTable,
    currentRow,
  });
}

export interface DaxEvaluationOutput {
  scalarResult: unknown;
  breakdown?: Array<{ dimension: string; value: unknown }>;
  durationMs: number;
  usedFunctions: string[];
}

export function executeDaxWithBreakdown(
  project: Project,
  expression: string,
  groupByTable?: string,
  groupByColumn?: string
): DaxEvaluationOutput {
  const start = performance.now();
  const tokens = tokenizeDax(expression);
  const parser = new DaxParser(tokens);
  const ast = parser.parse();

  const usedFunctions = Array.from(
    new Set(
      tokens
        .filter((t, idx) => t.type === 'IDENT' && tokens[idx + 1]?.type === 'LPAREN')
        .map((t) => t.value.toUpperCase())
    )
  );

  const scalarResult = evalAst(ast, {
    project,
    filterCtx: { filters: {} },
    vars: {},
  });

  let breakdown: Array<{ dimension: string; value: unknown }> | undefined;
  if (groupByTable && groupByColumn) {
    const ds = findDataset(project, groupByTable);
    if (ds) {
      const distinctVals = Array.from(
        new Set(ds.rows.map((r) => String(r[groupByColumn] ?? 'Unknown')))
      ).slice(0, 30);

      breakdown = distinctVals.map((val) => {
        const fc: FilterContext = {
          filters: {
            [ds.tableName]: {
              [groupByColumn]: new Set([val]),
            },
          },
        };
        const value = evalAst(ast, {
          project,
          filterCtx: fc,
          vars: {},
        });
        return { dimension: val, value };
      });
    }
  }

  return {
    scalarResult,
    breakdown,
    durationMs: Number((performance.now() - start).toFixed(2)),
    usedFunctions,
  };
}

export function computeCalculatedColumn(
  project: Project,
  tableName: string,
  expression: string
): Array<string | number | boolean | null> {
  const ds = findDataset(project, tableName);
  if (!ds) throw new Error(`Table "${tableName}" not found.`);
  const tokens = tokenizeDax(expression);
  const ast = new DaxParser(tokens).parse();
  return ds.rows.map((row) => {
    const val = evalAst(ast, {
      project,
      filterCtx: { filters: {} },
      vars: {},
      currentTable: ds.tableName,
      currentRow: row,
    });
    if (val === undefined || val === null) return null;
    if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') return val;
    return String(val);
  });
}

export async function generateAiDaxFormula(
  requirement: string,
  project: Project
): Promise<{
  measureName: string;
  tableName: string;
  expression: string;
  format: 'currency' | 'percent' | 'number' | 'integer';
  explanation: string;
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required for AI DAX generation.');
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const supportedList = DAX_FUNCTION_CATALOG.filter((f) => f.support === 'Full')
    .map((f) => f.name)
    .join(', ');

  const schemaSummary = project.datasets.map((d) => ({
    tableName: d.tableName,
    role: d.role,
    columns: d.columns.map((c) => `${c.name} (${c.type})`),
  }));

  const prompt = `You are a Microsoft Power BI DAX architect. Write a valid DAX measure for the following business requirement using ONLY the tables, columns, and supported DAX functions listed below.

Supported DAX functions: ${supportedList}

Project Schema:
${JSON.stringify(schemaSummary, null, 2)}

Relationships:
${JSON.stringify(project.relationships, null, 2)}

Requirement: "${requirement}"`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          measureName: { type: 'string' },
          tableName: { type: 'string' },
          expression: { type: 'string' },
          format: { type: 'string', enum: ['currency', 'percent', 'number', 'integer'] },
          explanation: { type: 'string' },
        },
        required: ['measureName', 'tableName', 'expression', 'format', 'explanation'],
      },
    },
    store: false,
  });

  return JSON.parse(interaction.output_text || '{}');
}
