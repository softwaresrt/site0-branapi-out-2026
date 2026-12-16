/* BRANAPI GESTÃO — aplicação (rotas, páginas, CRUD). */
(function () {
  'use strict';
  const { icon, esc, $, $$, money, moneyShort, pct, MES, MES_LONGO, pd, date, today, addMonths, round2, sum, initials, num, toast, modal, confirmBox, field, formData, required, bindTips, barChart, donut } = UI;
  const api = GApi;

  /* ======================= constantes ======================= */
  const PST = {
    em_andamento: ['Em andamento', 'b-lime'], futuro: ['Futuro', 'b-info'], pausado: ['Pausado', 'b-warn'],
    finalizado: ['Finalizado', 'b-ok'], encerrado: ['Encerrado', 'b-gray'],
  };
  const PSTCOLOR = { em_andamento: '#9bd31c', futuro: '#2f80ed', pausado: '#f29f4b', finalizado: '#0f1214', encerrado: '#c3c8cf' };
  const PTIPO = { projeto: 'Projeto', upgrade: 'Upgrade / escopo', recorrente: 'Recorrente', sistema_pronto: 'Sistema pronto' };
  const LST = { pago: ['Pago', 'b-ok'], pendente: ['Pendente', 'b-warn'], atrasado: ['Atrasado', 'b-bad'], cancelado: ['Cancelado', 'b-gray'] };
  const LCAT = { entrada: 'Entrada', parcela: 'Parcela', avista: 'À vista', mensalidade: 'Mensalidade', avulso: 'Avulso', os: 'Ordem de serviço', taxas: 'Taxas de cartão', fixas: 'Despesas fixas', custo_dev: 'Pagamento de dev', infra: 'Infraestrutura', ferramentas: 'Ferramentas', impostos: 'Impostos', outros: 'Outros' };
  const OSST = { rascunho: ['Rascunho', 'b-gray'], emitida: ['Emitida', 'b-info'], aprovada: ['Aprovada', 'b-violet'], faturada: ['Faturada', 'b-ok'], cancelada: ['Cancelada', 'b-bad'] };
  const opts = (map, withAll) => (withAll ? [{ value: '', label: withAll }] : []).concat(Object.keys(map).map((k) => ({ value: k, label: Array.isArray(map[k]) ? map[k][0] : map[k] })));
  const badge = (map, k) => { const m = map[k] || [k, 'b-gray']; return '<span class="badge ' + m[1] + '">' + esc(m[0]) + '</span>'; };

  /* ======================= estado ======================= */
  const S = { cli: [], dev: [], prj: [], eq: [], lan: [], os: [], osi: [], arq: [], op: [], loaded: false };
  const ME = { admin: false, perms: new Set(), nome: '' };
  const can = (k) => ME.admin || ME.perms.has(k);
  const PERM_LABEL = { dashboard: 'Visão geral', crm: 'CRM', projetos: 'Projetos', clientes: 'Clientes', devs: 'Desenvolvedores', os: 'Ordens de serviço', financeiro: 'Financeiro', usuarios: 'Usuários e permissões' };
  async function loadMe() {
    const r = await api.rpc('gestao_minhas_permissoes', {});
    ME.admin = !!(r && r.admin); ME.perms = new Set((r && r.permissoes) || []); ME.nome = (r && r.nome) || '';
  }
  const ui = JSON.parse(localStorage.getItem('branapi_gestao_ui') || '{}');
  const saveUi = () => localStorage.setItem('branapi_gestao_ui', JSON.stringify(ui));
  if (!ui.year) ui.year = String(new Date().getFullYear());

  async function loadAll() {
    const any = (...ks) => ks.some(can);
    const L = (ok, t, q) => (ok ? api.list(t, q) : Promise.resolve([]));
    const [cli, dev, prj, eq, lan, os, osi, arq, op] = await Promise.all([
      L(any('dashboard', 'crm', 'projetos', 'clientes', 'os', 'financeiro'), 'gestao_clientes', 'select=*&order=nome.asc'),
      L(any('dashboard', 'projetos', 'devs', 'os', 'financeiro'), 'gestao_desenvolvedores', 'select=*&order=nome.asc'),
      L(any('dashboard', 'crm', 'projetos', 'clientes', 'devs', 'os', 'financeiro'), 'gestao_projetos', 'select=*&order=data_inicio.desc.nullsfirst,created_at.desc'),
      L(any('dashboard', 'projetos', 'devs', 'os'), 'gestao_projeto_devs', 'select=*&order=data_inicio.asc.nullslast'),
      L(any('dashboard', 'projetos', 'clientes', 'os', 'financeiro'), 'gestao_lancamentos', 'select=*&order=vencimento.asc,parcela_num.asc.nullsfirst'),
      L(any('projetos', 'os'), 'gestao_ordens_servico', 'select=*&order=numero.desc'),
      L(any('projetos', 'os'), 'gestao_os_itens', 'select=*&order=ordem.asc'),
      L(any('projetos'), 'gestao_arquivos', 'select=*&order=created_at.desc'),
      L(any('crm', 'projetos'), 'gestao_oportunidades', 'select=*&order=updated_at.desc'),
    ]);
    Object.assign(S, { cli, dev, prj, eq, lan, os, osi, arq, op, loaded: true });
  }
  async function refresh() { await loadAll(); render(); }

  const byId = (arr, id) => arr.find((x) => x.id === id);
  const cliente = (id) => byId(S.cli, id) || {};
  const projeto = (id) => byId(S.prj, id) || {};
  const dev = (id) => byId(S.dev, id) || {};
  const TODAY = today();
  const lstatus = (l) => (l.status === 'pendente' && l.vencimento < TODAY ? 'atrasado' : l.status);
  const yearOf = (s) => (s ? String(s).slice(0, 4) : '');
  const devVenda = (d, custo, margem) => { const c = custo != null ? Number(custo) : d.custo_hora; const m = margem != null ? Number(margem) : Number(d.margem_percent || 0); return c == null ? null : round2(c * (1 + m / 100)); };

  function prjFin(p) {
    const ls = S.lan.filter((l) => l.projeto_id === p.id && l.tipo === 'receita' && l.status !== 'cancelado');
    const desp = S.lan.filter((l) => l.projeto_id === p.id && l.tipo === 'despesa' && l.status !== 'cancelado');
    const recebido = sum(ls.filter((l) => l.status === 'pago'), (l) => l.valor);
    const aReceber = sum(ls.filter((l) => l.status === 'pendente'), (l) => l.valor);
    const atraso = sum(ls.filter((l) => lstatus(l) === 'atrasado'), (l) => l.valor);
    const valor = Number(p.valor_total) || 0;
    const custo = p.custo_previsto != null ? Number(p.custo_previsto) : (desp.length ? sum(desp, (l) => l.valor) : null);
    const margem = custo != null ? valor - custo : null;
    const prox = ls.filter((l) => l.status === 'pendente').map((l) => l.vencimento).sort()[0] || null;
    return { recebido, aReceber, atraso, valor, custo, margem, margemPct: custo != null && valor ? (margem / valor) * 100 : null, prog: valor ? Math.min(100, (recebido / valor) * 100) : 0, prox, nLanc: ls.length };
  }
  const prjYear = (p) => yearOf(p.data_inicio || p.created_at);

  /* ======================= casca ======================= */
  const NAV = [
    ['dashboard', 'Visão geral', 'home'], ['crm', 'CRM', 'funnel'], ['projetos', 'Projetos', 'folder'], ['clientes', 'Clientes', 'users'],
    ['devs', 'Desenvolvedores', 'code'], ['os', 'Ordens de serviço', 'file'], ['financeiro', 'Financeiro', 'wallet'], ['usuarios', 'Usuários', 'lock'],
  ];
  const ROUTE_PERM = { projeto: 'projetos', cliente: 'clientes' };
  const firstAllowed = () => (NAV.find(([k]) => can(k)) || [])[0];
  function shell() {
    const s = api.session();
    document.body.innerHTML = '<div class="shell"><aside class="side" id="side">' +
      '<div class="brand"><span class="brand-mark">B</span><span>Branapi<small>Gestão de projetos</small></span></div>' +
      '<nav class="nav" id="nav"></nav>' +
      '<div class="side-foot"><span class="avatar">' + esc(initials(s && s.user.email)) + '</span><div class="who"><b>' + esc(s && s.user.email) + '</b><span class="small muted">' + (ME.admin ? 'Administrador total' : esc(ME.nome || 'Acesso por permissão')) + '</span></div>' +
      '<button class="btn btn-ghost btn-icon" id="logout" title="Sair" aria-label="Sair">' + icon('out') + '</button></div></aside>' +
      '<div class="main"><header class="top"><button class="btn btn-ghost btn-icon menu" id="menuBtn" aria-label="Menu">' + icon('menu') + '</button><h1 id="title"></h1><div class="spacer"></div><div id="topActions" class="row" style="gap:8px"></div></header>' +
      '<main class="content" id="view"><div class="loading"><span class="spin"></span>Carregando…</div></main></div></div>';
    $('#logout').onclick = () => { api.logout(); location.hash = ''; location.reload(); };
    $('#menuBtn').onclick = () => $('#side').classList.toggle('open');
  }
  function setNav(cur) {
    const counts = { crm: S.op.filter((o) => !['ganho', 'perdido'].includes(o.etapa)).length, projetos: S.prj.filter((p) => p.status === 'em_andamento').length, financeiro: S.lan.filter((l) => l.tipo === 'receita' && lstatus(l) === 'atrasado').length };
    $('#nav').innerHTML = NAV.filter(([k]) => can(k)).map(([k, l, ic]) => '<a href="#/' + k + '" class="' + (cur === k ? 'on' : '') + '">' + icon(ic) + l + (counts[k] ? '<span class="count"' + (k === 'financeiro' ? ' title="parcelas em atraso"' : k === 'crm' ? ' title="oportunidades abertas"' : ' title="em andamento"') + '>' + counts[k] + '</span>' : '') + '</a>').join('');
    $('#side').classList.remove('open');
  }
  function page(title, actions, html) {
    $('#title').textContent = title;
    $('#topActions').innerHTML = actions || '';
    $('#view').innerHTML = html;
    bindTips($('#view'));
  }
  const yearSelect = (id) => {
    const ys = new Set([String(new Date().getFullYear())]);
    S.lan.forEach((l) => { ys.add(yearOf(l.vencimento)); if (l.data_pagamento) ys.add(yearOf(l.data_pagamento)); });
    S.prj.forEach((p) => p.data_inicio && ys.add(yearOf(p.data_inicio)));
    return '<select class="input" id="' + id + '" style="min-width:120px">' + Array.from(ys).sort().reverse().map((y) => '<option' + (ui.year === y ? ' selected' : '') + '>' + y + '</option>').join('') + '<option value="todos"' + (ui.year === 'todos' ? ' selected' : '') + '>Todos os anos</option></select>';
  };
  const inYear = (s) => ui.year === 'todos' || yearOf(s) === ui.year;
  const emptyRow = (cols, txt) => '<tr><td colspan="' + cols + '"><div class="empty">' + icon('layers') + '<div>' + esc(txt) + '</div></div></td></tr>';

  /* ======================= router ======================= */
  function render() {
    if (!S.loaded) return;
    const parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
    let r = parts[0]; const id = parts[1];
    const need = ROUTE_PERM[r] || r;
    if (!can(need)) {
      const f = firstAllowed();
      if (!f) return page('Sem acesso', '', '<div class="alert alert-bad">Seu usuário não tem nenhum menu liberado. Fale com o administrador.</div>');
      if (location.hash !== '#/' + f) { location.hash = '#/' + f; return; }
      r = f;
    }
    setNav(ROUTE_PERM[r] || r);
    window.scrollTo(0, 0);
    try {
      if (r === 'projetos') return pgProjetos();
      if (r === 'projeto' && id) return pgProjeto(id);
      if (r === 'clientes') return pgClientes();
      if (r === 'cliente' && id) return pgCliente(id);
      if (r === 'devs') return pgDevs();
      if (r === 'os' && id) return pgOsView(id);
      if (r === 'os') return pgOs();
      if (r === 'financeiro') return pgFinanceiro();
      if (r === 'crm') return pgCrm();
      if (r === 'usuarios') return pgUsuarios();
      return pgDashboard();
    } catch (e) { console.error(e); page('Erro', '', '<div class="alert alert-bad">' + esc(e.message) + '</div>'); }
  }
  window.addEventListener('hashchange', render);

  /* ======================= DASHBOARD ======================= */
  function pgDashboard() {
    const Y = ui.year;
    const rec = S.lan.filter((l) => l.tipo === 'receita' && l.status !== 'cancelado');
    const recebido = sum(rec.filter((l) => l.status === 'pago' && inYear(l.data_pagamento || l.vencimento)), (l) => l.valor);
    const pend = rec.filter((l) => l.status === 'pendente' && inYear(l.vencimento));
    const aReceber = sum(pend, (l) => l.valor);
    const atr = pend.filter((l) => lstatus(l) === 'atrasado');
    const prjY = S.prj.filter((p) => p.status !== 'encerrado' && inYear(prjYear(p)));
    const contratado = sum(prjY, (p) => p.valor_total);
    const comCusto = prjY.filter((p) => p.custo_previsto != null);
    const margem = sum(comCusto, (p) => p.valor_total - p.custo_previsto);
    const margemBase = sum(comCusto, (p) => p.valor_total);
    const despY = sum(S.lan.filter((l) => l.tipo === 'despesa' && l.status === 'pago' && inYear(l.data_pagamento || l.vencimento)), (l) => l.valor);
    const ativos = S.prj.filter((p) => p.status === 'em_andamento');

    // gráfico mensal
    const refY = Y === 'todos' ? String(new Date().getFullYear()) : Y;
    const mk = (fn) => MES.map((_, i) => sum(rec.filter((l) => fn(l, refY + '-' + String(i + 1).padStart(2, '0'))), (l) => l.valor));
    const sPago = mk((l, m) => l.status === 'pago' && String(l.data_pagamento || l.vencimento).slice(0, 7) === m);
    const sPend = mk((l, m) => lstatus(l) === 'pendente' && l.vencimento.slice(0, 7) === m);
    const sAtr = mk((l, m) => lstatus(l) === 'atrasado' && l.vencimento.slice(0, 7) === m);
    const chart = barChart(MES, [{ name: 'Recebido', color: '#0f1214', values: sPago }, { name: 'A receber', color: '#c5ff41', values: sPend }, { name: 'Em atraso', color: '#e5527a', values: sAtr }]);

    // status
    const stItems = Object.keys(PST).map((k) => ({ label: PST[k][0], value: S.prj.filter((p) => p.status === k).length, color: PSTCOLOR[k] })).map((i) => Object.assign(i, { display: String(i.value) }));
    // clientes
    const byCli = S.cli.map((c) => {
      const ps = prjY.filter((p) => p.cliente_id === c.id);
      const v = sum(ps, (p) => p.valor_total);
      const r = sum(rec.filter((l) => l.cliente_id === c.id && l.status === 'pago' && ps.some((p) => p.id === l.projeto_id)), (l) => l.valor);
      return { c, v, r };
    }).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    const maxCli = Math.max(1, ...byCli.map((x) => x.v));

    const prox = pend.filter((l) => lstatus(l) === 'pendente').slice(0, 7);
    const lancItem = (l) => { const d = pd(l.vencimento); const bad = lstatus(l) === 'atrasado'; const p = projeto(l.projeto_id); return '<div class="list-item"><span class="date-chip' + (bad ? ' bad' : '') + '"><b>' + d.getDate() + '</b><span>' + MES[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? '/' + String(d.getFullYear()).slice(2) : '') + '</span></span><div class="grow"><b>' + esc(l.descricao) + '</b><span class="small muted">' + esc(cliente(l.cliente_id).nome || p.nome || '') + '</span></div><b class="num">' + money(l.valor) + '</b></div>'; };

    page('Visão geral', yearSelect('yearSel') + (can('projetos') ? '<a class="btn btn-primary" href="#/projetos" data-new="1">' + icon('plus') + 'Novo projeto</a>' : ''),
      '<div class="stack">' +
      '<div class="kpis">' +
      kpi('Recebido ' + (Y === 'todos' ? '(total)' : 'em ' + Y), money(recebido), rec.filter((l) => l.status === 'pago' && inYear(l.data_pagamento || l.vencimento)).length + ' pagamentos confirmados', 'trend', 'dark') +
      kpi('A receber', money(aReceber), pend.length + ' parcelas pendentes' + (Y === 'todos' ? '' : ' em ' + Y), 'clock') +
      kpi('Em atraso', money(sum(atr, (l) => l.valor)), atr.length ? atr.length + ' parcela(s) vencida(s)' : 'Nenhuma parcela vencida', 'alert', atr.length ? '' : '') +
      kpi('Contratado ' + (Y === 'todos' ? '(total)' : 'em ' + Y), money(contratado), prjY.length + ' projetos/escopos', 'layers') +
      kpi('Margem bruta', money(margem - despY), (margemBase ? pct((margem / margemBase) * 100) + ' sobre ' + comCusto.length + ' projetos com custo' : 'Informe o custo dos projetos'), 'pct', 'lime') +
      '</div>' +
      '<div class="layout-2"><div class="card"><div class="card-h"><div><h3>Receitas por mês</h3><div class="sub">' + refY + ' · por data de pagamento (recebido) e vencimento (a receber)</div></div><div class="right legend"><span><i style="background:#0f1214"></i>Recebido</span><span><i style="background:#c5ff41"></i>A receber</span><span><i style="background:#e5527a"></i>Em atraso</span></div></div>' + chart + '</div>' +
      '<div class="card"><div class="card-h"><div><h3>Projetos por status</h3><div class="sub">Carteira completa</div></div></div>' + donut(stItems, [String(S.prj.length), 'projetos']) +
      '<div class="row" style="margin-top:18px;gap:8px"><a class="btn btn-sm" href="#/projetos" data-tab="em_andamento">Em andamento</a><a class="btn btn-sm" href="#/projetos" data-tab="futuro">Futuros</a><a class="btn btn-sm" href="#/projetos" data-tab="finalizado">Finalizados</a></div></div></div>' +
      '<div class="layout-2"><div class="card"><div class="card-h"><div><h3>Faturamento por cliente</h3><div class="sub">Contratado ' + (Y === 'todos' ? 'total' : 'em ' + Y) + ' · parte escura = já recebido</div></div><div class="right"><a class="btn btn-sm btn-ghost" href="#/clientes">Ver clientes</a></div></div><div class="hbar">' +
      (byCli.length ? byCli.map((x) => '<div class="hbar-row" data-tip="' + esc('<b>' + esc(x.c.nome) + '</b><br>Contratado: ' + money(x.v) + '<br>Recebido: ' + money(x.r)) + '"><div class="t"><span>' + esc(x.c.nome) + '</span><span class="num muted">' + money(x.v) + '</span></div><div class="bar" style="width:' + (x.v / maxCli) * 100 + '%"><i style="width:' + (x.v ? (x.r / x.v) * 100 : 0) + '%;background:#0f1214"></i><i style="flex:1;background:#c5ff41"></i></div></div>').join('') : '<div class="empty">Sem projetos no período.</div>') +
      '</div></div>' +
      '<div class="card"><div class="card-h"><div><h3>Próximos recebimentos</h3><div class="sub">Parcelas pendentes</div></div><div class="right"><a class="btn btn-sm btn-ghost" href="#/financeiro">Financeiro</a></div></div><div class="list">' +
      (atr.length ? atr.map(lancItem).join('') : '') + (prox.length ? prox.map(lancItem).join('') : (atr.length ? '' : '<div class="empty">Nada pendente.</div>')) + '</div></div></div>' +
      '<div class="card"><div class="card-h"><div><h3>Projetos em andamento</h3><div class="sub">' + ativos.length + ' ativos</div></div><div class="right"><a class="btn btn-sm btn-ghost" href="#/projetos">Todos os projetos</a></div></div>' + prjTable(ativos, true) + '</div>' +
      '</div>');
    $('#yearSel').onchange = (e) => { ui.year = e.target.value; saveUi(); render(); };
    $$('[data-tab]').forEach((a) => a.addEventListener('click', () => { ui.prjTab = a.dataset.tab; saveUi(); }));
    const nb = $('[data-new]'); if (nb) nb.addEventListener('click', (e) => { e.preventDefault(); formProjeto(); });
    bindRowLinks();
  }
  function kpi(lbl, val, foot, ic, cls) {
    return '<div class="kpi ' + (cls || '') + '"><div class="lbl"><span class="ic">' + icon(ic) + '</span>' + esc(lbl) + '</div><div class="val num" title="' + esc(val) + '">' + esc(val) + '</div><div class="foot">' + esc(foot) + '</div></div>';
  }
  function bindRowLinks(root) { $$('tr[data-href]', root).forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('button,a,input,select')) return; location.hash = tr.dataset.href; })); }

  /* ======================= PROJETOS ======================= */
  function prjTable(list, compact) {
    const rows = list.map((p) => {
      const f = prjFin(p); const c = cliente(p.cliente_id); const pai = p.projeto_pai_id ? projeto(p.projeto_pai_id) : null;
      const team = S.eq.filter((e) => e.projeto_id === p.id && e.ativo).map((e) => dev(e.desenvolvedor_id).nome).filter(Boolean);
      return '<tr class="click" data-href="#/projeto/' + p.id + '"><td class="col-main"><div class="cell-main">' + esc(p.nome) + '</div><div class="cell-sub">' + esc(c.nome || '—') + (pai ? ' · ' + esc(pai.nome) : '') + '</div>' +
        '<div class="cell-meta"><span class="tag">' + esc(PTIPO[p.tipo] || p.tipo) + '</span>' + (p.data_inicio ? '<span class="cell-sub num">desde ' + date(p.data_inicio) + '</span>' : '') + '</div></td>' +
        '<td>' + badge(PST, p.status) + '</td>' +
        (compact ? '<td class="cell-sub">' + (team.length ? esc(team.join(', ')) : '—') + '</td>' : '') +
        '<td class="r num"><b>' + money(f.valor) + '</b>' + (p.valor_mensal ? '<div class="cell-sub">' + money(p.valor_mensal) + '/mês</div>' : '') + '</td>' +
        '<td><div class="progress" title="' + Math.round(f.prog) + '% recebido"><i style="width:' + f.prog + '%"></i></div><div class="cell-sub num">' + money(f.recebido) + ' · ' + Math.round(f.prog) + '%</div></td>' +
        '<td class="r num">' + (f.aReceber ? money(f.aReceber) : '<span class="faint">—</span>') + (f.atraso ? '<div class="cell-sub bad-txt">' + money(f.atraso) + ' em atraso</div>' : '') + '</td>' +
        (compact ? '' : '<td class="r num">' + (f.margem != null ? money(f.margem) + '<div class="cell-sub">' + pct(f.margemPct) + '</div>' : '<span class="faint">sem custo</span>') + '</td>' +
        '<td class="actions">' + (can('projetos') ? '<button class="btn btn-ghost btn-icon" data-edit-prj="' + p.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-del-prj="' + p.id + '" title="Excluir">' + icon('trash') + '</button>' : '') + '</td>') + '</tr>';
    }).join('');
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Projeto</th><th>Status</th>' + (compact ? '<th>Equipe</th>' : '') + '<th class="r">Valor</th><th>Recebido</th><th class="r">A receber</th>' + (compact ? '' : '<th class="r">Margem</th><th></th>') + '</tr></thead><tbody>' + (rows || emptyRow(8, 'Nenhum projeto encontrado.')) + '</tbody></table></div>';
  }
  function bindPrjActions() {
    $$('[data-edit-prj]').forEach((b) => (b.onclick = () => formProjeto(projeto(b.dataset.editPrj))));
    $$('[data-del-prj]').forEach((b) => (b.onclick = () => delProjeto(projeto(b.dataset.delPrj))));
    bindRowLinks();
  }

  function pgProjetos() {
    const tab = ui.prjTab || 'todos';
    const f = ui.prjF || (ui.prjF = { q: '', cli: '', tipo: '', ano: '' });
    let list = S.prj.slice();
    if (f.cli) list = list.filter((p) => p.cliente_id === f.cli);
    if (f.tipo) list = list.filter((p) => p.tipo === f.tipo);
    if (f.ano) list = list.filter((p) => prjYear(p) === f.ano);
    if (f.q) { const q = f.q.toLowerCase(); list = list.filter((p) => (p.nome + ' ' + (cliente(p.cliente_id).nome || '') + ' ' + (p.descricao || '')).toLowerCase().includes(q)); }
    const cnt = (k) => (k === 'todos' ? list.length : list.filter((p) => p.status === k).length);
    const tabs = [['todos', 'Todos']].concat(Object.keys(PST).map((k) => [k, PST[k][0]]));
    const counts = Object.fromEntries(tabs.map(([k]) => [k, cnt(k)]));
    if (tab !== 'todos') list = list.filter((p) => p.status === tab);
    const anos = Array.from(new Set(S.prj.map(prjYear).filter(Boolean))).sort().reverse();
    const tv = sum(list, (p) => p.valor_total), tr = sum(list, (p) => prjFin(p).recebido), ta = sum(list, (p) => prjFin(p).aReceber);
    page('Projetos', '<button class="btn btn-primary" id="newPrj">' + icon('plus') + 'Novo projeto</button>',
      '<div class="tabs">' + tabs.map(([k, l]) => '<button data-t="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + l + '<span class="count">' + counts[k] + '</span></button>').join('') + '</div>' +
      '<div class="toolbar"><div class="search">' + icon('search') + '<input class="input" id="q" placeholder="Buscar projeto ou cliente" value="' + esc(f.q) + '"></div>' +
      '<select class="input" id="fcli"><option value="">Todos os clientes</option>' + S.cli.map((c) => '<option value="' + c.id + '"' + (f.cli === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>').join('') + '</select>' +
      '<select class="input" id="ftipo">' + opts(PTIPO, 'Todos os tipos').map((o) => '<option value="' + o.value + '"' + (f.tipo === o.value ? ' selected' : '') + '>' + o.label + '</option>').join('') + '</select>' +
      '<select class="input" id="fano"><option value="">Todos os anos</option>' + anos.map((a) => '<option' + (f.ano === a ? ' selected' : '') + '>' + a + '</option>').join('') + '</select>' +
      ((f.q || f.cli || f.tipo || f.ano) ? '<button class="btn btn-ghost btn-sm" id="clrP">Limpar filtros</button>' : '') +
      '<div class="right small muted num" style="align-self:center">' + list.length + ' projetos · ' + money(tv) + ' · recebido ' + money(tr) + ' · a receber ' + money(ta) + '</div></div>' +
      prjTable(list));
    $$('[data-t]').forEach((b) => (b.onclick = () => { ui.prjTab = b.dataset.t; saveUi(); render(); }));
    const upd = () => { f.q = $('#q').value; f.cli = $('#fcli').value; f.tipo = $('#ftipo').value; f.ano = $('#fano').value; saveUi(); };
    $('#q').oninput = debounce(() => { upd(); render(); setTimeout(() => { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 250);
    ['#fcli', '#ftipo', '#fano'].forEach((s) => ($(s).onchange = () => { upd(); render(); }));
    const cp = $('#clrP'); if (cp) cp.onclick = () => { ui.prjF = { q: '', cli: '', tipo: '', ano: '' }; saveUi(); render(); };
    $('#newPrj').onclick = () => formProjeto();
    bindPrjActions();
  }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  /* ---------- plano de pagamento ---------- */
  const PLANOS = {
    '50_25_25': '50% de entrada + 2x de 25%', '50_50': '50% de entrada + 50% na entrega', avista: 'À vista',
    iguais: 'Parcelas iguais', entrada_parcelas: 'Entrada + parcelas', mensal: 'Mensalidade recorrente', nenhum: 'Não gerar parcelas agora',
  };
  function planoHtml(pfx, valor) {
    return '<div class="plan-box grid g4">' +
      field({ name: pfx + 'modelo', label: 'Forma de pagamento', type: 'select', cls: 'span2', value: '50_25_25', options: opts(PLANOS) }) +
      field({ name: pfx + 'venc', label: '1º vencimento', type: 'date', value: today() }) +
      field({ name: pfx + 'n', label: 'Nº de parcelas / meses', type: 'number', min: 1, value: 3 }) +
      field({ name: pfx + 'entrada', label: 'Valor da entrada (R$)', type: 'number', step: '0.01', value: valor ? round2(valor * 0.5) : '' }) +
      field({ name: pfx + 'pagas', label: 'Quantas já foram pagas', type: 'number', min: 0, value: 0, hint: 'As primeiras N ficam como pagas' }) +
      '<div class="field span2"><label>Prévia</label><div id="' + pfx + 'prev" class="small muted"></div></div></div>';
  }
  function planoParcelas(root, pfx, valor, nome) {
    const g = (k) => $('[name="' + pfx + k + '"]', root);
    const modelo = g('modelo').value, v1 = g('venc').value || today();
    const n = Math.max(1, parseInt(g('n').value || '1', 10)), pagas = Math.max(0, parseInt(g('pagas').value || '0', 10));
    const ent = num(g('entrada').value) || 0;
    valor = Number(valor) || 0;
    let ps = [];
    const push = (desc, v, venc, cat, i, t) => ps.push({ descricao: nome + ' — ' + desc, valor: round2(v), vencimento: venc, categoria: cat, parcela_num: i, parcela_total: t });
    if (modelo === '50_25_25') { const e = round2(valor * 0.5), p = round2(valor * 0.25); push('Entrada 50%', e, v1, 'entrada', 1, 3); push('Parcela 2/3 (25%)', p, addMonths(v1, 1), 'parcela', 2, 3); push('Parcela 3/3 (25%)', valor - e - p, addMonths(v1, 2), 'parcela', 3, 3); }
    else if (modelo === '50_50') { const e = round2(valor * 0.5); push('Entrada 50%', e, v1, 'entrada', 1, 2); push('Entrega 50%', valor - e, addMonths(v1, 1), 'parcela', 2, 2); }
    else if (modelo === 'avista') push('Pagamento à vista', valor, v1, 'avista', null, null);
    else if (modelo === 'iguais') { const p = round2(valor / n); for (let i = 0; i < n; i++) push('Parcela ' + (i + 1) + '/' + n, i === n - 1 ? valor - p * (n - 1) : p, addMonths(v1, i), 'parcela', i + 1, n); }
    else if (modelo === 'entrada_parcelas') { push('Entrada', ent, v1, 'entrada', null, null); const rest = valor - ent, p = round2(rest / n); for (let i = 0; i < n; i++) push('Parcela ' + (i + 1) + '/' + n, i === n - 1 ? rest - p * (n - 1) : p, addMonths(v1, i + 1), 'parcela', i + 1, n); }
    else if (modelo === 'mensal') { const m = Number(valor); for (let i = 0; i < n; i++) { const d = pd(addMonths(v1, i)); push('Mensalidade ' + MES[d.getMonth()] + '/' + d.getFullYear(), m, addMonths(v1, i), 'mensalidade', null, null); } }
    ps = ps.filter((p) => p.valor > 0);
    ps.forEach((p, i) => { p.status = i < pagas ? 'pago' : 'pendente'; if (p.status === 'pago') p.data_pagamento = p.vencimento; });
    return ps;
  }
  function bindPlano(root, pfx, getValor, getNome) {
    const draw = () => {
      const ps = planoParcelas(root, pfx, getValor(), getNome() || 'Projeto');
      const m = $('[name="' + pfx + 'modelo"]', root).value;
      $('[name="' + pfx + 'n"]', root).closest('.field').classList.toggle('hidden', !['iguais', 'entrada_parcelas', 'mensal'].includes(m));
      $('[name="' + pfx + 'entrada"]', root).closest('.field').classList.toggle('hidden', m !== 'entrada_parcelas');
      $('#' + pfx + 'prev', root).innerHTML = m === 'nenhum' ? 'Nenhuma parcela será criada.' : ps.length ? ps.map((p) => date(p.vencimento) + ' · <b class="num">' + money(p.valor) + '</b>' + (p.status === 'pago' ? ' <span class="badge b-ok">pago</span>' : '')).join('<br>') + (m === 'mensal' ? '<br><span class="faint">Valor usado: valor mensal</span>' : '') : 'Informe o valor.';
    };
    $$('[name^="' + pfx + '"]', root).forEach((el) => el.addEventListener('input', draw));
    root.addEventListener('input', (e) => { if (['valor_total', 'valor_mensal', 'nome', 'plano_valor'].includes(e.target.name)) draw(); });
    draw();
  }

  function formProjeto(p, preset) {
    const isNew = !p || !p.id; p = p || Object.assign({ status: 'em_andamento', tipo: 'projeto', data_inicio: today() }, preset || {});
    if (!S.cli.length) { toast('Cadastre um cliente primeiro.', true); return formCliente(); }
    const body = '<div class="grid g2">' +
      field({ name: 'nome', label: 'Nome do projeto', value: p.nome, required: true, cls: 'spanall' }) +
      field({ name: 'cliente_id', label: 'Cliente', type: 'select', required: true, value: p.cliente_id, options: [{ value: '', label: 'Selecione…' }].concat(S.cli.map((c) => ({ value: c.id, label: c.nome }))) }) +
      field({ name: 'projeto_pai_id', label: 'Vinculado a (projeto principal)', type: 'select', value: p.projeto_pai_id, options: [{ value: '', label: 'Nenhum' }].concat(S.prj.filter((x) => x.id !== p.id).map((x) => ({ value: x.id, label: x.nome + ' · ' + (cliente(x.cliente_id).nome || '') }))) }) +
      field({ name: 'tipo', label: 'Tipo', type: 'select', value: p.tipo, options: opts(PTIPO) }) +
      field({ name: 'status', label: 'Status', type: 'select', value: p.status, options: opts(PST) }) +
      '</div><div class="grid g3" style="margin-top:14px">' +
      field({ name: 'data_inicio', label: 'Início', type: 'date', value: p.data_inicio }) +
      field({ name: 'data_previsao', label: 'Previsão de entrega', type: 'date', value: p.data_previsao }) +
      field({ name: 'data_conclusao', label: 'Concluído em', type: 'date', value: p.data_conclusao }) +
      field({ name: 'valor_total', label: 'Valor do projeto (R$)', type: 'number', step: '0.01', min: 0, value: p.valor_total, required: true }) +
      field({ name: 'custo_previsto', label: 'Custo do projeto (R$)', type: 'number', step: '0.01', min: 0, value: p.custo_previsto, hint: 'Base da margem' }) +
      field({ name: 'valor_mensal', label: 'Valor mensal (R$)', type: 'number', step: '0.01', min: 0, value: p.valor_mensal, hint: 'Só para recorrentes' }) +
      field({ name: 'forma_pagamento', label: 'Condição de pagamento (texto)', value: p.forma_pagamento, cls: 'spanall', placeholder: 'Ex.: 50% de entrada + 2x de 25%' }) +
      field({ name: 'descricao', label: 'Descrição / escopo resumido', type: 'textarea', value: p.descricao, cls: 'spanall' }) +
      '</div>' +
      (isNew ? '<p class="section-t" style="margin-top:20px">Plano de pagamento</p><div style="margin-top:12px">' + planoHtml('pl_', p.valor_total) + '</div><p class="small muted" style="margin:10px 2px 0">Os PDFs de escopo podem ser enviados na página do projeto depois de salvar.</p>' : '');
    modal({
      title: isNew ? 'Novo projeto' : 'Editar projeto', wide: true, body,
      onOpen: (root) => { if (isNew) bindPlano(root, 'pl_', () => { const m = $('[name="pl_modelo"]', root).value; return m === 'mensal' ? num($('[name="valor_mensal"]', root).value) : num($('[name="valor_total"]', root).value); }, () => $('[name="nome"]', root).value.trim()); },
      actions: [{ label: 'Cancelar' }, {
        label: isNew ? 'Criar projeto' : 'Salvar alterações', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['nome', 'nome do projeto'], ['cliente_id', 'cliente']]);
          if (d.valor_total === '') throw new Error('Preencha: valor do projeto');
          const row = { nome: d.nome, cliente_id: d.cliente_id, projeto_pai_id: d.projeto_pai_id || null, tipo: d.tipo, status: d.status, data_inicio: d.data_inicio || null, data_previsao: d.data_previsao || null, data_conclusao: d.data_conclusao || null, valor_total: num(d.valor_total) || 0, custo_previsto: num(d.custo_previsto), valor_mensal: num(d.valor_mensal), forma_pagamento: d.forma_pagamento || null, descricao: d.descricao || null };
          let saved;
          if (isNew) {
            const modelo = d.pl_modelo;
            if (!row.forma_pagamento && modelo !== 'nenhum') row.forma_pagamento = PLANOS[modelo];
            saved = await api.insert('gestao_projetos', row);
            if (modelo !== 'nenhum') {
              const ps = planoParcelas(root, 'pl_', modelo === 'mensal' ? row.valor_mensal : row.valor_total, row.nome).map((x) => Object.assign(x, { tipo: 'receita', projeto_id: saved.id, cliente_id: row.cliente_id }));
              if (ps.length) await api.insertMany('gestao_lancamentos', ps);
            }
            if (p._op) await api.update('gestao_oportunidades', p._op, { projeto_id: saved.id });
          } else saved = await api.update('gestao_projetos', p.id, row);
          close(); toast(isNew ? 'Projeto criado' : 'Projeto atualizado');
          await loadAll(); if (isNew) location.hash = '#/projeto/' + saved.id; else render();
        },
      }],
    });
  }
  async function delProjeto(p) {
    const n = S.lan.filter((l) => l.projeto_id === p.id).length;
    if (!(await confirmBox('Excluir projeto', 'Excluir <b>' + esc(p.nome) + '</b>? ' + (n ? 'Os <b>' + n + ' lançamentos</b> financeiros, a equipe e os arquivos dele também serão excluídos. ' : '') + 'Essa ação não pode ser desfeita.'))) return;
    try {
      for (const a of S.arq.filter((x) => x.projeto_id === p.id)) await api.removeFile(a.caminho).catch(() => {});
      await api.remove('gestao_projetos', p.id); toast('Projeto excluído');
      await loadAll(); if (location.hash.includes(p.id)) location.hash = '#/projetos'; else render();
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- detalhe do projeto ---------- */
  function pgProjeto(id) {
    const p = byId(S.prj, id);
    if (!p) return page('Projeto', '', '<a class="back" href="#/projetos">' + icon('left') + 'Projetos</a><div class="empty">Projeto não encontrado.</div>');
    const f = prjFin(p), c = cliente(p.cliente_id), pai = p.projeto_pai_id ? projeto(p.projeto_pai_id) : null;
    const filhos = S.prj.filter((x) => x.projeto_pai_id === p.id);
    const tab = ui.prjDTab || 'financeiro';
    const lans = S.lan.filter((l) => l.projeto_id === p.id);
    const eq = S.eq.filter((e) => e.projeto_id === p.id);
    const arqs = S.arq.filter((a) => a.projeto_id === p.id);
    const oss = S.os.filter((o) => o.projeto_id === p.id);
    const tabs = [['financeiro', 'Financeiro', lans.length], ['equipe', 'Equipe', eq.filter((e) => e.ativo).length], ['arquivos', 'Escopos e arquivos', arqs.length], ['os', 'Ordens de serviço', oss.length], ['vinculados', 'Escopos vinculados', filhos.length]];
    let body = '';
    if (tab === 'financeiro') body = '<div class="toolbar"><div class="small muted">Parcelas e despesas deste projeto</div><div class="right"><button class="btn btn-sm" id="genPlan">' + icon('layers') + 'Gerar parcelas</button><button class="btn btn-sm btn-primary" id="addLan">' + icon('plus') + 'Lançamento</button></div></div>' + lanTable(lans, { hideProject: true });
    if (tab === 'equipe') body = eqTab(p, eq);
    if (tab === 'arquivos') body = '<div class="drop" id="drop">' + icon('upload') + '<div style="margin-top:6px"><b>Enviar escopo (PDF)</b> — clique ou arraste o arquivo aqui</div><div class="small">PDF, imagens, DOCX ou ZIP · até 50 MB</div><input type="file" id="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.zip,.txt" hidden></div>' +
      '<div class="files" style="margin-top:16px">' + (arqs.length ? arqs.map((a) => '<div class="file"><span class="fi">' + esc((a.nome.split('.').pop() || 'arq').slice(0, 4).toUpperCase()) + '</span><div class="grow"><b>' + esc(a.nome) + '</b><span class="small muted">' + date(a.created_at) + ' · ' + ((a.tamanho || 0) / 1024 / 1024).toFixed(2).replace('.', ',') + ' MB</span></div><button class="btn btn-sm" data-open="' + a.id + '">' + icon('eye') + 'Abrir</button><button class="btn btn-sm btn-ghost btn-icon" data-dl="' + a.id + '" title="Baixar">' + icon('download') + '</button><button class="btn btn-sm btn-ghost btn-icon" data-delarq="' + a.id + '" title="Excluir">' + icon('trash') + '</button></div>').join('') : '<div class="empty">Nenhum arquivo enviado ainda.</div>') + '</div>';
    if (tab === 'os') body = '<div class="toolbar"><div class="small muted">Ordens de serviço por hora deste projeto</div><div class="right"><button class="btn btn-sm btn-primary" id="newOs">' + icon('plus') + 'Nova OS</button></div></div>' + osTable(oss);
    if (tab === 'vinculados') body = '<div class="toolbar"><div class="small muted">Upgrades, adições e escopos ligados a este projeto</div><div class="right"><button class="btn btn-sm btn-primary" id="newChild">' + icon('plus') + 'Novo escopo vinculado</button></div></div>' + prjTable(filhos);

    page('Projeto', '<button class="btn" id="edit">' + icon('edit') + 'Editar</button><button class="btn btn-danger btn-icon" id="del" title="Excluir">' + icon('trash') + '</button>',
      '<a class="back" href="#/projetos">' + icon('left') + 'Projetos</a>' +
      '<div class="hero"><div><h2>' + esc(p.nome) + '</h2><div class="meta">' + badge(PST, p.status) + '<span class="tag">' + esc(PTIPO[p.tipo]) + '</span><a href="#/cliente/' + c.id + '">' + esc(c.nome || '') + '</a>' + (pai && pai.id ? '<span>· vinculado a <a href="#/projeto/' + pai.id + '">' + esc(pai.nome) + '</a></span>' : '') + '</div></div></div>' +
      '<div class="kpis" style="margin-bottom:20px">' +
      kpi('Valor do projeto', money(f.valor), p.valor_mensal ? money(p.valor_mensal) + ' por mês' : (p.forma_pagamento || '—'), 'layers', 'dark') +
      kpi('Recebido', money(f.recebido), Math.round(f.prog) + '% do valor', 'check') +
      kpi('A receber', money(f.aReceber), f.atraso ? money(f.atraso) + ' em atraso' : (f.prox ? 'Próximo: ' + date(f.prox) : 'Nada pendente'), 'clock') +
      kpi('Custo', f.custo != null ? money(f.custo) : '—', f.custo != null ? 'Custo do projeto' : 'Informe no editar', 'code') +
      kpi('Margem', f.margem != null ? money(f.margem) : '—', f.margemPct != null ? pct(f.margemPct) + ' de margem' : '—', 'pct', 'lime') + '</div>' +
      '<div class="stack"><div class="card"><div class="tabs">' + tabs.map(([k, l, n]) => '<button data-dt="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + l + (n ? '<span class="count">' + n + '</span>' : '') + '</button>').join('') + '</div>' + body + '</div>' +
      '<div class="layout-half"><div class="card"><div class="card-h"><h3>Detalhes</h3></div><dl class="dl">' +
      '<dt>Cliente</dt><dd>' + esc(c.nome || '—') + '</dd><dt>Início</dt><dd>' + date(p.data_inicio) + '</dd><dt>Previsão</dt><dd>' + date(p.data_previsao) + '</dd><dt>Concluído</dt><dd>' + date(p.data_conclusao) + '</dd>' +
      '<dt>Pagamento</dt><dd>' + esc(p.forma_pagamento || '—') + '</dd><dt>Parcelas</dt><dd>' + f.nLanc + '</dd><dt>Equipe ativa</dt><dd>' + (esc(eq.filter((e) => e.ativo).map((e) => dev(e.desenvolvedor_id).nome).join(', ')) || '—') + '</dd></dl>' +
      (p.descricao ? '<p class="small muted" style="margin:16px 0 0;white-space:pre-line">' + esc(p.descricao) + '</p>' : '') + '</div>' +
      '<div class="card"><div class="card-h"><h3>Recebimento</h3></div>' + donut([{ label: 'Recebido', value: f.recebido, color: '#0f1214', display: money(f.recebido) }, { label: 'A receber', value: f.aReceber - f.atraso, color: '#c5ff41', display: money(f.aReceber - f.atraso) }, { label: 'Em atraso', value: f.atraso, color: '#e5527a', display: money(f.atraso) }], [Math.round(f.prog) + '%', 'recebido']) + '</div></div></div>');

    $$('[data-dt]').forEach((b) => (b.onclick = () => { ui.prjDTab = b.dataset.dt; saveUi(); render(); }));
    $('#edit').onclick = () => formProjeto(p);
    $('#del').onclick = () => delProjeto(p);
    if (tab === 'financeiro') {
      $('#addLan').onclick = () => formLanc(null, { projeto_id: p.id, cliente_id: p.cliente_id });
      $('#genPlan').onclick = () => formGerarPlano(p);
      bindLanActions();
    }
    if (tab === 'equipe') bindEq(p);
    if (tab === 'os') { $('#newOs').onclick = () => formOs(null, { projeto_id: p.id }); bindOsActions(); }
    if (tab === 'vinculados') { $('#newChild').onclick = () => formProjeto(null, { cliente_id: p.cliente_id, projeto_pai_id: p.id, tipo: 'upgrade' }); bindPrjActions(); }
    if (tab === 'arquivos') bindFiles(p);
  }

  function formGerarPlano(p) {
    modal({
      title: 'Gerar parcelas — ' + p.nome, wide: true,
      body: field({ name: 'plano_valor', label: 'Valor a parcelar (R$)', type: 'number', step: '0.01', value: round2(p.valor_total - sum(S.lan.filter((l) => l.projeto_id === p.id && l.tipo === 'receita' && l.status !== 'cancelado'), (l) => l.valor)) || p.valor_total }) + '<div style="margin-top:14px">' + planoHtml('gp_', p.valor_total) + '</div>',
      onOpen: (root) => bindPlano(root, 'gp_', () => num($('[name="plano_valor"]', root).value), () => p.nome),
      actions: [{ label: 'Cancelar' }, {
        label: 'Criar parcelas', cls: 'btn-primary', onClick: async (close, root) => {
          const ps = planoParcelas(root, 'gp_', num($('[name="plano_valor"]', root).value), p.nome).map((x) => Object.assign(x, { tipo: 'receita', projeto_id: p.id, cliente_id: p.cliente_id }));
          if (!ps.length) throw new Error('Nenhuma parcela para criar.');
          await api.insertMany('gestao_lancamentos', ps); close(); toast(ps.length + ' parcela(s) criada(s)'); refresh();
        },
      }],
    });
  }

  /* ---------- equipe ---------- */
  function eqTab(p, eq) {
    const rows = eq.map((e) => {
      const d = dev(e.desenvolvedor_id); const custo = e.custo_hora != null ? e.custo_hora : d.custo_hora; const marg = e.margem_percent != null ? e.margem_percent : d.margem_percent;
      const venda = devVenda(d, e.custo_hora, e.margem_percent);
      return '<tr><td><div class="row" style="gap:10px;flex-wrap:nowrap"><span class="avatar">' + esc(initials(d.nome)) + '</span><div><div class="cell-main">' + esc(d.nome || '—') + '</div><div class="cell-sub">' + esc(e.papel || d.especialidade || '') + '</div></div></div></td>' +
        '<td class="num small">' + date(e.data_inicio) + ' → ' + (e.data_fim ? date(e.data_fim) : 'atual') + '</td>' +
        '<td class="r num">' + (custo != null ? money(custo) : '<span class="faint">definir</span>') + '</td><td class="r num">' + pct(marg) + '</td><td class="r num"><b>' + (venda != null ? money(venda) : '—') + '</b></td>' +
        '<td class="r num">' + (e.horas_previstas != null ? e.horas_previstas + ' h<div class="cell-sub">custo ' + money(custo != null ? custo * e.horas_previstas : null) + '</div>' : '—') + '</td>' +
        '<td>' + (e.ativo ? '<span class="badge b-lime">No projeto</span>' : '<span class="badge b-gray">Saiu</span>') + '</td>' +
        '<td class="actions"><button class="btn btn-ghost btn-icon" data-eeq="' + e.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-deq="' + e.id + '" title="Remover">' + icon('trash') + '</button></td></tr>';
    }).join('');
    const hp = sum(eq.filter((e) => e.horas_previstas != null), (e) => { const d = dev(e.desenvolvedor_id); const c = e.custo_hora != null ? e.custo_hora : d.custo_hora; return (c || 0) * e.horas_previstas; });
    return '<div class="toolbar"><div class="small muted">Quem está e quem já passou pelo projeto' + (hp ? ' · custo estimado das horas: <b>' + money(hp) + '</b>' : '') + '</div><div class="right"><button class="btn btn-sm btn-primary" id="addEq">' + icon('plus') + 'Atribuir desenvolvedor</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Desenvolvedor</th><th>Período</th><th class="r">Custo/h</th><th class="r">Margem</th><th class="r">Valor/h Branapi</th><th class="r">Horas previstas</th><th>Situação</th><th></th></tr></thead><tbody>' + (rows || emptyRow(8, 'Nenhum desenvolvedor atribuído.')) + '</tbody></table></div>';
  }
  function bindEq(p) {
    $('#addEq').onclick = () => formEq(p);
    $$('[data-eeq]').forEach((b) => (b.onclick = () => formEq(p, byId(S.eq, b.dataset.eeq))));
    $$('[data-deq]').forEach((b) => (b.onclick = async () => {
      const e = byId(S.eq, b.dataset.deq);
      if (!(await confirmBox('Remover do projeto', 'Remover <b>' + esc(dev(e.desenvolvedor_id).nome) + '</b> da equipe deste projeto? Para manter o histórico, prefira editar e marcar que saiu.', 'Remover'))) return;
      try { await api.remove('gestao_projeto_devs', e.id); toast('Removido da equipe'); refresh(); } catch (err) { toast(err.message, true); }
    }));
  }
  function formEq(p, e) {
    const isNew = !e; e = e || { ativo: true, data_inicio: today() };
    if (!S.dev.length) return toast('Cadastre um desenvolvedor primeiro (menu Desenvolvedores).', true);
    modal({
      title: isNew ? 'Atribuir desenvolvedor' : 'Editar atribuição',
      body: '<div class="grid g2">' +
        field({ name: 'desenvolvedor_id', label: 'Desenvolvedor', type: 'select', required: true, value: e.desenvolvedor_id, cls: 'spanall', options: [{ value: '', label: 'Selecione…' }].concat(S.dev.filter((d) => d.ativo || d.id === e.desenvolvedor_id).map((d) => ({ value: d.id, label: d.nome + (d.custo_hora != null ? ' · ' + money(d.custo_hora) + '/h' : '') }))) }) +
        field({ name: 'papel', label: 'Papel no projeto', value: e.papel, placeholder: 'Ex.: Back-end, Front-end, Tech lead' }) +
        field({ name: 'horas_previstas', label: 'Horas previstas', type: 'number', step: '0.5', min: 0, value: e.horas_previstas }) +
        field({ name: 'custo_hora', label: 'Custo/h neste projeto (R$)', type: 'number', step: '0.01', min: 0, value: e.custo_hora, hint: 'Vazio = usa o custo do cadastro' }) +
        field({ name: 'margem_percent', label: 'Margem neste projeto (%)', type: 'number', step: '0.1', min: 0, value: e.margem_percent, hint: 'Vazio = usa a margem do cadastro' }) +
        field({ name: 'data_inicio', label: 'Entrou em', type: 'date', value: e.data_inicio }) +
        field({ name: 'data_fim', label: 'Saiu em', type: 'date', value: e.data_fim }) +
        field({ name: 'ativo', label: 'Está no projeto atualmente', type: 'checkbox', value: e.ativo, cls: 'spanall' }) + '</div>',
      actions: [{ label: 'Cancelar' }, {
        label: 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['desenvolvedor_id', 'desenvolvedor']]);
          const row = { projeto_id: p.id, desenvolvedor_id: d.desenvolvedor_id, papel: d.papel || null, horas_previstas: num(d.horas_previstas), custo_hora: num(d.custo_hora), margem_percent: num(d.margem_percent), data_inicio: d.data_inicio || null, data_fim: d.data_fim || null, ativo: d.ativo };
          if (isNew) await api.insert('gestao_projeto_devs', row); else await api.update('gestao_projeto_devs', e.id, row);
          close(); toast('Equipe atualizada'); refresh();
        },
      }],
    });
  }

  /* ---------- arquivos ---------- */
  function bindFiles(p) {
    const inp = $('#file'), drop = $('#drop');
    drop.onclick = () => inp.click();
    const send = async (files) => {
      if (!files.length) return;
      drop.innerHTML = '<div class="loading" style="padding:10px"><span class="spin"></span>Enviando ' + files.length + ' arquivo(s)…</div>';
      try {
        for (const f of files) {
          if (f.size > 50 * 1024 * 1024) throw new Error(f.name + ' passa de 50 MB.');
          const safe = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\-]+/g, '_').slice(-120);
          const path = p.id + '/' + Date.now() + '_' + safe;
          await api.upload(path, f);
          await api.insert('gestao_arquivos', { projeto_id: p.id, nome: f.name, caminho: path, tamanho: f.size, mime: f.type || null, categoria: /\.pdf$/i.test(f.name) ? 'escopo' : 'outro' });
        }
        toast('Arquivo(s) enviado(s)');
      } catch (e) { toast(e.message, true); }
      refresh();
    };
    inp.onchange = () => send(Array.from(inp.files));
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); send(Array.from(e.dataTransfer.files)); };
    $$('[data-open]').forEach((b) => (b.onclick = async () => { const w = window.open('', '_blank'); try { const u = await api.signedUrl(byId(S.arq, b.dataset.open).caminho); if (w) w.location = u; else location.href = u; } catch (e) { if (w) w.close(); toast(e.message, true); } }));
    $$('[data-dl]').forEach((b) => (b.onclick = async () => { try { location.href = await api.signedUrl(byId(S.arq, b.dataset.dl).caminho, true); } catch (e) { toast(e.message, true); } }));
    $$('[data-delarq]').forEach((b) => (b.onclick = async () => {
      const a = byId(S.arq, b.dataset.delarq);
      if (!(await confirmBox('Excluir arquivo', 'Excluir <b>' + esc(a.nome) + '</b>? O arquivo é apagado do armazenamento.'))) return;
      try { await api.removeFile(a.caminho); await api.remove('gestao_arquivos', a.id); toast('Arquivo excluído'); refresh(); } catch (e) { toast(e.message, true); }
    }));
  }

  /* ======================= CLIENTES ======================= */
  function cliFin(c) {
    const ps = S.prj.filter((p) => p.cliente_id === c.id);
    const ls = S.lan.filter((l) => l.cliente_id === c.id && l.tipo === 'receita' && l.status !== 'cancelado');
    return { ps, contratado: sum(ps.filter((p) => p.status !== 'encerrado'), (p) => p.valor_total), recebido: sum(ls.filter((l) => l.status === 'pago'), (l) => l.valor), aReceber: sum(ls.filter((l) => l.status === 'pendente'), (l) => l.valor), atraso: sum(ls.filter((l) => lstatus(l) === 'atrasado'), (l) => l.valor), ativos: ps.filter((p) => p.status === 'em_andamento').length };
  }
  const RET = { otimo: ['Ótimo retorno', 'b-ok'], bom: ['Bom retorno', 'b-lime'], baixo: ['Retorno baixo', 'b-warn'], prejuizo: ['Prejuízo', 'b-bad'], sem: ['Sem receita', 'b-gray'], falta: ['Falta o custo', 'b-gray'] };
  const ORIGENS = ['Indicação', 'Site', 'Instagram', 'WhatsApp', 'Google', 'Tráfego pago', 'Cliente atual', 'Outro'];
  // Retorno do cliente: LTV = tudo que o cliente gerou (recebido + a receber); custo = custo previsto dos projetos + despesas lançadas no cliente; CAC = custo de aquisição informado no cadastro.
  function cliMet(c) {
    const f = cliFin(c);
    const ps = f.ps.filter((p) => p.status !== 'encerrado');
    const desp = S.lan.filter((l) => l.cliente_id === c.id && l.tipo === 'despesa' && !l.projeto_id && l.status !== 'cancelado');
    const ltv = f.recebido + f.aReceber;
    const custo = sum(ps, (p) => p.custo_previsto) + sum(desp, (l) => l.valor);
    const cac = c.cac != null && c.cac !== '' ? Number(c.cac) : null;
    const lucro = ltv - custo - (cac || 0);
    const inv = custo + (cac || 0);
    const datas = f.ps.map((p) => p.data_inicio).filter(Boolean).sort();
    const desde = datas[0] || null;
    const meses = desde ? Math.max(1, Math.round((new Date(TODAY) - new Date(desde)) / 2629800000)) : null;
    const margem = ltv ? (lucro / ltv) * 100 : null;
    const semCusto = ps.filter((p) => p.custo_previsto == null && Number(p.valor_total) > 0).length;
    const classe = !ltv ? 'sem' : (semCusto && semCusto === ps.filter((p) => Number(p.valor_total) > 0).length && !desp.length) ? 'falta' : margem < 0 ? 'prejuizo' : margem < 15 ? 'baixo' : margem < 40 ? 'bom' : 'otimo';
    return Object.assign({}, f, { ltv, custo, cac, lucro, margem, classe, roi: inv > 0 ? (lucro / inv) * 100 : null, ltvCac: cac ? ltv / cac : null, compras: f.ps.length, ticket: f.ps.length ? ltv / f.ps.length : null, desde, meses, semCusto });
  }
  const ratio = (v) => (v == null || !isFinite(v) ? '—' : v.toFixed(1).replace('.', ',') + 'x');
  function pgClientes() {
    const q = (ui.cliQ || '').toLowerCase();
    const ord = ui.cliOrd || 'lucro', fr = ui.cliRet || '';
    let list = S.cli.filter((c) => !q || (c.nome + ' ' + (c.empresa || '') + ' ' + (c.email || '') + ' ' + (c.origem || '')).toLowerCase().includes(q)).map((c) => ({ c, m: cliMet(c) }));
    const all = list;
    if (fr) list = list.filter((x) => x.m.classe === fr);
    const sorters = { lucro: (a, b) => b.m.lucro - a.m.lucro, ltv: (a, b) => b.m.ltv - a.m.ltv, margem: (a, b) => (b.m.margem ?? -1e9) - (a.m.margem ?? -1e9), roi: (a, b) => (b.m.roi ?? -1e9) - (a.m.roi ?? -1e9), receber: (a, b) => b.m.aReceber - a.m.aReceber, nome: (a, b) => a.c.nome.localeCompare(b.c.nome) };
    list.sort(sorters[ord] || sorters.lucro);
    const rows = list.map(({ c, m: f }) => {
      return '<tr class="click" data-href="#/cliente/' + c.id + '"><td><div class="row" style="gap:12px;flex-wrap:nowrap"><span class="avatar">' + esc(initials(c.nome)) + '</span><div><div class="cell-main">' + esc(c.nome) + '</div><div class="cell-sub">' + esc(c.empresa || c.email || '—') + '</div></div></div></td>' +
        '<td class="c num">' + f.ps.length + (f.ativos ? '<div><span class="badge b-lime">' + f.ativos + ' ativo' + (f.ativos > 1 ? 's' : '') + '</span></div>' : '') + '</td>' +
        '<td class="r num"><b>' + money(f.ltv) + '</b>' + (f.aReceber ? '<div class="cell-sub">' + money(f.aReceber) + ' a receber</div>' : '') + (f.atraso ? '<div><span class="badge b-bad">' + money(f.atraso) + ' atrasado</span></div>' : '') + '</td>' +
        '<td class="r num">' + money(f.custo) + (f.semCusto ? '<div class="cell-sub bad-txt">' + f.semCusto + ' sem custo</div>' : '') + '</td>' +
        '<td class="r num">' + (f.cac != null ? money(f.cac) : '<span class="faint">—</span>') + '</td>' +
        '<td class="r num"><b class="' + (f.lucro < 0 ? 'bad-txt' : '') + '">' + money(f.lucro) + '</b></td>' +
        '<td class="r num">' + pct(f.margem, 0) + '<div class="cell-sub">ROI ' + pct(f.roi, 0) + '</div></td>' +
        '<td class="r num">' + ratio(f.ltvCac) + '</td>' +
        '<td>' + badge(RET, f.classe) + (c.status !== 'ativo' ? '<div class="cell-sub">Inativo</div>' : '') + '</td>' +
        '<td class="actions"><button class="btn btn-ghost btn-icon" data-ecli="' + c.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-dcli="' + c.id + '" title="Excluir">' + icon('trash') + '</button></td></tr>';
    }).join('');
    const tot = list.map((x) => x.m);
    const comCac = tot.filter((m) => m.cac != null), comRec = tot.filter((m) => m.ltv > 0);
    const ltvT = sum(tot, (m) => m.ltv), lucT = sum(tot, (m) => m.lucro);
    const cacMed = comCac.length ? sum(comCac, (m) => m.cac) / comCac.length : null;
    const ltvMed = comRec.length ? sum(comRec, (m) => m.ltv) / comRec.length : null;
    const ruins = tot.filter((m) => m.classe === 'prejuizo' || m.classe === 'baixo').length, faltam = tot.filter((m) => m.semCusto).length;
    const cnt = (k) => all.filter((x) => x.m.classe === k).length;
    page('Clientes', '<button class="btn btn-primary" id="newCli">' + icon('plus') + 'Novo cliente</button>',
      '<div class="kpis kpis6" style="margin-bottom:20px">' +
      kpi('Clientes', String(list.length), S.cli.filter((c) => c.status === 'ativo').length + ' ativos na carteira', 'users', 'dark') +
      kpi('LTV médio', money(ltvMed), 'Quanto cada cliente gera em média', 'trend') +
      kpi('CAC médio', money(cacMed), comCac.length + ' de ' + tot.length + ' com CAC informado', 'wallet') +
      kpi('LTV : CAC', cacMed && ltvMed ? ratio(ltvMed / cacMed) : '—', 'Acima de 3x é saudável', 'pct') +
      kpi('Lucro dos clientes', money(lucT), 'Margem ' + pct(ltvT ? (lucT / ltvT) * 100 : null, 0) + ' sobre o LTV', 'check', 'lime') +
      kpi('Retorno baixo ou prejuízo', String(ruins), (ruins ? 'Clientes para revisar' : 'Nenhum no vermelho') + (faltam ? ' · ' + faltam + ' sem custo informado' : ''), 'alert') + '</div>' +
      '<div class="toolbar"><div class="search">' + icon('search') + '<input class="input" id="q" placeholder="Buscar cliente ou origem" value="' + esc(ui.cliQ || '') + '"></div>' +
      '<select class="input" id="fret"><option value="">Todos os retornos</option>' + Object.keys(RET).map((k) => '<option value="' + k + '"' + (fr === k ? ' selected' : '') + '>' + RET[k][0] + ' (' + cnt(k) + ')</option>').join('') + '</select>' +
      '<select class="input" id="ford">' + [['lucro', 'Maior lucro'], ['ltv', 'Maior LTV'], ['margem', 'Maior margem'], ['roi', 'Maior ROI'], ['receber', 'Mais a receber'], ['nome', 'Nome (A–Z)']].map(([k, l]) => '<option value="' + k + '"' + (ord === k ? ' selected' : '') + '>Ordenar: ' + l + '</option>').join('') + '</select>' +
      ((q || fr) ? '<button class="btn btn-ghost btn-sm" id="clrC">Limpar filtros</button>' : '') + '</div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Cliente</th><th class="c">Projetos</th><th class="r" title="Tudo que o cliente gerou: recebido + a receber">LTV</th><th class="r" title="Custo previsto dos projetos + despesas do cliente">Custo</th><th class="r" title="Custo de aquisição do cliente">CAC</th><th class="r">Lucro</th><th class="r">Margem</th><th class="r" title="LTV dividido pelo CAC">LTV:CAC</th><th>Retorno</th><th></th></tr></thead><tbody>' + (rows || emptyRow(10, 'Nenhum cliente.')) + '</tbody></table></div>' +
      '<p class="small muted" style="margin-top:12px">LTV = recebido + a receber. Lucro = LTV − custo dos projetos − CAC. Informe o CAC no cadastro do cliente e o custo previsto em cada projeto: sem custo, a margem aparece maior do que é.</p>');
    $('#newCli').onclick = () => formCliente();
    $('#fret').onchange = () => { ui.cliRet = $('#fret').value; saveUi(); render(); };
    $('#ford').onchange = () => { ui.cliOrd = $('#ford').value; saveUi(); render(); };
    if ($('#clrC')) $('#clrC').onclick = () => { ui.cliQ = ''; ui.cliRet = ''; saveUi(); render(); };
    $('#q').oninput = debounce(() => { ui.cliQ = $('#q').value; saveUi(); render(); const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    bindCliActions(); bindRowLinks();
  }
  function bindCliActions() {
    $$('[data-ecli]').forEach((b) => (b.onclick = () => formCliente(byId(S.cli, b.dataset.ecli))));
    $$('[data-dcli]').forEach((b) => (b.onclick = () => delCliente(byId(S.cli, b.dataset.dcli))));
  }
  function formCliente(c) {
    const isNew = !c; c = c || { status: 'ativo' };
    modal({
      title: isNew ? 'Novo cliente' : 'Editar cliente',
      body: '<div class="grid g2">' + field({ name: 'nome', label: 'Nome', value: c.nome, required: true, cls: 'spanall' }) +
        field({ name: 'empresa', label: 'Empresa / marca', value: c.empresa }) + field({ name: 'documento', label: 'CPF / CNPJ', value: c.documento }) +
        field({ name: 'email', label: 'E-mail', type: 'email', value: c.email }) + field({ name: 'telefone', label: 'Telefone / WhatsApp', value: c.telefone }) +
        field({ name: 'cidade', label: 'Cidade', value: c.cidade }) + field({ name: 'status', label: 'Status', type: 'select', value: c.status, options: [{ value: 'ativo', label: 'Ativo' }, { value: 'inativo', label: 'Inativo' }] }) +
        field({ name: 'origem', label: 'Como chegou (origem)', type: 'select', value: c.origem || '', options: [''].concat(ORIGENS).map((x) => ({ value: x, label: x || '—' })) }) +
        field({ name: 'cac', label: 'CAC — custo para conquistar (R$)', type: 'number', step: '0.01', min: 0, value: c.cac, hint: 'Anúncios, comissão de indicação, visitas, brindes…' }) +
        field({ name: 'observacoes', label: 'Observações', type: 'textarea', value: c.observacoes, cls: 'spanall' }) + '</div>',
      actions: [{ label: 'Cancelar' }, {
        label: isNew ? 'Criar cliente' : 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['nome', 'nome']]);
          const row = { nome: d.nome, empresa: d.empresa || null, documento: d.documento || null, email: d.email || null, telefone: d.telefone || null, cidade: d.cidade || null, status: d.status, observacoes: d.observacoes || null, origem: d.origem || null, cac: num(d.cac) };
          if (isNew) await api.insert('gestao_clientes', row); else await api.update('gestao_clientes', c.id, row);
          close(); toast(isNew ? 'Cliente criado' : 'Cliente atualizado'); refresh();
        },
      }],
    });
  }
  async function delCliente(c) {
    const n = S.prj.filter((p) => p.cliente_id === c.id).length;
    if (n) return toast('Este cliente tem ' + n + ' projeto(s). Exclua ou mova os projetos antes, ou marque o cliente como inativo.', true);
    if (!(await confirmBox('Excluir cliente', 'Excluir <b>' + esc(c.nome) + '</b>? Essa ação não pode ser desfeita.'))) return;
    try { await api.remove('gestao_clientes', c.id); toast('Cliente excluído'); await loadAll(); location.hash = '#/clientes'; render(); } catch (e) { toast(e.message, true); }
  }
  function pgCliente(id) {
    const c = byId(S.cli, id);
    if (!c) return page('Cliente', '', '<a class="back" href="#/clientes">' + icon('left') + 'Clientes</a><div class="empty">Cliente não encontrado.</div>');
    const f = cliMet(c);
    const lans = S.lan.filter((l) => l.cliente_id === c.id);
    page('Cliente', '<button class="btn" id="edit">' + icon('edit') + 'Editar</button>' + (can('projetos') ? '<button class="btn btn-primary" id="newPrj">' + icon('plus') + 'Novo projeto</button>' : ''),
      '<a class="back" href="#/clientes">' + icon('left') + 'Clientes</a>' +
      '<div class="hero"><span class="avatar" style="width:56px;height:56px;font-size:18px">' + esc(initials(c.nome)) + '</span><div><h2>' + esc(c.nome) + '</h2><div class="meta">' + (c.status === 'ativo' ? '<span class="badge b-ok">Ativo</span>' : '<span class="badge b-gray">Inativo</span>') + esc([c.empresa, c.email, c.telefone, c.cidade].filter(Boolean).join(' · ')) + '</div></div></div>' +
      '<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:20px">' + kpi('Contratado', money(f.contratado), f.ps.length + ' projetos', 'layers', 'dark') + kpi('Recebido', money(f.recebido), 'Pagamentos confirmados', 'check') + kpi('A receber', money(f.aReceber), f.atraso ? money(f.atraso) + ' em atraso' : 'Em dia', 'clock') + kpi('Em andamento', String(f.ativos), 'Projetos ativos', 'trend', 'lime') + '</div>' +
      '<div class="card" style="margin-bottom:20px"><div class="card-h"><h3>Retorno do cliente</h3><div class="right">' + badge(RET, f.classe) + '</div></div>' +
      '<div class="kpis">' +
      kpi('LTV', money(f.ltv), 'Recebido + a receber', 'trend', 'dark') +
      kpi('Custo de entrega', money(f.custo), f.semCusto ? f.semCusto + ' projeto(s) sem custo informado' : 'Custo dos projetos', 'code') +
      kpi('CAC', f.cac != null ? money(f.cac) : '—', f.cac != null ? (c.origem ? 'Origem: ' + c.origem : 'Custo de aquisição') : 'Informe em Editar', 'wallet') +
      kpi('Lucro', money(f.lucro), 'Margem ' + pct(f.margem, 0), 'check', f.lucro < 0 ? '' : 'lime') +
      kpi('ROI', pct(f.roi, 0), 'Lucro ÷ (custo + CAC)', 'pct') +
      kpi('LTV : CAC', ratio(f.ltvCac), f.ltvCac == null ? 'Sem CAC informado' : f.ltvCac >= 3 ? 'Saudável' : 'Abaixo de 3x', 'layers') +
      kpi('Ticket médio', money(f.ticket), f.compras + ' compra(s)', 'wallet') +
      kpi('Cliente desde', f.desde ? date(f.desde) : '—', f.meses ? f.meses + ' meses' : '', 'clock') + '</div></div>' +
      '<div class="stack"><div class="card"><div class="card-h"><h3>Projetos</h3></div>' + prjTable(f.ps) + '</div>' +
      '<div class="card"><div class="card-h"><h3>Lançamentos financeiros</h3><div class="right"><button class="btn btn-sm btn-primary" id="addLan">' + icon('plus') + 'Lançamento</button></div></div>' + lanTable(lans) + '</div>' +
      (c.observacoes ? '<div class="card"><div class="card-h"><h3>Observações</h3></div><p class="muted" style="margin:0;white-space:pre-line">' + esc(c.observacoes) + '</p></div>' : '') + '</div>');
    $('#edit').onclick = () => formCliente(c);
    if ($('#newPrj')) $('#newPrj').onclick = () => formProjeto(null, { cliente_id: c.id });
    $('#addLan').onclick = () => formLanc(null, { cliente_id: c.id });
    bindPrjActions(); bindLanActions();
  }

  /* ======================= DESENVOLVEDORES ======================= */
  function pgDevs() {
    const rows = S.dev.map((d) => {
      const ativos = S.eq.filter((e) => e.desenvolvedor_id === d.id && e.ativo).map((e) => projeto(e.projeto_id)).filter((p) => p.id);
      const hist = new Set(S.eq.filter((e) => e.desenvolvedor_id === d.id).map((e) => e.projeto_id)).size;
      const venda = devVenda(d);
      return '<tr><td><div class="row" style="gap:12px;flex-wrap:nowrap"><span class="avatar">' + esc(initials(d.nome)) + '</span><div><div class="cell-main">' + esc(d.nome) + '</div><div class="cell-sub">' + esc([d.especialidade, d.email].filter(Boolean).join(' · ') || '—') + '</div></div></div></td>' +
        '<td class="r num"><b>' + (d.fixo_mensal != null ? money(d.fixo_mensal) : '<span class="faint">—</span>') + '</b></td>' +
        '<td class="r num">' + (d.custo_hora != null ? money(d.custo_hora) : '<span class="faint">—</span>') + '</td><td class="r num">' + pct(d.margem_percent, 1) + '</td><td class="r num"><b>' + (venda != null ? money(venda) : '—') + '</b></td>' +
        '<td class="r num">' + (venda != null ? money(venda - d.custo_hora) : '—') + '</td>' +
        '<td>' + (ativos.length ? ativos.map((p) => '<a class="tag" style="text-decoration:none;margin:2px" href="#/projeto/' + p.id + '">' + esc(p.nome) + '</a>').join('') : '<span class="faint">—</span>') + '<div class="cell-sub">' + hist + ' projeto(s) no histórico</div></td>' +
        '<td>' + (d.ativo ? '<span class="badge b-ok">Ativo</span>' : '<span class="badge b-gray">Inativo</span>') + '</td>' +
        '<td class="actions"><button class="btn btn-ghost btn-icon" data-edev="' + d.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-ddev="' + d.id + '" title="Excluir">' + icon('trash') + '</button></td></tr>';
    }).join('');
    const comCusto = S.dev.filter((d) => d.custo_hora != null);
    page('Desenvolvedores', '<button class="btn btn-primary" id="newDev">' + icon('plus') + 'Novo desenvolvedor</button>',
      '<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:20px">' +
      kpi('Desenvolvedores', String(S.dev.length), S.dev.filter((d) => d.ativo).length + ' ativos', 'code', 'dark') +
      kpi('Fixo mensal da equipe', money(sum(S.dev.filter((d) => d.ativo), (d) => d.fixo_mensal)), 'Soma dos devs ativos', 'wallet') +
      kpi('Custo médio/h', comCusto.length ? money(sum(comCusto, (d) => d.custo_hora) / comCusto.length) : '—', comCusto.length + ' com custo definido', 'wallet') +
      kpi('Valor médio/h Branapi', comCusto.length ? money(sum(comCusto, (d) => devVenda(d)) / comCusto.length) : '—', 'Custo + margem', 'trend') +
      kpi('Margem média', S.dev.length ? pct(sum(S.dev, (d) => d.margem_percent) / S.dev.length, 1) : '—', 'Sobre o custo/h', 'pct', 'lime') + '</div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Desenvolvedor</th><th class="r">Fixo mensal</th><th class="r">Custo/h</th><th class="r">Margem</th><th class="r">Valor/h Branapi</th><th class="r">Ganho/h</th><th>Projetos atuais</th><th>Status</th><th></th></tr></thead><tbody>' + (rows || emptyRow(9, 'Nenhum desenvolvedor.')) + '</tbody></table></div>');
    $('#newDev').onclick = () => formDev();
    $$('[data-edev]').forEach((b) => (b.onclick = () => formDev(byId(S.dev, b.dataset.edev))));
    $$('[data-ddev]').forEach((b) => (b.onclick = async () => {
      const d = byId(S.dev, b.dataset.ddev);
      if (S.eq.some((e) => e.desenvolvedor_id === d.id)) return toast(d.nome + ' está no histórico de projetos. Marque como inativo em vez de excluir.', true);
      if (!(await confirmBox('Excluir desenvolvedor', 'Excluir <b>' + esc(d.nome) + '</b>?'))) return;
      try { await api.remove('gestao_desenvolvedores', d.id); toast('Desenvolvedor excluído'); refresh(); } catch (e) { toast(e.message, true); }
    }));
  }
  function formDev(d) {
    const isNew = !d; d = d || { ativo: true, margem_percent: 50 };
    modal({
      title: isNew ? 'Novo desenvolvedor' : 'Editar desenvolvedor',
      body: '<div class="grid g2">' + field({ name: 'nome', label: 'Nome', value: d.nome, required: true, cls: 'spanall' }) +
        field({ name: 'especialidade', label: 'Especialidade', value: d.especialidade, placeholder: 'Full-stack, Mobile, Front-end…' }) + field({ name: 'email', label: 'E-mail', type: 'email', value: d.email }) +
        field({ name: 'telefone', label: 'Telefone', value: d.telefone }) + field({ name: 'pix', label: 'Chave PIX', value: d.pix }) +
        field({ name: 'fixo_mensal', label: 'Fixo mensal (R$)', type: 'number', step: '0.01', min: 0, value: d.fixo_mensal, hint: 'Valor fixo pago todo mês', cls: 'spanall' }) +
        field({ name: 'custo_hora', label: 'Custo da hora (R$)', type: 'number', step: '0.01', min: 0, value: d.custo_hora, hint: 'Quanto pagamos ao dev por hora' }) +
        field({ name: 'margem_percent', label: 'Margem Branapi (%)', type: 'number', step: '0.1', min: 0, value: d.margem_percent, hint: 'Somada ao custo para o valor/h de venda' }) +
        '<div class="field spanall"><div class="plan-box" id="calc"></div></div>' +
        field({ name: 'observacoes', label: 'Observações', type: 'textarea', value: d.observacoes, cls: 'spanall', rows: 2 }) +
        field({ name: 'ativo', label: 'Ativo', type: 'checkbox', value: d.ativo }) + '</div>',
      onOpen: (root) => {
        const calc = () => { const c = num($('[name="custo_hora"]', root).value), m = num($('[name="margem_percent"]', root).value) || 0; $('#calc', root).innerHTML = c == null ? '<span class="muted small">Informe o custo da hora para ver o valor de venda.</span>' : '<div class="row" style="justify-content:space-between"><span class="muted">Valor/h cobrado pela Branapi</span><b class="num" style="font-size:18px">' + money(c * (1 + m / 100)) + '</b></div><div class="small muted">Ganho por hora: ' + money(c * m / 100) + ' · 160 h/mês = ' + money(c * (1 + m / 100) * 160) + '</div>'; };
        root.addEventListener('input', calc); calc();
      },
      actions: [{ label: 'Cancelar' }, {
        label: 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const x = formData(root); required(x, [['nome', 'nome']]);
          const row = { nome: x.nome, especialidade: x.especialidade || null, email: x.email || null, telefone: x.telefone || null, pix: x.pix || null, fixo_mensal: num(x.fixo_mensal), custo_hora: num(x.custo_hora), margem_percent: num(x.margem_percent) || 0, observacoes: x.observacoes || null, ativo: x.ativo };
          if (isNew) await api.insert('gestao_desenvolvedores', row); else await api.update('gestao_desenvolvedores', d.id, row);
          close(); toast('Desenvolvedor salvo'); refresh();
        },
      }],
    });
  }

  /* ======================= ORDENS DE SERVIÇO ======================= */
  function osTable(list) {
    const rows = list.map((o) => {
      const p = o.projeto_id ? projeto(o.projeto_id) : {}; const c = cliente(o.cliente_id); const its = S.osi.filter((i) => i.os_id === o.id);
      return '<tr class="click" data-href="#/os/' + o.id + '"><td class="num"><b>#' + o.numero + '</b></td><td><div class="cell-main">' + esc(o.titulo) + '</div><div class="cell-sub">' + esc([c.nome, p.nome].filter(Boolean).join(' · ') || '—') + '</div></td>' +
        '<td>' + (o.modo === 'custo' ? '<span class="badge b-violet">Valor de custo</span>' : '<span class="badge b-lime">Valor Branapi</span>') + '</td><td class="r num">' + sum(its, (i) => i.horas) + ' h</td><td class="num">' + date(o.data_emissao) + '</td><td>' + badge(OSST, o.status) + '</td><td class="r num"><b>' + money(o.total) + '</b></td>' +
        '<td class="actions"><a class="btn btn-ghost btn-icon" href="#/os/' + o.id + '" title="Ver / imprimir">' + icon('print') + '</a><button class="btn btn-ghost btn-icon" data-eos="' + o.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-dos="' + o.id + '" title="Excluir">' + icon('trash') + '</button></td></tr>';
    }).join('');
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nº</th><th>Ordem de serviço</th><th>Cobrança</th><th class="r">Horas</th><th>Emissão</th><th>Status</th><th class="r">Total</th><th></th></tr></thead><tbody>' + (rows || emptyRow(8, 'Nenhuma ordem de serviço.')) + '</tbody></table></div>';
  }
  function bindOsActions() {
    $$('[data-eos]').forEach((b) => (b.onclick = () => formOs(byId(S.os, b.dataset.eos))));
    $$('[data-dos]').forEach((b) => (b.onclick = () => delOs(byId(S.os, b.dataset.dos))));
    bindRowLinks();
  }
  async function delOs(o) {
    if (!(await confirmBox('Excluir OS', 'Excluir a ordem de serviço <b>#' + o.numero + '</b>?'))) return;
    try { await api.remove('gestao_ordens_servico', o.id); toast('OS excluída'); await loadAll(); if (location.hash.includes(o.id)) location.hash = '#/os'; else render(); } catch (e) { toast(e.message, true); }
  }
  function pgOs() {
    const st = ui.osSt || '';
    const list = S.os.filter((o) => !st || o.status === st);
    page('Ordens de serviço', '<button class="btn btn-primary" id="newOs">' + icon('plus') + 'Nova OS</button>',
      '<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:20px">' +
      kpi('Ordens emitidas', String(S.os.filter((o) => o.status !== 'rascunho' && o.status !== 'cancelada').length), S.os.length + ' no total', 'file', 'dark') +
      kpi('Horas orçadas', sum(S.osi.filter((i) => { const o = byId(S.os, i.os_id); return o && o.status !== 'cancelada'; }), (i) => i.horas) + ' h', 'Todas as OS ativas', 'clock') +
      kpi('Aprovadas / faturadas', money(sum(S.os.filter((o) => o.status === 'aprovada' || o.status === 'faturada'), (o) => o.total)), 'Valor total', 'check') +
      kpi('Em aberto', money(sum(S.os.filter((o) => o.status === 'emitida' || o.status === 'rascunho'), (o) => o.total)), 'Rascunhos e emitidas', 'layers', 'lime') + '</div>' +
      '<div class="toolbar"><div class="seg" id="seg">' + [['', 'Todas']].concat(Object.keys(OSST).map((k) => [k, OSST[k][0]])).map(([k, l]) => '<button data-s="' + k + '" class="' + (st === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>' + osTable(list));
    $('#newOs').onclick = () => formOs();
    $$('#seg [data-s]').forEach((b) => (b.onclick = () => { ui.osSt = b.dataset.s; saveUi(); render(); }));
    bindOsActions();
  }

  function formOs(o, preset) {
    const isNew = !o; o = o || Object.assign({ modo: 'venda', status: 'rascunho', data_emissao: today(), desconto: 0 }, preset || {});
    let itens = isNew ? [] : S.osi.filter((i) => i.os_id === o.id).map((i) => Object.assign({}, i));
    if (!itens.length) itens.push({ desenvolvedor_id: '', descricao: '', horas: 1, custo_hora: 0, valor_hora: 0 });
    const prjOpts = [{ value: '', label: 'Sem projeto' }].concat(S.prj.map((p) => ({ value: p.id, label: p.nome + ' · ' + (cliente(p.cliente_id).nome || '') })));
    const body = '<div class="grid g2">' +
      field({ name: 'titulo', label: 'Título da OS', value: o.titulo, required: true, cls: 'spanall', placeholder: 'Ex.: Desenvolvimento do módulo de relatórios' }) +
      field({ name: 'projeto_id', label: 'Projeto', type: 'select', value: o.projeto_id, options: prjOpts }) +
      field({ name: 'cliente_id', label: 'Cliente', type: 'select', value: o.cliente_id, options: [{ value: '', label: 'Selecione…' }].concat(S.cli.map((c) => ({ value: c.id, label: c.nome }))) }) +
      '</div><div class="grid g4" style="margin-top:14px">' +
      '<div class="field span2"><label>Cobrar pelo</label><div class="seg" id="modo"><button type="button" data-m="venda" class="' + (o.modo === 'venda' ? 'on' : '') + '">Valor Branapi (custo + margem)</button><button type="button" data-m="custo" class="' + (o.modo === 'custo' ? 'on' : '') + '">Só valor de custo</button></div></div>' +
      field({ name: 'status', label: 'Status', type: 'select', value: o.status, options: opts(OSST) }) +
      field({ name: 'data_emissao', label: 'Emissão', type: 'date', value: o.data_emissao }) +
      '</div><p class="section-t" style="margin-top:20px">Horas por desenvolvedor</p>' +
      '<div class="tbl-wrap" style="margin-top:12px"><table class="tbl" style="min-width:680px"><thead><tr><th style="width:24%">Desenvolvedor</th><th>Atividade</th><th class="r" style="width:90px">Horas</th><th class="r" style="width:120px">Valor/h</th><th class="r" style="width:120px">Subtotal</th><th></th></tr></thead><tbody id="its"></tbody></table></div>' +
      '<div class="row" style="margin-top:12px;justify-content:space-between"><button type="button" class="btn btn-sm" id="addIt">' + icon('plus') + 'Adicionar linha</button><div class="row" style="gap:12px"><div class="field" style="width:150px">' + '<label for="f_desconto">Desconto (R$)</label><input class="input" id="f_desconto" name="desconto" type="number" step="0.01" min="0" value="' + esc(o.desconto || 0) + '"></div><div style="text-align:right"><div class="small muted">Total da OS</div><div id="osTot" class="num" style="font-size:24px;font-weight:800;letter-spacing:-.02em"></div><div id="osCmp" class="small muted num"></div></div></div></div>' +
      '<div class="grid g2" style="margin-top:14px">' + field({ name: 'descricao', label: 'Descrição / escopo', type: 'textarea', value: o.descricao, rows: 3 }) + field({ name: 'observacoes', label: 'Observações (aparecem na OS)', type: 'textarea', value: o.observacoes, rows: 3 }) + field({ name: 'validade', label: 'Válida até', type: 'date', value: o.validade }) + '</div>';
    let modo = o.modo;
    const rate = (devId, prjId) => {
      const d = dev(devId); const e = S.eq.find((x) => x.projeto_id === prjId && x.desenvolvedor_id === devId);
      const custo = e && e.custo_hora != null ? Number(e.custo_hora) : d.custo_hora != null ? Number(d.custo_hora) : 0;
      const marg = e && e.margem_percent != null ? Number(e.margem_percent) : Number(d.margem_percent || 0);
      return { custo, venda: round2(custo * (1 + marg / 100)) };
    };
    modal({
      title: isNew ? 'Nova ordem de serviço' : 'Editar OS #' + o.numero, wide: true, body,
      onOpen: (root) => {
        const tb = $('#its', root);
        const prjId = () => $('[name="projeto_id"]', root).value;
        const draw = () => {
          tb.innerHTML = itens.map((it, i) => '<tr data-i="' + i + '"><td><select class="input" data-k="desenvolvedor_id"><option value="">—</option>' + S.dev.filter((d) => d.ativo || d.id === it.desenvolvedor_id).map((d) => '<option value="' + d.id + '"' + (d.id === it.desenvolvedor_id ? ' selected' : '') + '>' + esc(d.nome) + '</option>').join('') + '</select></td>' +
            '<td><input class="input" data-k="descricao" value="' + esc(it.descricao) + '" placeholder="Atividade"></td><td><input class="input num" style="text-align:right" type="number" step="0.5" min="0" data-k="horas" value="' + esc(it.horas) + '"></td>' +
            '<td><input class="input num" style="text-align:right" type="number" step="0.01" min="0" data-k="valor_hora" value="' + esc(it.valor_hora) + '"></td><td class="r num"><b>' + money((Number(it.horas) || 0) * (Number(it.valor_hora) || 0)) + '</b></td>' +
            '<td class="actions"><button type="button" class="btn btn-ghost btn-icon" data-rm="' + i + '">' + icon('trash') + '</button></td></tr>').join('');
          totals();
        };
        const totals = () => {
          const sub = sum(itens, (i) => (Number(i.horas) || 0) * (Number(i.valor_hora) || 0));
          const desc = num($('[name="desconto"]', root).value) || 0;
          $('#osTot', root).textContent = money(Math.max(sub - desc, 0));
          const cost = sum(itens, (i) => (Number(i.horas) || 0) * (Number(i.custo_hora) || 0));
          $('#osCmp', root).textContent = modo === 'venda' ? 'Custo interno: ' + money(cost) + ' · ganho: ' + money(Math.max(sub - desc, 0) - cost) : 'Cobrança sem margem';
        };
        const applyRates = () => itens.forEach((it) => { if (!it.desenvolvedor_id) return; const r = rate(it.desenvolvedor_id, prjId()); it.custo_hora = r.custo; it.valor_hora = modo === 'custo' ? r.custo : r.venda; });
        tb.addEventListener('input', (e) => {
          const tr = e.target.closest('tr'); const i = +tr.dataset.i; const k = e.target.dataset.k; if (!k || k === 'desenvolvedor_id') return;
          itens[i][k] = e.target.value; tr.lastElementChild.previousElementSibling.innerHTML = '<b>' + money((Number(itens[i].horas) || 0) * (Number(itens[i].valor_hora) || 0)) + '</b>'; totals();
        });
        tb.addEventListener('change', (e) => {
          if (e.target.dataset.k !== 'desenvolvedor_id') return;
          const i = +e.target.closest('tr').dataset.i; itens[i].desenvolvedor_id = e.target.value;
          if (e.target.value) { const r = rate(e.target.value, prjId()); itens[i].custo_hora = r.custo; itens[i].valor_hora = modo === 'custo' ? r.custo : r.venda; if (!r.custo) toast('Defina o custo/h de ' + dev(e.target.value).nome + ' no cadastro de desenvolvedores.', true); }
          draw();
        });
        tb.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; itens.splice(+b.dataset.rm, 1); if (!itens.length) itens.push({ desenvolvedor_id: '', descricao: '', horas: 1, custo_hora: 0, valor_hora: 0 }); draw(); });
        $('#addIt', root).onclick = () => { itens.push({ desenvolvedor_id: '', descricao: '', horas: 1, custo_hora: 0, valor_hora: 0 }); draw(); };
        $$('#modo button', root).forEach((b) => (b.onclick = () => { modo = b.dataset.m; $$('#modo button', root).forEach((x) => x.classList.toggle('on', x === b)); applyRates(); draw(); }));
        $('[name="desconto"]', root).oninput = totals;
        $('[name="projeto_id"]', root).onchange = (e) => { const p = projeto(e.target.value); if (p.cliente_id) $('[name="cliente_id"]', root).value = p.cliente_id; applyRates(); draw(); };
        if (isNew && o.projeto_id) {
          const p = projeto(o.projeto_id); $('[name="cliente_id"]', root).value = p.cliente_id || '';
          const team = S.eq.filter((e) => e.projeto_id === p.id && e.ativo);
          if (team.length) { itens = team.map((e) => ({ desenvolvedor_id: e.desenvolvedor_id, descricao: e.papel || '', horas: 1, custo_hora: 0, valor_hora: 0 })); applyRates(); }
        }
        draw();
      },
      actions: [{ label: 'Cancelar' }, {
        label: isNew ? 'Gerar OS' : 'Salvar OS', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['titulo', 'título']]);
          if (!d.cliente_id && !d.projeto_id) throw new Error('Selecione o cliente ou o projeto.');
          const rows = itens.filter((i) => i.descricao || i.desenvolvedor_id).map((i, k) => ({ desenvolvedor_id: i.desenvolvedor_id || null, descricao: i.descricao || (dev(i.desenvolvedor_id).nome ? 'Horas de desenvolvimento — ' + dev(i.desenvolvedor_id).nome : 'Serviço'), horas: Number(i.horas) || 0, custo_hora: Number(i.custo_hora) || 0, valor_hora: Number(i.valor_hora) || 0, ordem: k }));
          if (!rows.length) throw new Error('Adicione ao menos uma linha de horas.');
          const row = { titulo: d.titulo, projeto_id: d.projeto_id || null, cliente_id: d.cliente_id || null, modo, status: d.status, data_emissao: d.data_emissao || today(), validade: d.validade || null, desconto: num(d.desconto) || 0, descricao: d.descricao || null, observacoes: d.observacoes || null };
          const saved = isNew ? await api.insert('gestao_ordens_servico', row) : await api.update('gestao_ordens_servico', o.id, row);
          if (!isNew) await api.removeWhere('gestao_os_itens', 'os_id=eq.' + o.id);
          await api.insertMany('gestao_os_itens', rows.map((r) => Object.assign(r, { os_id: saved.id })));
          close(); toast(isNew ? 'OS #' + saved.numero + ' gerada' : 'OS atualizada'); await loadAll(); location.hash = '#/os/' + saved.id; render();
        },
      }],
    });
  }

  function pgOsView(id) {
    const o = byId(S.os, id);
    if (!o) return page('OS', '', '<a class="back" href="#/os">' + icon('left') + 'Ordens de serviço</a><div class="empty">OS não encontrada.</div>');
    const its = S.osi.filter((i) => i.os_id === o.id); const c = cliente(o.cliente_id); const p = o.projeto_id ? projeto(o.projeto_id) : null;
    const sub = sum(its, (i) => i.subtotal);
    const lancado = S.lan.find((l) => l.observacoes && l.observacoes.includes('OS#' + o.numero));
    page('OS #' + o.numero, '<button class="btn" id="edit">' + icon('edit') + 'Editar</button>' + (lancado ? '' : '<button class="btn" id="lancar">' + icon('wallet') + 'Lançar no financeiro</button>') + '<button class="btn btn-primary" id="print">' + icon('print') + 'Imprimir / PDF</button>',
      '<a class="back no-print" href="#/os">' + icon('left') + 'Ordens de serviço</a>' +
      '<div class="row no-print" style="margin-bottom:16px;gap:10px">' + badge(OSST, o.status) + (o.modo === 'custo' ? '<span class="badge b-violet">Cobrança pelo valor de custo</span>' : '<span class="badge b-lime">Cobrança pelo valor Branapi</span>') + (lancado ? '<span class="badge b-ok">Lançada no financeiro</span>' : '') + '<div class="seg" style="margin-left:auto">' + Object.keys(OSST).map((k) => '<button data-st="' + k + '" class="' + (o.status === k ? 'on' : '') + '">' + OSST[k][0] + '</button>').join('') + '</div></div>' +
      '<div class="os-print"><div class="os-doc"><header><div><div class="brand" style="margin-bottom:14px"><span class="brand-mark">B</span>Branapi</div><h2>Ordem de Serviço</h2><div class="muted small" style="margin-top:4px">Software sob medida · branapi.com</div></div><div class="os-meta"><b>Nº ' + o.numero + '</b>Emissão: ' + date(o.data_emissao) + (o.validade ? '<br>Válida até: ' + date(o.validade) : '') + '</div></header>' +
      '<div class="parties"><div><h4>Cliente</h4><b>' + esc(c.nome || '—') + '</b><div class="small muted">' + esc([c.empresa, c.documento, c.email, c.telefone].filter(Boolean).join(' · ')) + '</div></div><div><h4>Projeto</h4><b>' + esc(p ? p.nome : '—') + '</b><div class="small muted">' + esc(o.titulo) + '</div></div></div>' +
      (o.descricao ? '<p style="white-space:pre-line;margin:0 0 10px">' + esc(o.descricao) + '</p>' : '') +
      '<table><thead><tr><th>Profissional</th><th>Atividade</th><th style="text-align:right">Horas</th><th style="text-align:right">Valor/h</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>' +
      its.map((i) => '<tr><td>' + esc(dev(i.desenvolvedor_id).nome || '—') + '</td><td>' + esc(i.descricao) + '</td><td class="num" style="text-align:right">' + Number(i.horas).toString().replace('.', ',') + '</td><td class="num" style="text-align:right">' + money(i.valor_hora) + '</td><td class="num" style="text-align:right"><b>' + money(i.subtotal) + '</b></td></tr>').join('') + '</tbody></table>' +
      '<div class="tot"><table><tr><td class="muted">Total de horas</td><td class="num" style="text-align:right">' + sum(its, (i) => i.horas).toString().replace('.', ',') + ' h</td></tr><tr><td class="muted">Subtotal</td><td class="num" style="text-align:right">' + money(sub) + '</td></tr>' + (Number(o.desconto) ? '<tr><td class="muted">Desconto</td><td class="num" style="text-align:right">− ' + money(o.desconto) + '</td></tr>' : '') + '<tr class="big"><td>Total</td><td class="num" style="text-align:right">' + money(o.total) + '</td></tr></table></div>' +
      (o.observacoes ? '<p class="small muted" style="white-space:pre-line;margin-top:20px">' + esc(o.observacoes) + '</p>' : '') +
      '<div class="sign"><div>Branapi</div><div>' + esc(c.nome || 'Cliente') + '</div></div></div></div>');
    $('#print').onclick = () => window.print();
    $('#edit').onclick = () => formOs(o);
    $$('[data-st]').forEach((b) => (b.onclick = async () => { try { await api.update('gestao_ordens_servico', o.id, { status: b.dataset.st }); toast('Status atualizado'); refresh(); } catch (e) { toast(e.message, true); } }));
    const lb = $('#lancar');
    if (lb) lb.onclick = () => formLanc(null, { tipo: 'receita', projeto_id: o.projeto_id, cliente_id: o.cliente_id, descricao: 'OS #' + o.numero + ' — ' + o.titulo, valor: o.total, categoria: 'os', observacoes: 'Gerado a partir da OS#' + o.numero });
  }

  /* ======================= FINANCEIRO ======================= */
  function lanTable(list, o) {
    o = o || {};
    const rows = list.map((l) => {
      const st = lstatus(l); const p = l.projeto_id ? projeto(l.projeto_id) : null; const c = cliente(l.cliente_id); const dv = l.desenvolvedor_id ? dev(l.desenvolvedor_id) : null;
      return '<tr><td class="num">' + date(l.vencimento) + '</td><td><div class="cell-main">' + esc(l.descricao) + '</div><div class="cell-sub">' + esc([o.hideProject ? null : c.nome, o.hideProject ? null : p && p.nome, dv && dv.nome].filter(Boolean).join(' · ') || (LCAT[l.categoria] || l.categoria)) + '</div></td>' +
        '<td><span class="tag">' + esc(LCAT[l.categoria] || l.categoria) + '</span></td>' +
        '<td class="r num" style="' + (l.tipo === 'despesa' ? 'color:var(--bad)' : '') + '"><b>' + (l.tipo === 'despesa' ? '− ' : '') + money(l.valor) + '</b></td>' +
        '<td>' + badge(LST, st) + '</td><td class="num small">' + (l.data_pagamento ? date(l.data_pagamento) : '—') + '</td>' +
        '<td class="actions">' + (l.status === 'pendente' ? '<button class="btn btn-sm" data-pay="' + l.id + '">' + icon('check') + 'Baixar</button>' : l.status === 'pago' ? '<button class="btn btn-sm btn-ghost" data-unpay="' + l.id + '" title="Voltar para pendente">Estornar</button>' : '') +
        '<button class="btn btn-ghost btn-icon" data-elan="' + l.id + '" title="Editar">' + icon('edit') + '</button><button class="btn btn-ghost btn-icon" data-dlan="' + l.id + '" title="Excluir">' + icon('trash') + '</button></td></tr>';
    }).join('');
    const rec = list.filter((l) => l.tipo === 'receita' && l.status !== 'cancelado'), dsp = list.filter((l) => l.tipo === 'despesa' && l.status !== 'cancelado');
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Vencimento</th><th>Descrição</th><th>Categoria</th><th class="r">Valor</th><th>Status</th><th>Pago em</th><th></th></tr></thead><tbody>' + (rows || emptyRow(7, 'Nenhum lançamento.')) + '</tbody>' +
      (list.length ? '<tfoot><tr><td colspan="3">' + list.length + ' lançamentos · recebido ' + money(sum(rec.filter((l) => l.status === 'pago'), (l) => l.valor)) + ' · pendente ' + money(sum(rec.filter((l) => l.status === 'pendente'), (l) => l.valor)) + (dsp.length ? ' · despesas ' + money(sum(dsp, (l) => l.valor)) : '') + '</td><td class="r num">' + money(sum(rec, (l) => l.valor) - sum(dsp, (l) => l.valor)) + '</td><td colspan="3"></td></tr></tfoot>' : '') + '</table></div>';
  }
  function bindLanActions() {
    $$('[data-pay]').forEach((b) => (b.onclick = () => formBaixa(byId(S.lan, b.dataset.pay))));
    $$('[data-unpay]').forEach((b) => (b.onclick = async () => { try { await api.update('gestao_lancamentos', b.dataset.unpay, { status: 'pendente', data_pagamento: null }); toast('Voltou para pendente'); refresh(); } catch (e) { toast(e.message, true); } }));
    $$('[data-elan]').forEach((b) => (b.onclick = () => formLanc(byId(S.lan, b.dataset.elan))));
    $$('[data-dlan]').forEach((b) => (b.onclick = async () => {
      const l = byId(S.lan, b.dataset.dlan);
      if (!(await confirmBox('Excluir lançamento', 'Excluir <b>' + esc(l.descricao) + '</b> (' + money(l.valor) + ')?'))) return;
      try { await api.remove('gestao_lancamentos', l.id); toast('Lançamento excluído'); refresh(); } catch (e) { toast(e.message, true); }
    }));
  }
  function formBaixa(l) {
    modal({
      title: 'Confirmar pagamento',
      body: '<p style="margin:0 0 16px"><b>' + esc(l.descricao) + '</b><br><span class="muted">Vencimento ' + date(l.vencimento) + '</span></p><div class="grid g2">' +
        field({ name: 'valor', label: 'Valor pago (R$)', type: 'number', step: '0.01', value: l.valor }) + field({ name: 'data_pagamento', label: 'Data do pagamento', type: 'date', value: today() }) +
        field({ name: 'forma', label: 'Forma', type: 'select', value: l.forma || 'pix', options: ['pix', 'transferencia', 'boleto', 'cartao', 'dinheiro', 'outro'].map((x) => ({ value: x, label: { pix: 'PIX', transferencia: 'Transferência', boleto: 'Boleto', cartao: 'Cartão', dinheiro: 'Dinheiro', outro: 'Outro' }[x] })), cls: 'spanall' }) + '</div>',
      actions: [{ label: 'Cancelar' }, { label: 'Confirmar pagamento', cls: 'btn-primary', onClick: async (close, root) => { const d = formData(root); await api.update('gestao_lancamentos', l.id, { status: 'pago', valor: num(d.valor) || l.valor, data_pagamento: d.data_pagamento || today(), forma: d.forma }); close(); toast('Pagamento registrado'); refresh(); } }],
    });
  }
  function formLanc(l, preset) {
    const isNew = !l || !l.id; l = l || Object.assign({ tipo: 'receita', status: 'pendente', vencimento: today(), categoria: 'parcela' }, preset || {});
    const body = '<div class="grid g2">' +
      '<div class="field spanall"><label>Tipo</label><div class="seg" id="tipo"><button type="button" data-t="receita" class="' + (l.tipo === 'receita' ? 'on' : '') + '">Receita (entrada)</button><button type="button" data-t="despesa" class="' + (l.tipo === 'despesa' ? 'on' : '') + '">Despesa (saída)</button></div></div>' +
      field({ name: 'descricao', label: 'Descrição', value: l.descricao, required: true, cls: 'spanall' }) +
      field({ name: 'projeto_id', label: 'Projeto', type: 'select', value: l.projeto_id, options: [{ value: '', label: 'Sem projeto' }].concat(S.prj.map((p) => ({ value: p.id, label: p.nome + ' · ' + (cliente(p.cliente_id).nome || '') }))) }) +
      field({ name: 'cliente_id', label: 'Cliente', type: 'select', value: l.cliente_id, options: [{ value: '', label: '—' }].concat(S.cli.map((c) => ({ value: c.id, label: c.nome }))) }) +
      field({ name: 'categoria', label: 'Categoria', type: 'select', value: l.categoria, options: opts(LCAT) }) +
      field({ name: 'desenvolvedor_id', label: 'Desenvolvedor (despesa)', type: 'select', value: l.desenvolvedor_id, options: [{ value: '', label: '—' }].concat(S.dev.map((d) => ({ value: d.id, label: d.nome }))) }) +
      field({ name: 'valor', label: 'Valor (R$)', type: 'number', step: '0.01', min: 0, value: l.valor, required: true }) +
      field({ name: 'vencimento', label: 'Vencimento', type: 'date', value: l.vencimento, required: true }) +
      field({ name: 'status', label: 'Status', type: 'select', value: l.status, options: [{ value: 'pendente', label: 'Pendente' }, { value: 'pago', label: 'Pago' }, { value: 'cancelado', label: 'Cancelado' }] }) +
      field({ name: 'data_pagamento', label: 'Data do pagamento', type: 'date', value: l.data_pagamento, hint: 'Se pago e vazio, usa hoje' }) +
      field({ name: 'observacoes', label: 'Observações', type: 'textarea', value: l.observacoes, cls: 'spanall', rows: 2 }) + '</div>' +
      (isNew ? '<div class="plan-box" style="margin-top:14px"><div class="grid g2">' + field({ name: 'repetir', label: 'Repetir mensalmente (nº de meses)', type: 'number', min: 1, value: 1, hint: '1 = só este lançamento' }) + '</div></div>' : '');
    let tipo = l.tipo;
    modal({
      title: isNew ? 'Novo lançamento' : 'Editar lançamento', wide: true, body,
      onOpen: (root) => {
        $$('#tipo button', root).forEach((b) => (b.onclick = () => { tipo = b.dataset.t; $$('#tipo button', root).forEach((x) => x.classList.toggle('on', x === b)); }));
        $('[name="projeto_id"]', root).onchange = (e) => { const p = projeto(e.target.value); if (p.cliente_id) $('[name="cliente_id"]', root).value = p.cliente_id; };
      },
      actions: [{ label: 'Cancelar' }, {
        label: 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['descricao', 'descrição'], ['valor', 'valor'], ['vencimento', 'vencimento']]);
          const row = { tipo, descricao: d.descricao, projeto_id: d.projeto_id || null, cliente_id: d.cliente_id || null, categoria: d.categoria, desenvolvedor_id: d.desenvolvedor_id || null, valor: num(d.valor), vencimento: d.vencimento, status: d.status, data_pagamento: d.status === 'pago' ? (d.data_pagamento || today()) : null, observacoes: d.observacoes || null };
          if (isNew) {
            const n = Math.max(1, parseInt(d.repetir || '1', 10));
            const rows = Array.from({ length: n }, (_, i) => Object.assign({}, row, { vencimento: addMonths(row.vencimento, i), descricao: n > 1 ? row.descricao + ' (' + (i + 1) + '/' + n + ')' : row.descricao, status: i === 0 ? row.status : 'pendente', data_pagamento: i === 0 ? row.data_pagamento : null }));
            await api.insertMany('gestao_lancamentos', rows);
          } else await api.update('gestao_lancamentos', l.id, row);
          close(); toast('Lançamento salvo'); refresh();
        },
      }],
    });
  }

  function pgFinanceiro() {
    const f = ui.finF || (ui.finF = { q: '', tipo: '', st: '', cli: '', mes: '' });
    const base = S.lan.filter((l) => inYear(l.vencimento) || (l.data_pagamento && inYear(l.data_pagamento)));
    // filtros sem o mês (o gráfico mostra os 12 meses) e com o mês (tabela e indicadores)
    const filt = (arr, comMes) => {
      let r = arr;
      if (comMes && f.mes) r = r.filter((l) => l.vencimento.slice(5, 7) === f.mes);
      if (f.tipo) r = r.filter((l) => l.tipo === f.tipo);
      if (f.st) r = r.filter((l) => lstatus(l) === f.st);
      if (f.cli) r = r.filter((l) => l.cliente_id === f.cli);
      if (f.q) { const q = f.q.toLowerCase(); r = r.filter((l) => (l.descricao + ' ' + (cliente(l.cliente_id).nome || '') + ' ' + (projeto(l.projeto_id).nome || '')).toLowerCase().includes(q)); }
      return r;
    };
    const list = filt(base, true);
    const filtered = !!(f.mes || f.tipo || f.st || f.cli || f.q);
    const recs = list.filter((l) => l.tipo === 'receita' && l.status !== 'cancelado');
    const recebido = sum(recs.filter((l) => l.status === 'pago'), (l) => l.valor);
    const pend = sum(recs.filter((l) => lstatus(l) === 'pendente'), (l) => l.valor);
    const atrL = recs.filter((l) => lstatus(l) === 'atrasado');
    const atr = sum(atrL, (l) => l.valor);
    const desp = sum(list.filter((l) => l.tipo === 'despesa' && l.status === 'pago'), (l) => l.valor);
    const refY = ui.year === 'todos' ? String(new Date().getFullYear()) : ui.year;
    const chartBase = filt(S.lan, false);
    const m = (fn) => MES.map((_, i) => sum(chartBase.filter((l) => fn(l, refY + '-' + String(i + 1).padStart(2, '0'))), (l) => l.valor));
    const entr = m((l, k) => l.tipo === 'receita' && l.status === 'pago' && String(l.data_pagamento || l.vencimento).slice(0, 7) === k);
    const prev = m((l, k) => l.tipo === 'receita' && l.status === 'pendente' && l.vencimento.slice(0, 7) === k);
    const said = m((l, k) => l.tipo === 'despesa' && l.status !== 'cancelado' && l.vencimento.slice(0, 7) === k);
    const hasDesp = said.some((v) => v > 0);
    page('Financeiro', yearSelect('yearSel') + '<button class="btn" id="csv">' + icon('download') + 'CSV</button><button class="btn btn-primary" id="newLan">' + icon('plus') + 'Lançamento</button>',
      '<div class="stack"><div class="kpis">' +
      kpi('Recebido', money(recebido), (ui.year === 'todos' ? 'Total' : 'Em ' + ui.year) + (filtered ? ' · com filtros' : ''), 'trend', 'dark') +
      kpi('A receber', money(pend), ui.year === 'todos' ? 'Parcelas em dia' : 'Vencendo em ' + ui.year + ' (em dia)', 'clock') +
      kpi('Em atraso', money(atr), atrL.length + ' parcela(s) vencida(s)', 'alert') +
      kpi('Despesas pagas', money(desp), 'Saídas no período', 'wallet') +
      kpi('Saldo do período', money(recebido - desp), 'Recebido − despesas', 'pct', 'lime') + '</div>' +
      '<div class="card"><div class="card-h"><div><h3>Fluxo de caixa ' + refY + '</h3><div class="sub">Entradas recebidas e previstas' + (hasDesp ? ' · linha = despesas' : '') + '</div></div><div class="right legend"><span><i style="background:#0f1214"></i>Recebido</span><span><i style="background:#c5ff41"></i>Previsto</span>' + (hasDesp ? '<span><i style="background:#e5527a"></i>Despesas</span>' : '') + '</div></div>' +
      barChart(MES, [{ name: 'Recebido', color: '#0f1214', values: entr }, { name: 'Previsto', color: '#c5ff41', values: prev }], { height: 230, line: hasDesp ? { name: 'Despesas', color: '#e5527a', values: said } : null }) + '</div>' +
      '<div><div class="toolbar"><div class="search">' + icon('search') + '<input class="input" id="q" placeholder="Buscar lançamento, cliente ou projeto" value="' + esc(f.q) + '"></div>' +
      '<select class="input" id="fmes"><option value="">Todos os meses</option>' + MES_LONGO.map((n, i) => { const v = String(i + 1).padStart(2, '0'); return '<option value="' + v + '"' + (f.mes === v ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' +
      '<select class="input" id="ftipo"><option value="">Receitas e despesas</option><option value="receita"' + (f.tipo === 'receita' ? ' selected' : '') + '>Receitas</option><option value="despesa"' + (f.tipo === 'despesa' ? ' selected' : '') + '>Despesas</option></select>' +
      '<select class="input" id="fst"><option value="">Todos os status</option>' + Object.keys(LST).map((k) => '<option value="' + k + '"' + (f.st === k ? ' selected' : '') + '>' + LST[k][0] + '</option>').join('') + '</select>' +
      '<select class="input" id="fcli"><option value="">Todos os clientes</option>' + S.cli.map((c) => '<option value="' + c.id + '"' + (f.cli === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>').join('') + '</select>' +
      ((f.q || f.mes || f.tipo || f.st || f.cli) ? '<button class="btn btn-ghost btn-sm" id="clr">Limpar filtros</button>' : '') + '</div>' + lanTable(list) + '</div></div>');
    $('#yearSel').onchange = (e) => { ui.year = e.target.value; saveUi(); render(); };
    $('#newLan').onclick = () => formLanc();
    const upd = () => { f.q = $('#q').value; f.mes = $('#fmes').value; f.tipo = $('#ftipo').value; f.st = $('#fst').value; f.cli = $('#fcli').value; saveUi(); };
    $('#q').oninput = debounce(() => { upd(); render(); const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    ['#fmes', '#ftipo', '#fst', '#fcli'].forEach((s) => ($(s).onchange = () => { upd(); render(); }));
    const clr = $('#clr'); if (clr) clr.onclick = () => { ui.finF = { q: '', tipo: '', st: '', cli: '', mes: '' }; saveUi(); render(); };
    $('#csv').onclick = () => {
      const head = ['Vencimento', 'Tipo', 'Descrição', 'Cliente', 'Projeto', 'Categoria', 'Valor', 'Status', 'Pago em'];
      const lines = [head].concat(list.map((l) => [l.vencimento, l.tipo, l.descricao, cliente(l.cliente_id).nome || '', projeto(l.projeto_id).nome || '', LCAT[l.categoria] || l.categoria, String(l.valor).replace('.', ','), LST[lstatus(l)][0], l.data_pagamento || '']));
      const csv = '﻿' + lines.map((r) => r.map((x) => '"' + String(x).replace(/"/g, '""') + '"').join(';')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'financeiro-branapi-' + ui.year + '.csv'; a.click();
    };
    bindLanActions();
  }


  /* ======================= CRM ======================= */
  const ETAPAS = {
    lead: ['Novo lead', '#9aa3ad'], frio: ['Lead frio', '#7fb3d5'], contato: ['Em contato', '#2f80ed'], analise: ['Em análise', '#6b4de6'],
    proposta: ['Proposta enviada', '#b44de6'], negociacao: ['Negociação', '#f29f4b'], standby: ['Stand-by', '#c3c8cf'], ganho: ['Ganho', '#9bd31c'], perdido: ['Perdido', '#e5527a'],
  };
  const ETAPA_PROB = { lead: 20, frio: 10, contato: 30, analise: 40, proposta: 50, negociacao: 70, standby: 10, ganho: 100, perdido: 0 };
  const PRODUTOS = ['Gateway de pagamento', 'Plataforma de infoprodutos', 'Loja virtual', 'Sistema base', 'Sistema sob medida', 'CRM / agendamento', 'Site', 'Aplicativo', 'Outro'];
  const ORIG_OP = ['', 'Indicação', 'Site', 'Instagram', 'WhatsApp', 'Google', 'Tráfego pago', 'Cliente atual', 'Outro'];
  const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const opMes = (o) => String(o.data_lead || o.created_at || '').slice(0, 7);
  const mesLbl = (ym) => (ym ? MES_C[Number(ym.slice(5, 7)) - 1] + '/' + ym.slice(0, 4) : '—');
  const opNome = (o) => cliente(o.cliente_id).nome || o.contato_nome || o.empresa || 'Sem contato';
  function opCard(o) {
    const late = o.proximo_contato && o.proximo_contato < TODAY && !['ganho', 'perdido'].includes(o.etapa);
    const vals = [];
    if (o.valor_estimado != null) vals.push('<b class="num">' + money(o.valor_estimado) + '</b>' + (o.valor_avista != null ? '<span class="small muted">parcelado</span>' : ''));
    if (o.valor_avista != null) vals.push('<b class="num">' + money(o.valor_avista) + '</b><span class="small muted">à vista</span>');
    return '<div class="kcard" draggable="true" data-op="' + o.id + '">' +
      '<div class="kc-top">' + (o.produto ? '<span class="kc-prod">' + esc(o.produto) + '</span>' : '<span class="kc-prod kc-none">Produto a definir</span>') + '<span class="kc-mes" title="Mês em que o lead chegou">' + mesLbl(opMes(o)) + '</span></div>' +
      '<div class="kc-name">' + esc(opNome(o)) + '</div>' +
      (o.empresa && o.empresa !== opNome(o) ? '<div class="small muted">' + esc(o.empresa) + '</div>' : '') +
      (vals.length ? '<div class="kc-vals">' + vals.map((v) => '<div>' + v + '</div>').join('') + '</div>' : '<div class="kc-vals faint small">Sem valor ainda</div>') +
      (o.condicao_pagamento ? '<div class="kc-cond">' + esc(o.condicao_pagamento) + '</div>' : '') +
      ((o.proximo_contato || o.contato_telefone || o.projeto_id) ? '<div class="kc-foot">' +
        (o.proximo_contato ? '<span class="badge ' + (late ? 'b-bad' : 'b-gray') + '">' + icon('clock') + date(o.proximo_contato) + '</span>' : '') +
        (o.contato_telefone ? '<span class="small muted">' + esc(o.contato_telefone) + '</span>' : '') +
        (o.projeto_id ? '<a class="small" href="#/projeto/' + o.projeto_id + '">Ver projeto →</a>' : '') + '</div>' : '') +
      '</div>';
  }
  function pgCrm() {
    const f = ui.crmF || (ui.crmF = { q: '', prod: '', mes: '', fechadas: false });
    const q = (f.q || '').toLowerCase();
    let list = S.op.filter((o) => !q || [o.titulo, o.contato_nome, o.empresa, o.produto, o.observacoes, cliente(o.cliente_id).nome].join(' ').toLowerCase().includes(q));
    if (f.prod) list = list.filter((o) => (o.produto || '') === (f.prod === '_none' ? '' : f.prod));
    if (f.mes) list = list.filter((o) => opMes(o) === f.mes);
    const abertas = S.op.filter((o) => !['ganho', 'perdido'].includes(o.etapa));
    const ativas = abertas.filter((o) => !['frio', 'standby'].includes(o.etapa));
    const ganhas = S.op.filter((o) => o.etapa === 'ganho'), perdidas = S.op.filter((o) => o.etapa === 'perdido');
    const valor = (o) => Number(o.valor_estimado != null ? o.valor_estimado : o.valor_avista) || 0;
    const pond = sum(abertas, (o) => valor(o) * (o.probabilidade != null ? o.probabilidade : ETAPA_PROB[o.etapa]) / 100);
    const meses = Array.from(new Set(S.op.map(opMes).filter(Boolean))).sort().reverse();
    const prods = Array.from(new Set(S.op.map((o) => o.produto).filter(Boolean))).sort();
    const cols = Object.keys(ETAPAS).filter((k) => f.fechadas || !['ganho', 'perdido'].includes(k));
    const col = (k) => {
      const items = list.filter((o) => o.etapa === k).sort((a, b) => (opMes(b) + (b.updated_at || '')).localeCompare(opMes(a) + (a.updated_at || '')));
      return '<div class="kcol" data-col="' + k + '"><div class="kcol-h"><i style="background:' + ETAPAS[k][1] + '"></i><span class="kcol-t">' + ETAPAS[k][0] + '</span><span class="count">' + items.length + '</span>' +
        '<span class="kcol-v num">' + (sum(items, valor) ? moneyShort(sum(items, valor)) : '') + '</span></div><div class="kcol-b">' + (items.map(opCard).join('') || '<div class="kempty">Arraste para cá</div>') + '</div></div>';
    };
    page('CRM', '<button class="btn btn-primary" id="newOp">' + icon('plus') + 'Novo lead</button>',
      '<div class="kpis" style="margin-bottom:20px">' +
      kpi('Leads abertos', String(abertas.length), ativas.length + ' ativos · ' + (abertas.length - ativas.length) + ' frios ou em stand-by', 'funnel', 'dark') +
      kpi('Em negociação', money(sum(S.op.filter((o) => ['proposta', 'negociacao'].includes(o.etapa)), valor)), S.op.filter((o) => ['proposta', 'negociacao'].includes(o.etapa)).length + ' com proposta', 'wallet') +
      kpi('Previsão ponderada', money(pond), 'Valor × chance de fechar', 'trend') +
      kpi('Ganhos', String(ganhas.length), money(sum(ganhas, valor)), 'check') +
      kpi('Taxa de conversão', ganhas.length + perdidas.length ? pct((ganhas.length / (ganhas.length + perdidas.length)) * 100) : '—', perdidas.length + ' perdido(s)', 'pct', 'lime') + '</div>' +
      '<div class="toolbar"><div class="search">' + icon('search') + '<input class="input" id="q" placeholder="Buscar lead, empresa ou produto" value="' + esc(f.q || '') + '"></div>' +
      '<select class="input" id="fprod"><option value="">Todos os produtos</option>' + prods.map((p) => '<option' + (f.prod === p ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '<option value="_none"' + (f.prod === '_none' ? ' selected' : '') + '>Produto a definir</option></select>' +
      '<select class="input" id="fmes"><option value="">Todos os meses</option>' + meses.map((m) => '<option value="' + m + '"' + (f.mes === m ? ' selected' : '') + '>Leads de ' + mesLbl(m) + '</option>').join('') + '</select>' +
      '<label class="check-inline"><input type="checkbox" id="ffech"' + (f.fechadas ? ' checked' : '') + '> Mostrar ganhos e perdidos</label>' +
      ((f.q || f.prod || f.mes) ? '<button class="btn btn-ghost btn-sm" id="clrO">Limpar filtros</button>' : '') +
      '<div class="right small muted" style="align-self:center">' + list.filter((o) => cols.includes(o.etapa)).length + ' leads · arraste os cards entre as etapas</div></div>' +
      '<div class="kboard"><div class="kanban2" style="grid-template-columns:repeat(' + cols.length + ',264px)">' + cols.map(col).join('') + '</div></div>');
    $('#newOp').onclick = () => formOp();
    const keep = () => { saveUi(); render(); };
    $('#q').oninput = debounce(() => { f.q = $('#q').value; keep(); const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    $('#fprod').onchange = () => { f.prod = $('#fprod').value; keep(); };
    $('#fmes').onchange = () => { f.mes = $('#fmes').value; keep(); };
    $('#ffech').onchange = () => { f.fechadas = $('#ffech').checked; keep(); };
    if ($('#clrO')) $('#clrO').onclick = () => { Object.assign(f, { q: '', prod: '', mes: '' }); keep(); };
    $$('.kcard').forEach((c) => {
      c.addEventListener('click', (e) => { if (e.target.closest('a')) return; formOp(byId(S.op, c.dataset.op)); });
      c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', c.dataset.op); c.classList.add('drag'); });
      c.addEventListener('dragend', () => c.classList.remove('drag'));
    });
    $$('.kcol').forEach((col) => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', () => col.classList.remove('over'));
      col.addEventListener('drop', async (e) => {
        e.preventDefault(); col.classList.remove('over');
        const o = byId(S.op, e.dataTransfer.getData('text/plain')); const et = col.dataset.col;
        if (!o || o.etapa === et) return;
        const ch = { etapa: et, probabilidade: ETAPA_PROB[et] };
        try { await api.update('gestao_oportunidades', o.id, ch); Object.assign(o, ch); toast('Movido para ' + ETAPAS[et][0]); if (et === 'ganho' && !o.projeto_id) ganhoProjeto(o); else refresh(); } catch (err) { toast(err.message, true); }
      });
    });
  }
  function ganhoProjeto(o) {
    modal({
      title: 'Lead ganho 🎉', body: '<p style="margin:0" class="muted">Quer criar o projeto de <b>' + esc(o.titulo) + '</b> agora? ' + (o.cliente_id ? '' : 'O contato será cadastrado como cliente.') + '</p>',
      actions: [{ label: 'Agora não', onClick: (c) => { c(); refresh(); } }, {
        label: 'Criar projeto', cls: 'btn-primary', onClick: async (close) => {
          let cid = o.cliente_id;
          if (!cid) { const c = await api.insert('gestao_clientes', { nome: o.contato_nome || o.empresa || o.titulo, empresa: o.empresa || null, email: o.contato_email || null, telefone: o.contato_telefone || null, origem: o.origem || null, status: 'ativo' }); cid = c.id; await api.update('gestao_oportunidades', o.id, { cliente_id: cid }); }
          close(); await loadAll(); render();
          formProjeto(null, { cliente_id: cid, nome: o.titulo, valor_total: o.valor_estimado != null ? o.valor_estimado : o.valor_avista, descricao: [o.condicao_pagamento, o.observacoes].filter(Boolean).join('\n'), _op: o.id });
        },
      }],
    });
  }
  function formOp(o) {
    const isNew = !o; o = o || { etapa: 'lead', probabilidade: ETAPA_PROB.lead, data_lead: TODAY.slice(0, 7) + '-01' };
    const prodOpts = [''].concat(PRODUTOS, o.produto && !PRODUTOS.includes(o.produto) ? [o.produto] : []);
    modal({
      title: isNew ? 'Novo lead' : 'Editar lead', wide: true,
      body: '<div class="grid g2">' + field({ name: 'titulo', label: 'O que está sendo vendido', value: o.titulo, required: true, cls: 'spanall', placeholder: 'Ex.: Gateway de pagamento — Fulano' }) +
        field({ name: 'produto', label: 'Produto', type: 'select', value: o.produto || '', options: prodOpts.map((x) => ({ value: x, label: x || 'A definir' })) }) +
        field({ name: 'cliente_id', label: 'Cliente já cadastrado', type: 'select', value: o.cliente_id, options: [{ value: '', label: 'Não é cliente ainda' }].concat(S.cli.map((c) => ({ value: c.id, label: c.nome }))) }) +
        field({ name: 'contato_nome', label: 'Nome do contato', value: o.contato_nome }) + field({ name: 'empresa', label: 'Empresa', value: o.empresa }) +
        field({ name: 'contato_telefone', label: 'Telefone / WhatsApp', value: o.contato_telefone }) + field({ name: 'contato_email', label: 'E-mail', type: 'email', value: o.contato_email }) +
        '</div><div class="grid g4" style="margin-top:14px">' +
        field({ name: 'etapa', label: 'Etapa', type: 'select', value: o.etapa, options: Object.keys(ETAPAS).map((k) => ({ value: k, label: ETAPAS[k][0] })) }) +
        field({ name: 'data_lead', label: 'Mês do lead', type: 'month', value: String(o.data_lead || '').slice(0, 7) }) +
        field({ name: 'probabilidade', label: 'Chance de fechar (%)', type: 'number', min: 0, max: 100, step: 5, value: o.probabilidade }) +
        field({ name: 'proximo_contato', label: 'Próximo contato', type: 'date', value: o.proximo_contato }) +
        field({ name: 'valor_estimado', label: 'Valor parcelado (R$)', type: 'number', step: '0.01', min: 0, value: o.valor_estimado }) +
        field({ name: 'valor_avista', label: 'Valor à vista (R$)', type: 'number', step: '0.01', min: 0, value: o.valor_avista }) +
        field({ name: 'condicao_pagamento', label: 'Condição de pagamento', value: o.condicao_pagamento, cls: 'span2', placeholder: 'Ex.: entrada de 50% + 2 parcelas' }) +
        field({ name: 'origem', label: 'Origem', type: 'select', value: o.origem || '', cls: 'span2', options: ORIG_OP.map((x) => ({ value: x, label: x || '—' })) }) +
        field({ name: 'motivo_perda', label: 'Motivo da perda / stand-by', value: o.motivo_perda, cls: 'span2' }) +
        field({ name: 'observacoes', label: 'Anotações', type: 'textarea', value: o.observacoes, cls: 'spanall' }) + '</div>',
      onOpen: (root) => { const et = $('[name="etapa"]', root), pr = $('[name="probabilidade"]', root); et.addEventListener('change', () => { pr.value = ETAPA_PROB[et.value]; }); },
      actions: (isNew ? [] : [{ label: icon('trash') + 'Excluir', cls: 'btn-danger left', onClick: async (close) => { if (!(await confirmBox('Excluir lead', 'Excluir <b>' + esc(o.titulo) + '</b>?'))) return; await api.remove('gestao_oportunidades', o.id); close(); toast('Lead excluído'); refresh(); } }]).concat([{ label: 'Cancelar' }, {
        label: 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root); required(d, [['titulo', 'título']]);
          const row = { titulo: d.titulo, produto: d.produto || null, cliente_id: d.cliente_id || null, contato_nome: d.contato_nome || null, empresa: d.empresa || null, contato_telefone: d.contato_telefone || null, contato_email: d.contato_email || null, etapa: d.etapa, data_lead: d.data_lead ? d.data_lead + '-01' : null, valor_estimado: num(d.valor_estimado), valor_avista: num(d.valor_avista), condicao_pagamento: d.condicao_pagamento || null, probabilidade: num(d.probabilidade), proximo_contato: d.proximo_contato || null, origem: d.origem || null, motivo_perda: d.motivo_perda || null, observacoes: d.observacoes || null };
          const saved = isNew ? await api.insert('gestao_oportunidades', row) : await api.update('gestao_oportunidades', o.id, row);
          close(); toast('Lead salvo');
          if (row.etapa === 'ganho' && o.etapa !== 'ganho' && !saved.projeto_id) { await loadAll(); ganhoProjeto(saved); } else refresh();
        },
      }]),
    });
  }


  /* ======================= USUÁRIOS E PERMISSÕES ======================= */
  const PERM_KEYS = ['dashboard', 'crm', 'projetos', 'clientes', 'devs', 'os', 'financeiro', 'usuarios'];
  let USERS = null;
  const genPass = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; const b = new Uint32Array(12); crypto.getRandomValues(b); return Array.from(b, (x) => a[x % a.length]).join('') + '!' + ((b[0] % 90) + 10); };
  async function pgUsuarios() {
    page('Usuários e permissões', '<button class="btn btn-primary" id="newUser">' + icon('plus') + 'Novo usuário</button>', '<div class="loading"><span class="spin"></span>Carregando usuários…</div>');
    $('#newUser').onclick = () => formUser();
    try { USERS = (await api.fn('gestao-usuarios', { action: 'list' })).users; }
    catch (e) { if (location.hash.startsWith('#/usuarios')) $('#view').innerHTML = '<div class="alert alert-bad">' + esc(e.message) + '</div>'; return; }
    if (!location.hash.startsWith('#/usuarios')) return;
    const rows = USERS.map((u) => '<tr><td class="col-main"><div class="row" style="gap:10px;flex-wrap:nowrap"><span class="avatar">' + esc(initials(u.nome || u.email)) + '</span><div><div class="cell-main">' + esc(u.nome || u.email) + (u.voce ? ' <span class="tag">você</span>' : '') + '</div><div class="cell-sub">' + esc(u.email) + '</div></div></div></td>' +
      '<td>' + (u.admin_total ? '<span class="badge b-lime">Administrador total</span>' : (u.permissoes.length ? '<div class="perm-tags">' + u.permissoes.map((k) => '<span class="tag">' + esc(PERM_LABEL[k] || k) + '</span>').join('') + '</div>' : '<span class="faint">Nenhum menu</span>')) + '</td>' +
      '<td>' + (u.ativo ? '<span class="badge b-ok">Ativo</span>' : '<span class="badge b-gray">Desativado</span>') + '</td>' +
      '<td class="num small">' + (u.last_sign_in_at ? date(u.last_sign_in_at) : '<span class="faint">nunca entrou</span>') + '</td>' +
      '<td class="actions">' + ((u.admin_total && !ME.admin) ? '' : '<button class="btn btn-ghost btn-icon" data-eu="' + u.user_id + '" title="Editar permissões / trocar senha">' + icon('edit') + '</button>' + (u.voce ? '' : '<button class="btn btn-ghost btn-icon" data-du="' + u.user_id + '" title="Remover acesso">' + icon('trash') + '</button>')) + '</td></tr>').join('');
    $('#view').innerHTML = '<div class="stack"><div class="alert alert-info">Cada menu do sistema é uma permissão. O usuário vê no menu lateral somente o que estiver marcado. <b>Administrador total</b> vê e edita tudo.</div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Usuário</th><th>Menus liberados</th><th>Status</th><th>Último acesso</th><th></th></tr></thead><tbody>' + (rows || emptyRow(5, 'Nenhum usuário.')) + '</tbody></table></div></div>';
    $$('[data-eu]').forEach((b) => (b.onclick = () => formUser(USERS.find((u) => u.user_id === b.dataset.eu))));
    $$('[data-du]').forEach((b) => (b.onclick = async () => {
      const u = USERS.find((x) => x.user_id === b.dataset.du);
      if (!(await confirmBox('Remover acesso', 'Remover o acesso de <b>' + esc(u.nome || u.email) + '</b> à gestão? ' + (u.criado_pela_gestao ? 'O login (e-mail e senha) criado aqui também será apagado.' : 'A conta continua existindo em outros sistemas Branapi, só perde o acesso à gestão.'), 'Remover'))) return;
      try { await api.fn('gestao-usuarios', { action: 'delete', user_id: u.user_id }); toast('Acesso removido'); pgUsuarios(); } catch (e) { toast(e.message, true); }
    }));
  }
  function formUser(u) {
    const isNew = !u; u = u || { permissoes: [], ativo: true };
    const checks = PERM_KEYS.filter((k) => k !== 'usuarios' || ME.admin).map((k) => '<label class="perm-opt"><input type="checkbox" name="perm_' + k + '"' + (u.permissoes.includes(k) ? ' checked' : '') + '><span><b>' + esc(PERM_LABEL[k]) + '</b></span></label>').join('');
    modal({
      title: isNew ? 'Novo usuário' : 'Editar usuário', wide: true,
      body: '<div class="grid g2">' + field({ name: 'nome', label: 'Nome', value: u.nome }) +
        (isNew ? field({ name: 'email', label: 'E-mail (login)', type: 'email', required: true }) : '<div class="field"><label>E-mail (login)</label><div class="input" style="display:flex;align-items:center;background:var(--soft);overflow-wrap:anywhere">' + esc(u.email) + '</div></div>') +
        '<div class="field spanall"><label for="f_senha">' + (isNew ? 'Senha' : 'Nova senha (deixe vazio para manter a atual)') + '</label><div class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" id="f_senha" name="senha" type="text" autocomplete="new-password" value="' + (isNew ? esc(genPass()) : '') + '" placeholder="Mínimo de 8 caracteres"><button type="button" class="btn" id="gp">' + icon('key') + 'Gerar</button></div><span class="hint">Depois de salvar, aparece uma tela com o e-mail e a senha prontos para copiar e enviar.</span></div>' +
        '<p class="section-t spanall" style="margin-top:8px">Menus que ele pode acessar</p>' +
        (ME.admin ? '<label class="perm-opt spanall perm-admin"><input type="checkbox" name="admin_total"' + (u.admin_total ? ' checked' : '') + '><span><b>Administrador total</b><small>Vê e edita tudo, inclusive usuários.</small></span></label>' : '') +
        '<div class="perm-grid spanall" id="pg">' + checks + '</div>' +
        (isNew ? '' : field({ name: 'ativo', label: 'Acesso ativo', type: 'checkbox', value: u.ativo, cls: 'spanall' })) + '</div>',
      onOpen: (root) => {
        $('#gp', root).onclick = () => { $('#f_senha', root).value = genPass(); };
        const adm = $('[name="admin_total"]', root);
        const sync = () => { if (adm) $('#pg', root).classList.toggle('disabled', adm.checked); };
        if (adm) adm.onchange = sync;
        sync();
      },
      actions: [{ label: 'Cancelar' }, {
        label: isNew ? 'Criar usuário' : 'Salvar', cls: 'btn-primary', onClick: async (close, root) => {
          const d = formData(root);
          const permissoes = PERM_KEYS.filter((k) => d['perm_' + k]);
          const admin_total = !!d.admin_total;
          if (!admin_total && !permissoes.length) throw new Error('Marque ao menos um menu.');
          if (isNew) {
            required(d, [['email', 'e-mail']]);
            if ((d.senha || '').length < 8) throw new Error('A senha precisa ter ao menos 8 caracteres.');
            const r = await api.fn('gestao-usuarios', { action: 'create', nome: d.nome, email: d.email.trim(), senha: d.senha, permissoes, admin_total });
            close(); pgUsuarios();
            showCreds(d.email.trim(), r.conta_existente ? null : d.senha);
          } else {
            const body = { action: 'update', user_id: u.user_id, nome: d.nome, permissoes, ativo: d.ativo };
            if (ME.admin) body.admin_total = admin_total;
            if (d.senha) { if (d.senha.length < 8) throw new Error('A senha precisa ter ao menos 8 caracteres.'); body.senha = d.senha; }
            await api.fn('gestao-usuarios', body);
            close(); toast('Usuário atualizado');
            if (u.voce) { await loadMe(); setNav('usuarios'); }
            pgUsuarios();
            if (d.senha) showCreds(u.email, d.senha);
          }
        },
      }],
    });
  }
  function showCreds(email, senha) {
    const txt = 'Acesso à gestão Branapi\nLink: ' + location.origin + '/gestao/\nE-mail: ' + email + (senha ? '\nSenha: ' + senha : '');
    modal({
      title: 'Acesso pronto',
      body: senha ? '<p class="muted" style="margin:0 0 12px">Envie estes dados ao usuário. A senha não aparece de novo depois que você fechar.</p><pre class="creds">' + esc(txt) + '</pre>'
        : '<p class="muted" style="margin:0">Este e-mail já tinha conta Branapi: o acesso à gestão foi liberado e ele entra com a senha que já usa. Para definir outra senha, edite o usuário.</p>',
      actions: (senha ? [{ label: icon('copy') + 'Copiar', onClick: async () => { try { await navigator.clipboard.writeText(txt); toast('Copiado'); } catch (e) { toast('Não foi possível copiar. Selecione o texto.', true); } } }] : []).concat([{ label: 'Fechar', cls: 'btn-primary' }]),
    });
  }

  /* ======================= LOGIN / BOOT ======================= */
  function loginView(msg) {
    document.body.innerHTML = '<div class="login"><div class="login-art"><div class="brand"><span class="brand-mark">B</span>Branapi</div><div><h2>Projetos, equipe e financeiro no mesmo lugar.</h2><p>Carteira de clientes, gestão de projetos, desenvolvedores, ordens de serviço por hora e o caixa da Branapi.</p></div><div class="small" style="color:#8a929b"><span class="dot"></span>Acesso restrito à equipe Branapi</div></div>' +
      '<div class="login-box"><div class="login-card"><h1>Entrar na gestão</h1><p class="muted" style="margin:0">Use o e-mail e a senha que o administrador criou para você.</p><form id="lf">' + (msg ? '<div class="alert alert-bad">' + esc(msg) + '</div>' : '') + '<div id="lmsg"></div>' +
      field({ name: 'email', label: 'E-mail', type: 'email', required: true }) + field({ name: 'password', label: 'Senha', type: 'password', required: true }) +
      '<button class="btn btn-primary" style="height:46px" type="submit">Entrar</button><button class="btn btn-ghost btn-sm" type="button" id="forgot">Esqueci minha senha</button></form></div></div></div>';
    $('#lf').onsubmit = async (e) => {
      e.preventDefault(); const d = formData($('#lf')); const b = $('#lf [type=submit]'); b.disabled = true; b.textContent = 'Entrando…';
      try { await api.login(d.email.trim(), d.password); boot(); } catch (err) { $('#lmsg').innerHTML = '<div class="alert alert-bad">' + esc(err.message) + '</div>'; b.disabled = false; b.textContent = 'Entrar'; }
    };
    $('#forgot').onclick = async () => { const em = $('[name=email]').value.trim(); if (!em) return ($('#lmsg').innerHTML = '<div class="alert alert-bad">Digite seu e-mail acima.</div>'); try { await api.recover(em); $('#lmsg').innerHTML = '<div class="alert alert-ok">Se o e-mail existir, enviamos um link de redefinição.</div>'; } catch (err) { $('#lmsg').innerHTML = '<div class="alert alert-bad">' + esc(err.message) + '</div>'; } };
  }
  async function boot() {
    if (!api.session()) return loginView();
    try { await loadMe(); } catch (e) { if (!api.session()) return loginView(e.message); }
    if (!ME.admin && !ME.perms.size) { api.logout(); return loginView('Seu usuário não tem acesso à gestão (nenhum menu liberado).'); }
    shell();
    try { await loadAll(); render(); }
    catch (e) { if (!api.session()) return loginView(e.message); $('#view').innerHTML = '<div class="alert alert-bad">Não foi possível carregar os dados: ' + esc(e.message) + '</div>'; }
  }
  boot();
})();
