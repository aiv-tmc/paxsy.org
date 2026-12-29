// Safe Markdown for posts: raw HTML is removed, links are http(s) or mailto, images may only be our own uploads.
window.PaxsyMarkdown = (() => {
  const OWN = /^\/uploads\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;
  function render(text) {
    const box = document.createElement('div');
    box.className = 'prose';
    if (!window.marked || !window.DOMPurify) {
      box.textContent = text;
      return box;
    }
    const renderer = new marked.Renderer();
    renderer.html = (raw) =>
      raw.replace(
        /[&<>\"']/g,
        (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[ch],
      );
    box.innerHTML = DOMPurify.sanitize(marked.parse(text, { renderer, gfm: true, breaks: false }), {
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
      ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/(?!\/)|#)/i,
    });
    box.querySelectorAll('img').forEach((i) => {
      if (OWN.test(i.getAttribute('src') || '')) i.loading = 'lazy';
      else i.replaceWith(document.createTextNode(i.alt || ''));
    });
    box.querySelectorAll('a').forEach((a) => {
      a.rel = 'nofollow ugc noopener';
      a.target = '_blank';
    });
    return box;
  }
  return { render, highlight: (root) => window.PaxsyHighlight?.apply(root) };
})();
