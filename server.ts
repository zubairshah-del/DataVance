import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type {
  CalculatedColumn,
  DashboardPage,
  DatabaseInfo,
  DaxMeasure,
  Hierarchy,
  Project,
  Relationship,
  TransformType,
  UserAccount,
  UserRole,
} from './src/types/bi.ts';
import {
  generateAiDashboardFromPrompt,
  generateAiSqlQuery,
  generateExecutiveReport,
  runAiAnalystTurn,
} from './server/aiAgent.ts';
import {
  computeCorrelationMatrix,
  computeDescriptiveStats,
  computeKMeansClusters,
  computeLinearRegression,
  computeParetoAbc,
  computeTimeSeriesForecast,
  detectOutliers,
} from './server/analytics.ts';
import {
  computeCalculatedColumn,
  DAX_FUNCTION_CATALOG,
  executeDaxWithBreakdown,
  generateAiDaxFormula,
} from './server/daxEngine.ts';
import {
  applyTransformStep,
  planAiTransformSteps,
  redoDatasetTransform,
  undoDatasetTransform,
} from './server/etl.ts';
import {
  buildDatasetFromPreview,
  fetchRestApiDataset,
  parseUploadedFile,
  type ParsedPreviewTable,
} from './server/ingestion.ts';
import {
  cancelUploadSession,
  deleteUploadedDiskFile,
  getUploadSession,
  initUploadSession,
  listProjectUploads,
  previewRemoteBigDataRange,
  queryStreamingDiskDataset,
  streamDiskFileToPreview,
  writeUploadChunk,
} from './server/bigDataIngestion.ts';
import {
  generateDateDimensionDataset,
  validateAndRecommendModel,
} from './server/model.ts';
import { profileDataset, sanitizeIdentifier } from './server/profiler.ts';
import {
  executeSql,
  exportDatabaseBuffer,
  getOrOpenDatabase,
  inspectDatabaseSchema,
  syncDatasetToSqlite,
} from './server/sqlEngine.ts';
import {
  addAuditLog,
  authenticateUser,
  deleteProject,
  getAuditLogs,
  getProjectById,
  getProjects,
  getUsers,
  initializeStore,
  getWorkspaceSettings,
  registerUser,
  resolveSessionUser,
  updateUserRole,
  updateWorkspaceSettings,
  upsertProject,
} from './server/store.ts';

declare global {
  namespace Express {
    interface Request {
      user?: UserAccount;
    }
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 10 },
});

