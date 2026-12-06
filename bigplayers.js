'use strict';
// ---------- Tab Tay to: cá voi, quỹ ETF, sàn đang mua hay bán BTC ----------
// data/whales.json (GitHub Actions): giá vốn các nhóm và BTC trong ví cá voi (BGeometrics, mỗi ngày),
//   MVRV và tổng BTC/ETH nạp/rút mọi sàn (Coin Metrics, theo ngày).
// data/onchain.json: dự trữ từng sàn (ví sàn đã công khai, mỗi giờ). data/etf.json: từng quỹ ETF (Farside).
// data/history.json: lệnh lớn trên Binance do bot ghi.

const bp = { started: false, data: {} };
const BP_FMT = (p) => p == null || !isFinite(p) ? '—' : '$' + Math.round(p).toLocaleString('en-US');
const bpPct = (n, d = 1) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(d) + '%';
const bpBtc = (n) => (n >= 0 ? '+' : '−') + fmtBig(Math.abs(n)) + ' BTC';
const bpLast = (s) => s?.length ? s[s.length - 1] : null;
const bpAgo = (s, days) => { // giá trị cách đây N ngày (theo ngày ghi trong chuỗi)
  const last = bpLast(s);
  if (!last) return null;
  const t = Date.parse(last[0]) - days * 864e5;
  for (let i = s.length - 1; i >= 0; i--) if (Date.parse(s[i][0]) <= t) return s[i];
  return null;
};
const bpDate = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

async function startBig() {
  if (!bp.started) {
    bp.started = true;
    $('#tab-big').addEventListener('click', (e) => { const go = e.target.closest('[data-go]'); if (go) goTab(go.dataset.go); });
  }
  const get = (n) => loadData(n).catch(() => null);
  const [whales, onchain, etf, history] = await Promise.all([get('whales.json'), get('onchain.json'), get('etf.json'), get('history.json'), bpWeekly().catch(() => null), nwLoad().catch(() => null), hrLoad().catch(() => null)]);
  bp.data = { whales, onchain, etf, history };
  renderBig();
}

function renderBig() {
  if (!bp.started) return;
  const { whales, onchain, etf, history } = bp.data;
  const btc = prices.BTC;
  const sig = [];
  $('#bigCost').innerHTML = bigCost(whales, btc, sig);
  $('#bigMvrv').innerHTML = bigMvrv(whales, btc);
  $('#bigEthMvrv').innerHTML = bigEthMvrv(whales, prices.ETH);
  $('#bigCycle').innerHTML = bigCycle(btc);
  $('#bigNatr').innerHTML = bigNatr(btc);
  $('#bigHash').innerHTML = bigHash();
  $('#bigWallets').innerHTML = bigWallets(whales, sig);
  $('#bigFlows').innerHTML = bigFlows(whales, onchain, sig);
  $('#bigEtf').innerHTML = bigEtf(etf, sig);
  $('#bigOrders').innerHTML = bigOrders(history, sig);
  $('#bigVerdict').innerHTML = bigVerdict(sig, whales);
}

// ---------- 1. Kết luận ----------
function bigVerdict(sig, whales) {
  if (!sig.length) return `<h2>🦈 Tay to đang làm gì?</h2><p class="hint">${whales === undefined ? 'Đang tải…' : 'Chưa có dữ liệu (đang được tạo, thử lại sau ít phút).'}</p>`;
  const score = sig.reduce((s, x) => s + x.score, 0);
  const [cl, text] = score >= 2 ? ['up', '🟢 Tay to nghiêng về GOM'] : score <= -2 ? ['down', '🔴 Tay to nghiêng về XẢ'] : ['', '⚪ Tay to chưa nghiêng rõ'];
  return `<h2>🦈 Tay to đang làm gì?</h2>
    <div class="scorehead"><span class="scorenum ${cl}">${score > 0 ? '+' : score < 0 ? '−' : ''}${Math.abs(score)}<small> điểm</small></span><span class="verdict ${cl}">${text}</span>
      <span class="small"><b class="up">${sig.filter((s) => s.score > 0).length} gom</b> · <b class="down">${sig.filter((s) => s.score < 0).length} xả</b> · <b class="muted">${sig.filter((s) => !s.score).length} trung lập</b></span></div>
    ${sig.map((s) => `<div class="sig"><span>${s.score > 0 ? '🟢' : s.score < 0 ? '🔴' : '⚪'}</span><b>${s.name}</b><span class="muted">${s.text}</span><b class="${cls(s.score)}">${s.score > 0 ? '+1' : s.score < 0 ? '−1' : '0'}</b></div>`).join('')}
    <p class="muted small">Điểm = cộng các dòng: mỗi nguồn +1 (ủng hộ gom), −1 (ủng hộ xả) hoặc 0. Từ +2 trở lên là nghiêng gom, từ −2 trở xuống là nghiêng xả. Đây là suy luận từ dữ liệu công khai, không ai biết chắc ý định của tay to. Số liệu on-chain theo ngày nên phản ánh xu hướng vài ngày đến vài tuần, không phải từng giờ.</p>`;
}

// ---------- 2. Giá vốn các nhóm ----------
function bigCost(w, btc, sig) {
  const s = w?.bg?.series || {};
  const ms = mvrvState(w, btc);
  // Giá vốn toàn thị trường: lấy từ MVRV của Coin Metrics (số mới nhất, thường là ngày hôm qua), không có thì dùng BGeometrics (trễ 7 ngày).
  const real = ms ? ms.real : bpLast(s.real)?.[1];
  const mvrv = btc && real ? btc / real : ms?.lastClose;
  const rows = [];
  const add = (p, name, tip, kind, date) => { if (p) rows.push({ p, name, tip, kind, date }); };
  if (real) {
    add(real * 2.5, 'Mức chốt lời tối đa của kế hoạch (MVRV 2.5)', 'Cao hơn đỉnh MVRV chu kỳ 2025 (2.41): chốt nốt', 'top');
    add(real * 2.3, 'Vùng chốt lời mạnh (MVRV 2.3)', 'Đỉnh 10/2025 (124.8K) có MVRV 2.29: mỗi chu kỳ, MVRV ở đỉnh thấp dần', 'top');
    add(real * 2, 'Tay to bắt đầu chốt lời BTC (MVRV 2.0)', 'Dự kiến đỉnh chu kỳ này rơi vào MVRV 2.0–2.3', 'top');
    add(real * 1.8, 'Bắt đầu chốt altcoin (MVRV 1.8)', 'Altcoin thường đạt đỉnh trước BTC', 'top');
  }
  const wm = wmaState(btc);
  if (wm) add(wm.wma, 'Đường trung bình 200 tuần', 'Đáy 2015, 2018, 2020 quanh đường này; 2022 thủng sâu 34%. Đóng tuần lại trên đường này là dấu hiệu thị trường hồi phục', btc < wm.wma ? 'res' : 'sup');
  add(bpLast(s.tmm)?.[1], 'Giá vốn nhà đầu tư đang hoạt động (True Market Mean)', 'Ranh giới thị trường tăng / giảm: giá trên mức này là thị trường tăng', 'mid', bpLast(s.tmm)?.[0]);
  add(bpLast(s.sth)?.[1], 'Giá vốn tay mới (giữ dưới 155 ngày)', 'Giá hồi lên đây thì tay mới hết lỗ, hay bán hòa vốn: kháng cự mạnh trong xu hướng giảm', 'res', bpLast(s.sth)?.[0]);
  add(real, 'Giá vốn toàn thị trường (Realized Price)', 'Giá về gần mức này thường là vùng đáy chu kỳ (2015, 2018, 2022), tay to hay gom', 'sup', ms?.day || bpLast(s.real)?.[0]);
  add(bpLast(s.lth)?.[1], 'Giá vốn tay lâu năm (giữ trên 155 ngày)', 'Hỗ trợ cuối cùng, rất hiếm khi thủng lâu', 'sup', bpLast(s.lth)?.[0]);
  if (!rows.length) return `<h2>💰 Giá vốn các nhóm</h2><p class="hint">Chưa có dữ liệu.</p>`;
  rows.sort((a, b) => b.p - a.p);
  let html = '', placed = false;
  const nowRow = btc ? `<div class="ewrow now"><span>▶ ${BP_FMT(btc)}</span><span>Giá BTC hiện tại</span><span></span></div>` : '';
  for (const r of rows) {
    if (!placed && btc > r.p) { html += nowRow; placed = true; }
    html += `<div class="ewrow ${r.kind === 'top' ? 'inv' : r.kind === 'sup' ? 'tgt' : 'alt'}"><span>${BP_FMT(r.p)}</span>
      <span><b>${r.name}</b><br><small class="muted">${r.tip}${r.date ? ` · số liệu ngày ${bpDate(r.date)}` : ''}</small></span>
      <span class="muted">${btc ? bpPct((r.p / btc - 1) * 100) : ''}</span></div>`;
  }
  if (!placed) html += nowRow;
  let zone = '';
  if (mvrv) {
    const [txt, sc] = mvrv < 1 ? ['dưới giá vốn chung: vùng tay to gom mạnh trong lịch sử', 1] : mvrv < 1.5 ? ['gần giá vốn chung: vùng tích lũy, rủi ro thấp so với lịch sử', 1]
      : mvrv < 1.8 ? ['vùng giữa, chưa rẻ cũng chưa đắt', 0] : ['vùng chốt lời của kế hoạch (1.8–2.5)', -1];
    zone = `<p class="verdictline">MVRV hiện tại <b>${mvrv.toFixed(2)}</b>: ${txt}.</p>`;
    sig.push({ name: 'Giá so với giá vốn (MVRV)', score: sc, text: `MVRV ${mvrv.toFixed(2)}: ${txt}.` });
  }
  const sth = bpLast(s.sth)?.[1];
  if (sth && btc) sig.push({ name: 'Tay mới', score: 0, text: btc < sth ? `Đang lỗ trung bình ${bpPct((btc / sth - 1) * 100, 0)}: giá hồi lên ${BP_FMT(sth)} dễ gặp lực bán hòa vốn.` : `Đang lãi: giá vốn tay mới ${BP_FMT(sth)} thành hỗ trợ.` });
  // Vùng mua BTC tự động (autoplan.js) = giá vốn chung × hệ số MVRV.
  // Bot chạy BTC_BUY đặt tay thì dùng mức của bot.
  const manual = typeof ov !== 'undefined' ? ov.status?.btcBuy : null;
  const plan = manual || (typeof AP_BUY !== 'undefined' && real ? { levels: AP_BUY.map((z) => real * z.m) } : null);
  const planTxt = plan ? `<p class="hint">Vùng mua BTC của bạn${manual ? '' : ' (tự cập nhật)'}: ${plan.levels.map(BP_FMT).join(' · ')}. So với giá vốn toàn thị trường ${BP_FMT(real)} và tay lâu năm ${BP_FMT(bpLast(s.lth)?.[1])}: các vùng mua nằm quanh nơi tay to hay gom.</p>` : '';
  return `<h2>💰 Giá vốn các nhóm <span class="muted small">(vùng chốt lời, kháng cự, hỗ trợ của tay to)</span></h2>
    ${zone}<div class="ewlist">${html}</div>${planTxt}
    <p class="muted small">Giá vốn = giá BTC lúc mỗi đồng coin được chuyển lần cuối trên blockchain, tính trung bình theo nhóm. Tay mới, tay lâu năm, True Market Mean: BGeometrics (gói miễn phí, trễ khoảng 7 ngày). Giá vốn toàn thị trường và MVRV: Coin Metrics${ms ? `, số liệu ngày ${bpDate(ms.day)}${mvLate(ms)}` : ''}.</p>`;
}

