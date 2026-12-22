// ADMIN BRANAPI: cria acessos de cliente, atribui/edita servidores e gera tokens do agente VPS.
// Só responde para usuários que estão em public.cloud_admins.
import { corsHeaders, fail, getCaller, isAdmin, json, serviceClient, UUID_RE } from "../_shared/common.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATUS = ["active", "suspended", "expired", "provisioning"];
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const parseDecimal = (v: unknown) => {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return isFinite(n) ? n : NaN;
};
const intIn = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.round(parseDecimal(v));
  return isFinite(n) && n >= min && n <= max ? n : d;
};
const genToken = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};
const isMissingColErr = (err: any) =>
  !!err && (err.code === "PGRST204" || err.code === "42703" || /column .* does not exist|schema cache/i.test(err.message ?? ""));

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const SITE_PATH_RE = /^\/[A-Za-z0-9._\/-]{1,200}$/;

// Domínios/projetos hospedados no servidor: [{ domain, path, label }]
function sitesField(v: unknown) {
  if (!Array.isArray(v)) return [];
  const out: { domain: string; path: string | null; label: string | null }[] = [];
  const seen = new Set<string>();
  for (const s of v.slice(0, 30)) {
    const domain = str((s as any)?.domain, 255).toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!domain) continue;
    if (!DOMAIN_RE.test(domain)) throw new Error(`Domínio inválido: ${domain}`);
    if (seen.has(domain)) continue;
    const path = str((s as any)?.path, 200).replace(/\/+$/, "");
    if (path && (!SITE_PATH_RE.test(path) || path.includes(".."))) {
      throw new Error(`Pasta inválida para ${domain}: use o caminho no servidor, ex: /opt/projeto.`);
    }
    seen.add(domain);
    out.push({ domain, path: path || null, label: str((s as any)?.label, 80) || null });
  }
  return out;
}

function serverFields(b: any, partial = false) {
  const f: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (!partial || b[k] !== undefined) f[k] = v; };
  set("name", str(b.name, 120));
  set("plan_name", str(b.plan_name, 80) || "Cloud Business");
  set("region_label", str(b.region_label, 80) || "Brasil");
  set("os_label", str(b.os_label, 80) || "Ubuntu 24.04 LTS");
  set("vcpu", intIn(b.vcpu, 1, 256, 1));
  const ramRaw = parseDecimal(b.ram_gb);
  set("ram_gb", isFinite(ramRaw) ? Math.min(2048, Math.max(0.5, Math.round(ramRaw * 10) / 10)) : 1);
  set("disk_gb", intIn(b.disk_gb, 1, 100000, 25));
  set("traffic_gb", intIn(b.traffic_gb, 0, 1000000, 0));
  set("public_address", str(b.public_address, 255) || null);
  set("domain_name", str(b.domain_name, 255) || null);
  set("dns_instructions", str(b.dns_instructions, 2000) || null);
  if (!partial || b.sites !== undefined) f.sites = sitesField(b.sites);
  set("notes", str(b.notes, 2000) || null);
  if (!partial || b.status !== undefined) f.status = STATUS.includes(b.status) ? b.status : "active";
  if (!partial || b.expires_at !== undefined) {
    const d = new Date(b.expires_at);
    if (isNaN(d.getTime())) throw new Error("Prazo (data de vencimento) inválido.");
    f.expires_at = d.toISOString();
  }
  if (b.starts_at) {
    const s = new Date(b.starts_at);
    if (!isNaN(s.getTime())) f.starts_at = s.toISOString();
  }
  if (partial && b.user_id !== undefined && UUID_RE.test(String(b.user_id))) {
    f.user_id = String(b.user_id);
  }
  if (f.name === "") throw new Error("Informe o nome do servidor.");
  return f;
}

function packLegacyNote(account: string, note: string): string | null {
  const cleanNote = note.trim();
  const cleanAcc = account.replace(/[\[\]\r\n]/g, "").trim();
  const combined = cleanAcc ? `[Conta: ${cleanAcc}] ${cleanNote}`.trim() : cleanNote;
  return combined ? combined.slice(0, 4000) : null;
}

function unpackLegacyNote(raw: string | null | undefined, explicitAcc?: string | null) {
  const text = String(raw ?? "");
  const m = text.match(/^\[Conta:\s*([^\]]+)\]\s*(.*)$/s);
  if (m) {
    return {
      provider_account: explicitAcc || m[1].trim(),
      internal_note: m[2].trim(),
    };
  }
  return {
    provider_account: explicitAcc || "",
    internal_note: text,
  };
}

