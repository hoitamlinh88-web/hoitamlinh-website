import { supabase } from './supabase-client.js';
import { requireRole, signOut } from './auth.js';
import { loadGroups } from './groups.js';

const access = await requireRole(['admin']);
const form = document.querySelector('#message-form');
const messageInput = document.querySelector('#campaign-message');
const campaignImageInput = document.querySelector('#campaign-image');
const campaignImagePreview = document.querySelector('#message-image-preview');
const notice = document.querySelector('#message-notice');
let members = [];
let campaigns = [];
let campaignImageUrl = '';
let allGroups = [];

document.querySelector('#admin-user-name').textContent = access.profile.display_name || access.user.email;
document.querySelectorAll('[data-sign-out]').forEach(button => button.addEventListener('click', signOut));

const showNotice = (message, type = 'success') => {
  notice.textContent = message;
  notice.className = `editor-notice ${type}`;
  notice.hidden = false;
  window.setTimeout(() => { notice.hidden = true; }, 5000);
};

async function loadData() {
  if (access.preview) {
    members = [
      { id: 'm1', full_name: 'Nguyễn Văn An', phone: '(714) 555-0124', sms_opt_in: true, tags: ['Ban Tiếp Tân'] },
      { id: 'm2', full_name: 'Lê Thị Hạnh', phone: '(714) 555-0188', sms_opt_in: true, tags: ['Ban Tiếp Tân', 'Đồng tử'] },
      { id: 'm3', full_name: 'Trần Minh Tâm', phone: '(714) 555-0196', sms_opt_in: true, tags: [] }
    ];
    campaigns = [{ id: 'c1', title: 'Nhắc lịch sinh hoạt', status: 'draft', created_at: new Date().toISOString() }];
  } else {
    const [memberResult, campaignResult] = await Promise.all([
      supabase.from('members').select('id,full_name,phone,sms_opt_in,tags').eq('is_active', true).eq('sms_opt_in', true).not('phone', 'is', null).order('full_name'),
      supabase.from('message_campaigns').select('id,title,status,created_at,scheduled_at').order('created_at', { ascending: false }).limit(30)
    ]);
    if (memberResult.error || campaignResult.error) throw memberResult.error || campaignResult.error;
    members = memberResult.data || [];
    campaigns = campaignResult.data || [];
  }
  allGroups = await loadGroups(access.preview);
  renderMembers();
  renderCampaigns();
}

const NO_GROUP = '__no_group__';
const ALL_ACTIVE = '__all__';
const STATUS_LABELS = { draft: 'Bản nháp', queued: 'Chờ gửi', sending: 'Đang gửi', sent: 'Đã gửi', failed: 'Gửi lỗi', scheduled: 'Đã hẹn giờ', canceled: 'Đã hủy hẹn' };

let audienceMode = 'group';
const selectedGroups = new Set();
const excludedIds = new Set();
const selectedIds = new Set();

const memberLine = member => `<strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.phone)}${(member.tags || []).length ? ' · ' + escapeHtml(member.tags.join(', ')) : ''}</small>`;
const matchesSearch = (member, query) => !query || `${member.full_name} ${member.phone}`.toLowerCase().includes(query) || String(member.phone).replace(/\D/g, '').includes(query.replace(/\D/g, '') || '§');

function inSelectedGroups(member) {
  if (selectedGroups.has(ALL_ACTIVE)) return true;
  const tags = member.tags || [];
  if (selectedGroups.has(NO_GROUP) && !tags.length) return true;
  return tags.some(tag => selectedGroups.has(tag));
}

function renderGroupList() {
  const list = document.querySelector('#audience-group-list');
  const counts = new Map();
  members.forEach(member => (member.tags || []).forEach(group => counts.set(group, (counts.get(group) || 0) + 1)));
  const noGroup = members.filter(member => !(member.tags || []).length).length;
  const groups = [...new Set([...allGroups, ...counts.keys()])].sort((a, b) => a.localeCompare(b, 'vi'));
  const options = [
    [ALL_ACTIVE, `Tất cả hội viên Active (${members.length})`],
    ...groups.map(group => [group, `${group} (${counts.get(group) || 0})`]),
    ...(noGroup ? [[NO_GROUP, `Chưa có group (${noGroup})`]] : [])
  ];
  list.innerHTML = options.map(([value, label]) => `<label class="audience-chip ${selectedGroups.has(value) ? 'is-on' : ''}"><input type="checkbox" value="${escapeHtml(value)}" ${selectedGroups.has(value) ? 'checked' : ''}> ${escapeHtml(label)}</label>`).join('');
  list.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    if (input.checked) selectedGroups.add(input.value); else selectedGroups.delete(input.value);
    renderGroupList();
    renderExcludeList();
    updateRecipientCount();
  }));
}

function renderExcludeList() {
  const list = document.querySelector('#exclude-list');
  const query = document.querySelector('#exclude-search').value.trim().toLowerCase();
  const pool = members.filter(inSelectedGroups);
  // Forget exclusions for people who are no longer in the chosen groups.
  [...excludedIds].forEach(id => { if (!pool.some(member => member.id === id)) excludedIds.delete(id); });
  if (!selectedGroups.size) { list.innerHTML = '<p class="empty-state">Chọn group trước.</p>'; return; }
  const shown = pool.filter(member => matchesSearch(member, query));
  list.innerHTML = shown.length
    ? shown.map(member => `<label class="${excludedIds.has(member.id) ? 'is-excluded' : ''}"><input type="checkbox" value="${member.id}" ${excludedIds.has(member.id) ? 'checked' : ''}><span>${memberLine(member)}</span></label>`).join('')
    : '<p class="empty-state">Không tìm thấy ai.</p>';
  list.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    if (input.checked) excludedIds.add(input.value); else excludedIds.delete(input.value);
    input.closest('label').classList.toggle('is-excluded', input.checked);
    updateRecipientCount();
  }));
}

