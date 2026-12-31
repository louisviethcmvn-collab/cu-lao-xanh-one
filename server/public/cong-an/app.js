const POLL_MS = 4000;
const loginView = document.getElementById('login');
const appView = document.getElementById('app');
const passwordInput = document.getElementById('password');
const passwordToggle = document.getElementById('password-toggle');

let pollTimer = null;
let knownStays = null;
let knownReports = null;
const newStays = new Set();
const newReports = new Set();
let latest = { stays: [], reports: [], today: '' };
let kind = 'day';

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function day(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : esc(value);
}
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d);
}
function saigonDay(iso) {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function statusClass(status) {
  return status === 'Đã xử lý' ? 'status-xong' : status === 'Đang xử lý' ? 'status-dang' : 'status-moi';
}
function show(loggedIn) {
  loginView.classList.toggle('hidden', loggedIn);
  appView.classList.toggle('hidden', !loggedIn);
  if (!loggedIn) stopPolling();
}
function setPasswordVisible(visible) {
  passwordInput.type = visible ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', visible ? 'true' : 'false');
}
passwordToggle.addEventListener('click', () => setPasswordVisible(passwordInput.type === 'password'));

async function api(path, options) {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options });
  if (response.status === 401 || response.status === 403) {
    show(false);
    throw new Error('login');
  }
  return response;
}

