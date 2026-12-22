// "Gửi tin nhắn bằng email" panel on admin-tin-nhan.html: on/off, approve-first or send-now,
// the allowed sender emails, recent emails, and the Google Apps Script to paste into the Hội Gmail.
import { supabase } from './supabase-client.js';
import { requireRole } from './auth.js';

const access = await requireRole(['admin']);
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const when = value => new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const LOG_LABELS = { draft: ['Đã tạo bản nháp', 'is-sent'], sent: ['Đã gửi', 'is-delivered'], scheduled: ['Đã hẹn giờ', 'is-sent'], rejected: ['Không gửi', 'is-pending'], failed: ['Lỗi', 'is-failed'] };

function say(message, error = false) {
  const status = $('#email-sms-status');
  status.textContent = message;
  status.className = `email-sms-status${error ? ' is-error' : ''}`;
  status.hidden = !message;
  window.clearTimeout(say.timer);
  if (message && !error) say.timer = window.setTimeout(() => { status.hidden = true; }, 4000);
}

async function loadSettings() {
  const { data, error } = await supabase.from('email_sms_settings').select('enabled,auto_send').eq('id', 1).maybeSingle();
  if (error) return say(error.message, true);
  $('#email-sms-enabled').checked = Boolean(data?.enabled);
  document.querySelector(`input[name=email-sms-mode][value=${data?.auto_send ? 'auto' : 'draft'}]`).checked = true;
  $('#email-sms').classList.toggle('is-off', !data?.enabled);
}

async function saveSettings() {
  const enabled = $('#email-sms-enabled').checked;
  const autoSend = document.querySelector('input[name=email-sms-mode]:checked')?.value === 'auto';
  if (autoSend && !window.confirm('Chọn "Gửi ngay": email hợp lệ sẽ được gửi thẳng tới hội viên, không qua bước duyệt. Tin đã gửi thì không thu hồi được. Tiếp tục?')) {
    document.querySelector('input[name=email-sms-mode][value=draft]').checked = true;
    return;
  }
  const { error } = await supabase.from('email_sms_settings').update({ enabled, auto_send: autoSend, updated_at: new Date().toISOString() }).eq('id', 1);
  if (error) return say(error.message, true);
  $('#email-sms').classList.toggle('is-off', !enabled);
  say(enabled ? (autoSend ? 'Đã lưu: email hợp lệ sẽ được gửi ngay.' : 'Đã lưu: email sẽ tạo bản nháp để duyệt.') : 'Đã tắt nhận lệnh qua email.');
}

async function loadSenders() {
  const { data, error } = await supabase.from('email_sms_senders').select('email,name').order('created_at');
  const list = $('#email-sms-sender-list');
  if (error) { list.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; return; }
  list.innerHTML = (data || []).length
    ? data.map(row => `<div class="email-sms-sender"><span><strong>${escapeHtml(row.name || row.email)}</strong>${row.name ? `<small>${escapeHtml(row.email)}</small>` : ''}</span><button type="button" data-remove-sender="${escapeHtml(row.email)}">Xóa</button></div>`).join('')
    : '<p class="empty-state">Chưa có email nào. Thêm email của Ban Chấp Hành để họ gửi được.</p>';
  list.querySelectorAll('[data-remove-sender]').forEach(button => button.addEventListener('click', async () => {
    if (!window.confirm(`Bỏ quyền gửi tin của ${button.dataset.removeSender}?`)) return;
    const { error: removeError } = await supabase.from('email_sms_senders').delete().eq('email', button.dataset.removeSender);
    if (removeError) return say(removeError.message, true);
    loadSenders();
  }));
}

async function loadLog() {
  const { data, error } = await supabase.from('email_sms_log').select('created_at,from_email,subject,status,note').order('created_at', { ascending: false }).limit(8);
  const list = $('#email-sms-log');
  if (error) { list.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; return; }
  // Gmail setup is done once: any email in the log proves it works, so the steps stay hidden.
  // To see them again (new Gmail account, script deleted), open admin-tin-nhan.html#cai-dat-gmail.
  $('#email-sms-setup').hidden = (data || []).length > 0 && window.location.hash !== '#cai-dat-gmail';
  list.innerHTML = (data || []).length
    ? data.map(row => {
      const [label, css] = LOG_LABELS[row.status] || [row.status, 'is-pending'];
      return `<div class="email-sms-log-row"><span><strong>${escapeHtml(row.subject || '(không tiêu đề)')}</strong><small>${escapeHtml(row.from_email || '')} · ${escapeHtml(when(row.created_at))}${row.note ? ` · ${escapeHtml(row.note)}` : ''}</small></span><span class="recipient-status ${css}">${escapeHtml(label)}</span></div>`;
    }).join('')
    : '<p class="empty-state">Chưa nhận email nào.</p>';
}