function renderMemberList() {
  const list = document.querySelector('#recipient-list');
  const query = document.querySelector('#member-search').value.trim().toLowerCase();
  [...selectedIds].forEach(id => { if (!members.some(member => member.id === id)) selectedIds.delete(id); });
  if (!members.length) { list.innerHTML = '<p class="empty-state">Chưa có hội viên Active.</p>'; return; }
  const shown = members.filter(member => matchesSearch(member, query));
  list.innerHTML = shown.length
    ? shown.map(member => `<label><input type="checkbox" value="${member.id}" ${selectedIds.has(member.id) ? 'checked' : ''}><span>${memberLine(member)}</span></label>`).join('')
    : '<p class="empty-state">Không tìm thấy ai.</p>';
  list.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    if (input.checked) selectedIds.add(input.value); else selectedIds.delete(input.value);
    updateRecipientCount();
  }));
}

function renderMembers() {
  renderGroupList();
  renderExcludeList();
  renderMemberList();
  updateRecipientCount();
}

function formatWhen(value) {
  return new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function renderCampaigns() {
  const list = document.querySelector('#campaign-list');
  list.innerHTML = campaigns.length ? campaigns.map(campaign => {
    const label = STATUS_LABELS[campaign.status] || campaign.status;
    const when = campaign.status === 'scheduled' && campaign.scheduled_at ? ` · ${formatWhen(campaign.scheduled_at)}` : '';
    const cancel = campaign.status === 'scheduled' ? `<button type="button" class="campaign-cancel" data-cancel-id="${campaign.id}">Hủy hẹn</button>` : '';
    return `<div class="campaign-row" role="button" tabindex="0" data-campaign-id="${campaign.id}" title="Xem chi tiết người nhận"><div class="campaign-row-main"><strong>${escapeHtml(campaign.title)}</strong><small>Tạo lúc ${escapeHtml(formatWhen(campaign.created_at))}</small></div><span class="campaign-status is-${escapeHtml(campaign.status)}">${escapeHtml(label + when)}</span>${cancel}<span class="campaign-row-arrow" aria-hidden="true">›</span></div>`;
  }).join('') : '<p class="empty-state">Chưa có chiến dịch.</p>';
  list.querySelectorAll('[data-cancel-id]').forEach(button => button.addEventListener('click', event => { event.stopPropagation(); cancelCampaign(button.dataset.cancelId, button); }));
  list.querySelectorAll('[data-campaign-id]').forEach(row => {
    row.addEventListener('click', () => openCampaignDetail(row.dataset.campaignId));
    row.addEventListener('keydown', event => { if (event.key === 'Enter') openCampaignDetail(row.dataset.campaignId); });
  });
}

const RECIPIENT_LABELS = {
  delivered: ['Đã tới máy', 'is-delivered'],
  sent: ['Đã gửi, chờ báo nhận', 'is-sent'],
  scheduled: ['Đã hẹn giờ', 'is-sent'],
  pending: ['Chưa gửi', 'is-pending'],
  failed: ['Lỗi', 'is-failed'],
  opted_out: ['Không gửi (Inactive/STOP)', 'is-failed'],
  canceled: ['Đã hủy', 'is-pending']
};
const DETAIL_FILTERS = [
  ['all', 'Tất cả', () => true],
  ['delivered', 'Đã tới máy', row => row.status === 'delivered'],
  ['waiting', 'Chờ báo nhận', row => ['sent', 'scheduled', 'pending'].includes(row.status)],
  ['failed', 'Lỗi / không gửi', row => ['failed', 'opted_out', 'canceled'].includes(row.status)]
];
let detailRows = [];
let detailFilter = 'all';

function prettyPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : String(phone || '');
}

function renderCampaignDetail() {
  document.querySelector('#campaign-detail-tabs').innerHTML = DETAIL_FILTERS.map(([key, label, test]) =>
    `<button type="button" class="${key === detailFilter ? 'is-on' : ''}" data-detail-filter="${key}">${label} (${detailRows.filter(test).length})</button>`).join('');
  document.querySelectorAll('[data-detail-filter]').forEach(button => button.addEventListener('click', () => { detailFilter = button.dataset.detailFilter; renderCampaignDetail(); }));
  const test = DETAIL_FILTERS.find(([key]) => key === detailFilter)[2];
  const rows = detailRows.filter(test);
  document.querySelector('#campaign-detail-rows').innerHTML = rows.length ? rows.map(row => {
    const [label, cls] = RECIPIENT_LABELS[row.status] || [row.status, 'is-pending'];
    return `<tr><td><strong>${escapeHtml(row.members?.full_name || 'Không rõ')}</strong></td><td>${escapeHtml(prettyPhone(row.destination))}</td><td><span class="recipient-status ${cls}">${escapeHtml(label)}</span></td><td>${escapeHtml(row.error_message || (row.sent_at ? formatWhen(row.sent_at) : ''))}</td></tr>`;
  }).join('') : '<tr><td colspan="4">Không có ai trong mục này.</td></tr>';
}

