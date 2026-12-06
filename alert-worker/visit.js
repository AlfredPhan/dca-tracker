// Báo Telegram khi web được mở từ thiết bị lạ (không phải thiết bị của chủ). Chỉ báo lần đầu mỗi thiết bị.
//   Web (visit.js ở thư mục gốc) gửi: mã ngẫu nhiên của trình duyệt + thông tin máy (trình duyệt, màn hình, múi giờ...).
//   Trang Cloudflare Pages "dca-visit" thêm vị trí theo IP (tỉnh/thành, nhà mạng), không gửi và không lưu IP.
//   Thiết bị của chủ: mở web bằng link bí mật #toi=<OWNER_CODE> một lần trên mỗi máy (OWNER_CODE là secret, không nằm trong code).
// Trình duyệt không có mã phần cứng thật: xóa dữ liệu web, tab ẩn danh, trình duyệt khác (hoặc Safari tự xóa sau 7 ngày không mở)
// sẽ thành "thiết bị mới".

const KEY = 'visit:v1';
const MAX_SEEN = 500;      // nhớ tối đa 500 thiết bị lạ gần nhất
const MAX_PER_HOUR = 10;   // chống spam: tối đa 10 tin thiết bị lạ mỗi giờ

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const cut = (s, n) => String(s ?? '').slice(0, n);

// Đoán đời iPhone theo kích thước màn hình (điểm CSS) và tỉ lệ điểm ảnh. Chế độ "phóng to màn hình" có thể làm lệch.
const IPHONES = {
  '320x568@2': 'iPhone 5s / SE (đời 1)',
  '375x667@2': 'iPhone 6 / 7 / 8 / SE (đời 2, 3)',
  '414x736@3': 'iPhone 6 Plus / 7 Plus / 8 Plus',
  '375x812@3': 'iPhone X / XS / 11 Pro / 12 mini / 13 mini',
  '414x896@3': 'iPhone XS Max / 11 Pro Max',
  '414x896@2': 'iPhone XR / 11',
  '390x844@3': 'iPhone 12 / 13 / 14',
  '428x926@3': 'iPhone 12 Pro Max / 13 Pro Max / 14 Plus',
  '393x852@3': 'iPhone 14 Pro / 15 / 15 Pro / 16',
  '430x932@3': 'iPhone 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus',
  '402x874@3': 'iPhone 16 Pro / 17 Pro',
  '440x956@3': 'iPhone 16 Pro Max / 17 Pro Max',
};

export function describe(d = {}) {
  const ua = String(d.ua || '');
  const touch = +d.mtp > 1, dpr = Math.round(+d.dpr || 1);
  // Điện thoại/máy tính bảng: quy về chiều dọc (cạnh ngắn × cạnh dài) để so bảng iPhone; máy tính giữ nguyên.
  const w = touch ? Math.min(+d.w || 0, +d.h || 0) : +d.w || 0, h = touch ? Math.max(+d.w || 0, +d.h || 0) : +d.h || 0;
  let os = 'Không rõ', dev = '';
  let m;
  if ((m = ua.match(/iPhone OS (\d+)[_.](\d+)/))) { os = `iOS ${m[1]}.${m[2]}`; dev = IPHONES[`${w}x${h}@${dpr}`] ? `giống ${IPHONES[`${w}x${h}@${dpr}`]}` : 'iPhone'; }
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) { os = (m = ua.match(/OS (\d+)[_.](\d+)/)) ? `iPadOS ${m[1]}.${m[2]}` : 'iPadOS'; dev = 'iPad'; }
  else if ((m = ua.match(/Android (\d+(?:\.\d+)?)/))) { os = `Android ${m[1]}`; dev = (ua.match(/Android [^;]+; ([^;)]+?)(?: Build|\))/) || [])[1] || 'Android'; }
  else if (/Windows NT 10/.test(ua)) { os = 'Windows 10/11'; dev = 'máy tính Windows'; }
  else if (/Windows/.test(ua)) { os = 'Windows'; dev = 'máy tính Windows'; }
  else if (/Macintosh/.test(ua)) { os = 'macOS'; dev = 'máy Mac'; }
  else if (/CrOS/.test(ua)) { os = 'ChromeOS'; dev = 'Chromebook'; }
  else if (/Linux/.test(ua)) { os = 'Linux'; dev = 'máy Linux'; }
  const br = /FBAN|FBAV/.test(ua) ? 'Facebook (trình duyệt trong app)' : /Zalo/i.test(ua) ? 'Zalo (trình duyệt trong app)'
    : /Instagram/.test(ua) ? 'Instagram (trong app)' : /Line\//.test(ua) ? 'LINE (trong app)'
    : /EdgA?\/|EdgiOS/.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /CocCoc/.test(ua) ? 'Cốc Cốc' : /Safari\//.test(ua) ? 'Safari' : 'Không rõ';
  const screen = w && h ? `${w}×${h}${dpr > 1 ? ` @${dpr}x` : ''}` : '?';
  return `📱 ${esc(dev || 'Không rõ')} · ${esc(os)} · ${esc(br)}\n🖥 Màn hình ${screen}${touch ? ' (cảm ứng)' : ''} · múi giờ ${esc(cut(d.tz, 40) || '?')} · ngôn ngữ ${esc(cut(d.lang, 20) || '?')}`;
}

