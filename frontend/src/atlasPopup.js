// C005 / D11 · portals share the same viewport margin, collision rules and lifetime.
export function popupBounds(anchor, viewport, width, height, alignEnd = false) {
  const left = viewport.x + 8, top = viewport.y + 8;
  const right = viewport.x + viewport.width - 8, bottom = viewport.y + viewport.height - 8;
  const below = bottom - anchor.bottom - 6, above = anchor.top - top - 6;
  const flip = below < height && above > below;
  const fit = Math.max(0, Math.min(height, flip ? above : below));
  const x = alignEnd ? anchor.right - width : anchor.left;
  return {
    side: flip ? 'above' : 'below', height: fit,
    left: Math.max(left, Math.min(x, right - width)),
    top: Math.max(top, flip ? anchor.top - 6 - fit : anchor.bottom + 6),
  };
}

// Preserve modal containment for focus traps. The popover top layer escapes
// transformed and clipped drawers. Older engines still need a native dialog host.
export function popupTarget(anchor, last) {
  const dialog = anchor.closest('dialog, [role="dialog"]');
  const host = anchor.showPopover ? dialog : anchor.closest('dialog');
  return {anchor, dialog, last, host: host ?? document.body};
}

export function watchPopup({anchor, dialog}, panel, dismiss, {maxHeight = Infinity, maxWidth = Infinity} = {}) {
  const controller = new window.AbortController();
  const {signal} = controller;
  const outside = event => {
    if (!anchor.contains(event.target) && !panel.contains(event.target)) {
      dismiss(panel.contains(document.activeElement));
    }
  };
  const place = event => {
    // Scrolling inside a long list never changes the anchor coordinates.
    if (event?.target === panel) return;
    const rect = anchor.getBoundingClientRect();
    const vv = window.visualViewport;
    const x = vv?.offsetLeft ?? 0, y = vv?.offsetTop ?? 0;
    const width = vv?.width ?? document.documentElement.clientWidth;
    const height = vv?.height ?? window.innerHeight;
    if (!rect.width || rect.bottom <= y || rect.top >= y + height || rect.right <= x || rect.left >= x + width) {
      dismiss(false);
      return;
    }
    const available = Math.max(0, width - 16);
    panel.style.minWidth = `${Math.min(Math.max(167, rect.width), available)}px`;
    panel.style.maxWidth = `${Math.min(available, Math.max(rect.width, maxWidth))}px`;
    const box = popupBounds(rect, {x, y, width, height}, panel.offsetWidth,
      Math.min(panel.scrollHeight + 2, maxHeight), anchor.matches('[data-icon-only], [data-compact]'));
    panel.style.left = `${box.left}px`;
    panel.style.top = `${box.top}px`;
    panel.style.maxHeight = `${box.height}px`;
    panel.dataset.side = box.side;
  };
  panel.showPopover?.();
  place();

  document.addEventListener('pointerdown', outside, {capture: true, signal});
  document.addEventListener('click', outside, {capture: true, signal});
  document.addEventListener('focusin', outside, {capture: true, signal});
  window.addEventListener('scroll', place, {capture: true, signal});
  window.addEventListener('resize', place, {signal});
  window.visualViewport?.addEventListener('scroll', place, {signal});
  window.visualViewport?.addEventListener('resize', place, {signal});
  const resize = window.ResizeObserver && new window.ResizeObserver(place);
  resize?.observe(anchor);
  resize?.observe(panel);

  // Some drawers remain mounted and become inert instead of unmounting.
  const visibility = dialog && new MutationObserver(() => {
    if (dialog.matches('[inert], [hidden], [aria-hidden="true"], dialog:not([open])')) dismiss(false);
  });
  visibility?.observe(dialog, {attributeFilter: ['inert', 'hidden', 'aria-hidden', 'open']});
  return () => {
    controller.abort();
    resize?.disconnect();
    visibility?.disconnect();
    if (panel.isConnected) panel.hidePopover?.();
  };
}
