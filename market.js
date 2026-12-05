'use strict';
// Các tính năng bổ sung cho tab Cá voi (dùng biến/hàm chung từ app.js và whale.js: $, w, getJson, SPOT_API, fmt*, cls, esc).
// Được whale.js gọi qua startMarket(coin) khi đổi coin và refreshMarket(coin) mỗi 30 giây.

const MK_FAPI = 'https://fapi.binance.com/fapi/v1';
const mk = { coin: null, cvdFrame: '1d', cvdMarket: 'spot' };

function startMarket(coin) {
  mk.coin = coin;
  $('#wCvd').innerHTML = '<span class="muted small">Đang tải…</span>';
  startLiq(coin);
}

function refreshMarket(coin) {
  if (mk.coin !== coin) startMarket(coin);
  loadCvd(coin);
  loadEtf(coin);
  loadHistory(coin);
  renderFng();
}

// ---------- CVD: dòng tiền chủ động cộng dồn ----------
// Mỗi nến: CVD tăng thêm (mua chủ động − bán chủ động) = 2 × taker buy quote volume − quote volume.
const CVD_FRAMES = {
  '1d': { interval: '15m', limit: 96, label: '24 giờ', flat: 0.5 },
  '7d': { interval: '1h', limit: 168, label: '7 ngày', flat: 1.5 },
  '30d': { interval: '4h', limit: 180, label: '30 ngày', flat: 3 },
};

$('#wCvdOpts').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.frame) mk.cvdFrame = b.dataset.frame;
  if (b.dataset.market) mk.cvdMarket = b.dataset.market;
  $('#wCvdOpts').querySelectorAll('button').forEach((x) => x.classList.toggle('active',
    x.dataset.frame ? x.dataset.frame === mk.cvdFrame : x.dataset.market === mk.cvdMarket));
  if (mk.coin) loadCvd(mk.coin);
});

async function loadCvd(coin) {
  const f = CVD_FRAMES[mk.cvdFrame], market = mk.cvdMarket;
  const base = market === 'futures' ? MK_FAPI : SPOT_API;
  try {
    const k = await getJson(`${base}/klines?symbol=${coin}USDT&interval=${f.interval}&limit=${f.limit}`);
    if (mk.coin !== coin || mk.cvdMarket !== market || CVD_FRAMES[mk.cvdFrame] !== f) return;
    let cvd = 0, vol = 0;
    const pts = [{ t: k[0][0], price: +k[0][1], cvd: 0 }];
    for (const c of k) {
      cvd += 2 * +c[10] - +c[7];
      vol += +c[7];
      pts.push({ t: Math.min(c[6] + 1, Date.now()), price: +c[4], cvd });
    }
    renderCvd(pts, vol, f, market);
  } catch {
    $('#wCvd').innerHTML = market === 'futures'
      ? `<span class="muted small">${esc(coin)} chưa có hợp đồng futures USDT trên Binance. Chọn Spot.</span>`
      : '<span class="down small">Không tải được dữ liệu.</span>';
  }
}

// Đọc ý nghĩa: so hướng đi của giá với hướng đi của CVD.
function cvdVerdict(chg, net, vol, flat) {
  const netPct = net / (vol || 1) * 100;
  const p = chg >= flat ? 1 : chg <= -flat ? -1 : 0;
  const c = netPct >= 1 ? 1 : netPct <= -1 ? -1 : 0;
  if (p > 0 && c > 0) return ['up', '✅ Giá tăng nhờ lực mua chủ động. Xu hướng tăng khỏe.'];
  if (p < 0 && c < 0) return ['down', '⚠️ Giá giảm do bán chủ động áp đảo. Xu hướng giảm thật, chưa có dấu hiệu tạo đáy.'];
  if (p < 0 && c >= 0) return ['down', '🧱 Mua chủ động nhiều nhưng giá vẫn giảm: bên bán lớn đang xả bằng lệnh chờ, hấp thụ hết lực mua. Thường là dấu hiệu yếu, nên chờ CVD và giá cùng quay lên.'];
  if (p > 0 && c <= 0) return ['up', '🛡 Bán chủ động nhiều nhưng giá vẫn tăng: có người gom bằng lệnh chờ, đỡ hết lực bán. Thường là dấu hiệu tốt.'];
  if (c > 0) return ['up', '🟡 Giá đi ngang trong khi mua chủ động nhiều hơn: có thể đang được gom, nhưng cũng có người bán chặn phía trên.'];
  if (c < 0) return ['down', '🟡 Giá đi ngang trong khi bán chủ động nhiều hơn: có người đỡ giá bên dưới, cần xem phe nào bỏ cuộc trước.'];
  return ['muted', 'Giá và dòng tiền đều đi ngang, chưa có tín hiệu rõ.'];
}

