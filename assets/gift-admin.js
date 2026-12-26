import { requireRole, signOut } from './auth.js';
import { supabase } from './supabase-client.js';
import { findMembers, sureMember } from './gift-names.js?v=20261225g';
import { createStore, totalsOf } from './gift-store.js?v=20261225g';
import { setupGiftSend } from './gift-send.js?v=20261225g';
import { parseSpeech, isFact, itemLabel, pledgeText } from './gift-parser.js?v=20261225g';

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

/* ---------- Members ---------- */
let members = [];
let askingId = null;    // the line whose member is being asked about, next to the microphone
const labelOf = member => member.label;
const memberById = id => members.find(member => member.id === id) || null;

async function loadMembers() {
  let rows = [];
  if (access.preview) rows = ['Hai Hoa', 'Hai Tuyet', 'Anh Khai', 'Châu Ninh', 'Lan Nguyen', 'Cassie - Hien Tran'].map((full_name, n) => ({ id: `m${n}`, full_name, phone: `(714) 555-01${n}0`, is_active: true, sms_opt_in: n !== 1 }));
  else for (let from = 0; ; from += 1000) {
    const { data: page, error } = await supabase.from('members').select('id,full_name,phone,is_active,sms_opt_in').order('full_name').order('id').range(from, from + 999);
    if (error) throw error;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const seen = new Map();
  rows.forEach(row => seen.set(row.full_name, (seen.get(row.full_name) || 0) + 1));
  members = rows.map(row => ({ ...row, label: seen.get(row.full_name) > 1 && row.phone ? `${row.full_name} (…${row.phone.slice(-4)})` : row.full_name }));
  $('#gift-members').innerHTML = members.map(member => `<option value="${escapeHtml(member.label)}"></option>`).join('');
}
// Members already chosen today come first.
const choicesFor = name => {
  const used = new Set(data.pledges.map(row => row.member_id).filter(Boolean));
  return findMembers(name, members).sort((a, b) => used.has(b.id) - used.has(a.id));
};
const pickButtons = (row, choices) => choices.map(member => `<button type="button" class="gift-pick" data-pledge="${row.id}" data-member="${member.id}">${escapeHtml(labelOf(member))}</button>`).join('');

function memberCell(row) {
  const member = memberById(row.member_id);
  const choices = member ? [] : choicesFor(row.person_name);
  const hint = choices.length ? 'Hoặc gõ tên khác' : 'Không có trong danh sách';
  return `<div class="gift-who">${pickButtons(row, choices.slice(0, 3))}<input name="member" list="gift-members" autocomplete="off" value="${escapeHtml(member ? labelOf(member) : '')}" placeholder="${choices.length > 3 ? `Còn ${choices.length - 3} người, gõ để tìm` : hint}" aria-label="Hội viên"></div>`;
}

function renderAsk() {
  const row = data.pledges.find(entry => entry.id === askingId && !entry.member_id);
  const choices = row ? choicesFor(row.person_name) : [];
  const box = $('#gift-ask');
  box.hidden = !choices.length;
  setHtml(box, choices.length ? `<strong>${escapeHtml(row.person_name)} nào?</strong>${pickButtons(row, choices)}` : '');
}

document.addEventListener('click', event => {
  const pick = event.target.closest('.gift-pick');
  if (pick) attempt(() => store.updatePledge(pick.dataset.pledge, { member_id: pick.dataset.member }));
});

/* ---------- Tables ---------- */
const store = createStore({ preview: access.preview, onChange: render });
const data = store.data;
const itemById = id => data.items.find(item => item.id === id) || null;
const currentItem = () => itemById(data.board.current_item_id) || data.items[0] || null;
const totalText = (item, rows) => totalsOf(rows).map(([unit, amount]) => pledgeText(item, amount, unit)).join(' + ') || '0';

// Rebuilding a table while someone types in it would lose their text.
const editing = body => body.contains(document.activeElement) && document.activeElement.matches('input,select');
const setHtml = (body, html) => { if (!editing(body) && body.dataset.html !== html) { body.innerHTML = html; body.dataset.html = html; } };

function render() {
  const current = currentItem();
  setHtml($('#gift-chips'), data.items.map(item => `<button type="button" class="gift-chip${item === current ? ' is-current' : ''}" data-item="${item.id}" aria-pressed="${item === current}">${escapeHtml(itemLabel(item))}</button>`).join(''));
  setHtml($('#gift-items'), data.items.map(item => `<tr data-id="${item.id}">
    <td><input name="name" maxlength="60" value="${escapeHtml(item.name)}" aria-label="Tên mục"></td>
    <td class="unit"><input name="unit" maxlength="30" value="${escapeHtml(item.unit)}" aria-label="Đơn vị"></td>
    <td class="gift-total">${isFact(item) ? `<input name="value" maxlength="30" value="${escapeHtml(item.value)}" placeholder="${item.kind === 'word' ? 'Màu' : 'Số'}" aria-label="${escapeHtml(itemLabel(item))}">` : escapeHtml(totalText(item, data.pledges.filter(row => row.item_id === item.id)))}</td>
    <td><button type="button" class="gift-delete" aria-label="Xóa mục ${escapeHtml(item.name)}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="4">Chưa có mục nào. Thêm mục đầu tiên ở dưới.</td></tr>');
  setHtml($('#gift-list'), data.pledges.map(row => `<tr data-id="${row.id}">
    <td><input name="person_name" maxlength="120" value="${escapeHtml(row.person_name)}" aria-label="Tên"></td>
    <td class="member">${memberCell(row)}</td>
    <td class="num"><input name="amount" inputmode="decimal" value="${Number(row.amount)}" aria-label="Số"></td>
    <td class="unit"><input name="unit" maxlength="30" value="${escapeHtml(row.unit)}" aria-label="Đơn vị"></td>
    <td><select name="item_id" aria-label="Mục">${data.items.map(item => `<option value="${item.id}"${item.id === row.item_id ? ' selected' : ''}>${escapeHtml(itemLabel(item))}</option>`).join('')}</select></td>
    <td><button type="button" class="gift-delete" aria-label="Xóa ${escapeHtml(row.person_name)}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="6">Chưa có ai. Bấm micro và đọc tên đầu tiên.</td></tr>');
  renderAsk();
  $('#gift-count').textContent = data.pledges.length ? `(${data.pledges.length})` : '';
  if (document.activeElement !== $('#gift-title')) $('#gift-title').value = data.board.title || '';
  const started = Boolean(data.board.started), known = data.items.length > 0 || data.online;
  $('#gift-start').disabled = !known;
  $('#gift-start').textContent = started ? 'Về hình bìa' : 'Bắt đầu';
  $('#gift-start').classList.toggle('primary', !started);
  $('#gift-cover').hidden = started || !known;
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
  if (name === 'member') {
    const member = members.find(entry => entry.label.toLowerCase() === value.toLowerCase());
    if (value && !member) {
      event.target.value = memberById(row.member_id)?.label || '';
      return showNotice(`Không có “${value}” trong danh sách Hội viên.`, 'error');
    }
    return attempt(() => store.updatePledge(row.id, { member_id: member?.id || null }));
  }
  if (name === 'amount') value = Number(/^\d{1,3}([.,]\d{3})+$/.test(value) ? value.replace(/[.,]/g, '') : value.replace(',', '.'));
  if ((name === 'person_name' && !value) || (name === 'amount' && !(value > 0))) {
    event.target.value = row[name];
    return showNotice(name === 'amount' ? 'Số phải lớn hơn 0.' : 'Tên không được để trống.', 'error');
  }
  const values = { [name]: value };
  if (name === 'person_name') values.member_id = sureMember(value, members)?.id || null;
  attempt(() => store.updatePledge(row.id, values));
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
  const lines = [['Mục', 'Tên', 'Hội viên', 'Số', 'Đơn vị', 'Lúc'], ...data.items.filter(item => isFact(item) && item.value).map(item => [itemLabel(item), '', '', item.value, item.unit, '']), ...[...data.pledges].reverse().map(row => [itemLabel(itemById(row.item_id)), row.person_name, memberById(row.member_id)?.full_name, Number(row.amount), row.unit, new Date(row.created_at).toLocaleString('vi-VN', { timeZone: 'America/Los_Angeles' })])];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map(line => line.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  link.download = 'phat-qua.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
setupGiftSend({ store, access, getMembers: () => members, reloadMembers: loadMembers, showNotice, escapeHtml });
$('#gift-start').addEventListener('click', () => attempt(() => store.updateBoard({ started: !data.board.started })));
$('#open-live').addEventListener('click', () => window.open(`man-hinh-phat-qua.html${access.preview ? '?preview=1' : ''}`, 'htl-gift-live', 'popup,width=1280,height=720'));

/* ---------- What was said ---------- */
let carry = [], carryAt = 0;
let lastValue = null;   // { id, value }: what a colour or number was before it was read, so "xóa" can put it back
const showResult = (message, warn = false) => { $('#gift-result').textContent = message; $('#gift-result').classList.toggle('is-warn', warn); };

function hear(alternatives) {
  const isKnown = name => findMembers(name, members).length > 0;
  const context = { isKnown, items: data.items, current: currentItem(), carry: Date.now() - carryAt < 5000 ? carry : [] };
  const parsed = alternatives.map(text => parseSpeech(text, context));
  // The browser's second guess is used only when its first one means nothing here.
  let best = parsed[0].events.length ? 0 : Math.max(0, parsed.findIndex(result => result.events.length && !result.unclear));
  // Same lines and amounts, but a later guess has names that are in the member list: take that one.
  const pledges = result => result.events.filter(event => event.type === 'pledge');
  const shape = result => JSON.stringify(result.events.map(event => [event.type, event.item?.id, event.amount, event.unit]));
  const known = result => pledges(result).filter(event => isKnown(event.name)).length;
  parsed.forEach((result, index) => { if (shape(result) === shape(parsed[best]) && known(result) > known(parsed[best])) best = index; });
  const { events, rest, unclear } = parsed[best];
  $('#gift-heard').textContent = alternatives[best];
  $('#gift-heard').classList.remove('is-interim');
  carry = rest;
  carryAt = Date.now();

  const said = [];
  let which = null, unsure = null;
  events.forEach(event => {
    if (event.type === 'item') {
      said.push(`Qua mục ${itemLabel(event.item)}`);
      attempt(() => store.updateBoard({ current_item_id: event.item.id }));
    } else if (event.type === 'pledge') {
      lastValue = null;
      const member = sureMember(event.name, members);
      const isMember = member || isKnown(event.name);
      said.push(`Đã ghi: ${event.name} ${pledgeText(event.item, event.amount, event.unit)} (${itemLabel(event.item)})${member ? `, hội viên ${labelOf(member)}` : isMember ? '' : ', không có trong danh sách hội viên'}`);
      attempt(() => store.addPledge({ ...event, member }));
      askingId = data.pledges[0]?.id;
      renderAsk();
    } else if (event.type === 'value') {
      said.push(`${itemLabel(event.item)}: ${event.value}`);
      lastValue = { id: event.item.id, value: itemById(event.item.id)?.value || '' };
      attempt(() => store.updateItem(event.item.id, { value: event.value }));
    } else if (event.type === 'undo' && lastValue) {
      const { id, value } = lastValue;
      lastValue = null;
      said.push(`${itemLabel(itemById(id))}: ${value || 'đã bỏ'}`);
      attempt(() => store.updateItem(id, { value }));
    } else if (event.type === 'unsure') {
      unsure = event;
    } else if (event.type === 'which') {
      which = event.items;
    } else if (data.pledges[0]) {
      const last = data.pledges[0];
      said.push(`Đã xóa: ${last.person_name} ${pledgeText(itemById(last.item_id), last.amount, last.unit)}`);
      attempt(() => store.removePledge(last.id));
    }
  });
  if (unsure) showResult([...said, `Chưa ghi ${unsure.name} ${unsure.amount}: đang ở mục ${itemLabel(unsure.item)}. Đọc “${unsure.name} ${unsure.amount} bao”, hoặc qua mục khác`].join(' · '), true);
  else if (which) showResult([...said, `Chưa rõ mục nào, đọc lại cho đủ: ${which.map(itemLabel).join(' hay ')}`].join(' · '), true);
  else if (said.length) showResult(said.join(' · '), false);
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

await loadMembers().catch(error => showNotice(`Chưa tải được danh sách Hội viên: ${error.message}`, 'error'));
window.addEventListener('focus', () => loadMembers().then(render).catch(() => {}));
await store.load();
