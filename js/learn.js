// ============================================================
//  工作中學習＋製作程式（v140）
//    兩個都是「不用機台、不分段、不填數量」的站。
//    工作中學習：開工選師傅、寫學什麼。製作程式：電腦做程式，可跟機台同時計時，結束時記程式檔名。
// ============================================================
window.Learn = { STUDY: "工作中學習", PROG: "製作程式" };

Object.assign(window.I18N.zh, {
  ln_study_title: "工作中學習", ln_teacher: "跟的是哪位師傅（必選）", ln_pick: "請選擇", ln_what: "學的內容（選填）", ln_what_ph: "例：看師傅怎麼架夾具",
  ln_need_teacher: "請選師傅", ln_start: "開始學習", ln_end_study: "結束學習？（只記時間，不用填數量）",
  ln_prog_btn: "💻 開始製作程式（電腦）", ln_prog_title: "程式寫完了嗎？", ln_prog_yes: "寫完了，<br>結束", ln_prog_no: "還沒，<br>繼續計時", ln_file: "程式檔名／備註（選填）", ln_file_ph: "例：38607-OP1.NC 外徑粗車＋精車",
  ln_end: "結束", ln_cancel: "取消", ln_last_file: "上次程式檔", ln_prog_started: "已開始製作程式，機台那邊照常計時", ln_which_wo: "做哪一張工單的程式？", ln_tap_end: "點一下結束", ln_seg: "製作程式", ln_seg_on: "計時中", ln_seg_off: "點我開始", ln_prog_dup: "這張單的製作程式已經在計時了",
  ln_again_title: "這張單做過製作程式了", ln_again_q: "確定要再開始一次嗎？", ln_again_yes: "對，再做一次", ln_again_no: "按錯了，不要開始",
});
Object.assign(window.I18N.vi, {
  ln_study_title: "Học trong khi làm", ln_teacher: "Học theo thợ nào (bắt buộc)", ln_pick: "Chọn", ln_what: "Nội dung học (không bắt buộc)", ln_what_ph: "VD: xem thợ gá đồ gá",
  ln_need_teacher: "Hãy chọn thợ", ln_start: "Bắt đầu học", ln_end_study: "Kết thúc học? (chỉ tính giờ, không cần số lượng)",
  ln_prog_btn: "💻 Bắt đầu viết chương trình (máy tính)", ln_prog_title: "Đã viết xong chương trình chưa?", ln_prog_yes: "Xong rồi,<br>kết thúc", ln_prog_no: "Chưa,<br>tính giờ tiếp", ln_file: "Tên file chương trình / ghi chú (không bắt buộc)", ln_file_ph: "VD: 38607-OP1.NC tiện thô + tinh",
  ln_end: "Kết thúc", ln_cancel: "Hủy", ln_last_file: "File chương trình lần trước", ln_prog_started: "Đã bắt đầu viết chương trình, máy vẫn tính giờ", ln_which_wo: "Viết chương trình cho lệnh nào?", ln_tap_end: "Bấm để kết thúc", ln_seg: "Viết CT", ln_seg_on: "Đang tính", ln_seg_off: "Bấm để bắt đầu", ln_prog_dup: "Chương trình của lệnh này đang tính giờ rồi",
  ln_again_title: "Lệnh này đã viết chương trình rồi", ln_again_q: "Chắc chắn bắt đầu lại?", ln_again_yes: "Đúng, làm lại", ln_again_no: "Bấm nhầm, không bắt đầu",
});

