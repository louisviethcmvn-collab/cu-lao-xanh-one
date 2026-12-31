const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { renderPortrait } = require('./portrait-card');

const DATA = path.join(__dirname, 'data');
const PORTRAITS = path.join(DATA, 'household-portraits');
const CARDS = path.join(DATA, 'household-cards');
const REPORT_PHOTOS = path.join(DATA, 'household-report-photos');
const STAYS = path.join(DATA, 'household-stays.json');
const REPORTS = path.join(DATA, 'household-reports.json');
const MASK = path.join(__dirname, 'card-assets', 'portrait_mask.png');
const ID_RE = /^CLX\.111\.\d{3}$/;
const CATEGORIES = ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'];

for (const dir of [PORTRAITS, CARDS, REPORT_PHOTOS]) fs.mkdirSync(dir, { recursive: true });

function readList(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeList(file, rows) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
  fs.renameSync(tmp, file);
}

function cleanText(value, max = 200) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function imageKind(bytes) {
  if (!bytes || bytes.length < 32) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.slice(0, 4).toString('ascii') === 'RIFF' && bytes.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function decodeImage(value, maxBytes = 8 * 1024 * 1024) {
  if (typeof value !== 'string' || value.length < 8) return null;
  const raw = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
  let bytes;
  try {
    bytes = Buffer.from(raw, 'base64');
  } catch (_) {
    return null;
  }
  if (bytes.length > maxBytes) return null;
  const kind = imageKind(bytes);
  return kind ? { bytes, kind } : null;
}

function validDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function portraitCardPath(id) {
  return ID_RE.test(id) ? path.join(CARDS, id + '.webp') : null;
}

function hasPortrait(id) {
  const file = portraitCardPath(id);
  return Boolean(file && fs.existsSync(file));
}

let portraitQueue = Promise.resolve();

async function writePortrait(id, approvedCard, image) {
  if (!ID_RE.test(id)) return { error: 'bad-id' };
  const out = path.join(CARDS, id + '.tmp.webp');
  try {
    const rendered = await renderPortrait(approvedCard, MASK, image.bytes);
    fs.writeFileSync(out, rendered);
    fs.writeFileSync(path.join(PORTRAITS, id + '.' + image.kind), image.bytes);
    fs.renameSync(out, portraitCardPath(id));
    for (const kind of ['jpg', 'png', 'webp']) {
      const other = path.join(PORTRAITS, id + '.' + kind);
      if (kind !== image.kind && fs.existsSync(other)) fs.unlinkSync(other);
    }
    fs.writeFileSync(path.join(PORTRAITS, id + '.json'), JSON.stringify({ id, updatedAt: new Date().toISOString() }));
    return { ok: true };
  } catch (error) {
    if (fs.existsSync(out)) fs.unlinkSync(out);
    if (error && error.message === 'bad-image') return { error: 'bad-image' };
    console.error('portrait render failed:', error && error.message);
    return { error: 'render-failed' };
  }
}

function savePortrait(id, approvedCard, image) {
  const task = portraitQueue.then(() => writePortrait(id, approvedCard, image));
  portraitQueue = task.catch(() => {});
  return task;
}

function portraitUpdatedAt(id) {
  const file = path.join(PORTRAITS, id + '.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).updatedAt || null;
  } catch (_) {
    return null;
  }
}

function acceptStay(body, household) {
  const documentType = body.documentType === 'passport' ? 'passport' : 'cccd';
  const row = {
    id: 'lt-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'),
    householdId: household.id,
    householdName: household.fullName,
    householdVillage: household.village || '',
    documentType,
    fullName: cleanText(body.fullName, 120),
    idNumber: cleanText(body.idNumber, 24).replace(/\s+/g, '').toUpperCase(),
    dateOfBirth: cleanText(body.dateOfBirth, 16),
    gender: cleanText(body.gender, 8),
    phone: cleanText(body.phone, 20),
    nationality: cleanText(body.nationality, 80),
    relation: cleanText(body.relation, 60),
    arrival: cleanText(body.arrival, 16),
    departure: cleanText(body.departure, 16),
    note: cleanText(body.note, 300),
    source: 'chu-ho',
    submittedAt: new Date().toISOString(),
  };
  if (!row.fullName || !row.idNumber || !row.phone) return { error: 'missing-fields' };
  if (!validDay(row.dateOfBirth)) return { error: 'birth' };
  if (row.gender !== 'Nam' && row.gender !== 'Nữ') return { error: 'gender' };
  if (!validDay(row.arrival) || !validDay(row.departure) || row.departure < row.arrival) return { error: 'dates' };
  if (documentType === 'cccd') {
    if (!/^\d{12}$/.test(row.idNumber)) return { error: 'cccd' };
    row.nationality = 'Việt Nam';
  } else {
    if (!/^[A-Z0-9]{5,20}$/.test(row.idNumber)) return { error: 'passport' };
    if (!row.nationality) return { error: 'nationality' };
  }
  row.stayDays = Math.round((Date.parse(row.departure) - Date.parse(row.arrival)) / 86400000) + 1;
  return { row };
}

function addStay(row) {
  const rows = readList(STAYS);
  rows.push(row);
  writeList(STAYS, rows);
}

function staysFor(householdId) {
  return readList(STAYS).filter((row) => !householdId || row.householdId === householdId).reverse();
}

function acceptReport(body, household) {
  const category = cleanText(body.category, 40);
  if (!CATEGORIES.includes(category)) return { error: 'category' };
  const photos = Array.isArray(body.photos) ? body.photos : body.photo ? [body.photo] : [];
  if (!photos.length) return { error: 'photo' };
  if (photos.length > 3) return { error: 'too-many-photos' };
  const decoded = [];
  for (const photo of photos) {
    const image = decodeImage(photo);
    if (!image) return { error: 'photo' };
    decoded.push(image);
  }
  const id = 'pa-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
  const files = decoded.map((image, index) => {
    const name = id + '-' + (index + 1) + '.' + image.kind;
    fs.writeFileSync(path.join(REPORT_PHOTOS, name), image.bytes);
    return name;
  });
  const row = {
    id,
    householdId: household.id,
    householdName: household.fullName,
    householdVillage: household.village || '',
    category,
    note: cleanText(body.note, 500),
    location: cleanText(body.location, 160),
    photos: files,
    submittedAt: new Date().toISOString(),
  };
  const rows = readList(REPORTS);
  rows.push(row);
  writeList(REPORTS, rows);
  return { row };
}

function reportsFor(householdId) {
  return readList(REPORTS).filter((row) => !householdId || row.householdId === householdId).reverse();
}

function reportPhotoPath(reportId, index) {
  const row = readList(REPORTS).find((item) => item.id === reportId);
  if (!row) return null;
  const name = row.photos[Number(index)];
  if (!name || !/^[a-z0-9-]+\.(jpg|png|webp)$/.test(name)) return null;
  return { row, file: path.join(REPORT_PHOTOS, name) };
}

module.exports = {
  CATEGORIES,
  decodeImage,
  portraitCardPath,
  hasPortrait,
  savePortrait,
  portraitUpdatedAt,
  acceptStay,
  addStay,
  staysFor,
  acceptReport,
  reportsFor,
  reportPhotoPath,
};
