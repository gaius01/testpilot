import { buildReport, type CaseResultRow } from '../domain/report';
import { RUN_STATUSES, SEVERITIES, type AppData, type RunStatus } from '../domain/types';

/** Escape text for safe inclusion in HTML (test data often contains markup on purpose). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const e = escapeHtml;
const multiline = (v: string) => e(v).replace(/\n/g, '<br>');
const statusClass = (s: string) => `st-${s.toLowerCase().replace(/\s+/g, '-')}`;
const badge = (s: string) => `<span class="badge ${statusClass(s)}">${e(s)}</span>`;

const CSS = `
*{box-sizing:border-box}body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2937;margin:0;background:#f4f6f9}
main{max-width:1100px;margin:0 auto;padding:32px 24px}h1{margin:0 0 4px;font-size:24px}h2{margin:36px 0 12px;font-size:18px;border-bottom:2px solid #1e3a5f;padding-bottom:4px}
h3{margin:20px 0 8px;font-size:15px}.meta{color:#6b7280;margin:0}.desc{margin:12px 0 0}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin-top:20px}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px}.card .v{font-size:24px;font-weight:700;font-variant-numeric:tabular-nums}.card .l{color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:.03em}
.bar{display:flex;height:14px;border-radius:7px;overflow:hidden;background:#e5e7eb;margin:16px 0 6px}.bar span{display:block}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:#4b5563}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;font-size:13px}th,td{text-align:left;padding:7px 9px;border-bottom:1px solid #e5e7eb;vertical-align:top}
th{background:#f9fafb;font-size:12px;color:#374151}th.n,td.n{text-align:right;font-variant-numeric:tabular-nums}.nw{white-space:nowrap}
.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;white-space:nowrap}
.st-passed{background:#d1fae5;color:#065f46}.st-failed{background:#fee2e2;color:#991b1b}.st-blocked{background:#fef3c7;color:#92400e}.st-not-executed{background:#e5e7eb;color:#374151}
.empty{color:#6b7280;font-style:italic;background:#fff;border:1px dashed #d1d5db;padding:12px;border-radius:6px}
footer{margin-top:40px;color:#9ca3af;font-size:12px}
@media print{body{background:#fff}main{padding:0}.card,table{break-inside:avoid}}
`;

const BAR_COLOURS: Record<RunStatus, string> = {
  Passed: '#10b981',
  Failed: '#ef4444',
  Blocked: '#f59e0b',
  'Not Executed': '#cbd5e1',
};

function resultTable(rows: CaseResultRow[], status: RunStatus): string {
  if (!rows.length) return `<p class="empty">No test cases are ${status === 'Not Executed' ? 'awaiting execution' : status.toLowerCase()}.</p>`;
  const executed = status !== 'Not Executed';
  return `<table><thead><tr><th>Test Case ID</th><th>Module</th><th>Scenario</th><th>Priority</th><th>Type</th>${
    executed ? '<th>Actual Result</th><th>Executed</th><th>Tester</th><th>Defects</th>' : '<th>Expected Result</th>'
  }</tr></thead><tbody>${rows
    .map((r) => {
      const tc = r.testCase;
      const extra = executed
        ? `<td>${multiline(r.latest?.actualResult ?? '')}${r.latest?.notes ? `<br><small><b>Notes:</b> ${e(r.latest.notes)}</small>` : ''}</td><td class="nw">${e(r.latest?.executedOn)}</td><td class="nw">${e(r.latest?.tester)}</td><td class="nw">${e(r.defects.map((d) => d.bugId).join(', '))}</td>`
        : `<td>${multiline(tc.expectedResult)}</td>`;
      return `<tr><td class="nw">${e(tc.caseId)}</td><td>${e(tc.module)}</td><td>${e(tc.scenario)}</td><td>${e(tc.priority)}</td><td>${e(tc.type)}</td>${extra}</tr>`;
    })
    .join('')}</tbody></table>`;
}

export function generateHtmlReport(data: AppData, projectId: string, now: Date = new Date()): string {
  const r = buildReport(data, projectId, now);
  const s = r.summary;
  const counts: Record<RunStatus, number> = { Passed: s.passed, Failed: s.failed, Blocked: s.blocked, 'Not Executed': s.notExecuted };
  const caseIdOf = (id?: string) => (id ? data.testCases.find((t) => t.id === id)?.caseId ?? '' : '');

  const cards = [
    ['Total cases', s.total], ['Executed', s.executed], ['Passed', s.passed], ['Failed', s.failed],
    ['Blocked', s.blocked], ['Not executed', s.notExecuted], ['Progress', `${s.progress}%`], ['Pass rate', `${s.passRate}%`],
    ['Defects', s.defects], ['Open defects', s.openDefects],
  ].map(([l, v]) => `<div class="card"><div class="v">${e(v)}</div><div class="l">${e(l)}</div></div>`).join('');

  const bar = s.total
    ? RUN_STATUSES.map((st) => (counts[st] ? `<span style="width:${(counts[st] / s.total) * 100}%;background:${BAR_COLOURS[st]}" title="${e(st)}: ${counts[st]}"></span>` : '')).join('')
    : '';
  const legend = RUN_STATUSES.map((st) => `<span><i style="background:${BAR_COLOURS[st]}"></i>${e(st)}: ${counts[st]}</span>`).join('');

  const moduleTable = r.byModule.length
    ? `<table><thead><tr><th>Module</th><th class="n">Total</th><th class="n">Passed</th><th class="n">Failed</th><th class="n">Blocked</th><th class="n">Not Executed</th><th class="n">Pass rate</th></tr></thead><tbody>${r.byModule
        .map((m) => `<tr><td>${e(m.key)}</td><td class="n">${m.total}</td><td class="n">${m.passed}</td><td class="n">${m.failed}</td><td class="n">${m.blocked}</td><td class="n">${m.notExecuted}</td><td class="n">${m.passRate}%</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No test cases in this project yet.</p>';

  const severityRow = SEVERITIES.map((sv) => `<td class="n">${s.severity[sv]}</td>`).join('');
  const defectTable = r.defects.length
    ? `<table><thead><tr><th>Bug ID</th><th>Title</th><th>Module</th><th>Severity</th><th>Priority</th><th>Status</th><th>Test Case</th><th>Environment</th></tr></thead><tbody>${r.defects
        .map((d) => `<tr><td class="nw">${e(d.bugId)}</td><td>${e(d.title)}</td><td>${e(d.module)}</td><td>${e(d.severity)}</td><td>${e(d.priority)}</td><td>${e(d.status)}</td><td>${e(caseIdOf(d.testCaseId))}</td><td>${e(d.environment)}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No defects have been raised.</p>';

  const historyTable = r.history.length
    ? `<table><thead><tr><th>Date</th><th>Test Case ID</th><th>Scenario</th><th>Status</th><th>Actual Result</th><th>Tester</th></tr></thead><tbody>${r.history
        .map(({ execution: x, testCase: tc }) => `<tr><td class="nw">${e(x.executedOn)}</td><td class="nw">${e(tc?.caseId ?? '(deleted)')}</td><td>${e(tc?.scenario)}</td><td>${badge(x.status)}</td><td>${multiline(x.actualResult)}</td><td>${e(x.tester)}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No executions have been recorded.</p>';

  const sections = RUN_STATUSES.map((st) => {
    const rows = r.results.filter((x) => x.status === st);
    return `<h3>${badge(st)} ${rows.length} test case${rows.length === 1 ? '' : 's'}</h3>${resultTable(rows, st)}`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test Execution Report – ${e(r.project.name)}</title><style>${CSS}</style></head>
<body><main>
<h1>Test Execution Report</h1>
<p class="meta"><b>${e(r.project.name)}</b> · Generated ${e(r.generatedAt.slice(0, 16).replace('T', ' '))} UTC</p>
${r.project.description ? `<p class="desc">${multiline(r.project.description)}</p>` : ''}
<h2>Summary</h2>
<div class="cards">${cards}</div>
<div class="bar" role="img" aria-label="Execution status distribution">${bar}</div>
<div class="legend">${legend}</div>
<p class="meta" style="margin-top:10px">Progress = executed ÷ total in-scope cases. Pass rate = passed ÷ executed. Each case's status is its latest execution.${s.deprecated ? ` ${s.deprecated} deprecated case(s) excluded.` : ''}</p>
<h2>Results by module</h2>${moduleTable}
<h2>Test cases by execution status</h2>${sections}
<h2>Defects</h2>
<table style="max-width:480px;margin-bottom:12px"><thead><tr>${SEVERITIES.map((sv) => `<th class="n">${sv}</th>`).join('')}</tr></thead><tbody><tr>${severityRow}</tr></tbody></table>
${defectTable}
<h2>Execution history</h2>${historyTable}
<footer>Generated by TestPilot</footer>
</main></body></html>`;
}
