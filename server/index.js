const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { forecast, declarationSeasons } = require('./forecast');
const { buildStyledPdf, PROVINCES, VIETNAM } = require('./report-pdf');
const {
  findById,
  passwordMatches: residentPasswordMatches,
  setPassword: setResidentPassword,
  publicCard,
  parseHouseholdQr,
  normalizeId,
} = require('./residents');
const {
  parsePeriod,
  periodQuery,
  isSample,
  cccdOf,
  passportOf,
  countSplit,
  chartsFor,
  relatedStats,
  chartPng,
  personKey,
  repeatGuests,
} = require('./report');
const householdServices = require('./household-services');
const congAn = require('./cong-an');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const PHOTOS = path.join(DATA, 'photos');
const EXPORTS = path.join(DATA, 'exports');
const INDEX = path.join(DATA, 'declarations.json');
const CHECKINS = path.join(DATA, 'checkins.json');
const PASSWORD_FILE = path.join(DATA, 'manage-password.txt');
const ADMIN_PASSWORD_FILE = path.join(DATA, 'admin-password.txt');
const ADMIN = path.join(ROOT, 'public', 'admin');
const ROLE_MANAGE = 'manage';
const ROLE_BIEN_PHONG = 'bien-phong';
const ROLE_ADMIN = 'admin-vdti';
const ROLE_RESIDENT = 'resident';
const ROLE_CONG_AN = 'cong-an';
const TOURIST = process.env.TOURIST_DIR || path.join(ROOT, '..', 'build', 'web');
const MANAGE = path.join(ROOT, 'public', 'manage');
const BIEN_PHONG = path.join(ROOT, 'public', 'bien-phong');
const CONG_AN = path.join(ROOT, 'public', 'cong-an');
const CONG_AN_PASSWORD_FILE = path.join(DATA, 'cong-an-password.txt');
const CU_DAN = path.join(ROOT, 'public', 'cu-dan');
const FONT = path.join(ROOT, '..', 'assets', 'fonts', 'Inter-Regular.ttf');
const FONT_SEMI = path.join(ROOT, '..', 'assets', 'fonts', 'Inter-SemiBold.ttf');
const LOGO = path.join(ROOT, 'assets', 'nhon_chau_logo.png');
const PORT = Number(process.env.PORT || 8090);
const HOST = process.env.HOST || '127.0.0.1';

fs.mkdirSync(PHOTOS, { recursive: true });
fs.mkdirSync(EXPORTS, { recursive: true });

const sessions = new Map();
const loginFails = new Map();

