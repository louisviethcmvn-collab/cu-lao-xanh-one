'use strict';
// Công an xã portal (local review): reads the same household stay declarations and
// photo reports that household heads submit. Adds report status and period exports.
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const DATA = path.join(__dirname, 'data');
const STATUS_FILE = path.join(DATA, 'household-report-status.json');
const STATUSES = ['Mới', 'Đang xử lý', 'Đã xử lý'];

function readStatuses() {
  if (!fs.existsSync(STATUS_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function statusOf(reportId) {
  const entry = readStatuses()[reportId];
  return entry && STATUSES.includes(entry.status) ? entry.status : 'Mới';
}

function setStatus(reportId, status) {
  if (!STATUSES.includes(status)) return { error: 'bad-status' };
  const all = readStatuses();
  all[reportId] = { status, updatedAt: new Date().toISOString() };
  const tmp = STATUS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2));
  fs.renameSync(tmp, STATUS_FILE);
  return { ok: true, status, updatedAt: all[reportId].updatedAt };
}

function withStatus(rows) {
  const all = readStatuses();
  return rows.map((row) => {
    const entry = all[row.id];
    const known = entry && STATUSES.includes(entry.status);
    return { ...row, status: known ? entry.status : 'Mới', statusUpdatedAt: known ? entry.updatedAt : null };
  });
}

function dmy(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(day || '');
}

function docLabel(row) {
  return row.documentType === 'passport' ? 'Hộ chiếu ' + row.idNumber + (row.nationality ? ' (' + row.nationality + ')' : '') : 'CCCD ' + row.idNumber;
}

function counts(stays, reports) {
  const byCategory = {};
  const byStatus = {};
  for (const r of reports) {
    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  }
  const households = new Set([...stays, ...reports].map((r) => r.householdId));
  return {
    stays: stays.length,
    reports: reports.length,
    households: households.size,
    byCategory,
    byStatus,
  };
}

async function buildExcel({ period, stays, reports, whenLabel, logo }) {
  const book = new ExcelJS.Workbook();
  book.creator = 'CLX ONE';
  const header = (sheet, title, lastCol) => {
    sheet.spliceRows(1, 0, [], [], []);
    sheet.getRow(1).height = 24;
    sheet.getRow(2).height = 18;
    sheet.getRow(3).height = 8;
    if (logo && fs.existsSync(logo)) {
      const imageId = book.addImage({ filename: logo, extension: 'png' });
      sheet.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 48, height: 48 } });
    }
    sheet.mergeCells('C1:' + lastCol + '1');
    sheet.getCell('C1').value = 'Công an xã Nhơn Châu';
    sheet.getCell('C1').font = { bold: true, size: 16, color: { argb: 'FF0A1F3B' } };
    sheet.mergeCells('C2:' + lastCol + '2');
    sheet.getCell('C2').value = title + ' · ' + period.label + ' (theo thời điểm chủ hộ gửi)';
    sheet.getCell('C2').font = { size: 10, color: { argb: 'FF1F3048' } };
    sheet.pageSetup.orientation = 'landscape';
    sheet.pageSetup.paperSize = 9;
    sheet.pageSetup.fitToPage = true;
    sheet.pageSetup.fitToWidth = 1;
    sheet.pageSetup.fitToHeight = 0;
  };
  const styleHead = (sheet) => {
    const row = sheet.getRow(4);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } }; });
    row.alignment = { vertical: 'middle', wrapText: true };
  };

  const c = counts(stays, reports);
  const sum = book.addWorksheet('Tong hop');
  sum.columns = [{ width: 34 }, { width: 14 }];
  sum.addRow(['Chỉ tiêu', 'Số lượng']);
  sum.addRow(['Khai báo lưu trú', c.stays]);
  sum.addRow(['Phản ánh hiện trường', c.reports]);
  sum.addRow(['Số hộ có gửi thông tin', c.households]);
  for (const cat of ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác']) sum.addRow(['Phản ánh · ' + cat, c.byCategory[cat] || 0]);
  for (const st of STATUSES) sum.addRow(['Phản ánh · ' + st, c.byStatus[st] || 0]);
  header(sum, 'Báo cáo tổng hợp', 'D');
  styleHead(sum);

  const s1 = book.addWorksheet('Luu tru');
  s1.columns = [
    { header: 'Thời điểm gửi', key: 'submitted', width: 17 },
    { header: 'Mã chủ hộ', key: 'hid', width: 14 },
    { header: 'Chủ hộ', key: 'hname', width: 22 },
    { header: 'Thôn', key: 'village', width: 13 },
    { header: 'Người lưu trú', key: 'name', width: 22 },
    { header: 'Giấy tờ', key: 'doc', width: 22 },
    { header: 'Ngày sinh', key: 'birth', width: 12 },
    { header: 'Giới tính', key: 'gender', width: 9 },
    { header: 'Điện thoại', key: 'phone', width: 13 },
    { header: 'Quan hệ', key: 'relation', width: 11 },
    { header: 'Ngày đến', key: 'arrival', width: 12 },
    { header: 'Ngày đi', key: 'departure', width: 12 },
    { header: 'Số ngày', key: 'days', width: 8 },
    { header: 'Ghi chú', key: 'note', width: 24 },
  ];
  for (const r of stays) {
    s1.addRow({
      submitted: whenLabel(r.submittedAt), hid: r.householdId, hname: r.householdName, village: r.householdVillage,
      name: r.fullName, doc: docLabel(r), birth: dmy(r.dateOfBirth), gender: r.gender, phone: r.phone,
      relation: r.relation || '', arrival: dmy(r.arrival), departure: dmy(r.departure), days: r.stayDays, note: r.note || '',
    });
  }
  header(s1, 'Khai báo lưu trú của chủ hộ', 'N');
  styleHead(s1);

  const s2 = book.addWorksheet('Phan anh');
  s2.columns = [
    { header: 'Thời điểm gửi', key: 'submitted', width: 17 },
    { header: 'Loại phản ánh', key: 'category', width: 13 },
    { header: 'Trạng thái', key: 'status', width: 12 },
    { header: 'Mã chủ hộ', key: 'hid', width: 14 },
    { header: 'Chủ hộ', key: 'hname', width: 22 },
    { header: 'Thôn', key: 'village', width: 13 },
    { header: 'Địa điểm', key: 'location', width: 20 },
    { header: 'Nội dung', key: 'note', width: 36 },
    { header: 'Số ảnh', key: 'photos', width: 8 },
  ];
  for (const r of reports) {
    s2.addRow({
      submitted: whenLabel(r.submittedAt), category: r.category, status: r.status, hid: r.householdId,
      hname: r.householdName, village: r.householdVillage, location: r.location || '', note: r.note || '', photos: (r.photos || []).length,
    });
  }
  header(s2, 'Phản ánh hiện trường của chủ hộ', 'I');
  styleHead(s2);
  for (const sheet of [sum, s1, s2]) {
    sheet.eachRow((row, n) => { if (n > 4) row.alignment = { vertical: 'middle', wrapText: true }; });
  }
  return book.xlsx.writeBuffer();
}

