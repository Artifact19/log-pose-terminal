import type {
  ForecastRunDetail,
  GhostRun,
  HealthResponse,
  LedgerStats,
  MarketBarsResponse,
  ModelVersion,
  RetrainStatus,
} from "../types";
import { supabase, isSupabaseConfigured } from "../lib/supabase";

const getApiBase = (): string => {
  let base = (import.meta.env.VITE_API_BASE_URL || "").trim();
  if (base.startsWith("postgresql://") || base.startsWith("postgres://")) {
    console.warn(
      "[Log Pose] VITE_API_BASE_URL was set to a postgresql:// database string. Frontend requires an HTTP/HTTPS backend URL. Falling back to production Render backend."
    );
    base = "https://log-pose-terminal-api.onrender.com/api";
  }
  if (!base) {
    base = "/api";
  }
  while (base.endsWith("/")) {
    base = base.slice(0, -1);
  }
  if (base && !base.endsWith("/api")) {
    base = `${base}/api`;
  }
  return base;
};

export const API_BASE = getApiBase();

export type ServerStatus = "starting" | "online" | "offline";

type ServerStatusListener = (status: ServerStatus) => void;
const statusListeners = new Set<ServerStatusListener>();

let _serverStatus: ServerStatus = "starting";

function setServerStatus(next: ServerStatus) {
  if (_serverStatus !== next) {
    _serverStatus = next;
    statusListeners.forEach((fn) => fn(_serverStatus));
  }
}

export function subscribeServerStatus(listener: ServerStatusListener) {
  statusListeners.add(listener);
  listener(_serverStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getServerStatus(): ServerStatus {
  return _serverStatus;
}

export async function wakeUpServer(): Promise<HealthResponse | null> {
  setServerStatus("starting");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s for Render free cold start

  try {
    const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
    clearTimeout(timeoutId);
    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.includes("application/json")) {
      const data = (await res.json()) as HealthResponse;
      if (data?.status === "ok") {
        setServerStatus("online");
        return data;
      }
    }
  } catch {
    clearTimeout(timeoutId);
  }
  setServerStatus("offline");
  return null;
}

async function getAuthHeader(): Promise<Record<string, string>> {
  if (isSupabaseConfigured && supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        return { Authorization: `Bearer ${session.access_token}` };
      }
    } catch {}
  }
  return {};
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  allowAccepted?: boolean;
}

export class ApiError extends Error {
  status: number;
  body?: any;

