import { create } from 'zustand';
import { apiClient } from '../api/client';
import { sha256Hex } from '../api/hash';
import type { Diagnostic, Job } from '../api/types';
import { ConflictError } from '../api/types';

const MAX_LOG_LINES = 400;

export type OpenFile = {
  path: string;
  content: string;
  baselineHash: string | null;
  dirty: boolean;
  loading: boolean;
  error: string | null;
};

export type JumpTarget = { path: string; line?: number; column?: number };
export type LogLine = { stream: 'stdout' | 'stderr'; line: string };

type WorkspaceState = {
  openFiles: OpenFile[];
  activeFilePath: string | null;
  diagnostics: Diagnostic[];
  jobs: Job[];
  logLines: LogLine[];
  jumpTarget: JumpTarget | null;
  conflict: { path: string; currentHash: string | null } | null;
  openFile: (path: string) => Promise<void>;
  closeFile: (path: string) => void;
  setActiveFile: (path: string) => void;
  updateFileContent: (path: string, content: string) => void;
  saveFile: (path: string) => Promise<void>;
  reloadFile: (path: string) => Promise<void>;
  dismissConflict: () => void;
  setDiagnostics: (diagnostics: Diagnostic[]) => void;
  mergeDiagnostics: (slideId: string, diagnostics: Diagnostic[]) => void;
  setJobs: (jobs: Job[]) => void;
  upsertJob: (job: Job) => void;
  appendLog: (line: LogLine) => void;
  clearLog: () => void;
  jumpTo: (target: JumpTarget) => void;
  clearJump: () => void;
  reset: () => void;
};

export const useWorkspaceStore = create<WorkspaceState>()((set, get) => ({
  openFiles: [],
  activeFilePath: null,
  diagnostics: [],
  jobs: [],
  logLines: [],
  jumpTarget: null,
  conflict: null,

  openFile: async (path) => {
    const existing = get().openFiles.find((file) => file.path === path);
    if (existing) {
      set({ activeFilePath: path });
      return;
    }
    const placeholder: OpenFile = { path, content: '', baselineHash: null, dirty: false, loading: true, error: null };
    set((state) => ({ openFiles: [...state.openFiles, placeholder], activeFilePath: path }));
    try {
      const { content } = await apiClient.readFile(path);
      const baselineHash = await sha256Hex(content);
      set((state) => ({
        openFiles: state.openFiles.map((file) =>
          file.path === path ? { ...file, content, baselineHash, loading: false } : file,
        ),
      }));
    } catch (error) {
      set((state) => ({
        openFiles: state.openFiles.map((file) =>
          file.path === path
            ? { ...file, loading: false, error: error instanceof Error ? error.message : 'File could not be read.' }
            : file,
        ),
      }));
    }
  },

  closeFile: (path) => {
    set((state) => {
      const openFiles = state.openFiles.filter((file) => file.path !== path);
      const activeFilePath = state.activeFilePath === path
        ? (openFiles[openFiles.length - 1]?.path ?? null)
        : state.activeFilePath;
      return { openFiles, activeFilePath };
    });
  },

  setActiveFile: (activeFilePath) => set({ activeFilePath }),

  updateFileContent: (path, content) => {
    set((state) => ({
      openFiles: state.openFiles.map((file) => (file.path === path ? { ...file, content, dirty: true } : file)),
    }));
  },

  saveFile: async (path) => {
    const file = get().openFiles.find((entry) => entry.path === path);
    if (!file) return;
    try {
      await apiClient.writeFile(path, file.content, file.baselineHash ?? undefined);
      const baselineHash = await sha256Hex(file.content);
      set((state) => ({
        openFiles: state.openFiles.map((entry) =>
          entry.path === path ? { ...entry, baselineHash, dirty: false, error: null } : entry,
        ),
      }));
    } catch (error) {
      if (error instanceof ConflictError) {
        set({ conflict: { path, currentHash: error.currentHash } });
        return;
      }
      set((state) => ({
        openFiles: state.openFiles.map((entry) =>
          entry.path === path
            ? { ...entry, error: error instanceof Error ? error.message : 'File could not be saved.' }
            : entry,
        ),
      }));
    }
  },

  reloadFile: async (path) => {
    set((state) => ({
      openFiles: state.openFiles.map((file) => (file.path === path ? { ...file, loading: true } : file)),
      conflict: state.conflict?.path === path ? null : state.conflict,
    }));
    try {
      const { content } = await apiClient.readFile(path);
      const baselineHash = await sha256Hex(content);
      set((state) => ({
        openFiles: state.openFiles.map((file) =>
          file.path === path ? { ...file, content, baselineHash, dirty: false, loading: false, error: null } : file,
        ),
      }));
    } catch (error) {
      set((state) => ({
        openFiles: state.openFiles.map((file) =>
          file.path === path
            ? { ...file, loading: false, error: error instanceof Error ? error.message : 'File could not be read.' }
            : file,
        ),
      }));
    }
  },

  dismissConflict: () => set({ conflict: null }),

  setDiagnostics: (diagnostics) => set({ diagnostics }),

  mergeDiagnostics: (slideId, diagnostics) => {
    set((state) => ({
      diagnostics: [...state.diagnostics.filter((diagnostic) => diagnostic.slideId !== slideId), ...diagnostics],
    }));
  },

  setJobs: (jobs) => set({ jobs }),

  upsertJob: (job) => {
    set((state) => {
      const index = state.jobs.findIndex((entry) => entry.id === job.id);
      if (index === -1) return { jobs: [job, ...state.jobs] };
      const jobs = [...state.jobs];
      jobs[index] = job;
      return { jobs };
    });
  },

  appendLog: (line) => {
    set((state) => ({ logLines: [...state.logLines, line].slice(-MAX_LOG_LINES) }));
  },

  clearLog: () => set({ logLines: [] }),

  jumpTo: (jumpTarget) => set({ jumpTarget }),
  clearJump: () => set({ jumpTarget: null }),

  reset: () => set({
    openFiles: [], activeFilePath: null, diagnostics: [], jobs: [], logLines: [], jumpTarget: null, conflict: null,
  }),
}));
