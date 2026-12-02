// Page d'accueil : navigation, animations et cartes décoratives.
import { initTheme, esc } from './ui.js';
import { registerSW } from './pwa.js';

initTheme();
registerSW();

document.getElementById('year').textContent = new Date().getFullYear();

// Barre de navigation : fond au défilement, menu mobile.
const nav = document.getElementById('nav');
const onScroll = () => nav.classList.toggle('scrolled', scrollY > 20);
addEventListener('scroll', onScroll, { passive: true });
onScroll();
const toggle = document.getElementById('nav-toggle');
const links = document.getElementById('nav-links');
toggle.addEventListener('click', () => {
  const open = links.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
});
links.addEventListener('click', (e) => {
  if (e.target.closest('a')) { links.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
});

// Apparition au défilement.
const io = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' })
  : null;
document.querySelectorAll('.reveal').forEach((el) => (io ? io.observe(el) : el.classList.add('in')));

// Compteurs animés.
function countUp(el) {
  const target = Number(el.dataset.count);
  const t0 = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / 1400);
    el.textContent = Math.round(target * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const facts = document.querySelector('.facts');
  const fio = io && new IntersectionObserver(([en]) => {
    if (en.isIntersecting) { facts.querySelectorAll('[data-count]').forEach(countUp); fio.disconnect(); }
  });
  fio?.observe(facts);
}

// Cartes du Sénégal (tracés des 14 régions).
function draw(svg, paths, { delay = 0 } = {}) {
  svg.innerHTML = Object.entries(paths).map(([name, d], i) =>
    `<path d="${d}" data-r="${esc(name)}" style="animation-delay:${delay + i * 0.08}s, ${i * 0.4}s"></path>`).join('');
  const bb = svg.getBBox();
  if (bb.width) svg.setAttribute('viewBox', `${bb.x - 6} ${bb.y - 6} ${bb.width + 12} ${bb.height + 12}`);
}

fetch('/data/regions-paths.json').then((r) => r.json()).then((paths) => {
  draw(document.getElementById('hero-map'), paths, { delay: 0.2 });

  const mock = document.getElementById('mock-map');
  draw(mock, paths);
  const shades = ['var(--brand-200)', 'var(--brand-400)', 'var(--brand-500)', 'var(--brand-600)'];
  mock.querySelectorAll('path').forEach((p, i) => { p.style.fill = shades[(i * 7) % shades.length]; p.style.animation = 'none'; });

  const big = document.getElementById('big-map');
  draw(big, paths);
  big.querySelectorAll('path').forEach((p) => { p.style.animation = 'none'; });
  const list = document.getElementById('regions');
  const names = Object.keys(paths).sort(new Intl.Collator('fr').compare);
  list.innerHTML = names.map((n) => `<li data-r="${esc(n)}">${esc(n)}</li>`).join('');
  const label = document.getElementById('map-label');
  const highlight = (name) => {
    document.querySelectorAll('#territoire [data-r]').forEach((el) => el.classList.toggle('on', el.dataset.r === name));
    label.textContent = name || 'Survolez une région';
  };
  for (const host of [big, list]) {
    host.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-r]'); if (t) highlight(t.dataset.r); });
    host.addEventListener('pointerleave', () => highlight(''));
  }
  // Parcours automatique des régions tant que personne ne survole la carte.
  let i = 0, paused = false;
  big.addEventListener('pointerenter', () => { paused = true; });
  big.addEventListener('pointerleave', () => { paused = false; });
  list.addEventListener('pointerenter', () => { paused = true; });
  list.addEventListener('pointerleave', () => { paused = false; });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(() => { if (!paused) highlight(names[i++ % names.length]); }, 1800);
  }
}).catch(() => { /* cartes décoratives : sans effet si indisponibles */ });
