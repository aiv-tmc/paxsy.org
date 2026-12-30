/* =========================================================
   Paxsy: interactions shared by every page
   Each block is independent and does nothing when its
   target element is not on the current page.
   ========================================================= */
'use strict';

/* ---------- Reveal sections on scroll ---------- */
(function revealOnScroll() {
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('in-view'));
    return;
  }
  // One observer with a dead zone: show at 12% visible, hide only when fully out, so edge flicker cannot toggle it.
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.intersectionRatio >= 0.12) e.target.classList.add('in-view');
        else if (!e.isIntersecting) e.target.classList.remove('in-view');
      }),
    { threshold: [0, 0.12], rootMargin: '0px 0px -6% 0px' },
  );
  els.forEach((el) => io.observe(el));
})();

/* ---------- Typed fields: characters drop into inputs ----------
   The real input keeps the caret but has transparent text; a mirror
   layer on top of it draws the animated characters.
   Add data-no-typed to opt a field out (code editors need this,
   because they draw their own highlighted layer). */
const Typed = (() => {
  const escapeHtml = (s) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );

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
    let i = 0;
    const min = Math.min(a.length, b.length);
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
    const prefix = curr.slice(0, p);
    const inserted = curr.slice(p, curr.length - s);
    const deleted = prev.slice(p, prev.length - s);
    const suffix = curr.slice(curr.length - s);
    let html = '';
    html += renderChars(prefix, 'static', asPassword);
    html += renderChars(inserted, '', asPassword);
    html += renderChars(deleted, 'out', asPassword);
    html += renderChars(suffix, 'static', asPassword);
    display.innerHTML = html;
    input.dataset.prev = curr;
    syncScroll(input, display);
  }
  // The mirror must scroll together with the field, or the text drifts away from the caret.
  function syncScroll(input, display) {
    display.scrollTop = input.scrollTop;
    display.scrollLeft = input.scrollLeft;
  }
  function setup(input, display) {
    input.dataset.prev = '';
    sync(input, display);
    input.addEventListener('input', () => sync(input, display));
    ['scroll', 'keyup', 'click'].forEach((type) =>
      input.addEventListener(type, () => syncScroll(input, display)),
    );
    display.addEventListener('animationend', (e) => {
      if (e.animationName === 'typeOut') e.target.remove();
    });
  }
  function wrap(input) {
    if (!input || input.closest('.typed-field') || input.hasAttribute('data-no-typed')) return null;
    if (input.tagName !== 'INPUT' && input.tagName !== 'TEXTAREA') return null;
    if (
      ['checkbox', 'radio', 'submit', 'hidden', 'file', 'button', 'color', 'range', 'date'].includes(
        input.type,
      )
    )
      return null;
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
    root.querySelectorAll('.typed-field').forEach((wrap) => {
      if (wrap.dataset.typedInit) return;
      const input = wrap.querySelector('input, textarea');
      const display = wrap.querySelector('.typed-display');
      if (input && display) {
        setup(input, display);
        wrap.dataset.typedInit = '1';
      }
    });
    root.querySelectorAll('input, textarea').forEach((input) => {
      if (input.dataset.typedInit) return;
      if (input.closest('.typed-field') || input.hasAttribute('data-no-typed')) return;
      if (
        ['checkbox', 'radio', 'submit', 'hidden', 'file', 'button', 'color', 'range', 'date'].includes(
          input.type,
        )
      )
        return;
      const w = wrap(input);
      if (w) w.dataset.typedInit = '1';
    });
  }
  return { init, wrap };
})();

