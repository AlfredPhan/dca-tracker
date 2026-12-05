// Kế hoạch altcoin tự động: mức tự đi theo giá, không cần sửa tay.
// Bật bằng PLAN = "auto:APT:sell,OP:sell,LDO:keep,ARB:keep,TIA:keep" trong wrangler.toml.
// Mỗi coin dựa trên nến ngày Binance 90 ngày gần nhất:
//   H = giá cao nhất 90 ngày, A = giá thấp nhất (cập nhật mỗi phút khi có đáy mới),
//   D = đáy 90 ngày chốt mỗi sáng (7:03), W = đáy 90 ngày chốt đầu tuần (sau khi kiểm tra nến tuần).
//   sell (coin yếu, bán khi hồi chuyển sang BTC):
//     vùng bán = 2 mức kế tiếp phía trên giá trong thang: Fib hồi 0.236 / 0.382 / 0.5 / 0.618 của đợt giảm từ H xuống A
//     (thang log) và đáy cũ D (khi giá đã thủng). Có đáy mới thì vùng bán tự hạ xuống theo.
//     thủng đáy = nến NGÀY đóng dưới đáy cũ D: không chờ hồi xa nữa, bán khi hồi về mức vừa thủng.
//   keep (coin giữ, mua DCA nhỏ):
//     vùng DCA = D, D × 0.85, D × 0.72. Giá thủng cả 3 vùng thì tính lại ngay theo đáy mới.
//     cắt lỗ = nến TUẦN đóng dưới W × 0.65 (thấp hơn đáy đầu tuần 35%).
// Cùng công thức với thẻ kế hoạch trên web (autoplan.js).

const KEY = 'altauto:v3';
const DAY = 864e5;
const REARM = 0.08;
export const FIBS = [0.236, 0.382, 0.5, 0.618];
export const DCA = [1, 0.85, 0.72];
export const CUT = 0.65;
const HEAD = '🧭 <b>Kế hoạch altcoin tự động</b>';

const px = (p) => (p >= 1 ? p.toFixed(3) : p >= 0.1 ? p.toFixed(4) : p >= 0.01 ? p.toFixed(5) : p.toFixed(6)).replace(/0+$/, '').replace(/\.$/, '');
const pct = (a, b) => `${a >= b ? '+' : ''}${((a / b - 1) * 100).toFixed(0)}%`;
const monthKey = (t) => new Date(t).toISOString().slice(0, 7);

export function parseAutoPlan(s) {
  const str = String(s || '');
  if (!str.startsWith('auto:')) return null;
  return str.slice(5).split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [coin, mode = 'keep'] = x.split(':');
    return { coin: coin.toUpperCase(), mode: mode === 'sell' ? 'sell' : 'keep' };
  });
}

// Các mức của một coin theo giá hiện tại. g = { H, A, D, W } (xem đầu file).
export function coinPlan(mode, g, price) {
  if (mode === 'sell') {
    const ladder = FIBS.map((L) => ({ k: `Fib ${L}`, p: g.A * Math.pow(g.H / g.A, L) }));
    if (g.D > g.A * 1.001) ladder.push({ k: 'đáy cũ', p: g.D });
    ladder.sort((a, b) => a.p - b.p);
    return { ladder, zones: ladder.filter((x) => x.p > price).slice(0, 2), stop: { k: 'đáy cũ', p: g.D } };
  }
  const ladder = DCA.map((f, i) => ({ k: i ? `đáy −${Math.round((1 - f) * 100)}%` : 'đáy 90 ngày', p: g.D * f }));
  return { ladder, zones: ladder.filter((x) => x.p < price), stop: { k: 'cắt lỗ', p: g.W * CUT } };
}

async function range90(getJson, host, coin, end) {
  const k = await getJson(`${host}/api/v3/klines?symbol=${coin}USDT&interval=1d&endTime=${end - 1}&limit=90`);
  if (k.length < 30) return null;
  return { H: Math.max(...k.map((c) => +c[2])), A: Math.min(...k.map((c) => +c[3])), last: +k[k.length - 1][4] };
}

