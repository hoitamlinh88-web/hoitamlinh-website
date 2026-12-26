// Twilio calls this URL as each message is sent, delivered, fails or is canceled.
// Deploy with JWT verification OFF. Requests must carry the token that
// send-campaign put in the StatusCallback URL.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const TWILIO_KEY_SECRET = Deno.env.get('TWILIO_API_KEY_SECRET') ?? '';
const TWILIO_SID = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '';
const TWILIO_KEY_SID = Deno.env.get('TWILIO_API_KEY_SID') ?? '';
const TWILIO_SERVICE = Deno.env.get('TWILIO_MESSAGING_SERVICE_SID') ?? '';
const OPT_OUT_FOOTER = 'Hội Tâm Linh: Nhắn STOP để ngừng nhận tin. Reply STOP to opt out.'; // same as send-campaign

// Members marked sms_only (phones that never receive MMS) get plain SMS. A text longer than SMS_LIMIT
// (5 SMS parts with Vietnamese accents) goes out as two messages, "(1/2)" and "(2/2)", cut at the
// paragraph, line, sentence or word closest to the middle. A picture is sent as a link.
// Same code in send-campaign.
const SMS_LIMIT = 335;
function smsTexts(text: string, mediaUrl: string | null): string[] {
  const full = (mediaUrl ? `${text}\n\nHình: ${mediaUrl}` : text).normalize('NFC').trim();
  if (full.length <= SMS_LIMIT) return [full];
  const middle = full.length / 2;
  for (const pattern of [/\n\s*\n/g, /\n/g, /[.!?…]\s+/g, /\s+/g]) {
    const cuts = [...full.matchAll(pattern)].map(match => match.index! + match[0].length)
      .filter(cut => Math.abs(cut - middle) <= full.length * 0.2)
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    if (cuts.length) return [`(1/2) ${full.slice(0, cuts[0]).trim()}`, `(2/2) ${full.slice(cuts[0]).trim()}`];
  }
  return [full];
}

// A failed campaign message is sent again once, this long after the failure.
const RETRY_MINUTES = 60;
// Errors a retry cannot fix: opted out (STOP), invalid number, landline, not a mobile number.
const NO_RETRY = new Set(['21610', '21211', '21612', '21614', '30006', '30034']);

async function expectedToken() {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`twilio-status:${TWILIO_KEY_SECRET}`));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

const MAPPED: Record<string, string> = {
  sent: 'sent',
  delivered: 'delivered',
  failed: 'failed',
  undelivered: 'failed',
  canceled: 'canceled'
};

function withOptOut(text: string): string {
  const body = String(text || '').trimEnd();
  return /\bSTOP\b/i.test(body) ? body : `${body}\n\n${OPT_OUT_FOOTER}`;
}

const showTime = (date: Date) => date.toLocaleString('vi-VN', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'numeric' });