async function openCampaignDetail(campaignId) {
  const dialog = document.querySelector('#campaign-detail');
  const campaign = campaigns.find(item => item.id === campaignId);
  document.querySelector('#campaign-detail-title').textContent = campaign?.title || 'Chiến dịch';
  document.querySelector('#campaign-detail-meta').textContent = campaign ? `${STATUS_LABELS[campaign.status] || campaign.status} · tạo lúc ${formatWhen(campaign.created_at)}` : '';
  document.querySelector('#campaign-detail-message').textContent = '';
  document.querySelector('#campaign-detail-rows').innerHTML = '<tr><td colspan="4">Đang tải...</td></tr>';
  document.querySelector('#campaign-detail-tabs').innerHTML = '';
  detailFilter = 'all';
  dialog.showModal();
  if (access.preview) { detailRows = []; renderCampaignDetail(); return; }
  const [recipientResult, campaignResult] = await Promise.all([
    supabase.from('message_recipients').select('status,destination,error_message,sent_at,members(full_name)').eq('campaign_id', campaignId),
    supabase.from('message_campaigns').select('message,media_url').eq('id', campaignId).single()
  ]);
  if (recipientResult.error) {
    document.querySelector('#campaign-detail-rows').innerHTML = `<tr><td colspan="4">${escapeHtml(recipientResult.error.message)}</td></tr>`;
    return;
  }
  const order = { failed: 0, opted_out: 1, canceled: 2, pending: 3, scheduled: 4, sent: 5, delivered: 6 };
  detailRows = (recipientResult.data || []).sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(a.members?.full_name).localeCompare(String(b.members?.full_name), 'vi'));
  const info = campaignResult.data;
  document.querySelector('#campaign-detail-message').textContent = info ? info.message + (info.media_url ? '\n[Có hình đính kèm]' : '') : '';
  renderCampaignDetail();
}

document.querySelector('#campaign-detail-close').addEventListener('click', () => document.querySelector('#campaign-detail').close());
document.querySelector('#campaign-detail').addEventListener('click', event => { if (event.target.id === 'campaign-detail') event.target.close(); });

function selectedMembers() {
  if (audienceMode === 'group') return members.filter(member => inSelectedGroups(member) && !excludedIds.has(member.id));
  return members.filter(member => selectedIds.has(member.id));
}

function updateRecipientCount() {
  const count = selectedMembers().length;
  document.querySelector('#recipient-count').textContent = `${count} người sẽ nhận`;
  document.querySelector('#summary-recipients').textContent = count;
  document.querySelector('#exclude-count').textContent = `${excludedIds.size} người bị loại`;
}

document.querySelectorAll('input[name=audience_mode]').forEach(radio => radio.addEventListener('change', () => {
  audienceMode = document.querySelector('input[name=audience_mode]:checked').value;
  document.querySelector('#audience-group').hidden = audienceMode !== 'group';
  document.querySelector('#audience-members').hidden = audienceMode !== 'members';
  updateRecipientCount();
}));
document.querySelector('#exclude-search').addEventListener('input', renderExcludeList);
document.querySelector('#member-search').addEventListener('input', renderMemberList);

// Must match OPT_OUT_FOOTER in supabase/functions/send-campaign: the server adds it to every campaign message.
const OPT_OUT_FOOTER = 'Hội Tâm Linh: Nhắn STOP để ngừng nhận tin. Reply STOP to opt out.';
const withOptOut = text => {
  const body = String(text || '').trimEnd();
  return /\bSTOP\b/i.test(body) ? body : `${body}\n\n${OPT_OUT_FOOTER}`;
};

messageInput.addEventListener('input', () => {
  const full = messageInput.value.trim() ? withOptOut(messageInput.value) : '';
  document.querySelector('#message-count').textContent = full.length;
  document.querySelector('#message-preview').textContent = full || 'Nội dung tin nhắn sẽ hiển thị tại đây.';
  document.querySelector('#opt-out-note').hidden = !messageInput.value.trim() || /\bSTOP\b/i.test(messageInput.value);
});

function updateChannelSummary() {
  document.querySelector('#summary-channel').textContent = campaignImageInput.files.length ? 'MMS' : 'SMS';
}

function clearCampaignImage() {
  if (campaignImageUrl) URL.revokeObjectURL(campaignImageUrl);
  campaignImageUrl = '';
  campaignImageInput.value = '';
  campaignImagePreview.removeAttribute('src');
  campaignImagePreview.hidden = true;
  document.querySelector('#remove-campaign-image').hidden = true;
  updateChannelSummary();
}

campaignImageInput.addEventListener('change', () => {
  const file = campaignImageInput.files[0];
  if (!file) return clearCampaignImage();
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    clearCampaignImage();
    return showNotice('Chỉ nhận hình JPEG, PNG, WebP hoặc GIF.', 'error');
  }
  if (file.size > 5 * 1024 * 1024) {
    clearCampaignImage();
    return showNotice('Hình MMS phải nhỏ hơn hoặc bằng 5 MB.', 'error');
  }
  if (campaignImageUrl) URL.revokeObjectURL(campaignImageUrl);
  campaignImageUrl = URL.createObjectURL(file);
  campaignImagePreview.src = campaignImageUrl;
  campaignImagePreview.hidden = false;
  document.querySelector('#remove-campaign-image').hidden = false;
  updateChannelSummary();
});

document.querySelector('#remove-campaign-image').addEventListener('click', clearCampaignImage);

document.querySelector('#select-all-members').addEventListener('click', () => {
  members.forEach(member => selectedIds.add(member.id));
  renderMemberList();
  updateRecipientCount();
});

const scheduleEnabled = document.querySelector('#schedule-enabled');
const scheduleAt = document.querySelector('#schedule-at');

function toLocalInputValue(date) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function updateScheduleUi() {
  document.querySelector('#schedule-fields').hidden = !scheduleEnabled.checked;
  const sendButton = document.querySelector('#queue-campaign');
  if (!sendButton.disabled) sendButton.textContent = scheduleEnabled.checked ? 'Hẹn giờ gửi' : 'Gửi ngay';
  document.querySelector('#summary-when').textContent = scheduleEnabled.checked && scheduleAt.value ? formatWhen(scheduleAt.value) : 'Ngay khi bấm gửi';
}

