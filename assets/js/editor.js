// Post editor: Markdown toolbar, live preview as you type, images attached like on Reddit.
window.PaxsyEditor = (() => {
  const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], MAX = 10, LIMIT = 5 * 1024 * 1024;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };

  function create({ value = '', images = [], csrf = '', onSubmit } = {}) {
    const root = el('div', 'editor'), bar = el('div', 'editor-bar'), panes = el('div', 'editor-panes'), ta = el('textarea', 'editor-input'), preview = el('div', 'editor-preview');
    const tray = el('div', 'editor-images'), pick = Object.assign(el('input'), { type: 'file', multiple: true, accept: TYPES.join(','), hidden: true }), note = el('p', 'editor-hint'), items = [];
    ta.value = value; ta.rows = 10; ta.maxLength = 12000; ta.setAttribute('aria-label', 'Post text');
    ta.placeholder = 'Describe the problem. Markdown works: **bold**, `code`, fenced code blocks, lists and links.';
    preview.setAttribute('aria-live', 'polite');

    // ---- Markdown helpers
    const edit = (start, end, text, from, to) => { ta.focus(); ta.setRangeText(text, start, end, 'end'); ta.setSelectionRange(from, to); ta.dispatchEvent(new Event('input')); };
    const wrap = (a, b, ph) => { const s = ta.selectionStart, e = ta.selectionEnd, t = ta.value.slice(s, e) || ph; edit(s, e, a + t + b, s + a.length, s + a.length + t.length); };
    const block = () => { const s = ta.selectionStart, e = ta.selectionEnd, t = ta.value.slice(s, e) || 'code', open = (s > 0 && ta.value[s - 1] !== '\n' ? '\n' : '') + '```\n'; edit(s, e, open + t + '\n```\n', s + open.length, s + open.length + t.length); };
    const link = () => { const s = ta.selectionStart, e = ta.selectionEnd, t = ta.value.slice(s, e) || 'text'; edit(s, e, `[${t}](https://)`, s + t.length + 3, s + t.length + 11); };
    const lines = prefix => { const s = ta.selectionStart, e = ta.selectionEnd, from = ta.value.lastIndexOf('\n', s - 1) + 1, out = (ta.value.slice(from, e) || 'item').split('\n').map(l => prefix + l).join('\n'); edit(from, e, out, from, from + out.length); };
    const tools = [['Bold', () => wrap('**', '**', 'bold')], ['Italic', () => wrap('*', '*', 'italic')], ['Code', () => wrap('`', '`', 'code')], ['Code block', block], ['Link', link], ['Quote', () => lines('> ')], ['List', () => lines('- ')]];
    for (const [label, run] of tools) { const b = el('button', 'chip', label); b.type = 'button'; b.onclick = run; bar.append(b); }
    const add = el('button', 'chip chip-strong', 'Add images'); add.type = 'button'; add.onclick = () => pick.click(); bar.append(add);
    ta.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'Enter') { e.preventDefault(); onSubmit?.(); }
      else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); wrap('**', '**', 'bold'); }
      else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); wrap('*', '*', 'italic'); }
      else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); }
    });

    // ---- live preview
    let timer;
    const draw = () => {
      preview.replaceChildren();
      if (!ta.value.trim()) { preview.append(el('p', 'editor-empty', 'Your formatted text appears here as you type.')); return; }
      const box = PaxsyMarkdown.render(ta.value); preview.append(box); PaxsyMarkdown.highlight(box); window.wrapCodeBlocks?.();
    };
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 120); });

    // ---- images
    const say = text => { note.textContent = text; };
    const addBtn = el('button', 'thumb thumb-add', '+'); addBtn.type = 'button'; addBtn.setAttribute('aria-label', 'Add images'); addBtn.onclick = () => pick.click();
    const count = () => { addBtn.hidden = items.length >= MAX; tray.hidden = !items.length; };
    function tile(entry) {
      const t = el('div', 'thumb'), img = el('img'), x = el('button', 'thumb-x', '×');
      if (entry.url) img.src = entry.url; img.alt = ''; x.type = 'button'; x.setAttribute('aria-label', 'Remove image');
      x.onclick = () => { const i = items.indexOf(entry); if (i >= 0) items.splice(i, 1); t.remove(); count(); };
      t.append(img, x); entry.tile = t; tray.insertBefore(t, addBtn);
    }
    async function upload(f) {
      if (!TYPES.includes(f.type)) return say('Only PNG, JPEG, GIF and WebP images are allowed.');
      if (f.size > LIMIT) return say(`${f.name || 'This image'} is larger than 5 MB.`);
      if (items.length >= MAX) return say('A post can have up to 10 images.');
      const entry = { file: null, url: '', busy: true }; items.push(entry); tile(entry); entry.tile.classList.add('busy'); count(); say('');
      try {
        const res = await fetch('/api/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': f.type, 'X-CSRF-Token': csrf }, body: f });
        const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.error || 'The upload failed.');
        entry.file = d.file; entry.busy = false; entry.tile.querySelector('img').src = d.url; entry.tile.classList.remove('busy');
      } catch (e) { say(e.message); const i = items.indexOf(entry); if (i >= 0) items.splice(i, 1); entry.tile.remove(); }
      count();
    }
    const take = list => [...list].filter(f => f.type.startsWith('image/')).forEach(upload);
    pick.onchange = () => { take(pick.files); pick.value = ''; };
    ta.addEventListener('paste', e => { const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); take(files); } });
    root.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
    root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
    root.addEventListener('drop', e => { e.preventDefault(); root.classList.remove('drop'); take(e.dataTransfer.files); });
    tray.append(addBtn);
    images.forEach(file => { const entry = { file, url: `/uploads/${file}`, busy: false }; items.push(entry); tile(entry); }); count();

    panes.append(ta, preview); root.append(bar, panes, tray, pick, note); draw();
    return { el: root, focus: () => ta.focus(), getValue: () => ta.value, getImages: () => items.filter(i => i.file).map(i => i.file), busy: () => items.some(i => i.busy) };
  }
  return { create };
})();