function renderCvd(pts, vol, f, market) {
  const W = 600, H = 200, PAD = 6;
  const n = pts.length, x = (i) => (i / (n - 1) * W).toFixed(1);
  const cs = pts.map((p) => p.cvd), ps = pts.map((p) => p.price);
  const cMin = Math.min(0, ...cs), cMax = Math.max(0, ...cs), cSpan = cMax - cMin || 1;
  const pMin = Math.min(...ps), pMax = Math.max(...ps), pSpan = pMax - pMin || 1;
  const yc = (v) => (PAD + (cMax - v) / cSpan * (H - 2 * PAD)).toFixed(1);
  const yp = (v) => (PAD + (pMax - v) / pSpan * (H - 2 * PAD)).toFixed(1);
  const zero = yc(0);
  const cvdLine = pts.map((p, i) => `${x(i)},${yc(p.cvd)}`).join(' ');
  const priceLine = pts.map((p, i) => `${x(i)},${yp(p.price)}`).join(' ');
  const area = `0,${zero} ${cvdLine} ${W},${zero}`;

  const first = pts[0], last = pts[n - 1];
  const chg = (last.price - first.price) / first.price * 100;
  const [vcls, vtext] = cvdVerdict(chg, last.cvd, vol, f.flat);
  const tfmt = (t) => new Date(t).toLocaleString('vi-VN', f.interval === '15m'
    ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const sUsd = (v) => (v >= 0 ? '+' : '') + fmtUsdShort(v);

  $('#wCvd').innerHTML = `
    <div class="cvdbox">
      <svg class="cvd" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs>
          <clipPath id="cvdUp"><rect x="0" y="0" width="${W}" height="${zero}"/></clipPath>
          <clipPath id="cvdDn"><rect x="0" y="${zero}" width="${W}" height="${H - zero}"/></clipPath>
        </defs>
        <polygon points="${area}" fill="var(--up)" opacity=".22" clip-path="url(#cvdUp)"/>
        <polygon points="${area}" fill="var(--down)" opacity=".22" clip-path="url(#cvdDn)"/>
        <line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="var(--muted)" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
        <polyline points="${cvdLine}" fill="none" stroke="${last.cvd >= 0 ? 'var(--up)' : 'var(--down)'}" stroke-width="2" vector-effect="non-scaling-stroke"/>
        <polyline points="${priceLine}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>
        <line class="cvdcross" x1="0" x2="0" y1="0" y2="${H}" stroke="var(--muted)" vector-effect="non-scaling-stroke" style="display:none"/>
      </svg>
      <div class="cvdtip" hidden></div>
    </div>
    <div class="row between small muted"><span>${tfmt(first.t)}</span><span>${tfmt(last.t)}</span></div>
    <div class="legend cvdlegend">
      <span><i style="background:var(--accent)"></i>Giá ${fmtPrice(last.price)} <b class="${cls(chg)}">${fmtPct(chg)}</b> trong ${f.label}</span>
      <span><i style="background:${last.cvd >= 0 ? 'var(--up)' : 'var(--down)'}"></i>CVD <b class="${cls(last.cvd)}">${sUsd(last.cvd)}</b>
        ${last.cvd >= 0 ? '(mua chủ động nhiều hơn)' : '(bán chủ động nhiều hơn)'} · ${market === 'futures' ? 'Futures' : 'Spot'} Binance</span>
    </div>
    <p class="verdictline ${vcls}">${vtext}</p>
    <p class="hint">CVD đi lên = người mua chủ động (khớp lệnh ngay) nhiều hơn người bán chủ động. Đặt cạnh đường giá để biết phe nào thật sự thắng:
      cùng chiều là xu hướng thật, ngược chiều là có người lớn đứng phía bên kia bằng lệnh chờ.</p>`;

  // Chạm/rê chuột để xem giá trị từng thời điểm.
  const box = $('#wCvd .cvdbox'), svg = box.querySelector('svg'), cross = box.querySelector('.cvdcross'), tip = box.querySelector('.cvdtip');
  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round((clientX - r.left) / r.width * (n - 1))));
    const p = pts[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.display = '';
    tip.hidden = false;
    tip.innerHTML = `${tfmt(p.t)}<br>Giá <b>${fmtPrice(p.price)}</b><br>CVD <b class="${cls(p.cvd)}">${sUsd(p.cvd)}</b>`;
    const left = (i / (n - 1)) * r.width;
    tip.style.left = Math.min(Math.max(left - tip.offsetWidth / 2, 0), r.width - tip.offsetWidth) + 'px';
  };
  const hide = () => { cross.style.display = 'none'; tip.hidden = true; };
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', hide);
}

// ---------- Thanh lý (liquidation) realtime ----------
// Luồng !forceOrder@arr của Binance Futures: lệnh bị sàn đóng cưỡng bức vì hết ký quỹ.
// S = SELL nghĩa là sàn bán ra để đóng vị thế LONG (Long bị thanh lý); S = BUY là Short bị thanh lý.
// Lưu ý: Binance chỉ gửi tối đa 1 lệnh thanh lý mỗi giây cho mỗi cặp, nên con số là mẫu, thường thấp hơn thực tế.
const LIQ_WS = 'wss://fstream.binance.com/market/ws/!forceOrder@arr';
const LIQ_FEED_MAX = 60;
const LIQ_MARKET_MIN = 50000; // danh sách toàn thị trường chỉ hiện lệnh từ 50K USD
const liq = {
  ws: null, since: null, coin: null,
  coinSum: { long: 0, short: 0, nLong: 0, nShort: 0 }, all: { long: 0, short: 0, nLong: 0, nShort: 0 },
  coinFeed: [], allFeed: [], timer: null,
};

function startLiq(coin) {
  liq.coin = coin;
  liq.coinSum = { long: 0, short: 0, nLong: 0, nShort: 0 };
  liq.coinFeed = [];
  liq.coinSince = Date.now();
  if (!liq.ws) connectLiq();
  renderLiq();
}

function connectLiq() {
  const ws = new WebSocket(LIQ_WS);
  liq.ws = ws;
  liq.since ||= Date.now();
  ws.onopen = () => renderLiq();
  ws.onmessage = (e) => {
    const o = JSON.parse(e.data).o;
    if (!o || !o.s.endsWith('USDT')) return;
    const value = +o.ap * +o.z, isLong = o.S === 'SELL', coin = o.s.slice(0, -4);
    const item = { coin, value, isLong, price: +o.ap, time: o.T };
    const add = (sum) => { if (isLong) { sum.long += value; sum.nLong++; } else { sum.short += value; sum.nShort++; } };
    add(liq.all);
    if (value >= LIQ_MARKET_MIN) { liq.allFeed.unshift(item); liq.allFeed.length = Math.min(liq.allFeed.length, LIQ_FEED_MAX); }
    if (coin === liq.coin) { add(liq.coinSum); liq.coinFeed.unshift(item); liq.coinFeed.length = Math.min(liq.coinFeed.length, LIQ_FEED_MAX); }
    // Gộp các lần vẽ lại (thanh lý hàng loạt có thể tới nhiều tin mỗi giây).
    liq.timer ||= setTimeout(() => { liq.timer = null; renderLiq(); }, 500);
  };
  ws.onclose = () => {
    if (liq.ws !== ws) return;
    liq.ws = null;
    renderLiq('Mất kết nối, đang thử lại…');
    setTimeout(() => { if (!liq.ws) connectLiq(); }, 3000);
  };
}

