import React, { useEffect, useState } from 'react';
import { ClipboardList, Coins, ShieldCheck, Users } from 'lucide-react';
import {
  apiFetch,
  formatMetricValue,
  getCurrencyMeta,
  setAuthToken,
  SUPPORTED_CURRENCIES,
} from '../lib/api';
import type { AuditLogEntry, UserAccount, UserRole, WorkspaceSettings } from '../types/bi';

interface SettingsViewProps {
  currentUser: UserAccount;
  onUserChanged: (user: UserAccount) => void;
  darkMode: boolean;
  onToggleDark: () => void;
  currency: string;
  onCurrencyChanged: (currency: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  onUserChanged,
  darkMode,
  onToggleDark,
  currency,
  onCurrencyChanged,
}) => {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [selectedCurrency, setSelectedCurrency] = useState(currency);
  const [savingCurrency, setSavingCurrency] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setSelectedCurrency(currency);
  }, [currency]);

  const loadGovernanceData = async () => {
    try {
      const logRes = await apiFetch<{ logs: AuditLogEntry[] }>('/api/audit-logs');
      setLogs(logRes.logs);
    } catch {
      // ignore
    }
    if (currentUser.role === 'Admin') {
      try {
        const usrRes = await apiFetch<{ users: UserAccount[] }>('/api/users');
        setUsers(usrRes.users);
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    void loadGovernanceData();
  }, [currentUser.id, currentUser.role]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload = authMode === 'login' ? { email, password } : { name, email, password };
      const res = await apiFetch<{ token: string; user: UserAccount }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onUserChanged(res.user);
      setMsg(`Authenticated as ${res.user.name} (${res.user.role}).`);
      setPassword('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    try {
      await apiFetch(`/api/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await loadGovernanceData();
      setMsg('Updated user role permissions.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleSaveCurrency = async (nextCode: string) => {
    setSelectedCurrency(nextCode);
    setSavingCurrency(true);
    setErr('');
    setMsg('');
    try {
      const meta = getCurrencyMeta(nextCode);
      const res = await apiFetch<{ settings: WorkspaceSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          currency: meta.code,
          numberLocale: meta.locale,
        }),
      });
      onCurrencyChanged(res.settings.currency);
      await loadGovernanceData();
      setMsg(`Workspace display currency updated to ${meta.label}.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingCurrency(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Security, Governance &amp; Settings
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Manage authentication sessions, role-based access control (RBAC), workspace theme, and live security audit logs.
          </p>
        </div>

        <button
          onClick={onToggleDark}
          className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          Switch to {darkMode ? 'Light' : 'Dark'} Mode
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {err}
        </div>
      )}

      {/* Workspace Currency & Regional Formatting */}
      <div className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Coins className="h-4 w-4 text-blue-600" />
              Currency &amp; Number Formatting
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Set the default display currency applied across KPI cards, dashboard charts, and DAX currency measures.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-right dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Live Preview</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMetricValue(1284500, 'currency', selectedCurrency)} ·{' '}
              {formatMetricValue(49.95, 'currency', selectedCurrency)}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Workspace Currency
          </label>
          <select
            value={selectedCurrency}
            disabled={savingCurrency}
            onChange={(e) => void handleSaveCurrency(e.target.value)}
            className="min-w-[240px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label} — {c.symbol}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {savingCurrency ? 'Saving preference...' : `Active: ${currency}`}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Session & Auth Card */}
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Active Session &amp; Authentication
            </div>
            <div className="flex gap-1 rounded bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                onClick={() => setAuthMode('login')}
                className={`rounded px-2.5 py-1 text-xs ${
                  authMode === 'login' ? 'bg-white font-medium shadow-sm dark:bg-slate-900' : ''
                }`}
              >
                Sign In
              </button>
              <button
                onClick={() => setAuthMode('register')}
                className={`rounded px-2.5 py-1 text-xs ${
                  authMode === 'register' ? 'bg-white font-medium shadow-sm dark:bg-slate-900' : ''
                }`}
              >
                Register
              </button>
            </div>
          </div>

          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.email}) · Role:{' '}
            <strong>{currentUser.role}</strong>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
            {authMode === 'register' && (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                required
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            )}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (e.g., analyst@datavance.local)"
              required
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              {authMode === 'login' ? 'Sign In' : 'Create Analyst Account'}
            </button>
          </form>
        </div>

        {/* RBAC User Management */}
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Users className="h-4 w-4 text-blue-600" />
            Role-Based Access Control (RBAC)
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Viewers are restricted to read-only SQL &amp; dashboard viewing; Analysts can build models &amp; dashboards; Admins manage projects &amp; roles.
          </p>

          {currentUser.role === 'Admin' ? (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <div key={u.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <div className="font-medium">{u.name}</div>
                    <div className="text-[11px] text-slate-500">{u.email}</div>
                  </div>
                  <select
                    value={u.role}
                    onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Admin">Admin</option>
                    <option value="Data Engineer">Data Engineer</option>
                    <option value="Analyst">Analyst</option>
                    <option value="Viewer">Viewer</option>
                  </select>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950">
              Role management requires Admin privileges.
            </div>
          )}
        </div>
      </div>

      {/* Audit Logs */}
      <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 text-sm font-semibold dark:border-slate-800">
          <ClipboardList className="h-4 w-4 text-blue-600" />
          Security &amp; Activity Audit Log
        </div>
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">User</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Resource</th>
                <th className="px-4 py-2.5">Details</th>
                <th className="px-4 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    {new Date(l.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {l.userName} ({l.userRole})
                  </td>
                  <td className="px-4 py-2 font-mono text-[11px]">{l.action}</td>
                  <td className="px-4 py-2">{l.resource}</td>
                  <td className="px-4 py-2 text-slate-600 dark:text-slate-400">{l.details}</td>
                  <td className="px-4 py-2 text-right font-medium capitalize">{l.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
