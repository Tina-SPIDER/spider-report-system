// 個人分數狀況 /SCORE：員工登入只看自己，主管看全部。只讀資料，不寫入。
// 資料：my_extra 的 kind='score'（電腦排程寫入）；還沒有時用 kind='mpoints'（我的績效同一份）。1 點＝1 元
// 誰看得到哪一列由資料庫規則（mx_select）擋，不是只靠這支程式
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), N = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
  const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KEYS = ["rep", "chk", "yld", "dlv"], COL = { rep: "#c8663a", chk: "#4f8f86", yld: "#5b7f9b", dlv: "#c28a1c" }, LIMIT = 3;
  let me = null, boss = false, people = [], RULE = null, months = [], month = "", who = null, sort = ["sum", 1], vi = false, loadedAt = 0;
  const L = (zh, v) => (vi && v ? v : zh);                        // 員工畫面中越雙語；主管畫面只有中文
  const T = {
    rep: ["報工紀錄", "Ghi báo công"], chk: ["檢表落實", "Ghi phiếu kiểm"], chkI: ["巡檢表繳交", "Nộp phiếu tuần kiểm"], yld: ["全廠良率", "Tỷ lệ đạt toàn xưởng"], dlv: ["全廠達交率", "Tỷ lệ giao đúng hạn"],
    F: ["沒有按結束", "Quên bấm Kết thúc", "下班前按「下班收工」，做完就按「結束」", "Trước khi về bấm 「下班收工」, làm xong bấm 「結束」"],
    L: ["午休沒有按暫停", "Nghỉ trưa quên bấm Tạm dừng", "午休前按「暫停」，回來再按「繼續」", "Trước giờ nghỉ trưa bấm 「暫停」, quay lại bấm 「繼續」"],
    D: ["晚餐沒有按暫停", "Ăn tối quên bấm Tạm dừng", "晚餐前按「暫停」，回來再按「繼續」", "Trước khi ăn tối bấm 「暫停」, quay lại bấm 「繼續」"],
    K: ["開始後馬上結束", "Bấm nhầm", "按「開始」前，先確認工單號碼和站別", "Trước khi bấm 「開始」, kiểm tra số đơn và công đoạn"],
    N: ["檢表沒有填", "Chưa ghi phiếu kiểm", "量完尺寸，當天寫在檢表上", "Đo xong, ghi vào phiếu kiểm ngay trong ngày"],
    P: ["巡檢表沒有交", "Chưa nộp phiếu tuần kiểm", "有出勤的日子，當天交巡檢表", "Ngày đi làm thì nộp phiếu tuần kiểm trong ngày"],
    pass: ["申訴通過或主管決定不算", "Không tính"], pend: ["申訴審核中，先不算", "Đang xét khiếu nại, tạm không tính"], back: ["退回上一站，不算", "Trả về công đoạn trước, không tính"], ask: ["待主管確認，先不算", "Chờ quản lý xác nhận, tạm không tính"],
  };
  const tx = (k, i = 0) => { const a = T[k] || [k]; return L(a[i], a[i + 1]); };
  const nameOf = (k, m) => tx(k === "chk" && m && m.insp ? "chkI" : k);
  const mon = (m) => `${Number(m.slice(5))} 月`, md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "");
  const maxOf = (k) => (Array.isArray(RULE[k]) ? RULE[k][0][1] : RULE[k]);
  const baseOf = (m) => m.base || RULE.max, scale = (m) => baseOf(m) / RULE.max, pm = (m, k) => maxOf(k) * scale(m);
  const next = (m, k) => { const v = m[k].v; if (v == null) return null; const now = (RULE[k].find(([a]) => v > a) || [0, 0])[1], up = RULE[k].filter(([, p]) => p > now).pop(); return up ? { at: up[0], gap: Math.max(0.01, Math.ceil((up[0] - v) * 100 - 1e-6) / 100), more: (up[1] - now) * scale(m) } : null; };
  const state = (m, k) => (m.final ? L("已確認", "Đã xác nhận") : k === months[0] ? L("目前預估", "Tạm tính") : L("待主管確認", "Chờ xác nhận"));
  // 跟上個月比：▲ 上升／▼ 下降（用畫面上看到的數字相減，才對得起來）
  const cmp = (now, old, words, fmt) => { const d = Math.round((now - old) * 100) / 100; if (!Number.isFinite(d)) return ""; return `<em class="${d > 0 ? "up" : d < 0 ? "dn" : "eq"}">${d > 0 ? `▲ ${words[0]} ` : d < 0 ? `▼ ${words[1]} ` : words[2]}${d ? fmt(Math.abs(d)) : ""}</em>`; };
  const PC = ["上升", "下降", "一樣"], YN = ["多", "少", "一樣"], asPc = (d) => d + "%", asYen = (d) => N(d) + " 元";
  const rowsOf = (k) => people.filter((p) => p.months[k]).map((p) => ({ ...p, m: p.months[k] }));
  const yen = L.bind(null, "元", "tệ");

  // 一筆異常的寫法（個人頁和主管彈出視窗共用）
  const info = (i) => (i.t === "P" ? L("當天有出勤，沒有巡檢紀錄", "Có đi làm nhưng không có phiếu tuần kiểm") : [i.wo || i.lab, i.c, i.p, i.q ? `${i.q} ${L("支", "cái")}` : "", i.st && i.st !== i.lab ? i.st : "", i.s ? `${i.s}～${i.ed && i.ed !== i.d ? md(i.ed) + " " : ""}${i.e || ""}` : "", i.x].filter(Boolean).map(E).join("　"));
  const item = (i, tail) => `<div class="it"><span class="d num">${md(i.d)}</span><div><strong>${tx(i.t)}</strong><div>${info(i)}</div></div>${tail || ""}</div>`;

  // ---------- 員工：自己的一頁 ----------
  function emp(p) {
    const m = p.months[month], base = baseOf(m), fin = m.final, u = yen(), pk = months[months.indexOf(month) + 1], old = pk && p.months[pk];
    $("ttl").textContent = L("個人分數狀況", "Điểm cá nhân"); $("hr").innerHTML = `${E(p.name)}<small>${L(`${Number(month.slice(0, 4))} 年 ${mon(month)}`, `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`)}　${state(m, month)}</small>`;
    const say = (k) => { const n = m[k].length, a = N(pm(m, k));
      if (n >= LIMIT) return fin ? L("這個月沒有拿到", "Tháng này không nhận được") : L("這個月沒有拿到，下個月重新開始", "Tháng này không nhận được, tháng sau tính lại từ đầu");
      if (!n) return L("這個月沒有異常", "Tháng này không có lỗi"); if (fin) return L("這個月有拿到", "Tháng này đã nhận");
      return n === 1 ? L(`${a} 元還在，滿 3 次才會取消`, `Vẫn còn ${a} tệ, đủ 3 lần mới bị hủy`) : L(`${a} 元還在，再 1 次就會取消`, `Vẫn còn ${a} tệ, thêm 1 lần nữa sẽ bị hủy`); };
    const tile = (k) => { const own = k === "rep" || k === "chk", n = own && m[k].length, up = !own && !fin && next(m, k), none = m.pt[k] == null;
      return `<div class="t" style="--c:${COL[k]}"><b>${nameOf(k, m)}</b><div class="m num">${none ? "—" : N(m.pt[k])}<small> ／ ${N(pm(m, k))} ${u}</small></div>` + (own
        ? `<div class="dots">${[0, 1, 2].map((i) => `<i class="${i < n ? "f" : ""}"></i>`).join("")}<span>${L(`${n} 次異常`, `${n} lần lỗi`)}</span></div><p>${say(k)}</p>`
        : `<p class="num pc">${none ? L("還沒有資料", "Chưa có dữ liệu") : m[k].v + "%"}</p><p>${none ? "" : fin ? L("月底確認的數字", "Số đã xác nhận") : up ? L(`超過 ${up.at}% 會變成 ${N(m.pt[k] + up.more)} 元`, `Trên ${up.at}% sẽ thành ${N(m.pt[k] + up.more)} tệ`) : L("已經是最高金額", "Đã đạt mức cao nhất")}</p>`) + "</div>"; };
    const list = [...m.rep, ...m.chk].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)), ap = m.ap || [], tips = [];
    const how = (k) => [...new Set(m[k].map((i) => tx(i.t, 2)))].map(E).join(L("；", "; ")) + L("。", ".");
    for (const k of ["rep", "chk"]) if (m[k].length === 2) tips.push([L(`再留意一下${nameOf(k, m)}`, `Chú ý thêm: ${nameOf(k, m)}`), L(`${N(pm(m, k))} 元還在。`, `Vẫn còn ${N(pm(m, k))} tệ. `) + how(k)]);
    for (const k of ["yld", "dlv"]) { const up = next(m, k); if (up) tips.push([L(`${nameOf(k)}超過 ${up.at}%，每人多 ${N(up.more)} 元`, `${nameOf(k)} trên ${up.at}%: mỗi người thêm ${N(up.more)} tệ`), L(`現在 ${m[k].v}%，還差 ${up.gap}%。全廠一起算。`, `Hiện tại ${m[k].v}%, còn thiếu ${up.gap}%. Tính chung toàn xưởng.`)]); }
    for (const k of ["rep", "chk"]) if (m[k].length >= LIMIT) tips.push([L(`下個月${nameOf(k, m)}重新開始`, `Tháng sau ${nameOf(k, m)} tính lại từ đầu`), how(k)]);
    if (!tips.length) tips.push([L("四項都拿到了", "Đã nhận đủ 4 mục"), L("照現在這樣做就可以。", "Cứ tiếp tục như hiện tại.")]);
    $("app").innerHTML = `${boss ? `<div class="tools"><button type="button" class="btn" data-back>回總表</button></div>` : ""}${monthBar(p.months)}
      <div class="hero"><div class="hero-t"><div><p>${fin ? L(`${mon(month)}領到`, `Tháng ${Number(month.slice(5))} đã nhận`) : month === months[0] ? L("這個月目前可以領", "Tháng này hiện có thể nhận") : L(`${mon(month)}預估可以領`, `Tháng ${Number(month.slice(5))} dự kiến nhận`)}</p><div class="big num">${N(m.sum)}<i>${u}</i></div>${old ? `<p class="num">${L(`比 ${mon(pk)} `, `So với tháng ${Number(pk.slice(5))}: `)}${cmp(m.sum, old.sum, [L("多", "tăng"), L("少", "giảm"), L("一樣", "như nhau")], (d) => `${N(d)} ${u}`)}<small>　${L(`${mon(pk)} ${N(old.sum)} 元`, `(tháng ${Number(pk.slice(5))}: ${N(old.sum)} tệ)`)}</small></p>` : ""}</div>
        <div class="gap num">${m.sum < base ? `${fin ? L("少", "Thiếu") : L("還差", "Còn thiếu")} ${N(base - m.sum)} ${u}` : L("全部拿到了", "Đã nhận đủ")}<small>${base < RULE.max ? L("這個月底金", "Mức tháng này") : L("每個月最多", "Tối đa mỗi tháng")} ${N(base)} ${u}</small></div></div>
        <div class="bar" role="img" aria-label="${KEYS.map((k) => `${nameOf(k, m)} ${N(m.pt[k])} ${u}`).join("、")}">${KEYS.map((k) => `<span style="--c:${COL[k]};flex:${maxOf(k)}"><i style="width:${((m.pt[k] || 0) / pm(m, k)) * 100}%"></i></span>`).join("")}</div></div>
      <div class="four">${KEYS.map(tile).join("")}</div>
      <div class="two"><div><h2>${L(`${mon(month)}的異常紀錄　${list.length} 筆`, `Các lỗi trong tháng ${Number(month.slice(5))}: ${list.length}`)}</h2>
        ${list.length && !fin && !boss ? `<div class="tip ask"><span><b>${L("覺得哪一筆不對？", "Thấy mục nào không đúng?")}</b>${L("到 APP 的「我的績效」，找到那一筆按申訴。", "Vào APP, mục 「我的績效」, tìm mục đó và bấm khiếu nại.")}</span><a class="btn main" href="/">${L("去 APP 申訴", "Mở APP")}</a></div>` : ""}
        ${list.map((i) => item(i)).join("") || `<div class="tip"><b>${L("這個月沒有異常", "Tháng này không có lỗi")}</b></div>`}
        ${ap.length ? `<h2>${L(`不算異常的紀錄　${ap.length} 筆`, `Các mục không tính lỗi: ${ap.length}`)}</h2>${ap.map((i) => item(i, `<span>${tx(i.r)}</span>`)).join("")}` : ""}</div>
      <div>${fin ? `<h2>${L("說明", "Ghi chú")}</h2><div class="tip"><b>${L("這個月已經確認", "Tháng này đã xác nhận")}</b>${L("金額不會再變動。", "Số tiền sẽ không thay đổi nữa.")}</div>` : `<h2>${L("怎麼多領一點", "Làm sao để nhận thêm")}</h2>${tips.map(([a, b]) => `<div class="tip"><b>${a}</b>${b}</div>`).join("")}`}</div></div>
      ${fin ? "" : `<p class="stamp">${m.asof ? L(`資料到 ${md(m.asof)}。`, `Dữ liệu đến ${md(m.asof)}. `) : ""}${L("這是預估金額，月底主管確認後才是正式金額；客戶抱怨和報廢也會影響良率。", "Đây là số tạm tính, cuối tháng quản lý xác nhận mới là số chính thức.")}</p>`}`;
  }

  // ---------- 主管：四個指標 → 每個人的明細 ＋ 右邊的管理行動區 ----------
  const sum = (ps, f) => ps.reduce((a, p) => a + (f(p) || 0), 0);
  const TY = [["用餐沒暫停", "用餐<br>沒暫停", "rep", "LD"], ["沒按結束", "沒按<br>結束", "rep", "F"], ["馬上結束", "馬上<br>結束", "rep", "K"], ["檢表／巡檢表", "檢表／<br>巡檢表", "chk", "NP"]];
  const cntOf = (xs) => TY.map(([, , k, t]) => sum(xs, (p) => p.m[k].filter((i) => t.includes(i.t)).length));
  const nm = (p) => `<button type="button" class="nm" data-pop="${p.id}">${E(p.name)}</button>`;
  // 四個指標：配合度＝做對的次數 ÷ 應該做的次數；達標＝異常沒有滿 3 次
  function four(ps) {
    const m0 = ps[0].m, c = m0.cnt, pct = (a, b) => (c && b ? Math.round((a / b) * 1000) / 10 : null), n = (t) => sum(ps, (p) => p.m.chk.filter((i) => i.t === t).length);
    const R = c && sum(ps, (p) => p.m.cnt.rep), D = c && sum(ps, (p) => p.m.cnt.day), ok = (k) => [ps.filter((p) => p.m[k].length < LIMIT).length, ps.length];
    return { chk: { t: "檢表配合度", v: c ? pct(c.chk - n("N") + D - n("P"), c.chk + D) : null, ok: ok("chk") }, rep: { t: "報工配合度", v: c ? pct(R - sum(ps, (p) => p.m.rep.length), R) : null, ok: ok("rep") }, yld: { t: "良率", v: m0.yld.v }, dlv: { t: "達交率", v: m0.dlv.v } };
  }
  function table() {
    $("ttl").textContent = "個人分數總表";
    const ps = rowsOf(month), m0 = ps[0].m, fin = m0.final, total = sum(ps, (p) => p.m.sum), pk = months[months.indexOf(month) + 1], last = pk ? rowsOf(pk) : null, prev = (p) => last && last.find((o) => o.id === p.id);
    $("hr").innerHTML = `${E(me.name)}<small>${Number(month.slice(0, 4))} 年 ${mon(month)}　${state(m0, month)}</small>`;
    const full = ps.find((p) => baseOf(p.m) === RULE.max) || ps[0], f = four(ps), g = last && four(last), diffRule = last && (m0.dlv.by || "") !== (last[0].m.dlv.by || "");
    const card = (k) => { const x = f[k], o = g && g[k].v;
      return `<div style="--c:${COL[k]}"><span>${x.t}</span><b>${x.v == null ? "—" : x.v + "%"}</b><p>${x.ok ? `<strong>${x.ok[0]}／${x.ok[1]} 人達標</strong>` : `<strong>全廠一起算</strong>`}${o == null || x.v == null ? "" : k === "dlv" && diffRule ? `<small><span>${mon(pk)} ${o}%</span> <span>算法不同</span></small>` : `<small>${cmp(x.v, o, ["進步", "退步", "一樣"], asPc)} <span>${mon(pk)} ${o}%</span></small>`}</p></div>`; };

    // 管理行動區
    const near = ps.flatMap((p) => ["rep", "chk"].filter((k) => p.m[k].length === LIMIT - 1).map((k) => [p, k])), box = (t, sub, body) => `<section><h2>${t}<small>${sub}</small></h2>${body}</section>`;
    const a1 = fin ? box("搶救名單", "再 1 次就沒獎金", `<p class="no">這個月已經確認，不用再提醒</p>`) : box("搶救名單", "再 1 次就沒獎金", near.length ? near.map(([p, k]) => `<div class="sv">${nm(p)}<span>${k === "rep" ? "報工" : "檢表"}已經 2 次：${[...new Set(p.m[k].map((i) => tx(i.t)))].map(E).join("、")}</span><b>保住 ${N(pm(p.m, k))} 元</b></div>`).join("") : `<p class="no">現在沒有人在邊緣</p>`);
    const all = cntOf(ps), was = last && cntOf(last), tot = all.reduce((a, b) => a + b, 0), third = all.slice().sort((a, b) => b - a)[2], top = TY.map(([t], i) => ({ t, n: all[i], o: was && was[i] })).filter((x) => x.n && x.n >= third).sort((a, b) => b.n - a.n);
    const a2 = box("異常原因 Top 3", `全廠共 ${tot} 次`, top.map((x) => `<div class="tp"><i>${1 + top.filter((y) => y.n > x.n).length}</i><b>${x.t}</b><span class="tb"><u style="width:${(x.n / top[0].n) * 100}%"></u></span><b class="num">${x.n} 次</b><small>占 ${Math.round((x.n / tot) * 100)}%${x.o == null ? "" : `　${cmp(x.n, x.o, YN, (d) => d + " 次").replace('class="up"', 'class="X"').replace('class="dn"', 'class="up"').replace('class="X"', 'class="dn"')}`}</small></div>`).join("") || `<p class="no">這個月沒有異常</p>`);
    // 進步用「異常少幾次」排，不用金額：底金和全廠達交率變動會讓金額失真
    const errs = (p) => p.m.rep.length + p.m.chk.length, good = ps.filter((p) => p.m.rep.length < LIMIT && p.m.chk.length < LIMIT).sort((a, b) => errs(a) - errs(b)), better = last ? ps.map((p) => { const q = prev(p); return q ? [p, errs(q), errs(p)] : null; }).filter((x) => x && x[1] > x[2]).sort((a, b) => b[1] - b[2] - (a[1] - a[2])).slice(0, 3) : [];
    const a3 = box("本月亮點", "可以公開表揚", `<h3>報工和檢表都拿滿</h3><p class="gd">${good.map(nm).join("") || "這個月沒有"}</p>${better.length ? `<h3>比 ${mon(pk)}進步最多</h3>${better.map(([p, a, b]) => `<div class="bt">${nm(p)}<span class="num">異常 ${a} 次 → <b>${b} 次</b></span></div>`).join("")}` : ""}`);

    // 明細表
    const money = (p, k) => `<td data-l="${{ rep: "報工", chk: "檢表", yld: "良率", dlv: "達交率" }[k]}" class="num${p.m.pt[k] ? "" : " zero"}">${N(p.m.pt[k])}</td>`;
    const val = { name: (p) => p.i, rep: (p) => -p.m.rep.length, chk: (p) => -p.m.chk.length, yld: (p) => p.m.pt.yld || 0, dlv: (p) => p.m.pt.dlv || 0, sum: (p) => p.m.sum, dif: (p) => (prev(p) ? p.m.sum - prev(p).m.sum : 0) }[sort[0]];
    const H = [["name", "姓名"], ...TY.map(([, h]) => ["", h]), ["rep", "報工"], ["chk", "檢表"], ["yld", "良率"], ["dlv", "達交率"], ["sum", fin ? "領到" : "目前可領"], ...(last ? [["dif", `較 ${mon(pk)}`]] : [])], ar = (k) => (sort[0] === k ? (sort[1] > 0 ? " ▲" : " ▼") : "");
    const rows = ps.slice().sort((a, b) => (val(a) - val(b)) * sort[1] || a.i - b.i), odd = (xs, t) => xs.filter((p) => baseOf(p.m) < RULE.max).map((p) => `${t}${E(p.name)}底金 ${N(baseOf(p.m))} 元，其他人 ${N(RULE.max)} 元。`).join("");
    $("app").innerHTML = `${monthBar(Object.fromEntries(months.map((k) => [k, rowsOf(k)[0].m])))}
      <div class="kp num">${["chk", "rep", "yld", "dlv"].map(card).join("")}</div>
      <div class="body"><table><thead><tr class="gp"><th></th><th colspan="4">異常次數</th><th colspan="4">四項獎金（元）</th><th colspan="${last ? 2 : 1}"></th></tr>
        <tr>${H.map(([k, t]) => (k ? `<th aria-sort="${sort[0] === k ? (sort[1] > 0 ? "ascending" : "descending") : "none"}"><button type="button" data-s="${k}">${t}${ar(k)}</button></th>` : `<th class="h">${t}</th>`)).join("")}</tr></thead>
      <tbody>${rows.map((p) => `<tr data-pop="${p.id}"><td>${nm(p)}</td>${cntOf([p]).map((n, i) => `<td data-l="${TY[i][0]}" class="ht num"><i class="l${n > 4 ? 3 : n > 2 ? 2 : n ? 1 : 0}">${n}</i></td>`).join("")}${KEYS.map((k) => money(p, k)).join("")}<td data-l="" class="num sumc">${N(p.m.sum)}</td>${last ? `<td data-l="較 ${mon(pk)}" class="num ch">${prev(p) ? cmp(p.m.sum, prev(p).m.sum, YN, N) : "—"}</td>` : ""}</tr>`).join("")}
        <tr class="tot"><td>合計</td>${all.map((n, i) => `<td data-l="${TY[i][0]}" class="ht num">${n}</td>`).join("")}${KEYS.map((k) => `<td data-l="${{ rep: "報工", chk: "檢表", yld: "良率", dlv: "達交率" }[k]}" class="num">${N(sum(ps, (p) => p.m.pt[k]))}</td>`).join("")}<td data-l="" class="num sumc">${N(total)}</td>${last ? `<td data-l="較 ${mon(pk)}" class="num ch">${cmp(total, sum(last, (p) => p.m.sum), YN, N)}</td>` : ""}</tr></tbody></table>
      <div class="act">${a1}${a2}${a3}</div></div>
      <p class="stamp">點姓名看異常明細。達標是異常沒有滿 3 次。${odd(ps, "這個月")}${last ? odd(last, mon(pk)) : ""}${fin ? "金額已經確認。" : `${m0.asof ? `資料到 ${md(m0.asof)}，` : ""}月底確認後才是正式金額。`}</p>`;
  }
  // 點姓名：跳出那個人的異常明細
  function pop(id) {
    const p = people.find((x) => x.id === id), m = p && p.months[month]; if (!m) return;
    const list = [...m.rep, ...m.chk].sort((a, b) => (a.d < b.d ? 1 : -1)), d = $("pop");
    d.innerHTML = `<div class="ph"><h2>${E(p.name)}<small>${mon(month)}　${N(m.sum)} 元　異常 ${list.length} 次</small></h2><button type="button" class="btn" data-x>關閉</button></div><div class="pl">${list.map((i) => item(i)).join("") || `<div class="tip"><b>這個月沒有異常</b></div>`}</div><button type="button" class="btn" data-p="${p.id}">看個人完整頁</button>`;
    d.showModal();
  }
  const monthBar = (ms) => { const ks = months.filter((k) => ms[k]); return `<div class="tools">${ks.map((k) => `<button type="button" class="btn" data-m="${k}" aria-pressed="${k === month}">${L(mon(k), "Tháng " + Number(k.slice(5)))}　${state(ms[k], k)}</button>`).join("")}</div>`; };

  // 主管總表：電腦上整頁縮放到剛好一個畫面（橫式）；手機維持往下捲。列印時配合 A4 橫式
  function fit(w = innerWidth, h = innerHeight, print) {
    const b = document.body, on = boss && !who && !$("app").hidden && w >= 800;
    b.classList.toggle("one", on); b.style.zoom = b.style.height = b.style.width = ""; if (!on) return;
    for (let H = 860, i = 0; i < 4; i++) {   // 內容放不下就再縮一點，人數變多也不會疊到
      const z = Math.min(w / 1600, h / H), tall = Math.min(h / z, Math.max(H, 1100)); b.style.zoom = z; b.style.height = tall + "px"; if (print) b.style.width = w / z + "px";
      const x = document.querySelector(".body"), over = x ? x.scrollHeight - x.clientHeight : 0; if (over <= 1) break; H = tall + over + 4;
    }
  }
  addEventListener("resize", () => fit()); addEventListener("beforeprint", () => fit(1062, 730, true)); addEventListener("afterprint", () => fit());

  function paint() { const p = who && people.find((x) => x.id === who); if (p) { if (!p.months[month]) month = months.find((k) => p.months[k]); emp(p); } else table(); fit(); }
  $("app").onclick = (e) => {
    const g = (s) => e.target.closest(s), m = g("[data-m]"), s = g("[data-s]"), p = g("[data-pop]");
    if (m) { month = m.dataset.m; paint(); } else if (g("[data-back]")) { who = null; paint(); scrollTo(0, 0); }
    else if (s) { sort = [s.dataset.s, sort[0] === s.dataset.s ? -sort[1] : 1]; paint(); } else if (p && boss) pop(p.dataset.pop);
  };
  $("pop").onclick = (e) => { const d = $("pop"), p = e.target.closest("[data-p]"); if (p) { d.close(); who = p.dataset.p; paint(); scrollTo(0, 0); } else if (e.target === d || e.target.closest("[data-x]")) d.close(); };

  // ---------- 登入與讀資料 ----------
  const show = (id) => { for (const x of ["login", "msg", "app"]) $(x).hidden = x !== id; $("logout").hidden = id === "login"; if (id !== "app") { fit(); $("ttl").textContent = "個人分數狀況"; $("hr").textContent = ""; } };
  const msg = (t) => { show("msg"); $("msg").textContent = t; };
  async function load(uid) {
    const { data: es, error: e1 } = await sb.from("employees").select("id,name,role,lang,active").eq("id", uid); if (e1) throw e1;
    me = (es || [])[0]; if (!me || me.active === false) return msg("這個帳號不能使用，請找主管確認。");
    const { data: can, error: e2 } = await sb.rpc("has_perm", { p_key: "b_score", p_mode: "v" }); if (e2) throw e2;
    boss = can === true;                                            // 權限設定的「個人分數」：勾了看全部人，沒勾只看自己
    vi = !boss && me.lang === "vi"; document.documentElement.lang = vi ? "vi" : "zh-Hant"; $("logout").textContent = L("登出", "Đăng xuất");
    let q = sb.from("my_extra").select("employee_id,kind,data").in("kind", ["score", "mpoints"]); if (!boss) q = q.eq("employee_id", uid);
    const [{ data, error }, names] = await Promise.all([q, boss ? sb.from("employees").select("id,name").order("id") : { data: [me] }]); if (error || names.error) throw error || names.error;
    const best = {}; for (const r of data || []) if (!best[r.employee_id] || r.kind === "score") best[r.employee_id] = r.data;
    people = (names.data || []).filter((e) => best[e.id] && Object.keys(best[e.id].months || {}).length).map((e, i) => ({ i, id: e.id, name: e.name, months: best[e.id].months }));
    loadedAt = Date.now();
    if (!people.length) return msg(L("這個月還沒有您的分數資料。", "Chưa có dữ liệu điểm của bạn."));
    RULE = best[people[0].id].rule; months = [...new Set(people.flatMap((p) => Object.keys(p.months)))].sort().reverse(); if (!months.includes(month)) month = months[0];
    if (!boss) who = me.id;
    show("app"); paint();
  }
  async function start() {
    const { data: { session } } = await sb.auth.getSession(); if (!session) { people = []; show("login"); return; }
    if (!people.length) msg("讀取中…");
    try { await load(session.user.id); } catch (e) { console.warn(e); if (!people.length) msg("讀不到資料，請檢查網路後重新整理。"); }
  }
  $("logout").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $("login").onsubmit = async (e) => {
    e.preventDefault(); const acc = $("acc").value.trim().toLowerCase(), pw = $("pw").value; if (!acc || !pw) { $("loginMsg").textContent = "請輸入帳號和密碼 / Nhập tài khoản và mật khẩu"; return; }
    const b = $("login").querySelector("button"); b.disabled = true; $("loginMsg").textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: `${acc}@report.local`, password: pw }); b.disabled = false; $("pw").value = "";
    if (error) { $("loginMsg").textContent = /fetch|network/i.test(error.message) ? "連不上網路，請再試一次" : "帳號或密碼不對 / Sai tài khoản hoặc mật khẩu"; return; }
    start();
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && loadedAt && Date.now() - loadedAt > 30 * 60e3) start(); });   // 放著超過半小時再回來，重讀一次
  start();
})();
