'use strict';
// ---------- Tab Tổng quan: những gì quan trọng nhất trên 1 trang ----------
// Giá và lãi/lỗ: trực tiếp từ Binance (cùng nhịp 30 giây với tab Danh mục).
// BTC (Fib + vùng mua MVRV) và kế hoạch bán/giữ từng coin: tự tính trực tiếp trong autoplan.js; đáy chốt ngày/tuần của bot lấy từ data/status.json.
// Thị trường và lịch: các file data/*.json sẵn có + Fear & Greed.

const OV_NEAR = 5;          // cách vùng giá ≤ 5% thì đưa lên mục "Cần chú ý"
const OV_ELLIOTT_NEAR = 2;  // BTC cách mức Elliott ≤ 2%
const ov = { status: null, history: null, etf: null, onchain: null, calendar: null, unlocks: null, fng: null, t24: {}, at: 0, t24at: 0 };

const ovPx = (p) => p == null || !isFinite(p) ? '—' : p >= 1000 ? '$' + Math.round(p).toLocaleString('en-US') : fmtPrice(p);
const ovDist = (p, now) => (p / now - 1) * 100;
const ovPct = (n, d = 1) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(d) + '%';
const goTab = (tab) => document.querySelector(`.tab[data-tab="${tab}"]`)?.click();

// ---------- Tải dữ liệu ----------
async function ovLoad(force) {
  if (!force && Date.now() - ov.at < 5 * 60000) return;
  ov.at = Date.now();
  const get = (name) => loadData(name).catch(() => null);
  const [status, history, etf, onchain, calendar, unlocks, fng, whales] = await Promise.all([
    get('status.json'), get('history.json'), get('etf.json'), get('onchain.json'), get('calendar.json'), get('unlocks.json'),
    loadFng().catch(() => null), get('whales.json'),
    typeof bpWeekly === 'function' ? bpWeekly().catch(() => null) : null, // bigplayers.js: nến tuần cho đường 200 tuần
  ]);
  Object.assign(ov, { status, history, etf, onchain, calendar, unlocks, fng, whales });
  renderOverview();
}

// Thay đổi 24h của BTC và các coin trong kế hoạch.
async function ovLoad24h() {
  if (!prices.BTC || Date.now() - ov.t24at < 60000) return; // chờ có danh sách cặp USDT từ tab Danh mục
  ov.t24at = Date.now();
  const coins = [...new Set(['BTC', ...ovPlan().map((c) => c.coin), ...ovHeld().map((h) => h.coin)])].filter((c) => c !== 'USDT' && prices[c]);
  try {
    const list = await getJson(`${SPOT_API}/ticker/24hr?type=MINI&symbols=${encodeURIComponent(JSON.stringify(coins.map((c) => c + 'USDT')))}`);
    for (const t of list) ov.t24[t.symbol.replace(/USDT$/, '')] = +t.openPrice ? (+t.lastPrice / +t.openPrice - 1) * 100 : null;
  } catch {
    // Một coin không có cặp USDT làm hỏng cả request: bỏ qua, lần sau thử lại.
  }
  renderOverview();
}

// Danh sách coin + chế độ (bán/giữ): autoplan.js, lấy từ bot nếu bot đang chạy tự động.
const ovPlan = () => apPlanList(ov.status).map(([coin, mode]) => ({ coin, mode }));
const ovHeld = () => computeHoldings().filter((h) => h.qty > 0 && h.coin !== 'USDT');

// ---------- Render ----------
function renderOverview() {
  if (!$('#tab-overview')) return;
  const hs = computeHoldings();
  const btc = prices.BTC;
  const focus = [];
  renderOvSummary(hs);
  renderOvPlan(hs, focus);
  renderOvElliott(btc, focus);
  renderOvMarket(btc);
  renderOvUpcoming(hs, focus);
  // Cảnh báo MVRV (vùng gom, vùng chốt lời, phân kỳ): hàm mvrvState trong bigplayers.js.
  const mv = typeof mvrvState === 'function' ? mvrvState(ov.whales, btc) : null;
  if (mv?.alert) focus.push({ pr: 1, icon: mv.alert.icon, text: `<b>MVRV</b>: ${mv.alert.text}` });
  renderOvFocus(focus);
}

function renderOvSummary(hs) {
  const held = hs.filter((h) => h.qty > 0);
  const cost = hs.reduce((s, h) => s + h.cost, 0);
  const value = hs.reduce((s, h) => s + (h.value ?? h.cost), 0);
  const realized = hs.reduce((s, h) => s + h.realized, 0);
  const pnl = value - cost;
  const ok = held.filter((h) => h.pnlPct != null).sort((a, b) => b.pnlPct - a.pnlPct);
  const best = ok[0], worst = ok[ok.length - 1];
  const btc = prices.BTC;
  // Hôm nay: giá trị danh mục thay đổi bao nhiêu theo % 24h của từng coin.
  let dayChg = 0, dayOk = false;
  for (const h of held) {
    const c = ov.t24[h.coin];
    if (c != null && h.value != null) { dayChg += h.value - h.value / (1 + c / 100); dayOk = true; }
  }
  const stats = [
    ['Vốn đang nắm giữ', fmtUsd(cost), '', `${held.length} coin`],
    ['Giá trị hiện tại', fmtUsd(value), '', btc ? `≈ ${(value / btc).toFixed(5)} BTC` : ''],
    ['Lãi/lỗ chưa chốt', `${fmtUsd(pnl)} <small>${fmtPct(cost ? pnl / cost * 100 : 0)}</small>`, cls(pnl),
      dayOk ? `24h: <span class="${cls(dayChg)}">${fmtUsd(dayChg)}</span>` : ''],
    ['Lãi/lỗ đã chốt', fmtUsd(realized), cls(realized), best && worst && best !== worst
      ? `Tốt nhất <b>${esc(best.coin)}</b> <span class="${cls(best.pnlPct)}">${fmtPct(best.pnlPct)}</span> · kém nhất <b>${esc(worst.coin)}</b> <span class="${cls(worst.pnlPct)}">${fmtPct(worst.pnlPct)}</span>` : ''],
  ];
  $('#ovSummary').innerHTML = held.length || realized ? stats.map(([l, v, c, sub]) =>
    `<div class="stat"><div class="label">${l}</div><div class="value ${c}">${v}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`).join('')
    : `<div class="stat"><div class="label">Danh mục</div><div class="value">Chưa có lệnh</div><div class="sub">Thêm lệnh ở tab Danh mục, hoặc bật ☁️ đồng bộ.</div></div>`;
}