function liqRow(label, s) {
  const total = s.long + s.short, pct = total ? s.long / total * 100 : 50;
  return `<div class="flow liqflow"><span>${label}</span>
    <div class="bar liqbar${total ? '' : ' empty'}" title="Long ${pct.toFixed(0)}% / Short ${(100 - pct).toFixed(0)}%"><span style="width:${pct}%"></span></div>
    <span class="verdict small"><b class="down">${fmtUsdShort(s.long)}</b> / <b class="up">${fmtUsdShort(s.short)}</b></span></div>`;
}

function liqVerdict(s, name) {
  const total = s.long + s.short;
  if (total < 1000) return `Chưa có thanh lý đáng kể của ${name}.`;
  const pct = s.long / total * 100;
  if (pct >= 65) return `💥 Phe <b class="down">LONG bị quét</b> là chính (${pct.toFixed(0)}%): giá đang bị đạp xuống, người dùng đòn bẩy mua lên bị cháy tài khoản. Sau đợt quét lớn, giá hay hồi lại vì lực bán cưỡng bức đã hết.`;
  if (pct <= 35) return `💥 Phe <b class="up">SHORT bị quét</b> là chính (${(100 - pct).toFixed(0)}%): giá bị đẩy lên, người bán khống bị buộc mua lại (short squeeze), giá có thể tăng vọt ngắn hạn.`;
  return 'Long và Short bị thanh lý khá cân bằng: giá giật hai chiều.';
}

function liqFeed(list, showCoin) {
  if (!list.length) return '<p class="muted small">Chưa có lệnh nào.</p>';
  return `<table class="liqtable"><tbody>${list.map((x) => `<tr>
    <td>${new Date(x.time).toLocaleTimeString('vi-VN')}</td>
    ${showCoin ? `<td><b>${esc(x.coin)}</b></td>` : ''}
    <td class="${x.isLong ? 'down' : 'up'}">${x.isLong ? 'Long cháy' : 'Short cháy'}</td>
    <td>${fmtPrice(x.price)}</td>
    <td class="${x.isLong ? 'down' : 'up'}"><b>${fmtUsdShort(x.value)}</b></td></tr>`).join('')}</tbody></table>`;
}

function renderLiq(status) {
  const el = $('#wLiq');
  if (!el || !liq.coin) return;
  const t = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  $('#wLiqLive').innerHTML = status ? `<span class="down">● ${status}</span>`
    : liq.ws?.readyState === 1 ? '<span class="up">● Live</span>' : 'Đang kết nối…';
  const c = liq.coinSum;
  el.innerHTML = `
    ${liqRow(esc(liq.coin), c)}
    ${liqRow('Toàn thị trường', liq.all)}
    <p class="hint"><b class="down">Đỏ = Long bị thanh lý</b> · <b class="up">Xanh = Short bị thanh lý</b>.
      ${esc(liq.coin)} từ ${t(liq.coinSince)} (${c.nLong + c.nShort} lệnh), toàn thị trường từ ${t(liq.since)} (${liq.all.nLong + liq.all.nShort} lệnh).</p>
    <p class="verdictline">${liqVerdict(c.long + c.short >= 1000 ? c : liq.all, c.long + c.short >= 1000 ? esc(liq.coin) : 'toàn thị trường')}</p>
    <div class="grid2 liqgrid">
      <div><h3 class="small">${esc(liq.coin)}</h3><div class="tablewrap feed">${liqFeed(liq.coinFeed, false)}</div></div>
      <div><h3 class="small">Toàn thị trường <span class="muted">(từ ${fmtUsdShort(LIQ_MARKET_MIN)})</span></h3><div class="tablewrap feed">${liqFeed(liq.allFeed, true)}</div></div>
    </div>
    <p class="hint">Chỉ tính từ lúc mở trang. Binance chỉ gửi tối đa 1 lệnh thanh lý mỗi giây cho mỗi cặp, nên con số thực tế thường lớn hơn.
      Coin không có futures trên Binance sẽ không có thanh lý.</p>`;
}

// ---------- Dòng tiền quỹ ETF Bitcoin/Ethereum (Mỹ) ----------
// data/etf.json do GitHub Actions tạo từ bảng công khai của Farside Investors (triệu USD mỗi phiên).
const ETF_BARS = 30;
const ETF_NAMES = { IBIT: 'BlackRock', ETHA: 'BlackRock', FBTC: 'Fidelity', FETH: 'Fidelity', GBTC: 'Grayscale', ETHE: 'Grayscale',
  BTC: 'Grayscale Mini', ETH: 'Grayscale Mini', ARKB: 'ARK', BITB: 'Bitwise', ETHW: 'Bitwise', HODL: 'VanEck', ETHV: 'VanEck' };
const etfM = (v) => `${v >= 0 ? '+' : '−'}$${Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(2) + 'B' : Math.abs(v).toFixed(1) + 'M'}`;

