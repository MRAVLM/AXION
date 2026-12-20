import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, normalizeBridgeError, pickDirectory } from "./bridge";
import { basename } from "./text";
import type { GitStatusInfo, Project, Toast, WorkspaceInfo } from "./types";

export const PROJECTS_KEY = "axion.projects.v1";

export function loadProjects(storage?: Pick<Storage, "getItem">): Project[] {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Project => typeof item === "object" && item !== null && typeof (item as Project).path === "string")
      .map((item) => ({
        id: typeof item.id === "string" ? item.id : makeId(),
        path: item.path,
        name: typeof item.name === "string" && item.name ? item.name : basename(item.path),
        createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
        lastOpenedAt: typeof item.lastOpenedAt === "string" ? item.lastOpenedAt : new Date().toISOString(),
      }))
      .slice(0, 30);
  } catch {
    return [];
  }
}

function saveProjects(projects: Project[]): void {
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
  } catch {
    // Storage failure does not break opening a workspace.
  }
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface WorkspaceOptions {
  onOpened?: (path: string) => void;
  pushToast: (toast: Omit<Toast, "id">) => void;
}

export interface WorkspaceController {
  projects: Project[];
  current: WorkspaceInfo | null;
  git: GitStatusInfo | null;
  loading: boolean;
  openingPath: string | null;
  error: string | null;
  openWorkspace: (path: string, options?: { remember?: boolean; silent?: boolean }) => Promise<boolean>;
  browseWorkspace: () => Promise<boolean>;
  refreshCurrent: (quiet?: boolean) => Promise<void>;
  refreshGit: () => Promise<void>;
  removeProject: (id: string) => void;
  selectProject: (id: string) => Promise<boolean>;
}

export function useWorkspace({ onOpened, pushToast }: WorkspaceOptions): WorkspaceController {
  const [projects, setProjects] = useState<Project[]>(() => loadProjects());
  const [current, setCurrent] = useState<WorkspaceInfo | null>(null);
  const [git, setGit] = useState<GitStatusInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const currentRef = useRef<WorkspaceInfo | null>(null);
  const projectsRef = useRef(projects);
  const requestSeq = useRef(0);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const rememberProject = useCallback((path: string, name: string) => {
    const now = new Date().toISOString();
    const existing = projectsRef.current.find((project) => project.path.toLowerCase() === path.toLowerCase());
    const project: Project = {
      id: existing?.id ?? makeId(),
      path,
      name: name || basename(path),
      createdAt: existing?.createdAt ?? now,
      lastOpenedAt: now,
    };
    const next = [project, ...projectsRef.current.filter((item) => item.id !== project.id)].slice(0, 30);
    projectsRef.current = next;
    setProjects(next);
    saveProjects(next);
  }, []);

  const openWorkspace = useCallback(
    async (rawPath: string, options?: { remember?: boolean; silent?: boolean }): Promise<boolean> => {
      const path = rawPath.trim();
      if (!path) return false;
      const seq = ++requestSeq.current;
      setLoading(true);
      setOpeningPath(path);
      setError(null);
      try {
        const [info, status] = await Promise.all([
          call<WorkspaceInfo>("workspace.inspect", { path }),
          call<GitStatusInfo>("git.status", { path }),
        ]);
        if (seq !== requestSeq.current) return false;
        setCurrent(info);
        currentRef.current = info;
        setGit(status);
        if (options?.remember !== false) {
          rememberProject(info.path, info.name);
          onOpened?.(info.path);
        }
        return true;
      } catch (caught) {
        const bridgeError = normalizeBridgeError(caught);
        if (seq === requestSeq.current) setError(bridgeError.message);
        if (!options?.silent) {
          pushToast({ tone: "error", title: "Could not open workspace", message: bridgeError.message });
        }
        return false;
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setOpeningPath(null);
        }
      }
    },
    [onOpened, pushToast, rememberProject],
  );

  const browseWorkspace = useCallback(async (): Promise<boolean> => {
    try {
      const path = await pickDirectory();
      if (!path) {
        if (!("__TAURI_INTERNALS__" in window)) {
          pushToast({ tone: "info", title: "Folder picker", message: "Open a workspace with the desktop app. The browser preview cannot read local folders." });
        }
        return false;
      }
      return await openWorkspace(path, { remember: true });
    } catch (caught) {
      pushToast({ tone: "error", title: "Folder picker failed", message: normalizeBridgeError(caught).message });
      return false;
    }
  }, [openWorkspace, pushToast]);

  const refreshCurrent = useCallback(
    async (quiet = false): Promise<void> => {
      const existing = currentRef.current;
      if (!existing) return;
      try {
        const [info, status] = await Promise.all([
          call<WorkspaceInfo>("workspace.inspect", { path: existing.path }),
          call<GitStatusInfo>("git.status", { path: existing.path }),
        ]);
        setCurrent(info);
        currentRef.current = info;
        setGit(status);
        setError(null);
      } catch (caught) {
        const bridgeError = normalizeBridgeError(caught);
        setError(bridgeError.message);
        if (!quiet) pushToast({ tone: "error", title: "Workspace refresh failed", message: bridgeError.message });
      }
    },
    [pushToast],
  );

  const refreshGit = useCallback(async (): Promise<void> => {
    const existing = currentRef.current;
    if (!existing) return;
    try {
      setGit(await call<GitStatusInfo>("git.status", { path: existing.path }));
    } catch {
      // The next explicit refresh shows the error; silent background refresh stays quiet.
    }
  }, []);

  const removeProject = useCallback(
    (id: string) => {
      const target = projectsRef.current.find((project) => project.id === id);
      if (!target) return;
      const next = projectsRef.current.filter((project) => project.id !== id);
      projectsRef.current = next;
      setProjects(next);
      saveProjects(next);
      pushToast({ tone: "info", title: "Removed from recent projects", message: "The folder on disk was not changed." });
    },
    [pushToast],
  );

  const selectProject = useCallback(
    async (id: string): Promise<boolean> => {
      const target = projectsRef.current.find((project) => project.id === id);
      if (!target) return false;
      return openWorkspace(target.path, { remember: true });
    },
    [openWorkspace],
  );

  return useMemo(
    () => ({
      projects,
      current,
      git,
      loading,
      openingPath,
      error,
      openWorkspace,
      browseWorkspace,
      refreshCurrent,
      refreshGit,
      removeProject,
      selectProject,
    }),
    [projects, current, git, loading, openingPath, error, openWorkspace, browseWorkspace, refreshCurrent, refreshGit, removeProject, selectProject],
  );
}
