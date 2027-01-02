// ============================================================
//  我的點數（總累積／已出貨依月份／未出貨）＋ 登入提醒：最近沒做好的事
//  資料來自 my_points / my_issues，由電腦排程每小時寫入（push_app_stats.mjs）
// ============================================================
window.MyStats = { month: "all" };

const msEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const msNum = (n) => Math.round(Number(n) || 0).toLocaleString();

// 看幾天內的缺失（今天不算；週一要看得到上週五，所以抓 4 天）
MyStats.POPUP_DAYS = 4;
MyStats.LIST_DAYS = 31;

MyStats.dayOffset = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fmtDate(d); };

// 前站未自主檢（v126）：下一站開工前回答「沒有」→ 記在前一站那個人身上。不扣點，只列進缺失。
// 表還沒建（SQL 沒跑）或查不到就回空的，不影響原本的缺失清單。
MyStats.SC_KIND = "前站未自主檢";
MyStats.selfcheckIssues = async function (days) {
  try {
    const { data, error } = await sb.from("selfcheck_rejects").select("*").eq("prev_employee_id", App.ME.id).is("voided_at", null)
      .gte("created_at", MyStats.dayOffset(days) + "T00:00:00").order("created_at", { ascending: false });
    if (error) return [];
    return (data || []).map((r) => ({
      key: "sc||" + r.id, employee_id: r.prev_employee_id, work_date: fmtDate(new Date(r.created_at)), kind: MyStats.SC_KIND, nopts: true,
      work_order_no: r.work_order_no, station: (r.prev_seq ? r.prev_seq + " " : "") + r.prev_station, machine: "",
      detail: t("ms_sc_detail", { st: (r.route_seq ? r.route_seq + " " : "") + r.station }),
    }));
  } catch (e) { return []; }
};
MyStats.mergeIssues = (a, b) => (a || []).concat(b || []).sort((x, y) => String(y.work_date).localeCompare(String(x.work_date)));

// ---------- 我的績效頁 ----------
MyStats.render = async function () {
  const box = $("#myPtsBox");
  if (!box || !App.ME) return;
  const [{ data: pts, error }, { data: iss0 }, scIss] = await Promise.all([
    App.POINTS ? sb.from("my_points").select("bucket,points,detail,synced_at").eq("employee_id", App.ME.id) : { data: [], error: null },
    sb.from("my_issues").select("*").eq("employee_id", App.ME.id)
      .gte("work_date", MyStats.dayOffset(MyStats.LIST_DAYS)).order("work_date", { ascending: false }),
    MyStats.selfcheckIssues(MyStats.LIST_DAYS),
  ]);
  const iss = MyStats.mergeIssues(iss0, scIss);
  if (error) { box.innerHTML = `<p class="muted">${t("ms_not_ready")}</p>`; $("#myIssueBox").innerHTML = ""; return; }

  const rows = pts || [];
  const unshipped = Number((rows.find((r) => r.bucket === "unshipped") || {}).points) || 0;
  const months = rows.filter((r) => r.bucket !== "unshipped").sort((a, b) => a.bucket.localeCompare(b.bucket));
  const shippedAll = months.reduce((s, r) => s + Number(r.points || 0), 0);
  if (MyStats.month !== "all" && !months.some((r) => r.bucket === MyStats.month)) MyStats.month = "all";
  const shownShip = MyStats.month === "all" ? shippedAll : Number(months.find((r) => r.bucket === MyStats.month).points) || 0;
  const synced = rows.reduce((m, r) => (r.synced_at > m ? r.synced_at : m), "");

  const chips = [["all", t("ms_all")], ...months.map((r) => [r.bucket, r.bucket.replace("-", "/")])]
    .map(([k, label]) => `<button class="chip ${MyStats.month === k ? "on" : ""}" data-m="${k}">${label}</button>`).join("");

  const shipRows = MyStats.month === "all" ? months : months.filter((r) => r.bucket === MyStats.month);
  const flowRow = rows.find((r) => r.bucket === "unshipped");
  const sumD = (list) => list.reduce((acc, r) => { const d = r.detail; if (d) Object.keys(d).forEach((k) => { if (k === "items") acc.items = (acc.items || []).concat(d.items || []); else acc[k] = (acc[k] || 0) + Number(d[k] || 0); }); return acc; }, {});
  box.innerHTML = !App.POINTS ? "" : `
    <div class="ms-total"><div class="lbl">${t("ms_total")}</div><div class="num">${msNum(shippedAll + unshipped)}</div></div>
    ${months.length ? `<div class="ms-chips"><span class="muted" style="align-self:center">${t("ms_ship_month")}</span>${chips}</div>` : ""}
    <div class="ms-cards">
      ${MyStats.cardHtml(t("ms_shipped"), shownShip, sumD(shipRows), "c2")}
      ${MyStats.cardHtml(t("ms_unshipped"), unshipped, sumD(flowRow ? [flowRow] : []), "c3")}
    </div>
    <p class="muted" style="margin:10px 0 0;font-size:13px">${t("ms_note")}${synced ? `　${t("ms_updated")} ${fmtDate(synced)} ${fmtTime(synced)}` : ""}</p>`;
  $$("#myPtsBox .chip").forEach((b) => { b.onclick = () => { MyStats.month = b.dataset.m; MyStats.render(); }; });
  try { MyStats.decorate(box, rows, iss || []); } catch (e) { console.warn("MyStats.decorate", e); }   // 新圖表（評分／折線／圓餅／缺失週）

  // 近期缺失
  const list = iss || [];
  $("#myIssueBox").innerHTML = list.length
    ? MyStats.issueHtml(list)
    : `<p class="muted">${t("ms_no_issue")}</p>`;
};

// 原本預計 → 實領的帳（已出貨依所選月份、未出貨）
MyStats.LEDGER = [["orig", "ms_l_orig", ""], ["lossSelf", "ms_l_self", "-"], ["lossNight", "ms_l_night", "-"], ["lossRework", "ms_l_rework", "-"],
  ["lossTeam", "ms_l_team", "-"], ["lead", "ms_l_lead", "+"], ["adj", "ms_l_adj", "+"], ["real", "ms_l_real", "="]];
// 一張卡：大數字 + 自己的帳（原始 → 扣 → 加 → 實領）
MyStats.cardHtml = function (title, points, D, cls) {
  const items = D.items || [];
  const body = MyStats.LEDGER.filter(([k]) => k === "orig" || k === "real" || D[k]).map(([k, label, sign]) => {
    const v = Math.round(D[k] || 0);
    const c = k === "real" ? "ms-sum" : sign === "-" ? "ms-minus" : sign === "+" ? "ms-plus" : "";
    const shown = sign === "-" ? "－" + msNum(v) : sign === "+" ? "＋" + msNum(v) : msNum(v);
    const mine = items.filter((i) => i.k === (k.replace("loss", "").toLowerCase())).sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
    if (!mine.length) return `<div class="ms-row ${c}"><span>${t(label)}</span><b>${shown}</b></div>`;
    const detail = mine.map((i) => `<div class="ms-item"><div><b>${msEsc(i.wo)}</b> ${msEsc(sysText(i.st))} <span class="muted">${msEsc(i.c)}</span></div>
      <div class="muted">${i.d ? msEsc(i.d) + "　" : ""}${msEsc(sysText(i.why))}</div><div class="ms-amt">${(sign === "-" ? -Math.abs(i.a) : i.a) > 0 ? "＋" : "－"}${msNum(Math.abs(i.a))}</div></div>`).join("");
    return `<div class="ms-row ${c} tap" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('hide')"><span>${t(label)} <small class="muted">${mine.length} ${t("ms_n")} ▾</small></span><b>${shown}</b></div><div class="ms-items hide">${detail}</div>`;
  }).join("");
  return `<div class="ms-card ${cls}"><div class="num">${msNum(points)}</div><div class="lbl">${title}</div>${D.orig || D.real ? `<div class="ms-rows">${body}</div><p class="muted" style="font-size:12px;margin:8px 0 0">${t("ms_tap")}</p>` : ""}</div>`;
};

// 缺失清單（依日期分組）
MyStats.issueHtml = function (list) {
  const byDay = {};
  list.forEach((r) => (byDay[r.work_date] = byDay[r.work_date] || []).push(r));
  return Object.keys(byDay).sort().reverse().map((d) => {
    const items = byDay[d].sort((a, b) => (a.kind === "完成度未填") - (b.kind === "完成度未填")).map((r) => {
      const soft = r.kind === "完成度未填";
      const where = [r.work_order_no, stName(r.station), r.machine].filter(Boolean).map(msEsc).join(" · ");
      return `<div class="job-card ${soft ? "paused" : "over"}">
        <div class="job-head"><strong>${msEsc(MyStats.kindName(r.kind))}</strong><span class="badge ${soft ? "warn" : "err"}">${soft ? t("ms_remind") : r.nopts ? t("ms_flaw") : t("ms_penalty")}</span></div>
        <div class="job-sub">${where}</div>
        <div class="job-sub">${msEsc(sysText(r.detail))}</div></div>`;
    }).join("");
    return `<h4 style="margin:12px 0 6px">${d} ${t("wd" + new Date(d + "T00:00:00").getDay())}</h4>${items}`;
  }).join("");
};

MyStats.kindName = (k) => ({
  "忘記按結束": t("ms_k_forgot"), "午休沒按暫停": t("ms_k_lunch"), "晚餐沒按暫停": t("ms_k_dinner"),
  "未完成報工": t("ms_k_unfinished"), "完成度未填": t("ms_k_progress"), "前站未自主檢": t("ms_k_selfcheck"),
}[k] || k);

