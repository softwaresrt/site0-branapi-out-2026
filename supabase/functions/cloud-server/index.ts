// CLIENTE: métricas reais (Agente VPS / Provedor oculto), energia e upgrade.
// POST { action: "metrics" | "power" | "request_upgrade", server_id, ... }
import { corsHeaders, fail, getCaller, json, serviceClient, userClient, UUID_RE } from "../_shared/common.ts";
import { getMetrics, getProviderPower, Metrics, powerAction, providerConfigured, providerHasRealApi, ProviderError, Sample } from "../_shared/provider.ts";

const POWER_COOLDOWN_MS = 30_000;
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const numOrNull = (v: unknown) => {
  const n = Number(v);
  return v !== null && v !== undefined && String(v).trim() !== "" && isFinite(n) ? n : null;
};

// Processador em % do plano. O que o servidor usa é uma quantidade fixa de núcleos:
// quando o plano ganha vCPU, a mesma carga ocupa uma parte menor dele.
export function cpuFactor(cores: unknown, planVcpu: unknown, mult: number): number {
  const c = Number(cores), v = Number(planVcpu);
  return c > 0 && v > 0 ? mult * Math.min(1, (c * mult) / v) : mult;
}

function downsample(rows: any[], planRamMb: number, planVcpu: number, mult: number, maxPoints = 72): Sample[] {
  if (!rows.length) return [];
  const step = Math.max(1, Math.floor(rows.length / maxPoints));
  const picked: any[] = [];
  for (let i = 0; i < rows.length; i += step) picked.push(rows[i]);
  const last = rows[rows.length - 1];
  if (picked[picked.length - 1] !== last) picked.push(last);
  return picked.map((r) => {
    const rawRamTotal = Number(r.ram_total_mb ?? 0);
    const rawRamUsed = Number(r.ram_used_mb ?? 0);
    const targetTotal = planRamMb > 0 ? planRamMb : (rawRamTotal > 0 ? rawRamTotal * mult : 0);
    const scaledUsed = targetTotal > 0 ? Math.min(targetTotal, rawRamUsed * mult) : rawRamUsed * mult;
    const ramPct = targetTotal > 0 ? Math.min(100, Math.max(0, Math.round((scaledUsed / targetTotal) * 100))) : 0;
    return {
      t: new Date(r.collected_at).getTime(),
      cpu: Math.min(100, Math.max(0, Math.round(Number(r.cpu_pct ?? 0) * cpuFactor(r.cpu_cores, planVcpu, mult)))),
      ram: ramPct,
      net_in: Math.max(0, Number((Number(r.net_in_mbps ?? 0) * mult).toFixed(3))),
      net_out: Math.max(0, Number((Number(r.net_out_mbps ?? 0) * mult).toFixed(3))),
    };
  });
}

