// Admin-only: create an image with the OpenAI Images API for an MMS campaign.
// POST { prompt, size?: "1024x1024" | "1024x1536" | "1536x1024", quality?: "low" | "medium" | "high" }
//   -> { image: <base64 JPEG>, mime: "image/jpeg" }
// The image is not stored here; the admin page attaches it to the message
// (uploaded to message-media when the campaign is sent) or downloads it.
// Secrets: OPENAI_API_KEY (required), OPENAI_IMAGE_MODEL (optional, default gpt-image-1).
// Deploy with JWT verification OFF; the admin check below does the gating.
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
const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const MODEL = Deno.env.get('OPENAI_IMAGE_MODEL') || 'gpt-image-1';
const SIZES = ['1024x1024', '1024x1536', '1536x1024'];
const QUALITIES = ['low', 'medium', 'high'];

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData } = token ? await admin.auth.getUser(token) : { data: null };
  if (!userData?.user) return json({ error: 'Chưa đăng nhập.' }, 401);
  const { data: caller } = await admin.from('profiles').select('role,is_active').eq('id', userData.user.id).single();
  if (caller?.role !== 'admin' || !caller?.is_active) return json({ error: 'Chỉ quản trị viên mới được tạo ảnh.' }, 403);

  const input = await req.json().catch(() => ({}));
  if (input.action === 'status') return json({ configured: Boolean(OPENAI_KEY) });
  if (!OPENAI_KEY) return json({ error: 'Chưa cài OpenAI API key (OPENAI_API_KEY) trong Supabase.' }, 400);

  const prompt = String(input.prompt ?? '').trim();
  if (prompt.length < 3) return json({ error: 'Vui lòng mô tả hình muốn tạo.' }, 400);
  if (prompt.length > 4000) return json({ error: 'Mô tả quá dài (tối đa 4.000 ký tự).' }, 400);
  const size = SIZES.includes(input.size) ? input.size : '1024x1024';
  const quality = QUALITIES.includes(input.quality) ? input.quality : 'medium';

  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
    // JPEG keeps the file small enough for MMS (carriers prefer well under 1 MB).
    body: JSON.stringify({ model: MODEL, prompt, size, quality, n: 1, output_format: 'jpeg', output_compression: 80 })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `OpenAI trả lỗi ${response.status}`;
    const friendly = data?.error?.code === 'moderation_blocked' || /safety|moderation/i.test(message)
      ? 'OpenAI từ chối mô tả này (vi phạm quy định nội dung). Hãy đổi cách mô tả.'
      : response.status === 401 ? 'OpenAI API key không đúng hoặc đã bị thu hồi.'
      : response.status === 429 || /quota|billing/i.test(message) ? 'Tài khoản OpenAI hết hạn mức hoặc chưa nạp tiền.'
      : message;
    return json({ error: friendly }, 502);
  }
  const image = data?.data?.[0]?.b64_json;
  if (!image) return json({ error: 'OpenAI không trả về hình.' }, 502);
  return json({ image, mime: 'image/jpeg', size, quality });
});