async function loadEtf(coin) {
  const card = $('#wEtfCard');
  if (coin !== 'BTC' && coin !== 'ETH') { card.hidden = true; return; }
  card.hidden = false;
  const data = await loadData('etf.json');
  if (mk.coin !== coin) return;
  const days = data?.coins?.[coin];
  if (!days?.length) { $('#wEtf').innerHTML = '<span class="muted small">Chưa có dữ liệu ETF (đang được tạo, thử lại sau ít phút).</span>'; return; }

  const last = days[days.length - 1];
  const sum = (n) => days.slice(-n).reduce((s, x) => s + x.total, 0);
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && last.total && Math.sign(days[i].total) === Math.sign(last.total); i--) streak++;
  const n20 = Math.min(20, days.length), s5 = sum(5), s20 = sum(n20);
  const top = Object.entries(last.funds).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
    .map(([k, v]) => `${k}${ETF_NAMES[k] ? ` <span class="muted">(${ETF_NAMES[k]})</span>` : ''} <b class="${cls(v)}">${etfM(v)}</b>`).join(' · ');
  const verdict = s5 > 0 && s20 > 0 ? ['up', `✅ Quỹ ETF đang <b>mua vào</b> đều đặn: cả 5 phiên và ${n20} phiên đều vào ròng. Dòng tiền tổ chức ủng hộ giá ${coin}.`]
    : s5 < 0 && s20 < 0 ? ['down', `⚠️ Quỹ ETF đang <b>rút tiền</b> liên tục: cả 5 phiên và ${n20} phiên đều ra ròng. Đây thường là lý do giá ${coin} giảm kéo dài.`]
    : s5 > 0 ? ['up', '🔄 Gần đây dòng tiền ETF <b>quay lại vào</b> sau giai đoạn rút ra. Theo dõi thêm vài phiên để xác nhận.']
    : ['down', '🔄 Gần đây dòng tiền ETF <b>chuyển sang rút</b> sau giai đoạn vào ròng. Cần cẩn thận.'];

  const bars = days.slice(-ETF_BARS), max = Math.max(...bars.map((x) => Math.abs(x.total)), 1);
  const dfmt = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  $('#wEtf').innerHTML = `
    <div class="etfhead">
      <div><span class="muted small">Phiên ${dfmt(last.d)}</span><div class="etfbig ${cls(last.total)}">${etfM(last.total)}</div></div>
      <div><span class="muted small">5 phiên</span><div class="etfmid ${cls(s5)}">${etfM(s5)}</div></div>
      <div><span class="muted small">${n20} phiên</span><div class="etfmid ${cls(s20)}">${etfM(s20)}</div></div>
      <div><span class="muted small">Liên tiếp</span><div class="etfmid ${cls(last.total)}">${streak} phiên ${last.total >= 0 ? 'vào' : 'rút'}</div></div>
    </div>
    ${top ? `<p class="hint">Phiên ${dfmt(last.d)}: ${top}</p>` : ''}
    <div class="etfbars">${bars.map((x) => `<span class="${x.total >= 0 ? 'pos' : 'neg'}" style="--h:${(Math.abs(x.total) / max * 50).toFixed(1)}%" data-tip="${dfmt(x.d)}: ${etfM(x.total)}"></span>`).join('')}</div>
    <div class="row between small muted"><span>${dfmt(bars[0].d)}</span><span id="wEtfTip">Chạm vào cột để xem số</span><span>${dfmt(last.d)}</span></div>
    <p class="verdictline ${verdict[0]}">${verdict[1]}</p>
    <p class="hint">Số tiền các quỹ ETF ${coin} spot ở Mỹ nhận vào (+) hoặc bị rút ra (−) mỗi phiên, gồm BlackRock, Fidelity, Grayscale…
      Số của phiên Mỹ thường có vào tối hoặc sáng hôm sau giờ Việt Nam. Nguồn: <a href="https://farside.co.uk/${coin.toLowerCase()}/" target="_blank" rel="noopener">Farside Investors</a>.</p>`;
  const tip = $('#wEtfTip');
  const bar = $('#wEtf .etfbars');
  const show = (e) => { if (e.target.dataset.tip) tip.textContent = e.target.dataset.tip; };
  bar.addEventListener('pointerover', show);
  bar.addEventListener('pointerdown', show);
}

// ---------- Lịch sử mua/bán theo ngày, tuần, tháng (số bot ghi lại từ sàn Binance) ----------
// data/history.json: GitHub Actions lấy từ bot mỗi giờ. Gộp tuần (thứ Hai) và tháng theo mốc nến Binance.
// Hai chế độ: 'all' = mọi lệnh khớp từ 100 USD trở lên (ab/as/anb/ans, amin = số phút đã ghi);
//             'big' = chỉ lệnh lớn đúng như bot báo Telegram (b/s/nb/ns).
mk.histFrame = 'd';
mk.histMode = 'all';
const HIST_BARS = { d: 30, w: 26, m: 24 };
const HIST_MIN_USD = 100;

$('#wHistOpts').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.hf) mk.histFrame = b.dataset.hf;
  if (b.dataset.hm) mk.histMode = b.dataset.hm;
  $('#wHistOpts').querySelectorAll('button').forEach((x) => x.classList.toggle('active',
    x.dataset.hf ? x.dataset.hf === mk.histFrame : x.dataset.hm === mk.histMode));
  if (mk.coin) loadHistory(mk.coin);
});

function histKey(d, f) {
  if (f === 'd') return d;
  if (f === 'm') return d.slice(0, 7);
  const t = Date.parse(d + 'T00:00:00Z'), wd = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - wd * 864e5).toISOString().slice(0, 10); // thứ Hai đầu tuần
}
function histLabel(k, f) {
  if (f === 'm') return `${k.slice(5, 7)}/${k.slice(0, 4)}`;
  return `${k.slice(8, 10)}/${k.slice(5, 7)}`;
}
// Số phút của kỳ (ngày/tuần/tháng) tính tới hiện tại, để biết kỳ đó đã ghi đủ chưa.
function histPeriodMinutes(k, f) {
  const from = Date.parse((f === 'm' ? k + '-01' : k) + 'T00:00:00Z');
  const to = f === 'd' ? from + 864e5 : f === 'w' ? from + 7 * 864e5
    : Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth() + 1, 1);
  return (Math.min(to, Date.now()) - from) / 60000;
}

