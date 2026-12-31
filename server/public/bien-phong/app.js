const loginView = document.getElementById('login');
const appView = document.getElementById('app');
const tabbar = document.getElementById('tabbar');

function blockZoomGesture(event) {
  event.preventDefault();
}
document.addEventListener('gesturestart', blockZoomGesture, { passive: false });
document.addEventListener('gesturechange', blockZoomGesture, { passive: false });
document.addEventListener('gestureend', blockZoomGesture, { passive: false });
document.addEventListener('touchmove', (event) => {
  if (event.touches.length > 1) event.preventDefault();
}, { passive: false });

function show(loggedIn) {
  loginView.classList.toggle('hidden', loggedIn);
  appView.classList.toggle('hidden', !loggedIn);
  tabbar.classList.toggle('hidden', !loggedIn);
}

async function api(path, options) {
  const response = await fetch(path, { credentials: 'same-origin', ...options });
  if (response.status === 401) {
    show(false);
    throw new Error('login');
  }
  return response;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function savedDay(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || '').slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatNumber(value, digits) {
  return new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

function chips(title, map) {
  const entries = Object.entries(map || {});
  const body = entries.length
    ? entries.map(([key, value]) => `<span class="chip">${key}: ${value}</span>`).join('')
    : '<span class="chip">Không có</span>';
  return `<div><h3>${title}</h3><div class="chips">${body}</div></div>`;
}

function currentQuery() {
  const query = new URLSearchParams({ period: 'range' });
  query.set('from', document.getElementById('from').value);
  query.set('to', document.getElementById('to').value);
  return query;
}

function chartAxisLabel(chart, point) {
  if (chart.unit === 'ngày' && chart.points.length > 14) return String(point.key).slice(8);
  return point.label;
}

function showChartLabel(chart, index) {
  const points = chart.points || [];
  if (!(chart.unit === 'ngày' && points.length > 14)) return true;
  if (index === 0 || index === points.length - 1) return true;
  const day = Number(String(points[index].key).slice(8));
  if (day % 10 !== 0) return false;
  return index < points.length - 2;
}

function chartBlock(chart, counts, { note = false } = {}) {
  const points = chart.points || [];
  const max = Math.max(1, ...points.map((point) => point.real));
  const dense = chart.unit === 'ngày' && points.length > 14;
  const cols = points.map((point, index) => {
    const realH = point.real ? Math.max(10, Math.round((point.real / max) * 84)) : 0;
    return `<div class="chart-col${point.real ? ' has-value' : ''}" title="${point.label}: ${point.real}">
      <b>${point.real ? point.real : ''}</b>
      <div class="chart-bars"><i class="real" style="height:${realH}px"></i></div>
      <span>${showChartLabel(chart, index) ? chartAxisLabel(chart, point) : ''}</span>
    </div>`;
  }).join('');
  const active = points.filter((point) => point.real > 0);
  const summary = active.length
    ? active.map((point) => `${point.label}: ${point.real}`).join(' · ')
    : 'Không có khai báo trong các mốc của biểu đồ này.';
  return `
    <div class="chart-block">
      <h3>${chart.title}</h3>
      ${note ? '<p class="note">Chỉ đếm khai báo đã lưu của khách. Mốc không có khai báo vẫn là 0. Không có số ước tính.</p>' : ''}
      <div class="chart-plot${dense ? ' chart-plot-dense' : ''}"${dense ? ` style="grid-template-columns:repeat(${points.length},minmax(0,1fr))"` : ''}>${cols}</div>
      <p class="chart-summary">${summary}</p>
      <p class="note">Khai báo: ${counts.real}</p>
    </div>
  `;
}

function renderCharts(charts, counts) {
  document.getElementById('chart').innerHTML = [
    chartBlock(charts.day, counts, { note: true }),
    chartBlock(charts.month, counts),
    chartBlock(charts.year, counts),
  ].join('');
}

function renderStats(data) {
  const related = (data.related || []).map((item) => `<div>${item.label}: ${item.real}</div>`).join('');
  document.getElementById('stats').innerHTML = [
    `<div><h3>${data.period.label}</h3><p class="note">Khai báo đã lưu: ${data.counts.real}. Độ tuổi tính từ ngày sinh.</p></div>`,
    `<div><h3>Thống kê theo ngày, tuần, tháng, năm</h3><div class="related">${related}</div></div>`,
    chips('Loại khách', data.stats.types),
    chips('Giới tính', data.stats.gender),
    chips('Nhóm tuổi tính từ ngày sinh', data.stats.ages),
    chips('Đến từ tỉnh/thành', data.stats.provinces),
    chips('Quốc tịch khách nước ngoài', data.stats.nationalities),
  ].join('');
}

function departureText(row) {
  if (!row.departureLabel) return 'Chưa ghi giờ ra';
  if (row.departureSource === 'bien-phong') return `${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`;
  return `${row.departureLabel} (giờ Việt Nam)`;
}

function rowStatus(row) {
  if (row.departureLabel) return 'Đã rời đảo';
  if (row.arrivalLabel) return 'Đã lên đảo';
  return 'Chờ kiểm tra';
}

function saigonNowInputs() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type).value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

function departureForm(row) {
  if (!row.arrivalLabel || row.departureLabel) return '';
  const now = saigonNowInputs();
  return `<form class="departure-form" data-id="${row.id}">
    <p>Khách ra mà chưa quét. Biên phòng xác minh rồi ghi giờ ra theo giờ Việt Nam.</p>
    <div class="departure-fields">
      <label>Ngày ra<input name="day" type="date" value="${now.day}" required /></label>
      <label>Giờ ra<input name="time" type="time" value="${now.time}" required /></label>
    </div>
    <button type="submit">Biên phòng xác minh và ghi giờ ra</button>
    <p class="departure-status" hidden></p>
  </form>`;
}

function renderForecast(payload) {
  const forecast = payload.forecast;
  const max = Math.max(...forecast.seasonal.map((item) => item.amount));
  const bars = forecast.seasonal.map((item) => {
    const width = Math.round((item.amount / max) * 100);
    return `<div class="bar-row"><span>${item.label}: ${item.value}</span><i class="bar"><span style="width:${width}%"></span></i><span class="source">${item.note} Nguồn: ${item.source}, ${item.year}</span></div>`;
  }).join('');
  const pattern = forecast.pattern.map((item) =>
    `<div><strong>${item.season}</strong>: ${item.note}<div class="source">${item.source}, ${item.year}</div></div>`
  ).join('');
  const published = forecast.published.map((item) =>
    `<div>${item.label}: ${item.value}<div class="source">${item.source}, ${item.year}</div></div>`
  ).join('');
  const declared = payload.declarations.realCount
    ? Object.entries(payload.declarations.counts).map(([key, value]) => `<span class="chip">${key}: ${value}</span>`).join('')
    : '';
  document.getElementById('forecast').innerHTML = `
    <div><h3>Dự báo khách theo mùa tại Quy Nhơn</h3><p class="note">${forecast.forecastNote}</p></div>
    <div><h3>Khách theo mùa đã công bố</h3><p class="note">${forecast.note}</p>${bars}</div>
    <div><h3>Diễn biến mùa</h3>${pattern}</div>
    <div><h3>Số liệu đã công bố khác</h3>${published}</div>
    <div><h3>Khai báo trên đảo</h3><p class="note">${payload.declarations.note}</p><div class="chips">${declared}</div></div>
  `;
}

const MAP_BOX = { lon0: 101.8, lon1: 110.0, lat0: 8.2, lat1: 23.6, x: 34, y: 10, w: 168, h: 188 };
const ISLAND_MARK = { lon: 109.248, lat: 13.613, label: 'Cù Lao Xanh' };

function project(lon, lat) {
  const x = MAP_BOX.x + ((lon - MAP_BOX.lon0) / (MAP_BOX.lon1 - MAP_BOX.lon0)) * MAP_BOX.w;
  const y = MAP_BOX.y + ((MAP_BOX.lat1 - lat) / (MAP_BOX.lat1 - MAP_BOX.lat0)) * MAP_BOX.h;
  return [x, y];
}

function shortProvince(name) {
  return String(name || '').replace(/^(Tỉnh|Thành phố)\s+/u, '');
}

function renderMap(data) {
  const outline = (data.outline || []).map(([lon, lat], index) => {
    const [x, y] = project(lon, lat);
    return `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  const [islandX, islandY] = project(ISLAND_MARK.lon, ISLAND_MARK.lat);
  const marks = (data.origins || []).filter((item) => item.lon != null && item.lat != null).map((item) => {
    const [x, y] = project(item.lon, item.lat);
    const radius = 5 + Math.min(6, item.count);
    const label = shortProvince(item.province);
    const labelOnLeft = x > 150;
    const labelX = labelOnLeft ? x - radius - 6 : x + radius + 6;
    const midX = (x + islandX) / 2 + 18;
    const midY = (y + islandY) / 2;
    return `<g>
      <path d="M${x.toFixed(1)} ${y.toFixed(1)} Q${midX.toFixed(1)} ${midY.toFixed(1)} ${islandX.toFixed(1)} ${islandY.toFixed(1)}" fill="none" stroke="#71dfb86e" stroke-dasharray="4 5"></path>
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(radius + 4).toFixed(1)}" fill="#69dfba35"></circle>
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#69dfba"></circle>
      <text x="${labelX.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${labelOnLeft ? 'end' : 'start'}" font-size="11" fill="#e0f1eb">${label}</text>
    </g>`;
  }).join('');
  document.getElementById('guest-map').innerHTML = `
    <svg viewBox="0 0 280 210" role="img" aria-label="Bản đồ nguồn khách đến trong ngày" preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width="280" height="210" fill="#102936"></rect>
      <text x="198" y="188" font-size="11" fill="#819aa5">Biển Đông</text>
      <path d="${outline} Z" fill="#254b4e" stroke="#47726e" stroke-width="1.6" stroke-linejoin="round"></path>
      ${marks}
      <circle cx="${islandX.toFixed(1)}" cy="${islandY.toFixed(1)}" r="11" fill="#f2ce8355"></circle>
      <circle cx="${islandX.toFixed(1)}" cy="${islandY.toFixed(1)}" r="5" fill="#f2ce83"></circle>
      <text x="${(islandX - 8).toFixed(1)}" y="${(islandY - 16).toFixed(1)}" text-anchor="end" font-size="11" font-weight="700" fill="#f2ce83">${ISLAND_MARK.label}</text>
    </svg>
  `;
  document.getElementById('map-note').textContent = data.mapNote || '';
  const origins = data.origins || [];
  const max = Math.max(1, ...origins.map((item) => item.count));
  document.getElementById('origin-list').innerHTML = origins.length
    ? origins.map((item) => `<div class="origin"><span>${shortProvince(item.province)}</span><b>${item.count}</b><div class="bar"><span style="width:${Math.round((item.count / max) * 100)}%"></span></div></div>`).join('')
    : '<p class="notice">Hôm nay chưa có khách trong danh sách khai báo đã lưu.</p>';
}

function percent(part, total) {
  if (!total) return '0%';
  return `${Math.round((part / total) * 100)}%`;
}

function renderGender(map, total) {
  const nam = map.Nam || 0;
  const nu = map.Nữ || 0;
  const khac = map.Khác || 0;
  const namEnd = total ? (nam / total) * 100 : 0;
  const nuEnd = total ? namEnd + (nu / total) * 100 : 0;
  document.getElementById('gender-stats').innerHTML = `
    <div class="ring" style="background:conic-gradient(var(--accent) 0 ${namEnd}%, var(--blue) ${namEnd}% ${nuEnd}%, #596b73 ${nuEnd}% 100%)">
      <div class="ring-inner"><b>${total}</b><small>khách</small></div>
    </div>
    <div class="legend">
      <div><i class="dot"></i>Nam <b>${percent(nam, total)}</b></div>
      <div><i class="dot" style="background:var(--blue)"></i>Nữ <b>${percent(nu, total)}</b></div>
      <div><i class="dot" style="background:#596b73"></i>Khác <b>${percent(khac, total)}</b></div>
    </div>
  `;
}

function renderAges(map, total) {
  const order = ['Dưới 18', '18–30', '31–45', '46–60', 'Trên 60', 'Chưa rõ'];
  document.getElementById('age-stats').innerHTML = order.filter((label) => label !== 'Chưa rõ' || map[label]).map((label) => {
    const value = map[label] || 0;
    return `<div class="age-row"><label>${label}</label><b>${percent(value, total)}</b><div class="bar"><span style="width:${total ? Math.round((value / total) * 100) : 0}%"></span></div></div>`;
  }).join('');
}

function renderRecent(scans) {
  const box = document.getElementById('recent-scans');
  if (!box) return;
  if (!scans || !scans.length) {
    box.innerHTML = '<p class="notice">Hôm nay chưa có lần quét nào.</p>';
    return;
  }
  box.innerHTML = scans.map((scan) => {
    const kind = scan.kind === 'arrival' ? 'Vào đảo' : scan.kind === 'departure-staff' ? 'Ra đảo · biên phòng ghi' : 'Ra đảo';
    return `<div class="recent-item"><span>${scan.name}<br /><small>${kind}</small></span><strong>${scan.label || ''}</strong></div>`;
  }).join('');
}

function renderWeather(weather) {
  const box = document.getElementById('weather');
  if (!weather || !weather.available) {
    box.innerHTML = `<div><p class="weather-name">Thời tiết · Cù Lao Xanh</p><p class="weather-note">${weather && weather.message ? weather.message : 'Chưa lấy được thời tiết Cù Lao Xanh. Không dùng số liệu ước tính.'}</p></div>`;
    return;
  }
  const wave = weather.wave && weather.wave.available
    ? `${formatNumber(weather.wave.height, 2)} m`
    : 'Chưa có';
  const temp = Number.isInteger(weather.temperature) ? String(weather.temperature) : formatNumber(weather.temperature, 1);
  box.innerHTML = `
    <div class="weather-left">
      <span class="sun">☀</span>
      <div>
        <div class="weather-name">Thời tiết · Cù Lao Xanh</div>
        <div class="temp">${temp}°C</div>
        <div class="weather-note">${weather.summary}</div>
      </div>
    </div>
    <div class="weather-detail">
      <div><small>Gió</small><b>${formatNumber(weather.wind, 1)} km/h</b></div>
      <div><small>Độ ẩm</small><b>${weather.humidity}%</b></div>
      <div><small>Sóng biển</small><b>${wave}</b></div>
    </div>
  `;
}

async function loadDashboard() {
  const response = await api('/api/bien-phong/dashboard');
  const data = await response.json();
  const counts = data.counts || { total: 0, arrived: 0, waiting: 0, departed: 0 };
  document.getElementById('today-label').textContent = data.todayLabel || data.today;
  renderWeather(data.weather);
  document.getElementById('stat-total').textContent = String(counts.total);
  document.getElementById('stat-arrived').textContent = String(counts.arrived);
  document.getElementById('stat-waiting').textContent = String(counts.waiting);
  document.getElementById('stat-departed').textContent = String(counts.departed);
  document.getElementById('count-note').textContent = 'Khách trong ngày gồm khai báo có ngày đến hôm nay, hoặc đã ghi giờ vào hay giờ ra hôm nay. Số liệu lấy từ khai báo và lần quét đã lưu.';
  document.getElementById('map-count').textContent = `${counts.total} khách`;
  renderMap(data);
  renderGender(data.gender || {}, counts.total);
  renderAges(data.ages || {}, counts.total);
  renderRecent(data.recentScans);
}

let reportRows = [];
let reportPage = 0;

function filteredReportRows() {
  const status = document.getElementById('status-filter').value;
  return reportRows.filter((row) => !status || rowStatus(row) === status);
}

function renderReportTable() {
  const list = filteredReportRows();
  const max = Math.max(1, Math.ceil(list.length / 10));
  reportPage = Math.min(reportPage, max - 1);
  document.getElementById('report-total').textContent = String(list.length);
  document.getElementById('report-checked').textContent = String(list.filter((row) => rowStatus(row) !== 'Chờ kiểm tra').length);
  document.getElementById('report-waiting').textContent = String(list.filter((row) => rowStatus(row) === 'Chờ kiểm tra').length);
  const pageRows = list.slice(reportPage * 10, reportPage * 10 + 10);
  document.getElementById('report-rows').innerHTML = pageRows.length
    ? pageRows.map((row) => {
      const status = rowStatus(row);
      const statusClass = status === 'Chờ kiểm tra' ? 'pending' : status === 'Đã rời đảo' ? 'left' : '';
      const origin = row.documentType === 'passport' ? (row.nationality || '') : shortProvince(row.province);
      return `<article class="report-item">
        <strong>${row.id}</strong>
        <p>${savedDay(row.savedAt)} · ${origin} · ${row.gender || ''} · ${row.age ?? ''} tuổi</p>
        <p>Giờ vào: ${row.arrivalLabel || 'Chưa ghi'} · Giờ ra: ${row.departureLabel || 'Chưa ghi'}</p>
        <span class="status ${statusClass}">${status}</span>
      </article>`;
    }).join('')
    : '<p class="empty">Không có bản ghi phù hợp.</p>';
  document.getElementById('page-count').textContent = `Trang ${reportPage + 1} / ${max}`;
  document.getElementById('page-prev').disabled = reportPage === 0;
  document.getElementById('page-next').disabled = reportPage >= max - 1;
  const pending = list.filter((row) => row.arrivalLabel && !row.departureLabel);
  document.getElementById('departure-list').innerHTML = pending.map((row) => `
    <article class="departure-card">
      <h3>${row.fullName}</h3>
      <p class="notice">${row.id}<br />Giờ vào đảo: ${row.arrivalLabel} (giờ Việt Nam)<br />Giờ ra đảo: ${departureText(row)}</p>
      ${departureForm(row)}
    </article>
  `).join('');
}

function renderRepeat(repeat) {
  const box = document.getElementById('repeat-guests');
  const guests = (repeat && repeat.guests) || [];
  const body = guests.length
    ? guests.map((guest) => `<div class="recent-item"><span>${guest.name}<br /><small>${guest.document}</small></span><strong>${guest.count} lần</strong></div><p class="notice">${(guest.dates || []).join('<br />')}</p>`).join('')
    : '<p class="notice">Không có khách lặp lại trong kỳ này. Khách lặp lại là người có từ 3 khai báo đã lưu trở lên.</p>';
  box.innerHTML = `<h3>Khách lặp lại</h3><p class="notice">${repeat && repeat.rule ? repeat.rule : ''}</p>${body}`;
}

function exportCsv() {
  const lines = [['Mã khai báo', 'Ngày', 'Tỉnh/thành', 'Giới tính', 'Tuổi', 'Giờ vào', 'Giờ ra', 'Trạng thái']];
  for (const row of filteredReportRows()) {
    const origin = row.documentType === 'passport' ? (row.nationality || '') : (row.province || '');
    lines.push([row.id, savedDay(row.savedAt), origin, row.gender || '', row.age ?? '', row.arrivalLabel || '', row.departureLabel || '', rowStatus(row)]);
  }
  const csv = `\uFEFF${lines.map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Bao-cao-khai-bao-Cu-Lao-Xanh.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadPeriod() {
  const error = document.getElementById('filter-error');
  error.hidden = true;
  const query = currentQuery().toString();
  const response = await api(`/api/bien-phong/declarations?${query}`);
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  const data = await response.json();
  reportRows = data.rows || [];
  reportPage = 0;
  renderReportTable();
  renderRepeat(data.repeat);
  renderCharts(data.charts, data.counts);
  renderStats(data);
  const forecastResponse = await api(`/api/bien-phong/forecast?${query}`);
  renderForecast(await forecastResponse.json());
  if (window.bpHouseholdLive) window.bpHouseholdLive.loadPeriodReports();
  document.getElementById('excel').href = `/api/bien-phong/export.xlsx?${query}`;
  document.getElementById('pdf').href = `/api/bien-phong/export.pdf?${query}`;
}

async function loadApp() {
  const response = await api('/api/bien-phong/days');
  const data = await response.json();
  const today = data.today;
  document.getElementById('from').value = today;
  document.getElementById('to').value = today;
  await loadDashboard();
  await loadPeriod();
  show(true);
  showTab('home');
}

const passwordInput = document.getElementById('password');
const passwordToggle = document.getElementById('password-toggle');

function setPasswordVisible(visible) {
  passwordInput.type = visible ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', visible ? 'true' : 'false');
  passwordToggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  passwordToggle.querySelector('.eye-open').hidden = visible;
  passwordToggle.querySelector('.eye-closed').hidden = !visible;
}

passwordToggle.addEventListener('click', () => {
  setPasswordVisible(passwordInput.type === 'password');
});

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('login-error');
  error.hidden = true;
  const response = await fetch('/api/bien-phong/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: passwordInput.value.trim() }),
  });
  passwordInput.value = '';
  setPasswordVisible(false);
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  await loadApp();
});

document.getElementById('logout').addEventListener('click', async () => {
  stopCheckinCamera();
  await fetch('/api/bien-phong/logout', { method: 'POST', credentials: 'same-origin' });
  show(false);
});

for (const id of ['from', 'to']) {
  document.getElementById(id).addEventListener('change', () => loadPeriod());
}
document.getElementById('status-filter').addEventListener('change', () => {
  reportPage = 0;
  renderReportTable();
});
document.getElementById('page-prev').addEventListener('click', () => {
  reportPage -= 1;
  renderReportTable();
});
document.getElementById('page-next').addEventListener('click', () => {
  reportPage += 1;
  renderReportTable();
});
document.getElementById('export-csv').addEventListener('click', exportCsv);

fetch('/api/bien-phong/session', { credentials: 'same-origin' })
  .then((response) => (response.ok ? loadApp() : show(false)))
  .catch(() => show(false));

const checkinPanel = document.getElementById('checkin-panel');
const checkinVideo = document.getElementById('checkin-video');
const checkinCanvas = document.getElementById('checkin-canvas');
const checkinStatus = document.getElementById('checkin-status');
const checkinGuest = document.getElementById('checkin-guest');
const scanCenter = document.getElementById('scan-center');
const scanNext = document.getElementById('scan-next');
let checkinStream = null;
let checkinFrame = 0;
let pendingQr = '';
let scanMode = '';
let torchOn = false;
let scanGeneration = 0;
let scanBusy = false;
let zoomSteps = [];
let zoomIndex = 0;

function cameraTrack() {
  return checkinStream ? checkinStream.getVideoTracks()[0] : null;
}

function trackCapabilities() {
  const track = cameraTrack();
  try {
    return track && track.getCapabilities ? track.getCapabilities() || {} : {};
  } catch (_) {
    return {};
  }
}

// Guide box (the teal brackets) mapped from screen pixels to video pixels,
// expanded a little, for a video shown with object-fit: cover.
function guideRoi() {
  const frame = checkinVideo.parentElement;
  const guide = frame && frame.querySelector('.scan-brackets');
  const vw = checkinVideo.videoWidth;
  const vh = checkinVideo.videoHeight;
  if (!frame || !guide || !vw || !vh) return null;
  const fr = frame.getBoundingClientRect();
  const gr = guide.getBoundingClientRect();
  if (!fr.width || !fr.height || !gr.width) return null;
  const scale = Math.max(fr.width / vw, fr.height / vh);
  const offX = (vw * scale - fr.width) / 2;
  const offY = (vh * scale - fr.height) / 2;
  const x = (gr.left - fr.left + offX) / scale;
  const y = (gr.top - fr.top + offY) / scale;
  const w = gr.width / scale;
  const h = gr.height / scale;
  const padX = w * 0.3;
  const padY = h * 0.3;
  return [x - padX, y - padY, w + padX * 2, h + padY * 2];
}

function strongDecoderReady() {
  return !!(window.clxQr && window.clxQr.available());
}

function showTab(name) {
  for (const view of ['home', 'scan', 'report', 'household']) {
    document.getElementById(`view-${view}`).classList.toggle('hidden', view !== name);
  }
  document.querySelectorAll('.nav button').forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === name);
  });
  appView.classList.toggle('scan-open', name === 'scan');
  if (name === 'scan') prepareScan();
  else stopCheckinCamera();
  if (name === 'home') loadDashboard().catch(() => {});
  if (name === 'report') loadPeriod().catch(() => {});
  if (name === 'household') loadHouseholdInfo().catch(() => {});
  window.scrollTo(0, 0);
}

