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
let latest = { stays: [], reports: [], tourists: [], today: '' };
let knownTourists = null;
const newTourists = new Set();
let kindFilter = 'all';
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

function stayCard(row, isNew) {
  return `<article class="household-item${isNew ? ' is-new' : ''}" data-id="${esc(row.id)}">
      <div class="guest-line">
        <div class="guest-avatar" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg></div>
        <div class="guest-info">
          <h3>${esc(row.fullName)}${isNew ? '<span class="new-badge">MỚI</span>' : ''}</h3>
          <p>${householdLine(row)}</p>
        </div>
      </div>
      <div class="stay-grid">
        <div class="wide"><small>${row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD'}</small><b>${esc(row.idNumber)}${row.documentType === 'passport' && row.nationality ? ' · ' + esc(row.nationality) : ''}</b></div>
        <div><small>Ngày sinh</small><b>${day(row.dateOfBirth)} · ${esc(row.gender)}</b></div>
        <div><small>Điện thoại</small><b>${esc(row.phone)}</b></div>
        <div><small>Dự kiến đến</small><b>${day(row.arrival)}</b></div>
        <div><small>Dự kiến rời</small><b>${day(row.departure)}</b></div>
      </div>
      <div class="ca-meta"><span class="status">Lưu trú ${esc(row.stayDays)} ngày</span>${row.relation ? `<span class="chip">Quan hệ: ${esc(row.relation)}</span>` : ''}</div>
      ${row.note ? `<div class="ca-note"><small>Ghi chú</small>${esc(row.note)}</div>` : ''}
      <div class="ca-time">Gửi lúc ${when(row.submittedAt)}</div>
    </article>`;
}

function touristStayLabel(row) {
  if (row.departedAt) return 'Đã rời đảo' + (row.departureLabel ? ' · ' + row.departureLabel : '');
  if (row.arrivedAt || row.checkedIn) return 'Đã vào đảo' + ((row.arrivalLabel || row.checkedInLabel) ? ' · ' + (row.arrivalLabel || row.checkedInLabel) : '');
  return 'Chưa ghi giờ vào';
}

function touristCard(row, isNew) {
  const doc = row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD';
  const origin = row.documentType === 'passport' ? (row.nationality || '') : (row.province || row.nationality || '');
  return `<article class="household-item${isNew ? ' is-new' : ''}" data-id="${esc(row.id)}">
      <div class="guest-line">
        <div class="guest-avatar" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg></div>
        <div class="guest-info">
          <h3>${esc(row.fullName)}${isNew ? '<span class="new-badge">MỚI</span>' : ''}</h3>
          <p>Mã khai báo: <b>${esc(row.id)}</b></p>
        </div>
      </div>
      <div class="stay-grid">
        <div class="wide"><small>${doc}</small><b>${esc(row.idNumber)}</b></div>
        <div><small>Ngày sinh</small><b>${day(row.dateOfBirth)} · ${esc(row.gender)}</b></div>
        <div><small>${row.documentType === 'passport' ? 'Quốc tịch' : 'Tỉnh/thành'}</small><b>${esc(origin)}</b></div>
        <div><small>Điện thoại</small><b>${esc(row.phone)}</b></div>
        <div class="wide"><small>Địa chỉ</small><b>${esc(row.address)}</b></div>
        <div><small>Ngày đến</small><b>${day(row.arrival)}</b></div>
        <div><small>Ngày rời</small><b>${day(row.departure)}</b></div>
      </div>
      <div class="ca-meta"><span class="status">${esc(touristStayLabel(row))}</span></div>
      <div class="ca-time">Nhận lúc ${when(row.receivedAt || row.savedAt)}</div>
    </article>`;
}

