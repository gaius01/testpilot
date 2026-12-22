import { describe, expect, it } from 'vitest';
import { bugReportItems, generateBugReportHtml } from '../src/services/bugReport';
import { sampleData, SAMPLE_PROJECT_ID } from '../src/data/sample';
import { saveDefect } from '../src/store/operations';
import { defectInput, ok, projectWithCase } from './fixtures';

describe('bug report document', () => {
  it('shows the defect, its linked test case and the failed run', () => {
    const data = sampleData();
    const bug = data.defects.find((d) => d.projectId === SAMPLE_PROJECT_ID && d.testCaseId && d.executionId)!;
    const html = generateBugReportHtml(bugReportItems(data, [bug]), 'ShopEase');
    const tc = data.testCases.find((t) => t.id === bug.testCaseId)!;
    expect(html).toContain(`<title>${bug.bugId} – `);
    expect(html).toContain(bug.severity);
    expect(html).toContain(tc.caseId);
    expect(html).toContain('Expected vs actual');
    expect(html).toContain('<ol><li>');
  });

  it('escapes user text so a report cannot run script', () => {
    const { data, projectId } = projectWithCase();
    const r = ok(saveDefect(data, defectInput(projectId, { title: '<script>alert(1)</script>', actualResult: '<img src=x onerror=alert(1)>' })));
    const html = generateBugReportHtml(bugReportItems(r.data, r.data.defects), 'Demo <b>');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Demo &lt;b&gt;');
  });

  it('embeds image evidence and names other files', () => {
    const { data, projectId } = projectWithCase();
    const img = { name: 'shot.png', type: 'image/png', size: 10, dataUrl: 'data:image/png;base64,AAAA' };
    const log = { name: 'console.log', type: 'text/plain', size: 10, dataUrl: 'data:text/plain;base64,AAAA' };
    const a = ok(saveDefect(data, defectInput(projectId, { bugId: 'BUG-1', evidence: img })));
    const b = ok(saveDefect(a.data, defectInput(projectId, { bugId: 'BUG-2', evidence: log })));
    const html = generateBugReportHtml(bugReportItems(b.data, b.data.defects), 'Demo');
    expect(html).toContain('<img src="data:image/png;base64,AAAA"');
    expect(html).toContain('console.log');
    expect(html.match(/class="sheet"/g)).toHaveLength(2);
  });
});
