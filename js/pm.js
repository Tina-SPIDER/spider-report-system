// ============================================================
//  協助生產管理（Tina 2026-12-15）：指定人員一鍵開始／結束，工單可打可不打（沒打就記成站名）、不用機台，只記時間。
//  做法跟巡檢卡一樣；只掛在 Floor／Report 外面，不改原本的檔案。
// ============================================================
(function () {
  const PM = (window.PM = { NAME: "協助生產管理", jobs: [], busy: false });
  // 看得到這顆鈕的人（employees.id）：劉義春、鍾政興。要增減改這一行
  PM.IDS = ["4a2b53df-36e9-4003-8b14-d31b81e55462", "2cd6adb8-31b1-4931-ab06-2f368178d561"];

  Object.assign(window.I18N.zh, {
    pm_title: "協助生產管理", pm_start: "▶ 開始協助生產管理", pm_end: "■ 結束協助生產管理", pm_now: "計時中",
    pm_today: "今天累計 {t}", pm_none: "今天還沒有紀錄", pm_ok: "開始計時：協助生產管理", pm_done: "結束，這次 {t}", pm_wo: "工單號碼（可以不填）", pm_for: "這次的工單：{w}",
  });
  Object.assign(window.I18N.vi, {
    pm_title: "Hỗ trợ quản lý sản xuất", pm_start: "▶ Bắt đầu hỗ trợ quản lý SX", pm_end: "■ Kết thúc hỗ trợ quản lý SX", pm_now: "Đang tính giờ",
    pm_today: "Hôm nay tổng {t}", pm_none: "Hôm nay chưa có", pm_ok: "Bắt đầu tính giờ: hỗ trợ quản lý SX", pm_done: "Đã kết thúc, lần này {t}", pm_wo: "Số lệnh (có thể để trống)", pm_for: "Lệnh lần này: {w}",
  });

  PM.mine = () => !!(window.App && App.ME && PM.IDS.includes(App.ME.id));
  PM.is = (j) => !!j && j.station === PM.NAME && !j.batch_id;
  PM.open = () => PM.jobs.find((j) => (j.status === "running" || j.status === "paused") && PM.is(j)) || null;
  PM.ms = (j, now) => {
    if (j.status === "done") return Number(j.work_minutes || 0) * 60000;
    const pz = j.status === "paused" && j.paused_at ? now - new Date(j.paused_at).getTime() : 0;
    return Math.max(0, now - new Date(j.start_at).getTime() - Number(j.paused_minutes || 0) * 60000 - pz);
  };
  const clock = (ms) => { const s = Math.floor(ms / 1000), p = (n) => String(n).padStart(2, "0"); return p(Math.floor(s / 3600)) + ":" + p(Math.floor((s % 3600) / 60)) + ":" + p(s % 60); };
  const hm = (min) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;

  PM.load = async function () {
    if (!PM.mine()) { PM.jobs = []; return PM.paint(); }
    const d = new Date(); d.setHours(0, 0, 0, 0);
    // 今天開始的，加上昨天以前忘了按結束的
    const { data, error } = await sb.from("jobs").select("id,status,start_at,paused_at,paused_minutes,work_minutes,station,work_order_no,batch_id")
      .eq("employee_id", App.ME.id).eq("station", PM.NAME)
      .or(`start_at.gte.${d.toISOString()},status.in.(running,paused)`);
    if (!error) PM.jobs = (data || []).filter((j) => j.status !== "void");
    PM.paint();
  };

  PM.html = function () {
    const open = PM.open();
    return `<div class="card fl-card fl-insp">
      <div class="fl-row"><h3 style="margin:0">🗂 ${t("pm_title")}</h3>
        ${open ? `<span class="badge go">${t("pm_now")}</span><span class="fl-timer" data-pm-timer></span>` : ""}</div>
      ${open && open.work_order_no !== PM.NAME ? `<div class="fl-sub" data-pm-for></div>` : ""}
      <div class="fl-sub" data-pm-today></div>
      ${open ? "" : `<input data-pm-wo maxlength="40" autocomplete="off" placeholder="${t("pm_wo")}" style="width:100%;margin-bottom:8px">`}
      <div class="fl-btns">${open ? `<button class="btn primary grow" data-pm="end">${t("pm_end")}</button>`
                                  : `<button class="btn go grow" data-pm="start">${t("pm_start")}</button>`}</div>
    </div>`;
  };

  // 放的位置跟巡檢一樣：沒在計時放頁面下面（巡檢卡上方），計時中移到最上面
  PM.paint = function () {
    ["home", "report"].forEach((view) => {
      const bottom = document.getElementById(view + "Insp"), top = document.getElementById(view + "Floor");
      if (!bottom || !top) return;
      let el = document.getElementById(view + "Pm");
      if (!el) { el = document.createElement("div"); el.id = view + "Pm"; }
      const anchor = PM.open() ? top : bottom;
      if (el.nextElementSibling !== anchor) anchor.parentNode.insertBefore(el, anchor);
      const html = PM.mine() ? PM.html() : "";
      if (el._h !== html) { el._h = html; el.innerHTML = html; }   // 內容沒變就不重畫，打到一半的字不會跳掉
      const inp = el.querySelector("[data-pm-wo]"), forEl = el.querySelector("[data-pm-for]");
      if (inp) { if (inp.value !== (PM.draft || "")) inp.value = PM.draft || ""; inp.oninput = () => { PM.draft = inp.value; }; }
      if (forEl) forEl.textContent = t("pm_for", { w: PM.open().work_order_no });
      el.querySelectorAll("[data-pm]").forEach((b) => (b.onclick = () => (b.dataset.pm === "start" ? PM.start() : PM.end(PM.open()?.id))));
    });
    PM.tick();
  };

  PM.tick = function () {
    if (!PM.mine()) return;
    const now = Date.now(), open = PM.open();
    document.querySelectorAll("[data-pm-timer]").forEach((el) => { if (open) el.textContent = "⏱ " + clock(PM.ms(open, now)); });
    const tot = PM.jobs.reduce((a, j) => a + PM.ms(j, now), 0);
    document.querySelectorAll("[data-pm-today]").forEach((el) => { el.textContent = PM.jobs.length ? t("pm_today", { t: hm(tot / 60000) }) : t("pm_none"); });
  };

  const after = async () => { await PM.load(); if (window.Floor && Floor.refreshLists) await Floor.refreshLists(); };
  PM.start = async function () {
    if (PM.busy) return;
    PM.busy = true;
    try {
      await PM.load();
      if (PM.open()) return;                       // 已經在計時（例如另一支手機按的）
      const { error } = await sb.rpc("start_job", { p_work_order_no: (PM.draft || "").trim() || PM.NAME, p_station: PM.NAME, p_machine: null });
      if (error) return toast(error.message, "err");
      PM.draft = "";
      toast(t("pm_ok"), "ok");
      await after();
    } finally { PM.busy = false; }
  };
  PM.end = async function (id) {
    if (PM.busy || !id) return;
    PM.busy = true;
    try {
      const { error } = await sb.rpc("end_job", { p_job_id: id, p_qty: 0, p_scrap: 0, p_note: null, p_work_content: PM.NAME });
      if (error) return toast(error.message, "err");
      await PM.load();
      const j = PM.jobs.find((x) => x.id === id);
      toast(t("pm_done", { t: hm(j ? Number(j.work_minutes || 0) : 0) }), "ok");
      if (window.Floor && Floor.refreshLists) await Floor.refreshLists();
    } finally { PM.busy = false; }
  };

  // 跟著現場工具一起重抓、重畫
  if (window.Floor) {
    const refresh = Floor.refresh, repaint = Floor.repaint;
    if (refresh) Floor.refresh = async function () { const r = await refresh.apply(this, arguments); PM.load(); return r; };
    if (repaint) Floor.repaint = function () {
      const r = repaint.apply(this, arguments);
      if (window.App && App.ME && PM.who !== App.ME.id) { PM.who = App.ME.id; PM.jobs = []; PM.draft = ""; PM.load(); } else PM.paint();   // 登入或換人先抓一次
      return r;
    };
  }
  // 進行中清單按「結束」：直接結束，不問數量
  if (window.Report && Report.openFinish) {
    const openFinish = Report.openFinish;
    Report.openFinish = function (id) {
      const j = (Report.jobs || []).find((x) => x.id === id);
      if (PM.is(j)) { PM.jobs = PM.jobs.some((x) => x.id === id) ? PM.jobs : PM.jobs.concat(j); return PM.end(id); }
      return openFinish.apply(this, arguments);
    };
  }
  setInterval(PM.tick, 1000);
})();
