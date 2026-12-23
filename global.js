/* =========================================================
   Forma — shared interactions
   ========================================================= */
'use strict';

/* ---------- 1. Reveal ---------- */
(function revealOnScroll() {
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) { els.forEach(el => el.classList.add('in-view')); return; }
  // One observer with a dead zone: show at 12% visible, hide only when fully out, so edge flicker cannot toggle it.
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.intersectionRatio >= 0.12) e.target.classList.add('in-view');
    else if (!e.isIntersecting) e.target.classList.remove('in-view');
  }), { threshold: [0, 0.12], rootMargin: '0px 0px -6% 0px' });
  els.forEach(el => io.observe(el));
})();

/* ---------- 2. Typed fields ---------- */
const Typed = (() => {
  const escapeHtml = s => s.replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));

  function renderChars(str, cls, asPassword) {
    let html = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (asPassword) html += `<span class="typed-dot typed-ch ${cls}"></span>`;
      else if (ch === '\n') html += '<br>';
      else if (ch === ' ') html += `<span class="typed-ch ${cls}">&nbsp;</span>`;
      else html += `<span class="typed-ch ${cls}">${escapeHtml(ch)}</span>`;
    }
    return html;
  }
  function commonPrefix(a, b) {
    let i = 0; const min = Math.min(a.length, b.length);
    while (i < min && a[i] === b[i]) i++;
    return i;
  }
  function commonSuffix(a, b, prefixLen) {
    let i = 0;
    const min = Math.min(a.length, b.length) - prefixLen;
    while (i < min && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
    return i;
  }
  function sync(input, display) {
    const wrap = input.closest('.typed-field');
    if (!wrap) return;
    const curr = input.value;
    const prev = input.dataset.prev ?? '';
    const asPassword = wrap.classList.contains('typed-field--password') && input.type === 'password';
    if (curr.length === 0) {
      const ph = input.getAttribute('placeholder') || '';
      display.innerHTML = `<span class="typed-ph">${escapeHtml(ph)}</span>`;
      input.dataset.prev = '';
      return;
    }
    const p = commonPrefix(prev, curr);
    const s = commonSuffix(prev, curr, p);
    const prefix   = curr.slice(0, p);
    const inserted = curr.slice(p, curr.length - s);
    const deleted  = prev.slice(p, prev.length - s);
    const suffix   = curr.slice(curr.length - s);
    let html = '';
    html += renderChars(prefix, 'static', asPassword);
    html += renderChars(inserted, '', asPassword);
    html += renderChars(deleted, 'out', asPassword);
    html += renderChars(suffix, 'static', asPassword);
    display.innerHTML = html;
    input.dataset.prev = curr;
    if (input.tagName === 'TEXTAREA') display.scrollTop = input.scrollTop;
  }
  function setup(input, display) {
    input.dataset.prev = '';
    sync(input, display);
    input.addEventListener('input', () => sync(input, display));
    input.addEventListener('scroll', () => {
      if (input.tagName === 'TEXTAREA') display.scrollTop = input.scrollTop;
    });
    display.addEventListener('animationend', (e) => {
      if (e.animationName === 'typeOut') e.target.remove();
    });
  }
  function wrap(input) {
    if (!input || input.closest('.typed-field')) return null;
    if (input.tagName !== 'INPUT' && input.tagName !== 'TEXTAREA') return null;
    if (['checkbox','radio','submit','hidden','file','button','color','range','date'].includes(input.type)) return null;
    const w = document.createElement('div');
    w.className = 'typed-field';
    if (input.type === 'password') w.classList.add('typed-field--password');
    input.parentNode.insertBefore(w, input);
    w.appendChild(input);
    const display = document.createElement('span');
    display.className = 'typed-display';
    display.setAttribute('aria-hidden', 'true');
    w.appendChild(display);
    setup(input, display);
    return w;
  }
  function init(root = document) {
    root.querySelectorAll('.typed-field').forEach(wrap => {
      if (wrap.dataset.typedInit) return;
      const input = wrap.querySelector('input, textarea');
      const display = wrap.querySelector('.typed-display');
      if (input && display) { setup(input, display); wrap.dataset.typedInit = '1'; }
    });
    root.querySelectorAll('input, textarea').forEach(input => {
      if (input.dataset.typedInit) return;
      if (input.closest('.typed-field')) return;
      if (['checkbox','radio','submit','hidden','file','button','color','range','date'].includes(input.type)) return;
      const w = wrap(input);
      if (w) w.dataset.typedInit = '1';
    });
  }
  return { init, wrap };
})();