// ---------- Kế hoạch 7 coin ----------
function renderOvPlan(hs, focus) {
  const el = $('#ovPlan');
  const list = ovPlan(), coins = list.map((c) => c.coin);
  // Nến ngày (BTC + các coin): tải lần đầu và mỗi 10 phút, xong thì vẽ lại.
  if (apStale(coins)) apLoad(coins).then(() => renderOverview()).catch(() => {});
  // Mức tự tính theo giá trực tiếp (autoplan.js). Đáy chốt ngày/tuần lấy từ bot nếu có, để khớp tin Telegram.
  const bot = Object.fromEntries((ov.status?.plan || []).filter((x) => x.auto && x.g).map((x) => [x.coin, x.g]));
  const missing = [];
  const manual = ov.status?.plan?.length && !ov.status.plan.every((x) => x.auto);
  const plan = manual ? ov.status.plan.map((c) => ({ ...c, names: c.levels.map(() => ''), ladder: [], g: null })) : list.map((c) => {
    const a = apAlt(c.coin, c.mode, prices[c.coin], bot[c.coin]);
    if (!a) { missing.push(c.coin); return null; }
    // Coin bán đã hồi qua mọi mức: hiện 2 mức cao nhất (đã qua) để nhắc bán nốt.
    const z = c.mode === 'sell' && !a.zones.length ? a.ladder.slice(-2) : a.zones;
    return { ...c, levels: z.map((x) => x.p), names: z.map((x) => x.k), hit: [], stop: a.stop.p, g: a.g, ladder: a.ladder };
  }).filter(Boolean);
  if (!plan.length) {
    el.innerHTML = `<h2>🧭 Kế hoạch từng coin</h2><p class="hint">${ap.p || !ap.at ? 'Đang tải nến…' : 'Chưa tải được nến Binance, thử lại sau.'}</p>`;
    return;
  }
  const byCoin = Object.fromEntries(hs.map((h) => [h.coin, h]));
  const row = (c) => {
    const now = prices[c.coin], h = byCoin[c.coin];
    const sell = c.mode === 'sell';
    const nextI = now ? c.levels.findIndex((p) => sell ? p > now : p < now) : -1;
    const chips = c.levels.map((p, i) => {
      const passed = now && (sell ? now >= p : now <= p);
      const st = passed ? 'in' : c.hit[i] ? 'hit' : i === nextI ? 'next' : '';
      const d = now ? ovDist(p, now) : null;
      return `<span class="zchip ${st}" title="${c.hit[i] ? 'Bot đã báo mức này' : ''}">
        <small>${sell ? 'Bán' : 'DCA'} ${i + 1}${c.names[i] ? ' · ' + c.names[i] : ''}</small> <b>${fmtPrice(p)}</b>${passed ? ' ✓' : d != null ? ` <small>${ovPct(d)}</small>` : ''}</span>`;
    }).join('');
    const sd = now ? ovDist(c.stop, now) : null;
    const below = now && now < c.stop;
    const stop = `<span class="ovstop ${below ? 'down' : ''}">${sell ? 'Thủng đáy cũ' : 'Cắt lỗ'} ${fmtPrice(c.stop)}${sd != null ? ` <small>(${ovPct(sd)})</small>` : ''}
      <small class="muted">${sell ? 'đóng nến ngày' : 'đóng nến tuần'}</small></span>`;
    let mine = '<span class="muted small">Bạn chưa nhập lệnh coin này</span>';
    if (h && h.qty > 0) {
      mine = `Bạn giữ <b>${fmtUsd(h.value ?? h.cost)}</b> <span class="${cls(h.pnl)}">${fmtPct(h.pnlPct)}</span>`;
      if (sell && now) {
        // Chia đều số lượng cho các vùng bán (giống tin bot: 2 vùng thì mỗi vùng một nửa).
        const left = c.levels.filter((p) => p > now);
        const sellAll = left.length ? h.qty * (c.levels.length - left.length) / c.levels.length * now + h.qty / c.levels.length * left.reduce((s, p) => s + p, 0) : h.qty * now;
        mine += ` · bán đủ các vùng ≈ <b>${fmtUsd(sellAll)}</b> <span class="${cls(sellAll - h.cost)}">${fmtPct((sellAll / h.cost - 1) * 100)}</span>`;
      }
    }
    const c24 = ov.t24[c.coin];
    // Mục "Cần chú ý".
    if (now) {
      const passed = sell ? (c.ladder.length ? c.ladder : c.levels.map((p, i) => ({ k: `vùng bán ${i + 1}`, p }))).filter((x) => x.p <= now) : [];
      if (sell && nextI === -1) focus.push({ pr: 1, icon: '💸', text: `<b>${c.coin}</b> đã lên vùng bán cuối (${fmtPrice(c.levels[c.levels.length - 1])}): bán nốt phần còn lại, chuyển sang BTC.` });
      else if (sell && passed.length) { const x = passed[passed.length - 1]; focus.push({ pr: 1, icon: '💸', text: `<b>${c.coin}</b> đã hồi qua ${x.k} (${fmtPrice(x.p)}): nếu chưa bán phần nào thì bán một phần.` }); }
      else if (sell && nextI >= 0 && ovDist(c.levels[nextI], now) <= OV_NEAR) focus.push({ pr: 2, icon: '💸', text: `<b>${c.coin}</b> còn <b>${ovPct(ovDist(c.levels[nextI], now))}</b> tới vùng bán ${nextI + 1} (${fmtPrice(c.levels[nextI])}). Chuẩn bị bán.` });
      if (!sell && nextI === -1) focus.push({ pr: 2, icon: '🛒', text: `<b>${c.coin}</b> đang dưới mọi vùng DCA (thấp nhất ${fmtPrice(c.levels[c.levels.length - 1])}). Mua thêm rất ít, chú ý mức cắt lỗ ${fmtPrice(c.stop)}.` });
      else if (!sell && nextI > 0 && c.levels[nextI - 1] >= now) focus.push({ pr: 2, icon: '🛒', text: `<b>${c.coin}</b> đang ở vùng DCA ${nextI} (${fmtPrice(c.levels[nextI - 1])}): có thể mua thêm phần nhỏ.` });
      else if (!sell && nextI >= 0 && -ovDist(c.levels[nextI], now) <= OV_NEAR) focus.push({ pr: 3, icon: '🛒', text: `<b>${c.coin}</b> còn <b>${ovPct(ovDist(c.levels[nextI], now))}</b> tới vùng DCA ${nextI + 1} (${fmtPrice(c.levels[nextI])}).` });
      if (below) focus.push({ pr: 0, icon: sell ? '⚠️' : '🛑', text: `<b>${c.coin}</b> đang dưới ${sell ? 'mức thủng đáy' : 'mức cắt lỗ'} ${fmtPrice(c.stop)}. Nếu nến ${sell ? 'ngày' : 'tuần'} đóng dưới mức này: ${sell ? 'bán phần còn lại, không chờ hồi' : 'cân nhắc cắt lỗ chuyển sang BTC'}.` });
      else if (sd != null && sd > -OV_NEAR) focus.push({ pr: 1, icon: '⚠️', text: `<b>${c.coin}</b> chỉ còn ${ovPct(sd)} là chạm ${sell ? 'mức thủng đáy' : 'mức cắt lỗ'} ${fmtPrice(c.stop)}.` });
    }
    return { near: now && nextI >= 0 ? Math.abs(ovDist(c.levels[nextI], now)) : 999, html: `
      <div class="ovcoin" data-coin="${esc(c.coin)}">
        <div class="ovhead"><b class="ovname">${esc(c.coin)}</b> <span class="ovpx">${fmtPrice(now)}</span>
          ${c24 != null ? `<small class="${cls(c24)}">${ovPct(c24)} 24h</small>` : ''}
          ${c.g ? `<small class="muted">· 90 ngày ${fmtPrice(c.g.A)}–${fmtPrice(c.g.H)}</small>` : ''}</div>
        <div class="zchips">${chips}</div>
        <div class="ovfoot">${stop}<span class="ovmine">${mine}</span></div>
      </div>` };
  };
  const group = (mode) => plan.filter((c) => c.mode === mode).map(row).sort((a, b) => a.near - b.near).map((r) => r.html).join('');
  el.innerHTML = `
    <div class="row between wrap"><h2>🧭 Kế hoạch từng coin</h2><span class="muted small">${manual ? 'Vùng giá cố định theo bot Telegram' : 'Mức tự cập nhật theo giá trực tiếp, giống bot'} · bấm coin để xem Pivot</span></div>
    <h3 class="ovgroup">💸 Bán khi hồi, chuyển sang BTC</h3>${group('sell') || '<p class="hint">Không có.</p>'}
    <h3 class="ovgroup">🛒 Giữ, mua DCA từng phần nhỏ</h3>${group('keep') || '<p class="hint">Không có.</p>'}
    <p class="hint"><span class="zchip next"><small>vùng kế tiếp</small></span> <span class="zchip in">đang ở trong vùng ✓</span> <span class="zchip hit">bot đã báo</span>
      · % = giá cần đi thêm bao nhiêu để chạm vùng. Vùng bán chia đều số lượng (2 vùng: mỗi vùng một nửa).</p>
    ${manual ? '' : `<p class="muted small">Cách tính (giống bot): dựa trên đỉnh và đáy 90 ngày gần nhất. <b>Coin bán</b>: vùng bán = 2 mức kế tiếp phía trên giá trong thang Fib hồi 0.236 / 0.382 / 0.5 / 0.618 (thang log) và đáy cũ; có đáy mới thì vùng bán tự hạ theo. Thủng đáy cũ khi nến ngày đóng dưới đáy chốt sáng nay.
      <b>Coin giữ</b>: vùng DCA = đáy 90 ngày, −15%, −28% (chốt mỗi sáng, giá thủng cả 3 vùng thì tính lại ngay); cắt lỗ khi nến tuần đóng dưới đáy đầu tuần −35%.${missing.length ? ` Chưa có dữ liệu: ${missing.join(', ')}.` : ''}</p>`}`;
}

