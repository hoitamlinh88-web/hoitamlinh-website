import { requireRole, signOut } from './auth.js';
import { createStore, totalsOf } from './gift-store.js?v=20261224a';
import { parseSpeech, formatAmount } from './gift-parser.js?v=20261224a';

const access = await requireRole(['admin']);
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

$('#admin-user-name').textContent = access.profile.display_name || access.user.email;
document.querySelectorAll('[data-sign-out]').forEach(button => button.addEventListener('click', signOut));

let noticeTimer;
const showNotice = (message, type = 'success') => {
  const notice = $('#gift-notice');
  notice.textContent = message;
  notice.className = `editor-notice ${type}`;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
};
const attempt = async (work, done) => {
  try { await work(); if (done) showNotice(done); }
  catch (error) {
    showNotice(error.code === '23503' ? 'Mục này đã có người đăng ký. Xóa hoặc chuyển những dòng đó sang mục khác trước.' : `Chưa lưu được: ${error.message}`, 'error');
    store.load();
  }
};

/* ---------- Tables ---------- */
const store = createStore({ preview: access.preview, onChange: render });
const data = store.data;
const itemById = id => data.items.find(item => item.id === id) || null;
const currentItem = () => itemById(data.board.current_item_id) || data.items[0] || null;
const totalText = rows => totalsOf(rows).map(([unit, amount]) => formatAmount(amount, unit)).join(' + ') || '0';

// Rebuilding a table while someone types in it would lose their text.
const editing = body => body.contains(document.activeElement) && document.activeElement.matches('input,select');
const setHtml = (body, html) => { if (!editing(body) && body.dataset.html !== html) { body.innerHTML = html; body.dataset.html = html; } };

