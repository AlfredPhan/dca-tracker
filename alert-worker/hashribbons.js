// Hash Ribbons + bộ lọc MVRV: báo Telegram khi thợ đào đầu hàng đủ lâu và khi có tín hiệu mua.
//   Sức mạnh đào (hashrate) trung bình 30 ngày nằm dưới trung bình 60 ngày = thợ đào đầu hàng.
//   Tín hiệu mua: đường 30 ngày cắt lên lại sau ít nhất 20 ngày đầu hàng.
//   Chỉ coi là tín hiệu mạnh khi MVRV dưới 1.2. Số liệu kiểm tra lịch sử trong tin báo tự tính từ toàn bộ dữ liệu từ 2011
//   (hashTests/hashSum, cùng công thức với thẻ trên web): lãi/lỗ sau 1 năm và giá còn giảm thêm tối đa trong 1 năm sau tín hiệu.
// Dữ liệu Coin Metrics (số ngày hôm qua có khoảng 02:00–03:30 UTC), kiểm tra lúc 04:05 UTC = 11:05 sáng giờ VN.
// Cùng công thức với thẻ Hash Ribbons trên tab Tay to (bigplayers.js).

const KEY = 'hash:v1';
const DAY = 864e5;
const CM = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
const MIN_CAP = 20, MVRV_OK = 1.2;
const HEAD = '⛏ <b>Hash Ribbons</b>';
const fmt = (p) => '$' + Math.round(p).toLocaleString('en-US');
const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// full = toàn bộ lịch sử từ 2011 (chỉ tải khi cần thống kê cho tin báo), không thì 400 ngày gần nhất.
async function loadRows(end, full) {
  const start = full ? '2011-01-01' : new Date(end - 400 * DAY).toISOString().slice(0, 10);
  const res = await fetch(`${CM}?assets=btc&metrics=HashRate,PriceUSD,CapMVRVCur&frequency=1d&start_time=${start}&page_size=10000`);
  if (!res.ok) throw new Error('Coin Metrics HTTP ' + res.status);
  return ((await res.json()).data || []).map((x) => ({ d: x.time.slice(0, 10), h: +x.HashRate, p: +x.PriceUSD, m: +x.CapMVRVCur })).filter((x) => x.h > 0 && x.p > 0);
}

// Chạy lại toàn bộ chuỗi: trả về trạng thái cuối và các sự kiện (đầu hàng đủ 20 ngày, tín hiệu mua) kèm ngày.
export function hashRibbons(rows) {
  let s30 = 0, s60 = 0, cap = false, start = -1;
  const events = [];
  rows.forEach((x, i) => {
    s30 += x.h; s60 += x.h;
    if (i >= 30) s30 -= rows[i - 30].h;
    if (i >= 60) s60 -= rows[i - 60].h;
    if (i < 59) return;
    x.a = s30 / 30; x.b = s60 / 60;
    if (!cap && x.a < x.b) { cap = true; start = i; }
    else if (cap && x.a > x.b) {
      cap = false;
      if (i - start >= MIN_CAP) events.push({ type: 'buy', d: x.d, i, from: rows[start].d, days: i - start });
    }
    if (cap && i - start === MIN_CAP) events.push({ type: 'cap', d: x.d, i, from: rows[start].d });
  });
  const last = rows[rows.length - 1];
  return { last, cap, capFrom: cap ? rows[start].d : null, capDays: cap ? rows.length - 1 - start : 0, events };
}

// Một dòng tóm tắt (dùng cho báo cáo tháng).
export function hashLine(hs) {
  const { last } = hs;
  const lb = hs.events.filter((e) => e.type === 'buy').pop();
  const recent = lb && hs.last.d === lb.d ? lb : null;
  const st = hs.cap
    ? (hs.capDays >= MIN_CAP ? `thợ đào đầu hàng <b>${hs.capDays} ngày</b> (từ ${dm(hs.capFrom)}), chờ đường 30 ngày cắt lên` : `thợ đào bắt đầu đầu hàng (${hs.capDays} ngày, cần đủ ${MIN_CAP})`)
    : recent ? 'vừa có tín hiệu mua' : 'bình thường';
  return `⛏ Hash Ribbons: ${st}` + (lb ? `\n    Tín hiệu mua gần nhất: ${dm(lb.d)}/${lb.d.slice(0, 4)} (MVRV ${lb.m != null ? lb.m.toFixed(2) : '?'})` : '') +
    ` · MVRV hiện ${last.m.toFixed(2)}${last.m < MVRV_OK ? ' (đạt bộ lọc dưới 1.2)' : ''}`;
}

export async function hashData(end, full) {
  const rows = await loadRows(end, full);
  const hs = hashRibbons(rows);
  for (const e of hs.events) e.m = rows[e.i].m, e.p = rows[e.i].p;
  hs.rows = rows;
  return hs;
}

