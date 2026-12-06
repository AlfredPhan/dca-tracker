// POST /v: web báo "có người mở trang" (chỉ nhận từ trang GitHub Pages của web).
// Thêm vị trí theo IP do Cloudflare cung cấp (tỉnh/thành, quốc gia, nhà mạng), KHÔNG gửi và không lưu IP,
// rồi chuyển sang bot "whale-alert" qua service binding (bot không có địa chỉ công khai cho việc này).
const ORIGIN = 'https://alfredphan.github.io';

export async function onRequest({ request, env }) {
  const cors = { 'access-control-allow-origin': ORIGIN, vary: 'origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
  }
  if (request.method !== 'POST' || request.headers.get('origin') !== ORIGIN) return new Response('Not found', { status: 404 });
  const text = await request.text();
  if (text.length > 3000) return new Response('Too large', { status: 413, headers: cors });
  let body;
  try { body = JSON.parse(text); } catch { return new Response('Bad request', { status: 400, headers: cors }); }
  const cf = request.cf || {};
  const geo = { city: cf.city, region: cf.region, country: cf.country, org: cf.asOrganization };
  try {
    const res = await env.BOT.visit(body, geo);
    return Response.json(res, { headers: { ...cors, 'cache-control': 'no-store' } });
  } catch (e) {
    return Response.json({ ok: false }, { status: 502, headers: cors });
  }
}
