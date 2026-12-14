// In-page presentation layer for the recording: a visible cursor, click
// ripples, captions, smooth zoom, highlight rings and title cards. It is drawn
// by the browser itself, so text stays sharp at any zoom level.

function installOverlay() {
  if (window.__demo) return;
  const css = `
    #demo-layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
    #demo-cursor { position: fixed; left: 0; top: 0; width: 22px; height: 22px; margin: -2px 0 0 -2px; transition: transform 40ms linear; z-index: 2147483600; filter: drop-shadow(0 2px 4px rgba(0,0,0,.5)); }
    .demo-ripple { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2px solid #c9a7ff; animation: demo-ripple 600ms ease-out forwards; z-index: 2147483500; }
    @keyframes demo-ripple { to { transform: scale(4.2); opacity: 0; } }
    #demo-caption { position: fixed; left: 50%; bottom: 34px; transform: translate(-50%, 12px); max-width: 1060px; padding: 12px 22px; border-radius: 14px; background: rgba(8, 8, 14, .86); border: 1px solid rgba(255,255,255,.08); color: #f4f2ff; font-size: 23px; line-height: 1.35; font-weight: 500; text-align: center; letter-spacing: -.005em; opacity: 0; transition: opacity 220ms ease, transform 220ms ease; box-shadow: 0 10px 40px rgba(0,0,0,.45); }
    #demo-caption.on { opacity: 1; transform: translate(-50%, 0); }
    .demo-ring { position: fixed; border-radius: 14px; border: 2.5px solid #b78bff; box-shadow: 0 0 0 6px rgba(153, 69, 255, .18), 0 0 40px rgba(153, 69, 255, .35); opacity: 0; transition: opacity 300ms ease; z-index: 2147483100; }
    .demo-ring.on { opacity: 1; }
    #demo-card { position: fixed; inset: 0; display: grid; place-items: center; background: radial-gradient(1200px 600px at 50% 40%, #1d1236 0%, #0b0b10 60%); opacity: 0; transition: opacity 500ms ease; z-index: 2147483300; }
    #demo-card.on { opacity: 1; }
    #demo-card .inner { text-align: center; color: #f4f2ff; transform: translateY(10px); transition: transform 700ms cubic-bezier(.2,.8,.2,1); }
    #demo-card.on .inner { transform: none; }
    #demo-card .kicker { display: inline-block; padding: 6px 14px; border-radius: 999px; background: rgba(153,69,255,.16); color: #c9a7ff; font-size: 15px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
    #demo-card h1 { margin: 22px 0 12px; font-size: 76px; line-height: 1.02; letter-spacing: -.035em; font-weight: 750; background: linear-gradient(90deg, #ffffff 0%, #d9c4ff 55%, #14f195 100%); -webkit-background-clip: text; color: transparent; }
    #demo-card p { margin: 0 auto; max-width: 820px; font-size: 26px; line-height: 1.4; color: #b9b5cc; }
    #demo-card .meta { margin-top: 34px; display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; }
    #demo-card .meta span { padding: 10px 18px; border-radius: 12px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.08); color: #e9e6f5; font-size: 19px; font-weight: 500; }
    html.demo-zoomable #root { transition: transform 1100ms cubic-bezier(.65, 0, .35, 1); will-change: transform; }
    html.demo-hide-scrollbar { scrollbar-width: none; }
    html.demo-hide-scrollbar::-webkit-scrollbar { display: none; }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  const layer = document.createElement('div');
  layer.id = 'demo-layer';
  layer.innerHTML = `
    <svg id="demo-cursor" viewBox="0 0 24 24"><path d="M4 2.5 19.5 13l-7 1.3-3.6 6.7z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>
    <div id="demo-caption"></div>
    <div id="demo-card"><div class="inner"></div></div>`;

  const mount = () => {
    document.head.append(style);
    document.body.append(layer);
    document.documentElement.classList.add('demo-zoomable', 'demo-hide-scrollbar');
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });

  const $ = (id) => layer.querySelector(id);
  let timers = [];
  const rings = [];

  document.addEventListener('mousemove', (e) => {
    $('#demo-cursor').style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  }, true);
  document.addEventListener('mousedown', (e) => {
    const ripple = document.createElement('div');
    ripple.className = 'demo-ripple';
    ripple.style.left = `${e.clientX}px`;
    ripple.style.top = `${e.clientY}px`;
    layer.append(ripple);
    setTimeout(() => ripple.remove(), 700);
  }, true);

  const root = () => document.getElementById('root');

  window.__demo = {
    caption(text) {
      const el = $('#demo-caption');
      if (!text) return el.classList.remove('on');
      el.textContent = text;
      el.classList.add('on');
    },
    /** cues: [{start, end, text}] in seconds from now. */
    playCues(cues) {
      timers.forEach(clearTimeout);
      timers = [];
      for (const cue of cues) {
        timers.push(setTimeout(() => window.__demo.caption(cue.text), cue.start * 1000));
        timers.push(setTimeout(() => {
          if ($('#demo-caption').textContent === cue.text) window.__demo.caption('');
        }, cue.end * 1000 + 120));
      }
    },
    /** Zooms the app so the element's centre stays put and fills more of the frame. */
    zoom(selector, scale = 1.6) {
      const el = document.querySelector(selector);
      const target = root();
      if (!el || !target) return false;
      target.style.transform = 'none';
      const box = el.getBoundingClientRect();
      const rootBox = target.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      // Keep the element centred on screen after scaling.
      const w = window.innerWidth;
      const h = window.innerHeight;
      // Clamp so the zoomed page never pulls an empty edge into view.
      const tx = Math.min(0, Math.max(w - w * scale, w / 2 - cx * scale));
      const ty = Math.min(0, Math.max(h - h * scale, h / 2 - cy * scale));
      target.style.transformOrigin = `${-rootBox.left}px ${-rootBox.top}px`;
      target.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
      return true;
    },
    unzoom() {
      const target = root();
      if (target) target.style.transform = 'translate(0px, 0px) scale(1)';
    },
    ring(selector, pad = 8) {
      const el = document.querySelector(selector);
      if (!el) return false;
      const box = el.getBoundingClientRect();
      const ring = document.createElement('div');
      ring.className = 'demo-ring';
      Object.assign(ring.style, { left: `${box.left - pad}px`, top: `${box.top - pad}px`, width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px` });
      layer.append(ring);
      rings.push(ring);
      requestAnimationFrame(() => ring.classList.add('on'));
      return true;
    },
    clearRings() {
      while (rings.length) {
        const ring = rings.pop();
        ring.classList.remove('on');
        setTimeout(() => ring.remove(), 350);
      }
    },
    card({ kicker = '', title = '', text = '', meta = [] } = {}) {
      const card = $('#demo-card');
      const inner = card.querySelector('.inner');
      inner.innerHTML = '';
      const add = (tag, className, content) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        node.textContent = content;
        inner.append(node);
        return node;
      };
      if (kicker) add('span', 'kicker', kicker);
      add('h1', '', title);
      if (text) add('p', '', text);
      if (meta.length) {
        const row = document.createElement('div');
        row.className = 'meta';
        for (const item of meta) {
          const chip = document.createElement('span');
          chip.textContent = item;
          row.append(chip);
        }
        inner.append(row);
      }
      card.classList.add('on');
    },
    hideCard() {
      $('#demo-card').classList.remove('on');
    },
  };
}

export const overlayScript = `(${installOverlay.toString()})();`;