// Schedule the same campaign message again with Twilio, RETRY_MINUTES from now.
// The row is claimed first (retry_count 0 -> 1) so a repeated callback cannot send twice.
// deno-lint-ignore no-explicit-any
async function scheduleRetry(admin: any, row: any, reason: string): Promise<boolean> {
  if (!TWILIO_SID || !TWILIO_KEY_SID || !TWILIO_SERVICE) return false;
  const { data: claimed } = await admin.from('message_recipients').update({ retry_count: 1 })
    .eq('id', row.id).eq('retry_count', 0).select('id');
  if (!claimed?.length) return true; // another callback already handled it
  const { data: campaign } = await admin.from('message_campaigns').select('message,media_url').eq('id', row.campaign_id).single();
  const { data: member } = row.member_id ? await admin.from('members').select('sms_opt_in,is_active,sms_only').eq('id', row.member_id).single() : { data: null };
  if (!campaign || (member && (!member.sms_opt_in || !member.is_active))) return false;

  const when = new Date(Date.now() + RETRY_MINUTES * 60000);
  // sms_only members get SMS again (both messages when the text was split), everyone else MMS.
  const smsOnly = Boolean(member?.sms_only);
  const body = withOptOut(row.message || campaign.message);
  const texts = smsOnly ? smsTexts(body, campaign.media_url) : [body];
  const sids: string[] = [];
  for (const [index, text] of texts.entries()) {
    const form = new URLSearchParams({
      MessagingServiceSid: TWILIO_SERVICE,
      To: row.destination,
      Body: text,
      ScheduleType: 'fixed',
      SendAt: new Date(when.getTime() + index * 60_000).toISOString(),
      StatusCallback: `${SUPABASE_URL}/functions/v1/twilio-status?token=${await expectedToken()}`
    });
    if (!smsOnly) form.append('SendAsMms', 'true');
    if (!smsOnly && campaign.media_url) form.append('MediaUrl', campaign.media_url);
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`${TWILIO_KEY_SID}:${TWILIO_KEY_SECRET}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.sid) break;
    sids.push(data.sid);
  }
  if (!sids.length) return false;
  await admin.from('message_recipients').update({
    status: 'scheduled',
    provider_message_id: sids[0],
    second_message_id: sids[1] ?? null,
    error_message: `${reason} — hẹn gửi lại lúc ${showTime(when)}`
  }).eq('id', row.id);
  return true;
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!TWILIO_KEY_SECRET || token !== (await expectedToken())) return new Response('Forbidden', { status: 403 });

  const params = new URLSearchParams(await req.text());
  const sid = params.get('MessageSid');
  const twilioStatus = params.get('MessageStatus') ?? '';
  const errorCode = params.get('ErrorCode');
  const mapped = MAPPED[twilioStatus];
  if (!sid || !/^[A-Z]{2}[0-9a-f]{32}$/i.test(sid) || !mapped) return new Response('ok');

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  // One-off replies sent from the inbox.
  await admin.from('sms_messages').update({ status: twilioStatus }).eq('provider_message_id', sid);

  // Campaign recipients. "sent" only moves a row forward from scheduled/sent.
  const { data: row } = await admin.from('message_recipients').select('id,campaign_id,member_id,status,destination,retry_count,message').or(`provider_message_id.eq.${sid},second_message_id.eq.${sid}`).maybeSingle();
  if (!row) return new Response('ok');
  if (mapped === 'sent' && row.status !== 'scheduled') return new Response('ok');

  const update: Record<string, unknown> = { status: mapped };
  if (mapped === 'sent' || mapped === 'delivered') { update.sent_at = new Date().toISOString(); update.error_message = row.retry_count ? 'Đã gửi lại thành công' : null; }
  if (mapped === 'failed') {
    update.error_message = `Twilio ${twilioStatus}${errorCode ? ` (lỗi ${errorCode})` : ''}`;
    if (!row.retry_count && !NO_RETRY.has(errorCode ?? '')) {
      const retried = await scheduleRetry(admin, row, String(update.error_message));
      if (retried) return new Response('ok');
    }
    if (row.retry_count) update.error_message = `${update.error_message} — gửi lại vẫn lỗi`;
  }
  // A text split in two counts as failed when either message fails, whatever the other one reports.
  const change = admin.from('message_recipients').update(update).eq('id', row.id);
  await (mapped === 'failed' ? change : change.neq('status', 'failed'));

  if (errorCode === '21610' && row.member_id) {
    await admin.from('members').update({ sms_opt_in: false }).eq('id', row.member_id);
  }

  // A scheduled campaign becomes "sent" once none of its messages are still waiting.
  if (row.status === 'scheduled' && mapped !== 'canceled') {
    const { count } = await admin.from('message_recipients').select('id', { count: 'exact', head: true })
      .eq('campaign_id', row.campaign_id).eq('status', 'scheduled');
    if (!count) await admin.from('message_campaigns').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', row.campaign_id).eq('status', 'scheduled');
  }
  return new Response('ok');
});
