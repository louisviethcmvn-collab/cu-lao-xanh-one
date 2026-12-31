const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { isSample, cccdOf, passportOf, countSplit, daysBetween, personKey, repeatGuests } = require('./report');

const NAVY = '#0A1F3B';
const TEAL = '#0F8C99';
const PINK = '#DF89A6';
const INK = '#1F3048';
const MUTED = '#5C6B80';
const LINE = '#D1DBE5';
const PALE = '#F5FAFC';
const RED = '#C62828';
const RED_PALE = '#FDECEC';
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 36;
const RIGHT = 559;
const CONTENT_TOP = 108;
const CONTENT_BOTTOM = 792;

const PROVINCES = [
  ['Thành phố Hà Nội', 'Miền Bắc'],
  ['Tỉnh Cao Bằng', 'Miền Bắc'],
  ['Tỉnh Tuyên Quang', 'Miền Bắc'],
  ['Tỉnh Điện Biên', 'Miền Bắc'],
  ['Tỉnh Lai Châu', 'Miền Bắc'],
  ['Tỉnh Sơn La', 'Miền Bắc'],
  ['Tỉnh Lào Cai', 'Miền Bắc'],
  ['Tỉnh Thái Nguyên', 'Miền Bắc'],
  ['Tỉnh Lạng Sơn', 'Miền Bắc'],
  ['Tỉnh Quảng Ninh', 'Miền Bắc'],
  ['Tỉnh Bắc Ninh', 'Miền Bắc'],
  ['Tỉnh Phú Thọ', 'Miền Bắc'],
  ['Thành phố Hải Phòng', 'Miền Bắc'],
  ['Tỉnh Hưng Yên', 'Miền Bắc'],
  ['Tỉnh Ninh Bình', 'Miền Bắc'],
  ['Tỉnh Thanh Hóa', 'Miền Trung'],
  ['Tỉnh Nghệ An', 'Miền Trung'],
  ['Tỉnh Hà Tĩnh', 'Miền Trung'],
  ['Tỉnh Quảng Trị', 'Miền Trung'],
  ['Thành phố Huế', 'Miền Trung'],
  ['Thành phố Đà Nẵng', 'Miền Trung'],
  ['Tỉnh Quảng Ngãi', 'Miền Trung'],
  ['Tỉnh Gia Lai', 'Miền Trung'],
  ['Tỉnh Khánh Hòa', 'Miền Trung'],
  ['Tỉnh Đắk Lắk', 'Miền Trung'],
  ['Tỉnh Lâm Đồng', 'Miền Trung'],
  ['Tỉnh Đồng Nai', 'Miền Nam'],
  ['Thành phố Hồ Chí Minh', 'Miền Nam'],
  ['Tỉnh Tây Ninh', 'Miền Nam'],
  ['Tỉnh Đồng Tháp', 'Miền Nam'],
  ['Tỉnh Vĩnh Long', 'Miền Nam'],
  ['Tỉnh An Giang', 'Miền Nam'],
  ['Thành phố Cần Thơ', 'Miền Nam'],
  ['Tỉnh Cà Mau', 'Miền Nam'],
];

const VIETNAM = [
  [102.14, 22.4], [103.2, 22.7], [104.6, 22.85], [105.4, 23.15], [106.2, 22.9],
  [106.7, 21.9], [107.5, 21.55], [108.05, 21.55], [107.55, 20.85], [106.7, 20.25],
  [106.15, 19.95], [105.85, 19.05], [106.35, 18.15], [106.55, 17.05], [107.15, 16.35],
  [108.15, 16.05], [108.85, 15.35], [109.25, 14.15], [109.35, 12.85], [109.15, 11.75],
  [108.75, 10.95], [107.35, 10.35], [106.65, 9.55], [105.75, 8.75], [104.85, 8.65],
  [104.75, 9.55], [104.85, 10.35], [105.05, 10.85], [104.45, 10.45], [103.95, 10.55],
  [104.15, 11.15], [104.55, 11.75], [105.15, 12.15], [105.85, 12.75], [106.35, 13.55],
  [107.05, 14.15], [107.45, 14.85], [107.35, 15.55], [106.75, 16.15], [106.15, 16.85],
  [105.55, 17.55], [104.95, 18.25], [104.35, 18.95], [103.75, 19.55], [103.15, 20.15],
  [102.55, 21.05], [102.15, 21.85],
];

const MARKS = {
  'Thành phố Hà Nội': [105.85, 21.03],
  'Tỉnh Gia Lai': [108.0, 13.98],
};

function dmy(day) {
  const [year, month, date] = String(day).split('-');
  return `${date}/${month}/${year}`;
}

function exportStamp(parts) {
  const [year, month, date] = parts.day.split('-');
  return `${date}/${month}/${year} ${parts.time}`;
}

function ageText(row) {
  return row.age == null ? 'Chưa rõ' : String(row.age);
}

function photoPath(photosDir, id, side) {
  return path.join(photosDir, `${id}-${side}.jpg`);
}

