'use strict';
// ---------- Kế hoạch tự động: mức tự cập nhật theo giá trực tiếp (cùng công thức với bot, alert-worker/btcauto.js và altauto.js) ----------
// BTC: Fib hồi thang log của đợt giảm từ đỉnh chu kỳ (đỉnh/đáy tự cập nhật), vùng mua = giá vốn chung (MVRV) × hệ số.
// Altcoin: đỉnh/đáy 90 ngày gần nhất. Coin bán: 2 mức hồi kế tiếp phía trên giá. Coin giữ: vùng DCA theo đáy 90 ngày.
// Tính trên trình duyệt từ nến ngày Binance (tải lại mỗi 10 phút) + giá trực tiếp 30 giây, nên không phải chờ bot.

const AP_TOP_FROM = Date.UTC(2025, 9, 1);
const AP_FIB = [0.236, 0.382, 0.5, 0.618, 0.786];
const AP_FIB_NOTE = {
  0.236: 'nhịp hồi đầu tiên, hay bị bán lại',
  0.382: 'kháng cự chính của nhịp hồi trong thị trường giảm',
  0.5: 'hồi một nửa đợt giảm (thang log)',
  0.618: 'vượt và giữ được = khả năng cao đã đảo chiều',
  0.786: 'gần như lấy lại toàn bộ đợt giảm',
};
const AP_BUY = [
  { m: 0.9, note: 'vùng đáy lịch sử bắt đầu' },
  { m: 0.8, note: 'giữa vùng đáy lịch sử' },
  { m: 0.75, note: 'đáy 2022' },
  { m: 0.69, note: 'đáy 2018' },
  { m: 0.62, note: 'vùng hoảng loạn' },
  { m: 0.56, note: 'đáy 2015, sâu nhất lịch sử' },
];
const AP_ALT_FIB = [0.236, 0.382, 0.5, 0.618];
const AP_DCA = [1, 0.85, 0.72];
const AP_CUT = 0.65;
// Danh sách coin mặc định (giống PLAN trong wrangler.toml); bot gửi danh sách thật qua data/status.json.
const AP_PLAN = [['APT', 'sell'], ['OP', 'sell'], ['LDO', 'keep'], ['ARB', 'keep'], ['TIA', 'keep']];

const ap = { btc: null, alt: {}, at: 0, p: null };
const apK = (x) => ({ t: x[0], h: +x[2], l: +x[3], c: +x[4] });

// Nến ngày BTC từ mốc tìm đỉnh tới hôm nay (Binance trả tối đa 1000 nến mỗi lần nên tải nối tiếp).
async function apBtcDays() {
  let from = AP_TOP_FROM, out = [];
  for (let i = 0; i < 5; i++) {
    const k = await getJson(`${SPOT_API}/klines?symbol=BTCUSDT&interval=1d&startTime=${from}&limit=1000`);
    out = out.concat(k);
    if (k.length < 1000) break;
    from = k[k.length - 1][0] + 864e5;
  }
  return out;
}

function apLoad(coins) {
  const want = coins.filter((c) => !(c in ap.alt));
  if (ap.btc && !want.length && Date.now() - ap.at < 10 * 60e3) return Promise.resolve();
  if (!ap.p) ap.p = Promise.all([
    apBtcDays().then((k) => { ap.btc = k.map(apK); }),
    // Coin không có cặp USDT: ghi null để không tải lại liên tục.
    ...coins.map((c) => getJson(`${SPOT_API}/klines?symbol=${c}USDT&interval=1d&limit=100`).then((k) => { ap.alt[c] = k.map(apK); }).catch(() => { ap.alt[c] = null; })),
  ]).then(() => { ap.at = Date.now(); }).finally(() => { ap.p = null; });
  return ap.p;
}

// Có cần tải lại nến không (chưa có, thiếu coin, hoặc quá 10 phút).
const apStale = (coins) => !ap.p && (!ap.btc || coins.some((c) => !(c in ap.alt)) || Date.now() - ap.at > 10 * 60e3);

// ---------- BTC ----------
function apBtc(live, real) {
  const k = ap.btc;
  if (!k?.length) return null;
  let iTop = 0;
  k.forEach((c, i) => { if (c.h > k[iTop].h) iTop = i; });
  let top = k[iTop].h, topT = k[iTop].t, low = top, lowT = topT;
  // Đáy tính từ nến sau nến đỉnh (đáy của chính nến đỉnh có thể nằm trước lúc lập đỉnh).
  for (let i = iTop + 1; i < k.length; i++) if (k[i].l < low) { low = k[i].l; lowT = k[i].t; }
  if (live && live > top) { top = live; topT = Date.now(); low = live; lowT = topT; }
  if (live && live < low) { low = live; lowT = Date.now(); }
  const fib = AP_FIB.map((L) => ({ L, p: low * Math.pow(top / low, L) }));
  const zones = real ? AP_BUY.map((z) => ({ ...z, p: real * z.m, hit: low <= real * z.m })) : [];
  return { top, topT, low, lowT, fib, zones, real };
}

// ---------- Altcoin ----------
// bot = { D, W } bot gửi qua data/status.json (nếu có): dùng đúng mức bot đang báo.
function apAlt(coin, mode, live, bot) {
  const k = ap.alt[coin];
  if (!k || k.length < 30) return null;
  const k90 = k.slice(-90), today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const past = k90.filter((c) => c.t < today);
  const H = Math.max(...k90.map((c) => c.h), live || 0);
  const A = Math.min(...k90.map((c) => c.l), live || Infinity);
  // D: đáy 90 ngày chốt mỗi sáng (không tính nến hôm nay), giá thủng cả 3 vùng thì tính lại theo đáy mới (giống bot).
  let D = bot?.D > 0 ? bot.D : Math.min(...past.map((c) => c.l));
  if (A < D * AP_DCA[AP_DCA.length - 1]) D = A;
  // W: đáy 90 ngày chốt đầu tuần (thứ Hai 7:00 giờ VN).
  const dow = (new Date(today).getUTCDay() + 6) % 7, monday = today - dow * 864e5;
  const wk = k.filter((c) => c.t < monday).slice(-89).concat(k.filter((c) => c.t === monday));
  const W = bot?.W > 0 ? bot.W : Math.min(...wk.map((c) => c.l));
  const g = { H, A, D, W };
  if (mode === 'sell') {
    const ladder = AP_ALT_FIB.map((L) => ({ k: `Fib ${L}`, p: A * Math.pow(H / A, L) }));
    if (D > A * 1.001) ladder.push({ k: 'đáy cũ', p: D });
    ladder.sort((a, b) => a.p - b.p);
    return { g, ladder, zones: live ? ladder.filter((x) => x.p > live).slice(0, 2) : ladder.slice(0, 2), stop: { k: 'đáy cũ', p: D, frame: 'ngày' } };
  }
  const ladder = AP_DCA.map((f, i) => ({ k: i ? `đáy −${Math.round((1 - f) * 100)}%` : 'đáy 90 ngày', p: D * f }));
  return { g, ladder, zones: ladder, stop: { k: 'cắt lỗ', p: W * AP_CUT, frame: 'tuần' } };
}

// Danh sách coin + chế độ: lấy từ bot (data/status.json), chưa có thì dùng mặc định.
function apPlanList(status) {
  const pl = status?.plan;
  if (Array.isArray(pl) && pl.length) return pl.map((c) => [c.coin, c.mode]);
  return AP_PLAN;
}
