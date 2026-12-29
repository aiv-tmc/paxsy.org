/* Syntax highlighting for Paxsy, Lua, shell, TOML and Vim code blocks.
   Paxsy token groups mirror the Vim syntax file (downloads/vim/syntax/px.vim). */
(() => {
  const groups = {
    control: new Set(
      'if else while do for match case break continue return defer errdefer select on close routine async await'.split(
        ' ',
      ),
    ),
    logic: new Set('and or not'.split(' ')),
    declaration: new Set('let func alloc free static module use chan asm volatile'.split(' ')),
    error: new Set('try catch error pass'.split(' ')),
    runtime: new Set('sizeof alignof offsetof'.split(' ')),
    typedef: new Set('Struct Union Enum'.split(' ')),
    boolean: new Set('true false'.split(' ')),
    type: new Set(
      'Int8 Int16 Int32 Int64 Int128 Int256 UInt8 UInt16 UInt32 UInt64 UInt128 UInt256 Real32 Real64 UTF8 UTF16 UTF32 Bool Void Auto Int UInt Real Char'.split(
        ' ',
      ),
    ),
  };
  const esc = (s) =>
    s.replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const word = /[A-Za-z_][A-Za-z0-9_]*/y;
  const number =
    /(?:0[xX][0-9A-Fa-f_]+|0[bB][01_]+|0[oO][0-7_]+|[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eEpP][+-]?[0-9_]+)?[UufF]?)/y;
  const operator =
    /(?:<<=|>>>=|>>=|>>>|<<|>>|<-|::|\.\.<|\.\.|&&|\|\||<=|>=|==|!=|\+=|-=|\*=|\/=|%=|&=|\$=|\^=|\|=|[-+*/%&|^~@$!:.,()[\]{}<>=])/y;
  function tokenize(source) {
    let i = 0,
      out = '';
    const add = (cls, raw) => {
      out += cls ? `<span class="px-${cls}">${esc(raw)}</span>` : esc(raw);
    };
    while (i < source.length) {
      let m,
        start = i;
      if (source.startsWith('//', i)) {
        let e = source.indexOf('\n', i);
        if (e < 0) e = source.length;
        add('comment', source.slice(i, e));
        i = e;
        continue;
      }
      if (source.startsWith('/*', i)) {
        let e = source.indexOf('*/', i + 2);
        e = e < 0 ? source.length : e + 2;
        add('comment', source.slice(i, e));
        i = e;
        continue;
      }
      const ch = source[i];
      if (ch === '"') {
        let j = i + 1,
          raw = '"';
        while (j < source.length) {
          if (source[j] === '\\' && j + 1 < source.length) {
            raw += source.slice(j, j + 2);
            j += 2;
            continue;
          }
          if (source[j] === '"') {
            raw += '"';
            j++;
            break;
          }
          raw += source[j++];
        }
        // Highlight interpolation delimiters and tokenize each embedded expression.
        let inner = raw.slice(1, raw.endsWith('"') ? -1 : undefined),
          rendered = '',
          k = 0;
        while (k < inner.length) {
          if (inner[k] === '\\' && k + 1 < inner.length) {
            rendered += `<span class="px-escape">${esc(inner.slice(k, k + 2))}</span>`;
            k += 2;
            continue;
          }
          if (inner[k] === '{') {
            let depth = 1,
              q = k + 1,
              quote = null;
            while (q < inner.length && depth) {
              const c = inner[q];
              if (quote) {
                if (c === '\\') {
                  q += 2;
                  continue;
                }
                if (c === quote) quote = null;
              } else if (c === '"' || c === "'") quote = c;
              else if (c === '{') depth++;
              else if (c === '}') depth--;
              q++;
            }
            const close = depth === 0 ? q - 1 : q;
            rendered +=
              '<span class="px-interp">{' +
              tokenize(inner.slice(k + 1, close)) +
              (depth ? '' : '}') +
              '</span>';
            k = q;
            continue;
          }
          rendered += esc(inner[k++]);
        }
        out += `<span class="px-string">"${rendered}${raw.endsWith('"') ? '"' : ''}</span>`;
        i = j;
        continue;
      }
      if (ch === "'") {
        let j = i + 1;
        if (source[j] === '\\') j += 2;
        else if (j < source.length) j++;
        if (source[j] === "'") j++;
        add('char', source.slice(i, j));
        i = j;
        continue;
      }
      number.lastIndex = i;
      m = number.exec(source);
      if (m && (i === 0 || !/[A-Za-z0-9_]/.test(source[i - 1]))) {
        add('number', m[0]);
        i = number.lastIndex;
        continue;
      }
      word.lastIndex = i;
      m = word.exec(source);
      if (m) {
        let w = m[0],
          cls = Object.keys(groups).find((k) => groups[k].has(w));
        add(cls || '', w);
        i = word.lastIndex;
        continue;
      }
      operator.lastIndex = i;
      m = operator.exec(source);
      if (m) {
        add('operator', m[0]);
        i = operator.lastIndex;
        continue;
      }
      add('', source[i]);
      i++;
    }
    return out;
  }
  const wrap = (c, s) => `<span class="px-${c}">${esc(s)}</span>`;

  /* ---------- Lua ---------- */
  const luaWords = {
    control: 'break do else elseif end for goto if in repeat return then until while',
    declaration: 'function local',
    logic: 'and or not',
    boolean: 'true false nil',
    type: 'coroutine debug io math os package string table utf8 self _G _ENV',
    function:
      'assert error getmetatable ipairs load next pairs pcall print rawequal rawget rawlen rawset require select setmetatable tonumber tostring type xpcall',
  };
  const luaClass = new Map(
    Object.entries(luaWords).flatMap(([cls, list]) => list.split(' ').map((w) => [w, cls])),
  );
  // Order matters: long comments before line comments, long strings before brackets.
  const luaToken = new RegExp(
    [
      /(--\[(=*)\[[\s\S]*?(?:\]\2\]|$)|--[^\n]*)/, // 1: comment (2: level of a long comment)
      /(\[(=*)\[[\s\S]*?(?:\]\4\]|$))/, // 3: long string (4: its level)
      /("(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?)/, // 5: quoted string
      /(\b0[xX][\da-fA-F]+(?:\.[\da-fA-F]*)?(?:[pP][+-]?\d+)?|(?:\b\d+(?:\.\d*)?|\B\.\d+)(?:[eE][+-]?\d+)?)/, // 6: number
      /([A-Za-z_]\w*)/, // 7: word
      /(\.\.\.|\.\.|::|==|~=|<=|>=|<<|>>|\/\/|[-+*/%^#&~|<>=(){}[\];:,.])/, // 8: operator
    ]
      .map((part) => part.source)
      .join('|'),
    'g',
  );
  function tokenizeLua(source) {
    let out = '',
      last = 0;
    for (const m of source.matchAll(luaToken)) {
      const [raw, comment, , longString, , string, number, word] = m;
      let cls = 'operator';
      if (comment) cls = 'comment';
      else if (longString || string) cls = 'string';
      else if (number) cls = 'number';
      else if (word) {
        // Any other name followed by a call is shown as a function.
        const isCall = /^\s*[({"']/.test(source.slice(m.index + raw.length));
        cls = luaClass.get(word) || (isCall ? 'function' : '');
      }
      out += esc(source.slice(last, m.index)) + (cls ? wrap(cls, raw) : esc(raw));
      last = m.index + raw.length;
    }
    return out + esc(source.slice(last));
  }

  const rules = {
    bash: [
      /(#.*$)|(https?:\/\/[^\s\"'<>]+)|('[^'\n]*'|\"[^\"\n]*\")|(^\$\s|\s--?[\w-]+)|(\b(?:paxsy|make|curl|cd|sh|npm|node|sudo|mysql)\b)/gm,
      ['comment', 'url', 'string', 'operator', 'function'],
    ],
    sh: [
      /(#.*$)|(https?:\/\/[^\s\"'<>]+)|("[^"\n]*"|'[^'\n]*')|(^\$ |\s--?[\w-]+)|(\b(?:paxsy|make|curl|cd|sh)\b)/gm,
      ['comment', 'url', 'string', 'operator', 'function'],
    ],
    toml: [
      /(#.*$)|("[^"\n]*")|(^\[.*\]$)|(\b(?:true|false|\d+)\b)/gm,
      ['comment', 'string', 'declaration', 'number'],
    ],
    vim: [
      /(^\s*".*$)|('[^'\n]*'|"[^"\n]*")|(^\s*(?:syntax|syn|highlight|hi|let|if|endif|finish)\b)|(\bpx\w+)/gm,
      ['comment', 'string', 'declaration', 'type'],
    ],
  };
  const simple = (src, [re, names]) => {
    let out = '',
      last = 0;
    for (const m of src.matchAll(re)) {
      out += esc(src.slice(last, m.index)) + wrap(names[m.slice(1).findIndex(Boolean)], m[0]);
      last = m.index + m[0].length;
    }
    return out + esc(src.slice(last));
  };
  function apply(root = document) {
    root.querySelectorAll('pre code').forEach((el) => {
      if (el.dataset.highlighted) return;
      const lang = (el.className.match(/language-(\w+)/) || [])[1] || 'paxsy';
      if (lang === 'paxsy' || lang === 'px') el.innerHTML = tokenize(el.textContent);
      else if (lang === 'lua') el.innerHTML = tokenizeLua(el.textContent);
      else if (rules[lang]) el.innerHTML = simple(el.textContent, rules[lang]);
      else if (lang === 'shell') el.innerHTML = simple(el.textContent, rules.bash);
      el.dataset.highlighted = 'true';
    });
  }
  apply();
  window.PaxsyHighlight = { tokenize, apply };
})();