document.querySelectorAll('.nav button').forEach((button) => {
  button.addEventListener('click', () => showTab(button.dataset.tab));
});

function unlockCheckinSpeech() {
  try {
    const warm = new SpeechSynthesisUtterance(' ');
    warm.lang = 'vi-VN';
    warm.volume = 0;
    window.speechSynthesis.speak(warm);
  } catch (_) {}
}

function speakCheckinThanks() {
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance('Xin cảm ơn');
    utterance.lang = 'vi-VN';
    window.speechSynthesis.speak(utterance);
  } catch (_) {}
}

function stopCheckinCamera() {
  if (checkinFrame) cancelAnimationFrame(checkinFrame);
  checkinFrame = 0;
  if (checkinStream) {
    for (const track of checkinStream.getTracks()) track.stop();
  }
  checkinStream = null;
  checkinVideo.srcObject = null;
  scanGeneration += 1;
  torchOn = false;
  resetScanControls();
  const torchButton = document.getElementById('torch-toggle');
  if (torchButton) torchButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 3 11.2V16H9v-1.8A6 6 0 0 1 12 3z"/></svg> Bật đèn';
  scanCenter.style.display = 'block';
}

function decodeCheckinCanvas() {
  const context = checkinCanvas.getContext('2d');
  const image = context.getImageData(0, 0, checkinCanvas.width, checkinCanvas.height);
  const code = jsQR(image.data, image.width, image.height);
  return code && code.data ? code.data : '';
}

