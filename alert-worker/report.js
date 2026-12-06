// Báo cáo đóng nến khung lớn của BTC, gửi lúc 7:02 sáng giờ VN (2 phút sau khi nến Binance đóng lúc 00:00 UTC).
//   Mỗi ngày: chỉ nhắn khi chỉ báo Celasor (NATR + Williams %R) khung ngày vừa bật tín hiệu đáy.
//   Thứ Hai: nến tuần (giá, RSI tuần, Celasor tuần, đường 200 tuần, Pivot tuần mới).
//   Ngày 1: nến tháng (giá, RSI tháng, Celasor tháng, MVRV, Hash Ribbons, đường 200 tuần, chu kỳ halving, Pivot tháng mới).
//   1/1, 1/4, 1/7, 1/10: nến quý (giá, RSI quý, Pivot quý mới).
//   1/1: nến năm (giá, RSI năm, % từng tháng, so với các năm cùng giai đoạn chu kỳ, Pivot năm mới).
// Không có khung H4.

import { rsiSeries } from './elliott.js';
import { computeLevels } from './pivot.js';
import { hashData, hashLine } from './hashribbons.js';
import { mvrvPhase } from './mvrv.js';

const DAY = 864e5;
const MON = 30.44 * DAY;
const CM = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
const HALVING = Date.UTC(2024, 3, 20), NEXT_HALVING = Date.UTC(2028, 3, 15); // ngày halving 2028 là ước tính
// Đỉnh → đáy của các chu kỳ trước (giá đóng cửa ngày, Coin Metrics), giống bảng CYCLES trên web (bigplayers.js).
const PAST_CYCLES = [['2013-12-04', '2015-01-14'], ['2017-12-16', '2018-12-15'], ['2021-11-08', '2022-11-09']];
const LAGS = PAST_CYCLES.map(([a, b]) => (Date.parse(b) - Date.parse(a)) / MON);
const LAG = { lo: Math.min(...LAGS), hi: Math.max(...LAGS) };
const fmt = (p) => '$' + Math.round(p).toLocaleString('en-US');
const pct = (a, b) => { const v = (a / b - 1) * 100; return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`; };
const dm = (t) => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const dmy = (t) => `${dm(t)}/${new Date(t).getUTCFullYear()}`;
const bar = (x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] });

// ---------- Các dòng dùng chung ----------
function priceLines(c) {
  return `💰 Đóng cửa <b>${fmt(c.c)}</b> ${c.c >= c.o ? '🟢' : '🔴'} ${pct(c.c, c.o)} (mở ${fmt(c.o)})\n` +
    `    Cao nhất ${fmt(c.h)} · thấp nhất ${fmt(c.l)}`;
}

const rsiTag = (r) => r < 30 ? 'quá bán' : r < 45 ? 'yếu' : r <= 55 ? 'trung tính' : r <= 70 ? 'mạnh' : 'quá mua';
function rsiLine(frame, prevWord, closes) {
  const r = rsiSeries(closes), a = r[r.length - 1], b = r[r.length - 2];
  if (a == null) return `📈 RSI ${frame}: chưa đủ dữ liệu`;
  return `📈 RSI ${frame}: <b>${a.toFixed(1)}</b> (${rsiTag(a)})` + (b != null ? ` · ${prevWord} ${b.toFixed(1)} ${a >= b ? '↗' : '↘'}` : '');
}

// NATR + Williams %R: cùng công thức với tab Tay to trên web (bigplayers.js, hàm nwCalc).
export function nwCalc(b, L) {
  const tr = b.map((x, i) => (i ? Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)) : x.h - x.l));
  let a = null;
  const atr = tr.map((x) => (a = a === null ? x : (2 / 10) * x + (8 / 10) * a)); // EMA 9
  const out = [];
  for (let i = L + 13; i < b.length; i++) {
    const w = atr.slice(i - L + 1, i + 1), lo = Math.min(...w), hi = Math.max(...w), pr = hi > lo ? 20 + 60 * (atr[i] - lo) / (hi - lo) : 50;
    const s = b.slice(i - 12, i + 1), hh = Math.max(...s.map((x) => x.h)), ll = Math.min(...s.map((x) => x.l));
    const wr = hh > ll ? ((hh - b[i].c) / (hh - ll)) * -100 : -50;
    out.push({ i, t: b[i].t, c: b[i].c, pr, wr, sig: pr >= 79.9 && wr <= -80 });
  }
  return out;
}

// Thống kê tín hiệu đáy trên các nến đã đóng (cùng công thức với nwStats trên web): mỗi chuỗi nến tín hiệu liền nhau tính là một lần.
//   ret = lãi/lỗ sau H nến (giá đóng cửa), dd = giá còn giảm thêm tối đa (giá thấp nhất trong H nến sau đó).
//   Chưa đủ H nến: done = false, ret tính tới giá mới nhất (now hoặc giá đóng nến cuối).
export function nwStats(bars, L, H, now) {
  const r = nwCalc(bars, L), list = [];
  r.forEach((x, k) => {
    if (!x.sig || r[k - 1]?.sig) return;
    const done = x.i + H < bars.length, end = Math.min(x.i + H, bars.length - 1);
    let lo = x.c;
    for (let j = x.i + 1; j <= end; j++) lo = Math.min(lo, bars[j].l);
    const p = done ? bars[x.i + H].c : now || bars[bars.length - 1].c;
    list.push({ t: x.t, c: x.c, done, ret: (p / x.c - 1) * 100, dd: (lo / x.c - 1) * 100 });
  });
  const fin = list.filter((x) => x.done);
  const avg = (a, k) => (a.length ? a.reduce((t, x) => t + x[k], 0) / a.length : 0);
  return { list, from: (r[0] || bars[0])?.t, n: list.length, done: fin.length, win: fin.filter((x) => x.ret > 0).length,
    avgRet: avg(fin, 'ret'), avgDd: avg(fin, 'dd'), worstDd: Math.min(0, ...fin.map((x) => x.dd)) };
}
const lastSig = (r) => { for (let i = r.length - 1; i >= 0; i--) if (r[i].sig) { while (i > 0 && r[i - 1].sig) i--; return r[i]; } return null; };

function nwLine(frame, bars, L) {
  const r = nwCalc(bars, L);
  if (!r.length) return '';
  const now = r[r.length - 1], ls = lastSig(r);
  const st = now.sig ? '🟢 <b>TÍN HIỆU ĐÁY</b> (biến động cao + giá sát đáy)' : now.wr <= -80 ? '🟠 quá bán' : now.wr >= -20 ? 'giá sát đỉnh 13 nến' : '⚪ trung lập';
  return `📶 Celasor ${frame}: NATR ${now.pr.toFixed(0)} · %R ${now.wr.toFixed(0)} · ${st}` +
    (ls && !now.sig ? `\n    Tín hiệu đáy gần nhất: ${dmy(ls.t)}` : '');
}

function wmaLine(weeks) {
  if (weeks.length < 200) return '';
  const c = weeks.map((x) => x.c), p = c[c.length - 1];
  const w = c.slice(-200).reduce((s, x) => s + x, 0) / 200;
  return `〰️ Đường 200 tuần: ${fmt(w)} · giá ${p >= w ? 'trên' : '<b>dưới</b>'} ${pct(p, w)}` +
    (p < w ? ' (lịch sử là vùng gom dài hạn)' : '');
}

function pivotLines(label, lv, price) {
  if (!lv) return '';
  const side = price >= lv.P ? 'giá trên P: nghiêng tăng' : 'giá dưới P: nghiêng giảm';
  return `📐 <b>Pivot ${label} mới</b> (${side})\n` +
    `    R3 ${fmt(lv.R3)} · R2 ${fmt(lv.R2)} · R1 ${fmt(lv.R1)}\n` +
    `    <b>P ${fmt(lv.P)}</b>\n` +
    `    S1 ${fmt(lv.S1)} · S2 ${fmt(lv.S2)} · S3 ${fmt(lv.S3)}`;
}

// Đỉnh chu kỳ tự tính: giá đóng cửa cao nhất từ halving 4/2024 (rows: chuỗi Coin Metrics { d, p }), giống web.
function cycleTop(rows) {
  const r = (rows || []).filter((x) => Date.parse(x.d) >= HALVING);
  return r.length ? r.reduce((a, b) => (b.p > a.p ? b : a)) : null;
}

// ph: giai đoạn MVRV (mvrv.js mvrvPhase). Qua khung đáy lịch sử chỉ nói "tích lũy, hồi phục" khi MVRV đã xác nhận đáy.
function cycleLines(t, top, ph) {
  if (!top) return '⏳ Chu kỳ: chưa lấy được dữ liệu Coin Metrics để tìm đỉnh chu kỳ.';
  const fromTop = (t - Date.parse(top.d)) / MON, toH = (NEXT_HALVING - t) / MON;
  const zLo = Math.round(LAG.lo), zHi = Math.ceil(LAG.hi);
  const note = t >= NEXT_HALVING
    ? 'Đã qua halving: lịch sử đỉnh chu kỳ đến 12–18 tháng sau halving.'
    : fromTop < zLo ? `Đang trong nhịp giảm sau đỉnh. Ba chu kỳ trước đáy đến sau ${LAG.lo.toFixed(1)}–${LAG.hi.toFixed(1)} tháng.`
    : fromTop <= zHi ? `Đang trong <b>khung đáy lịch sử</b> (${zLo}–${zHi} tháng sau đỉnh).`
    : ph?.stage === 4 && !ph.wait ? 'Đáy đã được xác nhận theo MVRV: giai đoạn tích lũy, hồi phục trước halving.'
    : `Đã qua khung đáy lịch sử (${zLo}–${zHi} tháng sau đỉnh) nhưng đáy <b>chưa được xác nhận</b> theo MVRV (cần ít nhất 30 ngày dưới 1, rồi giữ trên 1 suốt 30 ngày): đáy có thể còn thấp hơn.`;
  return `⏳ Chu kỳ: tháng thứ <b>${fromTop.toFixed(1)}</b> sau đỉnh ${+top.d.slice(5, 7)}/${top.d.slice(0, 4)} (${fmt(top.p)}) · tháng thứ ${((t - HALVING) / MON).toFixed(1)} sau halving 4/2024` +
    (toH > 0 ? ` · còn ~${toH.toFixed(0)} tháng tới halving ~4/2028` : '') + `\n    ${note}`;
}

// Chuỗi MVRV + giá đóng cửa ngày của Coin Metrics (từ 2022, đủ cho MVRV và đỉnh chu kỳ từ halving 4/2024).
async function cmRows() {
  const res = await fetch(`${CM}?assets=btc&metrics=CapMVRVCur,PriceUSD&frequency=1d&start_time=2022-06-01&page_size=10000`);
  if (!res.ok) throw new Error('Coin Metrics HTTP ' + res.status);
  const rows = ((await res.json()).data || []).map((r) => ({ d: r.time.slice(0, 10), p: +r.PriceUSD, m: +r.CapMVRVCur })).filter((r) => r.p > 0 && r.m > 0);
  if (!rows.length) throw new Error('Coin Metrics: không có dữ liệu');
  return rows;
}

// MVRV lúc đóng nến = giá đóng cửa ÷ giá vốn chung mới nhất của Coin Metrics.
function mvrvLines(close, rows) {
  const last = rows[rows.length - 1], real = last.p / last.m, m = close / real;
  const zone = m < 0.9 ? '🟢 vùng đáy lịch sử' : m < 1 ? '🟢 dưới giá vốn chung, vùng gom' : m < 1.8 ? '⚪ vùng giữa (giữ, gom từng phần)'
    : m <= 2.5 ? '🔴 vùng chốt lời của kế hoạch (1.8–2.5)' : '🔴 vượt mức tối đa của kế hoạch';
  const above = m >= 1;
  // Đếm chuỗi ngày liên tục cùng phía với MVRV lúc đóng nến. Giá đóng nến vừa cắt qua 1 (khác phía với ngày Coin Metrics mới nhất) thì báo "vừa cắt".
  let i = rows.length - 1;
  while (i >= 0 && (rows[i].m >= 1) === above) i--;
  const days = rows.length - 1 - i, from = days ? rows[i + 1].d : null;
  const streak = from
    ? `${above ? 'giữ trên 1' : 'nằm dưới 1'} liên tục ${days} ngày (từ ${from.slice(8, 10)}/${from.slice(5, 7)}/${from.slice(0, 4)})`
    : `vừa ${above ? 'vượt lên trên 1' : 'thủng xuống dưới 1'} lúc đóng nến (ngày ${last.d.slice(8, 10)}/${last.d.slice(5, 7)} MVRV ${last.m.toFixed(2)})`;
  return `📏 MVRV: <b>${m.toFixed(2)}</b> · ${zone}\n` +
    `    Giá vốn chung ${fmt(real)} · ${streak}\n` +
    `    Mốc gom MVRV 1 ≈ ${fmt(real)} · mốc chốt lời đầu 1.8 ≈ ${fmt(real * 1.8)}`;
}

// Giá đóng cửa cuối năm từ Coin Metrics (có từ 2010, đủ để tính RSI năm). Năm vừa đóng dùng giá Binance.
async function yearCloses(year, close) {
  const res = await fetch(`${CM}?assets=btc&metrics=PriceUSD&frequency=1d&start_time=2010-07-01&page_size=10000`);
  if (!res.ok) throw new Error('Coin Metrics HTTP ' + res.status);
  const byYear = {};
  for (const r of (await res.json()).data || []) if (+r.PriceUSD > 0) byYear[+r.time.slice(0, 4)] = +r.PriceUSD;
  byYear[year] = close;
  return Object.entries(byYear).map(([y, c]) => ({ y: +y, c })).filter((x) => x.y <= year).sort((a, b) => a.y - b.y);
}

// ---------- Báo cáo từng khung ----------
function weekReport(B, weeks, days) {
  const w = weeks.filter((x) => x.t < B), c = w[w.length - 1];
  const lv = computeLevels(days.map((x) => [x.t, x.o, x.h, x.l, x.c]), B).w;
  return [`🕯 <b>Đóng nến tuần BTC</b> · ${dm(c.t)} – ${dm(B - DAY)}`, priceLines(c),
    rsiLine('tuần', 'tuần trước', w.map((x) => x.c)), nwLine('tuần', w, 100), wmaLine(w), pivotLines('tuần', lv, c.c)];
}

async function monthReport(B, months, weeks, days) {
  const c = months[months.length - 1], mm = new Date(c.t);
  const lv = computeLevels(days.map((x) => [x.t, x.o, x.h, x.l, x.c]), B).m;
  const cm = await cmRows().catch((e) => e);
  const mv = cm instanceof Error ? `📏 MVRV: không lấy được (${cm.message})` : mvrvLines(c.c, cm);
  const hl = await hashData(B).then(hashLine).catch((e) => `⛏ Hash Ribbons: không lấy được (${e.message})`);
  return [`🗓 <b>Đóng nến tháng ${mm.getUTCMonth() + 1}/${mm.getUTCFullYear()} BTC</b>`, priceLines(c),
    rsiLine('tháng', 'tháng trước', months.map((x) => x.c)), nwLine('tháng', months, 60), mv, hl, wmaLine(weeks), cycleLines(B, cm instanceof Error ? null : cycleTop(cm), cm instanceof Error ? null : mvrvPhase(cm)),
    pivotLines(`tháng ${new Date(B).getUTCMonth() + 1}`, lv, c.c)];
}

function quarterReport(B, months, days) {
  const q = {};
  for (const x of months) { const d = new Date(x.t), k = d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3); (q[k] ||= []).push(x); }
  const qs = Object.entries(q).filter(([, a]) => a.length === 3).sort((a, b) => a[0] - b[0])
    .map(([k, a]) => ({ k: +k, t: a[0].t, o: a[0].o, h: Math.max(...a.map((x) => x.h)), l: Math.min(...a.map((x) => x.l)), c: a[2].c, m: a }));
  const c = qs[qs.length - 1];
  const lv = computeLevels(days.map((x) => [x.t, x.o, x.h, x.l, x.c]), B).q;
  const nb = new Date(B);
  return [`📦 <b>Đóng nến quý ${c.k % 4 + 1}/${Math.floor(c.k / 4)} BTC</b>`, priceLines(c),
    `    Từng tháng: ${c.m.map((x) => `T${new Date(x.t).getUTCMonth() + 1} ${pct(x.c, x.o)}`).join(' · ')}`,
    rsiLine('quý', 'quý trước', qs.map((x) => x.c)), pivotLines(`quý ${Math.floor(nb.getUTCMonth() / 3) + 1}/${nb.getUTCFullYear()}`, lv, c.c)];
}

async function yearReport(B, months, days) {
  const year = new Date(B).getUTCFullYear() - 1;
  const ms = months.filter((x) => new Date(x.t).getUTCFullYear() === year);
  const hi = ms.reduce((a, b) => (b.h > a.h ? b : a)), lo = ms.reduce((a, b) => (b.l < a.l ? b : a));
  const c = { o: ms[0].o, h: hi.h, l: lo.l, c: ms[ms.length - 1].c };
  const lv = computeLevels(days.map((x) => [x.t, x.o, x.h, x.l, x.c]), B).y;
  const mon = (x) => `T${new Date(x.t).getUTCMonth() + 1} ${pct(x.c, x.o)}`;
  const lines = [`🏆 <b>Tổng kết năm ${year} BTC</b>`,
    `💰 Đóng cửa <b>${fmt(c.c)}</b> ${c.c >= c.o ? '🟢' : '🔴'} ${pct(c.c, c.o)} (mở năm ${fmt(c.o)})\n` +
    `    Cao nhất ${fmt(c.h)} (tháng ${new Date(hi.t).getUTCMonth() + 1}) · thấp nhất ${fmt(c.l)} (tháng ${new Date(lo.t).getUTCMonth() + 1})`,
    `    ${ms.slice(0, 6).map(mon).join(' · ')}`, ms.length > 6 ? `    ${ms.slice(6).map(mon).join(' · ')}` : ''];
  try {
    const yc = await yearCloses(year, c.c);
    lines.push(rsiLine('năm', 'năm trước', yc.map((x) => x.c)) + ' <i>(Coin Metrics từ 2010)</i>');
    // Năm cùng giai đoạn chu kỳ 4 năm (năm halving 2012, 2016, 2020, 2024 → giai đoạn 0).
    const ph = ((year - 2012) % 4 + 4) % 4;
    const PH = ['năm halving', 'năm sau halving (năm đỉnh)', 'năm thứ 2 sau halving (năm giảm, tạo đáy)', 'năm trước halving (hồi phục)'];
    const ret = (y) => { const a = yc.find((x) => x.y === y - 1), b = yc.find((x) => x.y === y); return a && b ? pct(b.c, a.c) : null; };
    const same = [year - 12, year - 8, year - 4].map((y) => ret(y) && `${y} ${ret(y)}`).filter(Boolean);
    lines.push(`⏳ ${year} là ${PH[ph]}. Các năm cùng giai đoạn: ${same.join(' · ')} · <b>${year} ${ret(year) || pct(c.c, c.o)}</b>`);
    const next = (ph + 1) % 4, nextSame = [year - 11, year - 7, year - 3].map((y) => ret(y) && `${y} ${ret(y)}`).filter(Boolean);
    lines.push(`    Năm ${year + 1} là ${PH[next]}. Lịch sử: ${nextSame.join(' · ')}`);
  } catch (e) { lines.push(`📈 RSI năm: không lấy được (${e.message})`); }
  lines.push(pivotLines(`năm ${year + 1}`, lv, c.c));
  return lines;
}

// Tin báo khi Celasor khung ngày vừa bật tín hiệu đáy (nến vừa đóng có tín hiệu, nến trước thì không).
// Thống kê lịch sử tự tính từ toàn bộ nến ngày Binance (loadAll, từ 8/2017), giống thẻ trên web; lỗi thì dùng 1000 ngày đã có.
async function dailySignal(days, loadAll) {
  const r = nwCalc(days, 100);
  const a = r[r.length - 1], b = r[r.length - 2];
  if (!a?.sig || b?.sig) return null;
  let all = days;
  try { all = await loadAll(); } catch { /* giữ 1000 ngày */ }
  const st = nwStats(all, 100, 90);
  const sp = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`;
  const open = st.list.filter((x) => !x.done && x.t !== a.t);
  const hist = st.done
    ? `<b>${st.win}/${st.done}</b> lần trước đã đủ 90 ngày có lãi (trung bình ${sp(st.avgRet)}), giá còn giảm thêm trung bình ${sp(st.avgDd)}, tệ nhất ${sp(st.worstDd)}`
    : 'chưa có lần nào đủ 90 ngày';
  return [`📶 <b>Celasor ngày: TÍN HIỆU ĐÁY</b>`,
    `Nến ngày ${dmy(a.t)} đóng ${fmt(a.c)}: NATR ${a.pr.toFixed(0)} (biến động cao nhất 100 ngày) · %R ${a.wr.toFixed(0)} (giá sát đáy 13 ngày).`,
    `Kiểm tra lịch sử khung ngày (Binance, từ ${dmy(st.from)}): ${hist}.` +
      (open.length ? `
Các lần chưa đủ 90 ngày: ${open.map((x) => `${dmy(x.t)} ${sp(x.ret)}`).join(', ')} tới nay.` : ''),
    `Giá có thể còn giảm thêm. Mua từng phần, không dồn hết.`];
}

