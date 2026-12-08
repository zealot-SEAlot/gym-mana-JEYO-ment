// Pages built on the server as HTML text (U17). Every value put into a page goes through html``,
// which escapes it, so a product or member name like <script> shows as text and never runs
// (plan: Risks, stored script injection). Only html`` itself makes text that is trusted as markup.
import { createHash } from "node:crypto";

/** Markup html`` built, so nesting one html`` inside another doesn't escape it twice. */
export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text as it must appear inside HTML: the five characters with a meaning there are escaped. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

type Value = Html | string | number | null | undefined | readonly Html[];

function render(value: Value): string {
  if (value instanceof Html) {
    return value.text;
  }
  if (typeof value === "string" || typeof value === "number") {
    return escapeHtml(String(value));
  }
  return value === null || value === undefined ? "" : value.map(render).join("");
}

/** html`<p>${name}</p>`: the template's own markup stays, and every value in it is escaped. */
export function html(strings: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(strings.reduce((page, part, index) => page + render(values[index - 1]) + part));
}

// The pages' only styling, sized for a phone first (KTD20). The content security policy allows
// exactly this text by its hash (server.ts), so no other style or script can run
const STYLE = `body{font-family:system-ui,sans-serif;margin:0 auto;max-width:40rem;padding:1rem;line-height:1.4}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:.3rem;text-align:left}
td.n,th.n{text-align:right}.notice{background:#fff3cd;border:1px solid #c9a227;padding:.5rem}
.error{color:#a00}label{display:block;margin:.5rem 0}input{font-size:1rem;padding:.4rem;width:100%;box-sizing:border-box}
button{font-size:1rem;padding:.5rem 1rem;margin-top:.5rem}`;

/** The hash the content security policy names to allow STYLE and nothing else. */
export const STYLE_HASH = `sha256-${createHash("sha256").update(STYLE).digest("base64")}`;

// Built outside html``, because Prettier lays out the markup in html`` and would add spaces
// around the style, which would no longer match its hash
const STYLE_ELEMENT = new Html(`<style>${STYLE}</style>`);

/** A whole page around body, as text to send. */
export function page(title: string, body: Html): string {
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title}</title>
        ${STYLE_ELEMENT}
      </head>
      <body>
        ${body}
      </body>
    </html> `.text;
}