function showScanMode(mode) {
  scanMode = mode === 'departure' || mode === 'arrival' ? mode : '';
  checkinPanel.dataset.mode = scanMode || 'idle';
}

function maskDocument(value) {
  const text = String(value || '');
  if (text.length <= 4) return text || '••••';
  return `${'•'.repeat(Math.max(4, text.length - 4))}${text.slice(-4)}`;
}

function displayDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : (value || '');
}

function displayBirth(value) {
  return displayDay(value);
}

function displayStay(label) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(String(label || ''));
  return match ? `${match[4]} • ${match[3]}/${match[2]}/${match[1]}` : (label || 'Chưa ghi nhận');
}

function showCheckinGuest(guest, mode) {
  const leaving = scanMode === 'departure';
  const docLabel = guest.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD';
  let banner = '';
  let action = '';
  if (mode === 'success' && !leaving) {
    banner = `<div class="scan-success"><span class="mark">✓</span><div><strong>Check-in thành công</strong><small>${displayStay(guest.arrivalLabel)}</small></div></div><p class="checkin-thanks">Xin cảm ơn</p>`;
  } else if (mode === 'success' && leaving) {
    banner = `<div class="scan-success"><span class="mark">✓</span><div><strong>Check-out thành công</strong><small>${displayStay(guest.departureLabel)}</small></div></div>`;
  } else if (mode === 'already' && guest.departureLabel) {
    action = `<p>Khách đã có giờ vào và giờ ra. Giờ vào ${displayStay(guest.arrivalLabel)}. Giờ ra ${displayStay(guest.departureLabel)}. Không ghi đè.</p>`;
  } else if (leaving) {
    action = '<p class="pending-note">Chưa ghi giờ ra. Giờ ra chỉ được lưu khi bấm xác nhận.</p><button id="checkin-save" type="button" class="primary">Xác nhận rời đảo</button>';
  } else {
    action = '<p class="pending-note">Chưa ghi giờ vào. Giờ vào chỉ được lưu khi bấm xác nhận.</p><button id="checkin-save" type="button" class="primary">Xác nhận lên đảo</button>';
  }
  checkinGuest.classList.remove('hidden');
  checkinGuest.innerHTML = `
    ${banner}
    <div class="guest-line">
      <img alt="" src="${guest.frontUrl}" />
      <div>
        <h3>${guest.fullName || ''}</h3>
        <p>${docLabel}: ${maskDocument(guest.idNumber)}</p>
        <p>Ngày sinh: ${displayBirth(guest.dateOfBirth)}</p>
      </div>
    </div>
    <div class="stay-grid">
      <div><small>Dự kiến đến</small><b>${displayDay(guest.arrival)}</b></div>
      <div><small>Dự kiến rời</small><b>${displayDay(guest.departure)}</b></div>
      <div><small>Giờ vào đảo</small><b>${guest.arrivalLabel ? displayStay(guest.arrivalLabel) : 'Chưa ghi nhận'}</b></div>
      <div><small>Giờ ra đảo</small><b>${guest.departureLabel ? displayStay(guest.departureLabel) : 'Chưa ghi nhận'}</b></div>
    </div>
    ${action}
  `;
  const photo = checkinGuest.querySelector('img');
  photo.addEventListener('error', () => photo.remove());
  scanNext.classList.remove('hidden');
  checkinGuest.scrollIntoView({ block: 'nearest' });
}

