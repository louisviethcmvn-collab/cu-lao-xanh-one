'use strict';
// Bien phong receives the same household photo reports as Cong an xa.
const fs = require('fs');
const ExcelJS = require('exceljs');

function create({ householdServices, congAn, dayOf, submittedLabel }) {
  const CATS = ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'];
  const dmy = (day) => String(day).split('-').reverse().join('/');

  function all() {
    return congAn.withStatus(householdServices.reportsFor(null)).map((row) => ({
      ...row,
      photoUrls: row.photos.map((_, index) => '/api/bien-phong/household-report-photo/' + row.id + '/' + index),
    }));
  }
  function inPeriod(period) {
    return all().filter((row) => {
      const d = dayOf(row.submittedAt);
      return d >= period.from && d <= period.to;
    });
  }
  function exportRows(period) {
    return inPeriod(period).map((row) => {
      const t = submittedLabel(row.submittedAt).split(' ');
      return {
        ...row,
        whenLabel: t[1] + ' ' + dmy(t[0]),
        photoFiles: row.photos.map((_, index) => {
          const found = householdServices.reportPhotoPath(row.id, index);
          return found ? found.file : null;
        }).filter((file) => file && fs.existsSync(file) && /\.(jpg|jpeg|png)$/i.test(file)),
      };
    });
  }
  function summary(rows) {
    const c = congAn.counts([], rows);
    return 'Tổng số phản ánh: ' + c.reports + ' · ' +
      CATS.map((k) => k + ': ' + (c.byCategory[k] || 0)).join(' · ') + ' · ' +
      congAn.STATUSES.map((k) => k + ': ' + (c.byStatus[k] || 0)).join(' · ');
  }
  async function addExcel(buffer, period) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    const reports = exportRows(period);
    const sheet = book.addWorksheet('Phan anh');
    const widths = [17, 13, 13, 14, 22, 13, 20, 40, 8, 18, 18, 18];
    widths.forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
    sheet.addRow(['Báo cáo biên phòng · Phản ánh hiện trường của chủ hộ · ' + period.label]);
    sheet.mergeCells('A1:L1');
    sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF0A1F3B' } };
    sheet.getRow(1).height = 24;
    sheet.addRow([summary(reports)]);
    sheet.mergeCells('A2:L2');
    const head = sheet.addRow(['Thời điểm gửi', 'Loại phản ánh', 'Trạng thái', 'Mã chủ hộ', 'Chủ hộ', 'Thôn', 'Địa điểm', 'Nội dung', 'Số ảnh', 'Ảnh 1', 'Ảnh 2', 'Ảnh 3']);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } }; });
    for (const row of reports) {
      const added = sheet.addRow([
        row.whenLabel, row.category, row.status, row.householdId, row.householdName,
        row.householdVillage || '', row.location || '', row.note || '', row.photos.length,
      ]);
      added.height = 72;
      added.alignment = { vertical: 'middle', wrapText: true };
      row.photoFiles.slice(0, 3).forEach((file, index) => {
        const imageId = book.addImage({ filename: file, extension: /\.png$/i.test(file) ? 'png' : 'jpeg' });
        sheet.addImage(imageId, { tl: { col: 9 + index, row: added.number - 1 }, ext: { width: 110, height: 88 } });
      });
    }
    sheet.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    return Buffer.from(await book.xlsx.writeBuffer());
  }
  return { all, inPeriod, exportRows, addExcel };
}

// Append photo-report pages to the existing bien phong PDF.
function drawPdf(items, { doc, state, font, ensure, heading, paragraph, body, strong, LEFT, RIGHT, CONTENT_TOP, NAVY, INK }) {
  doc.addPage();
  state.y = CONTENT_TOP;
  heading('Phản ánh hiện trường của chủ hộ');
  const tally = (key, value) => items.filter((item) => item[key] === value).length;
  paragraph('Tổng số phản ánh: ' + items.length + '. Tính theo thời điểm chủ hộ gửi.');
  paragraph(['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'].map((k) => k + ': ' + tally('category', k)).join(' · ') +
    '   |   ' + ['Mới', 'Đang xử lý', 'Đã xử lý'].map((k) => k + ': ' + tally('status', k)).join(' · '));
  if (!items.length) paragraph('Không có phản ánh hiện trường trong kỳ này.');
  const textX = LEFT + 150;
  const textW = RIGHT - textX - 8;
  items.forEach((item, index) => {
    const title = (index + 1) + '. ' + item.category + ' · ' + item.status;
    const lines = [
      'Chủ hộ: ' + item.householdName + ' · ' + item.householdId + (item.householdVillage ? ' · ' + item.householdVillage : ''),
      'Gửi lúc: ' + item.whenLabel,
      ...(item.location ? ['Địa điểm: ' + item.location] : []),
      'Nội dung: ' + (item.note || '(không có nội dung)'),
    ];
    if (item.photos.length > 1) lines.push('Số ảnh: ' + item.photos.length + ' (hiển thị ảnh đầu tiên)');
    font(strong, 10, NAVY);
    const titleH = doc.heightOfString(title, { width: textW });
    font(body, 9, INK);
    const textH = lines.reduce((sum, line) => sum + doc.heightOfString(line, { width: textW }) + 2, 0);
    const h = Math.max(112, titleH + textH + 22);
    ensure(h + 8);
    doc.roundedRect(LEFT, state.y, RIGHT - LEFT, h, 5).stroke('#C9D8DC');
    if (item.photoFiles.length) {
      try { doc.image(item.photoFiles[0], LEFT + 6, state.y + 6, { fit: [136, 100] }); } catch (_) {}
    }
    let y = state.y + 8;
    font(strong, 10, NAVY);
    doc.text(title, textX, y, { width: textW });
    y = doc.y + 3;
    font(body, 9, INK);
    for (const line of lines) {
      doc.text(line, textX, y, { width: textW });
      y = doc.y + 2;
    }
    state.y += h + 8;
  });
}

module.exports = { create, drawPdf };
