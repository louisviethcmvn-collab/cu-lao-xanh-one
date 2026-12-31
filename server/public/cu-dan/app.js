const loginView = document.getElementById('login');
const cardView = document.getElementById('card-view');
const passwordInput = document.getElementById('password');
const passwordToggle = document.getElementById('password-toggle');

function blockZoomGesture(event) { event.preventDefault(); }
document.addEventListener('gesturestart', blockZoomGesture, { passive: false });
document.addEventListener('gesturechange', blockZoomGesture, { passive: false });
document.addEventListener('gestureend', blockZoomGesture, { passive: false });
document.addEventListener('touchmove', (event) => {
  if (event.touches.length > 1) event.preventDefault();
}, { passive: false });

function show(loggedIn) {
  loginView.classList.toggle('hidden', loggedIn);
  cardView.classList.toggle('hidden', !loggedIn);
}

function setPasswordVisible(visible) {
  passwordInput.type = visible ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', visible ? 'true' : 'false');
  passwordToggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
}
passwordToggle.addEventListener('click', () => setPasswordVisible(passwordInput.type === 'password'));

function renderCard(card) {
  document.getElementById('card-who').textContent = [card.fullName, card.id].filter(Boolean).join(' · ');
  const stamp = Date.now();
  document.getElementById('card-front').src = '/api/cu-dan/card-front.webp?t=' + stamp;
  document.getElementById('card-back').src = '/api/cu-dan/card-back.webp?t=' + stamp;
  show(true);
}

async function loadCard() {
  const response = await fetch('/api/cu-dan/card', { credentials: 'same-origin' });
  if (!response.ok) { show(false); return; }
  const data = await response.json();
  renderCard(data.card || {});
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('login-error');
  error.hidden = true;
  const response = await fetch('/api/cu-dan/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: document.getElementById('resident-id').value,
      password: passwordInput.value,
    }),
  });
  passwordInput.value = '';
  setPasswordVisible(false);
  if (!response.ok) { error.hidden = false; return; }
  await loadCard();
});

document.getElementById('logout').addEventListener('click', async () => {
  await fetch('/api/cu-dan/logout', { method: 'POST', credentials: 'same-origin' });
  document.getElementById('resident-id').value = '';
  document.getElementById('card-front').removeAttribute('src');
  document.getElementById('card-back').removeAttribute('src');
  show(false);
});

document.getElementById('password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('password-status');
  status.hidden = false;
  const response = await fetch('/api/cu-dan/password', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      currentPassword: document.getElementById('current-password').value,
      newPassword: document.getElementById('new-password').value,
    }),
  });
  const data = await response.json().catch(() => ({}));
  document.getElementById('current-password').value = '';
  document.getElementById('new-password').value = '';
  if (!response.ok) {
    status.textContent = data.error === 'bad-password'
      ? 'Mật khẩu mới cần từ 6 đến 64 ký tự.'
      : 'Mật khẩu hiện tại không đúng.';
    return;
  }
  status.textContent = 'Đã đổi mật khẩu.';
});

fetch('/api/cu-dan/session', { credentials: 'same-origin' })
  .then((response) => (response.ok ? loadCard() : show(false)))
  .catch(() => show(false));

// ---- Household-head services: portrait, stay declaration, photo report ----
const servicePanels = ['portrait-panel', 'stay-panel', 'report-panel'];

function openPanel(id) {
  for (const panel of servicePanels) {
    document.getElementById(panel).classList.toggle('hidden', panel !== id);
  }
  document.querySelectorAll('.service').forEach((button) => {
    button.classList.toggle('active', button.dataset.panel === id);
  });
  if (id === 'stay-panel') loadStays().catch(() => {});
  if (id === 'report-panel') loadReports().catch(() => {});
  document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closePanels() {
  for (const panel of servicePanels) document.getElementById(panel).classList.add('hidden');
  document.querySelectorAll('.service').forEach((button) => button.classList.remove('active'));
}

document.querySelectorAll('.service').forEach((button) => {
  button.addEventListener('click', () => {
    const panel = document.getElementById(button.dataset.panel);
    if (panel.classList.contains('hidden')) openPanel(button.dataset.panel);
    else closePanels();
  });
});
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', closePanels));

function setStatus(id, text, isError) {
  const el = document.getElementById(id);
  el.hidden = !text;
  el.textContent = text || '';
  el.classList.toggle('error-text', Boolean(isError));
}

function formatWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function formatDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : (day || '');
}

