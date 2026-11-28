import DOMPurify from 'dompurify';

/**
 * Module training documents are stored as HTML in the platform's house format. A document is a
 * sequence of sections, each with an optional heading written either as
 *   <h3>Heading</h3> + body                  (headingStyle "block", used by most documents), or
 *   <p><strong>Heading:</strong> …</p>         (headingStyle "inline", older SOP documents)
 * and a body that is paragraphs, a bullet list, a table, a highlighted note box, or raw HTML.
 * Inside text, list items and table cells, **bold** marks a bold run (e.g. "**چیدمان:** متن").
 * The admin editor works on sections and turns them back into exactly this HTML.
 */

export type DocSectionType = 'text' | 'list' | 'table' | 'note' | 'html';

export interface DocSection {
  heading: string;
  type: DocSectionType;
  /**
   * text: paragraphs separated by a blank line; list: one item per line; table: one row per line,
   * cells separated by "|" (first row = header); note: note-box text; html: raw HTML.
   */
  body: string;
  /** How the heading is written; defaults to "block" (<h3>). */
  headingStyle?: 'block' | 'inline';
  /** Inline style only: the heading sits in its own paragraph instead of starting the first one. */
  labelAlone?: boolean;
}

/** Sections a new document starts with, matching the existing SOP documents. */
export const DOC_TEMPLATE: DocSection[] = [
  { heading: 'هدف', type: 'text', body: '' },
  { heading: 'آموزش/استاندارد عملیاتی', type: 'list', body: '' },
  { heading: 'نکات QC و ایمنی', type: 'list', body: '' },
  { heading: 'اشتباهات رایج', type: 'list', body: '' },
  { heading: 'معیار قبولی', type: 'text', body: '' },
];

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes text and turns **bold** runs into <strong>. */
const inline = (s: string) => esc(s.trim()).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean);
const paragraphs = (s: string) => s.split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
const cleanHeading = (h: string) => h.trim().replace(/[:：]\s*$/, '');

function bodyHtml(s: DocSection): string {
  switch (s.type) {
    case 'html':
      return sanitizeDocHtml(s.body);
    case 'note':
      return `<div class="doc-note">${inline(s.body)}</div>`;
    case 'text':
      return paragraphs(s.body).map(p => `<p>${inline(p)}</p>`).join('\n');
    case 'list':
      return `<ul>\n${lines(s.body).map(l => `<li>${inline(l)}</li>`).join('\n')}\n</ul>`;
    case 'table': {
      const [first, ...rest] = lines(s.body).map(r => r.split('|').map(c => inline(c)));
      if (!first) return '';
      return `<table><thead><tr>${first.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rest
        .map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`;
    }
  }
}

export function sectionsToHtml(sections: DocSection[]): string {
  return sections
    .filter(s => s.heading.trim() || s.body.trim())
    .map(s => {
      const h = cleanHeading(s.heading);
      const body = bodyHtml(s);
      if (!h) return body;
      if (s.headingStyle !== 'inline') return [`<h3>${esc(h)}</h3>`, body].filter(Boolean).join('\n');
      const label = `<strong>${esc(h)}:</strong>`;
      if (s.type === 'text' && !s.labelAlone) {
        const [firstP, ...more] = paragraphs(s.body);
        return [`<p>${[label, firstP ? inline(firstP) : ''].filter(Boolean).join(' ')}</p>`, ...more.map(p => `<p>${inline(p)}</p>`)].join('\n');
      }
      return [`<p>${label}</p>`, body].filter(Boolean).join('\n');
    })
    .join('\n');
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The element's text with <strong>/<b> written as **bold**; null if it holds any other markup. */
function inlineText(el: Element): string | null {
  let out = '';
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? '';
    else if (n.nodeType === Node.ELEMENT_NODE) {
      const c = n as Element;
      const tag = c.tagName.toLowerCase();
      if ((tag === 'strong' || tag === 'b') && c.children.length === 0) {
        const t = squash(c.textContent ?? '');
        if (t) out += `**${t}**`;
      } else if (tag === 'br') out += ' ';
      else return null;
    } else if (n.nodeType !== Node.COMMENT_NODE) return null;
  }
  return squash(out);
}