// ---------- MVRV qua các chu kỳ + cảnh báo ----------
// Số liệu theo giá đóng cửa ngày, Coin Metrics (đã tra lại 24/11/2026).
const MVRV_TOPS = [
  ['4/2013', 231, 5.64, 5.64], ['12/2013', 1135, 4.72, 5.88], ['12/2017', 19641, 4.43, 4.72], ['4/2021', 63446, 3.43, 3.96],
  ['11/2021', 67542, 2.85, 2.93], ['3/2024', 73082, 2.75, 2.78], ['12/2024', 106116, 2.68, 2.74], ['10/2025', 124824, 2.29, 2.41],
];
const MVRV_BOTTOMS = [['1/2015', 176, 0.56], ['12/2018', 3185, 0.69], ['3/2020', 4959, 0.88], ['11/2022', 15758, 0.75]];
const MVRV_BUY = [1, 0.9, 0.8], MVRV_SELL = [1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.4, 2.5];
// Lời khuyên theo mốc chốt lời (giống bot).
const mvrvSellNote = (L) => L < 2 ? 'vùng chốt altcoin (alt thường đạt đỉnh trước BTC): chốt dần 30–50% alt, BTC vẫn giữ.'
  : L < 2.3 ? 'tay to bắt đầu chốt lời BTC (dự kiến đỉnh chu kỳ này 2.0–2.3): chốt BTC từng phần, chốt phần lớn alt.'
  : L < 2.5 ? 'vùng chốt lời mạnh (đỉnh 10/2025: 2.29–2.41): chốt mạnh BTC, alt nên chốt xong.'
  : 'mức tối đa của kế hoạch, đã vượt đỉnh MVRV 2025: chốt nốt.';

// MVRV cao nhất ở mỗi đỉnh, thấp dần qua các chu kỳ (lấy từ bảng trên, bắt đầu từ đỉnh MVRV cao nhất lịch sử).
const MVRV_PEAKS = (() => {
  const out = [];
  const i0 = MVRV_TOPS.reduce((b, t, i) => (t[3] > MVRV_TOPS[b][3] ? i : b), 0);
  for (const t of MVRV_TOPS.slice(i0)) if (!out.length || t[3] < out[out.length - 1]) out.push(t[3]);
  return out;
})();

// Chuỗi MVRV BTC theo ngày { d, p, mvrv }: Coin Metrics tải thẳng trên trình duyệt (hrLoad, đủ lịch sử từ 2011),
// nối thêm các ngày mới hơn có trong data/whales.json (GitHub Actions mỗi giờ). Chưa tải được thì dùng whales.json.
// rows.ath = true khi chuỗi có chứa đỉnh giá đóng cửa cao nhất lịch sử (mới tính được giai đoạn, đỉnh/đáy chu kỳ).
const mvMemo = { src: null, rows: [] };
function mvrvRows(w) {
  const wr = (w?.cm?.btc || []).filter((x) => x.mvrv > 0 && x.p > 0);
  if (hr.rows && mvMemo.src !== hr.rows) { mvMemo.src = hr.rows; mvMemo.rows = hr.rows.filter((x) => x.m > 0 && x.p > 0).map((x) => ({ d: x.d, p: x.p, mvrv: x.m })); }
  const hrr = mvMemo.rows;
  if (hrr.length) {
    const tail = wr.filter((r) => r.d > hrr[hrr.length - 1].d);
    const rows = tail.length ? hrr.concat(tail) : hrr;
    rows.ath = true;
    return rows;
  }
  const top = w?.cm?.top; // đỉnh lịch sử do build-data.mjs tìm
  wr.ath = !!(top && wr.length && wr[0].d <= top.d);
  return wr;
}
// Tải lại chuỗi Coin Metrics mỗi giờ khi trang mở lâu (số ngày mới có khoảng 9:00–10:30 sáng giờ VN), xong thì vẽ lại.
function hrRefresh(cb) {
  if (hr.p || Date.now() - hr.at < 3600e3 || Date.now() - (hr.tried || 0) < 10 * 60e3) return;
  hr.tried = Date.now();
  hrLoad().then(cb).catch(() => {});
}

// Đếm theo chu kỳ: mỗi chu kỳ tính từ một đỉnh giá đóng cửa cao nhất lịch sử tới đỉnh kế tiếp.
// cur.below = số ngày MVRV đóng cửa dưới 1 từ đỉnh gần nhất (giống bot, dùng để tính giai đoạn), min = ngày MVRV thấp nhất.
// past[].below = số ngày dưới 1 của chu kỳ trước, chỉ đếm tới lúc xác nhận đáy (giữ trên 1 suốt 30 ngày sau ≥ 30 ngày dưới 1),
// nên các lần thủng ngắn sau đó (VD 3/2020) không bị cộng vào chu kỳ 2018.
function mvrvCycles(rows) {
  const past = [];
  let top = null, below = 0, upto = 0, run = 0, done = false, min = null;
  for (const r of rows) {
    if (!top || r.p > top.p) { if (top && upto) past.push({ top, below: upto, min }); top = r; below = 0; upto = 0; run = 0; done = false; min = r; }
    if (r.mvrv < 1) { below++; if (!done) upto++; run = 0; } else if (++run >= 30 && upto >= 30) done = true;
    if (r.mvrv < min.mvrv) min = r;
  }
  return { past, cur: { top, below, min } };
}

// Số liệu Coin Metrics trễ bao lâu: số ngày hôm qua (giờ UTC) thường có lúc 02:00–03:30 UTC (9:00–10:30 sáng giờ VN).
function mvLate(s) {
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const late = Math.round((Date.parse(yest) - Date.parse(s.day)) / 864e5);
  return late >= 2 || (late === 1 && new Date().getUTCHours() >= 5) ? ` <b class="down">(Coin Metrics chưa có số mới, trễ ${late} ngày)</b>` : '';
}

// Giá vốn chung, MVRV hiện tại và cảnh báo (dùng cho cả tab Tay to và trang Tổng quan).
function mvrvState(w, btc) {
  const rows = mvrvRows(w);
  if (!rows.length) return null;
  const last = rows[rows.length - 1], real = last.p / last.mvrv;
  const m = btc ? btc / real : last.mvrv;
  // Phân kỳ (giống bot): giá đóng cửa ngày mới nhất cao nhất 365 ngày, MVRV ≥ 2 nhưng thấp hơn đỉnh MVRV trước ít nhất 5%.
  let div = null;
  const prev = rows.slice(-366, -1);
  if (prev.length >= 200 && last.mvrv >= 2 && last.p > Math.max(...prev.map((r) => r.p))) {
    const top = prev.reduce((a, b) => (b.mvrv > a.mvrv ? b : a));
    if (last.mvrv < top.mvrv * 0.95) div = { last, top };
  }
  let alert = null;
  if (div) alert = { cls: 'down', icon: '⚠️', text: `Giá lập đỉnh mới (${BP_FMT(div.last.p)}) nhưng MVRV ${div.last.mvrv.toFixed(2)} thấp hơn mức ${div.top.mvrv.toFixed(2)} ngày ${bpDate(div.top.d)}: tay to có thể đang chốt lời dần. Nên chốt lời từng phần.` };
  else if (m >= MVRV_SELL[0]) { const L = MVRV_SELL.filter((x) => m >= x).at(-1); alert = { cls: 'down', icon: '🔴', text: `MVRV ${m.toFixed(2)} (đã qua mốc ${L}): ${mvrvSellNote(L)}` }; }
  else if (m <= MVRV_BUY[2]) alert = { cls: 'up', icon: '🟢', text: `MVRV ${m.toFixed(2)}: vùng đáy sâu của lịch sử (đáy 2018: 0.69, 2022: 0.75). Mua phần BTC cuối, kiên nhẫn: giá có thể nằm vùng này vài tháng.` };
  else if (m <= MVRV_BUY[1]) alert = { cls: 'up', icon: '🟢', text: `MVRV ${m.toFixed(2)}: giá thấp hơn giá vốn chung hơn 10%, vùng tay to gom mạnh (đáy 2020: 0.88, 2022: 0.75).` };
  else if (m <= MVRV_BUY[0]) alert = { cls: 'up', icon: '🟢', text: `MVRV ${m.toFixed(2)}: giá dưới giá vốn chung ${BP_FMT(real)}, đa số người giữ đang lỗ. Lịch sử là vùng tay to gom.` };
  // Giai đoạn kế hoạch MVRV (giống bot, theo giá đóng cửa ngày): 1 đỡ giá đầu · 2 thủng giá vốn · 3 vùng đáy · 4 xác nhận đáy.
  // Đã dưới 1 từ 30 ngày trở lên rồi quay lại trên 1 nhưng chưa giữ đủ 30 ngày: giai đoạn 4, đang chờ xác nhận.
  // Chuỗi chưa chứa đỉnh lịch sử (chưa tải xong dữ liệu đầy đủ): chưa tính giai đoạn và đỉnh/đáy chu kỳ (stage = null).
  const base = { real, m, div, alert, day: last.d, lastClose: last.mvrv, stage: null };
  if (!rows.ath) return base;
  const cy = mvrvCycles(rows), below = cy.cur.below;
  let held = 0;
  for (let i = rows.length - 1; i >= 0 && rows[i].mvrv >= 1; i--) held++;
  const stage = below >= 30 && held >= 30 ? 4 : last.mvrv < 0.9 ? 3 : last.mvrv < 1 ? 2 : below >= 30 ? 4 : 1;
  // Chu kỳ trước chỉ đếm được khi có đủ lịch sử (chuỗi tải thẳng từ 2011).
  const past = rows[0].d <= '2011-01-31' ? cy.past : null;
  return { ...base, stage, wait: stage === 4 && held < 30, held, below, top: cy.cur.top, cycMin: cy.cur.min, past };
}

