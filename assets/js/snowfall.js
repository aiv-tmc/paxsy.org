'use strict';
// Seasonal snowfall (20 December to 21 January), disabled for reduced motion.
(() => {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();
  const winterWindow = (month === 11 && day >= 20) || (month === 0 && day <= 21);
  if (!winterWindow || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'snowfall';
  layer.setAttribute('aria-hidden', 'true');
  const count = window.matchMedia('(max-width: 700px)').matches ? 14 : 28;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement('i');
    flake.className = 'snowflake';
    const seed = (i * 37 + 13) % 100;
    flake.style.setProperty('--x', `${seed}%`);
    flake.style.setProperty('--size', `${2 + (i % 3)}px`);
    flake.style.setProperty('--opacity', `${0.18 + (i % 5) * 0.065}`);
    flake.style.setProperty('--duration', `${15 + (i % 11) * 1.8}s`);
    flake.style.setProperty('--delay', `${-(i % 17) * 1.3}s`);
    flake.style.setProperty('--drift', `${(i % 2 ? 1 : -1) * (10 + (i % 24))}px`);
    layer.appendChild(flake);
  }
  document.body.appendChild(layer);
})();
