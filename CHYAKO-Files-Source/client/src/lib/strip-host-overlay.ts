/**
 * Removes host-injected preview overlays (the "Made with Manus" badge and the
 * preview/element-editor chrome) from the page.
 *
 * Why this exists
 * ---------------
 * The badge is NOT part of this project's source. It was injected in two ways:
 *
 *   1. Build time — `vite-plugin-manus-runtime` added an inline
 *      `<script id="manus-runtime">` to index.html. That plugin has been removed
 *      from vite.config.ts and package.json, so this no longer happens.
 *
 *   2. Serve time — the hosting platform (e.g. *.manus.space) can append the same
 *      overlay to the HTML response, after the build. Removing the plugin cannot
 *      prevent that, because it happens outside this codebase.
 *
 * This module is the safety net for case 2. It only touches elements that the
 * overlay owns (known overlay ids, plus a fixed/sticky element whose entire text
 * is a "made with ..." credit). Application markup is never inspected or removed.
 */

/** Overlay container ids used by the injected runtime. */
const OVERLAY_IDS = [
  "manus-runtime",
  "manus-previewer-root",
  "manus-previewer-content-root",
  "manus-selector-canvas",
  "manus-selector-input",
];

/** Matches "Made with Manus", "Built with ...", "Powered by ..." credit badges. */
const CREDIT_TEXT = /^\s*(made|built|created)\s+with\s+\S+|^\s*powered\s+by\s+\S+/i;

/** Remove a node without throwing if it is already detached. */
function drop(node: Element | null | undefined): void {
  try {
    node?.remove();
  } catch {
    /* already detached */
  }
}

/** Remove overlay containers matched by their known ids. */
function removeById(): void {
  for (const id of OVERLAY_IDS) {
    drop(document.getElementById(id));
  }
}

/**
 * Remove floating credit badges.
 *
 * Deliberately narrow: an element is only removed when it is positioned
 * fixed/sticky, sits directly under <body>, is not the React app root, and its
 * whole text content is a credit string. That combination is unique to the
 * injected badge, so real UI (headers, toasts, dialogs) is left untouched.
 */
function removeCreditBadges(): void {
  const root = document.getElementById("root");

  for (const el of Array.from(document.body.children)) {
    if (el === root) continue;
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;

    const text = (el.textContent ?? "").trim();
    if (!text || text.length > 40 || !CREDIT_TEXT.test(text)) continue;

    const position = window.getComputedStyle(el).position;
    if (position !== "fixed" && position !== "sticky") continue;

    drop(el);
  }
}

function sweep(): void {
  removeById();
  removeCreditBadges();
}

/**
 * Start removing host overlays, and keep watching so a late or re-added overlay
 * is taken out too. Safe to call more than once.
 */
export function stripHostOverlay(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const start = () => {
    sweep();

    // The overlay is injected asynchronously and can re-mount itself, so observe
    // <body> for added nodes rather than sweeping only once at startup.
    const observer = new MutationObserver(mutations => {
      const added = mutations.some(m => m.addedNodes.length > 0);
      if (added) sweep();
    });

    observer.observe(document.body, { childList: true, subtree: false });
  };

  if (document.body) {
    start();
  } else {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  }
}