document.querySelectorAll('.password-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = btn.closest('.password-wrap').querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.classList.toggle('active', show);
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

/* ---------- 3. Custom select ---------- */
(function customSelect() {
  document.querySelectorAll('.select').forEach(sel => {
    const trigger = sel.querySelector('.select-trigger');
    const valueEl = sel.querySelector('.select-value');
    const hidden = sel.querySelector('input[type="hidden"]');
    if (!trigger) return;
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = sel.hasAttribute('data-open');
      document.querySelectorAll('.select[data-open]').forEach(s => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
      if (!wasOpen) {
        sel.setAttribute('data-open', '');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
    sel.querySelectorAll('.select-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        opt.classList.add('picked');
        setTimeout(() => opt.classList.remove('picked'), 460);
        sel.querySelectorAll('.select-option').forEach(o => {
          o.classList.remove('selected');
          o.setAttribute('aria-selected', 'false');
        });
        opt.classList.add('selected');
        opt.setAttribute('aria-selected', 'true');
        setTimeout(() => {
          sel.removeAttribute('data-open');
          trigger.setAttribute('aria-expanded', 'false');
          valueEl.textContent = opt.textContent;
          valueEl.classList.remove('updating');
          void valueEl.offsetWidth;
          valueEl.classList.add('updating');
          if (hidden) hidden.value = opt.dataset.value;
          setTimeout(() => valueEl.classList.remove('updating'), 300);
        }, 200);
      });
    });
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.select')) {
      document.querySelectorAll('.select[data-open]').forEach(s => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.select[data-open]').forEach(s => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
    }
  });
})();

/* ---------- 4. Dot helpers ---------- */
function makeDot(cls, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  const bar = document.createElement('span');
  bar.className = 'dot-progress';
  b.appendChild(bar);
  return b;
}
function setDotProgress(dot, durationMs) {
  const bar = dot?.querySelector('.dot-progress');
  if (!bar) return;
  bar.style.animation = 'none';
  bar.style.transform = 'scaleX(0)';
  void bar.offsetWidth;
  bar.style.animation = `dotFill ${durationMs}ms linear forwards`;
  bar.style.animationPlayState = 'running';
}
function pauseDot(dot) {
  const bar = dot?.querySelector('.dot-progress');
  if (bar) bar.style.animationPlayState = 'paused';
}
function resumeDot(dot) {
  const bar = dot?.querySelector('.dot-progress');
  if (bar) bar.style.animationPlayState = 'running';
}
function resetDotsProgress(dots) {
  dots.forEach(d => {
    const bar = d.querySelector('.dot-progress');
    if (bar) {
      bar.style.animation = 'none';
      bar.style.transform = 'scaleX(0)';
      bar.style.animationPlayState = 'paused';
    }
  });
}