function place(g = {}) {
  const parts = [g.city, g.region && g.region !== g.city ? g.region : '', g.country].filter(Boolean).map((x) => esc(cut(x, 60)));
  return (parts.join(', ') || 'Không rõ vị trí') + (g.org ? ` · ${esc(cut(g.org, 80))}` : '');
}

const vnTime = (t) => {
  const d = new Date(t + 7 * 3600e3), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

// So sánh mã chủ với thời gian không phụ thuộc vị trí ký tự sai.
function sameCode(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// body = { id, own?, d: { ua, w, h, dpr, tz, lang, mtp, ref } }, geo = { city, region, country, org } (từ Cloudflare).
// Trả về { ok, owner } cho web: owner = true thì web ghi nhớ và không gửi nữa.
export async function visitCheck({ storage, env, body, geo, send, now = Date.now() }) {
  const id = String(body?.id || '');
  if (!/^[a-z0-9]{16,40}$/.test(id)) return { ok: false };
  const st = (await storage.get(KEY)) || { owners: {}, seen: {}, hour: 0, count: 0, total: 0 };
  const d = body.d || {}, desc = describe(d), where = place(geo);

  if (body.own) {
    if (!sameCode(String(body.own), String(env.OWNER_CODE || '').trim())) return { ok: true, owner: false, badCode: true };
    const isNew = !st.owners[id];
    st.owners[id] = { at: now, desc: cut(desc, 300) };
    delete st.seen[id];
    await storage.put(KEY, st);
    if (isNew) await send(`✅ <b>Đã ghi nhận thiết bị của bạn</b> (${Object.keys(st.owners).length} thiết bị)\n${desc}\n📍 ${where}\n` +
      `Thiết bị này mở web sẽ không bị báo nữa. Nếu không phải bạn vừa mở link bí mật, hãy đổi mã OWNER_CODE.`);
    return { ok: true, owner: true };
  }
  if (st.owners[id]) return { ok: true, owner: true };
  if (st.seen[id]) { st.seen[id].last = now; st.seen[id].n++; await storage.put(KEY, st); return { ok: true, owner: false }; }

  // Thiết bị lạ mới: ghi nhớ rồi báo (giới hạn số tin mỗi giờ).
  const hour = Math.floor(now / 3600e3);
  if (st.hour !== hour) { st.hour = hour; st.count = 0; }
  st.count++;
  st.total = (st.total || 0) + 1;
  st.seen[id] = { first: now, last: now, n: 1, desc: cut(desc, 300), where: cut(where, 200) };
  const ids = Object.keys(st.seen);
  if (ids.length > MAX_SEEN) ids.sort((a, b) => st.seen[a].last - st.seen[b].last).slice(0, ids.length - MAX_SEEN).forEach((k) => delete st.seen[k]);
  await storage.put(KEY, st);
  const ref = cut(d.ref, 80);
  if (st.count <= MAX_PER_HOUR) {
    await send(`👀 <b>Thiết bị lạ mở website</b>\n${desc}\n📍 ${where} (theo IP)\n🕒 ${vnTime(now)} giờ VN` +
      `${ref ? ` · đến từ ${esc(ref)}` : ' · mở trực tiếp'}\n<i>Thiết bị lạ thứ ${st.total}.</i>`);
  } else if (st.count === MAX_PER_HOUR + 1) {
    await send(`⚠️ <b>Quá nhiều thiết bị lạ</b> mở website trong giờ này (hơn ${MAX_PER_HOUR}). Tạm ngưng báo tới hết giờ.`);
  }
  return { ok: true, owner: false };
}
