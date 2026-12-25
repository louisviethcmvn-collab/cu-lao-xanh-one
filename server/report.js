const zlib = require('zlib');

function pad(value) {
  return String(value).padStart(2, '0');
}

function isDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function addDays(day, amount) {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + amount));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

function weekday(day) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

function mondayOf(day) {
  const shift = weekday(day) === 0 ? -6 : 1 - weekday(day);
  return addDays(day, shift);
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function daysBetween(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

function isoWeekMonday(year, week) {
  const jan4 = `${year}-01-04`;
  return addDays(mondayOf(jan4), (week - 1) * 7);
}

function parsePeriod(params, today) {
  const kind = String(params.get('period') || '').trim() || (params.get('from') || params.get('to') ? 'range' : 'day');
  if (kind === 'day') {
    const day = params.get('day') || today;
    if (!isDay(day)) return { error: 'bad-period' };
    return { kind, from: day, to: day, anchor: day, label: `Ngày ${day}`, file: day };
  }
  if (kind === 'range') {
    const from = params.get('from');
    const to = params.get('to');
    if (!isDay(from) || !isDay(to) || from > to) return { error: 'bad-period' };
    if (daysBetween(from, to).length > 366) return { error: 'range-too-long' };
    return { kind, from, to, anchor: to, label: `Từ ${from} đến ${to}`, file: `${from}_${to}` };
  }
  if (kind === 'week') {
    const raw = String(params.get('week') || params.get('day') || today);
    let monday;
    const iso = /^(\d{4})-W(\d{2})$/.exec(raw);
    if (iso) monday = isoWeekMonday(Number(iso[1]), Number(iso[2]));
    else if (isDay(raw)) monday = mondayOf(raw);
    else return { error: 'bad-period' };
    const sunday = addDays(monday, 6);
    return { kind, from: monday, to: sunday, anchor: monday, label: `Tuần ${monday} đến ${sunday}`, file: `tuan-${monday}` };
  }
  if (kind === 'month') {
    const raw = String(params.get('month') || (params.get('day') || today).slice(0, 7));
    const match = /^(\d{4})-(\d{2})$/.exec(raw);
    if (!match) return { error: 'bad-period' };
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) return { error: 'bad-period' };
    const from = `${match[1]}-${match[2]}-01`;
    const to = `${match[1]}-${match[2]}-${pad(lastDayOfMonth(year, month))}`;
    return { kind, from, to, anchor: from, label: `Tháng ${match[2]}/${match[1]}`, file: raw };
  }
  if (kind === 'year') {
    const raw = String(params.get('year') || (params.get('day') || today).slice(0, 4));
    if (!/^\d{4}$/.test(raw)) return { error: 'bad-period' };
    return { kind, from: `${raw}-01-01`, to: `${raw}-12-31`, anchor: `${raw}-01-01`, label: `Năm ${raw}`, file: raw };
  }
  return { error: 'bad-period' };
}

function periodQuery(period) {
  const query = new URLSearchParams({ period: period.kind });
  if (period.kind === 'day') query.set('day', period.from);
  if (period.kind === 'range') {
    query.set('from', period.from);
    query.set('to', period.to);
  }
  if (period.kind === 'week') query.set('week', period.from);
  if (period.kind === 'month') query.set('month', period.from.slice(0, 7));
  if (period.kind === 'year') query.set('year', period.from.slice(0, 4));
  return query.toString();
}

function isSample(row) {
  return String(row.fullName || '').startsWith('MẪU');
}

function cccdOf(row) {
  return row.documentType === 'passport' ? '' : String(row.idNumber || '');
}

function passportOf(row) {
  return row.documentType === 'passport' ? String(row.idNumber || '') : '';
}

function countSplit(rows) {
  const sample = rows.filter(isSample).length;
  return { total: rows.length, real: rows.length - sample, sample };
}

function personKey(row) {
  const idNumber = String(row.idNumber || '').trim().toUpperCase();
  if (row.documentType === 'passport') {
    if (idNumber) return `passport:${idNumber}`;
  } else if (idNumber) {
    return `cccd:${idNumber}`;
  }
  return `record:${row.id}`;
}

function personDocument(row) {
  if (row.documentType === 'passport') {
    const passport = passportOf(row);
    return passport ? `Hộ chiếu ${passport}` : 'Không có số giấy tờ';
  }
  const cccd = cccdOf(row);
  return cccd ? `CCCD ${cccd}` : 'Không có số giấy tờ';
}

function repeatGuests(rows, whenOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = personKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const guests = [];
  const keys = [];
  for (const [key, list] of groups.entries()) {
    if (list.length < 3) continue;
    const sorted = [...list].sort((a, b) => String(a.savedAt).localeCompare(String(b.savedAt)));
    const first = sorted[0];
    keys.push(key);
    guests.push({
      key,
      name: first.fullName || 'Chưa rõ',
      document: personDocument(first),
      count: sorted.length,
      dates: sorted.map((row) => whenOf(row)),
      ids: sorted.map((row) => row.id),
    });
  }
  guests.sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name), 'vi'));
  return {
    count: guests.length,
    guests,
    keys,
    rule: 'Khách lặp lại là người có hơn 2 khai báo đã lưu trong kỳ báo cáo, tức từ 3 khai báo trở lên. Cùng một người được nhận theo số CCCD. Nếu hồ sơ không có số CCCD thì dùng số hộ chiếu. Nếu cũng không có số giấy tờ thì giữ riêng từng hồ sơ, không gộp theo họ tên.',
  };
}