async function lookupCheckinQr(qr) {
  pendingQr = qr;
  checkinGuest.classList.add('hidden');
  scanNext.classList.add('hidden');
  checkinStatus.textContent = 'Đang đối chiếu mã với khai báo đã lưu...';
  let response;
  try {
    response = await api('/api/bien-phong/check-in/lookup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ qr }),
    });
  } catch (error) {
    if (String(error.message) === 'login') return;
    checkinStatus.textContent = 'Không kết nối được máy chủ quản lý. Chưa đối chiếu được mã.';
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok && data.household) {
    const household = data.household;
    pendingQr = '';
    showScanMode('');
    checkinGuest.classList.remove('hidden');
    checkinGuest.innerHTML = `
      <div class="guest-line">
        <div>
          <h3>${household.fullName || ''}</h3>
          <p>Thẻ chủ hộ · ${household.id || ''}</p>
          <p>Ngày sinh: ${household.dateOfBirth || ''}</p>
          <p>Giới tính: ${household.gender || ''}</p>
          <p>Địa chỉ: ${household.village || ''}</p>
        </div>
      </div>
      <p class="pending-note">Mã QR chủ hộ cố định. Không ghi giờ vào hay giờ ra, và không tính là tờ khai báo du khách.</p>`;
    scanNext.classList.remove('hidden');
    checkinStatus.textContent = `Đã nhận diện chủ hộ ${household.fullName || ''} (${household.id || ''}). Không ghi giờ vào hay giờ ra.`;
    return;
  }
  if (!response.ok || !data.guest) {
    checkinStatus.textContent = data.error === 'household-not-found'
      ? 'Không tìm thấy chủ hộ khớp với mã này. Không ghi giờ vào hay giờ ra.'
      : data.error === 'not-declaration'
      ? 'Mã này không phải tờ khai báo CÙ LAO XANH ONE. Không ghi giờ vào hay giờ ra.'
      : 'Không tìm thấy khai báo khớp với mã này. Không ghi giờ vào hay giờ ra.';
    pendingQr = '';
    return;
  }
  const guest = data.guest;
  if (guest.departureLabel) {
    showScanMode('');
    showCheckinGuest(guest, 'already');
    checkinStatus.textContent = `Khách đã có giờ vào và giờ ra. Giờ vào ${guest.arrivalLabel}, giờ ra ${guest.departureLabel} (giờ Việt Nam). Không ghi đè.`;
    return;
  }
  const decided = guest.arrivalLabel ? 'departure' : 'arrival';
  showScanMode(decided);
  showCheckinGuest(guest, 'preview');
  checkinStatus.textContent = decided === 'departure'
    ? 'Đã đối chiếu khai báo. Lần quét này là rời đảo. Chưa ghi giờ ra. Kiểm tra thông tin rồi bấm Xác nhận rời đảo.'
    : 'Đã đối chiếu khai báo. Lần quét này là vào đảo. Chưa ghi giờ vào. Kiểm tra thông tin rồi bấm Xác nhận lên đảo.';
}

