// "Gửi list cho từng người": everyone on the gift board gets a text with only their own lines.
// One campaign, with a separate message for each recipient (message_recipients.message).
import { supabase } from './supabase-client.js';
import { itemLabel, pledgeText } from './gift-parser.js?v=20261225f';
import { totalsOf } from './gift-store.js?v=20261225f';

const MAX_LENGTH = 1400;   // leaves room for the STOP line the server adds
const TEXT_KEY = 'htl-gift-send-text';
export const DEFAULT_TEXT = {
  opening: 'Chào {tên},\nHội Tâm Linh cảm ơn {tên} đã phát tâm đóng góp phẩm vật Tết Đinh Mùi 2027, gồm có:',
  closing: 'Nếu có gì chưa đúng, xin nhắn lại số này. Chúc {tên} và gia đình năm mới an lành!'
};

const hasPhone = phone => /^1?\d{10}$/.test(String(phone || '').replace(/\D/g, ''));

// { people: [{ member, name, lines, list, problem }], unknown: [{ name, list }] }, in the order of the member names.
export function personalLists(items, pledges, members) {
  const order = new Map(items.map((item, at) => [item.id, at]));
  const byId = new Map(members.map(member => [member.id, member]));
  const groups = new Map();
  [...pledges].reverse().forEach(row => {   // the board keeps the newest first
    const member = byId.get(row.member_id);
    const key = member ? member.id : `?${row.person_name.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { member, rows: [] });
    groups.get(key).rows.push(row);
  });
  const all = [...groups.values()].map(({ member, rows }) => {
    const lines = [...new Set(rows.map(row => row.item_id))].filter(id => order.has(id)).sort((a, b) => order.get(a) - order.get(b)).map(id => {
      const item = items[order.get(id)];
      return `- ${itemLabel(item)}: ${totalsOf(rows.filter(row => row.item_id === id)).map(([unit, amount]) => pledgeText(item, amount, unit)).join(' + ')}`;
    });
    const problem = !member ? '' : !hasPhone(member.phone) ? 'Chưa có số điện thoại đúng' : !member.is_active || !member.sms_opt_in ? 'Đang Inactive (nhắn STOP hoặc chưa đồng ý nhận tin)' : '';
    return { member, name: rows.at(-1).person_name, lines, list: lines.join('\n'), problem };
  }).filter(person => person.lines.length);
  return {
    people: all.filter(person => person.member).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    unknown: all.filter(person => !person.member)
  };
}

export function personalText(person, { opening, closing }) {
  const fill = text => text.trim().replace(/\{\s*tên\s*\}/gi, () => person.name);
  return [fill(opening), person.list, fill(closing)].filter(Boolean).join('\n').normalize('NFC');
}

// What the person already received: 'same' list, a 'changed' one, or nothing. `sent` is newest first.
export function sentState(person, sent) {
  const last = sent.find(row => row.member_id === person.member.id && ['pending', 'scheduled', 'sent', 'delivered'].includes(row.status));
  if (!last) return null;
  const lines = String(last.message || '').split('\n').filter(line => line.startsWith('- ')).join('\n');
  return { same: lines === person.list.normalize('NFC'), at: last.sent_at || last.created_at };
}

export function setupGiftSend({ store, access, getMembers, reloadMembers, showNotice, escapeHtml }) {
  const $ = selector => document.querySelector(selector);
  const dialog = $('#gift-send-dialog');
  // The page's own notice is hidden behind an open dialog.
  const showError = message => { $('#gift-send-error').textContent = message; $('#gift-send-error').hidden = !message; };
  let ready = [], sent = [], busy = false;
  const texts = () => ({ opening: $('#gift-send-opening').value, closing: $('#gift-send-closing').value });
  const when = at => new Date(at).toLocaleString('vi-VN', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' });
  const chosen = () => new Set([...document.querySelectorAll('#gift-send-ready input:checked')].map(box => box.value));

  async function loadSent() {
    if (access.preview) return JSON.parse(localStorage.getItem('htl-gift-sent') || '[]');
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    const { data: campaigns, error } = await supabase.from('message_campaigns').select('id,status').eq('audience_filter->>mode', 'gift').gte('created_at', since);
    if (error) throw error;
    if (!campaigns.length) return [];
    const drafts = new Set(campaigns.filter(row => row.status === 'draft').map(row => row.id));
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: rowError } = await supabase.from('message_recipients').select('campaign_id,member_id,status,message,sent_at,created_at').in('campaign_id', campaigns.map(row => row.id)).order('created_at', { ascending: false }).order('id').range(from, from + 999);
      if (rowError) throw rowError;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows.filter(row => !(row.status === 'pending' && drafts.has(row.campaign_id)));
  }

  function count() {
    const total = chosen().size;
    const button = $('#gift-send-go');
    button.disabled = busy || !total;
    button.textContent = busy ? 'Đang gửi…' : `Gửi cho ${total} người`;
    $('#gift-send-all').checked = total > 0 && total === ready.length;
  }
  function drawTexts() {
    showError('');
    ready.forEach(person => { const box = document.querySelector(`#gift-send-ready [data-text="${person.member.id}"]`); if (box) box.textContent = personalText(person, texts()); });
  }
  function draw() {
    const { people, unknown } = personalLists(store.data.items, store.data.pledges, getMembers());
    ready = people.filter(person => !person.problem);
    $('#gift-send-ready').innerHTML = ready.map(person => {
      const state = sentState(person, sent);
      const note = !state ? '' : `<em class="${state.same ? '' : 'is-warn'}">${state.same ? `Đã gửi ${when(state.at)}` : `Đã gửi ${when(state.at)}, list có thay đổi`}</em>`;
      return `<div class="gift-send-row"><input type="checkbox" value="${person.member.id}"${state?.same ? '' : ' checked'} aria-label="Gửi cho ${escapeHtml(person.member.full_name)}">
        <details><summary><strong>${escapeHtml(person.name)}</strong> <span>${escapeHtml(person.member.full_name)} · …${escapeHtml(String(person.member.phone).replace(/\D/g, '').slice(-4))} · ${person.lines.length} món</span> ${note}</summary><p data-text="${person.member.id}"></p></details></div>`;
    }).join('') || '<p class="gift-send-empty">Chưa có ai gửi được.</p>';
    const blocked = [
      ...unknown.map(person => ({ name: person.name, why: 'Chưa chọn hội viên trong bảng Danh sách đăng ký', count: person.lines.length })),
      ...people.filter(person => person.problem).map(person => ({ name: `${person.name} (${person.member.full_name})`, why: person.problem, count: person.lines.length }))
    ];
    $('#gift-send-blocked').hidden = !blocked.length;
    $('#gift-send-blocked').innerHTML = blocked.length ? `<h3>${blocked.length} người sẽ không nhận được</h3><ul>${blocked.map(row => `<li><strong>${escapeHtml(row.name)}</strong>: ${escapeHtml(row.why)}</li>`).join('')}</ul>` : '';
    drawTexts();
    count();
  }

  $('#gift-send').addEventListener('click', async () => {
    if (!store.data.pledges.length) return showNotice('Danh sách đang trống.', 'error');
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(TEXT_KEY)) || {}; } catch { /* use the default */ }
    $('#gift-send-opening').value = saved.opening ?? DEFAULT_TEXT.opening;
    $('#gift-send-closing').value = saved.closing ?? DEFAULT_TEXT.closing;
    $('#gift-send').disabled = true;
    try {
      await store.load();
      if (store.data.waiting || !store.data.online) throw new Error('Còn dòng chưa lưu lên mạng. Đợi mạng ổn rồi bấm lại.');
      await reloadMembers();
      sent = await loadSent();
      draw();
      showError('');
      dialog.showModal();
    } catch (error) { showNotice(`Chưa mở được: ${error.message}`, 'error'); }
    finally { $('#gift-send').disabled = false; }
  });
  $('#gift-send-ready').addEventListener('change', count);
  $('#gift-send-all').addEventListener('change', event => { document.querySelectorAll('#gift-send-ready input').forEach(box => { box.checked = event.target.checked; }); count(); });
  document.querySelectorAll('#gift-send-opening,#gift-send-closing').forEach(box => box.addEventListener('input', () => { localStorage.setItem(TEXT_KEY, JSON.stringify(texts())); drawTexts(); }));
  $('#gift-send-reset').addEventListener('click', () => { localStorage.removeItem(TEXT_KEY); $('#gift-send-opening').value = DEFAULT_TEXT.opening; $('#gift-send-closing').value = DEFAULT_TEXT.closing; drawTexts(); });
  document.querySelectorAll('[data-gift-send-close]').forEach(button => button.addEventListener('click', () => { if (!busy) dialog.close(); }));
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

  $('#gift-send-go').addEventListener('click', async () => {
    const ids = chosen();
    const people = ready.filter(person => ids.has(person.member.id)).map(person => ({ ...person, text: personalText(person, texts()) }));
    if (busy || !people.length) return;
    const long = people.find(person => person.text.length > MAX_LENGTH);
    if (long) return showError(`Tin của ${long.name} dài quá (${long.text.length}/${MAX_LENGTH} chữ). Rút ngắn lời mở đầu hoặc lời kết.`);
    if (!confirm(`Gửi tin nhắn cho ${people.length} người ngay bây giờ, mỗi người chỉ nhận list của mình?\nTin đã gửi thì không thu hồi được.`)) return;
    busy = true;
    showError('');
    count();
    let campaignId = null;
    try {
      if (access.preview) {
        const now = new Date().toISOString();
        localStorage.setItem('htl-gift-sent', JSON.stringify([...people.map(person => ({ member_id: person.member.id, status: 'sent', message: person.text, sent_at: now })), ...sent]));
        dialog.close();
        return showNotice(`Bản xem trước: sẽ gửi cho ${people.length} người, chưa gửi thật.`, 'info');
      }
      const { data: campaign, error } = await supabase.from('message_campaigns').insert({
        title: `List phát quà ${new Date().toLocaleDateString('vi-VN', { timeZone: 'America/Los_Angeles' })}`,
        message: `${texts().opening.trim()}\n[list riêng của từng người]\n${texts().closing.trim()}`,
        channel: 'sms', status: 'draft', created_by: access.user.id,
        audience_filter: { mode: 'gift', member_ids: people.map(person => person.member.id) }
      }).select('id').single();
      if (error) throw error;
      campaignId = campaign.id;
      const { error: rowError } = await supabase.from('message_recipients').insert(people.map(person => ({ campaign_id: campaignId, member_id: person.member.id, destination: person.member.phone, message: person.text })));
      if (rowError) throw rowError;
      const { data, error: sendError } = await supabase.functions.invoke('send-campaign', { body: { campaign_id: campaignId } });
      if (sendError) {
        let message = sendError.message;
        try { message = (await sendError.context.json()).error || message; } catch { /* keep default */ }
        throw new Error(message);
      }
      dialog.close();
      const parts = [`Đã gửi ${data.sent} tin`];
      if (data.failed) parts.push(`${data.failed} tin lỗi`);
      if (data.opted_out + data.skipped) parts.push(`${data.opted_out + data.skipped} người không gửi được vì Inactive/STOP`);
      showNotice(`${parts.join(' · ')}. Xem chi tiết ở trang Tin nhắn.`, data.failed || !data.sent ? 'info' : 'success');
    } catch (error) {
      // Nothing went out while it is still a draft, so remove it; otherwise the page Tin nhắn shows how far it got.
      if (campaignId) await supabase.from('message_campaigns').delete().eq('id', campaignId).eq('status', 'draft');
      showError(`Chưa gửi xong: ${error.message}. Vào trang Tin nhắn xem ai đã nhận trước khi gửi lại.`);
      sent = await loadSent().catch(() => sent);
      draw();
    } finally { busy = false; count(); }
  });
}