function planText(plan, st, prices) {
  const line = (c) => {
    const g = st.g[c.coin], now = prices[c.coin];
    if (!g) return `• <b>${c.coin}</b>: chưa đủ dữ liệu`;
    const cp = coinPlan(c.mode, g, now ?? g.A);
    const z = cp.zones.map((x) => `${x.k} ${px(x.p)}${now ? ` ${pct(x.p, now)}` : ''}`).join(' · ') || 'đã hồi qua mọi mức: bán nốt';
    return `${c.mode === 'sell' ? '💸' : '🛒'} <b>${c.coin}</b>${now ? ` (${px(now)})` : ''}: ${z} · ` +
      (c.mode === 'sell' ? `thủng đáy nếu nến ngày đóng dưới ${px(cp.stop.p)}` : `cắt nếu nến tuần đóng dưới ${px(cp.stop.p)}`);
  };
  const sell = plan.filter((c) => c.mode === 'sell'), keep = plan.filter((c) => c.mode === 'keep');
  let t = '';
  if (sell.length) t += `<b>Bán khi hồi, chuyển sang BTC</b> (2 mức hồi kế tiếp phía trên giá):\n${sell.map(line).join('\n')}\n`;
  if (keep.length) t += `<b>Giữ, mua DCA nhỏ</b> (đáy 90 ngày · −15% · −28%):\n${keep.map(line).join('\n')}`;
  return t.trim();
}