async function loadHistory(coin) {
  const el = $('#wHist');
  const data = await loadData('history.json');
  if (mk.coin !== coin) return;
  if (!data?.days?.length) { el.innerHTML = '<span class="muted small">Chưa có dữ liệu lịch sử từ bot (đang được tạo, thử lại sau).</span>'; return; }
  const bigMin = data.coins?.[coin];
  if (!bigMin) {
    el.innerHTML = `<p class="muted small">Bot chỉ ghi số liệu cho ${Object.keys(data.coins).join(', ')}. ${esc(coin)} chưa có trong danh sách theo dõi của bot.</p>`;
    return;
  }
  const f = mk.histFrame, all = mk.histMode === 'all';
  const F = all ? { b: 'ab', s: 'as', nb: 'anb', ns: 'ans' } : { b: 'b', s: 's', nb: 'nb', ns: 'ns' };
  const groups = new Map();
  for (const day of data.days) {
    const t = day.coins[coin] || {};
    if (all && !t.amin) continue; // ngày bot chưa ghi phần "mọi lệnh từ 100 USD"
    const k = histKey(day.d, f);
    const g = groups.get(k) || { k, b: 0, s: 0, nb: 0, ns: 0, min: 0, cut: 0 };
    g.b += t[F.b] || 0; g.s += t[F.s] || 0; g.nb += t[F.nb] || 0; g.ns += t[F.ns] || 0;
    g.min += all ? t.amin : day.runs; g.cut += t.acut || 0;
    groups.set(k, g);
  }
  const t = (ms) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  if (!groups.size) {
    el.innerHTML = `<p class="hint">⏳ Bot vừa bắt đầu cộng mọi lệnh từ $${HIST_MIN_USD} của ${esc(coin)}. Số liệu sẽ hiện sau lần cập nhật kế tiếp (web lấy số của bot mỗi giờ).</p>`;
    return;
  }
  const list = [...groups.values()].sort((a, b) => (a.k < b.k ? -1 : 1)).slice(-HIST_BARS[f]);
  const curKey = histKey(new Date().toISOString().slice(0, 10), f); // kỳ đang chạy (chưa đóng nến)
  const max = Math.max(...list.map((g) => Math.max(g.b, g.s)), 1);
  const tb = list.reduce((x, g) => x + g.b, 0), ts = list.reduce((x, g) => x + g.s, 0);
  const strong = all ? 55 : 60; // tổng toàn bộ lệnh: 55% đã là nghiêng rõ; lệnh lớn ít lệnh nên cần 60%
  const lean = (g) => { const x = g.b + g.s; return !x ? 0 : g.b / x * 100 >= strong ? 1 : g.b / x * 100 <= 100 - strong ? -1 : 0; };
  const closed = list.filter((g) => g.k !== curKey);
  const nG = closed.filter((g) => lean(g) > 0).length, nX = closed.filter((g) => lean(g) < 0).length;
  const unit = { d: 'ngày', w: 'tuần', m: 'tháng' }[f];
  const net = tb - ts, pct = tb + ts ? tb / (tb + ts) * 100 : 50;
  const what = all ? 'Tổng mua/bán' : 'Lệnh lớn';
  const verdict = pct >= strong ? ['up', `🟢 ${what} nghiêng về <b>MUA</b> (${pct.toFixed(0)}% là mua chủ động).`]
    : pct <= 100 - strong ? ['down', `🔴 ${what} nghiêng về <b>BÁN</b> (${(100 - pct).toFixed(0)}% là bán chủ động).`]
    : ['muted', `⚪ ${what} khá cân bằng (${pct.toFixed(0)}% mua).`];
  const sUsd = (v) => fmtUsdShort(v);
  if (!tb && !ts) {
    const first = data.days.find((x) => x.first)?.first;
    el.innerHTML = `<p class="hint">📭 ${first ? `Từ lúc bot bắt đầu ghi (${t(first)})` : `Trong ${list.length} ${unit} gần nhất`} đến lần cập nhật gần nhất (${t(data.updated)}),
      <b>${esc(coin)}</b> chưa có lệnh nào từ ${all ? '$' + HIST_MIN_USD : fmtUsdShort(bigMin)} trở lên, nên chưa có cột nào.</p>
      <p class="hint">Đây là bình thường với coin ít giao dịch hoặc lúc thị trường vắng. Web cập nhật số của bot mỗi giờ.</p>`;
    return;
  }
  const cover = (g) => {
    const need = histPeriodMinutes(g.k, f), pctCover = Math.min(100, g.min / need * 100);
    return pctCover >= 97 ? '' : ` · mới ghi ${g.min >= 120 ? Math.round(g.min / 60) + ' giờ' : g.min + ' phút'} (${pctCover.toFixed(0)}% kỳ này)`;
  };
  const partial = list.some((g) => cover(g));
  el.innerHTML = `
    <div class="histbars">${list.map((g) => `<span class="${g.k === curKey ? 'cur' : ''} ${cover(g) ? 'part' : ''}"
        data-tip="${histLabel(g.k, f)}${g.k === curKey ? ' (đang chạy)' : ''}: mua ${sUsd(g.b)} (${g.nb.toLocaleString('en-US')} lệnh) · bán ${sUsd(g.s)} (${g.ns.toLocaleString('en-US')} lệnh) · ròng ${g.b - g.s >= 0 ? '+' : ''}${sUsd(g.b - g.s)}${cover(g)}">
        <i class="b" style="height:${(g.b / max * 50).toFixed(1)}%"></i><i class="s" style="height:${(g.s / max * 50).toFixed(1)}%"></i></span>`).join('')}</div>
    <div class="row between small muted"><span>${histLabel(list[0].k, f)}</span><span id="wHistTip">Chạm vào cột để xem số</span><span>${histLabel(list[list.length - 1].k, f)}</span></div>
    <p class="hint">${list.length} ${unit} gần nhất: mua <b class="up">${sUsd(tb)}</b> · bán <b class="down">${sUsd(ts)}</b> · ròng <b class="${cls(net)}">${net >= 0 ? '+' : ''}${sUsd(net)}</b>
      ${closed.length ? ` · ${nG} ${unit} nghiêng mua, ${nX} ${unit} nghiêng bán, ${closed.length - nG - nX} cân bằng` : ''}</p>
    <p class="verdictline ${verdict[0]}">${verdict[1]}</p>
    <p class="hint">${all
      ? `Tổng tiền của <b>mọi lệnh khớp từ $${HIST_MIN_USD} trở lên</b> trên sàn Binance (spot), chia theo bên chủ động: mua chủ động (xanh) và bán chủ động (đỏ). Bỏ qua lệnh lẻ dưới $${HIST_MIN_USD}.`
      : `Chỉ tính lệnh lớn từ ${fmtUsdShort(bigMin)}, đúng các lệnh bot báo qua Telegram.`}
      Theo nến Binance: ngày mới lúc 7:00, tuần mới sáng thứ Hai. Cột viền nét đứt là kỳ đang chạy${partial ? ', cột mờ là kỳ chưa ghi đủ (bot mới bắt đầu ghi giữa kỳ)' : ''}.
      Lịch sử dài dần theo thời gian vì bot chỉ ghi được từ lúc bắt đầu.</p>`;
  const tip = $('#wHistTip'), bars = $('#wHist .histbars');
  const show = (e) => { const sp = e.target.closest('[data-tip]'); if (sp) tip.textContent = sp.dataset.tip; };
  bars.addEventListener('pointerover', show);
  bars.addEventListener('pointerdown', show);
}