scheduleEnabled.addEventListener('change', () => {
  if (scheduleEnabled.checked && !scheduleAt.value) scheduleAt.value = toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000));
  scheduleAt.min = toLocalInputValue(new Date(Date.now() + 16 * 60 * 1000));
  updateScheduleUi();
});
scheduleAt.addEventListener('input', updateScheduleUi);

function scheduledSendAt() {
  if (!scheduleEnabled.checked) return null;
  const when = new Date(scheduleAt.value);
  if (Number.isNaN(when.getTime())) throw new Error('Vui lòng chọn ngày giờ hẹn gửi.');
  const minutes = (when.getTime() - Date.now()) / 60000;
  if (minutes < 15) throw new Error('Giờ hẹn phải cách bây giờ ít nhất 15 phút.');
  if (minutes > 35 * 24 * 60) throw new Error('Chỉ hẹn được tối đa 35 ngày.');
  return when.toISOString();
}

function resetComposer() {
  form.reset();
  clearCampaignImage();
  selectedGroups.clear();
  excludedIds.clear();
  selectedIds.clear();
  audienceMode = 'group';
  document.querySelector('#audience-group').hidden = false;
  document.querySelector('#audience-members').hidden = true;
  scheduleEnabled.checked = false;
  scheduleAt.value = '';
  messageInput.dispatchEvent(new Event('input'));
  renderMembers();
  updateScheduleUi();
}

document.querySelector('#new-campaign').addEventListener('click', resetComposer);

async function cancelCampaign(campaignId, button) {
  if (!window.confirm('Hủy chiến dịch đã hẹn giờ này? Tin sẽ không được gửi.')) return;
  button.disabled = true;
  try {
    if (access.preview) throw new Error('Không hủy được trong bản xem trước.');
    const { data, error } = await supabase.functions.invoke('send-campaign', { body: { action: 'cancel', campaign_id: campaignId } });
    if (error) {
      let message = error.message;
      try { message = (await error.context.json()).error || message; } catch { /* keep default */ }
      throw new Error(message);
    }
    showNotice(data.failed ? `Đã hủy ${data.canceled} tin, ${data.failed} tin không hủy được.` : `Đã hủy hẹn giờ (${data.canceled} tin).`, data.failed ? 'info' : 'success');
    await loadData();
  } catch (error) {
    button.disabled = false;
    showNotice(error.message, 'error');
  }
}

async function uploadCampaignImage() {
  const file = campaignImageInput.files[0];
  if (!file || access.preview) return file ? campaignImageUrl : null;
  const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${access.user.id}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('message-media').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return supabase.storage.from('message-media').getPublicUrl(path).data.publicUrl;
}

async function saveCampaign(status = 'draft') {
  const recipients = selectedMembers();
  if (!form.title.value.trim() || !messageInput.value.trim()) throw new Error('Vui lòng nhập tên chiến dịch và nội dung tin nhắn.');
  if (!recipients.length) throw new Error('Vui lòng chọn ít nhất một hội viên Active.');
  if (access.preview) {
    const id = crypto.randomUUID();
    campaigns.unshift({ id, title: form.title.value.trim(), status, created_at: new Date().toISOString() });
    renderCampaigns();
    return id;
  }
  const mediaUrl = await uploadCampaignImage();
  const { data: campaign, error } = await supabase.from('message_campaigns').insert({ title: form.title.value.trim(), message: messageInput.value.trim(), channel: mediaUrl ? 'mms' : 'sms', media_url: mediaUrl, status, created_by: access.user.id, audience_filter: { mode: audienceMode, groups: [...selectedGroups], excluded: [...excludedIds], member_ids: recipients.map(member => member.id) } }).select('id').single();
  if (error) throw error;
  const rows = recipients.map(member => ({ campaign_id: campaign.id, member_id: member.id, destination: member.phone }));
  const { error: recipientError } = await supabase.from('message_recipients').insert(rows);
  if (recipientError) throw recipientError;
  await loadData();
  return campaign.id;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  try { await saveCampaign('draft'); showNotice(access.preview ? 'Đã lưu chiến dịch trong bản xem trước.' : 'Đã lưu bản nháp chiến dịch.'); }
  catch (error) { showNotice(error.message, 'error'); }
});

async function checkTwilio() {
  const badge = document.querySelector('.provider-status');
  if (access.preview) { badge.textContent = 'Bản xem trước'; return; }
  const { data, error } = await supabase.functions.invoke('send-campaign', { body: { action: 'status' } });
  const ok = !error && data?.configured;
  badge.textContent = ok ? 'Twilio đã kết nối' : 'Twilio chưa cài đặt';
  badge.classList.toggle('is-connected', Boolean(ok));
}

