'use strict';
for (const form of document.querySelectorAll('[data-send]'))
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const out = form.querySelector('output');
    const v = Object.fromEntries(new FormData(form));
    const e = encodeURIComponent;
    const kind = form.dataset.send;
    const url =
      kind === 'version'
        ? `/api/libraries/${e(v.name)}/versions?version=${e(v.version)}&description=${e(v.description)}`
        : kind === 'doc'
          ? `/api/libraries/${e(v.name)}/docs/${e(v.slug)}?title=${e(v.title)}`
          : `/api/news/${e(v.slug)}?title=${e(v.title)}`;
    out.textContent = 'Sending…';
    try {
      const { csrfToken } = await (await fetch('/api/session')).json();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken, 'Content-Type': kind === 'version' ? 'application/gzip' : 'text/markdown' },
        body: kind === 'version' ? v.file : v.body,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) location.href = data.url;
      else out.textContent = data.error || `Failed (${res.status}). Check the file size and sign-in.`;
    } catch {
      out.textContent = 'No connection. Try again.';
    }
  });

const token = async () => (await (await fetch('/api/session')).json()).csrfToken;
for (const button of document.querySelectorAll('[data-delete]'))
  button.addEventListener('click', async () => {
    // Two clicks: the first asks for confirmation.
    if (!button.dataset.sure) {
      button.dataset.sure = '1';
      button.textContent = 'Click again to delete';
      return;
    }
    const res = await fetch(button.dataset.delete, { method: 'DELETE', headers: { 'X-CSRF-Token': await token() } });
    if (res.ok) location.href = button.dataset.back;
    else button.textContent = 'Could not delete';
  });

// Prefill the forms when editing an existing page or post.
(async () => {
  const query = new URLSearchParams(location.search);
  const name = query.get('name');
  const slug = query.get('slug');
  const put = (field, value) =>
    document.querySelectorAll(`[name="${field}"]`).forEach((input) => (input.value = value));
  if (name) put('name', name);
  if (!slug) return;
  const kind = location.pathname === '/news/write' ? 'news' : `libraries/${encodeURIComponent(name)}/docs`;
  const data = await (await fetch(`/api/raw/${kind}/${encodeURIComponent(slug)}`)).json();
  if (!data.title) return;
  put('slug', slug);
  put('title', data.title);
  put('body', data.body);
})();

for (const a of document.querySelectorAll('.reg-bar a'))
  if (a.pathname !== '/' && a.host === location.host && location.pathname.startsWith(a.pathname)) a.setAttribute('aria-current', 'page');
