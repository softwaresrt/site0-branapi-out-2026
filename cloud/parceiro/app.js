(async function () {
  'use strict';
  const { esc, $, $$, rest, copy, toast, icon, fmtDate, whatsapp } = Cloud, { money } = Pay;
  const s = await Cloud.requireAuth(), me = s.user, app = $('#app');
  const rpc = (fn, body) => rest('rpc/' + fn, { method: 'POST', body: body || {} });
  const bad = (t) => '<div class="alert alert-bad" role="alert">' + esc(t) + '</div>';
  const pct = (n) => Number(n).toLocaleString('pt-BR') + '%';
  const KIND = { software: 'Sistema', site: 'Site', app: 'Aplicativo', servidor: 'Servidor', outro: 'Outro' };
  const LEAD = { new: ['b-info', 'Enviada'], contact: ['b-info', 'Em contato'], proposal: ['b-warn', 'Proposta enviada'], won: ['b-ok', 'Vendida'], lost: ['b-off', 'Não fechou'] };
  const COM = { pending: ['b-warn', 'Pendente'], released: ['b-ok', 'Liberada'], cancelled: ['b-off', 'Cancelada'] };
  const WD = { requested: ['b-warn', 'Solicitado'], paid: ['b-ok', 'Pago'], rejected: ['b-bad', 'Recusado'] };
  const tag = (m, k) => '<span class="badge ' + m[k][0] + '">' + m[k][1] + '</span>';
  const brand = '<a class="pa-brand" href="/parceiros/" aria-label="Branapi"><img src="/assets/branapi-wordmark.png" alt="Branapi"></a>';
  const exit = async () => { await Cloud.Auth.signOut(); location.replace('/cloud/login/?next=%2Fcloud%2Fparceiro%2F'); };
  const one = (html) => { app.innerHTML = '<div class="pa-one"><div class="pa-top">' + brand + '<button class="link" id="out" type="button">Sair</button></div>' + html + '</div>'; $('#out').addEventListener('click', exit); };
  const maskPhone = (id) => $(id).addEventListener('input', (e) => { e.target.value = Pay.phone(e.target.value); });
  let P, D = { leads: [], coms: [], wds: [], bal: {} }, tab = 'inicio', wtab = 'coms', shown = '';

  async function partner() { return (await rest('cloud_partners?select=*&user_id=eq.' + me.id))[0] || null; }

  /* ---------- solicitação ---------- */
  async function applyForm() {
    let c = {}; try { c = (await rest('cloud_profiles?select=full_name,phone,company&id=eq.' + me.id))[0] || {}; } catch (e) {}
    const v = P || { name: c.full_name || me.meta.full_name, phone: c.phone, company: c.company, profile: 'indicacao' };
    const opt = (k, t, d) => '<label><input type="radio" name="pf" value="' + k + '"' + (v.profile === k ? ' checked' : '') + '><span><b>' + t + '</b><small>' + d + '</small></span></label>';
    one('<h1>Seja um parceiro Branapi</h1><p>Preencha seus dados. Nossa equipe analisa e libera o seu painel.</p><div id="msg"></div><form id="f" novalidate>' +
      '<div class="field"><label for="nm">Nome completo</label><input class="input" id="nm" autocomplete="name" maxlength="160" value="' + esc(v.name || '') + '"></div>' +
      '<div class="field"><label for="ig">Instagram</label><input class="input" id="ig" maxlength="80" autocapitalize="none" autocomplete="off" placeholder="@seuperfil ou @suaempresa" value="' + esc(v.instagram ? '@' + v.instagram : '') + '"></div>' +
      '<div class="field"><label for="ph">WhatsApp</label><input class="input" id="ph" type="tel" autocomplete="tel" maxlength="20" value="' + esc(Pay.phone(v.phone || '')) + '"></div>' +
      '<div class="field"><label for="co">Empresa <span class="muted">(opcional)</span></label><input class="input" id="co" autocomplete="organization" maxlength="160" value="' + esc(v.company || '') + '"></div>' +
      '<fieldset class="pa-pick"><legend>Como você quer trabalhar?</legend>' + opt('indicacao', 'Indicação', 'Passo contatos de quem precisa') + opt('representante', 'Representante comercial', 'Vendo no meu dia a dia') + opt('agencia', 'Agência', 'Ofereço aos meus clientes') + '</fieldset>' +
      '<div class="field"><label for="ab">Conte um pouco sobre você <span class="muted">(opcional)</span></label><textarea class="input" id="ab" maxlength="1000">' + esc(v.about || '') + '</textarea></div>' +
      '<button class="btn btn-primary btn-block" id="go" type="submit">Enviar solicitação</button></form>');
    maskPhone('#ph');
    $('#f').addEventListener('submit', async (e) => {
      e.preventDefault(); const b = $('#go'); b.disabled = true;
      try {
        await rpc('partner_apply', { p_name: $('#nm').value, p_phone: $('#ph').value, p_instagram: $('#ig').value, p_company: $('#co').value, p_profile: $('input[name=pf]:checked').value, p_about: $('#ab').value });
        await start(); window.scrollTo(0, 0);
      } catch (err) { $('#msg').innerHTML = bad(err.message); $('#msg').scrollIntoView({ block: 'center' }); b.disabled = false; }
    });
  }

  function stateScreen() {
    const wpp = '<a class="btn" target="_blank" rel="noopener noreferrer" href="' + esc(whatsapp('Olá, Branapi! Quero falar sobre o meu cadastro no programa de parceiros.')) + '">Falar no WhatsApp</a>';
    const note = P.admin_note ? '<p>' + esc(P.admin_note) + '</p>' : '';
    if (P.status === 'pending') one('<div class="pa-state">' + icon('clock') + '<h1>Solicitação em análise</h1><p>Recebemos seus dados, ' + esc(P.name.split(' ')[0]) + '. Assim que a equipe aprovar, seu painel abre aqui.</p>' + wpp + '</div>');
    else if (P.status === 'suspended') one('<div class="pa-state">' + icon('shield') + '<h1>Cadastro pausado</h1>' + (note || '<p>Fale com a nossa equipe para entender o motivo.</p>') + wpp + '</div>');
    else { one('<div class="pa-state">' + icon('help') + '<h1>Solicitação não aprovada</h1>' + (note || '<p>Você pode corrigir os dados e enviar de novo.</p>') + '<button class="btn btn-primary" id="again" type="button">Enviar novamente</button></div>'); $('#again').addEventListener('click', applyForm); }
  }

  /* ---------- painel ---------- */
  async function data() {
    const own = '&partner_id=eq.' + me.id + '&order=created_at.desc&limit=500';
    const [leads, coms, wds, bal] = await Promise.all([rest('partner_leads?select=*' + own), rest('partner_commissions?select=*' + own), rest('partner_withdrawals?select=*' + own), rpc('partner_wallet')]);
    D = { leads, coms, wds, bal };
  }
  const NAV = [['inicio', 'home', 'Início'], ['indicacoes', 'people', 'Indicações'], ['carteira', 'wallet', 'Carteira'], ['perfil', 'user', 'Perfil']];

  function shell() {
    app.innerHTML = '<div class="pa-shell"><nav class="pa-nav" aria-label="Principal">' + brand + NAV.map((n) => '<button type="button" data-tab="' + n[0] + '">' + icon(n[1]) + '<span>' + n[2] + '</span></button>').join('') + '<a class="back" href="/cloud/">' + icon('server') + 'Meus servidores</a></nav><main class="pa-main" id="main"></main></div>' +
      '<dialog id="dL" aria-labelledby="dLt"><form id="fL" novalidate><header><h2 id="dLt">Nova indicação</h2><button class="x" type="button" data-close aria-label="Fechar">×</button></header><div class="dbody"><div class="dm"></div>' +
        '<div class="field"><label for="ln">Nome do cliente</label><input class="input" id="ln" maxlength="160" autocomplete="off"></div>' +
        '<div class="field"><label for="lp">WhatsApp do cliente</label><input class="input" id="lp" type="tel" maxlength="20" autocomplete="off"></div>' +
        '<fieldset class="pa-pick row"><legend>O que ele precisa?</legend>' + Object.keys(KIND).map((k, i) => '<label><input type="radio" name="lk" value="' + k + '"' + (i ? '' : ' checked') + '>' + KIND[k] + '</label>').join('') + '</fieldset>' +
        '<div class="field"><label for="lm">Sua margem em R$ <span class="muted">(opcional)</span></label><input class="input" id="lm" inputmode="decimal" maxlength="14" placeholder="0,00"><span class="hint">Somada ao preço do cliente. Vai inteira para você, além da comissão.</span></div>' +
        '<div class="field"><label for="lo">Detalhes <span class="muted">(opcional)</span></label><textarea class="input" id="lo" maxlength="1000"></textarea></div>' +
      '</div><footer><button class="btn btn-primary" type="submit">Enviar indicação</button></footer></form></dialog>' +
      '<dialog id="dV" aria-labelledby="vt"><form id="fV" novalidate><header><h2 id="vt"></h2><button class="x" type="button" data-close aria-label="Fechar">×</button></header><div class="dbody"><div class="dm"></div><div id="vb"></div></div><footer id="vf"><button class="btn btn-primary" type="submit">Salvar margem</button></footer></form></dialog>' +
      '<dialog id="dW" aria-labelledby="dWt"><form id="fW" novalidate><header><h2 id="dWt">Pedir saque</h2><button class="x" type="button" data-close aria-label="Fechar">×</button></header><div class="dbody"><div class="dm"></div><div class="field"><label for="wa">Valor em R$</label><input class="input" id="wa" inputmode="decimal" maxlength="14"><span class="hint" id="wh"></span></div><p class="muted" id="wk"></p></div><footer><button class="btn btn-primary" type="submit">Pedir saque</button></footer></form></dialog>';
    $$('[data-tab]').forEach((b) => b.addEventListener('click', () => { go(b.dataset.tab); window.scrollTo(0, 0); }));
    app.removeEventListener('click', onClick); app.addEventListener('click', onClick);
    $$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
    maskPhone('#lp');
    const send = (f, fn) => $(f).addEventListener('submit', async (e) => {
      e.preventDefault(); const b = $('button[type=submit]', e.target), m = $('.dm', e.target); b.disabled = true; m.innerHTML = '';
      try { const t = await fn(); e.target.closest('dialog').close(); toast(t); await refresh(true); } catch (err) { m.innerHTML = bad(err.message); m.scrollIntoView({ block: 'center' }); }
      b.disabled = false;
    });
    const val = (id) => { const c = Pay.cents($(id).value); if (Number.isNaN(c)) throw new Error('Valor inválido. Use o formato 1.500,00.'); return c || 0; };
    send('#fL', async () => { await rpc('partner_lead_create', { p_name: $('#ln').value, p_phone: $('#lp').value, p_kind: $('input[name=lk]:checked').value, p_notes: $('#lo').value, p_margin: val('#lm') }); return 'Indicação enviada'; });
    send('#fV', async () => { await rpc('partner_lead_margin', { p_lead: $('#fV').dataset.id, p_margin: val('#vm') }); return 'Margem salva'; });
    send('#fW', async () => { await rpc('partner_withdraw', { p_amount: val('#wa') }); return 'Saque solicitado'; });
  }

  function onClick(e) {
    const c = e.target.closest('[data-close]'); if (c) return c.closest('dialog').close();
    const b = e.target.closest('[data-do]'); if (!b) return;
    const a = b.dataset.do;
    if (a === 'lead') { $('#fL').reset(); $('#fL .dm').innerHTML = ''; $('#dL').showModal(); }
    else if (a === 'saque') {
      if (!P.pix_key) { toast('Cadastre sua chave Pix para sacar'); go('perfil'); $('#px').focus(); return; }
      $('#fW .dm').innerHTML = ''; $('#wa').value = Pay.centsInput(D.bal.available); $('#wh').textContent = 'Disponível: ' + money(D.bal.available); $('#wk').textContent = 'Enviado para a chave Pix ' + P.pix_key + '.'; $('#dW').showModal();
    }
    else if (a === 'link') copy(link());
    else if (a === 'share') { if (navigator.share) navigator.share({ title: 'Branapi Cloud', url: link() }).catch(() => {}); else window.open('https://wa.me/?text=' + encodeURIComponent('Conheça os servidores da Branapi: ' + link()), '_blank', 'noopener'); }
    else if (a === 'ver') openLead(D.leads.find((l) => l.id === b.dataset.id));
    else if (a === 'w') { wtab = b.dataset.w; draw(); }
    else if (a === 'go') { go(b.dataset.to); window.scrollTo(0, 0); }
    else if (a === 'sair') exit();
  }
  const link = () => location.origin + '/hospedagem/?ref=' + P.code;

  function openLead(l) {
    if (!l) return;
    const c = D.coms.find((x) => x.lead_id === l.id), open = !['won', 'lost'].includes(l.status);
    $('#vt').textContent = l.client_name; $('#fV').dataset.id = l.id; $('#fV .dm').innerHTML = ''; $('#vf').hidden = !open;
    $('#vb').innerHTML = '<p style="margin-bottom:16px">' + tag(LEAD, l.status) + '</p><dl class="kv" style="grid-template-columns:1fr 1fr;margin-bottom:18px"><div><dt>Precisa de</dt><dd>' + KIND[l.kind] + '</dd></div><div><dt>WhatsApp</dt><dd>' + esc(l.client_phone) + '</dd></div><div><dt>Enviada em</dt><dd>' + fmtDate(l.created_at) + '</dd></div>' +
      (l.price_cents ? '<div><dt>Preço da Branapi</dt><dd>' + money(l.price_cents) + '</dd></div>' : '') + (c && c.status !== 'cancelled' ? '<div><dt>Você recebe</dt><dd>' + money(c.amount_cents) + '</dd></div>' : '') + '</dl>' + (l.notes ? '<p class="muted" style="margin-bottom:18px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(l.notes) + '</p>' : '') +
      (open ? '<div class="field"><label for="vm">Sua margem em R$</label><input class="input" id="vm" inputmode="decimal" maxlength="14" placeholder="0,00" value="' + Pay.centsInput(l.margin_cents) + '"></div>' : l.margin_cents ? '<p>Sua margem: <b>' + money(l.margin_cents) + '</b></p>' : '');
    $('#dV').showModal();
  }

  const none = (t, d) => '<div class="pa-none"><b>' + t + '</b>' + d + '</div>';
  const leadList = (ls) => ls.length ? '<ul class="pa-list">' + ls.map((l) => '<li><button type="button" data-do="ver" data-id="' + esc(l.id) + '"><span><b>' + esc(l.client_name) + '</b><small>' + KIND[l.kind] + ' · ' + fmtDate(l.created_at) + '</small></span>' + tag(LEAD, l.status) + '</button></li>').join('') + '</ul>' : none('Nenhuma indicação ainda', 'Envie o primeiro contato e acompanhe por aqui.');
  const card = (full) => '<section class="pa-money"><small>Liberado para saque</small><b>' + money(Math.max(0, D.bal.available)) + '</b><button class="btn btn-primary" type="button" data-do="saque"' + (D.bal.available > 0 ? '' : ' disabled') + '>Pedir saque</button><dl><div><dt>Pendente</dt><dd>' + money(D.bal.pending) + '</dd></div><div><dt>' + (full ? 'Saque pedido' : 'Já recebido') + '</dt><dd>' + money(full ? D.bal.requested : D.bal.paid) + '</dd></div><div><dt>' + (full ? 'Já recebido' : 'Indicações') + '</dt><dd>' + (full ? money(D.bal.paid) : D.leads.length) + '</dd></div></dl></section>';

  function draw() {
    $$('[data-tab]').forEach((b) => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    const m = $('#main'), add = '<button class="btn btn-primary" type="button" data-do="lead">Nova indicação</button>';
    if (tab === 'inicio') m.innerHTML = '<div class="pa-head"><h1>Olá, ' + esc(P.name.split(' ')[0]) + '</h1>' + add + '</div>' + card(false) +
      '<section class="pa-box"><h2>Seu link de servidores</h2><div class="in"><p class="muted">Quem contratar por ele em até 60 dias gera ' + pct(P.commission_pct) + ' de comissão para você.</p><div class="pa-link"><input class="input" readonly aria-label="Seu link" value="' + esc(link()) + '"><button class="btn" type="button" data-do="link">Copiar</button></div><button class="btn btn-block" style="margin-top:10px" type="button" data-do="share">Compartilhar</button></div></section>' +
      '<section class="pa-box"><h2 style="padding-bottom:12px">Últimas indicações</h2>' + leadList(D.leads.slice(0, 4)) + (D.leads.length > 4 ? '<div class="in"><button class="link" type="button" data-do="go" data-to="indicacoes">Ver todas</button></div>' : '') + '</section>';
    else if (tab === 'indicacoes') m.innerHTML = '<div class="pa-head"><h1>Indicações</h1>' + add + '</div><section class="pa-box">' + leadList(D.leads) + '</section>';
    else if (tab === 'carteira') {
      const seg = (k, t) => '<button type="button" data-do="w" data-w="' + k + '" aria-pressed="' + (wtab === k) + '">' + t + '</button>';
      const list = wtab === 'coms'
        ? (D.coms.length ? '<ul class="pa-list">' + D.coms.map((c) => '<li><div><span><b>' + esc(c.description) + '</b><small>' + fmtDate(c.created_at) + ' · ' + pct(c.pct) + ' de ' + money(c.base_cents) + (c.margin_cents ? ' + margem de ' + money(c.margin_cents) : '') + '</small></span><span class="r"><b>' + money(c.amount_cents) + '</b>' + tag(COM, c.status) + '</span></div></li>').join('') + '</ul>' : none('Nenhuma comissão ainda', 'Ela aparece aqui quando uma venda fecha.'))
        : (D.wds.length ? '<ul class="pa-list">' + D.wds.map((w) => '<li><div><span><b>' + fmtDate(w.created_at) + '</b><small>Pix ' + esc(w.pix_key) + (w.admin_note ? '. ' + esc(w.admin_note) : '') + '</small></span><span class="r"><b>' + money(w.amount_cents) + '</b>' + tag(WD, w.status) + '</span></div></li>').join('') + '</ul>' : none('Nenhum saque ainda', 'Peça quando tiver saldo liberado.'));
      m.innerHTML = '<h1>Carteira</h1>' + card(true) + '<div class="pa-seg">' + seg('coms', 'Comissões') + seg('wds', 'Saques') + '</div><section class="pa-box">' + list + '</section>';
    } else {
      m.innerHTML = '<h1>Perfil</h1><section class="pa-box"><div class="in"><div id="pm"></div><form id="fP" novalidate>' +
        '<div class="field"><label for="px">Chave Pix para receber</label><input class="input" id="px" maxlength="77" autocomplete="off" autocapitalize="none" value="' + esc(P.pix_key || '') + '"></div>' +
        '<div class="field"><label for="pp">WhatsApp</label><input class="input" id="pp" type="tel" maxlength="20" value="' + esc(Pay.phone(P.phone)) + '"></div>' +
        '<div class="field"><label for="pc">Empresa</label><input class="input" id="pc" maxlength="160" value="' + esc(P.company || '') + '"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">Salvar</button></form></div></section>' +
        '<section class="pa-box"><ul class="pa-list"><li><div><span>Nome</span><b>' + esc(P.name) + '</b></div></li><li><div><span>E-mail</span><b>' + esc(me.email) + '</b></div></li><li><div><span>Instagram</span><b>@' + esc(P.instagram) + '</b></div></li><li><div><span>Sua comissão</span><b>' + pct(P.commission_pct) + '</b></div></li></ul></section>' +
        '<div class="actions"><a class="btn" href="/cloud/conta/">Trocar senha</a><button class="btn" type="button" data-do="sair">Sair</button></div>';
      maskPhone('#pp');
      $('#fP').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await rpc('partner_update', { p_phone: $('#pp').value, p_company: $('#pc').value, p_pix: $('#px').value }); P = await partner(); $('#pm').innerHTML = ''; toast('Perfil salvo'); }
        catch (err) { $('#pm').innerHTML = bad(err.message); }
      });
    }
  }
  function go(t) { tab = NAV.some((n) => n[0] === t) ? t : 'inicio'; history.replaceState(null, '', '#' + tab); draw(); }
  async function refresh(force) {
    const p = await partner();
    if (!p || p.status !== 'approved') return start();
    P = p; await data();
    const now = JSON.stringify([D, P]);
    if (force || (now !== shown && tab !== 'perfil' && !$('dialog[open]'))) { shown = now; draw(); }
  }
  async function start() {
    P = await partner();
    if (!P) return applyForm();
    if (P.status !== 'approved') return stateScreen();
    await data(); shown = JSON.stringify([D, P]); shell(); go(location.hash.slice(1));
  }
  try { await start(); } catch (e) { one('<div style="margin-top:24px">' + bad(e.message) + '</div>'); }
  setInterval(async () => {
    if (document.hidden || !P) return;
    try { if (P.status === 'approved') await refresh(); else if (P.status === 'pending' && (await partner()).status !== 'pending') await start(); } catch (e) {}
  }, 20000);
})();