function requireRole(allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user ?? resolveSessionUser(req.headers.authorization);
    if (!allowed.includes(user.role)) {
      addAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'ACCESS_DENIED',
        resource: req.originalUrl,
        details: `Role "${user.role}" attempted unauthorized action.`,
        status: 'blocked',
      });
      res.status(403).json({
        error: `Permission denied: "${user.role}" role cannot perform this action. Required: ${allowed.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

async function startServer() {
  await initializeStore();

  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.use((req, _res, next) => {
    req.user = resolveSessionUser(req.headers.authorization);
    next();
  });

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Auth & Governance
  app.get('/api/auth/me', (req, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const auth = authenticateUser(email, password);
    if (!auth) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    addAuditLog({
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: 'USER_LOGIN',
      resource: 'Auth',
      details: `Signed in as ${auth.user.email}`,
      status: 'success',
    });
    res.json(auth);
  });

  app.post('/api/auth/register', (req, res) => {
    try {
      const { name, email, password } = req.body as {
        name?: string;
        email?: string;
        password?: string;
      };
      if (!name || !email || !password || password.length < 6) {
        res.status(400).json({ error: 'Name, valid email, and password (min 6 chars) are required.' });
        return;
      }
      const auth = registerUser(name, email, password, 'Analyst');
      addAuditLog({
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: 'USER_REGISTERED',
        resource: 'Auth',
        details: `Created account ${auth.user.email}`,
        status: 'success',
      });
      res.json(auth);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/users', requireRole(['Admin']), (_req, res) => {
    res.json({ users: getUsers() });
  });

  app.patch('/api/users/:id/role', requireRole(['Admin']), (req, res) => {
    const { role } = req.body as { role: UserRole };
    if (!['Admin', 'Data Engineer', 'Analyst', 'Viewer'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    const updated = updateUserRole(req.params.id, role);
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    addAuditLog({
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      action: 'ROLE_UPDATED',
      resource: updated.email,
      details: `Updated role to ${role}`,
      status: 'success',
    });
    res.json({ user: updated });
  });

  app.get('/api/audit-logs', (_req, res) => {
    res.json({ logs: getAuditLogs() });
  });

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getWorkspaceSettings() });
  });

  app.patch(
    '/api/settings',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const { currency, numberLocale } = req.body as {
        currency?: string;
        numberLocale?: string;
      };
      const code = String(currency || '').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) {
        res.status(400).json({ error: 'Valid 3-letter ISO currency code is required (e.g., USD, EUR, PKR).' });
        return;
      }
      try {
        new Intl.NumberFormat(numberLocale || 'en-US', {
          style: 'currency',
          currency: code,
        }).format(1);
      } catch {
        res.status(400).json({ error: `Unsupported currency code: ${code}` });
        return;
      }
      const settings = updateWorkspaceSettings({
        currency: code,
        numberLocale: numberLocale || 'en-US',
      });
      addAuditLog({
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        action: 'SETTINGS_UPDATED',
        resource: 'Workspace Settings',
        details: `Updated workspace display currency to ${settings.currency} (${settings.numberLocale})`,
        status: 'success',
      });
      res.json({ settings });
    }
  );

  // Projects
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: getProjects() });
  });

  app.post('/api/projects', requireRole(['Admin', 'Data Engineer', 'Analyst']), async (req, res) => {
    const { name, description } = req.body as { name?: string; description?: string };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const id = `proj_${crypto.randomBytes(4).toString('hex')}`;
    const dbFileName = `${id}_main.sqlite`;
    await getOrOpenDatabase(dbFileName);
    const now = new Date().toISOString();
    const project: Project = {
      id,
      name: name.trim(),
      description: description?.trim() || 'Enterprise BI Workspace',
      ownerId: req.user!.id,
      datasets: [],
      relationships: [],
      hierarchies: [],
      measures: [],
      calculatedColumns: [],
      dashboards: [
        {
          id: `dash_${crypto.randomBytes(4).toString('hex')}`,
          name: 'Main Analytical Dashboard',
          template: 'Blank Canvas',
          theme: 'meridian',
          slicers: [],
          widgets: [],
          bookmarks: [],
          createdAt: now,
        },
      ],
      databases: [
        {
          id: 'db_main',
          name: sanitizeIdentifier(name, 'project_db'),
          engine: 'sqlite',
          fileName: dbFileName,
          createdAt: now,
        },
      ],
      sqlHistory: [],
      aiConversation: [],
      createdAt: now,
      updatedAt: now,
    };
    upsertProject(project);
    addAuditLog({
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      action: 'PROJECT_CREATED',
      resource: project.name,
      details: `Created new project (${project.id})`,
      status: 'success',
    });
    res.json({ project });
  });

  app.delete('/api/projects/:id', requireRole(['Admin']), (req, res) => {
    const ok = deleteProject(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // File Upload & Ingestion
  app.post(
    '/api/projects/:id/upload-preview',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    upload.array('files', 10),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Project not found.' });
          return;
        }
        const files = req.files as Express.Multer.File[] | undefined;
        if (!files || files.length === 0) {
          res.status(400).json({ error: 'No files uploaded.' });
          return;
        }

        const previews: Array<ParsedPreviewTable & { profile: ReturnType<typeof profileDataset> }> = [];
        const unsupported: Array<{ fileName: string; reason: string; conversionOptions: string[] }> = [];
        const errors: Array<{ fileName: string; message: string }> = [];

        for (const f of files) {
          try {
            const parsed = await parseUploadedFile(f.originalname, f.buffer, project.id);
            if (parsed.unsupportedReason) {
              unsupported.push({
                fileName: f.originalname,
                reason: parsed.unsupportedReason,
                conversionOptions: parsed.conversionOptions ?? [],
              });
            } else {
              for (const t of parsed.tables) {
                previews.push({
                  ...t,
                  profile: profileDataset(t.columns, t.rows),
                });
              }
            }
          } catch (err) {
            errors.push({
              fileName: f.originalname,
              message: err instanceof Error ? err.message : String(err),
            });
          }
        }

        res.json({ previews, unsupported, errors });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/import-datasets',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Project not found.' });
          return;
        }
        const { tables } = req.body as { tables: ParsedPreviewTable[] };
        if (!Array.isArray(tables) || tables.length === 0) {
          res.status(400).json({ error: 'No tables provided for import.' });
          return;
        }

        const created = [];
        const existingNames = project.datasets.map((d) => d.tableName);
        for (const tbl of tables) {
          const ds = buildDatasetFromPreview(tbl, req.user!.name, existingNames);
          existingNames.push(ds.tableName);
          project.datasets.push(ds);
          if (project.databases[0]) {
            await syncDatasetToSqlite(project.databases[0].fileName, ds);
          }
          created.push(ds);
        }

        upsertProject(project);
        addAuditLog({
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
          action: 'DATASETS_IMPORTED',
          resource: project.name,
          details: `Imported ${created.length} dataset(s): ${created.map((d) => d.tableName).join(', ')}`,
          status: 'success',
        });

        res.json({ project, importedCount: created.length });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  // >200GB Resumable Chunked Streaming Uploads
  app.post(
    '/api/projects/:id/uploads/init',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const { fileName, totalBytes, chunkSize } = req.body as {
          fileName?: string;
          totalBytes?: number;
          chunkSize?: number;
        };
        const session = initUploadSession({
          projectId: project.id,
          fileName: String(fileName || ''),
          totalBytes: Number(totalBytes || 0),
          chunkSize: chunkSize ? Number(chunkSize) : 8 * 1024 * 1024,
        });
        res.json({ session });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.get('/api/projects/:id/uploads/:sessionId/status', (req, res) => {
    const session = getUploadSession(req.params.sessionId);
    if (!session || session.projectId !== req.params.id) {
      return void res.status(404).json({ error: 'Upload session not found.' });
    }
    res.json({ session });
  });

  app.post(
    '/api/projects/:id/uploads/:sessionId/chunk',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    express.raw({ type: 'application/octet-stream', limit: '32mb' }),
    (req, res) => {
      try {
        const session = getUploadSession(req.params.sessionId);
        if (!session || session.projectId !== req.params.id) {
          return void res.status(404).json({ error: 'Upload session not found.' });
        }
        const offset = Number(req.query.offset ?? 0);
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        const updated = writeUploadChunk(session.id, offset, buf);
        res.json({ session: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/uploads/:sessionId/complete',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const session = getUploadSession(req.params.sessionId);
        if (!session || session.projectId !== project.id) {
          return void res.status(404).json({ error: 'Upload session not found.' });
        }
        const { preview, profile } = await streamDiskFileToPreview(session);
        addAuditLog({
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
          action: 'BIG_DATA_STREAM_INDEXED',
          resource: session.fileName,
          details: `Streamed ${(session.totalBytes / 1024 ** 2).toFixed(1)} MB (${(preview.totalRowsOnDisk ?? preview.rowCount).toLocaleString()} rows)`,
          status: 'success',
        });
        res.json({
          preview: {
            ...preview,
            profile,
          },
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.get('/api/projects/:id/uploads', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) return void res.status(404).json({ error: 'Project not found.' });
    res.json({ uploads: listProjectUploads(project.id) });
  });

  app.post(
    '/api/projects/:id/uploads/discard-preview',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { diskPaths } = req.body as { diskPaths?: string[] };
      let removedCount = 0;
      if (Array.isArray(diskPaths)) {
        for (const p of diskPaths) {
          if (typeof p === 'string' && deleteUploadedDiskFile(p)) {
            removedCount++;
          }
        }
      }
      res.json({ ok: true, removedCount, uploads: listProjectUploads(project.id) });
    }
  );

  app.delete(
    '/api/projects/:id/uploads/:sessionId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const session = getUploadSession(req.params.sessionId);
      const project = getProjectById(req.params.id);
      if (session && project && session.projectId === project.id) {
        let changed = false;
        for (const ds of project.datasets) {
          if (ds.diskPath && path.resolve(ds.diskPath) === path.resolve(session.filePath)) {
            ds.diskPath = undefined;
            if (ds.storageMode === 'streaming_disk') {
              ds.storageMode = 'local_sampled';
            }
            changed = true;
          }
        }
        if (changed) {
          upsertProject(project);
        }
      }
      const removed = cancelUploadSession(req.params.sessionId);
      if (removed && session) {
        addAuditLog({
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
          action: 'UPLOAD_FILE_DELETED',
          resource: session.fileName,
          details: `Deleted uploaded file "${session.fileName}" from server disk`,
          status: 'success',
        });
      }
      res.json({
        ok: true,
        removed,
        project: project ?? undefined,
        uploads: listProjectUploads(req.params.id),
      });
    }
  );

  app.post(
    '/api/projects/:id/connect-big-stream',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const { url, name } = req.body as { url?: string; name?: string };
        if (!url) return void res.status(400).json({ error: 'Object stream URL is required.' });
        const { preview, profile } = await previewRemoteBigDataRange(url, name || 'cloud_stream');
        res.json({ preview: { ...preview, profile } });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/datasets/:datasetId/query-stream',
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const ds = project.datasets.find((d) => d.id === req.params.datasetId);
        if (!ds) return void res.status(404).json({ error: 'Dataset not found.' });
        if (!ds.diskPath) {
          return void res.status(400).json({ error: 'This dataset is stored in-memory/SQLite rather than a disk-backed big-data stream.' });
        }
        const { groupByColumn, metricColumn, filterColumn, filterValue, limit } = req.body as {
          groupByColumn?: string;
          metricColumn?: string;
          filterColumn?: string;
          filterValue?: string;
          limit?: number;
        };
        const result = await queryStreamingDiskDataset({
          diskPath: ds.diskPath,
          sourceType: ds.sourceType,
          groupByColumn,
          metricColumn,
          filterColumn,
          filterValue,
          limit,
        });
        res.json({ result });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/connect-api',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Project not found.' });
          return;
        }
        const { url, name, headers } = req.body as {
          url?: string;
          name?: string;
          headers?: Record<string, string>;
        };
        if (!url) {
          res.status(400).json({ error: 'Endpoint URL is required.' });
          return;
        }
        const preview = await fetchRestApiDataset(url, name || 'api_dataset', headers);
        res.json({
          preview: {
            ...preview,
            profile: profileDataset(preview.columns, preview.rows),
          },
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.delete(
    '/api/projects/:id/datasets/:datasetId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const target = project.datasets.find((d) => d.id === req.params.datasetId);
      if (!target) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const deletedDiskFile = target.diskPath ? deleteUploadedDiskFile(target.diskPath) : false;
      project.datasets = project.datasets.filter((d) => d.id !== req.params.datasetId);
      project.relationships = project.relationships.filter(
        (r) => r.fromTable !== target.tableName && r.toTable !== target.tableName
      );
      if (project.databases[0]) {
        try {
          await executeSql(
            project.databases[0].fileName,
            `DROP TABLE IF EXISTS "${target.tableName}";`,
            { allowDestructive: true }
          );
        } catch {
          // ignore if not in sqlite
        }
      }
      upsertProject(project);
      addAuditLog({
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        action: 'DATASET_DELETED',
        resource: target.fileName || target.name,
        details: `Deleted uploaded dataset "${target.name}" (${target.tableName})${deletedDiskFile ? ' and disk stream file' : ''}`,
        status: 'success',
      });
      res.json({
        project,
        deletedDiskFile,
        uploads: listProjectUploads(project.id),
      });
    }
  );

  // ETL & Data Preparation
  app.post(
    '/api/projects/:id/datasets/:datasetId/transform',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Project not found.' });
          return;
        }
        const idx = project.datasets.findIndex((d) => d.id === req.params.datasetId);
        if (idx < 0) {
          res.status(404).json({ error: 'Dataset not found.' });
          return;
        }
        const { type, params, label, steps } = req.body as {
          type?: TransformType;
          params?: Record<string, unknown>;
          label?: string;
          steps?: Array<{ type: TransformType; params: Record<string, unknown>; label?: string }>;
        };

        let updated = project.datasets[idx];
        if (Array.isArray(steps) && steps.length > 0) {
          for (const s of steps) {
            updated = applyTransformStep(updated, project, s.type, s.params ?? {}, s.label);
          }
        } else if (type) {
          updated = applyTransformStep(updated, project, type, params ?? {}, label);
        } else {
          res.status(400).json({ error: 'Transformation type or steps required.' });
          return;
        }

        project.datasets[idx] = updated;
        if (project.databases[0]) {
          await syncDatasetToSqlite(project.databases[0].fileName, updated);
        }
        upsertProject(project);
        res.json({ project, dataset: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/datasets/:datasetId/undo',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const idx = project.datasets.findIndex((d) => d.id === req.params.datasetId);
        if (idx < 0) return void res.status(404).json({ error: 'Dataset not found.' });
        const updated = undoDatasetTransform(project.datasets[idx]);
        project.datasets[idx] = updated;
        if (project.databases[0]) await syncDatasetToSqlite(project.databases[0].fileName, updated);
        upsertProject(project);
        res.json({ project, dataset: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/datasets/:datasetId/redo',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const idx = project.datasets.findIndex((d) => d.id === req.params.datasetId);
        if (idx < 0) return void res.status(404).json({ error: 'Dataset not found.' });
        const updated = redoDatasetTransform(project.datasets[idx]);
        project.datasets[idx] = updated;
        if (project.databases[0]) await syncDatasetToSqlite(project.databases[0].fileName, updated);
        upsertProject(project);
        res.json({ project, dataset: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/projects/:id/datasets/:datasetId/ai-transform-plan',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const ds = project.datasets.find((d) => d.id === req.params.datasetId);
        if (!ds) return void res.status(404).json({ error: 'Dataset not found.' });
        const { instruction } = req.body as { instruction?: string };
        if (!instruction?.trim()) return void res.status(400).json({ error: 'Instruction is required.' });
        const steps = await planAiTransformSteps(instruction, ds, project);
        res.json({ steps });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  // Data Modeling
  app.get('/api/projects/:id/model/validate', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) return void res.status(404).json({ error: 'Project not found.' });
    res.json({ report: validateAndRecommendModel(project) });
  });

  app.post(
    '/api/projects/:id/model/relationships',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const relInput = req.body as Omit<Relationship, 'id'>;
      const rel: Relationship = {
        ...relInput,
        id: `rel_${crypto.randomBytes(4).toString('hex')}`,
        active: relInput.active ?? true,
        crossFilterDirection: relInput.crossFilterDirection || 'single',
        cardinality: relInput.cardinality || 'N:1',
      };
      project.relationships.push(rel);
      upsertProject(project);
      res.json({ project, relationship: rel });
    }
  );

  app.patch(
    '/api/projects/:id/model/relationships/:relId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const idx = project.relationships.findIndex((r) => r.id === req.params.relId);
      if (idx < 0) return void res.status(404).json({ error: 'Relationship not found.' });
      project.relationships[idx] = { ...project.relationships[idx], ...req.body };
      upsertProject(project);
      res.json({ project });
    }
  );

  app.delete(
    '/api/projects/:id/model/relationships/:relId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      project.relationships = project.relationships.filter((r) => r.id !== req.params.relId);
      upsertProject(project);
      res.json({ project });
    }
  );

  app.patch(
    '/api/projects/:id/datasets/:datasetId/role',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const ds = project.datasets.find((d) => d.id === req.params.datasetId);
      if (!ds) return void res.status(404).json({ error: 'Dataset not found.' });
      const { role, primaryKey } = req.body as {
        role?: 'fact' | 'dimension' | 'unassigned';
        primaryKey?: string[];
      };
      if (role) ds.role = role;
      if (primaryKey) ds.primaryKey = primaryKey;
      upsertProject(project);
      res.json({ project });
    }
  );

  app.post(
    '/api/projects/:id/model/generate-date-dim',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const report = validateAndRecommendModel(project);
      const min = req.body?.minDate || report.dateRange?.min || '2025-01-01';
      const max = req.body?.maxDate || report.dateRange?.max || '2026-12-31';
      if (project.datasets.some((d) => d.tableName === 'dim_date')) {
        return void res.status(400).json({ error: 'dim_date already exists in this model.' });
      }
      const dimDate = generateDateDimensionDataset(min, max);
      project.datasets.push(dimDate);
      if (project.databases[0]) {
        await syncDatasetToSqlite(project.databases[0].fileName, dimDate);
      }
      upsertProject(project);
      res.json({ project, dataset: dimDate });
    }
  );

  app.post(
    '/api/projects/:id/model/hierarchies',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const h: Hierarchy = {
        id: `hier_${crypto.randomBytes(4).toString('hex')}`,
        name: String(req.body.name || 'Hierarchy'),
        tableName: String(req.body.tableName || ''),
        levels: Array.isArray(req.body.levels) ? req.body.levels : [],
      };
      project.hierarchies.push(h);
      upsertProject(project);
      res.json({ project });
    }
  );

  // DAX Studio
  app.get('/api/dax/functions', (_req, res) => {
    res.json({ functions: DAX_FUNCTION_CATALOG });
  });

  app.post('/api/projects/:id/dax/evaluate', (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { expression, groupByTable, groupByColumn } = req.body as {
        expression?: string;
        groupByTable?: string;
        groupByColumn?: string;
      };
      if (!expression?.trim()) return void res.status(400).json({ error: 'DAX expression is required.' });
      const result = executeDaxWithBreakdown(project, expression, groupByTable, groupByColumn);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post(
    '/api/projects/:id/dax/measures',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const { name, tableName, expression, format, description } = req.body as Omit<DaxMeasure, 'id' | 'createdAt'>;
        if (!name || !expression) return void res.status(400).json({ error: 'Measure name and expression are required.' });
        // Validate execution before saving
        executeDaxWithBreakdown(project, expression);
        const measure: DaxMeasure = {
          id: `msr_${crypto.randomBytes(4).toString('hex')}`,
          name: name.trim(),
          tableName: tableName || project.datasets[0]?.tableName || '',
          expression: expression.trim(),
          format: format || 'number',
          description,
          createdAt: new Date().toISOString(),
        };
        project.measures.push(measure);
        upsertProject(project);
        res.json({ project, measure });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.delete(
    '/api/projects/:id/dax/measures/:measureId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      project.measures = project.measures.filter((m) => m.id !== req.params.measureId);
      upsertProject(project);
      res.json({ project });
    }
  );

  app.post(
    '/api/projects/:id/dax/calculated-column',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const { name, tableName, expression } = req.body as {
          name?: string;
          tableName?: string;
          expression?: string;
        };
        if (!name || !tableName || !expression) {
          return void res.status(400).json({ error: 'Column name, tableName, and expression are required.' });
        }
        const colName = sanitizeIdentifier(name);
        const values = computeCalculatedColumn(project, tableName, expression);
        const dsIdx = project.datasets.findIndex((d) => d.tableName === tableName);
        if (dsIdx < 0) return void res.status(404).json({ error: 'Table not found.' });
        const ds = project.datasets[dsIdx];

        const colType = typeof values.find((v) => v !== null) === 'number' ? 'number' : 'string';
        if (!ds.columns.some((c) => c.name === colName)) {
          ds.columns.push({ name: colName, type: colType });
        }
        ds.rows = ds.rows.map((r, i) => ({ ...r, [colName]: values[i] ?? null }));
        ds.profile = profileDataset(ds.columns, ds.rows);
        const calcCol: CalculatedColumn = {
          id: `cc_${crypto.randomBytes(4).toString('hex')}`,
          name: colName,
          tableName,
          expression,
          dataType: colType,
          createdAt: new Date().toISOString(),
        };
        project.calculatedColumns.push(calcCol);
        if (project.databases[0]) await syncDatasetToSqlite(project.databases[0].fileName, ds);
        upsertProject(project);
        res.json({ project, calculatedColumn: calcCol });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post('/api/projects/:id/dax/ai-generate', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { requirement } = req.body as { requirement?: string };
      if (!requirement?.trim()) return void res.status(400).json({ error: 'Requirement is required.' });
      const generated = await generateAiDaxFormula(requirement, project);
      res.json({ generated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // SQL Studio & RDBMS
  app.post(
    '/api/projects/:id/databases',
    requireRole(['Admin', 'Data Engineer']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        const { name } = req.body as { name?: string };
        if (!name?.trim()) return void res.status(400).json({ error: 'Database name is required.' });
        const dbId = `db_${crypto.randomBytes(4).toString('hex')}`;
        const fileName = `${project.id}_${dbId}.sqlite`;
        await getOrOpenDatabase(fileName);
        const dbInfo: DatabaseInfo = {
          id: dbId,
          name: sanitizeIdentifier(name, 'database'),
          engine: 'sqlite',
          fileName,
          createdAt: new Date().toISOString(),
        };
        project.databases.push(dbInfo);
        upsertProject(project);
        res.json({ project, database: dbInfo });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.get('/api/projects/:id/databases/:dbId/schema', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const dbInfo = project.databases.find((d) => d.id === req.params.dbId);
      if (!dbInfo) return void res.status(404).json({ error: 'Database not found.' });
      const schema = await inspectDatabaseSchema(dbInfo.fileName);
      res.json({ schema });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/projects/:id/databases/:dbId/query', async (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) return void res.status(404).json({ error: 'Project not found.' });
    const dbInfo = project.databases.find((d) => d.id === req.params.dbId);
    if (!dbInfo) return void res.status(404).json({ error: 'Database not found.' });

    const { sql, allowDestructive } = req.body as {
      sql?: string;
      allowDestructive?: boolean;
    };
    if (!sql?.trim()) return void res.status(400).json({ error: 'SQL query is required.' });

    const readOnly = req.user!.role === 'Viewer';
    try {
      const result = await executeSql(dbInfo.fileName, sql, {
        readOnly,
        allowDestructive: Boolean(allowDestructive) && req.user!.role !== 'Viewer',
      });
      project.sqlHistory = [
        {
          id: `sql_${crypto.randomBytes(4).toString('hex')}`,
          databaseId: dbInfo.id,
          sql: sql.trim(),
          durationMs: result.durationMs,
          rowCount: result.rowCount,
          executedAt: new Date().toISOString(),
        },
        ...project.sqlHistory.slice(0, 49),
      ];
      upsertProject(project);
      addAuditLog({
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        action: 'SQL_EXECUTED',
        resource: dbInfo.name,
        details: `${sql.trim().slice(0, 90)} (${result.rowCount} rows)`,
        status: 'success',
      });
      res.json({ result, sqlHistory: project.sqlHistory });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/projects/:id/databases/:dbId/ai-sql', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { prompt } = req.body as { prompt?: string };
      if (!prompt?.trim()) return void res.status(400).json({ error: 'Prompt is required.' });
      const generated = await generateAiSqlQuery(project, prompt);
      res.json({ generated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/projects/:id/databases/:dbId/export', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const dbInfo = project.databases.find((d) => d.id === req.params.dbId);
      if (!dbInfo) return void res.status(404).json({ error: 'Database not found.' });
      const buffer = await exportDatabaseBuffer(dbInfo.fileName);
      res.setHeader('Content-Type', 'application/x-sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${dbInfo.name}.sqlite"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // AI Data Analyst
  app.post('/api/projects/:id/ai/chat', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { message } = req.body as { message?: string };
      if (!message?.trim()) return void res.status(400).json({ error: 'Question cannot be empty.' });

      const userMsg = {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        role: 'user' as const,
        content: message.trim(),
        timestamp: new Date().toISOString(),
      };
      project.aiConversation.push(userMsg);

      const assistantMsg = await runAiAnalystTurn(project, message.trim());
      project.aiConversation.push(assistantMsg);
      upsertProject(project);

      res.json({ project, assistantMsg });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/projects/:id/ai/chat', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) return void res.status(404).json({ error: 'Project not found.' });
    project.aiConversation = [];
    upsertProject(project);
    res.json({ project });
  });

  // Dashboards
  app.post(
    '/api/projects/:id/dashboards',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const dash: DashboardPage = {
        id: `dash_${crypto.randomBytes(4).toString('hex')}`,
        name: req.body.name || 'New Dashboard',
        template: req.body.template || 'Custom',
        theme: req.body.theme || 'meridian',
        slicers: req.body.slicers || [],
        widgets: req.body.widgets || [],
        bookmarks: [],
        createdAt: new Date().toISOString(),
      };
      project.dashboards.push(dash);
      upsertProject(project);
      res.json({ project, dashboard: dash });
    }
  );

  app.put(
    '/api/projects/:id/dashboards/:dashId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const idx = project.dashboards.findIndex((d) => d.id === req.params.dashId);
      if (idx < 0) return void res.status(404).json({ error: 'Dashboard not found.' });
      project.dashboards[idx] = { ...project.dashboards[idx], ...req.body };
      upsertProject(project);
      res.json({ project, dashboard: project.dashboards[idx] });
    }
  );

  app.delete(
    '/api/projects/:id/dashboards/:dashId',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    (req, res) => {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      project.dashboards = project.dashboards.filter((d) => d.id !== req.params.dashId);
      upsertProject(project);
      res.json({ project });
    }
  );

  app.post(
    '/api/projects/:id/dashboards/ai-generate',
    requireRole(['Admin', 'Data Engineer', 'Analyst']),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) return void res.status(404).json({ error: 'Project not found.' });
        if (project.datasets.length === 0) {
          return void res.status(400).json({ error: 'Upload at least one dataset before generating a dashboard.' });
        }
        const { prompt, template } = req.body as { prompt?: string; template?: string };
        const dash = await generateAiDashboardFromPrompt(
          project,
          prompt || `Build a ${template || 'Sales Performance'} dashboard`,
          template || 'AI Generated Dashboard'
        );
        project.dashboards.push(dash);
        upsertProject(project);
        res.json({ project, dashboard: dash });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  // Advanced Analytics
  app.post('/api/projects/:id/analytics/run', (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      const { datasetId, method, params } = req.body as {
        datasetId?: string;
        method?: string;
        params?: Record<string, unknown>;
      };
      const ds = project.datasets.find((d) => d.id === datasetId) ?? project.datasets[0];
      if (!ds) return void res.status(400).json({ error: 'No dataset available for analysis.' });

      switch (method) {
        case 'descriptive':
          return void res.json({ result: computeDescriptiveStats(ds) });
        case 'correlation':
          return void res.json({ result: computeCorrelationMatrix(ds) });
        case 'regression':
          return void res.json({
            result: computeLinearRegression(
              ds,
              String(params?.xCol || ''),
              String(params?.yCol || '')
            ),
          });
        case 'forecast':
          return void res.json({
            result: computeTimeSeriesForecast(
              ds,
              String(params?.dateCol || ''),
              String(params?.valueCol || ''),
              Number(params?.horizon || 6)
            ),
          });
        case 'pareto':
          return void res.json({
            result: computeParetoAbc(
              ds,
              String(params?.categoryCol || ''),
              String(params?.valueCol || '')
            ),
          });
        case 'outliers':
          return void res.json({
            result: detectOutliers(ds, String(params?.colName || '')),
          });
        case 'clustering':
          return void res.json({
            result: computeKMeansClusters(
              ds,
              String(params?.featureX || ''),
              String(params?.featureY || ''),
              Number(params?.k || 3)
            ),
          });
        default:
          return void res.status(400).json({ error: 'Unknown analytical method.' });
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Reports
  app.post('/api/projects/:id/reports/generate', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) return void res.status(404).json({ error: 'Project not found.' });
      if (project.datasets.length === 0) {
        return void res.status(400).json({ error: 'Import at least one dataset to generate a report.' });
      }
      const { reportType } = req.body as { reportType?: string };
      const report = await generateExecutiveReport(project, reportType || 'Executive Summary');
      res.json({ report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Vite / Static
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`DataVance server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DataVance server:', err);
  process.exit(1);
});
