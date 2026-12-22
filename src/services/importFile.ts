// Reads an uploaded file into raw rows. Excel support is loaded on demand,
// so ExcelJS stays out of the initial bundle.
import { parseDelimited, rowsFromJson, rowsFromTable, rowsFromText, type RawRow } from '../domain/importCases';

export const IMPORT_ACCEPT = '.csv,.tsv,.txt,.json,.xlsx';

/** Rows of the first worksheet (or the one named "Test Cases"), read as displayed text. */
export async function rowsFromXlsx(buffer: ArrayBuffer): Promise<RawRow[]> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === 'test cases') ?? wb.worksheets[0];
  if (!ws) return [];
  const table: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(row.getCell(c).text ?? '');
    table.push(cells);
  });
  return rowsFromTable(table);
}

const readText = (file: File) =>
  typeof file.text === 'function' ? file.text() : new Response(file).text();
const readBuffer = (file: File) =>
  typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : new Response(file).arrayBuffer();

export async function readImportFile(file: File): Promise<RawRow[]> {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'xlsx') return rowsFromXlsx(await readBuffer(file));
  if (ext === 'xls') throw new Error('Old .xls files are not supported: save the file as .xlsx or .csv');
  const content = await readText(file);
  if (ext === 'json') return rowsFromJson(content);
  if (ext === 'csv') return rowsFromTable(parseDelimited(content));
  if (ext === 'tsv') return rowsFromTable(parseDelimited(content, '\t'));
  return rowsFromText(content);
}
