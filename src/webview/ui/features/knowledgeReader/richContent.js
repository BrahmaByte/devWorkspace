const safeReaderTags = new Set([
  "DIV",
  "SPAN",
  "DETAILS",
  "SUMMARY",
  "DL",
  "DT",
  "DD",
  "FIGURE",
  "FIGCAPTION",
  "CAPTION",
  "TFOOT",
  "SUB",
  "SUP",
  "A",
  "B",
  "BLOCKQUOTE",
  "BR",
  "CODE",
  "DEL",
  "EM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HR",
  "I",
  "IMG",
  "LI",
  "OL",
  "P",
  "PRE",
  "S",
  "STRONG",
  "TABLE",
  "TBODY",
  "TD",
  "TH",
  "THEAD",
  "TR",
  "U",
  "UL",
]);
function cloneReaderNode(node, media, prefix, loading = false) {
  if (node.nodeType === Node.TEXT_NODE)
    return document.createTextNode(node.textContent || "");
  if (node.nodeType !== Node.ELEMENT_NODE || !safeReaderTags.has(node.tagName))
    return document.createDocumentFragment();
  if (node.tagName === "IMG") {
    const image = media.get(node.getAttribute("data-reader-media"));
    if (
      !image ||
      !/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/u.test(
        image.dataUrl || "",
      )
    ) {
      const missing = document.createElement("p");
      missing.className = "media-warning";
      missing.textContent = loading
        ? "Loading image or diagram…"
        : "Image unavailable. Open the original page to view it.";
      return missing;
    }
    const img = document.createElement("img");
    img.src = image.dataUrl;
    img.alt = image.alt || "Embedded image or diagram";
    img.loading = "lazy";
    img.decoding = "async";
    return img;
  }
  const clone = document.createElement(node.tagName.toLowerCase());
  const anchor = node.getAttribute("data-reader-anchor");
  if (anchor && prefix) clone.dataset.readerAnchor = anchor;
  const linkId = node.tagName === "A" && node.getAttribute("data-reader-link");
  if (
    prefix &&
    linkId &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(linkId)
  ) {
    const fragment = node.getAttribute("data-reader-fragment");
    clone.href = "#";
    clone.addEventListener("click", (event) => {
      event.preventDefault();
      const target =
        fragment &&
        [
          ...(clone
            .closest("article")
            ?.querySelectorAll("[data-reader-anchor]") || []),
        ].find((element) => element.dataset.readerAnchor === fragment);
      if (target) target.scrollIntoView({ block: "start" });
      else vscode.postMessage({ type: "confluence.link.open", linkId });
    });
  }
  if (/^reader-macro-(panel|status|code)$/u.test(node.className))
    clone.className = node.className;
  if (/^H[1-6]$/u.test(node.tagName)) {
    const id = node.getAttribute("data-reader-id");
    if (/^reader-section-[0-9]+$/u.test(id || "")) clone.id = prefix + id;
  }
  if (node.tagName === "TD" || node.tagName === "TH")
    ["colspan", "rowspan"].forEach((name) => {
      const value = node.getAttribute(name);
      if (/^[1-9][0-9]?$/u.test(value || "")) clone.setAttribute(name, value);
    });
  node.childNodes.forEach((child) =>
    clone.append(cloneReaderNode(child, media, prefix, loading)),
  );
  return clone;
}
function renderRichContent(article, documentData, prefix = "") {
  const parsed = new DOMParser().parseFromString(
      documentData.html || "",
      "text/html",
    ),
    media = new Map((documentData.media || []).map((item) => [item.id, item]));
  article.replaceChildren();
  parsed.body.childNodes.forEach((node) =>
    article.append(
      cloneReaderNode(node, media, prefix, documentData.mediaLoading),
    ),
  );
  (documentData.mediaWarnings || []).forEach((message) => {
    const warning = document.createElement("p");
    warning.className = "media-warning";
    warning.textContent = message;
    article.append(warning);
  });
}