const MVRV_STAGES = [
  ['Đỡ giá giai đoạn đầu', 'MVRV trên 1', 'Năm 2014 và 2018, vùng 1.1–1.3 đỡ giá nhiều lần (bật 20–80%) rồi vẫn thủng. Mua phần nhỏ, giữ phần lớn USDT.'],
  ['Thủng giá vốn', 'Nến ngày đóng dưới 1', 'Bắt đầu vùng tạo đáy (11/2018, 6/2022). Mua thêm từng phần.'],
  ['Vùng đáy lịch sử', 'Dưới 0.9', 'Đáy thật 2015, 2018, 2022 ở MVRV 0.56–0.75. Giá thường nằm vùng 0.8–1 khoảng 100–230 ngày: mua phần 3, 4, kiên nhẫn.'],
  ['Xác nhận đáy', 'Sau ít nhất 30 ngày dưới 1, quay lại và giữ trên 1 suốt 30 ngày', 'Giống 5/2019, 2/2023: thị trường tăng mới bắt đầu. Mua nốt phần còn lại.'],
];

function mvrvPlan(s, btc) {
  if (!s.stage) return '<h3 class="small">🧭 Kế hoạch theo MVRV</h3><p class="hint">Đang tải lịch sử MVRV để xác định giai đoạn…</p>';
  const steps = MVRV_STAGES.map(([name, cond, tip], i) => `<div class="mvstep ${i + 1 === s.stage ? 'on' : i + 1 < s.stage ? 'done' : ''}">
    <b>${i + 1}. ${name}</b><small>${cond}</small><span>${i === 3 && s.wait ? `<b>Đang chờ: đã giữ trên 1 được ${s.held}/30 ngày.</b> ` : ''}${tip}</span></div>`).join('');
  const manual = typeof ov !== 'undefined' ? ov.status?.btcBuy : null;
  const parts = manual ? `<p class="hint">Kế hoạch mua BTC của bạn theo MVRV: ${manual.levels.map((p, i) =>
    `phần ${i + 1} <b>${BP_FMT(p)}</b> (MVRV ${(p / s.real).toFixed(2)})`).join(' · ')}${manual.chase ? ` · nến tuần trên <b>${BP_FMT(manual.chase)}</b> thì mua nốt` : ''}.</p>`
    : typeof AP_BUY !== 'undefined' ? `<p class="hint">Kế hoạch mua BTC của bạn theo MVRV (tự dịch theo giá vốn chung mỗi ngày): ${AP_BUY.map((z, i) =>
    `phần ${i + 1} <b>${BP_FMT(s.real * z.m)}</b> (MVRV ${z.m})`).join(' · ')} · nến tuần đóng trên giá vốn chung <b>${BP_FMT(s.real)}</b> = xác nhận đáy.</p>` : '';
  const past = s.past?.length ? ` (các chu kỳ trước: ${s.past.map((c) => `${c.min.d.slice(0, 4)}: ${c.below}`).join(' · ')} ngày)` : '';
  const early = s.stage === 1 && s.below ? ` Đã có ${s.below} ngày đóng cửa dưới 1 nhưng chưa đủ 30 ngày, nên quay lại trên 1 lúc này chưa tính là xác nhận đáy (vẫn ở giai đoạn 1).` : '';
  return `<h3 class="small">🧭 Kế hoạch theo MVRV · đang ở <b>giai đoạn ${s.stage}${s.wait ? ' (chờ xác nhận)' : ''}</b></h3>
    <div class="mvsteps">${steps}</div>
    <p class="hint">Chu kỳ này (từ đỉnh ${bpDate(s.top.d)}/${s.top.d.slice(0, 4)}, giá đóng cửa ${BP_FMT(s.top.p)}): MVRV đóng cửa thấp nhất <b>${s.cycMin.mvrv.toFixed(2)}</b> ngày ${bpDate(s.cycMin.d)}/${s.cycMin.d.slice(0, 4)} ·
      số ngày đóng cửa dưới 1: <b>${s.below}</b>${past} · nến ngày ${bpDate(s.day)} đóng cửa MVRV <b>${s.lastClose.toFixed(2)}</b>${mvLate(s)}.${early}</p>${parts}`;
}

function bigMvrv(w, btc) {
  const s = mvrvState(w, btc);
  const head = '<h2>📏 MVRV qua các chu kỳ <span class="muted small">(tay to gom ở đâu, chốt lời ở đâu)</span></h2>';
  if (!s) return head + '<p class="hint">Chưa có dữ liệu.</p>';
  const zone = (L) => { const p = s.real * L; return `<span class="zchip ${L <= 1 ? (s.m <= L ? 'in' : '') : (s.m >= L ? 'in' : '')}"><small>MVRV ${L}</small> <b>${BP_FMT(p)}</b>${btc ? ` <small>${bpPct((p / btc - 1) * 100)}</small>` : ''}</span>`; };
  const banner = s.alert
    ? `<div class="mvalert ${s.alert.cls}">${s.alert.icon} ${s.alert.text}</div>`
    : `<div class="mvalert">⚪ MVRV hiện tại <b>${s.m.toFixed(2)}</b>: chưa tới vùng cảnh báo.</div>`;
  return head + banner + mvrvPlan(s, btc) + `
    <div class="mvzones"><span>🟢 Vùng gom</span><div class="zchips">${MVRV_BUY.map(zone).join('')}</div>
      <span>🔴 Vùng chốt lời</span><div class="zchips">${MVRV_SELL.map(zone).join('')}</div></div>
    <div class="grid2">
      <div><h3 class="small">Các đỉnh: tay to chốt lời</h3><div class="tablewrap"><table>
        <thead><tr><th>Đỉnh</th><th>Giá</th><th>MVRV lúc đỉnh giá</th><th>MVRV cao nhất</th></tr></thead><tbody>
        ${MVRV_TOPS.map(([d, p, m, mx]) => `<tr><td>${d}</td><td>${BP_FMT(p)}</td><td class="down"><b>${m.toFixed(2)}</b></td><td>${mx.toFixed(2)}</td></tr>`).join('')}
        </tbody></table></div></div>
      <div><h3 class="small">Các đáy: tay to gom</h3><div class="tablewrap"><table>
        <thead><tr><th>Đáy</th><th>Giá</th><th>MVRV</th></tr></thead><tbody>
        ${MVRV_BOTTOMS.map(([d, p, m]) => `<tr><td>${d}</td><td>${BP_FMT(p)}</td><td class="up"><b>${m.toFixed(2)}</b></td></tr>`).join('')}
        <tr class="mvnow"><td>Hiện tại</td><td>${BP_FMT(btc)}</td><td><b>${s.m.toFixed(2)}</b></td></tr>
        </tbody></table></div>
        ${s.stage ? `<p class="hint">Chu kỳ này tới nay MVRV đóng cửa thấp nhất <b>${s.cycMin.mvrv.toFixed(2)}</b> (${bpDate(s.cycMin.d)}/${s.cycMin.d.slice(0, 4)}, giá đóng cửa ${BP_FMT(s.cycMin.p)}), ${s.below ? `đã có <b>${s.below} ngày</b> đóng cửa dưới 1` : 'chưa có ngày nào đóng cửa dưới 1'}.</p>` : ''}</div>
    </div>
    <p class="hint">💡 <b>MVRV cao nhất ở mỗi đỉnh thấp dần</b> (${MVRV_PEAKS.map((v) => v.toFixed(2)).join(' → ')}): đừng chờ con số của chu kỳ trước.
      <b>Tay to chốt lời trước đỉnh giá</b>: MVRV thường cao nhất trước đỉnh giá vài tuần đến vài tháng, nên giá lập đỉnh mới mà MVRV thấp hơn là dấu hiệu họ đang xả dần.</p>
    <p class="muted small">MVRV = giá BTC ÷ giá vốn trung bình của mọi người đang giữ (${BP_FMT(s.real)}, Coin Metrics ngày ${bpDate(s.day)}${mvLate(s)}). Bảng tính theo giá đóng cửa ngày. Bot Telegram cũng báo khi chạm các vùng này và khi có phân kỳ.</p>`;
}

