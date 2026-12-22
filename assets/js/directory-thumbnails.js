/* Fit only the directory previews. A modest zoom fills near-3:2 photos.
   Keep the whole subject on wide, tall and composition-protected images. */
(() => {
  const selector = 'img.directory-card-image, img.region-card-image, img.country-card-image';
  function fit(img) {
    if (!img.naturalWidth || !img.matches(selector)) return;
    const slot = img.parentElement;
    const ratio = img.naturalWidth / img.naturalHeight;
    const zoom = Math.max(ratio / 1.5, 1.5 / ratio);
    const protect = img.style.objectFit === 'contain' || img.classList.contains('directory-card-image--rendering');
    const fill = !protect && zoom <= 1.125;
    img.classList.toggle('thumbnail-fill', fill);
    if (!fill && zoom > 1.005) {
      // Reuse the loaded photo behind the spare space without another image element.
      slot.style.setProperty('--thumbnail-source', 'url(' + JSON.stringify(img.currentSrc || img.src) + ')');
      slot.classList.add('thumbnail-backdrop');
    } else {
      slot.classList.remove('thumbnail-backdrop');
      slot.style.removeProperty('--thumbnail-source');
    }
  }
  document.addEventListener('load', event => {
    if (event.target instanceof HTMLImageElement) fit(event.target);
  }, true);
  document.querySelectorAll(selector).forEach(fit);
})();