function reportCard(row, isNew, editable) {
  const photos = row.photoUrls || [];
  return `<article class="household-item report-card${isNew ? ' is-new' : ''}" data-id="${esc(row.id)}">
      <div class="ca-badges"><span class="household-badge">${esc(row.category)}</span> <span class="status-pill ${statusClass(row.status)}">${esc(row.status)}</span>${isNew ? '<span class="new-badge">MỚI</span>' : ''}</div>
      ${photos.length ? `<div class="household-photos${photos.length === 1 ? ' single' : ''}">${photos.map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="Hình ảnh phản ánh ${esc(row.category)}" /></a>`).join('')}</div>` : ''}
      <div class="ca-report-title">${row.note ? esc(row.note) : '<span class="small">(không có nội dung)</span>'}</div>
      <div class="small">${householdLine(row)}</div>
      ${row.location ? `<div class="ca-location">Địa điểm: ${esc(row.location)}</div>` : ''}
      <div class="ca-time">Gửi lúc ${when(row.submittedAt)}</div>
      ${editable ? `<div class="status-actions" role="group" aria-label="Trạng thái xử lý">${['Mới', 'Đang xử lý', 'Đã xử lý'].map((s) => `<button type="button" data-report="${esc(row.id)}" data-status="${esc(s)}" class="${row.status === s ? 'current' : ''}" aria-pressed="${row.status === s ? 'true' : 'false'}">${esc(s)}</button>`).join('')}</div>` : ''}
    </article>`;
}

function renderLive() {
  const staysBox = document.getElementById('live-stays');
  const reportsBox = document.getElementById('live-reports');
  const touristsBox = document.getElementById('live-tourists');
  const stays = latest.stays;
  const reports = latest.reports;
  const tourists = latest.tourists || [];
  touristsBox.innerHTML = tourists.length ? tourists.map((row) => touristCard(row, newTourists.has(row.id))).join('') : '<p class="empty">Chưa có khai báo khách du lịch.</p>';
  document.getElementById('live-tourists-count').textContent = String(tourists.length);
  document.getElementById('live-tourists-today').textContent = String(tourists.filter((r) => saigonDay(r.receivedAt || r.savedAt) === latest.today).length);
  staysBox.innerHTML = stays.length ? stays.map((row) => stayCard(row, newStays.has(row.id))).join('') : '<p class="empty">Chưa có khai báo lưu trú từ chủ hộ.</p>';
  reportsBox.innerHTML = reports.length ? reports.map((row) => reportCard(row, newReports.has(row.id), true)).join('') : '<p class="empty">Chưa có phản ánh hiện trường từ chủ hộ.</p>';

  const today = latest.today;
  document.getElementById('live-stays-today').textContent = String(stays.filter((r) => saigonDay(r.submittedAt) === today).length);
  document.getElementById('live-reports-today').textContent = String(reports.filter((r) => saigonDay(r.submittedAt) === today).length);
  document.getElementById('live-reports-open').textContent = String(reports.filter((r) => r.status !== 'Đã xử lý').length);
  document.getElementById('live-reports-done').textContent = String(reports.filter((r) => r.status === 'Đã xử lý').length);
  document.getElementById('live-stays-count').textContent = String(stays.length);
  document.getElementById('live-reports-count').textContent = String(reports.length);
  const freshReports = document.getElementById('ca-new-count');
  freshReports.textContent = newReports.size ? String(newReports.size) : '';
  freshReports.classList.toggle('hidden', !newReports.size);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) {
    const date = new Date(today + 'T12:00:00+07:00');
    document.getElementById('today-label').textContent = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
  }
}

async function poll() {
  try {
    const response = await api('/api/cong-an/live');
    if (!response.ok) throw new Error('bad');
    const data = await response.json();
    const stays = data.stays || [];
    const reports = data.reports || [];
    const tourists = data.tourists || [];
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
    if (knownTourists) {
      const fresh = tourists.filter((r) => !knownTourists.has(r.id));
      fresh.forEach((r) => newTourists.add(r.id));
      if (fresh.length) messages.push(`${fresh.length} khai báo khách du lịch mới`);
    }
    knownStays = new Set(stays.map((r) => r.id));
    knownReports = new Set(reports.map((r) => r.id));
    knownTourists = new Set(tourists.map((r) => r.id));
    latest = { stays, reports, tourists, today: data.today };
    renderLive();
    if (messages.length) toast('Có ' + messages.join(' và '));
    document.getElementById('live-dot').classList.remove('off');
    document.getElementById('live-text').textContent = 'Tự cập nhật mỗi 4 giây';
    document.getElementById('live-updated').textContent = 'Lần kiểm tra cuối ' + new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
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
  const isReport = name === 'report';
  document.getElementById('view-live').classList.toggle('hidden', isReport);
  document.getElementById('view-report').classList.toggle('hidden', !isReport);
  document.getElementById('view-live').dataset.filter = name === 'stays' || name === 'reports' ? name : 'all';
  if (name === 'stays' || name === 'reports') kindFilter = name;
  else if (name === 'live') kindFilter = 'all';
  applyKindFilter();
  document.querySelectorAll('#tabbar [data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === name);
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  if (isReport) loadReport().catch(() => {});
}
function applyKindFilter() {
  const name = kindFilter;
  document.getElementById('live-tourists-section').classList.toggle('hidden', name === 'stays' || name === 'reports');
  document.getElementById('live-stays-section').classList.toggle('hidden', name === 'reports' || name === 'tourists');
  document.getElementById('live-reports-section').classList.toggle('hidden', name === 'stays' || name === 'tourists');
  document.getElementById('filter-title').textContent = name === 'stays' ? 'Khai báo lưu trú' : name === 'reports' ? 'Phản ánh hiện trường' : name === 'tourists' ? 'Khách du lịch' : '';
  document.querySelectorAll('[data-kind-filter]').forEach((b) => b.classList.toggle('active', b.dataset.kindFilter === name));
}
document.querySelectorAll('#tabbar [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('[data-kind-filter]').forEach((b) => b.addEventListener('click', () => {
  kindFilter = b.dataset.kindFilter;
  document.getElementById('view-live').classList.remove('hidden');
  document.getElementById('view-report').classList.add('hidden');
  applyKindFilter();
}));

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
  document.getElementById('report-counts').innerHTML = `
    <div class="stat main"><div class="stat-label">Khách du lịch</div><div class="num accent" id="count-tourists">${esc(c.tourists || 0)}</div></div>
    <div class="stat main"><div class="stat-label">Khai báo lưu trú</div><div class="num accent" id="count-stays">${esc(c.stays)}</div></div>
    <div class="stat"><div class="stat-label">Phản ánh hiện trường</div><div class="num gold" id="count-reports">${esc(c.reports)}</div></div>
    <div class="stat"><div class="stat-label">Số hộ có gửi</div><div class="num blue">${esc(c.households)}</div></div>`;
  const total = Number(c.reports) || 0;
  const bar = (label, value, color) => {
    const n = Number(value) || 0;
    const pct = total ? Math.min(100, Math.max(0, n / total * 100)) : 0;
    return `<div class="age-row"><span>${esc(label)}</span><b>${esc(value || 0)}</b><div class="bar"><span style="width:${pct}%;background:${color}"></span></div></div>`;
  };
  document.getElementById('report-breakdown').innerHTML = `
    <div class="chart-block"><h3>Phản ánh theo loại</h3><div class="age">
      ${['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'].map((k) => bar(k, c.byCategory[k], 'var(--accent)')).join('')}
    </div></div>
    <div class="chart-block"><h3>Tình trạng xử lý</h3><div class="age">
      ${[['Mới', 'var(--gold)'], ['Đang xử lý', 'var(--blue)'], ['Đã xử lý', 'var(--accent)']].map(([s, color]) => bar('Phản ánh · ' + s, c.byStatus[s], color)).join('')}
    </div></div>`;
  document.getElementById('excel').href = '/api/cong-an/export.xlsx?' + query;
  document.getElementById('pdf').href = '/api/cong-an/export.pdf?' + query;
  const tourists = data.tourists || [];
  const originRows = Object.entries(c.byOrigin || {}).sort((a, b) => b[1] - a[1]);
  const touristTotal = Number(c.tourists) || 0;
  const tbar = (label, value) => {
    const n = Number(value) || 0;
    const pct = touristTotal ? Math.min(100, Math.max(0, n / touristTotal * 100)) : 0;
    return `<div class="age-row"><span>${esc(label)}</span><b>${esc(value || 0)}</b><div class="bar"><span style="width:${pct}%;background:var(--accent)"></span></div></div>`;
  };
  document.getElementById('report-breakdown').innerHTML += `
    <div class="chart-block"><h3>Khách du lịch theo tỉnh / quốc tịch</h3><div class="age">
      ${originRows.length ? originRows.map(([k, v]) => tbar(k, v)).join('') : '<p class="empty">Không có khách du lịch trong kỳ này.</p>'}
    </div></div>
    <div class="chart-block"><h3>Khách du lịch theo giới tính</h3><div class="age">
      ${tbar('Nam', (c.byGender || {}).Nam)}${tbar('Nữ', (c.byGender || {}).Nữ)}
    </div></div>
    <div class="chart-block"><h3>Khách du lịch theo độ tuổi</h3><div class="age">
      ${Object.entries(c.byAge || {}).map(([k, v]) => tbar(k, v)).join('')}
    </div></div>`;
  document.getElementById('report-tourists').innerHTML = tourists.length ? `<div class="household-list">${tourists.map((row) => touristCard(row, false)).join('')}</div>` : '<p class="empty">Không có khai báo khách du lịch trong kỳ này.</p>';
  const stays = data.stays || [];
  document.getElementById('report-stays').innerHTML = stays.length ? `<div class="household-list">${stays.map((row) => stayCard(row, false)).join('')}</div>` : '<p class="empty">Không có khai báo lưu trú trong kỳ này.</p>';
  const reports = data.reports || [];
  document.getElementById('report-reports').innerHTML = reports.length ? `<div class="household-list">${reports.map((row) => reportCard(row, false, false)).join('')}</div>` : '<p class="empty">Không có phản ánh hiện trường trong kỳ này.</p>';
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
  knownTourists = null;
  newStays.clear();
  newReports.clear();
  newTourists.clear();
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