// ---------- Chỉ số Sợ hãi & Tham lam (toàn thị trường crypto) ----------
// Nguồn: Alternative.me (cập nhật mỗi ngày lúc 7:00 sáng giờ VN). 0 = sợ hãi tột độ, 100 = tham lam tột độ.
const FNG_API = 'https://api.alternative.me/fng/?limit=31';
const fngCache = { at: 0, data: null };
async function loadFng() {
  if (Date.now() - fngCache.at < 10 * 60000 && fngCache.data) return fngCache.data;
  const d = await getJson(FNG_API);
  fngCache.data = d.data.map((x) => ({ v: +x.value, t: +x.timestamp * 1000 })); // mới nhất trước
  fngCache.at = Date.now();
  return fngCache.data;
}
function fngInfo(v) {
  if (v <= 24) return { name: 'Sợ hãi tột độ', color: '#f6465d', emoji: '😱', tip: 'Đám đông hoảng loạn bán tháo. Trong quá khứ đây thường là vùng tốt để <b>DCA dần</b> (mua từng phần, không dồn hết vốn), vì giá đã bị bán quá mức.' };
  if (v <= 44) return { name: 'Sợ hãi', color: '#f7931a', emoji: '😟', tip: 'Thị trường còn e dè. Có thể tiếp tục DCA theo kế hoạch, ưu tiên mua ở các vùng hỗ trợ.' };
  if (v <= 55) return { name: 'Trung lập', color: '#8b939e', emoji: '😐', tip: 'Tâm lý cân bằng, chưa nghiêng hẳn về bên nào.' };
  if (v <= 75) return { name: 'Tham lam', color: '#7ccf8a', emoji: '🙂', tip: 'Đám đông bắt đầu hưng phấn. Không nên mua đuổi, giữ kỷ luật DCA.' };
  return { name: 'Tham lam tột độ', color: '#0ecb81', emoji: '🤑', tip: 'Đám đông quá hưng phấn, dễ có điều chỉnh mạnh. Cân nhắc <b>chốt lời một phần</b> và tạm dừng mua đuổi.' };
}

function fngGauge(v, color) {
  // Nửa vòng tròn 5 màu, kim chỉ vào giá trị.
  const seg = [[0, 25, '#f6465d'], [25, 45, '#f7931a'], [45, 55, '#8b939e'], [55, 75, '#7ccf8a'], [75, 100, '#0ecb81']];
  const pt = (x, r) => { const a = Math.PI * (1 - x / 100); return [(60 + r * Math.cos(a)).toFixed(2), (60 - r * Math.sin(a)).toFixed(2)]; };
  const arcs = seg.map(([a, b, c]) => { const [x1, y1] = pt(a, 48), [x2, y2] = pt(b, 48);
    return `<path d="M${x1} ${y1} A48 48 0 0 1 ${x2} ${y2}" stroke="${c}" stroke-width="10" fill="none"/>`; }).join('');
  const [nx, ny] = pt(v, 40);
  return `<svg class="fnggauge" viewBox="0 0 120 68">${arcs}
    <line x1="60" y1="60" x2="${nx}" y2="${ny}" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="60" cy="60" r="4" fill="var(--text)"/></svg>`;
}

async function renderFng() {
  const el = $('#wFng');
  if (!el) return;
  try {
    const d = await loadFng();
    const now = d[0], info = fngInfo(now.v);
    const ago = (i, label) => d[i] ? `<div><span class="muted small">${label}</span><b style="color:${fngInfo(d[i].v).color}">${d[i].v}</b></div>` : '';
    el.innerHTML = `
      <div class="fngbox">
        <div class="fngleft">${fngGauge(now.v, info.color)}
          <div class="fngval" style="color:${info.color}">${now.v}</div>
          <div class="fngname" style="color:${info.color}">${info.emoji} ${info.name}</div></div>
        <div class="fngright">
          <div class="fngago">${ago(1, 'Hôm qua')}${ago(7, '7 ngày trước')}${ago(30, '30 ngày trước')}</div>
          ${sparkline(d.slice().reverse().map((x) => x.v))}
        </div>
      </div>
      <p class="verdictline">${info.tip}</p>
      <p class="hint">Chỉ số đo tâm lý chung của thị trường crypto (biến động, khối lượng, mạng xã hội, tỷ trọng BTC…), cập nhật mỗi ngày.
        Nguồn: <a href="https://alternative.me/crypto/fear-and-greed-index/" target="_blank" rel="noopener">Alternative.me</a>.</p>`;
  } catch {
    el.innerHTML = '<span class="down small">Không tải được chỉ số.</span>';
  }
}

// Dòng ngắn cho tab Danh mục (đặt trên phần gợi ý vùng mua DCA).
async function renderFngLine() {
  const el = $('#dcaFng');
  if (!el) return;
  try {
    const v = (await loadFng())[0].v, info = fngInfo(v);
    el.innerHTML = `Tâm lý thị trường hôm nay: <b style="color:${info.color}">${info.emoji} ${v} · ${info.name}</b>. ${info.tip}`;
  } catch { el.innerHTML = ''; }
}

// ---------- Gợi ý vùng mua DCA (tab Danh mục) ----------
// Dùng các mức Pivot (pivot.js: loadPivotCoin, pv.data, MAIN_LEVELS, PIV_FRAMES) nằm dưới giá hiện tại.
// Các mức sát nhau (≤1.5%) gộp thành một vùng; khung lớn hơn nặng ký hơn: ngày 1, tuần 2, tháng 3, quý 4, năm 5 điểm.
const DCA_BUDGET_KEY = 'dca-zone-budget';
const DCA_FALLBACK = ['BTC', 'ETH', 'ARB', 'APT', 'FET', 'OP', 'TIA', 'LDO'];
const DCA_WEIGHT = { d: 1, w: 2, m: 3, q: 4, y: 5 };
const DCA_SPLIT = { 1: [1], 2: [0.4, 0.6], 3: [0.25, 0.35, 0.4] }; // vùng càng sâu mua càng nhiều
const dcaState = { busy: false, budget: (() => { try { return +localStorage.getItem(DCA_BUDGET_KEY) || 100; } catch { return 100; } })() };

