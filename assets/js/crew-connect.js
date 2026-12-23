// Both static variants work as poster-first sections without JavaScript.
(() => {
  'use strict';
  const section = document.getElementById('crew-connect');
  if (!section) return;
  const page = section.dataset.ccPage;

  function record(event, action) {
    const detail = { event, page_source: page, action };
    // Meet Saili is first-party only. No email, URL or form values enter events.
    section.dispatchEvent(new CustomEvent('seadays:crew-connect', { bubbles: true, detail }));
    try {
      if (page === 'homepage' && window.seadaysGetConsentPrefs?.().analytics === 'granted') {
        window.gtag?.('event', event, { page_source: page, action });
      }
    } catch {
      // Analytics failures must not change the result of a user action.
    }
  }

  if ('IntersectionObserver' in window) {
    const views = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.05) return;
      views.disconnect();
      record('crew_connect_view', 'view');
    }, { threshold: 0.05 });
    views.observe(section);
  }
  section.addEventListener('click', event => {
    const link = event.target.closest('[data-cc-action]');
    if (link) record('crew_connect_cta', link.dataset.ccAction);
  });

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  for (const video of section.querySelectorAll('video')) {
    if (!('IntersectionObserver' in window)) continue;
    const toggle = video.nextElementSibling;
    const sources = video.querySelectorAll('source');
    let failed = false;
    let visible = false;
    let pausedByUser = false;

    function updateControl() {
      toggle.classList.toggle('is-playing', !video.paused);
      toggle.setAttribute('aria-label', (video.paused ? 'Play' : 'Pause') + ' Saili animation');
    }

    function sync() {
      if (failed) return;
      const play = visible && !document.hidden && !pausedByUser && !reduced.matches;
      // Never let autoplay override a pause or fetch media before intersection.
      video.autoplay = play;
      if (!play) {
        video.pause();
        if (reduced.matches) {
          toggle.hidden = true;
          if (sources[0].hasAttribute('src')) {
            sources.forEach(source => source.removeAttribute('src'));
            video.load();
          }
        }
        return;
      }
      if (!sources[0].hasAttribute('src')) {
        sources.forEach(source => source.setAttribute('src', source.dataset.src));
        video.muted = true;
        video.load();
      }
      toggle.hidden = false;
      video.play().catch(updateControl);
    }

    video.addEventListener('play', updateControl);
    video.addEventListener('pause', updateControl);
    toggle.addEventListener('click', () => {
      pausedByUser = !video.paused;
      sync();
    });
    sources[sources.length - 1].addEventListener('error', () => {
      if (!sources[0].hasAttribute('src')) return;
      failed = true;
      video.autoplay = false;
      video.pause();
      toggle.hidden = true;
      sources.forEach(source => source.removeAttribute('src'));
      video.load();
    });
    if (reduced.addEventListener) reduced.addEventListener('change', sync);
    else reduced.addListener(sync);
    document.addEventListener('visibilitychange', sync);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.1;
      sync();
    }, { threshold: [0, 0.1] }).observe(video);
  }
})();
