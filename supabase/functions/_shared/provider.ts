// ADAPTADOR DO FORNECEDOR DE VPS (SIGILO ABSOLUTO — ZERO VAZAMENTO AO CLIENTE)
// ---------------------------------------------------------------------------
// Tudo que fala com a API do provedor por trás fica SÓ neste arquivo.
// O cliente nunca recebe a resposta crua do fornecedor, nem nome, nem erro dele:
// tudo é normalizado para o formato neutro "Branapi Cloud".
//
// Configure em Supabase > Edge Functions > Secrets (opcional se usar Agente na VPS):
//   PROVIDER_API_URL    ex: https://api-servidores.locaweb.com.br/v1
//   PROVIDER_API_TOKEN  token da API do fornecedor
//   PROVIDER_TYPE       "locaweb" | "generic" (auto-detectado pela URL)
//   CLOUD_DEMO_METRICS  "true" só para testar a tela sem fornecedor/agente

export type Sample = { t: number; cpu: number; ram: number; net_in: number; net_out: number };
export type TopProcess = { name: string; cpu_pct: number; mem_mb: number };

export type Metrics = {
  power: "running" | "stopped" | "unknown";
  power_capable?: boolean;
  source?: "agent" | "provider" | "demo";
  online?: boolean;
  stale?: boolean;
  collected_at?: string | null;
  uptime_s: number | null;
  cpu_pct: number | null;
  cpu_cores?: number | null;
  load_1m?: number | null;
  load_5m?: number | null;
  load_15m?: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  swap_used_mb?: number | null;
  swap_total_mb?: number | null;
  disk_used_gb: number | null;
  disk_total_gb: number | null;
  traffic_used_gb: number | null;
  net_in_mbps: number | null;
  net_out_mbps: number | null;
  processes?: number | null;
  top_processes?: TopProcess[];
  series: Sample[];
  demo?: boolean;
};

export class ProviderError extends Error {}

const BASE = (Deno.env.get("PROVIDER_API_URL") ?? "").replace(/\/+$/, "");
const TOKEN = Deno.env.get("PROVIDER_API_TOKEN") ?? "";
const PROVIDER_TYPE = (Deno.env.get("PROVIDER_TYPE") ?? (BASE.includes("locaweb") ? "locaweb" : "generic")).toLowerCase();
const DEMO = Deno.env.get("CLOUD_DEMO_METRICS") === "true";

export const providerHasRealApi = () => !!BASE && !!TOKEN;
export const providerConfigured = () => DEMO || providerHasRealApi();

async function call(path: string, init: RequestInit = {}, extraHeaders: Record<string, string> = {}) {
  if (!BASE || !TOKEN) throw new ProviderError("not_configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
        ...extraHeaders,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) throw new ProviderError(`upstream_${res.status}`);
    const txt = await res.text();
    return txt ? JSON.parse(txt) : {};
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError("upstream_unreachable");
  } finally {
    clearTimeout(timer);
  }
}

const num = (v: unknown): number | null => {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && isFinite(Number(v))) return Number(v);
  return null;
};
const clamp = (v: number | null, a: number, b: number) => (v === null ? null : Math.min(b, Math.max(a, v)));

function mapPower(rawState: unknown): "running" | "stopped" | "unknown" {
  const s = String(rawState ?? "").toLowerCase();
  if (["running", "active", "on", "started", "online", "powered_on", "up"].includes(s)) return "running";
  if (["stopped", "off", "shutoff", "halted", "powered_off", "down", "inactive"].includes(s)) return "stopped";
  return "unknown";
}

function demoMetrics(ref: string): Metrics {
  const seed = [...ref].reduce((a, c) => a + c.charCodeAt(0), 0);
  const now = Date.now();
  const series: Sample[] = Array.from({ length: 48 }, (_, i) => {
    const t = now - (47 - i) * 30 * 60_000;
    const w = Math.sin((i + seed) / 5);
    return {
      t,
      cpu: Math.round(18 + 14 * w + ((i * 7 + seed) % 9)),
      ram: Math.round(46 + 8 * Math.cos((i + seed) / 8)),
      net_in: +(1.2 + 0.8 * Math.abs(w)).toFixed(2),
      net_out: +(0.6 + 0.5 * Math.abs(Math.cos(i / 4))).toFixed(2),
    };
  });
  const last = series[series.length - 1];
  return {
    power: "running",
    power_capable: false,
    source: "demo",
    online: true,
    uptime_s: 86_400 * 12 + (seed % 5000),
    cpu_pct: last.cpu,
    ram_used_mb: Math.round(2048 * last.ram / 100),
    ram_total_mb: 2048,
    disk_used_gb: 9.4,
    disk_total_gb: 25,
    traffic_used_gb: 41.7,
    net_in_mbps: last.net_in,
    net_out_mbps: last.net_out,
    series,
    demo: true,
  };
}

