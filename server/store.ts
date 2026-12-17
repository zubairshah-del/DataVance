import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import type {
  AuditLogEntry,
  Project,
  UserAccount,
  UserRole,
  WorkspaceSettings,
} from '../src/types/bi.ts';
import { createDemoProject } from './seedDemo.ts';
import { syncDatasetToSqlite } from './sqlEngine.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

interface StoredUser extends UserAccount {
  passwordHash: string;
}

interface WorkspaceData {
  projects: Project[];
}

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const activeTokens = new Map<string, { userId: string; expiresAt: number }>();

let workspaceCache: WorkspaceData | null = null;
let usersCache: StoredUser[] | null = null;
let auditCache: AuditLogEntry[] | null = null;
let settingsCache: WorkspaceSettings | null = null;

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export async function initializeStore(): Promise<void> {
  ensureDir();

  if (!fs.existsSync(USERS_FILE)) {
    const defaultAdmin: StoredUser = {
      id: 'usr_admin',
      name: 'Workspace Administrator',
      email: 'admin@datavance.local',
      role: 'Admin',
      passwordHash: bcrypt.hashSync('DataVanceAdmin!2026', 10),
      createdAt: new Date().toISOString(),
    };
    const defaultAnalyst: StoredUser = {
      id: 'usr_analyst',
      name: 'Lead Data Analyst',
      email: 'analyst@datavance.local',
      role: 'Analyst',
      passwordHash: bcrypt.hashSync('Analyst!2026', 10),
      createdAt: new Date().toISOString(),
    };
    const defaultViewer: StoredUser = {
      id: 'usr_viewer',
      name: 'Executive Viewer',
      email: 'viewer@datavance.local',
      role: 'Viewer',
      passwordHash: bcrypt.hashSync('Viewer!2026', 10),
      createdAt: new Date().toISOString(),
    };
    usersCache = [defaultAdmin, defaultAnalyst, defaultViewer];
    fs.writeFileSync(USERS_FILE, JSON.stringify(usersCache, null, 2));
  } else {
    usersCache = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8')) as StoredUser[];
  }

  if (!fs.existsSync(AUDIT_FILE)) {
    auditCache = [
      {
        id: 'aud_init',
        timestamp: new Date().toISOString(),
        userId: 'usr_admin',
        userName: 'Workspace Administrator',
        userRole: 'Admin',
        action: 'WORKSPACE_INITIALIZED',
        resource: 'System',
        details: 'Initialized workspace and provisioned demonstration project.',
        status: 'success',
      },
    ];
    fs.writeFileSync(AUDIT_FILE, JSON.stringify(auditCache, null, 2));
  } else {
    auditCache = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf-8')) as AuditLogEntry[];
  }

  if (!fs.existsSync(SETTINGS_FILE)) {
    settingsCache = {
      currency: 'USD',
      numberLocale: 'en-US',
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settingsCache, null, 2));
  } else {
    settingsCache = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) as WorkspaceSettings;
  }

  if (!fs.existsSync(PROJECTS_FILE)) {
    const demo = createDemoProject('usr_admin');
    workspaceCache = { projects: [demo] };
    fs.writeFileSync(PROJECTS_FILE, JSON.stringify(workspaceCache, null, 2));
    for (const ds of demo.datasets) {
      await syncDatasetToSqlite(demo.databases[0].fileName, ds);
    }
  } else {
    workspaceCache = JSON.parse(
      fs.readFileSync(PROJECTS_FILE, 'utf-8')
    ) as WorkspaceData;
    // Ensure demo SQLite db exists on disk if wiped
    for (const proj of workspaceCache.projects) {
      const mainDb = proj.databases[0];
      if (mainDb) {
        const dbPath = path.join(DATA_DIR, 'dbs', mainDb.fileName);
        if (!fs.existsSync(dbPath)) {
          for (const ds of proj.datasets) {
            await syncDatasetToSqlite(mainDb.fileName, ds);
          }
        }
      }
    }
  }
}

export function getProjects(): Project[] {
  return workspaceCache?.projects ?? [];
}

export function getProjectById(id: string): Project | undefined {
  return getProjects().find((p) => p.id === id);
}

