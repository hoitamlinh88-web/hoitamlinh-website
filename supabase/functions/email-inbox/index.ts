// Email -> SMS for the Hội Tâm Linh admin.
// A Google Apps Script in the Hội Gmail posts each email sent to hoitamlinh88+tinnhan@gmail.com:
//   POST { token, id, from, subject, body, image?: { name, type, base64 } }
//     -> { done, status, reply? }   reply = text the script emails back to the sender
// Admins (signed in) get the script's URL and token:
//   POST { action: "setup" } -> { url, token }
// The email becomes a campaign to every Active member who agreed to texts, or to one group when
// the subject starts with [Group name]. Settings (on/off, approve first or send right away) and the
// allowed senders live in email_sms_settings / email_sms_senders, managed on admin-tin-nhan.html.
// Deploy with JWT verification OFF: the token (or the admin check) does the gating.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const ADMIN_PAGE = 'https://hoitamlinh.org/admin-tin-nhan.html';
const MAX_TEXT = 1400; // leaves room for the opt-out footer within one MMS / long SMS
const MAX_IMAGE = 5 * 1024 * 1024; // Twilio MMS limit

async function scriptToken() {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`email-inbox:${SERVICE_KEY}`));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const emailOf = (from: string) => (String(from).match(/[^\s<>"']+@[^\s<>"']+/)?.[0] || '').toLowerCase();

// Keep only what the sender wrote: drop quoted earlier emails, signatures and phone footers.
function cleanBody(raw: string) {
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^(On|Vào|Le|Am) .+(wrote|đã viết|a écrit|schrieb):?$/i.test(t)) break;
    if (/^-{2,}\s*(Original Message|Forwarded message|Tin nhắn gốc|Thư đã chuyển tiếp)/i.test(t)) break;
    if (/^From: .+/i.test(t) && kept.length) break;
    if (t === '--' || t === '-- ') break;
    if (/^(Sent from my|Gửi từ|Get Outlook for)/i.test(t)) break;
    if (t.startsWith('>')) continue;
    kept.push(line.replace(/\s+$/, ''));
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const input = await req.json().catch(() => ({}));

  if (input.action === 'setup') {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: userData } = jwt ? await admin.auth.getUser(jwt) : { data: null };
    if (!userData?.user) return json({ error: 'Chưa đăng nhập.' }, 401);
    const { data: profile } = await admin.from('profiles').select('role,is_active').eq('id', userData.user.id).single();
    if (profile?.role !== 'admin' || !profile?.is_active) return json({ error: 'Chỉ admin mới xem được.' }, 403);
    return json({ url: `${SUPABASE_URL}/functions/v1/email-inbox`, token: await scriptToken() });
  }

  if (!sameText(String(input.token || ''), await scriptToken())) return json({ error: 'Sai mã.' }, 401);

  const gmailId = String(input.id || '').slice(0, 200);
  const fromEmail = emailOf(input.from);
  const subject = String(input.subject || '').trim().slice(0, 200);
  const log = async (status: string, note: string, campaignId: string | null = null) => {
    await admin.from('email_sms_log').upsert({ gmail_id: gmailId || null, from_email: fromEmail, subject, status, note, campaign_id: campaignId }, { onConflict: 'gmail_id' });
  };

  if (gmailId) {
    const { data: seen } = await admin.from('email_sms_log').select('id').eq('gmail_id', gmailId).maybeSingle();
    if (seen) return json({ done: true, status: 'duplicate' });
  }

  // Strangers get no answer (so the address cannot be used to bounce mail at people).
  const { data: sender } = await admin.from('email_sms_senders').select('email,name').eq('email', fromEmail).maybeSingle();
  if (!sender) {
    await log('rejected', 'Người gửi không có trong danh sách được phép');
    return json({ done: true, status: 'rejected' });
  }

  const { data: settings } = await admin.from('email_sms_settings').select('enabled,auto_send').eq('id', 1).maybeSingle();
  if (!settings?.enabled) {
    await log('rejected', 'Chức năng email → tin nhắn đang tắt');
    return json({ done: true, status: 'rejected', reply: 'Hội Tâm Linh: chức năng gửi tin nhắn qua email đang tắt, nên email này không được gửi đi. Quản trị viên bật lại trong trang Tin nhắn hội viên.' });
  }

  // [Group] at the start of the subject = send only to that group.
  let title = subject || 'Tin nhắn từ email';
  let group: string | null = null;
  const bracket = title.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
  if (bracket) {
    const wanted = plain(bracket[1]);
    title = bracket[2].trim() || title;
    const { data: groups } = await admin.from('member_groups').select('name');
    group = (groups || []).map(row => row.name as string).find(name => plain(name) === wanted) ?? null;
    if (!group) {
      const names = (groups || []).map(row => row.name).join(', ');
      await log('rejected', `Không có group "${bracket[1]}"`);
      return json({ done: true, status: 'rejected', reply: `Hội Tâm Linh: không tìm thấy group "${bracket[1]}". Email này chưa được gửi.\n\nCác group hiện có: ${names || '(chưa có)'}.\nĐể gửi cho tất cả hội viên, bỏ phần [ ] ở đầu tiêu đề.` });
    }
  }

  const text = cleanBody(input.body) || subject;
  if (!text) {
    await log('rejected', 'Email không có nội dung');
    return json({ done: true, status: 'rejected', reply: 'Hội Tâm Linh: email không có nội dung nên chưa tạo tin nhắn. Hãy viết nội dung tin nhắn vào phần thân email.' });
  }
  if (text.length > MAX_TEXT) {
    await log('rejected', `Nội dung quá dài (${text.length} ký tự)`);
    return json({ done: true, status: 'rejected', reply: `Hội Tâm Linh: nội dung dài ${text.length} ký tự, quá giới hạn ${MAX_TEXT} ký tự của một tin nhắn. Hãy rút gọn rồi gửi lại.` });
  }

  // Picture (first image attached) -> message-media, sent as MMS.
  let mediaUrl: string | null = null;
  let imageNote = '';
  if (input.image?.base64 && /^image\/(jpeg|jpg|png|gif)$/i.test(input.image.type || '')) {
    try {
      const bytes = Uint8Array.from(atob(input.image.base64), character => character.charCodeAt(0));
      if (bytes.length > MAX_IMAGE) {
        imageNote = '\nHình đính kèm lớn hơn 5 MB nên không gửi kèm được; tin nhắn chỉ có chữ.';
      } else {
        const type = input.image.type.toLowerCase().replace('jpg', 'jpeg');
        const extension = type.split('/')[1].replace('jpeg', 'jpg');
        const path = `email/${Date.now()}-${crypto.randomUUID()}.${extension}`;
        const { error } = await admin.storage.from('message-media').upload(path, bytes, { contentType: type, upsert: false });
        if (error) throw error;
        mediaUrl = admin.storage.from('message-media').getPublicUrl(path).data.publicUrl;
        if (bytes.length > 1024 * 1024) imageNote = '\nLưu ý: hình hơi lớn (trên 1 MB), vài nhà mạng có thể không hiện hình.';
      }
    } catch {
      imageNote = '\nKhông đọc được hình đính kèm; tin nhắn chỉ có chữ.';
    }
  }

  // Recipients: Active members who agreed to texts (and are in the group, if one was named).
  const { data: members, error: memberError } = await admin.from('members').select('id,phone,tags')
    .eq('is_active', true).eq('sms_opt_in', true).not('phone', 'is', null);
  if (memberError) { await log('failed', memberError.message); return json({ done: false, error: memberError.message }, 500); }
  const recipients = (members || []).filter(member => !group || (member.tags || []).includes(group));
  if (!recipients.length) {
    await log('rejected', 'Không có hội viên nào nhận');
    return json({ done: true, status: 'rejected', reply: `Hội Tâm Linh: ${group ? `group "${group}"` : 'danh sách'} chưa có hội viên Active nào đồng ý nhận tin, nên chưa tạo tin nhắn.` });
  }

  // Campaigns need an owner: the sender's own admin account, else the first admin.
  const { data: owners } = await admin.from('profiles').select('id,email').eq('role', 'admin').eq('is_active', true).order('created_at');
  const owner = (owners || []).find(row => String(row.email).toLowerCase() === fromEmail) || (owners || [])[0];
  if (!owner) { await log('failed', 'Không có tài khoản admin'); return json({ done: false, error: 'No admin' }, 500); }

  const audienceLabel = group ? `group ${group}` : 'tất cả hội viên Active';
  const { data: campaign, error: campaignError } = await admin.from('message_campaigns').insert({
    title: `${title} (email)`, message: text, channel: mediaUrl ? 'mms' : 'sms', media_url: mediaUrl, status: 'draft', source: 'email',
    created_by: owner.id,
    audience_filter: { mode: 'email', from: fromEmail, groups: group ? [group] : ['__all__'], member_ids: recipients.map(member => member.id) }
  }).select('id').single();
  if (campaignError || !campaign) { await log('failed', campaignError?.message || 'insert failed'); return json({ done: false, error: campaignError?.message }, 500); }
  const { error: recipientError } = await admin.from('message_recipients').insert(recipients.map(member => ({ campaign_id: campaign.id, member_id: member.id, destination: member.phone })));
  if (recipientError) { await log('failed', recipientError.message, campaign.id); return json({ done: false, error: recipientError.message }, 500); }

  const who = sender.name ? `${sender.name} (${fromEmail})` : fromEmail;
  if (!settings.auto_send) {
    await log('draft', `Bản nháp cho ${recipients.length} người (${audienceLabel})`, campaign.id);
    return json({ done: true, status: 'draft', reply: `Hội Tâm Linh đã nhận email của ${who}.\n\nĐã tạo BẢN NHÁP tin nhắn "${title}" cho ${recipients.length} hội viên (${audienceLabel})${mediaUrl ? ', có kèm hình' : ''}. Tin CHƯA được gửi.\n\nQuản trị viên vào ${ADMIN_PAGE}, bấm vào chiến dịch trong mục "Chiến dịch đã tạo" để xem lại và bấm "Gửi ngay".${imageNote}` });
  }

  // Send right away through the same function the admin page uses.
  const response = await fetch(`${SUPABASE_URL}/functions/v1/send-campaign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-key': await internalKey() },
    body: JSON.stringify({ campaign_id: campaign.id })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    await log('failed', result.error || `send-campaign ${response.status}`, campaign.id);
    return json({ done: true, status: 'failed', reply: `Hội Tâm Linh: đã tạo tin nhắn "${title}" nhưng gửi bị lỗi: ${result.error || response.status}. Quản trị viên vào ${ADMIN_PAGE} để xem và gửi lại.` });
  }
  await log('sent', `Đã gửi ${result.sent ?? 0}, lỗi ${result.failed ?? 0}, không gửi ${(result.opted_out ?? 0) + (result.skipped ?? 0)}`, campaign.id);
  return json({ done: true, status: 'sent', reply: `Hội Tâm Linh đã nhận email của ${who} và đã GỬI tin nhắn "${title}" tới ${result.sent ?? 0} hội viên (${audienceLabel}).${result.failed ? ` ${result.failed} số bị lỗi.` : ''}\n\nXem chi tiết tại ${ADMIN_PAGE}.${imageNote}` });
});

// Shared with send-campaign so it accepts this function's calls without a signed-in admin.
async function internalKey() {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`internal-send:${SERVICE_KEY}`));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