async function locawebCall(ref: string, suffix = "", init: RequestInit = {}) {
  const headers = {
    "X-Auth-Token": TOKEN,
    Accept: "application/json, application/vnd.api+json",
  };
  const key = encodeURIComponent(ref);
  try {
    return await call(`/cloud/servers/${key}${suffix}`, init, headers);
  } catch (e) {
    if (e instanceof ProviderError && e.message === "upstream_404") {
      return await call(`/vps/servers/${key}${suffix}`, init, headers);
    }
    throw e;
  }
}

export async function getProviderPower(ref: string): Promise<"running" | "stopped" | "unknown"> {
  if (!providerHasRealApi() || !ref || ref === "manual") return "unknown";
  try {
    if (PROVIDER_TYPE === "locaweb") {
      const raw = await locawebCall(ref);
      const attrs = raw?.data?.attributes ?? raw?.attributes ?? raw?.server ?? raw;
      return mapPower(attrs?.power_state ?? attrs?.status ?? attrs?.state);
    }
    const raw = await call(`/instances/${encodeURIComponent(ref)}/metrics?range=24h`);
    return mapPower(raw?.status ?? raw?.state ?? raw?.power_state);
  } catch {
    return "unknown";
  }
}

export async function getMetrics(ref: string): Promise<Metrics> {
  if (DEMO && !providerHasRealApi()) return demoMetrics(ref);

  if (PROVIDER_TYPE === "locaweb") {
    const raw = await locawebCall(ref);
    const attrs = raw?.data?.attributes ?? raw?.attributes ?? raw?.server ?? raw;
    return {
      power: mapPower(attrs?.power_state ?? attrs?.status ?? attrs?.state),
      power_capable: true,
      source: "provider",
      uptime_s: num(attrs?.uptime_s ?? attrs?.uptime),
      cpu_pct: clamp(num(attrs?.cpu_pct ?? attrs?.cpu_usage), 0, 100),
      ram_used_mb: num(attrs?.ram_used_mb ?? attrs?.memory_used_mb),
      ram_total_mb: num(attrs?.ram_total_mb ?? attrs?.memory_mb ?? attrs?.memory),
      disk_used_gb: num(attrs?.disk_used_gb),
      disk_total_gb: num(attrs?.disk_total_gb ?? attrs?.storage_gb ?? attrs?.disk),
      traffic_used_gb: num(attrs?.traffic_used_gb ?? attrs?.bandwidth_used_gb),
      net_in_mbps: num(attrs?.net_in_mbps),
      net_out_mbps: num(attrs?.net_out_mbps),
      series: [],
    };
  }

  const raw = await call(`/instances/${encodeURIComponent(ref)}/metrics?range=24h`);
  const series: Sample[] = (Array.isArray(raw.series) ? raw.series : []).slice(-288).map((p: any) => ({
    t: Number(p.t ?? p.timestamp ?? 0) * (Number(p.t ?? p.timestamp) < 1e12 ? 1000 : 1),
    cpu: clamp(num(p.cpu ?? p.cpu_pct), 0, 100) ?? 0,
    ram: clamp(num(p.ram ?? p.mem_pct), 0, 100) ?? 0,
    net_in: Math.max(0, num(p.net_in) ?? 0),
    net_out: Math.max(0, num(p.net_out) ?? 0),
  }));

  return {
    power: mapPower(raw.status ?? raw.state ?? raw.power_state),
    power_capable: true,
    source: "provider",
    uptime_s: num(raw.uptime_s ?? raw.uptime),
    cpu_pct: clamp(num(raw.cpu_pct ?? raw.cpu), 0, 100),
    ram_used_mb: num(raw.ram_used_mb ?? raw.mem_used_mb),
    ram_total_mb: num(raw.ram_total_mb ?? raw.mem_total_mb),
    disk_used_gb: num(raw.disk_used_gb),
    disk_total_gb: num(raw.disk_total_gb),
    traffic_used_gb: num(raw.traffic_used_gb ?? raw.bandwidth_used_gb),
    net_in_mbps: num(raw.net_in_mbps),
    net_out_mbps: num(raw.net_out_mbps),
    series,
  };
}

export async function powerAction(ref: string, action: "start" | "stop" | "reboot"): Promise<void> {
  if (DEMO && !providerHasRealApi()) return;
  if (PROVIDER_TYPE === "locaweb") {
    await locawebCall(ref, "/actions", {
      method: "POST",
      body: JSON.stringify({ action }),
    });
    return;
  }
  await call(`/instances/${encodeURIComponent(ref)}/actions`, {
    method: "POST",
    body: JSON.stringify({ type: action }),
  });
}
