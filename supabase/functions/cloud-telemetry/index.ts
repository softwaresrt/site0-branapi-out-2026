// TELEMETRIA BRANAPI CLOUD (AGENTE LEVE NA VPS — 100% WHITE-LABEL)
// ---------------------------------------------------------------------------
// GET  ?install=1&token=<agent_token> -> devolve script bash oficial Branapi
// POST (Bearer <agent_token>)          -> ingere métricas reais da VPS
import { serviceClient } from "../_shared/common.ts";

const TOKEN_RE = /^[a-f0-9]{32,128}$/i;
const SITE_PATH_RE = /^\/[A-Za-z0-9._\/-]{1,200}$/;
const BLOCKED_PROC_RE = /(locaweb|lw-|cloud-init|qemu|waagent|google_guest|amazon-ssm|branapi-agent)/i;

const num = (v: unknown): number | null => {
  const n = Number(v);
  return typeof v !== "object" && isFinite(n) ? n : null;
};
const clamp = (v: number | null, a: number, b: number) =>
  v === null ? null : Math.min(b, Math.max(a, v));

function monthStartIso(): string {
  // Mês corrente no fuso de Brasília (-03:00)
  const now = new Date(Date.now() - 3 * 3600_000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01T03:00:00.000Z`;
}

function buildInstallScript(endpoint: string, token: string): string {
  return `#!/usr/bin/env bash
set -euo pipefail

if [ "\$(id -u)" -ne 0 ]; then
  echo "Execute como root (ex: curl ... | sudo bash)" >&2
  exit 1
fi

for cmd in curl awk df ps; do
  if ! command -v "\$cmd" >/dev/null 2>&1; then
    echo "Comando obrigatorio ausente: \$cmd" >&2
    exit 1
  fi
done

cat > /etc/branapi-agent.env <<'EOF'
BRANAPI_ENDPOINT=${endpoint}
BRANAPI_TOKEN=${token}
BRANAPI_INTERVAL=10
EOF
chmod 600 /etc/branapi-agent.env

cat > /usr/local/bin/branapi-agent.sh <<'AGENT_EOF'
#!/usr/bin/env bash
set -u
export LC_ALL=C

if [ -f /etc/branapi-agent.env ]; then
  # shellcheck disable=SC1091
  . /etc/branapi-agent.env
fi

site_domains() {
  # Dominios servidos a partir de uma pasta, lidos da configuracao do Caddy/Nginx.
  # So usa arquivos que falam de um unico projeto, para nunca misturar.
  local dir="$1" all="$2" f d n
  for f in /etc/caddy/Caddyfile /etc/caddy/sites/* /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*; do
    [ -f "$f" ] || continue
    grep -qF "$dir/" "$f" 2>/dev/null || continue
    n=0
    while read -r d; do grep -qF "$d/" "$f" && n=$((n + 1)); done <<< "$all"
    [ "$n" -eq 1 ] || continue
    awk '/^[^ \\t#].*\\{[ \\t]*$/ || /^[ \\t]*server_name[ \\t]/ { gsub(/[{;,]/," "); for(i=1;i<=NF;i++) print tolower($i) }' "$f"
  done | sed 's#^https\\{0,1\\}://##' | grep -E '^([a-z0-9-]+\\.)+[a-z]{2,}$' | sort -u | head -n 20 | paste -sd, -
}

sample_counters() {
  # Fotografia dos contadores acumulados do kernel (nao perde picos nem pausas):
  # tempo  chave  pasta  valor  ram_mb
  local now id wd f b pid s r cg cwd
  read -r now _ < /proc/uptime
  {
    awk '/^cpu /{t=0; for(i=2;i<=9;i++) t+=$i; printf "T\\t-\\t%.0f\\t0\\nI\\t-\\t%.0f\\t0\\n", t, $5+$6; exit}' /proc/stat
    awk 'NR>2{iface=$1; sub(":","",iface); if(iface !~ /^(lo|docker|br-|veth|virbr|tun|tap)/){rx+=$2; tx+=$10}} END{printf "RX\\t-\\t%.0f\\t0\\nTX\\t-\\t%.0f\\t0\\n", rx, tx}' /proc/net/dev
    if command -v docker >/dev/null 2>&1; then
      docker ps --no-trunc --format '{{.ID}}|{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | while IFS='|' read -r id wd; do
        [ -n "$wd" ] || continue
        b=/sys/fs/cgroup
        for f in "$b/system.slice/docker-$id.scope" "$b/docker/$id"; do
          [ -f "$f/cpu.stat" ] || continue
          awk -v k="C$id" -v w="$wd" '$1=="usage_usec"{c=$2} FILENAME ~ /memory.current$/{m=$1} $1=="inactive_file"{x=$2} END{printf "%s\\t%s\\t%.0f\\t%.1f\\n", k, w, c, (m-x)/1048576}' "$f/cpu.stat" "$f/memory.current" "$f/memory.stat" 2>/dev/null
          continue 2
        done
        for f in "system.slice/docker-$id.scope" "docker/$id"; do
          [ -f "$b/cpuacct/$f/cpuacct.usage" ] || continue
          awk -v k="C$id" -v w="$wd" 'FILENAME ~ /cpuacct.usage$/{c=$1/1000} FILENAME ~ /usage_in_bytes$/{m=$1} $1=="total_inactive_file"{x=$2} END{printf "%s\\t%s\\t%.0f\\t%.1f\\n", k, w, c, (m-x)/1048576}' "$b/cpuacct/$f/cpuacct.usage" "$b/memory/$f/memory.usage_in_bytes" "$b/memory/$f/memory.stat" 2>/dev/null
          continue 2
        done
      done
    fi
    while read -r pid s r; do
      [ "$r" -gt 0 ] || continue
      cg=""
      { read -r cg < "/proc/$pid/cgroup"; } 2>/dev/null || continue
      case "$cg" in *docker*|*containerd*|*libpod*) continue;; esac
      cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || continue
      case "$cwd" in /|/root|"") continue;; esac
      printf 'P%s\\t%s\\t%s000000\\t%s\\n' "$pid" "$cwd" "$s" "$((r / 1024))"
    done < <(ps -eo pid=,cputimes=,rss= 2>/dev/null)
  } | sed "s/^/$now\\t/"
}

measure() {
  # Media dos ultimos 5 minutos. Total e projetos saem da MESMA janela, entao
  # combinam entre si e nao pulam a cada leitura.
  local st=/var/lib/branapi-agent now
  mkdir -p "$st"
  read -r now _ < /proc/uptime
  awk -F'\\t' -v now="$now" '$1<=now && now-$1<=310' "$st/hist.tsv" 2>/dev/null > "$st/hist.tmp"
  if [ ! -s "$st/hist.tmp" ]; then
    sample_counters > "$st/hist.tmp"
    sleep 5
  fi
  sample_counters > "$st/cur.tsv"
  : > "$st/sites-usage.tsv"
  awk -F'\\t' -v OFS='\\t' -v out="$st/sites-usage.tsv" -v cores="$(nproc 2>/dev/null || echo 1)" '
    NR==FNR { if (FNR==1) t0=$1; if ($1==t0) old[$2]=$4; next }
    {
      el=$1-t0; if (el<=0) el=1;
      d=$4-old[$2]; if (d<0) d=$4;
      if ($2=="T") dt=d; else if ($2=="I") di=d; else if ($2=="RX") rx=d; else if ($2=="TX") tx=d;
      else { c=d/1000000/el*100; if (c>cores*100) c=cores*100; print $3, c, $5 >> out }
    }
    END { p=dt>0?(dt-di)*100/dt:0; if (p<0) p=0; printf "%.2f %.3f %.3f\\n", p, rx*8/1000000/el, tx*8/1000000/el }
  ' "$st/hist.tmp" "$st/cur.tsv"
  cat "$st/hist.tmp" "$st/cur.tsv" > "$st/hist.new" && mv "$st/hist.new" "$st/hist.tsv"
}

collect_sites() {
  # Consumo por pasta de projeto (ex: /opt/movva). Cada pasta de primeiro nivel
  # dentro de BRANAPI_SITES_ROOTS vira um projeto. Containers Docker contam pela
  # pasta do docker compose; processos fora do Docker contam pela pasta onde rodam.
  local roots="\${BRANAPI_SITES_ROOTS:-/opt /var/www /srv}"
  local cores state dirs dcache usage now mtime
  cores=$(nproc 2>/dev/null || echo 1)
  state=/var/lib/branapi-agent
  mkdir -p "$state"
  dirs=$(for r in $roots; do [ -d "$r" ] && find "$r" -mindepth 1 -maxdepth 1 -type d ! -name '.*' ! -name containerd 2>/dev/null; done | sort | head -n 40)
  if [ -z "$dirs" ]; then
    echo "[]"
    return 0
  fi

  # Disco por pasta: recalculado a cada 10 minutos (du e caro)
  dcache="$state/sites-disk.tsv"
  now=$(date +%s)
  mtime=$(stat -c %Y "$dcache" 2>/dev/null || echo 0)
  if [ ! -s "$dcache" ] || [ $((now - mtime)) -ge 600 ]; then
    echo "$dirs" | while read -r d; do
      printf '%s\\t%s\\n' "$d" "$(du -sxb "$d" 2>/dev/null | awk '{print $1}')"
    done > "$dcache.tmp" && mv "$dcache.tmp" "$dcache"
  fi

  usage="$state/sites-usage.tsv" # preenchido por measure()

  { echo "$dirs" | while read -r d; do printf 'N\\t%s\\t%s\\n' "$d" "$(site_domains "$d" "$dirs")"; done; echo "$dirs" | sed 's/^/D\\t/'; sed 's/^/S\\t/' "$dcache"; sed 's/^/U\\t/' "$usage"; } | awk -F'\\t' -v cores="$cores" '
    $1=="D" { n++; d[n]=$2; next }
    $1=="S" { disk[$2]=$3; next }
    $1=="N" { dom[$2]=$3; next }
    $1=="U" { for (i=1;i<=n;i++) if ($2==d[i] || index($2, d[i] "/")==1) { cpu[d[i]]+=$3; ram[d[i]]+=$4; break } }
    END {
      if (cores < 1) cores = 1;
      printf "[";
      for (i=1;i<=n;i++) {
        p=d[i]; gsub(/["\\\\]/, "", p);
        if (i>1) printf ",";
        printf "{\\"path\\":\\"%s\\",\\"cpu_pct\\":%.2f,\\"ram_mb\\":%.1f,\\"disk_gb\\":%.3f,\\"domains\\":\\"%s\\"}", p, cpu[d[i]]/cores, ram[d[i]], (disk[d[i]]+0)/1073741824, dom[d[i]];
      }
      printf "]";
    }'
}

collect_and_send() {
  local cpu_pct net_in net_out rx2 tx2
  read -r cpu_pct net_in net_out < <(measure)
  read -r rx2 tx2 < <(awk 'NR>2{iface=$1; sub(":","",iface); if(iface !~ /^(lo|docker|br-|veth|virbr|tun|tap)/){rx+=$2; tx+=$10}} END{printf "%.0f %.0f\\n", rx+0, tx+0}' /proc/net/dev)

  read -r ram_used ram_total swap_used swap_total < <(awk '
    /^MemTotal:/ {mt=$2}
    /^MemAvailable:/ {ma=$2; has_ma=1}
    /^MemFree:/ {mf=$2}
    /^Buffers:/ {mb=$2}
    /^Cached:/ {mc=$2}
    /^SwapTotal:/ {st=$2}
    /^SwapFree:/ {sf=$2}
    END {
      avail = has_ma ? ma : (mf + mb + mc);
      ru = int((mt - avail) / 1024); if (ru < 0) ru = 0;
      rt = int(mt / 1024);
      su = int((st - sf) / 1024); if (su < 0) su = 0;
      stt = int(st / 1024);
      printf "%d %d %d %d\\n", ru, rt, su, stt;
    }' /proc/meminfo)

  read -r disk_used disk_total < <(df -P -B1 / | awk 'NR==2{printf "%.2f %.2f\\n", $3/1073741824, $2/1073741824}')
  read -r uptime_s < <(awk '{printf "%d\\n", $1}' /proc/uptime)
  read -r l1 l5 l15 < <(awk '{print $1, $2, $3}' /proc/loadavg)
  local cores procs top_json
  cores=$(nproc 2>/dev/null || echo 1)
  procs=$(ps -e --no-headers 2>/dev/null | wc -l | tr -d ' ')
  top_json=$(ps -eo comm,%cpu,rss --sort=-%cpu --no-headers 2>/dev/null | awk '
    BEGIN { printf "["; c=0 }
    {
      name=$1; cpu=$2+0; mem=($3+0)/1024;
      if (name ~ /^(ps|awk|sleep|bash|sh|branapi-agent)/) next;
      gsub(/[^a-zA-Z0-9_.:-]/, "", name);
      if (name == "") next;
      if (c > 0) printf ",";
      printf "{\\"name\\":\\"%s\\",\\"cpu_pct\\":%.1f,\\"mem_mb\\":%.1f}", name, cpu, mem;
      c++;
      if (c >= 5) exit;
    }
    END { printf "]" }')

  local sites_json
  sites_json=$(collect_sites 2>/dev/null)
  case "$sites_json" in "["*"]") ;; *) sites_json="[]";; esac

  local payload
  payload=$(cat <<JSON
{"uptime_s":\${uptime_s:-0},"cpu_pct":\${cpu_pct:-0},"cpu_cores":\${cores:-1},"load_1m":\${l1:-0},"load_5m":\${l5:-0},"load_15m":\${l15:-0},"ram_used_mb":\${ram_used:-0},"ram_total_mb":\${ram_total:-0},"swap_used_mb":\${swap_used:-0},"swap_total_mb":\${swap_total:-0},"disk_used_gb":\${disk_used:-0},"disk_total_gb":\${disk_total:-0},"net_in_mbps":\${net_in:-0},"net_out_mbps":\${net_out:-0},"traffic_rx_bytes":\${rx2:-0},"traffic_tx_bytes":\${tx2:-0},"processes":\${procs:-0},"top_processes":\${top_json:-[]},"sites":\${sites_json:-[]}}
JSON
)

  if ! curl -fsS --max-time 10 -X POST "\$BRANAPI_ENDPOINT" \\
    -H "Authorization: Bearer \$BRANAPI_TOKEN" \\
    -H "Content-Type: application/json" \\
    -d "\$payload" >/dev/null 2>&1; then
    return 1
  fi
}

if [ "\${1:-}" = "--once" ]; then
  collect_and_send
  exit \$?
fi

while true; do
  collect_and_send || true
  sleep "\${BRANAPI_INTERVAL:-30}"
done
AGENT_EOF

chmod 755 /usr/local/bin/branapi-agent.sh

if command -v systemctl >/dev/null 2>&1; then
  cat > /etc/systemd/system/branapi-agent.service <<'UNIT_EOF'
[Unit]
Description=Branapi Cloud Telemetry Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/branapi-agent.sh
Restart=always
RestartSec=5
Nice=10

[Install]
WantedBy=multi-user.target
UNIT_EOF
  systemctl daemon-reload
  systemctl enable branapi-agent.service
  systemctl restart branapi-agent.service
fi

/usr/local/bin/branapi-agent.sh --once
echo "[Branapi Cloud] Telemetria ativada com sucesso!"
`;
}

Deno.serve(async (req) => {
  const db = serviceClient();

  if (req.method === "GET") {
    const url = new URL(req.url);
    if (url.searchParams.get("install") !== "1") {
      return new Response("Branapi Cloud Telemetry", { status: 200 });
    }
    const token = (url.searchParams.get("token") ?? "").trim();
    if (!TOKEN_RE.test(token)) {
      return new Response("# Token invalido.\nexit 1\n", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const { data: backend } = await db
      .from("cloud_server_backend")
      .select("server_id")
      .eq("agent_token", token)
      .maybeSingle();
    if (!backend) {
      return new Response("# Token nao encontrado ou revogado.\nexit 1\n", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
    const endpoint = `${supabaseUrl}/functions/v1/cloud-telemetry`;
    return new Response(buildInstallScript(endpoint, token), {
      status: 200,
      headers: {
        "Content-Type": "text/x-shellscript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = (authHeader.replace(/^Bearer\s+/i, "") || req.headers.get("x-agent-token") || "").trim();
  if (!TOKEN_RE.test(token)) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { data: backend } = await db
    .from("cloud_server_backend")
    .select("server_id")
    .eq("agent_token", token)
    .maybeSingle();
  if (!backend) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rxBytes = Math.max(0, Math.round(num(body.traffic_rx_bytes) ?? 0));
  const txBytes = Math.max(0, Math.round(num(body.traffic_tx_bytes) ?? 0));
  const curTotal = rxBytes + txBytes;

  // Calcula tráfego mensal acumulado mesmo se a VPS reiniciar no meio do mês
  const monthStart = monthStartIso();
  const { data: prev } = await db
    .from("cloud_server_metrics")
    .select("id,collected_at,traffic_rx_bytes,traffic_tx_bytes,traffic_month_bytes")
    .eq("server_id", backend.server_id)
    .gte("collected_at", monthStart)
    .order("collected_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let monthBytes = 0;
  if (prev) {
    const prevTotal = Number(prev.traffic_rx_bytes ?? 0) + Number(prev.traffic_tx_bytes ?? 0);
    const prevMonth = Number(prev.traffic_month_bytes ?? 0);
    const delta = curTotal >= prevTotal ? curTotal - prevTotal : curTotal;
    monthBytes = prevMonth + Math.max(0, delta);
  }
  const monthGb = Number((monthBytes / 1_000_000_000).toFixed(2));

  const topProcesses = Array.isArray(body.top_processes)
    ? body.top_processes
        .slice(0, 6)
        .map((p: any) => ({
          name: String(p?.name ?? "").replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 48),
          cpu_pct: clamp(num(p?.cpu_pct), 0, 1000) ?? 0,
          mem_mb: Math.max(0, Math.round((num(p?.mem_mb) ?? 0) * 10) / 10),
        }))
        .filter((p: any) => p.name && !BLOCKED_PROC_RE.test(p.name))
        .slice(0, 5)
    : [];

  const sites = Array.isArray(body.sites)
    ? body.sites
        .slice(0, 40)
        .map((s: any) => ({
          path: String(s?.path ?? ""),
          cpu_pct: clamp(num(s?.cpu_pct), 0, 100) ?? 0,
          ram_mb: Math.max(0, Math.round((num(s?.ram_mb) ?? 0) * 10) / 10),
          disk_gb: Math.max(0, Number((num(s?.disk_gb) ?? 0).toFixed(3))),
          domains: String(s?.domains ?? "").toLowerCase().split(",").filter((d) => /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d)).slice(0, 20),
        }))
        .filter((s: any) => SITE_PATH_RE.test(s.path) && !s.path.includes(".."))
    : [];

  const row: Record<string, unknown> = {
    server_id: backend.server_id,
    power: "running",
    uptime_s: Math.max(0, Math.round(num(body.uptime_s) ?? 0)),
    cpu_pct: clamp(num(body.cpu_pct), 0, 100),
    cpu_cores: Math.max(1, Math.round(num(body.cpu_cores) ?? 1)),
    load_1m: Math.max(0, Number((num(body.load_1m) ?? 0).toFixed(2))),
    load_5m: Math.max(0, Number((num(body.load_5m) ?? 0).toFixed(2))),
    load_15m: Math.max(0, Number((num(body.load_15m) ?? 0).toFixed(2))),
    ram_used_mb: Math.max(0, Math.round(num(body.ram_used_mb) ?? 0)),
    ram_total_mb: Math.max(0, Math.round(num(body.ram_total_mb) ?? 0)),
    swap_used_mb: Math.max(0, Math.round(num(body.swap_used_mb) ?? 0)),
    swap_total_mb: Math.max(0, Math.round(num(body.swap_total_mb) ?? 0)),
    disk_used_gb: Math.max(0, Number((num(body.disk_used_gb) ?? 0).toFixed(2))),
    disk_total_gb: Math.max(0, Number((num(body.disk_total_gb) ?? 0).toFixed(2))),
    net_in_mbps: Math.max(0, Number((num(body.net_in_mbps) ?? 0).toFixed(3))),
    net_out_mbps: Math.max(0, Number((num(body.net_out_mbps) ?? 0).toFixed(3))),
    traffic_rx_bytes: rxBytes,
    traffic_tx_bytes: txBytes,
    traffic_month_bytes: monthBytes,
    traffic_month_gb: monthGb,
    processes: Math.max(0, Math.round(num(body.processes) ?? 0)),
    top_processes: topProcesses,
    sites,
  };

  // Uma linha por minuto: leituras dentro do mesmo minuto atualizam a linha existente,
  // assim o envio é frequente sem encher o banco.
  const now = new Date();
  row.collected_at = now.toISOString();
  const sameMinute = prev && Math.floor(new Date(prev.collected_at).getTime() / 60_000) === Math.floor(now.getTime() / 60_000);
  const save = () => sameMinute
    ? db.from("cloud_server_metrics").update(row).eq("id", prev!.id)
    : db.from("cloud_server_metrics").insert(row);
  let { error: insertErr } = await save();
  if (insertErr && /sites/i.test(insertErr.message ?? "")) {
    // Banco ainda sem a coluna "sites" (SQL cloud_sites.sql não aplicado): grava sem ela
    delete row.sites;
    ({ error: insertErr } = await save());
  }
  if (insertErr) {
    console.error("telemetry insert error", insertErr.message);
    return new Response(JSON.stringify({ ok: false, error: "Storage error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  await db
    .from("cloud_server_backend")
    .update({ agent_last_seen: new Date().toISOString() })
    .eq("server_id", backend.server_id);

  // Limpa amostras com mais de 7 dias periodicamente para manter o banco leve
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
    await db
      .from("cloud_server_metrics")
      .delete()
      .eq("server_id", backend.server_id)
      .lt("collected_at", cutoff);
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