/* Shared component behavior. */
(function cardDeck() {
  const deck = document.getElementById('cardDeck');
  if (!deck) return;
  const stage = deck.querySelector('.deck-stage');
  const cards = Array.from(deck.querySelectorAll('.deck-card'));
  if (!cards.length) return;
  const DURATION = 5000;
  let active = 0;
  let timer = null;

  const dotsBox = deck.querySelector('.deck-dots');
  cards.forEach((_, i) => {
    const d = makeDot('deck-dot', 'Card ' + (i + 1), () => { go(i); restartAuto(); });
    dotsBox.appendChild(d);
  });
  const dots = Array.from(dotsBox.children);

  function layout() {
    cards.forEach((card, i) => {
      const d = i - active;
      const abs = Math.abs(d);
      const sign = d < 0 ? -1 : 1;
      let tx = 0, rot = 0, tz = 0, scale = 1, op = 1, z = 30;
      if (abs === 1) { tx = 38; rot = -32; tz = -120; scale = 0.94; op = 0.96; z = 20; }
      else if (abs === 2) { tx = 68; rot = -42; tz = -240; scale = 0.86; op = 0.6; z = 10; }
      else if (abs >= 3) { tx = 98; rot = -52; tz = -360; scale = 0.74; op = 0; z = 0; }
      tx *= sign; rot *= sign;

      // Shared component behavior.
      card.style.transform =
        `translate3d(-50%, -50%, 0) translate3d(${tx}%, 0, ${tz}px) rotateY(${rot}deg) scale(${scale})`;
      card.style.opacity = op;
      card.style.zIndex = z;
      card.style.pointerEvents = abs <= 2 ? 'auto' : 'none';
    });
    dots.forEach((d, i) => d.classList.toggle('active', i === active));
    resetDotsProgress(dots);
    if (dots[active]) setDotProgress(dots[active], DURATION);
  }
  function go(i) { active = (i + cards.length) % cards.length; layout(); }
  function startAuto() { stopAuto(); timer = setInterval(() => go(active + 1), DURATION); }
  function stopAuto() { if (timer) { clearInterval(timer); timer = null; } }
  function restartAuto() {
    stopAuto();
    resetDotsProgress(dots);
    if (dots[active]) setDotProgress(dots[active], DURATION);
    startAuto();
  }
  stage.addEventListener('click', (e) => {
    const card = e.target.closest('.deck-card');
    if (!card) return;
    const i = cards.indexOf(card);
    if (i === active) return;
    e.preventDefault();
    go(i); restartAuto();
  });
  deck.querySelector('.deck-prev')?.addEventListener('click', () => { go(active - 1); restartAuto(); });
  deck.querySelector('.deck-next')?.addEventListener('click', () => { go(active + 1); restartAuto(); });
  deck.setAttribute('tabindex', '0');
  deck.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(active - 1); restartAuto(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(active + 1); restartAuto(); }
  });
  deck.addEventListener('mouseenter', () => { stopAuto(); if (dots[active]) pauseDot(dots[active]); });
  deck.addEventListener('mouseleave', () => { if (dots[active]) resumeDot(dots[active]); startAuto(); });
  deck.addEventListener('focusin', () => { stopAuto(); if (dots[active]) pauseDot(dots[active]); });
  deck.addEventListener('focusout', () => { if (dots[active]) resumeDot(dots[active]); startAuto(); });

  layout();
  startAuto();
})();

/* Shared component behavior. */
(function carousel() {
  const root = document.getElementById('carousel');
  if (!root) return;
  const track = root.querySelector('.carousel-track');
  const slides = Array.from(track.children);
  if (!slides.length) return;
  const DURATION = 5000;
  let index = 0;
  let timer = null;

  const dotsBox = document.querySelector('.carousel-dots');
  if (dotsBox) {
    slides.forEach((_, i) => {
      const d = makeDot('carousel-dot', 'Slide ' + (i + 1), () => { go(i); restartAuto(); });
      dotsBox.appendChild(d);
    });
  }
  const dots = dotsBox ? Array.from(dotsBox.children) : [];

  function updateClasses() {
    slides.forEach((s, i) => {
      const d = (i - index + slides.length) % slides.length;
      s.classList.toggle('is-active', d === 0);
      s.classList.toggle('is-neighbor-right', d === 1);
      s.classList.toggle('is-neighbor-left', d === slides.length - 1);
    });
    dots.forEach((d, i) => d.classList.toggle('active', i === index));
    resetDotsProgress(dots);
    if (dots[index]) setDotProgress(dots[index], DURATION);
  }

  function go(i) { index = (i + slides.length) % slides.length; updateClasses(); }
  function next() { go(index + 1); }
  function prev() { go(index - 1); }
  function startAuto() { stopAuto(); timer = setInterval(next, DURATION); }
  function stopAuto() { if (timer) { clearInterval(timer); timer = null; } }
  function restartAuto() {
    stopAuto();
    if (dots[index]) setDotProgress(dots[index], DURATION);
    startAuto();
  }

  document.querySelector('.carousel-btn.next')?.addEventListener('click', () => { next(); restartAuto(); });
  document.querySelector('.carousel-btn.prev')?.addEventListener('click', () => { prev(); restartAuto(); });

  const pin = document.getElementById('carouselPin') || root;
  pin.addEventListener('mouseenter', () => { stopAuto(); if (dots[index]) pauseDot(dots[index]); });
  pin.addEventListener('mouseleave', () => { if (dots[index]) resumeDot(dots[index]); startAuto(); });

  let sx = 0, dx = 0, dragging = false;
  pin.addEventListener('pointerdown', e => { dragging = true; sx = e.clientX; dx = 0; });
  pin.addEventListener('pointermove', e => { if (dragging) dx = e.clientX - sx; });
  pin.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    if (Math.abs(dx) > 40) { dx < 0 ? next() : prev(); restartAuto(); }
  });
  pin.addEventListener('pointercancel', () => { dragging = false; });

  updateClasses();
  startAuto();
})();