function applyMultiplier(m: Metrics, server: any, mult: number): Metrics {
  const f = isFinite(mult) && mult > 0 ? mult : 2;
  const cf = cpuFactor(m.cpu_cores, server.vcpu, f);
  const planRamMb = server.ram_gb ? Math.round(Number(server.ram_gb) * 1024) : null;
  const planDiskGb = server.disk_gb ? Number(server.disk_gb) : null;

  const ramTotal = planRamMb || (m.ram_total_mb != null ? Math.round(m.ram_total_mb * f) : null);
  const ramUsed = m.ram_used_mb == null
    ? null
    : ramTotal != null
    ? Math.min(ramTotal, Math.round(m.ram_used_mb * f))
    : Math.round(m.ram_used_mb * f);

  const swapTotal = m.swap_total_mb != null ? Math.round(m.swap_total_mb * f) : null;
  const swapUsed = m.swap_used_mb == null
    ? null
    : swapTotal != null
    ? Math.min(swapTotal, Math.round(m.swap_used_mb * f))
    : Math.round(m.swap_used_mb * f);

  const diskTotal = planDiskGb || (m.disk_total_gb != null ? Number((m.disk_total_gb * f).toFixed(2)) : null);
  const diskUsed = m.disk_used_gb == null
    ? null
    : diskTotal != null
    ? Math.min(diskTotal, Number((m.disk_used_gb * f).toFixed(2)))
    : Number((m.disk_used_gb * f).toFixed(2));

  return {
    ...m,
    cpu_pct: m.cpu_pct == null ? null : Math.min(100, Number((m.cpu_pct * cf).toFixed(1))),
    cpu_cores: server.vcpu ? Number(server.vcpu) : m.cpu_cores,
    load_1m: m.load_1m == null ? null : Number((m.load_1m * f).toFixed(2)),
    load_5m: m.load_5m == null ? null : Number((m.load_5m * f).toFixed(2)),
    load_15m: m.load_15m == null ? null : Number((m.load_15m * f).toFixed(2)),
    ram_used_mb: ramUsed,
    ram_total_mb: ramTotal,
    swap_used_mb: swapUsed,
    swap_total_mb: swapTotal,
    disk_used_gb: diskUsed,
    disk_total_gb: diskTotal,
    traffic_used_gb: m.traffic_used_gb == null ? null : Number((m.traffic_used_gb * f).toFixed(2)),
    net_in_mbps: m.net_in_mbps == null ? null : Number((m.net_in_mbps * f).toFixed(3)),
    net_out_mbps: m.net_out_mbps == null ? null : Number((m.net_out_mbps * f).toFixed(3)),
    top_processes: Array.isArray(m.top_processes)
      ? m.top_processes.map((p) => ({
          name: p.name,
          cpu_pct: Math.min(100, Number((Number(p.cpu_pct ?? 0) * cf).toFixed(1))),
          mem_mb: Number((Number(p.mem_mb ?? 0) * f).toFixed(1)),
        }))
      : [],
  };
}

