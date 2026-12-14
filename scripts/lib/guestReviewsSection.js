'use strict';

function escapeHtml(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validateGuestReviewAggregate(aggregate) {
  const { rating, reviewCount } = aggregate ?? {};
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return null;
  if (!Number.isSafeInteger(reviewCount) || reviewCount <= 0) return null;
  return { rating, reviewCount };
}

function getPublicGuestReviewAggregate() {
  // GR-14: the current source cannot establish publication eligibility, canonical
  // identity, freshness or removal. Catalogue records never authorize display.
  return null;
}

function buildStarGlyphsFromRating(rating) {
  const rounded = Math.round(rating);
  return '★'.repeat(rounded) + '☆'.repeat(5 - rounded);
}

function buildGuestReviewsSectionHtml(entity, aggregate) {
  const validated = validateGuestReviewAggregate(aggregate);
  if (!validated) return '';

  const labelName = String(entity?.name || 'this page').trim();
  const { rating, reviewCount: count } = validated;
  const display = rating.toFixed(1);
  const stars = buildStarGlyphsFromRating(rating);
  const reviewLabel = count === 1 ? '1 guest review' : `${count} guest reviews`;
  return (
    `<section class="guest-reviews" id="guest-reviews" aria-labelledby="guest-reviews-heading">` +
    `<h2 id="guest-reviews-heading">Guest reviews</h2>` +
    `<p class="guest-reviews-summary">` +
    `<span class="guest-reviews-stars" role="img" aria-label="Average rating ${escapeHtml(display)} out of 5 from ${count} guest reviews on ${escapeHtml(labelName)}">${stars}</span>` +
    `<span class="guest-reviews-meta"><strong>${escapeHtml(display)}</strong> · ${escapeHtml(reviewLabel)}</span>` +
    `</p>` +
    `<p class="guest-reviews-note">Ratings from SeaDays app reviews.</p>` +
    `</section>`
  );
}

const GUEST_REVIEWS_SECTION_CSS = `
.guest-reviews { margin: 28px 0 32px; padding: 20px 22px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.04); }
.guest-reviews h2 { margin: 0 0 12px; font-size: 22px; }
.guest-reviews-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin: 0 0 8px; font-size: 17px; color: rgba(255,255,255,0.9); }
.guest-reviews-stars { color: #f5c518; letter-spacing: 0.06em; font-size: 18px; }
.guest-reviews-meta strong { font-weight: 800; color: #fff; }
.guest-reviews-note, .guest-reviews-empty, .guest-reviews-cta { margin: 0 0 10px; font-size: 16px; line-height: 1.65; color: rgba(255,255,255,0.82); }
.guest-reviews-download { color: var(--neon-red); font-weight: 700; text-decoration: none; }
.guest-reviews-download:hover { text-decoration: underline; }
@media (max-width: 720px) { .guest-reviews-summary { flex-direction: column; align-items: flex-start; } }
`;

module.exports = {
  buildGuestReviewsSectionHtml,
  buildStarGlyphsFromRating,
  getPublicGuestReviewAggregate,
  validateGuestReviewAggregate,
  GUEST_REVIEWS_SECTION_CSS,
};
