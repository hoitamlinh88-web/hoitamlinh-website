// Admin-only: create an image with the OpenAI Images API for an MMS campaign.
// POST { prompt, size?: "1024x1024" | "1024x1536" | "1536x1024", quality?: "low" | "medium" | "high" }
//   -> { image: <base64 JPEG>, mime: "image/jpeg" }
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
const missingModel = (message: string) => /does not exist|model_not_found|not found|do not have access|must be verified/i.test(message);

async function toBase64(bytes: Uint8Array): Promise<string> {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function callOpenAI(model: string, body: Record<string, unknown>) {
  // JPEG keeps the file small enough for MMS (carriers prefer well under 1 MB).
  const full = { prompt, size, quality, n: 1, output_format: 'jpeg', output_compression: 80 };
  let response: Response | null = null;
  let data: any = {};
  let usedModel = '';
  let lastModelError = '';
  for (const model of MODELS) {
    ({ response, data } = await callOpenAI(model, full));
    // Newer/older models may reject some options: retry once with only the basics.
    if (!response.ok && /unknown parameter|unsupported|invalid.*(output_format|output_compression|quality|size)/i.test(data?.error?.message || '')) {
      ({ response, data } = await callOpenAI(model, { prompt, size, n: 1 }));
    }
    usedModel = model;
    if (response.ok || !missingModel(data?.error?.message || '')) break;
    lastModelError = data?.error?.message || '';
  }
  if (!response!.ok) {
    const message = data?.error?.message || `OpenAI trả lỗi ${response!.status}`;
    const friendly = data?.error?.code === 'moderation_blocked' || /safety|moderation/i.test(message)
      ? 'OpenAI từ chối mô tả này (vi phạm quy định nội dung). Hãy đổi cách mô tả.'
      : response!.status === 401 ? 'OpenAI API key không đúng hoặc đã bị thu hồi.'
      : /must be verified/i.test(message || lastModelError) ? 'Tài khoản OpenAI cần xác minh tổ chức (Settings → Organization → Verify) mới dùng được model tạo ảnh.'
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
      image = await toBase64(new Uint8Array(await download.arrayBuffer()));
    }
  } else if (image?.startsWith('iVBOR')) {
    mime = 'image/png';
  }
  if (!image) return json({ error: 'OpenAI không trả về hình.' }, 502);
  return json({ image, mime, size, quality, model: usedModel });
});