/* ---------- Custom select ---------- */
(function customSelect() {
  document.querySelectorAll('.select').forEach((sel) => {
    const trigger = sel.querySelector('.select-trigger');
    const valueEl = sel.querySelector('.select-value');
    const hidden = sel.querySelector('input[type="hidden"]');
    if (!trigger) return;
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = sel.hasAttribute('data-open');
      document.querySelectorAll('.select[data-open]').forEach((s) => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
      if (!wasOpen) {
        sel.setAttribute('data-open', '');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
    sel.querySelectorAll('.select-option').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        opt.classList.add('picked');
        setTimeout(() => opt.classList.remove('picked'), 460);
        sel.querySelectorAll('.select-option').forEach((o) => {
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
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.select')) {
      document.querySelectorAll('.select[data-open]').forEach((s) => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.select[data-open]').forEach((s) => {
        s.removeAttribute('data-open');
        s.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
      });
    }
  });
})();

/* ---------- Carousel dot progress helpers ---------- */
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
  dots.forEach((d) => {
    const bar = d.querySelector('.dot-progress');
    if (bar) {
      bar.style.animation = 'none';
      bar.style.transform = 'scaleX(0)';
      bar.style.animationPlayState = 'paused';
    }
  });
}

/* ---------- Screenshot carousel ---------- */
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
      const d = makeDot('carousel-dot', 'Slide ' + (i + 1), () => {
        go(i);
        restartAuto();
      });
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

  function go(i) {
    index = (i + slides.length) % slides.length;
    updateClasses();
  }
  function next() {
    go(index + 1);
  }
  function prev() {
    go(index - 1);
  }
  function startAuto() {
    stopAuto();
    timer = setInterval(next, DURATION);
  }
  function stopAuto() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }
  function restartAuto() {
    stopAuto();
    if (dots[index]) setDotProgress(dots[index], DURATION);
    startAuto();
  }

  document.querySelector('.carousel-btn.next')?.addEventListener('click', () => {
    next();
    restartAuto();
  });
  document.querySelector('.carousel-btn.prev')?.addEventListener('click', () => {
    prev();
    restartAuto();
  });

  const pin = document.getElementById('carouselPin') || root;
  pin.addEventListener('mouseenter', () => {
    stopAuto();
    if (dots[index]) pauseDot(dots[index]);
  });
  pin.addEventListener('mouseleave', () => {
    if (dots[index]) resumeDot(dots[index]);
    startAuto();
  });

  let sx = 0,
    dx = 0,
    dragging = false;
  pin.addEventListener('pointerdown', (e) => {
    dragging = true;
    sx = e.clientX;
    dx = 0;
  });
  pin.addEventListener('pointermove', (e) => {
    if (dragging) dx = e.clientX - sx;
  });
  pin.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    if (Math.abs(dx) > 40) {
      dx < 0 ? next() : prev();
      restartAuto();
    }
  });
  pin.addEventListener('pointercancel', () => {
    dragging = false;
  });

  updateClasses();
  startAuto();
})();

/* ---------- Carousel scroll pin (grow, hold, shrink) ---------- */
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
    // Scale at which the active slide alone covers the whole viewport.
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
      requestAnimationFrame(() => {
        update();
        ticking = false;
      });
      ticking = true;
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', update);
  update();
})();

/* ---------- Code blocks: header and copy button ---------- */
const COPY_ICON = `<svg class="icon-copy" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CHECK_ICON = `<svg class="icon-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;

function wrapCodeBlocks() {
  document.querySelectorAll('pre').forEach((pre) => {
    const parent = pre.parentElement;
    if (parent?.classList.contains('code-block')) return;
    if (pre.closest('.playground, .playground-editor, .playground-console, .hero-demo')) return;

    const code = pre.querySelector('code');
    const languageClass = [...(code?.classList || [])].find((name) => name.startsWith('language-'));
    const language = languageClass ? languageClass.slice(9).replace(/[-_]/g, ' ').toUpperCase() : 'CODE';
    const panel = pre.closest('.code-panel');
    const wrapper = panel || document.createElement('div');

    if (!panel) {
      wrapper.className = 'code-block';
      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);
    }

    if (!wrapper.querySelector(':scope > .code-block-head, :scope > .code-panel-head')) {
      const head = document.createElement('div');
      head.className = panel ? 'code-panel-head' : 'code-block-head';
      const label = document.createElement('span');
      label.textContent = language;
      head.appendChild(label);
      wrapper.insertBefore(head, pre);
    }

    if (!wrapper.querySelector(':scope > .code-copy')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy';
      btn.setAttribute('aria-label', 'Copy code');
      btn.innerHTML = COPY_ICON + CHECK_ICON;
      wrapper.appendChild(btn);
    }
  });
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.code-copy');
  if (!btn) return;
  const pre = btn.closest('.code-block, .code-panel')?.querySelector('pre');
  if (!pre) return;
  const done = () => {
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1500);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(pre.textContent).then(done).catch(done);
  else done();
});