function buildStyledPdf(input) {
  const {
    period,
    rows,
    stats,
    chart,
    charts,
    related,
    counts,
    forecast,
    seasons,
    realOnly = false,
    photosDir,
    logoPath,
    fontRegular,
    fontSemi,
    exportedAt,
    dayOf,
    repeat,
  } = input;
  const repeatInfo = repeat || repeatGuests(rows, (row) => dmy(dayOf(row.savedAt)));

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    if (fontRegular && fs.existsSync(fontRegular)) doc.registerFont('Body', fontRegular);
    if (fontSemi && fs.existsSync(fontSemi)) doc.registerFont('Strong', fontSemi);
    const body = fontRegular && fs.existsSync(fontRegular) ? 'Body' : 'Helvetica';
    const strong = fontSemi && fs.existsSync(fontSemi) ? 'Strong' : body;
    const stamp = exportStamp(exportedAt);

    const state = { y: CONTENT_TOP };
    const font = (name, size, color = INK) => {
      doc.font(name).fontSize(size).fillColor(color);
    };
    const ensure = (height) => {
      if (state.y + height <= CONTENT_BOTTOM) return;
      doc.addPage();
      state.y = CONTENT_TOP;
    };
    const heading = (text) => {
      ensure(28);
      font(strong, 13, NAVY);
      doc.text(text, LEFT, state.y, { width: RIGHT - LEFT });
      state.y = doc.y + 8;
    };
    const paragraph = (text) => {
      font(body, 9, INK);
      const height = doc.heightOfString(text, { width: RIGHT - LEFT, lineGap: 2 });
      ensure(height + 10);
      font(body, 9, INK);
      doc.text(text, LEFT, state.y, { width: RIGHT - LEFT, lineGap: 2 });
      state.y = doc.y + 8;
    };

    function drawTable(headers, data, widths, aligns) {
      const rowH = 18;
      const drawHead = () => {
        ensure(rowH + 4);
        let x = LEFT;
        doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).fill(NAVY);
        headers.forEach((header, index) => {
          font(strong, 8, '#FFFFFF');
          doc.text(header, x + 5, state.y + 5, {
            width: widths[index] - 10,
            align: aligns[index] || 'left',
          });
          x += widths[index];
        });
        state.y += rowH;
      };
      drawHead();
      data.forEach((row, rowIndex) => {
        if (state.y + rowH > CONTENT_BOTTOM) {
          doc.addPage();
          state.y = CONTENT_TOP;
          drawHead();
        }
        if (rowIndex % 2 === 1) doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).fill(PALE);
        doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).stroke(LINE);
        let x = LEFT;
        row.forEach((cell, index) => {
          font(body, 8, INK);
          doc.text(String(cell), x + 5, state.y + 5, {
            width: widths[index] - 10,
            align: aligns[index] || 'left',
          });
          x += widths[index];
        });
        state.y += rowH;
      });
      state.y += 12;
    }

    const checkedIn = rows.filter((row) => row.arrivalLabel).length;
    const kpiItems = [
      ['Tổng khai báo', String(realOnly ? counts.real : counts.total)],
      ['Công dân Việt Nam', String(stats.types['Công dân Việt Nam'] || 0)],
      ['Khách nước ngoài', String(stats.types['Khách nước ngoài'] || 0)],
      ['Đã vào đảo', String(checkedIn)],
    ];
    ensure(58);
    const kpiW = (RIGHT - LEFT - 18) / 4;
    kpiItems.forEach((item, index) => {
      const x = LEFT + index * (kpiW + 6);
      doc.roundedRect(x, state.y, kpiW, 50, 6).fillAndStroke(PALE, LINE);
      font(body, 7.5, MUTED);
      doc.text(item[0], x + 8, state.y + 8, { width: kpiW - 16 });
      font(strong, 16, NAVY);
      doc.text(item[1], x + 8, state.y + 24, { width: kpiW - 16 });
    });
    state.y += 60;

    heading('Tổng khai báo khách trong kỳ báo cáo');
    paragraph(
      realOnly
        ? `Báo cáo này gồm khai báo khách đến Nhơn Châu, Cù Lao Xanh ONE, ${period.label}, từ ngày ${dmy(period.from)} đến ngày ${dmy(period.to)}. Thời điểm xuất ${stamp} theo giờ Asia/Saigon (UTC+7). Số liệu chỉ đếm khai báo đã lưu. Độ tuổi được tính từ ngày sinh.`
        : `Báo cáo này gồm khai báo khách đến Nhơn Châu, Cù Lao Xanh ONE, ${period.label}, từ ngày ${dmy(period.from)} đến ngày ${dmy(period.to)}. Thời điểm xuất ${stamp} theo giờ Asia/Saigon (UTC+7). Số liệu chỉ đếm khai báo đã lưu. Dòng mẫu được ghi MẪU và không phải khách thật. Độ tuổi được tính từ ngày sinh.`,
    );
    const typeRows = [
      ['Công dân Việt Nam', stats.types['Công dân Việt Nam'] || 0],
      ['Khách nước ngoài', stats.types['Khách nước ngoài'] || 0],
      ['Cộng khai báo đã lưu', realOnly ? counts.real : counts.total],
    ];
    const genderRows = Object.entries(stats.gender);
    const ageRows = Object.entries(stats.ages);
    const relatedRows = realOnly
      ? related.map((item) => [item.label, item.real])
      : related.map((item) => [item.label, item.total, item.real, item.sample]);
    const summaryTop = state.y;
    const halfW = (RIGHT - LEFT - 10) / 2;
    ensure(168);
    const typeBottom = drawSideTable(
      doc,
      LEFT,
      summaryTop,
      halfW,
      ['Loại khách', 'Khai báo đã lưu'],
      typeRows,
      body,
      strong,
    );
    const relatedBottom = drawSideTable(
      doc,
      LEFT,
      typeBottom + 8,
      halfW,
      realOnly ? ['Kỳ thống kê', 'Khai báo đã lưu'] : ['Kỳ thống kê', 'Đã lưu', 'Thật', 'Mẫu'],
      relatedRows,
      body,
      strong,
    );
    const genderBottom = drawSideTable(
      doc,
      LEFT + halfW + 10,
      summaryTop,
      halfW,
      ['Giới tính', 'Khai báo đã lưu'],
      genderRows.length ? genderRows : [['Không có', 0]],
      body,
      strong,
    );
    const ageBottom = drawSideTable(
      doc,
      LEFT + halfW + 10,
      genderBottom + 8,
      halfW,
      ['Nhóm tuổi tính từ ngày sinh', 'Số lượng'],
      ageRows.length ? ageRows : [['Không có', 0]],
      body,
      strong,
    );
    state.y = Math.max(relatedBottom, ageBottom) + 6;
    paragraph(
      realOnly
        ? `Trong kỳ này có ${counts.real} khai báo đã lưu. Khách lặp lại: ${repeatInfo.count}.`
        : `Trong kỳ này có ${counts.total} khai báo đã lưu, trong đó ${counts.real} khai báo thật và ${counts.sample} dòng mẫu không phải khách thật. Khách lặp lại: ${repeatInfo.count}.`,
    );

    const dayRows = daysBetween(period.from, period.to).map((day) => {
      const slice = rows.filter((row) => dayOf(row.savedAt) === day);
      const split = countSplit(slice);
      return realOnly
        ? [dmy(day), split.real]
        : [dmy(day), split.total, split.real, split.sample];
    });
    heading(period.kind === 'year' ? 'Chi tiết khai báo theo từng ngày trong năm đang xuất' : 'Chi tiết khai báo theo từng ngày trong kỳ đang xuất');
    drawDayColumns(doc, dayRows, realOnly, state, ensure, body, strong);

    ensure(320);
    heading('Biểu đồ so sánh lượng khách');
    paragraph(
      realOnly
        ? 'Ba biểu đồ cột so sánh lượng khách theo ngày, theo tháng và theo năm trong kỳ đang xuất. Mỗi cột ghi số khai báo đã lưu. Ngày, tháng hoặc năm không có khai báo vẫn hiện với số 0. Không có số ước tính.'
        : 'Ba biểu đồ cột so sánh lượng khách theo ngày, theo tháng và theo năm trong kỳ đang xuất. Mỗi cột ghi số khai báo đã lưu. Cột xanh là khai báo thật. Cột vàng là dòng mẫu MẪU, không phải khách thật. Ngày, tháng hoặc năm không có khai báo vẫn hiện với số 0. Không có số ước tính.',
    );
    const compare = charts || { day: chart, month: chart, year: chart };
    const monthFew = compare.month.points.length <= 3;
    const yearFew = compare.year.points.length <= 3;
    const compareRowH = monthFew && yearFew ? 176 : 0;
    ensure(250);
    let dayChartH = CONTENT_BOTTOM - state.y - (compareRowH ? compareRowH + 8 : 0);
    if (dayChartH < 240) {
      if (CONTENT_BOTTOM - state.y >= 240) {
        dayChartH = CONTENT_BOTTOM - state.y;
      } else {
        doc.addPage();
        state.y = CONTENT_TOP;
        dayChartH = Math.min(400, CONTENT_BOTTOM - state.y - (compareRowH ? compareRowH + 8 : 0));
      }
    }
    dayChartH = Math.max(240, Math.min(420, dayChartH));
    drawBarChart(doc, {
      x: LEFT,
      y: state.y,
      w: RIGHT - LEFT,
      h: dayChartH,
      title: compare.day.title,
      points: compare.day.points,
      body,
      strong,
      realOnly,
    });
    state.y += dayChartH + 8;

    if (monthFew && yearFew) {
      ensure(compareRowH);
      const half = (RIGHT - LEFT - 8) / 2;
      const rowH = Math.max(compareRowH, CONTENT_BOTTOM - state.y);
      drawCompactComparison(doc, {
        x: LEFT,
        y: state.y,
        w: half,
        h: rowH,
        chart: compare.month,
        body,
        strong,
        realOnly,
      });
      drawCompactComparison(doc, {
        x: LEFT + half + 8,
        y: state.y,
        w: half,
        h: rowH,
        chart: compare.year,
        body,
        strong,
        realOnly,
      });
      state.y += rowH + 8;
    } else {
      for (const key of ['month', 'year']) {
        const item = compare[key];
        if (item.points.length <= 3) {
          ensure(168);
          drawCompactComparison(doc, {
            x: LEFT,
            y: state.y,
            w: RIGHT - LEFT,
            h: 160,
            chart: item,
            body,
            strong,
            realOnly,
          });
          state.y += 168;
        } else {
          ensure(204);
          drawBarChart(doc, {
            x: LEFT,
            y: state.y,
            w: RIGHT - LEFT,
            h: 196,
            title: item.title,
            points: item.points,
            body,
            strong,
            realOnly,
          });
          state.y += 204;
        }
      }
    }

    if (CONTENT_BOTTOM - state.y < 520) {
      doc.addPage();
      state.y = CONTENT_TOP;
    }
    heading('Các biểu đồ khai báo khách trên trang báo cáo của Nhơn Châu');
    paragraph(
      realOnly
        ? `Hai biểu đồ tròn cơ cấu giới tính và cơ cấu độ tuổi tính từ ngày sinh. Phần bên cạnh mỗi biểu đồ ghi số khai báo đã lưu. Tâm biểu đồ ghi ${counts.real} khai báo đã lưu. Không có số liệu ước tính.`
        : `Hai biểu đồ tròn cơ cấu giới tính và cơ cấu độ tuổi tính từ ngày sinh. Phần bên cạnh mỗi biểu đồ ghi số khai báo đã lưu. Tâm biểu đồ ghi ${counts.total} khai báo đã lưu, trong đó ${counts.real} khai báo thật và ${counts.sample} dòng mẫu. Không có số liệu ước tính.`,
    );
    const regionItems = regionBreakdown(rows, realOnly);
    const genderItems = genderBreakdown(stats.gender);
    const ageItems = (ageRows.length ? ageRows : [['Không có', 0]]).map(([label, value]) => ({ label, value: Number(value) || 0 }));
    const sectionGap = 8;
    const regionH = 176;
    const bandH = (CONTENT_BOTTOM - state.y - regionH - sectionGap * 2) / 2;
    drawDonutBeside(doc, {
      x: LEFT,
      y: state.y,
      w: RIGHT - LEFT,
      h: bandH,
      title: 'Cơ cấu khách theo giới tính trên hồ sơ khai báo.',
      panelTitle: 'Giới tính',
      total: realOnly ? counts.real : counts.total,
      slices: genderSlices(stats.gender),
      items: genderItems,
      body,
      strong,
    });
    state.y += bandH + sectionGap;
    drawDonutBeside(doc, {
      x: LEFT,
      y: state.y,
      w: RIGHT - LEFT,
      h: bandH,
      title: 'Cơ cấu khách theo nhóm tuổi tính từ ngày sinh.',
      panelTitle: 'Nhóm tuổi',
      total: realOnly ? counts.real : counts.total,
      slices: ageSlices(stats.ages),
      items: ageItems,
      body,
      strong,
    });
    state.y += bandH + sectionGap;
    const regionBesideW = 250;
    drawBreakdownPanel(doc, {
      x: LEFT,
      y: state.y,
      w: regionBesideW,
      h: CONTENT_BOTTOM - state.y,
      title: 'Vùng miền',
      items: regionItems,
      body,
      strong,
    });
    const regionTableH = CONTENT_BOTTOM - state.y;
    const regionRowH = regionTableH / (regionItems.length + 1);
    drawSideTable(
      doc,
      LEFT + regionBesideW + 10,
      state.y,
      RIGHT - LEFT - regionBesideW - 10,
      ['Vùng miền', 'Khai báo đã lưu'],
      regionItems.map((item) => [item.label, item.value]),
      body,
      strong,
      regionRowH,
    );
    state.y = CONTENT_BOTTOM;

    ensure(430);
    heading('Bản đồ nguồn khách theo tỉnh thành, kèm tóm tắt ba vùng miền');
    paragraph(
      realOnly
        ? `Trang này đặt bản đồ sơ đồ nguồn khách cùng bảng tóm tắt ba vùng miền. Số khai báo lấy từ hồ sơ đã lưu trong ${period.label}. Khách nước ngoài không được gán vào tỉnh thành Việt Nam.`
        : `Trang này đặt bản đồ sơ đồ nguồn khách cùng bảng tóm tắt ba vùng miền. Số khai báo lấy từ hồ sơ đã lưu trong ${period.label}. Khách nước ngoài không được gán vào tỉnh thành Việt Nam. Dòng mẫu không phải khách thật.`,
    );
    const mapTop = state.y;
    const mapH = Math.max(340, CONTENT_BOTTOM - mapTop - 36);
    const mapBox = { x: LEFT + 4, y: mapTop, w: 292, h: mapH - 8 };
    drawVietnamMap(doc, rows, body, strong, mapBox);
    const regionPanelX = LEFT + 308;
    const regionPanelW = RIGHT - regionPanelX;
    doc.roundedRect(regionPanelX, mapTop, regionPanelW, mapH - 8, 6).stroke(LINE);
    font(strong, 9, NAVY);
    doc.text('Tóm tắt vùng miền', regionPanelX + 10, mapTop + 10, { width: regionPanelW - 20 });
    let regionY = mapTop + 32;
    const regionCardGap = 8;
    const regionCardH = Math.max(58, (mapH - 8 - 36 - 42 - regionCardGap * 3) / 4);
    const regionRows = ['Miền Bắc', 'Miền Trung', 'Miền Nam'].map((region) => {
      const names = PROVINCES.filter((item) => item[1] === region).map((item) => item[0]);
      const slice = rows.filter((row) => row.documentType !== 'passport' && names.includes(row.province));
      const split = countSplit(slice);
      const used = new Set(slice.map((row) => row.province)).size;
      return { region, names: names.length, used, count: realOnly ? split.real : split.total };
    });
    const foreign = rows.filter((row) => row.documentType === 'passport');
    const foreignSplit = countSplit(foreign);
    regionRows.push({
      region: 'Ngoài Việt Nam',
      names: 0,
      used: foreign.length ? 1 : 0,
      count: realOnly ? foreignSplit.real : foreignSplit.total,
    });
    for (const item of regionRows) {
      doc.roundedRect(regionPanelX + 10, regionY, regionPanelW - 20, regionCardH, 5).fillAndStroke(PALE, LINE);
      font(body, 8, MUTED);
      doc.text(item.region, regionPanelX + 18, regionY + 10, { width: regionPanelW - 36 });
      font(strong, 16, NAVY);
      doc.text(String(item.count), regionPanelX + 18, regionY + 28, { width: regionPanelW - 36 });
      font(body, 7.5, MUTED);
      doc.text(
        item.region === 'Ngoài Việt Nam'
          ? 'Không gán tỉnh thành Việt Nam'
          : `${item.used} tỉnh có khai báo trên ${item.names} tỉnh thành`,
        regionPanelX + 18,
        regionY + regionCardH - 20,
        { width: regionPanelW - 36 },
      );
      regionY += regionCardH + regionCardGap;
    }
    const activeProvinces = PROVINCES
      .map(([name]) => [name, rows.filter((row) => row.documentType !== 'passport' && row.province === name).length])
      .filter((item) => item[1] > 0);
    font(body, 8, INK);
    doc.text(
      activeProvinces.length
        ? `Tỉnh có khai báo: ${activeProvinces.map(([name, value]) => `${name} ${value}`).join('; ')}.`
        : 'Chưa có tỉnh thành nào có khai báo đã lưu trong kỳ này.',
      regionPanelX + 10,
      Math.min(regionY + 6, mapTop + mapH - 48),
      { width: regionPanelW - 20 },
    );
    state.y = mapTop + mapH;
    paragraph(
      realOnly
        ? 'Bản đồ sơ đồ theo tỉnh thành sau sắp xếp 2025. Số trên vòng tròn là khai báo đã lưu.'
        : 'Bản đồ sơ đồ theo tỉnh thành sau sắp xếp 2025. Số trên vòng tròn là khai báo đã lưu, gồm khai báo thật và dòng mẫu.',
    );

    ensure(360);
    heading('Bảng tham chiếu đầy đủ ba mươi tư tỉnh thành');
    paragraph(
      'Đủ ba mươi tư tỉnh thành được xếp thành hai cột, kèm vùng miền và số khai báo đã lưu trong kỳ đang xuất. Số 0 nghĩa là chưa có khai báo đã lưu từ tỉnh đó, không phải số ước tính.',
    );
    drawProvinceColumns(doc, rows, body, strong, state);

    ensure(150);
    heading('Hồ sơ khai báo kèm ảnh giấy tờ thu nhỏ');
    paragraph(
      'Mỗi dòng ghi giới tính, độ tuổi tính từ ngày sinh, số CCCD, giờ vào đảo và giờ ra đảo theo giờ Việt Nam. Khách nước ngoài không có CCCD thì để trống số CCCD và ghi số hộ chiếu. Nếu chưa có giờ ra thì ghi chưa ghi giờ ra, không điền giờ giả. Ảnh thu nhỏ lấy từ ảnh đã lưu. Nếu thiếu ảnh thì hiện ô trống, không tạo ảnh giấy tờ giả.',
    );
    if (!rows.length) paragraph('Không có khai báo trong kỳ này.');
    const repeatKeys = new Set(repeatInfo.keys || []);
    let guestIndex = 0;
    while (guestIndex < rows.length) {
      if (CONTENT_BOTTOM - state.y < 100) {
        doc.addPage();
        state.y = CONTENT_TOP;
      }
      const room = CONTENT_BOTTOM - state.y;
      const remaining = rows.length - guestIndex;
      const gap = 8;
      const natural = 122;
      const minCard = 108;
      let fit = 0;
      while (guestIndex + fit < rows.length && (fit + 1) * (natural + gap) - gap <= room) fit += 1;
      if (fit < remaining && remaining * (minCard + gap) - gap <= room) fit = remaining;
      if (fit < 1) fit = 1;
      const lastGuests = guestIndex + fit >= rows.length;
      const naturalBlock = fit * (natural + gap) - gap;
      const repeatNeed = 168;
      const stretch = !lastGuests || room - naturalBlock < repeatNeed;
      const cardH = stretch
        ? Math.max(minCard, Math.floor((room - gap * (fit - 1)) / fit))
        : natural;
      for (let offset = 0; offset < fit; offset += 1) {
        const guest = rows[guestIndex + offset];
        drawGuestRow(doc, guest, photosDir, state, body, strong, cardH, gap, repeatKeys.has(personKey(guest)));
      }
      guestIndex += fit;
    }

    drawRepeatSection(doc, state, repeatInfo, body, strong, ensure, heading, paragraph);

    const forecastNeed = 500;
    if (CONTENT_BOTTOM - state.y < forecastNeed) {
      if (!drawStayTimes(doc, state, rows, body, strong)) {
        doc.addPage();
        state.y = CONTENT_TOP;
        drawStayTimes(doc, state, rows, body, strong);
      }
      doc.addPage();
      state.y = CONTENT_TOP;
    }
    drawForecastBoard(doc, {
      y: state.y,
      bottom: CONTENT_BOTTOM,
      forecast,
      seasons,
      realOnly,
      body,
      strong,
    });
    state.y = CONTENT_BOTTOM;

    if (Array.isArray(input.householdReports)) {
      require('./bien-phong-reports').drawPdf(input.householdReports, { doc, state, font, ensure, heading, paragraph, body, strong, LEFT, RIGHT, CONTENT_TOP, NAVY, INK });
    }

    const range = doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      doc.switchToPage(range.start + index);
      drawChrome(doc, {
        period,
        stamp,
        page: index + 1,
        pages: range.count,
        body,
        strong,
        logoPath,
        realOnly,
      });
    }
    doc.end();
  });
}

