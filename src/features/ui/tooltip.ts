/**
 * App-wide custom tooltips.
 *
 * Any element with a `title` attribute gets a drift-styled tooltip instead of
 * the WebView's native one. On first hover the title is moved to `data-tip`
 * (so the native tooltip never appears) and our own bubble is shown after a
 * short delay. Moving between controls while a tooltip is up switches it
 * instantly, like native menus do.
 */

const SHOW_DELAY = 450;
const WARM_WINDOW = 300;
const GAP = 8;
const EDGE = 6;

let installed = false;

export function installTooltips() {
  if (installed) return;
  installed = true;

  const tip = document.createElement("div");
  tip.className = "ui-tooltip";
  tip.setAttribute("role", "tooltip");
  document.body.appendChild(tip);

  let target: HTMLElement | null = null;
  let timer: number | null = null;
  let visible = false;
  let hiddenAt = 0;
  // Titles we removed ourselves, so the observer below can tell them apart
  // from React dropping a title prop.
  const selfRemoved = new WeakSet<Element>();

  function textOf(el: HTMLElement): string {
    const title = el.getAttribute("title");
    if (title != null) {
      // React only rewrites title when the prop changes, so this sticks; if it
      // does change we pick the new value up on the next hover.
      el.setAttribute("data-tip", title);
      selfRemoved.add(el);
      el.removeAttribute("title");
    }
    return el.getAttribute("data-tip") ?? "";
  }

  function place(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let top = r.bottom + GAP;
    let below = true;
    if (top + t.height > window.innerHeight - EDGE) {
      top = r.top - GAP - t.height;
      below = false;
    }
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(EDGE, Math.min(left, window.innerWidth - t.width - EDGE));
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    tip.dataset.side = below ? "below" : "above";
  }

  function show(el: HTMLElement) {
    const text = textOf(el);
    if (!text || !el.isConnected) return;
    tip.textContent = text;
    tip.classList.remove("show");
    // Measure at the final size before revealing.
    tip.style.visibility = "hidden";
    tip.style.display = "block";
    place(el);
    tip.style.visibility = "";
    // Next frame so the fade-in runs.
    requestAnimationFrame(() => tip.classList.add("show"));
    visible = true;
  }

  function hide() {
    if (timer != null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (visible) hiddenAt = Date.now();
    visible = false;
    tip.classList.remove("show");
    tip.style.display = "none";
    target = null;
  }

  function findTarget(node: EventTarget | null): HTMLElement | null {
    if (!(node instanceof Element)) return null;
    const el = node.closest<HTMLElement>("[title], [data-tip]");
    if (!el) return null;
    // Leave the window's own chrome and disabled-looking empties alone.
    const text = el.getAttribute("title") ?? el.getAttribute("data-tip");
    return text ? el : null;
  }

  document.addEventListener(
    "pointerover",
    (e) => {
      const el = findTarget(e.target);
      if (el === target) return;
      const wasWarm = visible || Date.now() - hiddenAt < WARM_WINDOW;
      hide();
      if (!el) return;
      target = el;
      // Strip the native title right away so the browser never shows it.
      textOf(el);
      if (wasWarm) {
        show(el);
      } else {
        timer = window.setTimeout(() => {
          timer = null;
          if (target === el) show(el);
        }, SHOW_DELAY);
      }
    },
    true,
  );

  document.addEventListener(
    "pointerout",
    (e) => {
      if (!target) return;
      const to = (e as PointerEvent).relatedTarget;
      if (to instanceof Node && target.contains(to)) return;
      hide();
    },
    true,
  );

  // Anything that moves or changes the page hides it.
  for (const type of ["pointerdown", "wheel", "keydown", "blur"] as const) {
    window.addEventListener(type, () => hide(), true);
  }
  document.addEventListener("scroll", () => hide(), true);

  // Keep data-tip in step when React changes or drops a title, e.g. Play/Pause.
  new MutationObserver((records) => {
    for (const rec of records) {
      const el = rec.target as HTMLElement;
      if (el.hasAttribute("title")) {
        textOf(el);
        if (el === target && visible) {
          tip.textContent = el.getAttribute("data-tip") ?? "";
          place(el);
        }
      } else if (selfRemoved.has(el)) {
        selfRemoved.delete(el);
      } else {
        el.removeAttribute("data-tip");
        if (el === target) hide();
      }
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["title"] });
}
