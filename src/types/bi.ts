export type ColumnDataType = 'string' | 'number' | 'integer' | 'date' | 'boolean';

export interface ColumnProfile {
  name: string;
  type: ColumnDataType;
  nullable: boolean;
  nullCount: number;
  nullPercent: number;
  distinctCount: number;
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | null;
  median?: number | null;
  stdDev?: number | null;
  topValues: Array<{ value: string; count: number }>;
  sampleValues: Array<string | number | boolean | null>;
  isPrimaryKeyCandidate: boolean;
}

export interface DatasetQualityReport {
  rowCount: number;
  columnCount: number;
  duplicateRows: number;
  totalMissingCells: number;
  completenessPercent: number;
  columns: ColumnProfile[];
}

export type TransformType =
  | 'remove_duplicates'
  | 'fill_missing'
  | 'drop_missing'
  | 'replace_values'
  | 'split_column'
  | 'combine_columns'
  | 'change_type'
  | 'trim_case'
  | 'filter_rows'
  | 'rename_column'
  | 'drop_column'
  | 'calculated_column'
  | 'conditional_column'
  | 'group_aggregate'
  | 'pivot'
  | 'unpivot'
  | 'merge_join'
  | 'append_union'
  | 'date_extract';

export interface TransformStep {
  id: string;
  type: TransformType;
  label: string;
  params: Record<string, unknown>;
  appliedAt: string;
  rowsBefore: number;
  rowsAfter: number;
}

export interface LineageRecord {
  sourceType: string;
  fileName?: string;
  importedAt: string;
  importedBy: string;
  refreshHistory: Array<{
    timestamp: string;
    rowsLoaded: number;
    mode: 'full' | 'incremental' | 'transform';
    note: string;
  }>;
}

export type DataRow = Record<string, string | number | boolean | null>;

export interface Dataset {
  id: string;
  name: string;
  tableName: string;
  sourceType: 'csv' | 'xlsx' | 'json' | 'jsonl' | 'xml' | 'pdf' | 'sql' | 'api' | 'sqlite' | 'generated' | 'sample';
  fileName?: string;
  role: 'fact' | 'dimension' | 'unassigned';
  primaryKey?: string[];
  columns: Array<{ name: string; type: ColumnDataType }>;
  rows: DataRow[];
  rowCount: number;
  storageMode?: 'memory' | 'streaming_disk' | 'local_sampled';
  fileSizeBytes?: number;
  totalRowsOnDisk?: number;
  diskPath?: string;
  sampleRatio?: number;
  profile: DatasetQualityReport;
  transforms: TransformStep[];
  undoSnapshots?: Array<{ rows: DataRow[]; columns: Array<{ name: string; type: ColumnDataType }>; transforms: TransformStep[] }>;
  redoSnapshots?: Array<{ rows: DataRow[]; columns: Array<{ name: string; type: ColumnDataType }>; transforms: TransformStep[] }>;
  lineage: LineageRecord;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Relationship {
  id: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  cardinality: '1:1' | '1:N' | 'N:1' | 'N:M';
  crossFilterDirection: 'single' | 'both';
  active: boolean;
  isAiRecommended?: boolean;
  confidence?: number;
  reason?: string;
}

export interface Hierarchy {
  id: string;
  name: string;
  tableName: string;
  levels: string[];
}

export interface DaxMeasure {
  id: string;
  name: string;
  tableName: string;
  expression: string;
  format: 'currency' | 'percent' | 'number' | 'integer';
  description?: string;
  createdAt: string;
}

export interface CalculatedColumn {
  id: string;
  name: string;
  tableName: string;
  expression: string;
  dataType: ColumnDataType;
  createdAt: string;
}

export type ChartType =
  | 'kpi'
  | 'bar'
  | 'column'
  | 'stacked_bar'
  | 'stacked_100'
  | 'line'
  | 'area'
  | 'combo'
  | 'pie'
  | 'donut'
  | 'scatter'
  | 'bubble'
  | 'waterfall'
  | 'funnel'
  | 'treemap'
  | 'histogram'
  | 'boxplot'
  | 'heatmap'
  | 'radar'
  | 'gauge'
  | 'bullet'
  | 'sankey'
  | 'sunburst'
  | 'pareto'
  | 'decomposition'
  | 'geo_map'
  | 'filled_map'
  | 'table'
  | 'matrix';

export type AggregationType = 'sum' | 'avg' | 'count' | 'min' | 'max' | 'distinct';

export interface DashboardWidget {
  id: string;
  title: string;
  subtitle?: string;
  chartType: ChartType;
  datasetId: string;
  xField: string;
  yFields: string[];
  secondaryField?: string;
  measureId?: string;
  aggregation: AggregationType;
  sortBy?: 'value_desc' | 'value_asc' | 'label_asc' | 'label_desc';
  limit?: number;
  colSpan: number; // 3, 4, 6, 8, 12
  heightPx?: number;
  colorPalette?: string;
  showLabels?: boolean;
  showLegend?: boolean;
  targetValue?: number;
  conditionalFormat?: {
    enabled: boolean;
    threshold: number;
    highColor: string;
    lowColor: string;
  };
}

export interface DashboardSlicer {
  id: string;
  label: string;
  datasetId: string;
  field: string;
  selectedValues: string[];
}

export interface DashboardBookmark {
  id: string;
  name: string;
  slicers: Record<string, string[]>;
  createdAt: string;
}

export interface DashboardPage {
  id: string;
  name: string;
  template: string;
  theme: 'meridian' | 'slate' | 'emerald' | 'midnight';
  slicers: DashboardSlicer[];
  widgets: DashboardWidget[];
  bookmarks: DashboardBookmark[];
  createdAt: string;
}

export interface DatabaseInfo {
  id: string;
  name: string;
  engine: 'sqlite';
  fileName: string;
  createdAt: string;
  tableCount?: number;
}

export interface SqlHistoryItem {
  id: string;
  databaseId: string;
  sql: string;
  durationMs: number;
  rowCount: number;
  error?: string;
  executedAt: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  sql?: string;
  dax?: string;
  sourceTables?: string[];
  sourceColumns?: string[];
  resultRows?: DataRow[];
  recommendedChart?: {
    chartType: ChartType;
    title: string;
    datasetId?: string;
    xField: string;
    yFields: string[];
    aggregation: AggregationType;
  };
  error?: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  datasets: Dataset[];
  relationships: Relationship[];
  hierarchies: Hierarchy[];
  measures: DaxMeasure[];
  calculatedColumns: CalculatedColumn[];
  dashboards: DashboardPage[];
  databases: DatabaseInfo[];
  sqlHistory: SqlHistoryItem[];
  aiConversation: AiChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'Admin' | 'Data Engineer' | 'Analyst' | 'Viewer';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface WorkspaceSettings {
  currency: string;
  numberLocale: string;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  resource: string;
  details: string;
  status: 'success' | 'blocked' | 'error';
}

export type NavSection =
  | 'home'
  | 'data-sources'
  | 'data-prep'
  | 'data-model'
  | 'dax-studio'
  | 'sql-studio'
  | 'ai-analyst'
  | 'dashboards'
  | 'reports'
  | 'advanced-analytics'
  | 'database-mgmt'
  | 'settings';