// ---------- Elliott BTC đặt tay (khi bot chạy ELLIOTT_BTC theo điểm sóng, không phải "auto") ----------
const OV_PHASE = {
  w4: ['↗️ Sóng 4: nhịp hồi', 'BTC đang hồi lên giữa đợt giảm sóng C. Hồi xong thường còn 1 nhịp giảm cuối (sóng 5).',
    'Altcoin: tận dụng nhịp hồi để bán các coin trong kế hoạch bán. Chưa nên mua mạnh.'],
  w5: ['🔻 Sóng 5: nhịp giảm cuối', 'Có thể sóng 4 đã xong, BTC đang đi xuống vùng mục tiêu của sóng 5.',
    'Altcoin thường giảm mạnh hơn BTC. Coin nào chưa bán nên cân nhắc bán. Vùng mục tiêu là nơi mua BTC dần.'],
  end: ['🟢 Có thể đã tạo đáy', 'BTC đã bật lên từ đáy, có thể sóng 5 và cả sóng C đã kết thúc. Đang chờ xác nhận.',
    'Có thể bắt đầu mua BTC từng phần. Xác nhận khi vượt đỉnh sóng 4.'],
  up: ['🚀 Cách đếm sai hướng lên', 'BTC đã vượt đáy sóng 1: nhiều khả năng sóng C đã kết thúc và đang vào xu hướng tăng.', 'Bot đã ngừng theo dõi kịch bản này.'],
  down: ['🛑 Cách đếm sai hướng xuống', 'BTC giảm sâu hơn dự kiến, đợt điều chỉnh lớn hơn.', 'Nên dừng mua và đánh giá lại. Bot đã ngừng theo dõi kịch bản này.'],
  done: ['✅ Sóng C đã kết thúc', 'Đã xác nhận đáy. Đợt điều chỉnh từ đỉnh 126K có thể đã xong.', 'Bot đã ngừng theo dõi kịch bản này.'],
};