/** Splits stored HTML back into editable sections; anything outside the house format is kept as an HTML section. */
export function htmlToSections(html: string): DocSection[] {
  const root = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstElementChild!;
  const out: DocSection[] = [];
  // A heading not yet given a body, or a text section that may still collect paragraphs.
  let open: DocSection | null = null;
  const close = () => {
    if (open) out.push(open);
    open = null;
  };
  const attach = (type: DocSectionType, body: string) => {
    if (open && !open.body) {
      const { labelAlone: _drop, ...heading } = open;
      out.push({ ...heading, type, body });
      open = null;
    } else {
      close();
      out.push({ heading: '', type, body });
    }
  };

  for (const el of Array.from(root.children)) {
    const tag = el.tagName.toLowerCase();

    if (tag === 'h3' && el.children.length === 0) {
      close();
      open = { heading: cleanHeading(squash(el.textContent ?? '')), type: 'text', body: '', headingStyle: 'block' };
      continue;
    }

    if (tag === 'p') {
      const t = inlineText(el);
      if (t !== null) {
        const label = t.match(/^\*\*([^*]+?)[:：]\*\*\s*(.*)$/);
        if (label) {
          // <p><strong>Heading:</strong> text</p> starts an inline-heading section
          close();
          open = { heading: label[1].trim(), type: 'text', body: label[2], headingStyle: 'inline', ...(label[2] ? {} : { labelAlone: true }) };
          continue;
        }
        if (open && open.type === 'text') {
          // further paragraphs of the same section
          open = { ...open, body: open.body ? `${open.body}\n\n${t}` : t };
          continue;
        }
        close();
        open = { heading: '', type: 'text', body: t };
        continue;
      }
    }

    if (tag === 'ul') {
      const items = Array.from(el.children).map(li => (li.tagName.toLowerCase() === 'li' ? inlineText(li) : null));
      if (items.every(i => i !== null && !i.includes('\n'))) {
        attach('list', items.join('\n'));
        continue;
      }
    }

    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(inlineText));
      const simple = rows.length > 0 && rows.every(r => r.every(c => c !== null && !c.includes('|')));
      if (simple) {
        attach('table', rows.map(r => r.join(' | ')).join('\n'));
        continue;
      }
    }

    if (tag === 'div' && el.classList.contains('doc-note')) {
      const t = inlineText(el);
      if (t !== null) {
        attach('note', t);
        continue;
      }
    }

    // Anything else stays as raw HTML, attached to a pending heading if there is one.
    attach('html', el.outerHTML);
  }
  close();
  // A heading with no body at all is kept as an empty text section.
  return out;
}

/** Strips scripts, event handlers, inline styles and anything else outside simple document markup. */
export function sanitizeDocHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'strong', 'b', 'em', 'i', 'u', 'br', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'h3', 'h4', 'span', 'div', 'a', 'code'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'colspan', 'rowspan', 'class'],
  });
}

/** Same styles the training document page uses, so the preview matches what trainees see. */
export const DOC_BODY_CLASS =
  'text-xs leading-relaxed text-[#1A1B1F] space-y-3 prose max-w-none [&_table]:w-full [&_table]:text-right [&_table]:border-collapse [&_th]:bg-[#FAF8FE] [&_th]:text-[#835500] [&_th]:p-2.5 [&_th]:border-b [&_th]:border-[#E3E2E7] [&_td]:p-2.5 [&_td]:border-b [&_td]:border-[#E3E2E7] [&_ul]:list-disc [&_ul]:pr-5 [&_p]:my-2 [&_h3]:text-[#835500] [&_h3]:font-bold [&_h3]:text-sm [&_h3]:mt-4 [&_strong]:text-[#1A1B1F] [&_.doc-note]:bg-amber-50 [&_.doc-note]:border-r-4 [&_.doc-note]:border-[#F5A623] [&_.doc-note]:rounded-xl [&_.doc-note]:px-4 [&_.doc-note]:py-3 [&_.doc-note]:my-3 [&_.doc-note]:italic [&_.doc-note]:text-[#5c3c00]';