export async function altAutoCheck({ storage, getJson, host, end, planStr, ranges, site }) {
  const plan = parseAutoPlan(planStr);
  if (!plan?.length || !host) return [];
  const out = [];
  let st = await storage.get(KEY);
  const fresh = !st || st.sig !== planStr;
  if (fresh) st = { sig: planStr, month: null, day: null, g: {}, sent: {}, lowAlert: {}, last: {} };
  const month = monthKey(end), day = new Date(end).toISOString().slice(0, 10);
  const prices = {};
  for (const c of plan) { const r = ranges?.[c.coin]; prices[c.coin] = r?.last > 0 ? r.last : st.last[c.coin]; }

  // Mỗi ngày (7:03, sau bản tổng kết) hoặc lần đầu: lấy lại đỉnh/đáy 90 ngày. Đầu tháng: chốt đáy tháng M.
  const busy = end % DAY < 3 * 60e3;
  // Coin nào tải lỗi thì phút sau thử lại (st.done), đủ hết mới coi là xong ngày và gửi bảng đầu tháng.
  if (st.day !== day && !busy) {
    if (st.doneDay !== day) { st.done = {}; st.fail = {}; st.doneDay = day; }
    const newMonth = st.month !== month, monday = new Date(end).getUTCDay() === 1;
    const refreshed = [];
    let failed = false;
    for (const c of plan) {
      if (st.done[c.coin]) continue;
      try {
        const r = await range90(getJson, host, c.coin, end);
        st.done[c.coin] = 1; // null = coin quá mới, chưa đủ 30 ngày: coi như xong
        if (!r) continue;
        const old = st.g[c.coin];
        st.g[c.coin] = { H: r.H, A: r.A, D: r.A, W: monday || !old ? r.A : old.W };
        prices[c.coin] ||= r.last;
        refreshed.push(c);
      } catch (e) {
        console.log('altauto range', c.coin, e.message);
        // Lỗi 5 lần trong ngày (coin bị gỡ, sai tên...): bỏ qua coin đó hôm nay để các coin khác không bị chờ.
        if ((st.fail[c.coin] = (st.fail[c.coin] || 0) + 1) >= 5) st.done[c.coin] = 1; else failed = true;
      }
    }
    if (!failed) st.day = day;
    // Mức vừa tính lại mà giá đang ở bên kia sẵn thì không báo (chỉ báo khi giá đi tới mức mới).
    for (const c of refreshed) {
      const g = st.g[c.coin], now = prices[c.coin];
      // Sau khi tính lại D = A, mức "đáy cũ" rời khỏi thang: xóa dấu đã báo cũ để lần thủng đáy sau vẫn được báo.
      if (c.mode === 'sell') delete st.sent[`${c.coin}:đáy cũ`];
      // Đáy đã báo rời khỏi cửa sổ 90 ngày (thấp hơn A) thì tính lại từ A.
      st.lowAlert[c.coin] = Math.max(st.lowAlert[c.coin] || 0, g.A);
      if (!now) continue;
      for (const z of coinPlan(c.mode, g, now).ladder) if (c.mode === 'sell' ? now >= z.p : now <= z.p) st.sent[`${c.coin}:${z.k}`] = z.p;
    }
    if (newMonth && !failed) {
      const first = !st.month;
      st.month = month;
      const [y, m] = month.split('-');
      out.push(`${HEAD} · ${first ? 'bắt đầu theo dõi' : `tháng ${+m}/${y}`}\n${planText(plan, st, prices)}\n\n` +
        `<i>Mức tính từ đỉnh và đáy 90 ngày gần nhất, tự đi theo giá: có đáy mới thì vùng bán tự hạ theo; vùng DCA chốt mỗi sáng, giá thủng hết thì tính lại ngay. Ngày 1 hàng tháng gửi lại bảng này.</i>`);
    }
  }

  // Mỗi phút: giá của đúng phút vừa qua (worker tính từ lệnh khớp).
  const lines = [];
  for (const c of plan) {
    const r = ranges?.[c.coin], g = st.g[c.coin];
    if (!r || !g || !(r.low > 0)) continue;
    const prev = st.last[c.coin];
    st.last[c.coin] = r.last;
    // Mức tính theo trạng thái trước phút này (để biết giá vừa đi qua mức nào).
    const before = coinPlan(c.mode, g, r.last);
    for (const z of before.ladder) {
      const key = `${c.coin}:${z.k}`, was = st.sent[key];
      // Mức đã báo: chỉ báo lại khi mức dịch chuyển hơn 5% (đáy mới) hoặc giá đi xa 8% rồi quay lại.
      if (was && Math.abs(z.p / was - 1) < 0.05) {
        if (c.mode === 'sell' ? r.high < z.p * (1 - REARM) : r.low > z.p * (1 + REARM)) delete st.sent[key];
        continue;
      }
      // Mức dịch lên (đỉnh 90 ngày tăng) trong khi giá đã ở trên từ phút trước: ghi lại, không báo (giá không vừa hồi lên mức này).
      if (c.mode === 'sell' && prev >= z.p && r.high >= z.p) { st.sent[key] = z.p; continue; }
      if (c.mode === 'sell' && r.high >= z.p) {
        st.sent[key] = z.p;
        const nxt = before.ladder.find((x) => x.p > z.p * 1.001);
        lines.push(`💸 <b>${c.coin}</b> hồi lên <b>${z.k} ${px(z.p)}</b>: cân nhắc <b>bán một phần</b> chuyển sang BTC.` + (nxt ? ` Mức bán kế tiếp ${nxt.k} ${px(nxt.p)}.` : ' Đây là mức hồi cao nhất: bán nốt.'));
      } else if (c.mode === 'keep' && r.low <= z.p) {
        st.sent[key] = z.p;
        lines.push(`🛒 <b>${c.coin}</b> về <b>${z.k} ${px(z.p)}</b>: có thể mua thêm một phần <b>nhỏ</b>. Ưu tiên tiền mới cho BTC. Cắt lỗ nếu nến tuần đóng dưới ${px(before.stop.p)}.`);
      } else if (was) delete st.sent[key];
    }
    if (r.high > g.H) g.H = r.high;
    // Coin giữ: giá thủng cả 3 vùng DCA thì tính lại vùng ngay theo đáy mới.
    if (c.mode === 'keep' && r.low < g.D * DCA[DCA.length - 1]) {
      g.D = r.low; g.A = Math.min(g.A, r.low); st.lowAlert[c.coin] = r.low;
      const np = coinPlan('keep', g, r.low * 1.0001);
      for (const z of np.ladder) st.sent[`${c.coin}:${z.k}`] = z.p; // vùng mới tính từ chính đáy này, không báo lại ngay
      lines.push(`📉 <b>${c.coin}</b> thủng cả 3 vùng DCA, đáy mới ${px(r.low)}. Vùng DCA tính lại: ` + np.ladder.map((x) => `${x.k} ${px(x.p)}`).join(' · ') +
        `. Mua <b>rất ít</b>, chú ý cắt lỗ ${px(np.stop.p)} (nến tuần).`);
      continue;
    }
    if (r.low < g.A) {
      g.A = r.low;
      // Đáy mới thấp hơn đáy đã báo ít nhất 8%: báo vùng mới (coin bán: vùng bán hạ xuống; coin giữ: vùng DCA hạ xuống).
      if (c.mode === 'sell' && r.low <= (st.lowAlert[c.coin] || Infinity) * (1 - REARM)) {
        st.lowAlert[c.coin] = r.low;
        const np = coinPlan(c.mode, g, r.last);
        lines.push(`📉 <b>${c.coin}</b> tạo đáy mới ${px(r.low)}: vùng bán tự hạ xuống ` +
          np.zones.map((x) => `${x.k} ${px(x.p)}`).join(' · ') + '.');
      }
    }
  }
  if (lines.length) out.push(`${HEAD}\n${lines.join('\n')}`);

  // 7:01: nến ngày đóng (coin bán) và nến tuần đóng vào thứ Hai (coin giữ) so với mức thủng đáy / cắt lỗ.
  if (end % DAY === 60e3) {
    const monday = new Date(end).getUTCDay() === 1;
    const close = [];
    await Promise.all(plan.map(async (c) => {
      const g = st.g[c.coin];
      if (!g || (c.mode === 'keep' && !monday)) return;
      try {
        const k = await getJson(`${host}/api/v3/klines?symbol=${c.coin}USDT&interval=${c.mode === 'sell' ? '1d' : '1w'}&endTime=${end - 61e3}&limit=1`);
        const cl = +k[0][4], stop = coinPlan(c.mode, g, cl).stop.p, key = `${c.coin}:stop:${Math.round(Math.log(stop) * 50)}`;
        if (cl >= stop || st.sent[key]) return;
        st.sent[key] = 1;
        close.push(c.mode === 'sell'
          ? `⚠️ <b>${c.coin}</b> đóng nến ngày ${px(cl)}, <b>dưới đáy cũ ${px(stop)}</b>: không chờ hồi xa nữa. Bán khi hồi về mức vừa thủng (${px(stop)}) hoặc bán dần.`
          : `🛑 <b>${c.coin}</b> đóng nến tuần ${px(cl)}, <b>dưới mức cắt lỗ ${px(stop)}</b>: lý do giữ không còn đúng, cân nhắc cắt lỗ chuyển sang BTC.`);
      } catch (e) { console.log('altauto close', c.coin, e.message); }
    }));
    if (close.length) out.push(`${HEAD} · đóng nến\n${close.join('\n')}`);
  }
  await storage.put(KEY, st);
  return out.map((m) => site ? m + ` · <a href="${site}">web</a>` : m);
}

// Cho trang Tổng quan trên web (web cũng tự tính trực tiếp, đây là bản dự phòng).
export function altAutoStatus(planStr, st) {
  const plan = parseAutoPlan(planStr);
  if (!plan) return null;
  return plan.map((c) => ({ coin: c.coin, mode: c.mode, auto: true, g: st?.g?.[c.coin] || null }));
}