function ovElliottLevels(e) {
  const ext = Object.fromEntries(e.ext.map((x) => [x.L, x.p]));
  const L = [];
  const add = (p, label, kind, hit) => { if (p) L.push({ p, label, kind, hit }); };
  add(e.w1, 'Đáy sóng 1 · vượt lên = cách đếm sai, có thể đã vào xu hướng tăng', 'inv');
  if (e.phase === 'w4') {
    for (const r of e.retr) add(r.p, `Fib ${r.L} hồi sóng 4` + (r.L === 0.382 ? ' · vùng sóng 4 hay dừng nhất' : r.L === 0.5 ? ' · mức hồi tối đa thường gặp' : r.L === 0.618 ? ' · hồi sâu bất thường' : ''), 'retr', r.hit);
    if (e.alt && e.alt > e.w3) add(e.alt, 'Dấu hiệu sớm: sóng C đã xong ở đáy sóng 3 (cách đếm phụ)', 'alt', e.hi > e.alt);
  }
  if (e.phase === 'w5' || e.phase === 'end') add(e.w4, e.phase === 'end' ? 'Đỉnh sóng 4 · vượt lên = xác nhận sóng C đã xong' : 'Đỉnh sóng 4 · vượt lại = sóng 4 chưa xong', 'retr');
  if (e.phase === 'end') add(e.w5, 'Đáy có thể của sóng 5 · thủng lại = sóng 5 chưa xong', 'base');
  add(e.w3, 'Đáy sóng 3 · giữ được = kịch bản 1, thủng = kịch bản 2', 'base');
  add(e.t1, `Kịch bản 1 · sóng 5 = sóng 1${e.assumed ? ' (ước tính)' : ''}`, 'tgt', e.lo != null && e.lo <= e.t1);
  if (e.phase !== 'w4') { add(ext[0.382], 'Kịch bản 2 · Fib 0.382 mở rộng', 'tgt', e.lo != null && e.lo <= ext[0.382]); add(ext[0.5], 'Kịch bản 2 · Fib 0.5 mở rộng', 'tgt', e.lo != null && e.lo <= ext[0.5]); }
  add(ext[0.618], `Kịch bản 2 · Fib 0.618 · mục tiêu chính, vùng mua mạnh nhất${e.assumed ? ' (ước tính)' : ''}`, 'tgt', e.lo != null && e.lo <= ext[0.618]);
  add(ext[0.786], 'Fib 0.786 · xuống dưới = cách đếm sai, điều chỉnh sâu hơn', 'inv');
  return L.sort((a, b) => b.p - a.p);
}

function renderOvElliottManual(btc, focus) {
  const el = $('#ovElliott');
  const e = ov.status?.elliott;
  const c24 = ov.t24.BTC;
  const head = `<div class="row between wrap"><h2>🌊 BTC theo sóng Elliott</h2>
    <span><b class="ovbtc">${ovPx(btc)}</b> ${c24 != null ? `<small class="${cls(c24)}">${ovPct(c24)} 24h</small>` : ''}</span></div>`;
  if (!e) { el.innerHTML = head + `<p class="hint">${ov.at ? 'Chưa có dữ liệu Elliott từ bot (cập nhật mỗi giờ, thử lại sau).' : 'Đang tải…'}</p>`; return; }
  const [title, what, todo] = OV_PHASE[e.phase] || [e.phase, '', ''];
  let rows = '';
  if (OV_PHASE[e.phase] && btc) {
    const lv = ovElliottLevels(e);
    let placed = false;
    const nowRow = `<div class="ewrow now"><span>▶ ${ovPx(btc)}</span><span>Giá hiện tại</span><span></span></div>`;
    for (const x of lv) {
      if (!placed && btc > x.p) { rows += nowRow; placed = true; }
      const d = ovDist(x.p, btc);
      rows += `<div class="ewrow ${x.kind} ${x.hit ? 'hit' : ''}"><span>${ovPx(x.p)}</span><span>${x.label}${x.hit ? ' ✓' : ''}</span><span class="${Math.abs(d) <= OV_ELLIOTT_NEAR ? 'warn' : 'muted'}">${ovPct(d)}</span></div>`;
      if (!x.hit && Math.abs(d) <= OV_ELLIOTT_NEAR && ['w4', 'w5', 'end'].includes(e.phase)) focus.push({ pr: 2, icon: '🌊', text: `BTC còn <b>${ovPct(d)}</b> tới ${ovPx(x.p)}: ${x.label.split(' · ')[0]}.` });
    }
    if (!placed) rows += nowRow;
  }
  const extra = e.phase === 'w4' ? `Đỉnh hồi cao nhất từ đáy: <b>${ovPx(e.hi)}</b> (${ovPct(ovDist(e.hi, e.w3))} từ đáy sóng 3).`
    : e.phase === 'w5' ? `Đỉnh sóng 4: <b>${ovPx(e.w4)}</b> · thấp nhất từ đó: <b>${ovPx(e.lo)}</b>.`
      : e.phase === 'end' ? `Đáy có thể của sóng 5: <b>${ovPx(e.w5)}</b>.` : '';
  // Kế hoạch mua BTC từng phần (bằng USDT bán altcoin).
  const bb = ov.status?.btcBuy;
  let buy = '';
  if (bb && btc) {
    const n = bb.levels.length;
    const nextI = bb.levels.findIndex((p) => p < btc);
    const chips = bb.levels.map((p, i) => {
      const inZone = btc <= p, d = ovDist(p, btc);
      return `<span class="zchip ${inZone ? 'in' : bb.hit[i] ? 'hit' : i === nextI ? 'next' : ''}"><small>Phần ${i + 1}</small> <b>${ovPx(p)}</b>${inZone ? ' ✓' : ` <small>${ovPct(d)}</small>`}</span>`;
    }).join('');
    const cd = bb.chase ? ovDist(bb.chase, btc) : null;
    buy = `<h3 class="ovgroup">🟠 Kế hoạch mua BTC từng phần</h3>
      ${bb.done ? '<p class="verdictline">✅ Nến tuần đã đóng trên mức xác nhận: mua nốt phần còn lại.</p>' : `<div class="zchips">${chips}</div>`}
      ${bb.chase && !bb.done ? `<p class="hint">Nến tuần đóng trên <b>${ovPx(bb.chase)}</b> (${ovPct(cd)}): mua nốt phần còn lại, không chờ vùng thấp. Bán altcoin xong thì giữ USDT, mua BTC chia ${n} phần theo các vùng này.</p>` : ''}`;
    if (!bb.done) {
      if (nextI > 0) focus.push({ pr: 1, icon: '🟠', text: `BTC đang ở vùng mua <b>phần ${nextI}</b> (${ovPx(bb.levels[nextI - 1])}): nếu chưa mua thì mua phần này.` });
      else if (nextI === -1) focus.push({ pr: 1, icon: '🟠', text: `BTC dưới mọi vùng mua (thấp nhất ${ovPx(bb.levels[n - 1])}). Nếu còn rơi mạnh thì dừng và đánh giá lại.` });
      else if (-ovDist(bb.levels[0], btc) <= 3) focus.push({ pr: 2, icon: '🟠', text: `BTC còn <b>${ovPct(ovDist(bb.levels[0], btc))}</b> tới vùng mua phần 1 (${ovPx(bb.levels[0])}).` });
      if (cd != null && cd > 0 && cd <= 3) focus.push({ pr: 2, icon: '👀', text: `BTC còn <b>${ovPct(cd)}</b> tới ${ovPx(bb.chase)}. Vượt thì chờ nến tuần đóng trên mức này để mua nốt.` });
      else if (cd != null && cd <= 0) focus.push({ pr: 1, icon: '👀', text: `BTC đang trên ${ovPx(bb.chase)}: nếu nến tuần (7:00 sáng thứ Hai) đóng trên mức này thì mua nốt phần BTC còn lại.` });
    }
  }
  el.innerHTML = head + `
    <div class="ewphase ${e.phase}"><b>${title}</b><div>${what}</div></div>
    <p class="verdictline">👉 ${todo}</p>
    ${extra ? `<p class="hint">${extra}</p>` : ''}
    ${buy}
    ${rows ? `<div class="ewlist">${rows}</div>` : ''}
    <p class="muted small">Sóng (0) ${ovPx(e.w0)} → (1) ${ovPx(e.w1)} → (2) ${ovPx(e.w2)} → (3) ${ovPx(e.w3)}. Fib thang log.
      ${e.assumed ? 'Mục tiêu sóng 5 đang ước tính theo giả định sóng 4 hồi tới Fib 0.382, sẽ tính lại khi có đỉnh thật. ' : ''}
      Trạng thái từ bot lúc ${fmtHm(ov.status.updated)} (mỗi giờ), % so với giá trực tiếp.</p>`;
}