// ---------- 每天第一次登入：跳出最近沒做好的事 ----------
// 每筆缺失只提醒一次（記在這支瀏覽器裡），沒有新的就不打擾
MyStats.dailyPopup = async function () {
  try {
    if (!App.ME) return;
    const todayKey = "ms_popup_day_" + App.ME.id;
    const seenKey = "ms_seen_" + App.ME.id;
    if (localStorage.getItem(todayKey) === fmtDate(new Date())) return;
    const { data: d0, error } = await sb.from("my_issues").select("*").eq("employee_id", App.ME.id)
      .gte("work_date", MyStats.dayOffset(MyStats.POPUP_DAYS)).order("work_date", { ascending: false });
    if (error) return;
    const data = MyStats.mergeIssues(d0, await MyStats.selfcheckIssues(MyStats.POPUP_DAYS));
    localStorage.setItem(todayKey, fmtDate(new Date()));
    const seen = new Set(JSON.parse(localStorage.getItem(seenKey) || "[]"));
    const fresh = (data || []).filter((r) => !seen.has(r.key));
    if (!fresh.length) return;
    $("#msPopupList").innerHTML = MyStats.issueHtml(fresh);
    $("#msPopup").classList.remove("hide");
    $("#btnMsClose").onclick = () => {
      $("#msPopup").classList.add("hide");
      const keep = [...seen, ...fresh.map((r) => r.key)].slice(-300);
      try { localStorage.setItem(seenKey, JSON.stringify(keep)); } catch (e) {}
    };
    $("#btnMsMore").onclick = () => { $("#btnMsClose").click(); App.go("score"); };
  } catch (e) { /* 提醒失敗不影響登入 */ }
};

// ============================================================
//  我的績效：新圖表（右上角評分／每月點數折線／扣點圓餅（點了看哪幾張工單）／近 4 週缺失（點了看問題））
//  只用 my_points／my_issues 現有資料；樣式與中、越文字都放在這支檔案裡
// ============================================================
MyStats.TX = {
  zh: {
    score: "我的評分", rate: "點數達成率", rate_eq: "＝照工時實際拿到的 ÷ 照工時本來可拿",
    rate_note: "不含隊長加給和主管調整，所以最高 100%", stars_hint: "★5：95% 以上　★4：85%　★3：70%　★2：50%　★1：50% 以下",
    m_title: "每月點數", m_sub: "實線＝已出貨、真的領到的；虛線＝還沒出貨、累積中的預估（出貨後才發）",
    m_ship: "{m}月出貨", m_flow: "累積中（預估）", m_got: "已領到（出貨）", m_acc: "累積中（預估）",
    p_title: "我的點數是被什麼扣掉的", p_sub: "你照工時本來可拿 {o} 點，被扣掉 {c} 點。點每一項，會列出是哪幾張工單", p_none: "目前沒有被扣點，繼續保持 👍",
    p_total: "一共少了", p_unit: "點", p_tap: "點我看是哪幾張工單 ▾", p_list: "「{k}」是這幾張工單（共 {n} 筆）：",
    p_mine: "其中「自己的失誤」{a} 點是你可以自己避免的；「同事連帶」{b} 點是別人造成的，請互相提醒。",
    k_team: "同單同事違規 ×0.7", k_rework: "重工",
    e_team: "別人的失誤：同一張工單有同事違規，你在這幾張單的點數被打 7 折（{n} 張單）", e_rework: "做壞重做：做壞那輪 0 點、重工那輪打 7 折（{n} 張單）",
    e_lunch: "你自己中午 12:00～13:00 沒按暫停，那一站點數歸零（{n} 站）", e_dinner: "你自己晚餐 18:00～18:30 沒按暫停，那一站點數歸零（{n} 站）", e_both: "你自己午休、晚餐都沒按暫停，那一站點數歸零（{n} 站）",
    e_forgot: "做完或下班沒按結束（或超過 21:00 才按），那一站點數歸零（{n} 站）", e_self: "你自己的失誤，那一站點數歸零（{n} 站）",
    w_title: "近 4 週的缺失次數", w_sub: "點任何一週，下面會列出那週是什麼問題", w_times: "{n} 次", w_none: "✅ {l} 這週沒有缺失 🎉", w_head: "{l} 的缺失（{n} 次）",
    w_streak: "🎉 最近連續 {n} 週沒有缺失，繼續保持！", w_better: "👍 這週比上週少，進步中", w_worse: "⚠️ 這週比上週多，下週加油", w_same: "持平，再努力一點",
  },
  vi: {
    score: "Điểm đánh giá của tôi", rate: "Tỷ lệ đạt điểm", rate_eq: "= điểm thực nhận theo giờ làm ÷ điểm lẽ ra nhận theo giờ làm",
    rate_note: "Không gồm phụ cấp đội trưởng và điều chỉnh của quản lý nên tối đa 100%", stars_hint: "★5: từ 95%　★4: 85%　★3: 70%　★2: 50%　★1: dưới 50%",
    m_title: "Điểm theo tháng", m_sub: "Nét liền = đã xuất hàng, đã nhận thật; nét đứt = chưa xuất hàng, đang tích lũy (ước tính, xuất hàng xong mới phát)",
    m_ship: "Xuất hàng T{m}", m_flow: "Đang tích lũy (ước tính)", m_got: "Đã nhận (đã xuất hàng)", m_acc: "Đang tích lũy (ước tính)",
    p_title: "Điểm của tôi bị trừ vì sao", p_sub: "Theo giờ làm bạn lẽ ra nhận {o} điểm, bị trừ {c} điểm. Bấm từng mục để xem các lệnh sản xuất", p_none: "Hiện chưa bị trừ điểm, hãy giữ vững 👍",
    p_total: "Tổng bị trừ", p_unit: "điểm", p_tap: "Bấm để xem các lệnh sản xuất ▾", p_list: "「{k}」gồm các lệnh sản xuất sau ({n} mục):",
    p_mine: "Trong đó {a} điểm là lỗi của chính bạn, bạn có thể tránh; {b} điểm là do đồng nghiệp gây ra, hãy nhắc nhau.",
    k_team: "Đồng nghiệp cùng đơn vi phạm ×0.7", k_rework: "Làm lại",
    e_team: "Lỗi của người khác: cùng một lệnh có đồng nghiệp vi phạm, điểm của bạn ở các lệnh này bị giảm 30% ({n} lệnh)", e_rework: "Làm hỏng phải làm lại: lần hỏng 0 điểm, lần làm lại giảm 30% ({n} lệnh)",
    e_lunch: "Bạn không bấm tạm dừng giờ nghỉ trưa 12:00～13:00, công đoạn đó 0 điểm ({n} công đoạn)", e_dinner: "Bạn không bấm tạm dừng giờ ăn tối 18:00～18:30, công đoạn đó 0 điểm ({n} công đoạn)", e_both: "Bạn không bấm tạm dừng cả giờ nghỉ trưa và giờ ăn tối, công đoạn đó 0 điểm ({n} công đoạn)",
    e_forgot: "Làm xong hoặc tan ca mà không bấm kết thúc (hoặc bấm sau 21:00), công đoạn đó 0 điểm ({n} công đoạn)", e_self: "Lỗi của chính bạn, công đoạn đó 0 điểm ({n} công đoạn)",
    w_title: "Số lần thiếu sót 4 tuần gần đây", w_sub: "Bấm vào một tuần để xem là vấn đề gì", w_times: "{n} lần", w_none: "✅ {l} tuần này không có thiếu sót 🎉", w_head: "Thiếu sót của {l} ({n} lần)",
    w_streak: "🎉 Đã {n} tuần liên tiếp không có thiếu sót, hãy giữ vững!", w_better: "👍 Tuần này ít hơn tuần trước, đang tiến bộ", w_worse: "⚠️ Tuần này nhiều hơn tuần trước, tuần sau cố gắng nhé", w_same: "Không đổi, cố gắng thêm chút nữa",
  },
};
const mt = (k, v) => {
  const d = MyStats.TX[window.LANG] || MyStats.TX.zh;
  let s = d[k] != null ? d[k] : (MyStats.TX.zh[k] != null ? MyStats.TX.zh[k] : k);
  if (v) for (const x in v) s = s.split("{" + x + "}").join(v[x]);
  return s;
};

MyStats.injectCss = function () {
  if (document.getElementById("msChartCss")) return;
  const st = document.createElement("style"); st.id = "msChartCss";
  st.textContent = `
  #myPtsBox{position:relative}
  .ms-score{display:flex;justify-content:flex-end;margin:0 0 6px;position:relative}
  .ms-score button{background:rgba(127,127,127,.14);border:1px solid rgba(127,127,127,.35);border-radius:12px;padding:8px 18px;color:inherit;cursor:pointer;text-align:center;line-height:1.3;font:inherit}
  .ms-score .l{display:block;font-size:12px;opacity:.7}.ms-score .st{color:#f0b24d;font-size:24px;letter-spacing:2px}.ms-score .pc{font-size:26px;font-weight:800;margin-left:6px}
  .ms-pop{position:absolute;right:0;top:100%;margin-top:6px;z-index:20;width:290px;max-width:88vw;background:#182030;color:#e8edf5;border:1px solid #2a3649;border-radius:12px;padding:12px;font-size:12px;line-height:1.6;box-shadow:0 8px 24px rgba(0,0,0,.5);text-align:left}
  .ms-ch{display:grid;grid-template-columns:1fr;gap:16px;margin-top:18px}
  @media(min-width:900px){.ms-ch{grid-template-columns:repeat(2,minmax(0,1fr))}}
  .ms-cx{background:rgba(127,127,127,.10);border:1px solid rgba(127,127,127,.28);border-radius:14px;padding:14px 16px;min-width:0}
  .ms-cx h4{margin:0 0 2px;font-size:16px}.ms-cx .sb{margin:0 0 10px;font-size:12px;opacity:.7;line-height:1.5}
  .ms-catr{margin:0 0 8px;padding:6px 8px;border-radius:10px;cursor:pointer}.ms-catr:hover,.ms-catr.sel{background:rgba(127,127,127,.2)}
  .ms-wk{cursor:pointer;border-radius:10px;padding:4px 2px}.ms-wk:hover,.ms-wk.sel{background:rgba(127,127,127,.2);outline:1px solid rgba(127,127,127,.4)}
  .ms-itm{border:1px solid rgba(255,122,135,.45);background:rgba(127,127,127,.14);border-radius:10px;padding:9px 12px;margin:6px 0}
  .ms-det>summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:17px}.ms-det>summary::-webkit-details-marker{display:none}
  .ms-det>summary:after{content:"▾";opacity:.6}.ms-det[open]>summary:after{content:"▴"}`;
  document.head.appendChild(st);
};