  constructor(message: string, status: number, body?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

async function request<T>(endpoint: string, options?: RequestOptions): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const authHeaders = await getAuthHeader();

  const timeoutMs = options?.timeoutMs ?? 25000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
        ...options?.headers,
      },
    });

    clearTimeout(timeoutId);

    const contentType = res.headers.get("content-type") || "";

    // Detect if Vercel SPA router redirected API request to index.html or returned 405
    if (res.status === 405 || contentType.includes("text/html")) {
      if (_serverStatus !== "starting") {
        setServerStatus("offline");
      }
      throw new ApiError("The forecasting server is unreachable.", res.status);
    }

    if (res.status === 202) {
      setServerStatus("online");
      if (options?.allowAccepted) {
        return (await res.json()) as T;
      }
      let msg = "Model is currently training in the background. Please wait for training to complete.";
      let body: any = null;
      try {
        body = await res.json();
        if (typeof body?.detail === "string") {
          msg = body.detail;
        } else if (body?.detail?.message) {
          msg = body.detail.message;
        }
      } catch {}
      throw new ApiError(msg, 202, body);
    }

    if (!res.ok) {
      let errorDetail = `Request failed (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson.detail) {
          errorDetail =
            typeof errJson.detail === "string"
              ? errJson.detail
              : JSON.stringify(errJson.detail);
        }
      } catch {}

      if (
        res.status === 400 ||
        res.status === 401 ||
        res.status === 403 ||
        res.status === 404 ||
        res.status === 409 ||
        res.status === 422
      ) {
        setServerStatus("online");
        throw new ApiError(errorDetail, res.status);
      }

      if ((res.status >= 502 || endpoint === "/health") && _serverStatus !== "starting") {
        setServerStatus("offline");
      }
      throw new ApiError(errorDetail, res.status);
    }

    setServerStatus("online");
    return (await res.json()) as T;
  } catch (err: any) {
    clearTimeout(timeoutId);

    if (err instanceof ApiError) {
      throw err;
    }

    if (_serverStatus !== "starting") {
      setServerStatus("offline");
    }
    throw new Error(
      "The forecasting server is starting up. This can take up to a minute. Please try again."
    );
  }
}

export const api = {
  getHealth: async () => {
    try {
      const data = await request<HealthResponse>("/health", { timeoutMs: 15000 });
      if (data?.status === "ok") {
        setServerStatus("online");
      } else {
        setServerStatus("offline");
      }
      return data;
    } catch (err) {
      setServerStatus("offline");
      throw err;
    }
  },

  getMarketBars: (ticker: string, days: number = 250) =>
    request<MarketBarsResponse>(`/market/${encodeURIComponent(ticker)}/bars?days=${days}`),

  createForecast: async (
    ticker: string,
    horizon: number = 5,
    asOf?: string,
    forceNew: boolean = false
  ) => {
    return request<ForecastRunDetail>("/forecast", {
      method: "POST",
      timeoutMs: 120000,
      body: JSON.stringify({
        ticker,
        horizon,
        as_of: asOf || undefined,
        force_new: forceNew || false,
      }),
    });
  },

  getForecast: (runId: string) => request<ForecastRunDetail>(`/forecast/${runId}`),

  getLedgerRuns: async (
    ticker?: string,
    status?: string,
    limit: number = 50,
    offset: number = 0
  ) => {
    const params = new URLSearchParams();
    if (ticker) params.append("ticker", ticker);
    if (status && status !== "ALL") params.append("status", status);
    params.append("limit", String(limit));
    params.append("offset", String(offset));

    return request<ForecastRunDetail[]>(`/ledger?${params.toString()}`);
  },

  getLedgerRun: (runId: string) => request<ForecastRunDetail>(`/ledger/${runId}`),

  getGhostRuns: async (ticker: string, n: number = 10) => {
    return request<GhostRun[]>(
      `/ledger/ghosts?ticker=${encodeURIComponent(ticker)}&n=${n}`
    );
  },

  getLedgerStats: async (ticker?: string, windowDays: number = 30) => {
    const params = new URLSearchParams();
    if (ticker) params.append("ticker", ticker);
    params.append("window", String(windowDays));

    return request<LedgerStats>(`/ledger/stats?${params.toString()}`);
  },

  triggerReconcile: async (ticker?: string) => {
    return request<{ resolved_points: number; affected_runs: number }>("/reconcile", {
      method: "POST",
      body: JSON.stringify({ ticker }),
    });
  },

  getModels: async (ticker: string) => {
    return request<ModelVersion[]>(`/models?ticker=${encodeURIComponent(ticker)}`);
  },

  getActiveModel: async (ticker: string): Promise<ModelVersion | null> => {
    try {
      return await request<ModelVersion>(
        `/models/active?ticker=${encodeURIComponent(ticker)}`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  },

  triggerRetrain: async (ticker: string, force: boolean = false) => {
    return await request<{
      job_id: string;
      ticker: string;
      stage: string;
      retrained: boolean;
      [key: string]: any;
    }>("/retrain", {
      method: "POST",
      timeoutMs: 120000,
      allowAccepted: true,
      body: JSON.stringify({ ticker, force }),
    });
  },

  getRetrainStatus: (jobId: string) =>
    request<RetrainStatus>(`/retrain/status/${jobId}`),

  adminSyncCheck: () =>
    request<{ in_sync: boolean; message: string }>("/admin/sync-check", {
      method: "POST",
    }),
};