let savingStay = false;

async function saveCheckin() {
  if (savingStay || !pendingQr) return;
  savingStay = true;
  const leaving = scanMode === 'departure';
  const saveButton = document.getElementById('checkin-save');
  if (saveButton) saveButton.disabled = true;
  checkinStatus.textContent = leaving ? 'Đang ghi giờ ra...' : 'Đang ghi giờ vào...';
  let response;
  try {
    response = await fetch('/api/bien-phong/check-in', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ qr: pendingQr, mode: scanMode }),
    });
  } catch (_) {
    checkinStatus.textContent = leaving
      ? 'Chưa lưu được giờ ra. Máy chủ quản lý không xác nhận.'
      : 'Chưa lưu được giờ vào. Máy chủ quản lý không xác nhận.';
    savingStay = false;
    if (saveButton) saveButton.disabled = false;
    return;
  }
  if (response.status === 401 || response.status === 403) {
    savingStay = false;
    show(false);
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (data.error === 'not-arrived') {
    checkinStatus.textContent = 'Khách chưa check-in. Chưa ghi giờ ra.';
    if (data.guest) showCheckinGuest(data.guest, 'blocked');
    savingStay = false;
    return;
  }
  const recorded = leaving ? data.departureLabel : data.checkedInLabel;
  if (!response.ok || data.stored !== true || !recorded) {
    checkinStatus.textContent = leaving
      ? 'Chưa lưu được giờ ra. Máy chủ quản lý không xác nhận.'
      : 'Chưa lưu được giờ vào. Máy chủ quản lý không xác nhận.';
    savingStay = false;
    if (saveButton) saveButton.disabled = false;
    return;
  }
  if (data.alreadyRecorded) {
    checkinStatus.textContent = leaving
      ? `Khách đã check-out lúc ${recorded} (giờ Việt Nam). Không ghi lại giờ ra.`
      : `Khách đã check-in lúc ${recorded} (giờ Việt Nam). Giờ vào được giữ nguyên.`;
    if (data.guest) showCheckinGuest(data.guest, 'already');
  } else if (leaving) {
    checkinStatus.textContent = `Đã check-out. Giờ ra đảo: ${recorded} (giờ Việt Nam).`;
    if (data.guest) showCheckinGuest(data.guest, 'success');
  } else {
    checkinStatus.textContent = `Xin cảm ơn. Đã check-in. Giờ vào đảo: ${recorded} (giờ Việt Nam).`;
    if (data.guest) showCheckinGuest(data.guest, 'success');
    speakCheckinThanks();
  }
  savingStay = false;
  await loadPeriod();
  await loadDashboard();
}

