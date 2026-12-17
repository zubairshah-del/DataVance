import React, { useState } from 'react';
import { Download, FileText, Sparkles } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import { apiFetch } from '../lib/api';
import type { Project } from '../types/bi';

interface GeneratedReport {
  title: string;
  generatedAt: string;
  executiveSummary: string;
  kpiHighlights: Array<{ label: string; value: string; context: string }>;
  findings: Array<{ heading: string; detail: string; impact: 'positive' | 'warning' | 'risk' }>;
  recommendations: string[];
}

interface ReportsViewProps {
  project: Project;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ project }) => {
  const [reportType, setReportType] = useState('Executive Summary');
  const [report, setReport] = useState<GeneratedReport | null>(null);
  const [generating, setGenerating] = useState(false);
  const [err, setErr] = useState('');

  const handleGenerate = async () => {
    setGenerating(true);
    setErr('');
    try {
      const res = await apiFetch<{ report: GeneratedReport }>(
        `/api/projects/${project.id}/reports/generate`,
        {
          method: 'POST',
          body: JSON.stringify({ reportType }),
        }
      );
      setReport(res.report);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setGenerating(false);
    }
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(report.title, 14, 20);
    doc.setFontSize(10);
    doc.text(`Project: ${project.name} · Generated ${new Date(report.generatedAt).toLocaleString()}`, 14, 27);
    doc.setFontSize(11);
    const splitSummary = doc.splitTextToSize(report.executiveSummary, 180);
    doc.text(splitSummary, 14, 36);

    autoTable(doc, {
      startY: 36 + splitSummary.length * 5 + 6,
      head: [['KPI', 'Value', 'Context']],
      body: report.kpiHighlights.map((k) => [k.label, k.value, k.context]),
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
    autoTable(doc, {
      startY: finalY + 10,
      head: [['Finding', 'Impact', 'Analysis']],
      body: report.findings.map((f) => [f.heading, f.impact.toUpperCase(), f.detail]),
    });

    doc.save(`${project.name.replace(/\s+/g, '_')}_Report.pdf`);
  };

  const exportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(report.kpiHighlights),
      'KPI_Highlights'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(report.findings),
      'Findings'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(report.recommendations.map((r, i) => ({ '#': i + 1, Recommendation: r }))),
      'Recommendations'
    );
    XLSX.writeFile(wb, `${project.name.replace(/\s+/g, '_')}_Report.xlsx`);
  };

  const exportPptx = async () => {
    if (!report) return;
    const pptx = new PptxGenJS();
    const s1 = pptx.addSlide();
    s1.addText(report.title, { x: 0.6, y: 0.6, w: 8.8, h: 0.8, fontSize: 24, bold: true, color: '0F172A' });
    s1.addText(report.executiveSummary, { x: 0.6, y: 1.6, w: 8.8, h: 2.5, fontSize: 13, color: '334155' });

    const s2 = pptx.addSlide();
    s2.addText('Key Analytical Findings', { x: 0.6, y: 0.5, w: 8.8, h: 0.6, fontSize: 20, bold: true });
    report.findings.slice(0, 4).forEach((f, idx) => {
      s2.addText(`${f.heading}: ${f.detail}`, {
        x: 0.6,
        y: 1.3 + idx * 1.1,
        w: 8.8,
        h: 1.0,
        fontSize: 12,
      });
    });

    await pptx.writeFile({ fileName: `${project.name.replace(/\s+/g, '_')}_Briefing.pptx` });
  };

  const exportCsv = () => {
    if (!report) return;
    const rows = [
      'Section,Title,Detail',
      ...report.kpiHighlights.map((k) => `"KPI","${k.label}","${k.value} (${k.context})"`),
      ...report.findings.map((f) => `"Finding (${f.impact})","${f.heading}","${f.detail.replace(/"/g, '""')}"`),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_')}_Report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportHtml = () => {
    if (!report) return;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${report.title}</title><style>body{font-family:system-ui,sans-serif;max-width:860px;margin:40px auto;color:#0f172a;line-height:1.6}table{width:100%;border-collapse:collapse;margin:20px 0}th,td{border:1px solid #e2e8f0;padding:8px 12px;text-align:left}</style></head><body><h1>${report.title}</h1><p>${report.executiveSummary}</p><h2>KPI Highlights</h2><table><tr><th>Metric</th><th>Value</th><th>Context</th></tr>${report.kpiHighlights.map((k) => `<tr><td>${k.label}</td><td>${k.value}</td><td>${k.context}</td></tr>`).join('')}</table><h2>Findings</h2>${report.findings.map((f) => `<h3>${f.heading} (${f.impact})</h3><p>${f.detail}</p>`).join('')}<h2>Recommendations</h2><ul>${report.recommendations.map((r) => `<li>${r}</li>`).join('')}</ul></body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_')}_Report.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            AI Business Insights &amp; Reports
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Generate executive management reports from verified project metrics and export to PDF, Excel, PowerPoint, CSV, or HTML.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="Executive Summary">Executive Summary</option>
            <option value="Monthly Performance Review">Monthly Performance Review</option>
            <option value="Year-over-Year Comparison">Year-over-Year Comparison</option>
            <option value="Budget vs Actual Variance">Budget vs Actual Variance</option>
            <option value="Sales & Root Cause Analysis">Sales &amp; Root Cause Analysis</option>
          </select>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {generating ? 'Synthesizing Report...' : 'Generate AI Report'}
          </button>
        </div>
      </div>

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {err}
        </div>
      )}

      {!report ? (
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <FileText className="mx-auto h-10 w-10 text-blue-600 dark:text-blue-400" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Automated Executive Reporting
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Choose a report format above and click Generate AI Report to synthesize KPIs, variance findings, and recommendations.
          </p>
        </div>
      ) : (
        <div className="card-elevated space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                {report.title}
              </h2>
              <div className="mt-0.5 text-xs text-slate-500">
                {project.name} · Generated {new Date(report.generatedAt).toLocaleString()}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: 'PDF', fn: exportPdf },
                { label: 'Excel', fn: exportExcel },
                { label: 'PowerPoint', fn: exportPptx },
                { label: 'CSV', fn: exportCsv },
                { label: 'HTML', fn: exportHtml },
              ].map((ex) => (
                <button
                  key={ex.label}
                  onClick={ex.fn}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {report.executiveSummary}
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {report.kpiHighlights.map((k, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="text-xs text-slate-500">{k.label}</div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {k.value}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">{k.context}</div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Key Findings &amp; Variance Analysis
            </h3>
            {report.findings.map((f, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {f.heading}
                  </span>
                  <span
                    className={`text-[11px] font-semibold uppercase ${
                      f.impact === 'positive'
                        ? 'text-emerald-600'
                        : f.impact === 'warning'
                        ? 'text-amber-600'
                        : 'text-red-600'
                    }`}
                  >
                    {f.impact}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {f.detail}
                </p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Strategic Recommendations
            </h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-slate-700 dark:text-slate-300">
              {report.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
