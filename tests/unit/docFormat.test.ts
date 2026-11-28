// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { htmlToSections, sanitizeDocHtml, sectionsToHtml } from '../../src/lib/docFormat';
import { DOCS_DATA } from '../../src/data/pipelineDocContent';

const textOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent!.replace(/\s+/g, '');
// Markup equality ignoring whitespace (incl. &nbsp;) next to tags and empty bold tags.
const norm = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html').body.innerHTML
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*(<[^>]+>)\s*/g, '$1')
    .replace(/<(strong|b)><\/\1>/g, '')
    .trim();

describe('doc format', () => {
  it('writes the house format (block headings)', () => {
    const html = sectionsToHtml([
      { heading: 'هدف', type: 'text', body: 'نگهداری <سالم>\n\nپاراگراف دوم' },
      { heading: 'نکات', type: 'list', body: '**چیدمان:** طبق FIFO\n\nدوم' },
      { heading: 'دماها', type: 'table', body: 'آیتم | دما\nکره | 18-' },
      { heading: '', type: 'note', body: 'نکته مهم' },
    ]);
    expect(html).toContain('<h3>هدف</h3>\n<p>نگهداری &lt;سالم&gt;</p>\n<p>پاراگراف دوم</p>');
    expect(html).toContain('<h3>نکات</h3>\n<ul>\n<li><strong>چیدمان:</strong> طبق FIFO</li>\n<li>دوم</li>\n</ul>');
    expect(html).toContain('<th>آیتم</th><th>دما</th>');
    expect(html).toContain('<div class="doc-note">نکته مهم</div>');
  });

  it('keeps the inline heading style of older documents', () => {
    const html = sectionsToHtml([{ heading: 'هدف', type: 'text', body: 'متن', headingStyle: 'inline' }]);
    expect(html).toBe('<p><strong>هدف:</strong> متن</p>');
  });

  it('round-trips sections', () => {
    const sections = [
      { heading: 'هدف', type: 'text' as const, body: 'متن\n\nدوم', headingStyle: 'block' as const },
      { heading: 'گام‌ها', type: 'list' as const, body: '**یک:** الف\nدو', headingStyle: 'block' as const },
      { heading: 'جدول', type: 'table' as const, body: 'الف | ب\n۱ | ۲', headingStyle: 'block' as const },
      { heading: '', type: 'note' as const, body: 'یادداشت' },
    ];
    expect(htmlToSections(sectionsToHtml(sections))).toEqual(sections);
  });

  it('opens and re-saves every bundled document without losing or changing content', () => {
    let docs = 0;
    let rawSections = 0;
    for (const items of Object.values(DOCS_DATA)) {
      for (const d of items) {
        docs++;
        const sections = htmlToSections(d.h);
        rawSections += sections.filter(s => s.type === 'html').length;
        const again = sectionsToHtml(sections);
        expect(textOf(again)).toBe(textOf(d.h));
        expect(norm(again)).toBe(norm(sanitizeDocHtml(d.h)));
      }
    }
    expect(docs).toBe(61);
    console.log('raw HTML sections across all docs:', rawSections);
  });

  it('removes scripts, handlers and inline styles', () => {
    const out = sanitizeDocHtml('<p onclick="x()" style="color:red">a<script>alert(1)</script><img src=x onerror=y></p>');
    expect(out).toBe('<p>a</p>');
  });
});