// ---------- BTC: đợt giảm từ đỉnh chu kỳ, Fib hồi và vùng mua (tự cập nhật, autoplan.js) ----------
const ovDm = (t) => { const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };

// Giai đoạn hiện tại theo vị trí giá so với đáy và các mức Fib đã lấy lại.
function ovBtcPhase(a, btc) {
  if (a.top / a.low < 1.1) return ['end', '🚀 BTC đang ở gần đỉnh chu kỳ', `Đỉnh ${ovPx(a.top)}, giá chưa giảm quá 10% từ đỉnh nên chưa có đợt giảm để tính Fib.`,
    'Không mua đuổi. Altcoin trong kế hoạch bán: tới vùng bán thì bán.'];
  const fromLow = ovDist(btc, a.low);
  const passed = a.fib.filter((f) => btc >= f.p);
  const top = passed[passed.length - 1];
  const fib = (L) => a.fib.find((f) => f.L === L);
  if (fromLow <= 3) return ['w5', '🔻 Đang ở sát đáy của đợt giảm', `BTC chỉ cách đáy ${ovPx(a.low)} ${ovPct(fromLow)}. Có đáy mới thì các mức Fib tự tính lại theo đáy mới.`,
    'Chưa có dấu hiệu đảo chiều. Mua BTC từng phần theo các vùng giá vốn bên dưới, không dồn hết một lần.'];
  if (!top) return ['w4', '↗️ Hồi nhẹ từ đáy', `BTC đã bật ${ovPct(fromLow)} từ đáy ${ovPx(a.low)}, chưa lấy lại Fib 0.236 (${ovPx(a.fib[0].p)}).`,
    'Nhịp hồi còn yếu, dễ quay lại đáy. Altcoin trong kế hoạch bán: hồi tới vùng bán thì bán.'];
  if (top.L < 0.382) return ['w4', '↗️ Đang hồi: đã qua Fib 0.236', `BTC đã lấy lại Fib 0.236. Kháng cự chính của nhịp hồi là Fib 0.382 (${ovPx(fib(0.382).p)}).`,
    'Tận dụng nhịp hồi để bán các altcoin trong kế hoạch bán. Chưa mua BTC mạnh.'];
  if (top.L < 0.618) return ['w4', `↗️ Hồi mạnh: đã qua Fib ${top.L}`, `BTC đã vượt kháng cự Fib 0.382. Vượt và giữ được Fib 0.618 (${ovPx(fib(0.618).p)}) mới là dấu hiệu đảo chiều rõ.`,
    'Mua BTC từng phần, chưa dồn hết. Altcoin yếu: tiếp tục bán khi hồi.'];
  return ['end', '🟢 Có khả năng đã đảo chiều', `BTC đã lấy lại Fib ${top.L} của toàn bộ đợt giảm từ đỉnh.`,
    'Nến tuần đóng trên mức này thì có thể mua nốt phần BTC còn lại.'];
}

