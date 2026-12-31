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


const TOURIST_AGE_GROUPS = ['Dưới 16', '16–25', '26–40', '41–60', 'Trên 60', 'Chưa rõ'];

function touristAgeGroup(age) {
  if (age == null || !Number.isFinite(Number(age))) return 'Chưa rõ';
  const n = Number(age);
  if (n < 16) return 'Dưới 16';
  if (n <= 25) return '16–25';
  if (n <= 40) return '26–40';
  if (n <= 60) return '41–60';
  return 'Trên 60';
}

function touristOrigin(row) {
  if (row.documentType === 'passport') return row.nationality || 'Chưa rõ';
  return row.province || row.nationality || 'Chưa rõ';
}

function touristCounts(tourists) {
  const byOrigin = {};
  const byGender = { Nam: 0, Nữ: 0 };
  const byAge = {};
  for (const row of tourists || []) {
    const origin = touristOrigin(row);
    byOrigin[origin] = (byOrigin[origin] || 0) + 1;
    if (row.gender === 'Nam' || row.gender === 'Nữ') byGender[row.gender] += 1;
    const band = touristAgeGroup(row.age);
    byAge[band] = (byAge[band] || 0) + 1;
  }
  const ages = {};
  for (const label of TOURIST_AGE_GROUPS) {
    if (label === 'Dưới 16' || label === 'Chưa rõ') {
      if (byAge[label]) ages[label] = byAge[label];
    } else ages[label] = byAge[label] || 0;
  }
  return { tourists: (tourists || []).length, byOrigin, byGender, byAge: ages };
}

function touristStayText(row) {
  if (row.departedAt) return 'Đã rời đảo' + (row.departureLabel ? ' · ' + row.departureLabel : '');
  if (row.arrivedAt || row.checkedIn) return 'Đã vào đảo' + ((row.arrivalLabel || row.checkedInLabel) ? ' · ' + (row.arrivalLabel || row.checkedInLabel) : '');
  return 'Chưa ghi giờ vào';
}

function counts(stays, reports, tourists = []) {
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
    ...touristCounts(tourists),
  };
}

async function buildExcel({ period, stays, reports, tourists = [], whenLabel, logo }) {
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

  const c = counts(stays, reports, tourists);
  const sum = book.addWorksheet('Tong hop');
  sum.columns = [{ width: 34 }, { width: 14 }];
  sum.addRow(['Chỉ tiêu', 'Số lượng']);
  sum.addRow(['Khai báo lưu trú', c.stays]);
  sum.addRow(['Phản ánh hiện trường', c.reports]);
  sum.addRow(['Số hộ có gửi thông tin', c.households]);
  sum.addRow(['Khách du lịch', c.tourists]);
  sum.addRow(['Khách du lịch · Nam', c.byGender.Nam || 0]);
  sum.addRow(['Khách du lịch · Nữ', c.byGender.Nữ || 0]);
  for (const [label, value] of Object.entries(c.byAge || {})) sum.addRow(['Khách du lịch · tuổi ' + label, value]);
  for (const [label, value] of Object.entries(c.byOrigin || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))) {
    sum.addRow(['Khách du lịch · ' + label, value]);
  }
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

  const s3 = book.addWorksheet('Khach du lich');
  s3.columns = [
    { header: 'Thời điểm nhận', key: 'received', width: 17 },
    { header: 'Mã khai báo', key: 'id', width: 18 },
    { header: 'Họ và tên', key: 'name', width: 24 },
    { header: 'Giấy tờ', key: 'doc', width: 24 },
    { header: 'Ngày sinh', key: 'birth', width: 12 },
    { header: 'Tuổi', key: 'age', width: 8 },
    { header: 'Giới tính', key: 'gender', width: 9 },
    { header: 'Tỉnh / quốc tịch', key: 'origin', width: 22 },
    { header: 'Điện thoại', key: 'phone', width: 13 },
    { header: 'Địa chỉ', key: 'address', width: 28 },
    { header: 'Ngày đến', key: 'arrival', width: 12 },
    { header: 'Ngày rời', key: 'departure', width: 12 },
    { header: 'Vào / ra đảo', key: 'stay', width: 28 },
  ];
  for (const r of tourists) {
    s3.addRow({
      received: whenLabel(r.receivedAt || r.savedAt),
      id: r.id,
      name: r.fullName,
      doc: docLabel(r),
      birth: dmy(r.dateOfBirth),
      age: r.age == null ? '' : r.age,
      gender: r.gender,
      origin: touristOrigin(r),
      phone: r.phone,
      address: r.address || '',
      arrival: dmy(r.arrival),
      departure: dmy(r.departure),
      stay: touristStayText(r),
    });
  }
  header(s3, 'Khai báo khách du lịch', 'M');
  styleHead(s3);
  for (const sheet of [sum, s1, s2, s3]) {
    sheet.eachRow((row, n) => { if (n > 4) row.alignment = { vertical: 'middle', wrapText: true }; });
  }
  return book.xlsx.writeBuffer();
}

