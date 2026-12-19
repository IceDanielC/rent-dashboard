export function loginPath(path: string) {
  return path === '/' ? '/login' : '/login?next=' + encodeURIComponent(path)
}

// Only allow known dashboard pages, even if someone edits the login URL.
export function dashboardPath(next: string | null) {
  if (!next || !/^\/(?:totalCommodity|merchant-total|revenue|watchlist)?(?:\?|#|$)/.test(next)) return '/'
  return next
}