window.wrapCodeBlocks = wrapCodeBlocks;
/* ---------- Start-up ---------- */
function boot() {
  Typed.init(document);
  wrapCodeBlocks();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

/* ---------- Toast notifications ---------- */
window.PaxsyWindow = {
  notice: (message) => {
    const toast = Object.assign(document.createElement('div'), {
      className: 'toast',
      textContent: message,
      role: 'status',
    });
    document.body.append(toast);
    setTimeout(() => toast.remove(), 3500);
  },
};
/* Optional images: remove when missing */
document.querySelectorAll('img[data-optional]').forEach((img) => {
  const drop = () => {
    const carousel = img.closest('.carousel-pin');
    img.remove();
    if (carousel && !carousel.querySelector('img')) carousel.hidden = true;
  };
  if (img.complete && !img.naturalWidth) drop();
  else img.addEventListener('error', drop);
});
/* Hide cursor and slide controls while idle in fullscreen */
(() => {
  const pin = document.getElementById('carouselPin');
  if (!pin) return;
  let timer;
  const wake = () => {
    pin.classList.remove('idle');
    clearTimeout(timer);
    timer = setTimeout(() => pin.classList.add('idle'), 2500);
  };
  ['mousemove', 'mousedown', 'touchstart', 'keydown', 'wheel'].forEach((type) =>
    addEventListener(type, wake, { passive: true }),
  );
  wake();
})();

/* Banner: caption follows the screen, scroll settles on the banner */
(() => {
  const pin = document.getElementById('carouselPin');
  if (!pin) return;
  const cap = document.createElement('div');
  cap.className = 'pin-caption';
  pin.querySelector('.carousel-sticky').append(cap);
  const sync = () => {
    const c = pin.querySelector('.carousel-slide.is-active .carousel-caption');
    if (c && cap.innerHTML !== c.innerHTML) cap.innerHTML = c.innerHTML;
  };
  new MutationObserver(sync).observe(pin.querySelector('.carousel-track'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  sync();
  const off = () => pin.hidden || innerWidth <= 860 || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const geo = () => {
    const start = pin.getBoundingClientRect().top + scrollY,
      total = pin.offsetHeight - innerHeight;
    return { start, total, goal: start + total * 0.55 };
  };
  let lock = 0,
    timer,
    last = scrollY;
  const settle = (y) => {
    lock = performance.now() + 900;
    scrollTo({ top: y, behavior: 'smooth' });
  };
  addEventListener(
    'wheel',
    (e) => {
      if (off() || e.ctrlKey) return;
      const now = performance.now();
      if (now < lock) {
        e.preventDefault();
        lock = Math.max(lock, now + 180);
        return;
      }
      const { start, total, goal } = geo(),
        next = scrollY + e.deltaY * (e.deltaMode ? 40 : 1);
      if (
        (e.deltaY > 0 && scrollY < goal - 4 && next > start - innerHeight * 0.35) ||
        (e.deltaY < 0 && scrollY > goal + 4 && next < start + total + innerHeight * 0.35)
      ) {
        e.preventDefault();
        settle(goal);
      }
    },
    { passive: false },
  );
  addEventListener(
    'scroll',
    () => {
      const down = scrollY > last;
      last = scrollY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (off() || performance.now() < lock) return;
        const { start, total, goal } = geo(),
          p = (scrollY - start) / total;
        if (p > -0.3 && p < 1.2 && (down ? p < 0.4 : p > 0.7)) settle(goal);
      }, 160);
    },
    { passive: true },
  );
})();
/* Footer logo: a square as tall as the footer content */
(() => {
  const foot = document.querySelector('.foot'),
    body = foot?.querySelector('.foot-body');
  if (!body) return;
  const fit = () => {
    const h = Math.round(body.getBoundingClientRect().height);
    if (h && foot.style.getPropertyValue('--mark') !== h + 'px') foot.style.setProperty('--mark', h + 'px');
  };
  new ResizeObserver(fit).observe(body);
  fit();
})();

/* ---------- New post: check the account BEFORE opening the editor ----------
   Every "New post" link carries data-new-post, so they all behave the same.
   The server checks the session again, so this is not the only guard. */
(() => {
  let checking = false;
  document.addEventListener('click', async (event) => {
    const link = event.target.closest('a[data-new-post]');
    // Leave "open in new tab" clicks to the browser.
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (checking) return;
    checking = true;
    try {
      const response = await fetch('/api/session', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Session check failed');
      const { user } = await response.json();
      if (!user) {
        // Sign-in lives on the main domain; it sends the person back here afterwards.
        const mainSite = location.origin.replace(/\/\/(community|docs)\./, '//');
        location.href = `${mainSite}/account/?next=/community/new`;
      } else if (user.restricted) {
        window.PaxsyWindow.notice(`Your account is ${user.restrictionReason}, so posting is disabled.`);
      } else {
        location.href = location.hostname.startsWith('community.') ? '/new' : link.href;
      }
    } catch {
      window.PaxsyWindow.notice('Could not check your sign-in. Please try again.');
    } finally {
      checking = false;
    }
  });
})();

/* ---------- Grid reveal (Windows 10 style) ----------
   The cursor position is passed to every cell, including the neighbours,
   so the table walls light up around the pointer and not around one card. */
(() => {
  document.querySelectorAll('.feature-grid, .workflow-grid, .proof-grid').forEach((grid) => {
    const cells = [...grid.children];
    let frame = 0;
    grid.addEventListener('pointermove', (event) => {
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        cells.forEach((cell) => {
          const box = cell.getBoundingClientRect();
          cell.style.setProperty('--mx', `${clientX - box.left}px`);
          cell.style.setProperty('--my', `${clientY - box.top}px`);
        });
        grid.classList.add('is-lit');
      });
    });
    grid.addEventListener('pointerleave', () => {
      cancelAnimationFrame(frame);
      grid.classList.remove('is-lit');
    });
  });
})();

