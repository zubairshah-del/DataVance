import type { DataRow, Dataset, Project } from '../src/types/bi.ts';
import { normalizeRowsAndColumns, profileDataset } from './profiler.ts';

function buildDataset(
  id: string,
  name: string,
  tableName: string,
  role: 'fact' | 'dimension',
  primaryKey: string[],
  rawRows: Record<string, unknown>[]
): Dataset {
  const { columns, rows } = normalizeRowsAndColumns(rawRows);
  const profile = profileDataset(columns, rows);
  const now = new Date().toISOString();
  return {
    id,
    name,
    tableName,
    sourceType: 'sample',
    fileName: `${tableName}_sample.csv`,
    role,
    primaryKey,
    columns,
    rows,
    rowCount: rows.length,
    profile,
    transforms: [],
    undoSnapshots: [],
    redoSnapshots: [],
    lineage: {
      sourceType: 'Demonstration Sample Dataset',
      fileName: `${tableName}_sample.csv`,
      importedAt: now,
      importedBy: 'Workspace Seed',
      refreshHistory: [
        {
          timestamp: now,
          rowsLoaded: rows.length,
          mode: 'full',
          note: 'Initial demonstration dataset provisioned',
        },
      ],
    },
    isSample: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function createDemoProject(ownerId: string): Project {
  const productsRaw = [
    { product_id: 'PRD-101', product_name: 'Meridian Core Gateway X1', category: 'Infrastructure', subcategory: 'Gateways', unit_cost: 420, list_price: 790 },
    { product_id: 'PRD-102', product_name: 'Meridian Edge Sensor Pro', category: 'Hardware', subcategory: 'Sensors', unit_cost: 95, list_price: 199 },
    { product_id: 'PRD-103', product_name: 'Nexus Fiber Switch 48P', category: 'Infrastructure', subcategory: 'Switching', unit_cost: 680, list_price: 1290 },
    { product_id: 'PRD-104', product_name: 'Telemetry Cloud Suite (Annual)', category: 'Software', subcategory: 'SaaS', unit_cost: 110, list_price: 540 },
    { product_id: 'PRD-105', product_name: 'Atlas Industrial Router', category: 'Infrastructure', subcategory: 'Routing', unit_cost: 310, list_price: 620 },
    { product_id: 'PRD-106', product_name: 'PowerSync UPS Rack 3000', category: 'Hardware', subcategory: 'Power', unit_cost: 280, list_price: 520 },
    { product_id: 'PRD-107', product_name: 'Sentinel Threat Shield', category: 'Software', subcategory: 'Security', unit_cost: 85, list_price: 460 },
    { product_id: 'PRD-108', product_name: 'OpticLink Transceiver Pack', category: 'Hardware', subcategory: 'Optics', unit_cost: 45, list_price: 115 },
    { product_id: 'PRD-109', product_name: 'Vertex Data Collector', category: 'Software', subcategory: 'Analytics', unit_cost: 70, list_price: 380 },
    { product_id: 'PRD-110', product_name: 'CryoRack Thermal Module', category: 'Hardware', subcategory: 'Cooling', unit_cost: 190, list_price: 390 },
    { product_id: 'PRD-111', product_name: 'OmniMesh Access Point', category: 'Infrastructure', subcategory: 'Wireless', unit_cost: 135, list_price: 289 },
    { product_id: 'PRD-112', product_name: 'Enterprise SLA Support Plan', category: 'Services', subcategory: 'Support', unit_cost: 60, list_price: 350 },
  ];

  const customersRaw = [
    { customer_id: 'CUS-01', customer_name: 'Northstar Logistics', segment: 'Enterprise', region: 'North America', country: 'United States', city: 'Chicago' },
    { customer_id: 'CUS-02', customer_name: 'Kestrel Manufacturing', segment: 'Enterprise', region: 'Europe', country: 'Germany', city: 'Munich' },
    { customer_id: 'CUS-03', customer_name: 'Pacific Grid Utilities', segment: 'Enterprise', region: 'Asia Pacific', country: 'Singapore', city: 'Singapore' },
    { customer_id: 'CUS-04', customer_name: 'Vanguard Retail Group', segment: 'Mid-Market', region: 'North America', country: 'Canada', city: 'Toronto' },
    { customer_id: 'CUS-05', customer_name: 'Helios Energy Corp', segment: 'Enterprise', region: 'Europe', country: 'United Kingdom', city: 'London' },
    { customer_id: 'CUS-06', customer_name: 'Solis Healthcare Network', segment: 'Mid-Market', region: 'North America', country: 'United States', city: 'Boston' },
    { customer_id: 'CUS-07', customer_name: 'Apex Freight Partners', segment: 'SMB', region: 'Asia Pacific', country: 'Australia', city: 'Sydney' },
    { customer_id: 'CUS-08', customer_name: 'Alpen Precision GmbH', segment: 'Mid-Market', region: 'Europe', country: 'Switzerland', city: 'Zurich' },
    { customer_id: 'CUS-09', customer_name: 'Crescent Telecom Ltd', segment: 'Enterprise', region: 'Middle East', country: 'UAE', city: 'Dubai' },
    { customer_id: 'CUS-10', customer_name: 'Meridian Cold Chain', segment: 'Mid-Market', region: 'Latin America', country: 'Brazil', city: 'Sao Paulo' },
    { customer_id: 'CUS-11', customer_name: 'Harborview Port Authority', segment: 'Enterprise', region: 'North America', country: 'United States', city: 'Seattle' },
    { customer_id: 'CUS-12', customer_name: 'Sakura Robotics KK', segment: 'Enterprise', region: 'Asia Pacific', country: 'Japan', city: 'Tokyo' },
    { customer_id: 'CUS-13', customer_name: 'Nordic Timber Co', segment: 'SMB', region: 'Europe', country: 'Sweden', city: 'Stockholm' },
    { customer_id: 'CUS-14', customer_name: 'Andes Mining Operations', segment: 'Mid-Market', region: 'Latin America', country: 'Chile', city: 'Santiago' },
    { customer_id: 'CUS-15', customer_name: 'Redwood Financial Systems', segment: 'Enterprise', region: 'North America', country: 'United States', city: 'New York' },
  ];

  const distributorsRaw = [
    { distributor_id: 'DST-01', distributor_name: 'Atlantic Tech Supply', region: 'North America', tier: 'Platinum', manager: 'Elena Vance' },
    { distributor_id: 'DST-02', distributor_name: 'EuroLink Distribution', region: 'Europe', tier: 'Platinum', manager: 'Lukas Weber' },
    { distributor_id: 'DST-03', distributor_name: 'APAC Systems Wholesale', region: 'Asia Pacific', tier: 'Gold', manager: 'Kenji Sato' },
    { distributor_id: 'DST-04', distributor_name: 'LatAm Channel Partners', region: 'Latin America', tier: 'Silver', manager: 'Mateo Silva' },
    { distributor_id: 'DST-05', distributor_name: 'Gulf Enterprise Channel', region: 'Middle East', tier: 'Gold', manager: 'Tariq Al-Mansoor' },
    { distributor_id: 'DST-06', distributor_name: 'Midwest Industrial Direct', region: 'North America', tier: 'Silver', manager: 'Sarah Jenkins' },
  ];

  // Generate 192 deterministic, realistic transactions across 2025 & 2026
  const transactionsRaw: Array<Record<string, unknown>> = [];
  const months2025 = [
    '2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06',
    '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
  ];
  const months2026 = [
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
    '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  ];
  const allMonths = [...months2025, ...months2026];

  let orderCounter = 10001;
  for (let mIdx = 0; mIdx < allMonths.length; mIdx++) {
    const ym = allMonths[mIdx];
    const is2026 = mIdx >= 12;
    const seasonalFactor = 1 + 0.18 * Math.sin((mIdx % 12) * 0.52) + (is2026 ? 0.14 : 0);

    for (let tx = 0; tx < 8; tx++) {
      const pIdx = (mIdx * 5 + tx * 3) % productsRaw.length;
      const cIdx = (mIdx * 3 + tx * 7) % customersRaw.length;
      const prod = productsRaw[pIdx];
      const cust = customersRaw[cIdx];

      // Map region to distributor; make DST-04 & DST-06 slightly declining in 2026 for real anomaly/decline insights!
      let dist = distributorsRaw[0];
      if (cust.region === 'Europe') dist = distributorsRaw[1];
      else if (cust.region === 'Asia Pacific') dist = distributorsRaw[2];
      else if (cust.region === 'Latin America') dist = distributorsRaw[3];
      else if (cust.region === 'Middle East') dist = distributorsRaw[4];
      else if (tx % 3 === 0) dist = distributorsRaw[5];

      const declinePenalty =
        is2026 && (dist.distributor_id === 'DST-04' || dist.distributor_id === 'DST-06')
          ? 0.62
          : 1;

      const baseQty = 4 + ((mIdx + tx * 2) % 14);
      const quantity = Math.max(1, Math.round(baseQty * seasonalFactor * declinePenalty));
      const discountPct = tx % 4 === 0 ? 0.08 : tx % 5 === 0 ? 0.05 : 0;
      const revenue = Number((quantity * prod.list_price * (1 - discountPct)).toFixed(2));
      const cogs = Number((quantity * prod.unit_cost).toFixed(2));
      const profit = Number((revenue - cogs).toFixed(2));
      const budgetRevenue = Number((revenue * (is2026 && declinePenalty < 1 ? 1.28 : 0.96)).toFixed(2));
      const day = String(Math.min(28, 2 + tx * 3)).padStart(2, '0');

      transactionsRaw.push({
        order_id: `ORD-${orderCounter++}`,
        order_date: `${ym}-${day}`,
        customer_id: cust.customer_id,
        product_id: prod.product_id,
        distributor_id: dist.distributor_id,
        region: cust.region,
        quantity,
        discount_pct: discountPct,
        revenue,
        cogs,
        profit,
        budget_revenue: budgetRevenue,
        order_status: tx === 7 && mIdx % 4 === 0 ? 'Delayed' : 'Delivered',
      });
    }
  }

  const dsSales = buildDataset(
    'ds_sales',
    'Sales Transactions',
    'sales_transactions',
    'fact',
    ['order_id'],
    transactionsRaw
  );
  const dsCustomers = buildDataset(
    'ds_customers',
    'Customers',
    'customers',
    'dimension',
    ['customer_id'],
    customersRaw
  );
  const dsProducts = buildDataset(
    'ds_products',
    'Products',
    'products',
    'dimension',
    ['product_id'],
    productsRaw
  );
  const dsDistributors = buildDataset(
    'ds_distributors',
    'Distributors',
    'distributors',
    'dimension',
    ['distributor_id'],
    distributorsRaw
  );

  const now = new Date().toISOString();

  return {
    id: 'proj_demo_retail',
    name: 'Global Retail & Distribution Demo',
    description:
      'Demonstration multi-table star schema with 24 months of sales transactions, customers, products, and channel distributors.',
    ownerId,
    datasets: [dsSales, dsCustomers, dsProducts, dsDistributors],
    relationships: [
      {
        id: 'rel_1',
        fromTable: 'sales_transactions',
        fromColumn: 'customer_id',
        toTable: 'customers',
        toColumn: 'customer_id',
        cardinality: 'N:1',
        crossFilterDirection: 'single',
        active: true,
        confidence: 1,
        reason: 'Primary key match on customer_id',
      },
      {
        id: 'rel_2',
        fromTable: 'sales_transactions',
        fromColumn: 'product_id',
        toTable: 'products',
        toColumn: 'product_id',
        cardinality: 'N:1',
        crossFilterDirection: 'single',
        active: true,
        confidence: 1,
        reason: 'Primary key match on product_id',
      },
      {
        id: 'rel_3',
        fromTable: 'sales_transactions',
        fromColumn: 'distributor_id',
        toTable: 'distributors',
        toColumn: 'distributor_id',
        cardinality: 'N:1',
        crossFilterDirection: 'single',
        active: true,
        confidence: 1,
        reason: 'Primary key match on distributor_id',
      },
    ],
    hierarchies: [
      {
        id: 'hier_geo',
        name: 'Customer Geography',
        tableName: 'customers',
        levels: ['region', 'country', 'city'],
      },
      {
        id: 'hier_prod',
        name: 'Product Taxonomy',
        tableName: 'products',
        levels: ['category', 'subcategory', 'product_name'],
      },
    ],
    measures: [
      {
        id: 'msr_rev',
        name: 'Total Revenue',
        tableName: 'sales_transactions',
        expression: 'SUM(sales_transactions[revenue])',
        format: 'currency',
        description: 'Sum of net sales revenue across all orders.',
        createdAt: now,
      },
      {
        id: 'msr_profit',
        name: 'Total Profit',
        tableName: 'sales_transactions',
        expression: 'SUM(sales_transactions[profit])',
        format: 'currency',
        description: 'Total gross profit (Revenue - COGS).',
        createdAt: now,
      },
      {
        id: 'msr_margin',
        name: 'Gross Margin %',
        tableName: 'sales_transactions',
        expression: 'DIVIDE(SUM(sales_transactions[profit]), SUM(sales_transactions[revenue]), 0)',
        format: 'percent',
        description: 'Gross profit divided by total revenue.',
        createdAt: now,
      },
      {
        id: 'msr_aov',
        name: 'Average Order Value',
        tableName: 'sales_transactions',
        expression: 'DIVIDE(SUM(sales_transactions[revenue]), COUNTROWS(sales_transactions), 0)',
        format: 'currency',
        description: 'Mean revenue per transaction order.',
        createdAt: now,
      },
      {
        id: 'msr_orders',
        name: 'Order Count',
        tableName: 'sales_transactions',
        expression: 'DISTINCTCOUNT(sales_transactions[order_id])',
        format: 'integer',
        description: 'Unique count of order IDs.',
        createdAt: now,
      },
      {
        id: 'msr_budget_var',
        name: 'Budget Variance %',
        tableName: 'sales_transactions',
        expression:
          'VAR actual = SUM(sales_transactions[revenue])\nVAR budget = SUM(sales_transactions[budget_revenue])\nRETURN DIVIDE(actual - budget, budget, 0)',
        format: 'percent',
        description: 'Percentage variance between actual revenue and budget target.',
        createdAt: now,
      },
    ],
    calculatedColumns: [],
    dashboards: [
      {
        id: 'dash_exec',
        name: 'Executive Performance Overview',
        template: 'Executive Dashboard',
        theme: 'meridian',
        slicers: [
          {
            id: 'slc_region',
            label: 'Region',
            datasetId: 'ds_sales',
            field: 'region',
            selectedValues: [],
          },
          {
            id: 'slc_status',
            label: 'Order Status',
            datasetId: 'ds_sales',
            field: 'order_status',
            selectedValues: [],
          },
        ],
        widgets: [
          {
            id: 'w_kpi_rev',
            title: 'Total Sales Revenue',
            subtitle: 'Net revenue across all orders',
            chartType: 'kpi',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['revenue'],
            aggregation: 'sum',
            colSpan: 3,
            showLabels: true,
          },
          {
            id: 'w_kpi_profit',
            title: 'Gross Profit',
            subtitle: 'Revenue minus COGS',
            chartType: 'kpi',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['profit'],
            aggregation: 'sum',
            colSpan: 3,
            showLabels: true,
          },
          {
            id: 'w_kpi_qty',
            title: 'Units Shipped',
            subtitle: 'Total unit volume',
            chartType: 'kpi',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['quantity'],
            aggregation: 'sum',
            colSpan: 3,
            showLabels: true,
          },
          {
            id: 'w_kpi_orders',
            title: 'Total Orders',
            subtitle: 'Distinct transactions',
            chartType: 'kpi',
            datasetId: 'ds_sales',
            xField: 'order_id',
            yFields: ['order_id'],
            aggregation: 'distinct',
            colSpan: 3,
            showLabels: true,
          },
          {
            id: 'w_trend',
            title: 'Monthly Revenue & Profit Trend',
            subtitle: 'Actual revenue vs. gross profit over 24 months',
            chartType: 'combo',
            datasetId: 'ds_sales',
            xField: 'order_date',
            yFields: ['revenue', 'profit'],
            aggregation: 'sum',
            sortBy: 'label_asc',
            colSpan: 8,
            showLegend: true,
          },
          {
            id: 'w_region_donut',
            title: 'Revenue Share by Region',
            subtitle: 'Click a slice to cross-filter',
            chartType: 'donut',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['revenue'],
            aggregation: 'sum',
            sortBy: 'value_desc',
            colSpan: 4,
            showLegend: true,
          },
          {
            id: 'w_pareto_cust',
            title: 'Revenue vs. Budget by Region',
            subtitle: 'Actual revenue compared to budget target',
            chartType: 'column',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['revenue', 'budget_revenue'],
            aggregation: 'sum',
            sortBy: 'value_desc',
            colSpan: 6,
            showLegend: true,
          },
          {
            id: 'w_dist_table',
            title: 'Regional Performance Summary',
            subtitle: 'Aggregated sales metrics by region',
            chartType: 'table',
            datasetId: 'ds_sales',
            xField: 'region',
            yFields: ['revenue', 'profit', 'quantity'],
            aggregation: 'sum',
            sortBy: 'value_desc',
            colSpan: 6,
          },
        ],
        bookmarks: [],
        createdAt: now,
      },
    ],
    databases: [
      {
        id: 'db_main',
        name: 'enterprise_retail',
        engine: 'sqlite',
        fileName: 'proj_demo_retail_main.sqlite',
        createdAt: now,
      },
    ],
    sqlHistory: [],
    aiConversation: [],
    createdAt: now,
    updatedAt: now,
  };
}