async function saveServerRow(db: any, serverId: string | null, userId: string, fields: Record<string, unknown>) {
  const exec = (payload: Record<string, unknown>) =>
    serverId
      ? db.from("cloud_servers").update(payload).eq("id", serverId).select("id,name,expires_at").single()
      : db.from("cloud_servers").insert({ ...payload, user_id: userId }).select("id,name,expires_at").single();

  let res = await exec(fields);
  if (res.error && isMissingColErr(res.error)) {
    // Fallback caso alguma coluna nova de migração ainda não exista no banco
    const stripped = { ...fields };
    delete stripped.domain_name;
    delete stripped.dns_instructions;
    delete stripped.sites;
    res = await exec(stripped);
    if (!res.error) return { data: res.data, warning: "Aplique o SQL supabase/cloud_sites.sql para salvar os domínios do servidor." };
  }
  if (res.error) {
    console.error("saveServerRow error:", res.error);
    throw new Error(`Erro ao salvar servidor: ${res.error.message || "verifique os campos e o banco"}`);
  }
  return { data: res.data, warning: null as string | null };
}

async function saveBackendRow(
  db: any,
  serverId: string,
  opts: { provider_ref: string; provider_account: string; internal_note: string; usage_multiplier?: unknown; ensureToken?: boolean },
) {
  const ref = str(opts.provider_ref, 255);
  const acc = str(opts.provider_account, 255);
  const note = str(opts.internal_note, 4000);
  const multRaw = parseDecimal(opts.usage_multiplier);
  const mult = isFinite(multRaw) ? Math.min(20, Math.max(0.1, Math.round(multRaw * 100) / 100)) : 2;

  let existingToken: string | null = null;
  const ex = await db
    .from("cloud_server_backend")
    .select("agent_token")
    .eq("server_id", serverId)
    .maybeSingle();
  if (!ex.error && ex.data?.agent_token) {
    existingToken = ex.data.agent_token;
  }

  const token = existingToken || (opts.ensureToken ? genToken() : null);
  const hasAny = !!(ref || acc || note || token || mult !== 2);
  if (!hasAny) {
    const del = await db.from("cloud_server_backend").delete().eq("server_id", serverId);
    if (del.error) console.error("delete backend error:", del.error);
    return { token: null, warning: null as string | null };
  }

  const fullPayload: Record<string, unknown> = {
    server_id: serverId,
    provider_ref: ref || "manual",
    provider_account: acc || null,
    internal_note: note || null,
    usage_multiplier: mult,
  };
  if (token) fullPayload.agent_token = token;

  let res = await db.from("cloud_server_backend").upsert(fullPayload);
  if (res.error && isMissingColErr(res.error)) {
    // Fallback caso alguma coluna nova ainda não exista no banco
    const noMultPayload = { ...fullPayload };
    delete noMultPayload.usage_multiplier;
    const midRes = await db.from("cloud_server_backend").upsert(noMultPayload);
    if (!midRes.error) {
      return { token, warning: "Rode supabase/cloud.sql no SQL Editor para salvar multiplicador personalizado." };
    }
    const legacyRes = await db.from("cloud_server_backend").upsert({
      server_id: serverId,
      provider_ref: ref || "manual",
      internal_note: packLegacyNote(acc, note),
    });
    if (legacyRes.error) {
      console.error("saveBackendRow legacy error:", legacyRes.error);
      throw new Error(`Erro ao salvar dados internos da VPS: ${legacyRes.error.message}`);
    }
    return { token: null, warning: "Rode supabase/cloud.sql no SQL Editor para ativar o Agente VPS." };
  }
  if (res.error) {
    console.error("saveBackendRow error:", res.error);
    throw new Error(`Erro ao salvar dados internos da VPS: ${res.error.message}`);
  }
  return { token, warning: null as string | null };
}