// Fallback jsQR on the guide-box crop at native resolution.
function decodeGuideCrop(roi) {
  const vw = checkinVideo.videoWidth;
  const vh = checkinVideo.videoHeight;
  let sx = 0, sy = 0, sw = vw, sh = vh;
  if (roi) {
    sx = Math.max(0, Math.floor(roi[0]));
    sy = Math.max(0, Math.floor(roi[1]));
    sw = Math.max(1, Math.min(vw - sx, Math.ceil(roi[2])));
    sh = Math.max(1, Math.min(vh - sy, Math.ceil(roi[3])));
  }
  checkinCanvas.width = sw;
  checkinCanvas.height = sh;
  checkinCanvas.getContext('2d').drawImage(checkinVideo, sx, sy, sw, sh, 0, 0, sw, sh);
  return decodeCheckinCanvas();
}

async function readLiveFrame() {
  const roi = guideRoi();
  if (strongDecoderReady()) {
    const text = await window.clxQr.scanVideo(checkinVideo, roi);
    if (text) return text;
    // The strong decoder is loaded; keep attempts frequent instead of
    // adding a slow jsQR pass on every failed frame.
    return '';
  }
  return decodeGuideCrop(roi) || '';
}

async function scanCheckinFrame() {
  if (!checkinStream) return;
  const generation = scanGeneration;
  if (!scanBusy && checkinVideo.readyState >= 2 && checkinVideo.videoWidth) {
    scanBusy = true;
    let qr = '';
    try {
      qr = await readLiveFrame();
    } catch (_) {
      qr = '';
    }
    scanBusy = false;
    if (generation !== scanGeneration || !checkinStream) return;
    if (qr) {
      stopCheckinCamera();
      lookupCheckinQr(qr);
      return;
    }
  }
  if (generation !== scanGeneration || !checkinStream) return;
  checkinFrame = requestAnimationFrame(scanCheckinFrame);
}