function render() {
  const current = currentItem();
  setHtml($('#gift-chips'), data.items.map(item => `<button type="button" class="gift-chip${item === current ? ' is-current' : ''}" data-item="${item.id}" aria-pressed="${item === current}">${escapeHtml(item.name)}</button>`).join(''));
  setHtml($('#gift-items'), data.items.map(item => `<tr data-id="${item.id}">
    <td><input name="name" maxlength="60" value="${escapeHtml(item.name)}" aria-label="Tên mục"></td>
    <td class="unit"><input name="unit" maxlength="30" value="${escapeHtml(item.unit)}" aria-label="Đơn vị"></td>
    <td class="gift-total">${escapeHtml(totalText(data.pledges.filter(row => row.item_id === item.id)))}</td>
    <td><button type="button" class="gift-delete" aria-label="Xóa mục ${escapeHtml(item.name)}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="4">Chưa có mục nào. Thêm mục đầu tiên ở dưới.</td></tr>');
  setHtml($('#gift-list'), data.pledges.map(row => `<tr data-id="${row.id}">
    <td><input name="person_name" maxlength="120" value="${escapeHtml(row.person_name)}" aria-label="Tên"></td>
    <td class="num"><input name="amount" inputmode="decimal" value="${Number(row.amount)}" aria-label="Số"></td>
    <td class="unit"><input name="unit" maxlength="30" value="${escapeHtml(row.unit)}" aria-label="Đơn vị"></td>
    <td><select name="item_id" aria-label="Mục">${data.items.map(item => `<option value="${item.id}"${item.id === row.item_id ? ' selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></td>
    <td><button type="button" class="gift-delete" aria-label="Xóa ${escapeHtml(row.person_name)}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="5">Chưa có ai. Bấm micro và đọc tên đầu tiên.</td></tr>');
  $('#gift-count').textContent = data.pledges.length ? `(${data.pledges.length})` : '';
  if (document.activeElement !== $('#gift-title')) $('#gift-title').value = data.board.title || '';
  const waiting = $('#gift-waiting');
  waiting.hidden = data.online && !data.waiting;
  waiting.textContent = data.waiting ? `${data.waiting} dòng chưa lưu lên mạng. Hệ thống đang tự gửi lại, đừng tắt trang này.` : 'Đang mất kết nối. Hệ thống đang tự nối lại.';
}

$('#gift-chips').addEventListener('click', event => {
  const chip = event.target.closest('[data-item]');
  if (chip) { carry = []; attempt(() => store.updateBoard({ current_item_id: chip.dataset.item })); }
});
$('#gift-items').addEventListener('change', event => {
  const id = event.target.closest('tr').dataset.id;
  const value = event.target.value.trim();
  if (event.target.name === 'name' && !value) { event.target.value = itemById(id).name; return showNotice('Tên mục không được để trống.', 'error'); }
  attempt(() => store.updateItem(id, { [event.target.name]: value }));
});
$('#gift-items').addEventListener('click', event => {
  if (!event.target.closest('.gift-delete')) return;
  const item = itemById(event.target.closest('tr').dataset.id);
  if (data.pledges.some(row => row.item_id === item.id)) return showNotice(`“${item.name}” đã có người đăng ký. Xóa hoặc chuyển những dòng đó sang mục khác trước.`, 'error');
  if (confirm(`Xóa mục “${item.name}”?`)) attempt(() => store.removeItem(item.id));
});
$('#gift-list').addEventListener('change', event => {
  const { name } = event.target;
  const row = data.pledges.find(entry => entry.id === event.target.closest('tr').dataset.id);
  let value = event.target.value.trim();
  if (name === 'amount') value = Number(/^\d{1,3}([.,]\d{3})+$/.test(value) ? value.replace(/[.,]/g, '') : value.replace(',', '.'));
  if ((name === 'person_name' && !value) || (name === 'amount' && !(value > 0))) {
    event.target.value = row[name];
    return showNotice(name === 'amount' ? 'Số phải lớn hơn 0.' : 'Tên không được để trống.', 'error');
  }
  attempt(() => store.updatePledge(row.id, { [name]: value }));
});
$('#gift-list').addEventListener('click', event => {
  if (event.target.closest('.gift-delete')) attempt(() => store.removePledge(event.target.closest('tr').dataset.id));
});
document.querySelectorAll('#gift-items,#gift-list').forEach(body => {
  body.addEventListener('keydown', event => { if (event.key === 'Enter') event.target.blur(); });
  body.addEventListener('focusout', () => setTimeout(render));
});
$('#gift-item-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#gift-item-name').value.trim();
  if (!name) return;
  if (data.items.some(item => item.name.toLowerCase() === name.toLowerCase())) return showNotice(`Đã có mục “${name}”.`, 'error');
  const unit = $('#gift-item-unit').value.trim();
  attempt(async () => { await store.addItem(name, unit); event.target.reset(); $('#gift-item-name').focus(); });
});
$('#gift-title').addEventListener('change', event => attempt(() => store.updateBoard({ title: event.target.value.trim() }), 'Đã đổi tựa đề.'));

$('#gift-clear').addEventListener('click', () => {
  if (!data.pledges.length) return showNotice('Danh sách đang trống.');
  if (confirm(`Xóa hết ${data.pledges.length} dòng đăng ký? Không lấy lại được. Các mục vẫn giữ nguyên.`)) attempt(() => store.clearPledges(), 'Đã xóa hết danh sách.');
});
$('#gift-export').addEventListener('click', () => {
  // A leading = + - @ would run as a formula in Excel.
  const cell = value => `"${String(value ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const lines = [['Mục', 'Tên', 'Số', 'Đơn vị', 'Lúc'], ...[...data.pledges].reverse().map(row => [itemById(row.item_id)?.name, row.person_name, Number(row.amount), row.unit, new Date(row.created_at).toLocaleString('vi-VN', { timeZone: 'America/Los_Angeles' })])];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map(line => line.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  link.download = 'phat-qua.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
$('#open-live').addEventListener('click', () => window.open(`man-hinh-phat-qua.html${access.preview ? '?preview=1' : ''}`, 'htl-gift-live', 'popup,width=1280,height=720'));

/* ---------- What was said ---------- */
let carry = [], carryAt = 0;
const showResult = (message, warn = false) => { $('#gift-result').textContent = message; $('#gift-result').classList.toggle('is-warn', warn); };

function hear(alternatives) {
  const context = { items: data.items, current: currentItem(), carry: Date.now() - carryAt < 5000 ? carry : [] };
  const parsed = alternatives.map(text => parseSpeech(text, context));
  // The browser's second guess is used only when its first one means nothing here.
  const best = parsed[0].events.length ? 0 : Math.max(0, parsed.findIndex(result => result.events.length && !result.unclear));
  const { events, rest, unclear } = parsed[best];
  $('#gift-heard').textContent = alternatives[best];
  $('#gift-heard').classList.remove('is-interim');
  carry = rest;
  carryAt = Date.now();

  const said = [];
  events.forEach(event => {
    if (event.type === 'item') {
      said.push(`Qua mục ${event.item.name}`);
      attempt(() => store.updateBoard({ current_item_id: event.item.id }));
    } else if (event.type === 'pledge') {
      said.push(`Đã ghi: ${event.name} ${formatAmount(event.amount, event.unit)} (${event.item.name})`);
      attempt(() => store.addPledge(event));
    } else if (data.pledges[0]) {
      const last = data.pledges[0];
      said.push(`Đã xóa: ${last.person_name} ${formatAmount(last.amount, last.unit)}`);
      attempt(() => store.removePledge(last.id));
    }
  });
  if (said.length) showResult(said.join(' · '), false);
  else if (rest.length) showResult(`Nghe tên “${rest.join(' ')}”, đang chờ số.`, true);
  else if (unclear) showResult('Chưa ghi: cần đọc cả tên và số.', true);
  else showResult('');
  return said.length > 0;
}

$('#gift-type').addEventListener('submit', event => {
  event.preventDefault();
  const text = $('#gift-text').value.trim();
  if (!text) return;
  carry = [];
  if (hear([text])) $('#gift-text').value = '';
  carry = [];
});

/* ---------- Microphone ---------- */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const mic = $('#gift-mic');
let recognition = null, listening = false, wakeLock = null, failures = 0;

const keepAwake = async () => { try { if (listening && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ } };
document.addEventListener('visibilitychange', keepAwake);

function setListening(on) {
  listening = on;
  mic.classList.toggle('is-on', on);
  mic.setAttribute('aria-pressed', String(on));
  mic.querySelector('span').textContent = on ? 'Dừng nghe' : 'Bắt đầu nghe';
  if (on) keepAwake(); else { wakeLock?.release().catch(() => {}); wakeLock = null; }
}

function listen() {
  recognition = new Recognition();
  recognition.lang = 'vi-VN';
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  recognition.continuous = !/Android/i.test(navigator.userAgent);  // Android repeats results in continuous mode
  recognition.onresult = event => {
    failures = 0;
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) hear([...result].map(option => option.transcript.trim()).filter(Boolean).concat(result[0].transcript.trim() ? [] : ['']));
      else interim += result[0].transcript;
    }
    if (interim) { $('#gift-heard').textContent = interim; $('#gift-heard').classList.add('is-interim'); }
  };
  recognition.onerror = event => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      setListening(false);
      showResult('Trình duyệt chưa cho dùng micro. Bấm biểu tượng bên trái địa chỉ web, cho phép Micro rồi thử lại.', true);
    } else if (event.error === 'audio-capture') {
      setListening(false);
      showResult('Không tìm thấy micro. Cắm micro rồi thử lại.', true);
    } else if (event.error === 'network') {
      failures += 1;
      showResult('Mạng yếu nên chưa nghe được, đang thử lại. Bạn có thể gõ vào ô bên dưới.', true);
    }
  };
  // The browser ends a session after a silence or about a minute; start the next one.
  recognition.onend = () => { if (listening) setTimeout(() => { if (listening) listen(); }, Math.min(250 * 2 ** failures, 4000)); };
  try { recognition.start(); } catch (error) { console.warn(error); }
}

if (!Recognition) {
  mic.disabled = true;
  showResult('Trình duyệt này không nghe được giọng nói. Mở trang bằng Google Chrome, hoặc gõ vào ô bên dưới.', true);
}
mic.addEventListener('click', () => {
  if (listening) { setListening(false); recognition?.stop(); return; }
  setListening(true);
  failures = 0;
  $('#gift-heard').textContent = 'Đang nghe…';
  showResult('');
  listen();
});

await store.load();