/* ---------- 7. Carousel scroll pin (grow → hold → shrink) ---------- */
(function carouselPin() {
  const pin = document.getElementById('carouselPin');
  const scaler = document.getElementById('carouselScaler');
  const carousel = document.getElementById('carousel');
  if (!pin || !scaler || !carousel) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ACTIVE_SLIDE_SCALE = 0.78;
  let ticking = false;

  function update() {
    if (window.innerWidth <= 860) {
      scaler.style.transform = '';
      pin.classList.remove('is-fullscreen');
      return;
    }

    const rect = pin.getBoundingClientRect();
    const vh = window.innerHeight;
    const totalScroll = pin.offsetHeight - vh;
    if (totalScroll <= 0) {
      scaler.style.transform = '';
      pin.classList.remove('is-fullscreen');
      return;
    }

    const progress = Math.max(0, Math.min(1, -rect.top / totalScroll));

    const natW = scaler.offsetWidth;
    const natH = scaler.offsetHeight;
    if (!natW || !natH) return;

    const wScale = window.innerWidth / natW;
    const hScale = window.innerHeight / natH;
    const coverScale = Math.max(wScale, hScale);
    // Shared component behavior.
    // Shared component behavior.
    const fillScale = coverScale / ACTIVE_SLIDE_SCALE;

    let scale;
    if (progress < 0.4) {
      scale = 1 + (fillScale - 1) * (progress / 0.4);
    } else if (progress < 0.7) {
      scale = fillScale;
    } else {
      scale = fillScale - (fillScale - 1) * ((progress - 0.7) / 0.3);
    }

    scaler.style.transform = `scale(${scale})`;

    const isFullscreen = scale >= fillScale * 0.98;
    pin.classList.toggle('is-fullscreen', isFullscreen);
  }

  function onScroll() {
    if (!ticking) {
      requestAnimationFrame(() => { update(); ticking = false; });
      ticking = true;
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', update);
  update();
})();

/* ---------- 8. Community ---------- */
(function community() {
  const thread = document.getElementById('thread');
  if (!thread) return;

  const ICON_REPLY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
  const ICON_CHEV = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
  const ICON_SHARE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`;

  const data = [
    { id: 1, author: 'Ivan Petrov', initials: 'IP', color: 'a', badge: 'Discussion',
      link: '#markdown', title: 'How do you choose a grid for a project?',
      text: 'I am always interested in other workflows. I start with a 12-column grid and a 4px vertical rhythm. What about you?',
      time: '2 hours ago', votes: 247,
      children: [
        { id: 2, author: 'Maria S.', initials: 'MS', color: 'b', replyTo: 1,
          text: 'I start with the content. The grid follows the real data: long headings, tables and cards. Without a layout, a grid is only a guess.',
          time: '1 hour ago', votes: 32,
          children: [
            { id: 3, author: 'Ivan Petrov', initials: 'IP', color: 'a', replyTo: 2,
              text: 'Agreed, but a mockup helps communicate the decision. My grid is born twice — in design and in code — and they often do not match.',
              time: '45 minutes ago', votes: 8,
              children: [
                { id: 4, author: 'Oleg K.', initials: 'OK', color: 'c', replyTo: 3,
                  text: 'That is why a grid belongs in CSS tokens, not only in a mockup. Change it once and it updates everywhere.',
                  time: '30 minutes ago', votes: 5 }
              ]}
          ]},
        { id: 5, author: 'Anna L.', initials: 'AL', color: 'd', replyTo: 1,
          text: 'The more complex the product, the simpler the grid. Twelve columns, a gap that feels right, and that is it.',
          time: '50 minutes ago', votes: 14 }
      ]},
    { id: 6, author: 'Egor Sokolov', initials: 'ES', color: 'e', link: '#code',
      title: 'fix: preserve focus ring on keyboard navigation',
      text: 'Previously, outline: none overrode focus-visible. Interactive elements now define :focus-visible explicitly.',
      time: '4 hours ago', votes: 18,
      children: [
        { id: 7, author: 'Dina R.', initials: 'DR', color: 'b', replyTo: 6,
          text: 'Great fix. Add a keyboard-navigation test too; regressions are common here.',
          time: '3 hours ago', votes: 6 }
      ]}
  ];

  let nextId = 100;

  function createMessage(msg) {
    const a = document.createElement('article');
    a.className = 'msg';
    a.id = 'msg-' + msg.id;
    a.dataset.votes = msg.votes;
    a.dataset.state = '0';

    const replyto = msg.replyTo ? `<a class="msg-replyto" href="#msg-${msg.replyTo}">↩ to #${msg.replyTo}</a>` : '';
    const badge = msg.badge ? `<span class="badge badge-info">${msg.badge}</span>` : '';
    const title = msg.title
      ? `<h3 class="msg-title">${msg.link ? `<a href="${msg.link}">${msg.title}</a>` : msg.title}</h3>` : '';

    a.innerHTML = `
      <div class="msg-vote">
        <button class="vote-btn up" type="button" aria-label="Upvote">
          <svg viewBox="0 0 14 11" aria-hidden="true"><path d="M7 0l7 11H0z" fill="currentColor"/></svg>
        </button>
        <span class="vote-count">${msg.votes}</span>
        <button class="vote-btn down" type="button" aria-label="Downvote">
          <svg viewBox="0 0 14 11" aria-hidden="true"><path d="M7 11L0 0h14z" fill="currentColor"/></svg>
        </button>
      </div>
      <div class="msg-main">
        <div class="msg-head">
          <span class="msg-index">#${msg.id}</span>
          <div class="avatar avatar--${msg.color} avatar--sm">${msg.initials}</div>
          <span class="msg-author">${msg.author}</span>
          ${replyto}${badge}
        </div>
        ${title}
        <p class="msg-text">${msg.text}</p>
        <div class="msg-foot">
          <button class="msg-action reply-btn" type="button">${ICON_REPLY} Reply</button>
          <button class="msg-action collapse-btn" type="button">${ICON_CHEV} <span>Collapse</span></button>
          <button class="msg-action" type="button">${ICON_SHARE} Share</button>
          <time class="msg-time">${msg.time}</time>
        </div>
        <div class="msg-children"></div>
        <form class="reply-form hidden">
          <div class="typed-field">
            <textarea placeholder="Write a reply…" rows="2"></textarea>
            <span class="typed-display" aria-hidden="true"></span>
          </div>
          <div class="reply-actions">
            <button type="button" class="btn btn-ghost reply-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Send</button>
          </div>
        </form>
      </div>
    `;

    if (msg.children?.length) {
      const box = a.querySelector('.msg-children');
      msg.children.forEach(c => box.appendChild(createMessage(c)));
    }
    setTimeout(() => Typed.init(a), 0);
    return a;
  }

  data.forEach(m => thread.appendChild(createMessage(m)));

  thread.addEventListener('click', (e) => {
    const msg = e.target.closest('.msg');
    if (!msg) return;

    const up = e.target.closest('.vote-btn.up');
    const down = e.target.closest('.vote-btn.down');
    if (up || down) {
      e.preventDefault();
      const base = parseInt(msg.dataset.votes, 10) || 0;
      let state = parseInt(msg.dataset.state || '0', 10);
      const dir = up ? 1 : -1;
      state = state === dir ? 0 : dir;
      msg.dataset.state = String(state);
      const count = msg.querySelector(':scope > .msg-vote > .vote-count');
      if (count) {
        count.textContent = base + state;
        count.classList.toggle('up', state === 1);
        count.classList.toggle('down', state === -1);
      }
      const upBtn = msg.querySelector(':scope > .msg-vote > .vote-btn.up');
      const downBtn = msg.querySelector(':scope > .msg-vote > .vote-btn.down');
      upBtn?.classList.toggle('active', state === 1);
      downBtn?.classList.toggle('active', state === -1);
      return;
    }

    const collapse = e.target.closest('.collapse-btn');
    if (collapse) {
      const collapsed = msg.classList.toggle('collapsed');
      const label = collapse.querySelector('span');
      if (label) label.textContent = collapsed ? 'Expand' : 'Collapse';
      return;
    }

    const replyBtn = e.target.closest('.reply-btn');
    if (replyBtn) {
      const form = msg.querySelector(':scope > .msg-main > .reply-form');
      if (form) { form.classList.remove('hidden'); form.querySelector('textarea')?.focus(); }
      return;
    }

    const cancel = e.target.closest('.reply-cancel');
    if (cancel) {
      const form = cancel.closest('.reply-form');
      form.classList.add('hidden');
      const ta = form.querySelector('textarea');
      if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
  });

  thread.addEventListener('submit', (e) => {
    const form = e.target.closest('.reply-form');
    if (!form) return;
    e.preventDefault();
    const msg = form.closest('.msg');
    const ta = form.querySelector('textarea');
    const text = ta.value.trim();
    if (!text) return;

    const parentId = parseInt(msg.id.replace('msg-', ''), 10);
    const newMsg = {
      id: ++nextId, author: 'You', initials: 'Y', color: 'a',
      replyTo: parentId, text, time: 'just now', votes: 1
    };
    let childrenBox = msg.querySelector(':scope > .msg-main > .msg-children');
    if (!childrenBox) {
      childrenBox = document.createElement('div');
      childrenBox.className = 'msg-children';
      msg.querySelector(':scope > .msg-main').appendChild(childrenBox);
    }
    childrenBox.appendChild(createMessage(newMsg));

    form.classList.add('hidden');
    ta.value = '';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    msg.classList.remove('collapsed');
    const label = msg.querySelector(':scope > .msg-main > .msg-foot > .collapse-btn > span');
    if (label) label.textContent = 'Collapse';
  });
})();

/* ---------- 10. Code copy ---------- */
const COPY_ICON = `<svg class="icon-copy" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CHECK_ICON = `<svg class="icon-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;

function wrapCodeBlocks() {
  document.querySelectorAll('pre').forEach(pre => {
    if (pre.parentElement?.classList.contains('code-block')) return;
    const w = document.createElement('div');
    w.className = 'code-block';
    pre.parentNode.insertBefore(w, pre);
    w.appendChild(pre);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy';
    btn.setAttribute('aria-label', 'Copy code');
    btn.innerHTML = COPY_ICON + CHECK_ICON;
    w.appendChild(btn);
  });
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.code-copy');
  if (!btn) return;
  const pre = btn.closest('.code-block')?.querySelector('pre');
  if (!pre) return;
  const done = () => { btn.classList.add('copied'); setTimeout(() => btn.classList.remove('copied'), 1500); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(pre.textContent).then(done).catch(done);
  else done();
});

window.wrapCodeBlocks = wrapCodeBlocks;
/* ---------- 11. Markdown ---------- */
function renderMarkdown() {
  const src = document.getElementById('md-source');
  const target = document.getElementById('mdTarget');
  if (!src || !target) return;
  const text = src.textContent.replace(/^\n+/, '').trimEnd();
  if (typeof marked === 'undefined') {
    target.innerHTML = '<pre>' + text.replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])) + '</pre>';
  } else {
    try { target.innerHTML = marked.parse(text); }
    catch (err) { target.textContent = 'Render error: ' + err.message; }
  }
  wrapCodeBlocks();
}

