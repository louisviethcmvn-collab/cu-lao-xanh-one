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
