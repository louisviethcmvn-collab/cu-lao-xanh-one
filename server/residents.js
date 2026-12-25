const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SEED = path.join(__dirname, 'residents-seed.json');
const STORE = path.join(__dirname, 'data', 'residents-passwords.json');
const INITIAL_PASSWORD = '123456';

function readSeed() {
  const parsed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  return Array.isArray(parsed) ? parsed : [];
}

const households = readSeed();
const byId = new Map(households.map((row) => [row.id, row]));

function readOverrides() {
  if (!fs.existsSync(STORE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeOverrides(data) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  const tmp = STORE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, STORE);
}

function normalizeId(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, passwordHash: crypto.scryptSync(String(password), salt, 32).toString('hex') };
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''), 'hex');
  const right = Buffer.from(String(b || ''), 'hex');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

function passwordMatches(id, password) {
  const row = byId.get(normalizeId(id));
  if (!row || !password) return false;
  const override = readOverrides()[row.id];
  if (override && override.salt && override.passwordHash) {
    const actual = crypto.scryptSync(String(password), override.salt, 32).toString('hex');
    return safeEqualHex(actual, override.passwordHash);
  }
  const given = Buffer.from(String(password));
  const expected = Buffer.from(INITIAL_PASSWORD);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function setPassword(id, password) {
  const row = byId.get(normalizeId(id));
  if (!row) return false;
  const overrides = readOverrides();
  if (String(password) === INITIAL_PASSWORD) {
    delete overrides[row.id];
  } else {
    overrides[row.id] = hashPassword(password);
  }
  writeOverrides(overrides);
  return true;
}

function findById(id) {
  return byId.get(normalizeId(id)) || null;
}

function publicCard(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.fullName,
    dateOfBirth: row.dateOfBirth,
    gender: row.gender,
    village: row.village,
  };
}

function parseHouseholdQr(text) {
  const raw = String(text || '').trim();
  const parts = raw.split('|').map((part) => part.trim());
  if (parts.length !== 3) return null;
  if (parts[0].toUpperCase() !== 'CLX-CHU-HO' || parts[1] !== '1') return null;
  const id = normalizeId(parts[2]);
  if (!/^CLX\.111\.\d{3}$/.test(id)) return null;
  return id;
}

module.exports = {
  households,
  normalizeId,
  passwordMatches,
  setPassword,
  findById,
  publicCard,
  parseHouseholdQr,
};