function drawChrome(doc, { period, stamp, page, pages, body, strong, logoPath, realOnly = false }) {
  doc.rect(0, 0, PAGE_W, 78).fill(NAVY);
  doc.rect(0, 78, PAGE_W, 6).fill(TEAL);
  const textX = LEFT + 58;
  if (logoPath && fs.existsSync(logoPath)) {
    try {
      doc.image(logoPath, LEFT, 12, { fit: [50, 50] });
    } catch (_) {
      // Keep the name even if the logo file cannot be drawn.
    }
  }
  doc.font(strong).fontSize(16).fillColor('#FFFFFF').text('Nhơn Châu', textX, 20, { lineBreak: false });
  doc.font(body).fontSize(9).fillColor('#E6EEF5').text(
    `Báo cáo khai báo khách · ${period.label} · Xuất lúc ${stamp} (Asia/Saigon, UTC+7)`,
    textX,
    44,
    { lineBreak: false },
  );
  doc.font(body).fontSize(8).fillColor(MUTED);
  doc.text(
    realOnly
      ? 'Khai báo khách Cù Lao Xanh ONE.'
      : 'Khai báo khách Cù Lao Xanh ONE. Dòng mẫu không phải khách thật.',
    LEFT,
    812,
    { lineBreak: false },
  );
  doc.text(`Trang ${page} trên ${pages} · Nhơn Châu`, LEFT, 812, {
    width: RIGHT - LEFT,
    align: 'right',
    lineBreak: false,
  });
}

