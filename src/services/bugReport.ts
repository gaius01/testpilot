// Styled, self-contained bug report document. Shown in-app, printed to PDF
// with the browser's "Save as PDF", or downloaded as .html to share.
import type { AppData, Defect, Execution, Severity, TestCase } from '../domain/types';
import { escapeHtml as e } from './escape';
import { safeLink } from '../domain/validation';
import { ticketLabel } from '../domain/tickets';

export interface BugReportItem {
  defect: Defect;
  testCase?: TestCase;
  execution?: Execution;
  /** Name of the environment (stage) the defect was found in. */
  environmentName?: string;
  /** The project's QA engineer. */
  qaEngineer?: string;
  /** Image source to embed for image evidence (data URL, or a signed URL when signed in). */
  evidenceSrc?: string;
}

export function bugReportItems(data: AppData, defects: Defect[]): BugReportItem[] {
  return defects.map((defect) => ({
    defect,
    testCase: data.testCases.find((t) => t.id === defect.testCaseId),
    execution: data.executions.find((x) => x.id === defect.executionId),
    environmentName: data.projects.find((p) => p.id === defect.projectId)?.environments.find((e) => e.id === defect.environmentId)?.name,
    qaEngineer: data.projects.find((p) => p.id === defect.projectId)?.qaEngineer,
    evidenceSrc: defect.evidence?.type.startsWith('image/') ? defect.evidence.dataUrl : undefined,
  }));
}

const SEVERITY_COLOUR: Record<Severity, string> = {
  Critical: '#b91c1c',
  Major: '#c2410c',
  Minor: '#a16207',
  Trivial: '#475569',
};

const cls = (s: string) => s.toLowerCase().replace(/\s+/g, '-');
const para = (v: string) => (v.trim() ? `<p>${e(v.trim()).replace(/\n/g, '<br>')}</p>` : '<p class="none">Not provided</p>');

/** Numbered or bulleted lines become a proper list; anything else stays a paragraph. */
function steps(v: string): string {
  const lines = v.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2 && !/^(\d+[.)]|[-*•])\s/.test(lines[0] ?? '')) return para(v);
  return `<ol>${lines.map((l) => `<li>${e(l.replace(/^(\d+[.)]|[-*•])\s*/, ''))}</li>`).join('')}</ol>`;
}

const fmtDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const CSS = `
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{margin:0;background:#eef1f6;color:#1f2937;font:13.5px/1.55 "Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{max-width:820px;margin:28px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,.10)}
.sheet+.sheet{break-before:page}
.hero{position:relative;padding:26px 32px 22px;color:#fff;background:linear-gradient(135deg,#0f2742 0%,#1e3a5f 55%,#2c5282 100%)}
.hero:before{content:"";position:absolute;left:0;top:0;bottom:0;width:7px;background:var(--sev)}
.kicker{display:flex;justify-content:space-between;gap:12px;font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.8}
.bugid{font:600 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em;margin-top:14px;opacity:.9}
h1{margin:6px 0 14px;font-size:22px;line-height:1.3;font-weight:700}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;font-size:12px;font-weight:600;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22)}
.chip b{font-weight:500;opacity:.75}
.chip.ticket{color:#fff;text-decoration:none}
.chip.sev{background:var(--sev);border-color:transparent}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor}
.st-new,.st-open,.st-reopened{color:#fecaca}.st-in-progress{color:#fde68a}.st-fixed,.st-ready-for-retest{color:#bfdbfe}.st-closed{color:#bbf7d0}.st-rejected{color:#e5e7eb}
.meta{display:grid;grid-template-columns:repeat(3,1fr);border-bottom:1px solid #e5e7eb;background:#f8fafc}
.meta div{padding:12px 18px;border-right:1px solid #e5e7eb;border-top:1px solid #e5e7eb;min-width:0}
.meta div:nth-child(3n){border-right:0}.meta div:nth-child(-n+3){border-top:0}
.meta dt{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin:0 0 3px}
.meta dd{margin:0;font-weight:600;color:#0f172a;overflow-wrap:anywhere}
.body{padding:8px 32px 26px}
section{margin-top:20px;break-inside:avoid}
h2{display:flex;align-items:center;gap:10px;margin:0 0 8px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#1e3a5f}
h2 .n{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;background:#1e3a5f;color:#fff;font-size:11px;letter-spacing:0}
p{margin:0}.none{color:#94a3b8;font-style:italic}
ol{margin:0;padding:0;list-style:none;counter-reset:s}
ol li{counter-increment:s;position:relative;padding:7px 10px 7px 40px;border-radius:8px}
ol li:nth-child(odd){background:#f8fafc}
ol li:before{content:counter(s);position:absolute;left:10px;top:7px;width:20px;height:20px;border-radius:50%;background:#e2e8f0;color:#1e3a5f;font:700 11px/20px system-ui;text-align:center}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.box{border-radius:10px;padding:12px 14px;border:1px solid}
.box h3{margin:0 0 6px;font-size:11px;letter-spacing:.1em;text-transform:uppercase}
.exp{background:#f0fdf4;border-color:#bbf7d0}.exp h3{color:#15803d}
.act{background:#fef2f2;border-color:#fecaca}.act h3{color:#b91c1c}
.evidence img{display:block;max-width:100%;max-height:520px;border-radius:10px;border:1px solid #e5e7eb}
.file{display:inline-block;padding:8px 12px;border:1px dashed #cbd5e1;border-radius:8px;color:#334155}
.linked{display:flex;gap:10px;align-items:baseline;padding:10px 14px;border-radius:10px;background:#f1f5f9}
.remarks{list-style:none;margin:0;padding:0}.remarks li{border-left:3px solid #1e3a5f;padding:6px 12px;margin-bottom:8px;background:#f8fafc;border-radius:0 8px 8px 0}.rm{font-size:11.5px;font-weight:600;color:#475569;margin-bottom:2px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600}
footer{display:flex;justify-content:space-between;gap:12px;padding:12px 32px;border-top:1px solid #e5e7eb;color:#94a3b8;font-size:11px}
@media print{body{background:#fff}.sheet{margin:0;max-width:none;border-radius:0;box-shadow:none}}
@media (max-width:640px){.meta{grid-template-columns:1fr 1fr}.compare{grid-template-columns:1fr}.hero,.body{padding-left:20px;padding-right:20px}}
`;

