(() => {
  'use strict';
  // Community pages: feed, single post with comments, and the moderation panel.
  const $ = (s, r = document) => r.querySelector(s),
    $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (t, c, x) => {
    const n = document.createElement(t);
    if (c) n.className = c;
    if (x !== undefined) n.textContent = x;
    return n;
  };
  let viewer = null,
    csrf = null;
  const toast = (m) => window.PaxsyWindow.notice(m);
  async function api(url, o = {}) {
    const headers = { Accept: 'application/json', ...(o.headers || {}) };
    if (o.body) headers['Content-Type'] = 'application/json';
    if (csrf && o.method && o.method !== 'GET') headers['X-CSRF-Token'] = csrf;
    const res = await fetch(url, { credentials: 'same-origin', ...o, headers });
    const d = await res.json().catch(() => ({ error: 'Unexpected server response.' }));
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    return d;
  }
  const ago = (t) => {
    const s = (Date.now() - Date.parse(t)) / 1000,
      f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    for (const [u, n] of [
      ['year', 31536000],
      ['month', 2592000],
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
    ])
      if (s >= n) return f.format(-Math.floor(s / n), u);
    return 'just now';
  };
  const isMod = () => viewer && ['moderator', 'admin'].includes(viewer.role) && !viewer.restricted;
  const typed = (r) => typeof Typed !== 'undefined' && Typed.init(r);
  const md = (text) => {
    if (window.PaxsyMarkdown) {
      const b = PaxsyMarkdown.render(text);
      PaxsyMarkdown.highlight(b);
      return b;
    }
    const box = el('div', 'prose');
    if (window.marked && window.DOMPurify) {
      box.innerHTML = DOMPurify.sanitize(marked.parse(text, { breaks: true }));
      $$('a', box).forEach((a) => {
        a.rel = 'nofollow ugc noopener';
        a.target = '_blank';
      });
      window.PaxsyHighlight?.apply(box);
    } else box.textContent = text;
    return box;
  };
  const up = '<svg viewBox="0 0 14 14"><path d="M2 9l5-5 5 5"/></svg>',
    down = '<svg viewBox="0 0 14 14"><path d="M2 5l5 5 5-5"/></svg>';
  function voteBox(p) {
    const box = el('div', 'vote'),
      u = el('button'),
      d = el('button'),
      s = el('span');
    u.type = d.type = 'button';
    u.innerHTML = up;
    d.innerHTML = down;
    u.setAttribute('aria-label', 'Upvote');
    d.setAttribute('aria-label', 'Downvote');
    const paint = () => {
      s.textContent = p.score;
      u.setAttribute('aria-pressed', p.myVote === 1);
      d.setAttribute('aria-pressed', p.myVote === -1);
    };
    const send = async (dir) => {
      if (!viewer) {
        location.href = '/account/';
        return;
      }
      try {
        const r = await api(`/api/posts/${p.id}/vote`, {
          method: 'POST',
          body: JSON.stringify({ value: p.myVote === dir ? 0 : dir }),
        });
        p.score = r.score;
        p.myVote = r.myVote;
        paint();
      } catch (e) {
        toast(e.message);
      }
    };
    u.onclick = (e) => {
      e.stopPropagation();
      send(1);
    };
    d.onclick = (e) => {
      e.stopPropagation();
      send(-1);
    };
    paint();
    box.append(u, s, d);
    return box;
  }
  const chip = (label, fn) => {
    const b = el('button', 'chip', label);
    b.type = 'button';
    b.onclick = (e) => {
      e.stopPropagation();
      fn(b);
    };
    return b;
  };
  const sure = (label, fn) =>
    chip(label, (b) => {
      if (b.dataset.armed) return fn();
      b.dataset.armed = 1;
      b.textContent = 'Click again to confirm';
      setTimeout(() => {
        delete b.dataset.armed;
        b.textContent = label;
      }, 4000);
    });
  const stars = (n) => {
    const s = el('span', 'stars', '★'.repeat(n) + '☆'.repeat(5 - n));
    s.title = `Trust level ${n} of 5`;
    s.setAttribute('aria-label', s.title);
    return s;
  };
  const meta = (p) => {
    const m = el('div', 'post-meta');
    m.append(
      document.createTextNode(p.authorName + ' '),
      stars(p.stars || 1),
      document.createTextNode(` · ${ago(p.createdAt)}${p.editedAt ? ' · edited' : ''}`),
    );
    return m;
  };
  function composer(placeholder, send, focus) {
    const wrap = el('div'),
      f = el('form', 'composer'),
      ta = el('textarea'),
      b = el('button', 'send'),
      hint = el('p', 'field-hint');
    ta.rows = 1;
    ta.placeholder = placeholder;
    ta.maxLength = 12000;
    ta.setAttribute('aria-label', placeholder);
    b.type = 'submit';
    b.disabled = true;
    b.setAttribute('aria-label', 'Send');
    b.innerHTML = '<svg viewBox="0 0 14 14"><path d="M7 12V3M3 7l4-4 4 4"/></svg>';
    const fit = () => {
      ta.style.height = 'auto';
      ta.style.height = ta.scrollHeight + 'px';
      f.classList.toggle('tall', ta.scrollHeight > 44);
      b.disabled = ta.value.trim().length < 2;
    };
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        f.requestSubmit();
      }
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      b.disabled = true;
      hint.textContent = '';
      try {
        await send(ta.value.trim());
        ta.value = '';
      } catch (x) {
        hint.textContent = x.message;
      }
      fit();
    };
    f.append(ta, b);
    wrap.append(f, hint);
    if (focus) setTimeout(() => ta.focus());
    return wrap;
  }
  function reportPanel(id, mine, done) {
    if (!viewer) {
      location.href = '/account/';
      return el('div');
    }
    const f = el('form', 'report-form');
    f.innerHTML = `<p class="support-note">${mine ? 'Why should this be removed?' : 'What is wrong with this post?'} At least 10 words.</p><div class="field"><label>Your report<textarea rows="4" minlength="60" maxlength="1000" required></textarea></label></div><div class="row"><button class="btn btn-primary">Send report</button><button type="button" class="btn btn-ghost">Cancel</button></div><p class="field-hint" role="status"></p>`;
    typed(f);
    $('.btn-ghost', f).onclick = done;
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const d = await api(`/api/posts/${id}/report`, {
          method: 'POST',
          body: JSON.stringify({ message: $('textarea', f).value }),
        });
        toast(d.hidden ? 'Reported and hidden until a moderator reviews it.' : 'Report sent. Thank you.');
        done();
      } catch (x) {
        $('.field-hint', f).textContent = x.message;
      }
    };
    return f;
  }

  async function session() {
    try {
      const d = await api('/api/session');
      viewer = d.user || null;
      csrf = d.csrfToken || null;
    } catch {}
    const slot = $('#account-slot'),
      panel = $('#auth-panel');
    if (slot) {
      if (viewer) {
        const out = el('button', 'btn btn-ghost', 'Sign out');
        out.type = 'button';
        out.onclick = async () => {
          await api('/api/logout', { method: 'POST', body: '{}' }).catch(() => {});
          location.reload();
        };
        slot.append(el('span', 'who', viewer.displayName), out);
      } else {
        const a = el('a', 'btn btn-outline', 'Sign in');
        a.href = '/account/';
        slot.append(a);
      }
    }
    if (panel && isMod()) {
      const m = el('a', '', 'Moderation');
      m.href = '/community/moderation';
      panel.append(m);
    }
  }

  async function feed() {
    const list = $('#posts'),
      status = $('#search-status'),
      docs = $('#doc-results');
    const form = $('#search-form'),
      box = el('input'),
      go = el('button', 'send');
    Object.assign(box, {
      id: 'search',
      type: 'search',
      maxLength: 300,
      placeholder: 'Search, or describe your problem',
    });
    box.setAttribute('aria-label', 'Search the community and documentation');
    go.type = 'submit';
    go.disabled = true;
    go.setAttribute('aria-label', 'Search');
    go.innerHTML = '<svg viewBox="0 0 14 14"><circle cx="6" cy="6" r="4"/><path d="M9 9l3.5 3.5"/></svg>';
    box.addEventListener('input', () => {
      go.disabled = !box.value.trim();
    });
    form.append(box, go);
    let posts = [],
      ranked = null;
    const card = (p) => {
      const href = `/community/post/${p.id}`,
        a = el('article', 'post'),
        main = el('div', 'post-main'),
        t = el('h2', 'post-title'),
        l = el('a', '', p.title),
        m = meta(p);
      l.href = href;
      t.append(l);
      m.append(document.createTextNode(` · ${p.comments} ${p.comments === 1 ? 'comment' : 'comments'}`));
      main.append(
        m,
        t,
        el(
          'p',
          'post-snippet',
          p.snippet
            .replace(/```[\s\S]*?(```|$)/g, ' [code] ')
            .replace(/[*_`#>]/g, '')
            .replace(/\s+/g, ' ')
            .trim(),
        ),
      );
      a.append(voteBox(p), main);
      if (p.images?.length) {
        a.classList.add('has-thumb');
        const t = el('div', 'post-thumb'),
          i = el('img');
        i.src = `/uploads/${p.images[0]}`;
        i.alt = '';
        i.loading = 'lazy';
        t.append(i);
        if (p.images.length > 1) t.append(el('span', 'thumb-count', `+${p.images.length - 1}`));
        a.append(t);
      }
      a.onclick = (e) => {
        if (!e.target.closest('a,button')) location.href = href;
      };
      return a;
    };
    const draw = () => {
      list.replaceChildren();
      const rows = ranked ? ranked.map((id) => posts.find((p) => p.id === id)).filter(Boolean) : posts;
      if (!rows.length) {
        const e = el('div', 'empty');
        e.append(
          el('p', '', ranked ? 'No posts match your search.' : 'No posts yet. Start the conversation.'),
        );
        // Same link and behaviour as the "New post" button in the toolbar.
        const b = el('a', 'btn btn-primary', 'New post');
        b.href = 'https://community.paxsy.org/new';
        b.dataset.newPost = '';
        e.append(b);
        list.append(e);
        return;
      }
      rows.forEach((p) => list.append(card(p)));
    };
    const load = async () => {
      const v = $('#view').value;
      posts = (await api(`/api/posts?view=${v === 'top' ? 'all' : v}&sort=${v === 'top' ? 'top' : 'new'}`))
        .posts;
      draw();
    };
    $('#view')
      .closest('.select')
      .addEventListener('click', (e) => {
        if (e.target.closest('.select-option')) setTimeout(() => load().catch((x) => toast(x.message)), 250);
      });
    $('#search').addEventListener('input', () => {
      if ($('#search').value.trim()) return;
      ranked = null;
      docs.replaceChildren();
      status.textContent = '';
      draw();
    });
    $('#search-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = $('#search').value.trim();
      if (!query) return;
      status.textContent = 'Searching…';
      try {
        const d = await api('/api/search', { method: 'POST', body: JSON.stringify({ query }) });
        ranked = d.ids;
        draw();
        docs.replaceChildren(
          ...d.docs.map((r) => {
            const a = el('a', 'doc-hit');
            a.href = r.url;
            a.append(el('strong', '', r.title), el('span', '', r.snippet));
            return a;
          }),
        );
        status.textContent =
          d.ids.length || d.docs.length ? '' : 'Nothing found. Try other words or start a new post.';
      } catch (x) {
        status.textContent = x.message;
      }
    });
    try {
      await load();
    } catch {
      list.textContent =
        'The community needs its server. Run npm start in the server folder and open http://localhost:3000/community/';
    }
  }

  async function postPage() {
    const id = location.pathname.split('/').filter(Boolean).pop(),
      root = $('#post'),
      box = $('#comments');
    const load = async () => {
      let d;
      try {
        d = await api(`/api/posts/${encodeURIComponent(id)}`);
      } catch (e) {
        root.textContent = e.message;
        return;
      }
      const p = d.post,
        mine = viewer && viewer.id === p.authorId;
      document.title = `${p.title} · Paxsy community`;
      const main = el('div', 'post-main'),
        act = el('div', 'post-actions'),
        slot = el('div'),
        gone = () => slot.replaceChildren();
      const kill = (path, reason, after) => async () => {
        try {
          await api(path, { method: 'DELETE', body: JSON.stringify({ reason }) });
          after();
        } catch (e) {
          toast(e.message);
        }
      };
      if (mine)
        act.append(
          chip('Edit', () => edit(p, main)),
          sure(
            'Delete',
            kill(`/api/posts/${p.id}`, 'Deleted by the author', () => {
              location.href = '/community/';
            }),
          ),
        );
      else act.append(chip('Report', () => slot.replaceChildren(reportPanel(p.id, false, gone))));
      if (isMod() && !mine)
        act.append(
          sure(
            'Remove (moderator)',
            kill(`/api/posts/${p.id}`, 'Removed by a moderator', () => {
              location.href = '/community/';
            }),
          ),
        );
      const body =
        p.body +
        (p.images || [])
          .filter((file) => !p.body.includes(`/uploads/${file}`))
          .map((file) => `\n\n![Image](/uploads/${file})`)
          .join('');
      main.append(meta(p), el('h1', 'post-title', p.title), md(body), act, slot);
      root.replaceChildren(voteBox(p), main);
      const kids = {},
        known = new Set(d.comments.map((c) => c.id));
      d.comments.forEach((c) => (kids[c.parentId] ||= []).push(c));
      const order = (a) => a.sort((x, y) => y.score - x.score || x.createdAt.localeCompare(y.createdAt));
      const live = d.comments.filter((c) => !c.removed).length;
      const node = (c, depth) => {
        const sub = order(kids[c.id] || [])
          .map((k) => node(k, depth + 1))
          .filter(Boolean);
        if (c.removed && !sub.length) return null;
        const wrap = el('div', 'thread-node'),
          row = el('article', 'comment'),
          m = el('div', 'post-main');
        if (c.removed) m.append(el('p', 'post-meta', '[removed]'));
        else {
          const a2 = el('div', 'post-actions'),
            s2 = el('div'),
            mineC = viewer && viewer.id === c.authorId;
          if (viewer && !viewer.restricted)
            a2.append(
              chip('Reply', () =>
                s2.replaceChildren(
                  composer(
                    'Write a reply',
                    async (text) => {
                      await api(`/api/posts/${p.id}/comments`, {
                        method: 'POST',
                        body: JSON.stringify({ body: text, parentId: c.id }),
                      });
                      load();
                    },
                    true,
                  ),
                ),
              ),
            );
          a2.append(
            chip(mineC ? 'Request removal' : 'Report', () =>
              s2.replaceChildren(reportPanel(c.id, mineC, () => s2.replaceChildren())),
            ),
          );
          if (isMod() && !mineC)
            a2.append(sure('Remove (moderator)', kill(`/api/posts/${c.id}`, 'Removed by a moderator', load)));
          m.append(meta(c), md(c.body), a2, s2);
        }
        row.append(c.removed ? el('div') : voteBox(c), m);
        wrap.append(row);
        if (sub.length) {
          const k = el('div', 'children' + (depth >= 5 ? ' flat' : ''));
          k.append(...sub);
          wrap.append(k);
        }
        return wrap;
      };
      box.replaceChildren(el('h2', '', `${live} ${live === 1 ? 'comment' : 'comments'}`));
      if (viewer && !viewer.restricted)
        box.append(
          composer('Write a comment', async (text) => {
            await api(`/api/posts/${p.id}/comments`, {
              method: 'POST',
              body: JSON.stringify({ body: text }),
            });
            load();
          }),
        );
      else {
        const a = el('a', 'btn btn-outline', viewer ? 'Your account cannot comment' : 'Sign in to comment');
        a.href = '/account/';
        box.append(a);
      }
      box.append(
        ...order(d.comments.filter((c) => c.parentId === p.id || !known.has(c.parentId)))
          .map((c) => node(c, 0))
          .filter(Boolean),
      );
      window.wrapCodeBlocks?.();
    };
    const edit = (p, main) => {
      const f = el('form', 'form');
      f.innerHTML =
        '<div class="field"><label>Title<input name="title" minlength="8" maxlength="160" required></label></div><p class="editor-label">Details</p><div class="editor-slot"></div><div class="row"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost">Cancel</button></div><p class="field-hint" role="status"></p>';
      f.title.value = p.title;
      const ed = PaxsyEditor.create({
        value: p.body,
        images: p.images || [],
        csrf,
        onSubmit: () => f.requestSubmit(),
      });
      $('.editor-slot', f).append(ed.el);
      $('.btn-ghost', f).onclick = load;
      f.onsubmit = async (e) => {
        e.preventDefault();
        const hint = $('.field-hint', f);
        if (ed.busy()) {
          hint.textContent = 'Wait until the images finish uploading.';
          return;
        }
        try {
          await api(`/api/posts/${p.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title: f.title.value, body: ed.getValue(), images: ed.getImages() }),
          });
          load();
        } catch (x) {
          hint.textContent = x.message;
        }
      };
      main.replaceChildren(f);
      typed(f);
    };
    await load();
  }

  async function moderation() {
    const root = $('#mod');
    if (!isMod()) {
      root.textContent = 'Only moderators can open this page.';
      return;
    }
    const panes = { reports: $('#pane-reports'), members: $('#pane-members'), log: $('#pane-log') },
      tabs = $$('[data-tab]');
    const show = (name) => {
      tabs.forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === name));
      Object.entries(panes).forEach(([k, n]) => (n.hidden = k !== name));
    };
    tabs.forEach((b) => (b.onclick = () => show(b.dataset.tab)));
    const empty = (n, t) => n.replaceChildren(el('p', 'support-note', t));
    async function reports() {
      const { items } = await api('/api/mod/reports'),
        n = panes.reports;
      if (!items.length) return empty(n, 'No reported posts. Nothing to review.');
      n.replaceChildren(
        ...items.map((i) => {
          const row = el('article', 'mod-item'),
            a = el('a', '', i.kind === 'question' ? i.title : 'Comment');
          a.href = `/community/post/${i.postId}`;
          const bar = el('div', 'post-actions'),
            done = (fn) => async () => {
              try {
                await fn();
                row.remove();
              } catch (e) {
                toast(e.message);
              }
            };
          bar.append(
            sure(
              'Remove',
              done(() =>
                api(`/api/posts/${i.id}`, {
                  method: 'DELETE',
                  body: JSON.stringify({ reason: 'Removed after reports' }),
                }),
              ),
            ),
            chip(
              'Keep',
              done(() => api(`/api/mod/posts/${i.id}/dismiss`, { method: 'POST', body: '{}' })),
            ),
            chip('Open author', () => {
              show('members');
              $('#member-q').value = i.authorName;
              members();
            }),
          );
          row.append(
            el(
              'div',
              'post-meta',
              `${i.authorName} · ${ago(i.createdAt)} · ${i.reports} ${i.reports === 1 ? 'report' : 'reports'}${i.hidden ? ' · hidden' : ''}`,
            ),
            a,
            el('p', 'post-snippet', i.snippet),
            ...(i.messages ? [el('blockquote', 'report-note', i.messages)] : []),
            bar,
          );
          return row;
        }),
      );
    }
    async function members() {
      const { users } = await api(`/api/mod/users?q=${encodeURIComponent($('#member-q').value)}`),
        n = $('#member-list');
      if (!users.length) return empty(n, 'No members found.');
      n.replaceChildren(
        ...users.map((u) => {
          const active = (t) => t && Date.parse(t) > Date.now(),
            row = el('article', 'mod-item'),
            bar = el('div', 'post-actions'),
            form = el('form', 'mod-form');
          form.hidden = true;
          const state = [active(u.mutedUntil) && 'muted', active(u.bannedUntil) && 'banned']
            .filter(Boolean)
            .join(', ');
          let pick;
          const ask = (label, action, hours) =>
            chip(label, () => {
              pick = { action, hours };
              form.hidden = false;
              $('input', form).focus();
              form.querySelector('strong').textContent = label;
            });
          bar.append(
            ask('Mute 24 h', 'mute', 24),
            ask('Mute 7 days', 'mute', 168),
            ask('Ban 7 days', 'ban', 168),
            ask('Ban permanently', 'ban', 0),
          );
          if (active(u.mutedUntil)) bar.append(ask('Lift mute', 'unmute', 0));
          if (active(u.bannedUntil)) bar.append(ask('Lift ban', 'unban', 0));
          form.innerHTML =
            '<strong></strong><div class="field"><label>Reason<input minlength="4" maxlength="500" required></label></div><button class="btn btn-primary">Confirm</button>';
          form.onsubmit = async (e) => {
            e.preventDefault();
            try {
              await api(`/api/moderation/users/${u.id}`, {
                method: 'POST',
                body: JSON.stringify({ ...pick, reason: $('input', form).value }),
              });
              toast('Done');
              members();
            } catch (x) {
              toast(x.message);
            }
          };
          row.append(
            el('div', 'post-meta', `${u.displayName} · ${u.role}${state ? ' · ' + state : ''}`),
            bar,
            form,
          );
          typed(form);
          return row;
        }),
      );
    }
    async function log() {
      const { events } = await api('/api/moderation/audit'),
        n = panes.log;
      if (!events.length) return empty(n, 'The log is empty.');
      n.replaceChildren(
        ...events.map((e) =>
          el(
            'p',
            'log-line',
            `${ago(e.createdAt)} · ${e.actorName}: ${e.action} · ${e.targetName || e.targetId} · ${e.reason}`,
          ),
        ),
      );
    }
    $('#member-form').onsubmit = (e) => {
      e.preventDefault();
      members().catch((x) => toast(x.message));
    };
    show('reports');
    await Promise.all([reports(), members(), log()]).catch((x) => toast(x.message));
  }

  (async () => {
    await session();
    const page = document.body.dataset.page;
    try {
      await { feed, post: postPage, mod: moderation }[page]?.();
    } catch (e) {
      toast(e.message);
    }
  })();
})();