function renderOvElliott(btc, focus) {
  // Bot quay về kịch bản Elliott đặt tay: hiện đúng các mức bot đang báo.
  if (ov.status?.elliott) return renderOvElliottManual(btc, focus);
  const el = $('#ovElliott');
  const c24 = ov.t24.BTC;
  const head = `<div class="row between wrap"><h2>🌊 BTC: đợt giảm và vùng mua</h2>
    <span><b class="ovbtc">${ovPx(btc)}</b> ${c24 != null ? `<small class="${cls(c24)}">${ovPct(c24)} 24h</small>` : ''}</span></div>`;
  const mv = typeof mvrvState === 'function' ? mvrvState(ov.whales, btc) : null;
  const real = mv?.real || ov.status?.btcAuto?.real || null;
  const a = btc ? apBtc(btc, real) : null;
  if (!a) { el.innerHTML = head + `<p class="hint">${ap.at || !ap.p ? 'Đang tải nến BTC…' : 'Đang tải…'}</p>`; return; }
  const [phase, title, what, todo] = ovBtcPhase(a, btc);
  const drop = a.top / a.low >= 1.1; // có đợt giảm thật (≥ 10%) mới hiện mức Fib và nhắc sát đáy

  // Thang mức: đỉnh, các mức Fib, giá vốn chung, đáy. Giá hiện tại chèn vào đúng chỗ.
  const lv = [{ p: a.top, label: `Đỉnh chu kỳ ${ovDm(a.topT)} · vượt lên = đỉnh mới, mọi mức tính lại`, kind: 'inv' }];
  if (drop) for (const f of a.fib) lv.push({ p: f.p, label: `Fib ${f.L} · ${AP_FIB_NOTE[f.L]}`, kind: 'retr', hit: btc >= f.p, fib: true });
  if (real) lv.push({ p: real, label: 'Giá vốn chung (MVRV 1) · nến tuần đóng trên = xác nhận đáy', kind: 'tgt', hit: btc >= real });
  if (drop) lv.push({ p: a.low, label: `Đáy đợt giảm ${ovDm(a.lowT)} · thủng = đáy mới, Fib tự hạ theo`, kind: 'base' });
  lv.sort((x, y) => y.p - x.p);
  let rows = '', placed = false;
  const nowRow = `<div class="ewrow now"><span>▶ ${ovPx(btc)}</span><span>Giá hiện tại</span><span></span></div>`;
  for (const x of lv) {
    if (!placed && btc > x.p) { rows += nowRow; placed = true; }
    const d = ovDist(x.p, btc);
    rows += `<div class="ewrow ${x.kind} ${x.hit ? 'hit' : ''}"><span>${ovPx(x.p)}</span><span>${x.label}${x.hit ? ' ✓' : ''}</span><span class="${Math.abs(d) <= OV_ELLIOTT_NEAR ? 'warn' : 'muted'}">${ovPct(d)}</span></div>`;
    if ((x.fib || x.kind === 'tgt') && Math.abs(d) <= OV_ELLIOTT_NEAR) focus.push({ pr: 2, icon: '🌊', text: `BTC ${d >= 0 ? `còn <b>${ovPct(d)}</b> tới` : `vừa vượt (${ovPct(-d)})`} ${ovPx(x.p)}: ${x.label.split(' · ')[0]}.` });
  }
  if (!placed) rows += nowRow;
  if (drop && ovDist(btc, a.low) <= 3) focus.push({ pr: 1, icon: '🔻', text: `BTC đang sát đáy đợt giảm ${ovPx(a.low)} (${ovPct(ovDist(btc, a.low))}). Thủng thì Fib và vùng bán altcoin tự tính lại.` });

  // Vùng mua BTC theo giá vốn chung (MVRV): tự dịch theo giá vốn mỗi ngày.
  let buy = '';
  if (a.zones.length) {
    const nextI = a.zones.findIndex((z) => z.p < btc);
    const chips = a.zones.map((z, i) => {
      const inZone = btc <= z.p, d = ovDist(z.p, btc);
      return `<span class="zchip ${inZone ? 'in' : z.hit ? 'hit' : i === nextI ? 'next' : ''}" title="${z.note}${z.hit ? ' · giá đã chạm' : ''}"><small>MVRV ${z.m}</small> <b>${ovPx(z.p)}</b>${inZone ? ' ✓' : ` <small>${ovPct(d)}</small>`}</span>`;
    }).join('');
    buy = `<h3 class="ovgroup">🟠 Vùng mua BTC từng phần</h3><div class="zchips">${chips}</div>
      <p class="hint">Vùng mua = giá vốn chung ${ovPx(real)} × hệ số (đáy các chu kỳ trước ở MVRV 0.56–0.75). Giá vốn chung đổi mỗi ngày nên vùng tự dịch theo. Chia tiền thành nhiều phần, mỗi vùng mua một phần.</p>`;
    if (nextI > 0) { const z = a.zones[nextI - 1]; focus.push({ pr: 1, icon: '🟠', text: `BTC đang ở vùng mua <b>MVRV ${z.m}</b> (${ovPx(z.p)}, ${z.note}): nếu chưa mua phần này thì mua.` }); }
    else if (nextI === -1) focus.push({ pr: 1, icon: '🟠', text: `BTC dưới mọi vùng mua (sâu nhất ${ovPx(a.zones[a.zones.length - 1].p)}, đáy sâu nhất lịch sử). Mua rất ít, giữ tiền dự phòng.` });
    else if (-ovDist(a.zones[0].p, btc) <= 3) focus.push({ pr: 2, icon: '🟠', text: `BTC còn <b>${ovPct(ovDist(a.zones[0].p, btc))}</b> tới vùng mua MVRV ${a.zones[0].m} (${ovPx(a.zones[0].p)}).` });
  }
  const wk = ov.status?.btcAuto?.wkAbove;
  el.innerHTML = head + `
    <div class="ewphase ${phase}"><b>${title}</b><div>${what}</div></div>
    <p class="verdictline">👉 ${todo}</p>
    ${wk ? '<p class="verdictline">✅ Nến tuần gần nhất đã đóng trên giá vốn chung: dấu hiệu xác nhận đáy.</p>' : ''}
    ${buy}
    <div class="ewlist">${rows}</div>
    <p class="muted small">Đợt giảm từ đỉnh ${ovPx(a.top)} (${ovDm(a.topT)}) xuống đáy ${ovPx(a.low)} (${ovDm(a.lowT)}): ${ovPct(ovDist(a.low, a.top))}.
      Fib thang log. Mọi mức tự tính lại theo giá trực tiếp (30 giây) và nến ngày Binance (10 phút): có đáy mới thì Fib hạ theo, giá vốn chung đổi thì vùng mua dịch theo.
      Bot Telegram dùng cùng công thức và báo khi giá chạm mức.</p>`;
}