document.querySelector('#queue-campaign').addEventListener('click', async () => {
  const button = document.querySelector('#queue-campaign');
  const recipients = selectedMembers();
  if (!form.title.value.trim() || !messageInput.value.trim()) return showNotice('Vui lòng nhập tên chiến dịch và nội dung tin nhắn.', 'error');
  if (!recipients.length) return showNotice('Chưa có người nhận. Chọn group hoặc hội viên.', 'error');
  let sendAt;
  try { sendAt = scheduledSendAt(); } catch (error) { return showNotice(error.message, 'error'); }
  const channel = campaignImageInput.files.length ? 'MMS (có hình)' : 'tin nhắn';
  const question = sendAt
    ? `Hẹn gửi ${channel} này tới ${recipients.length} hội viên lúc ${formatWhen(sendAt)}?`
    : `Gửi ${channel} này tới ${recipients.length} hội viên ngay bây giờ?\nTin đã gửi thì không thu hồi được.`;
  if (!window.confirm(question)) return;
  button.disabled = true;
  button.textContent = sendAt ? 'Đang hẹn giờ...' : 'Đang gửi...';
  try {
    const campaignId = await saveCampaign('draft');
    if (access.preview) { resetComposer(); showNotice(`Bản xem trước: sẽ gửi tới ${recipients.length} người.`, 'info'); return; }
    const { data, error } = await supabase.functions.invoke('send-campaign', { body: { campaign_id: campaignId, send_at: sendAt } });
    if (error) {
      let message = error.message;
      try { message = (await error.context.json()).error || message; } catch { /* keep default */ }
      throw new Error(message);
    }
    const done = sendAt ? data.scheduled : data.sent;
    const parts = [sendAt ? `Đã hẹn gửi ${done} tin lúc ${formatWhen(sendAt)}` : `Đã gửi thành công ${done} tin`];
    if (data.failed) parts.push(`${data.failed} tin lỗi`);
    if (data.opted_out) parts.push(`${data.opted_out} người đã nhắn STOP (đã chuyển Inactive)`);
    if (data.skipped) parts.push(`bỏ qua ${data.skipped} người Inactive`);
    resetComposer();
    await loadData();
    showNotice(parts.join(' · '), data.failed || !done ? 'info' : 'success');
    document.querySelector('.campaign-history').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showNotice(error.message, 'error');
  } finally {
    button.disabled = false;
    updateScheduleUi();
  }
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
}

loadData().catch(error => showNotice(error.message, 'error'));
checkTwilio().catch(() => {});
async function updateInboxBadge() {
  if (access.preview) return;
  const { count } = await supabase.from('sms_messages').select('id', { count: 'exact', head: true }).eq('direction', 'in').eq('is_read', false);
  document.querySelectorAll('[data-inbox-badge]').forEach(badge => { badge.textContent = count || ''; badge.hidden = !count; });
}
updateInboxBadge().catch(() => {});

// ---------- AI image (OpenAI, via the generate-image Edge Function) ----------
const aiDialog = document.querySelector('#ai-image-dialog');
const aiForm = document.querySelector('#ai-image-form');
const aiStatus = document.querySelector('#ai-image-status');
const aiResult = document.querySelector('#ai-image-result');
const aiOutput = document.querySelector('#ai-image-output');
const aiDownload = document.querySelector('#ai-image-download');
const aiGenerate = document.querySelector('#ai-image-generate');
let aiBlob = null;
let aiBlobUrl = '';
let aiSource = null; // the image exactly as the AI returned it, before crop and logo

// Each size: what to ask OpenAI for (it only makes 3 sizes), the final aspect ratio we crop to,
// and the long side of the final file (print sizes are upscaled so the logo stays crisp).
const AI_PRESETS = {
  'letter-portrait': { size: '1024x1536', ratio: 8.5 / 11, longSide: 2200, label: 'portrait flyer (US Letter, 8.5x11)' },
  'letter-landscape': { size: '1536x1024', ratio: 11 / 8.5, longSide: 2200, label: 'landscape flyer (US Letter, 11x8.5)' },
  poster: { size: '1024x1536', ratio: 3 / 4, longSide: 2400, label: 'portrait poster (3:4)' },
  'card-portrait': { size: '1024x1536', ratio: 2 / 3, longSide: 1800, label: 'portrait card (4x6)' },
  'card-landscape': { size: '1536x1024', ratio: 3 / 2, longSide: 1800, label: 'landscape card (6x4)' },
  square: { size: '1024x1024', ratio: 1, longSide: 1024, label: 'square (1:1)' },
  story: { size: '1024x1536', ratio: 9 / 16, longSide: 1536, label: 'tall vertical phone screen (9:16)' },
  'portrait-45': { size: '1024x1536', ratio: 4 / 5, longSide: 1350, label: 'vertical social post (4:5)' },
  wide: { size: '1536x1024', ratio: 16 / 9, longSide: 1536, label: 'wide banner (16:9)' }
};
const LOGO_PLACE = {
  'top-left': 'top-left corner', 'top-center': 'top center', 'top-right': 'top-right corner',
  'bottom-left': 'bottom-left corner', 'bottom-center': 'bottom center', 'bottom-right': 'bottom-right corner'
};
const HOI_ADDRESS = '12851 Brookhurst Way, Garden Grove, CA 92841';
const HOI_PHONE = '714-534-4210';
const aiContactOn = document.querySelector('#ai-contact-on');
const aiLogoOn = document.querySelector('#ai-logo-on');
const aiLogoPosition = document.querySelector('#ai-logo-position');
const aiLogoSize = document.querySelector('#ai-logo-size');
const logoImage = new Image();
logoImage.src = 'assets/logo-hoi-tam-linh.png';
let aiLogoRect = null; // where the real logo sits in the AI image (source pixels), null = no logo
let aiLogoWarning = '';
let aiLogoFound = null; // where the AI actually drew the logo (source pixels)
let aiContact = false; // address + phone strip drawn at the bottom of this image

// Bottom strip for the address and phone (same proportions at any pixel size).
function contactBand(w, h) {
  const font = Math.min(w * 0.034, h * 0.04);
  return { font, height: Math.round(font * 3.7) };
}
function drawContact(ctx, w, h) {
  const band = contactBand(w, h);
  const top = h - band.height;
  const shade = ctx.createLinearGradient(0, top - band.height * 0.5, 0, h);
  shade.addColorStop(0, 'rgba(58,14,20,0)');
  shade.addColorStop(0.35, 'rgba(58,14,20,0.62)');
  shade.addColorStop(1, 'rgba(48,10,16,0.86)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, top - band.height * 0.5, w, band.height * 1.5);
  ctx.strokeStyle = 'rgba(222,184,108,0.85)';
  ctx.lineWidth = Math.max(1, band.font * 0.06);
  ctx.beginPath();
  ctx.moveTo(w * 0.3, top + band.font * 0.35);
  ctx.lineTo(w * 0.7, top + band.font * 0.35);
  ctx.stroke();
  const lines = [HOI_ADDRESS, `Điện thoại: ${HOI_PHONE}`];
  let size = band.font;
  ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`;
  const widest = Math.max(...lines.map(line => ctx.measureText(line).width));
  if (widest > w * 0.9) size *= (w * 0.9) / widest;
  ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fbf3e1';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = size * 0.25;
  ctx.fillText(lines[0], w / 2, top + band.font * 1.45);
  ctx.fillStyle = '#f1d48f';
  ctx.fillText(lines[1], w / 2, top + band.font * 2.75);
  ctx.shadowBlur = 0;
}

// The logo file has a white square background. Flood-fill the white from the four corners
// to transparent (the dark ring stops the fill), so only the round badge is used.
let cutLogo = null;
function roundLogo() {
  if (cutLogo) return cutLogo;
  const w = logoImage.naturalWidth, h = logoImage.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(logoImage, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const light = i => d[i + 3] === 0 || Math.min(d[i], d[i + 1], d[i + 2]) > 200;
  const seen = new Uint8Array(w * h);
  const stack = [0, w - 1, (h - 1) * w, h * w - 1];
  while (stack.length) {
    const p = stack.pop();
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    if (!light(i)) continue;
    const lightness = Math.min(d[i], d[i + 1], d[i + 2]);
    d[i + 3] = lightness > 235 ? 0 : Math.round(d[i + 3] * (235 - lightness) / 35);
    const x = p % w, y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  ctx.putImageData(img, 0, 0);
  cutLogo = canvas;
  return cutLogo;
}
async function logoReady() {
  if (!logoImage.complete) await new Promise(resolve => { logoImage.onload = resolve; logoImage.onerror = resolve; });
  if (!logoImage.naturalWidth) throw new Error('Không tải được logo Hội.');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Không đọc được ảnh AI.'));
    image.src = src;
  });
}

// The part of the AI image that is kept for the chosen format (centered crop).
function cropRect(sw, sh, ratio) {
  let cw = sw, ch = Math.round(sw / ratio);
  if (ch > sh) { ch = sh; cw = Math.round(sh * ratio); }
  return { x: (sw - cw) / 2, y: (sh - ch) / 2, w: cw, h: ch };
}

// Logo position inside the kept area: same margin on every side.
function logoRectFor(crop) {
  const short = Math.min(crop.w, crop.h);
  const size = Math.round(short * Number(aiLogoSize.value || 0.2));
  const margin = Math.round(short * 0.05);
  const [vertical, horizontal] = aiLogoPosition.value.split('-');
  const x = horizontal === 'left' ? crop.x + margin : horizontal === 'right' ? crop.x + crop.w - size - margin : crop.x + (crop.w - size) / 2;
  const strip = aiContactOn.checked ? contactBand(crop.w, crop.h).height : 0; // stay above the contact strip
  const y = vertical === 'top' ? crop.y + margin : crop.y + crop.h - strip - size - margin;
  return { x: Math.round(x), y: Math.round(y), size };
}

// Transparent picture with only the real logo on it: the AI paints the transparent part
// and designs around the logo.
function logoReference(preset, rect) {
  const [w, h] = preset.size.split('x').map(Number);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(roundLogo(), rect.x, rect.y, rect.size, rect.size);
  return canvas.toDataURL('image/png').split(',')[1];
}

function aiPrompt(prompt, preset) {
  const notes = [`Format: ${preset.label}. Keep every important element and all text well inside the frame, away from the edges, because the edges may be trimmed.`];
  if (aiLogoOn.checked) {
    const area = LOGO_PLACE[aiLogoPosition.value];
    notes.push(`The input image is transparent except for the organization's real round logo (maroon and cream badge) in the ${area}. Design the whole image around it.`);
    notes.push('Keep that logo EXACTLY as it is: same position, same size, same colors and lettering. Never redraw, restyle, crop, cover or move it, and do not add any other logo, seal, emblem or badge anywhere.');
    notes.push("Make the logo feel like a natural, intentional part of the design: harmonize the color palette with the logo's deep maroon, cream and warm gold, and let it sit on a calm area of the background, optionally with a soft glow, gentle light rays or a thin elegant ring that matches the style.");
    notes.push('Keep all text and other elements clear of the logo with comfortable spacing, and make the layout balanced around it.');
  }
  if (aiContactOn.checked) {
    // The strip sits at the bottom of the kept area; count the trimmed edge too, plus spare room.
    const [w, h] = preset.size.split('x').map(Number);
    const crop = cropRect(w, h, preset.ratio);
    const share = Math.round(((h - crop.y - crop.h) + contactBand(crop.w, crop.h).height) / h * 100) + 5;
    notes.push(`Leave the bottom ${share}% of the frame as a calm, simple continuation of the background with NO text, numbers, icons or important details there: the address and phone number will be added in that strip afterwards. Do not write any address, phone number, website or contact details anywhere in the image.`);
  }
  return `${prompt}\n\n${notes.join(' ')}`;
}

// The AI keeps the logo but often redraws it a little bigger or shifted. Find where its copy
// really is (search nearby positions and sizes, comparing only inside the round badge), so the
// original logo can be laid exactly over it with no double outline.
function findAiLogo(source, rect) {
  const unit = 48 / rect.size; // work at a scale where the planned logo is 48 px
  const pad = rect.size * 0.45;
  const area = { x: Math.max(0, rect.x - pad), y: Math.max(0, rect.y - pad) };
  area.w = Math.min(source.naturalWidth, rect.x + rect.size + pad) - area.x;
  area.h = Math.min(source.naturalHeight, rect.y + rect.size + pad) - area.y;
  const W = Math.round(area.w * unit), H = Math.round(area.h * unit);
  const view = document.createElement('canvas');
  view.width = W; view.height = H;
  const vctx = view.getContext('2d');
  vctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, W, H);
  const pixels = vctx.getImageData(0, 0, W, H).data;
  let best = { diff: Infinity };
  for (let scale = 0.85; scale <= 1.36; scale += 0.05) {
    const n = Math.round(48 * scale);
    const t = document.createElement('canvas');
    t.width = t.height = n;
    const tctx = t.getContext('2d');
    tctx.drawImage(roundLogo(), 0, 0, n, n);
    const tpl = tctx.getImageData(0, 0, n, n).data;
    const points = [];
    for (let i = 0; i < n * n; i += 2) if (tpl[i * 4 + 3] > 250) points.push(i);
    for (let oy = 0; oy + n <= H; oy++) {
      for (let ox = 0; ox + n <= W; ox++) {
        let total = 0;
        for (const i of points) {
          const tx = i % n, ty = (i - tx) / n;
          const v = ((oy + ty) * W + ox + tx) * 4, q = i * 4;
          total += Math.abs(pixels[v] - tpl[q]) + Math.abs(pixels[v + 1] - tpl[q + 1]) + Math.abs(pixels[v + 2] - tpl[q + 2]);
          if (total / (points.length * 3) > best.diff) break;
        }
        const diff = total / (points.length * 3);
        if (diff < best.diff) best = { diff, x: area.x + ox / unit, y: area.y + oy / unit, size: n / unit };
      }
    }
  }
  return best;
}

