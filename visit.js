'use strict';
// ---------- Báo bot khi web được mở từ thiết bị lạ ----------
// Mỗi trình duyệt có một mã ngẫu nhiên (localStorage "dca-device"). Lần đầu mở web, trang gửi mã + thông tin máy
// (trình duyệt, màn hình, múi giờ, ngôn ngữ, trang dẫn tới) cho bot qua Cloudflare Pages "dca-visit"; bot báo Telegram nếu là máy lạ.
// Thiết bị của chủ: mở web bằng link bí mật có đuôi #toi=<mã> một lần, máy được ghi nhớ và không gửi nữa.
// Gửi xong một lần thì máy này không gửi lại (bot chỉ báo lần đầu mỗi thiết bị). Không ảnh hưởng tính năng khác của web.
const VISIT_URL = 'https://dca-visit.pages.dev/v';
const VISIT_KEY = 'dca-device'; // { id, own: 1 = máy của chủ, sent: 1 = đã báo }

(function visitPing() {
  try {
    const read = () => { try { return JSON.parse(localStorage.getItem(VISIT_KEY)) || {}; } catch { return {}; } };
    const save = (v) => { try { localStorage.setItem(VISIT_KEY, JSON.stringify(v)); } catch {} };
    const dev = read();
    const m = location.hash.match(/^#toi=([A-Za-z0-9_-]{8,64})$/);
    if (m) history.replaceState(null, '', location.pathname + location.search); // xóa mã khỏi thanh địa chỉ
    if (!m && (dev.own || dev.sent)) return;
    if (!/^[a-z0-9]{24}$/.test(dev.id || '')) {
      const a = new Uint8Array(24);
      crypto.getRandomValues(a);
      dev.id = Array.from(a, (x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
      save(dev);
    }
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch {}
    if (ref === location.hostname) ref = '';
    const d = {
      ua: navigator.userAgent.slice(0, 300), w: screen.width, h: screen.height, dpr: window.devicePixelRatio || 1,
      tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || '').slice(0, 40), lang: (navigator.language || '').slice(0, 20),
      mtp: navigator.maxTouchPoints || 0, ref,
    };
    fetch(VISIT_URL, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id: dev.id, own: m ? m[1] : undefined, d }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (!r || !r.ok) { if (m) alert('Chưa ghi nhận được thiết bị (lỗi kết nối). Thử mở lại link sau.'); return; }
        if (r.owner) dev.own = 1; else if (!m) dev.sent = 1;
        save(dev);
        if (m) alert(r.owner ? 'Đã ghi nhận: đây là thiết bị của bạn. Bot sẽ không báo thiết bị này nữa.' : 'Mã trong link không đúng.');
      })
      .catch(() => { if (m) alert('Chưa ghi nhận được thiết bị (lỗi kết nối). Thử mở lại link sau.'); });
  } catch {}
})();
