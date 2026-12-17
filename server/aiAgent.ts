import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  AiChatMessage,
  AggregationType,
  ChartType,
  DashboardPage,
  DashboardWidget,
  DataRow,
  Project,
} from '../src/types/bi.ts';
import {
  computeDescriptiveStats,
  computeParetoAbc,
  computeTimeSeriesForecast,
  detectOutliers,
} from './analytics.ts';
import { executeDaxWithBreakdown } from './daxEngine.ts';
import { executeSql } from './sqlEngine.ts';

function getAiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function runAiAnalystTurn(
  project: Project,
  question: string
): Promise<AiChatMessage> {
  const ai = getAiClient();
  const dbFileName = project.databases[0]?.fileName;

  let executedSql = '';
  let executedDax = '';
  let lastResultRows: DataRow[] = [];
  const usedTables = new Set<string>();
  const usedColumns = new Set<string>();

  const schemaSummary = project.datasets.map((d) => ({
    datasetId: d.id,
    tableName: d.tableName,
    role: d.role,
    rowCount: d.totalRowsOnDisk ?? d.rowCount,
    indexedSampleRows: d.rowCount,
    storageMode: d.storageMode ?? 'memory',
    fileSizeBytes: d.fileSizeBytes ?? null,
    columns: d.columns.map((c) => `${c.name} (${c.type})`),
    sampleRow: d.rows[0] ?? null,
  }));

  const tools = [
    {
      type: 'function' as const,
      name: 'execute_sql_query',
      description:
        'Execute a read-only SQLite SELECT query against the project tables to retrieve exact numerical answers, aggregations, YoY comparisons, rankings, or filtered rows.',
      parameters: {
        type: 'object',
        properties: {
          sql: {
            type: 'string',
            description: 'Valid SQLite SELECT query using exact table and column names.',
          },
          sourceTables: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of table names referenced in the query.',
          },
        },
        required: ['sql'],
      },
    },
    {
      type: 'function' as const,
      name: 'evaluate_dax_expression',
      description:
        'Evaluate a DAX expression or measure against the project data model, optionally grouped by a table column.',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Valid DAX formula.' },
          groupByTable: { type: 'string' },
          groupByColumn: { type: 'string' },
        },
        required: ['expression'],
      },
    },
    {
      type: 'function' as const,
      name: 'run_advanced_analysis',
      description:
        'Run statistical forecasting, Pareto 80/20 ABC analysis, descriptive stats, or anomaly detection on a dataset.',
      parameters: {
        type: 'object',
        properties: {
          analysisType: {
            type: 'string',
            enum: ['forecast', 'pareto', 'outliers', 'stats'],
          },
          tableName: { type: 'string' },
          dateOrCategoryColumn: { type: 'string' },
          valueColumn: { type: 'string' },
          horizonMonths: { type: 'integer' },
        },
        required: ['analysisType', 'tableName'],
      },
    },
  ];

  const recentHistory = project.aiConversation
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Analyst'}: ${m.content}`)
    .join('\n');

  const systemInstruction = `You are DataVance's Principal AI Data Analyst.
CRITICAL INTEGRITY RULES:
1. NEVER fabricate, estimate, or guess any numbers. You MUST call execute_sql_query, evaluate_dax_expression, or run_advanced_analysis to compute answers from the actual project data.
2. Always reference exact source tables and columns used in your explanation.
3. If the available datasets lack columns required to answer the question, clearly state what is missing instead of inventing data.
4. Keep explanations executive-ready, concise, and grounded strictly in tool outputs.
5. After getting tool results, provide a clear textual analysis AND include a JSON chart recommendation block ONLY IF you want to suggest a chart, or simply answer clearly—we will also ask for structured recommendation metadata in the final JSON turn.

Project Name: ${project.name}
Available Tables & Columns:
${JSON.stringify(schemaSummary, null, 2)}

Data Model Relationships:
${JSON.stringify(project.relationships, null, 2)}

Defined DAX Measures:
${JSON.stringify(project.measures.map((m) => ({ name: m.name, table: m.tableName, expr: m.expression })), null, 2)}

Recent Conversation Context:
${recentHistory || 'None'}`;

  let interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: question,
    system_instruction: systemInstruction,
    tools,
    store: false,
  });

  const turnHistory: Array<Record<string, unknown>> = [
    { type: 'user_input', content: [{ type: 'text', text: question }] },
  ];

  // Up to 4 tool-calling iterations
  for (let iter = 0; iter < 4; iter++) {
    const calls = (interaction.steps ?? []).filter(
      (s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call'
    );
    if (calls.length === 0) break;

    turnHistory.push(...(interaction.steps ?? []));

    const resultSteps = await Promise.all(
      calls.map(async (call) => {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        let output: unknown;
        try {
          if (call.name === 'execute_sql_query') {
            const sql = String(args.sql || '');
            executedSql = sql;
            if (!dbFileName) throw new Error('No SQLite database found for project.');
            const res = await executeSql(dbFileName, sql, { readOnly: true });
            lastResultRows = res.rows.slice(0, 50);
            res.columns.forEach((c) => usedColumns.add(c));
            ((args.sourceTables as string[]) || []).forEach((t) => usedTables.add(t));
            output = {
              columns: res.columns,
              rowCount: res.rowCount,
              rows: res.rows.slice(0, 50),
            };
          } else if (call.name === 'evaluate_dax_expression') {
            const expr = String(args.expression || '');
            executedDax = expr;
            const res = executeDaxWithBreakdown(
              project,
              expr,
              args.groupByTable as string | undefined,
              args.groupByColumn as string | undefined
            );
            if (res.breakdown) {
              lastResultRows = res.breakdown.map((b) => ({
                [String(args.groupByColumn || 'dimension')]: b.dimension,
                value: typeof b.value === 'number' || typeof b.value === 'string' ? b.value : String(b.value),
              }));
            }
            output = res;
          } else if (call.name === 'run_advanced_analysis') {
            const tblName = String(args.tableName || '');
            const ds = project.datasets.find((d) => d.tableName === tblName) ?? project.datasets[0];
            if (!ds) throw new Error('Dataset not found.');
            usedTables.add(ds.tableName);
            const aType = String(args.analysisType);
            if (aType === 'forecast') {
              const fc = computeTimeSeriesForecast(
                ds,
                String(args.dateOrCategoryColumn || ds.columns.find((c) => c.type === 'date')?.name || ''),
                String(args.valueColumn || ds.columns.find((c) => c.type === 'number')?.name || ''),
                Number(args.horizonMonths || 6)
              );
              lastResultRows = fc.series.map((s) => ({
                period: s.period,
                actual: s.actual ?? null,
                forecast: s.forecast,
              }));
              output = fc;
            } else if (aType === 'pareto') {
              const pr = computeParetoAbc(
                ds,
                String(args.dateOrCategoryColumn || ''),
                String(args.valueColumn || '')
              );
              lastResultRows = pr.slice(0, 30);
              output = { items: pr.slice(0, 30) };
            } else if (aType === 'outliers') {
              const ol = detectOutliers(ds, String(args.valueColumn || ''));
              output = ol;
            } else {
              output = computeDescriptiveStats(ds);
            }
          } else {
            output = { error: `Unknown tool: ${call.name}` };
          }
        } catch (err) {
          output = { error: err instanceof Error ? err.message : String(err) };
        }

        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output),
        };
      })
    );

    turnHistory.push(...resultSteps);

    interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: turnHistory as never,
      system_instruction: systemInstruction,
      tools,
      store: false,
    });
  }

  const answerText =
    interaction.output_text?.trim() ||
    'Analysis completed. See the computed data table below.';

  // Build chart recommendation when result rows exist
  let recommendedChart: AiChatMessage['recommendedChart'];
  if (lastResultRows.length > 0) {
    const cols = Object.keys(lastResultRows[0]);
    const numericCols = cols.filter((c) => typeof lastResultRows[0][c] === 'number');
    const dimCol = cols.find((c) => typeof lastResultRows[0][c] !== 'number') || cols[0];
    if (numericCols.length > 0 && lastResultRows.length > 1) {
      const isTime = /date|month|year|period/i.test(dimCol);
      recommendedChart = {
        chartType: isTime ? 'line' : lastResultRows.length <= 6 ? 'donut' : 'bar',
        title: question.slice(0, 60),
        xField: dimCol,
        yFields: numericCols.slice(0, 2),
        aggregation: 'sum',
      };
    } else if (lastResultRows.length === 1 && numericCols.length > 0) {
      recommendedChart = {
        chartType: 'kpi',
        title: question.slice(0, 60),
        xField: dimCol,
        yFields: [numericCols[0]],
        aggregation: 'sum',
      };
    }
  }

  return {
    id: `msg_${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: answerText,
    timestamp: new Date().toISOString(),
    sql: executedSql || undefined,
    dax: executedDax || undefined,
    sourceTables: Array.from(usedTables),
    sourceColumns: Array.from(usedColumns),
    resultRows: lastResultRows.length > 0 ? lastResultRows : undefined,
    recommendedChart,
  };
}

export async function generateAiSqlQuery(
  project: Project,
  promptText: string
): Promise<{ sql: string; explanation: string; optimizationTip: string }> {
  const ai = getAiClient();
  const schemaSummary = project.datasets.map((d) => ({
    tableName: d.tableName,
    columns: d.columns.map((c) => `${c.name} (${c.type})`),
  }));

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: `Write a clean, valid SQLite query for this request using ONLY the tables and columns below.
Schema:
${JSON.stringify(schemaSummary, null, 2)}

Request: "${promptText}"`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sql: { type: 'string' },
          explanation: { type: 'string' },
          optimizationTip: { type: 'string' },
        },
        required: ['sql', 'explanation', 'optimizationTip'],
      },
    },
    store: false,
  });

  return JSON.parse(interaction.output_text || '{}');
}

export async function generateAiDashboardFromPrompt(
  project: Project,
  promptText: string,
  templateName = 'Custom AI Dashboard'
): Promise<DashboardPage> {
  const ai = getAiClient();
  const schemaSummary = project.datasets.map((d) => ({
    datasetId: d.id,
    name: d.name,
    tableName: d.tableName,
    columns: d.columns.map((c) => `${c.name} (${c.type})`),
  }));

  const allowedCharts: ChartType[] = [
    'kpi', 'bar', 'column', 'stacked_bar', 'line', 'area', 'combo',
    'pie', 'donut', 'scatter', 'waterfall', 'funnel', 'treemap',
    'pareto', 'radar', 'gauge', 'geo_map', 'table',
  ];

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: `Design a complete, executive BI dashboard layout for: "${promptText}" (Template style: ${templateName}).
Select ONLY actual datasetId, xField, and yFields that exist in the schema below! Include 3-4 KPI cards (colSpan: 3), 2-4 analytical charts (colSpan: 4, 6, or 8), and 1 summary table if helpful.

Available Datasets:
${JSON.stringify(schemaSummary, null, 2)}

Allowed chartType values: ${allowedCharts.join(', ')}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          slicerFields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                datasetId: { type: 'string' },
                field: { type: 'string' },
              },
              required: ['label', 'datasetId', 'field'],
            },
          },
          widgets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                subtitle: { type: 'string' },
                chartType: { type: 'string' },
                datasetId: { type: 'string' },
                xField: { type: 'string' },
                yFields: { type: 'array', items: { type: 'string' } },
                aggregation: { type: 'string', enum: ['sum', 'avg', 'count', 'min', 'max', 'distinct'] },
                colSpan: { type: 'integer' },
              },
              required: ['title', 'chartType', 'datasetId', 'xField', 'yFields', 'aggregation', 'colSpan'],
            },
          },
        },
        required: ['name', 'widgets'],
      },
    },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text || '{}') as {
    name: string;
    slicerFields?: Array<{ label: string; datasetId: string; field: string }>;
    widgets: Array<{
      title: string;
      subtitle?: string;
      chartType: ChartType;
      datasetId: string;
      xField: string;
      yFields: string[];
      aggregation: AggregationType;
      colSpan: number;
    }>;
  };

  const validWidgets: DashboardWidget[] = (parsed.widgets ?? []).map((w) => {
    const ds = project.datasets.find((d) => d.id === w.datasetId) ?? project.datasets[0];
    const colNames = new Set(ds.columns.map((c) => c.name));
    const fallbackX = ds.columns.find((c) => c.type === 'string' || c.type === 'date')?.name || ds.columns[0]?.name || '';
    const fallbackY = ds.columns.find((c) => c.type === 'number' || c.type === 'integer')?.name || ds.columns[0]?.name || '';
    const safeX = colNames.has(w.xField) ? w.xField : fallbackX;
    const safeYs = (w.yFields ?? []).filter((f) => colNames.has(f));
    return {
      id: `w_${crypto.randomBytes(4).toString('hex')}`,
      title: w.title,
      subtitle: w.subtitle,
      chartType: allowedCharts.includes(w.chartType) ? w.chartType : 'column',
      datasetId: ds.id,
      xField: safeX,
      yFields: safeYs.length > 0 ? safeYs : [fallbackY],
      aggregation: w.aggregation || 'sum',
      sortBy: w.chartType === 'line' || w.chartType === 'area' ? 'label_asc' : 'value_desc',
      colSpan: [3, 4, 6, 8, 12].includes(w.colSpan) ? w.colSpan : 6,
      showLegend: true,
      showLabels: true,
    };
  });

  const validSlicers = (parsed.slicerFields ?? [])
    .slice(0, 3)
    .map((s) => {
      const ds = project.datasets.find((d) => d.id === s.datasetId) ?? project.datasets[0];
      const field = ds.columns.some((c) => c.name === s.field)
        ? s.field
        : ds.columns.find((c) => c.type === 'string')?.name || ds.columns[0]?.name || '';
      return {
        id: `slc_${crypto.randomBytes(3).toString('hex')}`,
        label: s.label || field,
        datasetId: ds.id,
        field,
        selectedValues: [],
      };
    });

  return {
    id: `dash_${crypto.randomBytes(4).toString('hex')}`,
    name: parsed.name || templateName,
    template: templateName,
    theme: 'meridian',
    slicers: validSlicers,
    widgets: validWidgets,
    bookmarks: [],
    createdAt: new Date().toISOString(),
  };
}