function monthsBetween(from, to) {
  const months = [];
  let cursor = from.slice(0, 7);
  const end = to.slice(0, 7);
  while (cursor <= end) {
    months.push(cursor);
    const [year, month] = cursor.split('-').map(Number);
    cursor = month === 12 ? `${year + 1}-01` : `${year}-${pad(month + 1)}`;
  }
  return months;
}

function yearsBetween(from, to) {
  const years = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    years.push(String(year));
  }
  return years;
}

function chartPoints(keys, labelOf, rows, keyOf) {
  return keys.map((key) => {
    const slice = rows.filter((row) => keyOf(row) === key);
    return { key, label: labelOf(key), ...countSplit(slice) };
  });
}

function chartsFor(period, rows, dayOf) {
  const dayKey = (row) => dayOf(row.savedAt);
  return {
    day: {
      title: `Biểu đồ so sánh lượng khách theo ngày, ${period.label}`,
      unit: 'ngày',
      points: chartPoints(
        daysBetween(period.from, period.to),
        (day) => `${day.slice(8)}/${day.slice(5, 7)}`,
        rows,
        dayKey,
      ),
    },
    month: {
      title: `Biểu đồ tháng, ${period.label}`,
      unit: 'tháng',
      points: chartPoints(
        monthsBetween(period.from, period.to),
        (month) => `${month.slice(5)}/${month.slice(0, 4)}`,
        rows,
        (row) => dayKey(row).slice(0, 7),
      ),
    },
    year: {
      title: `Biểu đồ năm, ${period.label}`,
      unit: 'năm',
      points: chartPoints(
        yearsBetween(period.from, period.to),
        (year) => year,
        rows,
        (row) => dayKey(row).slice(0, 4),
      ),
    },
  };
}

function relatedStats(anchor, rows, dayOf) {
  const weekFrom = mondayOf(anchor);
  const weekTo = addDays(weekFrom, 6);
  const month = anchor.slice(0, 7);
  const year = anchor.slice(0, 4);
  const monthTo = `${month}-${pad(lastDayOfMonth(Number(year), Number(month.slice(5, 7))))}`;
  const blocks = [
    { label: `Ngày ${anchor}`, from: anchor, to: anchor },
    { label: `Tuần ${weekFrom} đến ${weekTo}`, from: weekFrom, to: weekTo },
    { label: `Tháng ${month}`, from: `${month}-01`, to: monthTo },
    { label: `Năm ${year}`, from: `${year}-01-01`, to: `${year}-12-31` },
  ];
  return blocks.map((block) => {
    const slice = rows.filter((row) => {
      const day = dayOf(row.savedAt);
      return day >= block.from && day <= block.to;
    });
    return { ...block, ...countSplit(slice) };
  });
}

const GLYPHS = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ':': ['00000', '00100', '00000', '00000', '00000', '00100', '00000'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  l: ['01100', '00100', '00100', '00100', '00100', '00100', '01110'],
  m: ['00000', '00000', '11010', '10101', '10101', '10101', '10101'],
  p: ['00000', '00000', '11110', '10001', '11110', '10000', '10000'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
};

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

const CRC = crcTable();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function setPixel(rgba, width, height, x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = (y * width + x) * 4;
  rgba[index] = color[0];
  rgba[index + 1] = color[1];
  rgba[index + 2] = color[2];
  rgba[index + 3] = 255;
}

function fillRect(rgba, width, height, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) setPixel(rgba, width, height, xx, yy, color);
  }
}

