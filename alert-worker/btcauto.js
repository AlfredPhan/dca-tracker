// Kế hoạch BTC tự động: các mức tự cập nhật theo giá, không cần sửa tay.
// Bật bằng ELLIOTT_BTC = "auto" (Fib tự động) và BTC_BUY = "auto" (vùng mua theo MVRV) trong wrangler.toml.
//
// 1) Fib tự động của đợt giảm (thay cho cách đếm sóng Elliott đặt tay):
//    Đỉnh = giá cao nhất từ 1/10/2025 (đỉnh chu kỳ 126K), đáy = giá thấp nhất từ sau đỉnh, cập nhật mỗi phút.
//    Mức hồi Fib (thang log) 0.236 / 0.382 / 0.5 / 0.618 / 0.786 tính lại mỗi khi có đáy mới.
//    Báo: đáy mới (thấp hơn đáy đã báo ít nhất 3%), giá hồi chạm từng mức Fib. 7:01 sáng: tóm tắt.
// 2) Vùng mua BTC theo MVRV: giá vốn chung (realized price, Coin Metrics, cập nhật mỗi ngày) × hệ số.
//    Hệ số lấy từ đáy các chu kỳ trước: 0.9 (vùng đáy lịch sử bắt đầu), 0.8, 0.75 (đáy 2022), 0.69 (đáy 2018),
//    0.62, 0.56 (đáy 2015). Giá vốn đổi thì giá của từng vùng đổi theo.
//    Xác nhận: nến tuần đóng trên giá vốn chung (sớm), MVRV giữ trên 1 suốt 30 ngày (chắc, cảnh báo này nằm ở mvrv.js).
// Cùng công thức với thẻ "BTC tự động" trên web (autoplan.js).

import { rsiSeries, bigCloses } from './elliott.js';

const KEY = 'btcauto:v1';
const DAY = 864e5;
const CM = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
export const TOP_FROM = Date.UTC(2025, 9, 1); // tìm đỉnh chu kỳ từ 1/10/2025
export const FIB = [0.236, 0.382, 0.5, 0.618, 0.786];
export const BUY_ZONES = [
  { m: 0.9, note: 'vùng đáy lịch sử bắt đầu' },
  { m: 0.8, note: 'giữa vùng đáy lịch sử' },
  { m: 0.75, note: 'đáy 2022' },
  { m: 0.69, note: 'đáy 2018' },
  { m: 0.62, note: 'vùng hoảng loạn' },
  { m: 0.56, note: 'đáy 2015, sâu nhất lịch sử' },
];
const NEW_LOW = 0.03;      // đáy mới thấp hơn đáy đã báo ít nhất 3% mới báo
const LOW_GAP = 2 * 3600e3; // và cách lần báo trước ít nhất 2 giờ (trừ khi thấp hơn 8%)
const HEAD = '🌊 <b>BTC tự động</b>';

const fmt = (p) => '$' + Math.round(p).toLocaleString('en-US');
const pct = (a, b) => `${a >= b ? '+' : ''}${((a / b - 1) * 100).toFixed(1)}%`;
const dmy = (t) => { const d = new Date(t + 7 * 3600e3); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };

// Mức hồi Fib thang log từ đáy lên đỉnh.
export const fibLevels = (top, low) => FIB.map((L) => ({ L, p: low * Math.pow(top / low, L) }));
const FIB_NOTE = {
  0.236: 'nhịp hồi đầu tiên, hay bị bán lại',
  0.382: 'kháng cự chính của nhịp hồi trong thị trường giảm',
  0.5: 'hồi một nửa đợt giảm (thang log)',
  0.618: 'vượt và giữ được = khả năng cao đã đảo chiều xu hướng',
  0.786: 'gần như lấy lại toàn bộ đợt giảm',
};