function readSecret(file, envName) {
  if (process.env[envName]) return process.env[envName];
  if (!fs.existsSync(file)) {
    const generated = crypto.randomBytes(9).toString('base64url');
    fs.writeFileSync(file, generated + '\n', { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

function password() {
  return readSecret(PASSWORD_FILE, 'CLX_MANAGE_PASSWORD');
}

function congAnPassword() {
  return readSecret(CONG_AN_PASSWORD_FILE, 'CLX_CONG_AN_PASSWORD');
}

function adminPassword() {
  let secret = readSecret(ADMIN_PASSWORD_FILE, 'CLX_ADMIN_PASSWORD');
  if (secret === password()) {
    secret = crypto.randomBytes(9).toString('base64url');
    if (!process.env.CLX_ADMIN_PASSWORD) {
      fs.writeFileSync(ADMIN_PASSWORD_FILE, secret + '\n', { mode: 0o600 });
    }
  }
  return secret;
}

function readIndex() {
  if (!fs.existsSync(INDEX)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeIndex(rows) {
  fs.writeFileSync(INDEX, JSON.stringify(rows, null, 2));
}

function saigonParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return {
    day: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
  };
}

function dayOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return saigonParts().day;
  return saigonParts(date).day;
}

function send(res, status, body, headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    'content-length': payload.length,
    ...headers,
  });
  res.end(payload);
}


const DECLARATION_CORS_ORIGINS = new Set([
  'https://cu-lao-xanh-one.onrender.com',
  'https://clx-one-preview.onrender.com',
]);

function declarationCorsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !DECLARATION_CORS_ORIGINS.has(origin)) return null;
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function applyDeclarationCors(req, res) {
  const headers = declarationCorsHeaders(req);
  if (!headers) return;
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
}

function json(res, status, value) {
  send(res, status, JSON.stringify(value), {
    'content-type': 'application/json; charset=utf-8',
  });
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too-large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function readSession(req, cookieName) {
  const token = cookies(req)[cookieName];
  const session = token && sessions.get(token);
  if (!session) return null;
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function sessionRole(req) {
  return (
    readSession(req, 'clx_admin')?.role ||
    readSession(req, 'clx_bien_phong')?.role ||
    readSession(req, 'clx_manage')?.role ||
    readSession(req, 'clx_cong_an')?.role ||
    null
  );
}

function authed(req) {
  const session = readSession(req, 'clx_manage');
  return Boolean(session && session.role === ROLE_MANAGE);
}

function requireAuth(req, res) {
  if (authed(req)) return true;
  json(res, 401, { ok: false, error: 'login-required' });
  return false;
}

function requireRole(req, res, role, cookieName) {
  const session = readSession(req, cookieName);
  if (session && session.role === role) return true;
  const other = sessionRole(req);
  json(res, other ? 403 : 401, {
    ok: false,
    error: other ? 'forbidden' : 'login-required',
  });
  return false;
}

function requireAdmin(req, res) {
  return requireRole(req, res, ROLE_ADMIN, 'clx_admin');
}

function passwordMatches(given, expected) {
  if (!given || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

function setSessionCookie(res, cookieName, token) {
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'set-cookie': `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`,
  });
  res.end(JSON.stringify({ ok: true }));
}

function clearSessionCookie(req, res, cookieName) {
  const token = cookies(req)[cookieName];
  if (token) sessions.delete(token);
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'set-cookie': `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
  });
  res.end(JSON.stringify({ ok: true }));
}

async function loginRole(req, res, { expected, cookieName, role }) {
  const ip = `${role}:${req.socket.remoteAddress || 'local'}`;
  const fail = loginFails.get(ip) || { count: 0, until: 0 };
  if (fail.until > Date.now()) return json(res, 429, { ok: false });
  let body = {};
  try {
    body = JSON.parse((await readBody(req, 4096)).toString('utf8'));
  } catch (_) {
    return json(res, 400, { ok: false });
  }
  const given = String(body.password || '');
  if (!passwordMatches(given, expected)) {
    fail.count += 1;
    if (fail.count >= 8) fail.until = Date.now() + 10 * 60 * 1000;
    loginFails.set(ip, fail);
    return json(res, 401, { ok: false });
  }
  loginFails.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { expires: Date.now() + 12 * 60 * 60 * 1000, role });
  return setSessionCookie(res, cookieName, token);
}


async function loginResident(req, res) {
  const ip = `resident:${req.socket.remoteAddress || 'local'}`;
  const fail = loginFails.get(ip) || { count: 0, until: 0 };
  if (fail.until > Date.now()) return json(res, 429, { ok: false });
  let body = {};
  try {
    body = JSON.parse((await readBody(req, 4096)).toString('utf8'));
  } catch (_) {
    return json(res, 400, { ok: false });
  }
  const resident = findById(body.id);
  const given = String(body.password || '');
  if (!resident || !residentPasswordMatches(resident.id, given)) {
    fail.count += 1;
    if (fail.count >= 12) fail.until = Date.now() + 10 * 60 * 1000;
    loginFails.set(ip, fail);
    return json(res, 401, { ok: false });
  }
  loginFails.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, {
    expires: Date.now() + 12 * 60 * 60 * 1000,
    role: ROLE_RESIDENT,
    residentId: normalizeId(resident.id),
  });
  return setSessionCookie(res, 'clx_cu_dan', token);
}

function residentSession(req) {
  const session = readSession(req, 'clx_cu_dan');
  if (!session || session.role !== ROLE_RESIDENT || !session.residentId) return null;
  return session;
}

function stayDaysInclusive(arrival, departure) {
  const start = Date.parse(`${arrival}T00:00:00Z`);
  const end = Date.parse(`${departure}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 86400000) + 1;
}

function applyDeclarationEdit(row, body) {
  const documentType = body.documentType === 'passport' ? 'passport' : row.documentType || 'cccd';
  const dateOfBirth = cleanText(body.dateOfBirth ?? row.dateOfBirth, 16);
  const age = ageFromBirth(dateOfBirth, dayOf(row.savedAt));
  const arrival = cleanText(body.arrival ?? row.arrival, 16);
  const departure = cleanText(body.departure ?? row.departure, 16);
  const stayDays = stayDaysInclusive(arrival, departure);
  const next = {
    ...row,
    documentType,
    fullName: cleanText(body.fullName ?? row.fullName, 120),
    idNumber: cleanText(body.idNumber ?? row.idNumber, 24).toUpperCase(),
    dateOfBirth,
    phone: cleanText(body.phone ?? row.phone, 20),
    address: cleanText(body.address ?? row.address, 240),
    gender: cleanText(body.gender ?? row.gender, 8),
    age,
    province: cleanText(body.province ?? row.province, 80),
    nationality: cleanText(body.nationality ?? row.nationality, 80),
    arrival,
    departure,
    stayDays: stayDays || 0,
  };
  if (!next.fullName || !next.idNumber || !next.phone || !next.address) return { error: 'missing-fields' };
  if (next.gender !== 'Nam' && next.gender !== 'Nữ') return { error: 'gender' };
  if (age == null) return { error: 'birth' };
  if (!stayDays) return { error: 'dates' };
  if (documentType === 'cccd') {
    if (!/^\d{12}$/.test(next.idNumber)) return { error: 'cccd' };
    if (!next.province) return { error: 'province' };
    next.nationality = next.nationality || 'Việt Nam';
  } else {
    if (!/^[A-Z0-9]{5,20}$/.test(next.idNumber)) return { error: 'passport' };
    if (!next.nationality) return { error: 'nationality' };
    next.province = '';
  }
  return { record: next };
}

function deleteDeclaration(id) {
  const rows = readIndex();
  const next = rows.filter((row) => row.id !== id);
  if (next.length === rows.length) return false;
  writeIndex(next);
  for (const side of ['front', 'back']) {
    const file = path.join(PHOTOS, `${id}-${side}.jpg`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  const checks = readCheckins();
  if (checks[id]) {
    delete checks[id];
    writeCheckins(checks);
  }
  return true;
}

function decodePhoto(value) {
  if (typeof value !== 'string' || value.length < 8) return null;
  const raw = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
  try {
    const bytes = Buffer.from(raw, 'base64');
    return bytes.length > 32 ? bytes : null;
  } catch (_) {
    return null;
  }
}

function cleanText(value, max = 200) {
  return String(value || '').trim().slice(0, max);
}

function ageFromBirth(dateOfBirth, onDay) {
  const birth = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateOfBirth || ''));
  const on = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(onDay || ''));
  if (!birth || !on) return null;
  const year = Number(birth[1]);
  const month = Number(birth[2]);
  const day = Number(birth[3]);
  let age = Number(on[1]) - year;
  if (Number(on[2]) < month || (Number(on[2]) === month && Number(on[3]) < day)) {
    age -= 1;
  }
  if (!Number.isInteger(age) || age < 0 || age > 120) return null;
  return age;
}

function withDerivedAge(row) {
  return { ...row, age: ageFromBirth(row.dateOfBirth, dayOf(row.savedAt)) };
}

function acceptDeclaration(body) {
  const documentType = body.documentType === 'passport' ? 'passport' : 'cccd';
  const savedAt = cleanText(body.savedAt, 40) || new Date().toISOString();
  const dateOfBirth = cleanText(body.dateOfBirth, 16);
  const age = ageFromBirth(dateOfBirth, dayOf(savedAt));
  const record = {
    id: cleanText(body.id, 80) || `kb-${Date.now()}`,
    documentType,
    fullName: cleanText(body.fullName, 120),
    idNumber: cleanText(body.idNumber, 24).toUpperCase(),
    dateOfBirth,
    phone: cleanText(body.phone, 20),
    address: cleanText(body.address, 240),
    gender: cleanText(body.gender, 8),
    age,
    province: cleanText(body.province, 80),
    nationality: cleanText(body.nationality, 80),
    arrival: cleanText(body.arrival, 16),
    departure: cleanText(body.departure, 16),
    stayDays: Number(body.stayDays) || 0,
    savedAt,
    receivedAt: new Date().toISOString(),
  };
  if (!/^\d{6}$/.test(record.id) && !/^kb-[A-Za-z0-9_-]+$/.test(record.id)) {
    return { error: 'bad-id' };
  }
  if (!record.fullName || !record.idNumber || !record.phone || !record.address) {
    return { error: 'missing-fields' };
  }
  if (record.gender !== 'Nam' && record.gender !== 'Nữ') return { error: 'gender' };
  if (age == null) {
    return { error: 'birth' };
  }
  if (documentType === 'cccd') {
    if (!/^\d{12}$/.test(record.idNumber)) return { error: 'cccd' };
    if (!record.province) return { error: 'province' };
    record.nationality = record.nationality || 'Việt Nam';
  } else {
    if (!/^[A-Z0-9]{5,20}$/.test(record.idNumber)) return { error: 'passport' };
    if (!record.nationality) return { error: 'nationality' };
    record.province = '';
  }
  const front = decodePhoto(body.frontJpeg);
  const back = decodePhoto(body.backJpeg);
  if (!front) return { error: 'photo' };
  if (documentType === 'cccd' && !back) return { error: 'photo' };
  return { record, front, back };
}

function readCheckins() {
  if (!fs.existsSync(CHECKINS)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(CHECKINS, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeCheckins(records) {
  fs.writeFileSync(CHECKINS, JSON.stringify(records, null, 2));
}

function stayLabel(iso) {
  const parts = saigonParts(new Date(iso));
  return `${parts.day} ${parts.time}`;
}

function stayOf(saved) {
  if (!saved || typeof saved !== 'object') {
    return {
      arrivedAt: null,
      arrivalLabel: null,
      departedAt: null,
      departureLabel: null,
      departureSource: null,
    };
  }
  const arrivedAt = saved.arrivedAt || saved.checkedInAt || null;
  const arrivalLabel = saved.arrivalLabel || (arrivedAt ? saved.label || stayLabel(arrivedAt) : null);
  const departedAt = saved.departedAt || null;
  const departureLabel = saved.departureLabel || (departedAt ? stayLabel(departedAt) : null);
  const departureSource = departedAt ? saved.departureSource || 'scan' : null;
  return { arrivedAt, arrivalLabel, departedAt, departureLabel, departureSource };
}

function stayFields(id) {
  const stay = stayOf(readCheckins()[id]);
  return {
    checkedIn: Boolean(stay.arrivedAt),
    checkedInAt: stay.arrivedAt,
    checkedInLabel: stay.arrivalLabel,
    arrivedAt: stay.arrivedAt,
    arrivalLabel: stay.arrivalLabel,
    departedAt: stay.departedAt,
    departureLabel: stay.departureLabel,
    departureSource: stay.departureSource,
    departedByStaff: stay.departureSource === 'bien-phong',
  };
}

function arrivalReportText(row) {
  return row.arrivalLabel ? `${row.arrivalLabel} (giờ Việt Nam)` : 'Chưa ghi giờ vào';
}

function departureReportText(row) {
  if (!row.departureLabel) return 'Chưa ghi giờ ra';
  if (row.departureSource === 'bien-phong') return `${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`;
  return `${row.departureLabel} (giờ Việt Nam)`;
}

function saigonLocalIso(day, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) || !/^\d{2}:\d{2}$/.test(String(time || ''))) return null;
  const date = new Date(`${day}T${time}:00+07:00`);
  if (Number.isNaN(date.getTime())) return null;
  const parts = saigonParts(date);
  if (parts.day !== day || parts.time !== time) return null;
  return date.toISOString();
}

function nextScanAction(stay) {
  if (!stay.arrivedAt) return 'arrival';
  if (!stay.departedAt) return 'departure';
  return 'complete';
}

function qrClean(value) {
  return String(value || '').replaceAll('|', ' ').replace(/\s+/g, ' ').trim();
}

function parseDeclarationQr(text) {
  const parts = String(text || '').trim().split('|');
  if (parts.length !== 7) return null;
  if (parts[0] !== 'CLX-KHAI-BAO' || parts[1] !== '1' || !parts[2]) return null;
  return {
    id: parts[2],
    fullName: parts[3],
    idNumber: parts[4],
    arrival: parts[5],
    departure: parts[6],
  };
}

function matchDeclarationQr(text) {
  let raw = String(text || '').trim();
  const compact = raw.replace(/\s+/g, '');
  if (/^\d{6}$/.test(compact)) raw = compact;
  const byId = realOnly(readIndex()).find((item) => item.id === raw);
  if (byId) return { row: withDerivedAge(byId) };
  const parsed = parseDeclarationQr(raw);
  if (!parsed) return { error: 'not-declaration' };
  const row = realOnly(readIndex()).find((item) => item.id === parsed.id);
  if (!row) return { error: 'not-found' };
  const same =
    qrClean(row.fullName) === qrClean(parsed.fullName) &&
    qrClean(row.idNumber).toUpperCase() === qrClean(parsed.idNumber).toUpperCase() &&
    qrClean(row.arrival) === qrClean(parsed.arrival) &&
    qrClean(row.departure) === qrClean(parsed.departure);
  if (!same) return { error: 'not-found' };
  return { row: withDerivedAge(row) };
}

function checkInView(row, photoBase) {
  const stay = stayFields(row.id);
  return {
    id: row.id,
    fullName: row.fullName,
    documentType: row.documentType,
    idNumber: row.idNumber,
    dateOfBirth: row.dateOfBirth,
    arrival: row.arrival,
    departure: row.departure,
    frontUrl: `${photoBase}/${encodeURIComponent(row.id)}/front`,
    ...stay,
    nextScan: nextScanAction(stay),
  };
}

function publicRecord(row, photoBase = '/api/manage/photo') {
  return {
    ...row,
    frontUrl: `${photoBase}/${encodeURIComponent(row.id)}/front`,
    backUrl: row.hasBack
      ? `${photoBase}/${encodeURIComponent(row.id)}/back`
      : null,
    ...stayFields(row.id),
  };
}


function congAnTourists() {
  return realOnly(readIndex())
    .map((row) => {
      const stay = stayFields(row.id);
      return {
        id: row.id,
        documentType: row.documentType,
        fullName: row.fullName,
        idNumber: row.idNumber,
        dateOfBirth: row.dateOfBirth,
        gender: row.gender,
        province: row.province || '',
        nationality: row.nationality || '',
        phone: row.phone,
        address: row.address || '',
        arrival: row.arrival,
        departure: row.departure,
        stayDays: row.stayDays,
        savedAt: row.savedAt,
        receivedAt: row.receivedAt || row.savedAt,
        age: row.age == null ? ageFromBirth(row.dateOfBirth, dayOf(row.savedAt)) : row.age,
        ...stay,
      };
    })
    .sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
}

function realOnly(rows) {
  return rows.filter((row) => !isSample(row));
}

const PROVINCE_MARKS = {
  'Thành phố Hà Nội': [105.85, 21.03],
  'Tỉnh Cao Bằng': [106.25, 22.67],
  'Tỉnh Tuyên Quang': [105.22, 21.82],
  'Tỉnh Điện Biên': [103.02, 21.39],
  'Tỉnh Lai Châu': [103.46, 22.4],
  'Tỉnh Sơn La': [103.91, 21.33],
  'Tỉnh Lào Cai': [103.97, 22.48],
  'Tỉnh Thái Nguyên': [105.83, 21.59],
  'Tỉnh Lạng Sơn': [106.76, 21.85],
  'Tỉnh Quảng Ninh': [107.29, 21.01],
  'Tỉnh Bắc Ninh': [106.08, 21.18],
  'Tỉnh Phú Thọ': [105.23, 21.32],
  'Thành phố Hải Phòng': [106.68, 20.86],
  'Tỉnh Hưng Yên': [106.05, 20.65],
  'Tỉnh Ninh Bình': [105.97, 20.25],
  'Tỉnh Thanh Hóa': [105.78, 19.81],
  'Tỉnh Nghệ An': [105.68, 18.67],
  'Tỉnh Hà Tĩnh': [105.9, 18.34],
  'Tỉnh Quảng Trị': [107.1, 16.75],
  'Thành phố Huế': [107.59, 16.46],
  'Thành phố Đà Nẵng': [108.22, 16.05],
  'Tỉnh Quảng Ngãi': [108.8, 15.12],
  'Tỉnh Gia Lai': [108.0, 13.98],
  'Tỉnh Khánh Hòa': [109.19, 12.24],
  'Tỉnh Đắk Lắk': [108.05, 12.67],
  'Tỉnh Lâm Đồng': [108.44, 11.94],
  'Tỉnh Đồng Nai': [107.18, 10.95],
  'Thành phố Hồ Chí Minh': [106.7, 10.78],
  'Tỉnh Tây Ninh': [106.1, 11.31],
  'Tỉnh Đồng Tháp': [105.63, 10.46],
  'Tỉnh Vĩnh Long': [105.97, 10.25],
  'Tỉnh An Giang': [105.12, 10.52],
  'Thành phố Cần Thơ': [105.78, 10.03],
  'Tỉnh Cà Mau': [105.15, 9.18],
};

const WEATHER_LABELS = {
  0: 'Trời quang',
  1: 'Ít mây',
  2: 'Có mây',
  3: 'Nhiều mây',
  45: 'Sương mù',
  48: 'Sương mù',
  51: 'Mưa phùn nhẹ',
  53: 'Mưa phùn',
  55: 'Mưa phùn dày',
  61: 'Mưa nhẹ',
  63: 'Mưa',
  65: 'Mưa to',
  80: 'Mưa rào nhẹ',
  81: 'Mưa rào',
  82: 'Mưa rào to',
  95: 'Dông',
  96: 'Dông kèm mưa đá',
  99: 'Dông kèm mưa đá',
};

let weatherCache = { at: 0, value: null };

async function islandWeather() {
  if (weatherCache.value && Date.now() - weatherCache.at < 10 * 60 * 1000) return weatherCache.value;
  const unavailable = {
    available: false,
    place: 'Cù Lao Xanh, Nhơn Châu',
    message: 'Chưa lấy được thời tiết Cù Lao Xanh. Không dùng số liệu ước tính.',
  };
  try {
    const response = await fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=13.613&longitude=109.248&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FSaigon',
      { signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) return unavailable;
    const payload = await response.json();
    const current = payload && payload.current;
    if (!current || typeof current.temperature_2m !== 'number') return unavailable;
    const observed = String(current.time || '').replace('T', ' ');
    const wave = await islandWave();
    const value = {
      available: true,
      place: 'Cù Lao Xanh, Nhơn Châu',
      temperature: current.temperature_2m,
      humidity: current.relative_humidity_2m,
      wind: current.wind_speed_10m,
      summary: WEATHER_LABELS[current.weather_code] || 'Đã có số đo thời tiết',
      observedAt: observed,
      source: 'Open-Meteo',
      wave,
    };
    weatherCache = { at: Date.now(), value };
    return value;
  } catch (_) {
    return unavailable;
  }
}

async function islandWave() {
  const unavailable = {
    available: false,
    message: 'Chưa lấy được sóng biển Cù Lao Xanh. Không dùng số liệu ước tính.',
  };
  try {
    const response = await fetch(
      'https://marine-api.open-meteo.com/v1/marine?latitude=13.613&longitude=109.248&current=wave_height&timezone=Asia%2FSaigon',
      { signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) return unavailable;
    const payload = await response.json();
    const current = payload && payload.current;
    if (!current || typeof current.wave_height !== 'number') return unavailable;
    return {
      available: true,
      height: current.wave_height,
      observedAt: String(current.time || '').replace('T', ' '),
      source: 'Open-Meteo Marine',
    };
  } catch (_) {
    return unavailable;
  }
}

function guestStatus(stay) {
  if (stay.departedAt) return 'Đã rời đảo';
  if (stay.arrivedAt) return 'Đã lên đảo';
  return 'Chờ kiểm tra';
}

function handledToday(row, stay, today) {
  if (row.arrival === today) return true;
  if (stay.arrivedAt && dayOf(stay.arrivedAt) === today) return true;
  if (stay.departedAt && dayOf(stay.departedAt) === today) return true;
  return false;
}

function dashboardAgeGroup(age) {
  if (age == null) return 'Chưa rõ';
  if (age < 18) return 'Dưới 18';
  if (age <= 30) return '18–30';
  if (age <= 45) return '31–45';
  if (age <= 60) return '46–60';
  return 'Trên 60';
}

function regionOf(province) {
  const found = PROVINCES.find((item) => item[0] === province);
  return found ? found[1] : '';
}

async function dashboardPayload() {
  const today = saigonParts().day;
  const saved = realOnly(readIndex()).map(withDerivedAge);
  const checkins = readCheckins();
  const guests = [];
  const recentScans = [];
  const counts = { total: 0, arrived: 0, waiting: 0, departed: 0 };
  const gender = { Nam: 0, Nữ: 0, Khác: 0 };
  const ages = { 'Dưới 18': 0, '18–30': 0, '31–45': 0, '46–60': 0, 'Trên 60': 0 };
  const provinces = {};
  for (const row of saved) {
    const stay = stayOf(checkins[row.id]);
    if (stay.arrivedAt && dayOf(stay.arrivedAt) === today) {
      recentScans.push({
        id: row.id,
        name: row.fullName,
        kind: 'arrival',
        label: stay.arrivalLabel,
        at: stay.arrivedAt,
      });
    }
    if (stay.departedAt && dayOf(stay.departedAt) === today) {
      recentScans.push({
        id: row.id,
        name: row.fullName,
        kind: stay.departureSource === 'bien-phong' ? 'departure-staff' : 'departure',
        label: stay.departureLabel,
        at: stay.departedAt,
      });
    }
    if (!handledToday(row, stay, today)) continue;
    guests.push(row);
    counts.total += 1;
    const status = guestStatus(stay);
    if (status === 'Đã rời đảo') counts.departed += 1;
    else if (status === 'Đã lên đảo') counts.arrived += 1;
    else counts.waiting += 1;
    if (row.gender === 'Nam' || row.gender === 'Nữ') gender[row.gender] += 1;
    else gender['Khác'] += 1;
    const age = ageFromBirth(row.dateOfBirth, today);
    const group = dashboardAgeGroup(age);
    ages[group] = (ages[group] || 0) + 1;
    if (row.documentType === 'passport') bump(provinces, row.nationality || 'Ngoài Việt Nam');
    else bump(provinces, row.province);
  }
  recentScans.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const origins = Object.entries(provinces).map(([province, count]) => {
    const mark = PROVINCE_MARKS[province];
    return {
      province,
      region: regionOf(province),
      count,
      lon: mark ? mark[0] : null,
      lat: mark ? mark[1] : null,
    };
  }).sort((a, b) => b.count - a.count || a.province.localeCompare(b.province, 'vi'));
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Saigon',
  }).format(new Date());
  return {
    today,
    todayLabel: weekday,
    weather: await islandWeather(),
    counts,
    declarationsToday: counts.total,
    arrivalsToday: counts.arrived,
    gender,
    ages,
    origins,
    outline: VIETNAM,
    recentScans: recentScans.slice(0, 8),
    mapNote:
      'Khách trong ngày gồm khai báo có ngày đến hôm nay, hoặc đã được ghi giờ vào hay giờ ra hôm nay, giờ Việt Nam. Điểm trên bản đồ là tỉnh thành trên khai báo đã lưu. Không thêm khách hoặc địa điểm.',
  };
}

function rowsForDay(day) {
  return rowsForRange(day, day);
}

function rowsForRange(from, to, source = readIndex()) {
  return source
    .filter((row) => {
      const day = dayOf(row.savedAt);
      return day >= from && day <= to;
    })
    .map(withDerivedAge)
    .map((row) => ({
      ...row,
      ...stayFields(row.id),
    }))
    .sort((a, b) => String(a.savedAt).localeCompare(String(b.savedAt)));
}

function periodFromRequest(url) {
  return parsePeriod(url.searchParams, saigonParts().day);
}

function reportFor(period, { real = false } = {}) {
  const source = real ? realOnly(readIndex()) : readIndex();
  const rows = rowsForRange(period.from, period.to, source);
  const charts = chartsFor(period, rows, dayOf);
  const today = saigonParts().day;
  const anchor = today >= period.from && today <= period.to ? today : period.anchor;
  return {
    period,
    rows,
    stats: statsFor(rows),
    chart: charts.day,
    charts,
    related: relatedStats(anchor, source.map(withDerivedAge), dayOf),
    counts: countSplit(rows),
    repeat: repeatGuests(rows, (row) => submittedLabel(row.savedAt)),
    chartImage: chartPng(charts.day, { realOnly: real }),
    chartImages: {
      day: chartPng(charts.day, { realOnly: real }),
      month: chartPng(charts.month, { realOnly: real }),
      year: chartPng(charts.year, { realOnly: real }),
    },
  };
}

const AGE_GROUPS = ['16–25', '26–40', '41–60', 'Trên 60'];

function ageGroup(age) {
  if (age < 16) return 'Dưới 16';
  if (age <= 25) return '16–25';
  if (age <= 40) return '26–40';
  if (age <= 60) return '41–60';
  return 'Trên 60';
}

function orderedAgeStats(counts) {
  const ages = {};
  if (counts['Dưới 16']) ages['Dưới 16'] = counts['Dưới 16'];
  for (const label of AGE_GROUPS) ages[label] = counts[label] || 0;
  if (counts['Chưa rõ']) ages['Chưa rõ'] = counts['Chưa rõ'];
  return ages;
}

function bump(map, key) {
  const label = key || 'Chưa rõ';
  map[label] = (map[label] || 0) + 1;
}

function statsFor(rows) {
  const gender = {};
  const ages = {};
  const provinces = {};
  const nationalities = {};
  const types = { 'Công dân Việt Nam': 0, 'Khách nước ngoài': 0 };
  for (const row of rows) {
    bump(gender, row.gender);
    const age = ageFromBirth(row.dateOfBirth, dayOf(row.savedAt));
    bump(ages, age == null ? 'Chưa rõ' : ageGroup(age));
    if (row.documentType === 'passport') {
      types['Khách nước ngoài'] += 1;
      bump(nationalities, row.nationality);
    } else {
      types['Công dân Việt Nam'] += 1;
      bump(provinces, row.province);
    }
  }
  const counts = countSplit(rows);
  return {
    total: rows.length,
    real: counts.real,
    sample: counts.sample,
    types,
    gender,
    ages: orderedAgeStats(ages),
    provinces,
    nationalities,
  };
}

function dmyText(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(day || '');
}

function submittedLabel(iso) {
  const parts = saigonParts(new Date(iso));
  return `${parts.day} ${parts.time}`;
}

function ageLabel(row) {
  return row.age == null ? 'Chưa rõ' : row.age;
}

const EXCEL_LINE = { style: 'thin', color: { argb: 'FFD1DBE5' } };
const EXCEL_BORDER = { top: EXCEL_LINE, left: EXCEL_LINE, bottom: EXCEL_LINE, right: EXCEL_LINE };
const EXCEL_RED = { style: 'medium', color: { argb: 'FFC62828' } };

function paintExcelRedFrame(sheet, rowStart, rowEnd, colStart, colEnd) {
  for (let row = rowStart; row <= rowEnd; row += 1) {
    for (let col = colStart; col <= colEnd; col += 1) {
      const cell = sheet.getCell(row, col);
      const border = { ...(cell.border || EXCEL_BORDER) };
      if (row === rowStart) border.top = EXCEL_RED;
      if (row === rowEnd) border.bottom = EXCEL_RED;
      if (col === colStart) border.left = EXCEL_RED;
      if (col === colEnd) border.right = EXCEL_RED;
      cell.border = border;
    }
  }
}

function styleExcelRange(sheet, row, colStart, colEnd, value, { bold = false, fill, align = 'left', size = 10, color = 'FF1F3048' } = {}) {
  if (colEnd > colStart) sheet.mergeCells(row, colStart, row, colEnd);
  for (let col = colStart; col <= colEnd; col += 1) {
    const cell = sheet.getCell(row, col);
    cell.border = EXCEL_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
    if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
  }
  const cell = sheet.getCell(row, colStart);
  cell.value = value;
  cell.font = { bold, size, color: { argb: color } };
  cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
}

function addExcelLogoHeader(book, sheet, period) {
  sheet.spliceRows(1, 0, [], [], []);
  sheet.getRow(1).height = 24;
  sheet.getRow(2).height = 18;
  sheet.getRow(3).height = 8;
  if (fs.existsSync(LOGO)) {
    const imageId = book.addImage({ filename: LOGO, extension: 'png' });
    sheet.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 48, height: 48 } });
  }
  sheet.mergeCells('C1:G1');
  sheet.getCell('C1').value = 'Nhơn Châu';
  sheet.getCell('C1').font = { bold: true, size: 16, color: { argb: 'FF0A1F3B' } };
  sheet.mergeCells('C2:H2');
  sheet.getCell('C2').value = `Báo cáo khai báo khách · ${period.label}`;
  sheet.getCell('C2').font = { size: 10, color: { argb: 'FF1F3048' } };
  sheet.headerFooter.oddHeader = '&LNhơn Châu&CBáo cáo khai báo khách';
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9;
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 1;
  sheet.pageSetup.horizontalCentered = true;
  sheet.pageSetup.margins = { left: 0.35, right: 0.35, top: 0.5, bottom: 0.35, header: 0.2, footer: 0.2 };
  sheet.pageSetup.horizontalDpi = 300;
  sheet.pageSetup.verticalDpi = 300;
}

