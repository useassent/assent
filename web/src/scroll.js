import Lenis from 'lenis';
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const subs = new Set(); let lenis = null, on = false;
export const onFrame = (f) => { subs.add(f); return () => subs.delete(f); };
export function startScroll() {
  if (on) return; on = true; if (!still) lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 });
  const loop = (t) => { lenis?.raf(t); if (!document.hidden) subs.forEach((f) => f(t)); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  document.addEventListener('click', (e) => { const a = e.target.closest('a[href*="#"]'); if (!a) return; const u = new URL(a.href), el = u.pathname === location.pathname && u.hash && document.querySelector(u.hash); if (!el) return; e.preventDefault(); history.pushState(null, '', u.hash); if (lenis) lenis.scrollTo(el, { duration: 1.5 }); else el.scrollIntoView(); });
}
/** Shows each block once, when it comes into view. Without this script nothing is hidden. */
export function reveal(root = document) {
  const io = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }); root.querySelectorAll('.rv').forEach((e) => io.observe(e));
}
