// GESTÃO BRANAPI: cria e administra usuários da gestão (e-mail + senha) e as permissões por menu.
// Só responde para administrador total (gestao_admins / cloud_admins) ou quem tem o menu "usuarios".
import { corsHeaders, fail, json, serviceClient, userClient, UUID_RE } from "../_shared/common.ts";

const PERMS = ["dashboard", "crm", "projetos", "clientes", "devs", "os", "financeiro", "usuarios"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

type Caller = { id: string; admin: boolean; perms: string[] };

async function whoCalls(req: Request): Promise<Caller | null> {
  const uc = userClient(req);
  const { data: u } = await uc.auth.getUser();
  if (!u?.user) return null;
  const { data, error } = await uc.rpc("gestao_minhas_permissoes");
  if (error || !data) return null;
  return { id: u.user.id, admin: data.admin === true, perms: Array.isArray(data.permissoes) ? data.permissoes : [] };
}

function cleanPerms(v: unknown, caller: Caller): string[] {
  const list = Array.isArray(v) ? v.map(String).filter((p) => PERMS.includes(p)) : [];
  // Só o administrador total pode dar o menu "Usuários".
  return Array.from(new Set(caller.admin ? list : list.filter((p) => p !== "usuarios")));
}

async function superAdminIds(sb: ReturnType<typeof serviceClient>): Promise<Set<string>> {
  const ids = new Set<string>();
  const a = await sb.from("gestao_admins").select("user_id");
  (a.data ?? []).forEach((r: { user_id: string }) => ids.add(r.user_id));
  const b = await sb.from("cloud_admins").select("user_id");
  (b.data ?? []).forEach((r: { user_id: string }) => ids.add(r.user_id));
  return ids;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return fail(req, 405, "Método não permitido.");

  const caller = await whoCalls(req);
  if (!caller) return fail(req, 401, "Sessão inválida. Entre novamente.");
  if (!caller.admin && !caller.perms.includes("usuarios")) return fail(req, 403, "Sem permissão para gerenciar usuários.");

  let b: any;
  try { b = await req.json(); } catch { return fail(req, 400, "Requisição inválida."); }
  const sb = serviceClient();
  const supers = await superAdminIds(sb);

  try {
    if (b.action === "list") {
      const { data: rows, error } = await sb.from("gestao_usuarios").select("*").order("created_at");
      if (error) throw error;
      const ids = new Set<string>([...supers, ...(rows ?? []).map((r: any) => r.user_id)]);
      const out = [];
      for (const id of ids) {
        const { data } = await sb.auth.admin.getUserById(id);
        const u = data?.user;
        if (!u) continue;
        const r = (rows ?? []).find((x: any) => x.user_id === id);
        out.push({
          user_id: id, email: u.email, nome: r?.nome ?? (u.user_metadata as any)?.nome ?? null,
          permissoes: r?.permissoes ?? [], ativo: r ? r.ativo : true, admin_total: supers.has(id),
          criado_pela_gestao: r?.criado_pela_gestao ?? false, last_sign_in_at: u.last_sign_in_at ?? null,
          created_at: r?.created_at ?? u.created_at, voce: id === caller.id,
        });
      }
      out.sort((a, b) => Number(b.admin_total) - Number(a.admin_total) || String(a.nome || a.email).localeCompare(String(b.nome || b.email)));
      return json(req, { ok: true, users: out });
    }

    if (b.action === "create") {
      const email = str(b.email, 200).toLowerCase();
      const nome = str(b.nome, 120) || null;
      const senha = String(b.senha ?? "");
      const adminTotal = caller.admin && b.admin_total === true;
      const permissoes = cleanPerms(b.permissoes, caller);
      if (!EMAIL_RE.test(email)) return fail(req, 400, "E-mail inválido.");
      if (!adminTotal && !permissoes.length) return fail(req, 400, "Marque ao menos um menu.");

      let userId: string | null = null;
      let criado = false;
      const { data: existing } = await sb.rpc("gestao_user_id_por_email", { p_email: email });
      if (existing) {
        userId = String(existing);
      } else {
        if (senha.length < 8) return fail(req, 400, "A senha precisa ter ao menos 8 caracteres.");
        const { data, error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
        if (error || !data.user) return fail(req, 400, error?.message ?? "Não foi possível criar o usuário.");
        userId = data.user.id;
        criado = true;
      }
      const { data: prev } = await sb.from("gestao_usuarios").select("user_id").eq("user_id", userId).maybeSingle();
      if (prev) return fail(req, 409, "Este e-mail já tem acesso à gestão. Edite o usuário na lista.");
      const { error: e2 } = await sb.from("gestao_usuarios").insert({
        user_id: userId, email, nome, permissoes, ativo: true, criado_pela_gestao: criado, criado_por: caller.id,
      });
      if (e2) throw e2;
      if (adminTotal) await sb.from("gestao_admins").upsert({ user_id: userId });
      return json(req, { ok: true, user_id: userId, conta_existente: !criado });
    }

    if (b.action === "update") {
      const id = String(b.user_id ?? "");
      if (!UUID_RE.test(id)) return fail(req, 400, "Usuário inválido.");
      if (supers.has(id) && !caller.admin) return fail(req, 403, "Só um administrador total pode alterar outro administrador total.");
      const { data: row } = await sb.from("gestao_usuarios").select("*").eq("user_id", id).maybeSingle();
      const { data: au } = await sb.auth.admin.getUserById(id);
      if (!au?.user) return fail(req, 404, "Usuário não encontrado.");

      const patch: Record<string, unknown> = {};
      if (b.nome !== undefined) patch.nome = str(b.nome, 120) || null;
      if (b.permissoes !== undefined) patch.permissoes = cleanPerms(b.permissoes, caller);
      if (b.ativo !== undefined) {
        if (id === caller.id && b.ativo === false) return fail(req, 400, "Você não pode desativar o seu próprio acesso.");
        patch.ativo = b.ativo === true;
      }
      if (row) {
        if (Object.keys(patch).length) {
          const { error } = await sb.from("gestao_usuarios").update(patch).eq("user_id", id);
          if (error) throw error;
        }
      } else {
        const { error } = await sb.from("gestao_usuarios").insert({
          user_id: id, email: au.user.email, nome: (patch.nome as string) ?? null,
          permissoes: (patch.permissoes as string[]) ?? [], ativo: patch.ativo !== false, criado_por: caller.id,
        });
        if (error) throw error;
      }
      if (caller.admin && b.admin_total !== undefined) {
        if (b.admin_total === true) await sb.from("gestao_admins").upsert({ user_id: id });
        else {
          if (id === caller.id) return fail(req, 400, "Você não pode remover o seu próprio acesso de administrador total.");
          await sb.from("gestao_admins").delete().eq("user_id", id);
        }
      }
      const senha = String(b.senha ?? "");
      if (senha) {
        if (senha.length < 8) return fail(req, 400, "A senha precisa ter ao menos 8 caracteres.");
        const podeTrocar = caller.admin || id === caller.id || (row?.criado_pela_gestao && !supers.has(id));
        if (!podeTrocar) return fail(req, 403, "Sem permissão para trocar a senha deste usuário.");
        const { error } = await sb.auth.admin.updateUserById(id, { password: senha });
        if (error) return fail(req, 400, error.message);
      }
      return json(req, { ok: true });
    }

    if (b.action === "delete") {
      const id = String(b.user_id ?? "");
      if (!UUID_RE.test(id)) return fail(req, 400, "Usuário inválido.");
      if (id === caller.id) return fail(req, 400, "Você não pode remover o seu próprio acesso.");
      if (supers.has(id) && !caller.admin) return fail(req, 403, "Só um administrador total pode remover outro administrador total.");
      const { data: row } = await sb.from("gestao_usuarios").select("*").eq("user_id", id).maybeSingle();
      await sb.from("gestao_usuarios").delete().eq("user_id", id);
      await sb.from("gestao_admins").delete().eq("user_id", id);
      // Apaga a conta só se ela foi criada aqui e não é usada pelo Branapi Cloud.
      const { data: ca } = await sb.from("cloud_admins").select("user_id").eq("user_id", id).maybeSingle();
      let contaApagada = false;
      if (row?.criado_pela_gestao && !ca) {
        const { error } = await sb.auth.admin.deleteUser(id);
        contaApagada = !error;
      }
      return json(req, { ok: true, conta_apagada: contaApagada });
    }

    return fail(req, 400, "Ação desconhecida.");
  } catch (e) {
    console.error(e);
    return fail(req, 500, (e as Error)?.message ?? "Erro interno.");
  }
});
