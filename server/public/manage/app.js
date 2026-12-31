const loginView = document.getElementById('login');
const appView = document.getElementById('app');
const periodSelect = document.getElementById('period');

function show(loggedIn) {
  loginView.classList.toggle('hidden', loggedIn);
  appView.classList.toggle('hidden', !loggedIn);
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

function chips(title, map) {
  const entries = Object.entries(map || {});
  const body = entries.length
    ? entries.map(([key, value]) => `<span class="chip">${key}: ${value}</span>`).join('')
    : '<span class="chip">Không có</span>';
  return `<div><h2>${title}</h2><div class="chips">${body}</div></div>`;
}

function syncFilterFields() {
  const kind = periodSelect.value;
  const fields = {
    day: kind === 'day',
    from: kind === 'range',
    to: kind === 'range',
    week: kind === 'week',
    month: kind === 'month',
    year: kind === 'year',
  };
  for (const [name, visible] of Object.entries(fields)) {
    document.getElementById(`${name}-field`).classList.toggle('hidden', !visible);
  }
}

function currentQuery() {
  const kind = periodSelect.value;
  const query = new URLSearchParams({ period: kind });
  if (kind === 'day') query.set('day', document.getElementById('day').value);
  if (kind === 'range') {
    query.set('from', document.getElementById('from').value);
    query.set('to', document.getElementById('to').value);
  }
  if (kind === 'week') query.set('week', document.getElementById('week').value);
  if (kind === 'month') query.set('month', document.getElementById('month').value);
  if (kind === 'year') query.set('year', document.getElementById('year').value);
  return query;
}

function chartBlock(chart, counts) {
  const max = Math.max(1, ...chart.points.map((point) => point.total));
  const cols = chart.points.map((point) => {
    const realH = Math.round((point.real / max) * 140);
    const sampleH = Math.round((point.sample / max) * 140);
    return `<div class="chart-col" title="${point.key}: thật ${point.real}, mẫu ${point.sample}">
      <b>${point.total}</b>
      <div class="chart-bars">
        <i class="real" style="height:${realH}px"></i>
        <i class="sample" style="height:${sampleH}px"></i>
      </div>
      <span>${point.label}</span>
    </div>`;
  }).join('');
  return `
    <div class="chart-block">
      <h2>${chart.title}</h2>
      <p>Chỉ đếm khai báo đã lưu. Cột vàng là dòng mẫu, không phải khách thật. Kỳ không có khai báo vẫn ghi 0. Không có số ước tính.</p>
      <div class="chart-legend">
        <span><i class="swatch real"></i>Khai báo thật: ${counts.real}</span>
        <span><i class="swatch sample"></i>Dòng mẫu: ${counts.sample}</span>
      </div>
      <div class="chart-plot">${cols}</div>
    </div>
  `;
}

function renderCharts(charts, counts) {
  const blocks = [charts.day, charts.month, charts.year].map((chart) => chartBlock(chart, counts));
  document.getElementById('chart').innerHTML = blocks.join('');
}

function renderStats(data) {
  const related = (data.related || []).map((item) =>
    `<div>${item.label}: đã lưu ${item.total}, thật ${item.real}, mẫu ${item.sample}</div>`
  ).join('');
  document.getElementById('stats').innerHTML = [
    `<div><h2>${data.period.label}</h2><p>Khai báo đã lưu: ${data.counts.total}. Khai báo thật: ${data.counts.real}. Dòng mẫu, không phải khách thật: ${data.counts.sample}. Độ tuổi tính từ ngày sinh.</p></div>`,
    `<div><h2>Thống kê theo ngày, tuần, tháng, năm</h2><div class="related">${related}</div></div>`,
    chips('Loại khách', data.stats.types),
    chips('Giới tính', data.stats.gender),
    chips('Nhóm tuổi tính từ ngày sinh', data.stats.ages),
    chips('Đến từ tỉnh/thành', data.stats.provinces),
    chips('Quốc tịch khách nước ngoài', data.stats.nationalities),
  ].join('');
}

function stayText(row) {
  const arrival = row.arrivalLabel
    ? `${row.arrivalLabel} (giờ Việt Nam)`
    : 'Chưa ghi giờ vào';
  let departure = 'Chưa ghi giờ ra';
  if (row.departureLabel) {
    departure = row.departureSource === 'bien-phong'
      ? `${row.departureLabel} (giờ Việt Nam, biên phòng ghi)`
      : `${row.departureLabel} (giờ Việt Nam)`;
  }
  return `Giờ vào đảo: ${arrival}<br />Giờ ra đảo: ${departure}`;
}

function renderList(rows) {
  const list = document.getElementById('list');
  if (!rows.length) {
    list.innerHTML = '<article><p>Chưa có khai báo trong kỳ này.</p></article>';
    return;
  }
  list.innerHTML = rows.map((row) => {
    const sample = String(row.fullName || '').startsWith('MẪU')
      ? '<div class="sample">Dữ liệu mẫu để xem giao diện, không phải khách thật.</div>'
      : '';
    const cccd = row.documentType === 'passport' ? '' : (row.idNumber || '');
    const passport = row.documentType === 'passport' ? (row.idNumber || '') : '';
    const origin = row.documentType === 'passport'
      ? `Quốc tịch: ${row.nationality || ''}`
      : `Đến từ: ${row.province || ''}`;
    const back = row.backUrl ? `<img alt="" src="${row.backUrl}" />` : '';
    return `<article>
      ${sample}
      <h2>${row.fullName}</h2>
      <div class="meta">
        Mã khai báo: ${row.id || ''}<br />
        ${formatTime(row.savedAt)}<br />
        Số CCCD: ${cccd || 'không có'}<br />
        ${passport ? `Số hộ chiếu: ${passport}<br />` : ''}
        Ngày sinh: ${row.dateOfBirth || ''}<br />
        ${row.gender || ''} · ${row.age ?? 'Chưa rõ'} tuổi, tính từ ngày sinh · ${origin}<br />
        ${row.phone} · ${row.address}<br />
        Đến ${row.arrival} · Rời ${row.departure} · ${row.stayDays} ngày<br />
        ${stayText(row)}
      </div>
      <div class="photos"><img alt="" src="${row.frontUrl}" />${back}</div>
    </article>`;
  }).join('');
}

function renderForecast(payload) {
  const forecast = payload.forecast;
  const max = Math.max(...forecast.seasonal.map((item) => item.amount));
  const bars = forecast.seasonal.map((item) => {
    const width = Math.round((item.amount / max) * 100);
    return `<div class="bar"><span>${item.label}: ${item.value}</span><i style="width:${width}%"></i><span class="source">${item.note} Nguồn: ${item.source}, ${item.year}</span></div>`;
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
    <div><h2>Dự báo khách theo mùa tại Quy Nhơn</h2><p>${forecast.forecastNote}</p></div>
    <div><h2>Khách theo mùa đã công bố</h2><p>${forecast.note}</p>${bars}</div>
    <div><h2>Diễn biến mùa</h2>${pattern}</div>
    <div><h2>Số liệu đã công bố khác</h2>${published}</div>
    <div><h2>Khai báo trên đảo</h2><p>${payload.declarations.note}</p><div class="chips">${declared}</div></div>
  `;
}

async function loadPeriod() {
  const error = document.getElementById('filter-error');
  error.hidden = true;
  const query = currentQuery().toString();
  const response = await api(`/api/manage/declarations?${query}`);
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  const data = await response.json();
  renderCharts(data.charts, data.counts);
  renderStats(data);
  renderList(data.rows);
  const forecastResponse = await api(`/api/manage/forecast?${query}`);
  renderForecast(await forecastResponse.json());
  document.getElementById('excel').href = `/api/manage/export.xlsx?${query}`;
  document.getElementById('pdf').href = `/api/manage/export.pdf?${query}`;
}

async function loadApp() {
  const response = await api('/api/manage/days');
  const data = await response.json();
  const today = data.today;
  document.getElementById('day').value = today;
  document.getElementById('from').value = today;
  document.getElementById('to').value = today;
  document.getElementById('month').value = today.slice(0, 7);
  document.getElementById('year').value = today.slice(0, 4);
  const weekDate = new Date(`${today}T00:00:00Z`);
  const dayNum = weekDate.getUTCDay() || 7;
  weekDate.setUTCDate(weekDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(weekDate.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((weekDate - yearStart) / 86400000) + 1) / 7);
  document.getElementById('week').value = `${weekDate.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  syncFilterFields();
  await loadPeriod();
  show(true);
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('login-error');
  error.hidden = true;
  const response = await fetch('/api/manage/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: document.getElementById('password').value }),
  });
  document.getElementById('password').value = '';
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  await loadApp();
});

const themeButton = document.getElementById('theme');
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = theme === 'light' ? 'Tối' : 'Sáng';
  localStorage.setItem('clx_manage_theme', theme);
}
applyTheme(localStorage.getItem('clx_manage_theme') || 'dark');
themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});