function dcaZones(frames, price) {
  const pts = [];
  for (const f of PIV_FRAMES) {
    const fr = frames[f.key];
    if (!fr) continue;
    for (const n of MAIN_LEVELS) {
      const v = fr.levels[n];
      if (v > 0 && v < price && v > price * 0.6) pts.push({ v, label: `${n} ${f.name}`, w: DCA_WEIGHT[f.key] });
    }
  }
  pts.sort((a, b) => b.v - a.v); // gần giá nhất trước
  const groups = [];
  for (const p of pts) {
    const g = groups[groups.length - 1];
    if (g && (g.hi - p.v) / g.hi <= 0.015) { g.items.push(p); g.lo = p.v; g.score += p.w; }
    else groups.push({ hi: p.v, lo: p.v, items: [p], score: p.w });
  }
  return groups.filter((g) => g.score >= 2).slice(0, 3).map((g) => ({
    ...g, mid: (g.hi + g.lo) / 2, stars: g.score >= 6 ? 3 : g.score >= 3 ? 2 : 1,
  }));
}

function dcaFresh(coin) {
  const d = pv.data[coin];
  return d && !d.error && Date.now() - d.at < 30 * 60000 && Object.values(d.frames).every((fr) => fr.next > Date.now());
}

async function renderDcaZones(hs) {
  const el = $('#dcaZones');
  if (!el || typeof loadPivotCoin !== 'function') return;
  renderFngLine();
  const held = hs.filter((h) => h.qty > 0 && h.coin !== 'USDT' && prices[h.coin]);
  const coins = held.length ? held.map((h) => h.coin) : DCA_FALLBACK;
  const missing = coins.filter((c) => !dcaFresh(c));
  if (missing.length && !dcaState.busy) {
    dcaState.busy = true;
    await Promise.all(missing.map((c) => loadPivotCoin(c)));
    dcaState.busy = false;
  }
  const budget = dcaState.budget;
  const blocks = coins.map((coin) => {
    const d = pv.data[coin], price = prices[coin], h = held.find((x) => x.coin === coin);
    if (!d || d.error || !price) return `<div class="dcacoin"><b>${esc(coin)}</b> <span class="muted small">Đang tải…</span></div>`;
    const zones = dcaZones(d.frames, price);
    const head = `<div class="row between wrap"><span><b>${esc(coin)}</b> · giá <b>${fmtPrice(price)}</b>${h?.avg
      ? ` · DCA của bạn <b>${fmtPrice(h.avg)}</b> <span class="${cls(price - h.avg)}">(${fmtPct((price - h.avg) / h.avg * 100)})</span>` : ''}</span></div>`;
    if (!zones.length) return `<div class="dcacoin">${head}<p class="hint">Giá đang dưới hầu hết các mức hỗ trợ Pivot, chưa có vùng mua rõ ràng. Cẩn thận "bắt dao rơi", nên chia nhỏ vốn và chờ giá ổn định.</p></div>`;
    const split = DCA_SPLIT[zones.length];
    let addQty = 0;
    const rows = zones.map((z, i) => {
      const amt = budget * split[i];
      addQty += amt / z.mid;
      const inZone = price <= z.hi * 1.005;
      return `<div class="dcarow ${inZone ? 'in' : ''}">
        <span>Vùng ${i + 1} <span class="stars">${'★'.repeat(z.stars)}${'☆'.repeat(3 - z.stars)}</span></span>
        <span><b>${fmtPrice(z.lo)}${z.hi !== z.lo ? ' – ' + fmtPrice(z.hi) : ''}</b> <span class="muted small">${z.items.map((x) => x.label).join(', ')}</span></span>
        <span class="${inZone ? 'up' : 'down'}">${inZone ? '🎯 đang ở vùng' : fmtPct((z.mid - price) / price * 100)}</span>
        <span>${fmtUsd(amt).replace('.00', '')}</span>
      </div>`;
    }).join('');
    const after = h ? (h.cost + budget) / (h.qty + addQty) : null;
    return `<div class="dcacoin">${head}${rows}
      ${h ? `<p class="hint">Nếu khớp đủ ${zones.length} vùng với ${fmtUsd(budget).replace('.00', '')}: giá DCA ${fmtPrice(h.avg)} → <b class="${cls(h.avg - after)}">${fmtPrice(after)}</b> (${fmtPct((after - h.avg) / h.avg * 100)}).</p>` : ''}
    </div>`;
  }).join('');
  el.innerHTML = `
    ${held.length ? '' : '<p class="hint">Bạn chưa có coin nào trong danh mục, đang hiện gợi ý cho BTC, ETH và 7 coin theo dõi.</p>'}
    ${blocks}
    <p class="hint">★ càng nhiều = vùng càng mạnh (nhiều mức Pivot của khung tuần/tháng/năm trùng nhau). Vốn chia dần: vùng sâu hơn mua nhiều hơn.
      Đây là gợi ý theo mức Pivot, không đảm bảo giá sẽ chạm hoặc bật lên từ vùng đó. Mức đổi khi sang ngày, tuần, tháng mới.</p>`;
}

$('#dcaBudget').value = dcaState.budget;
$('#dcaBudget').addEventListener('change', (e) => {
  dcaState.budget = Math.max(1, +e.target.value || 100);
  try { localStorage.setItem(DCA_BUDGET_KEY, dcaState.budget); } catch {}
  renderDcaZones(computeHoldings());
});

