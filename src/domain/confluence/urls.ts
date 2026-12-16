/** Resolve Confluence links that omit the product's installation path. */
export function resolveConfluenceUrl(
  reference: string,
  site: URL,
  documentUrl?: URL,
): URL {
  const context = site.pathname.replace(/\/$/u, "");
  const isContextRelative = /^\/(?:spaces|display|pages|download)\//u.test(
    reference,
  );
  const url = new URL(
    reference,
    documentUrl ?? new URL(site.origin + context + "/"),
  );
  // Older bookmarks may already have the right origin but a missing context.
  if (
    context &&
    url.origin === site.origin &&
    (isContextRelative || !documentUrl) &&
    !url.pathname.startsWith(context + "/") &&
    /^\/(?:spaces|display|pages|download)\//u.test(url.pathname)
  )
    url.pathname = context + url.pathname;
  return url;
}