// ---------- Thị trường ----------
function renderOvMarket(btc) {
  const lines = [];
  const mv = typeof mvrvState === 'function' ? mvrvState(ov.whales, btc) : null;
  if (mv) lines.push(['📏', 'MVRV (giá ÷ giá vốn chung)', `<b class="${mv.m <= 1 ? 'up' : mv.m >= 1.8 ? 'down' : ''}">${mv.m.toFixed(2)}</b> <small class="muted">giá vốn ${ovPx(mv.real)} · gom ≤ 1 · chốt lời 1.8–2.5</small>`]);
  const wm = typeof wmaState === 'function' ? wmaState(btc) : null;
  // Lần tải đầu, overview.js chạy trước bigplayers.js nên chưa có nến tuần: tải rồi vẽ lại một lần.
  if (!wm && typeof bpWeekly === 'function' && !ov.wkTried) { ov.wkTried = true; bpWeekly().then(() => renderOverview()).catch(() => {}); }
  if (wm) lines.push(['📉', 'Đường trung bình 200 tuần', `<b class="${wm.price < wm.wma ? 'up' : ''}">${ovPx(wm.wma)}</b> <small class="muted">giá ${wm.price < wm.wma ? 'dưới' : 'trên'} ${bpPct((wm.price / wm.wma - 1) * 100)} · dưới đường này là vùng gom dài hạn</small>`]);
  // NATR + Williams %R khung ngày (bigplayers.js); lần đầu chưa có dữ liệu thì tải rồi vẽ lại.
  if (typeof nwLoad === 'function') {
    const d = nw.data?.[NW_TF.findIndex((t) => t.main)];
    if (d?.length) {
      const r = d[d.length - 1], [c, t] = nwState(r);
      lines.push(['📶', 'NATR + Williams %R (ngày)', `<b class="${c}">${t}</b> <small class="muted">NATR ${r.pr.toFixed(0)} · %R ${r.wr.toFixed(1)} · chi tiết ở tab Tay to</small>`]);
    } else if (!ov.nwTried) { ov.nwTried = true; nwLoad().then(() => renderOverview()).catch(() => {}); }
  }
  // Hash Ribbons (bigplayers.js): tải lần đầu rồi vẽ lại.
  if (typeof hrLoad === 'function') {
    const h = hrState();
    if (h) lines.push(['⛏', 'Hash Ribbons (thợ đào)', `<b class="${h.cls}">${h.txt}</b> <small class="muted">tín hiệu mạnh khi cắt lên lúc MVRV dưới 1.2 · chi tiết ở tab Tay to</small>`]);
    // Lần đầu tải, sau đó tải lại mỗi giờ (bigplayers.js: hrRefresh), xong thì vẽ lại.
    if (typeof hrRefresh === 'function') hrRefresh(() => renderOverview());
  }
  // Đỉnh, đáy chu kỳ tự tính (bigplayers.js: cycleState) từ chuỗi Coin Metrics; chưa tải xong thì bỏ qua dòng này.
  const cs = typeof cycleState === 'function' ? cycleState() : null;
  if (cs) {
    const my = (d) => `${+d.slice(5, 7)}/${d.slice(0, 4)}`;
    // Đáy tạm: giá đóng cửa thấp nhất sau đỉnh; giá đang chạy thấp hơn thì dùng giá hiện tại (giống tab Tay to).
    const low = !cs.low ? '' : btc && btc < cs.low.p ? ` · đáy tạm ${ovPx(btc)} (giá đang chạy)`
      : ` · đáy tạm ${ovPx(cs.low.p)} (giá đóng cửa ngày ${cs.low.d.slice(8, 10)}/${cs.low.d.slice(5, 7)})`;
    lines.push(['⏳', 'Chu kỳ halving', `tháng thứ <b>${cs.fromTop.toFixed(1)}</b> sau đỉnh ${my(cs.top.d)} <small class="muted">· đáy các chu kỳ trước: ${CYC_LAG.txt} tháng sau đỉnh${low} · halving sau ~4/2028</small>`]);
  }
  if (ov.fng?.length) {
    const v = ov.fng[0].v, i = fngInfo(v);
    const ago = (k, l) => ov.fng[k] ? `${l} ${ov.fng[k].v}` : '';
    lines.push(['😶', 'Tâm lý (Fear &amp; Greed)', `<b style="color:${i.color}">${v} · ${i.name}</b> <small class="muted">${[ago(1, 'hôm qua'), ago(7, '7 ngày trước')].filter(Boolean).join(' · ')}</small>`]);
  }
  const etf = (ov.etf?.coins?.BTC || []).filter((x) => x.total || Object.values(x.funds || {}).some((v) => v)); // bỏ phiên chưa có số
  if (etf?.length) {
    const last = etf[etf.length - 1], s5 = etf.slice(-5).reduce((s, x) => s + x.total, 0);
    lines.push(['🏦', 'Quỹ ETF BTC', `phiên ${last.d.slice(8, 10)}/${last.d.slice(5, 7)}: <b class="${cls(last.total)}">${etfM(last.total)}</b> · 5 phiên: <b class="${cls(s5)}">${etfM(s5)}</b>
      <small class="muted">${s5 > 0 ? 'tiền đang vào' : 'tiền đang rút'}</small>`]);
  }
  const oc = ov.onchain?.coins?.BTC;
  if (oc && oc.hours >= 1 && oc.reserve) {
    const net = oc.out24 - oc.in24;
    lines.push(['⛓️', `Ví sàn BTC ${oc.hours >= 23 ? '24h' : Math.round(oc.hours) + 'h'}`, `<b class="${cls(net)}">${net >= 0 ? 'rút ra' : 'nạp vào'} ${fmtBig(Math.abs(net))} BTC</b>
      <small class="muted">${net >= 0 ? 'thường là gom về ví' : 'thường là chuẩn bị bán'}</small>`]);
  }
  const day = ov.history?.days?.[ov.history.days.length - 1];
  if (day?.coins) {
    const b = day.coins.BTC;
    if (b && (b.b || b.s)) {
      const net = b.b - b.s;
      lines.push(['🐋', 'Lệnh lớn BTC hôm nay', `mua <b class="up">${fmtUsdShort(b.b)}</b> · bán <b class="down">${fmtUsdShort(b.s)}</b> → <b class="${cls(net)}">${net >= 0 ? 'gom' : 'xả'} ${fmtUsdShort(Math.abs(net))}</b>`]);
    }
    const mine = ovPlan().map((c) => c.coin).filter((c) => day.coins[c] && (day.coins[c].ab || day.coins[c].as));
    if (mine.length) lines.push(['💧', 'Dòng tiền coin của bạn hôm nay', `<span class="ovflows">${mine.map((c) => {
      const x = day.coins[c], net = x.ab - x.as;
      return `<span><b>${c}</b> <span class="${cls(net)}">${net >= 0 ? '+' : '−'}${fmtUsdShort(Math.abs(net))}</span></span>`;
    }).join('')}</span> <small class="muted">(mua chủ động − bán chủ động, Binance, từ 7:00)</small>`]);
  }
  $('#ovMarket').innerHTML = `<div class="row between"><h2>🌡 Thị trường</h2><button class="ghost small" data-go="whale">Cá voi →</button></div>` +
    (lines.length ? `<div class="ovkv">${lines.map(([i, l, v]) => `<span>${i}</span><span class="muted">${l}</span><span>${v}</span>`).join('')}</div>`
      : `<p class="hint">${ov.at ? 'Chưa tải được dữ liệu thị trường.' : 'Đang tải…'}</p>`);
}