// ---------- MVRV ETH (tham khảo phụ, BTC là chính) ----------
// Số liệu giá đóng cửa ngày, Coin Metrics (tra lại 25/11/2026). Đỉnh MVRV của ETH thấp dần còn nhanh hơn BTC.
const ETH_TOPS = [['1/2018', 1380, 2.61], ['5/2021', 4156, 2.27], ['11/2021', 4811, 2.03], ['3/2024', 4073, 1.59], ['12/2024', 4013, 1.45], ['8/2025', 4831, 1.49]];
const ETH_BOTTOMS = [['12/2018', 83, 0.30], ['3/2020', 110, 0.51], ['6/2022', 993, 0.60], ['4/2025', 1471, 0.79], ['6/2026', 1565, 0.76]];
function bigEthMvrv(w, live) {
  const head = '<h2>⟠ MVRV ETH <span class="muted small">(tham khảo phụ, BTC vẫn là chính)</span></h2>';
  const rows = (w?.cm?.eth || []).filter((x) => x.mvrv && x.p);
  if (!rows.length) return head + '<p class="hint">Chưa có dữ liệu.</p>';
  const last = rows[rows.length - 1], real = last.p / last.mvrv, px = live || last.p, m = px / real;
  const [txt, cl] = m < 0.8 ? ['vùng đáy sâu của lịch sử ETH', 'up'] : m < 1 ? ['dưới giá vốn chung, đa số người giữ ETH đang lỗ: vùng tay to hay gom', 'up']
    : m < 1.45 ? ['vùng giữa', ''] : ['vùng các đỉnh gần đây của ETH (1.45–1.6): cân nhắc chốt lời', 'down'];
  // Thanh MVRV 0 → 3: xanh là vùng đáy lịch sử, đỏ là vùng đỉnh, ▼ là hiện tại.
  const pos = (v) => Math.min(100, Math.max(0, (v / 3) * 100)).toFixed(1) + '%';
  const tick = (v, t) => `<span class="mvtick" style="left:${pos(v)}">${t}</span>`;
  return head + `
    <div class="ethmv">
      <div><div class="ethnum ${cl}">${m.toFixed(2)}</div><small class="muted">ETH ${BP_FMT(px)} · giá vốn ${BP_FMT(real)}</small></div>
      <div class="mvscale">
        <div class="mvbar"><span class="mvnowmk" style="left:${pos(m)}"></span></div>
        <div class="mvticks">${tick(0.3, '0.3')}${tick(0.8, '0.8')}${tick(1, '1')}${tick(1.5, '1.5')}${tick(2, '2')}${tick(2.6, '2.6')}</div>
      </div>
    </div>
    <p class="verdictline ${cl}">${txt}.</p>
    <div class="mvzones">
      <span>🟢 Đáy</span><div class="zchips">${ETH_BOTTOMS.map(([d, p, v]) => `<span class="zchip"><small>${d}</small> <b>${v.toFixed(2)}</b></span>`).join('')}</div>
      <span>🔴 Đỉnh</span><div class="zchips">${ETH_TOPS.map(([d, p, v]) => `<span class="zchip"><small>${d}</small> <b>${v.toFixed(2)}</b></span>`).join('')}</div>
    </div>
    <p class="hint">💡 ETH yếu hơn BTC: đỉnh MVRV giảm từ 2.6 xuống chỉ còn ~1.5 ở 2 lần đỉnh gần nhất, trong khi BTC vẫn lên được 2.3–2.4.
      Dùng ETH để xem <b>altcoin đang rẻ hay đắt</b>; còn quyết định mua bán chính vẫn theo MVRV của BTC.</p>
    <p class="muted small">Coin Metrics, giá vốn ngày ${bpDate(last.d)}${live ? '' : ' · giá ETH là giá đóng cửa ngày đó'}.</p>`;
}

// ---------- Chu kỳ halving + đường trung bình 200 tuần ----------
// Nến tuần BTCUSDT của Binance (từ 2017), tải mỗi giờ. Dùng chung cho tab Tay to và trang Tổng quan.
const bpWk = { at: 0, k: null, p: null };
function bpWeekly() {
  if (bpWk.k && Date.now() - bpWk.at < 3600e3) return Promise.resolve(bpWk.k);
  if (!bpWk.p) bpWk.p = getJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1w&limit=320')
    .then((k) => { bpWk.k = k.map((x) => ({ t: x[0], c: +x[4] })); bpWk.at = Date.now(); return bpWk.k; })
    .finally(() => { bpWk.p = null; });
  return bpWk.p;
}
const CYC_DAY = 864e5, CYC_MON = 30.44;
const CYC_HALVING = '2024-04-20', CYC_NEXT = '2028-04-15'; // ngày halving 2028 là ước tính
// Đỉnh và đáy chu kỳ hiện tại, tự tính từ giá đóng cửa ngày (Coin Metrics, cùng chuỗi với MVRV):
// đỉnh = giá đóng cửa cao nhất từ halving 4/2024, đáy = giá đóng cửa thấp nhất sau đỉnh. Chưa tải xong dữ liệu thì trả về null.
function cycNow() {
  const w = bp.data?.whales || (typeof ov !== 'undefined' ? ov.whales : null);
  const all = mvrvRows(w);
  if (!all.ath) return null;
  const rows = all.filter((r) => r.d >= CYC_HALVING);
  if (!rows.length) return null;
  const iTop = rows.reduce((b, r, i) => (r.p > rows[b].p ? i : b), 0);
  const after = rows.slice(iTop + 1);
  return { top: rows[iTop], low: after.length ? after.reduce((a, b) => (b.p < a.p ? b : a)) : null };
}
function wmaState(btc) {
  const k = bpWk.k;
  if (!k || k.length < 210) return null;
  const c = k.map((x) => x.c), n = c.length - 1;
  if (btc) c[n] = btc; // nến tuần hiện tại: dùng giá trực tiếp
  const w = (i) => c.slice(i - 199, i + 1).reduce((a, b) => a + b, 0) / 200;
  const cn = cycNow(), t0 = cn ? Date.parse(cn.top.d) : Infinity;
  let below = 0; // số nến tuần đã đóng dưới đường 200 tuần kể từ đỉnh chu kỳ
  for (let i = 199; i < n; i++) if (k[i].t >= t0 && c[i] < w(i)) below++;
  return { wma: w(n), price: c[n], below };
}
// Các chu kỳ trước (giá đóng cửa ngày, Coin Metrics). Chu kỳ hiện tại tự tính (cycNow).
const CYCLES = [
  { n: '2012–2016', h: '2012-11-28', top: '2013-12-04', tp: 1135, bot: '2015-01-14', bp: 176, wm: -9, next: '2016-07-09' },
  { n: '2016–2020', h: '2016-07-09', top: '2017-12-16', tp: 19641, bot: '2018-12-15', bp: 3185, wm: 0, next: '2020-05-11' },
  { n: '2020–2024', h: '2020-05-11', top: '2021-11-08', tp: 67542, bot: '2022-11-09', bp: 15758, wm: -34, next: '2024-04-20' },
];
const cycMon = (a, b) => (Date.parse(b) - Date.parse(a)) / CYC_DAY / CYC_MON;
// Đỉnh → đáy của các chu kỳ trước (tháng): nhịp thời gian để so với chu kỳ hiện tại.
const CYC_LAGS = CYCLES.map((c) => cycMon(c.top, c.bot));
const CYC_LAG = { lo: Math.min(...CYC_LAGS), hi: Math.max(...CYC_LAGS) };
CYC_LAG.txt = `${CYC_LAG.lo.toFixed(1)}–${CYC_LAG.hi.toFixed(1)}`;
// Tóm tắt dùng cho trang Tổng quan.
function cycleState() {
  const cn = cycNow();
  if (!cn) return null;
  return { ...cn, fromTop: (Date.now() - Date.parse(cn.top.d)) / CYC_DAY / CYC_MON, toHalving: (Date.parse(CYC_NEXT) - Date.now()) / CYC_DAY / CYC_MON };
}
function bigCycle(btc) {
  const head = '<h2>⏳ Chu kỳ halving &amp; đường 200 tuần <span class="muted small">(đang ở đâu trong chu kỳ 4 năm)</span></h2>';
  const cs = cycleState(), wm = wmaState(btc), ms = mvrvState(bp.data.whales, btc);
  if (!cs) return head + '<p class="hint">Đang tải dữ liệu…</p>';
  const top = cs.top;
  // Đáy tạm: giá đóng cửa thấp nhất sau đỉnh; giá đang chạy thấp hơn thì dùng giá hiện tại (nến ngày chưa đóng).
  const live = !!(btc && cs.low && btc < cs.low.p);
  const low = cs.low ? (live ? { d: new Date().toISOString().slice(0, 10), p: btc } : cs.low) : null;
  const kf = (p) => (p >= 1000 ? `${(p / 1000).toFixed(1)}K` : BP_FMT(p));
  const dmy = (d) => `${bpDate(d)}/${d.slice(0, 4)}`;
  const my = (d) => `${+d.slice(5, 7)}/${d.slice(0, 4)}`;
  const addMon = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
  const zLo = Math.round(CYC_LAG.lo), zHi = Math.ceil(CYC_LAG.hi);
  const z0 = addMon(top.d, zLo), z1 = addMon(top.d, zHi), r0 = addMon(CYC_NEXT, 12), r1 = addMon(CYC_NEXT, 18);
  // Thanh thời gian: halving 4/2024 → cuối 2029.
  hrRefresh(renderBig);
  const t0 = Date.parse(CYC_HALVING), t1 = Date.parse('2029-12-31');
  const x = (d) => Math.min(100, Math.max(0, ((typeof d === 'number' ? d : Date.parse(d)) - t0) / (t1 - t0) * 100)).toFixed(1) + '%';
  const mk = (d, label, cl) => `<span class="cymk ${cl}" style="left:${x(d)}"><i></i><small>${label}</small></span>`;
  const years = [2025, 2026, 2027, 2028, 2029].map((y) => `<span class="cyyr" style="left:${x(`${y}-01-01`)}">${y}</span>`).join('');
  const bar = `<div class="cybar">
      <span class="cyzone up" style="left:${x(z0)};width:calc(${x(z1)} - ${x(z0)})"></span>
      <span class="cyzone down" style="left:${x(r0)};width:calc(${x(r1)} - ${x(r0)})"></span>
      ${years}
      ${mk(CYC_HALVING, 'Halving 4/2024', 'first')}${mk(top.d, `Đỉnh ${kf(top.p)}`, 'down')}${low ? mk(low.d, `Đáy? ${kf(low.p)}`, 'up') : ''}
      ${mk(CYC_NEXT, 'Halving ~4/2028', '')}${mk(Date.now(), 'Hôm nay', 'now')}
    </div>
    <p class="cylegend small"><b class="muted">●</b> Halving 4/2024 · <b class="down">●</b> Đỉnh ${kf(top.p)} (${my(top.d)})${low ? ` · <b class="up">●</b> Đáy? ${kf(low.p)} (${my(low.d)})` : ''} · <b>▮</b> Hôm nay · <b class="muted">●</b> Halving ~4/2028</p>
    <p class="muted small">Xanh: khung đáy theo lịch sử (${zLo}–${zHi} tháng sau đỉnh). Đỏ: khung đỉnh tiếp theo nếu chu kỳ 4 năm còn đúng (12–18 tháng sau halving, khoảng ${my(r0)}–${my(r1)}).</p>`;
  const cur = { n: '2024–2028', h: CYC_HALVING, top: top.d, tp: top.p, bot: low?.d, bp: low?.p, now: true, next: CYC_NEXT };
  const rows = [...CYCLES, cur].map((c) => `<tr class="${c.now ? 'mvnow' : ''}"><td>${c.n}</td>
      <td>${cycMon(c.h, c.top).toFixed(0)} tháng <small class="muted">${BP_FMT(c.tp)}</small></td>
      <td>${c.bot ? `${cycMon(c.top, c.bot).toFixed(1)} tháng <small class="muted">${BP_FMT(c.bp)}${c.now ? ' (tạm)' : ''}</small>` : '—'}</td>
      <td>${c.now ? (wm ? `<b>${bpPct((wm.price / wm.wma - 1) * 100, 0)}</b> <small class="muted">hiện tại</small>` : '—') : `${c.wm > 0 ? '+' : c.wm < 0 ? '−' : ''}${Math.abs(c.wm)}%`}</td>
      <td>${c.now ? (c.bot ? `~${cycMon(c.bot, c.next).toFixed(0)} tháng <small class="muted">dự kiến</small>` : '—') : `${cycMon(c.bot, c.next).toFixed(0)} tháng`}</td></tr>`).join('');
  const wmLine = wm
    ? `<p class="verdictline ${wm.price < wm.wma ? 'up' : ''}">Đường 200 tuần: <b>${BP_FMT(wm.wma)}</b>. Giá ${wm.price < wm.wma ? 'đang <b>dưới</b>' : 'đang trên'} đường này ${bpPct((wm.price / wm.wma - 1) * 100)}${wm.below ? `, đã ${wm.below} nến tuần đóng dưới kể từ đỉnh` : ''}.
        ${wm.price < wm.wma ? 'Lịch sử: giá dưới đường 200 tuần là vùng gom dài hạn; đóng tuần trở lại trên đường này là dấu hiệu chu kỳ tăng mới.' : ''}</p>`
    : '<p class="hint">Đang tải nến tuần…</p>';
  const lowMon = low ? cycMon(top.d, low.d) : 0;
  const timing = !low ? '' : ` Đáy tạm của chu kỳ này <b>${BP_FMT(low.p)}</b> (${live ? 'giá đang chạy, nến ngày chưa đóng' : `giá đóng cửa ngày ${dmy(low.d)}`}) đến sau ${lowMon.toFixed(1)} tháng: ` +
    (lowMon < zLo ? 'sớm hơn nhịp của 3 chu kỳ trước' : lowMon <= zHi ? '<b>khớp nhịp thời gian</b>' : 'muộn hơn nhịp của 3 chu kỳ trước') + '. Đáy có thể còn thấp hơn cho tới khi được xác nhận.';
  const confirm = `Đáy chỉ coi là xác nhận khi có thêm: nến tuần đóng trên giá vốn chung${ms ? ` ${BP_FMT(ms.real)}` : ''}${wm ? ` hoặc trên đường 200 tuần ${BP_FMT(wm.wma)}` : ''}.`;
  // Điều kiện MVRV giống thẻ "Kế hoạch theo MVRV": ít nhất 30 ngày dưới 1, rồi quay lại và giữ trên 1 suốt 30 ngày.
  const mvTxt = !ms?.stage ? ''
    : ms.stage === 4 && !ms.wait ? ` Theo MVRV: đã xác nhận (giữ trên 1 suốt 30 ngày sau ${ms.below} ngày dưới 1).`
    : ms.wait ? ` Theo MVRV: đã quay lại trên 1 sau ${ms.below} ngày dưới 1, đang giữ được ${ms.held}/30 ngày.`
    : ms.below >= 30 ? ` Theo MVRV: đã có ${ms.below} ngày đóng cửa dưới 1, cần quay lại và giữ trên 1 suốt 30 ngày.`
    : ` Theo MVRV: cần ít nhất 30 ngày đóng cửa dưới 1 (chu kỳ này mới có ${ms.below}), rồi quay lại và giữ trên 1 suốt 30 ngày.`;
  return head + `
    <p class="verdictline">Hôm nay là <b>tháng thứ ${cs.fromTop.toFixed(1)}</b> sau đỉnh ${my(top.d)}. Ba chu kỳ trước đáy đến sau ${CYC_LAG.txt} tháng (khung ${zLo}–${zHi} tháng).${timing} Còn khoảng ${cs.toHalving.toFixed(0)} tháng tới halving tiếp theo.</p>
    ${wmLine}
    ${bar}
    <div class="tablewrap"><table>
      <thead><tr><th>Chu kỳ</th><th>Halving → đỉnh</th><th>Đỉnh → đáy</th><th>Đáy so với đường 200 tuần</th><th>Đáy → halving sau</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="hint">💡 Nhịp thời gian rất đều, nhưng mỗi chu kỳ chỉ có 3–4 lần lặp lại nên đây là <b>xác suất, không phải chắc chắn</b>. ${confirm}${mvTxt}</p>
    <p class="muted small">Đường 200 tuần: trung bình giá đóng cửa 200 nến tuần BTCUSDT trên Binance, nến tuần hiện tại dùng giá trực tiếp. Mốc đỉnh, đáy theo giá đóng cửa ngày (Coin Metrics); đỉnh, đáy của chu kỳ này tự cập nhật mỗi ngày, giá đang chạy thấp hơn đáy cũ thì dùng giá hiện tại. Ngày halving 2028 là ước tính.</p>`;
}

