// Picks the display-size version of a modeling photo. The table comes from the
// generated modeling-media-data.js; originals stay the download target.
(() => {
  /** Above this, extra device pixels cost bandwidth without a visible gain. */
  const MAX_PIXEL_RATIO = 2;
  /** Width to aim for when the box cannot be measured yet, such as a hidden panel. */
  const FALLBACK_WIDTH = 960;

  const table = window.rohinModelingMediaData || {};

  /** @returns {{width: number, height: number, variants: {width: number, url: string}[]} | null} */
  const lookup = (source) => {
    const row = table[source];
    if (!row) return null;
    const [width, height, variants] = row;
    return { width, height, variants: variants.map(([w, url]) => ({ width: w, url })) };
  };

  const preview = (entry) => entry.variants[0];

  const smallestAtLeast = (entry, target) =>
    entry.variants.find((variant) => variant.width >= target) || entry.variants.at(-1);

  /**
   * The smallest version at least as wide as the photo will be drawn in a
   * `object-fit: contain` box of this CSS size, at up to two device pixels.
   */
  const choose = (entry, boxWidth, boxHeight, pixelRatio = 1) => {
    if (!(boxWidth > 0) || !(boxHeight > 0)) return smallestAtLeast(entry, FALLBACK_WIDTH);
    const drawn = Math.min(boxWidth, (boxHeight * entry.width) / entry.height, entry.width);
    const ratio = Math.min(Math.max(pixelRatio || 1, 1), MAX_PIXEL_RATIO);
    return smallestAtLeast(entry, Math.ceil(drawn * ratio));
  };

  /** Content-box size of an element, excluding its padding. */
  const contentBox = (element) => {
    if (!element) return { width: 0, height: 0 };
    const style = getComputedStyle(element);
    return {
      width: element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      height: element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
    };
  };

  /** The version for an element's box on this screen. */
  const chooseFor = (entry, element) => {
    const { width, height } = contentBox(element);
    return choose(entry, width, height, window.devicePixelRatio);
  };

  /**
   * Loads and decodes a URL off-screen. Resolves when it can be shown without
   * waiting; rejects when it cannot be loaded or decoded. Without `decode()`,
   * a loaded image counts as ready.
   */
  const fetchDecoded = (url) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        if (typeof image.decode !== "function") {
          resolve();
          return;
        }
        image.decode().then(resolve, () => reject(new Error(`Could not decode ${url}`)));
      };
      image.onerror = () => reject(new Error(`Could not load ${url}`));
      image.src = url;
    });

  window.rohinModelingMedia = Object.freeze({
    MAX_PIXEL_RATIO,
    lookup,
    preview,
    choose,
    chooseFor,
    contentBox,
    fetchDecoded,
  });
})();