/* ---------- Boot ---------- */
function boot() {
  Typed.init(document);
  wrapCodeBlocks();
  renderMarkdown();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

/* File blocks open on their own page */
window.PaxsyWindow = { notice: message => {
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: message, role: 'status' });
  document.body.append(t); setTimeout(() => t.remove(), 3500);
} };
(() => {
  const site = new URL('.', document.querySelector('script[src$="global.js"]').src).href;
  const isImg = url => /\.(png|jpe?g|webp|gif|svg)$/i.test(url || '');
  const go = item => { if (item.dataset.docSlug) location.href = `/docs/${item.dataset.docSlug}`; };
  document.addEventListener('click', e => { const item = e.target.closest('.file[data-open-file]'); if (item && !e.target.closest('a')) go(item); });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.file[data-open-file]')) { e.preventDefault(); go(e.target); } });
  document.querySelectorAll('.file[data-open-file]').forEach(async item => {
    const url = item.dataset.openFile, doc = item.querySelector('.file-doc');
    if (isImg(url)) { const img = new Image(); img.src = url; img.alt = ''; doc.replaceChildren(img); return; }
    try {
      const res = await fetch(url); if (!res.ok) return; const text = (await res.text()).slice(0, 1600);
      doc.classList.add('parsed', 'prose');
      if (url.endsWith('.md') && window.marked && window.DOMPurify) doc.innerHTML = DOMPurify.sanitize(marked.parse(text));
      else { const pre = document.createElement('pre'), code = document.createElement('code'); code.textContent = text; if (url.endsWith('.vim')) code.className = 'language-vim'; pre.append(code); doc.replaceChildren(pre); window.PaxsyHighlight?.apply(doc); }
    } catch {}
  });
})();
/* Optional images: remove when missing */
document.querySelectorAll('img[data-optional]').forEach(img => {
  if (img.complete && !img.naturalWidth) img.remove(); else img.addEventListener('error', () => img.remove());
});
/* Hide cursor and slide controls while idle in fullscreen */
(() => {
  const pin = document.getElementById('carouselPin'); if (!pin) return;
  let timer;
  const wake = () => { pin.classList.remove('idle'); clearTimeout(timer); timer = setTimeout(() => pin.classList.add('idle'), 2500); };
  ['mousemove','mousedown','touchstart','keydown','wheel'].forEach(type => addEventListener(type, wake, { passive: true }));
  wake();
})();

