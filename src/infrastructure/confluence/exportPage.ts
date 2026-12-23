import drawSvg from "svg-to-pdfkit";
import PDFDocument from "pdfkit";
import type { DefaultTreeAdapterTypes as Tree } from "parse5" with {
  "resolution-mode": "import",
};
import { gzipSync } from "node:zlib";
import type { ConfluenceReaderDocument } from "../../domain/confluence/models";
import { escapeHtml } from "../http/richText";
import { sanitizeDiagramSvg } from "./readerMedia";

type AnyNode = Tree.ChildNode;
const isTag = (node: AnyNode): node is Tree.Element => "tagName" in node;
const isText = (node: AnyNode): node is Tree.TextNode =>
  node.nodeName === "#text";
const attr = (node: Tree.Element, name: string) =>
  node.attrs.find((item) => item.name === name)?.value;

const tags = new Set(
  "a b blockquote br caption code dd del details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img li ol p pre s span strong sub summary sup table tbody td tfoot th thead tr u ul".split(
    " ",
  ),
);
const dataImage =
  /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/u;

function safeLink(value?: string): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    return;
  }
}

export async function exportConfluencePage(
  page: ConfluenceReaderDocument,
  format: "pdf" | "context",
): Promise<Buffer> {
  if (Buffer.byteLength(JSON.stringify(page)) > 32_000_000)
    throw new Error("The page exceeds the export size limit.");
  const { parseFragment } = await import("parse5");
  const nodes = parseFragment(page.html).childNodes;
  const pending = nodes.map((node) => ({ node, depth: 0 }));
  let count = 0;
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    if (++count > 80_000 || depth > 100)
      throw new Error("The page is too complex to export.");
    if (isTag(node))
      for (const child of node.childNodes)
        pending.push({ node: child, depth: depth + 1 });
  }
  const images = new Map(page.media?.map((image) => [image.id, image]));
  const source = safeLink(page.page.webUrl);
  let embeddedBytes = 0;
  const mediaFor = (id?: string) => {
    const image = id ? images.get(id) : undefined;
    if (!image) return;
    const match = dataImage.exec(image.dataUrl);
    if (!match) return;
    embeddedBytes += image.dataUrl.length;
    if (embeddedBytes > 32_000_000)
      throw new Error("The embedded images exceed the export size limit.");
    return { image, mime: match[1], bytes: Buffer.from(match[2]!, "base64") };
  };

  if (format === "context") {
    function html(node: AnyNode): string {
      if (isText(node)) return escapeHtml(node.value);
      if (!isTag(node) || !tags.has(node.tagName)) return "";
      if (node.tagName === "img") {
        const media = mediaFor(attr(node, "data-reader-media"));
        if (!media) return "<p>Image unavailable</p>";
        const data =
          media.mime === "svg+xml"
            ? "data:image/svg+xml;base64," +
              Buffer.from(
                sanitizeDiagramSvg(media.bytes.toString("utf8")),
              ).toString("base64")
            : media.image.dataUrl;
        return `<img src="${data}" alt="${escapeHtml(media.image.alt)}">`;
      }
      if (node.tagName === "br" || node.tagName === "hr")
        return `<${node.tagName}>`;
      const link = safeLink(page.links?.[attr(node, "data-reader-link") ?? ""]);
      const attributes = ["colspan", "rowspan"]
        .filter((name) => /^[1-9]\d?$/u.test(attr(node, name) ?? ""))
        .map((name) => ` ${name}="${attr(node, name)}"`)
        .join("");
      return `<${node.tagName}${link && node.tagName === "a" ? ` href="${escapeHtml(link)}"` : ""}${attributes}>${node.childNodes.map(html).join("")}</${node.tagName}>`;
    }
    return gzipSync(
      `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:"><title>${escapeHtml(page.page.title)}</title><h1>${escapeHtml(page.page.title)}</h1>${source ? `<p><a href="${escapeHtml(source)}">Original page</a></p>` : ""}${nodes.map(html).join("")}${(page.mediaWarnings ?? []).map((warning) => `<p>${escapeHtml(warning)}</p>`).join("")}`,
      { level: 9 },
    );
  }

  const pdf = new PDFDocument({ size: "A4", margin: 44 });
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });
  const line = (value: string, link?: string) => {
    if (value)
      pdf
        .font("Helvetica")
        .fontSize(10)
        .fillColor(link ? "#234cb0" : "#17213b")
        .text(value, { link, underline: !!link });
  };
  pdf.font("Helvetica-Bold").fontSize(23).text(page.page.title);
  if (source) line("Original Confluence page", source);
  pdf.moveDown();
  function render(node: AnyNode, link?: string): void {
    if (isText(node)) {
      line(node.value.trim(), link);
      return;
    }
    if (!isTag(node) || !tags.has(node.tagName)) return;
    if (node.tagName === "img") {
      const media = mediaFor(attr(node, "data-reader-media"));
      if (media && ["png", "jpeg", "svg+xml"].includes(media.mime ?? "")) {
        if (pdf.y + 238 > pdf.page.height - pdf.page.margins.bottom)
          pdf.addPage();
        try {
          if (media.mime === "svg+xml") {
            drawSvg(
              pdf,
              sanitizeDiagramSvg(media.bytes.toString("utf8")),
              pdf.x,
              pdf.y,
              { width: 490, height: 220 },
            );
            pdf.y += 220;
          } else pdf.image(media.bytes, { fit: [490, 220] });
        } catch {
          line("Image could not be rendered: " + media.image.alt);
        }
      } else
        line(
          media
            ? "Image available in the context export: " + media.image.alt
            : "Image unavailable",
        );
      return;
    }
    const destination =
      node.tagName === "a"
        ? safeLink(page.links?.[attr(node, "data-reader-link") ?? ""])
        : link;
    if (/^h[1-6]$/u.test(node.tagName) && node.childNodes.every(isText)) {
      pdf
        .moveDown(0.5)
        .font("Helvetica-Bold")
        .fontSize(14)
        .fillColor("#17213b")
        .text(node.childNodes.map((child) => child.value).join(""));
      return;
    }
    if (node.tagName === "br" || node.tagName === "hr") pdf.moveDown(0.4);
    for (const child of node.childNodes) render(child, destination);
    if (["p", "li", "pre", "tr"].includes(node.tagName)) pdf.moveDown(0.4);
  }
  for (const node of nodes) render(node);
  for (const warning of page.mediaWarnings ?? []) line(warning);
  pdf.end();
  return output;
}
