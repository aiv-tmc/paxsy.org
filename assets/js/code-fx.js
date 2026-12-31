'use strict';
// Code animations: falling deleted characters and the self-typing example in the hero.
(() => {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Copy characters [from, to) of `root` into `layer` and let the copies fall away.
  const fall = (root, from, to, layer) => {
    if (still.matches || to <= from || to - from > 40) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const origin = layer.getBoundingClientRect();
    let offset = 0;
    for (let node = walker.nextNode(); node; offset += node.length, node = walker.nextNode()) {
      for (let i = Math.max(from - offset, 0); i < Math.min(to - offset, node.length); i++) {
        if (!node.data[i].trim()) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        const style = getComputedStyle(node.parentElement);
        const ghost = document.createElement('span');
        ghost.className = 'px-ghost';
        ghost.textContent = node.data[i];
        Object.assign(ghost.style, {
          left: `${box.left - origin.left + layer.scrollLeft}px`,
          top: `${box.top - origin.top + layer.scrollTop}px`,
          font: style.font,
          color: style.color,
        });
        layer.append(ghost);
        ghost.addEventListener('animationend', () => ghost.remove());
      }
    }
  };
  window.PaxsyFx = { fall };

  const demo = document.querySelector('[data-hero-demo]');
  if (!demo || still.matches || !window.PaxsyHighlight) return;
  const code = demo.querySelector('[data-demo-code]');
  const name = demo.querySelector('[data-demo-name]');
  const samples = [
    ['calculator.px', code.textContent],
    [
      'tasks.px',
      `use std::inout;

func main(): Void {
    let results: chan Int32 = chan 1;
    routine {
        results <- 21 * 2;
    }
    inout::println("Answer: {<- results}");
}`,
    ],
    [
      'memory.px',
      `func process(): Void! {
    let p: &Int32 = alloc Int32[1];
    if p == 0 { return error 1; }
    defer free p;

    @p = 42;
}`,
    ],
  ];

  let visible = true;
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(demo);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const show = (text, typed) => {
    code.innerHTML = window.PaxsyHighlight.tokenize(text);
    if (!typed) return;
    // Wrap the newest character so that it drops into place.
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let last;
    while (walker.nextNode()) last = walker.currentNode;
    if (!last) return;
    const span = Object.assign(document.createElement('span'), { className: 'px-drop' });
    const char = last.splitText(last.length - 1);
    char.replaceWith(span);
    span.append(char);
  };

  (async () => {
    let index = 0;
    let length = 0;
    const type = async () => {
      const text = samples[index][1];
      while (length < text.length) {
        if (visible) show(text.slice(0, ++length), true);
        await wait(28);
      }
    };
    code.parentElement.style.minHeight = `${code.parentElement.offsetHeight}px`;
    code.textContent = '';
    await type();
    for (;;) {
      await wait(2600);
      while (length > 0) {
        if (visible) {
          const step = Math.min(length, 3);
          window.PaxsyFx.fall(code, length - step, length, code.parentElement);
          length -= step;
          show(samples[index][1].slice(0, length));
        }
        await wait(18);
      }
      index = (index + 1) % samples.length;
      const [file] = samples[index];
      name.textContent = file;
      await type();
    }
  })();
})();