// ---------- NATR + Williams %R (dựng lại theo ý tưởng chỉ báo "Celasor Normalized ATR with Williams %R") ----------
// Tác giả không công khai code nên đây là bản minh bạch theo đúng mô tả: tín hiệu đáy khi biến động cao (NATR ≥ 80) VÀ giá sát đáy (%R ≤ −80).
//   Williams %R(13): giá đóng cửa nằm đâu giữa đỉnh và đáy 13 nến (0 = sát đỉnh, −100 = sát đáy). Khớp đúng số của TradingView.
//   NATR: ATR (EMA 9 của biên độ nến) đặt vào thang 20–80 theo vị trí giữa mức thấp nhất và cao nhất của L nến (80 = biến động cao nhất L nến).
//   Công thức này dò ra từ số trên TradingView: khớp vệt xanh 5/2/2026 (ngày) và 29/10/2026 (H4), lệch vài điểm do dữ liệu từng sàn khác nhau.
// H = số nến sau tín hiệu để tính lãi/lỗ khi kiểm tra lịch sử (≈ 90 ngày; H4 là 7 ngày).
// Khung ngày tải toàn bộ lịch sử Binance (từ 8/2017, nhiều trang 1000 nến); H4 chỉ 1000 nến gần nhất.
// Chỉ báo cần L + 13 nến mới tính được, nên mốc kiểm tra của mỗi khung là nến đầu tiên có chỉ báo (khung tháng từ khoảng 2023).
const NW_TF = [
  { k: '4h', name: 'H4', L: 100, lim: 1000, H: 42, hTxt: '7 ngày' },
  { k: '1d', name: 'Ngày', L: 100, all: true, main: true, H: 90, hTxt: '90 ngày' },
  { k: '1w', name: 'Tuần', L: 100, lim: 1000, H: 13, hTxt: '13 tuần' },
  { k: '1M', name: 'Tháng', L: 60, lim: 200, H: 3, hTxt: '3 tháng' }, // Binance chỉ có từ 8/2017 nên khung tháng dùng 60 nến
];
const NW_FROM = Date.UTC(2017, 7, 1);
const nw = { at: 0, data: null, st: null, p: null };
async function nwKlines(tf) {
  const url = 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=' + tf.k;
  let k = [];
  if (!tf.all) k = await getJson(`${url}&limit=${tf.lim}`);
  else for (let t = NW_FROM, i = 0; i < 8; i++) {
    const a = await getJson(`${url}&startTime=${t}&limit=1000`);
    k = k.concat(a);
    if (a.length < 1000) break;
    t = a[a.length - 1][0] + 1;
  }
  return k.map((x) => ({ t: x[0], h: +x[2], l: +x[3], c: +x[4] }));
}
function nwLoad() {
  if (nw.data && Date.now() - nw.at < 10 * 60e3) return Promise.resolve(nw.data);
  if (!nw.p) nw.p = Promise.all(NW_TF.map((tf) => nwKlines(tf)
    // Thống kê chỉ tính trên nến đã đóng (bỏ nến đang chạy), giống bot.
    .then((b) => ({ r: nwCalc(b, tf.L), st: nwStats(b.slice(0, -1), tf.L, tf.H) })).catch(() => null)))
    .then((x) => { nw.data = x.map((y) => y && y.r); nw.st = x.map((y) => y && y.st); nw.at = Date.now(); return nw.data; })
    .finally(() => { nw.p = null; });
  return nw.p;
}
function nwCalc(b, L) {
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
// Kiểm tra lịch sử (cùng công thức với nwStats của bot, alert-worker/report.js): mỗi chuỗi nến tín hiệu liền nhau tính là một lần.
//   ret = lãi/lỗ sau H nến (giá đóng cửa), dd = giá còn giảm thêm tối đa (giá thấp nhất trong H nến sau đó).
//   Chưa đủ H nến: done = false, ret tính tới giá mới nhất (now hoặc giá đóng nến cuối).
function nwStats(bars, L, H, now) {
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
// Một dòng tóm tắt thống kê của một khung.
function nwSum(st, tf) {
  if (!st) return '<span class="muted">không tải được</span>';
  if (!st.n) return '<span class="muted">chưa có tín hiệu</span>';
  const open = st.n - st.done;
  return (st.done ? `<b>${st.win}/${st.done}</b> lần lãi sau ${tf.hTxt} · TB ${bpPct(st.avgRet, 0)}` : `${st.n} lần, chưa lần nào đủ ${tf.hTxt}`) +
    (open && st.done ? ` · ${open} lần đang chờ` : '');
}
const nwState = (r) => r.sig ? ['up', '🟢 Tín hiệu đáy: biến động cao + giá sát đáy'] : r.wr <= -80 ? ['up', '🟠 Quá bán: giá sát đáy 13 nến'] : r.wr >= -20 ? ['down', 'Giá sát đỉnh 13 nến'] : ['', '⚪ Trung lập'];
// Tín hiệu gần nhất (gộp các nến tín hiệu liền nhau thành một lần).
function nwLastSig(rows) { for (let i = rows.length - 1; i >= 0; i--) if (rows[i].sig) { while (i > 0 && rows[i - 1].sig) i--; return rows[i]; } return null; }
const nwDate = (t) => { const d = new Date(t + 7 * 3600e3); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
function bigNatr(btc) {
  const head = '<h2>📶 NATR + Williams %R <span class="muted small">(chỉ báo bắt đáy của Celasor, dựng lại)</span></h2>';
  if (!nw.data) return head + '<p class="hint">Đang tải nến từ Binance…</p>';
  const rows = NW_TF.map((tf, i) => {
    const r = nw.data[i];
    if (!r?.length) return `<tr><td>${tf.name}</td><td colspan="5" class="muted">Không tải được</td></tr>`;
    const now = r[r.length - 1], [cl, txt] = nwState(now), ls = nwLastSig(r);
    return `<tr class="${tf.main ? 'mvnow' : ''}"><td><b>${tf.name}</b>${tf.main ? ' <small class="muted">khung chính</small>' : ''}</td>
      <td class="${now.pr >= 79.9 ? 'up' : ''}"><b>${now.pr.toFixed(0)}</b></td><td class="${now.wr <= -80 ? 'up' : now.wr >= -20 ? 'down' : ''}"><b>${now.wr.toFixed(1)}</b></td>
      <td class="${cl}">${txt}</td>
      <td class="small">${ls ? `${nwDate(ls.t)} · ${BP_FMT(ls.c)}${btc ? ` <span class="${btc >= ls.c ? 'up' : 'down'}">(nay ${bpPct((btc / ls.c - 1) * 100, 0)})</span>` : ''}` : '<span class="muted">chưa có trong dữ liệu</span>'}</td>
      <td class="small">${nwSum(nw.st?.[i], tf)}</td></tr>`;
  }).join('');
  // Bảng chi tiết khung ngày (khung chính): giá sau 90 ngày, hoặc giá hiện tại nếu chưa đủ 90 ngày.
  const di = NW_TF.findIndex((tf) => tf.main), dtf = NW_TF[di], ds = nw.st?.[di];
  const dList = ds ? ds.list.map((x) => (x.done || !btc ? x : { ...x, ret: (btc / x.c - 1) * 100 })) : [];
  const dRows = dList.map((x) => `<tr><td>${nwDate(x.t)}</td><td>${BP_FMT(x.c)}</td>
      <td class="${x.ret > 0 ? 'up' : 'down'}">${bpPct(x.ret, 0)}${x.done ? '' : ' <span class="muted small">(tới nay, chưa đủ ' + dtf.hTxt + ')</span>'}</td>
      <td class="down">${bpPct(x.dd, 0)}${x.done ? '' : ' <span class="muted small">(tới nay)</span>'}</td></tr>`).join('');
  const open = dList.filter((x) => !x.done);
  const dNote = !ds ? '' : !ds.n ? `Khung ngày chưa có tín hiệu nào từ ${nwDate(ds.from)}.`
    : `<b>Khung ngày</b> (từ ${nwDate(ds.from)}): ${ds.n} lần tín hiệu` +
      (ds.done ? `, <b>${ds.win}/${ds.done}</b> lần đã đủ ${dtf.hTxt} có lãi (trung bình ${bpPct(ds.avgRet, 0)}), giá còn giảm thêm trung bình ${bpPct(ds.avgDd, 0)}, tệ nhất ${bpPct(ds.worstDd, 0)}` : '') +
      (open.length ? `. ${open.length} lần chưa đủ ${dtf.hTxt}: ${open.map((x) => `${nwDate(x.t)} ${bpPct(x.ret, 0)}`).join(', ')} so với giá hiện tại` : '') + '.';
  const others = NW_TF.map((tf, i) => (tf.main || !nw.st?.[i] ? '' : `${tf.name}: ${nwSum(nw.st[i], tf)} (từ ${nwDate(nw.st[i].from)})`)).filter(Boolean).join(' · ');
  return head + `
    <p class="hint">Vệt <b class="up">xanh lá</b> trên TradingView = <b>cả 2 điều kiện cùng lúc</b>: biến động cao nhất 100 nến (NATR chạm 80, thường là lúc bán tháo hoảng loạn) và giá đóng sát đáy 13 nến (%R ≤ −80). Đoạn đỏ chỉ là %R ≤ −80 (quá bán).</p>
    <div class="tablewrap"><table>
      <thead><tr><th>Khung</th><th>NATR (20–80)</th><th>Williams %R</th><th>Trạng thái</th><th>Tín hiệu đáy gần nhất</th><th>Kiểm tra lịch sử</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${dRows ? `<div class="tablewrap"><table>
      <thead><tr><th>Tín hiệu đáy khung ngày</th><th>Giá đóng cửa</th><th>Sau ${dtf.hTxt}</th><th>Giảm thêm tối đa</th></tr></thead>
      <tbody>${dRows}</tbody></table></div>` : ''}
    <p class="hint">💡 <b>Kiểm tra trên lịch sử</b> (tự tính lại mỗi lần tải, bản dựng lại này, chỉ nến đã đóng): ${dNote}
      Các khung khác: ${others}.
      Sau tín hiệu giá vẫn có thể giảm thêm nên mua từng phần. Tín hiệu đáng tin hơn khi các chỉ báo lớn cùng báo rẻ (MVRV gần hoặc dưới 1, Hash Ribbons cắt lên).</p>
    <p class="muted small">Nến đang chạy nên số thay đổi đến khi nến đóng (nến ngày đóng 7:00 sáng giờ VN). Williams %R khớp TradingView. NATR so với 100 nến gần nhất (khung tháng 60 nến), dò công thức từ số trên TradingView vì tác giả không công khai code: có thể lệch vài điểm, và mỗi sàn có thể có hoặc không có vệt xanh khi NATR sát mức 80. Dữ liệu BTCUSDT Binance.</p>`;
}

// ---------- Hash Ribbons + bộ lọc MVRV ----------
// Sức mạnh đào (hashrate) trung bình 30 ngày so với 60 ngày (Coin Metrics, có từ 2011).
//   Đường 30 ngày nằm dưới đường 60 ngày = thợ đào đầu hàng (tắt máy, bán BTC).
//   Tín hiệu mua: đường 30 ngày cắt lên lại sau ít nhất 20 ngày đầu hàng.
//   Bộ lọc: chỉ tin tín hiệu khi MVRV dưới 1.2. Số liệu kiểm tra lịch sử trên thẻ tự tính từ dữ liệu mỗi lần tải
//   (cùng công thức với hashTests/hashSum của bot, alert-worker/hashribbons.js).
const HR_MIN_CAP = 20, HR_MVRV = 1.2;
const hr = { at: 0, rows: null, p: null };
function hrLoad() {
  if (hr.rows && Date.now() - hr.at < 3600e3) return Promise.resolve(hr.rows);
  if (!hr.p) hr.p = getJson('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=HashRate,PriceUSD,CapMVRVCur&frequency=1d&start_time=2011-01-01&page_size=10000')
    .then((r) => { hr.rows = hrCalc((r.data || []).map((x) => ({ d: x.time.slice(0, 10), h: +x.HashRate, p: +x.PriceUSD, m: +x.CapMVRVCur })).filter((x) => x.h > 0 && x.p > 0)); hr.at = Date.now(); return hr.rows; })
    .finally(() => { hr.p = null; });
  return hr.p;
}
// Thêm đường 30/60 ngày, đánh dấu giai đoạn đầu hàng và các tín hiệu mua.
function hrCalc(rows) {
  let s30 = 0, s60 = 0, cap = false, start = -1;
  const sig = [];
  rows.forEach((x, i) => {
    s30 += x.h; s60 += x.h;
    if (i >= 30) s30 -= rows[i - 30].h;
    if (i >= 60) s60 -= rows[i - 60].h;
    if (i < 59) return;
    x.a = s30 / 30; x.b = s60 / 60;
    if (!cap && x.a < x.b) { cap = true; start = i; }
    else if (cap && x.a > x.b) {
      cap = false;
      if (i - start >= HR_MIN_CAP) sig.push({ i, from: rows[start].d, days: i - start });
    }
    x.cap = cap; x.capFrom = cap ? start : -1;
  });
  rows.sig = sig;
  return rows;
}
// Trạng thái hiện tại: dùng chung cho tab Tay to và trang Tổng quan.
function hrState() {
  const r = hr.rows;
  if (!r?.length) return null;
  const last = r[r.length - 1], ls = r.sig[r.sig.length - 1];
  const recent = ls && r.length - 1 - ls.i <= 30 ? ls : null; // tín hiệu trong 30 ngày gần nhất
  const capDays = last.cap ? r.length - 1 - last.capFrom : 0;
  let cls = '', txt;
  if (recent) [cls, txt] = r[recent.i].m < HR_MVRV ? ['up', `🟢 Tín hiệu mua mạnh ngày ${bpDate(r[recent.i].d)} (MVRV dưới ${HR_MVRV})`] : ['', `⚪ Có tín hiệu ngày ${bpDate(r[recent.i].d)} nhưng MVRV cao, tín hiệu yếu`];
  else if (last.cap) [cls, txt] = capDays >= HR_MIN_CAP ? ['up', `⛏ Thợ đào đầu hàng ${capDays} ngày, chờ đường 30 ngày cắt lên`] : ['', `⛏ Thợ đào bắt đầu đầu hàng (${capDays} ngày, cần đủ ${HR_MIN_CAP})`];
  else [cls, txt] = ['', '⚪ Bình thường (thợ đào không đầu hàng)'];
  return { last, cls, txt, capDays, recent };
}
function hrChart(rows) {
  const r = rows.slice(-365), n = r.length;
  const lo = Math.min(...r.map((x) => Math.min(x.a, x.b))), hi = Math.max(...r.map((x) => Math.max(x.a, x.b)));
  const X = (i) => (i / (n - 1) * 100).toFixed(2), Y = (v) => (56 - (v - lo) / (hi - lo || 1) * 52).toFixed(2);
  const line = (k, c) => `<polyline fill="none" stroke="${c}" stroke-width="1.2" vector-effect="non-scaling-stroke" points="${r.map((x, i) => `${X(i)},${Y(x[k])}`).join(' ')}"/>`;
  let zones = '', s = -1;
  r.forEach((x, i) => {
    if (x.cap && s < 0) s = i;
    if ((!x.cap || i === n - 1) && s >= 0) { zones += `<rect x="${X(s)}" y="0" width="${(X(i) - X(s)).toFixed(2)}" height="60" fill="var(--down)" opacity=".12"/>`; s = -1; }
  });
  return `<svg class="spark" viewBox="0 0 100 60" preserveAspectRatio="none" style="width:100%;height:120px">${zones}${line('b', 'var(--muted)')}${line('a', 'var(--accent)')}</svg>
    <p class="muted small">365 ngày gần nhất: <b style="color:var(--accent)">━ trung bình 30 ngày</b> · <b>━ trung bình 60 ngày</b> · <span class="down">nền đỏ</span> = thợ đào đầu hàng.</p>`;
}
function bigHash() {
  const head = '<h2>⛏ Hash Ribbons <span class="muted small">(thợ đào đầu hàng, kết hợp bộ lọc MVRV)</span></h2>';
  const r = hr.rows, st = hrState();
  if (!st) return head + '<p class="hint">Đang tải dữ liệu sức mạnh đào từ Coin Metrics…</p>';
  const { last } = st, eh = (v) => (v / 1e6).toFixed(0) + ' EH/s';
  const ok = (b) => b ? '✅' : '⏳';
  const steps = [
    [last.m < HR_MVRV, `MVRV dưới ${HR_MVRV}`, `hiện ${last.m.toFixed(2)}`],
    [last.cap ? st.capDays >= HR_MIN_CAP : !!st.recent, `Thợ đào đầu hàng ít nhất ${HR_MIN_CAP} ngày`, last.cap ? `${st.capDays} ngày (từ ${bpDate(r[last.capFrom].d)})` : st.recent ? `đã xong (${st.recent.days} ngày)` : 'chưa'],
    [!!st.recent, 'Đường 30 ngày cắt lên lại đường 60 ngày', st.recent ? `ngày ${bpDate(r[st.recent.i].d)}` : 'chưa'],
  ];
  // Kiểm tra lịch sử: mọi tín hiệu so với tín hiệu có MVRV dưới 1.2.
  const res = r.sig.map((s) => {
    const x = r[s.i], f = r[s.i + 365];
    const mn = Math.min(...r.slice(s.i, s.i + 365).map((y) => y.p));
    return { d: x.d, m: x.m, p: x.p, ret: f ? f.p / x.p - 1 : null, dd: mn / x.p - 1 };
  });
  // Tóm tắt một nhóm: lãi sau 1 năm (lần đã đủ 1 năm), giá còn giảm thêm TB và tệ nhất (mọi lần).
  const stat = (list) => {
    const done = list.filter((x) => x.ret != null), win = done.filter((x) => x.ret > 0).length;
    const avg = (a, k) => a.length ? a.reduce((s, x) => s + x[k], 0) / a.length * 100 : 0;
    return { n: list.length, done: done.length, win, ret: avg(done, 'ret'), dd: avg(list, 'dd'), worst: Math.min(0, ...list.map((x) => x.dd)) * 100 };
  };
  const sum = (s) => !s.n ? 'chưa có lần nào'
    : `${s.done ? `${s.win}/${s.done} lần có lãi sau 1 năm · lãi TB ${bpPct(s.ret, 0)}` : `${s.n} lần, chưa lần nào đủ 1 năm`} · giá còn giảm thêm TB ${bpPct(s.dd, 0)}, tệ nhất ${bpPct(s.worst, 0)}`;
  const good = res.filter((x) => x.m < HR_MVRV), bad = res.filter((x) => x.m >= HR_MVRV);
  const gs = stat(good), bs = stat(bad);
  const recentBad = bad.slice(-3).map((x) => `${x.d.slice(5, 7).replace(/^0/, '')}/${x.d.slice(0, 4)} (MVRV ${x.m.toFixed(2)}, giảm thêm ${bpPct(x.dd * 100, 0)})`).join(', ');
  const y0 = r[0].d.slice(0, 4), y1 = last.d.slice(0, 4);
  const rows = good.map((x) => `<tr><td>${bpDate(x.d)}/${x.d.slice(0, 4)}</td><td>${x.m.toFixed(2)}</td><td>${BP_FMT(x.p)}</td>
      <td class="${x.ret == null ? '' : x.ret > 0 ? 'up' : 'down'}">${x.ret == null ? '<span class="muted">chưa đủ 1 năm</span>' : bpPct(x.ret * 100, 0)}</td><td class="down">${bpPct(x.dd * 100, 0)}</td></tr>`).join('');
  return head + `
    <p class="verdictline ${st.cls}">${st.txt}</p>
    <p class="small"><b>Điều kiện tín hiệu mua mạnh:</b><br>${steps.map(([b, a, c]) => `${ok(b)} ${a}: <b>${c}</b>`).join('<br>')}</p>
    <p class="small">Sức mạnh đào trung bình 30 ngày <b>${eh(last.a)}</b> · 60 ngày <b>${eh(last.b)}</b> (${bpPct((last.a / last.b - 1) * 100)}).</p>
    ${hrChart(r)}
    <div class="tablewrap"><table>
      <thead><tr><th>Tín hiệu (MVRV &lt; ${HR_MVRV})</th><th>MVRV</th><th>Giá</th><th>1 năm sau</th><th>Giảm thêm tối đa</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="hint">💡 <b>Kiểm tra ${y0}–${y1}</b> (tự tính lại mỗi lần tải): có lọc MVRV dưới ${HR_MVRV}: <b>${sum(gs)}</b>.
      Các lần MVRV từ ${HR_MVRV} trở lên: ${sum(bs)}${recentBad ? `; gần nhất ${recentBad}` : ''}.
      Mẫu chỉ có ${gs.n} lần nên không phải chắc chắn 100%; sau tín hiệu giá vẫn có thể giảm thêm (tệ nhất ${bpPct(gs.worst, 0)}), nên tăng mức mua nhưng vẫn chia nhiều phần.</p>
    <p class="muted small">Hash Ribbons: trung bình sức mạnh đào 30 ngày cắt lên lại trung bình 60 ngày sau ít nhất ${HR_MIN_CAP} ngày nằm dưới. Dữ liệu Coin Metrics, ngày mới nhất ${bpDate(last.d)}/${last.d.slice(0, 4)} (trễ khoảng 1 ngày).</p>`;
}

// ---------- 3. Ví cá voi ----------
function bigWallets(w, sig) {
  const s = w?.bg?.series || {};
  const groups = [
    ['w10k', 'Ví trên 10,000 BTC', 'Phần lớn là ví sàn, quỹ ETF, công ty lưu ký'],
    ['w1k', 'Ví 1,000–10,000 BTC', 'Cá voi: quỹ, tổ chức, cá nhân rất giàu'],
    ['w100', 'Ví 100–1,000 BTC', 'Cá mập: nhà đầu tư lớn'],
  ].filter(([k]) => s[k]?.length > 30);
  if (!groups.length) return `<h2>🐋 Ví cá voi đang giữ bao nhiêu BTC</h2><p class="hint">Chưa có dữ liệu.</p>`;
  const rows = groups.map(([k, name, tip]) => {
    const ser = s[k], last = bpLast(ser), d7 = bpAgo(ser, 7), d30 = bpAgo(ser, 30);
    const c7 = d7 ? last[1] - d7[1] : null, c30 = d30 ? last[1] - d30[1] : null;
    if (k === 'w1k' && c30 != null) {
      const p = c30 / d30[1] * 100;
      sig.push({ name: 'Ví cá voi 1K–10K BTC', score: p > 0.3 ? 1 : p < -0.3 ? -1 : 0, text: `30 ngày ${c30 >= 0 ? 'tăng' : 'giảm'} ${fmtBig(Math.abs(c30))} BTC (${bpPct(p, 2)}). ${p > 0.3 ? 'Cá voi đang gom thêm.' : p < -0.3 ? 'Cá voi đang bớt BTC (bán hoặc chia nhỏ ví).' : 'Gần như không đổi.'}` });
    }
    return `<div class="bigwal">
      <div><b>${name}</b><br><small class="muted">${tip}</small></div>
      <div class="bignum"><b>${fmtBig(last[1])} BTC</b><br>
        ${c7 != null ? `<small class="${cls(c7)}">7 ngày ${bpBtc(c7)}</small>` : ''} ${c30 != null ? `<small class="${cls(c30)}">· 30 ngày ${bpBtc(c30)}</small>` : ''}</div>
      <div>${sparkline(ser.slice(-180).map((x) => x[1]))}</div></div>`;
  }).join('');
  const date = bpLast(s[groups[0][0]])?.[0];
  return `<h2>🐋 Ví cá voi đang giữ bao nhiêu BTC</h2>${rows}
    <p class="muted small">Tổng BTC nằm trong các ví theo cỡ, 180 ngày gần nhất, số liệu ngày ${date ? bpDate(date) : ''}. Nguồn BGeometrics. Một tổ chức có thể có nhiều ví, và sàn hay gộp/tách ví, nên chỉ nên xem xu hướng tăng hay giảm, không xem từng ngày.</p>`;
}

// ---------- 4. Nạp/rút sàn ----------
function bigBars(vals, labels) {
  const max = Math.max(...vals.map(Math.abs), 1), n = vals.length, bw = 100 / n;
  const bars = vals.map((v, i) => {
    const h = Math.abs(v) / max * 28;
    return `<rect x="${(i * bw + bw * 0.15).toFixed(2)}" y="${(v >= 0 ? 30 - h : 30).toFixed(2)}" width="${(bw * 0.7).toFixed(2)}" height="${Math.max(h, 0.4).toFixed(2)}" fill="var(--${v >= 0 ? 'up' : 'down'})"><title>${labels[i]}: ${v >= 0 ? 'rút ra' : 'nạp vào'} ${fmtBig(Math.abs(v))}</title></rect>`;
  }).join('');
  return `<svg class="bigbars" viewBox="0 0 100 60" preserveAspectRatio="none">${bars}<line x1="0" y1="30" x2="100" y2="30" stroke="var(--border)" stroke-width=".3"/></svg>
    <div class="bigaxis"><span>${labels[0]}</span><span>${labels[labels.length - 1]}</span></div>`;
}

function bigFlows(w, onchain, sig) {
  let html = '<h2>🏦 Nạp / rút sàn</h2>';
  for (const [coin, list] of [['BTC', w?.cm?.btc], ['ETH', w?.cm?.eth]]) {
    if (!list?.length) continue;
    const last30 = list.slice(-30), net = (a) => a.reduce((s, x) => s + x.out - x.in, 0);
    const n7 = net(list.slice(-7)), n30 = net(last30);
    if (coin === 'BTC') sig.push({ name: 'Nạp/rút mọi sàn (7 ngày)', score: n7 > 0 ? 1 : n7 < 0 ? -1 : 0,
      text: `${n7 >= 0 ? 'Rút ra' : 'Nạp vào'} ròng ${fmtBig(Math.abs(n7))} BTC. ${n7 >= 0 ? 'Coin rời sàn về ví riêng: thường là gom giữ lâu.' : 'Coin đổ lên sàn: thường là chuẩn bị bán.'}` });
    html += `<h3 class="small">${coin} · tổng mọi sàn theo ngày</h3>
      <p class="hint">7 ngày: <b class="${cls(n7)}">${n7 >= 0 ? 'rút ra' : 'nạp vào'} ${fmtBig(Math.abs(n7))} ${coin}</b> · 30 ngày: <b class="${cls(n30)}">${n30 >= 0 ? 'rút ra' : 'nạp vào'} ${fmtBig(Math.abs(n30))} ${coin}</b></p>
      ${bigBars(last30.map((x) => x.out - x.in), last30.map((x) => bpDate(x.d)))}`;
  }
  const o = onchain?.coins?.BTC;
  if (o?.byEx && o.hours >= 1) {
    const rows = Object.entries(o.byEx).map(([ex, v]) => ({ ex, ...v, d: v.out - v.in })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 8);
    html += `<h3 class="small">BTC · từng sàn, ${Math.round(o.hours)} giờ qua</h3><div class="tablewrap"><table>
      <thead><tr><th>Sàn</th><th>Đang giữ</th><th>Thay đổi</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.ex)}</td><td>${fmtBig(r.reserve)}</td><td class="${cls(r.d)}">${r.d ? `${r.d > 0 ? 'rút ' : 'nạp '}${fmtBig(Math.abs(r.d))}` : '<span class="muted">0</span>'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  return html + `<p class="hint"><span class="up">■ Rút khỏi sàn</span> (thường là gom về ví) · <span class="down">■ Nạp lên sàn</span> (thường để bán). Chạm cột để xem số.</p>
    <p class="muted small">Tổng mọi sàn: Coin Metrics Community (CC BY-NC 4.0), số liệu hôm qua là số tạm tính. Từng sàn: số dư các ví sàn đã công khai, website tự chụp mỗi giờ (chuyển giữa ví sàn chưa theo dõi cũng bị tính là nạp/rút).</p>`;
}

// ---------- 5. Quỹ ETF ----------
function bigEtf(etf, sig) {
  let html = '<h2>🏛 Quỹ ETF đang mua hay bán</h2>';
  let any = false;
  for (const coin of ['BTC', 'ETH']) {
    const list = (etf?.coins?.[coin] || []).filter((x) => x.total || Object.values(x.funds || {}).some((v) => v)); // bỏ phiên chưa có số
    if (!list.length) continue;
    any = true;
    const last = list[list.length - 1], last5 = list.slice(-5), s5 = last5.reduce((s, x) => s + x.total, 0);
    if (coin === 'BTC') sig.push({ name: 'Quỹ ETF BTC (5 phiên)', score: s5 > 0 ? 1 : s5 < 0 ? -1 : 0, text: `${etfM(s5)}. ${s5 > 0 ? 'Tiền mới đang vào quỹ: quỹ phải mua BTC.' : 'Nhà đầu tư rút tiền: quỹ phải bán BTC.'}` });
    const funds = {};
    for (const x of last5) for (const [f, v] of Object.entries(x.funds || {})) funds[f] = (funds[f] || 0) + v;
    const rows = Object.entries(funds).filter(([, v]) => v).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 6);
    html += `<h3 class="small">${coin} · phiên ${bpDate(last.d)}: <span class="${cls(last.total)}">${etfM(last.total)}</span> · 5 phiên: <span class="${cls(s5)}">${etfM(s5)}</span></h3>
      <div class="tablewrap"><table><thead><tr><th>Quỹ</th><th>Phiên ${bpDate(last.d)}</th><th>5 phiên</th></tr></thead><tbody>
      ${rows.map(([f, v]) => `<tr><td><b>${esc(f)}</b> <small class="muted">${ETF_NAMES[f] || ''}</small></td><td class="${cls(last.funds?.[f] || 0)}">${last.funds?.[f] ? etfM(last.funds[f]) : '<span class="muted">0</span>'}</td><td class="${cls(v)}">${etfM(v)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  return any ? html + `<p class="muted small">Triệu USD tiền vào (+) hoặc rút ra (−) mỗi phiên Mỹ. Nguồn Farside Investors, có số sau phiên Mỹ đóng cửa (sáng hôm sau giờ Việt Nam).</p>`
    : html + '<p class="hint">Chưa có dữ liệu.</p>';
}

// ---------- 6. Lệnh lớn trên Binance (bot ghi) ----------
// Bot ghi riêng mọi lệnh BTC từ 100K USD (hb/hs) kể từ 24/11/2026; ngày cũ hơn chưa có số này.
function bigOrders(history, sig) {
  const days = (history?.days || []).filter((d) => d.coins?.BTC?.hmin).slice(-14);
  const head = `<div class="row between"><h2>🐳 Lệnh BTC từ $100K trên Binance</h2><button class="ghost small" data-go="whale">Cá voi →</button></div>`;
  if (!days.length) return head + `<p class="hint">Bot bắt đầu ghi lệnh từ $100K từ ngày 24/11/2026. Số liệu sẽ hiện sau lần cập nhật kế tiếp (mỗi giờ).</p>`;
  const B = (d) => d.coins.BTC;
  const vals = days.map((d) => (B(d).hb || 0) - (B(d).hs || 0));
  const last7 = days.slice(-7);
  const sum = (k) => last7.reduce((s, d) => s + (B(d)[k] || 0), 0);
  const b7 = sum('hb'), s7 = sum('hs'), nb7 = sum('hnb'), ns7 = sum('hns');
  const today = B(days[days.length - 1]);
  const partial = today.hmin < 1380 ? ` <small class="muted">(đã ghi ${Math.floor(today.hmin / 60)} giờ ${today.hmin % 60} phút)</small>` : '';
  sig.push({ name: `Lệnh BTC từ $100K (${last7.length} ngày)`, score: b7 > s7 * 1.1 ? 1 : s7 > b7 * 1.1 ? -1 : 0,
    text: `Mua ${fmtUsdShort(b7)} (${nb7} lệnh) · bán ${fmtUsdShort(s7)} (${ns7} lệnh) trên Binance.` });
  return head + `
    <p class="hint">Hôm nay (từ 7:00)${partial}: mua <b class="up">${fmtUsdShort(today.hb || 0)}</b> (${today.hnb || 0} lệnh) · bán <b class="down">${fmtUsdShort(today.hs || 0)}</b> (${today.hns || 0} lệnh)</p>
    ${last7.length > 1 ? `<p class="hint">${last7.length} ngày: mua <b class="up">${fmtUsdShort(b7)}</b> · bán <b class="down">${fmtUsdShort(s7)}</b> → <b class="${cls(b7 - s7)}">${b7 >= s7 ? 'gom' : 'xả'} ${fmtUsdShort(Math.abs(b7 - s7))}</b></p>` : ''}
    ${days.length > 1 ? bigBars(vals, days.map((d) => bpDate(d.d))) : ''}
    <p class="muted small">Mọi lệnh khớp từ $100K trở lên trên Binance spot (BTC/USDT), chia theo bên chủ động mua hoặc bán, cộng theo nến ngày (7:00 sáng). Bot ghi từ 24/11/2026 nên lịch sử dài dần theo thời gian. Chỉ một sàn: tay to giao dịch ở sàn khác hoặc OTC thì không thấy.</p>`;
}

document.querySelector('.tab[data-tab="big"]').addEventListener('click', startBig);
setInterval(() => { if (!document.hidden && !$('#tab-big').hidden) startBig(); }, 5 * 60000);
if (location.hash === '#big') goTab('big');
