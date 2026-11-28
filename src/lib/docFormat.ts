import DOMPurify from 'dompurify';

/**
 * Module training documents are stored as HTML in the platform's house format:
 *   <p><strong>Heading:</strong> text</p>                    — a text section
 *   <p><strong>Heading:</strong></p><ul><li>…</li></ul>       — a list section
 *   <p><strong>Heading:</strong></p><table>…</table>          — a table section
 * The admin editor works on sections and turns them back into exactly this HTML.
 */

export type DocSectionType = 'text' | 'list' | 'table' | 'html';

export interface DocSection {
  heading: string;
  type: DocSectionType;
  /** text: paragraph text; list: one item per line; table: one row per line, cells separated by "|" (first row = header); html: raw HTML. */
  body: string;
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

const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean);

const head = (h: string) => (h.trim() ? `<strong>${esc(h.trim().replace(/[:：]\s*$/, ''))}:</strong>` : '');

export function sectionsToHtml(sections: DocSection[]): string {
  return sections
    .filter(s => s.heading.trim() || s.body.trim())
    .map(s => {
      if (s.type === 'html') return sanitizeDocHtml(s.body);
      if (s.type === 'text') return `<p>${[head(s.heading), esc(s.body.trim())].filter(Boolean).join(' ')}</p>`;
      const title = s.heading.trim() ? `<p>${head(s.heading)}</p>\n` : '';
      if (s.type === 'list') return `${title}<ul>\n${lines(s.body).map(l => `<li>${esc(l)}</li>`).join('\n')}\n</ul>`;
      const [first, ...rest] = lines(s.body).map(r => r.split('|').map(c => esc(c.trim())));
      if (!first) return title.trim();
      return `${title}<table><thead><tr>${first.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rest
        .map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`;
    })
    .join('\n');
}

/** Splits stored HTML back into editable sections; anything outside the house format is kept as an HTML section. */
export function htmlToSections(html: string): DocSection[] {
  const root = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstElementChild!;
  const out: DocSection[] = [];
  let pending: DocSection | null = null; // a heading-only paragraph waiting for its list/table
  const flush = () => {
    if (pending) out.push(pending);
    pending = null;
  };
  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

  for (const el of Array.from(root.children)) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'p') {
      const strong = el.firstElementChild?.tagName.toLowerCase() === 'strong' ? el.firstElementChild : null;
      const onlySimple = Array.from(el.children).every(c => ['strong', 'b', 'br'].includes(c.tagName.toLowerCase()) && c === strong);
      if (strong && onlySimple) {
        flush();
        const heading = text(strong).replace(/[:：]\s*$/, '');
        const rest = text(el).slice(text(strong).length).trim();
        if (rest) out.push({ heading, type: 'text', body: rest });
        else pending = { heading, type: 'list', body: '' };
        continue;
      }
      if (!el.children.length) {
        flush();
        out.push({ heading: '', type: 'text', body: text(el) });
        continue;
      }
    }
    if (tag === 'ul' && Array.from(el.children).every(li => li.tagName.toLowerCase() === 'li' && li.children.length === 0)) {
      const items = Array.from(el.children).map(text).join('\n');
      if (pending) {
        out.push({ ...pending, type: 'list', body: items });
        pending = null;
      } else out.push({ heading: '', type: 'list', body: items });
      continue;
    }
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr')).map(tr =>
        Array.from(tr.children).map(c => text(c).replace(/\|/g, '/')).join(' | ')
      );
      const plainCells = Array.from(el.querySelectorAll('th,td')).every(c => c.children.length === 0);
      if (plainCells) {
        out.push({ heading: pending?.heading ?? '', type: 'table', body: rows.join('\n') });
        pending = null;
        continue;
      }
    }
    flush();
    out.push({ heading: '', type: 'html', body: el.outerHTML });
  }
  flush();
  return out;
}

/** Strips scripts, event handlers and anything else outside simple document markup. */
export function sanitizeDocHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'strong', 'b', 'em', 'i', 'u', 'br', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'h3', 'h4', 'span', 'div', 'a', 'code'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'colspan', 'rowspan'],
  });
}

/** Same styles the training document page uses, so the preview matches what trainees see. */
export const DOC_BODY_CLASS =
  'text-xs leading-relaxed text-[#1A1B1F] space-y-3 prose max-w-none [&_table]:w-full [&_table]:text-right [&_table]:border-collapse [&_th]:bg-[#FAF8FE] [&_th]:text-[#835500] [&_th]:p-2.5 [&_th]:border-b [&_th]:border-[#E3E2E7] [&_td]:p-2.5 [&_td]:border-b [&_td]:border-[#E3E2E7] [&_ul]:list-disc [&_ul]:pr-5 [&_p]:my-2 [&_h3]:text-[#835500] [&_h3]:font-bold [&_h3]:text-sm [&_h3]:mt-4 [&_strong]:text-[#1A1B1F]';