function drawText(rgba, width, height, text, x, y, color, scale = 2) {
  let cursor = x;
  for (const char of String(text)) {
    const glyph = GLYPHS[char] || GLYPHS[' '];
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        if (glyph[row][col] !== '1') continue;
        fillRect(rgba, width, height, cursor + col * scale, y + row * scale, scale, scale, color);
      }
    }
    cursor += 6 * scale;
  }
}

function chartPng(chart, { realOnly = false } = {}) {
  const manyDays = chart.unit === 'ngày' && chart.points.length > 14;
  const width = manyDays ? 1680 : chart.points.length > 40 ? 1400 : 1100;
  const height = manyDays ? 640 : 340;
  const rgba = Buffer.alloc(width * height * 4, 255);
  const ink = [20, 40, 48];
  const grid = [210, 222, 226];
  const real = [20, 145, 155];
  const sample = [196, 146, 58];
  const left = 56;
  const right = 20;
  const top = 48;
  const bottom = manyDays ? 86 : 64;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const max = Math.max(
    1,
    ...chart.points.map((point) => (realOnly ? point.real : point.total)),
  );
  fillRect(rgba, width, height, 0, 0, width, height, [255, 255, 255]);
  const ticks = max <= 5 ? [...Array(max + 1).keys()] : [0, Math.round(max / 2), max];
  for (const value of ticks) {
    const y = top + plotH - Math.round((plotH * value) / max);
    fillRect(rgba, width, height, left, y, plotW, 1, grid);
    drawText(rgba, width, height, String(value), 8, y - 6, ink, 1);
  }
  fillRect(rgba, width, height, left, top + plotH, plotW, 2, ink);
  const slot = plotW / Math.max(chart.points.length, 1);
  const few = chart.points.length <= 3;
  const barW = few
    ? Math.max(36, Math.min(120, Math.floor(slot * 0.22)))
    : Math.max(2, Math.min(28, Math.floor(slot * 0.48)));
  const labelEvery = chart.points.length <= 31 ? 1 : Math.ceil(chart.points.length / 16);
  const showEveryCount = chart.points.length <= 31;
  const dayScale = slot >= 34 ? 2 : 1;
  chart.points.forEach((point, index) => {
    const x = left + Math.round(index * slot + slot / 2);
    const realH = Math.round((point.real / max) * plotH);
    const sampleH = realOnly ? 0 : Math.round((point.sample / max) * plotH);
    const stackH = realH + sampleH;
    const shown = realOnly ? point.real : point.total;
    if (realH > 0) fillRect(rgba, width, height, x - Math.floor(barW / 2), top + plotH - realH, barW, realH, real);
    if (sampleH > 0) fillRect(rgba, width, height, x - Math.floor(barW / 2), top + plotH - stackH, barW, sampleH, sample);
    if (showEveryCount || shown > 0) {
      const count = String(shown);
      const countScale = manyDays ? 2 : 1;
      const countW = count.length * 6 * countScale;
      drawText(rgba, width, height, count, x - Math.round(countW / 2), top + plotH - stackH - 8 - 7 * countScale, ink, countScale);
    }
    const showLabel = index % labelEvery === 0 || index === chart.points.length - 1 || (manyDays && shown > 0);
    if (showLabel) {
      const label = manyDays || (chart.unit === 'ngày' && slot < 36) ? String(point.key).slice(8) : point.label;
      const scale = manyDays ? dayScale : 1;
      const labelW = label.length * 6 * scale;
      fillRect(rgba, width, height, x, top + plotH, 1, 6, ink);
      drawText(rgba, width, height, label, x - Math.round(labelW / 2), top + plotH + 14, ink, scale);
    }
  });
  fillRect(rgba, width, height, left, 10, 10, 10, real);
  drawText(rgba, width, height, realOnly ? 'khai bao' : 'real', left + 14, 10, ink, 1);
  if (!realOnly) {
    fillRect(rgba, width, height, left + 70, 10, 10, 10, sample);
    drawText(rgba, width, height, 'sample', left + 84, 10, ink, 1);
  }
  return encodePng(width, height, rgba);
}

module.exports = {
  parsePeriod,
  periodQuery,
  isSample,
  cccdOf,
  passportOf,
  countSplit,
  chartsFor,
  relatedStats,
  chartPng,
  daysBetween,
  personKey,
  repeatGuests,
};