function genderSlices(gender) {
  return [
    { label: 'Nam', value: gender.Nam || 0, color: TEAL },
    { label: 'Nữ', value: gender.Nữ || 0, color: PINK },
  ].filter((slice) => slice.value > 0);
}

function ageSlices(ages) {
  const colors = ['#7ED0D6', '#3BB3BE', '#0F8C99', '#0C6E78', '#0A4E56', '#083840'];
  return Object.entries(ages)
    .filter(([, value]) => value > 0)
    .map(([label, value], index) => ({
      label,
      value,
      color: colors[index % colors.length],
    }));
}

function drawBarChart(doc, { x, y, w, h, title, points, body, strong, realOnly = false }) {
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', LINE);
  doc.font(strong).fontSize(8).fillColor(INK).text(title, x + 8, y + 6, { width: w - 16 });
  const plotX = x + 32;
  const plotY = y + 26;
  const plotW = w - 44;
  const plotH = h - 68;
  const max = Math.max(1, ...points.map((point) => (realOnly ? point.real : point.total)));
  doc.rect(plotX, plotY, plotW, plotH).fillAndStroke('#F8FBFC', LINE);
  doc.font(body).fontSize(7).fillColor(MUTED);
  doc.text('0', x + 4, plotY + plotH - 6, { width: 24, align: 'right' });
  doc.text(String(max), x + 4, plotY - 2, { width: 24, align: 'right' });
  const slot = plotW / Math.max(points.length, 1);
  const few = points.length <= 3;
  const barW = few ? Math.min(52, Math.max(22, slot * 0.28)) : Math.max(3, Math.min(18, slot * 0.62));
  const rotate = points.length > 14;
  const labelEvery = points.length <= 31 ? 1 : Math.ceil(points.length / 16);
  points.forEach((point, index) => {
    const cx = plotX + slot * index + slot / 2;
    const realH = (point.real / max) * (plotH - 16);
    const sampleH = realOnly ? 0 : (point.sample / max) * (plotH - 16);
    const shown = realOnly ? point.real : point.total;
    const base = plotY + plotH;
    if (realH > 0) doc.rect(cx - barW / 2, base - realH, barW, realH).fill(TEAL);
    if (sampleH > 0) doc.rect(cx - barW / 2, base - realH - sampleH, barW, sampleH).fill('#C4923A');
    if (points.length <= 31 || shown > 0) {
      doc.font(body).fontSize(points.length > 20 ? 6 : 8).fillColor(INK);
      doc.text(String(shown), cx - 12, base - realH - sampleH - 12, { width: 24, align: 'center', lineBreak: false });
    }
    if (index % labelEvery === 0 || index === points.length - 1) {
      doc.font(body).fontSize(6).fillColor(MUTED);
      if (rotate) {
        doc.save();
        doc.rotate(-60, { origin: [cx, base + 8] });
        doc.text(point.label, cx - 16, base + 6, { width: 32, align: 'right', lineBreak: false });
        doc.restore();
      } else {
        doc.text(point.label, cx - 18, base + 4, { width: 36, align: 'center', lineBreak: false });
      }
    }
  });
  doc.rect(plotX, y + h - 14, 8, 8).fill(TEAL);
  doc.font(body).fontSize(7).fillColor(INK).text(realOnly ? 'Khai báo đã lưu' : 'Khai báo thật', plotX + 12, y + h - 14, { lineBreak: false });
  if (!realOnly) {
    doc.rect(plotX + 88, y + h - 14, 8, 8).fill('#C4923A');
    doc.font(body).fontSize(7).fillColor(INK).text('Dòng mẫu', plotX + 100, y + h - 14, { lineBreak: false });
  }
}

function genderBreakdown(gender) {
  const items = ['Nam', 'Nữ'].map((label) => ({ label, value: gender[label] || 0 }));
  for (const [label, value] of Object.entries(gender)) {
    if (label !== 'Nam' && label !== 'Nữ') items.push({ label, value });
  }
  return items;
}

