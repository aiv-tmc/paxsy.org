// The document is rendered on the server; the browser only highlights code and jumps to a heading.
(() => {
  const doc = document.getElementById('doc');
  if (!doc) return;
  const blocks = [...doc.querySelectorAll('pre code')];
  let i = 0;
  const step = () => {
    for (let n = 0; n < 15 && i < blocks.length; n++, i++)
      window.PaxsyHighlight?.apply(blocks[i].parentElement);
    if (i < blocks.length) (window.requestIdleCallback || setTimeout)(step);
    else window.wrapCodeBlocks?.();
  };
  step();
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
})();