async function openCheckinCamera() {
  const high = (width, height) => ({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: width },
      height: { ideal: height },
    },
    audio: false,
  });
  const attempts = [
    high(3840, 2160),
    high(1920, 1080),
    high(1280, 720),
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ];
  let lastError = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('camera');
}

function prepareScan() {
  showScanMode('');
  unlockCheckinSpeech();
  checkinGuest.classList.add('hidden');
  scanNext.classList.add('hidden');
  pendingQr = '';
  document.getElementById('manual-code').value = '';
  stopCheckinCamera();
  checkinStatus.textContent = 'Đưa mã QR vào khung quét. Giờ vào hoặc giờ ra chỉ được ghi sau khi xác nhận.';
  startCamera();
}

async function startCamera() {
  if (checkinStream) return;
  unlockCheckinSpeech();
  try {
    checkinVideo.setAttribute('playsinline', 'true');
    checkinVideo.setAttribute('webkit-playsinline', 'true');
    checkinVideo.muted = true;
    checkinStream = await openCheckinCamera();
    checkinVideo.srcObject = checkinStream;
    await checkinVideo.play();
    await preferContinuousFocus();
    setupScanControls();
    if (window.clxQr) window.clxQr.warmUp();
    scanCenter.style.display = 'none';
    scanCheckinFrame();
    checkinStatus.textContent = 'Đưa mã QR vào khung quét.';
  } catch (_) {
    checkinStatus.textContent = 'Không mở được camera. Hãy chọn ảnh QR hoặc nhập mã.';
  }
}

async function toggleTorch() {
  if (!checkinStream) {
    checkinStatus.textContent = 'Camera chưa mở. Không bật được đèn.';
    return;
  }
  const track = cameraTrack();
  const capabilities = trackCapabilities();
  if (!capabilities || !capabilities.torch) {
    checkinStatus.textContent = 'Thiết bị này không bật được đèn khi quét.';
    return;
  }
  torchOn = !torchOn;
  try {
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    document.getElementById('torch-toggle').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 3 11.2V16H9v-1.8A6 6 0 0 1 12 3z"/></svg> ${torchOn ? 'Tắt đèn' : 'Bật đèn'}`;
  } catch (_) {
    torchOn = false;
    checkinStatus.textContent = 'Không bật được đèn trên camera này.';
  }
}


async function preferContinuousFocus() {
  const track = cameraTrack();
  if (!track || !track.applyConstraints) return;
  const modes = trackCapabilities().focusMode;
  if (!Array.isArray(modes) || !modes.includes('continuous')) return;
  try {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
  } catch (_) {}
}

function resetScanControls() {
  const torchButton = document.getElementById('torch-toggle');
  const zoomRow = document.getElementById('scan-zoom-row');
  if (torchButton) torchButton.classList.add('hidden');
  if (zoomRow) zoomRow.classList.add('hidden');
  zoomSteps = [];
  zoomIndex = 0;
}

// Torch button and zoom slider appear only when this camera supports them.
function setupScanControls() {
  resetScanControls();
  const caps = trackCapabilities();
  const torchButton = document.getElementById('torch-toggle');
  if (torchButton && caps.torch) torchButton.classList.remove('hidden');
  const zoom = caps.zoom;
  const zoomRow = document.getElementById('scan-zoom-row');
  const slider = document.getElementById('scan-zoom');
  if (!zoom || typeof zoom.max !== 'number' || typeof zoom.min !== 'number' || zoom.max <= zoom.min || !zoomRow || !slider) return;
  const step = zoom.step && zoom.step > 0 ? zoom.step : 0.1;
  slider.min = String(zoom.min);
  slider.max = String(zoom.max);
  slider.step = String(step);
  const settings = cameraTrack().getSettings ? cameraTrack().getSettings() : {};
  const current = typeof settings.zoom === 'number' ? settings.zoom : zoom.min;
  slider.value = String(current);
  zoomSteps = [zoom.min, Math.min(zoom.max, Math.max(zoom.min, 2)), Math.min(zoom.max, Math.max(zoom.min, 3))].filter((v, i, all) => all.indexOf(v) === i);
  zoomIndex = 0;
  zoomRow.classList.remove('hidden');
}