MyStats.decorate = function (box, rows, issues) {
  MyStats.injectCss();
  MyStats._issues = issues || [];
  const E = msEsc, N = msNum;
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const det = (r) => r.detail || {};
  const orig = sum(rows, (r) => Number(det(r).orig) || 0), real = sum(rows, (r) => Number(det(r).real) || 0);
  const lead = sum(rows, (r) => Number(det(r).lead) || 0), adj = sum(rows, (r) => Number(det(r).adj) || 0);
  const workReal = real - lead - adj, rate = orig ? Math.min(1, Math.max(0, workReal / orig)) : 0;
  const stars = rate >= 0.95 ? 5 : rate >= 0.85 ? 4 : rate >= 0.7 ? 3 : rate >= 0.5 ? 2 : 1;
  const rcol = rate >= 0.85 ? "#3ccf93" : rate >= 0.7 ? "#f0b24d" : "#ff7a87";

  // ① 右上角評分
  const score = orig ? `<div class="ms-score"><button type="button" id="msScBtn"><span class="l">${mt("score")}</span><span class="st">${"★".repeat(stars)}<span style="opacity:.25">${"★".repeat(5 - stars)}</span></span><span class="pc" style="color:${rcol}">${Math.round(rate * 100)}%</span></button>
    <div class="ms-pop hide" id="msScPop"><b style="font-size:13px">${mt("rate")} ${Math.round(rate * 100)}%</b><br>${mt("rate_eq")}（${N(workReal)} ÷ ${N(orig)}）<br>${mt("rate_note")}<br>${mt("stars_hint")}</div></div>` : "";

  // ② 每月點數折線
  const shipped = rows.filter((r) => r.bucket !== "unshipped").sort((a, b) => a.bucket.localeCompare(b.bucket));
  const flowRow = rows.find((r) => r.bucket === "unshipped");
  const pts = [...shipped.map((r) => ({ l: mt("m_ship", { m: Number(r.bucket.slice(5)) }), v: Number(r.points) || 0, est: false })), { l: mt("m_flow"), v: Number(flowRow && flowRow.points) || 0, est: true }];
  const LW = 420, LH = 190, lx = (i) => 40 + i * (LW - 80) / Math.max(1, pts.length - 1), lmx = Math.max(1, ...pts.map((p) => p.v)) * 1.18, ly = (v) => LH - 38 - (v / lmx) * (LH - 70);
  const solid = pts.filter((p) => !p.est), sp = solid.map((p, i) => (i ? "L" : "M") + lx(i).toFixed(1) + " " + ly(p.v).toFixed(1)).join(" "), lastS = solid.length - 1;
  const gotSum = sum(solid, (p) => p.v), flowV = pts[pts.length - 1].v;
  const line = `<div class="ms-cx"><h4>${mt("m_title")}</h4><p class="sb">${mt("m_sub")}</p>
    <svg viewBox="0 0 ${LW} ${LH}" width="100%"><defs><linearGradient id="msLg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3ccf93" stop-opacity=".35"/><stop offset="1" stop-color="#3ccf93" stop-opacity="0"/></linearGradient></defs>
    ${[0, 0.5, 1].map((t) => `<line x1="20" x2="${LW - 20}" y1="${(LH - 38 - t * (LH - 70)).toFixed(1)}" y2="${(LH - 38 - t * (LH - 70)).toFixed(1)}" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="3 4"/>`).join("")}
    ${solid.length > 1 ? `<path d="${sp} L${lx(lastS).toFixed(1)} ${LH - 38} L${lx(0).toFixed(1)} ${LH - 38} Z" fill="url(#msLg)"/>` : ""}
    ${solid.length ? `<path d="${sp}" fill="none" stroke="#3ccf93" stroke-width="3" stroke-linejoin="round"/>` : ""}
    ${solid.length && pts.length > solid.length ? `<path d="M${lx(lastS).toFixed(1)} ${ly(solid[lastS].v).toFixed(1)} L${lx(pts.length - 1).toFixed(1)} ${ly(flowV).toFixed(1)}" fill="none" stroke="#79a7ff" stroke-width="3" stroke-dasharray="6 5"/>` : ""}
    ${pts.map((p, i) => `<circle cx="${lx(i).toFixed(1)}" cy="${ly(p.v).toFixed(1)}" r="6" fill="${p.est ? "#182030" : "#3ccf93"}" stroke="${p.est ? "#79a7ff" : "#182030"}" stroke-width="3"/><text x="${lx(i).toFixed(1)}" y="${(ly(p.v) - 13).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="800" fill="${p.est ? "#79a7ff" : "currentColor"}">${N(p.v)}</text><text x="${lx(i).toFixed(1)}" y="${LH - 14}" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity=".65">${E(p.l)}</text>`).join("")}</svg>
    <div style="display:flex;justify-content:space-around;text-align:center;margin-top:4px"><div><div style="font-size:12px;opacity:.7">${mt("m_got")}</div><b style="font-size:20px;color:#3ccf93">${N(gotSum)}</b></div><div><div style="font-size:12px;opacity:.7">${mt("m_acc")}</div><b style="font-size:20px;color:#79a7ff">${N(flowV)}</b></div></div></div>`;

  // ③ 扣點圓餅（點了看哪幾張工單）
  const cats = {};
  rows.forEach((r) => (det(r).items || []).forEach((it) => {
    if (!(it.k === "self" || it.k === "rework" || it.k === "team")) return;
    const key = it.k === "team" ? mt("k_team") : it.k === "rework" ? mt("k_rework") : MyStats.kindName(it.why || "違規");
    const o = cats[key] || (cats[key] = { pts: 0, n: 0, k: it.k, wos: new Set(), items: [] });
    o.pts += Math.abs(it.a); o.n++; o.wos.add(it.wo); o.items.push(it);
  }));
  const ce = Object.entries(cats).sort((a, b) => b[1].pts - a[1].pts); MyStats._cats = ce;
  const ct = sum(ce, (x) => x[1].pts), PAL = ["#ff7a87", "#f0b24d", "#79a7ff", "#b794f6", "#3ccf93", "#8892a6"];
  const EXP = (k, v) => v.k === "team" ? mt("e_team", { n: v.wos.size }) : v.k === "rework" ? mt("e_rework", { n: v.wos.size }) : /午休|nghỉ trưa|lunch/i.test(k) && /晚餐|ăn tối|dinner/i.test(k) ? mt("e_both", { n: v.n }) : /午休|nghỉ trưa/.test(k) ? mt("e_lunch", { n: v.n }) : /晚餐|ăn tối/.test(k) ? mt("e_dinner", { n: v.n }) : /忘記按結束|Quên|21:00/.test(k) ? mt("e_forgot", { n: v.n }) : mt("e_self", { n: v.n });
  const mine = sum(ce.filter(([k, v]) => v.k === "self"), (x) => x[1].pts), others = sum(ce.filter(([k, v]) => v.k === "team"), (x) => x[1].pts);
  let ang = -Math.PI / 2, paths = "";
  ce.forEach(([k, v], i) => { const fr = v.pts / ct, a2 = ang + fr * 2 * Math.PI;
    if (fr >= 0.9999) paths += `<circle cx="60" cy="60" r="55" fill="${PAL[i % 6]}"/>`;
    else { const x1 = 60 + 55 * Math.cos(ang), y1 = 60 + 55 * Math.sin(ang), x2 = 60 + 55 * Math.cos(a2), y2 = 60 + 55 * Math.sin(a2); paths += `<path d="M60,60 L${x1.toFixed(1)},${y1.toFixed(1)} A55,55 0 ${fr > 0.5 ? 1 : 0} 1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${PAL[i % 6]}" stroke="#182030" stroke-width="2"/>`; }
    ang = a2; });
  const pie = `<div class="ms-cx"><h4>${mt("p_title")}</h4><p class="sb">${ct ? mt("p_sub", { o: N(orig), c: N(ct) }) : mt("p_none")}</p>${ct ? `
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 120 120" width="130" height="130" style="flex:none">${paths}<circle cx="60" cy="60" r="27" fill="#182030"/><text x="60" y="56" text-anchor="middle" fill="#93a1b5" font-size="8">${mt("p_total")}</text><text x="60" y="70" text-anchor="middle" fill="#e8edf5" font-size="15" font-weight="800">${N(ct)}</text><text x="60" y="81" text-anchor="middle" fill="#93a1b5" font-size="8">${mt("p_unit")}</text></svg>
    <div style="flex:1;min-width:200px">${ce.map(([k, v], i) => `<div class="ms-catr" data-cat="${i}"><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px;font-weight:700"><span><b style="display:inline-block;width:11px;height:11px;border-radius:3px;background:${PAL[i % 6]};margin-right:7px"></b>${E(k)}</span><span style="white-space:nowrap">－${N(v.pts)} <span style="opacity:.6;font-weight:400">(${Math.round(v.pts / ct * 100)}%)</span></span></div><div style="font-size:12px;opacity:.7;margin:2px 0 0 18px;line-height:1.5">${E(EXP(k, v))}</div><div style="font-size:11px;color:#79a7ff;margin:3px 0 0 18px">${mt("p_tap")}</div></div>`).join("")}</div></div>
    <div style="font-size:12px;opacity:.75;margin-top:6px;border-top:1px solid rgba(127,127,127,.3);padding-top:8px">${mt("p_mine", { a: N(mine), b: N(others) })}</div><div id="msCatDetail" style="margin-top:8px"></div>` : ""}</div>`;

  // ④ 近 4 週缺失（點了看問題）
  const pen = (issues || []).filter((r) => r.kind !== "完成度未填");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = (d) => fmtDate(d), md = (d) => String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getDate()).padStart(2, "0");
  const wk = [];
  for (let w = 3; w >= 0; w--) { const end = new Date(today.getTime() - w * 7 * 864e5), st = new Date(end.getTime() - 6 * 864e5); wk.push({ l: md(st) + "～" + md(end), a: iso(st), b: iso(end) }); }
  wk.forEach((x) => { x.items = pen.filter((i) => i.work_date >= x.a && i.work_date <= x.b); x.n = x.items.length; }); MyStats._wk = wk;
  const wm = Math.max(2, ...wk.map((x) => x.n)); let streak = 0; for (let i = wk.length - 1; i >= 0 && wk[i].n === 0; i--) streak++;
  const last = wk[3], prev = wk[2];
  const msg = streak >= 1 ? mt("w_streak", { n: streak }) : last.n < prev.n ? mt("w_better") : last.n > prev.n ? mt("w_worse") : mt("w_same");
  const wkHtml = `<div class="ms-cx"><h4>${mt("w_title")}</h4><p class="sb">${mt("w_sub")}</p>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;align-items:end;height:160px;margin-top:6px">${wk.map((x, i) => `<div class="ms-wk" data-wk="${i}" style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%">${x.n ? `<div style="font-weight:800;font-size:15px;color:#ff7a87;margin-bottom:4px">${mt("w_times", { n: x.n })}</div><div style="width:56%;max-width:54px;height:${Math.max(14, x.n / wm * 90)}px;border-radius:8px 8px 0 0;background:#ff7a87"></div>` : `<div style="font-size:26px;line-height:1;margin-bottom:6px;color:#3ccf93">✓</div><div style="width:56%;max-width:54px;height:6px;border-radius:4px;background:#3ccf93"></div>`}<div style="font-size:11px;opacity:.65;margin-top:8px;text-align:center;line-height:1.35">${E(x.l).replace("～", "<br>～")}</div></div>`).join("")}</div>
    <div id="msWkDetail" style="margin-top:10px"><div style="font-size:14px;font-weight:700;text-align:center;background:rgba(127,127,127,.14);border-radius:10px;padding:8px">${msg}</div></div></div>`;

  // 放進畫面
  const old = box.querySelector(".ms-score"); if (old) old.remove();
  const oldc = box.querySelector(".ms-ch"); if (oldc) oldc.remove();
  box.insertAdjacentHTML("afterbegin", score);
  box.insertAdjacentHTML("beforeend", `<div class="ms-ch">${App.POINTS ? line + pie : ""}${wkHtml}</div>`);

  // 互動
  const btn = box.querySelector("#msScBtn"); if (btn) btn.onclick = () => box.querySelector("#msScPop").classList.toggle("hide");
  box.onclick = (e) => {
    const apb = e.target.closest("[data-ap]");
    if (apb) { MyStats.openAppeal(apb.dataset.ap === "new" ? {} : { item: apb.dataset.item, job_id: apb.dataset.job || null, wo: apb.dataset.wo, st: apb.dataset.st, d: apb.dataset.d }); return; }
    const c = e.target.closest("[data-cat]");
    if (c) {
      const i = Number(c.dataset.cat), cc = MyStats._cats[i]; box.querySelectorAll(".ms-catr").forEach((x, j) => x.classList.toggle("sel", j === i));
      const items = [...cc[1].items].sort((a, b) => Math.abs(b.a) - Math.abs(a.a));
      box.querySelector("#msCatDetail").innerHTML = `<div style="font-size:12px;opacity:.7;margin:2px 0 6px">${E(mt("p_list", { k: cc[0], n: items.length }))}</div>` + items.map((it) => `<div class="ms-itm" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div style="font-size:14px"><b>${E(it.wo)}</b> <span style="opacity:.65">${E(it.c || "")}</span></div><div style="font-size:12px;opacity:.65">${E(it.st || "")}${it.d ? " · " + E(it.d) : ""}</div><button type="button" class="btn small ghost" style="margin-top:6px" data-ap="1" data-item="${E(cc[0] + "：" + it.wo + " " + (it.st || ""))}" data-wo="${E(it.wo)}" data-st="${E(it.st || "")}">${mt("a_btn")}</button></div><b style="color:#ff7a87;font-size:18px;white-space:nowrap">－${N(Math.abs(it.a))}</b></div>`).join("");
      return;
    }
    const w = e.target.closest("[data-wk]");
    if (w) {
      const i = Number(w.dataset.wk), x = MyStats._wk[i]; box.querySelectorAll(".ms-wk").forEach((el, j) => el.classList.toggle("sel", j === i));
      box.querySelector("#msWkDetail").innerHTML = !x.items.length ? `<div style="font-size:14px;text-align:center;background:rgba(127,127,127,.14);border-radius:10px;padding:10px">${E(mt("w_none", { l: x.l }))}</div>`
        : `<div style="font-size:12px;opacity:.7;margin-bottom:6px">${E(mt("w_head", { l: x.l, n: x.n }))}</div>` + x.items.map((it) => `<div class="ms-itm"><div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:14px">${E(MyStats.kindName(it.kind))}</b><span style="font-size:12px;opacity:.65">${E(String(it.work_date).slice(5).replace("-", "/"))}</span></div><div style="font-size:12px;opacity:.65;margin-top:2px">${E(it.work_order_no)} · ${E(it.station)}${it.machine ? " · " + E(it.machine) : ""}</div><div style="font-size:12px;color:#f0b24d;margin-top:3px">${E(sysText(it.detail || ""))}</div><button type="button" class="btn small ghost" style="margin-top:6px" data-ap="1" data-item="${E(MyStats.kindName(it.kind) + "　" + String(it.work_date).slice(5).replace("-", "/") + "　" + it.work_order_no + " " + (it.station || ""))}" data-job="${E(String(it.key || "").split("|")[1] || "")}" data-wo="${E(it.work_order_no)}" data-st="${E(it.station || "")}" data-d="${E(it.work_date)}">${mt("a_btn")}</button></div>`).join("");
    }
  };

  MyStats.loadExtra(box).catch((e) => console.warn("MyStats.loadExtra", e));

  // 「最近沒做好的事」收合（預設收起來）
  const ib = $("#myIssueBox"), card = ib && ib.closest(".card");
  if (card && !card.dataset.msDet) {
    card.dataset.msDet = "1";
    const h = card.querySelector("h3"), title = h ? h.textContent : t("ms_issue_title");
    card.innerHTML = `<details class="ms-det"><summary>${E(title)}</summary><div id="myIssueBox" style="margin-top:10px"></div></details>`;
  }
};