/* ---------- Site-wide menu and community updates ---------- */
(() => {
  const main = location.origin.replace(/\/\/(community|docs)\./, '//');
  const link = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });
  const bar = document.createElement('nav');
  bar.className = 'site-bar';
  bar.setAttribute('aria-label', 'Site');
  for (const [path, text] of [['/', 'Paxsy'], ['https://docs.paxsy.org/', 'Docs'], ['/libraries', 'Libraries'], ['/news', 'News'], ['https://community.paxsy.org/', 'Community'], ['/account/', 'Account']])
  {
    const a = bar.appendChild(link(path.startsWith('/') ? main + path : path, text));
    const here = path.startsWith('https:') ? location.hostname === new URL(path).hostname : path !== '/' && location.pathname.startsWith(path);
    if (here) a.setAttribute('aria-current', 'page');
  }
  document.body.prepend(bar);

  const target = document.querySelector('main');
  if (!target || location.pathname !== '/' || /^(docs|community)\./.test(location.hostname)) return;
  fetch('/api/hub')
    .then((res) => (res.ok ? res.json() : Promise.reject()))
    .then(({ news, libraries }) => {
      const section = document.createElement('section');
      section.className = 'container';
      const block = (title, items) => {
        if (!items.length) return;
        section.append(Object.assign(document.createElement('h2'), { textContent: title }));
        for (const [href, text] of items) {
          const p = document.createElement('p');
          p.append(link(href, text));
          section.append(p);
        }
      };
      block('Latest news', news.map((n) => [`/news/${n.slug}`, n.title]));
      block('New in libraries', libraries.map((l) => [`/libraries/${l.name}`, `${l.name} ${l.latest}: ${l.description}`]));
      if (section.children.length) target.append(section);
    })
    .catch(() => {});
})();
