import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  FileSpreadsheet,
  Globe,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  formatBytesHuman,
  sampleLocalHugeFile,
  uploadFileChunkedResumable,
  type ChunkUploadProgress,
  type StreamingPreviewTable,
} from '../lib/bigFileStream';
import type { DataRow, Dataset, Project } from '../types/bi';

interface DataSourcesViewProps {
  project: Project;
  onProjectUpdated: (project: Project) => void;
}

export const DataSourcesView: React.FC<DataSourcesViewProps> = ({
  project,
  onProjectUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamInputRef = useRef<HTMLInputElement>(null);
  const signalRef = useRef<{ paused: boolean; cancelled: boolean }>({
    paused: false,
    cancelled: false,
  });

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [previews, setPreviews] = useState<StreamingPreviewTable[]>([]);
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);
  const [unsupported, setUnsupported] = useState<
    Array<{ fileName: string; reason: string; conversionOptions: string[] }>
  >([]);
  const [errors, setErrors] = useState<Array<{ fileName: string; message: string }>>([]);

  // >200GB Big-Data Streaming Upload & Instant Stratified Sampler state
  const [bigFilesPending, setBigFilesPending] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<ChunkUploadProgress | null>(null);
  const [paused, setPaused] = useState(false);

  // Cloud Object Storage / REST API Connector state
  const [activeSourceTab, setActiveSourceTab] = useState<
    'files' | 'bigdata' | 'api' | 'databases'
  >('files');
  const [apiUrl, setApiUrl] = useState('');
  const [apiName, setApiName] = useState('');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState('');

  const [cloudUrl, setCloudUrl] = useState('');
  const [cloudName, setCloudName] = useState('');
  const [cloudLoading, setCloudLoading] = useState(false);

  // Disk-backed full-file query runner
  const [streamGroupCol, setStreamGroupCol] = useState('');
  const [streamMetricCol, setStreamMetricCol] = useState('');
  const [streamQueryResult, setStreamQueryResult] = useState<{
    scannedRows: number;
    matchedRows: number;
    rows: DataRow[];
    durationMs: number;
  } | null>(null);
  const [streamQueryBusy, setStreamQueryBusy] = useState(false);

  // Active dataset inspection & uploaded-file management
  const [inspectId, setInspectId] = useState<string>(project.datasets[0]?.id ?? '');
  const inspectedDataset =
    project.datasets.find((d) => d.id === inspectId) ?? project.datasets[0];
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<string>('');
  const [diskUploads, setDiskUploads] = useState<
    Array<{
      id: string;
      fileName: string;
      totalBytes: number;
      uploadedBytes: number;
      status: string;
      existsOnDisk: boolean;
      diskBytes: number;
      updatedAt: string;
    }>
  >([]);

  const refreshDiskUploads = async () => {
    try {
      const res = await apiFetch<{
        uploads: Array<{
          id: string;
          fileName: string;
          totalBytes: number;
          uploadedBytes: number;
          status: string;
          existsOnDisk: boolean;
          diskBytes: number;
          updatedAt: string;
        }>;
      }>(`/api/projects/${project.id}/uploads`);
      setDiskUploads(res.uploads);
    } catch {
      // ignore background listing error
    }
  };

  useEffect(() => {
    void refreshDiskUploads();
  }, [project.id]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const allFiles = Array.from(fileList);
    const standardFiles: File[] = [];
    const hugeFiles: File[] = [];

    for (const f of allFiles) {
      if (f.size > 25 * 1024 * 1024) {
        hugeFiles.push(f);
      } else {
        standardFiles.push(f);
      }
    }

    setErrors([]);
    setUnsupported([]);

    if (hugeFiles.length > 0) {
      setBigFilesPending((prev) => [...prev, ...hugeFiles]);
      setActiveSourceTab('bigdata');
    }

    if (standardFiles.length > 0) {
      setUploading(true);
      try {
        const formData = new FormData();
        standardFiles.forEach((f) => formData.append('files', f));
        const res = await apiFetch<{
          previews: StreamingPreviewTable[];
          unsupported: Array<{ fileName: string; reason: string; conversionOptions: string[] }>;
          errors: Array<{ fileName: string; message: string }>;
        }>(`/api/projects/${project.id}/upload-preview`, {
          method: 'POST',
          body: formData,
        });
        setPreviews((prev) => [...prev, ...res.previews]);
        setSelectedPreviewIdx(0);
        setUnsupported(res.unsupported);
        setErrors((prev) => [...prev, ...res.errors]);
      } catch (err) {
        setErrors((prev) => [
          ...prev,
          { fileName: 'Upload', message: err instanceof Error ? err.message : String(err) },
        ]);
      } finally {
        setUploading(false);
      }
    }
  };

  const handleInstantSampleBigFile = async (file: File) => {
    setUploading(true);
    setErrors([]);
    try {
      const preview = await sampleLocalHugeFile(file, 3000);
      setPreviews((prev) => [...prev, preview]);
      setSelectedPreviewIdx(previews.length);
      setBigFilesPending((prev) => prev.filter((f) => f !== file));
    } catch (err) {
      setErrors([{ fileName: file.name, message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setUploading(false);
    }
  };

  const handleChunkedUploadBigFile = async (file: File) => {
    signalRef.current = { paused: false, cancelled: false };
    setPaused(false);
    setErrors([]);
    try {
      const preview = await uploadFileChunkedResumable({
        projectId: project.id,
        file,
        chunkSize: 8 * 1024 * 1024,
        signalRef: signalRef.current,
        onProgress: (p) => setUploadProgress(p),
      });
      setPreviews((prev) => [...prev, preview]);
      setSelectedPreviewIdx(previews.length);
      setBigFilesPending((prev) => prev.filter((f) => f !== file));
      void refreshDiskUploads();
    } catch (err) {
      setErrors([{ fileName: file.name, message: err instanceof Error ? err.message : String(err) }]);
    }
  };

  const handleCommitImport = async () => {
    if (previews.length === 0) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ project: Project }>(
        `/api/projects/${project.id}/import-datasets`,
        {
          method: 'POST',
          body: JSON.stringify({ tables: previews }),
        }
      );
      onProjectUpdated(res.project);
      setPreviews([]);
      setDeleteNotice('');
      const latest = res.project.datasets[res.project.datasets.length - 1];
      if (latest) setInspectId(latest.id);
      void refreshDiskUploads();
    } catch (err) {
      setErrors([{ fileName: 'Import', message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setImporting(false);
    }
  };

  const handleFetchApi = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiLoading(true);
    setApiError('');
    try {
      const res = await apiFetch<{ preview: StreamingPreviewTable }>(
        `/api/projects/${project.id}/connect-api`,
        {
          method: 'POST',
          body: JSON.stringify({ url: apiUrl, name: apiName }),
        }
      );
      setPreviews([res.preview]);
      setSelectedPreviewIdx(0);
      setActiveSourceTab('files');
    } catch (err) {
      setApiError(err instanceof Error ? err.message : String(err));
    } finally {
      setApiLoading(false);
    }
  };

  const handleConnectCloudStream = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudLoading(true);
    setApiError('');
    try {
      const res = await apiFetch<{ preview: StreamingPreviewTable }>(
        `/api/projects/${project.id}/connect-big-stream`,
        {
          method: 'POST',
          body: JSON.stringify({ url: cloudUrl, name: cloudName }),
        }
      );
      setPreviews([res.preview]);
      setSelectedPreviewIdx(0);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : String(err));
    } finally {
      setCloudLoading(false);
    }
  };

  const handleRunDiskStreamQuery = async (ds: Dataset) => {
    setStreamQueryBusy(true);
    try {
      const res = await apiFetch<{
        result: { scannedRows: number; matchedRows: number; rows: DataRow[]; durationMs: number };
      }>(`/api/projects/${project.id}/datasets/${ds.id}/query-stream`, {
        method: 'POST',
        body: JSON.stringify({
          groupByColumn: streamGroupCol || ds.columns.find((c) => c.type === 'string')?.name,
          metricColumn:
            streamMetricCol ||
            ds.columns.find((c) => c.type === 'number' || c.type === 'integer')?.name,
          limit: 50,
        }),
      });
      setStreamQueryResult(res.result);
    } catch (err) {
      setErrors([{ fileName: ds.name, message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setStreamQueryBusy(false);
    }
  };

  const handleDiscardPreviews = async (indices?: number[]) => {
    const targets = indices
      ? indices.map((i) => previews[i]).filter(Boolean)
      : previews;
    const diskPaths = targets.map((t) => t.diskPath).filter((p): p is string => Boolean(p));
    if (diskPaths.length > 0) {
      try {
        await apiFetch(`/api/projects/${project.id}/uploads/discard-preview`, {
          method: 'POST',
          body: JSON.stringify({ diskPaths }),
        });
        void refreshDiskUploads();
      } catch {
        // ignore cleanup failure
      }
    }
    if (indices) {
      const removeSet = new Set(indices);
      setPreviews((prev) => prev.filter((_, idx) => !removeSet.has(idx)));
      setSelectedPreviewIdx(0);
    } else {
      setPreviews([]);
      setSelectedPreviewIdx(0);
    }
  };

  const handleDeleteDiskUpload = async (sessionId: string, fileName: string) => {
    try {
      const res = await apiFetch<{
        ok: boolean;
        project?: Project;
        uploads?: typeof diskUploads;
      }>(`/api/projects/${project.id}/uploads/${sessionId}`, { method: 'DELETE' });
      if (res.project) onProjectUpdated(res.project);
      if (res.uploads) setDiskUploads(res.uploads);
      else void refreshDiskUploads();
      setDeleteNotice(`Deleted uploaded file "${fileName}" from server storage.`);
    } catch (err) {
      setErrors([{ fileName, message: err instanceof Error ? err.message : String(err) }]);
    }
  };

  const handleDeleteDataset = async (ds: Dataset) => {
    setDeletingId(ds.id);
    try {
      const res = await apiFetch<{
        project: Project;
        deletedDiskFile?: boolean;
        uploads?: typeof diskUploads;
      }>(`/api/projects/${project.id}/datasets/${ds.id}`, { method: 'DELETE' });
      onProjectUpdated(res.project);
      if (res.uploads) setDiskUploads(res.uploads);
      setConfirmDeleteId(null);
      if (inspectId === ds.id) {
        setInspectId(res.project.datasets[0]?.id ?? '');
        setStreamQueryResult(null);
      }
      setDeleteNotice(
        `Deleted "${ds.fileName || ds.name}"${res.deletedDiskFile ? ' and removed its stream file from disk' : ''}.`
      );
    } catch (err) {
      setErrors([{ fileName: 'Delete', message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setDeletingId(null);
    }
  };

  const activePreview = previews[selectedPreviewIdx];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            Data Sources &amp; Petabyte-Scale Ingestion
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload multi-file datasets up to 200GB+ via resumable chunk streaming, zero-copy browser sampling, or cloud byte-range feeds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800 shrink-0">
          {[
            { id: 'files', label: 'Standard Upload' },
            { id: 'bigdata', label: '200GB+ Big Data Stream' },
            { id: 'api', label: 'REST API' },
            { id: 'databases', label: 'Cloud & RDBMS' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() =>
                setActiveSourceTab(tab.id as 'files' | 'bigdata' | 'api' | 'databases')
              }
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeSourceTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Standard Upload Dropzone (automatically hands >25MB files to 200GB+ stream queue) */}
      {activeSourceTab === 'files' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`card-elevated flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-9 text-center transition-colors ${
            dragActive
              ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/20'
              : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <UploadCloud className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {uploading
              ? 'Parsing & profiling uploaded files...'
              : 'Drag and drop data files of any size (KB to >200GB)'}
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            Supports Excel (.xlsx, .xls), CSV (.csv), JSONL/NDJSON (.jsonl, .ndjson), Text/TSV (.txt, .tsv), JSON (.json), XML (.xml), PDF tables (.pdf via AI), SQLite (.sqlite, .db), and SQL scripts (.sql). Files over 25 MB route automatically to zero-RAM streaming mode.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50"
            >
              {uploading ? 'Processing...' : 'Select Files'}
            </button>
            <button
              onClick={() => setActiveSourceTab('bigdata')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <HardDrive className="h-3.5 w-3.5 text-blue-600" />
              200GB+ Stream Mode
            </button>
          </div>
        </div>
      )}

      {/* >200GB Streaming & Zero-Copy Sampling Studio */}
      {activeSourceTab === 'bigdata' && (
        <div className="space-y-4">
          <div className="card-elevated rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <HardDrive className="h-4 w-4 text-blue-600" />
                  Out-of-Core Streaming Engine (&gt;200GB up to 5TB Supported)
                </div>
                <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
                  Select massive multi-hundred-gigabyte CSV, TSV, TXT, or JSONL/NDJSON files directly from disk. Choose Instant Zero-Copy Sampling to profile &amp; build dashboards in under 2 seconds with &lt;8 MB RAM, or Resumable Chunked Upload (8 MB slices) for full disk-backed server scanning.
                </p>
              </div>
              <input
                ref={streamInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) setBigFilesPending((prev) => [...prev, ...files]);
                }}
              />
              <button
                onClick={() => streamInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 shrink-0"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                Queue Large File(s)
              </button>
            </div>

            {bigFilesPending.length > 0 && (
              <div className="mt-5 space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Queued Huge Datasets ({bigFilesPending.length})
                </div>
                {bigFilesPending.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {f.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Size: {formatBytesHuman(f.size)} · Ready for 8MB streaming slices
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void handleInstantSampleBigFile(f)}
                        disabled={uploading}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                      >
                        <Zap className="h-3.5 w-3.5" />
                        Instant Zero-Copy Index (&lt;2s)
                      </button>
                      <button
                        onClick={() => void handleChunkedUploadBigFile(f)}
                        disabled={uploadProgress?.status === 'uploading'}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        Full Resumable Upload
                      </button>
                      <button
                        onClick={() =>
                          setBigFilesPending((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Remove queued file"
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {diskUploads.length > 0 && (
              <div className="mt-5 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Uploaded Files Stored on Server Disk ({diskUploads.length})
                </div>
                {diskUploads.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                        {u.fileName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatBytesHuman(u.existsOnDisk ? u.diskBytes : u.uploadedBytes)} · Status: {u.status}
                      </div>
                    </div>
                    <button
                      onClick={() => void handleDeleteDiskUpload(u.id, u.fileName)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Uploaded File
                    </button>
                  </div>
                ))}
              </div>
            )}

            {uploadProgress && (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900 dark:bg-blue-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {uploadProgress.fileName} ·{' '}
                    <span className="capitalize text-blue-600 dark:text-blue-400">
                      {uploadProgress.status}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    {formatBytesHuman(uploadProgress.uploadedBytes)} /{' '}
                    {formatBytesHuman(uploadProgress.totalBytes)} ({uploadProgress.percent}%)
                    {uploadProgress.speedMBps > 0
                      ? ` · ${uploadProgress.speedMBps} MB/s · ETA ${uploadProgress.etaSeconds}s`
                      : ''}
                  </div>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 transition-all"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
                {(uploadProgress.status === 'uploading' || uploadProgress.status === 'paused') && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={() => {
                        const next = !paused;
                        signalRef.current.paused = next;
                        setPaused(next);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      {paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      onClick={() => {
                        signalRef.current.cancelled = true;
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900"
                    >
                      <XCircle className="h-3 w-3" />
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cloud Object Storage Range Stream (S3 / GCS / Azure / HTTPS >200GB) */}
          <form
            onSubmit={handleConnectCloudStream}
            className="card-elevated rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Cloud className="h-4 w-4 text-blue-600" />
              Cloud Object Storage Byte-Range Stream (S3 / GCS / Azure / HTTPS)
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Profile and query massive 200GB+ remote CSV or JSONL datasets via HTTP Range requests without downloading the full object.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <input
                type="url"
                value={cloudUrl}
                onChange={(e) => setCloudUrl(e.target.value)}
                placeholder="https://bucket.s3.amazonaws.com/200gb_events.csv"
                required
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 md:col-span-2"
              />
              <input
                value={cloudName}
                onChange={(e) => setCloudName(e.target.value)}
                placeholder="Dataset name (optional)"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={cloudLoading}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {cloudLoading ? 'Reading Byte Range...' : 'Stream Range Preview'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REST API Tab */}
      {activeSourceTab === 'api' && (
        <form
          onSubmit={handleFetchApi}
          className="card-elevated rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Connect REST API (JSON / CSV)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Fetch public HTTPS JSON arrays or CSV endpoints directly into your analytical model.
          </p>
          {apiError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {apiError}
            </div>
          )}
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Endpoint URL
              </label>
              <input
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://api.example.com/v1/sales.json"
                required
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Dataset Name
              </label>
              <input
                value={apiName}
                onChange={(e) => setApiName(e.target.value)}
                placeholder="external_api_data"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={apiLoading}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {apiLoading ? 'Fetching...' : 'Fetch & Preview'}
            </button>
          </div>
        </form>
      )}

      {/* Enterprise RDBMS & Cloud Connectors Guidance */}
      {activeSourceTab === 'databases' && (
        <div className="card-elevated rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Enterprise Databases &amp; Cloud Warehouses
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            SQLite (.sqlite / .db) and SQL script dumps (.sql) execute natively inside DataVance. External cloud warehouses (SQL Server, PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Redshift, Google Sheets, SharePoint) ingest via REST API, cloud byte-range streams, or multi-hundred-GB CSV/JSONL exports.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { name: 'SQLite / SQL Dump', mode: 'Direct Native Execution' },
              { name: '200GB+ CSV / JSONL', mode: 'Resumable Chunk Stream' },
              { name: 'PostgreSQL / MySQL / MSSQL', mode: 'SQL Dump or CSV Stream' },
              { name: 'BigQuery / Snowflake / S3', mode: 'Byte-Range / API Feed' },
            ].map((c) => (
              <div
                key={c.name}
                className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {c.name}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {c.mode}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unsupported / Error Warnings */}
      {unsupported.map((u) => (
        <div
          key={u.fileName}
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Unsupported Binary Format: {u.fileName}
              </div>
              <p className="text-amber-800 dark:text-amber-300">{u.reason}</p>
              <ul className="list-disc pl-4 text-amber-800 dark:text-amber-300">
                {u.conversionOptions.map((opt, idx) => (
                  <li key={idx}>{opt}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ))}

      {errors.map((er, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
        >
          <strong>{er.fileName}:</strong> {er.message}
        </div>
      ))}

      {deleteNotice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          <span>{deleteNotice}</span>
          <button
            onClick={() => setDeleteNotice('')}
            className="ml-3 rounded p-0.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
            title="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Pre-Import Staging Preview */}
      {previews.length > 0 && activePreview && (
        <div className="card-elevated rounded-xl border border-blue-200 bg-white dark:border-blue-900 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pre-Import Data Preview &amp; Schema Detection
              </h2>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {activePreview.fileName} ·{' '}
                {activePreview.fileSizeBytes ? `${formatBytesHuman(activePreview.fileSizeBytes)} · ` : ''}
                {(activePreview.totalRowsOnDisk ?? activePreview.rowCount).toLocaleString()} total rows ·{' '}
                {activePreview.columns.length} columns ·{' '}
                {activePreview.profile.completenessPercent}% complete
                {activePreview.storageMode && activePreview.storageMode !== 'memory'
                  ? ` · ${activePreview.storageMode === 'local_sampled' ? 'Zero-Copy Stratified Index' : 'Disk-Backed Stream'} (${activePreview.rowCount.toLocaleString()} indexed sample)`
                  : ''}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleDiscardPreviews()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Staged File{previews.length > 1 ? 's' : ''}
              </button>
              <button
                onClick={handleCommitImport}
                disabled={importing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {importing ? 'Importing...' : `Import ${previews.length} Table(s)`}
              </button>
            </div>
          </div>

          {previews.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-2 dark:border-slate-800">
              {previews.map((p, idx) => (
                <div
                  key={`${p.name}-${idx}`}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                    idx === selectedPreviewIdx
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400'
                  }`}
                >
                  <button onClick={() => setSelectedPreviewIdx(idx)}>
                    {p.name} ({(p.totalRowsOnDisk ?? p.rowCount).toLocaleString()})
                  </button>
                  <button
                    onClick={() => void handleDiscardPreviews([idx])}
                    title={`Delete ${p.fileName}`}
                    className="ml-1 rounded p-0.5 text-slate-400 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                  {activePreview.columns.map((c) => (
                    <th key={c.name} className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <div className="text-slate-900 dark:text-slate-100">{c.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">{c.type}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activePreview.rows.slice(0, 10).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {activePreview.columns.map((c) => (
                      <td
                        key={c.name}
                        className="px-4 py-2 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                      >
                        {row[c.name] === null || row[c.name] === undefined
                          ? 'NULL'
                          : String(row[c.name])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Project Datasets & Profiling Report */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Imported Datasets ({project.datasets.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {project.datasets.map((ds) => (
              <div
                key={ds.id}
                className={`flex items-center justify-between px-4 py-3 ${
                  inspectedDataset?.id === ds.id
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : ''
                }`}
              >
                <button
                  onClick={() => {
                    setInspectId(ds.id);
                    setStreamQueryResult(null);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                      {ds.name}
                    </span>
                  </div>
                  <div className="mt-0.5 pl-5 text-[11px] text-slate-500">
                    {(ds.totalRowsOnDisk ?? ds.rowCount).toLocaleString()} rows · {ds.columns.length} cols
                    {ds.fileSizeBytes ? ` · ${formatBytesHuman(ds.fileSizeBytes)}` : ''}
                  </div>
                </button>
                <button
                  onClick={() => void handleDeleteDataset(ds)}
                  disabled={deletingId === ds.id}
                  title="Delete uploaded file & dataset"
                  className="ml-2 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="card-elevated rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
          {inspectedDataset ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Quality Profile &amp; Lineage: {inspectedDataset.name}
                  </h2>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    SQL Table: <span className="font-mono">{inspectedDataset.tableName}</span> ·{' '}
                    {inspectedDataset.fileName ? `Source: ${inspectedDataset.fileName} · ` : ''}
                    {inspectedDataset.fileSizeBytes
                      ? `Size: ${formatBytesHuman(inspectedDataset.fileSizeBytes)} · `
                      : ''}
                    Completeness: {inspectedDataset.profile.completenessPercent}% · Duplicates:{' '}
                    {inspectedDataset.profile.duplicateRows}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Imported {new Date(inspectedDataset.lineage.importedAt).toLocaleDateString()}
                  </div>
                  {confirmDeleteId === inspectedDataset.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => void handleDeleteDataset(inspectedDataset)}
                        disabled={deletingId === inspectedDataset.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {deletingId === inspectedDataset.id ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(inspectedDataset.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Uploaded File
                    </button>
                  )}
                </div>
              </div>

              {/* Full-Disk Streaming Scan Runner (for disk-backed big-data datasets) */}
              {inspectedDataset.diskPath && (
                <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Out-of-Core Disk Stream Aggregation:
                    </span>
                    <select
                      value={streamGroupCol || inspectedDataset.columns.find((c) => c.type === 'string')?.name || ''}
                      onChange={(e) => setStreamGroupCol(e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      {inspectedDataset.columns.map((c) => (
                        <option key={c.name} value={c.name}>
                          Group: {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={
                        streamMetricCol ||
                        inspectedDataset.columns.find((c) => c.type === 'number' || c.type === 'integer')?.name ||
                        ''
                      }
                      onChange={(e) => setStreamMetricCol(e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      {inspectedDataset.columns.map((c) => (
                        <option key={c.name} value={c.name}>
                          Metric: {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => void handleRunDiskStreamQuery(inspectedDataset)}
                      disabled={streamQueryBusy}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {streamQueryBusy ? 'Scanning Disk...' : 'Scan Full File'}
                    </button>
                  </div>

                  {streamQueryResult && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                      <div className="mb-2 text-[11px] font-mono text-slate-500">
                        Scanned {streamQueryResult.scannedRows.toLocaleString()} rows in{' '}
                        {streamQueryResult.durationMs} ms
                      </div>
                      <div className="max-h-40 overflow-auto">
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <tbody>
                            {streamQueryResult.rows.slice(0, 10).map((r, i) => (
                              <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                                {Object.entries(r).map(([k, v]) => (
                                  <td key={k} className="py-1 pr-4">
                                    <span className="text-slate-400">{k}:</span>{' '}
                                    {v === null ? 'NULL' : String(v)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="px-4 py-2.5 font-medium">Column</th>
                      <th className="px-4 py-2.5 font-medium">Type</th>
                      <th className="px-4 py-2.5 font-medium text-right">Distinct</th>
                      <th className="px-4 py-2.5 font-medium text-right">Missing %</th>
                      <th className="px-4 py-2.5 font-medium text-right">Min / Max</th>
                      <th className="px-4 py-2.5 font-medium text-right">Mean</th>
                      <th className="px-4 py-2.5 font-medium">Key Candidate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {inspectedDataset.profile.columns.map((col) => (
                      <tr key={col.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {col.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                          {col.type}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {col.distinctCount.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {col.nullPercent}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {col.min !== null && col.min !== undefined
                            ? `${col.min} / ${col.max}`
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {col.mean !== null && col.mean !== undefined ? col.mean.toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {col.isPrimaryKeyCandidate ? 'Unique PK Candidate' : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="border-t border-slate-200 px-5 py-4 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
                  Import &amp; Transformation Lineage
                </div>
                <div className="mt-2 space-y-1.5">
                  {inspectedDataset.lineage.refreshHistory.slice(0, 5).map((h, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400"
                    >
                      <span>
                        {h.note} · {h.rowsLoaded.toLocaleString()} rows
                      </span>
                      <span className="font-mono text-[11px]">
                        {new Date(h.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">
              Select or upload a dataset to inspect its quality profile.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