// ============================================================
//  我的績效：每天報工幾小時（近 7 天）／良率與水準線／扣點與缺失的申訴／補正
//  資料：my_extra（電腦每小時寫入）、appeals（員工送出、主管在「申訴處理」通過或駁回）
//  表還沒建（_live_v103_appeals.sql 沒跑）時，這幾塊會自己隱藏，不影響原本畫面
// ============================================================
Object.assign(MyStats.TX.zh, {
  d_title: "每天報工幾小時（近 7 天）", d_sub: "實心＝你實際在崗的時間（同時顧兩台只算一次）；斜線＝同時操作多台、疊在一起的時間。綠＝6～12 小時、紅＝不足 6 或超過 12 小時；虛線是 8 小時",
  d_off: "休", d_miss: "未報",
  y_title: "我的良率 vs 水準線", y_sub: "良率＝完成 ÷（完成＋報廢）。越靠右越好，過了白線＝達到水準", y_ok: "✅ 達到水準線 {t}%", y_low: "⚠️ 低於水準線 {t}%",
  y_scrap: "報廢 {s} 件／共 {n} 筆", y_avg: "全廠平均 {a}%", y_me: "我", y_line: "水準線 {t}%", y_none: "目前沒有數量資料可以計算", y_month: "{m}月",
  a_title: "扣點與缺失的申訴／補正", a_sub: "覺得扣錯了？或忘記按結束想補正實際時間？在這裡告訴主管",
  a_steps: "① 你送出 → ② 主管確認 → ③ 通過：點數最慢 1 小時後自動補回　／　駁回：會寫原因", a_new: "＋ 新增申訴／補正", a_btn: "申訴／補正", a_none: "還沒有送過申訴",
  a_modal: "扣點／缺失 申訴與補正", a_hint: "送出後主管會確認，通過後點數會自動補回。", a_item: "這是哪一筆？", a_what: "你要做什麼？",
  a_fix: "補正：我忘記按結束／暫停（填實際時間）", a_deny: "申訴：我其實有按，不是違規", a_team: "申訴：同單連坐不合理", a_other: "其他",
  a_void: "作廢：我報錯工單，請幫我作廢", a_void_hint: "只能選你自己最近的報工。通過後那一筆不再計入工時與點數。", a_void_none: "（找不到你最近的報工）", a_void_run: "進行中",
  a_time: "實際的結束（或暫停）時間", a_note: "說明（必填）", a_ph: "例：那天 20:30 我已經下班，忘記按結束，隔天早上才補按", a_cancel: "取消", a_send: "送出給主管",
  a_need: "請先寫說明，主管才知道怎麼處理", a_sent: "已送出給主管", a_mgr: "主管回覆", a_pend: "待主管處理", a_ok: "已通過", a_no: "已駁回", a_fail: "送出失敗，請稍後再試",
});
Object.assign(MyStats.TX.vi, {
  d_title: "Số giờ làm mỗi ngày (7 ngày gần đây)", d_sub: "Cột đặc = thời gian bạn thực sự có mặt (vận hành 2 máy cùng lúc chỉ tính một lần); phần sọc = thời gian chồng lên nhau khi vận hành nhiều máy. Xanh = 6～12 giờ, đỏ = dưới 6 hoặc trên 12 giờ; đường nét đứt là 8 giờ",
  d_off: "Nghỉ", d_miss: "Chưa báo",
  y_title: "Tỷ lệ đạt của tôi so với mức chuẩn", y_sub: "Tỷ lệ đạt = hoàn thành ÷ (hoàn thành + phế). Càng sang phải càng tốt, qua vạch trắng = đạt chuẩn", y_ok: "✅ Đạt mức chuẩn {t}%", y_low: "⚠️ Dưới mức chuẩn {t}%",
  y_scrap: "Phế phẩm {s} cái / tổng {n} lần báo", y_avg: "Trung bình toàn xưởng {a}%", y_me: "Tôi", y_line: "Mức chuẩn {t}%", y_none: "Hiện chưa có dữ liệu số lượng để tính", y_month: "Tháng {m}",
  a_title: "Khiếu nại / điều chỉnh trừ điểm và thiếu sót", a_sub: "Cảm thấy bị trừ sai, hoặc quên bấm kết thúc và muốn sửa giờ thực tế? Hãy báo cho quản lý tại đây",
  a_steps: "① Bạn gửi → ② Quản lý xác nhận → ③ Được duyệt: điểm tự động cộng lại (tối đa sau 1 giờ) / Bị từ chối: có ghi lý do", a_new: "+ Gửi khiếu nại / điều chỉnh", a_btn: "Khiếu nại / điều chỉnh", a_none: "Chưa gửi khiếu nại nào",
  a_modal: "Khiếu nại / điều chỉnh trừ điểm", a_hint: "Sau khi gửi quản lý sẽ xác nhận, nếu được duyệt điểm sẽ tự động cộng lại.", a_item: "Đây là mục nào?", a_what: "Bạn muốn làm gì?",
  a_fix: "Điều chỉnh: tôi quên bấm kết thúc/tạm dừng (nhập giờ thực tế)", a_deny: "Khiếu nại: thực ra tôi đã bấm, không vi phạm", a_team: "Khiếu nại: bị liên đới cùng lệnh không hợp lý", a_other: "Khác",
  a_void: "Hủy: tôi báo nhầm lệnh, xin hủy giúp", a_void_hint: "Chỉ chọn được các lần báo công gần đây của bạn. Sau khi được duyệt, lần đó không còn tính giờ và điểm.", a_void_none: "(Không tìm thấy lần báo công gần đây)", a_void_run: "Đang làm",
  a_time: "Giờ kết thúc (hoặc tạm dừng) thực tế", a_note: "Giải thích (bắt buộc)", a_ph: "VD: hôm đó 20:30 tôi đã tan ca, quên bấm kết thúc, sáng hôm sau mới bấm bù", a_cancel: "Hủy", a_send: "Gửi cho quản lý",
  a_need: "Hãy viết giải thích để quản lý biết cách xử lý", a_sent: "Đã gửi cho quản lý", a_mgr: "Phản hồi của quản lý", a_pend: "Chờ quản lý xử lý", a_ok: "Đã duyệt", a_no: "Bị từ chối", a_fail: "Gửi thất bại, vui lòng thử lại",
});