/* Banner: caption follows the screen, scroll settles on the banner */
(() => {
  const pin = document.getElementById('carouselPin'); if (!pin) return;
  const cap = document.createElement('div'); cap.className = 'pin-caption'; pin.querySelector('.carousel-sticky').append(cap);
  const sync = () => { const c = pin.querySelector('.carousel-slide.is-active .carousel-caption'); if (c && cap.innerHTML !== c.innerHTML) cap.innerHTML = c.innerHTML; };
  new MutationObserver(sync).observe(pin.querySelector('.carousel-track'), { subtree: true, attributes: true, attributeFilter: ['class'] }); sync();
  const off = () => innerWidth <= 860 || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const geo = () => { const start = pin.getBoundingClientRect().top + scrollY, total = pin.offsetHeight - innerHeight; return { start, total, goal: start + total * .55 }; };
  let lock = 0, timer, last = scrollY;
  const settle = y => { lock = performance.now() + 900; scrollTo({ top: y, behavior: 'smooth' }); };
  addEventListener('wheel', e => {
    if (off() || e.ctrlKey) return;
    const now = performance.now();
    if (now < lock) { e.preventDefault(); lock = Math.max(lock, now + 180); return; }
    const { start, total, goal } = geo(), next = scrollY + e.deltaY * (e.deltaMode ? 40 : 1);
    if ((e.deltaY > 0 && scrollY < goal - 4 && next > start - innerHeight * .35) || (e.deltaY < 0 && scrollY > goal + 4 && next < start + total + innerHeight * .35)) { e.preventDefault(); settle(goal); }
  }, { passive: false });
  addEventListener('scroll', () => {
    const down = scrollY > last; last = scrollY; clearTimeout(timer);
    timer = setTimeout(() => {
      if (off() || performance.now() < lock) return;
      const { start, total, goal } = geo(), p = (scrollY - start) / total;
      if (p > -.3 && p < 1.2 && (down ? p < .4 : p > .7)) settle(goal);
    }, 160);
  }, { passive: true });
})();
/* Footer logo: a square as tall as the footer content */
(() => {
  const foot = document.querySelector('.foot'), body = foot?.querySelector('.foot-body'); if (!body) return;
  const fit = () => { const h = Math.round(body.getBoundingClientRect().height); if (h && foot.style.getPropertyValue('--mark') !== h + 'px') foot.style.setProperty('--mark', h + 'px'); };
  new ResizeObserver(fit).observe(body); fit();
})();