// Gọi mỗi phút; chỉ chạy lúc 00:02 UTC (7:02 VN). Trả về danh sách tin cần gửi.
export async function closeReports({ getJson, host, end, site }) {
  if (!host || end % DAY !== 2 * 60e3) return [];
  const B = end - 2 * 60e3, t = new Date(B);
  const isWeek = t.getUTCDay() === 1, isMonth = t.getUTCDate() === 1;
  const isQuarter = isMonth && t.getUTCMonth() % 3 === 0, isYear = isMonth && t.getUTCMonth() === 0;
  const k = (iv, lim) => getJson(`${host}/api/v3/klines?symbol=BTCUSDT&interval=${iv}&endTime=${B - 1}&limit=${lim}`).then((a) => a.map(bar));
  const days = await k('1d', 1000);
  const weeks = isWeek || isMonth ? await k('1w', 400) : null;
  const months = isMonth ? await k('1M', 200) : null;

  const reports = [];
  const allDays = async () => {
    let out = [], t = Date.UTC(2017, 7, 1);
    for (let i = 0; i < 8; i++) {
      const a = await getJson(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&startTime=${t}&endTime=${B - 1}&limit=1000`);
      out = out.concat(a.map(bar));
      if (a.length < 1000) break;
      t = a[a.length - 1][0] + 1;
    }
    return out;
  };
  const sig = await dailySignal(days, allDays);
  if (sig) reports.push(sig);
  const safe = async (name, fn) => { try { reports.push(await fn()); } catch (e) { reports.push([`⚠️ Không tạo được báo cáo nến ${name}: ${e.message}`]); } };
  if (isWeek) await safe('tuần', () => weekReport(B, weeks, days));
  if (isMonth) await safe('tháng', () => monthReport(B, months, weeks, days));
  if (isQuarter) await safe('quý', () => quarterReport(B, months, days));
  if (isYear) await safe('năm', () => yearReport(B, months, days));
  return reports.map((lines) => lines.filter(Boolean).join('\n') + `\n<i>Giá Binance BTCUSDT</i> · <a href="${site}">web</a>`);
}
