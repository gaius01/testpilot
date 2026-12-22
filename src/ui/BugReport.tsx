import { useEffect, useMemo, useState } from 'react';
import type { Defect } from '../domain/types';
import { bugReportFileName, bugReportItems, generateBugReportHtml } from '../services/bugReport';
import { Modal, downloadBlob } from './components';
import { useStore } from './store';

/** Prints an HTML document through a hidden frame, so the browser offers "Save as PDF". */
export function printHtml(html: string) {
  let frame = document.getElementById('tp-print-frame') as HTMLIFrameElement | null;
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'tp-print-frame';
    frame.title = 'Print';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
  }
  frame.onload = () => {
    const w = frame!.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };
  frame.srcdoc = html;
}

/**
 * Styled bug report for one or more defects. Editing goes through the defect
 * form, so the report and the stored defect never disagree.
 */
export function BugReport({ defectIds, onClose, onEdit }: { defectIds: string[]; onClose: () => void; onEdit?: (d: Defect) => void }) {
  const { data, project, evidenceImage } = useStore();
  const key = defectIds.join(',');
  const defects = useMemo(
    () => key.split(',').map((id) => data.defects.find((d) => d.id === id)).filter((d): d is Defect => !!d),
    [data, key],
  );
  const [html, setHtml] = useState<string | null>(null);
  const projectName = project?.name ?? '';

  useEffect(() => {
    let live = true;
    (async () => {
      const items = bugReportItems(data, defects);
      // Signed-in evidence lives in private storage: fetch it so it can be embedded.
      await Promise.all(items.map(async (item) => {
        const ev = item.defect.evidence;
        if (ev && !item.evidenceSrc) item.evidenceSrc = await evidenceImage(ev);
      }));
      if (live) setHtml(generateBugReportHtml(items, projectName));
    })();
    return () => { live = false; };
  }, [data, defects, projectName, evidenceImage]);

  const single = defects.length === 1 ? defects[0] : undefined;
  const fileName = bugReportFileName(bugReportItems(data, defects), projectName);

  return (
    <Modal
      title={single ? `Bug report · ${single.bugId}` : `Bug reports · ${defects.length} defects`}
      onClose={onClose}
      size="xl"
      footer={
        <>
          {single && onEdit && <button className="btn" onClick={() => onEdit(single)}>Edit details</button>}
          <span className="spacer" />
          <button className="btn" disabled={!html} onClick={() => html && downloadBlob(html, `${fileName}.html`, 'text/html')}>Download .html</button>
          <button className="btn primary" disabled={!html} onClick={() => html && printHtml(html)}>Save as PDF</button>
        </>
      }
    >
      {html ? <iframe title="Bug report preview" className="report-frame" srcDoc={html} sandbox="" /> : <p className="muted" style={{ padding: 18 }}>Preparing report…</p>}
    </Modal>
  );
}
