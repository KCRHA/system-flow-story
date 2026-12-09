// When the dashboard is embedded in an iframe, report its content height to
// the host page so the host can size the iframe to fit. That removes the
// iframe's own scroll area, so the dashboard and host page scroll as one page
// (nested scrolling is awkward on phones, where the stacked layout is much
// taller than any fixed iframe height). The host-side listener is in README's
// "Embedding on the KCRHA website" section. Harmless when the host ignores it.
//
// Measures <html>, which has no height set anywhere, so its height is the
// content height and doesn't grow to fill a taller iframe. That lets the
// iframe shrink as well as grow when filters change the page length.

export const HEIGHT_MESSAGE_TYPE = "kcrha-system-flow:height";

export function reportHeightToParent() {
  if (window.parent === window) return; // not embedded

  let last = 0;
  const send = () => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height === last) return;
    last = height;
    // "*" is safe: the message only carries a page height, nothing private.
    window.parent.postMessage({ type: HEIGHT_MESSAGE_TYPE, height }, "*");
  };

  new ResizeObserver(send).observe(document.documentElement);
  // Webfonts can change text height after first layout without resizing
  // anything ResizeObserver catches until reflow; send once more when loaded.
  document.fonts?.ready.then(send);
  send();
}
