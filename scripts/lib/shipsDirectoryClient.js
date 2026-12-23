'use strict';

const { buildHorizontalScrollWheelHelperSource } = require('./horizontalScrollWheel');
const normalizeDirectorySearch = require('./directorySearch');
const { SEADAYS_NO_PHOTO_WEBP_PATH } = require('./seadaysNoPhotoAsset');

const profiles = require('./shipProfiles');
const { directoryStates } = require('./shipLifecycle');

module.exports = function buildShipsDirectoryClientScriptSource() {
  const states = JSON.stringify(directoryStates()).replaceAll('<', '\\u003c');
  return `(function(){
    ${buildHorizontalScrollWheelHelperSource().trim()}
    ${normalizeDirectorySearch.toString()}
    var states = ${states};
    var profiles = ${JSON.stringify(profiles).replaceAll('<', '\\u003c')};
    var newShips = document.getElementById('shipsNew');
    var SHIP_PAGE_SIZE = 6;
    var grid = document.getElementById('directoryGrid');
    var shipSearch = document.getElementById('shipSearch');
    var filterLine = document.getElementById('filterLine');
    var shipsReset = document.getElementById('shipsReset');
    var popularLinePills = document.getElementById('popularLinePills');
    var shipsResultsMeta = document.getElementById('shipsResultsMeta');
    var loadMoreWrap = document.getElementById('shipsLoadMoreWrap');
    var loadMoreBtn = document.getElementById('shipsLoadMore');
    var catalogEl = document.getElementById('shipsDirectoryCatalog');
    var emptyEl = document.getElementById('shipsDirectoryEmpty');
    if(!grid || !catalogEl) return;

    var view = document.createElement('button');
    view.type = 'button';
    view.className = 'pill ship-media-toggle';
    view.setAttribute('aria-controls', grid.id);
    view.textContent = 'Show port & archive photos';
    view.hidden = true;
    view.addEventListener('click', function(){
      var photos = grid.classList.toggle('show-context-photos');
      view.textContent = photos ? 'Show ship illustrations' : 'Show port & archive photos';
    });
    shipsResultsMeta.after(view);
    var catalog = [];
    try { catalog = JSON.parse(catalogEl.textContent || '[]'); } catch(e) { catalog = []; }
    var totalShips = catalog.length;
    var state = { newOnly: false, line: '__all__', query: '', visibleCount: SHIP_PAGE_SIZE, syncingHistory: false };

    function escAttr(s){
      return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }
    function matchedCatalog(){
      var q = normalizeDirectorySearch(state.query);
      return catalog.filter(function(ship){
        var line = ship.line || '';
        var slug = ship.slug || '';
        if(state.newOnly && !states[slug]?.upcoming) return false;
        var name = normalizeDirectorySearch(ship.name);
        if(state.line && state.line !== '__all__' && line !== state.line) return false;
        if(!q) return true;
        return name.indexOf(q) >= 0 || normalizeDirectorySearch(line).indexOf(q) >= 0 || normalizeDirectorySearch(slug).indexOf(q) >= 0;
      });
    }
    function stateBadge(label){
      var full = escAttr(label);
      var compact = full.replace(/( · )(First sailing(?: as Beachcomber)? |Maiden voyage )([0-9]+ [A-Za-z]+ [0-9]{4})$/, '$1<span class="sr-only">$2</span><span class="ship-date">$3</span>');
      return '<span class="ship-state" title="' + full + '">' + compact + '</span>';
    }
    function buildCardElement(ship, index){
      var hasImage = !!(ship.imgUrl && String(ship.imgUrl).trim());
      var isPlaceholder = ship.imgUrl === '${SEADAYS_NO_PHOTO_WEBP_PATH}';
      var credit = ship.renderingCredit || (ship.photoCredit ? 'Photo by ' + ship.photoCredit : '');
      var a = document.createElement('a');
      a.href = '/ships/' + encodeURIComponent(ship.slug) + '/';
      a.className = hasImage
        ? 'seo-grid-card directory-card directory-card--with-photo'
        : 'seo-grid-card directory-card';
      a.setAttribute('data-group', ship.line || '');
      a.setAttribute('data-item', ship.slug || '');
      if(hasImage && !isPlaceholder && !ship.renderingCredit) a.setAttribute('data-verified-photo', '1');
      // A replacement ship photo must automatically take precedence over a diagram.
      if(hasImage && ship.photoCredit && Object.prototype.hasOwnProperty.call(profiles, ship.slug) &&
          (ship.imgUrl.startsWith('/assets/img/ports-directory/ports/') ||
           ship.imgUrl.endsWith('/costa-fortuna-2023-960.jpg'))){
        a.classList.add('has-ship-profile');
        a.innerHTML = profiles[ship.slug];
      }
      if(hasImage){
        var img = document.createElement('img');
        img.className = 'directory-card-image img-loading';
        img.alt = isPlaceholder ? '' : ship.imgAlt || ship.name || ship.slug || 'Cruise ship';
        img.width = 400;
        img.height = 225;
        if(credit){
          img.classList.add(ship.renderingCredit ? 'directory-card-image--rendering' : 'directory-card-image--owner-reviewed');
          img.width = ship.renderingCredit ? 800 : 450;
          img.height = ship.renderingCredit ? 600 : 300;
          img.onerror = function(){
            img.onerror = null;
            img.alt = '';
            img.src = '${SEADAYS_NO_PHOTO_WEBP_PATH}';
            a.removeAttribute('data-verified-photo');
            a.querySelector('.directory-photo-credit').remove();
          };
        }
        img.decoding = 'async';
        img.loading = index < SHIP_PAGE_SIZE ? 'eager' : 'lazy';
        img.setAttribute('data-img-source', 'directory');
        img.onload = function(){ img.classList.remove('img-loading'); };
        img.src = ship.imgUrl;
        a.appendChild(img);
      }
      var body = document.createElement('span');
      body.className = 'directory-card-body';
      body.innerHTML =
        '<span class="seo-grid-card-title">' + escAttr(ship.name) + '</span>' +
        '<span class="seo-grid-card-meta">' + escAttr(ship.line || 'Cruise line') + '</span>' +
        (states[ship.slug] ? stateBadge(states[ship.slug].label) : '') +
        (credit ? '<span class="seo-grid-card-meta directory-photo-credit">' + escAttr(credit) + '</span>' : '') +
        '<span class="seo-grid-card-bottom">' +
        (ship.ratingHtml || '') +
        '<span class="seo-grid-card-hint">View ship guide →</span></span>';
      a.appendChild(body);
      return a;
    }
    function updateMeta(matchedLen, shownLen){
      if(!shipsResultsMeta) return;
      var label = 'Showing <strong>' + shownLen + '</strong> of <strong>' + matchedLen + '</strong> ships';
      if(matchedLen !== totalShips){
        label = 'Showing <strong>' + shownLen + '</strong> of <strong>' + matchedLen + '</strong> matching ships (' + totalShips + ' total)';
      }
      if(matchedLen === 1) label = '<strong>1</strong> matching ship (' + totalShips + ' total)';
      if(state.newOnly) label += ' · New &amp; coming soon';
      if(state.line && state.line !== '__all__') label += ' · ' + escAttr(state.line);
      if(state.query) label += ' matching “' + escAttr(state.query) + '”';
      shipsResultsMeta.innerHTML = label;
    }
    function updateLoadMore(matchedLen, shownLen){
      if(!loadMoreWrap || !loadMoreBtn) return;
      var hasMore = shownLen < matchedLen;
      loadMoreWrap.hidden = !hasMore;
      loadMoreBtn.disabled = !hasMore;
      if(hasMore){
        var next = Math.min(shownLen + SHIP_PAGE_SIZE, matchedLen);
        loadMoreBtn.textContent = 'Load more ships (' + next + ' of ' + matchedLen + ')';
      }
    }
    function renderShips(opts){
      opts = opts || {};
      var matched = matchedCatalog();
      var shownLen = Math.min(state.visibleCount, matched.length);
      var focusSlug = opts.preserveFocusSlug || '';
      var prevScroll = window.scrollY;
      grid.replaceChildren();
      matched.slice(0, shownLen).forEach(function(ship, idx){
        grid.appendChild(buildCardElement(ship, idx));
      });
      grid.classList.toggle('four-new-ships', state.newOnly && shownLen === 4);
      view.hidden = !grid.querySelector('.has-ship-profile');
      updateMeta(matched.length, shownLen);
      updateLoadMore(matched.length, shownLen);
      if(emptyEl) emptyEl.hidden = matched.length > 0;
      if(focusSlug){
        var focusEl = grid.querySelector('[data-item="' + focusSlug.replace(/"/g, '') + '"]');
        if(focusEl && typeof focusEl.focus === 'function') focusEl.focus({ preventScroll: true });
      }
      if(opts.restoreScroll) window.scrollTo(0, prevScroll);
      if(!opts.skipHistory) syncHistory();
    }
    function setLinePressed(activeLine){
      if(newShips) newShips.setAttribute('aria-pressed', String(state.newOnly));
      if(shipsReset) shipsReset.setAttribute('aria-pressed', String(!state.newOnly && !state.query && activeLine === '__all__'));
      if(popularLinePills){
        Array.prototype.slice.call(popularLinePills.querySelectorAll('[data-line]')).forEach(function(btn){
          btn.setAttribute('aria-pressed', String(btn.getAttribute('data-line') === activeLine));
        });
      }
      if(filterLine) filterLine.value = activeLine === '__all__' ? '__all__' : activeLine;
    }
    function syncHistory(){
      if(state.syncingHistory) return;
      var params = new URLSearchParams();
      if(state.newOnly) params.set('status', 'new');
      if(state.query) params.set('q', state.query);
      if(state.line && state.line !== '__all__') params.set('line', state.line);
      var qs = params.toString();
      var next = qs ? (window.location.pathname + '?' + qs) : window.location.pathname;
      if(next !== window.location.pathname + window.location.search){
        history.pushState({ shipsDirV2: true }, '', next);
      }
    }
    function selectLine(line){
      state.line = line || '__all__';
      state.visibleCount = SHIP_PAGE_SIZE;
      setLinePressed(state.line);
      renderShips();
    }
    function resetAll(){
      state.newOnly = false;
      state.line = '__all__';
      state.query = '';
      state.visibleCount = SHIP_PAGE_SIZE;
      if(shipSearch) shipSearch.value = '';
      setLinePressed('__all__');
      renderShips();
    }
    function readStateFromUrl(){
      state.syncingHistory = true;
      var params = new URLSearchParams(window.location.search);
      state.line = '__all__';
      state.query = '';
      state.visibleCount = SHIP_PAGE_SIZE;
      if(shipSearch) shipSearch.value = '';
      state.newOnly = params.get('status') === 'new';
      var q = params.get('q');
      if(q){
        state.query = q;
        if(shipSearch) shipSearch.value = q;
      }
      var line = params.get('line');
      if(line) state.line = line;
      setLinePressed(state.line);
      state.syncingHistory = false;
      renderShips({ skipHistory: true });
    }

    if(newShips) newShips.addEventListener('click', function(){
      state.newOnly = !state.newOnly;
      selectLine(state.line);
    });
    if(shipsReset) shipsReset.addEventListener('click', resetAll);
    if(popularLinePills){
      popularLinePills.addEventListener('click', function(e){
        var btn = e.target && e.target.closest && e.target.closest('[data-line]');
        if(!btn) return;
        selectLine(btn.getAttribute('data-line') || '__all__');
      });
      bindHorizontalWheelScroll(popularLinePills);
    }
    if(filterLine){
      filterLine.addEventListener('change', function(){
        selectLine(filterLine.value || '__all__');
      });
    }
    if(shipSearch){
      shipSearch.addEventListener('input', function(){
        state.query = shipSearch.value || '';
        setLinePressed(state.line);
        state.visibleCount = SHIP_PAGE_SIZE;
        renderShips();
      });
    }
    if(loadMoreBtn){
      loadMoreBtn.addEventListener('click', function(){
        var matched = matchedCatalog();
        var before = Math.min(state.visibleCount, matched.length);
        state.visibleCount = Math.min(state.visibleCount + SHIP_PAGE_SIZE, matched.length);
        var firstNew = matched[before];
        renderShips({
          preserveFocusSlug: firstNew ? firstNew.slug : '',
          restoreScroll: true,
        });
      });
    }
    window.addEventListener('popstate', readStateFromUrl);

    if(window.location.search) readStateFromUrl();
    else {
      setLinePressed('__all__');
      renderShips({ skipHistory: true });
    }
  })();`;
};