export async function generateExecutiveReport(
  project: Project,
  reportType: string
): Promise<{
  title: string;
  generatedAt: string;
  executiveSummary: string;
  kpiHighlights: Array<{ label: string; value: string; context: string }>;
  findings: Array<{ heading: string; detail: string; impact: 'positive' | 'warning' | 'risk' }>;
  recommendations: string[];
}> {
  const ai = getAiClient();
  const dbFileName = project.databases[0]?.fileName;

  // Gather real computed stats across datasets
  const datasetMetrics: Array<Record<string, unknown>> = [];
  for (const ds of project.datasets) {
    const stats = computeDescriptiveStats(ds);
    const dimCol = ds.columns.find((c) => c.type === 'string' && !c.name.endsWith('_id'))?.name;
    const valCol = ds.columns.find((c) => c.type === 'number' || c.type === 'integer')?.name;
    const topBreakdown =
      dimCol && valCol && dbFileName
        ? (
            await executeSql(
              dbFileName,
              `SELECT "${dimCol}" AS grp, ROUND(SUM("${valCol}"), 2) AS total, COUNT(*) AS cnt FROM "${ds.tableName}" GROUP BY "${dimCol}" ORDER BY total DESC LIMIT 8;`,
              { readOnly: true }
            )
          ).rows
        : [];
    datasetMetrics.push({
      tableName: ds.tableName,
      rowCount: ds.rowCount,
      numericStats: stats,
      topBreakdown,
    });
  }

  const measureResults = project.measures.map((m) => {
    try {
      const res = executeDaxWithBreakdown(project, m.expression);
      return { name: m.name, format: m.format, value: res.scalarResult };
    } catch {
      return { name: m.name, format: m.format, value: null };
    }
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: `Generate a ${reportType} report for project "${project.name}" strictly from these verified computations. Do NOT invent any numbers outside this payload.

Computed DAX Measures:
${JSON.stringify(measureResults, null, 2)}

Dataset Statistics & Breakdowns:
${JSON.stringify(datasetMetrics, null, 2)}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          executiveSummary: { type: 'string' },
          kpiHighlights: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                value: { type: 'string' },
                context: { type: 'string' },
              },
              required: ['label', 'value', 'context'],
            },
          },
          findings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                heading: { type: 'string' },
                detail: { type: 'string' },
                impact: { type: 'string', enum: ['positive', 'warning', 'risk'] },
              },
              required: ['heading', 'detail', 'impact'],
            },
          },
          recommendations: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['title', 'executiveSummary', 'kpiHighlights', 'findings', 'recommendations'],
      },
    },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text || '{}');
  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
  };
}
