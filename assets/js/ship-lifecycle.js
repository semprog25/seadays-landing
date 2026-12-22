// Count down to a published departure instant. Never infer that a ship has sailed.
(() => {
  const itinerary = document.querySelector('.voyage details');
  if (itinerary) {
    if (location.hash === '#itinerary') itinerary.open = true;
    document.querySelector('.contents a[href="#itinerary"]')?.addEventListener('click', () => {
      itinerary.open = true;
    });
  }
  const clock = document.querySelector('[data-ship-departure]');
  if (!clock) return;
  const target = Date.parse(clock.dataset.shipDeparture);
  if (!Number.isFinite(target)) return;
  function refresh() {
    const ms = target - Date.now();
    const minutes = Math.ceil(ms / 60000);
    const hours = Math.floor(minutes / 60);
    if (ms <= 0) {
      clock.textContent = 'Check sailing status';
      return;
    }
    clock.textContent = hours >= 24
      ? Math.floor(hours / 24) + 'd ' + hours % 24 + 'h to departure'
      : hours + 'h ' + minutes % 60 + 'm to departure';
    setTimeout(refresh, Math.min(ms, 60000));
  }
  refresh();
})();