function sheet(item: BugReportItem, projectName: string, generated: string): string {
  const { defect: d, testCase: tc, execution: ex } = item;
  let n = 0;
  const section = (title: string, html: string) => `<section><h2><span class="n">${++n}</span>${e(title)}</h2>${html}</section>`;
  const meta: [string, string][] = [
    ['Module', d.module],
    ['Found in', item.environmentName ?? ''],
    ['Build / device', d.environment],
    ['Reported', fmtDate(d.createdAt)],
    ['QA engineer', item.qaEngineer ?? ''],
    ['Found by', ex?.tester || '—'],
  ];
  const evidence = d.evidence
    ? item.evidenceSrc
      ? `<div class="evidence"><img src="${e(item.evidenceSrc)}" alt="${e(d.evidence.name)}"></div>`
      : `<span class="file">📎 ${e(d.evidence.name)} <small>(attached in TestPilot)</small></span>`
    : '';

  return `<article class="sheet" style="--sev:${SEVERITY_COLOUR[d.severity]}">
<header class="hero">
  <div class="kicker"><span>Bug report</span><span>${e(projectName)}</span></div>
  <div class="bugid">${e(d.bugId)}</div>
  <h1>${e(d.title)}</h1>
  <div class="chips">
    <span class="chip sev"><b>Severity</b>${e(d.severity)}</span>
    <span class="chip"><b>Priority</b>${e(d.priority)}</span>
    <span class="chip st-${cls(d.status)}"><span class="dot"></span>${e(d.status)}</span>
    ${safeLink(d.ticketUrl) ? `<a class="chip ticket" href="${e(safeLink(d.ticketUrl))}" target="_blank" rel="noopener noreferrer"><b>Ticket</b>${e(ticketLabel(d.ticketUrl))} ↗</a>` : ''}
  </div>
</header>
<dl class="meta">${meta.map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v) || '—'}</dd></div>`).join('')}</dl>
<div class="body">
  ${section('Description', para(d.description))}
  ${d.preconditions.trim() ? section('Preconditions', para(d.preconditions)) : ''}
  ${section('Steps to reproduce', steps(d.stepsToReproduce))}
  ${section('Expected vs actual', `<div class="compare"><div class="box exp"><h3>Expected</h3>${para(d.expectedResult)}</div><div class="box act"><h3>Actual</h3>${para(d.actualResult)}</div></div>`)}
  ${evidence ? section('Evidence', evidence) : ''}
  ${d.remarks.length ? section('Remarks', `<ul class="remarks">${d.remarks.map((r) => `<li><div class="rm">${e(r.by)} · ${e(fmtDate(r.at))}${r.context ? ` · ${e(r.context)}` : ''}</div>${para(r.text)}</li>`).join('')}</ul>`) : ''}
  ${tc ? section('Linked test case', `<div class="linked"><span class="mono">${e(tc.caseId)}</span><span>${e(tc.scenario)}${ex ? ` · failed on ${e(fmtDate(ex.executedOn))}` : ''}</span></div>`) : ''}
</div>
<footer><span>${e(d.bugId)} · ${e(projectName)}${item.qaEngineer ? ` · QA engineer: ${e(item.qaEngineer)}` : ''}</span><span>Generated by TestPilot · ${e(generated)}</span></footer>
</article>`;
}

export function generateBugReportHtml(items: BugReportItem[], projectName: string, now: Date = new Date()): string {
  const generated = now.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const title = items.length === 1 ? `${items[0].defect.bugId} – ${items[0].defect.title}` : `${projectName} – ${items.length} bug reports`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(title)}</title><style>${CSS}</style></head>
<body>${items.map((i) => sheet(i, projectName, generated)).join('\n')}</body></html>`;
}

export const bugReportFileName = (items: BugReportItem[], projectName: string) =>
  `${(items.length === 1 ? items[0].defect.bugId : `${projectName}_bug-reports`).replace(/[^A-Za-z0-9._-]+/g, '_')}`;
