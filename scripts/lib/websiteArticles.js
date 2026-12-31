'use strict';

// Portside caps public pages at 100, even when a larger limit is requested.
// Count raw rows, not distinct slugs. Separate records can share a canonical.
async function fetchWebsiteArticles(getPage) {
  const articles = [];
  const ids = new Set();
  let total;
  do {
    const page = await getPage('?limit=100&offset=' + articles.length + '&forWebsite=1');
    if (page?.success !== true || !Array.isArray(page.articles) ||
        !Number.isSafeInteger(page.total) || page.total < 0 ||
        (total !== undefined && total !== page.total)) {
      throw new Error('Invalid or changing Portside website feed');
    }
    total = page.total;
    const end = articles.length + page.articles.length;
    if (end > total || page.hasMore !== (end < total) || (page.hasMore && !page.articles.length)) {
      throw new Error('Incomplete Portside website feed');
    }
    for (const article of page.articles) {
      if (!article?.id || ids.has(article.id)) throw new Error('Invalid or repeated Portside article ID');
      if (!isWebsiteArticle(article)) throw new Error('Non-public article in Portside website feed');
      ids.add(article.id);
      articles.push(article);
    }
  } while (articles.length < total);
  return articles;
}

function isWebsiteArticle(article) {
  return article?.isDraft === false && article.showOnWebsite === true;
}

module.exports = { fetchWebsiteArticles, isWebsiteArticle };