function drawDonutBeside(doc, { x, y, w, h, title, panelTitle, total, slices, items, body, strong }) {
  const gap = 8;
  const leftW = Math.round(w * 0.46);
  doc.roundedRect(x, y, leftW, h, 6).fillAndStroke('#FFFFFF', LINE);
  const legend = slices.length ? slices : [{ label: 'Không có', value: 0, color: '#D5DEE6' }];
  const legendBlock = 10 + legend.length * 16;
  const radius = Math.max(44, Math.min(68, Math.floor((h - 36 - legendBlock - 18) / 2)));
  drawDonut(doc, {
    x: x + 10,
    y: y + 8,
    title,
    total,
    slices,
    body,
    strong,
    radius,
    legend: false,
    titleWidth: leftW - 20,
  });
  const sum = slices.reduce((acc, slice) => acc + slice.value, 0);
  let legendY = y + h - legendBlock;
  for (const slice of legend) {
    const pct = sum ? ((slice.value / sum) * 100).toFixed(1).replace('.', ',') : '0,0';
    doc.rect(x + 14, legendY, 8, 8).fill(slice.color);
    doc.font(body).fontSize(8).fillColor(INK).text(`${slice.label}: ${slice.value} khai báo, ${pct}%`, x + 28, legendY - 1, {
      width: leftW - 42,
    });
    legendY += 16;
  }
  drawBreakdownPanel(doc, {
    x: x + leftW + gap,
    y,
    w: w - leftW - gap,
    h,
    title: panelTitle,
    items,
    body,
    strong,
  });
}

function drawForecastBoard(doc, { y, bottom, forecast, seasons, realOnly, body, strong }) {
  const gap = 8;
  const width = RIGHT - LEFT;
  doc.font(strong).fontSize(13).fillColor(NAVY).text('Dự báo khách theo mùa tại Quy Nhơn', LEFT, y, { width });
  let cursor = doc.y + 6;
  const blocks = [];
  blocks.push({
    kind: 'note',
    title: 'Dự báo theo mùa',
    lines: [forecast.forecastNote],
  });
  blocks.push({
    kind: 'pair',
    title: 'Số liệu mùa đã công bố, không phải dự báo',
    cards: forecast.seasonal.map((item) => ({
      title: item.label,
      value: item.value,
      note: `${item.note} Nguồn: ${item.source}, ${item.year}.`,
    })),
  });
  blocks.push({
    kind: 'grid',
    title: 'Diễn biến mùa theo nguồn đã công bố',
    cards: forecast.pattern.map((item) => ({
      title: item.season,
      value: '',
      note: `${item.note} Nguồn: ${item.source}, ${item.year}.`,
    })),
  });
  blocks.push({
    kind: 'triple',
    title: 'Số liệu đã công bố, không phải dự báo',
    note: forecast.note,
    cards: forecast.published.map((item) => ({
      title: item.label,
      value: item.value,
      note: `Nguồn: ${item.source}, ${item.year}.`,
    })),
  });
  const seasonLines = Object.entries(seasons.counts || {}).map(([label, value]) => `${label}: ${value} khai báo đã lưu`);
  blocks.push({
    kind: 'note',
    title: 'Khai báo trên đảo',
    lines: [
      realOnly
        ? seasons.realCount === 0
          ? 'Chưa có khai báo để so sánh khách theo mùa.'
          : 'So sánh theo ngày đến của khai báo trên đảo, không phải số liệu du lịch Quy Nhơn.'
        : seasons.note,
      realOnly
        ? `Khai báo trong kỳ xuất: ${seasons.realCount}.`
        : `Khai báo thật trong kỳ xuất: ${seasons.realCount}. Dòng mẫu không tính: ${seasons.sampleCount}.`,
      ...seasonLines,
    ],
  });

  const titleH = 16;
  const natural = blocks.map((block) => {
    if (block.kind === 'note') return titleH + 18 + block.lines.length * 14;
    if (block.kind === 'pair') return titleH + 78;
    if (block.kind === 'grid') return titleH + 118;
    return titleH + 28 + 72;
  });
  const naturalSum = natural.reduce((sum, value) => sum + value, 0) + gap * (blocks.length - 1);
  const available = Math.max(0, bottom - cursor);
  const scale = naturalSum > 0 && available < naturalSum ? available / naturalSum : 1;
  const extra = Math.max(0, available - naturalSum);
  const extraEach = extra / blocks.length;
  const usedGap = gap * scale;
  blocks.forEach((block, index) => {
    const blockH = natural[index] * scale + extraEach;
    doc.font(strong).fontSize(10).fillColor(NAVY).text(block.title, LEFT, cursor, { width });
    const bodyTop = cursor + titleH;
    const bodyH = blockH - titleH;
    if (block.kind === 'note') {
      doc.roundedRect(LEFT, bodyTop, width, bodyH, 6).fillAndStroke(PALE, LINE);
      doc.font(body).fontSize(8.5).fillColor(INK).text(block.lines.join('\n'), LEFT + 10, bodyTop + 8, {
        width: width - 20,
        lineGap: 2,
      });
    } else if (block.kind === 'pair' || block.kind === 'grid' || block.kind === 'triple') {
      let cardTop = bodyTop;
      let cardH = bodyH;
      if (block.note) {
        doc.font(body).fontSize(8).fillColor(MUTED).text(block.note, LEFT, bodyTop, { width });
        cardTop = doc.y + 4;
        cardH = bodyTop + bodyH - cardTop;
      }
      const columns = block.kind === 'pair' ? 2 : block.kind === 'triple' ? 3 : 2;
      const rows = Math.ceil(block.cards.length / columns);
      const cardW = (width - gap * (columns - 1)) / columns;
      const eachH = (cardH - gap * (rows - 1)) / rows;
      block.cards.forEach((card, cardIndex) => {
        const col = cardIndex % columns;
        const row = Math.floor(cardIndex / columns);
        const cardX = LEFT + col * (cardW + gap);
        const cardY = cardTop + row * (eachH + gap);
        doc.roundedRect(cardX, cardY, cardW, eachH, 6).fillAndStroke('#FFFFFF', LINE);
        doc.font(strong).fontSize(8.5).fillColor(NAVY).text(card.title, cardX + 8, cardY + 8, { width: cardW - 16 });
        if (card.value) {
          doc.font(strong).fontSize(12).fillColor(TEAL).text(card.value, cardX + 8, cardY + 24, { width: cardW - 16 });
        }
        doc.font(body).fontSize(7.5).fillColor(INK).text(card.note, cardX + 8, cardY + (card.value ? 42 : 24), {
          width: cardW - 16,
          height: Math.max(12, eachH - (card.value ? 50 : 32)),
        });
      });
    }
    cursor += blockH + usedGap;
  });
}

function stayArrivalText(row) {
  return row.arrivalLabel ? `${row.arrivalLabel} (giờ Việt Nam)` : 'Chưa ghi giờ vào';
}

function stayDepartureText(row) {
  if (!row.departureLabel) return 'Chưa ghi giờ ra';
  if (row.departureSource === 'bien-phong') return `${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`;
  return `${row.departureLabel} (giờ Việt Nam)`;
}