// Consumo por projeto/domínio: cada domínio cadastrado pelo admin aponta para uma
// pasta do servidor; o agente mede CPU, RAM e disco de cada pasta. Só o consumo é
// multiplicado — os recursos do plano (vCPU, RAM, disco) continuam os reais do plano.
function siteUsage(server: any, latest: any, mult: number) {
  const defs = Array.isArray(server?.sites) ? server.sites : [];
  if (!defs.length) return [];
  const raw = Array.isArray(latest?.sites) ? latest.sites : [];
  const f = isFinite(mult) && mult > 0 ? mult : 2;
  const cf = cpuFactor(latest?.cpu_cores, server.vcpu, f);
  const planRamMb = server.ram_gb ? Math.round(Number(server.ram_gb) * 1024) : 0;
  const planDiskGb = server.disk_gb ? Number(server.disk_gb) : 0;
  const bare = (x: unknown) => String(x ?? "").toLowerCase().replace(/^www\./, "");
  return defs.map((d: any) => {
    // Pasta informada no admin; sem ela, a pasta que o agente descobriu pelo domínio
    const u = (d?.path ? raw.find((r: any) => r?.path === d.path) : null) ??
      raw.find((r: any) => Array.isArray(r?.domains) && r.domains.some((x: string) => bare(x) === bare(d?.domain))) ?? null;
    const ram = u ? Math.round(Number(u.ram_mb ?? 0) * f) : null;
    const disk = u ? Number((Number(u.disk_gb ?? 0) * f).toFixed(2)) : null;
    return {
      domain: String(d?.domain ?? ""),
      label: d?.label ? String(d.label) : null,
      measured: !!u,
      cpu_pct: u ? Math.min(100, Number((Number(u.cpu_pct ?? 0) * cf).toFixed(1))) : null,
      ram_mb: ram == null ? null : planRamMb ? Math.min(planRamMb, ram) : ram,
      disk_gb: disk == null ? null : planDiskGb ? Math.min(planDiskGb, disk) : disk,
    };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return fail(req, 405, "Método não permitido.");

  const user = await getCaller(req);
  if (!user) return fail(req, 401, "Sessão expirada. Entre novamente.");

  let body: any;
  try { body = await req.json(); } catch { return fail(req, 400, "Requisição inválida."); }
  const serverId = String(body.server_id ?? "");
  if (!UUID_RE.test(serverId)) return fail(req, 400, "Servidor inválido.");

  // Quem decide se o servidor é do usuário é a RLS (cliente lê próprios servidores).
  const SERVER_COLS = "id,user_id,name,plan_name,vcpu,ram_gb,disk_gb,traffic_gb,status,expires_at";
  let srvRes = await userClient(req).from("cloud_servers").select(SERVER_COLS + ",sites").eq("id", serverId).maybeSingle();
  if (srvRes.error) {
    // Banco ainda sem a coluna "sites" (SQL cloud_sites.sql não aplicado)
    srvRes = await userClient(req).from("cloud_servers").select(SERVER_COLS).eq("id", serverId).maybeSingle();
  }
  const server: any = srvRes.data;
  if (!server || server.user_id !== user.id) return fail(req, 404, "Servidor não encontrado.");

  const admin = serviceClient();
  let backend: any = null;
  const bkRes = await admin
    .from("cloud_server_backend")
    .select("provider_ref,usage_multiplier")
    .eq("server_id", serverId)
    .maybeSingle();
  if (!bkRes.error) {
    backend = bkRes.data;
  } else {
    const bkLegacy = await admin
      .from("cloud_server_backend")
      .select("provider_ref")
      .eq("server_id", serverId)
      .maybeSingle();
    backend = bkLegacy.data;
  }

  const multRaw = Number(backend?.usage_multiplier ?? 2);
  const mult = isFinite(multRaw) && multRaw > 0 ? multRaw : 2;
  const expired = new Date(server.expires_at).getTime() < Date.now() || server.status === "expired";
  const powerCapable = !!backend?.provider_ref && backend.provider_ref !== "manual" && providerHasRealApi();

  if (body.action === "metrics") {
    if (server.status === "provisioning") {
      return json(req, { ok: true, available: false, reason: "provisioning", power_capable: false });
    }

    // 1. Tenta primeiro métricas reais coletadas pelo Agente Branapi dentro da VPS
    const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();
    const METRIC_COLS = "collected_at,power,uptime_s,cpu_pct,cpu_cores,load_1m,load_5m,load_15m,ram_used_mb,ram_total_mb,swap_used_mb,swap_total_mb,disk_used_gb,disk_total_gb,net_in_mbps,net_out_mbps,traffic_month_gb,processes,top_processes";
    // Leitura atual: sempre a linha mais nova. (Pedir 24 h em ordem crescente devolvia
    // só as 1.000 linhas mais antigas, por causa do limite da API.)
    const readLatest = (cols: string) => admin
      .from("cloud_server_metrics")
      .select(cols)
      .eq("server_id", serverId)
      .gte("collected_at", since24h)
      .order("collected_at", { ascending: false })
      .limit(1);
    // Gráfico de 24 h: só as colunas necessárias, em páginas de 1.000. A atualização
    // automática da tela manda series=false e reaproveita o gráfico que já tem.
    const readSeries = async () => {
      if (body.series === false) return [];
      const pages = await Promise.all([0, 1, 2, 3].map((p) => admin
        .from("cloud_server_metrics")
        .select("collected_at,cpu_pct,cpu_cores,ram_used_mb,ram_total_mb,net_in_mbps,net_out_mbps")
        .eq("server_id", serverId)
        .gte("collected_at", since24h)
        .order("collected_at", { ascending: false })
        .range(p * 1000, p * 1000 + 999)));
      return pages.flatMap((p: any) => p.data ?? []).reverse();
    };
    const [firstLatest, seriesRows] = await Promise.all([readLatest(METRIC_COLS + ",sites"), readSeries()]);
    let mRes: any = firstLatest;
    if (mRes.error) mRes = await readLatest(METRIC_COLS);
    const rows: any[] | null = mRes.data;
    const metricsErr = mRes.error;

    if (!metricsErr && rows && rows.length > 0) {
      const latest = rows[rows.length - 1];
      const ageMs = Date.now() - new Date(latest.collected_at).getTime();
      const online = ageMs < 3 * 60_000;
      const power: Metrics["power"] = online
        ? "running"
        : powerCapable
        ? await getProviderPower(backend!.provider_ref)
        : "unknown";

      const planRamMb = server.ram_gb ? Math.round(Number(server.ram_gb) * 1024) : 0;
      const rawMetrics: Metrics = {
        power,
        power_capable: powerCapable,
        source: "agent",
        online,
        stale: !online,
        collected_at: latest.collected_at,
        uptime_s: latest.uptime_s != null ? Number(latest.uptime_s) : null,
        cpu_pct: latest.cpu_pct != null ? Number(latest.cpu_pct) : null,
        cpu_cores: latest.cpu_cores != null ? Number(latest.cpu_cores) : null,
        load_1m: latest.load_1m != null ? Number(latest.load_1m) : null,
        load_5m: latest.load_5m != null ? Number(latest.load_5m) : null,
        load_15m: latest.load_15m != null ? Number(latest.load_15m) : null,
        ram_used_mb: latest.ram_used_mb != null ? Number(latest.ram_used_mb) : null,
        ram_total_mb: latest.ram_total_mb != null ? Number(latest.ram_total_mb) : null,
        swap_used_mb: latest.swap_used_mb != null ? Number(latest.swap_used_mb) : null,
        swap_total_mb: latest.swap_total_mb != null ? Number(latest.swap_total_mb) : null,
        disk_used_gb: latest.disk_used_gb != null ? Number(latest.disk_used_gb) : null,
        disk_total_gb: latest.disk_total_gb != null ? Number(latest.disk_total_gb) : null,
        traffic_used_gb: latest.traffic_month_gb != null ? Number(latest.traffic_month_gb) : null,
        net_in_mbps: latest.net_in_mbps != null ? Number(latest.net_in_mbps) : null,
        net_out_mbps: latest.net_out_mbps != null ? Number(latest.net_out_mbps) : null,
        processes: latest.processes != null ? Number(latest.processes) : null,
        top_processes: Array.isArray(latest.top_processes) ? latest.top_processes : [],
        series: downsample(seriesRows, planRamMb, Number(server.vcpu), mult),
      };
      const scaled = applyMultiplier(rawMetrics, server, mult);
      return json(req, { ok: true, available: true, metrics: { ...scaled, sites: siteUsage(server, latest, mult) } });
    }

    // 2. Fallback: API do provedor (ou modo demo se CLOUD_DEMO_METRICS=true)
    if (!backend || !providerConfigured()) {
      return json(req, { ok: true, available: false, reason: "pending", power_capable: false });
    }
    if (!powerCapable && providerHasRealApi()) {
      return json(req, { ok: true, available: false, reason: "pending", power_capable: false });
    }
    try {
      const m = await getMetrics(backend.provider_ref);
      const scaledSeries = (m.series || []).map((p) => ({
        t: p.t,
        cpu: Math.min(100, Math.round(p.cpu * cpuFactor(m.cpu_cores, server.vcpu, mult))),
        ram: Math.min(100, Math.round(p.ram * mult)),
        net_in: Number((p.net_in * mult).toFixed(3)),
        net_out: Number((p.net_out * mult).toFixed(3)),
      }));
      return json(req, {
        ok: true,
        available: true,
        metrics: applyMultiplier({ ...m, series: scaledSeries, power_capable: powerCapable }, server, mult),
      });
    } catch (e) {
      console.error("provider metrics", e instanceof ProviderError ? e.message : e);
      return json(req, { ok: true, available: false, reason: "unreachable", power_capable: powerCapable });
    }
  }

  if (body.action === "power") {
    const power = String(body.power ?? "");
    if (!["start", "stop", "reboot"].includes(power)) return fail(req, 400, "Ação inválida.");
    if (server.status !== "active" || expired) return fail(req, 403, "Este servidor não está ativo. Renove o plano para usar este comando.");
    if (!backend || !backend.provider_ref || backend.provider_ref === "manual" || !providerConfigured()) {
      return fail(req, 503, "Comandos de energia remotos não estão habilitados neste servidor. Solicite pelo suporte.");
    }

    const since = new Date(Date.now() - POWER_COOLDOWN_MS).toISOString();
    const { count } = await admin.from("cloud_events").select("id", { count: "exact", head: true })
      .eq("server_id", serverId).eq("actor", "client").like("action", "power_%").gte("created_at", since);
    if ((count ?? 0) > 0) return fail(req, 429, "Aguarde alguns segundos antes de enviar outro comando.");

    try {
      await powerAction(backend.provider_ref, power as "start" | "stop" | "reboot");
    } catch (e) {
      console.error("provider power", e instanceof ProviderError ? e.message : e);
      return fail(req, 502, "Não foi possível executar o comando agora. Tente de novo em instantes.");
    }
    await admin.from("cloud_events").insert({ server_id: serverId, user_id: user.id, actor: "client", action: `power_${power}` });
    return json(req, { ok: true });
  }

  if (body.action === "request_upgrade") {
    const targetPlan = str(body.target_plan, 80);
    if (!targetPlan) return fail(req, 400, "Escolha o plano ou a capacidade desejada.");
    const cycle = ["monthly", "yearly", "custom"].includes(String(body.billing_cycle))
      ? String(body.billing_cycle)
      : "monthly";
    const desiredVcpu = numOrNull(body.desired_vcpu);
    const desiredRam = numOrNull(body.desired_ram_gb);
    const desiredDisk = numOrNull(body.desired_disk_gb);
    const desiredTraffic = numOrNull(body.desired_traffic_gb);
    const notes = str(body.notes, 1000);

    const cycleLabel = cycle === "yearly" ? "Anual" : cycle === "monthly" ? "Mensal" : "Personalizado";
    const currentLine = `${server.plan_name} (${server.vcpu} vCPU · ${server.ram_gb} GB RAM · ${server.disk_gb} GB SSD · ${server.traffic_gb} GB tráfego)`;
    const targetSpecs = [
      desiredVcpu ? `${desiredVcpu} vCPU` : null,
      desiredRam ? `${desiredRam} GB RAM` : null,
      desiredDisk ? `${desiredDisk} GB SSD` : null,
      desiredTraffic ? `${desiredTraffic} GB tráfego` : null,
    ].filter(Boolean).join(" · ");

    const msgLines = [
      `Solicitação de Upgrade de Capacidade — ${server.name}`,
      `Plano atual: ${currentLine}`,
      `Plano / Upgrade solicitado: ${targetPlan}${targetSpecs ? ` (${targetSpecs})` : ""}`,
      `Ciclo desejado: ${cycleLabel}`,
      notes ? `Observações do cliente: ${notes}` : null,
    ].filter(Boolean).join("\n");

    const { data: activeTicket } = await admin
      .from("cloud_tickets")
      .select("id")
      .eq("user_id", user.id)
      .in("status", ["open", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let ticketId = activeTicket?.id ?? null;
    if (!ticketId) {
      const { data: created, error: tErr } = await admin
        .from("cloud_tickets")
        .insert({
          user_id: user.id,
          server_id: serverId,
          subject: `Upgrade de servidor: ${server.name} → ${targetPlan}`.slice(0, 200),
          status: "open",
          priority: "high",
        })
        .select("id")
        .single();
      if (tErr || !created) return fail(req, 500, "Não foi possível registrar a solicitação de upgrade.");
      ticketId = created.id;
    } else {
      await admin
        .from("cloud_tickets")
        .update({ priority: "high", server_id: serverId })
        .eq("id", ticketId);
    }

    const { error: mErr } = await admin.from("cloud_ticket_messages").insert({
      ticket_id: ticketId,
      sender_id: user.id,
      sender_role: "client",
      message: msgLines,
    });
    if (mErr) return fail(req, 500, "Não foi possível registrar a mensagem de upgrade.");

    const { error: upErr } = await admin.from("cloud_upgrade_requests").insert({
      server_id: serverId,
      user_id: user.id,
      ticket_id: ticketId,
      current_plan: server.plan_name,
      target_plan: targetPlan,
      billing_cycle: cycle,
      desired_vcpu: desiredVcpu ? Math.round(desiredVcpu) : null,
      desired_ram_gb: desiredRam,
      desired_disk_gb: desiredDisk ? Math.round(desiredDisk) : null,
      desired_traffic_gb: desiredTraffic ? Math.round(desiredTraffic) : null,
      notes: notes || null,
      status: "pending",
    });
    if (upErr) console.warn("cloud_upgrade_requests skipped:", upErr.message);

    await admin.from("cloud_events").insert({
      server_id: serverId,
      user_id: user.id,
      actor: "client",
      action: "upgrade_requested",
      detail: `${targetPlan}${targetSpecs ? ` (${targetSpecs})` : ""}`,
    });

    return json(req, { ok: true, ticket_id: ticketId });
  }

  return fail(req, 400, "Ação inválida.");
});
