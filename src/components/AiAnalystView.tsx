import React, { useState } from 'react';
import {
  Bot,
  Pin,
  Send,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AiChatMessage, DashboardWidget, Project } from '../types/bi';
import { ChartRenderer } from './ChartRenderer';

const SUGGESTED_QUESTIONS = [
  'What is the total sales revenue and gross profit margin?',
  'Show monthly sales revenue growth across 2025 and 2026.',
  'Which regions or distributors have declining sales in 2026 vs 2025?',
  'Identify the top 5 products contributing most to revenue (Pareto).',
  'What is the average order value and order count by customer segment?',
  'Forecast sales revenue for the next 6 months.',
];

interface AiAnalystViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
  onPinnedToDashboard: () => void;
}

export const AiAnalystView: React.FC<AiAnalystViewProps> = ({
  project,
  onProjectUpdated,
  onPinnedToDashboard,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const sendMessage = async (question: string) => {
    if (!question.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/ai/chat`,
        {
          method: 'POST',
          body: JSON.stringify({ message: question.trim() }),
        }
      );
      onProjectUpdated(res.project);
      setInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/ai/chat`,
      { method: 'DELETE' }
    );
    onProjectUpdated(res.project);
  };

  const handlePinChart = async (msg: AiChatMessage) => {
    if (!msg.recommendedChart || !project.dashboards[0]) return;
    const dash = project.dashboards[0];
    const rc = msg.recommendedChart;
    const matchingDs =
      project.datasets.find((d) =>
        msg.sourceTables?.includes(d.tableName)
      ) ?? project.datasets[0];

    if (!matchingDs) return;

    const newWidget: DashboardWidget = {
      id: `w_ai_${Date.now()}`,
      title: rc.title,
      subtitle: 'Pinned from AI Data Analyst',
      chartType: rc.chartType,
      datasetId: matchingDs.id,
      xField: rc.xField,
      yFields: rc.yFields,
      aggregation: rc.aggregation,
      colSpan: 6,
      showLegend: true,
    };

    const res = await apiFetch<{ project: Project }>(
      `/api/projects/${project.id}/dashboards/${dash.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({ ...dash, widgets: [...dash.widgets, newWidget] }),
      }
    );
    onProjectUpdated(res.project);
    onPinnedToDashboard();
  };

  return (
    <div className="flex h-[calc(100vh-8.5rem)] flex-col space-y-4">
      <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            AI Data Analyst Agent
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ask business questions in plain English. Every answer executes real SQL, DAX, or statistical models against your project datasets.
          </p>
        </div>
        {project.aiConversation.length > 0 && (
          <button
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Thread
          </button>
        )}
      </div>

      {/* Conversation Scroll Area */}
      <div className="card-elevated flex-1 space-y-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        {project.aiConversation.length === 0 ? (
          <div className="mx-auto max-w-2xl py-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/20">
              <Bot className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              DataVance · Grounded AI Data Analyst
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Select a prompt below or ask your own analytical question about {project.name}.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  onClick={() => void sendMessage(q)}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs font-medium text-slate-700 transition-all hover:-translate-y-0.5 hover:border-blue-500 hover:bg-blue-50/50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-blue-500"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          project.aiConversation.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-4xl rounded-xl px-4 py-3 text-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'w-full border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100'
                }`}
              >
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                {/* Source & Logic Provenance */}
                {(msg.sql || msg.dax || (msg.sourceTables && msg.sourceTables.length > 0)) && (
                  <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                    {msg.sourceTables && msg.sourceTables.length > 0 && (
                      <div className="text-slate-500">
                        Source Tables: <span className="font-mono">{msg.sourceTables.join(', ')}</span>
                        {msg.sourceColumns && msg.sourceColumns.length > 0
                          ? ` · Columns: ${msg.sourceColumns.join(', ')}`
                          : ''}
                      </div>
                    )}
                    {msg.sql && (
                      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                        {msg.sql}
                      </pre>
                    )}
                    {msg.dax && (
                      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-emerald-300">
                        {msg.dax}
                      </pre>
                    )}
                  </div>
                )}

                {/* Result Table */}
                {msg.resultRows && msg.resultRows.length > 0 && (
                  <div className="mt-3 max-h-52 overflow-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                          {Object.keys(msg.resultRows[0]).map((col) => (
                            <th key={col} className="px-3 py-2 font-medium whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {msg.resultRows.slice(0, 15).map((r, i) => (
                          <tr key={i}>
                            {Object.keys(msg.resultRows![0]).map((col) => (
                              <td
                                key={col}
                                className="px-3 py-1.5 font-mono text-[11px] tabular-nums whitespace-nowrap"
                              >
                                {r[col] === null || r[col] === undefined ? '—' : String(r[col])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Recommended Chart Preview + Pin */}
                {msg.recommendedChart && msg.resultRows && msg.resultRows.length > 1 && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Recommended Visualization ({msg.recommendedChart.chartType})
                      </span>
                      <button
                        onClick={() => handlePinChart(msg)}
                        className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                      >
                        <Pin className="h-3 w-3" />
                        Pin to Dashboard
                      </button>
                    </div>
                    <ChartRenderer
                      widget={{
                        id: 'preview',
                        title: msg.recommendedChart.title,
                        chartType: msg.recommendedChart.chartType,
                        datasetId: '',
                        xField: msg.recommendedChart.xField,
                        yFields: msg.recommendedChart.yFields,
                        aggregation: msg.recommendedChart.aggregation,
                        colSpan: 6,
                      }}
                      points={msg.resultRows.slice(0, 20).map((r) => ({
                        label: String(r[msg.recommendedChart!.xField] ?? ''),
                        ...r,
                      })) as never}
                      kpiValue={0}
                      yFields={msg.recommendedChart.yFields}
                    />
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="card-elevated flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder="Ask any business question about your uploaded datasets..."
          className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-900 focus:outline-none dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {sending ? 'Analyzing...' : 'Ask Analyst'}
        </button>
      </form>
    </div>
  );
};