function drawStayTimes(doc, state, rows, body, strong) {
  const room = CONTENT_BOTTOM - state.y;
  const headingH = 20;
  const note =
    'Giờ vào ghi khi biên phòng quét QR lúc khách đến. Giờ ra ghi khi quét lại mã khai báo lúc khách rời đảo. Nếu khách quên quét ra, biên phòng xác minh và ghi giờ ra. Chưa có giờ ra thì ghi chưa ghi giờ ra, không điền giờ giả.';
  doc.font(body).fontSize(8);
  const noteH = Math.ceil(doc.heightOfString(note, { width: RIGHT - LEFT })) + 8;
  const headH = 18;
  const count = Math.max(rows.length, 1);
  const minRow = 18;
  if (room < headingH + noteH + headH + count * minRow) return false;
  const tableTop = state.y + headingH + noteH;
  const rowH = Math.max(minRow, Math.floor((CONTENT_BOTTOM - tableTop - headH) / count));
  doc.font(strong).fontSize(13).fillColor(NAVY).text('Giờ vào đảo và giờ ra đảo', LEFT, state.y, { width: RIGHT - LEFT });
  doc.font(body).fontSize(8).fillColor(INK).text(note, LEFT, state.y + headingH, { width: RIGHT - LEFT });
  const headers = ['Họ và tên', 'Giờ vào đảo', 'Giờ ra đảo'];
  const widths = [170, 160, RIGHT - LEFT - 330];
  let x = LEFT;
  doc.rect(LEFT, tableTop, RIGHT - LEFT, headH).fill(NAVY);
  headers.forEach((header, index) => {
    doc.font(strong).fontSize(8).fillColor('#FFFFFF').text(header, x + 6, tableTop + 5, { width: widths[index] - 12 });
    x += widths[index];
  });
  const list = rows.length ? rows : [{ fullName: 'Không có khai báo', arrivalLabel: null, departureLabel: null }];
  list.forEach((row, index) => {
    const y = tableTop + headH + index * rowH;
    doc.rect(LEFT, y, RIGHT - LEFT, rowH).fill(index % 2 === 1 ? PALE : '#FFFFFF');
    doc.rect(LEFT, y, RIGHT - LEFT, rowH).stroke(LINE);
    const cells = [row.fullName || '', stayArrivalText(row), stayDepartureText(row)];
    let cellX = LEFT;
    cells.forEach((cell, cellIndex) => {
      doc.font(body).fontSize(8).fillColor(INK).text(String(cell), cellX + 6, y + Math.max(4, (rowH - 10) / 2), {
        width: widths[cellIndex] - 12,
        height: rowH - 6,
        ellipsis: true,
      });
      cellX += widths[cellIndex];
    });
  });
  state.y = CONTENT_BOTTOM;
  return true;
}

function drawDonut(doc, { x, y, title, total, slices, body, strong, radius = 46, legend = true, titleWidth = 250 }) {
  doc.font(strong).fontSize(8).fillColor(INK).text(title, x, y, { width: titleWidth });
  const cx = x + radius + 18;
  const cy = y + radius + 42;
  const inner = Math.round(radius * 0.6);
  const sum = slices.reduce((acc, slice) => acc + slice.value, 0);
  if (!sum) {
    doc.circle(cx, cy, radius).lineWidth(14).stroke('#D5DEE6');
  } else {
    let angle = -Math.PI / 2;
    for (const slice of slices) {
      const sweep = (slice.value / sum) * Math.PI * 2;
      drawRing(doc, cx, cy, radius, inner, angle, angle + sweep, slice.color);
      angle += sweep;
    }
  }
  doc.font(strong).fontSize(14).fillColor(NAVY).text(String(total), cx - 24, cy - 8, { width: 48, align: 'center' });
  if (!legend) return;
  let legendY = y + 40;
  const legendX = x + radius * 2 + 36;
  const legendItems = slices.length ? slices : [{ label: 'Không có', value: 0, color: '#D5DEE6' }];
  for (const slice of legendItems) {
    const pct = sum ? ((slice.value / sum) * 100).toFixed(1).replace('.', ',') : '0,0';
    doc.rect(legendX, legendY, 8, 8).fill(slice.color);
    doc.font(body).fontSize(8).fillColor(INK).text(`${slice.label}`, legendX + 12, legendY - 1, { width: 108 });
    doc.font(body).fontSize(7).fillColor(MUTED).text(`${slice.value} khai báo, ${pct}%`, legendX + 12, legendY + 11, { width: 108 });
    legendY += 28;
  }
}

function drawRing(doc, cx, cy, radius, inner, start, end, color) {
  const steps = Math.max(8, Math.ceil(((end - start) / (Math.PI * 2)) * 48));
  doc.save();
  doc.fillColor(color);
  doc.moveTo(cx + Math.cos(start) * radius, cy + Math.sin(start) * radius);
  for (let i = 1; i <= steps; i += 1) {
    const angle = start + ((end - start) * i) / steps;
    doc.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const angle = start + ((end - start) * i) / steps;
    doc.lineTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
  }
  doc.closePath().fill();
  doc.restore();
}

function project(lon, lat, box) {
  const x = box.x + ((lon - 102.0) / (109.6 - 102.0)) * box.w;
  const y = box.y + ((23.4 - lat) / (23.4 - 8.4)) * box.h;
  return [x, y];
}

function drawVietnamMap(doc, rows, body, strong, box) {
  doc.save();
  const [startX, startY] = project(VIETNAM[0][0], VIETNAM[0][1], box);
  doc.moveTo(startX, startY);
  for (const [lon, lat] of VIETNAM.slice(1)) {
    const [x, y] = project(lon, lat, box);
    doc.lineTo(x, y);
  }
  doc.closePath().fillAndStroke('#E7F4F6', '#8FBFCB');
  doc.restore();

  const regions = [
    ['Miền Bắc', 105.8, 21.4, '#8FB4F0'],
    ['Miền Trung', 108.2, 15.2, '#7ED0D6'],
    ['Miền Nam', 106.4, 10.6, '#C9B6F2'],
  ];
  for (const [name, lon, lat, color] of regions) {
    const names = PROVINCES.filter((item) => item[1] === name).map((item) => item[0]);
    const count = rows.filter((row) => row.documentType !== 'passport' && names.includes(row.province)).length;
    const [x, y] = project(lon, lat, box);
    const radius = count ? 18 + Math.min(12, count * 2) : 13;
    doc.circle(x, y, radius).fill(color);
    doc.font(strong).fontSize(9).fillColor(NAVY).text(String(count), x - 12, y - 5, { width: 24, align: 'center' });
    doc.font(body).fontSize(8).fillColor(INK).text(name, x + radius + 4, y - 4, { lineBreak: false });
  }
  for (const row of rows) {
    const mark = MARKS[row.province];
    if (!mark || row.documentType === 'passport') continue;
    const [x, y] = project(mark[0], mark[1], box);
    doc.circle(x, y, 4).fill(TEAL);
  }
}

function drawProvinceColumns(doc, rows, body, strong, state) {
  const counts = {};
  for (const row of rows) {
    if (row.documentType === 'passport' || !row.province) continue;
    counts[row.province] = (counts[row.province] || 0) + 1;
  }
  const leftRows = PROVINCES.slice(0, 17);
  const rightRows = PROVINCES.slice(17);
  const colW = [148, 64, 44];
  const top = state.y;
  const drawCol = (items, x) => {
    let y = top;
    const headers = ['Tỉnh thành', 'Vùng miền', 'Số lượng'];
    let cursor = x;
    doc.rect(x, y, 256, 18).fill(NAVY);
    headers.forEach((header, index) => {
      doc.font(strong).fontSize(7.5).fillColor('#FFFFFF').text(header, cursor + 4, y + 5, {
        width: colW[index] - 8,
        align: index === 2 ? 'right' : 'left',
      });
      cursor += colW[index];
    });
    y += 18;
    items.forEach((item, index) => {
      if (index % 2 === 1) doc.rect(x, y, 256, 14).fill(PALE);
      doc.rect(x, y, 256, 14).stroke(LINE);
      const values = [item[0], item[1], counts[item[0]] || 0];
      let cellX = x;
      values.forEach((value, cell) => {
        doc.font(body).fontSize(7).fillColor(INK).text(String(value), cellX + 4, y + 3, {
          width: colW[cell] - 8,
          align: cell === 2 ? 'right' : 'left',
        });
        cellX += colW[cell];
      });
      y += 14;
    });
  };
  drawCol(leftRows, LEFT);
  drawCol(rightRows, LEFT + 267);
  state.y = top + 18 + 17 * 14 + 8;
}

function regionBreakdown(rows, realOnly) {
  const items = ['Miền Bắc', 'Miền Trung', 'Miền Nam'].map((region) => {
    const names = PROVINCES.filter((item) => item[1] === region).map((item) => item[0]);
    const slice = rows.filter((row) => row.documentType !== 'passport' && names.includes(row.province));
    const split = countSplit(slice);
    return { label: region, value: realOnly ? split.real : split.total };
  });
  const foreign = rows.filter((row) => row.documentType === 'passport');
  const foreignSplit = countSplit(foreign);
  items.push({ label: 'Ngoài Việt Nam', value: realOnly ? foreignSplit.real : foreignSplit.total });
  return items;
}

