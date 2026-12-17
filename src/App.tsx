import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bot,
  Calculator,
  Database,
  FileText,
  FolderKanban,
  GitFork,
  Home,
  Layers,
  Menu,
  Moon,
  Settings,
  Sun,
  Terminal,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, getWorkspaceCurrency, setWorkspaceCurrency } from './lib/api';
import type { NavSection, Project, UserAccount, WorkspaceSettings } from './types/bi';
import { AdvancedAnalyticsView } from './components/AdvancedAnalyticsView';
import { AiAnalystView } from './components/AiAnalystView';
import { DashboardDesignerView } from './components/DashboardDesignerView';
import { DataModelView } from './components/DataModelView';
import { DataPrepView } from './components/DataPrepView';
import { DataSourcesView } from './components/DataSourcesView';
import { DatabaseMgmtView } from './components/DatabaseMgmtView';
import { DaxStudioView } from './components/DaxStudioView';
import { HomeView } from './components/HomeView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { SqlStudioView } from './components/SqlStudioView';

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    group: 'Workspace',
    items: [
      { id: 'home', label: 'Home', icon: Home },
      { id: 'dashboards', label: 'Dashboard Designer', icon: BarChart3 },
      { id: 'ai-analyst', label: 'AI Data Analyst', icon: Bot },
      { id: 'reports', label: 'Reports', icon: FileText },
    ],
  },
  {
    group: 'Data Engineering',
    items: [
      { id: 'data-sources', label: 'Data Sources', icon: FolderKanban },
      { id: 'data-prep', label: 'Data Preparation', icon: Layers },
      { id: 'data-model', label: 'Data Model', icon: GitFork },
    ],
  },
  {
    group: 'Analytics & Code',
    items: [
      { id: 'dax-studio', label: 'DAX Studio', icon: Calculator },
      { id: 'sql-studio', label: 'SQL Studio', icon: Terminal },
      { id: 'advanced-analytics', label: 'Advanced Analytics', icon: TrendingUp },
    ],
  },
  {
    group: 'Administration',
    items: [
      { id: 'database-mgmt', label: 'Database Management', icon: Database },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const DataVanceMark: React.FC = () => (
  <svg viewBox="0 0 28 28" className="h-7 w-7 shrink-0" fill="none" aria-hidden="true">
    <rect width="28" height="28" rx="7" fill="url(#biGrad)" />
    <path
      d="M7.5 19.5V12.5L11.5 9L15.5 14L20.5 8.5V19.5"
      stroke="#FFFFFF"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="20.5" cy="8.5" r="1.75" fill="#F59E0B" />
    <defs>
      <linearGradient id="biGrad" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2563EB" />
        <stop offset="1" stopColor="#0F172A" />
      </linearGradient>
    </defs>
  </svg>
);

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeNav, setActiveNav] = useState<NavSection>('home');
  const [user, setUser] = useState<UserAccount>({
    id: 'usr_admin',
    name: 'Workspace Administrator',
    email: 'admin@datavance.local',
    role: 'Admin',
    createdAt: new Date().toISOString(),
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [currency, setCurrency] = useState<string>(() => getWorkspaceCurrency());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [meRes, projRes, settingsRes] = await Promise.all([
          apiFetch<{ user: UserAccount }>('/api/auth/me'),
          apiFetch<{ projects: Project[] }>('/api/projects'),
          apiFetch<{ settings: WorkspaceSettings }>('/api/settings').catch(() => ({
            settings: { currency: 'USD', numberLocale: 'en-US' },
          })),
        ]);
        if (cancelled) return;
        setUser(meRes.user);
        setProjects(projRes.projects);
        if (settingsRes.settings?.currency) {
          setWorkspaceCurrency(settingsRes.settings.currency);
          setCurrency(settingsRes.settings.currency);
        }
        if (projRes.projects[0]) {
          setActiveProjectId(projRes.projects[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0];

  const handleProjectUpdated = (updated: Project) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      return exists
        ? prev.map((p) => (p.id === updated.id ? updated : p))
        : [...prev, updated];
    });
  };

  const handleCreateProject = async (name: string, description: string) => {
    const res = await apiFetch<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    });
    setProjects((prev) => [...prev, res.project]);
    setActiveProjectId(res.project.id);
  };

  const handleDeleteProject = async (id: string) => {
    await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activeProjectId === id && next[0]) {
        setActiveProjectId(next[0].id);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] text-sm text-slate-600 dark:bg-[#060A13] dark:text-slate-400">
        Loading DataVance workspace...
      </div>
    );
  }

  if (loadError || !activeProject) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6 dark:bg-[#060A13]">
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center dark:border-red-900 dark:bg-slate-900">
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Unable to Connect to DataVance Server
          </h1>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            {loadError || 'No projects available.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const activeNavMeta = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeNav);

  const renderNavContent = (onPicked?: () => void) => (
    <>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5">
        {NAV_GROUPS.map((grp) => (
          <div key={grp.group}>
            <div className="px-3 pb-1.5 text-[11px] font-medium tracking-wide text-slate-400/80">
              {grp.group}
            </div>
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      onPicked?.();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-all whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-sm shadow-blue-950/50'
                        : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-white' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800/90 bg-slate-950/40 p-4 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 font-display text-xs font-semibold text-white">
            {user.name
              .split(' ')
              .map((w) => w[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-100">{user.name}</div>
            <div className="truncate text-[11px] text-slate-400">
              {user.role} · {activeProject.datasets.length} datasets
            </div>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] text-slate-900 dark:bg-[#060A13] dark:text-slate-100">
      {/* Executive Midnight Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0B1220] text-slate-100 lg:flex">
        <div className="flex h-15 items-center gap-3 border-b border-slate-800/90 px-5">
          <DataVanceMark />
          <span className="font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap">
            DataVance
          </span>
        </div>
        {renderNavContent()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-[#0B1220] text-slate-100">
            <div className="flex h-15 items-center justify-between border-b border-slate-800 px-4">
              <div className="flex items-center gap-2.5">
                <DataVanceMark />
                <span className="font-display text-base font-bold text-white">DataVance</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            {renderNavContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Glassmorphic Top Header */}
        <header className="sticky top-0 z-20 flex h-15 items-center justify-between gap-6 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/85 lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="hidden font-medium text-slate-400 sm:inline whitespace-nowrap">
                {activeNavMeta?.label ?? 'Workspace'}
              </span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
              <select
                value={activeProject.id}
                onChange={(e) => setActiveProjectId(e.target.value)}
                aria-label="Active project"
                className="max-w-[260px] truncate rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:border-slate-300 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              onClick={() => setActiveNav('data-sources')}
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Data
            </button>

            <button
              onClick={() => setActiveNav('ai-analyst')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-blue-600/20 hover:from-blue-700 hover:to-indigo-700 whitespace-nowrap shrink-0"
            >
              <Bot className="h-3.5 w-3.5" />
              AI Analyst
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-7">
          <div className="mx-auto max-w-[1440px]">
            {activeNav === 'home' && (
              <HomeView
                project={activeProject}
                projects={projects}
                user={user}
                onSelectProject={setActiveProjectId}
                onCreateProject={handleCreateProject}
                onDeleteProject={handleDeleteProject}
                onNavigate={setActiveNav}
              />
            )}

            {activeNav === 'data-sources' && (
              <DataSourcesView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'data-prep' && (
              <DataPrepView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'data-model' && (
              <DataModelView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'dax-studio' && (
              <DaxStudioView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'sql-studio' && (
              <SqlStudioView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'ai-analyst' && (
              <AiAnalystView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
                onPinnedToDashboard={() => setActiveNav('dashboards')}
              />
            )}

            {activeNav === 'dashboards' && (
              <DashboardDesignerView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'reports' && <ReportsView project={activeProject} />}

            {activeNav === 'advanced-analytics' && (
              <AdvancedAnalyticsView project={activeProject} />
            )}

            {activeNav === 'database-mgmt' && (
              <DatabaseMgmtView
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
              />
            )}

            {activeNav === 'settings' && (
              <SettingsView
                currentUser={user}
                onUserChanged={setUser}
                darkMode={darkMode}
                onToggleDark={() => setDarkMode((d) => !d)}
                currency={currency}
                onCurrencyChanged={(nextCode) => {
                  setWorkspaceCurrency(nextCode);
                  setCurrency(nextCode);
                }}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
