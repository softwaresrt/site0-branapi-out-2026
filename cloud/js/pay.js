/* Dinheiro, CPF/CNPJ, Pix copia e cola e link de indicação. Usado no checkout, no parceiro e no admin. */
(function () {
  'use strict';
  const money = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const digits = (s) => String(s || '').replace(/\D/g, '');
  /** "1.234,56" ou "1234.5" vira centavos. Vazio vira null; texto inválido vira NaN. */
  function cents(s) {
    let t = String(s == null ? '' : s).replace(/[R$\s]/g, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
  }
  const centsInput = (c) => c ? (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
  function doc(v) {
    const d = digits(v).slice(0, 14);
    return d.length <= 11
      ? d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
      : d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
  }
  function docOk(v) {
    const d = digits(v), n = d.length;
    if ((n !== 11 && n !== 14) || /^(\d)\1+$/.test(d)) return false;
    for (let k = n - 2; k < n; k++) {
      let s = 0;
      for (let i = 0; i < k; i++) { let w = k + 1 - i; if (n === 14 && w > 9) w -= 8; s += Number(d[i]) * w; }
      let r = 11 - (s % 11); if (r > 9) r = 0;
      if (r !== Number(d[k])) return false;
    }
    return true;
  }
  function phone(v) {
    let d = digits(v); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); d = d.slice(0, 11);
    if (d.length < 3) return d;
    return '(' + d.slice(0, 2) + ') ' + (d.length > 10 ? d.slice(2, 7) + '-' + d.slice(7) : d.length > 6 ? d.slice(2, 6) + '-' + d.slice(6) : d.slice(2));
  }
  const waOf = (v) => { const d = digits(v); return 'https://wa.me/' + (d.length <= 11 ? '55' + d : d); };

  function crc(s) {
    let c = 0xFFFF;
    for (let i = 0; i < s.length; i++) { c ^= s.charCodeAt(i) << 8; for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; }
    return c.toString(16).toUpperCase().padStart(4, '0');
  }
  /** Código Pix copia e cola já com o valor exato. */
  function pix(o) {
    const f = (id, v) => id + String(v.length).padStart(2, '0') + v;
    const plain = (s, n) => String(s || '').normalize('NFD').replace(/[^\x20-\x7e]/g, '').toUpperCase().trim().slice(0, n);
    const p = f('00', '01') + f('26', f('00', 'br.gov.bcb.pix') + f('01', o.key)) + f('52', '0000') + f('53', '986') +
      f('54', (o.cents / 100).toFixed(2)) + f('58', 'BR') + f('59', plain(o.name, 25) || 'BRANAPI') + f('60', plain(o.city, 15) || 'GOIANIA') +
      f('62', f('05', String(o.txid || '***').replace(/[^A-Za-z0-9*]/g, '').slice(0, 25))) + '6304';
    return p + crc(p);
  }

  /* indicação: ?ref=codigo fica guardado por 60 dias neste aparelho */
  const RK = 'branapi_ref';
  try {
    const r = new URLSearchParams(location.search).get('ref');
    if (r && /^[a-z0-9-]{3,40}$/i.test(r)) localStorage.setItem(RK, JSON.stringify({ c: r.toLowerCase(), t: Date.now() }));
  } catch (e) {}
  function ref() {
    try { const x = JSON.parse(localStorage.getItem(RK) || 'null'); return x && Date.now() - x.t < 60 * 86400000 ? x.c : null; } catch (e) { return null; }
  }
  window.Pay = { money, cents, centsInput, digits, doc, docOk, phone, waOf, pix, ref };
})();