// Crop the AI image to the chosen ratio, scale it, and put the exact original logo back on
// top of the logo the AI designed around (so the lettering is always crisp and correct).
async function composeAiImage() {
  if (!aiSource) return;
  const preset = AI_PRESETS[aiSourcePreset] || AI_PRESETS.square;
  const sw = aiSource.naturalWidth, sh = aiSource.naturalHeight;
  const crop = cropRect(sw, sh, preset.ratio);
  let spot = null, found = false;
  if (aiLogoRect) {
    await logoReady();
    if (!aiLogoFound) aiLogoFound = findAiLogo(aiSource, aiLogoRect);
    found = aiLogoFound.diff <= 55;
    spot = found ? aiLogoFound : aiLogoRect;
    // The AI often draws the logo higher or lower than planned. Slide the kept area (instead of
    // always cutting the center) so the whole logo stays inside it with a little breathing room.
    const room = Math.min(crop.w, crop.h) * 0.03;
    const slide = (start, length, full, from, size) => {
      let value = start;
      if (from - room < value) value = from - room;
      if (from + size + room > value + length) value = from + size + room - length;
      return Math.max(0, Math.min(full - length, value));
    };
    crop.x = slide(crop.x, crop.w, sw, spot.x, spot.size);
    crop.y = slide(crop.y, crop.h, sh, spot.y, spot.size);
  }
  const scale = Math.max(1, preset.longSide / Math.max(crop.w, crop.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(crop.w * scale);
  canvas.height = Math.round(crop.h * scale);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(aiSource, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);

  aiLogoWarning = '';
  if (spot) {
    // Found the AI's copy: cover it exactly (a hair larger so no old edge peeks out).
    // Not found: the AI moved or hid it, so use the planned spot and warn.
    const grow = found ? spot.size * 0.03 : 0;
    if (!found) aiLogoWarning = 'AI không giữ logo ở chỗ đã định, logo có thể che chữ hoặc hình. Nên bấm "Tạo lại".';
    ctx.drawImage(roundLogo(), (spot.x - grow / 2 - crop.x) * scale, (spot.y - grow / 2 - crop.y) * scale, (spot.size + grow) * scale, (spot.size + grow) * scale);
    window.__aiLogoMatch = { planned: aiLogoRect, found: aiLogoFound, crop: { ...crop } };
  }
  if (aiContact) drawContact(ctx, canvas.width, canvas.height);

  aiBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (aiBlobUrl) URL.revokeObjectURL(aiBlobUrl);
  aiBlobUrl = URL.createObjectURL(aiBlob);
  aiOutput.src = aiBlobUrl;
  aiDownload.href = aiBlobUrl;
  aiDownload.download = `hoi-tam-linh-${aiSourcePreset}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`;
  return canvas;
}

function setAiStatus(message, type = 'info') {
  aiStatus.textContent = message;
  aiStatus.className = `ai-image-status is-${type}`;
  aiStatus.hidden = !message;
}

document.querySelector('#open-ai-image').addEventListener('click', async () => {
  aiDialog.showModal();
  document.querySelector('#ai-image-prompt').focus();
  if (access.preview) return;
  const { data } = await supabase.functions.invoke('generate-image', { body: { action: 'status' } });
  document.querySelector('#ai-image-setup').hidden = Boolean(data?.configured);
});
aiDialog.querySelectorAll('[data-ai-close]').forEach(button => button.addEventListener('click', () => aiDialog.close()));
aiDialog.addEventListener('click', event => { if (event.target === aiDialog && !aiGenerate.disabled) aiDialog.close(); });

// The design is drawn around the logo, so any logo or size change needs a new AI image.
let aiSourcePreset = '';
let aiSettingsUsed = '';
const aiSettings = () => [aiContactOn.checked, aiLogoOn.checked, aiLogoPosition.value, aiLogoSize.value, document.querySelector('#ai-image-size').value].join('|');
function updateLogoControls() {
  document.querySelector('#ai-logo-options').classList.toggle('is-off', !aiLogoOn.checked);
  aiLogoPosition.disabled = aiLogoSize.disabled = !aiLogoOn.checked;
  document.querySelector('#ai-logo-state').textContent = aiLogoOn.checked
    ? 'Đang bật: AI thiết kế quanh logo thật của Hội'
    : 'Đang tắt: ảnh không có logo';
  document.querySelector('#ai-contact-options').classList.toggle('is-off', !aiContactOn.checked);
  document.querySelector('#ai-contact-state').textContent = aiContactOn.checked
    ? `Đang bật: ${HOI_ADDRESS} · ${HOI_PHONE}`
    : 'Đang tắt: ảnh không có địa chỉ, số điện thoại';
}
updateLogoControls();
[aiContactOn, aiLogoOn, aiLogoPosition, aiLogoSize, document.querySelector('#ai-image-size')].forEach(control => control.addEventListener('change', () => {
  updateLogoControls();
  if (aiSource && aiSettings() !== aiSettingsUsed) setAiStatus('Đã đổi lựa chọn. Bấm "Tạo lại" để AI vẽ lại theo lựa chọn mới.');
}));

function showAiSize(canvas) {
  if (!canvas || !aiBlob) return;
  const logo = (aiLogoRect ? ' Có logo Hội.' : ' Không có logo.') + (aiContact ? ' Có địa chỉ, SĐT.' : '');
  if (aiLogoWarning) return setAiStatus(`Xong! Ảnh ${canvas.width}×${canvas.height} px.${logo} Lưu ý: ${aiLogoWarning}`, 'error');
  setAiStatus(`Xong! Ảnh ${canvas.width}×${canvas.height} px, nặng ${Math.round(aiBlob.size / 1024)} KB.${logo} Không ưng thì sửa mô tả rồi bấm "Tạo lại".`, 'success');
}

aiForm.addEventListener('submit', async event => {
  event.preventDefault();
  const prompt = document.querySelector('#ai-image-prompt').value.trim();
  if (!prompt) return setAiStatus('Vui lòng mô tả hình muốn tạo.', 'error');
  if (access.preview) return setAiStatus('Bản xem trước: không tạo ảnh thật.', 'error');
  const preset = AI_PRESETS[document.querySelector('#ai-image-size').value] || AI_PRESETS.square;
  aiGenerate.disabled = true;
  aiGenerate.textContent = 'Đang tạo ảnh...';
  setAiStatus('AI đang vẽ, thường mất 15–60 giây. Vui lòng đợi, đừng đóng hộp này.');
  try {
    const presetKey = document.querySelector('#ai-image-size').value in AI_PRESETS ? document.querySelector('#ai-image-size').value : 'square';
    const settings = aiSettings();
    let logoRect = null;
    let reference;
    if (aiLogoOn.checked) {
      await logoReady();
      const [w, h] = preset.size.split('x').map(Number);
      logoRect = logoRectFor(cropRect(w, h, preset.ratio));
      reference = logoReference(preset, logoRect);
    }
    const { data, error } = await supabase.functions.invoke('generate-image', {
      body: { prompt: aiPrompt(prompt, preset), size: preset.size, quality: document.querySelector('#ai-image-quality').value, reference }
    });
    if (error) {
      let message = error.message;
      try { message = (await error.context.json()).error || message; } catch { /* keep default */ }
      throw new Error(message);
    }
    aiSource = await loadImage(`data:${data.mime || 'image/jpeg'};base64,${data.image}`);
    aiSourcePreset = presetKey;
    aiSettingsUsed = settings;
    // The model may return a different pixel size; scale the logo spot with it.
    const [w] = preset.size.split('x').map(Number);
    const k = aiSource.naturalWidth / w;
    aiLogoRect = logoRect && { x: logoRect.x * k, y: logoRect.y * k, size: logoRect.size * k };
    aiLogoFound = null;
    aiContact = aiContactOn.checked;
    const canvas = await composeAiImage();
    aiResult.hidden = false;
    showAiSize(canvas);
    aiGenerate.textContent = 'Tạo lại';
  } catch (error) {
    setAiStatus(error.message || 'Không tạo được ảnh.', 'error');
    aiGenerate.textContent = aiResult.hidden ? 'Tạo ảnh' : 'Tạo lại';
  } finally {
    aiGenerate.disabled = false;
  }
});

// Print-size files are big; for MMS send a lighter copy (carriers handle ~1 MB best).
async function mmsBlob() {
  if (aiBlob.size <= 1024 * 1024) return aiBlob;
  const image = await loadImage(aiBlobUrl);
  const scale = 1600 / Math.max(image.naturalWidth, image.naturalHeight);
  if (scale >= 1) return aiBlob;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

document.querySelector('#ai-image-use').addEventListener('click', async () => {
  if (!aiBlob) return;
  const blob = await mmsBlob();
  const file = new File([blob], aiDownload.download || 'hoi-tam-linh-ai.jpg', { type: 'image/jpeg' });
  const transfer = new DataTransfer();
  transfer.items.add(file);
  campaignImageInput.files = transfer.files;
  campaignImageInput.dispatchEvent(new Event('change'));
  aiDialog.close();
  showNotice('Đã gắn ảnh AI vào tin nhắn.');
});
