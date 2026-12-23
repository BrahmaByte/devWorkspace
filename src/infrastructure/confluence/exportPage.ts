import drawSvg from "svg-to-pdfkit";
import PDFDocument from "pdfkit";
import type { DefaultTreeAdapterTypes as Tree } from "parse5" with {
  "resolution-mode": "import",
};
import { join } from "node:path";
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
    const anchors = new Map<string, string>();
    function collectAnchors(node: AnyNode): void {
      if (!isTag(node) || !tags.has(node.tagName)) return;
      const anchor = attr(node, "data-reader-anchor");
      if (anchor && !anchors.has(anchor))
        anchors.set(anchor, "section-" + (anchors.size + 1));
      node.childNodes.forEach(collectAnchors);
    }
    nodes.forEach(collectAnchors);
    const emitted = new Set<string>();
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
      const fragment = anchors.get(attr(node, "data-reader-fragment") ?? "");
      const link = fragment
        ? "#" + fragment
        : safeLink(page.links?.[attr(node, "data-reader-link") ?? ""]);
      const anchor = anchors.get(attr(node, "data-reader-anchor") ?? "");
      const id = anchor && !emitted.has(anchor) ? ` id="${anchor}"` : "";
      if (anchor) emitted.add(anchor);
      const attributes = ["colspan", "rowspan"]
        .filter((name) => /^[1-9]\d?$/u.test(attr(node, name) ?? ""))
        .map((name) => ` ${name}="${attr(node, name)}"`)
        .join("");
      return `<${node.tagName}${id}${link && node.tagName === "a" ? ` href="${escapeHtml(link)}"` : ""}${attributes}>${node.childNodes.map(html).join("")}</${node.tagName}>`;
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
  const fonts = {
    default: join(__dirname, "../../../../assets/fonts/NotoSansJP.ttf"),
    arabic: join(__dirname, "../../../../assets/fonts/NotoSansArabic.ttf"),
    devanagari: join(
      __dirname,
      "../../../../assets/fonts/NotoSansDevanagari.ttf",
    ),
  };
  const script = (text: string) =>
    /\p{Script=Arabic}/u.test(text)
      ? "arabic"
      : /\p{Script=Devanagari}/u.test(text)
        ? "devanagari"
        : "default";
  pdf.font(fonts.default);
  const line = (value: string, link?: string) => {
    if (value)
      pdf
        .font(fonts[script(value)])
        .fontSize(10)
        .fillColor(link ? "#234cb0" : "#17213b")
        .text(value, { link: link ?? null, underline: !!link });
  };
  const styles = new Map([
    ["b", 1],
    ["strong", 1],
    ["th", 1],
    ["i", 2],
    ["em", 2],
    ["u", 4],
    ["s", 8],
    ["del", 8],
    ["code", 16],
    ["pre", 16],
  ]);
  const runs: {
    text: string;
    link?: string;
    style: number;
    font?: keyof typeof fonts;
  }[] = [];
  function flush(size = 10): void {
    runs.forEach(({ text, link, style, font }, index) => {
      const internal = link?.startsWith("#") ? link.slice(1) : undefined;
      const complexScript = font === "devanagari";
      if (complexScript) pdf.markContent("Span", { actual: text });
      const bold = Boolean(style & 1);
      const color = link ? "#234cb0" : style & 16 ? "#39566e" : "#17213b";
      pdf
        .font(fonts[font ?? "default"])
        .fontSize(size)
        .fillColor(color)
        .strokeColor(color)
        .lineWidth(0.3)
        .text(text, {
          continued: index < runs.length - 1,
          link: internal ? null : (link ?? null),
          goTo: internal ?? "",
          underline: !!link || Boolean(style & 4),
          strike: Boolean(style & 8),
          oblique: Boolean(style & 2),
          stroke: bold,
          fill: true,
        });
      if (complexScript) pdf.endMarkedContent();
    });
    runs.length = 0;
  }
  const headings = new Map(
    page.headings
      .filter(
        ({ id, level }) =>
          /^reader-section-\d+$/u.test(id) && level >= 1 && level <= 6,
      )
      .map((heading) => [heading.id, heading]),
  );
  pdf.font(fonts[script(page.page.title)]).fontSize(23).text(page.page.title);
  const metadata = [
    page.page.spaceName || "Confluence",
    page.metadata?.spaceKey,
    page.metadata?.version === undefined
      ? undefined
      : "Version " + page.metadata.version,
    page.page.updatedAt ? "Updated " + page.page.updatedAt : undefined,
    page.metadata?.updatedBy,
  ].filter(Boolean);
  line(metadata.join(" · "));
  if (source) line("Original Confluence page", source);
  pdf.moveDown();
  if (headings.size) {
    pdf.fontSize(16).fillColor("#17213b").text("Contents");
    for (const heading of headings.values()) {
      pdf
        .fontSize(10)
        .fillColor("#234cb0")
        .font(fonts[script(heading.text)])
        .text(heading.text, {
          indent: (heading.level - 1) * 12,
          goTo: heading.id,
          underline: true,
        });
    }
    pdf.moveDown();
  }
  const outlines: {
    level: number;
    item: ReturnType<typeof pdf.outline.addItem>;
  }[] = [];
  const pdfAnchors = new Map<string, string>();
  function indexAnchors(node: AnyNode): void {
    if (!isTag(node) || !tags.has(node.tagName)) return;
    const anchor = attr(node, "data-reader-anchor");
    if (anchor && !pdfAnchors.has(anchor))
      pdfAnchors.set(anchor, "anchor-" + (pdfAnchors.size + 1));
    if (node.tagName !== "table") node.childNodes.forEach(indexAnchors);
  }
  nodes.forEach(indexAnchors);
  const placedAnchors = new Set<string>();
  function textContent(node: AnyNode): string {
    if (isText(node)) return node.value;
    if (!isTag(node) || !tags.has(node.tagName)) return "";
    if (node.tagName === "br") return "\n";
    if (node.tagName === "img")
      return images.get(attr(node, "data-reader-media") ?? "")?.alt || "Image";
    const text = node.childNodes.map(textContent).join("");
    return ["p", "div", "li"].includes(node.tagName) ? text + "\n" : text;
  }
  function renderTable(node: Tree.Element): void {
    const rows = node.childNodes.flatMap((child) => {
      if (!isTag(child)) return [];
      return child.tagName === "tr"
        ? [child]
        : ["thead", "tbody", "tfoot"].includes(child.tagName)
          ? child.childNodes.filter(
              (row): row is Tree.Element => isTag(row) && row.tagName === "tr",
            )
          : [];
    });
    if (!rows.length) return;
    flush();
    pdf.font(fonts.default).fontSize(10).fillColor("#17213b");
    const table = pdf.table({
      defaultStyle: { padding: 5, borderColor: "#d7dfed" },
    });
    for (const row of rows) {
      table.row(
        row.childNodes.flatMap((cell) => {
          if (!isTag(cell) || !["th", "td"].includes(cell.tagName)) return [];
          const text = textContent(cell).trim();
          const span = (name: string) =>
            Math.min(12, Number(attr(cell, name)) || 1);
          const header = cell.tagName === "th";
          return [
            {
              text,
              rowSpan: span("rowspan"),
              colSpan: span("colspan"),
              font: { src: fonts[script(text)] },
              ...(header
                ? { type: "TH" as const, backgroundColor: "#eef3fa" }
                : {}),
            },
          ];
        }),
      );
    }
    table.end();
    pdf.moveDown(0.5);
  }
  const listNumbers = new WeakMap<Tree.Element, number>();
  function render(node: AnyNode, link?: string, pre = false, style = 0): void {
    if (isText(node)) {
      const text = pre ? node.value : node.value.replace(/[\t\n\r ]+/gu, " ");
      if ((pre && text) || text.trim() || (runs.length && text)) {
        const pieces =
          text.match(
            /[\p{Script=Arabic}\p{M}]+|[\p{Script=Devanagari}\p{M}]+|[^\p{Script=Arabic}\p{Script=Devanagari}]+/gu,
          ) ?? [];
        for (const piece of pieces) {
          const font = script(piece);
          const last = runs.at(-1);
          if (
            last &&
            last.link === link &&
            last.style === style &&
            last.font === font
          )
            last.text += piece;
          else runs.push({ text: piece, link, style, font });
        }
      }
      return;
    }
    if (!isTag(node) || !tags.has(node.tagName)) return;
    const anchor = pdfAnchors.get(attr(node, "data-reader-anchor") ?? "");
    if (anchor && !placedAnchors.has(anchor)) {
      if (pdf.y + 44 > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
      pdf.addNamedDestination(anchor, "XYZ", pdf.x, pdf.y, null);
      placedAnchors.add(anchor);
    }
    if (node.tagName === "table") {
      renderTable(node);
      return;
    }
    if (node.tagName === "img") {
      flush();
      const media = mediaFor(attr(node, "data-reader-media"));
      if (
        media?.mime === "png" &&
        (media.bytes.length < 24 ||
          media.bytes.readUInt32BE(16) * media.bytes.readUInt32BE(20) >
            12_000_000)
      ) {
        line("Image exceeds the PDF pixel limit: " + media.image.alt);
        return;
      }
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
    const fragment = pdfAnchors.get(attr(node, "data-reader-fragment") ?? "");
    const destination =
      node.tagName === "a"
        ? fragment
          ? "#" + fragment
          : safeLink(page.links?.[attr(node, "data-reader-link") ?? ""])
        : link;
    const heading = /^h[1-6]$/u.test(node.tagName);
    const block =
      heading ||
      ["p", "li", "pre", "tr", "div", "blockquote"].includes(node.tagName);
    const breakLine = node.tagName === "br" || node.tagName === "hr";
    if (block || breakLine) flush();
    const section = heading
      ? headings.get(attr(node, "data-reader-id") ?? "")
      : undefined;
    if (section) {
      if (pdf.y + 44 > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
      pdf.addNamedDestination(section.id, "XYZ", pdf.x, pdf.y, null);
      while (outlines.length && outlines.at(-1)!.level >= section.level)
        outlines.pop();
      const parent = outlines.at(-1)?.item ?? pdf.outline;
      outlines.push({
        level: section.level,
        item: parent.addItem(section.text),
      });
    }
    const nextStyle =
      style | (styles.get(node.tagName) ?? 0) | (heading ? 1 : 0);
    if (node.tagName === "li") {
      const parent = node.parentNode;
      const ordered = parent && "tagName" in parent && parent.tagName === "ol";
      const number = ordered ? (listNumbers.get(parent) ?? 0) + 1 : 0;
      if (ordered) listNumbers.set(parent, number);
      runs.push({ text: number ? `${number}. ` : "• ", style });
    }
    for (const child of node.childNodes)
      render(child, destination, pre || node.tagName === "pre", nextStyle);
    if ((node.tagName === "td" || node.tagName === "th") && runs.length)
      runs.push({ text: "  ", style });
    if (block) {
      flush(heading ? Math.max(11, 19 - Number(node.tagName[1]) * 2) : 10);
      if (heading || node.tagName === "p") pdf.moveDown(0.25);
    }
  }
  for (const node of nodes) render(node);
  flush();
  for (const warning of page.mediaWarnings ?? []) line(warning);
  pdf.end();
  return output;
}
