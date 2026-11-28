import type { ServerPageContent } from "./lib";

const elements = new Set(
  "article section main div span p h1 h2 h3 h4 h5 h6 ul ol li strong b em i small blockquote code pre figure figcaption img a hr br table caption thead tbody tfoot tr th td details summary".split(" "),
);
const attributes = ["class", "id", "title", "style"];

function https(value?: string | null) {
  const url = value && URL.parse(value);
  return url && url.protocol === "https:" && !url.username && !url.password ? url.href : "";
}

function copyMarkup(source: Node, target: Node, doc: Document) {
  if (source.nodeType === Node.TEXT_NODE) {
    target.appendChild(doc.createTextNode(source.textContent ?? ""));
    return;
  }
  if (!(source instanceof Element) || !elements.has(source.localName) ||
      source.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
  const node = doc.createElement(source.localName);
  for (const name of attributes) {
    const value = source.getAttribute(name);
    if (value !== null) node.setAttribute(name, value);
  }
  if (node.localName === "img") {
    const src = https(source.getAttribute("src"));
    if (!src) return;
    node.setAttribute("src", src);
    node.setAttribute("alt", source.getAttribute("alt") ?? "");
    node.setAttribute("referrerpolicy", "no-referrer");
  }
  if (node.localName === "a") {
    const href = source.getAttribute("href");
    const url = https(href);
    if (url) {
      node.setAttribute("href", url);
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    } else if (href && /^#[\w-]+$/.test(href)) {
      node.setAttribute("href", href);
    }
  }
  for (const child of source.childNodes) copyMarkup(child, node, doc);
  target.appendChild(node);
}

const baseCss = "html{color-scheme:dark}body{margin:0;padding:16px;background:#101827;color:#e7edf6;font:15px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}a{color:#ff952e}img{max-width:100%;height:auto}pre{white-space:pre-wrap}h1,h2,h3{line-height:1.2}";
const csp = "default-src 'none'; img-src https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";

export function formatServerPage(page: ServerPageContent) {
  const input = document.createElement("template");
  input.innerHTML = page.html;
  const output = document.createElement("template");
  for (const child of input.content.childNodes) copyMarkup(child, output.content, output.content.ownerDocument);
  const meta = (selector: string) => input.content.querySelector(selector)?.getAttribute("content")?.trim() ?? "";
  const styles = Array.from(input.content.querySelectorAll("style"), (style) => style.textContent);
  const css = [baseCss, ...styles, page.css].join("\n").replace(/<\/style/gi, "\\3c /style");
  return {
    headline: meta('meta[property="og:title"],meta[name="og:title"]').slice(0, 120),
    description: page.description || meta('meta[name="description"],meta[property="og:description"]').slice(0, 2000),
    banner: https(page.bannerUrl || meta('meta[property="og:image"],meta[name="og:image"]')),
    srcDoc: output.innerHTML.trim()
      ? `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><style>${css}</style></head><body>${output.innerHTML}</body></html>`
      : "",
  };
}