function buildPdf({ period, stays, reports, tourists = [], whenLabel, logo, fontRegular, fontSemi, photoPath }) {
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
    const c = counts(stays, reports, tourists);
    const boxes = [
      ['Khai báo lưu trú', c.stays],
      ['Phản ánh hiện trường', c.reports],
      ['Số hộ có gửi thông tin', c.households],
      ['Phản ánh mới', c.byStatus['Mới'] || 0],
      ['Đang xử lý', c.byStatus['Đang xử lý'] || 0],
      ['Đã xử lý', c.byStatus['Đã xử lý'] || 0],
      ['Khách du lịch', c.tourists || 0],
    ];
    const bw = (width - 6 * 10) / 7;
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

    doc.addPage();
    head('Báo cáo lưu trú, phản ánh và khách du lịch');
    doc.font(STRONG).fontSize(12).fillColor(INK).text('Khai báo khách du lịch', left, doc.y);
    doc.y += 6;
    doc.font(BODY).fontSize(9).fillColor(INK).text(
      'Tổng khách du lịch: ' + (c.tourists || 0) + ' · Nam ' + (c.byGender.Nam || 0) + ' · Nữ ' + (c.byGender.Nữ || 0),
      left,
      doc.y,
    );
    doc.y += 14;
    const ageLine = Object.entries(c.byAge || {}).map(([label, value]) => label + ' ' + value).join(' · ');
    doc.font(BODY).fontSize(9).fillColor(INK).text('Độ tuổi: ' + (ageLine || 'không có'), left, doc.y);
    doc.y += 14;
    const originLine = Object.entries(c.byOrigin || {}).sort((a, b) => b[1] - a[1]).map(([label, value]) => label + ' ' + value).join(' · ');
    doc.font(BODY).fontSize(9).fillColor(INK).text('Tỉnh / quốc tịch: ' + (originLine || 'không có'), left, doc.y, { width });
    doc.y += 20;
    table([
      { label: 'STT', w: 26, value: (_, i) => i + 1 },
      { label: 'Nhận lúc', w: 68, value: (r) => whenLabel(r.receivedAt || r.savedAt) },
      { label: 'Mã', w: 70, value: (r) => r.id },
      { label: 'Họ và tên', w: 100, value: (r) => r.fullName },
      { label: 'Giấy tờ', w: 90, value: (r) => docLabel(r) },
      { label: 'Ngày sinh', w: 54, value: (r) => dmy(r.dateOfBirth) },
      { label: 'Giới tính', w: 40, value: (r) => r.gender },
      { label: 'Tỉnh / quốc tịch', w: 80, value: (r) => touristOrigin(r) },
      { label: 'Điện thoại', w: 62, value: (r) => r.phone },
      { label: 'Địa chỉ', w: 90, value: (r) => r.address || '' },
      { label: 'Lưu trú', w: 78, value: (r) => dmy(r.arrival) + ' – ' + dmy(r.departure) },
      { label: 'Vào / ra', w: 70, value: (r) => touristStayText(r) },
    ], tourists);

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

module.exports = { STATUSES, statusOf, setStatus, withStatus, counts, buildExcel, buildPdf, touristCounts };