async function applyZoom(value) {
  const track = cameraTrack();
  const slider = document.getElementById('scan-zoom');
  if (!track || !zoomSteps.length) return;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const next = Math.max(min, Math.min(max, value));
  try {
    await track.applyConstraints({ advanced: [{ zoom: next }] });
    slider.value = String(next);
  } catch (_) {}
}

document.getElementById('scan-zoom').addEventListener('input', (event) => {
  applyZoom(Number(event.target.value));
});
checkinVideo.addEventListener('click', () => {
  if (!checkinStream || !zoomSteps.length) return;
  zoomIndex = (zoomIndex + 1) % zoomSteps.length;
  applyZoom(zoomSteps[zoomIndex]);
});
document.getElementById('scan-back').addEventListener('click', () => showTab('home'));
document.getElementById('scan-close').addEventListener('click', () => showTab('home'));
document.getElementById('scan-next').addEventListener('click', () => prepareScan());
document.getElementById('torch-toggle').addEventListener('click', () => toggleTorch());
document.getElementById('manual-lookup').addEventListener('click', () => {
  const code = document.getElementById('manual-code').value.trim();
  if (!code) {
    checkinStatus.textContent = 'Hãy nhập mã khai báo.';
    return;
  }
  unlockCheckinSpeech();
  stopCheckinCamera();
  lookupCheckinQr(code);
});
document.getElementById('manual-code').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    document.getElementById('manual-lookup').click();
  }
});
document.getElementById('checkin-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  unlockCheckinSpeech();
  stopCheckinCamera();
  let qr = '';
  if (window.clxQr) {
    try {
      qr = (await window.clxQr.decodeImage(new Uint8Array(await file.arrayBuffer()))) || '';
    } catch (_) {
      qr = '';
    }
  }
  if (!qr) {
    try {
      const bitmap = await createImageBitmap(file);
      checkinCanvas.width = bitmap.width;
      checkinCanvas.height = bitmap.height;
      checkinCanvas.getContext('2d').drawImage(bitmap, 0, 0);
      qr = decodeCheckinCanvas();
    } catch (_) {
      checkinStatus.textContent = 'Không đọc được ảnh QR đã chọn.';
      return;
    }
  }
  if (!qr) {
    checkinStatus.textContent = 'Không đọc được mã QR từ ảnh đã chọn.';
    return;
  }
  await lookupCheckinQr(qr);
});
checkinGuest.addEventListener('click', (event) => {
  if (event.target.id === 'checkin-save') {
    unlockCheckinSpeech();
    saveCheckin();
  }
});
document.getElementById('departure-list').addEventListener('submit', async (event) => {
  const form = event.target.closest('.departure-form');
  if (!form) return;
  event.preventDefault();
  const status = form.querySelector('.departure-status');
  status.hidden = false;
  status.textContent = 'Đang ghi giờ ra...';
  let response;
  try {
    response = await fetch('/api/bien-phong/departure', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: form.dataset.id,
        day: form.elements.day.value,
        time: form.elements.time.value,
      }),
    });
  } catch (_) {
    status.textContent = 'Chưa lưu được giờ ra. Máy chủ quản lý không xác nhận.';
    return;
  }
  if (response.status === 401 || response.status === 403) {
    show(false);
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.stored !== true || !data.departureLabel) {
    const message = {
      'not-arrived': 'Khách chưa check-in. Chưa ghi giờ ra.',
      'already-departed': 'Khai báo này đã có giờ ra. Không ghi đè.',
      'bad-time': 'Ngày giờ ra không hợp lệ.',
      'before-arrival': 'Giờ ra không được trước giờ vào.',
      'future-time': 'Giờ ra không được ở tương lai.',
    }[data.error] || 'Chưa lưu được giờ ra. Máy chủ quản lý không xác nhận.';
    status.textContent = message;
    return;
  }
  status.textContent = `Đã ghi giờ ra ${data.departureLabel} (giờ Việt Nam, biên phòng ghi).`;
  await loadPeriod();
  await loadDashboard();
});

// ---- Household submissions (review): stay declarations and photo reports ----
function hhEscape(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function hhDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : hhEscape(day);
}
function hhEmpty(box, text) {
  box.innerHTML = `<p class="small">${text}</p>`;
}
async function loadHouseholdInfo() {
  if (window.bpHouseholdLive) return window.bpHouseholdLive.poll();
  const staysBox = document.getElementById('household-stays');
  const staysRes = await api('/api/bien-phong/household-stays');
  const stays = (await staysRes.json()).rows || [];
  if (!stays.length) hhEmpty(staysBox, 'Chưa có khai báo lưu trú từ chủ hộ.');
  else staysBox.innerHTML = stays.map((row) => `<article class="household-item">
      <strong>${hhEscape(row.fullName)}</strong>
      <div class="small">Chủ hộ: ${hhEscape(row.householdName)} · ${hhEscape(row.householdId)}${row.householdVillage ? ' · ' + hhEscape(row.householdVillage) : ''}</div>
      <div>${row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD'}: ${hhEscape(row.idNumber)}${row.nationality && row.documentType === 'passport' ? ' · ' + hhEscape(row.nationality) : ''}</div>
      <div>Ngày sinh: ${hhDay(row.dateOfBirth)} · ${hhEscape(row.gender)} · ĐT: ${hhEscape(row.phone)}</div>
      <div>Lưu trú: ${hhDay(row.arrival)} – ${hhDay(row.departure)} (${hhEscape(row.stayDays)} ngày)${row.relation ? ' · Quan hệ: ' + hhEscape(row.relation) : ''}</div>
      ${row.note ? `<div>Ghi chú: ${hhEscape(row.note)}</div>` : ''}
      <div class="small">Gửi lúc ${hhEscape(formatTime(row.submittedAt))}</div>
    </article>`).join('');
}