// 讀 my_extra（每日時數、良率）與自己的申訴，補在圖表區和下方
MyStats.loadExtra = async function (box) {
  const E = msEsc, N = msNum, ch = box.querySelector(".ms-ch"); if (!ch || !App.ME) return;
  const [ex, ap] = await Promise.all([
    sb.from("my_extra").select("kind,data").eq("employee_id", App.ME.id),
    sb.from("appeals").select("*").eq("employee_id", App.ME.id).order("created_at", { ascending: false }).limit(30),
  ]);
  const get = (k) => ((ex.data || []).find((r) => r.kind === k) || {}).data || null;
  const daily = get("daily"), yld = get("yield");
  let add = "";

  // 每天報工幾小時（近 7 天，直條）
  if (daily) {
    const today = new Date(); today.setHours(0, 0, 0, 0); const WN = window.LANG === "vi" ? ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] : ["日", "一", "二", "三", "四", "五", "六"];
    const days = []; for (let i = 6; i >= 0; i--) { const d = new Date(today.getTime() - i * 864e5); days.push(d); }
    const hv = days.map((d) => { const z = (daily.days || {})[fmtDate(d)] || { u: 0, s: 0 }; return { d, h: z.u, s: z.s, ov: Math.max(0, z.s - z.u), wd: d.getDay() }; });
    const hmax = Math.max(10, ...hv.map((x) => x.s)), BH = 110;
    add += `<div class="ms-cx"><h4>${mt("d_title")}</h4><p class="sb">${mt("d_sub")}</p>
      <div style="position:relative;display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:${BH + 54}px;padding-top:6px"><div style="position:absolute;left:0;right:0;bottom:${30 + 8 / hmax * BH}px;border-top:2px dashed #3ccf93;opacity:.7"></div>
      ${hv.map((x) => { const wk = x.wd === 0 || x.wd === 6, bad = !wk && (x.h < 6 || x.h > 12), col = !x.h ? "transparent" : bad ? "#ff7a87" : "#3ccf93", hh = x.h ? Math.max(4, Math.min(x.h, hmax) / hmax * BH) : 0;
        return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%"><div style="font-size:13px;font-weight:700;margin-bottom:3px;color:${bad ? "#ff7a87" : "inherit"}">${x.h ? x.h.toFixed(1) + (x.ov >= 0.3 ? `<span style="font-weight:400;color:#f0b24d"> +${x.ov.toFixed(1)}</span>` : "") : (wk ? mt("d_off") : mt("d_miss"))}</div>${x.ov >= 0.3 ? `<div style="width:70%;max-width:46px;height:${Math.max(3, Math.min(x.ov, hmax) / hmax * BH)}px;border-radius:7px 7px 0 0;background:repeating-linear-gradient(45deg,rgba(240,178,77,.75) 0 4px,rgba(240,178,77,.18) 4px 8px)"></div>` : ""}<div style="width:70%;max-width:46px;height:${hh}px;border-radius:${x.ov >= 0.3 ? "0" : "7px 7px 0 0"};background:${col}"></div><div style="font-size:12px;opacity:.65;margin-top:6px;line-height:1.3;text-align:center">${String(x.d.getMonth() + 1).padStart(2, "0")}/${String(x.d.getDate()).padStart(2, "0")}<br>${mt("d_off") === "休" ? "週" : ""}${WN[x.wd]}</div></div>`; }).join("")}</div></div>`;
  }

  // 良率 vs 水準線
  if (yld) {
    const T = yld.target || 0.95, a = yld.all, yOf = (v) => { const p = v ? App.yieldPct(v.qty, v.scrap) : null; return p == null ? null : p / 100; }, y = yOf(a), avg = yld.avg;
    const LO = 0.9, pos = (v) => Math.max(0, Math.min(100, (v - LO) / (1 - LO) * 100));
    const ms = Object.entries(yld.months || {}).sort().map(([k, v]) => [Number(k.slice(5)), yOf(v)]);
    add += `<div class="ms-cx"><h4>${mt("y_title")}</h4><p class="sb">${mt("y_sub")}</p>${y == null ? `<div style="opacity:.7">${mt("y_none")}</div>` : `
      <div style="text-align:center"><span style="font-size:38px;font-weight:800;color:${y >= T ? "#3ccf93" : "#f0b24d"}">${(y * 100).toFixed(1)}%</span><div style="font-size:13px;opacity:.75">${y >= T ? mt("y_ok", { t: T * 100 }) : mt("y_low", { t: T * 100 })}　｜　${mt("y_scrap", { s: a.scrap, n: a.n })}</div></div>
      <div style="position:relative;height:62px;margin:16px 4px 4px"><div style="position:absolute;left:0;right:0;top:24px;height:14px;border-radius:7px;background:linear-gradient(90deg,rgba(255,122,135,.45) 0,rgba(240,178,77,.45) ${pos(T) * 0.7}%,rgba(60,207,147,.55) ${pos(T)}%,rgba(60,207,147,.55) 100%)"></div>
      <div style="position:absolute;left:${pos(T)}%;top:16px;bottom:10px;border-left:2px dashed currentColor"></div><div style="position:absolute;left:${pos(T)}%;top:0;transform:translateX(-50%);font-size:11px;white-space:nowrap">${mt("y_line", { t: T * 100 })}</div>
      ${avg != null ? `<div style="position:absolute;left:${pos(avg)}%;top:38px;transform:translateX(-50%);font-size:11px;opacity:.7;text-align:center;white-space:nowrap">◆<br>${mt("y_avg", { a: (avg * 100).toFixed(1) })}</div>` : ""}
      <div style="position:absolute;left:${pos(y)}%;top:10px;transform:translateX(-50%);font-size:18px;color:#79a7ff;line-height:1">▼</div>
      <div style="position:absolute;left:0;top:40px;font-size:10px;opacity:.5">90%</div><div style="position:absolute;right:0;top:40px;font-size:10px;opacity:.5">100%</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;justify-content:center">${ms.map(([m, v]) => `<span style="background:rgba(127,127,127,.18);border-radius:99px;padding:3px 12px;font-size:13px">${mt("y_month", { m })}　<b style="color:${v == null ? "inherit" : v >= T ? "#3ccf93" : "#f0b24d"}">${v == null ? "—" : (v * 100).toFixed(1) + "%"}</b></span>`).join("")}</div>
      <div style="text-align:center;margin-top:8px;font-size:12px;opacity:.6">▼ ${mt("y_me")}　◆ ${mt("y_avg", { a: "" }).replace(/\s*%$/, "")}　${mt("y_line", { t: T * 100 })}</div>`}</div>`;
  }
  if (add) ch.insertAdjacentHTML("beforeend", add);

  // 申訴／補正區（表還沒建就不顯示）
  if (ap.error) return;
  MyStats._appeals = ap.data || [];
  const stCls = (s) => s === "已通過" ? ["#12382a", "#3ccf93", mt("a_ok")] : s === "已駁回" ? ["#3a1e24", "#ff7a87", mt("a_no")] : ["#3a3217", "#f0b24d", mt("a_pend")];
  const list = MyStats._appeals.map((r) => { const c = stCls(r.status); return `<div style="background:rgba(127,127,127,.14);border-radius:10px;padding:10px 12px;margin:8px 0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:14px">${E(r.item)}</b><span style="background:${c[0]};color:${c[1]};border-radius:99px;padding:2px 10px;font-size:12px;white-space:nowrap">${E(c[2])}</span></div><div style="font-size:12px;opacity:.65;margin-top:3px">${E(r.kind === "red" ? t("fl_ap_title") : mt("a_" + r.kind))}　${E(fmtDate(r.created_at))}</div><div style="font-size:13px;margin-top:4px">${E(r.note)}</div>${window.Appeal1 && Appeal1.result(r) ? `<div style="font-size:12px;color:#3ccf93;margin-top:4px">${E(Appeal1.result(r))}</div>` : ""}${r.manager_note ? `<div style="font-size:12px;color:#f0b24d;margin-top:4px">${mt("a_mgr")}：${E(r.manager_note)}${Number(r.adj_points) ? `（＋${N(r.adj_points)}）` : ""}</div>` : ""}</div>`; }).join("") || `<div style="opacity:.6;font-size:13px">${mt("a_none")}</div>`;
  const old = box.querySelector(".ms-ap"); if (old) old.remove();
  box.insertAdjacentHTML("beforeend", `<details class="ms-det ms-ap ms-cx" style="margin-top:16px"${MyStats._apOpen ? " open" : ""}><summary>${mt("a_title")}</summary><p class="sb" style="margin-top:6px">${mt("a_sub")}</p><div style="font-size:12px;opacity:.7;margin:0 0 10px">${mt("a_steps")}</div><button type="button" class="btn small" data-ap="new">${mt("a_new")}</button><div style="margin-top:10px">${list}</div></details>`);
  const det = box.querySelector(".ms-ap"); if (det) det.ontoggle = () => { MyStats._apOpen = det.open; };
};

