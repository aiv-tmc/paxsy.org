// "New post" page: verifies the session, then shows the editor.
(async () => {
  const form = document.getElementById('post-form'),
    status = document.getElementById('status');
  let csrf;
  try {
    const d = await (await fetch('/api/session')).json();
    if (!d.user) {
      location.replace('/account/?next=/community/new');
      return;
    }
    if (d.user.restricted) {
      status.textContent = `Your account is ${d.user.restrictionReason}, so posting is disabled.`;
      form.querySelector('button').disabled = true;
    }
    csrf = d.csrfToken;
  } catch {
    status.textContent = 'Start the site through its server to post.';
    return;
  }
  form.hidden = false;
  const editor = PaxsyEditor.create({ csrf, onSubmit: () => form.requestSubmit() });
  document.getElementById('editor').append(editor.el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (editor.busy()) {
      status.textContent = 'Wait until the images finish uploading.';
      return;
    }
    if (editor.getValue().trim().length < 20) {
      status.textContent = 'Write at least 20 characters in the details.';
      return;
    }
    status.textContent = 'Publishing…';
    try {
      const res = await fetch('/api/posts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          title: form.title.value,
          body: editor.getValue(),
          images: editor.getImages(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Please try again.');
      location.href = `/community/post/${data.id}`;
    } catch (err) {
      status.textContent = err.message;
    }
  });
})();