async function realPrice(storage, end, st) {
  const mv = await storage.get('mvrv:btc');
  if (mv?.real > 0 && end - (mv.realAt || 0) < 3 * DAY) return mv.real;
  // mvrv.js chưa có số mới: dùng số tự lấy trong 12 giờ qua, hết hạn mới gọi lại Coin Metrics (mỗi giờ tối đa 1 lần khi lỗi).
  if (st?.real > 0 && end - (st.realAt || 0) < 12 * 3600e3) return st.real;
  if (st && end - (st.realTry || 0) < 3600e3) return st.real || null;
  if (st) st.realTry = end;
  const start = new Date(end - 10 * DAY).toISOString().slice(0, 10);
  const res = await fetch(`${CM}?assets=btc&metrics=CapMVRVCur,PriceUSD&frequency=1d&start_time=${start}`);
  if (!res.ok) throw new Error('Coin Metrics HTTP ' + res.status);
  const rows = ((await res.json()).data || []).filter((r) => +r.PriceUSD > 0 && +r.CapMVRVCur > 0);
  if (!rows.length) throw new Error('Coin Metrics: không có dữ liệu');
  const r = rows[rows.length - 1];
  return +r.PriceUSD / +r.CapMVRVCur;
}

// Đỉnh và đáy của đợt giảm từ nến ngày Binance (lúc bắt đầu hoặc khi trạng thái hỏng).
async function initRange(getJson, host, end) {
  // Binance trả tối đa 1000 nến mỗi lần: tải nối tiếp tới hôm nay.
  let k = [], from = TOP_FROM;
  for (let i = 0; i < 5; i++) {
    const part = await getJson(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&startTime=${from}&limit=1000`);
    k = k.concat(part);
    if (part.length < 1000) break;
    from = part[part.length - 1][0] + DAY;
  }
  let iTop = 0;
  k.forEach((c, i) => { if (+c[2] > +k[iTop][2]) iTop = i; });
  let iLow = iTop;
  for (let i = iTop; i < k.length; i++) if (+k[i][3] < +k[iLow][3]) iLow = i;
  return { top: +k[iTop][2], topT: k[iTop][0], low: +k[iLow][3], lowT: k[iLow][0], last: +k[k.length - 1][4] };
}

export function buyStatus(real, low, price) {
  return BUY_ZONES.map((z) => ({ ...z, p: real * z.m, hit: low <= real * z.m, inZone: price != null && price <= real * z.m }));
}

function planLines(st, real, price) {
  const zones = buyStatus(real, st.low, price);
  const next = zones.find((z) => !z.hit);
  return zones.map((z) => `${z.hit ? '✓' : z === next ? '▶' : '•'} MVRV ${z.m} ≈ <b>${fmt(z.p)}</b>${price ? ` (${pct(z.p, price)})` : ''} · ${z.note}`).join('\n');
}

function fibText(st, price) {
  return fibLevels(st.top, st.low).map(({ L, p }) => `${price >= p ? '✓' : '•'} Fib ${L} <b>${fmt(p)}</b> (${pct(p, price)})`).join('\n');
}

// Tóm tắt 7:01 sáng (thay cho tóm tắt Elliott khi ELLIOTT_BTC = "auto").
async function daily(st, real, getJson, host, end, doBuy) {
  const d = await getJson(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&endTime=${end - 61e3}&limit=200`);
  const rsi = rsiSeries(d.map((c) => +c[4]));
  const close = +d[d.length - 1][4], r = rsi[rsi.length - 1];
  const fib = fibLevels(st.top, st.low), nextF = fib.find((x) => x.p > close);
  const lines = [`${HEAD} · tóm tắt sáng`,
    `Đóng nến ngày: <b>${fmt(close)}</b> · RSI ngày ${r.toFixed(1)}`,
    `Đợt giảm: đỉnh ${fmt(st.top)} (${dmy(st.topT)}) → đáy <b>${fmt(st.low)}</b> (${dmy(st.lowT)}), ${pct(st.low, st.top)} · nay ${pct(close, st.low)} từ đáy`,
    nextF ? `Mức hồi kế tiếp: Fib ${nextF.L} <b>${fmt(nextF.p)}</b> (${pct(nextF.p, close)}) · ${FIB_NOTE[nextF.L]}` : '🚀 Đã vượt mọi mức Fib của đợt giảm'];
  if (real) {
    const m = close / real, zones = buyStatus(real, st.low, close), next = zones.find((z) => !z.hit);
    lines.push(`MVRV ${m.toFixed(2)} (giá vốn chung ${fmt(real)})` +
      (doBuy ? (next ? ` · vùng mua kế tiếp MVRV ${next.m} ≈ <b>${fmt(next.p)}</b> (${pct(next.p, close)})` : ' · đã chạm mọi vùng mua') : ''));
  }
  try { lines.push(...await bigCloses({ w3: st.low }, getJson, host, end)); } catch (e) { console.log('btcauto closes', e.message); }
  return lines.join('\n');
}

export async function btcAutoCheck({ storage, getJson, host, end, ranges, fib = true, buy = true, site }) {
  if (!host || (!fib && !buy)) return [];
  const out = [];
  let st = await storage.get(KEY);
  let real = null;
  try { real = await realPrice(storage, end, st); } catch (e) { console.log('btcauto real', e.message); }
  const cfg = `${fib ? 'f' : ''}${buy ? 'b' : ''}`;

  if (!st || st.cfg !== cfg) {
    const r = await initRange(getJson, host, end);
    // wkAbove = null: chưa biết nến tuần trước, lần kiểm tra thứ Hai đầu tiên chỉ ghi lại, không báo.
    st = { cfg, ...r, alertLow: r.low, alertLowAt: end, fibSent: {}, buySent: {}, wkAbove: null };
    for (const { L, p } of fibLevels(st.top, st.low)) if (r.last >= p) st.fibSent[L] = 1;
    if (real) for (const z of buyStatus(real, st.low, r.last)) if (z.hit) st.buySent[z.m] = 1;
    out.push(`${HEAD} · bắt đầu theo dõi (mức tự cập nhật theo giá)\n` +
      `Đợt giảm: đỉnh ${fmt(st.top)} (${dmy(st.topT)}) → đáy <b>${fmt(st.low)}</b> (${dmy(st.lowT)}), ${pct(st.low, st.top)}. BTC hiện ${fmt(r.last)}.\n` +
      (fib ? `\n<b>Mức hồi Fib</b> (tự tính lại khi có đáy mới):\n${fibText(st, r.last)}\n` : '') +
      (buy && real ? `\n<b>Vùng mua theo MVRV</b> (giá vốn chung ${fmt(real)}, tự cập nhật mỗi ngày):\n${planLines(st, real, r.last)}\n` +
        `Xác nhận đáy: nến tuần đóng trên giá vốn chung (sớm) → MVRV giữ trên 1 suốt 30 ngày (chắc chắn): mua nốt phần còn lại.\n` : '') +
      `\n<i>Bot tự báo: đáy mới, giá hồi chạm từng mức Fib, giá chạm từng vùng mua. Không cần sửa mức bằng tay nữa.</i>`);
  }

  // Giá của phút vừa qua (worker tính từ lệnh khớp, phủ kín từng phút).
  const r = ranges?.BTC;
  if (r && r.low > 0 && r.high > 0) {
    const lines = [];
    if (r.high > st.top) { // vượt đỉnh chu kỳ: đợt giảm kết thúc, đặt lại (chưa có đợt giảm nên chưa có mức Fib nào để báo)
      st.top = r.high; st.topT = end; st.low = r.high; st.lowT = end; st.alertLow = r.high; st.alertLowAt = end;
      st.fibSent = Object.fromEntries(FIB.map((L) => [L, 1])); st.buySent = {};
      if (!st.athSent) { st.athSent = 1; lines.push(`🚀 BTC vượt đỉnh chu kỳ cũ, lên <b>${fmt(r.high)}</b>. Đợt giảm đã kết thúc hoàn toàn.`); }
    } else if (r.low < st.low) {
      st.low = r.low; st.lowT = end;
      // Đáy mới: các mức Fib tính lại, mức nào phút này giá đã ở trên thì coi như đã chạm (không báo).
      st.fibSent = {};
      for (const { L, p } of fibLevels(st.top, st.low)) if (r.high >= p) st.fibSent[L] = 1;
      if (st.athSent && st.low <= st.top * 0.7) st.athSent = 0; // giảm sâu 30%: lần vượt đỉnh sau lại được báo
      const deep = r.low <= st.alertLow * (1 - 0.08);
      if (r.low <= st.alertLow * (1 - NEW_LOW) && (deep || end - st.alertLowAt >= LOW_GAP)) {
        st.alertLow = r.low; st.alertLowAt = end;
        if (fib) {
          const f = fibLevels(st.top, st.low);
          lines.push(`📉 BTC tạo <b>đáy mới ${fmt(r.low)}</b> (${pct(r.low, st.top)} từ đỉnh). Mức hồi tính lại:\n` +
            f.slice(0, 3).map(({ L, p }) => `Fib ${L} <b>${fmt(p)}</b>`).join(' · '));
        }
      }
    }
    if (fib) {
      for (const { L, p } of fibLevels(st.top, st.low)) {
        // Đợt giảm dưới 10% thì chưa báo mức hồi (tránh báo vặt sát đỉnh).
        if (st.fibSent[L] || r.high < p || st.top / st.low < 1.1) continue;
        st.fibSent[L] = 1;
        lines.push(`↗️ BTC hồi chạm <b>Fib ${L}</b> ≈ ${fmt(p)} (${pct(p, st.low)} từ đáy ${fmt(st.low)}): ${FIB_NOTE[L]}.`);
      }
    }
    if (buy && real) {
      for (const z of BUY_ZONES) {
        const p = real * z.m;
        // Đã báo: chỉ báo lại khi MVRV hồi lên trên mức + 0.15 rồi quay lại (giống mvrv.js).
        if (st.buySent[z.m]) { if (r.last / real > z.m + 0.15) delete st.buySent[z.m]; continue; }
        if (r.low > p) continue;
        st.buySent[z.m] = 1;
        const left = BUY_ZONES.filter((x) => !st.buySent[x.m]);
        lines.push(`🟠 BTC về vùng mua <b>MVRV ${z.m}</b> ≈ ${fmt(p)} (${z.note}): mua thêm <b>1 phần</b> (hoặc tăng mức mua đều mỗi ngày).` +
          (left.length ? ` Vùng kế tiếp: MVRV ${left[0].m} ≈ ${fmt(real * left[0].m)}.` : ' Đây là vùng sâu nhất lịch sử.'));
      }
    }
    if (lines.length) out.push(`${HEAD}\n${lines.join('\n\n')}\n<i>Giá Binance BTCUSDT</i>`);
  }

  // Sáng thứ Hai 7:01: nến tuần đóng trên/dưới giá vốn chung (dấu hiệu sớm của đáy).
  if (buy && real && end % DAY === 60e3 && new Date(end).getUTCDay() === 1) {
    try {
      const k = await getJson(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1w&endTime=${end - 61e3}&limit=1`);
      const close = +k[0][4], above = close >= real;
      if (above && st.wkAbove === false) out.push(`${HEAD}\n✅ Nến tuần đóng <b>${fmt(close)}</b>, trên giá vốn chung ${fmt(real)} (MVRV ${(close / real).toFixed(2)}): <b>dấu hiệu sớm đáy đã qua</b>.\n` +
        `Có thể mua thêm phần lớn số còn lại. Xác nhận chắc khi MVRV giữ trên 1 suốt 30 ngày (bot sẽ báo).`);
      if (!above && st.wkAbove === true) out.push(`${HEAD}\n⚠️ Nến tuần đóng <b>${fmt(close)}</b>, lại dưới giá vốn chung ${fmt(real)}: dấu hiệu đáy chưa chắc, tiếp tục mua từng phần theo vùng.`);
      st.wkAbove = above;
    } catch (e) { console.log('btcauto weekly', e.message); }
  }

  if (fib && end % DAY === 60e3) {
    try { out.push(await daily(st, real, getJson, host, end, buy)); } catch (e) { console.log('btcauto daily', e.message); }
  }
  if (real && real !== st.real) { st.real = real; st.realAt = end; }
  await storage.put(KEY, st);
  return out.map((m) => site ? m + ` · <a href="${site}">web</a>` : m);
}

// Cho trang Tổng quan trên web (web cũng tự tính trực tiếp, đây là bản dự phòng).
export function btcAutoStatus(st) {
  if (!st) return null;
  return { top: st.top, topT: st.topT, low: st.low, lowT: st.lowT, real: st.real || null,
    fib: fibLevels(st.top, st.low), zones: st.real ? buyStatus(st.real, st.low, null) : [], wkAbove: !!st.wkAbove };
}
