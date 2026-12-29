// Post editor: Markdown toolbar, live preview as you type, images attached like on Reddit.
window.PaxsyEditor = (() => {
  const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    MAX = 10,
    LIMIT = 5 * 1024 * 1024;
  const el = (t, c, x) => {
    const n = document.createElement(t);
    if (c) n.className = c;
    if (x !== undefined) n.textContent = x;
    return n;
  };

  function create({ value = '', images = [], csrf = '', onSubmit } = {}) {
    const root = el('div', 'editor'),
      bar = el('div', 'editor-bar'),
      panes = el('div', 'editor-panes'),
      ta = el('textarea', 'editor-input'),
      preview = el('div', 'editor-preview');
    const tray = el('div', 'editor-images'),
      pick = Object.assign(el('input'), {
        type: 'file',
        multiple: true,
        accept: TYPES.join(','),
        hidden: true,
      }),
      note = el('p', 'editor-hint'),
      items = [];
    ta.dataset.noTyped = ''; // the editor has its own preview pane
    ta.value = value;
    ta.rows = 10;
    ta.maxLength = 12000;
    ta.setAttribute('aria-label', 'Post text');
    ta.placeholder = 'Describe your question. Markdown and code blocks work.';
    preview.setAttribute('aria-live', 'polite');

    // ---- Markdown helpers
    const edit = (start, end, text, from, to) => {
      ta.focus();
      ta.setRangeText(text, start, end, 'end');
      ta.setSelectionRange(from, to);
      ta.dispatchEvent(new Event('input'));
    };
    const wrap = (a, b, ph) => {
      const s = ta.selectionStart,
        e = ta.selectionEnd,
        t = ta.value.slice(s, e) || ph;
      edit(s, e, a + t + b, s + a.length, s + a.length + t.length);
    };
    const block = () => {
      const s = ta.selectionStart,
        e = ta.selectionEnd,
        t = ta.value.slice(s, e) || 'code',
        open = (s > 0 && ta.value[s - 1] !== '\n' ? '\n' : '') + '```\n';
      edit(s, e, open + t + '\n```\n', s + open.length, s + open.length + t.length);
    };
    const link = () => {
      const s = ta.selectionStart,
        e = ta.selectionEnd,
        t = ta.value.slice(s, e) || 'text';
      edit(s, e, `[${t}](https://)`, s + t.length + 3, s + t.length + 11);
    };
    const lines = (prefix) => {
      const s = ta.selectionStart,
        e = ta.selectionEnd,
        from = ta.value.lastIndexOf('\n', s - 1) + 1,
        out = (ta.value.slice(from, e) || 'item')
          .split('\n')
          .map((l) => prefix + l)
          .join('\n');
      edit(from, e, out, from, from + out.length);
    };
    const ordered = () => {
      const s = ta.selectionStart,
        e = ta.selectionEnd,
        from = ta.value.lastIndexOf('\n', s - 1) + 1;
      const selected = (ta.value.slice(from, e) || 'item')
        .split('\n')
        .map((line, i) => `${i + 1}. ${line}`)
        .join('\n');
      edit(from, e, selected, from, from + selected.length);
    };
    const table = () => {
      const sample = '| Column | Column |\n| --- | --- |\n| Value | Value |\n';
      const s = ta.selectionStart,
        insert = (s && ta.value[s - 1] !== '\n' ? '\n' : '') + sample;
      edit(s, s, insert, s + insert.length, s + insert.length);
    };
    const tools = [
      ['Heading', () => lines('## ')],
      ['Bold', () => wrap('**', '**', 'bold')],
      ['Italic', () => wrap('*', '*', 'italic')],
      ['Strike', () => wrap('~~', '~~', 'deleted')],
      ['Code', () => wrap('`', '`', 'code')],
      ['Code block', block],
      ['Link', link],
      ['Quote', () => lines('> ')],
      ['Bullets', () => lines('- ')],
      ['Numbered', ordered],
      ['Task list', () => lines('- [ ] ')],
      ['Table', table],
    ];
    for (const [label, run] of tools) {
      const b = el('button', 'chip', label);
      b.type = 'button';
      b.onclick = run;
      bar.append(b);
    }
    const add = el('button', 'chip chip-strong', 'Add image');
    add.type = 'button';
    add.onclick = () => pick.click();
    bar.append(add);
    ta.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        onSubmit?.();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        wrap('**', '**', 'bold');
      } else if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        wrap('*', '*', 'italic');
      } else if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        link();
      }
    });

    // ---- live preview
    let timer;
    const draw = () => {
      preview.replaceChildren();
      if (!ta.value.trim()) {
        preview.append(el('p', 'editor-empty', 'Your formatted text appears here as you type.'));
        return;
      }
      const box = PaxsyMarkdown.render(ta.value);
      preview.append(box);
      PaxsyMarkdown.highlight(box);
      window.wrapCodeBlocks?.();
    };
    ta.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(draw, 120);
    });

    // ---- images
    const say = (text) => {
      note.textContent = text;
    };
    const addBtn = el('button', 'thumb thumb-add', '+');
    addBtn.type = 'button';
    addBtn.setAttribute('aria-label', 'Add images');
    addBtn.onclick = () => pick.click();
    const count = () => {
      addBtn.hidden = items.length >= MAX;
      tray.hidden = !items.length;
    };
    function tile(entry) {
      const t = el('div', 'thumb'),
        img = el('img'),
        x = el('button', 'thumb-x', '×');
      if (entry.url) img.src = entry.url;
      img.alt = '';
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove image');
      x.onclick = () => {
        if (entry.markdown) {
          const at = ta.value.indexOf(entry.markdown);
          if (at >= 0) {
            ta.setRangeText('', at, at + entry.markdown.length, 'end');
            ta.dispatchEvent(new Event('input'));
          }
        }
        const i = items.indexOf(entry);
        if (i >= 0) items.splice(i, 1);
        t.remove();
        count();
      };
      t.append(img, x);
      entry.tile = t;
      tray.insertBefore(t, addBtn);
    }
    async function upload(f) {
      if (!TYPES.includes(f.type)) return say('Only PNG, JPEG, GIF and WebP images are allowed.');
      if (f.size > LIMIT) return say(`${f.name || 'This image'} is larger than 5 MB.`);
      if (items.length >= MAX) return say('A post can have up to 10 images.');
      const entry = { file: null, url: '', busy: true };
      items.push(entry);
      tile(entry);
      entry.tile.classList.add('busy');
      count();
      say('');
      try {
        const res = await fetch('/api/uploads', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': f.type, 'X-CSRF-Token': csrf },
          body: f,
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'The upload failed.');
        entry.file = d.file;
        entry.url = d.url;
        entry.busy = false;
        entry.tile.querySelector('img').src = d.url;
        entry.tile.classList.remove('busy');
        const alt =
          String(f.name || 'image')
            .replace(/[\[\]]/g, '')
            .replace(/[()]/g, '')
            .slice(0, 80) || 'image';
        entry.markdown = `![${alt}](${d.url})`;
        const cursor = ta.selectionStart,
          end = ta.selectionEnd;
        const prefix = cursor > 0 && ta.value[cursor - 1] !== '\n' ? '\n' : '';
        const suffix = end < ta.value.length && ta.value[end] !== '\n' ? '\n' : '';
        const snippet = `${prefix}${entry.markdown}${suffix}`;
        ta.setRangeText(snippet, cursor, end, 'end');
        ta.dispatchEvent(new Event('input'));
      } catch (e) {
        say(e.message);
        const i = items.indexOf(entry);
        if (i >= 0) items.splice(i, 1);
        entry.tile.remove();
      }
      count();
    }
    const take = (list) => [...list].filter((f) => f.type.startsWith('image/')).forEach(upload);
    pick.onchange = () => {
      take(pick.files);
      pick.value = '';
    };
    ta.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        take(files);
      }
    });
    root.addEventListener('dragover', (e) => {
      if ([...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault();
        root.classList.add('drop');
      }
    });
    root.addEventListener('dragleave', (e) => {
      if (!root.contains(e.relatedTarget)) root.classList.remove('drop');
    });
    root.addEventListener('drop', (e) => {
      e.preventDefault();
      root.classList.remove('drop');
      take(e.dataTransfer.files);
    });
    tray.append(addBtn);
    images.forEach((file) => {
      const url = `/uploads/${file}`,
        entry = { file, url, busy: false, markdown: `![Image](${url})` };
      items.push(entry);
      tile(entry);
      if (!ta.value.includes(url))
        ta.value += `${ta.value && !ta.value.endsWith('\n') ? '\n' : ''}${entry.markdown}\n`;
    });
    count();

    panes.append(ta, preview);
    root.append(bar, panes, tray, pick, note);
    draw();
    return {
      el: root,
      focus: () => ta.focus(),
      getValue: () => ta.value,
      getImages: () => items.filter((i) => i.file).map((i) => i.file),
      busy: () => items.some((i) => i.busy),
    };
  }
  return { create };
})();