// ---------- Lịch tin kinh tế Mỹ (tab Vàng) ----------
// Dữ liệu data/calendar.json do GitHub Actions tạo mỗi giờ: tin mạnh của Mỹ trong tuần + lịch họp FOMC.
const CAL_TIPS = {
  cpi: 'Lạm phát cao hơn dự báo → Fed khó giảm lãi → USD mạnh, <b class="down">vàng thường giảm</b>. Thấp hơn dự báo → <b class="up">vàng thường tăng</b>.',
  jobs: 'Việc làm tốt hơn dự báo (NFP cao, thất nghiệp thấp) → <b class="down">vàng thường giảm</b>. Xấu hơn dự báo → <b class="up">vàng thường tăng</b>.',
  fed: 'Fed giảm lãi hoặc nói mềm mỏng → <b class="up">vàng thường tăng</b>. Giữ lãi cao, nói cứng rắn → <b class="down">vàng thường giảm</b>.',
  speech: 'Giọng điệu cứng rắn (muốn giữ lãi cao) → <b class="down">vàng giảm</b>. Mềm mỏng (sẵn sàng giảm lãi) → <b class="up">vàng tăng</b>.',
  gdp: 'Kinh tế mạnh hơn dự báo → USD mạnh, <b class="down">vàng thường giảm</b>. Yếu hơn → <b class="up">vàng thường tăng</b>.',
};
const CAL_ICON = { cpi: '🔥', jobs: '👷', fed: '🏦', speech: '🎤', gdp: '📊', other: '📌' };
const vnDay = (t) => new Date(t).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit' });
const vnTimeOnly = (t) => new Date(t).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
function countdown(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `còn ${m} phút`;
  if (m < 1440) return `còn ${Math.floor(m / 60)} giờ ${m % 60} phút`;
  return `còn ${Math.floor(m / 1440)} ngày ${Math.floor((m % 1440) / 60)} giờ`;
}

async function refreshCalendar() {
  const el = $('#gCal');
  if (!el) return;
  const data = await loadData('calendar.json');
  if (!data) { el.innerHTML = '<span class="muted small">Chưa có lịch tin (đang được tạo, thử lại sau ít phút).</span>'; return; }
  const now = Date.now();
  const events = data.events || [];
  const next = events.find((e) => e.t > now);
  const fomc = (data.fomc || []).find((f) => f.t > now - 3600e3);
  // Từ 0h thứ Hai tuần này (giờ VN) trở đi.
  const vn = now + 7 * 3600e3, vnMidnight = vn - (vn % 864e5);
  const weekStart = vnMidnight - ((new Date(vn).getUTCDay() + 6) % 7) * 864e5 - 7 * 3600e3;
  const shown = events.filter((e) => e.t >= weekStart);

  const byDay = new Map();
  for (const e of shown) {
    const d = vnDay(e.t);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(e);
  }
  const rows = [...byDay].map(([day, list]) => `
    <div class="calday">${day}</div>
    ${list.map((e) => {
      const diff = e.t - now;
      const state = diff < -2 * 3600e3 ? 'past' : diff < 0 ? 'just' : diff < 3600e3 ? 'soon' : '';
      const badge = state === 'just' ? '<span class="calbadge">vừa ra</span>' : state === 'soon' ? `<span class="calbadge hot">${countdown(diff)}</span>` : '';
      return `<div class="calrow ${state}">
        <span class="caltime">${vnTimeOnly(e.t)}</span>
        <span>${CAL_ICON[e.kind] || '📌'} <b>${esc(e.vi)}</b> ${badge}</span>
        <span class="calnum">${e.forecast ? `dự báo <b>${esc(e.forecast)}</b>` : ''}${e.previous ? ` · trước ${esc(e.previous)}` : ''}</span>
      </div>`;
    }).join('')}`).join('');

  const kinds = [...new Set(shown.filter((e) => e.t > now - 2 * 3600e3).map((e) => e.kind))].filter((k) => CAL_TIPS[k]);
  el.innerHTML = `
    ${next ? `<p class="calnext">⏰ Tin kế tiếp: ${CAL_ICON[next.kind] || '📌'} <b>${esc(next.vi)}</b> lúc <b>${vnTimeOnly(next.t)}</b> ${vnDay(next.t)}
      <span class="calbadge ${next.t - now < 3600e3 ? 'hot' : ''}">${countdown(next.t - now)}</span></p>`
      : '<p class="calnext muted">Tuần này không còn tin mạnh nào. Lịch tuần sau sẽ có từ Chủ nhật.</p>'}
    ${fomc ? `<p class="calnext">🏦 Họp Fed (FOMC) kế tiếp: <b>${vnTimeOnly(fomc.t)} ${vnDay(fomc.t)}</b>
      ${fomc.t > now ? `<span class="calbadge">${countdown(fomc.t - now)}</span>` : '<span class="calbadge hot">vừa công bố</span>'}${fomc.sep ? ' · kèm dự báo kinh tế (biểu đồ chấm)' : ''}</p>` : ''}
    ${rows ? `<div class="callist">${rows}</div>` : ''}
    ${kinds.length ? `<details class="caltips"><summary>💡 Cách đọc nhanh: tin ra thì vàng thường đi hướng nào?</summary>
      ${kinds.map((k) => `<p>${CAL_ICON[k]} ${CAL_TIPS[k]}</p>`).join('')}
      <p class="muted small">"Thường" nghĩa là phản ứng phổ biến, không phải lúc nào cũng vậy. Quanh giờ ra tin giá giật mạnh hai chiều, spread trên Exness giãn rộng: nên giảm khối lượng hoặc đứng ngoài 15 phút trước và sau tin.</p>
    </details>` : ''}
    <p class="muted small">Chỉ tin ảnh hưởng mạnh của Mỹ. Giờ Việt Nam. Nguồn: lịch tuần ForexFactory và lịch họp FOMC của Fed; kết quả thực tế xem trên ForexFactory hoặc Investing ngay khi tin ra.</p>`;
}

// Nếu tab Cá voi đã khởi động trước khi file này tải xong (VD: mở link #whale=BTC), bắt kịp ngay.
if (w.started && w.coin) refreshMarket(w.coin);
if (typeof g !== 'undefined' && g.started) refreshCalendar();
if (Object.keys(prices).length) renderDcaZones(computeHoldings());