let toastTimer = null;
function toast(text) {
  const box = document.getElementById('toast');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

function householdLine(row) {
  return `Chủ hộ: ${esc(row.householdName)} · ${esc(row.householdId)}${row.householdVillage ? ' · ' + esc(row.householdVillage) : ''}`;
}

function renderLive() {
  const staysBox = document.getElementById('live-stays');
  const reportsBox = document.getElementById('live-reports');
  const stays = latest.stays;
  const reports = latest.reports;
  staysBox.innerHTML = stays.length ? stays.map((row) => `<article class="household-item${newStays.has(row.id) ? ' is-new' : ''}" data-id="${esc(row.id)}">
      <strong>${esc(row.fullName)}${newStays.has(row.id) ? '<span class="new-badge">MỚI</span>' : ''}</strong>
      <div class="small">${householdLine(row)}</div>
      <div>${row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD'}: ${esc(row.idNumber)}${row.documentType === 'passport' && row.nationality ? ' · ' + esc(row.nationality) : ''}</div>
      <div>Ngày sinh: ${day(row.dateOfBirth)} · ${esc(row.gender)} · ĐT: ${esc(row.phone)}${row.relation ? ' · Quan hệ: ' + esc(row.relation) : ''}</div>
      <div>Lưu trú: ${day(row.arrival)} – ${day(row.departure)} (${esc(row.stayDays)} ngày)</div>
      ${row.note ? `<div>Ghi chú: ${esc(row.note)}</div>` : ''}
      <div class="small">Gửi lúc ${when(row.submittedAt)}</div>
    </article>`).join('') : '<p class="small">Chưa có khai báo lưu trú từ chủ hộ.</p>';

  reportsBox.innerHTML = reports.length ? reports.map((row) => `<article class="household-item report-card${newReports.has(row.id) ? ' is-new' : ''}" data-id="${esc(row.id)}">
      <div class="household-photos">${(row.photoUrls || []).map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="Hình ảnh phản ánh ${esc(row.category)}" /></a>`).join('')}</div>
      <div>
        <div><span class="household-badge">${esc(row.category)}</span> <span class="status-pill ${statusClass(row.status)}">${esc(row.status)}</span>${newReports.has(row.id) ? '<span class="new-badge">MỚI</span>' : ''}</div>
        <div class="small">${householdLine(row)}</div>
        ${row.location ? `<div>Địa điểm: ${esc(row.location)}</div>` : ''}
        <div>Nội dung: ${row.note ? esc(row.note) : '<span class="small">(không có nội dung)</span>'}</div>
        <div class="small">Gửi lúc ${when(row.submittedAt)}</div>
        <div class="status-actions">${['Mới', 'Đang xử lý', 'Đã xử lý'].map((s) => `<button type="button" data-report="${esc(row.id)}" data-status="${esc(s)}" class="${row.status === s ? 'current' : ''}">${esc(s)}</button>`).join('')}</div>
      </div>
    </article>`).join('') : '<p class="small">Chưa có phản ánh hiện trường từ chủ hộ.</p>';

  const today = latest.today;
  document.getElementById('live-stays-today').textContent = String(stays.filter((r) => saigonDay(r.submittedAt) === today).length);
  document.getElementById('live-reports-today').textContent = String(reports.filter((r) => saigonDay(r.submittedAt) === today).length);
  document.getElementById('live-reports-open').textContent = String(reports.filter((r) => r.status !== 'Đã xử lý').length);
}

async function poll() {
  try {
    const response = await api('/api/cong-an/live');
    if (!response.ok) throw new Error('bad');
    const data = await response.json();
    const stays = data.stays || [];
    const reports = data.reports || [];
    const messages = [];
    if (knownStays) {
      const fresh = stays.filter((r) => !knownStays.has(r.id));
      fresh.forEach((r) => newStays.add(r.id));
      if (fresh.length) messages.push(`${fresh.length} khai báo lưu trú mới`);
    }
    if (knownReports) {
      const fresh = reports.filter((r) => !knownReports.has(r.id));
      fresh.forEach((r) => newReports.add(r.id));
      if (fresh.length) messages.push(`${fresh.length} phản ánh hiện trường mới`);
    }
    knownStays = new Set(stays.map((r) => r.id));
    knownReports = new Set(reports.map((r) => r.id));
    latest = { stays, reports, today: data.today };
    renderLive();
    if (messages.length) toast('Có ' + messages.join(' và ') + ' từ chủ hộ');
    document.getElementById('live-dot').classList.remove('off');
    document.getElementById('live-text').textContent = 'Tự cập nhật mỗi 4 giây';
    document.getElementById('live-updated').textContent = '· Lần kiểm tra cuối ' + new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
  } catch (error) {
    if (error && error.message === 'login') return;
    document.getElementById('live-dot').classList.add('off');
    document.getElementById('live-text').textContent = 'Mất kết nối, đang thử lại...';
  }
}

function startPolling() {
  stopPolling();
  poll();
  pollTimer = setInterval(poll, POLL_MS);
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

document.getElementById('live-reports').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-report]');
  if (!button) return;
  const response = await api(`/api/cong-an/reports/${encodeURIComponent(button.dataset.report)}/status`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: button.dataset.status }),
  });
  if (!response.ok) { toast('Không cập nhật được trạng thái.'); return; }
  await poll();
});

function showTab(name) {
  for (const view of ['live', 'report']) document.getElementById('view-' + view).classList.toggle('hidden', view !== name);
  document.querySelectorAll('#tabbar [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  if (name === 'report') loadReport().catch(() => {});
}
document.querySelectorAll('#tabbar [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function periodQuery() {
  const q = new URLSearchParams({ period: kind });
  if (kind === 'day') q.set('day', document.getElementById('p-day').value);
  if (kind === 'month') q.set('month', document.getElementById('p-month').value);
  if (kind === 'year') q.set('year', document.getElementById('p-year').value);
  return q.toString();
}

function periodLabel(period) {
  if (period.kind === 'day') return 'Ngày ' + day(period.from);
  if (period.kind === 'month') return 'Tháng ' + period.from.slice(5, 7) + '/' + period.from.slice(0, 4);
  if (period.kind === 'year') return 'Năm ' + period.from.slice(0, 4);
  return period.label;
}

async function loadReport() {
  const query = periodQuery();
  const response = await api('/api/cong-an/report?' + query);
  const label = document.getElementById('period-label');
  if (!response.ok) { label.textContent = 'Kỳ báo cáo không hợp lệ.'; return; }
  const data = await response.json();
  label.textContent = periodLabel(data.period) + ' · theo thời điểm chủ hộ gửi';
  const c = data.counts;
  const cats = ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'].map((k) => `<div class="stat"><div class="stat-label">${k}</div><div class="num">${esc(c.byCategory[k] || 0)}</div></div>`).join('');
  document.getElementById('report-counts').innerHTML = `
    <div class="stat"><div class="stat-label">Khai báo lưu trú</div><div class="num accent" id="count-stays">${esc(c.stays)}</div></div>
    <div class="stat"><div class="stat-label">Phản ánh hiện trường</div><div class="num gold" id="count-reports">${esc(c.reports)}</div></div>
    <div class="stat"><div class="stat-label">Số hộ có gửi</div><div class="num">${esc(c.households)}</div></div>
    ${cats}
    ${['Mới', 'Đang xử lý', 'Đã xử lý'].map((s) => `<div class="stat"><div class="stat-label">Phản ánh · ${s}</div><div class="num">${esc(c.byStatus[s] || 0)}</div></div>`).join('')}`;
  document.getElementById('excel').href = '/api/cong-an/export.xlsx?' + query;
  document.getElementById('pdf').href = '/api/cong-an/export.pdf?' + query;
  const stays = data.stays || [];
  document.getElementById('report-stays').innerHTML = stays.length ? `<div class="household-list">${stays.map((row) => `<article class="household-item">
      <strong>${esc(row.fullName)}</strong>
      <div class="small">${householdLine(row)}</div>
      <div>${row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD'}: ${esc(row.idNumber)}${row.documentType === 'passport' && row.nationality ? ' · ' + esc(row.nationality) : ''} · Ngày sinh: ${day(row.dateOfBirth)} · ${esc(row.gender)} · ĐT: ${esc(row.phone)}</div>
      <div>Lưu trú: ${day(row.arrival)} – ${day(row.departure)} (${esc(row.stayDays)} ngày)${row.relation ? ' · Quan hệ: ' + esc(row.relation) : ''}</div>
      ${row.note ? `<div>Ghi chú: ${esc(row.note)}</div>` : ''}
      <div class="small">Gửi lúc ${when(row.submittedAt)}</div>
    </article>`).join('')}</div>` : '<p class="small">Không có khai báo lưu trú trong kỳ này.</p>';
  const reports = data.reports || [];
  document.getElementById('report-reports').innerHTML = reports.length ? `<div class="household-list">${reports.map((row) => `<article class="household-item report-card">
      <div class="household-photos">${(row.photoUrls || []).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Hình ảnh phản ánh" /></a>`).join('')}</div>
      <div>
        <div><span class="household-badge">${esc(row.category)}</span> <span class="status-pill ${statusClass(row.status)}">${esc(row.status)}</span></div>
        <div class="small">${householdLine(row)}</div>
        ${row.location ? `<div>Địa điểm: ${esc(row.location)}</div>` : ''}
        <div>Nội dung: ${row.note ? esc(row.note) : '<span class="small">(không có nội dung)</span>'}</div>
        <div class="small">Gửi lúc ${when(row.submittedAt)}</div>
      </div>
    </article>`).join('')}</div>` : '<p class="small">Không có phản ánh hiện trường trong kỳ này.</p>';
}

