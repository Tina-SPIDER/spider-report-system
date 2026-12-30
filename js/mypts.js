// ============================================================
//  本月點數（滿分 3,000）：報工紀錄／檢表落實／良率／廠內達交率
//  位置：「我的績效」最上面、「我的看板」最上面一塊、每天第一次登入的提醒
//  資料：my_extra 的 kind='mpoints'，由電腦排程寫入（auto-import\monthly_points.mjs），每個人只讀自己的。
//  沒有資料（還沒啟用）就什麼都不顯示。跟已關閉的舊點數（App.POINTS）無關。
// ============================================================
(function () {
  "use strict";
  const M = (window.MyPts = { data: null, at: 0, who: null, month: null });
  const TX = {
    zh: {
      title: "{m} 月點數", est: "目前預估", fin: "已確認", of: "／ {n} 點", pt: "點",
      stamp: "資料到 {d}。月底主管確認後才是正式點數。", stamp0: "主管確認後才是正式點數。", see: "看 {m} 月",
      rep: "報工紀錄", chk: "檢表落實", chkI: "巡檢表繳交", yld: "良率（全廠）", dlv: "廠內達交率（全廠）",
      s0: "0 次異常，滿 3 次取消", s1: "1 次異常，滿 3 次取消", s2: "2 次異常，滿 3 次取消", s3: "已 {n} 次，本月沒拿到，下個月重新開始", none: "目前沒有異常。",
      F: "未按結束", K: "誤按", M: "用餐未按暫停", N: "未填檢表", P: "未繳交巡檢表", Q: "廠內異常",
      tF: "下班前按「下班收工」，做完就按「結束」。", tK: "按「開始」前，先確認工單號碼和站別。", tM: "用餐前按「暫停」，回來再按「繼續」。", tN: "量完尺寸，當天寫在檢表上。", tP: "有出勤，當天就要交巡檢表。",
      F0: "{s} 做到 {e} 才結束", F1: "{s} 開始，未按暫停，{d} {e} 才結束", nextd: "隔天", Kx: "開始後立即結束", L: "午休", D: "晚餐", Px: "有出勤，沒有巡檢紀錄", many: "，{n} 張一起計時",
      ap: "覺得不對，我要申訴", over: "超過 {a}%", now: "目前", next: "要超過 {a}%，還差 {d}%，可多 {y} 點", top: "已經是最高級", low: "{a}% 以下是 0 點。全廠一起算，每個人比例相同。", ship: "本月出貨 {n} 張，準時 {o} 張。", nodata: "本月還沒有資料",
      chkTo: "巡檢紀錄登錄到 {d}，之後的日子還沒算。", oth: "不扣點的紀錄", apl: "目前不算的紀錄", pend: "申訴審核中，先不算", pass: "申訴通過，不算異常", back: "前一站未自主檢查而退回，不算異常", ask: "慢走絲過夜，主管確認前先不算", pcs: "個",
      home: "本月點數（目前預估）", gap: "還差 {n} 點", hit: "達標", hn: "目前全廠{v}。這是預估值，若有客戶抱怨（客訴）也會受影響，以月底最終計算為準。", hy: "良率 {n}%", hd: "達交率 {n}%", nt_yld: "目前是預估值。若有客戶抱怨（客訴），良率也會受影響，以月底最終計算為準。", nt_dlv: "目前是預估值。若有客戶抱怨（客訴），達交率也會受影響，以月底最終計算為準。", q_rep: "報工", q_chk: "檢表", q_chkI: "巡檢表", q_yld: "良率", q_dlv: "達交率", g1: "全部拿到", g2: "少 {n}", g3: "取消 −{n}", g4: "已 2 次，請留意", g0: "還沒有資料", h1: "拿到", h4: "留意", h0: "無資料", p1: "報工紀錄本月 1 次，{n} 點還在，下次多留意就好。", p2: "報工紀錄本月 2 次，{n} 點還在，一起把它留住。", p3: "報工紀錄這個月的 {n} 點沒拿到，下個月重新開始。", c1: "檢表本月 1 次，{n} 點還在，下次多留意就好。", c2: "檢表本月 2 次，{n} 點還在，一起把它留住。", c3: "檢表這個月的 {n} 點沒拿到，下個月重新開始。", cur: "目前預估點數",
    },
    vi: {
      title: "Điểm tháng {m}", est: "Tạm tính", fin: "Đã xác nhận", of: "/ {n} điểm", pt: "điểm",
      stamp: "Dữ liệu đến {d}. Cuối tháng quản lý xác nhận mới là điểm chính thức.", stamp0: "Quản lý xác nhận xong mới là điểm chính thức.", see: "Xem tháng {m}",
      rep: "Báo công", chk: "Phiếu kiểm", chkI: "Nộp phiếu tuần kiểm", yld: "Tỷ lệ đạt (toàn xưởng)", dlv: "Giao đúng hạn (toàn xưởng)",
      s0: "0 lỗi, đủ 3 lần sẽ mất", s1: "1 lỗi, đủ 3 lần sẽ mất", s2: "2 lỗi, đủ 3 lần sẽ mất", s3: "Đã {n} lần, tháng này không đạt, tháng sau tính lại", none: "Hiện chưa có lỗi.",
      F: "Quên bấm kết thúc", K: "Bấm nhầm", M: "Giờ ăn không bấm tạm dừng", N: "Chưa ghi phiếu kiểm", P: "Chưa nộp phiếu tuần kiểm", Q: "Bất thường nội bộ",
      tF: "Trước khi tan ca bấm “下班收工”, làm xong thì bấm kết thúc.", tK: "Trước khi bấm “Bắt đầu”, xem lại số lệnh và công đoạn.", tM: "Trước khi ăn bấm “Tạm dừng”, quay lại bấm “Tiếp tục”.", tN: "Đo xong, ghi vào phiếu kiểm trong ngày.", tP: "Ngày đi làm phải nộp phiếu.",
      F0: "Làm từ {s} đến {e} mới kết thúc", F1: "Bắt đầu {s}, không tạm dừng, {d} {e} mới kết thúc", nextd: "hôm sau", Kx: "Bấm bắt đầu rồi kết thúc ngay", L: "Bữa trưa", D: "Bữa tối", Px: "Có đi làm, không có ghi nhận tuần kiểm", many: ", {n} lệnh tính giờ cùng lúc",
      ap: "Thấy không đúng, tôi muốn khiếu nại", over: "Trên {a}%", now: "Hiện tại", next: "Cần trên {a}%, còn thiếu {d}%, thêm {y} điểm", top: "Đã ở mức cao nhất", low: "Từ {a}% trở xuống là 0 điểm. Tính chung toàn xưởng, tỷ lệ như nhau.", ship: "Tháng này xuất {n} đơn, đúng hạn {o} đơn.", nodata: "Tháng này chưa có dữ liệu",
      chkTo: "Ghi nhận tuần kiểm đến {d}, các ngày sau chưa tính.", oth: "Ghi nhận không trừ điểm", apl: "Các mục hiện không tính", pend: "Khiếu nại đang xét, tạm chưa tính", pass: "Khiếu nại đã duyệt, không tính lỗi", back: "Trả về do công đoạn trước chưa tự kiểm, không tính lỗi", ask: "Máy cắt dây chậm qua đêm, chờ quản lý xác nhận, tạm chưa tính", pcs: "cái",
      home: "Điểm tháng này (tạm tính)", gap: "Còn thiếu {n} điểm", hit: "Đạt mục tiêu", hn: "Toàn xưởng hiện tại: {v}. Đây là số tạm tính, nếu có khiếu nại của khách hàng cũng bị ảnh hưởng. Lấy kết quả tính cuối tháng làm chuẩn.", hy: "tỷ lệ đạt {n}%", hd: "đúng hạn {n}%", nt_yld: "Hiện là số tạm tính. Nếu có khiếu nại của khách hàng, tỷ lệ đạt cũng bị ảnh hưởng. Lấy kết quả tính cuối tháng làm chuẩn.", nt_dlv: "Hiện là số tạm tính. Nếu có khiếu nại của khách hàng, tỷ lệ giao đúng hạn cũng bị ảnh hưởng. Lấy kết quả tính cuối tháng làm chuẩn.", q_rep: "Báo công", q_chk: "Phiếu kiểm", q_chkI: "Tuần kiểm", q_yld: "Tỷ lệ đạt", q_dlv: "Đúng hạn", g1: "Đạt đủ", g2: "Thiếu {n}", g3: "Mất {n}", g4: "Đã 2 lần, chú ý", g0: "Chưa có dữ liệu", h1: "Đạt đủ", h4: "Chú ý", h0: "Chưa có", p1: "Báo công: 1 lần trong tháng, vẫn còn {n} điểm. Lần sau chú ý hơn nhé.", p2: "Báo công: 2 lần trong tháng, vẫn còn {n} điểm. Cùng giữ lại nhé.", p3: "Báo công: tháng này chưa đạt {n} điểm, tháng sau bắt đầu lại.", c1: "Phiếu kiểm: 1 lần trong tháng, vẫn còn {n} điểm. Lần sau chú ý hơn nhé.", c2: "Phiếu kiểm: 2 lần trong tháng, vẫn còn {n} điểm. Cùng giữ lại nhé.", c3: "Phiếu kiểm: tháng này chưa đạt {n} điểm, tháng sau bắt đầu lại.", cur: "Điểm tạm tính",
    },
  };
  const x = (k, v) => { let s = (TX[window.LANG === "vi" ? "vi" : "zh"])[k] || k; for (const a in v || {}) s = s.split("{" + a + "}").join(v[a]); return s; };
  const E = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const N = (n) => Number(n || 0).toLocaleString("en-US");
  const md = (d) => { const a = Number(d.slice(5, 7)), b = Number(d.slice(8, 10)); return window.LANG === "vi" ? `${b}/${a}` : `${a}/${b}`; };
  const typ = (i) => (i.t === "L" || i.t === "D" ? "M" : i.t);

  const css = () => {
    if (document.getElementById("mpCss")) return;
    const s = document.createElement("style"); s.id = "mpCss";
    s.textContent = `.mp{margin-bottom:16px}.mp .card{margin-bottom:10px}.mp-hd{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700;font-size:18px}
.mp-tag{font-size:13px;border-radius:99px;padding:2px 10px;white-space:nowrap;background:rgba(147,197,253,.15);color:var(--ac-t)}
.mp .z{color:var(--bad)}
.mp-st{margin:10px 0 0;color:var(--muted);font-size:14px}.mp details.card{padding:0}
.mp summary{list-style:none;cursor:pointer;padding:14px 16px;display:grid;grid-template-columns:1fr auto 14px;gap:2px 10px;align-items:center}.mp summary::-webkit-details-marker{display:none}
.mp summary:after{content:"";grid-column:3;grid-row:1;width:8px;height:8px;border:solid var(--muted);border-width:0 2px 2px 0;transform:rotate(45deg)}.mp details[open]>summary:after{transform:rotate(-135deg)}
.mp-nm{font-size:21px;font-weight:700}.mp-am{color:#4ade80;font-size:32px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}.mp-am small{color:var(--muted);font-size:16px;font-weight:400}
.mp-s{grid-column:1/3;font-size:17px;color:#c3cfdf;display:flex;align-items:center;gap:8px}.mp-s.w,.mp-w{color:var(--warn);font-weight:700}.mp-s.b{color:var(--bad);font-weight:700}
.mp-hn{margin-top:10px;font-size:15px;line-height:1.5;font-weight:400;color:#c3cfdf}
.mp-nt{grid-column:1/3;font-size:15px;line-height:1.5;color:var(--muted);margin-top:4px}
.mp-dots{display:flex;gap:4px;flex:none}.mp-dots i{width:16px;height:16px;border-radius:50%;border:2px solid #52617a}.mp-dots .f{background:currentColor;border-color:currentColor}
.mp-in{border-top:1px solid var(--line);padding:12px 16px 14px}.mp-in p{margin:0;font-size:15px;color:var(--muted)}.mp-in p.tip{color:var(--ac-t)}.mp h4{margin:14px 0 2px;font-size:16px}.mp-in h4:first-child{margin-top:0}
.mp-it{background:var(--card2);border-radius:8px;padding:10px 12px;margin-top:8px;font-size:15px;overflow-wrap:anywhere}.mp-it .d{color:var(--muted)}.mp-it .h{display:flex;gap:10px;font-weight:700;font-size:16px}.mp-it .btn{margin-top:8px;color:var(--ac-t)}
.mp-tr{display:flex;justify-content:space-between;padding:9px 12px;border-radius:8px;margin-top:6px;background:var(--card2);font-size:15px}.mp-tr.on{outline:2px solid var(--c2);font-weight:700}
.mp .mp-note{border:0;background:var(--card2);font-size:18px;font-weight:700;line-height:1.5}.mp-note b{color:#86efac}
.mp-main{padding:16px}.mp-main .mp-hd{font-size:20px}.mp-top{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:0 12px;font-weight:700;font-size:19px;margin:4px 0 12px}
.mp-top b{font-size:60px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}.mp-top b i{font-style:normal;font-size:17px;font-weight:700;margin-left:6px;color:var(--muted)}
.mp-q{display:grid;grid-template-columns:1fr 1fr;gap:8px}.mp-q>*{font-family:inherit;text-align:left;border:0;border-radius:8px;background:#15803d;color:#fff;padding:10px 12px;font-size:17px;font-weight:700;line-height:1.3;min-width:0;display:block}.mp-q button{cursor:pointer}
.mp-q .w{background:#fbbf24;color:#1c1300}.mp-q .b{background:#b91c1c}.mp-q .o{background:#3a475c}.mp-q b{display:block;font-size:32px;font-weight:800;line-height:1.15;font-variant-numeric:tabular-nums}.mp-q span{display:block;font-size:15px}
.mp-line{width:100%;font-family:inherit;color:inherit;text-align:left;cursor:pointer;display:block;padding:12px 14px 14px;font-size:18px;font-weight:700;line-height:1.35}.mp-line .mp-top{margin:0 0 8px;font-size:18px}.mp-line .mp-top b{font-size:52px}
.mp-line .mp-q{grid-template-columns:repeat(4,1fr);gap:6px}.mp-line .mp-q>*{padding:7px 1px;text-align:center;font-size:14px;letter-spacing:-.4px}.mp-line .mp-q b{font-size:24px}.mp-line .mp-q span{font-size:13px}`;
    document.head.appendChild(s);
  };

  M.load = async function () {
    if (!App.ME) return null;
    if (M.who === App.ME.id && Date.now() - M.at < 5 * 60e3) return M.data;
    try {
      const { data, error } = await sb.from("my_extra").select("data").eq("employee_id", App.ME.id).eq("kind", "mpoints");
      if (error) return M.who === App.ME.id ? M.data : null;
      M.data = ((data || [])[0] || {}).data || null; M.who = App.ME.id; M.at = Date.now();
    } catch (e) { return M.who === App.ME.id ? M.data : null; }
    return M.data;
  };
  const latest = (D) => Object.keys((D && D.months) || {}).sort().pop();
  const maxOf = (D, k) => (Array.isArray(D.rule[k]) ? D.rule[k][0][1] : D.rule[k]);
  const say = (n, pre, pts) => x(pre + Math.min(n, 3), { n: pre === "s" && n >= 3 ? n : N(pts), k: n });

  // 四個格子：綠＝全部拿到、黃＝少一部分或再 1 次就取消、紅＝0 點、灰＝還沒有資料
  const KS = ["rep", "chk", "yld", "dlv"];
  const tiles = (D, m, home) => KS.map((k) => {
    const v = m.pt[k], mx = maxOf(D, k), own = k === "rep" || k === "chk", risk = own && m[k].length === 2;
    const c = v == null ? "o" : !v ? "b" : v < mx || risk ? "w" : "";
    const t = v == null ? x(home ? "h0" : "g0") : own && !v ? x("g3", { n: N(mx) }) : v < mx ? x("g2", { n: N(mx - v) }) : risk ? x(home ? "h4" : "g4") : x(home ? "h1" : "g1");
    const tag = home ? "div" : "button";
    return `<${tag}${home ? "" : ` type="button" data-mpq="${k}"`} class="${c}">${x("q_" + (k === "chk" && m.insp ? "chkI" : k))}<b>${v == null ? "—" : N(v)}</b><span>${t}</span></${tag}>`;
  }).join("");
  const top = (D, m) => {
    const gap = KS.reduce((a, k) => a + (m.pt[k] == null ? 0 : maxOf(D, k) - m.pt[k]), 0);
    return `<div class="mp-top"><b>${N(m.sum)}<i>${x("of", { n: N(D.rule.max) })}</i></b><span>${gap ? x("gap", { n: N(gap) }) : KS.every((k) => m.pt[k] != null) ? x("hit") : ""}</span></div>`;
  };
  const why = (i) => {
    const many = i.n > 1 ? x("many", { n: i.n }) : "";
    if (i.t === "F") {
      const gap = Math.round((new Date(i.ed) - new Date(i.d)) / 864e5);
      return (gap ? x("F1", { s: i.s, e: i.e, d: gap === 1 ? x("nextd") : md(i.ed) }) : x("F0", { s: i.s, e: i.e })) + many;
    }
    if (i.t === "K") return x("Kx") + many;
    if (i.t === "L" || i.t === "D") return x(i.t) + many;
    return i.t === "P" ? x("Px") : i.x || "";
  };
  const item = (i, ap) => `<div class="mp-it"><div class="h"><span>${md(i.d)}</span><span>${E(i.wo || stName(i.lab || ""))}</span></div>${i.c || i.p ? `<div>${E(i.c)}　${E(i.p)}${i.q != null ? `　${E(i.q)} ${x("pcs")}` : ""}</div>` : ""}
    ${i.st && i.st !== i.lab ? `<div class="d">${E(stName(i.st))}</div>` : ""}${why(i) ? `<div class="d">${E(why(i))}</div>` : ""}${ap ? `<button type="button" class="btn small ghost block" data-mpap="${ap}">${x("ap")}</button>` : ""}</div>`;
  const row = (D, k, nm, pt, st, body, open, warn) => `<details class="card" data-k="${k}"${open ? " open" : ""}><summary><span class="mp-nm">${nm}</span><span class="mp-am ${pt === 0 ? "z" : warn ? "mp-w" : ""}">${pt == null ? "—" : N(pt)}<small> / ${N(maxOf(D, k))}</small></span>${st}</summary><div class="mp-in">${body}</div></details>`;

  const strikes = (D, m, k, nm, types, open) => {
    const L = m[k], n = L.length, cl = n >= 3 ? "b" : n === 2 ? "w" : "";
    const st = `<span class="mp-s ${cl}"><span class="mp-dots" aria-hidden="true">${[0, 1, 2].map((i) => `<i class="${i < n ? "f" : ""}"></i>`).join("")}</span>${say(n, "s", maxOf(D, k))}</span>`;
    const body = (n ? types.map((ty) => { const g = L.filter((i) => typ(i) === ty); return g.length ? `<h4>${x(ty)}　${g.length}</h4><p class="tip">${x("t" + ty)}</p>${g.map((i) => item(i, `${k}:${L.indexOf(i)}`)).join("")}` : ""; }).join("") : `<p>${x("none")}</p>`)
      + (k === "chk" && m.asof && m.chkTo ? `<p style="margin-top:10px">${x("chkTo", { d: md(m.chkTo) })}</p>` : "");
    return row(D, k, nm, m.pt[k], st, body, open, n === 2);
  };
  const team = (D, m, k, nm, open) => {
    const v = m[k].v, T = D.rule[k], pt = m.pt[k], note = m.final ? "" : `<span class="mp-nt">${x("nt_" + k)}</span>`;
    if (v == null) return row(D, k, nm, null, `<span class="mp-s">${x("nodata")}</span>${note}`, `<p>${x("nodata")}</p>`, open);
    const at = pt ? T.findIndex(([, p]) => p === pt) : -1, up = at === 0 ? null : T[at < 0 ? T.length - 1 : at - 1];
    // 差距無條件進位，免得顯示「還差 0%」
    const gap = up ? Math.max(0.01, Math.ceil((up[0] - v) * 100 - 1e-6) / 100).toFixed(2) : 0;
    return row(D, k, nm, pt, `<span class="mp-s">${v}%　${up ? x("next", { a: up[0], d: gap, y: N(up[1] - pt) }) : x("top")}</span>${note}`,
      `${k === "dlv" ? `<p>${x("ship", { n: m.dlv.n, o: m.dlv.on })}</p>` : ""}${T.map(([a, p], j) => `<div class="mp-tr ${j === at ? "on" : ""}"><span>${x("over", { a })}${j === at ? `（${x("now")}）` : ""}</span><span>${N(p)} ${x("pt")}</span></div>`).join("")}<p style="margin-top:10px">${x("low", { a: T[T.length - 1][0] })}</p>`, open);
  };

  // ---------- 我的績效 ----------
  M.paint = async function () {
    const anchor = document.getElementById("myPtsBox"); if (!anchor) return;
    let box = document.getElementById("mpBox");
    if (!box) { box = document.createElement("div"); box.id = "mpBox"; box.className = "mp"; anchor.before(box); }
    const D = await M.load(), last = latest(D);
    if (!last) { box.innerHTML = ""; return; }
    css();
    if (!M.month || !D.months[M.month]) M.month = last;
    const m = D.months[M.month], nm = { rep: x("rep"), chk: x(m.insp ? "chkI" : "chk"), yld: x("yld"), dlv: x("dlv") };
    const others = Object.keys(D.months).filter((k) => k !== M.month).sort();
    const opened = new Set([...box.querySelectorAll("details[open]")].map((d) => d.dataset.k));
    box.innerHTML = `<div class="card mp-main"><div class="mp-hd"><span>${x("title", { m: Number(M.month.slice(5)) })}</span><span class="mp-tag">${x(m.final ? "fin" : "est")}</span></div>
      ${top(D, m)}<div class="mp-q">${tiles(D, m)}</div>
      ${m.final ? "" : `<p class="mp-st">${m.asof ? x("stamp", { d: md(m.asof) }) : x("stamp0")}</p>`}
      ${others.map((k) => `<button type="button" class="btn small ghost" style="margin-top:10px" data-mpm="${k}">${x("see", { m: Number(k.slice(5)) })}</button>`).join(" ")}</div>
      ${strikes(D, m, "rep", nm.rep, ["F", "M", "K"], opened.has("rep"))}${strikes(D, m, "chk", nm.chk, ["P", "N"], opened.has("chk"))}${team(D, m, "yld", nm.yld, opened.has("yld"))}${team(D, m, "dlv", nm.dlv, opened.has("dlv"))}
      ${m.ap.length ? `<details class="card"><summary><span class="mp-nm">${x("apl")}</span><span class="mp-am">${m.ap.length}</span></summary><div class="mp-in">${m.ap.map((i) => item(i) + `<p>${x(i.r)}</p>`).join("")}</div></details>` : ""}
      ${m.oth.length ? `<details class="card"><summary><span class="mp-nm">${x("oth")}</span><span class="mp-am">${m.oth.length}</span></summary><div class="mp-in"><h4>${x("Q")}</h4>${m.oth.map((i) => item(i)).join("")}</div></details>` : ""}`;
    box.querySelectorAll("[data-mpm]").forEach((b) => (b.onclick = () => { M.month = b.dataset.mpm; M.paint(); }));
    box.querySelectorAll("[data-mpq]").forEach((b) => (b.onclick = () => { const d = box.querySelector(`details[data-k="${b.dataset.mpq}"]`); d.open = true; d.scrollIntoView({ block: "center" }); }));
    box.querySelectorAll("[data-mpap]").forEach((b) => (b.onclick = () => {
      const [k, n] = b.dataset.mpap.split(":"), i = m[k][Number(n)];
      MyStats.openAppeal(k === "rep" ? { d: i.d, job_id: i.job, wo: i.wo || i.lab, st: i.st, item: `${x(typ(i))}　${md(i.d)}　${i.wo || i.lab || ""}` } : { d: i.d, chk: true, wo: i.wo || null, item: `檢表落實　${Number(i.d.slice(5, 7))}/${Number(i.d.slice(8))}` });
    }));
  };

  // ---------- 我的看板那一行 ----------
  M.paintHome = async function () {
    const anchor = document.getElementById("homeFloor"); if (!anchor) return;
    let box = document.getElementById("mpHome");
    if (!box) { box = document.createElement("div"); box.id = "mpHome"; anchor.after(box); }
    const D = await M.load(), last = latest(D);
    if (!last) { box.innerHTML = ""; return; }
    css();
    const m = D.months[last], v = [["yld", "hy"], ["dlv", "hd"]].filter(([k]) => m[k].v != null).map(([k, t]) => x(t, { n: m[k].v })).join(window.LANG === "vi" ? ", " : "、");
    box.innerHTML = `<button type="button" class="card mp-line">${x("home")}${top(D, m)}<div class="mp-q">${tiles(D, m, true)}</div>${v && !m.final ? `<div class="mp-hn">${x("hn", { v })}</div>` : ""}</button>`;
    box.firstElementChild.onclick = () => { M.month = last; App.go("score"); };
  };

  // ---------- 每天第一次登入的提醒：在原本的缺失視窗加上「本月第幾次、目前幾點」；誤按、檢表也會提醒 ----------
  const keyOf = (i) => [i.t, i.d, i.job || i.wo || ""].join("|");
  M.popup = async function (first) {
    if (!App.ME || !first) return;
    const D = await M.load(), last = latest(D), pop = document.getElementById("msPopup"), list = document.getElementById("msPopupList"); if (!last || !pop || !list) return;
    const m = D.months[last], sk = "mp_seen_" + App.ME.id, seen = new Set(JSON.parse(localStorage.getItem(sk) || "[]"));
    const ago = (n) => fmtDate(new Date(Date.now() - n * 864e5));
    const fresh = m.rep.filter((i) => i.d >= ago(MyStats.POPUP_DAYS)).concat(m.chk.filter((i) => i.d >= ago(10))).filter((i) => !seen.has(keyOf(i)));   // 檢表登錄會晚幾天，往前多看一點
    const shown = !pop.classList.contains("hide"); if (!shown && !fresh.length) return;
    css();
    const extra = fresh.filter((i) => !shown || !["F", "L", "D"].includes(i.t)), hasC = fresh.some((i) => i.t === "P" || i.t === "N");
    const head = `<div class="mp"><div class="card mp-note">${m.rep.length ? `<div>${say(m.rep.length, "p", D.rule.rep)}</div>` : ""}${hasC ? `<div>${say(m.chk.length, "c", D.rule.chk)}</div>` : ""}<div style="margin-top:6px">${x("cur")}　<span style="white-space:nowrap"><b style="font-size:40px;line-height:1.1">${N(m.sum)}</b> ${x("pt")}</span></div></div>${extra.map((i) => `<h4>${x(typ(i))}</h4>${item(i)}`).join("")}</div>`;
    list.innerHTML = head + (shown ? list.innerHTML : "");
    pop.classList.remove("hide");
    const save = () => { try { localStorage.setItem(sk, JSON.stringify([...seen, ...fresh.map(keyOf)].slice(-300))); } catch (e) {} };
    if (shown) { const old = $("#btnMsClose").onclick; $("#btnMsClose").onclick = () => { save(); old(); }; }
    else { $("#btnMsClose").onclick = () => { save(); pop.classList.add("hide"); }; $("#btnMsMore").onclick = () => { $("#btnMsClose").click(); App.go("score"); }; }
  };

  const safe = (f) => Promise.resolve().then(f).catch((e) => console.warn("MyPts", e));   // 這一塊壞掉不影響報工
  const r0 = MyStats.render, h0 = Home.render, p0 = MyStats.dailyPopup;
  MyStats.render = async function () { safe(M.paint); return r0.apply(this, arguments); };
  Home.render = async function () { safe(M.paintHome); return h0.apply(this, arguments); };
  MyStats.dailyPopup = async function () {
    const first = App.ME && localStorage.getItem("ms_popup_day_" + App.ME.id) !== fmtDate(new Date());
    if (first) { const w = document.getElementById("msPopup"), l = document.getElementById("msPopupList"); if (w && l) { w.classList.add("hide"); l.innerHTML = ""; } }   // 共用平板換人登入：先清掉前一個人的提醒
    await p0.apply(this, arguments); return safe(() => M.popup(first));
  };
})();