// Kiểm tra lịch sử mọi tín hiệu mua (cùng công thức với thẻ Hash Ribbons trên web, bigplayers.js):
//   ret = lãi/lỗ sau 365 ngày (null nếu chưa đủ), dd = giá đóng cửa thấp nhất trong 365 ngày sau so với giá lúc báo.
export function hashTests(hs) {
  const r = hs.rows;
  return hs.events.filter((e) => e.type === 'buy').map((e) => {
    const x = r[e.i], f = r[e.i + 365];
    const mn = Math.min(...r.slice(e.i, e.i + 365).map((y) => y.p));
    return { d: x.d, m: x.m, p: x.p, ret: f ? f.p / x.p - 1 : null, dd: mn / x.p - 1 };
  });
}
// Tóm tắt một nhóm: số lần có lãi sau 1 năm, lãi TB, giá còn giảm thêm TB (mọi tín hiệu, cả lần chưa đủ 1 năm) và tệ nhất (%).
export function hashSum(list) {
  const done = list.filter((x) => x.ret != null), win = done.filter((x) => x.ret > 0).length;
  const avg = (a, k) => (a.length ? a.reduce((s, x) => s + x[k], 0) / a.length * 100 : 0);
  return { n: list.length, done: done.length, win, avgRet: avg(done, 'ret'), avgDd: avg(list, 'dd'), worstDd: Math.min(0, ...list.map((x) => x.dd)) * 100 };
}
const sp = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`;
const sumText = (s) => !s.n ? 'chưa có lần nào'
  : (s.done ? `${s.win}/${s.done} lần có lãi sau 1 năm (TB ${sp(s.avgRet)})` : `${s.n} lần, chưa lần nào đủ 1 năm`) +
    `, giá còn giảm thêm TB ${sp(s.avgDd)}, tệ nhất ${sp(s.worstDd)}`;
// Thống kê cho tin báo, chia theo bộ lọc MVRV; bỏ chính tín hiệu đang báo (skip = ngày của nó).
export function hashStats(hs, skip) {
  const t = hashTests(hs).filter((x) => x.d !== skip);
  const good = hashSum(t.filter((x) => x.m < MVRV_OK)), badList = t.filter((x) => x.m >= MVRV_OK);
  const recentBad = badList.slice(-2).map((x) => `${dm(x.d)}/${x.d.slice(0, 4)} (MVRV ${x.m.toFixed(2)}, giảm thêm ${sp(x.dd * 100)})`).join(', ');
  return { from: hs.rows[0].d.slice(0, 4), good, goodText: sumText(good), badText: sumText(hashSum(badList)), recentBad };
}

function eventMessage(e, ts) {
  if (e.type === 'cap') {
    return `${HEAD}\nThợ đào đã <b>đầu hàng đủ ${MIN_CAP} ngày</b> (sức mạnh đào trung bình 30 ngày nằm dưới 60 ngày từ ${dm(e.from)}).\n` +
      `Thợ đào thua lỗ phải tắt máy và bán BTC, thường xảy ra ở giai đoạn cuối của nhịp giảm. MVRV ${e.m.toFixed(2)}${e.m < MVRV_OK ? ' (dưới 1.2, đạt bộ lọc)' : ''}.\n` +
      `<i>Chưa phải tín hiệu mua: chờ đường 30 ngày cắt lên lại, bot sẽ báo.</i>`;
  }
  if (e.m < MVRV_OK) {
    return `${HEAD} · 🟢 <b>TÍN HIỆU MUA MẠNH</b>\nSức mạnh đào trung bình 30 ngày <b>cắt lên lại</b> đường 60 ngày ngày ${dm(e.d)}, sau ${e.days} ngày thợ đào đầu hàng (từ ${dm(e.from)}).\n` +
      `MVRV <b>${e.m.toFixed(2)}</b> (dưới 1.2): đạt bộ lọc. BTC ${fmt(e.p)} (giá đóng cửa ngày đó).\n` +
      (ts ? `Kiểm tra từ ${ts.from}, các lần MVRV dưới 1.2: ${ts.goodText}.\n` : '') +
      `👉 Có thể <b>tăng mức mua</b>, vẫn chia nhiều phần, không dồn hết.`;
  }
  return `${HEAD} · ⚪ tín hiệu yếu\nĐường 30 ngày cắt lên lại ngày ${dm(e.d)} (sau ${e.days} ngày đầu hàng), nhưng MVRV ${e.m.toFixed(2)} còn cao (trên 1.2).\n` +
    (ts ? `Kiểm tra từ ${ts.from}, các lần MVRV từ 1.2 trở lên: ${ts.badText} (nhóm MVRV dưới 1.2 chỉ giảm thêm TB ${sp(ts.good.avgDd)})` +
      `${ts.recentBad ? `. Gần nhất: ${ts.recentBad}` : ''}.\n` : '') +
    `<b>Không tăng mức mua</b> chỉ vì tín hiệu này.`;
}

export async function hashCheck({ storage, end }) {
  let st = await storage.get(KEY);
  if (st && end % DAY !== 4 * 3600e3 + 5 * 60e3 && end - st.at < 2 * DAY) return [];
  if (!st && end % 300e3) return []; // lần đầu: thử mỗi 5 phút cho tới khi lấy được dữ liệu
  const hs = await hashData(end);
  const out = [];
  // Thống kê cần toàn bộ lịch sử từ 2011: chỉ tải khi có tin cần gửi; tải lỗi thì vẫn gửi tin, không kèm thống kê.
  const stats = async (skip) => { try { return hashStats(await hashData(end, true), skip); } catch { return null; } };
  if (!st) {
    st = { last: hs.last.d };
    const ts = await stats();
    out.push(`${HEAD} · bắt đầu theo dõi\n${hashLine(hs)}\n\n` +
      `Bot sẽ báo khi: thợ đào đầu hàng đủ ${MIN_CAP} ngày · đường 30 ngày cắt lên lại (tín hiệu mua). ` +
      `Tín hiệu chỉ mạnh khi MVRV dưới 1.2` + (ts ? ` (kiểm tra từ ${ts.from}: ${ts.good.win}/${ts.good.done} lần có lãi sau 1 năm).` : '.'));
  } else {
    for (const e of hs.events) if (e.d > st.last) out.push(eventMessage(e, e.type === 'buy' ? await stats(e.d) : null));
    st.last = hs.last.d;
  }
  st.at = end;
  await storage.put(KEY, st);
  return out;
}