document.querySelectorAll('.period-tabs button').forEach((b) => b.addEventListener('click', () => {
  kind = b.dataset.kind;
  document.querySelectorAll('.period-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.getElementById('wrap-day').hidden = kind !== 'day';
  document.getElementById('wrap-month').hidden = kind !== 'month';
  document.getElementById('wrap-year').hidden = kind !== 'year';
  loadReport().catch(() => {});
}));
document.getElementById('p-show').addEventListener('click', () => loadReport().catch(() => {}));

async function loadApp() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  document.getElementById('p-day').value = today;
  document.getElementById('p-month').value = today.slice(0, 7);
  document.getElementById('p-year').value = today.slice(0, 4);
  knownStays = null;
  knownReports = null;
  newStays.clear();
  newReports.clear();
  show(true);
  showTab('live');
  startPolling();
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('login-error');
  error.hidden = true;
  const response = await fetch('/api/cong-an/login', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: passwordInput.value.trim() }),
  });
  passwordInput.value = '';
  setPasswordVisible(false);
  if (!response.ok) { error.hidden = false; return; }
  await loadApp();
});

document.getElementById('logout').addEventListener('click', async () => {
  await fetch('/api/cong-an/logout', { method: 'POST', credentials: 'same-origin' });
  show(false);
});

fetch('/api/cong-an/session', { credentials: 'same-origin' })
  .then((response) => (response.ok ? loadApp() : show(false)))
  .catch(() => show(false));