function drawSideTable(doc, x, y, w, headers, rows, body, strong, rowH = 16) {
  const cols = headers.length;
  const labelW = cols === 2 ? w * 0.7 : w * 0.42;
  const numW = (w - labelW) / Math.max(1, cols - 1);
  let cursor = x;
  doc.rect(x, y, w, rowH).fill(NAVY);
  headers.forEach((header, index) => {
    const width = index === 0 ? labelW : numW;
    doc.font(strong).fontSize(7).fillColor('#FFFFFF').text(header, cursor + 4, y + Math.max(4, (rowH - 8) / 2), {
      width: width - 8,
      align: index === 0 ? 'left' : 'right',
    });
    cursor += width;
  });
  let rowY = y + rowH;
  rows.forEach((row, rowIndex) => {
    if (rowIndex % 2 === 1) doc.rect(x, rowY, w, rowH).fill(PALE);
    doc.rect(x, rowY, w, rowH).stroke(LINE);
    let cellX = x;
    row.forEach((cell, index) => {
      const width = index === 0 ? labelW : numW;
      doc.font(body).fontSize(7).fillColor(INK).text(String(cell), cellX + 4, rowY + Math.max(4, (rowH - 8) / 2), {
        width: width - 8,
        align: index === 0 ? 'left' : 'right',
      });
      cellX += width;
    });
    rowY += rowH;
  });
  return rowY;
}

function drawDayColumns(doc, dayRows, realOnly, state, ensure, body, strong) {
  if (dayRows.length <= 14) {
    const headers = realOnly
      ? ['Ngày', 'Khai báo đã lưu']
      : ['Ngày', 'Khai báo đã lưu', 'Khai báo thật', 'Dòng mẫu'];
    const widths = realOnly ? [360, 163] : [163, 120, 120, 120];
    const aligns = realOnly ? ['left', 'right'] : ['left', 'right', 'right', 'right'];
    const rowH = 18;
    const drawHead = () => {
      ensure(rowH + 4);
      let x = LEFT;
      doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).fill(NAVY);
      headers.forEach((header, index) => {
        doc.font(strong).fontSize(8).fillColor('#FFFFFF').text(header, x + 5, state.y + 5, {
          width: widths[index] - 10,
          align: aligns[index],
        });
        x += widths[index];
      });
      state.y += rowH;
    };
    drawHead();
    dayRows.forEach((row, rowIndex) => {
      if (state.y + rowH > CONTENT_BOTTOM) {
        doc.addPage();
        state.y = CONTENT_TOP;
        drawHead();
      }
      if (rowIndex % 2 === 1) doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).fill(PALE);
      doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).stroke(LINE);
      let x = LEFT;
      row.forEach((cell, index) => {
        doc.font(body).fontSize(8).fillColor(INK).text(String(cell), x + 5, state.y + 5, {
          width: widths[index] - 10,
          align: aligns[index],
        });
        x += widths[index];
      });
      state.y += rowH;
    });
    state.y += 10;
    return;
  }

  const half = Math.ceil(dayRows.length / 2);
  const leftRows = dayRows.slice(0, half);
  const rightRows = dayRows.slice(half);
  let rowH = 16;
  const gap = 11;
  const wholeTableH = rowH + half * rowH + 8;
  if (state.y + wholeTableH <= CONTENT_BOTTOM) {
    rowH = Math.max(16, Math.min(24, Math.floor((CONTENT_BOTTOM - state.y - 8) / (half + 1))));
  }
  const colW = (RIGHT - LEFT - gap) / 2;
  const headers = realOnly
    ? ['Ngày', 'Khai báo đã lưu']
    : ['Ngày', 'Đã lưu', 'Thật', 'Mẫu'];
  const widths = realOnly
    ? [colW * 0.62, colW * 0.38]
    : [colW * 0.34, colW * 0.22, colW * 0.22, colW * 0.22];
  let index = 0;
  const total = Math.max(leftRows.length, rightRows.length);
  while (index < total) {
    ensure(rowH * 3);
    const room = Math.max(1, Math.floor((CONTENT_BOTTOM - state.y - rowH) / rowH));
    const take = Math.min(room, total - index);
    const drawCol = (items, x) => {
      let y = state.y;
      let cursor = x;
      doc.rect(x, y, colW, rowH).fill(NAVY);
      headers.forEach((header, hi) => {
        doc.font(strong).fontSize(7).fillColor('#FFFFFF').text(header, cursor + 3, y + 4, {
          width: widths[hi] - 6,
          align: hi === 0 ? 'left' : 'right',
        });
        cursor += widths[hi];
      });
      y += rowH;
      for (let i = 0; i < take; i += 1) {
        const item = items[index + i];
        if (!item) continue;
        if (i % 2 === 1) doc.rect(x, y, colW, rowH).fill(PALE);
        doc.rect(x, y, colW, rowH).stroke(LINE);
        let cellX = x;
        item.forEach((value, cell) => {
          doc.font(body).fontSize(7).fillColor(INK).text(String(value), cellX + 3, y + Math.max(3, (rowH - 8) / 2), {
            width: widths[cell] - 6,
            align: cell === 0 ? 'left' : 'right',
          });
          cellX += widths[cell];
        });
        y += rowH;
      }
    };
    drawCol(leftRows, LEFT);
    drawCol(rightRows, LEFT + colW + gap);
    state.y += rowH + take * rowH + 8;
    index += take;
  }
}

function drawCompactComparison(doc, { x, y, w, h, chart, body, strong, realOnly }) {
  doc.roundedRect(x, y, w, h, 6).stroke(LINE);
  const chartW = Math.max(150, w * 0.58);
  drawBarChart(doc, {
    x: x + 6,
    y: y + 6,
    w: chartW - 8,
    h: h - 12,
    title: chart.title,
    points: chart.points,
    body,
    strong,
    realOnly,
  });
  const panelX = x + chartW + 4;
  const panelW = w - chartW - 12;
  doc.font(strong).fontSize(8).fillColor(NAVY).text('Số khai báo', panelX, y + 12, { width: panelW });
  let lineY = y + 30;
  const shown = chart.points.slice(0, 6);
  for (const point of shown) {
    const value = realOnly ? point.real : point.total;
    doc.font(body).fontSize(8).fillColor(INK).text(point.label, panelX, lineY, { width: panelW * 0.58 });
    doc.font(strong).fontSize(8).fillColor(NAVY).text(String(value), panelX + panelW * 0.58, lineY, {
      width: panelW * 0.42,
      align: 'right',
    });
    lineY += 16;
  }
  const total = chart.points.reduce((sum, point) => sum + (realOnly ? point.real : point.total), 0);
  doc.font(body).fontSize(8).fillColor(MUTED).text('Cộng kỳ này', panelX, y + h - 28, { width: panelW });
  doc.font(strong).fontSize(12).fillColor(NAVY).text(String(total), panelX, y + h - 18, { width: panelW });
}

function drawBreakdownPanel(doc, { x, y, w, h, title, items, body, strong }) {
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', LINE);
  doc.font(strong).fontSize(9).fillColor(NAVY).text(title, x + 8, y + 8, { width: w - 16 });
  const max = Math.max(1, ...items.map((item) => item.value));
  const rowH = Math.max(28, (h - 42) / Math.max(items.length, 1));
  items.forEach((item, index) => {
    const rowY = y + 30 + index * rowH;
    doc.font(body).fontSize(7.5).fillColor(INK).text(item.label, x + 8, rowY, { width: w - 16 });
    const barY = rowY + 12;
    const barW = w - 52;
    doc.roundedRect(x + 8, barY, barW, 8, 3).fill('#E6EEF2');
    const fillW = Math.max(item.value ? 6 : 0, (item.value / max) * barW);
    if (fillW > 0) doc.roundedRect(x + 8, barY, fillW, 8, 3).fill(TEAL);
    doc.font(strong).fontSize(8).fillColor(NAVY).text(String(item.value), x + w - 40, barY - 2, {
      width: 30,
      align: 'right',
    });
  });
}

function strokeRedFrame(doc, x, y, w, h) {
  doc.save();
  doc.lineWidth(2.25);
  doc.roundedRect(x, y, w, h, 6).stroke(RED);
  doc.restore();
}