const SCRIPT = (url, token) => `// Hội Tâm Linh: email -> tin nhắn SMS cho hội viên.
// Chạy trong Gmail hoitamlinh88@gmail.com. KHÔNG chia sẻ đoạn mã này: nó có mã bí mật.
var HTL_URL = '${url}';
var HTL_TOKEN = '${token}';
var HTL_ADDRESS = 'hoitamlinh88+tinnhan@gmail.com';

// Chạy hàm này MỘT lần: cho phép quyền, rồi Gmail tự kiểm tra email mỗi phút.
function batDau() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
  ScriptApp.newTrigger('kiemTraEmail').timeBased().everyMinutes(1).create();
  kiemTraEmail();
}

function kiemTraEmail() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var done = JSON.parse(props.getProperty('done') || '[]');
    var threads = GmailApp.search('deliveredto:' + HTL_ADDRESS + ' newer_than:2d', 0, 20);
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (msg) {
        var id = msg.getId();
        if (done.indexOf(id) !== -1) return;
        var to = (msg.getTo() + ',' + msg.getCc() + ',' + (msg.getHeader('Delivered-To') || '')).toLowerCase();
        if (to.indexOf(HTL_ADDRESS) === -1) return;
        if (Date.now() - msg.getDate().getTime() > 2 * 24 * 3600 * 1000) return;
        var image = null;
        var files = msg.getAttachments({ includeInlineImages: true });
        for (var i = 0; i < files.length; i++) {
          var type = files[i].getContentType();
          if (/^image\\/(jpeg|jpg|png|gif)$/i.test(type) && files[i].getSize() <= 7 * 1024 * 1024) {
            image = { name: files[i].getName(), type: type, base64: Utilities.base64Encode(files[i].getBytes()) };
            break;
          }
        }
        var response = UrlFetchApp.fetch(HTL_URL, {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          payload: JSON.stringify({ token: HTL_TOKEN, id: id, from: msg.getFrom(), subject: msg.getSubject(), body: msg.getPlainBody(), image: image })
        });
        var data = {};
        try { data = JSON.parse(response.getContentText()); } catch (error) {}
        if (response.getResponseCode() === 200 && data.done) {
          if (data.reply) msg.reply(data.reply);
          done.push(id);
        }
      });
    });
    props.setProperty('done', JSON.stringify(done.slice(-300)));
  } finally {
    lock.releaseLock();
  }
}
`;

async function showScript() {
  const button = $('#email-sms-show-code');
  button.disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke('email-inbox', { body: { action: 'setup' } });
    if (error) {
      let message = error.message;
      try { message = (await error.context.json()).error || message; } catch { /* keep default */ }
      throw new Error(message);
    }
    $('#email-sms-code').value = SCRIPT(data.url, data.token);
    $('#email-sms-code-box').hidden = false;
  } catch (error) {
    say(`Chưa lấy được đoạn mã: ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
}

if (!access.preview) {
  $('#email-sms-enabled').addEventListener('change', saveSettings);
  document.querySelectorAll('input[name=email-sms-mode]').forEach(radio => radio.addEventListener('change', saveSettings));
  $('#email-sms-sender-form').addEventListener('submit', async event => {
    event.preventDefault();
    const email = $('#email-sms-sender-email').value.trim().toLowerCase();
    const name = $('#email-sms-sender-name').value.trim() || null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say('Email không hợp lệ.', true);
    const { error } = await supabase.from('email_sms_senders').upsert({ email, name });
    if (error) return say(error.message, true);
    $('#email-sms-sender-form').reset();
    say(`Đã cho phép ${email} gửi tin qua email.`);
    loadSenders();
  });
  $('#email-sms-show-code').addEventListener('click', showScript);
  $('#email-sms-copy').addEventListener('click', async () => {
    const code = $('#email-sms-code');
    try { await navigator.clipboard.writeText(code.value); } catch { code.select(); document.execCommand('copy'); }
    say('Đã chép đoạn mã. Dán vào script.google.com như hướng dẫn.');
  });
  $('#email-sms-refresh-log').addEventListener('click', loadLog);
  loadSettings();
  loadSenders();
  loadLog();
}