// Resize on the phone before upload so large camera photos stay small.
function fileToJpeg(file, maxSide = 1400, quality = 0.86) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('no-file'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad-image')); };
    img.src = url;
  });
}

function refreshFront() {
  document.getElementById('card-front').src = '/api/cu-dan/card-front.webp?t=' + Date.now();
}

let portraitData = '';
document.getElementById('portrait-file').addEventListener('change', async (event) => {
  const preview = document.getElementById('portrait-preview');
  portraitData = '';
  preview.classList.add('hidden');
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    portraitData = await fileToJpeg(file, 1200, 0.9);
    preview.src = portraitData;
    preview.classList.remove('hidden');
    setStatus('portrait-status', '');
  } catch (_) {
    setStatus('portrait-status', 'Không đọc được ảnh. Hãy chọn ảnh JPG, PNG hoặc WEBP.', true);
  }
});

document.getElementById('portrait-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!portraitData) { setStatus('portrait-status', 'Hãy chọn ảnh chân dung trước.', true); return; }
  setStatus('portrait-status', 'Đang cập nhật...');
  const response = await fetch('/api/cu-dan/portrait', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ photo: portraitData }),
  });
  if (response.status === 401) { show(false); return; }
  if (!response.ok) { setStatus('portrait-status', 'Không cập nhật được ảnh. Hãy thử ảnh khác.', true); return; }
  refreshFront();
  setStatus('portrait-status', 'Đã cập nhật hình ảnh trên mặt trước thẻ.');
});

document.getElementById('stay-doc').addEventListener('change', (event) => {
  const passport = event.target.value === 'passport';
  document.getElementById('stay-id-label').textContent = passport ? 'Số hộ chiếu' : 'Số CCCD (12 số)';
  document.getElementById('stay-nationality-field').hidden = !passport;
});

const stayErrors = {
  'missing-fields': 'Vui lòng nhập họ tên, số giấy tờ và số điện thoại.',
  birth: 'Ngày sinh không hợp lệ.',
  gender: 'Vui lòng chọn giới tính.',
  dates: 'Ngày đến và ngày đi không hợp lệ (ngày đi phải từ ngày đến trở đi).',
  cccd: 'Số CCCD phải gồm 12 chữ số.',
  passport: 'Số hộ chiếu không hợp lệ.',
  nationality: 'Vui lòng nhập quốc tịch.',
};

function renderStays(rows) {
  const list = document.getElementById('stay-list');
  list.innerHTML = '';
  if (!rows.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Chưa có khai báo.';
    list.appendChild(p);
    return;
  }
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'item';
    const title = document.createElement('strong');
    title.textContent = row.fullName;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = [
      (row.documentType === 'passport' ? 'Hộ chiếu ' : 'CCCD ') + row.idNumber,
      'Sinh ' + formatDay(row.dateOfBirth),
      row.gender,
      'ĐT ' + row.phone,
      'Lưu trú ' + formatDay(row.arrival) + ' – ' + formatDay(row.departure),
      row.relation ? 'Quan hệ: ' + row.relation : '',
      'Gửi lúc ' + formatWhen(row.submittedAt),
    ].filter(Boolean).join(' · ');
    item.append(title, meta);
    list.appendChild(item);
  }
}

async function loadStays() {
  const response = await fetch('/api/cu-dan/stays', { credentials: 'same-origin' });
  if (!response.ok) return;
  const data = await response.json();
  renderStays(data.rows || []);
}