document.getElementById('logout').addEventListener('click', async () => {
  await fetch('/api/manage/logout', { method: 'POST', credentials: 'same-origin' });
  show(false);
});

periodSelect.addEventListener('change', () => {
  syncFilterFields();
  loadPeriod();
});
document.getElementById('apply').addEventListener('click', () => loadPeriod());
for (const id of ['day', 'from', 'to', 'week', 'month', 'year']) {
  document.getElementById(id).addEventListener('change', () => loadPeriod());
}

fetch('/api/manage/session', { credentials: 'same-origin' })
  .then((response) => (response.ok ? loadApp() : show(false)))
  .catch(() => show(false));

// ---- Household submissions (review): stay declarations and photo reports ----
function hhEscape(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function hhDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : hhEscape(day);
}
function hhWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return hhEscape(iso);
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}
async function loadHouseholdInfo() {
  const staysBox = document.getElementById('household-stays');
  const reportsBox = document.getElementById('household-reports');
  if (!staysBox || !reportsBox) return;
  const [staysRes, reportsRes] = await Promise.all([
    fetch('/api/manage/household-stays', { credentials: 'same-origin' }),
    fetch('/api/manage/household-reports', { credentials: 'same-origin' }),
  ]);
  if (!staysRes.ok || !reportsRes.ok) return;
  const stays = (await staysRes.json()).rows || [];
  const reports = (await reportsRes.json()).rows || [];
  staysBox.innerHTML = stays.length ? stays.map((row) => `<article class="household-item">
      <strong>${hhEscape(row.fullName)}</strong>
      <div>Chủ hộ: ${hhEscape(row.householdName)} · ${hhEscape(row.householdId)}${row.householdVillage ? ' · ' + hhEscape(row.householdVillage) : ''}</div>
      <div>${row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD'}: ${hhEscape(row.idNumber)} · Ngày sinh: ${hhDay(row.dateOfBirth)} · ${hhEscape(row.gender)} · ĐT: ${hhEscape(row.phone)}</div>
      <div>Lưu trú: ${hhDay(row.arrival)} – ${hhDay(row.departure)} (${hhEscape(row.stayDays)} ngày)${row.relation ? ' · Quan hệ: ' + hhEscape(row.relation) : ''}</div>
      ${row.note ? `<div>Ghi chú: ${hhEscape(row.note)}</div>` : ''}
      <div>Gửi lúc ${hhWhen(row.submittedAt)}</div>
    </article>`).join('') : '<p>Chưa có khai báo lưu trú từ chủ hộ.</p>';
  reportsBox.innerHTML = reports.length ? reports.map((row) => `<article class="household-item">
      <strong>${hhEscape(row.category)}</strong>
      <div>Chủ hộ: ${hhEscape(row.householdName)} · ${hhEscape(row.householdId)}${row.householdVillage ? ' · ' + hhEscape(row.householdVillage) : ''}</div>
      ${row.location ? `<div>Địa điểm: ${hhEscape(row.location)}</div>` : ''}
      ${row.note ? `<div>Nội dung: ${hhEscape(row.note)}</div>` : ''}
      <div class="household-photos">${(row.photoUrls || []).map((url) => `<a href="${hhEscape(url)}" target="_blank" rel="noopener"><img src="${hhEscape(url)}" alt="Hình ảnh phản ánh" /></a>`).join('')}</div>
      <div>Gửi lúc ${hhWhen(row.submittedAt)}</div>
    </article>`).join('') : '<p>Chưa có phản ánh từ chủ hộ.</p>';
}
loadHouseholdInfo().catch(() => {});
document.getElementById('login-form')?.addEventListener('submit', () => setTimeout(() => loadHouseholdInfo().catch(() => {}), 1200));