(function () {
  const L = window.Learn;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const foot = (ok, no) => `<div style="height:14px"></div><div class="row"><button type="button" class="btn ghost grow" data-no>${no || t("ln_cancel")}</button><button type="button" class="btn primary grow" data-ok>${ok}</button></div>`;

  L.isProg = (station) => String(station || "").startsWith(L.PROG + "-");
  L.is = (station) => station === L.STUDY || L.isProg(station);
  // 機台站 → 對應的程式站（CNC車床加工 → 製作程式-CNC車床），報表才分得出是哪一種機台的程式
  L.progStation = (station) => L.PROG + "-" + (String(station || "").match(/^(CNC車床|CNC銑床|CNC研磨|線切割)/) || ["", ""])[1];
  // 哪些站要多一顆「製作程式」
  L.needsProg = (station) => /^(CNC車床|CNC銑床|CNC研磨|線切割)/.test(String(station || ""));

  // 開工前問師傅與內容；取消回 null
  L.askStudy = async function () {
    const { data } = await sb.from("employees").select("id,name,active").order("name");
    const names = (data || []).filter((e) => e.active !== false && e.id !== (App.ME && App.ME.id)).map((e) => e.name);
    return new Promise((done) => {
      const c = Batch.modal(`
        <h3>🎓 ${t("ln_study_title")}</h3>
        <label>${t("ln_teacher")}</label>
        <select id="lnTeacher"><option value="">${t("ln_pick")}</option>${names.map((n) => `<option>${esc(n)}</option>`).join("")}</select>
        <label>${t("ln_what")}</label>
        <input id="lnWhat" maxlength="200" placeholder="${t("ln_what_ph")}">
        ${foot(t("ln_start"))}`);
      c.querySelector("[data-no]").onclick = () => { Batch.close(); done(null); };
      c.querySelector("[data-ok]").onclick = () => {
        const who = c.querySelector("#lnTeacher").value, what = c.querySelector("#lnWhat").value.trim();
        if (!who) return toast(t("ln_need_teacher"), "err");
        Batch.close();
        done("跟 " + who + (what ? "｜" + what : ""));
      };
    });
  };

  const finish = async (job, content) => {
    const { error } = await sb.rpc("end_job", { p_job_id: job.id, p_qty: 0, p_scrap: 0, p_note: null, p_work_content: content || null });
    if (error) return toast(friendlyErr(error), "err");
    toast(t("ok"), "ok");
    await Report.loadRunning();
    if (window.Home) Home.refreshIfActive();
  };

  // 結束：學習直接確認；程式問檔名
  L.end = function (job) {
    const study = job.station === L.STUDY;
    const c = Batch.modal(`
      <h3>${study ? t("ln_end_study") : t("ln_prog_title")}</h3>
      <p class="muted" style="margin:0 0 8px">${esc(job.work_order_no)}　${study ? esc(job.work_content || "") : t("ln_seg") + "（" + esc(job.station.split("-")[1]) + "）"}</p>
      ${study ? "" : `<label>${t("ln_file")}</label><input id="lnFile" maxlength="200" placeholder="${t("ln_file_ph")}" value="${esc(job.work_content || "")}">`}
      ${study ? foot(t("ln_end")) : foot(t("ln_prog_yes"), t("ln_prog_no"))}`);
    c.querySelector("[data-no]").onclick = Batch.close;
    c.querySelector("[data-ok]").onclick = () => {
      const content = study ? job.work_content : c.querySelector("#lnFile").value.trim();
      Batch.close();
      finish(job, content);
    };
  };

  const running = (wo, st) => (Report.jobs || []).find((x) => x.work_order_no === wo && x.station === st);
  // 段落列裡的「製作程式」鈕：沒在做＝點一下開始；計時中＝點一下結束。合併報工傳整批的工單
  L.segButton = function (j, wos) {
    const st = L.progStation(j.station), p = (wos || [j.work_order_no]).map((w) => running(w, st)).find(Boolean);
    const min = p ? Math.max(0, Math.round((Date.now() - new Date(p.start_at).getTime()) / 60000 - Number(p.paused_minutes || 0))) : 0;
    return `<button class="btn small ${p ? "ln-on" : "ghost"}" data-act="prog" data-wo="${esc(wos ? "" : j.work_order_no)}" data-st="${esc(j.station)}">${t("ln_seg")}<small>${p ? t("ln_seg_on") + " " + min + " " + t("bt_min") : t("ln_seg_off")}</small></button>`;
  };

  // 合併報工：程式只記在一張工單上，先問是哪一張（整批只有一張就不問）
  L.batchProg = function (b) {
    const wos = (b.items || []).map((i) => i.wo);
    if (wos.length === 1) return L.startProg(wos[0], b.station);
    const st = L.progStation(b.station);
    const c = Batch.modal(`
      <h3>💻 ${t("ln_which_wo")}</h3>
      <div class="rw-opts">${wos.map((w, k) => `<button type="button" class="btn ghost rw-opt" data-k="${k}">${esc(Batch.woName ? Batch.woName(w) : w)}<small>${running(w, st) ? t("ln_seg_on") + "　" + t("ln_tap_end") : t("ln_seg_off")}</small></button><div class="muted" style="font-size:13px" data-lastprog="${esc(w)}"></div>`).join("")}</div>
      <div style="height:14px"></div>
      <button type="button" class="btn ghost" style="width:100%" data-no>${t("ln_cancel")}</button>`);
    c.querySelector("[data-no]").onclick = Batch.close;
    c.querySelectorAll("[data-k]").forEach((bn) => (bn.onclick = () => { Batch.close(); L.startProg(wos[Number(bn.dataset.k)], b.station); }));
    L.fillLast(c);
  };
  // 報工清單重讀後，合併報工卡上的程式鈕跟著更新
  L.refreshBatch = function () {
    if (window.Batch && (Batch.open || []).some((b) => L.needsProg(b.station))) Batch.drawOpen();
  };

  // 這張單這一種程式做過了：再開始前先問（免得點錯）。查不到紀錄就照常開始
  L.confirmAgain = async function (wo, st) {
    const { data, error } = await sb.rpc("wo_done_jobs", { p_wos: [wo] });
    const done = error ? [] : (data || []).filter((j) => j.station === st);
    if (!done.length) return true;
    const last = done[done.length - 1];                       // 函式照結束時間排，最後一筆＝最近一次
    const r = await sb.rpc("prog_last", { p_wo: wo });
    const file = ((r.error ? [] : r.data) || []).find((x) => x.work_order_no === wo && x.station === st);
    return new Promise((res) => {
      const c = Batch.modal(`
        <h3>💻 ${t("ln_again_title")}</h3>
        <p style="margin:0 0 4px">${esc(wo)}　${esc(last.employee_name)} ${last.end_at ? fmtDate(last.end_at) : ""}</p>
        ${file ? `<p class="muted" style="margin:0 0 4px">${t("ln_last_file")}：${esc(file.content)}</p>` : ""}
        <p style="margin:8px 0 12px">${t("ln_again_q")}</p>
        <div class="row"><button type="button" class="btn ghost grow" data-no>${t("ln_again_no")}</button><button type="button" class="btn primary grow" data-ok>${t("ln_again_yes")}</button></div>`);
      c.querySelector("[data-no]").onclick = () => { Batch.close(); res(false); };
      c.querySelector("[data-ok]").onclick = () => { Batch.close(); res(true); };
    });
  };

  L.startProg = async function (wo, machineStation) {
    const st = L.progStation(machineStation);
    const cur = running(wo, st);
    if (cur) return L.end(cur);
    if (L.starting) return;
    L.starting = true;
    try {
    if (!(await L.confirmAgain(wo, st))) return;
    const { error } = await sb.rpc("start_job", { p_work_order_no: wo, p_station: st, p_machine: null });
    if (error) return toast(friendlyErr(error), "err");
    toast(t("ln_prog_started"), "ok");
    await Report.loadRunning();
    } finally { L.starting = false; }
  };

  // 開始架模／加工代表程式做好了：同工單的製作程式還在計時就直接跳結束視窗（按取消＝繼續做）
  L.askDone = function (machineJobId) {
    const m = (Report.jobs || []).find((j) => j.id === machineJobId);
    if (m) L.askDoneFor([m.work_order_no], m.station);
  };
  L.askDoneFor = function (wos, station) {
    if (!L.needsProg(station)) return;
    const p = wos.map((w) => running(w, L.progStation(station))).find(Boolean);
    if (p) L.end(p);
  };

  // 上次做的程式檔（同工單或同料號）；資料庫還沒升級就什麼都不顯示
  L.cache = {};
  L.fillLast = function (root) {
    root.querySelectorAll("[data-lastprog]").forEach(async (el) => {
      const wo = el.dataset.lastprog;
      if (!L.cache[wo]) L.cache[wo] = sb.rpc("prog_last", { p_wo: wo }).then((r) => (r.error ? [] : r.data || []), () => []);
      const rows = await L.cache[wo];
      el.innerHTML = rows.map((r) => `📄 ${t("ln_last_file")}：${r.station ? esc(String(r.station).split("-")[1] || "") + "　" : ""}<b>${esc(r.content)}</b> <small class="muted">${esc(r.name)} ${r.end_at ? fmtDate(r.end_at) : ""}</small>`).join("<br>");
    });
  };
})();

