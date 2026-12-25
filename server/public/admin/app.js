const loginView = document.getElementById('login');
const appView = document.getElementById('app');
const periodSelect = document.getElementById('period');

function show(loggedIn) {
  loginView.classList.toggle('hidden', loggedIn);
  appView.classList.toggle('hidden', !loggedIn);
}

async function api(path, options) {
  const response = await fetch(path, { credentials: 'same-origin', ...options });
  if (response.status === 401 || response.status === 403) {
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
  const max = Math.max(1, ...chart.points.map((point) => point.real));
  const cols = chart.points.map((point) => {
    const realH = Math.round((point.real / max) * 140);
    return `<div class="chart-col" title="${point.key}: ${point.real}">
      <b>${point.real}</b>
      <div class="chart-bars">
        <i class="real" style="height:${realH}px"></i>
      </div>
      <span>${point.label}</span>
    </div>`;
  }).join('');
  return `
    <div class="chart-block">
      <h2>${chart.title}</h2>
      <p>Chỉ đếm khai báo đã lưu của khách. Kỳ không có khai báo vẫn ghi 0. Không có số ước tính.</p>
      <div class="chart-legend">
        <span><i class="swatch real"></i>Khai báo: ${counts.real}</span>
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
    `<div>${item.label}: ${item.real}</div>`
  ).join('');
  document.getElementById('stats').innerHTML = [
    `<div><h2>${data.period.label}</h2><p>Khai báo đã lưu: ${data.counts.real}. Độ tuổi tính từ ngày sinh.</p></div>`,
    `<div><h2>Thống kê theo ngày, tuần, tháng, năm</h2><div class="related">${related}</div></div>`,
    chips('Loại khách', data.stats.types),
    chips('Giới tính', data.stats.gender),
    chips('Nhóm tuổi tính từ ngày sinh', data.stats.ages),
    chips('Đến từ tỉnh/thành', data.stats.provinces),
    chips('Quốc tịch khách nước ngoài', data.stats.nationalities),
  ].join('');
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderList(rows) {
  const list = document.getElementById('list');
  if (!rows.length) {
    list.innerHTML = '<article><p>Chưa có khai báo trong kỳ này.</p></article>';
    return;
  }
  list.innerHTML = rows.map((row) => {
    const cccd = row.documentType === 'passport' ? '' : (row.idNumber || '');
    const passport = row.documentType === 'passport' ? (row.idNumber || '') : '';
    const origin = row.documentType === 'passport'
      ? `Quốc tịch: ${row.nationality || ''}`
      : `Đến từ: ${row.province || ''}`;
    const back = row.backUrl ? `<img alt="" src="${row.backUrl}" />` : '';
    return `<article data-id="${escapeHtml(row.id)}">
      <h2>${escapeHtml(row.fullName)}</h2>
      <div class="meta">
        ${formatTime(row.savedAt)}<br />
        Số CCCD: ${escapeHtml(cccd) || 'không có'}<br />
        ${passport ? `Số hộ chiếu: ${escapeHtml(passport)}<br />` : ''}
        Ngày sinh: ${escapeHtml(row.dateOfBirth)}<br />
        ${escapeHtml(row.gender)} · ${row.age ?? 'Chưa rõ'} tuổi, tính từ ngày sinh · ${escapeHtml(origin)}<br />
        ${escapeHtml(row.phone)} · ${escapeHtml(row.address)}<br />
        Đến ${escapeHtml(row.arrival)} · Rời ${escapeHtml(row.departure)} · ${row.stayDays} ngày<br />
        Giờ vào đảo: ${row.arrivalLabel ? `${escapeHtml(row.arrivalLabel)} (giờ Việt Nam)` : 'Chưa ghi giờ vào'}<br />
        Giờ ra đảo: ${row.departureLabel ? `${escapeHtml(row.departureLabel)} (giờ Việt Nam${row.departureSource === 'bien-phong' ? ', biên phòng ghi' : ''})` : 'Chưa ghi giờ ra'}
      </div>
      <div class="photos"><img alt="" src="${row.frontUrl}" />${back}</div>
      <div class="row-actions">
        <button type="button" data-edit="${escapeHtml(row.id)}">Sửa</button>
        <button type="button" class="danger" data-delete="${escapeHtml(row.id)}">Xóa</button>
      </div>
      <form class="edit-form hidden" data-form="${escapeHtml(row.id)}">
        <label>Họ và tên<input name="fullName" value="${escapeHtml(row.fullName)}" /></label>
        <label>Số giấy tờ<input name="idNumber" value="${escapeHtml(row.idNumber)}" /></label>
        <div class="pair">
          <label>Ngày sinh<input name="dateOfBirth" type="date" value="${escapeHtml(row.dateOfBirth)}" /></label>
          <label>Giới tính
            <select name="gender">
              <option value="Nam"${row.gender === 'Nam' ? ' selected' : ''}>Nam</option>
              <option value="Nữ"${row.gender === 'Nữ' ? ' selected' : ''}>Nữ</option>
            </select>
          </label>
        </div>
        <label>Số điện thoại<input name="phone" value="${escapeHtml(row.phone)}" /></label>
        <label>Địa chỉ<input name="address" value="${escapeHtml(row.address)}" /></label>
        <label>Tỉnh/thành<input name="province" value="${escapeHtml(row.province)}" /></label>
        <label>Quốc tịch<input name="nationality" value="${escapeHtml(row.nationality)}" /></label>
        <div class="pair">
          <label>Ngày đến<input name="arrival" type="date" value="${escapeHtml(row.arrival)}" /></label>
          <label>Ngày rời<input name="departure" type="date" value="${escapeHtml(row.departure)}" /></label>
        </div>
        <input type="hidden" name="documentType" value="${escapeHtml(row.documentType || 'cccd')}" />
        <div class="row-actions">
          <button type="submit">Lưu sửa</button>
        </div>
        <p class="error" hidden>Không lưu được thay đổi.</p>
      </form>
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
  const response = await api(`/api/admin/declarations?${query}`);
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  const data = await response.json();
  renderCharts(data.charts, data.counts);
  renderStats(data);
  renderList(data.rows);
  const forecastResponse = await api(`/api/admin/forecast?${query}`);
  renderForecast(await forecastResponse.json());
  document.getElementById('excel').href = `/api/admin/export.xlsx?${query}`;
  document.getElementById('pdf').href = `/api/admin/export.pdf?${query}`;
}

async function loadApp() {
  const response = await api('/api/admin/days');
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
  const response = await fetch('/api/admin/login', {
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

document.getElementById('list').addEventListener('click', async (event) => {
  const editId = event.target.getAttribute('data-edit');
  const deleteId = event.target.getAttribute('data-delete');
  if (editId) {
    const form = document.querySelector(`[data-form="${editId}"]`);
    if (form) form.classList.toggle('hidden');
    return;
  }
  if (!deleteId) return;
  if (!window.confirm('Xóa khai báo này?')) return;
  const response = await api(`/api/admin/declarations/${encodeURIComponent(deleteId)}`, { method: 'DELETE' });
  if (!response.ok) {
    window.alert('Không xóa được khai báo.');
    return;
  }
  await loadPeriod();
});

document.getElementById('list').addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const error = form.querySelector('.error');
  error.hidden = true;
  const body = Object.fromEntries(new FormData(form).entries());
  const response = await api(`/api/admin/declarations/${encodeURIComponent(form.dataset.form)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    error.hidden = false;
    return;
  }
  await loadPeriod();
});

const themeButton = document.getElementById('theme');
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = theme === 'light' ? 'Tối' : 'Sáng';
  localStorage.setItem('clx_admin_theme', theme);
}
applyTheme(localStorage.getItem('clx_admin_theme') || 'dark');
themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});

document.getElementById('logout').addEventListener('click', async () => {
  await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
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

fetch('/api/admin/session', { credentials: 'same-origin' })
  .then((response) => (response.ok ? loadApp() : show(false)))
  .catch(() => show(false));