document.getElementById('stay-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus('stay-status', 'Đang gửi...');
  const response = await fetch('/api/cu-dan/stays', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      fullName: document.getElementById('stay-name').value,
      documentType: document.getElementById('stay-doc').value,
      idNumber: document.getElementById('stay-id').value,
      nationality: document.getElementById('stay-nationality').value,
      dateOfBirth: document.getElementById('stay-birth').value,
      gender: document.getElementById('stay-gender').value,
      phone: document.getElementById('stay-phone').value,
      relation: document.getElementById('stay-relation').value,
      arrival: document.getElementById('stay-arrival').value,
      departure: document.getElementById('stay-departure').value,
      note: document.getElementById('stay-note').value,
    }),
  });
  if (response.status === 401) { show(false); return; }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { setStatus('stay-status', stayErrors[data.error] || 'Không gửi được khai báo.', true); return; }
  event.target.reset();
  document.getElementById('stay-nationality-field').hidden = true;
  document.getElementById('stay-id-label').textContent = 'Số CCCD (12 số)';
  setStatus('stay-status', 'Đã gửi khai báo lưu trú.');
  await loadStays();
});

let reportPhotos = [];
document.getElementById('report-files').addEventListener('change', async (event) => {
  const files = Array.from(event.target.files || []);
  const box = document.getElementById('report-preview');
  box.innerHTML = '';
  reportPhotos = [];
  if (files.length > 3) { setStatus('report-status', 'Chỉ gửi tối đa 3 hình ảnh.', true); return; }
  try {
    for (const file of files) {
      const data = await fileToJpeg(file, 1400, 0.82);
      reportPhotos.push(data);
      const img = document.createElement('img');
      img.src = data;
      img.alt = 'Hình ảnh phản ánh';
      box.appendChild(img);
    }
    setStatus('report-status', '');
  } catch (_) {
    reportPhotos = [];
    setStatus('report-status', 'Không đọc được hình ảnh. Hãy chọn ảnh JPG, PNG hoặc WEBP.', true);
  }
});

function renderReports(rows) {
  const list = document.getElementById('report-list');
  list.innerHTML = '';
  if (!rows.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Chưa có phản ánh.';
    list.appendChild(p);
    return;
  }
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'item';
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = row.category;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = ['Gửi lúc ' + formatWhen(row.submittedAt), row.location ? 'Địa điểm: ' + row.location : '', row.note || ''].filter(Boolean).join(' · ');
    const thumbs = document.createElement('div');
    thumbs.className = 'thumbs';
    for (const url of row.photoUrls || []) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Hình ảnh phản ánh ' + row.category;
      thumbs.appendChild(img);
    }
    item.append(badge, meta, thumbs);
    list.appendChild(item);
  }
}

async function loadReports() {
  const response = await fetch('/api/cu-dan/reports', { credentials: 'same-origin' });
  if (!response.ok) return;
  const data = await response.json();
  renderReports(data.rows || []);
}

document.getElementById('report-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const chosen = document.querySelector('input[name="report-category"]:checked');
  if (!chosen) { setStatus('report-status', 'Vui lòng chọn loại phản ánh.', true); return; }
  if (!reportPhotos.length) { setStatus('report-status', 'Vui lòng chọn ít nhất 1 hình ảnh.', true); return; }
  setStatus('report-status', 'Đang gửi...');
  const response = await fetch('/api/cu-dan/reports', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      category: chosen.value,
      note: document.getElementById('report-note').value,
      location: document.getElementById('report-location').value,
      photos: reportPhotos,
    }),
  });
  if (response.status === 401) { show(false); return; }
  if (!response.ok) { setStatus('report-status', 'Không gửi được phản ánh.', true); return; }
  event.target.reset();
  reportPhotos = [];
  document.getElementById('report-preview').innerHTML = '';
  setStatus('report-status', 'Đã gửi phản ánh.');
  await loadReports();
});

document.getElementById('logout').addEventListener('click', () => {
  closePanels();
  portraitData = '';
  reportPhotos = [];
});

