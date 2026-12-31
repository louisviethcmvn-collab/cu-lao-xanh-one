// Bien phong: household photo reports, shared with Cong an xa.
(() => {
  const POLL_MS = 4000;
  let timer = null;
  let known = null;
  let knownStays = null;
  const fresh = new Set();
  const freshStays = new Set();
  let lastSignature = '';
  let lastStays = '';
  let toastTimer = null;
  let busy = false;
  let generation = 0;
  const $ = (id) => document.getElementById(id);
  const esc = (v) => hhEscape(v);

  const toast = document.createElement('button');
  toast.type = 'button';
  toast.id = 'bp-toast';
  toast.className = 'bp-toast hidden';
  document.body.appendChild(toast);
  toast.addEventListener('click', () => { toast.classList.add('hidden'); showTab('household'); });

  function notify(text) {
    toast.textContent = text;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 6000);
  }

  function card(row, editable) {
    const isNew = fresh.has(row.id);
    const status = row.status || 'Mới';
    const cls = status === 'Đã xử lý' ? 'bp-xong' : status === 'Đang xử lý' ? 'bp-dang' : 'bp-moi';
    return '<article class="household-item' + (isNew ? ' bp-new' : '') + '" data-id="' + esc(row.id) + '">' +
      '<div><span class="household-badge">' + esc(row.category) + '</span> <span class="bp-status ' + cls + '">' + esc(status) + '</span>' +
      (isNew ? '<span class="bp-new-badge">MỚI</span>' : '') + '</div>' +
      '<div class="small">Chủ hộ: ' + esc(row.householdName) + ' · ' + esc(row.householdId) + (row.householdVillage ? ' · ' + esc(row.householdVillage) : '') + '</div>' +
      (row.location ? '<div>Địa điểm: ' + esc(row.location) + '</div>' : '') +
      '<div>Nội dung: ' + (row.note ? esc(row.note) : '<span class="small">(không có nội dung)</span>') + '</div>' +
      '<div class="household-photos">' + (row.photoUrls || []).map((url) => '<a href="' + esc(url) + '" target="_blank" rel="noopener"><img src="' + esc(url) + '" alt="Hình ảnh phản ánh ' + esc(row.category) + '" /></a>').join('') + '</div>' +
      '<div class="small">Gửi lúc ' + esc(formatTime(row.submittedAt)) + '</div>' +
      (editable ? '<div class="bp-status-actions">' + ['Mới', 'Đang xử lý', 'Đã xử lý'].map((s) =>
        '<button type="button" data-bp-report="' + esc(row.id) + '" data-bp-status="' + s + '" class="' + (s === status ? 'current' : '') + '">' + s + '</button>').join('') + '</div>' : '') +
      '</article>';
  }

  async function get(path) {
    const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
    if (res.status === 401) {
      stop();
      show(false);
      throw new Error('login');
    }
    if (!res.ok) throw new Error('bad-response');
    return res.json();
  }

  async function loadPeriodReports() {
    const box = $('bp-period-reports');
    if (!box) return;
    const query = currentQuery().toString();
    try {
      const data = await get('/api/bien-phong/household-reports?' + query);
      if (query !== currentQuery().toString()) return;
      const c = data.counts;
      $('bp-period-counts').innerHTML =
        '<span class="chip" id="bp-period-total">Tổng số phản ánh: ' + c.reports + '</span>' +
        ['Tai nạn', 'Trộm cắp', 'Vệ sinh', 'Khác'].map((k) => '<span class="chip">' + k + ': ' + (c.byCategory[k] || 0) + '</span>').join('') +
        ['Mới', 'Đang xử lý', 'Đã xử lý'].map((k) => '<span class="chip">Trạng thái ' + k + ': ' + (c.byStatus[k] || 0) + '</span>').join('');
      const html = data.rows.length ? data.rows.map((row) => card(row, false)).join('') : '<p class="small">Không có phản ánh hiện trường trong kỳ này.</p>';
      if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    } catch (e) {
      if (e.message !== 'login') {
        $('bp-period-counts').innerHTML = '';
        box.innerHTML = '<p class="small">Không tải được phản ánh. Hãy kiểm tra khoảng ngày.</p>';
        box.dataset.html = '';
      }
    }
  }

  async function poll() {
    if (busy) return;
    busy = true;
    const gen = generation;
    try {
      const [reportData, stayData] = await Promise.all([
        get('/api/bien-phong/household-reports'),
        get('/api/bien-phong/household-stays'),
      ]);
      if (gen !== generation) return;
      const reports = reportData.rows || [];
      const stays = stayData.rows || [];
      const messages = [];
      if (known) {
        const added = reports.filter((r) => !known.has(r.id));
        added.forEach((r) => fresh.add(r.id));
        if (added.length) messages.push(added.length + ' phản ánh hiện trường mới');
      }
      if (knownStays) {
        const added = stays.filter((r) => !knownStays.has(r.id));
        added.forEach((r) => freshStays.add(r.id));
        if (added.length) messages.push(added.length + ' khai báo lưu trú mới');
      }
      known = new Set(reports.map((r) => r.id));
      knownStays = new Set(stays.map((r) => r.id));
      const signature = JSON.stringify([reports, [...fresh]]);
      if (signature !== lastSignature) {
        $('household-reports').innerHTML = reports.length ? reports.map((row) => card(row, true)).join('') : '<p class="small">Chưa có phản ánh hiện trường từ chủ hộ.</p>';
        lastSignature = signature;
      }
      const staySignature = JSON.stringify([stays, [...freshStays]]);
      if (staySignature !== lastStays) {
        $('household-stays').innerHTML = stays.length ? stays.map((row) => {
          const isNew = freshStays.has(row.id);
          return '<article class="household-item' + (isNew ? ' bp-new' : '') + '" data-id="' + esc(row.id) + '">' +
            '<strong>' + esc(row.fullName) + (isNew ? '<span class="bp-new-badge">MỚI</span>' : '') + '</strong>' +
            '<div class="small">Chủ hộ: ' + esc(row.householdName) + ' · ' + esc(row.householdId) + (row.householdVillage ? ' · ' + esc(row.householdVillage) : '') + '</div>' +
            '<div>' + (row.documentType === 'passport' ? 'Hộ chiếu' : 'CCCD') + ': ' + esc(row.idNumber) + (row.nationality && row.documentType === 'passport' ? ' · ' + esc(row.nationality) : '') + '</div>' +
            '<div>Ngày sinh: ' + hhDay(row.dateOfBirth) + ' · ' + esc(row.gender) + ' · ĐT: ' + esc(row.phone) + '</div>' +
            '<div>Lưu trú: ' + hhDay(row.arrival) + ' – ' + hhDay(row.departure) + ' (' + esc(row.stayDays) + ' ngày)' + (row.relation ? ' · Quan hệ: ' + esc(row.relation) : '') + '</div>' +
            (row.note ? '<div>Ghi chú: ' + esc(row.note) + '</div>' : '') +
            '<div class="small">Gửi lúc ' + esc(formatTime(row.submittedAt)) + '</div></article>';
        }).join('') : '<p class="small">Chưa có khai báo lưu trú từ chủ hộ.</p>';
        lastStays = staySignature;
      }
      if (messages.length) notify('Có ' + messages.join(' và ') + ' từ chủ hộ');
      const count = fresh.size + freshStays.size;
      $('bp-tab-count').textContent = count ? String(count) : '';
      $('bp-tab-count').classList.toggle('hidden', !count);
      $('bp-live-text').textContent = 'Tự cập nhật mỗi 4 giây · Lần kiểm tra cuối ' +
        new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
      if (!$('view-report').classList.contains('hidden')) await loadPeriodReports();
    } catch (e) {
      if (e.message !== 'login') $('bp-live-text').textContent = 'Mất kết nối, đang thử lại...';
    } finally {
      busy = false;
    }
  }

  function start() {
    if (!timer) timer = setInterval(poll, POLL_MS);
    poll();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    generation += 1;
    known = null;
    knownStays = null;
    fresh.clear();
    freshStays.clear();
    lastSignature = '';
    lastStays = '';
    toast.classList.add('hidden');
  }

  $('household-reports').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-bp-report]');
    if (!button) return;
    button.disabled = true;
    try {
      const res = await fetch('/api/bien-phong/household-reports/' + encodeURIComponent(button.dataset.bpReport) + '/status', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: button.dataset.bpStatus }),
      });
      if (res.status === 401) { stop(); show(false); return; }
      if (!res.ok) { notify('Không cập nhật được trạng thái.'); return; }
      // Wait for any in-flight poll so the new status is not overwritten.
      for (let i = 0; busy && i < 50; i += 1) await new Promise((r) => setTimeout(r, 50));
      await poll();
    } finally {
      button.disabled = false;
    }
  });

  document.querySelectorAll('[data-bp-period]').forEach((button) => {
    button.addEventListener('click', () => {
      const anchor = $('from').value || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const kind = button.dataset.bpPeriod;
      let from = anchor;
      let to = anchor;
      if (kind === 'month') {
        from = anchor.slice(0, 7) + '-01';
        const last = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0)).getUTCDate();
        to = anchor.slice(0, 7) + '-' + String(last).padStart(2, '0');
      } else if (kind === 'year') {
        from = anchor.slice(0, 4) + '-01-01';
        to = anchor.slice(0, 4) + '-12-31';
      }
      $('from').value = from;
      $('to').value = to;
      loadPeriod().catch(() => {});
    });
  });

  // The session check in app.js may finish later; follow the visibility of the app.
  const sync = () => {
    const loggedIn = !$('app').classList.contains('hidden');
    if (loggedIn && !timer) start();
    else if (!loggedIn && timer) stop();
  };
  new MutationObserver(sync).observe($('app'), { attributes: true, attributeFilter: ['class'] });
  sync();

  // Run after the report view loads a period, and when opening either relevant tab.
  document.querySelectorAll('.nav button').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.tab === 'household') poll();
      if (button.dataset.tab === 'report') loadPeriodReports();
    });
  });
  for (const id of ['from', 'to']) $(id).addEventListener('change', () => loadPeriodReports());

  window.bpHouseholdLive = { poll, loadPeriodReports };
})();