async function buildExcel(period, { real = false } = {}) {
  const report = reportFor(period, { real });
  const { rows, stats, charts, related, counts, repeat } = report;
  const repeatKeys = new Set(repeat.keys || []);
  const book = new ExcelJS.Workbook();
  book.creator = 'CLX ONE';
  const sheet = book.addWorksheet('Khai bao');
  sheet.columns = [
    { header: 'Thời điểm gửi', key: 'submitted', width: 16 },
    { header: 'Loại khách', key: 'type', width: 14 },
    { header: 'Họ và tên', key: 'name', width: 18 },
    { header: 'Loại giấy tờ', key: 'doc', width: 10 },
    { header: 'Số CCCD', key: 'cccd', width: 15 },
    { header: 'Số hộ chiếu', key: 'passport', width: 12 },
    { header: 'Ngày sinh', key: 'birth', width: 12 },
    { header: 'Giới tính', key: 'gender', width: 9 },
    { header: 'Độ tuổi', key: 'age', width: 8 },
    { header: 'Số điện thoại', key: 'phone', width: 13 },
    { header: 'Địa chỉ', key: 'address', width: 18 },
    { header: 'Đến từ tỉnh/thành', key: 'province', width: 14 },
    { header: 'Quốc tịch', key: 'nationality', width: 11 },
    { header: 'Ngày đến', key: 'arrival', width: 12 },
    { header: 'Ngày rời', key: 'departure', width: 12 },
    { header: 'Số ngày', key: 'stay', width: 8 },
    { header: 'Ghi chú', key: 'note', width: 14 },
    { header: 'Giờ vào đảo', key: 'islandArrival', width: 22 },
    { header: 'Giờ ra đảo', key: 'islandDeparture', width: 26 },
    { header: 'Ảnh giấy tờ', key: 'photos', width: 12 },
  ];
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 1;
  addExcelLogoHeader(book, sheet, period);
  for (const row of rows) {
    sheet.addRow({
      submitted: submittedLabel(row.savedAt),
      type: row.documentType === 'passport' ? 'Khách nước ngoài' : 'Công dân Việt Nam',
      name: row.fullName,
      doc: row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD',
      cccd: cccdOf(row),
      passport: passportOf(row),
      birth: row.dateOfBirth,
      gender: row.gender,
      age: ageLabel(row),
      phone: row.phone,
      address: row.address,
      province: row.province,
      nationality: row.nationality,
      arrival: row.arrival,
      departure: row.departure,
      stay: row.stayDays,
      note: !real && isSample(row) ? 'Dữ liệu mẫu, không phải khách thật' : '',
      islandArrival: row.arrivalLabel || 'Chưa ghi giờ vào',
      islandDeparture: !row.departureLabel
        ? 'Chưa ghi giờ ra'
        : row.departureSource === 'bien-phong'
          ? `${row.departureLabel} · biên phòng ghi`
          : row.departureLabel,
      photos: row.hasBack ? 'Ảnh nằm trong file PDF cùng kỳ' : 'Ảnh hộ chiếu nằm trong file PDF cùng kỳ',
    });
    const excelRow = sheet.lastRow;
    excelRow.height = 72;
    excelRow.alignment = { wrapText: true, vertical: 'middle' };
    if (repeatKeys.has(personKey(row))) {
      for (let col = 1; col <= 22; col += 1) {
        const cell = excelRow.getCell(col);
        cell.border = { top: EXCEL_RED, left: EXCEL_RED, bottom: EXCEL_RED, right: EXCEL_RED };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDECEC' } };
      }
    }
    const front = path.join(PHOTOS, `${row.id}-front.jpg`);
    const back = path.join(PHOTOS, `${row.id}-back.jpg`);
    if (fs.existsSync(front)) {
      const imageId = book.addImage({ filename: front, extension: 'jpeg' });
      sheet.addImage(imageId, {
        tl: { col: 20, row: excelRow.number - 1 },
        ext: { width: 88, height: 54 },
      });
    }
    if (row.hasBack && fs.existsSync(back)) {
      const imageId = book.addImage({ filename: back, extension: 'jpeg' });
      sheet.addImage(imageId, {
        tl: { col: 21, row: excelRow.number - 1 },
        ext: { width: 88, height: 54 },
      });
    }
  }
  sheet.addRow([]);
  const dayTitleRow = sheet.addRow([]);
  styleExcelRange(sheet, dayTitleRow.number, 1, 22, 'Chi tiết khai báo theo từng ngày trong kỳ đang xuất', {
    bold: true,
    size: 12,
    color: 'FF0A1F3B',
  });
  dayTitleRow.height = 22;
  const dayPoints = charts.day.points;
  const dayHalf = Math.ceil(dayPoints.length / 2);
  const dayHeaderRow = sheet.addRow([]);
  styleExcelRange(sheet, dayHeaderRow.number, 1, 7, 'Ngày', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(sheet, dayHeaderRow.number, 8, 10, 'Khai báo đã lưu', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  styleExcelRange(sheet, dayHeaderRow.number, 12, 18, 'Ngày', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(sheet, dayHeaderRow.number, 19, 22, 'Khai báo đã lưu', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  dayHeaderRow.height = 22;
  for (let index = 0; index < dayHalf; index += 1) {
    const left = dayPoints[index];
    const right = dayPoints[index + dayHalf];
    const dayRow = sheet.addRow([]);
    const fill = index % 2 === 1 ? 'FFF5FAFC' : 'FFFFFFFF';
    styleExcelRange(sheet, dayRow.number, 1, 7, left ? left.key : '', { fill });
    styleExcelRange(sheet, dayRow.number, 8, 10, left ? (real ? left.real : left.total) : '', { fill, align: 'right' });
    styleExcelRange(sheet, dayRow.number, 12, 18, right ? right.key : '', { fill });
    styleExcelRange(sheet, dayRow.number, 19, 22, right ? (real ? right.real : right.total) : '', { fill, align: 'right' });
    dayRow.height = 52;
  }
  sheet.getColumn(21).width = 14;
  sheet.getColumn(22).width = 14;
  sheet.getRow(4).height = 28;
  sheet.getRow(4).alignment = { wrapText: true, vertical: 'middle' };
  sheet.getCell(4, 21).value = 'Ảnh mặt trước';
  sheet.getCell(4, 22).value = 'Ảnh mặt sau';
  const summary = book.addWorksheet('Thong ke');
  addExcelLogoHeader(book, summary, period);
  const summaryWidths = [24, 16, 14, 3, 22, 12, 3, 16, 12, 3, 28, 12];
  summaryWidths.forEach((width, index) => {
    summary.getColumn(index + 1).width = width;
  });
  const factRows = [
    ['Kỳ báo cáo', period.label],
    ['Từ ngày', period.from],
    ['Đến ngày', period.to],
    ['Khai báo đã lưu', counts.total],
    ['Khách lặp lại', repeat.count],
    ['Độ tuổi', 'Tính từ ngày sinh'],
  ];
  if (!real) {
    factRows.splice(4, 0, ['Khai báo thật', counts.real], ['Dòng mẫu', counts.sample]);
  }
  factRows.forEach((fact, index) => {
    const rowNumber = 4 + index;
    styleExcelRange(summary, rowNumber, 1, 2, fact[0], { bold: true, fill: 'FFF5FAFC' });
    styleExcelRange(summary, rowNumber, 3, 3, fact[1], { align: 'right' });
    summary.getRow(rowNumber).height = 20;
  });
  styleExcelRange(summary, 4, 5, 6, 'Loại khách', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, 4, 8, 9, 'Giới tính', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, 4, 11, 12, 'Nhóm tuổi', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  Object.entries(stats.types).forEach(([key, value], index) => {
    styleExcelRange(summary, 5 + index, 5, 5, key, { fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
    styleExcelRange(summary, 5 + index, 6, 6, value, { align: 'right', fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
  });
  Object.entries(stats.gender).forEach(([key, value], index) => {
    styleExcelRange(summary, 5 + index, 8, 8, key, { fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
    styleExcelRange(summary, 5 + index, 9, 9, value, { align: 'right', fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
  });
  Object.entries(stats.ages).forEach(([key, value], index) => {
    styleExcelRange(summary, 5 + index, 11, 11, key, { fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
    styleExcelRange(summary, 5 + index, 12, 12, value, { align: 'right', fill: index % 2 ? 'FFF5FAFC' : 'FFFFFFFF' });
  });
  const relatedStart = 4 + factRows.length + 1;
  styleExcelRange(summary, relatedStart, 1, 2, 'Kỳ thống kê', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, relatedStart, 3, 3, 'Khai báo đã lưu', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  related.forEach((item, index) => {
    const rowNumber = relatedStart + 1 + index;
    const fill = index % 2 ? 'FFF5FAFC' : 'FFFFFFFF';
    styleExcelRange(summary, rowNumber, 1, 2, item.label, { fill });
    styleExcelRange(summary, rowNumber, 3, 3, real ? item.real : item.total, { align: 'right', fill });
    summary.getRow(rowNumber).height = 20;
  });
  if (period.kind === 'range') {
    const rangeRow = relatedStart + 1 + related.length;
    styleExcelRange(summary, rangeRow, 1, 2, period.label, { fill: 'FFFFFFFF' });
    styleExcelRange(summary, rangeRow, 3, 3, real ? counts.real : counts.total, { align: 'right' });
  }
  const provinceStart = relatedStart + related.length + (period.kind === 'range' ? 2 : 1) + 1;
  styleExcelRange(summary, provinceStart, 1, 2, 'Tỉnh/thành', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, provinceStart, 3, 3, 'Số lượng', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  styleExcelRange(summary, provinceStart, 5, 8, 'Tỉnh/thành', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, provinceStart, 9, 9, 'Số lượng', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  styleExcelRange(summary, provinceStart, 11, 11, 'Quốc tịch', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, provinceStart, 12, 12, 'Số lượng', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  const provinceHalf = Math.ceil(PROVINCES.length / 2);
  for (let index = 0; index < provinceHalf; index += 1) {
    const rowNumber = provinceStart + 1 + index;
    const fill = index % 2 ? 'FFF5FAFC' : 'FFFFFFFF';
    const left = PROVINCES[index];
    const right = PROVINCES[index + provinceHalf];
    styleExcelRange(summary, rowNumber, 1, 2, left[0], { fill, size: 9 });
    styleExcelRange(summary, rowNumber, 3, 3, stats.provinces[left[0]] || 0, { align: 'right', fill, size: 9 });
    if (right) {
      styleExcelRange(summary, rowNumber, 5, 8, right[0], { fill, size: 9 });
      styleExcelRange(summary, rowNumber, 9, 9, stats.provinces[right[0]] || 0, { align: 'right', fill, size: 9 });
    }
    summary.getRow(rowNumber).height = 18;
  }
  const nationalityEntries = Object.entries(stats.nationalities);
  if (!nationalityEntries.length) nationalityEntries.push(['Không có khách nước ngoài', 0]);
  nationalityEntries.forEach(([key, value], index) => {
    const rowNumber = provinceStart + 1 + index;
    const fill = index % 2 ? 'FFF5FAFC' : 'FFFFFFFF';
    styleExcelRange(summary, rowNumber, 11, 11, key, { fill, size: 9 });
    styleExcelRange(summary, rowNumber, 12, 12, value, { align: 'right', fill, size: 9 });
  });
  const noteRow = provinceStart + 2 + nationalityEntries.length;
  styleExcelRange(summary, noteRow, 11, 12, 'Ghi chú mùa', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, noteRow + 1, 11, 12, forecast.forecastNote, { size: 8, fill: 'FFF5FAFC' });
  summary.getRow(noteRow + 1).height = 48;
  const dayStart = provinceStart + provinceHalf + 2;
  styleExcelRange(summary, dayStart, 1, 12, 'Chi tiết khai báo theo từng ngày trong kỳ đang xuất', {
    bold: true,
    size: 12,
    color: 'FF0A1F3B',
  });
  styleExcelRange(summary, dayStart + 1, 1, 2, 'Ngày', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, dayStart + 1, 3, 3, 'Khai báo đã lưu', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  styleExcelRange(summary, dayStart + 1, 5, 8, 'Ngày', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF' });
  styleExcelRange(summary, dayStart + 1, 9, 12, 'Khai báo đã lưu', { bold: true, fill: 'FF0A1F3B', color: 'FFFFFFFF', align: 'right' });
  const summaryDays = charts.day.points;
  const summaryHalf = Math.ceil(summaryDays.length / 2);
  for (let index = 0; index < summaryHalf; index += 1) {
    const left = summaryDays[index];
    const right = summaryDays[index + summaryHalf];
    const rowNumber = dayStart + 2 + index;
    const fill = index % 2 ? 'FFF5FAFC' : 'FFFFFFFF';
    styleExcelRange(summary, rowNumber, 1, 2, left ? left.key : '', { fill });
    styleExcelRange(summary, rowNumber, 3, 3, left ? (real ? left.real : left.total) : '', { align: 'right', fill });
    styleExcelRange(summary, rowNumber, 5, 8, right ? right.key : '', { fill });
    styleExcelRange(summary, rowNumber, 9, 12, right ? (real ? right.real : right.total) : '', { align: 'right', fill });
    summary.getRow(rowNumber).height = 18;
  }
  const repeatStart = dayStart + 2 + summaryHalf + 1;
  styleExcelRange(summary, repeatStart, 1, 12, 'Khách lặp lại', {
    bold: true,
    size: 12,
    color: 'FFC62828',
    fill: 'FFFDECEC',
  });
  styleExcelRange(summary, repeatStart + 1, 1, 12, repeat.rule, { size: 8, fill: 'FFFDECEC' });
  summary.getRow(repeatStart).height = 20;
  summary.getRow(repeatStart + 1).height = 32;
  styleExcelRange(summary, repeatStart + 2, 1, 2, 'Số khách lặp lại', { bold: true, fill: 'FFC62828', color: 'FFFFFFFF' });
  styleExcelRange(summary, repeatStart + 2, 3, 3, repeat.count, { bold: true, align: 'right', fill: 'FFFDECEC', color: 'FFC62828' });
  styleExcelRange(
    summary,
    repeatStart + 2,
    5,
    12,
    repeat.count
      ? `Có ${repeat.count} khách lặp lại. Danh sách ghi số lần xuất hiện và ngày giờ từng khai báo đã lưu.`
      : 'Không có khách lặp lại trong kỳ này.',
    { fill: 'FFFDECEC' },
  );
  summary.getRow(repeatStart + 2).height = 22;
  styleExcelRange(summary, repeatStart + 3, 1, 3, 'Họ và tên', { bold: true, fill: 'FFC62828', color: 'FFFFFFFF' });
  styleExcelRange(summary, repeatStart + 3, 5, 6, 'Giấy tờ', { bold: true, fill: 'FFC62828', color: 'FFFFFFFF' });
  styleExcelRange(summary, repeatStart + 3, 8, 8, 'Số lần', { bold: true, fill: 'FFC62828', color: 'FFFFFFFF', align: 'right' });
  styleExcelRange(summary, repeatStart + 3, 9, 12, 'Ngày khai báo', { bold: true, fill: 'FFC62828', color: 'FFFFFFFF' });
  summary.getRow(repeatStart + 3).height = 20;
  let repeatEnd = repeatStart + 4;
  if (!repeat.guests.length) {
    styleExcelRange(summary, repeatStart + 4, 1, 12, 'Không có khách lặp lại. Không có dòng khách để liệt kê.', {
      fill: 'FFFDECEC',
    });
    summary.getRow(repeatStart + 4).height = 22;
  } else {
    repeat.guests.forEach((guest, index) => {
      const rowNumber = repeatStart + 4 + index;
      const fill = index % 2 ? 'FFFDECEC' : 'FFFFFFFF';
      styleExcelRange(summary, rowNumber, 1, 3, guest.name, { fill });
      styleExcelRange(summary, rowNumber, 5, 6, guest.document, { fill });
      styleExcelRange(summary, rowNumber, 8, 8, guest.count, { fill, align: 'right' });
      styleExcelRange(summary, rowNumber, 9, 12, guest.dates.join('; '), { fill, size: 8 });
      summary.getRow(rowNumber).height = 28;
      repeatEnd = rowNumber;
    });
  }
  paintExcelRedFrame(summary, repeatStart, repeatEnd, 1, 12);
  for (let rowNumber = 4; rowNumber <= summary.rowCount; rowNumber += 1) {
    if (!summary.getRow(rowNumber).height) summary.getRow(rowNumber).height = 18;
  }

  const chartSheet = book.addWorksheet('Bieu do');
  addExcelLogoHeader(book, chartSheet, period);
  chartSheet.pageSetup.fitToHeight = 1;
  for (let col = 1; col <= 12; col += 1) chartSheet.getColumn(col).width = 12;
  styleExcelRange(chartSheet, 4, 1, 12, 'Biểu đồ so sánh lượng khách theo ngày, tháng và năm', {
    bold: true,
    size: 13,
    color: 'FF0A1F3B',
  });
  styleExcelRange(
    chartSheet,
    5,
    1,
    12,
    real
      ? 'Cột xanh: khai báo đã lưu. Kỳ không có khai báo vẫn ghi 0. Không có số ước tính.'
      : 'Cột xanh: khai báo thật. Cột vàng: dòng mẫu, không phải khách thật. Không có số ước tính.',
    { size: 9 },
  );
  chartSheet.getRow(4).height = 22;
  chartSheet.getRow(5).height = 18;
  styleExcelRange(chartSheet, 6, 1, 12, charts.day.title, { bold: true, color: 'FF0A1F3B' });
  const dayImageId = book.addImage({ buffer: report.chartImages.day, extension: 'png' });
  chartSheet.addImage(dayImageId, {
    tl: { col: 0, row: 6 },
    ext: { width: 1040, height: 396 },
  });
  for (let rowNumber = 7; rowNumber <= 27; rowNumber += 1) chartSheet.getRow(rowNumber).height = 15;
  styleExcelRange(chartSheet, 28, 1, 12, 'Nhãn ngang là ngày trong tháng. Mỗi nhãn nằm tách khỏi nhãn bên cạnh.', {
    size: 8,
    color: 'FF5C6B80',
  });
  chartSheet.getRow(28).height = 16;
  const pairHead = 30;
  styleExcelRange(chartSheet, pairHead, 1, 5, charts.month.title, { bold: true, color: 'FF0A1F3B' });
  styleExcelRange(chartSheet, pairHead, 7, 12, charts.year.title, { bold: true, color: 'FF0A1F3B' });
  const monthPoint = charts.month.points[0];
  const yearPoint = charts.year.points[0];
  styleExcelRange(chartSheet, pairHead + 1, 1, 2, monthPoint ? monthPoint.key : '', { fill: 'FFF5FAFC' });
  styleExcelRange(chartSheet, pairHead + 1, 3, 3, monthPoint ? monthPoint.real : 0, { fill: 'FFF5FAFC', align: 'right' });
  styleExcelRange(chartSheet, pairHead + 1, 7, 8, yearPoint ? yearPoint.key : '', { fill: 'FFF5FAFC' });
  styleExcelRange(chartSheet, pairHead + 1, 9, 9, yearPoint ? yearPoint.real : 0, { fill: 'FFF5FAFC', align: 'right' });
  const pairImageRow = pairHead + 2;
  const monthImageId = book.addImage({ buffer: report.chartImages.month, extension: 'png' });
  const yearImageId = book.addImage({ buffer: report.chartImages.year, extension: 'png' });
  chartSheet.addImage(monthImageId, { tl: { col: 0, row: pairImageRow }, ext: { width: 500, height: 220 } });
  chartSheet.addImage(yearImageId, { tl: { col: 6, row: pairImageRow }, ext: { width: 500, height: 220 } });
  for (let extra = 0; extra < 12; extra += 1) {
    const row = chartSheet.getRow(pairImageRow + 1 + extra);
    row.height = 15;
  }

  addStaySheet(book, rows, period, repeatKeys);
  addForecastSheet(book, rows, period, { real });
  return book.xlsx.writeBuffer();
}

function addStaySheet(book, rows, period, repeatKeys) {
  const sheet = book.addWorksheet('Gio vao ra dao');
  sheet.columns = [
    { header: 'Họ và tên', key: 'name', width: 28 },
    { header: 'Số giấy tờ', key: 'document', width: 20 },
    { header: 'Giờ vào đảo', key: 'arrival', width: 28 },
    { header: 'Giờ ra đảo', key: 'departure', width: 36 },
    { header: 'Cách ghi giờ ra', key: 'source', width: 24 },
  ];
  addExcelLogoHeader(book, sheet, period);
  sheet.getRow(4).height = 32;
  sheet.getRow(4).font = { bold: true, size: 12, color: { argb: 'FF0A1F3B' } };
  sheet.getRow(4).alignment = { wrapText: true, vertical: 'middle' };
  if (!rows.length) {
    const empty = sheet.addRow({
      name: 'Không có khai báo trong kỳ này',
      document: '',
      arrival: '',
      departure: '',
      source: '',
    });
    empty.height = 36;
    empty.font = { size: 12 };
  }
  for (const row of rows) {
    const excelRow = sheet.addRow({
      name: row.fullName,
      document: row.documentType === 'passport' ? passportOf(row) : cccdOf(row),
      arrival: row.arrivalLabel ? `${row.arrivalLabel} (giờ Việt Nam)` : 'Chưa ghi giờ vào',
      departure: !row.departureLabel
        ? 'Chưa ghi giờ ra'
        : row.departureSource === 'bien-phong'
          ? `${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`
          : `${row.departureLabel} (giờ Việt Nam)`,
      source: !row.departureLabel ? 'Chưa ghi giờ ra' : row.departureSource === 'bien-phong' ? 'Biên phòng ghi' : 'Quét QR ra đảo',
    });
    excelRow.height = 42;
    excelRow.font = { size: 12 };
    excelRow.alignment = { wrapText: true, vertical: 'middle' };
    for (let col = 1; col <= 5; col += 1) {
      excelRow.getCell(col).border = EXCEL_BORDER;
    }
    if (repeatKeys.has(personKey(row))) {
      for (let col = 1; col <= 5; col += 1) {
        const cell = excelRow.getCell(col);
        cell.border = { top: EXCEL_RED, left: EXCEL_RED, bottom: EXCEL_RED, right: EXCEL_RED };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDECEC' } };
      }
    }
  }
  const note = sheet.addRow([]);
  styleExcelRange(
    sheet,
    note.number,
    1,
    5,
    'Giờ vào ghi khi biên phòng quét QR lúc khách đến. Giờ ra ghi khi quét lại mã khai báo lúc khách rời đảo. Nếu khách quên quét ra, biên phòng xác minh và ghi giờ ra. Chưa ghi giờ ra thì không điền giờ giả.',
    { size: 11, color: 'FF1F3048' },
  );
  note.height = 48;
}

function addForecastSheet(book, rows, period, { real = false } = {}) {
  const sheet = book.addWorksheet('Du bao Quy Nhon');
  sheet.columns = [
    { header: 'Mục', key: 'item', width: 32 },
    { header: 'Nội dung', key: 'detail', width: 54 },
    { header: 'Nguồn', key: 'source', width: 42 },
    { header: 'Năm', key: 'year', width: 10 },
  ];
  addExcelLogoHeader(book, sheet, period);
  sheet.getColumn(1).alignment = { wrapText: true, vertical: 'middle' };
  sheet.getColumn(2).alignment = { wrapText: true, vertical: 'middle' };
  sheet.getColumn(3).alignment = { wrapText: true, vertical: 'middle' };
  sheet.getColumn(4).alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  sheet.addRow({ item: 'Khu vực', detail: forecast.area });
  sheet.addRow({ item: 'Dự báo theo mùa', detail: forecast.forecastNote });
  sheet.addRow({});
  sheet.addRow({ item: 'Số liệu mùa đã công bố', detail: 'Không phải dự báo' });
  for (const item of forecast.seasonal) {
    sheet.addRow({
      item: item.label,
      detail: `${item.value}. ${item.note}`,
      source: `${item.source}. ${item.url}`,
      year: item.year,
    });
  }
  sheet.addRow({});
  sheet.addRow({ item: 'Diễn biến mùa', detail: 'Chỉ ghi nhận khi nguồn đã nêu', source: '', year: '' });
  for (const item of forecast.pattern) {
    sheet.addRow({
      item: item.season,
      detail: item.note,
      source: `${item.source}. ${item.url}`,
      year: item.year,
    });
  }
  sheet.addRow({});
  sheet.addRow({ item: 'Số liệu đã công bố', detail: forecast.note });
  for (const item of forecast.published) {
    sheet.addRow({
      item: item.label,
      detail: item.value,
      source: `${item.source}. ${item.url}`,
      year: item.year,
    });
  }
  const seasons = declarationSeasons(rows);
  sheet.addRow({});
  sheet.addRow({
    item: 'Khai báo trên đảo',
    detail: real
      ? seasons.realCount === 0
        ? 'Chưa có khai báo để so sánh khách theo mùa.'
        : 'So sánh theo ngày đến của khai báo trên đảo, không phải số liệu du lịch Quy Nhơn.'
      : seasons.note,
  });
  sheet.addRow({ item: 'Số khai báo trong kỳ xuất', detail: seasons.realCount });
  if (!real) sheet.addRow({ item: 'Số dòng mẫu, không tính', detail: seasons.sampleCount });
  if (seasons.realCount > 0) {
    for (const [key, value] of Object.entries(seasons.counts)) {
      sheet.addRow({ item: key, detail: value });
    }
  }
  const needed = [];
  for (let rowNumber = 4; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const detail = String(row.getCell(2).value || '');
    const source = String(row.getCell(3).value || '');
    const item = String(row.getCell(1).value || '');
    const lines = Math.max(1, Math.ceil(item.length / 28), Math.ceil(detail.length / 46), Math.ceil(source.length / 34));
    needed.push(Math.max(24, lines * 15 + 8));
    for (let col = 1; col <= 4; col += 1) {
      const cell = row.getCell(col);
      cell.border = EXCEL_BORDER;
      cell.alignment = { wrapText: true, vertical: 'middle', horizontal: col === 4 ? 'center' : 'left' };
    }
    if (rowNumber === 4) {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A1F3B' } };
      });
    }
  }
  const headerHeight = 24 + 18 + 8;
  const target = 500;
  const natural = headerHeight + needed.reduce((sum, value) => sum + value, 0);
  const extra = Math.max(0, target - natural);
  const extraEach = needed.length ? extra / needed.length : 0;
  needed.forEach((height, index) => {
    sheet.getRow(4 + index).height = height + extraEach;
  });
}

function drawPdfChart(doc, chart) {
  const left = 50;
  const top = doc.y + 8;
  const width = 495;
  const height = 180;
  const max = Math.max(1, ...chart.points.map((point) => point.total));
  doc.fontSize(12).text(chart.title);
  doc.fontSize(9).text('Cột xanh: khai báo thật. Cột vàng: dòng mẫu, không phải khách thật. Chỉ đếm khai báo đã lưu.');
  const plotTop = doc.y + 8;
  doc.save();
  doc.rect(left, plotTop, width, height).stroke('#c5d5da');
  const slot = width / Math.max(chart.points.length, 1);
  const barW = Math.max(1.5, Math.min(10, slot * 0.32));
  chart.points.forEach((point, index) => {
    const x = left + index * slot + slot / 2;
    const realH = (point.real / max) * (height - 8);
    const sampleH = (point.sample / max) * (height - 8);
    if (realH > 0) doc.rect(x - barW - 1, plotTop + height - realH, barW, realH).fill('#14919b');
    if (sampleH > 0) doc.rect(x + 1, plotTop + height - sampleH, barW, sampleH).fill('#c4923a');
    if (point.total > 0 || index === 0 || index === chart.points.length - 1) {
      doc.fillColor('#333333').fontSize(7).text(point.label, x - 8, plotTop + height + 2, { width: 20, align: 'center' });
    }
  });
  doc.restore();
  doc.y = plotTop + height + 16;
  doc.fontSize(8).fillColor('#333333').text(`Trục đứng: số khai báo, cao nhất ${max}. Nhãn ngang theo ${chart.unit}.`, left, doc.y);
  doc.fillColor('#000000');
  doc.moveDown(0.6);
}

function buildPdf(period, { real = false, householdReports = false } = {}) {
  const report = reportFor(period, { real });
  return buildStyledPdf({
    period,
    householdReports: householdReports ? bpReports.exportRows(period) : null,
    rows: report.rows,
    stats: report.stats,
    chart: report.chart,
    charts: report.charts,
    related: report.related,
    counts: report.counts,
    repeat: report.repeat,
    forecast,
    seasons: declarationSeasons(real ? realOnly(report.rows) : report.rows),
    realOnly: real,
    photosDir: PHOTOS,
    logoPath: LOGO,
    fontRegular: FONT,
    fontSemi: FONT_SEMI,
    exportedAt: saigonParts(),
    dayOf,
  });
}

function dayPeriod(day) {
  return parsePeriod(new URLSearchParams({ period: 'day', day }), day);
}

async function writeDailyExport(day) {
  const period = dayPeriod(day);
  const xlsx = await buildExcel(period);
  const pdf = await buildPdf(period);
  fs.writeFileSync(path.join(EXPORTS, `${day}.xlsx`), Buffer.from(xlsx));
  fs.writeFileSync(path.join(EXPORTS, `${day}.pdf`), pdf);
}

let lastAutoDay = '';
async function endOfDayTick() {
  const now = saigonParts();
  if (now.hour === 23 && now.minute >= 55 && lastAutoDay !== now.day) {
    lastAutoDay = now.day;
    try {
      await writeDailyExport(now.day);
    } catch (error) {
      console.error('end-of-day export failed', error);
    }
  }
  const yesterday = saigonParts(new Date(Date.now() - 24 * 60 * 60 * 1000)).day;
  const marker = path.join(EXPORTS, `${yesterday}.pdf`);
  if (!fs.existsSync(marker) && rowsForDay(yesterday).length) {
    try {
      await writeDailyExport(yesterday);
    } catch (error) {
      console.error('yesterday export failed', error);
    }
  }
}

function contentType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.wasm')) return 'application/wasm';
  if (file.endsWith('.ttf')) return 'font/ttf';
  return 'application/octet-stream';
}

function safeFile(root, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const resolved = path.normalize(path.join(root, decoded));
  if (!resolved.startsWith(root)) return null;
  return resolved;
}

function serveFile(res, file) {
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  send(res, 200, fs.readFileSync(file), { 'content-type': contentType(file) });
  return true;
}

const bpReports = require('./bien-phong-reports').create({ householdServices, congAn, dayOf, submittedLabel });

function staffHouseholdList(res, pathname, base) {
  if (pathname.endsWith('/household-stays')) {
    return json(res, 200, { ok: true, rows: householdServices.staysFor(null) });
  }
  const rows = householdServices.reportsFor(null).map((row) => ({
    ...row,
    photoUrls: row.photos.map((_, index) => `${base}/household-report-photo/${row.id}/${index}`),
  }));
  return json(res, 200, { ok: true, rows });
}

async function readJsonBody(req, limit) {
  try {
    return JSON.parse((await readBody(req, limit)).toString('utf8')) || {};
  } catch (error) {
    return error && error.message === 'too-large' ? { __tooLarge: true } : null;
  }
}

async function handleResidentServices(req, res, pathname) {
  const known = [
    '/api/cu-dan/portrait',
    '/api/cu-dan/stays',
    '/api/cu-dan/reports',
  ];
  const ownPhoto = pathname.match(/^\/api\/cu-dan\/report-photo\/([a-z0-9-]+)\/(\d+)$/);
  if (!known.includes(pathname) && !ownPhoto) return false;
  const session = residentSession(req);
  if (!session) {
    json(res, 401, { ok: false, error: 'login-required' });
    return true;
  }
  const id = normalizeId(session.residentId);
  const household = publicCard(findById(id));
  if (!household || !/^CLX\.111\.\d{3}$/.test(id)) {
    json(res, 401, { ok: false, error: 'login-required' });
    return true;
  }

  if (ownPhoto) {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return true; }
    const found = householdServices.reportPhotoPath(ownPhoto[1], ownPhoto[2]);
    if (!found || found.row.householdId !== id || !serveFile(res, found.file)) json(res, 404, { ok: false });
    return true;
  }

  if (pathname === '/api/cu-dan/portrait') {
    if (req.method === 'GET') {
      json(res, 200, { ok: true, custom: householdServices.hasPortrait(id), updatedAt: householdServices.portraitUpdatedAt(id) });
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return true; }
    const body = await readJsonBody(req, 12 * 1024 * 1024);
    if (!body || body.__tooLarge) { json(res, 400, { ok: false, error: 'too-large' }); return true; }
    const image = householdServices.decodeImage(body.photo);
    if (!image) { json(res, 400, { ok: false, error: 'bad-image' }); return true; }
    const approved = path.join(CU_DAN, 'cards', `${id}.webp`);
    const saved = await householdServices.savePortrait(id, approved, image);
    if (saved.error) { json(res, saved.error === 'bad-image' ? 400 : 500, { ok: false, error: saved.error }); return true; }
    json(res, 200, { ok: true, id, updatedAt: householdServices.portraitUpdatedAt(id) });
    return true;
  }

  if (pathname === '/api/cu-dan/stays') {
    if (req.method === 'GET') {
      json(res, 200, { ok: true, rows: householdServices.staysFor(id) });
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return true; }
    const body = await readJsonBody(req, 64 * 1024);
    if (!body || body.__tooLarge) { json(res, 400, { ok: false, error: 'invalid-json' }); return true; }
    const accepted = householdServices.acceptStay(body, household);
    if (accepted.error) { json(res, 400, { ok: false, error: accepted.error }); return true; }
    householdServices.addStay(accepted.row);
    json(res, 200, { ok: true, row: accepted.row });
    return true;
  }

  if (pathname === '/api/cu-dan/reports') {
    if (req.method === 'GET') {
      const rows = householdServices.reportsFor(id).map((row) => ({
        ...row,
        photoUrls: row.photos.map((_, index) => `/api/cu-dan/report-photo/${row.id}/${index}`),
      }));
      json(res, 200, { ok: true, rows, categories: householdServices.CATEGORIES });
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return true; }
    const body = await readJsonBody(req, 24 * 1024 * 1024);
    if (!body || body.__tooLarge) { json(res, 400, { ok: false, error: 'too-large' }); return true; }
    const accepted = householdServices.acceptReport(body, household);
    if (accepted.error) { json(res, 400, { ok: false, error: accepted.error }); return true; }
    json(res, 200, { ok: true, id: accepted.row.id });
    return true;
  }
  return false;
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;

  if (pathname === '/api/declarations' && (req.method === 'OPTIONS' || req.method === 'POST')) {
    applyDeclarationCors(req, res);
  }
  if (req.method === 'OPTIONS' && pathname === '/api/declarations') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'POST' && pathname === '/api/declarations') {
    let body;
    try {
      body = JSON.parse((await readBody(req)).toString('utf8'));
    } catch (_) {
      return json(res, 400, { ok: false, error: 'invalid-json' });
    }
    const accepted = acceptDeclaration(body || {});
    if (accepted.error) return json(res, 400, { ok: false, error: accepted.error });
    const { record, front, back } = accepted;
    const existing = readIndex().find((row) => row.id === record.id);
    if (existing) {
      const same =
        existing.idNumber === record.idNumber &&
        existing.savedAt === record.savedAt &&
        existing.fullName === record.fullName;
      if (!same) {
        return json(res, 409, { ok: false, stored: false, error: 'id-taken' });
      }
      return json(res, 200, { ok: true, stored: true, id: record.id });
    }
    fs.writeFileSync(path.join(PHOTOS, `${record.id}-front.jpg`), front);
    if (back) fs.writeFileSync(path.join(PHOTOS, `${record.id}-back.jpg`), back);
    const rows = readIndex().filter((row) => row.id !== record.id);
    rows.push({ ...record, hasBack: Boolean(back) });
    writeIndex(rows);
    return json(res, 200, { ok: true, stored: true, id: record.id });
  }

  if (req.method === 'POST' && pathname === '/api/manage/login') {
    return loginRole(req, res, {
      expected: password(),
      cookieName: 'clx_manage',
      role: ROLE_MANAGE,
    });
  }

  if (req.method === 'POST' && pathname === '/api/manage/logout') {
    return clearSessionCookie(req, res, 'clx_manage');
  }

  if (req.method === 'GET' && pathname === '/api/manage/session') {
    return json(res, authed(req) ? 200 : 401, { ok: authed(req), role: authed(req) ? ROLE_MANAGE : null });
  }

  if (req.method === 'POST' && pathname === '/api/bien-phong/login') {
    return loginRole(req, res, {
      expected: password(),
      cookieName: 'clx_bien_phong',
      role: ROLE_BIEN_PHONG,
    });
  }

  if (req.method === 'POST' && pathname === '/api/bien-phong/logout') {
    return clearSessionCookie(req, res, 'clx_bien_phong');
  }

  if (req.method === 'GET' && pathname === '/api/bien-phong/session') {
    const ok = Boolean(readSession(req, 'clx_bien_phong')?.role === ROLE_BIEN_PHONG);
    return json(res, ok ? 200 : 401, { ok, role: ok ? ROLE_BIEN_PHONG : null });
  }


  if (req.method === 'POST' && pathname === '/api/cu-dan/login') {
    return loginResident(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/cu-dan/logout') {
    return clearSessionCookie(req, res, 'clx_cu_dan');
  }

  if (req.method === 'GET' && pathname === '/api/cu-dan/session') {
    const session = residentSession(req);
    return json(res, session ? 200 : 401, { ok: Boolean(session), role: session ? ROLE_RESIDENT : null });
  }

  if (req.method === 'GET' && pathname === '/api/cu-dan/card') {
    const session = residentSession(req);
    if (!session) return json(res, 401, { ok: false, error: 'login-required' });
    const card = publicCard(findById(session.residentId));
    if (!card) return json(res, 401, { ok: false, error: 'login-required' });
    return json(res, 200, { ok: true, card });
  }

  if (req.method === 'GET' && pathname === '/api/cu-dan/card-front.webp') {
    const session = residentSession(req);
    if (!session) return json(res, 401, { ok: false, error: 'login-required' });
    const id = normalizeId(session.residentId);
    if (!/^CLX\.111\.\d{3}$/.test(id)) return json(res, 404, { ok: false });
    const custom = householdServices.portraitCardPath(id);
    const file = custom && fs.existsSync(custom) ? custom : path.join(CU_DAN, 'cards', `${id}.webp`);
    if (!serveFile(res, file)) return json(res, 404, { ok: false });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/cu-dan/card-back.webp') {
    const session = residentSession(req);
    if (!session) return json(res, 401, { ok: false, error: 'login-required' });
    if (!serveFile(res, path.join(CU_DAN, 'cards', 'mat-sau.webp'))) return json(res, 404, { ok: false });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/cu-dan/password') {
    const session = residentSession(req);
    if (!session) return json(res, 401, { ok: false, error: 'login-required' });
    let body = {};
    try {
      body = JSON.parse((await readBody(req, 4096)).toString('utf8'));
    } catch (_) {
      return json(res, 400, { ok: false, error: 'invalid-json' });
    }
    const current = String(body.currentPassword || '');
    const next = String(body.newPassword || '');
    if (!residentPasswordMatches(session.residentId, current)) {
      return json(res, 401, { ok: false, error: 'wrong-password' });
    }
    if (next.length < 6 || next.length > 64) {
      return json(res, 400, { ok: false, error: 'bad-password' });
    }
    setResidentPassword(session.residentId, next);
    return json(res, 200, { ok: true });
  }


  // ---- Household-head services (NC-3 review): portrait, stay declaration, photo report ----
  if (pathname.startsWith('/api/cu-dan/')) {
    const handled = await handleResidentServices(req, res, pathname);
    if (handled) return;
  }

  if (req.method === 'GET' && pathname === '/api/bien-phong/household-reports') {
    if (!requireRole(req, res, ROLE_BIEN_PHONG, 'clx_bien_phong')) return;
    let period = null;
    let reports;
    if (url.searchParams.has('period')) {
      period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      reports = bpReports.inPeriod(period);
    } else {
      reports = bpReports.all();
    }
    return json(res, 200, { ok: true, period, rows: reports, counts: congAn.counts([], reports), statuses: congAn.STATUSES });
  }
  {
    const bpStatus = pathname.match(/^\/api\/bien-phong\/household-reports\/([a-z0-9-]+)\/status$/);
    if (req.method === 'POST' && bpStatus) {
      if (!requireRole(req, res, ROLE_BIEN_PHONG, 'clx_bien_phong')) return;
      const exists = householdServices.reportsFor(null).some((row) => row.id === bpStatus[1]);
      if (!exists) return json(res, 404, { ok: false, error: 'not-found' });
      let body = {};
      try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')) || {}; } catch (_) { body = {}; }
      const saved = congAn.setStatus(bpStatus[1], String(body.status || ''));
      if (saved.error) return json(res, 400, { ok: false, error: saved.error });
      return json(res, 200, { ok: true, id: bpStatus[1], status: saved.status });
    }
  }
  if (req.method === 'GET' && pathname === '/api/bien-phong/household-stays') {
    if (!requireRole(req, res, ROLE_BIEN_PHONG, 'clx_bien_phong')) return;
    return staffHouseholdList(res, pathname, '/api/bien-phong');
  }
  if (req.method === 'GET' && (pathname === '/api/manage/household-stays' || pathname === '/api/manage/household-reports')) {
    if (!requireAuth(req, res)) return;
    return staffHouseholdList(res, pathname, '/api/manage');
  }
  {
    const staffPhoto = pathname.match(/^\/api\/(bien-phong|manage)\/household-report-photo\/([a-z0-9-]+)\/(\d+)$/);
    if (req.method === 'GET' && staffPhoto) {
      if (staffPhoto[1] === 'bien-phong') {
        if (!requireRole(req, res, ROLE_BIEN_PHONG, 'clx_bien_phong')) return;
      } else if (!requireAuth(req, res)) return;
      const found = householdServices.reportPhotoPath(staffPhoto[2], staffPhoto[3]);
      if (!found || !serveFile(res, found.file)) return json(res, 404, { ok: false });
      return;
    }
  }

  // ---- Cong an xa portal (local review) ----
  if (req.method === 'POST' && pathname === '/api/cong-an/login') {
    return loginRole(req, res, { expected: congAnPassword(), cookieName: 'clx_cong_an', role: ROLE_CONG_AN });
  }
  if (req.method === 'POST' && pathname === '/api/cong-an/logout') {
    return clearSessionCookie(req, res, 'clx_cong_an');
  }
  if (pathname.startsWith('/api/cong-an/')) {
    if (!requireRole(req, res, ROLE_CONG_AN, 'clx_cong_an')) return;
    if (req.method === 'GET' && pathname === '/api/cong-an/session') {
      return json(res, 200, { ok: true, role: ROLE_CONG_AN });
    }
    if (req.method === 'GET' && pathname === '/api/cong-an/live') {
      const stays = householdServices.staysFor(null);
      const reports = congAn.withStatus(householdServices.reportsFor(null)).map((row) => ({
        ...row,
        photoUrls: row.photos.map((_, index) => `/api/cong-an/report-photo/${row.id}/${index}`),
      }));
      const tourists = congAnTourists();
      return json(res, 200, { ok: true, now: new Date().toISOString(), today: saigonParts().day, stays, reports, tourists, statuses: congAn.STATUSES });
    }
    const caPhoto = pathname.match(/^\/api\/cong-an\/report-photo\/([a-z0-9-]+)\/(\d+)$/);
    if (req.method === 'GET' && caPhoto) {
      const found = householdServices.reportPhotoPath(caPhoto[1], caPhoto[2]);
      if (!found || !serveFile(res, found.file)) return json(res, 404, { ok: false });
      return;
    }
    const caStatus = pathname.match(/^\/api\/cong-an\/reports\/([a-z0-9-]+)\/status$/);
    if (req.method === 'POST' && caStatus) {
      const exists = householdServices.reportsFor(null).some((row) => row.id === caStatus[1]);
      if (!exists) return json(res, 404, { ok: false, error: 'not-found' });
      let body = {};
      try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')) || {}; } catch (_) { body = {}; }
      const saved = congAn.setStatus(caStatus[1], String(body.status || ''));
      if (saved.error) return json(res, 400, { ok: false, error: saved.error });
      return json(res, 200, { ok: true, id: caStatus[1], status: saved.status });
    }
    if (req.method === 'GET' && (pathname === '/api/cong-an/report' || pathname === '/api/cong-an/export.xlsx' || pathname === '/api/cong-an/export.pdf')) {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const inPeriod = (row) => { const d = dayOf(row.submittedAt); return d >= period.from && d <= period.to; };
      const stays = householdServices.staysFor(null).filter(inPeriod);
      const reports = congAn.withStatus(householdServices.reportsFor(null).filter(inPeriod)).map((row) => ({
        ...row,
        photoUrls: row.photos.map((_, index) => `/api/cong-an/report-photo/${row.id}/${index}`),
      }));
      const tourists = congAnTourists().filter((row) => {
        const d = dayOf(row.receivedAt || row.savedAt);
        return d >= period.from && d <= period.to;
      });
      if (pathname === '/api/cong-an/report') {
        return json(res, 200, { ok: true, period, query: periodQuery(period), counts: congAn.counts(stays, reports, tourists), stays, reports, tourists });
      }
      const whenLabel = (iso) => { const t = submittedLabel(iso).split(' '); return `${t[1]} ${dmyText(t[0])}`; };
      if (pathname.endsWith('.xlsx')) {
        const buffer = Buffer.from(await congAn.buildExcel({ period, stays, reports, tourists, whenLabel, logo: LOGO }));
        return send(res, 200, buffer, {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="cong-an-xa-${period.file}.xlsx"`,
        });
      }
      const buffer = await congAn.buildPdf({
        period, stays, reports, tourists, whenLabel, logo: LOGO, fontRegular: FONT, fontSemi: FONT_SEMI,
        photoPath: (id, index) => { const f = householdServices.reportPhotoPath(id, index); return f ? f.file : null; },
      });
      return send(res, 200, buffer, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="cong-an-xa-${period.file}.pdf"`,
      });
    }
    return json(res, 404, { ok: false, error: 'not-found' });
  }

  if (req.method === 'POST' && pathname === '/api/admin/login') {
    return loginRole(req, res, {
      expected: adminPassword(),
      cookieName: 'clx_admin',
      role: ROLE_ADMIN,
    });
  }

  if (req.method === 'POST' && pathname === '/api/admin/logout') {
    return clearSessionCookie(req, res, 'clx_admin');
  }

  if (req.method === 'GET' && pathname === '/api/admin/session') {
    const ok = Boolean(readSession(req, 'clx_admin')?.role === ROLE_ADMIN);
    return json(res, ok ? 200 : 401, { ok, role: ok ? ROLE_ADMIN : null, canEdit: ok, canDelete: ok });
  }

  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    pathname !== '/api/declarations' &&
    /\/declarations(\/|$)/.test(pathname)
  ) {
    if (!requireAdmin(req, res)) return;
  }

  if (pathname.startsWith('/api/manage/')) {
    if (!requireAuth(req, res)) return;
    if (req.method === 'GET' && pathname === '/api/manage/forecast') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      return json(res, 200, {
        forecast,
        period,
        declarations: declarationSeasons(rowsForRange(period.from, period.to)),
      });
    }
    if (req.method === 'GET' && pathname === '/api/manage/days') {
      const days = [...new Set(readIndex().map((row) => dayOf(row.savedAt)))].sort().reverse();
      return json(res, 200, { days, today: saigonParts().day });
    }
    if (req.method === 'GET' && pathname === '/api/manage/declarations') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const report = reportFor(period);
      return json(res, 200, {
        day: period.from,
        period,
        query: periodQuery(period),
        rows: report.rows.map(publicRecord),
        stats: report.stats,
        chart: report.chart,
        charts: report.charts,
        related: report.related,
        counts: report.counts,
      });
    }
    const photo = pathname.match(/^\/api\/manage\/photo\/([^/]+)\/(front|back)$/);
    if (req.method === 'GET' && photo) {
      const file = path.join(PHOTOS, `${decodeURIComponent(photo[1])}-${photo[2]}.jpg`);
      if (!serveFile(res, file)) return json(res, 404, { ok: false });
      return;
    }
    if (req.method === 'GET' && (pathname === '/api/manage/export.xlsx' || pathname === '/api/manage/export.pdf')) {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      if (pathname.endsWith('.xlsx')) {
        const buffer = Buffer.from(await buildExcel(period));
        return send(res, 200, buffer, {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="khai-bao-${period.file}.xlsx"`,
        });
      }
      const buffer = await buildPdf(period);
      return send(res, 200, buffer, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="khai-bao-${period.file}.pdf"`,
      });
    }
    return json(res, 404, { ok: false });
  }

  if (pathname.startsWith('/api/bien-phong/')) {
    if (!requireRole(req, res, ROLE_BIEN_PHONG, 'clx_bien_phong')) return;
    if (req.method === 'POST' && (pathname === '/api/bien-phong/check-in/lookup' || pathname === '/api/bien-phong/check-in')) {
      let body = {};
      try {
        body = JSON.parse((await readBody(req, 8192)).toString('utf8'));
      } catch (_) {
        return json(res, 400, { ok: false, stored: false, error: 'invalid-json' });
      }
      const householdId = parseHouseholdQr(body.qr);
      if (householdId) {
        const household = publicCard(findById(householdId));
        if (!household) {
          return json(res, 404, { ok: false, stored: false, error: 'household-not-found' });
        }
        if (pathname === '/api/bien-phong/check-in/lookup') {
          return json(res, 200, { ok: true, stored: false, household });
        }
        return json(res, 409, { ok: false, stored: false, error: 'household-qr', household });
      }
      const matched = matchDeclarationQr(body.qr);
      if (matched.error === 'not-declaration') {
        return json(res, 404, { ok: false, stored: false, error: 'not-declaration' });
      }
      if (matched.error) {
        return json(res, 404, { ok: false, stored: false, error: 'not-found' });
      }
      const guest = checkInView(matched.row, '/api/bien-phong/photo');
      if (pathname === '/api/bien-phong/check-in/lookup') {
        return json(res, 200, { ok: true, guest });
      }
      const mode = body.mode === 'departure' ? 'departure' : body.mode === 'arrival' ? 'arrival' : '';
      if (!mode) return json(res, 400, { ok: false, stored: false, error: 'bad-mode' });
      const checks = readCheckins();
      const current = stayOf(checks[matched.row.id]);
      if (mode === 'arrival') {
        if (current.arrivedAt) {
          return json(res, 200, {
            ok: true,
            stored: true,
            alreadyRecorded: true,
            action: 'arrival',
            id: matched.row.id,
            checkedInAt: current.arrivedAt,
            checkedInLabel: current.arrivalLabel,
            guest: checkInView(matched.row, '/api/bien-phong/photo'),
          });
        }
        const now = saigonParts();
        const arrivedAt = new Date().toISOString();
        const record = {
          id: matched.row.id,
          checkedInAt: arrivedAt,
          label: `${now.day} ${now.time}`,
          arrivedAt,
          arrivalLabel: `${now.day} ${now.time}`,
          timeZone: 'Asia/Saigon',
        };
        checks[matched.row.id] = record;
        writeCheckins(checks);
        const saved = stayOf(readCheckins()[matched.row.id]);
        if (!saved.arrivedAt || saved.arrivedAt !== arrivedAt) {
          return json(res, 500, { ok: false, stored: false, error: 'not-stored' });
        }
        return json(res, 200, {
          ok: true,
          stored: true,
          alreadyRecorded: false,
          action: 'arrival',
          id: matched.row.id,
          checkedInAt: saved.arrivedAt,
          checkedInLabel: saved.arrivalLabel,
          guest: checkInView(matched.row, '/api/bien-phong/photo'),
        });
      }
      if (!current.arrivedAt) {
        return json(res, 409, { ok: false, stored: false, error: 'not-arrived', guest });
      }
      if (current.departedAt) {
        return json(res, 200, {
          ok: true,
          stored: true,
          alreadyRecorded: true,
          action: 'departure',
          id: matched.row.id,
          departedAt: current.departedAt,
          departureLabel: current.departureLabel,
          guest: checkInView(matched.row, '/api/bien-phong/photo'),
        });
      }
      const now = saigonParts();
      const departedAt = new Date().toISOString();
      const previous = checks[matched.row.id] || {};
      checks[matched.row.id] = {
        ...previous,
        id: matched.row.id,
        checkedInAt: current.arrivedAt,
        label: current.arrivalLabel,
        arrivedAt: current.arrivedAt,
        arrivalLabel: current.arrivalLabel,
        departedAt,
        departureLabel: `${now.day} ${now.time}`,
        departureSource: 'scan',
        timeZone: 'Asia/Saigon',
      };
      writeCheckins(checks);
      const saved = stayOf(readCheckins()[matched.row.id]);
      if (!saved.departedAt || saved.departedAt !== departedAt || saved.arrivedAt !== current.arrivedAt) {
        return json(res, 500, { ok: false, stored: false, error: 'not-stored' });
      }
      return json(res, 200, {
        ok: true,
        stored: true,
        alreadyRecorded: false,
        action: 'departure',
        id: matched.row.id,
        departedAt: saved.departedAt,
        departureLabel: saved.departureLabel,
        guest: checkInView(matched.row, '/api/bien-phong/photo'),
      });
    }
    if (req.method === 'POST' && pathname === '/api/bien-phong/departure') {
      let body = {};
      try {
        body = JSON.parse((await readBody(req, 8192)).toString('utf8'));
      } catch (_) {
        return json(res, 400, { ok: false, stored: false, error: 'invalid-json' });
      }
      const id = String(body.id || '').trim();
      const row = realOnly(readIndex()).find((item) => item.id === id);
      if (!row) return json(res, 404, { ok: false, stored: false, error: 'not-found' });
      const checks = readCheckins();
      const current = stayOf(checks[id]);
      if (!current.arrivedAt) {
        return json(res, 409, { ok: false, stored: false, error: 'not-arrived' });
      }
      if (current.departedAt) {
        return json(res, 409, { ok: false, stored: false, error: 'already-departed', guest: checkInView(withDerivedAge(row), '/api/bien-phong/photo') });
      }
      const departedAt = saigonLocalIso(body.day, body.time);
      if (!departedAt) return json(res, 400, { ok: false, stored: false, error: 'bad-time' });
      if (Date.parse(departedAt) < Date.parse(current.arrivedAt)) {
        return json(res, 400, { ok: false, stored: false, error: 'before-arrival' });
      }
      if (Date.parse(departedAt) > Date.now() + 5 * 60 * 1000) {
        return json(res, 400, { ok: false, stored: false, error: 'future-time' });
      }
      const previous = checks[id] || {};
      checks[id] = {
        ...previous,
        id,
        checkedInAt: current.arrivedAt,
        label: current.arrivalLabel,
        arrivedAt: current.arrivedAt,
        arrivalLabel: current.arrivalLabel,
        departedAt,
        departureLabel: `${body.day} ${body.time}`,
        departureSource: 'bien-phong',
        departureEnteredAt: new Date().toISOString(),
        timeZone: 'Asia/Saigon',
      };
      writeCheckins(checks);
      const saved = stayOf(readCheckins()[id]);
      if (!saved.departedAt || saved.departureSource !== 'bien-phong' || saved.arrivedAt !== current.arrivedAt) {
        return json(res, 500, { ok: false, stored: false, error: 'not-stored' });
      }
      return json(res, 200, {
        ok: true,
        stored: true,
        id,
        departureLabel: saved.departureLabel,
        departureSource: saved.departureSource,
        guest: checkInView(withDerivedAge(row), '/api/bien-phong/photo'),
      });
    }
    if (req.method !== 'GET') return json(res, 403, { ok: false, error: 'view-only' });
    if (pathname === '/api/bien-phong/forecast') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const seasons = declarationSeasons(realOnly(rowsForRange(period.from, period.to)));
      return json(res, 200, {
        forecast,
        period,
        declarations: {
          ...seasons,
          note:
            seasons.realCount === 0
              ? 'Chưa có khai báo để so sánh khách theo mùa.'
              : 'So sánh theo ngày đến của khai báo trên đảo, không phải số liệu du lịch Quy Nhơn.',
        },
      });
    }
    if (pathname === '/api/bien-phong/dashboard') {
      return json(res, 200, await dashboardPayload());
    }
    if (pathname === '/api/bien-phong/days') {
      const days = [...new Set(realOnly(readIndex()).map((row) => dayOf(row.savedAt)))].sort().reverse();
      return json(res, 200, { days, today: saigonParts().day });
    }
    if (pathname === '/api/bien-phong/declarations') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const report = reportFor(period, { real: true });
      return json(res, 200, {
        day: period.from,
        period,
        query: periodQuery(period),
        rows: report.rows.map((row) => publicRecord(row, '/api/bien-phong/photo')),
        stats: report.stats,
        chart: report.chart,
        charts: report.charts,
        related: report.related,
        counts: { total: report.counts.real, real: report.counts.real, sample: 0 },
        repeat: report.repeat,
      });
    }
    const photo = pathname.match(/^\/api\/bien-phong\/photo\/([^/]+)\/(front|back)$/);
    if (photo) {
      const id = decodeURIComponent(photo[1]);
      const row = realOnly(readIndex()).find((item) => item.id === id);
      if (!row) return json(res, 404, { ok: false });
      const file = path.join(PHOTOS, `${id}-${photo[2]}.jpg`);
      if (!serveFile(res, file)) return json(res, 404, { ok: false });
      return;
    }
    if (pathname === '/api/bien-phong/export.xlsx' || pathname === '/api/bien-phong/export.pdf') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      if (pathname.endsWith('.xlsx')) {
        const buffer = await bpReports.addExcel(Buffer.from(await buildExcel(period, { real: true })), period);
        return send(res, 200, buffer, {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="bien-phong-${period.file}.xlsx"`,
        });
      }
      const buffer = await buildPdf(period, { real: true, householdReports: true });
      return send(res, 200, buffer, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="bien-phong-${period.file}.pdf"`,
      });
    }
    return json(res, 404, { ok: false });
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!requireAdmin(req, res)) return;
    if (req.method === 'GET' && pathname === '/api/admin/forecast') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const seasons = declarationSeasons(realOnly(rowsForRange(period.from, period.to)));
      return json(res, 200, {
        forecast,
        period,
        declarations: {
          ...seasons,
          note:
            seasons.realCount === 0
              ? 'Chưa có khai báo để so sánh khách theo mùa.'
              : 'So sánh theo ngày đến của khai báo trên đảo, không phải số liệu du lịch Quy Nhơn.',
        },
      });
    }
    if (req.method === 'GET' && pathname === '/api/admin/days') {
      const days = [...new Set(realOnly(readIndex()).map((row) => dayOf(row.savedAt)))].sort().reverse();
      return json(res, 200, { days, today: saigonParts().day });
    }
    if (req.method === 'GET' && pathname === '/api/admin/declarations') {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      const report = reportFor(period, { real: true });
      return json(res, 200, {
        day: period.from,
        period,
        query: periodQuery(period),
        rows: report.rows.map((row) => publicRecord(row, '/api/admin/photo')),
        stats: report.stats,
        chart: report.chart,
        charts: report.charts,
        related: report.related,
        counts: { total: report.counts.real, real: report.counts.real, sample: 0 },
        canEdit: true,
        canDelete: true,
      });
    }
    const adminPhoto = pathname.match(/^\/api\/admin\/photo\/([^/]+)\/(front|back)$/);
    if (req.method === 'GET' && adminPhoto) {
      const id = decodeURIComponent(adminPhoto[1]);
      const row = realOnly(readIndex()).find((item) => item.id === id);
      if (!row) return json(res, 404, { ok: false });
      const file = path.join(PHOTOS, `${id}-${adminPhoto[2]}.jpg`);
      if (!serveFile(res, file)) return json(res, 404, { ok: false });
      return;
    }
    if (req.method === 'GET' && (pathname === '/api/admin/export.xlsx' || pathname === '/api/admin/export.pdf')) {
      const period = periodFromRequest(url);
      if (period.error) return json(res, 400, { ok: false, error: period.error });
      if (pathname.endsWith('.xlsx')) {
        const buffer = Buffer.from(await buildExcel(period, { real: true }));
        return send(res, 200, buffer, {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="admin-${period.file}.xlsx"`,
        });
      }
      const buffer = await buildPdf(period, { real: true });
      return send(res, 200, buffer, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="admin-${period.file}.pdf"`,
      });
    }
    const adminRow = pathname.match(/^\/api\/admin\/declarations\/([^/]+)$/);
    if (adminRow && (req.method === 'PATCH' || req.method === 'PUT')) {
      const id = decodeURIComponent(adminRow[1]);
      const rows = readIndex();
      const index = rows.findIndex((row) => row.id === id && !isSample(row));
      if (index < 0) return json(res, 404, { ok: false, error: 'not-found' });
      let body = {};
      try {
        body = JSON.parse((await readBody(req)).toString('utf8'));
      } catch (_) {
        return json(res, 400, { ok: false, error: 'invalid-json' });
      }
      const edited = applyDeclarationEdit(rows[index], body || {});
      if (edited.error) return json(res, 400, { ok: false, error: edited.error });
      rows[index] = edited.record;
      writeIndex(rows);
      return json(res, 200, { ok: true, stored: true, id });
    }
    if (adminRow && req.method === 'DELETE') {
      const id = decodeURIComponent(adminRow[1]);
      const row = readIndex().find((item) => item.id === id && !isSample(item));
      if (!row) return json(res, 404, { ok: false, error: 'not-found' });
      deleteDeclaration(id);
      return json(res, 200, { ok: true, deleted: true, id });
    }
    return json(res, 404, { ok: false });
  }


  if (pathname === '/cu-dan' || pathname === '/cu-dan/') {
    return serveFile(res, path.join(CU_DAN, 'index.html')) || json(res, 404, { ok: false });
  }
  if (pathname.startsWith('/cu-dan/')) {
    const rel = pathname.slice('/cu-dan/'.length);
    if (rel.startsWith('cards/')) return json(res, 404, { ok: false });
    const file = safeFile(CU_DAN, rel);
    if (serveFile(res, file)) return;
    return json(res, 404, { ok: false });
  }

  if (pathname === '/manage' || pathname === '/manage/') {
    return serveFile(res, path.join(MANAGE, 'index.html')) || json(res, 404, { ok: false });
  }
  if (pathname.startsWith('/manage/')) {
    const file = safeFile(MANAGE, pathname.slice('/manage/'.length));
    if (serveFile(res, file)) return;
    return json(res, 404, { ok: false });
  }

  if (pathname === '/bien-phong' || pathname === '/bien-phong/') {
    return serveFile(res, path.join(BIEN_PHONG, 'index.html')) || json(res, 404, { ok: false });
  }
  if (pathname.startsWith('/bien-phong/')) {
    const file = safeFile(BIEN_PHONG, pathname.slice('/bien-phong/'.length));
    if (serveFile(res, file)) return;
    return json(res, 404, { ok: false });
  }

  if (pathname === '/cong-an' || pathname === '/cong-an/') {
    return serveFile(res, path.join(CONG_AN, 'index.html')) || json(res, 404, { ok: false });
  }
  if (pathname.startsWith('/cong-an/')) {
    const file = safeFile(CONG_AN, pathname.slice('/cong-an/'.length));
    if (serveFile(res, file)) return;
    return json(res, 404, { ok: false });
  }

  if (pathname === '/admin' || pathname === '/admin/') {
    return serveFile(res, path.join(ADMIN, 'index.html')) || json(res, 404, { ok: false });
  }
  if (pathname.startsWith('/admin/')) {
    const file = safeFile(ADMIN, pathname.slice('/admin/'.length));
    if (serveFile(res, file)) return;
    return json(res, 404, { ok: false });
  }

  if (pathname.startsWith('/api/')) {
    return json(res, 404, { ok: false, error: 'not-found' });
  }

  const relative = pathname === '/' ? '/index.html' : pathname;
  const touristFile = safeFile(TOURIST, relative);
  if (serveFile(res, touristFile)) return;
  const fallback = path.join(TOURIST, 'index.html');
  if (serveFile(res, fallback)) return;
  json(res, 404, { ok: false, error: 'not-found' });
}

password();
adminPassword();
setInterval(() => {
  endOfDayTick();
}, 60 * 1000);
endOfDayTick();

http
  .createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) json(res, 500, { ok: false });
    });
  })
  .listen(PORT, HOST, () => {
    console.log(`CLX ONE review server http://${HOST}:${PORT}/`);
    console.log(`Management app http://${HOST}:${PORT}/manage/`);
    console.log(`Bien phong report http://${HOST}:${PORT}/bien-phong/`);
    console.log(`Admin VDTI http://${HOST}:${PORT}/admin/`);
    console.log(`Cong an xa http://${HOST}:${PORT}/cong-an/`);
  });
