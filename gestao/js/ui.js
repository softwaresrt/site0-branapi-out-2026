/* BRANAPI GESTÃO — helpers de interface, modal, toast e gráficos SVG. */
(function () {
  'use strict';
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1z"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.8a3.5 3.5 0 010 6.4M18 14.8c1.8.7 3 2.5 3.5 5.2"/>',
    code: '<path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16"/>',
    file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    wallet: '<path d="M3 7a2 2 0 012-2h13v4M3 7v11a2 2 0 002 2h15V9H5a2 2 0 01-2-2z"/><path d="M16 14.5h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    out: '<path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
    up: '<path d="M7 17L17 7M9 7h8v8"/>',
    down: '<path d="M17 7L7 17M15 17H7V9"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5h.01"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    upload: '<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>',
    download: '<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>',
    print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="3"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    funnel: '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>',
    pct: '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  };
  const icon = (n, cls) => '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const money = (v) => (v == null || v === '' || isNaN(v) ? '—' : BRL.format(Number(v)));
  const moneyShort = (v) => {
    v = Number(v) || 0; const a = Math.abs(v);
    if (a >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + 'M';
    if (a >= 1e3) return 'R$ ' + (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace('.', ',') + 'k';
    return 'R$ ' + Math.round(v);
  };
  const pct = (v, d) => (v == null || !isFinite(v) ? '—' : (Number(v)).toFixed(d == null ? 0 : d).replace('.', ',') + '%');
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MES_LONGO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const pd = (s) => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const date = (s) => { const d = pd(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => iso(new Date());
  const addMonths = (s, n) => { const d = pd(s); const day = d.getDate(); const r = new Date(d.getFullYear(), d.getMonth() + n, 1); const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate(); r.setDate(Math.min(day, last)); return iso(r); };
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f ? f(x) : x) || 0), 0);
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const num = (v) => { if (v === '' || v == null) return null; const n = Number(String(v).trim().replace(',', '.')); return isNaN(n) ? null : n; };

  function toast(msg, bad) {
    $$('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.innerHTML = (bad ? '' : icon('check')) + '<span>' + esc(msg) + '</span>';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), bad ? 5200 : 2800);
  }

  /* modal({title, body (html), wide, actions:[{label, cls, onClick(close, root)}], onOpen(root)}) */
  function modal(o) {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = '<div class="modal' + (o.wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="modal-h"><h3>' + esc(o.title) + '</h3><button class="btn btn-ghost btn-icon x" aria-label="Fechar">' + icon('x') + '</button></div>' +
      '<div class="modal-b">' + (o.body || '') + '</div><div class="modal-f"></div></div>';
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    $('.x', ov).onclick = close;
    const foot = $('.modal-f', ov);
    (o.actions || []).forEach((a) => {
      const b = document.createElement('button');
      b.className = 'btn ' + (a.cls || '');
      b.type = 'button';
      b.innerHTML = a.label;
      b.onclick = async () => {
        if (!a.onClick) return close();
        const all = $$('button', foot); all.forEach((x) => (x.disabled = true));
        try { await a.onClick(close, ov); } catch (e) { toast(e.message || String(e), true); }
        finally { all.forEach((x) => (x.disabled = false)); }
      };
      foot.appendChild(b);
    });
    document.body.appendChild(ov);
    if (o.onOpen) o.onOpen(ov);
    const first = $('input,select,textarea', ov); if (first) setTimeout(() => first.focus(), 30);
    return { root: ov, close };
  }

  function confirmBox(title, text, label) {
    return new Promise((resolve) => {
      const m = modal({
        title, body: '<p class="muted" style="margin:0">' + text + '</p>',
        actions: [
          { label: 'Cancelar', onClick: (c) => { c(); resolve(false); } },
          { label: label || 'Excluir', cls: 'btn-danger', onClick: (c) => { c(); resolve(true); } },
        ],
      });
      $('.x', m.root).addEventListener('click', () => resolve(false));
    });
  }

  /* ---------- campos ---------- */
  function field(o) {
    const id = 'f_' + o.name;
    const v = o.value == null ? '' : o.value;
    let input;
    if (o.type === 'select') {
      input = '<select class="input" id="' + id + '" name="' + o.name + '"' + (o.required ? ' required' : '') + '>' +
        (o.options || []).map((op) => '<option value="' + esc(op.value) + '"' + (String(op.value) === String(v) ? ' selected' : '') + '>' + esc(op.label) + '</option>').join('') + '</select>';
    } else if (o.type === 'textarea') {
      input = '<textarea class="input" id="' + id + '" name="' + o.name + '" rows="' + (o.rows || 3) + '" placeholder="' + esc(o.placeholder || '') + '">' + esc(v) + '</textarea>';
    } else if (o.type === 'checkbox') {
      return '<label class="check ' + (o.cls || '') + '"><input type="checkbox" id="' + id + '" name="' + o.name + '"' + (v ? ' checked' : '') + '> ' + esc(o.label) + '</label>';
    } else {
      input = '<input class="input" id="' + id + '" name="' + o.name + '" type="' + (o.type || 'text') + '" value="' + esc(v) + '"' +
        (o.step ? ' step="' + o.step + '"' : '') + (o.min != null ? ' min="' + o.min + '"' : '') +
        (o.required ? ' required' : '') + ' placeholder="' + esc(o.placeholder || '') + '">';
    }
    return '<div class="field ' + (o.cls || '') + '"><label for="' + id + '">' + esc(o.label) + (o.required ? ' *' : '') + '</label>' + input + (o.hint ? '<span class="hint">' + o.hint + '</span>' : '') + '</div>';
  }
  function formData(root) {
    const out = {};
    $$('[name]', root).forEach((el) => {
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else out[el.name] = el.value.trim();
    });
    return out;
  }
  function required(data, list) {
    for (const [k, label] of list) if (!data[k]) throw new Error('Preencha: ' + label);
  }

  /* ---------- tooltip ---------- */
  let tipEl;
  function tip(html, e) {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'tip'; document.body.appendChild(tipEl); }
    if (!html) { tipEl.style.opacity = 0; return; }
    tipEl.innerHTML = html; tipEl.style.opacity = 1;
    const w = tipEl.offsetWidth;
    tipEl.style.left = Math.min(window.innerWidth - w - 8, e.clientX + 14) + 'px';
    tipEl.style.top = (e.clientY - 44) + 'px';
  }
  function bindTips(root) {
    $$('[data-tip]', root).forEach((el) => {
      el.addEventListener('mousemove', (e) => tip(el.getAttribute('data-tip'), e));
      el.addEventListener('mouseleave', () => tip(null));
    });
  }

  /* ---------- gráficos ---------- */
  function niceMax(v) { if (v <= 0) return 1000; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

  /* barras empilhadas por categoria: labels[], series:[{name,color,values[]}] */
  function barChart(labels, series, opts) {
    opts = opts || {};
    const W = 720, H = opts.height || 260, padL = 52, padB = 28, padT = 10, padR = 8;
    const totals = labels.map((_, i) => sum(series, (s) => s.values[i]));
    const lineMax = opts.line ? Math.max.apply(null, opts.line.values) : 0;
    const max = niceMax(Math.max(Math.max.apply(null, totals), lineMax));
    const cw = (W - padL - padR) / labels.length, bw = Math.min(34, cw * 0.56);
    const y = (v) => padT + (H - padT - padB) * (1 - v / max);
    let g = '';
    for (let k = 0; k <= 4; k++) {
      const v = (max / 4) * k, yy = y(v);
      g += '<line class="gl" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + yy + '" y2="' + yy + '"/><text x="' + (padL - 8) + '" y="' + (yy + 4) + '" text-anchor="end">' + moneyShort(v).replace('R$ ', '') + '</text>';
    }
    labels.forEach((lb, i) => {
      const x = padL + cw * i + (cw - bw) / 2;
      let acc = 0; const parts = [];
      series.forEach((s, si) => {
        const v = Number(s.values[i]) || 0; if (!v) return;
        const y1 = y(acc + v), h = y(acc) - y1; acc += v;
        parts.push({ s, v, y1, h, si });
      });
      const tipHtml = '<b>' + esc(lb) + '</b><br>' + series.map((s) => esc(s.name) + ': ' + money(s.values[i])).join('<br>') + (opts.line ? '<br>' + esc(opts.line.name) + ': ' + money(opts.line.values[i]) : '');
      g += '<rect x="' + (padL + cw * i) + '" y="' + padT + '" width="' + cw + '" height="' + (H - padT - padB) + '" fill="transparent" data-tip="' + esc(tipHtml) + '"/>';
      parts.forEach((p, pi) => {
        const top = pi === parts.length - 1, r = Math.min(7, bw / 2, p.h);
        if (top && p.h > 1) {
          g += '<path pointer-events="none" fill="' + p.s.color + '" d="M' + x + ',' + (p.y1 + p.h) + 'V' + (p.y1 + r) + 'Q' + x + ',' + p.y1 + ' ' + (x + r) + ',' + p.y1 + 'H' + (x + bw - r) + 'Q' + (x + bw) + ',' + p.y1 + ' ' + (x + bw) + ',' + (p.y1 + r) + 'V' + (p.y1 + p.h) + 'Z"/>';
        } else {
          g += '<rect pointer-events="none" x="' + x + '" y="' + p.y1 + '" width="' + bw + '" height="' + Math.max(p.h - 1.5, 0) + '" fill="' + p.s.color + '"/>';
        }
      });
      g += '<text x="' + (padL + cw * i + cw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(lb) + '</text>';
    });
    if (opts.line) {
      const pts = opts.line.values.map((v, i) => (padL + cw * i + cw / 2) + ',' + y(v)).join(' ');
      g += '<polyline pointer-events="none" points="' + pts + '" fill="none" stroke="' + opts.line.color + '" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>';
      opts.line.values.forEach((v, i) => { g += '<circle pointer-events="none" cx="' + (padL + cw * i + cw / 2) + '" cy="' + y(v) + '" r="3.5" fill="#fff" stroke="' + opts.line.color + '" stroke-width="2"/>'; });
    }
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="height:' + H + 'px">' + g + '</svg>';
  }

  function donut(items, center) {
    const total = sum(items, (i) => i.value);
    const R = 62, r = 44, C = 80;
    let a0 = -Math.PI / 2, g = '';
    if (!total) g = '<circle cx="80" cy="80" r="53" fill="none" stroke="var(--soft-2)" stroke-width="18"/>';
    items.forEach((it) => {
      if (!it.value) return;
      const frac = it.value / total, a1 = a0 + frac * Math.PI * 2 - (items.filter((x) => x.value).length > 1 ? 0.03 : 0);
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => (C + rad * Math.cos(a)).toFixed(2) + ',' + (C + rad * Math.sin(a)).toFixed(2);
      if (frac >= 0.9999) g += '<circle cx="80" cy="80" r="53" fill="none" stroke="' + it.color + '" stroke-width="18" data-tip="' + esc('<b>' + esc(it.label) + '</b><br>' + it.display) + '"/>';
      else g += '<path fill="' + it.color + '" d="M' + p(R, a0) + 'A' + R + ',' + R + ' 0 ' + large + ' 1 ' + p(R, a1) + 'L' + p(r, a1) + 'A' + r + ',' + r + ' 0 ' + large + ' 0 ' + p(r, a0) + 'Z" data-tip="' + esc('<b>' + esc(it.label) + '</b><br>' + (it.display || it.value)) + '"/>';
      a0 += frac * Math.PI * 2;
    });
    g += '<text x="80" y="78" text-anchor="middle" style="font-size:22px;font-weight:800;fill:var(--ink)">' + esc(center[0]) + '</text><text x="80" y="96" text-anchor="middle" style="font-size:11px">' + esc(center[1]) + '</text>';
    return '<div class="donut-wrap"><svg class="chart" viewBox="0 0 160 160" style="width:140px;height:140px;flex:none">' + g + '</svg><div class="donut-legend">' +
      items.map((it) => '<div><i style="background:' + it.color + '"></i><span>' + esc(it.label) + '</span><b class="num">' + esc(it.display != null ? it.display : it.value) + '</b></div>').join('') + '</div></div>';
  }

  window.UI = { icon, esc, $, $$, money, moneyShort, pct, MES, MES_LONGO, pd, date, iso, today, addMonths, round2, sum, initials, num, toast, modal, confirmBox, field, formData, required, bindTips, barChart, donut };
})();
