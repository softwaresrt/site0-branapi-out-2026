/* Administração: pedidos, cupons e parceiros. A página do admin chama Sales.init e Sales.draw. */
(function () {
  'use strict';
  const { esc, $, $$, rest, toast, fmtDate, fmtDateTime } = Cloud, { money } = Pay;
  const rpc = (fn, body) => rest('rpc/' + fn, { method: 'POST', body: body || {} });
  const tag = (m, k) => '<span class="badge ' + m[k][0] + '">' + m[k][1] + '</span>';
  const ORDER = { pending: ['b-warn', 'Aguardando pagamento'], late: ['b-off', 'Vencido'], reported: ['b-info', 'Cliente disse que pagou'], paid: ['b-ok', 'Pago'], cancelled: ['b-off', 'Cancelado'] };
  const PART = { pending: ['b-warn', 'Em análise'], approved: ['b-ok', 'Aprovado'], rejected: ['b-off', 'Recusado'], suspended: ['b-bad', 'Pausado'] };
  const LEAD = { new: ['b-warn', 'Nova'], contact: ['b-info', 'Em contato'], proposal: ['b-info', 'Proposta enviada'], won: ['b-ok', 'Vendida'], lost: ['b-off', 'Não fechou'] };
  const COM = { pending: ['b-warn', 'Pendente'], released: ['b-ok', 'Liberada'], cancelled: ['b-off', 'Cancelada'] };
  const WD = { requested: ['b-warn', 'Solicitado'], paid: ['b-ok', 'Pago'], rejected: ['b-bad', 'Recusado'] };
  const KIND = { software: 'Sistema', site: 'Site', app: 'Aplicativo', servidor: 'Servidor', outro: 'Outro' };
  const PROF = { indicacao: 'Indicação', representante: 'Representante', agencia: 'Agência' };
  let ctx, D = { orders: [], coupons: [], partners: [], leads: [], coms: [], wds: [], pix: {} }, sub = 'partners', failed = '';
  const P = (id) => D.partners.find((p) => p.user_id === id) || { name: '—' };
  const ost = (o) => o.status === 'pending' && new Date(o.expires_at) <= new Date() ? 'late' : o.status;
  const cst = (c) => !c.active ? ['b-off', 'Desligado'] : c.expires_at && new Date(c.expires_at) <= new Date() ? ['b-bad', 'Expirado'] : new Date(c.starts_at) > new Date() ? ['b-info', 'Agendado'] : c.max_uses && c.uses >= c.max_uses ? ['b-off', 'Esgotado'] : ['b-ok', 'Ativo'];
  const localDt = (d) => { const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

  async function load() {
    try {
      const all = '?select=*&order=created_at.desc&limit=1000';
      const [orders, coupons, partners, leads, coms, wds, pix] = await Promise.all([rest('cloud_orders' + all), rpc('admin_coupons'), rest('cloud_partners' + all), rest('partner_leads' + all), rest('partner_commissions' + all), rest('partner_withdrawals' + all), rest('cloud_payment_settings?select=*')]);
      D = { orders, coupons, partners, leads, coms, wds, pix: pix[0] || {} }; failed = '';
    } catch (e) { failed = e.message; }
    const n = { orders: D.orders.filter((o) => o.status === 'reported').length, partners: D.partners.filter((p) => p.status === 'pending').length + D.leads.filter((l) => l.status === 'new').length + D.wds.filter((w) => w.status === 'requested').length };
    Object.keys(n).forEach((k) => { const b = $('#cnt-' + k); if (b) { b.textContent = n[k]; b.hidden = !n[k]; } });
  }
  const busy = () => $$('dialog[data-sales]').some((d) => d.open);

  const table = (heads, rows, t, d) => rows.length ? '<div class="panel"><div class="tw"><table class="t"><thead><tr>' + heads.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div></div>' : '<div class="panel"><div class="empty"><h3>' + t + '</h3><p>' + d + '</p></div></div>';
  const btn = (a, id, t, cls) => '<button type="button" class="btn btn-sm ' + (cls || '') + '" data-v="' + a + '" data-id="' + esc(id) + '">' + t + '</button>';
  const wa = (phone, t) => '<a class="link" target="_blank" rel="noopener noreferrer" href="' + esc(Pay.waOf(phone)) + '">' + esc(t || phone) + '</a>';

  function draw(tab, term, el) {
    const t = term.toLowerCase(), has = (...x) => !t || x.join(' ').toLowerCase().includes(t);
    if (failed) { el.innerHTML = '<div class="alert alert-bad">' + esc(failed) + '</div>'; return; }
    if (tab === 'orders') {
      el.innerHTML = '<div class="toolbar"><button type="button" class="btn" data-v="pix">' + (D.pix.pix_key ? 'Chave Pix: ' + esc(D.pix.pix_key) : 'Cadastrar chave Pix') + '</button></div>' +
        (D.pix.pix_key ? '' : '<div class="alert alert-warn">Nenhuma chave Pix cadastrada. Por enquanto o cliente paga pelo WhatsApp.</div>') +
        table(['Pedido', 'Cliente', 'Valor', 'Situação', ''], D.orders.filter((o) => has(o.number, o.customer_name, o.customer_email, o.plan_name, o.coupon_code)).map((o) => {
          const s = ost(o), pt = o.partner_id ? P(o.partner_id).name : '';
          return '<tr><td class="first"><b>' + o.number + ' · ' + esc(o.plan_name) + '</b><small>' + (o.cycle === 'yearly' ? 'Anual' : 'Mensal') + (o.extra_security ? ' · com segurança extra' : '') + (o.server_name ? ' · upgrade de ' + esc(o.server_name) : '') + ' · ' + fmtDateTime(o.created_at) + (pt ? ' · parceiro ' + esc(pt) : '') + '</small></td>' +
            '<td data-l="Cliente"><span>' + esc(o.customer_name) + '<small>' + esc(o.customer_email) + '</small><small>' + Pay.doc(o.customer_document) + ' · ' + wa(o.customer_phone) + '</small></span></td>' +
            '<td data-l="Valor" class="num"><span>' + money(o.total_cents) + (o.discount_cents ? '<small>Cupom ' + esc(o.coupon_code) + ': -' + money(o.discount_cents) + '</small>' : '') + '</span></td><td data-l="Situação">' + tag(ORDER, s) + '</td><td class="act">' +
            (o.status === 'paid' ? btn('server', o.id, o.server_id ? 'Aplicar upgrade' : 'Liberar servidor', 'btn-primary') : btn('paid', o.id, 'Confirmar pagamento', 'btn-primary')) + (o.status !== 'cancelled' ? btn('cancel', o.id, 'Cancelar', 'btn-danger') : '') + '</td></tr>';
        }), 'Nenhum pedido', 'Os pedidos do checkout aparecem aqui.');
    } else if (tab === 'coupons') {
      el.innerHTML = '<div class="toolbar"><button type="button" class="btn btn-primary" data-v="newCp">Novo cupom</button></div>' + table(['Cupom', 'Desconto', 'Usos', 'Validade', 'Situação', ''], D.coupons.filter((c) => has(c.code)).map((c) => {
        const s = cst(c);
        return '<tr><td class="first"><b class="mono">' + esc(c.code) + '</b><small>' + (c.once_per_user ? 'Uma vez por cliente' : 'Pode repetir') + '</small></td><td data-l="Desconto" class="num">' + (c.kind === 'percent' ? c.value + '%' : money(c.value)) + '</td><td data-l="Usos" class="num">' + c.uses + (c.max_uses ? ' de ' + c.max_uses : ' · sem limite') + '</td><td data-l="Validade">' + (c.expires_at ? fmtDateTime(c.expires_at) : 'Não expira') + '</td><td data-l="Situação"><span class="badge ' + s[0] + '">' + s[1] + '</span></td><td class="act">' + btn('editCp', c.id, 'Editar') + btn('togCp', c.id, c.active ? 'Desligar' : 'Ligar') + '</td></tr>';
      }), 'Nenhum cupom', 'Crie um cupom com validade e limite de usos.');
    } else {
      const cnt = (k, n) => n ? '<span class="nbadge" style="margin-left:6px">' + n + '</span>' : '';
      const seg = [['partners', 'Parceiros', D.partners.filter((p) => p.status === 'pending').length], ['leads', 'Indicações', D.leads.filter((l) => l.status === 'new').length], ['coms', 'Comissões', 0], ['wds', 'Saques', D.wds.filter((w) => w.status === 'requested').length]];
      let h = '<div class="cycle-tabs" role="group" aria-label="Parceiros" style="max-width:100%;overflow-x:auto">' + seg.map((s) => '<button type="button" data-v="sub" data-id="' + s[0] + '" aria-pressed="' + (sub === s[0]) + '">' + s[1] + cnt(s[0], s[2]) + '</button>').join('') + '</div>';
      if (sub === 'partners') h += table(['Parceiro', 'Contato', 'Tipo', 'Comissão', 'Situação', ''], D.partners.filter((p) => has(p.name, p.email, p.instagram, p.company)).map((p) => '<tr><td class="first"><b>' + esc(p.name) + '</b><small>' + (p.company ? esc(p.company) + ' · ' : '') + fmtDate(p.created_at) + '</small></td><td data-l="Contato"><span><a class="link" target="_blank" rel="noopener noreferrer" href="https://www.instagram.com/' + encodeURIComponent(p.instagram) + '/">@' + esc(p.instagram) + '</a><small>' + wa(p.phone) + '</small></span></td><td data-l="Tipo">' + PROF[p.profile] + '</td><td data-l="Comissão" class="num">' + Number(p.commission_pct).toLocaleString('pt-BR') + '%</td><td data-l="Situação">' + tag(PART, p.status) + '</td><td class="act">' + btn('part', p.user_id, p.status === 'pending' ? 'Analisar' : 'Editar', p.status === 'pending' ? 'btn-primary' : '') + '</td></tr>'), 'Nenhum parceiro', 'As solicitações enviadas em branapi.com/parceiros aparecem aqui.');
      if (sub === 'leads') h += table(['Cliente indicado', 'Parceiro', 'Preço', 'Margem', 'Situação', ''], D.leads.filter((l) => has(l.client_name, l.client_phone, P(l.partner_id).name)).map((l) => '<tr><td class="first"><b>' + esc(l.client_name) + '</b><small>' + KIND[l.kind] + ' · ' + wa(l.client_phone) + ' · ' + fmtDate(l.created_at) + '</small></td><td data-l="Parceiro">' + esc(P(l.partner_id).name) + '</td><td data-l="Preço" class="num">' + (l.price_cents ? money(l.price_cents) : '—') + '</td><td data-l="Margem" class="num">' + (l.margin_cents ? money(l.margin_cents) : '—') + '</td><td data-l="Situação">' + tag(LEAD, l.status) + '</td><td class="act">' + btn('lead', l.id, 'Atualizar') + '</td></tr>'), 'Nenhuma indicação', 'Os clientes enviados pelos parceiros aparecem aqui.');
      if (sub === 'coms') h += table(['Venda', 'Parceiro', 'Comissão', 'Situação', ''], D.coms.filter((c) => has(c.description, P(c.partner_id).name)).map((c) => '<tr><td class="first"><b>' + esc(c.description) + '</b><small>' + fmtDate(c.created_at) + ' · ' + Number(c.pct).toLocaleString('pt-BR') + '% de ' + money(c.base_cents) + (c.margin_cents ? ' + margem de ' + money(c.margin_cents) : '') + '</small></td><td data-l="Parceiro">' + esc(P(c.partner_id).name) + '</td><td data-l="Comissão" class="num"><b>' + money(c.amount_cents) + '</b></td><td data-l="Situação">' + tag(COM, c.status) + '</td><td class="act">' + (c.status === 'pending' ? btn('rel', c.id, 'Liberar para saque', 'btn-primary') : '') + (c.status !== 'cancelled' ? btn('canC', c.id, 'Cancelar', 'btn-danger') : '') + '</td></tr>'), 'Nenhuma comissão', 'Ela é criada quando uma venda de parceiro fecha.');
      if (sub === 'wds') h += table(['Parceiro', 'Valor', 'Chave Pix', 'Situação', ''], D.wds.filter((w) => has(P(w.partner_id).name, w.pix_key)).map((w) => '<tr><td class="first"><b>' + esc(P(w.partner_id).name) + '</b><small>' + fmtDateTime(w.created_at) + '</small></td><td data-l="Valor" class="num"><b>' + money(w.amount_cents) + '</b></td><td data-l="Chave Pix" style="overflow-wrap:anywhere">' + esc(w.pix_key) + '</td><td data-l="Situação">' + tag(WD, w.status) + '</td><td class="act">' + (w.status === 'requested' ? btn('cpPix', w.id, 'Copiar chave') + btn('payW', w.id, 'Marcar como pago', 'btn-primary') + btn('rejW', w.id, 'Recusar', 'btn-danger') : '') + '</td></tr>'), 'Nenhum saque', 'Os pedidos de saque dos parceiros aparecem aqui.');
      el.innerHTML = h;
    }
  }

  /* ---------- janelas ---------- */
  function modal(title, body, action, fn) {
    const d = document.createElement('dialog'); d.dataset.sales = '1';
    d.innerHTML = '<form novalidate><header><h2>' + esc(title) + '</h2><button class="x" type="button" data-close aria-label="Fechar">×</button></header><div class="dbody"><div class="dm"></div>' + body + '</div><footer><button class="btn" type="button" data-close>Cancelar</button><button class="btn btn-primary" type="submit">' + action + '</button></footer></form>';
    document.body.appendChild(d); d.addEventListener('close', () => d.remove());
    $('form', d).addEventListener('submit', async (e) => {
      e.preventDefault(); const b = $('button[type=submit]', d); b.disabled = true;
      try { await fn((n) => $('[name=' + n + ']', d)); d.close(); toast('Salvo'); await again(); }
      catch (err) { $('.dm', d).innerHTML = '<div class="alert alert-bad" role="alert">' + esc(err.message) + '</div>'; $('.dbody', d).scrollTop = 0; b.disabled = false; }
    });
    d.showModal(); return d;
  }
  const fld = (n, label, attrs, val, hint) => '<div class="field"><label for="v_' + n + '">' + label + '</label><input class="input" id="v_' + n + '" name="' + n + '" ' + (attrs || '') + ' value="' + esc(val == null ? '' : val) + '">' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</div>';
  const sel = (n, label, opts, val) => '<div class="field"><label for="v_' + n + '">' + label + '</label><select class="input" id="v_' + n + '" name="' + n + '">' + opts.map((o) => '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>';
  const cents = (el, req) => { const c = Pay.cents(el.value); if (Number.isNaN(c) || (req && !c)) throw new Error('Valor inválido. Use o formato 1.500,00.'); return c; };
  async function again() { await load(); ctx.redraw(); }

  function couponForm(c) {
    const d = modal(c ? 'Editar cupom' : 'Novo cupom',
      fld('code', 'Código', 'maxlength="32" autocomplete="off" style="text-transform:uppercase"' + (c && c.uses ? ' readonly' : ''), c && c.code, 'Letras, números, hífen ou sublinhado.') +
      '<div class="grid2">' + sel('kind', 'Tipo de desconto', [['percent', 'Porcentagem (%)'], ['fixed', 'Valor fixo (R$)']], c && c.kind) + fld('value', 'Desconto', 'inputmode="decimal" maxlength="12"', c && (c.kind === 'percent' ? c.value : Pay.centsInput(c.value))) + '</div>' +
      '<div class="grid2">' + fld('max', 'Quantidade de usos', 'type="number" min="1" step="1"', c && c.max_uses, 'Vazio: sem limite.') + sel('once', 'Uso por cliente', [['1', 'Uma vez'], ['0', 'Pode repetir']], c && !c.once_per_user ? '0' : '1') + '</div>' +
      '<div class="grid2">' + fld('start', 'Começa em', 'type="datetime-local"', localDt(c ? c.starts_at : Date.now())) + fld('end', 'Expira em', 'type="datetime-local"', c && c.expires_at ? localDt(c.expires_at) : '', 'Vazio: não expira.') + '</div>' +
      '<div class="muted" style="font-size:13px">Expirar em: ' + [['1', '1 hora'], ['24', '1 dia'], ['168', '7 dias'], ['720', '30 dias']].map((x) => '<button type="button" class="link" data-h="' + x[0] + '">' + x[1] + '</button>').join(' · ') + '</div>', c ? 'Salvar' : 'Criar cupom',
      async (g) => {
        const code = g('code').value.trim().toUpperCase(), kind = g('kind').value;
        if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new Error('O código precisa ter de 3 a 32 letras ou números, sem espaço.');
        let value;
        if (kind === 'percent') { value = Number(g('value').value.replace('%', '').trim()); if (!Number.isInteger(value) || value < 1 || value > 100) throw new Error('A porcentagem vai de 1 a 100, sem casas decimais.'); } else value = cents(g('value'), true);
        const max = g('max').value ? Number(g('max').value) : null;
        if (max !== null && (!Number.isInteger(max) || max < 1)) throw new Error('Quantidade de usos inválida.');
        const start = g('start').value ? new Date(g('start').value) : new Date(), end = g('end').value ? new Date(g('end').value) : null;
        if (end && end <= start) throw new Error('A expiração precisa ser depois do início.');
        const body = { code, kind, value, max_uses: max, once_per_user: g('once').value === '1', starts_at: start.toISOString(), expires_at: end && end.toISOString() };
        try { await rest('cloud_coupons' + (c ? '?id=eq.' + c.id : ''), { method: c ? 'PATCH' : 'POST', headers: { Prefer: 'return=minimal' }, body }); }
        catch (e) { throw new Error(/duplicate/i.test(e.message) ? 'Já existe um cupom com esse código.' : e.message); }
      });
    d.addEventListener('click', (e) => { const h = e.target.closest('[data-h]'); if (h) $('[name=end]', d).value = localDt(Date.now() + Number(h.dataset.h) * 3600000); });
  }

  const ACT = {
    pix: () => modal('Receber por Pix', '<p class="muted" style="margin-bottom:16px">Confira a chave com atenção: é para ela que os clientes vão pagar.</p>' + fld('key', 'Chave Pix', 'maxlength="77" autocomplete="off" autocapitalize="none"', D.pix.pix_key, 'Celular no formato +5562999999999. CPF e CNPJ só com números. Vazio: o cliente paga pelo WhatsApp.') + '<div class="grid2">' + fld('name', 'Nome do titular', 'maxlength="25"', D.pix.pix_name) + fld('city', 'Cidade', 'maxlength="15"', D.pix.pix_city) + '</div>', 'Salvar', async (g) => {
      const k = g('key').value.trim(); if (k && /\s/.test(k)) throw new Error('A chave Pix não pode ter espaços.');
      if (k && (!g('name').value.trim() || !g('city').value.trim())) throw new Error('Informe o nome do titular e a cidade.');
      await rest('cloud_payment_settings?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { pix_key: k || null, pix_name: g('name').value.trim() || null, pix_city: g('city').value.trim() || null, updated_at: new Date().toISOString() } });
    }),
    paid: async (id) => { const o = D.orders.find((x) => x.id === id); if (confirm('Confirmar que o pagamento de ' + money(o.total_cents) + ' do pedido ' + o.number + ' caiu na conta?')) { await rpc('admin_order_set', { p_order: id, p_status: 'paid' }); toast('Pagamento confirmado'); await again(); } },
    cancel: async (id) => { const o = D.orders.find((x) => x.id === id); if (confirm('Cancelar o pedido ' + o.number + '?' + (o.partner_id && o.status === 'paid' ? ' A comissão do parceiro também será cancelada.' : ''))) { await rpc('admin_order_set', { p_order: id, p_status: 'cancelled' }); await again(); } },
    server: (id) => ctx.openServer(D.orders.find((x) => x.id === id)),
    newCp: () => couponForm(null),
    editCp: (id) => couponForm(D.coupons.find((c) => c.id === id)),
    togCp: async (id) => { const c = D.coupons.find((x) => x.id === id); await rest('cloud_coupons?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { active: !c.active } }); await again(); },
    sub: (id) => { sub = id; ctx.redraw(); },
    part: (id) => { const p = P(id); modal(p.name, '<dl class="kv" style="grid-template-columns:1fr 1fr;margin-bottom:18px"><div><dt>Instagram</dt><dd>@' + esc(p.instagram) + '</dd></div><div><dt>Tipo</dt><dd>' + PROF[p.profile] + '</dd></div><div><dt>E-mail</dt><dd>' + esc(p.email || '—') + '</dd></div><div><dt>WhatsApp</dt><dd>' + wa(p.phone) + '</dd></div></dl>' + (p.about ? '<p class="secret" style="border-style:solid">' + esc(p.about) + '</p>' : '') +
      '<div class="grid2">' + sel('status', 'Situação', [['approved', 'Aprovado'], ['rejected', 'Recusado'], ['suspended', 'Pausado']], p.status === 'pending' ? 'approved' : p.status) + fld('pct', 'Comissão (%)', 'type="number" min="0" max="30" step="0.5"', p.commission_pct, 'Até 30%. Vale para as próximas vendas.') + '</div>' + fld('note', 'Mensagem para o parceiro (opcional)', 'maxlength="500"', p.admin_note, 'Aparece para ele se for recusado ou pausado.'), 'Salvar',
      (g) => rpc('admin_partner_set', { p_partner: id, p_status: g('status').value, p_pct: Number(g('pct').value), p_note: g('note').value })); },
    lead: (id) => { const l = D.leads.find((x) => x.id === id); modal(l.client_name, (l.notes ? '<p class="secret" style="border-style:solid">' + esc(l.notes) + '</p>' : '') + sel('status', 'Situação', Object.keys(LEAD).map((k) => [k, LEAD[k][1]]), l.status) + '<div class="grid2">' + fld('price', 'Preço da Branapi (R$)', 'inputmode="decimal" maxlength="14"', Pay.centsInput(l.price_cents), 'Sem a margem. Obrigatório quando vendida.') + fld('margin', 'Margem do parceiro (R$)', 'inputmode="decimal" maxlength="14"', Pay.centsInput(l.margin_cents), 'Vai inteira para o parceiro.') + '</div><p class="muted">Ao marcar como vendida, a comissão entra como pendente. Libere em Comissões quando o cliente pagar.</p>', 'Salvar',
      (g) => rpc('admin_lead_set', { p_lead: id, p_status: g('status').value, p_price: cents(g('price')), p_margin: cents(g('margin')) || 0 })); },
    rel: async (id) => { const c = D.coms.find((x) => x.id === id); if (confirm('Liberar ' + money(c.amount_cents) + ' para ' + P(c.partner_id).name + ' sacar? Faça isso depois que o cliente pagar.')) { await rpc('admin_commission_set', { p_id: id, p_status: 'released' }); await again(); } },
    canC: async (id) => { if (confirm('Cancelar esta comissão?')) { await rpc('admin_commission_set', { p_id: id, p_status: 'cancelled' }); await again(); } },
    cpPix: (id) => Cloud.copy(D.wds.find((w) => w.id === id).pix_key),
    payW: async (id) => { const w = D.wds.find((x) => x.id === id); if (confirm('Você já enviou ' + money(w.amount_cents) + ' para ' + P(w.partner_id).name + '?')) { await rpc('admin_withdrawal_set', { p_id: id, p_status: 'paid', p_note: '' }); await again(); } },
    rejW: (id) => modal('Recusar saque', fld('note', 'Motivo', 'maxlength="500"', '', 'O parceiro vê o motivo e o valor volta para o saldo.'), 'Recusar saque', (g) => rpc('admin_withdrawal_set', { p_id: id, p_status: 'rejected', p_note: g('note').value }))
  };
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-v]'); if (!b || !ctx) return;
    try { await ACT[b.dataset.v](b.dataset.id); } catch (err) { toast(err.message); }
  });
  window.Sales = { init: (c) => { ctx = c; }, load, draw, busy, tabs: ['orders', 'coupons', 'partners'] };
})();
