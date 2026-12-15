/**
 * BRANAPI — SOLUÇÕES PRONTAS
 * Carrega as soluções publicadas no Supabase e mostra em um carrossel horizontal,
 * com filtro por categoria, busca, setas de navegação e janela de detalhes.
 */
(function () {
  'use strict';

  const cfg = window.BRANAPI_CONFIG || {};
  const SB = cfg.supabase || { url: 'https://pvpksepdbvkvzwsfqhbu.supabase.co', anonKey: 'sb_publishable_O7mBemDDfQzE3aL2_E3DsA_Saj6RPDB' };

  const $ = (id) => document.getElementById(id);
  const track = $('solucoesGrid');
  const filtersEl = $('categoryFilters');
  const searchInput = $('solutionSearch');
  const countEl = $('spCount');
  const prev = $('spPrev');
  const next = $('spNext');
  const modal = $('solutionDetailModal');

  let all = [];
  let cat = 'all';
  let term = '';

  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const clean = (t) => String(t || '').replace(/\s*&\s*/g, ' e ');
  function waUrl(title) {
    const phone = String(cfg.whatsappNumber || '5562981580707').replace(/\D/g, '') || '5562981580707';
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent('Olá, Branapi! Vim pelo site (Soluções Prontas) e gostaria de ver uma demonstração da solução "' + title + '".');
  }

  function videoEmbed(url) {
    const u = String(url || '').trim();
    let m = u.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
    if (m) return '<iframe src="https://www.youtube.com/embed/' + m[1] + '?rel=0" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
    m = u.match(/vimeo\.com\/(?:.*\/)?(\d+)/i);
    if (m) return '<iframe src="https://player.vimeo.com/video/' + m[1] + '" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>';
    m = u.match(/loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/i);
    if (m) return '<iframe src="https://www.loom.com/embed/' + m[1] + '" allowfullscreen></iframe>';
    if (/\.(mp4|webm|ogg)($|\?)/i.test(u)) return '<video controls playsinline src="' + esc(u) + '"></video>';
    return '';
  }

  async function load() {
    try {
      const res = await fetch(SB.url + '/rest/v1/ready_solutions?select=*&status=eq.published&order=display_order.asc,created_at.desc', {
        cache: 'no-store', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + SB.anonKey },
      });
      const data = res.ok ? await res.json() : [];
      all = (Array.isArray(data) ? data : []).map((s) => Object.assign({}, s, {
        title: clean(s.title), subtitle: clean(s.subtitle), description: clean(s.description),
        category_name: clean(s.category_name) || 'Soluções',
        features: Array.isArray(s.features) ? s.features.map(clean) : [],
      }));
    } catch (e) { all = []; }
    buildFilters();
    render();
    openFromHash();
  }

  function buildFilters() {
    const cats = ['all'];
    all.forEach((s) => { if (!cats.includes(s.category_name)) cats.push(s.category_name); });
    filtersEl.innerHTML = all.length < 2 ? '' : cats.map((c) => '<button type="button" class="sp-chip' + (c === cat ? ' on' : '') + '" data-cat="' + esc(c) + '">' + (c === 'all' ? 'Todas' : esc(c)) + '</button>').join('');
    filtersEl.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
      cat = b.dataset.cat;
      filtersEl.querySelectorAll('.sp-chip').forEach((x) => x.classList.toggle('on', x === b));
      render();
    }));
  }

  function list() {
    return all.filter((s) => (cat === 'all' || s.category_name === cat) &&
      (!term || [s.title, s.subtitle, s.description, s.category_name].concat(s.features).join(' ').toLowerCase().includes(term)));
  }

  function render() {
    const items = list();
    countEl.textContent = all.length ? items.length + (items.length === 1 ? ' solução' : ' soluções') : '';
    if (!items.length) {
      track.innerHTML = '<div class="sp-empty">' + (all.length ? 'Nenhuma solução encontrada para esse filtro.' : 'Nenhuma solução publicada no momento.') + '</div>';
      updateArrows();
      return;
    }
    track.innerHTML = items.map((s) => '<article class="sp-card" id="' + esc(s.slug) + '">' +
      (s.cover_image_url ? '<div class="sp-img"><img src="' + esc(s.cover_image_url) + '" alt="' + esc(s.cover_image_alt || s.title) + '" loading="lazy"></div>' : '<div class="sp-img sp-ph"><span>' + esc(s.category_name) + '</span></div>') +
      '<div class="sp-body"><span class="sp-cat">' + esc(s.category_name) + '</span>' +
      '<h3>' + esc(s.title) + '</h3>' +
      '<p>' + esc(s.subtitle || s.description) + '</p>' +
      (s.features.length ? '<ul class="sp-feats">' + s.features.slice(0, 3).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '') +
      '<div class="sp-acts"><button type="button" class="sp-btn" data-open="' + esc(s.slug) + '">Ver detalhes</button>' +
      '<a class="sp-btn dark" href="' + esc(s.cta_url || waUrl(s.title)) + '" target="_blank" rel="noopener noreferrer">Demonstração ↗</a></div></div></article>').join('');
    track.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openModal(all.find((s) => s.slug === b.dataset.open))));
    track.scrollLeft = 0;
    updateArrows();
  }

  function step() { const c = track.querySelector('.sp-card'); return c ? c.getBoundingClientRect().width + 18 : track.clientWidth; }
  function updateArrows() {
    const max = track.scrollWidth - track.clientWidth;
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= max - 2;
  }
  prev.addEventListener('click', () => { hold(); track.scrollBy({ left: -step(), behavior: 'smooth' }); });
  next.addEventListener('click', () => { hold(); track.scrollBy({ left: step(), behavior: 'smooth' }); });

  // Passa sozinho: avança um card a cada 3,5 s e volta ao início no fim.
  // Quando a pessoa usa as setas, arrasta ou passa o mouse, o automático espera e depois continua de onde ela parou.
  const AUTO_MS = 3500, PAUSA_MS = 8000;
  let heldUntil = 0, hover = false;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function hold() { heldUntil = Date.now() + PAUSA_MS; }
  function autoStep() {
    if (reduced || hover || document.hidden || modal.classList.contains('open') || Date.now() < heldUntil) return;
    const max = track.scrollWidth - track.clientWidth;
    if (max <= 2) return;
    if (track.scrollLeft >= max - 2) track.scrollTo({ left: 0, behavior: 'smooth' });
    else track.scrollBy({ left: step(), behavior: 'smooth' });
  }
  setInterval(autoStep, AUTO_MS);
  track.addEventListener('mouseenter', () => { hover = true; });
  track.addEventListener('mouseleave', () => { hover = false; hold(); heldUntil = Date.now() + 2000; });
  ['pointerdown', 'touchstart', 'wheel', 'focusin'].forEach((ev) => track.addEventListener(ev, hold, { passive: true }));
  track.addEventListener('scroll', () => window.requestAnimationFrame(updateArrows), { passive: true });
  window.addEventListener('resize', updateArrows);
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); next.click(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); prev.click(); }
  });

  if (searchInput) searchInput.addEventListener('input', () => { term = searchInput.value.trim().toLowerCase(); render(); });

  function openModal(s) {
    if (!s) return;
    $('modalSolutionTitle').textContent = s.title;
    $('modalSolutionCategory').textContent = s.category_name;
    $('modalSolutionDesc').textContent = s.description || s.subtitle || '';
    const media = $('modalSolutionMedia');
    const vid = s.video_url ? videoEmbed(s.video_url) : '';
    media.innerHTML = vid || (s.cover_image_url ? '<img src="' + esc(s.cover_image_url) + '" alt="' + esc(s.cover_image_alt || s.title) + '">' : '');
    media.hidden = !media.innerHTML;
    const gal = $('modalSolutionGallery');
    const imgs = Array.isArray(s.gallery_images) ? s.gallery_images.filter(Boolean) : [];
    gal.hidden = !imgs.length;
    gal.innerHTML = imgs.map((u) => '<img src="' + esc(u) + '" alt="Tela da solução ' + esc(s.title) + '">').join('');
    gal.querySelectorAll('img').forEach((im) => im.addEventListener('click', () => { media.innerHTML = '<img src="' + esc(im.src) + '" alt="">'; }));
    $('modalSolutionFeatures').innerHTML = s.features.map((f) => '<li>' + esc(f) + '</li>').join('');
    const cta = $('modalSolutionCta');
    cta.href = s.cta_url || waUrl(s.title);
    cta.textContent = 'Solicitar demonstração ↗';
    modal.classList.add('open');
    document.body.classList.add('menu-open');
  }
  function closeModal() {
    modal.classList.remove('open');
    $('modalSolutionMedia').innerHTML = '';
    document.body.classList.remove('menu-open');
  }
  $('closeSolutionModal').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.classList.contains('open')) closeModal(); });

  function openFromHash() {
    const slug = location.hash.replace('#', '');
    const el = slug && document.getElementById(slug);
    if (!el || !el.classList.contains('sp-card')) return;
    track.scrollTo({ left: el.offsetLeft - track.offsetLeft, behavior: 'smooth' });
    el.classList.add('pulse');
    setTimeout(() => el.classList.remove('pulse'), 2500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
