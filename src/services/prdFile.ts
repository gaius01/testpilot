// Reads a PRD file into plain text. Word support (JSZip) is loaded on demand.

export const PRD_ACCEPT = '.txt,.md,.markdown,.html,.htm,.docx';

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

const tidy = (s: string) => s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Text of a Word document's word/document.xml: one line per paragraph, list items bulleted. */
export function textFromDocxXml(xml: string): string {
  // An empty paragraph (<w:p/>) is a blank line.
  const body = xml.replace(/<w:p\b([^>]*)\/>/g, '<w:p$1></w:p>');
  const paragraphs = body.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  return tidy(
    paragraphs
      .map((p) => {
        const bullet = /<w:numPr>/.test(p) ? '- ' : '';
        const text = p
          .replace(/<w:tab\/>/g, '\t')
          .replace(/<w:br\/>/g, '\n')
          .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, '\u0000$1\u0001')
          .replace(/<[^>]+>/g, '')
          .replace(/\u0000|\u0001/g, '');
        return bullet + decode(text);
      })
      .join('\n'),
  );
}

/** Readable text of an HTML page (e.g. a PRD saved from Confluence or Notion). */
export function textFromHtml(html: string): string {
  return tidy(
    decode(
      html
        .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
        .replace(/<li\b[^>]*>/gi, '\n- ')
        .replace(/<(br|\/p|\/div|\/h[1-6]|\/tr|\/ul|\/ol)\b[^>]*>/gi, '\n')
        .replace(/<\/t[dh]>/gi, '\t')
        .replace(/<[^>]+>/g, ''),
    ),
  );
}

export async function readPrdFile(file: File): Promise<string> {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'pdf') throw new Error('PDF files can\'t be read here: open the PDF, copy all the text and paste it in');
  if (ext === 'doc') throw new Error('Old .doc files can\'t be read: save it as .docx, or copy the text and paste it in');
  if (ext === 'docx') {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Response(file).arrayBuffer());
    const doc = zip.file('word/document.xml');
    if (!doc) throw new Error('This is not a Word document');
    return textFromDocxXml(await doc.async('string'));
  }
  const text = typeof file.text === 'function' ? await file.text() : await new Response(file).text();
  return ext === 'html' || ext === 'htm' ? textFromHtml(text) : tidy(text.replace(/\r\n?/g, '\n'));
}