// 申訴／補正視窗
MyStats.openAppeal = function (pre) {
  pre = pre || {}; const E = msEsc;
  const recent = (MyStats._issues || []).filter((r) => r.kind !== "完成度未填");
  const opts = [];
  if (pre.item) opts.push({ item: pre.item, job_id: pre.job_id || null, wo: pre.wo || null, st: pre.st || null, d: pre.d || null });
  recent.forEach((r) => opts.push({ item: `${MyStats.kindName(r.kind)}　${String(r.work_date).slice(5).replace("-", "/")}　${r.work_order_no} ${r.station || ""}`, job_id: String(r.key || "").split("|")[1] || null, wo: r.work_order_no, st: r.station, d: r.work_date, sc: r.kind === MyStats.SC_KIND ? String(r.key).split("|")[2] || null : null }));
  opts.push({ item: mt("a_other"), job_id: null });
  MyStats._apOpts = opts;
  let m = document.getElementById("msApModal");
  if (!m) { m = document.createElement("div"); m.id = "msApModal"; m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:80;display:flex;align-items:center;justify-content:center;padding:14px"; document.body.appendChild(m); }
  m.innerHTML = `<div style="background:#182030;color:#e8edf5;border:1px solid #2a3649;border-radius:16px;padding:18px;max-width:460px;width:100%;max-height:92vh;overflow:auto">
    <h3 style="margin:0 0 4px">${mt("a_modal")}</h3><div id="msApHint" style="font-size:12px;opacity:.7">${mt("a_hint")}</div>
    <label style="display:block;font-size:13px;opacity:.7;margin:12px 0 4px">${mt("a_item")}</label><select id="msApItem" style="width:100%;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px">${opts.map((o, i) => `<option value="${i}">${E(o.item)}</option>`).join("")}</select>
    <label style="display:block;font-size:13px;opacity:.7;margin:12px 0 4px">${mt("a_what")}</label><select id="msApKind" style="width:100%;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px"><option value="fix">${mt("a_fix")}</option><option value="deny">${mt("a_deny")}</option><option value="team">${mt("a_team")}</option><option value="other">${mt("a_other")}</option><option value="void">${mt("a_void")}</option></select>
    <div id="msApTimeBox"><label style="display:block;font-size:13px;opacity:.7;margin:12px 0 4px">${mt("a_time")}</label><input id="msApTime" type="datetime-local" style="width:100%;box-sizing:border-box;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px"></div>
    <label style="display:block;font-size:13px;opacity:.7;margin:12px 0 4px">${mt("a_note")}</label><textarea id="msApNote" placeholder="${E(mt("a_ph"))}" style="width:100%;box-sizing:border-box;min-height:84px;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px;font-family:inherit"></textarea>
    <div style="display:flex;gap:10px;margin-top:14px"><button type="button" class="btn ghost" style="flex:1" id="msApCancel">${mt("a_cancel")}</button><button type="button" class="btn primary" style="flex:1" id="msApSend">${mt("a_send")}</button></div></div>`;
  const kindSel = m.querySelector("#msApKind"), timeBox = m.querySelector("#msApTimeBox");
  const itemSel = m.querySelector("#msApItem");
  const fillItems = (list) => { MyStats._apOpts = list; itemSel.innerHTML = list.map((o, i) => `<option value="${i}">${E(o.item)}</option>`).join(""); };
  // 「作廢」要選的是自己最近的報工（缺失清單只有有問題的那幾筆，不夠用）
  const jobOpts = async () => {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const { data } = await sb.from("jobs").select("id,work_order_no,station,start_at,end_at,qty,status")
      .eq("employee_id", App.ME.id).neq("status", "void").gte("start_at", since).order("start_at", { ascending: false }).limit(40);
    return (data || []).map((j) => ({ item: `${fmtDate(j.start_at).slice(5).replace("-", "/")} ${fmtTime(j.start_at)}　${j.work_order_no} ${j.station || ""}${j.qty != null ? "　" + j.qty : ""}${j.status !== "done" ? "　(" + mt("a_void_run") + ")" : ""}`, job_id: j.id, wo: j.work_order_no, st: j.station, d: fmtDate(j.start_at) }));
  };
  kindSel.onchange = async () => {
    timeBox.style.display = kindSel.value === "fix" ? "" : "none";
    if (kindSel.value === "void") {
      const l = await jobOpts();
      fillItems(l.length ? l : [{ item: mt("a_void_none"), job_id: null }]);
    } else if (itemSel.dataset.mode === "void") fillItems(opts);
    itemSel.dataset.mode = kindSel.value === "void" ? "void" : "";
    const hh = m.querySelector("#msApHint"); if (hh) hh.textContent = kindSel.value === "void" ? mt("a_void_hint") : mt("a_hint");
  };
  // 前站未自主檢：只有一種申訴（我有做自主檢），不用選類型、不用填時間；主管通過後這筆缺失自動撤銷
  const denyOpt = kindSel.querySelector('option[value="deny"]');
  const scSync = () => {
    const o = MyStats._apOpts[Number(itemSel.value)] || {}, isSc = !!o.sc && itemSel.dataset.mode !== "void";
    if (isSc) { kindSel.value = "deny"; timeBox.style.display = "none"; }
    else if (kindSel.disabled) { kindSel.value = "fix"; timeBox.style.display = ""; }
    kindSel.disabled = isSc;
    if (denyOpt) denyOpt.textContent = isSc ? mt("a_sc") : mt("a_deny");
    const hh = m.querySelector("#msApHint"); if (hh && kindSel.value !== "void") hh.textContent = isSc ? mt("a_sc_hint") : mt("a_hint");
  };
  itemSel.onchange = scSync;
  if (pre.kind) { kindSel.value = pre.kind; kindSel.onchange(); }
  scSync();
  m.querySelector("#msApCancel").onclick = () => m.remove();
  m.querySelector("#msApSend").onclick = App.once("appeal", "#msApSend", async () => {
    const note = m.querySelector("#msApNote").value.trim(), kind = kindSel.value, o = MyStats._apOpts[Number(m.querySelector("#msApItem").value)] || {};
    if (kind === "void" && !o.job_id) return;   // 沒選到報工就不能送作廢
    if (!note) { const ta = m.querySelector("#msApNote"); ta.style.borderColor = "#ff7a87"; ta.placeholder = mt("a_need"); return; }
    const tv = m.querySelector("#msApTime").value;
    const row = { employee_id: App.ME.id, kind, item: o.item, job_id: o.job_id || null, work_order_no: o.wo || null, station: o.st || null, work_date: o.d || null, actual_end: kind === "fix" && tv ? new Date(tv).toISOString() : null, note };
    if (await App.appealDup(row)) return toast(t("ap_dup"), "err");
    let { error } = await sb.from("appeals").insert(o.sc && kind === "deny" ? Object.assign({ selfcheck_id: o.sc }, row) : row);
    if (error && o.sc) ({ error } = await sb.from("appeals").insert(row));   // 資料庫還沒升級（沒有 selfcheck_id 欄位）：照一般申訴送
    if (error) { toast(mt("a_fail"), "err"); return; }
    toast(mt("a_sent"), "ok"); m.remove(); MyStats._apOpen = true; MyStats.render();
  });
};

// ============================================================
//  員工在「報工紀錄」自己的那一列按「申請更正」：作廢整筆，或修改數量／報廢／結束時間／備註
//  送出 → 申訴處理（主管通過後自動改好，並記下改前改後）。資料表：appeals（_live_v107、_live_v110）
// ============================================================
Object.assign(MyStats.TX.zh, {
  c_btn: "申請更正", c_pend: "申請中", c_void: "已作廢", c_title: "申請更正這一筆報工", c_hint: "送出後主管會確認，通過後系統會自動改好。",
  c_act: "你要做什麼？", c_act_void: "作廢整筆（我報錯單了）", c_act_edit: "修改內容（數量、報廢、時間或備註填錯）",
  c_qty: "完成數量", c_scrap: "報廢數量", c_end: "結束時間", c_note: "備註", c_why: "原因（必填）", c_why_ph: "例：數量打錯，實際做 12 顆",
  c_cancel: "取消", c_send: "送出給主管", c_need: "請寫原因，主管才知道怎麼處理", c_none: "你沒有改任何欄位", c_sent: "已送出給主管", c_fail: "送出失敗，請稍後再試",
  c_now: "目前", a_edit: "修改：報工內容填錯", a_add: "補登：忘記報工",
});
Object.assign(MyStats.TX.vi, {
  c_btn: "Xin sửa", c_pend: "Đang chờ", c_void: "Đã hủy", c_title: "Xin sửa lần báo công này", c_hint: "Sau khi gửi quản lý sẽ xác nhận; nếu được duyệt hệ thống tự sửa.",
  c_act: "Bạn muốn làm gì?", c_act_void: "Hủy cả lần này (tôi báo nhầm lệnh)", c_act_edit: "Sửa nội dung (sai số lượng, phế phẩm, giờ hoặc ghi chú)",
  c_qty: "Số lượng hoàn thành", c_scrap: "Số lượng phế phẩm", c_end: "Giờ kết thúc", c_note: "Ghi chú", c_why: "Lý do (bắt buộc)", c_why_ph: "VD: nhập sai số lượng, thực tế làm 12 cái",
  c_cancel: "Hủy", c_send: "Gửi cho quản lý", c_need: "Hãy viết lý do để quản lý biết cách xử lý", c_none: "Bạn chưa sửa mục nào", c_sent: "Đã gửi cho quản lý", c_fail: "Gửi thất bại, vui lòng thử lại",
  c_now: "Hiện tại", a_edit: "Sửa: nhập sai nội dung báo công", a_add: "Bổ sung: quên báo công",
});

Object.assign(MyStats.TX.zh, {
  c_wo: "工單號碼", c_station: "工站", c_machine: "機台", c_start: "開始時間", c_nomc: "不用機台", c_was: "原本",
  c_add_btn: "忘記報工？申請補登", c_add_title: "補一筆忘記報的工", c_add_hint: "每一格都要填。主管通過後才會產生紀錄。", c_edit_hint: "只要改錯的地方，改過的格子會變黃色。主管通過後才生效。",
  c_c_act_edit: "修改內容", c_all: "每一格都要填", c_order: "結束時間要晚於開始時間，而且不能晚於現在", c_nowo: "沒有這張工單號碼", c_batch: "合併報工在這裡只能改數量和備註；要改結束時間，請在申訴選「忘記按結束／暫停」。", c_mc: "這個工站要選機台",
});
Object.assign(MyStats.TX.vi, {
  c_wo: "Số lệnh", c_station: "Công đoạn", c_machine: "Máy", c_start: "Giờ bắt đầu", c_nomc: "Không dùng máy", c_was: "Cũ",
  c_add_btn: "Quên báo công? Xin bổ sung", c_add_title: "Bổ sung lần báo công bị quên", c_add_hint: "Phải điền tất cả. Quản lý duyệt mới tạo bản ghi.", c_edit_hint: "Chỉ sửa chỗ sai, ô đã sửa sẽ có màu vàng. Quản lý duyệt mới có hiệu lực.",
  c_c_act_edit: "Sửa nội dung", c_all: "Phải điền tất cả các ô", c_order: "Giờ kết thúc phải sau giờ bắt đầu và không được sau hiện tại", c_nowo: "Không có số lệnh này", c_batch: "Ở đây báo công gộp chỉ sửa được số lượng và ghi chú; muốn sửa giờ kết thúc, hãy khiếu nại và chọn “Quên bấm kết thúc / tạm dừng”.", c_mc: "Công đoạn này phải chọn máy",
});

// j 有值＝修改那一筆（或作廢）；j 為 null＝忘記報工、申請補登
// v134 扣午休 12:00-13:00／晚餐 18:00-18:30：算這段報工還可以扣幾分鐘（已按暫停的部分不重複扣）
window.BreakCut = function (startMs, endMs, pauses, pausedMin) {
  const out = { lunch: 0, dinner: 0 };
  if (!startMs || !endMs || endMs <= startMs) return out;
  const at = (h, m) => { const d = new Date(startMs); d.setHours(h, m, 0, 0); return d.getTime(); };
  [["lunch", at(12, 0), at(13, 0)], ["dinner", at(18, 0), at(18, 30)]].forEach(([k, w1, w2]) => {
    const s = Math.max(startMs, w1), e = Math.min(endMs, w2), over = Math.max(0, (e - s) / 60000);
    let done = (pauses || []).filter((p) => p.resumed_at).reduce((a, p) => a + Math.max(0, (Math.min(new Date(p.resumed_at).getTime(), e) - Math.max(new Date(p.created_at).getTime(), s)) / 60000), 0);
    if ((pauses || []).some((p) => !p.resumed_at && new Date(p.created_at).getTime() >= w1 - 1800000 && new Date(p.created_at).getTime() <= w2)) done = Math.min(over, Number(pausedMin) || 0);
    out[k] = Math.round(Math.max(0, over - done));
  });
  return out;
};
Object.assign(window.I18N.zh, { cut_lunch: "沒按暫停，扣午休 12:00–13:00", cut_dinner: "沒按暫停，扣晚餐 18:00–18:30", cut_min: "（扣 {n} 分）", cut_na: "（這筆沒有可扣的）", cut_sum: "扣完工時：{a} 分 － {b} 分 ＝ {c} 分" });
Object.assign(window.I18N.vi, { cut_lunch: "Quên tạm dừng, trừ giờ nghỉ trưa 12:00–13:00", cut_dinner: "Quên tạm dừng, trừ giờ ăn tối 18:00–18:30", cut_min: " (trừ {n} phút)", cut_na: " (không có gì để trừ)", cut_sum: "Giờ công sau khi trừ: {a} − {b} = {c} phút" });

MyStats.openCorrect = async function (j, onDone) {
  await Report.ensureMachines();
  const hasCut = !(j && j.batch_id) && !(await sb.from("appeals").select("cut_lunch").limit(1)).error;   // 資料庫有 v134 才顯示
  let pauses = [], pausedMin = 0;
  if (hasCut && j) {
    const [pr, jr] = await Promise.all([sb.from("job_pauses").select("created_at,resumed_at").eq("job_id", j.id), sb.from("jobs").select("paused_minutes").eq("id", j.id).maybeSingle()]);
    pauses = pr.data || []; pausedMin = Number(jr.data && jr.data.paused_minutes) || 0;
  }
  const E = msEsc, add = !j, batch = !!(j && j.batch_id), inp = "width:100%;box-sizing:border-box;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px";
  const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const old = add ? { wo: "", station: "", machine: "", start: "", end: "", qty: "", scrap: "0", note: "" }
    : { wo: j.work_order_no || "", station: j.station || "", machine: j.machine || "", start: toLocal(j.start_at), end: toLocal(j.end_at), qty: String(j.qty ?? ""), scrap: String(j.scrap_qty ?? ""), note: j.note || "" };
  const item = add ? "" : `${fmtDate(j.start_at).slice(5).replace("-", "/")} ${fmtTime(j.start_at)}　${j.work_order_no} ${j.station || ""}`;
  let m = document.getElementById("msCorrModal");
  if (!m) { m = document.createElement("div"); m.id = "msCorrModal"; m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:80;display:flex;align-items:center;justify-content:center;padding:14px"; document.body.appendChild(m); }
  const wrap = (k, label, field) => `<div><label style="display:block;font-size:13px;opacity:.7;margin:10px 0 3px">${label}</label>${field}<div data-was="${k}" style="font-size:12px;color:#fbbf24"></div></div>`;
  const box = (k, label, type) => wrap(k, label, `<input data-k="${k}" type="${type}" ${type === "number" ? 'step="any" min="0"' : ""} value="${E(old[k])}" style="${inp}">`);
  const sel = (k, label, list) => wrap(k, label, `<select data-k="${k}" style="${inp}">${[...new Set(["", ...list, old[k]])].map((v) => `<option value="${E(v)}"${v === old[k] ? " selected" : ""}>${E(v || (k === "machine" ? mt("c_nomc") : "—"))}</option>`).join("")}</select>`);
  const fields = (batch ? "" : box("wo", mt("c_wo"), "text") + sel("station", mt("c_station"), Report.stationList()) + sel("machine", mt("c_machine"), Report.machineList().map((x) => x.code))
    + box("start", mt("c_start"), "datetime-local") + box("end", mt("c_end"), "datetime-local"))
    + box("qty", mt("c_qty"), "number") + box("scrap", mt("c_scrap"), "number") + (add ? "" : box("note", mt("c_note"), "text"));
  const radio = (v, label, on) => `<label style="display:block;margin:4px 0"><input type="radio" name="msCorrKind" value="${v}"${on ? " checked" : ""} style="width:18px!important;height:18px;display:inline-block;margin:0 8px 0 0;vertical-align:middle"> ${label}</label>`;
  m.innerHTML = `<div style="background:#182030;color:#e8edf5;border:1px solid #2a3649;border-radius:16px;padding:18px;max-width:560px;width:100%;max-height:92vh;overflow:auto">
    <h3 style="margin:0 0 4px">${mt(add ? "c_add_title" : "c_title")}</h3>${add ? "" : `<div style="font-weight:700;margin-top:6px">${E(item)}</div>`}<div style="font-size:12px;opacity:.7">${mt(add ? "c_add_hint" : "c_edit_hint")}${batch ? "　" + mt("c_batch") : ""}</div>
    ${add ? "" : `<div style="margin-top:12px">${radio("edit", mt("c_c_act_edit"), true)}${radio("void", mt("c_act_void"))}</div>`}
    <div id="msCorrEdit" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));column-gap:10px">${fields}</div>
    ${hasCut ? `<div id="msCut" style="margin-top:12px">${["lunch", "dinner"].map((k) => `<label style="display:block;margin:6px 0"><input type="checkbox" data-cut="${k}" style="width:18px!important;height:18px;display:inline-block;margin:0 8px 0 0;vertical-align:middle"> ${t("cut_" + k)}<span data-cutn="${k}" style="opacity:.7;font-size:13px"></span></label>`).join("")}<div id="msCutSum" style="color:#34d399;font-weight:700"></div></div>` : ""}
    <label style="display:block;font-size:13px;opacity:.7;margin:12px 0 4px">${mt("c_why")}</label><textarea id="msCWhy" placeholder="${E(mt("c_why_ph"))}" style="${inp};min-height:70px;font-family:inherit"></textarea>
    <div style="display:flex;gap:10px;margin-top:14px"><button type="button" class="btn ghost" style="flex:1" id="msCCancel">${mt("c_cancel")}</button><button type="button" class="btn primary" style="flex:1" id="msCSend">${mt("c_send")}</button></div></div>`;
  const kind = () => (add ? "add" : m.querySelector('input[name="msCorrKind"]:checked').value);
  const cuts = {};       // 勾了而且真的有得扣的分鐘數
  const drawCut = () => {
    if (!hasCut) return;
    const val = (k) => { const el = m.querySelector(`[data-k="${k}"]`); const v = el ? el.value : old[k]; return v ? new Date(!add && v === old[k] ? j[k + "_at"] : v).getTime() : 0; };
    const a = val("start"), b = val("end"), n = BreakCut(a, b, pauses, pausedMin);
    let sum = 0;
    ["lunch", "dinner"].forEach((k) => {
      const box = m.querySelector(`[data-cut="${k}"]`);
      box.disabled = !n[k]; if (!n[k]) box.checked = false;
      cuts[k] = box.checked ? n[k] : 0; sum += cuts[k];
      m.querySelector(`[data-cutn="${k}"]`).textContent = n[k] ? t("cut_min", { n: n[k] }) : t("cut_na");
    });
    const work = Math.max(0, Math.round((b - a) / 60000 - pausedMin));
    m.querySelector("#msCutSum").textContent = sum ? t("cut_sum", { a: work, b: sum, c: Math.max(0, work - sum) }) : "";
  };
  m.querySelectorAll('input[name="msCorrKind"]').forEach((r) => { r.onchange = () => { m.querySelector("#msCorrEdit").style.display = kind() === "edit" ? "grid" : "none"; }; });
  const get = (k) => { const el = m.querySelector(`[data-k="${k}"]`); return el ? el.value.trim() : old[k]; };
  const onEdit = () => {
    const st = get("station"), mc = m.querySelector('[data-k="machine"]');
    if (mc) { const off = !!st && Report.noMachine(st); if (off) mc.value = ""; else if (mc.disabled) mc.value = old.machine; mc.disabled = off; }
    if (add) return;
    m.querySelectorAll("[data-k]").forEach((el) => {
      const k = el.dataset.k, diff = el.value.trim() !== old[k];
      el.style.background = diff ? "#3a3217" : "#0f1722"; el.style.borderColor = diff ? "#fbbf24" : "#2a3649";
      m.querySelector(`[data-was="${k}"]`).textContent = diff ? mt("c_was") + "：" + (old[k].replace("T", " ") || "—") : "";
    });
  };
  m.querySelector("#msCorrEdit").oninput = () => { onEdit(); drawCut(); }; m.querySelector("#msCorrEdit").onchange = () => { onEdit(); drawCut(); };
  if (hasCut) m.querySelector("#msCut").onchange = drawCut;
  m.querySelectorAll('input[name="msCorrKind"]').forEach((r) => r.addEventListener("change", () => { if (hasCut) m.querySelector("#msCut").style.display = kind() === "void" ? "none" : ""; }));
  drawCut();
  m.querySelector("#msCCancel").onclick = () => m.remove();
  m.querySelector("#msCSend").onclick = App.once("appeal", "#msCSend", async () => {
    const why = m.querySelector("#msCWhy").value.trim(), k = kind();
    if (!why) { const ta = m.querySelector("#msCWhy"); ta.style.borderColor = "#ff7a87"; ta.placeholder = mt("c_need"); return; }
    const row = { employee_id: App.ME.id, kind: k, item, job_id: add ? null : j.id, work_order_no: add ? null : j.work_order_no || null, station: add ? null : j.station || null, work_date: add ? null : fmtDate(j.start_at), note: why };
    if (k !== "void") {
      const changed = (key) => add || get(key) !== old[key];
      const num = (key) => (changed(key) && get(key) !== "" && isFinite(Number(get(key))) ? Number(get(key)) : null);
      const time = (key) => (changed(key) && get(key) ? new Date(get(key)).toISOString() : null);
      const text = (key) => (changed(key) ? get(key) : null);
      if (add && (!get("wo") || !get("station") || !get("start") || !get("end") || get("qty") === "" || get("scrap") === "" || (!Report.noMachine(get("station")) && !get("machine")))) { toast(mt("c_all"), "err"); return; }
      if ((changed("start") || changed("end")) && get("start") && get("end") && (get("end") <= get("start") || new Date(get("end")) > new Date())) { toast(mt("c_order"), "err"); return; }
      if (!add && !batch && changed("station") && !Report.noMachine(get("station")) && !get("machine")) { toast(mt("c_mc"), "err"); return; }
      row.new_qty = num("qty"); row.new_scrap = num("scrap"); row.new_end = time("end");
      if (!add) row.new_note = text("note");
      const extra = { new_wo: text("wo") || null, new_station: text("station") || null, new_machine: text("machine"), new_start: time("start") };
      Object.keys(extra).forEach((x) => { if (extra[x] != null) row[x] = extra[x]; });
      drawCut();
      if (cuts.lunch) row.cut_lunch = true;
      if (cuts.dinner) row.cut_dinner = true;
      if (!add && ["new_qty", "new_scrap", "new_end", "new_note", ...Object.keys(extra)].every((x) => row[x] == null) && !row.cut_lunch && !row.cut_dinner) { toast(mt("c_none"), "err"); return; }
      const wo = get("wo");
      if (add || row.new_wo != null || row.new_qty != null || row.new_scrap != null) {
        const { data: w } = await sb.from("work_orders").select("qty").eq("work_order_no", wo).maybeSingle();
        if (!w && (add || row.new_wo != null)) { toast(mt("c_nowo"), "err"); return; }
        if (!App.qtyGuard(wo, Number(get("qty")) || 0, Number(get("scrap")) || 0, w && w.qty, (x) => toast(x, "err"))) return;
      }
      if (add) {
        row.item = `${mt("c_add_btn")}　${get("start").slice(5, 10).replace("-", "/")} ${wo} ${get("station")}`;
        row.work_order_no = wo; row.station = get("station"); row.work_date = get("start").slice(0, 10);
      }
    }
    if (await App.appealDup(row)) return toast(t("ap_dup"), "err");
    const { error } = await sb.from("appeals").insert(row);
    if (error) { toast(mt("c_fail"), "err"); return; }
    toast(mt("c_sent"), "ok"); m.remove(); if (onDone) onDone();
  });
};

// v126 前站未自主檢：文字
Object.assign(window.I18N.zh, { ms_flaw: "缺失", ms_k_selfcheck: "沒做自主檢（被下一站退回）", ms_sc_detail: "下一站「{st}」開工前確認：這一站沒有自主檢，已退回。請補做自主檢。" });
Object.assign(window.I18N.vi, { ms_flaw: "Thiếu sót", ms_k_selfcheck: "Chưa tự kiểm (bị công đoạn sau trả về)", ms_sc_detail: "Công đoạn sau «{st}» xác nhận trước khi làm: công đoạn này chưa tự kiểm, đã trả về. Hãy tự kiểm bổ sung." });
Object.assign(MyStats.TX.zh, { a_sc: "申訴：我有做自主檢，不應該算我", a_sc_hint: "送出後主管會確認，通過後這筆缺失會自動撤銷。" });
Object.assign(MyStats.TX.vi, { a_sc: "Khiếu nại: tôi đã tự kiểm, không nên tính cho tôi", a_sc_hint: "Sau khi gửi quản lý sẽ xác nhận; nếu được duyệt thiếu sót này sẽ tự hủy." });