// ---------- 主管：學習報表（報工紀錄頁的按鈕） ----------
(function () {
  const L = window.Learn;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  L.report = async function () {
    const now = new Date(), ym = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    const c = Batch.modal(`
      <h3>${t("ln_rep")}</h3>
      <input type="month" id="lnMonth" value="${ym}">
      <div id="lnRows" style="margin-top:10px;max-height:55vh;overflow:auto"></div>
      <div style="height:14px"></div>
      <button type="button" class="btn ghost" style="width:100%" data-no>${t("ln_close")}</button>`, true);
    c.querySelector("[data-no]").onclick = Batch.close;
    const load = async () => {
      const box = c.querySelector("#lnRows"), [y, m] = c.querySelector("#lnMonth").value.split("-").map(Number);
      if (!y) return;
      const { data, error } = await sb.from("jobs")
        .select("work_order_no,work_content,work_minutes,start_at,status,employees(name)")
        .eq("station", L.STUDY).gte("start_at", new Date(y, m - 1, 1).toISOString()).lt("start_at", new Date(y, m, 1).toISOString())
        .order("start_at", { ascending: false }).limit(1000);
      if (error) return (box.textContent = friendlyErr(error));
      const rows = (data || []).filter((j) => j.status !== "void");
      if (!rows.length) return (box.innerHTML = `<p class="muted">${t("ln_rep_none")}</p>`);
      const total = rows.reduce((a, j) => a + Number(j.work_minutes || 0), 0);
      box.innerHTML = `<table class="bt-table"><tr><th>${t("date")}</th><th>${t("ln_rep_stu")}</th><th>${t("ln_rep_who")}</th><th>${t("wo_no")}</th><th>${t("ln_rep_hr")}</th></tr>
        ${rows.map((j) => `<tr><td>${fmtDate(j.start_at)}</td><td>${esc((j.employees || {}).name)}</td><td>${esc(j.work_content)}</td><td>${esc(j.work_order_no)}</td><td>${j.status === "done" ? (Number(j.work_minutes || 0) / 60).toFixed(1) : t("status_running")}</td></tr>`).join("")}
        </table><p class="muted">${t("ln_rep_sum", { n: (total / 60).toFixed(1) })}</p>`;
    };
    c.querySelector("#lnMonth").onchange = load;
    load();
  };
})();
