import { Workbook, Worksheet } from 'exceljs';

/** Number format used for every date column in the exported workbooks. */
export const EXCEL_DATE_FORMAT = 'dd/mm/yyyy hh:mm';

/** Number format used for decimal amounts. */
export const EXCEL_NUMBER_FORMAT = '#,##0.00';

export interface ExcelColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
}

export interface ExcelExportOptions {
  sheetName: string;
  columns: ExcelColumn[];
  rows: Record<string, unknown>[];
}

export interface ExcelGroupedRow {
  row: Record<string, unknown>;
  children?: Record<string, unknown>[];
}

export interface ExcelGroupedExportOptions {
  sheetName: string;
  columns: ExcelColumn[];
  groups: ExcelGroupedRow[];
}

/**
 * Builds a styled single-sheet .xlsx workbook and returns it as a Buffer.
 *
 * Shared by every "export to Excel" endpoint so headers, column widths,
 * numeric/date formats, frozen header and auto-filter stay consistent.
 */
export async function buildExcelBuffer({
  sheetName,
  columns,
  rows,
}: ExcelExportOptions): Promise<Buffer> {
  const workbook = new Workbook();
  workbook.creator = 'SmartStock';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = columns.map(({ header, key, width }) => ({
    header,
    key,
    width,
  }));
  sheet.addRows(rows);

  styleSheet(sheet, columns);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/**
 * Builds a styled single-sheet .xlsx workbook with collapsible Excel row
 * grouping (`outlineLevel = 1` on each child row, summary row above).
 */
export async function buildGroupedExcelBuffer({
  sheetName,
  columns,
  groups,
}: ExcelGroupedExportOptions): Promise<Buffer> {
  const workbook = new Workbook();
  workbook.creator = 'SmartStock';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  // Put the +/- collapse button on the parent row above its grouped children.
  sheet.properties.outlineProperties = {
    summaryBelow: false,
    summaryRight: false,
  };

  sheet.columns = columns.map(({ header, key, width }) => ({
    header,
    key,
    width,
  }));

  const parentRowNumbers = new Set<number>();

  for (const group of groups) {
    const parentRow = sheet.addRow(group.row);
    parentRowNumbers.add(parentRow.number);

    for (const child of group.children ?? []) {
      const childRow = sheet.addRow(child);
      childRow.outlineLevel = 1;
    }
  }

  styleSheet(sheet, columns);

  for (const rowNumber of parentRowNumbers) {
    const parentRow = sheet.getRow(rowNumber);
    parentRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F6FA' },
      };
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function styleSheet(sheet: Worksheet, columns: ExcelColumn[]): void {
  const headerRow = sheet.getRow(1);
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1F4E78' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FF808080' } },
    };
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: sheet.columnCount },
  };

  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { vertical: 'middle' };
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFE0E0E0' } },
      };
    });
  });

  for (const column of columns) {
    if (column.numFmt) {
      sheet.getColumn(column.key).numFmt = column.numFmt;
    }
  }
}
