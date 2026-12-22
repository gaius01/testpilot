import { useMemo, useRef, useState, type ReactNode } from 'react';
import { buildReport, textSummary } from '../../domain/report';
import { todayIso } from '../../domain/ids';
import { CSV_MIME, buildTestCasesCsv, safeFileName } from '../../services/csvExport';
import { EXECUTION_STATUSES, RUN_STATUSES, type RunStatus } from '../../domain/types';
import { sampleData } from '../../data/sample';
import { useStore } from '../store';
import { PastEnvBanner } from '../Pipeline';
import { Badge, ConfirmDelete, Empty, FilterSelect, downloadBlob } from '../components';

export function Reports() {
  const { data, projectId, notify, importJson, replaceAll, account, viewEnvId } = useStore();
  const cloud = account?.kind === 'cloud';
  const report = useMemo(() => buildReport(data, projectId, undefined, viewEnvId), [data, projectId, viewEnvId]);
  const envTag = report.environment.name.replace(/[^A-Za-z0-9._-]+/g, '_');
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyModule, setHistoryModule] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const s = report.summary;
  const summaryText = textSummary(report);

  const runExport = async (kind: 'cases' | 'results') => {
    setBusy(kind);
    try {
      // Loaded on demand so ExcelJS isn't part of the initial bundle.
      const x = await import('../../services/excelExport');
      const wb = kind === 'cases' ? x.buildTestCasesWorkbook(data, projectId) : x.buildExecutionWorkbook(data, projectId, undefined, viewEnvId);
      const bytes = await x.workbookToBytes(wb);
      const name = `${x.safeFileName(report.project.name)}_${kind === 'cases' ? 'test-cases' : `execution-results_${envTag}`}_${todayIso()}.xlsx`;
      downloadBlob(bytes as BlobPart, name, x.XLSX_MIME);
      notify(`Exported ${name}`);
    } catch (err) {
      notify(`Export failed: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportCasesCsv = () => {
    const csv = buildTestCasesCsv(data, projectId);
    const name = `${safeFileName(report.project.name)}_test-cases_${todayIso()}.csv`;
    downloadBlob(csv, name, CSV_MIME);
    notify(`Exported ${name}`);
  };

  const htmlReport = async () => {
    const { generateHtmlReport } = await import('../../services/htmlReport');
    return generateHtmlReport(data, projectId, undefined, viewEnvId);
  };

  const history = report.history.filter(
    (h) => (!historyStatus || h.execution.status === historyStatus) && (!historyModule || h.testCase?.module === historyModule),
  );
  const modules = [...new Set(report.allCases.map((c) => c.module))].sort();
  const counts: Record<RunStatus, number> = { Passed: s.passed, Failed: s.failed, Blocked: s.blocked, 'Not Executed': s.notExecuted };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="muted">Exports and summaries for {report.project.name} · results from <b className="env-tag">{report.environment.name}</b> (change it under “Viewing results from” in the sidebar)</p>
        </div>
      </header>

      <PastEnvBanner />
      <div className="grid-2">
        <section className="panel">
          <h2>Exports</h2>
          <div className="export-list">
            <ExportRow title="Test cases" desc={`All ${report.allCases.length} test case definitions with every field.`}>
              <button className="btn" disabled={busy !== null} onClick={() => runExport('cases')}>{busy === 'cases' ? 'Exporting…' : 'Export .xlsx'}</button>
              <button className="btn" onClick={exportCasesCsv}>Export .csv</button>
            </ExportRow>
            <ExportRow title="Execution results (Excel)" desc="Summary, latest result per case, full run history and defects – one sheet each.">
              <button className="btn" disabled={busy !== null} onClick={() => runExport('results')}>{busy === 'results' ? 'Exporting…' : 'Export .xlsx'}</button>
            </ExportRow>
            <ExportRow title="HTML test report" desc="Readable, printable report grouped by execution status.">
              <button className="btn" onClick={async () => setPreview(await htmlReport())}>Preview</button>
              <button className="btn" onClick={async () => downloadBlob(await htmlReport(), `${report.project.name.replace(/[^A-Za-z0-9._-]+/g, '_')}_report_${envTag}_${todayIso()}.html`, 'text/html')}>Download .html</button>
            </ExportRow>
          </div>
        </section>

        <section className="panel">
          <h2>Execution summary</h2>
          <table className="table compact summary-table">
            <tbody>
              <tr><th>Test cases in scope</th><td className="n">{s.total}</td></tr>
              <tr><th>Executed</th><td className="n">{s.executed} <span className="muted">({s.progress}%)</span></td></tr>
              {RUN_STATUSES.map((r) => <tr key={r}><th><Badge value={r} /></th><td className="n">{counts[r]}</td></tr>)}
              <tr><th>Pass rate (passed ÷ executed)</th><td className="n">{s.passRate}%</td></tr>
              <tr><th>Defects raised / open</th><td className="n">{s.defects} / {s.openDefects}</td></tr>
            </tbody>
          </table>
          <button className="btn ghost small" onClick={() => navigator.clipboard?.writeText(summaryText).then(() => notify('Summary copied to clipboard'), () => notify('Could not access the clipboard', 'error'))}>
            Copy summary as text
          </button>
        </section>
      </div>

      <section className="panel">
        <h2>Execution history</h2>
        <div className="filters inline">
          <FilterSelect label="Status" value={historyStatus} options={EXECUTION_STATUSES} onChange={setHistoryStatus} />
          <FilterSelect label="Module" value={historyModule} options={modules} onChange={setHistoryModule} />
        </div>
        {history.length === 0 ? <Empty title="No execution runs recorded">{report.history.length ? 'No runs match these filters.' : 'Record results on the Test Execution page.'}</Empty> : (
          <div className="table-wrap">
            <table className="table compact">
              <thead><tr><th>Date</th><th>Test case</th><th>Scenario</th><th>Status</th><th>Actual result</th><th>Tester</th></tr></thead>
              <tbody>
                {history.map(({ execution: e, testCase: tc }) => (
                  <tr key={e.id}>
                    <td>{e.executedOn}</td>
                    <td className="mono">{tc?.caseId}</td>
                    <td className="wrap">{tc?.scenario}</td>
                    <td><Badge value={e.status} /></td>
                    <td className="wrap">{e.actualResult}</td>
                    <td>{e.tester}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Data backup</h2>
        <p className="muted">
          {cloud
            ? 'Your data is saved to your TestPilot account. Download a backup to keep an offline copy, or restore one to replace everything in your account.'
            : 'All data lives in this browser’s local storage. Download a backup to move it to another machine or keep a copy.'}
        </p>
        <div className="actions">
          <button className="btn" onClick={() => downloadBlob(JSON.stringify(data, null, 2), `testpilot-backup_${todayIso()}.json`, 'application/json')}>Download backup (.json)</button>
          <button className="btn" onClick={() => fileInput.current?.click()}>Restore from backup…</button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const err = importJson(await f.text());
              if (err) notify(err, 'error');
            }}
          />
          <ConfirmDelete
            label={cloud ? 'Replace with sample data' : 'Reset to sample data'}
            what={cloud ? 'ALL data in your account and load the sample project' : 'ALL current data and reload the sample project'}
            onConfirm={() => replaceAll(sampleData(), 'Sample data loaded')}
          />
        </div>
      </section>

      {preview && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setPreview(null)}>
          <div className="modal modal-xl" role="dialog" aria-modal="true" aria-label="HTML report preview">
            <header className="modal-head">
              <h2>HTML report preview</h2>
              <button className="icon-btn" onClick={() => setPreview(null)} aria-label="Close">×</button>
            </header>
            <iframe title="Report preview" className="report-frame" srcDoc={preview} sandbox="" />
          </div>
        </div>
      )}
    </div>
  );
}

function ExportRow({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="export-row">
      <div>
        <strong>{title}</strong>
        <div className="muted small">{desc}</div>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