function fillRepeatRemainder(doc, state, repeat, body, strong) {
  const room = CONTENT_BOTTOM - state.y;
  if (room < 48) return;
  doc.save();
  doc.lineWidth(2.25);
  doc.roundedRect(LEFT, state.y, RIGHT - LEFT, room, 6).fillAndStroke(RED_PALE, RED);
  doc.restore();
  const lines = repeat.count
    ? [
        `Danh sách ${repeat.count} khách lặp lại, kèm số lần và ngày giờ từng khai báo đã lưu.`,
        ...repeat.guests.map((guest) => `${guest.name} · ${guest.document} · ${guest.count} lần · ${guest.dates.join('; ')}`),
      ]
    : ['Không có khách lặp lại trong kỳ này.', 'Số khách lặp lại: 0.', repeat.rule];
  doc.font(strong).fontSize(11).fillColor(RED).text('Khách lặp lại trong kỳ báo cáo', LEFT + 12, state.y + 12, {
    width: RIGHT - LEFT - 24,
  });
  doc.font(body).fontSize(9).fillColor(INK).text(lines.join('\n'), LEFT + 12, state.y + 32, {
    width: RIGHT - LEFT - 24,
    height: room - 44,
    lineGap: 3,
  });
  state.y = CONTENT_BOTTOM;
}

function drawRepeatSection(doc, state, repeat, body, strong, ensure, heading, paragraph) {
  ensure(184);
  const frameTop = state.y;
  heading('Khách lặp lại');
  paragraph(repeat.rule);
  const cardTop = state.y;
  doc.save();
  doc.lineWidth(2);
  doc.roundedRect(LEFT, cardTop, 168, 64, 6).fillAndStroke(RED_PALE, RED);
  doc.roundedRect(LEFT + 178, cardTop, RIGHT - LEFT - 178, 64, 6).fillAndStroke('#FFFFFF', RED);
  doc.restore();
  doc.font(body).fontSize(8).fillColor(MUTED).text('Số khách lặp lại', LEFT + 10, cardTop + 10, { width: 148 });
  doc.font(strong).fontSize(20).fillColor(RED).text(String(repeat.count), LEFT + 10, cardTop + 28, { width: 148 });
  doc.font(body).fontSize(8.5).fillColor(INK).text(
    repeat.count
      ? `Có ${repeat.count} khách lặp lại trong kỳ này. Mỗi dòng ghi số lần xuất hiện và ngày giờ của từng khai báo đã lưu.`
      : 'Không có khách lặp lại trong kỳ này. Không có người nào có từ 3 khai báo đã lưu trở lên.',
    LEFT + 190,
    cardTop + 14,
    { width: RIGHT - LEFT - 202, lineGap: 2 },
  );
  state.y = cardTop + 76;
  if (repeat.count) {
    const headers = ['Họ và tên', 'Giấy tờ', 'Số lần', 'Ngày khai báo'];
    const widths = [150, 120, 52, RIGHT - LEFT - 322];
    const aligns = ['left', 'left', 'right', 'left'];
    const drawHead = () => {
      ensure(22);
      let x = LEFT;
      doc.rect(LEFT, state.y, RIGHT - LEFT, 18).fill(NAVY);
      headers.forEach((header, index) => {
        doc.font(strong).fontSize(8).fillColor('#FFFFFF').text(header, x + 5, state.y + 5, {
          width: widths[index] - 10,
          align: aligns[index],
        });
        x += widths[index];
      });
      state.y += 18;
    };
    drawHead();
    repeat.guests.forEach((guest, rowIndex) => {
      const dateText = guest.dates.join('; ');
      doc.font(body).fontSize(8);
      const textH = doc.heightOfString(dateText, { width: widths[3] - 10 });
      const rowH = Math.max(22, Math.ceil(textH) + 10);
      if (state.y + rowH > CONTENT_BOTTOM) {
        doc.addPage();
        state.y = CONTENT_TOP;
        drawHead();
      }
      doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).fill(rowIndex % 2 === 1 ? RED_PALE : '#FFFFFF');
      doc.save();
      doc.lineWidth(1.5);
      doc.rect(LEFT, state.y, RIGHT - LEFT, rowH).stroke(RED);
      doc.restore();
      const cells = [guest.name, guest.document, String(guest.count), dateText];
      let x = LEFT;
      cells.forEach((cell, index) => {
        doc.font(body).fontSize(8).fillColor(INK).text(String(cell), x + 5, state.y + 5, {
          width: widths[index] - 10,
          align: aligns[index],
        });
        x += widths[index];
      });
      state.y += rowH;
    });
    state.y += 8;
  }
  const frameBottom = Math.min(CONTENT_BOTTOM, state.y + 4);
  strokeRedFrame(doc, LEFT - 6, frameTop - 4, RIGHT - LEFT + 12, frameBottom - frameTop + 4);
  state.y = frameBottom + 8;
}

function drawGuestRow(doc, row, photosDir, state, body, strong, cardH = 104, gap = 8, repeatGuest = false) {
  const y = state.y;
  doc.save();
  if (repeatGuest) {
    doc.lineWidth(2.25);
    doc.roundedRect(LEFT, y, RIGHT - LEFT, cardH, 6).fillAndStroke(RED_PALE, RED);
  } else {
    doc.roundedRect(LEFT, y, RIGHT - LEFT, cardH, 6).stroke(LINE);
  }
  doc.restore();
  const contentTop = y + Math.max(8, (cardH - 96) / 2);
  const front = photoPath(photosDir, row.id, 'front');
  const back = photoPath(photosDir, row.id, 'back');
  drawThumb(doc, front, LEFT + 8, contentTop, row.documentType === 'passport' ? 'Hộ chiếu' : 'Mặt trước', body);
  if (row.documentType === 'passport') {
    drawThumb(doc, row.hasBack ? back : '', LEFT + 92, contentTop, 'Trang thêm', body);
  } else {
    drawThumb(doc, row.hasBack ? back : '', LEFT + 92, contentTop, 'Mặt sau', body);
  }
  const textX = LEFT + 180;
  doc.font(strong).fontSize(10).fillColor(NAVY).text(row.fullName, textX, contentTop, { width: 330 });
  const cccd = cccdOf(row);
  const passport = passportOf(row);
  const lines = [
    `Giới tính: ${row.gender || 'Chưa rõ'}`,
    `Độ tuổi tính từ ngày sinh: ${ageText(row)}`,
    `Số CCCD: ${cccd || 'không có'}`,
  ];
  if (passport) lines.push(`Số hộ chiếu: ${passport}`);
  lines.push(row.arrivalLabel ? `Giờ vào đảo: ${row.arrivalLabel} (giờ Việt Nam)` : 'Giờ vào đảo: Chưa ghi giờ vào');
  if (!row.departureLabel) lines.push('Giờ ra đảo: Chưa ghi giờ ra');
  else if (row.departureSource === 'bien-phong') lines.push(`Giờ ra đảo: ${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`);
  else lines.push(`Giờ ra đảo: ${row.departureLabel} (giờ Việt Nam)`);
  if (isSample(row)) lines.push('Dữ liệu mẫu, không phải khách thật');
  doc.font(body).fontSize(8).fillColor(INK).text(lines.join('\n'), textX, contentTop + 16, { width: 330, lineGap: 1 });
  state.y = y + cardH + gap;
}

function drawThumb(doc, file, x, y, label, body) {
  doc.font(body).fontSize(6.5).fillColor(MUTED).text(label, x, y, { width: 76, align: 'center' });
  const top = y + 10;
  if (file && fs.existsSync(file)) {
    try {
      doc.image(file, x, top, { fit: [76, 46], align: 'center', valign: 'center' });
      return;
    } catch (_) {
      // Fall through to the empty placeholder.
    }
  }
  doc.rect(x, top, 76, 46).fillAndStroke('#F4F7F8', LINE);
  doc.font(body).fontSize(7).fillColor(MUTED).text('Chưa có ảnh', x, top + 18, { width: 76, align: 'center' });
}

module.exports = { buildStyledPdf, PROVINCES, VIETNAM };