// ---------- Sắp tới: tin kinh tế và unlock ----------
function renderOvUpcoming(hs, focus) {
  const now = Date.now(), items = [];
  const ev = (ov.calendar?.events || []).filter((e) => e.t > now - 3600e3 && e.t < now + 4 * 864e5).slice(0, 5);
  for (const e of ev) {
    const soon = e.t > now && e.t - now < 24 * 3600e3;
    items.push({ t: e.t, html: `<span>${CAL_ICON[e.kind] || '📌'}</span><span><b>${esc(e.vi)}</b> <small class="muted">${vnTimeOnly(e.t)} ${vnDay(e.t)}</small></span>
      <span class="calbadge ${soon ? 'hot' : ''}">${e.t > now ? countdown(e.t - now) : 'vừa ra'}</span>` });
    if (soon) focus.push({ pr: 3, icon: CAL_ICON[e.kind] || '📌', text: `Tin <b>${esc(e.vi)}</b> lúc ${vnTimeOnly(e.t)} (${countdown(e.t - now)}). Giá dễ giật mạnh hai chiều.` });
  }
  const fomc = (ov.calendar?.fomc || []).find((f) => f.t > now);
  if (fomc && fomc.t - now < 14 * 864e5) items.push({ t: fomc.t, html: `<span>🏦</span><span><b>Họp Fed (FOMC)</b> <small class="muted">${vnTimeOnly(fomc.t)} ${vnDay(fomc.t)}</small></span><span class="calbadge">${countdown(fomc.t - now)}</span>` });
  // Unlock của coin trong kế hoạch hoặc đang giữ, 30 ngày tới.
  const coins = new Set([...ovPlan().map((c) => c.coin), ...hs.filter((h) => h.qty > 0).map((h) => h.coin)]);
  for (const c of coins) {
    const u = ov.unlocks?.coins?.[c];
    const e = u?.events?.find((x) => x.t * 1000 > now && x.t * 1000 - now < 30 * 864e5);
    if (!e) continue;
    const pct = e.tokens / u.circ * 100, days = Math.ceil((e.t * 1000 - now) / 864e5);
    const big = pct >= 1;
    items.push({ t: e.t * 1000, html: `<span>${big ? '🔥' : '🔓'}</span><span><b>Unlock ${esc(c)}</b> ${fmtBig(e.tokens)} <small class="${big ? 'down' : 'muted'}">(${pct.toFixed(2)}% lưu hành)</small>
      <small class="muted">${fmtDate(e.t)}</small></span><span class="calbadge ${days <= 7 && pct >= 0.5 ? 'hot' : ''}">còn ${days} ngày</span>` });
    if (days <= 7 && pct >= 0.5) focus.push({ pr: 2, icon: '🔓', text: `<b>${esc(c)}</b> mở khóa ${pct.toFixed(2)}% lưu hành sau ${days} ngày: lượng bán mới có thể đè giá.` });
  }
  items.sort((a, b) => a.t - b.t);
  $('#ovUpcoming').innerHTML = `<h2>📅 Sắp tới</h2>` + (items.length
    ? `<div class="ovkv">${items.map((x) => x.html).join('')}</div><p class="muted small">Tin mạnh của Mỹ trong 4 ngày tới (giờ Việt Nam) và unlock 30 ngày tới của coin bạn theo dõi.</p>`
    : `<p class="hint">${ov.at ? 'Không có tin mạnh hay unlock đáng kể sắp tới.' : 'Đang tải…'}</p>`);
}

// ---------- Cần chú ý ----------
function renderOvFocus(focus) {
  const el = $('#ovFocus');
  if (!Object.keys(prices).length) { el.innerHTML = '<h2>📌 Cần chú ý</h2><p class="hint">Đang tải giá…</p>'; return; }
  const list = focus.sort((a, b) => a.pr - b.pr).slice(0, 8);
  el.classList.toggle('calm', !list.length);
  el.innerHTML = `<h2>📌 Cần chú ý</h2>` + (list.length
    ? `<div class="ovfocus">${list.map((f) => `<div><span>${f.icon}</span><span>${f.text}</span></div>`).join('')}</div>`
    : `<p class="verdictline">✅ Chưa có coin nào gần vùng bán, vùng DCA hay mức cắt lỗ. Cứ giữ kế hoạch, bot sẽ nhắn Telegram khi giá chạm.</p>`);
}

// ---------- Sự kiện ----------
$('#tab-overview').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { goTab(go.dataset.go); return; }
  const c = e.target.closest('.ovcoin[data-coin]');
  if (c) { pv.coin = c.dataset.coin; goTab('pivot'); window.scrollTo({ top: 0 }); }
});
document.querySelector('.tab[data-tab="overview"]').addEventListener('click', () => { ovLoad(); ovLoad24h(); });
setInterval(() => { if (!document.hidden && !$('#tab-overview').hidden) { ovLoad(); ovLoad24h(); } }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#tab-overview').hidden) { ovLoad(); ovLoad24h(); } });

if (location.hash === '#portfolio') goTab('portfolio');
renderOverview();
ovLoad(true).then(ovLoad24h);
