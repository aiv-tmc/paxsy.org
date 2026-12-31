'use strict';
// Browser playground: a small code editor that sends the program to /api/console/run.
(() => {
  const root = document.querySelector('[data-playground]');
  if (!root) return;
  const editor = root.querySelector('#paxsy-source');
  const button = root.querySelector('[data-playground-run]');
  const output = root.querySelector('[data-playground-output]');
  const status = root.querySelector('[data-playground-status]');
  const highlighted = root.querySelector('[data-playground-highlight]');
  const stdin = root.querySelector('#paxsy-stdin');
  stdin.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') button.click();
  });
  // ---- Highlighted layer under the transparent textarea ----
  const DROP_MS = 260; // must match the px-drop animation in global.css
  const MAX_DROPS = 40; // long pastes are not animated character by character
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let previous = editor.value;
  let drops = []; // characters that are still falling: { index, born }

  // Follow edits so every falling character keeps its position and timing.
  const trackTyping = (value) => {
    let start = 0;
    const shortest = Math.min(previous.length, value.length);
    while (start < shortest && previous[start] === value[start]) start++;
    let tail = 0;
    while (tail < shortest - start && previous.at(-1 - tail) === value.at(-1 - tail)) tail++;

    const now = performance.now();
    const shift = value.length - previous.length;
    // Runs before the repaint, so the deleted characters are still on screen.
    window.PaxsyFx?.fall(highlighted, start, previous.length - tail, editor.parentElement);
    drops = drops
      .filter((d) => now - d.born < DROP_MS && (d.index < start || d.index >= previous.length - tail))
      .map((d) => (d.index < start ? d : { ...d, index: d.index + shift }));

    const added = value.length - tail - start;
    if (added > 0 && added <= MAX_DROPS && !reducedMotion.matches) {
      for (let index = start; index < start + added; index++) {
        if (value[index].trim()) drops.push({ index, born: now });
      }
    }
    previous = value;
  };

  // Wrap the falling characters in spans. Spans stay inline, so the layout does not move.
  const animateDrops = () => {
    const now = performance.now();
    for (const { index, born } of drops) {
      const walker = document.createTreeWalker(highlighted, NodeFilter.SHOW_TEXT);
      let seen = 0;
      let node;
      while ((node = walker.nextNode()) && seen + node.length <= index) seen += node.length;
      if (!node) continue;
      const char = node.splitText(index - seen);
      if (char.length > 1) char.splitText(1);
      const span = document.createElement('span');
      span.className = 'px-drop';
      span.style.animationDelay = `${born - now}ms`; // resume where it was before the repaint
      char.replaceWith(span);
      span.append(char);
    }
  };

  // Move the highlighted text with the textarea. A transform never runs out of
  // scroll range, so both layers stay aligned even at the very end of a long line.
  const syncScroll = () => {
    highlighted.style.transform = `translate(${-editor.scrollLeft}px, ${-editor.scrollTop}px)`;
  };
  const paint = () => {
    if (!highlighted || !window.PaxsyHighlight) return;
    const value = editor.value;
    trackTyping(value);
    highlighted.innerHTML = window.PaxsyHighlight.tokenize(value) + (value.endsWith('\n') ? ' ' : '');
    animateDrops();
    syncScroll();
  };
  // ---- Automatic pairs: () [] {} "" '' ----
  const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
  const CLOSERS = new Set(Object.values(PAIRS));
  // execCommand keeps the browser's undo history (Ctrl+Z).
  const insert = (text) => document.execCommand('insertText', false, text);
  editor.addEventListener('keydown', (event) => {
    if (event.isComposing || event.metaKey || (event.ctrlKey && !event.altKey)) return;
    const { selectionStart: start, selectionEnd: end, value } = editor;
    const before = value[start - 1];
    const next = value[start];
    const { key } = event;
    if (CLOSERS.has(key) && start === end && next === key) {
      editor.setSelectionRange(start + 1, start + 1); // step over the closing character
    } else if (PAIRS[key]) {
      // No automatic quote right after a word, e.g. an apostrophe in a comment.
      if (PAIRS[key] === key && start === end && /\w/.test(before || '')) return;
      const selected = value.slice(start, end);
      insert(key + selected + PAIRS[key]);
      editor.setSelectionRange(start + 1, start + 1 + selected.length);
    } else if (key === 'Backspace' && start === end && PAIRS[before] && PAIRS[before] === next) {
      editor.setSelectionRange(start - 1, start + 1);
      document.execCommand('delete');
    } else if (key === 'Enter' && !event.shiftKey && start === end) {
      const indent = value.slice(value.lastIndexOf('\n', start - 1) + 1, start).match(/^ */)[0];
      const opens = before === '{';
      const inner = indent + (opens ? '    ' : '');
      const closes = opens && next === '}';
      insert('\n' + inner + (closes ? '\n' + indent : ''));
      if (closes) editor.setSelectionRange(start + 1 + inner.length, start + 1 + inner.length);
    } else {
      return;
    }
    event.preventDefault();
  });
  editor.addEventListener('input', paint);
  editor.addEventListener('scroll', syncScroll);
  paint();

  // ---- Running the program ----
  fetch('/api/console/status')
    .then((response) => response.json())
    .then(({ available }) => {
      if (available) {
        document.querySelectorAll('[data-try]').forEach((link) => (link.hidden = false));
        return;
      }
      button.disabled = true;
      status.textContent = 'Editor only';
      // Do not promise execution in the heading when this host cannot run code.
      const section = document.querySelector('#playground');
      section.querySelector('h2').textContent = 'Write some Paxsy';
      section.querySelector('.section-intro').textContent = 'Edit the example to get a feel for the syntax.';
      output.textContent = 'Running code is not available yet. Install Paxsy to run this program.';
    })
    .catch(() => {});

  let csrfToken = '';

  fetch('/api/session', { credentials: 'same-origin' })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      csrfToken = data?.csrfToken || '';
    })
    .catch(() => {});

  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = editor.selectionStart,
        end = editor.selectionEnd;
      editor.setRangeText('    ', start, end, 'end');
      paint();
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') button.click();
  });

  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'Running…';
    status.textContent = 'Building';
    output.classList.remove('is-error');
    output.textContent = 'Compiling and running in an isolated environment…';
    try {
      if (!csrfToken) {
        const session = await fetch('/api/session', { credentials: 'same-origin' });
        if (session.ok) csrfToken = (await session.json()).csrfToken || '';
      }
      const response = await fetch('/api/console/run', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ source: editor.value, input: stdin.value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
      output.textContent = result.output || result.error || 'No output.';
      output.classList.toggle('is-error', !result.ok);
      status.textContent = result.ok ? 'Finished' : result.stage === 'build' ? 'Build failed' : 'Run failed';
    } catch (error) {
      output.textContent = error.message || 'The playground could not start.';
      output.classList.add('is-error');
      status.textContent = 'Unavailable';
    } finally {
      button.disabled = false;
      button.textContent = 'Run';
    }
  });
})();