function buildPdf({ period, stays, reports, whenLabel, logo, fontRegular, fontSemi, photoPath }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const hasFonts = fontRegular && fs.existsSync(fontRegular) && fontSemi && fs.existsSync(fontSemi);
    if (hasFonts) { doc.registerFont('Body', fontRegular); doc.registerFont('Strong', fontSemi); }
    const BODY = hasFonts ? 'Body' : 'Helvetica';
    const STRONG = hasFonts ? 'Strong' : 'Helvetica-Bold';
    const INK = '#0A1F3B';
    const left = 32;
    const width = doc.page.width - 64;
    const bottom = doc.page.height - 40;

    const head = (title) => {
      if (logo && fs.existsSync(logo)) doc.image(logo, left, 24, { width: 40, height: 40 });
      doc.font(STRONG).fontSize(15).fillColor(INK).text('CÔNG AN XÃ NHƠN CHÂU', left + 50, 26);
      doc.font(BODY).fontSize(10).fillColor('#1F3048').text(title + ' · ' + period.label + ' (theo thời điểm chủ hộ gửi)', left + 50, 46);
      doc.moveTo(left, 70).lineTo(left + width, 70).strokeColor('#0F4C5C').lineWidth(1.2).stroke();
      doc.y = 80;
    };
    const table = (columns, rows, drawCell) => {
      const total = columns.reduce((s, c) => s + c.w, 0);
      const scale = width / total;
      const cols = columns.map((c) => ({ ...c, w: c.w * scale }));
      const headerRow = () => {
        const y = doc.y;
        doc.rect(left, y, width, 18).fill('#0F4C5C');
        let x = left;
        doc.font(STRONG).fontSize(8.5).fillColor('#FFFFFF');
        for (const c of cols) { doc.text(c.label, x + 3, y + 5, { width: c.w - 6, lineBreak: false }); x += c.w; }
        doc.y = y + 18;
      };
      headerRow();
      if (!rows.length) {
        doc.font(BODY).fontSize(9).fillColor('#555555').text('Không có dữ liệu trong kỳ này.', left + 3, doc.y + 6);
        doc.y += 20;
        return;
      }
      rows.forEach((row, index) => {
        doc.font(BODY).fontSize(8.5);
        const texts = cols.map((c) => String(c.value ? c.value(row, index) : ''));
        const textH = Math.max(...cols.map((c, i) => (c.photo ? 0 : doc.heightOfString(texts[i], { width: c.w - 6 }))));
        const rowH = Math.max(20, textH + 8, cols.some((c) => c.photo) ? 58 : 0);
        if (doc.y + rowH > bottom) { doc.addPage(); head('Báo cáo lưu trú và phản ánh hiện trường'); headerRow(); }
        const y = doc.y;
        if (index % 2 === 1) doc.rect(left, y, width, rowH).fill('#F1F6F7');
        let x = left;
        cols.forEach((c, i) => {
          if (c.photo) {
            const files = (row.photos || []).map((_, pi) => photoPath(row.id, pi)).filter((f) => f && fs.existsSync(f)).slice(0, 2);
            files.forEach((f, fi) => { try { doc.image(f, x + 3 + fi * 50, y + 4, { fit: [46, 50] }); } catch (_) {} });
            if (!files.length) doc.font(BODY).fontSize(8).fillColor('#777777').text('—', x + 3, y + 5);
          } else {
            doc.font(BODY).fontSize(8.5).fillColor(INK).text(texts[i], x + 3, y + 4, { width: c.w - 6 });
          }
          x += c.w;
        });
        doc.y = y + rowH;
      });
    };

    head('Báo cáo lưu trú và phản ánh hiện trường');
    const c = counts(stays, reports);
    const boxes = [
      ['Khai báo lưu trú', c.stays],
      ['Phản ánh hiện trường', c.reports],
      ['Số hộ có gửi thông tin', c.households],
      ['Phản ánh mới', c.byStatus['Mới'] || 0],
      ['Đang xử lý', c.byStatus['Đang xử lý'] || 0],
      ['Đã xử lý', c.byStatus['Đã xử lý'] || 0],
    ];
    const bw = (width - 5 * 10) / 6;
    const boxTop = doc.y;
    boxes.forEach(([label, value], i) => {
      const x = left + i * (bw + 10);
      doc.roundedRect(x, boxTop, bw, 46, 6).fillAndStroke('#F1F6F7', '#C9D8DC');
      doc.font(STRONG).fontSize(18).fillColor('#0F4C5C').text(String(value), x + 8, boxTop + 5, { width: bw - 16, lineBreak: false });
      doc.font(BODY).fontSize(8.5).fillColor('#1F3048').text(label, x + 8, boxTop + 28, { width: bw - 16, lineBreak: false });
    });
    doc.y = boxTop + 58;
    doc.font(BODY).fontSize(9).fillColor(INK).text('Phản ánh theo loại: ' + ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'].map((k) => k + ' ' + (c.byCategory[k] || 0)).join(' · '), left, doc.y);
    doc.y += 18;

    doc.font(STRONG).fontSize(12).fillColor(INK).text('Khai báo lưu trú của chủ hộ', left, doc.y);
    doc.y += 6;
    table([
      { label: 'STT', w: 26, value: (_, i) => i + 1 },
      { label: 'Gửi lúc', w: 70, value: (r) => whenLabel(r.submittedAt) },
      { label: 'Chủ hộ', w: 120, value: (r) => r.householdName + '\n' + r.householdId + (r.householdVillage ? ' · ' + r.householdVillage : '') },
      { label: 'Người lưu trú', w: 110, value: (r) => r.fullName },
      { label: 'Giấy tờ', w: 100, value: (r) => docLabel(r) },
      { label: 'Ngày sinh', w: 58, value: (r) => dmy(r.dateOfBirth) },
      { label: 'Giới tính', w: 42, value: (r) => r.gender },
      { label: 'Điện thoại', w: 66, value: (r) => r.phone },
      { label: 'Quan hệ', w: 50, value: (r) => r.relation || '' },
      { label: 'Lưu trú', w: 90, value: (r) => dmy(r.arrival) + ' – ' + dmy(r.departure) + '\n' + r.stayDays + ' ngày' },
      { label: 'Ghi chú', w: 80, value: (r) => r.note || '' },
    ], stays);

    doc.addPage();
    head('Báo cáo lưu trú và phản ánh hiện trường');
    doc.font(STRONG).fontSize(12).fillColor(INK).text('Phản ánh hiện trường của chủ hộ', left, doc.y);
    doc.y += 6;
    table([
      { label: 'STT', w: 26, value: (_, i) => i + 1 },
      { label: 'Gửi lúc', w: 70, value: (r) => whenLabel(r.submittedAt) },
      { label: 'Loại', w: 60, value: (r) => r.category },
      { label: 'Trạng thái', w: 62, value: (r) => r.status },
      { label: 'Chủ hộ', w: 130, value: (r) => r.householdName + '\n' + r.householdId + (r.householdVillage ? ' · ' + r.householdVillage : '') },
      { label: 'Địa điểm', w: 100, value: (r) => r.location || '' },
      { label: 'Nội dung', w: 200, value: (r) => r.note || '' },
      { label: 'Hình ảnh', w: 110, photo: true },
    ], reports);

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font(BODY).fontSize(8).fillColor('#555555').text('Trang ' + (i + 1) + '/' + range.count, left, doc.page.height - 28, { width, align: 'right', lineBreak: false });
      doc.page.margins.bottom = savedBottom;
    }
    doc.end();
  });
}

module.exports = { STATUSES, statusOf, setStatus, withStatus, counts, buildExcel, buildPdf };