export function saveProjects(projects: Project[]): void {
  ensureDir();
  workspaceCache = { projects };
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(workspaceCache, null, 2));
}

export function upsertProject(project: Project): Project {
  const list = getProjects();
  const idx = list.findIndex((p) => p.id === project.id);
  project.updatedAt = new Date().toISOString();
  if (idx >= 0) {
    list[idx] = project;
  } else {
    list.push(project);
  }
  saveProjects(list);
  return project;
}

export function deleteProject(id: string): boolean {
  const list = getProjects();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  saveProjects(next);
  return true;
}

export function getUsers(): UserAccount[] {
  return (usersCache ?? []).map(({ passwordHash: _p, ...rest }) => rest);
}

export function authenticateUser(
  email: string,
  password: string
): { token: string; user: UserAccount } | null {
  const found = (usersCache ?? []).find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!found) return null;
  if (!bcrypt.compareSync(password, found.passwordHash)) return null;
  const token = createSessionToken(found.id);
  const { passwordHash: _p, ...user } = found;
  return { token, user };
}

export function registerUser(
  name: string,
  email: string,
  password: string,
  role: UserRole = 'Analyst'
): { token: string; user: UserAccount } {
  const existing = (usersCache ?? []).find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (existing) {
    throw new Error('An account with this email already exists.');
  }
  const newUser: StoredUser = {
    id: `usr_${crypto.randomBytes(5).toString('hex')}`,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    role,
    passwordHash: bcrypt.hashSync(password, 10),
    createdAt: new Date().toISOString(),
  };
  usersCache = [...(usersCache ?? []), newUser];
  ensureDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(usersCache, null, 2));
  const token = createSessionToken(newUser.id);
  const { passwordHash: _p, ...user } = newUser;
  return { token, user };
}

export function updateUserRole(userId: string, role: UserRole): UserAccount | null {
  const list = usersCache ?? [];
  const target = list.find((u) => u.id === userId);
  if (!target) return null;
  target.role = role;
  ensureDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2));
  const { passwordHash: _p, ...user } = target;
  return user;
}

export function createSessionToken(userId: string): string {
  const payload = `${userId}.${Date.now()}.${crypto.randomBytes(12).toString('hex')}`;
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('hex');
  const token = `${payload}.${sig}`;
  activeTokens.set(token, {
    userId,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });
  return token;
}

export function resolveSessionUser(authHeader?: string): UserAccount {
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const entry = activeTokens.get(token);
    if (entry && entry.expiresAt > Date.now()) {
      const found = (usersCache ?? []).find((u) => u.id === entry.userId);
      if (found) {
        const { passwordHash: _p, ...user } = found;
        return user;
      }
    }
  }
  // Default workspace session falls back to default Admin account so first-run workspace is immediately usable
  const fallback = (usersCache ?? [])[0];
  if (fallback) {
    const { passwordHash: _p, ...user } = fallback;
    return user;
  }
  return {
    id: 'usr_admin',
    name: 'Workspace Administrator',
    email: 'admin@datavance.local',
    role: 'Admin',
    createdAt: new Date().toISOString(),
  };
}

export function addAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): void {
  const record: AuditLogEntry = {
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  auditCache = [record, ...(auditCache ?? [])].slice(0, 300);
  ensureDir();
  fs.writeFileSync(AUDIT_FILE, JSON.stringify(auditCache, null, 2));
}

export function getAuditLogs(): AuditLogEntry[] {
  return auditCache ?? [];
}

export function getWorkspaceSettings(): WorkspaceSettings {
  return (
    settingsCache ?? {
      currency: 'USD',
      numberLocale: 'en-US',
    }
  );
}

export function updateWorkspaceSettings(
  patch: Partial<WorkspaceSettings>
): WorkspaceSettings {
  const current = getWorkspaceSettings();
  const next: WorkspaceSettings = {
    currency: patch.currency || current.currency || 'USD',
    numberLocale: patch.numberLocale || current.numberLocale || 'en-US',
    updatedAt: new Date().toISOString(),
  };
  settingsCache = next;
  ensureDir();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}