// Compara a capacidade antes e depois: só upgrade ou downgrade aparece para o cliente.
function planChange(before: any, after: any): { action: string; detail: string } | null {
  if (!before || !after) return null;
  const cap = (s: any) => [s.vcpu, s.ram_gb, s.disk_gb, Number(s.traffic_gb) > 0 ? s.traffic_gb : Infinity].map(Number);
  const a = cap(before), z = cap(after);
  const i = a.findIndex((v, k) => v !== z[k]);
  if (i < 0) return null;
  const traffic = Number(after.traffic_gb) > 0 ? `${after.traffic_gb} GB de tráfego` : "tráfego ilimitado";
  return {
    action: z[i] > a[i] ? "plan_upgraded" : "plan_downgraded",
    detail: `${after.plan_name} (${after.vcpu} vCPU · ${after.ram_gb} GB RAM · ${after.disk_gb} GB SSD · ${traffic})`,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return fail(req, 405, "Método não permitido.");

  const caller = await getCaller(req);
  if (!caller) return fail(req, 401, "Sessão expirada.");
  if (!(await isAdmin(caller.id))) return fail(req, 403, "Acesso restrito à equipe Branapi.");

  let b: any;
  try { b = await req.json(); } catch { return fail(req, 400, "Requisição inválida."); }
  const db = serviceClient();
  const log = (server_id: string | null, user_id: string | null, action: string, detail?: string) =>
    db.from("cloud_events").insert({ server_id, user_id, actor: "admin", action, detail: detail ?? null });

  try {
    switch (b.action) {
      case "overview": {
        const [{ data: customers, error: cErr }, { data: servers, error: sErr }] = await Promise.all([
          db.from("cloud_profiles").select("*").order("created_at", { ascending: false }),
          db.from("cloud_servers").select("*").order("expires_at", { ascending: true }),
        ]);
        if (cErr) throw new Error(cErr.message);
        if (sErr) throw new Error(sErr.message);

        let backends: any[] = [];
        const bRes = await db
          .from("cloud_server_backend")
          .select("server_id,provider_ref,provider_account,internal_note,agent_token,agent_last_seen,usage_multiplier");
        if (!bRes.error) {
          backends = bRes.data ?? [];
        } else if (isMissingColErr(bRes.error)) {
          const midB = await db
            .from("cloud_server_backend")
            .select("server_id,provider_ref,provider_account,internal_note,agent_token,agent_last_seen");
          if (!midB.error) {
            backends = midB.data ?? [];
          } else {
            const legacyB = await db
              .from("cloud_server_backend")
              .select("server_id,provider_ref,internal_note");
            backends = legacyB.data ?? [];
          }
        }

        const map = new Map(backends.map((x) => [x.server_id, x]));
        return json(req, {
          ok: true,
          customers: customers ?? [],
          servers: (servers ?? []).map((s) => {
            const bk = map.get(s.id);
            const parsed = unpackLegacyNote(bk?.internal_note, bk?.provider_account);
            return {
              ...s,
              provider_ref: bk?.provider_ref === "manual" ? "" : (bk?.provider_ref ?? ""),
              provider_account: parsed.provider_account,
              internal_note: parsed.internal_note,
              agent_token: bk?.agent_token ?? "",
              agent_last_seen: bk?.agent_last_seen ?? null,
              usage_multiplier: bk?.usage_multiplier != null ? Number(bk.usage_multiplier) : 2,
            };
          }),
        });
      }

      case "create_customer": {
        const email = str(b.email, 255).toLowerCase();
        const password = String(b.password ?? "");
        if (!EMAIL_RE.test(email)) return fail(req, 400, "E-mail inválido.");
        if (password.length < 10) return fail(req, 400, "A senha precisa ter pelo menos 10 caracteres.");
        const { data, error } = await db.auth.admin.createUser({
          email, password, email_confirm: true,
          user_metadata: { full_name: str(b.full_name, 160), phone: str(b.phone, 40), company: str(b.company, 160) },
          app_metadata: { created_by: "branapi_admin" },
        });
        if (error) return fail(req, 400, /already|registered/i.test(error.message) ? "Este e-mail já tem cadastro." : `Não foi possível criar o acesso: ${error.message}`);
        await log(null, data.user.id, "customer_created", email);
        return json(req, { ok: true, user_id: data.user.id });
      }

      case "reset_password": {
        if (!UUID_RE.test(b.user_id)) return fail(req, 400, "Cliente inválido.");
        const password = String(b.password ?? "");
        if (password.length < 10) return fail(req, 400, "A senha precisa ter pelo menos 10 caracteres.");
        const { error } = await db.auth.admin.updateUserById(b.user_id, { password });
        if (error) return fail(req, 400, `Não foi possível trocar a senha: ${error.message}`);
        await log(null, b.user_id, "password_reset");
        return json(req, { ok: true });
      }

      case "delete_customer": {
        if (!UUID_RE.test(b.user_id)) return fail(req, 400, "Cliente inválido.");
        if (b.user_id === caller.id) return fail(req, 400, "Você não pode excluir o próprio acesso.");
        const { error } = await db.auth.admin.deleteUser(b.user_id);
        if (error) return fail(req, 400, `Não foi possível excluir o cliente: ${error.message}`);
        return json(req, { ok: true });
      }

      case "create_server": {
        if (!UUID_RE.test(b.user_id)) return fail(req, 400, "Escolha o cliente.");
        const fields = serverFields(b);
        const saved = await saveServerRow(db, null, b.user_id, fields);
        const bk = await saveBackendRow(db, saved.data.id, {
          provider_ref: b.provider_ref,
          provider_account: b.provider_account,
          internal_note: b.internal_note,
          usage_multiplier: b.usage_multiplier,
          ensureToken: true,
        });
        await log(saved.data.id, b.user_id, "server_assigned", `${saved.data.name} até ${saved.data.expires_at}`);
        return json(req, {
          ok: true,
          server_id: saved.data.id,
          agent_token: bk.token,
          warning: saved.warning || bk.warning,
        });
      }

      case "update_server": {
        if (!UUID_RE.test(b.id)) return fail(req, 400, "Servidor inválido.");
        const fields = serverFields(b, true);
        const CAP = "plan_name,vcpu,ram_gb,disk_gb,traffic_gb";
        const { data: before } = await db.from("cloud_servers").select(CAP).eq("id", b.id).maybeSingle();
        let warning: string | null = null;
        if (Object.keys(fields).length) {
          const saved = await saveServerRow(db, b.id, "", fields);
          warning = saved.warning;
        }
        const bk = await saveBackendRow(db, b.id, {
          provider_ref: b.provider_ref ?? "",
          provider_account: b.provider_account ?? "",
          internal_note: b.internal_note ?? "",
          usage_multiplier: b.usage_multiplier,
          ensureToken: true,
        });
        const { data: after } = await db.from("cloud_servers").select(CAP).eq("id", b.id).maybeSingle();
        const change = planChange(before, after);
        if (change) await log(b.id, null, change.action, change.detail);
        return json(req, {
          ok: true,
          agent_token: bk.token,
          warning: warning || bk.warning,
        });
      }

      case "regenerate_agent_token": {
        if (!UUID_RE.test(b.id)) return fail(req, 400, "Servidor inválido.");
        const token = genToken();
        const { data: ex } = await db
          .from("cloud_server_backend")
          .select("provider_ref,provider_account,internal_note")
          .eq("server_id", b.id)
          .maybeSingle();
        const { error } = await db.from("cloud_server_backend").upsert({
          server_id: b.id,
          provider_ref: ex?.provider_ref || "manual",
          provider_account: ex?.provider_account || null,
          internal_note: ex?.internal_note || null,
          agent_token: token,
          agent_last_seen: null,
        });
        if (error) return fail(req, 400, `Não foi possível gerar o token: ${error.message}`);
        return json(req, { ok: true, agent_token: token });
      }

      case "renew_server": {
        if (!UUID_RE.test(b.id)) return fail(req, 400, "Servidor inválido.");
        const days = intIn(b.days, 1, 3650, 30);
        const { data: s } = await db.from("cloud_servers").select("expires_at").eq("id", b.id).single();
        if (!s) return fail(req, 404, "Servidor não encontrado.");
        const base = Math.max(Date.now(), new Date(s.expires_at).getTime());
        const next = new Date(base + days * 86_400_000).toISOString();
        const { error } = await db.from("cloud_servers").update({ expires_at: next, status: "active" }).eq("id", b.id);
        if (error) return fail(req, 400, `Não foi possível renovar: ${error.message}`);
        await log(b.id, null, "server_renewed", `+${days} dias`);
        return json(req, { ok: true, expires_at: next });
      }

      case "delete_server": {
        if (!UUID_RE.test(b.id)) return fail(req, 400, "Servidor inválido.");
        const { error } = await db.from("cloud_servers").delete().eq("id", b.id);
        if (error) return fail(req, 400, `Não foi possível excluir: ${error.message}`);
        return json(req, { ok: true });
      }

      default:
        return fail(req, 400, "Ação inválida.");
    }
  } catch (e) {
    return fail(req, 400, e instanceof Error ? e.message : "Erro inesperado.");
  }
});
