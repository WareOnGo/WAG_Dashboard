const KEY = 'qa_review_after_login';
const reviewId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rememberReviewLink(pathname, search) {
  if (pathname !== '/field-reviews') return;
  const id = new URLSearchParams(search).get('review');
  if (!reviewId.test(id || '')) return;
  try { sessionStorage.setItem(KEY, id); } catch { /* Sign-in still works without storage. */ }
}

export function takeReviewLink() {
  try {
    const id = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (reviewId.test(id || '')) return '/field-reviews?review=' + encodeURIComponent(id);
  } catch { /* Use the ordinary dashboard destination. */ }
  return '/dashboard';
}
