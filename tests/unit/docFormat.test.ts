// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { htmlToSections, sanitizeDocHtml, sectionsToHtml } from '../../src/lib/docFormat';
import { DOCS_DATA } from '../../src/data/pipelineDocContent';

describe('doc format', () => {
  it('writes the house format', () => {
    const html = sectionsToHtml([
      { heading: 'هدف', type: 'text', body: 'نگهداری <سالم>' },
      { heading: 'نکات', type: 'list', body: 'اول\n\nدوم' },
      { heading: 'دماها', type: 'table', body: 'آیتم | دما\nکره | 18-' },
    ]);
    expect(html).toContain('<p><strong>هدف:</strong> نگهداری &lt;سالم&gt;</p>');
    expect(html).toContain('<p><strong>نکات:</strong></p>\n<ul>\n<li>اول</li>\n<li>دوم</li>\n</ul>');
    expect(html).toContain('<th>آیتم</th><th>دما</th>');
    expect(html).toContain('<td>کره</td><td>18-</td>');
  });

  it('round-trips sections', () => {
    const sections = [
      { heading: 'هدف', type: 'text' as const, body: 'متن' },
      { heading: 'گام‌ها', type: 'list' as const, body: 'یک\nدو' },
      { heading: 'جدول', type: 'table' as const, body: 'الف | ب\n۱ | ۲' },
    ];
    expect(htmlToSections(sectionsToHtml(sections))).toEqual(sections);
  });

  it('parses every bundled document without losing text', () => {
    for (const items of Object.values(DOCS_DATA)) {
      for (const d of items) {
        const before = new DOMParser().parseFromString(d.h, 'text/html').body.textContent!.replace(/\s+/g, '');
        const after = new DOMParser().parseFromString(sectionsToHtml(htmlToSections(d.h)), 'text/html').body.textContent!.replace(/\s+/g, '');
        expect(after).toBe(before);
      }
    }
  });

  it('removes scripts and handlers', () => {
    const out = sanitizeDocHtml('<p onclick="x()">a<script>alert(1)</script><img src=x onerror=y></p>');
    expect(out).toBe('<p>a</p>');
  });
});
