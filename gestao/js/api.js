/* BRANAPI GESTÃO — sessão Supabase Auth, REST (PostgREST) e Storage. Sem dependências. */
(function () {
  'use strict';
  const KEY = 'branapi_gestao_session';
  const C = (window.BRANAPI_CONFIG && window.BRANAPI_CONFIG.supabase) || {};
  const URL_ = (C.url || '').replace(/\/+$/, '');
  const ANON = C.anonKey || '';
  const BUCKET = 'gestao-arquivos';

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function pack(d) {
    return {
      access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
      user: { id: d.user && d.user.id, email: d.user && d.user.email },
    };
  }

  function friendly(raw) {
    const t = String(raw || '');
    if (/invalid login credentials/i.test(t)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(t)) return 'Confirme seu e-mail antes de entrar.';
    if (/rate limit|too many|429/i.test(t)) return 'Muitas tentativas. Aguarde alguns minutos.';
    if (/foreign key|violates foreign key|23503/i.test(t)) return 'Este registro está em uso por outro cadastro (projeto, lançamento ou OS). Remova os vínculos antes de excluir.';
    if (/row-level security|permission denied|42501/i.test(t)) return 'Seu usuário não tem acesso à gestão.';
    if (/jwt|expired/i.test(t)) return 'Sua sessão expirou. Entre novamente.';
    if (/duplicate key|23505/i.test(t)) return 'Já existe um registro igual.';
    if (/check constraint|23514/i.test(t)) return 'Algum valor está fora do permitido. Confira os campos.';
    return t && t.length < 180 ? t : 'Não foi possível concluir. Tente novamente.';
  }

  async function authReq(path, body) {
    const res = await fetch(URL_ + '/auth/v1/' + path, {
      method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(friendly(data.error_description || data.msg || data.message || data.error));
    return data;
  }

  let refreshing = null;
  async function token() {
    let s = load();
    if (!s) throw new Error('Sessão expirada. Entre novamente.');
    if (s.expires_at - 60 < Date.now() / 1000) {
      if (!refreshing) {
        refreshing = authReq('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
          .then((d) => { s = pack(d); save(s); return s; })
          .catch((e) => { clear(); throw e; })
          .finally(() => { refreshing = null; });
      }
      s = await refreshing;
    }
    return s.access_token;
  }

  async function headers(extra) {
    return Object.assign({ apikey: ANON, Authorization: 'Bearer ' + (await token()) }, extra || {});
  }

  async function rest(path, opts) {
    opts = opts || {};
    const h = await headers({ 'Content-Type': 'application/json', Prefer: opts.prefer || 'return=representation' });
    const res = await fetch(URL_ + '/rest/v1/' + path, {
      method: opts.method || 'GET', headers: h, body: opts.body != null ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) { clear(); location.reload(); throw new Error('Sessão expirada.'); }
    const txt = await res.text();
    let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
    if (!res.ok) throw new Error(friendly((data && (data.message || data.details || data.hint)) || txt || res.statusText));
    return data;
  }

  const api = {
    url: URL_,
    session: load,
    async login(email, password) {
      const d = await authReq('token?grant_type=password', { email, password });
      save(pack(d));
      const ok = await api.rpc('gestao_tem_acesso', {}).catch(() => false);
      if (ok !== true) { clear(); throw new Error('Este usuário não tem acesso à gestão Branapi.'); }
      return load();
    },
    async recover(email) {
      await authReq('recover', { email, redirect_to: location.origin + '/gestao/' });
    },
    logout() { clear(); },
    async fn(name, body) {
      const h = await headers({ 'Content-Type': 'application/json' });
      const res = await fetch(URL_ + '/functions/v1/' + name, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.ok === false) throw new Error(friendly(d.error || d.message || res.statusText));
      return d;
    },
    rpc(fn, args) { return rest('rpc/' + fn, { method: 'POST', body: args || {} }); },
    list(table, query) { return rest(table + '?' + (query || 'select=*')); },
    insert(table, row) { return rest(table, { method: 'POST', body: row }).then((r) => (Array.isArray(r) ? r[0] : r)); },
    insertMany(table, rows) { return rest(table, { method: 'POST', body: rows }); },
    update(table, id, patch) { return rest(table + '?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch }).then((r) => (Array.isArray(r) ? r[0] : r)); },
    remove(table, id) { return rest(table + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' }); },
    removeWhere(table, filter) { return rest(table + '?' + filter, { method: 'DELETE', prefer: 'return=minimal' }); },

    async upload(path, file) {
      const h = await headers({ 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' });
      const res = await fetch(URL_ + '/storage/v1/object/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'POST', headers: h, body: file });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(friendly(d.message || d.error || 'Falha no upload')); }
      return path;
    },
    async signedUrl(path, download) {
      const h = await headers({ 'Content-Type': 'application/json' });
      const res = await fetch(URL_ + '/storage/v1/object/sign/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'POST', headers: h, body: JSON.stringify({ expiresIn: 600 }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.signedURL) throw new Error(friendly(d.message || 'Arquivo indisponível'));
      return URL_ + '/storage/v1' + d.signedURL + (download ? '&download=' : '');
    },
    async removeFile(path) {
      const h = await headers({ 'Content-Type': 'application/json' });
      await fetch(URL_ + '/storage/v1/object/' + BUCKET, { method: 'DELETE', headers: h, body: JSON.stringify({ prefixes: [path] }) });
    },
  };
  window.GApi = api;
})();
