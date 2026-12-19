// Widget SDK. Include with <script src="/sdk.js"></script>, then use window.plane.
(() => {
  const id = new URLSearchParams(location.search).get('id') || 'preview';
  const wsq = (() => { const w = new URLSearchParams(location.search).get('ws'); return w ? '?ws=' + encodeURIComponent(w) : ''; })(); // the workspace this widget sits in
  const host = (msg) => parent !== window && parent.postMessage({ plane: true, ...msg }, '*');
  let timer, pending; const skinFns = [];
  // follow the app's light/dark skin (set from the URL first, then whenever the user switches)
  document.documentElement.dataset.skin = new URLSearchParams(location.search).get('skin') === 'midnight' ? 'midnight' : 'grok';
  addEventListener('message', (e) => { const m = e.data; if (e.source === parent && m && m.plane && m.cmd === 'skin') { document.documentElement.dataset.skin = m.skin === 'midnight' ? 'midnight' : 'grok'; skinFns.forEach((f) => { try { f(m.skin); } catch {} }); } });

  const plane = {
    id,
    /** Load this widget instance's saved data (or `fallback`). */
    async load(fallback = null) {
      try { const d = await (await fetch(`/api/store/${id}${wsq}`)).json(); return d ?? fallback; } catch { return fallback; }
    },
    /** Save JSON-serialisable data for this instance (debounced). */
    save(data) {
      pending = data; clearTimeout(timer);
      timer = setTimeout(() => fetch(`/api/store/${id}${wsq}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pending) }), 250);
    },
    /** Set the title shown in the widget's title bar. */
    setTitle: (title) => host({ cmd: 'title', title }),
    /** Ask the host to resize this widget (canvas units). */
    resize: (w, h) => host({ cmd: 'resize', w, h }),
    /** Put another widget on the canvas. */
    spawn: (type) => host({ cmd: 'spawn', type }),
    /** Open the Claude Code prompt with some text pre-filled. */
    askClaude: (prompt) => host({ cmd: 'ask', prompt }),
    /** List available widget types. */
    widgets: () => fetch('/api/widgets').then((r) => r.json()),
    /** Make the card follow your content's height as it changes (call once). Pass { min, max } to bound it. */
    autosize({ min = 80, max = 2000 } = {}) {
      let last = 0, raf = 0;
      const measure = () => { raf = 0; const b = document.body; if (!b) return; const kids = [...b.children].filter((e) => e.tagName !== 'SCRIPT');
        const bottom = kids.reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom + parseFloat(getComputedStyle(e).marginBottom || 0)), 0) + parseFloat(getComputedStyle(b).paddingBottom || 0);
        const h = Math.max(min, Math.min(max, Math.ceil(bottom + scrollY))); if (Math.abs(h - last) > 1) { last = h; host({ cmd: 'fit', h }); } };
      const ask = () => { if (!raf) raf = requestAnimationFrame(measure); };
      new ResizeObserver(ask).observe(document.documentElement); new MutationObserver(ask).observe(document.body, { childList: true, subtree: true, characterData: true }); ask();
    },
    /** The app's skin: "grok" (light) or "midnight" (dark). sdk.css follows it on its own. */
    get skin() { return document.documentElement.dataset.skin || 'grok'; },
    /** Run fn(skin) whenever the user switches between light and dark. */
    onSkin(fn) { skinFns.push(fn); },
  };
  window.plane = plane;
  addEventListener('beforeunload', () => { if (pending !== undefined) navigator.sendBeacon?.(`/api/store/${id}${wsq}`, new Blob([JSON.stringify(pending)], { type: 'application/json' })); });
})();
