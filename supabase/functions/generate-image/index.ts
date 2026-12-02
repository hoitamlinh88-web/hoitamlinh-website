// Admin-only: create an image with the OpenAI Images API for an MMS campaign.
// POST { prompt, size?: "1024x1024" | "1024x1536" | "1536x1024", quality?: "low" | "medium" | "high",
//        reference?: <base64 PNG, same size, transparent except the Hội logo> }
//   -> { image: <base64>, mime, model }
// With a reference the Images *edits* endpoint is used: the transparent area is painted and the
// model designs around the real logo instead of inventing one.
// POST { action: "status" } -> { configured }
// The image is not stored here; the admin page attaches it to the message
// (uploaded to message-media when the campaign is sent) or downloads it.
// Secrets: OPENAI_API_KEY (required), OPENAI_IMAGE_MODEL (optional: pin one model; otherwise the
// first model in MODELS that this OpenAI account can use is picked).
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
const MODELS = [Deno.env.get('OPENAI_IMAGE_MODEL'), 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.5', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1']
  .filter((model, index, list): model is string => Boolean(model) && list.indexOf(model) === index);
const SIZES = ['1024x1024', '1024x1536', '1536x1024'];
const QUALITIES = ['low', 'medium', 'high'];

// Errors that mean "try the next model" rather than "this request is bad".
const missingModel = (message: string) => /does not exist|model_not_found|do not have access|must be verified/i.test(message);
const rejectedOption = (message: string) => /unknown parameter|unrecognized|unsupported|does not support|not supported|invalid.*(output_format|output_compression|quality|size|input_fidelity)/i.test(message);

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

let referencePng: Uint8Array | null = null;

async function callOpenAI(model: string, body: Record<string, unknown>) {
  let response: Response;
  if (referencePng) {
    const form = new FormData();
    form.append('model', model);
    for (const [key, value] of Object.entries(body)) form.append(key, String(value));
    form.append('image', new Blob([referencePng], { type: 'image/png' }), 'reference.png');
    response = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST', headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: form
    });
  } else {
    response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, ...body })
    });
  }
  // deno-lint-ignore no-explicit-any
  const data: any = await response.json().catch(() => ({}));
  return { response, data };
}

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
  referencePng = null;
  if (typeof input.reference === 'string' && input.reference.length > 100) {
    if (input.reference.length > 8_000_000) return json({ error: 'Ảnh logo gửi lên quá lớn.' }, 400);
    try {
      referencePng = Uint8Array.from(atob(input.reference), character => character.charCodeAt(0));
    } catch {
      return json({ error: 'Ảnh logo gửi lên không hợp lệ.' }, 400);
    }
  }

  // JPEG keeps the file small enough for MMS (carriers prefer well under 1 MB).
  const full: Record<string, unknown> = { prompt, size, quality, n: 1, output_format: 'jpeg', output_compression: 80 };
  if (referencePng) full.input_fidelity = 'high'; // keep the logo as close to the original as possible
  let result = { response: null as Response | null, data: {} as any }; // deno-lint-ignore no-explicit-any
  let usedModel = '';
  let modelErrors = '';
  for (const model of MODELS) {
    result = await callOpenAI(model, full);
    if (!result.response!.ok && /input_fidelity/i.test(result.data?.error?.message || '')) {
      // Newer models keep reference images faithful on their own and reject this option.
      const { input_fidelity: _ignored, ...rest } = full;
      result = await callOpenAI(model, rest);
    }
    if (!result.response!.ok && rejectedOption(result.data?.error?.message || '')) {
      // This model rejects some options: retry once with only the basics.
      result = await callOpenAI(model, { prompt, size, quality, n: 1 });
      if (!result.response!.ok && rejectedOption(result.data?.error?.message || '')) result = await callOpenAI(model, { prompt, size, n: 1 });
    }
    usedModel = model;
    const message = result.data?.error?.message || '';
    if (result.response!.ok || !missingModel(message)) break;
    modelErrors += `${message} `;
  }

  const { response, data } = result;
  if (!response!.ok) {
    const message = data?.error?.message || `OpenAI trả lỗi ${response!.status}`;
    const friendly = data?.error?.code === 'moderation_blocked' || /safety system|moderation/i.test(message)
      ? 'OpenAI từ chối mô tả này (vi phạm quy định nội dung). Hãy đổi cách mô tả.'
      : response!.status === 401 ? 'OpenAI API key không đúng hoặc đã bị thu hồi.'
      : /must be verified/i.test(message + modelErrors) ? 'Tài khoản OpenAI cần xác minh tổ chức (platform.openai.com → Settings → Organization → Verify) mới dùng được model tạo ảnh.'
      : missingModel(message) ? `Tài khoản OpenAI chưa dùng được model tạo ảnh nào (${MODELS.join(', ')}).`
      : response!.status === 429 || /quota|billing/i.test(message) ? 'Tài khoản OpenAI hết hạn mức hoặc chưa nạp tiền.'
      : message;
    return json({ error: friendly }, 502);
  }

  let image = data?.data?.[0]?.b64_json as string | undefined;
  let mime = 'image/jpeg';
  if (!image && data?.data?.[0]?.url) {
    const download = await fetch(data.data[0].url);
    if (download.ok) {
      mime = download.headers.get('content-type') || 'image/png';
      image = toBase64(new Uint8Array(await download.arrayBuffer()));
    }
  } else if (image?.startsWith('iVBOR')) {
    mime = 'image/png';
  }
  if (!image) return json({ error: 'OpenAI không trả về hình.' }, 502);
  return json({ image, mime, size, quality, model: usedModel });
});
