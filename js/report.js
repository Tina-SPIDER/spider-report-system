// ============================================================
//  報工（查工單 / 開始 / 暫停 / 繼續 / 結束，可多張同時）
// ============================================================
window.Report = {
  stations: [],     // 全部工站
  machines: [],     // 全部機台
  current: null,    // 目前查到的工單 { work_order_no, sku, product_name, spec }
  timer: null,
};

// 記住每個人上次用的機台（存瀏覽器，換裝置就重新學）
Report.lastMachine = {
  KEY: "last_machine_v1",
  all() { try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { return {}; } },
  get() { return App.ME ? this.all()[App.ME.id] || null : null; },
  set(code) {
    if (!App.ME || !code) return;
    const a = this.all(); a[App.ME.id] = code;
    localStorage.setItem(this.KEY, JSON.stringify(a));
  },
};

Report.ensureMachines = async function () {
  if (Report.machines.length === 0) {
    const { data } = await sb.from("machines").select("*").eq("active", true).order("code");
    Report.machines = data || [];
  }
  return Report.machines;
};

Report.ensureStations = async function () {
  if (Report.stations.length === 0) {
    const { data } = await sb.from("stations").select("*").order("sort_order");
    Report.stations = data || [];
  }
  return Report.stations;
};

Report.render = async function () {
  await Report.ensureStations();
  await Report.ensureMachines();
  Report.bind();
  if (window.Floor) Floor.refresh();      // 紅單／巡檢／異常（v123）
  Report.clearLookup();
  await Report.loadAssignments();
  await Report.loadRunning();
  if (window.Batch) Batch.render();

  // 從「我的看板」按報工進來 → 自動帶入工單並選好站別
  if (Report._pendingWo) {
    const p = Report._pendingWo;
    Report._pendingWo = null;
    Report._remind = false;          // 看板已看過進行中清單，不再彈提醒
    $("#inWoNo").value = p.wo;
    await Report.queryWo();
    if (p.st) {
      const sel = $("#selStation");
      if ([...sel.options].some((o) => o.value === p.st)) { sel.value = p.st; Report.updateDrawing(); Report.updateStationProgress(); }
    }
    $("#inWoNo").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // 一進報工頁，若有未完成的報工就跳出提醒
  if (Report._remind) {
    Report._remind = false;
    Report.showReminder();
  }

  // 進行中工單每秒更新計時
  clearInterval(Report.timer);
  Report.timer = setInterval(Report.tick, 1000);
};

const beforeToday = (j) => new Date(j.start_at).toDateString() !== new Date().toDateString();

// 頁面開著過夜：隔天回到畫面時，昨天以前還沒結束的再提醒一次
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !window.App || !App.ME || App.activeView !== "report") return;
  if (!Report.remindedOn || Report.remindedOn === new Date().toDateString()) return;
  Report.remindedOn = new Date().toDateString();
  await Report.loadRunning();
  if ((Report.jobs || []).some(beforeToday) || (Report.oldBatch || []).length) Report.showReminder();
});

Report.showReminder = function () {
  Report.remindedOn = new Date().toDateString();
  const list = (Report.jobs || []).concat(Report.oldBatch || []);
  if (!list.length) return;
  const stMap = {};
  (Report.stations || []).forEach((s) => (stMap[s.code] = s));
  $("#remindList").innerHTML = list.map((j) => {
    const st = stMap[j.station];
    const seqs = (Report.routeSeq || {})[j.work_order_no + "|" + j.station];
    let stName = (seqs && seqs.length ? [...seqs].sort().join("·") + " " : "") + (st ? stationName(st) : window.stName(j.station));
    if (j.machine) stName += ` · 🛠 ${j.machine}`;
    const paused = j.status === "paused";
    const _wo = (Report.woMap || {})[j.work_order_no] || {};
    const woLine = (_wo.customer || _wo.product_name)
      ? `<div class="job-sub">${esc(_wo.customer)}${_wo.product_name ? " · " + esc(_wo.product_name) : ""}</div>` : "";
    const d = new Date(j.start_at), vi = App.ME && App.ME.lang === "vi";
    const old = beforeToday(j)
      ? `<div class="job-sub" style="color:#ff7a87;font-weight:700">${d.getMonth() + 1}/${d.getDate()} ${vi ? "đến giờ chưa kết thúc, hãy bấm kết thúc khi làm xong" : "開始，到現在還沒結束；做完請按結束"}${j.batch_id ? (vi ? "（báo công gộp）" : "（合併報工）") : ""}</div>` : "";
    const wc = j.work_content ? `<div class="job-sub">📝 ${esc(j.work_content)}</div>` : "";
    return `<div class="job-card ${paused ? "paused" : ""}">
      <div class="job-head"><strong>${esc(j.work_order_no)}</strong>
        <span class="badge ${paused ? "warn" : "go"}">${paused ? t("status_paused") : t("status_running")}</span></div>
      ${woLine}
      <div class="job-sub">${esc(stName)}</div>${wc}${old}</div>`;
  }).join("");
  $("#remindModal").classList.remove("hide");
  $("#btnRemindClose").onclick = () => $("#remindModal").classList.add("hide");
};

Report.bind = function () {
  $("#btnQueryWo").onclick = Report.queryWo;
  $("#inWoNo").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); Report.queryWo(); } };
  // 打完工單號自動查，不用再按一次「查詢」。
  // 等 600ms 沒再按鍵才查，避免每打一個字就打一次資料庫。
  $("#inWoNo").oninput = () => {
    clearTimeout(Report._autoQ);
    const v = $("#inWoNo").value.trim();
    if (v.length < 4) return;
    Report._autoQ = setTimeout(() => {
      if ($("#inWoNo").value.trim() === v && (!Report.current || Report.current.work_order_no !== v)) Report.queryWo();
    }, 600);
  };
  $("#btnStart").onclick = Report.start;
  if ($("#btnInspQuick")) $("#btnInspQuick").onclick = Report.startInsp;
};

// 巡檢免工單：直接開一筆「巡檢／巡檢」的報工（有升級就走 Floor，畫面會一起更新）
Report.startInsp = async function () {
  if (window.Floor && Floor.ready) return Floor.startInsp();
  const { error } = await sb.rpc("start_job", { p_work_order_no: "巡檢", p_station: "巡檢", p_machine: null });
  if (error) return toast(friendlyErr(error), "err");
  toast(t("fl_insp_ok"), "ok");
  Report.clearLookup();
  await Report.loadRunning();
};

Report.clearLookup = function () {
  Report.current = null;
  $("#woInfo").classList.add("hide");
  $("#inWoNo").value = "";
  $("#selStation").innerHTML = "";
  if ($("#selNewStation")) { $("#selNewStation").value = ""; $("#selNewStation").classList.add("hide"); }
  if ($("#selMachine")) $("#selMachine").innerHTML = "";
  if ($("#inNewMachine")) { $("#inNewMachine").value = ""; $("#inNewMachine").classList.add("hide"); }
  if ($("#drawingBox")) $("#drawingBox").innerHTML = "";
  if ($("#stationProgress")) $("#stationProgress").innerHTML = "";
  if ($("#woNotFound")) { $("#woNotFound").classList.add("hide"); $("#woNotFound").innerHTML = ""; }
};

// 機台下拉只列這 41 台（Tina 指定，跟合併報工同一份）；其他的用「新增機台」自己輸入
Report.MACHINE_CODES = ["A0101","A0102","A0104","A0105","A0106","A0107","A0108","A0109","A0111","A0112","A0313","A0214","A0315","A0316","A0117","A0218","A0219","A0220","A0121","A0122","A0323","A0327","A0228","A0230","B0101","C0201","C0102","C0103","C0204","C0105","C0306","C0307","C0308","C0109","C0110","C0111","C0113","C0114","C0115","C0116","A0329"];
Report.machineList = function () {
  const list = Report.MACHINE_CODES.map((c) => Report.machines.find((m) => String(m.code).startsWith(c + "-"))).filter(Boolean);
  return list.length ? list : Report.machines;      // 萬一對不到任何一台，退回原本全部清單
};

// 不用機台的手工／文書站（Tina 2026-12-10）：不選機台，合併報工也不分「架模校正／實機加工／品檢」
Report.NO_MACHINE = ["開工作單", "開製程單", "製作品檢單", "報價", "開製程單＋品管單", "品包", "巡檢", "噴砂", "乙炔加工", "組裝", "備料", "工作中學習", "製作程式-CNC車床", "製作程式-CNC銑床", "製作程式-CNC研磨", "製作程式-線切割"];
Report.noMachine = function (station) {
  if (!station) return false;
  const st = window.Batch && Batch.canon ? Batch.canon(station) : station;
  return /^畫圖/.test(st) || Report.NO_MACHINE.includes(st);
};
Report.toggleMachine = function () {
  const box = $("#machineBox"), sel = $("#selStation");
  if (!box || !sel) return;
  const st = sel.value === "__new__" ? $("#selNewStation").value : sel.value;
  box.classList.toggle("hide", Report.noMachine(st));
};

// 臨時工單的站別清單（使用者指定的固定順序，含畫圖／開單等前段作業）
Report.TEMP_STATIONS = [
  "畫圖-客戶給圖畫圖", "畫圖-客戶給樣品", "畫圖-從頭到尾設計", "開工作單", "開製程單", "製作品檢單", "報價",
  "備料", "傳統車床", "傳統車床-免對前斜專用機", "傳統車床-5度專用機", "乙炔加工",
  "傳統銑床", "CNC車床加工", "CNC銑床加工", "CNC研磨加工",
  "細孔放電加工", "線切割", "成型放電", "無心研磨", "同心研磨",
  "噴砂", "拋光", "鑽床加工", "平面研磨", "圓筒磨床",
  "組裝", "品包", "巡檢", "大型立式車", "押出機", "工作中學習", "製作程式-CNC車床", "製作程式-CNC銑床", "製作程式-CNC研磨", "製作程式-線切割",
];

// 選單用的站別：「巡檢」只給巡檢員和主管
Report.stationList = () => Report.TEMP_STATIONS.filter((n) => n !== "巡檢" || !!(window.Floor && Floor.canInsp));

// 製作程式站：工單途程裡有那種機台才列（沒有 CNC 車床就不出現車床程式）
Report.progOk = (n) => !(window.Learn && Learn.isProg(n)) ||
  (Report._routes || []).some((r) => r.station_type !== "加工戶" && !/外包/.test(r.station) && Learn.needsProg(r.station) && Learn.progStation(r.station) === n);

// 「新增站名」的第二層下拉：跟臨時工單共用同一份固定站別清單
Report.fillNewStationSel = function () {
  const sel = $("#selNewStation");
  if (!sel) return;
  const opts = ['<option value="">' + t("select_station") + "</option>"];
  Report.stationList().filter(Report.progOk).forEach((name) => {
    const v = String(name).replace(/"/g, "&quot;");
    opts.push(`<option value="${v}">${esc(stName(name))}</option>`);
  });
  sel.innerHTML = opts.join("");
  sel.onchange = () => Report.toggleMachine();
};

// 臨時開工：ERP 還沒開單，用打的文字（中文也行）當工單識別先做。
// 站別用上面的固定清單；圖面、貨編分數自然還沒有。
Report.setupTemp = function (no) {
  Report.current = { work_order_no: no, temp: true };
  Report._routes = [];
  $("#woNotFound").classList.add("hide");
  $("#woCust").textContent = "—";
  $("#woProduct").textContent = no + " " + t("wo_temp_tag");
  ["woSku", "woSpec", "woMat1", "woMat2", "woSurf"].forEach((id) => ($("#" + id).textContent = "—"));

  // 臨時工單的主下拉本來就是固定站別清單，不再提供手打站名
  const opts = ['<option value="">' + t("select_station") + "</option>"];
  Report.stationList().forEach((name) => {
    const v = String(name).replace(/"/g, "&quot;");
    opts.push(`<option value="${v}">${esc(stName(name))}</option>`);
  });
  const sel = $("#selStation");
  sel.innerHTML = opts.join("");
  if (window.Fav) Fav.apply(sel);
  sel.onchange = () => { Report.updateStationProgress(); };
  $("#selNewStation").classList.add("hide");
  $("#drawingBox").innerHTML = "";
  $("#stationProgress").innerHTML = `<p class="proto-note" style="margin-top:8px">${t("wo_temp_note")}</p>`;

  const mopts = ['<option value="">' + t("select_machine") + "</option>"];
  Report.machineList().forEach((m) => {
    const v = String(m.code).replace(/"/g, "&quot;");
    mopts.push(`<option value="${v}">${esc(m.name)}</option>`);
  });
  mopts.push(`<option value="__new__">${t("new_machine")}</option>`);
  const msel = $("#selMachine");
  msel.innerHTML = mopts.join("");
  const lastM = Report.lastMachine.get();
  if (lastM && Report.machineList().some((m) => m.code === lastM)) msel.value = lastM;
  msel.onchange = () => {
    const isNew = msel.value === "__new__";
    $("#inNewMachine").classList.toggle("hide", !isNew);
    if (isNew) $("#inNewMachine").focus();
  };
  $("#inNewMachine").classList.add("hide");
  Report.toggleMachine();
  $("#woInfo").classList.remove("hide");
};

Report.queryWo = async function () {
  const no = $("#inWoNo").value.trim();
  if (!no) return;
  const req = (Report._qReq = (Report._qReq || 0) + 1);
  const { data, error } = await sb.from("work_orders").select("*").eq("work_order_no", no).maybeSingle();
  if (req !== Report._qReq) return;          // 期間又查了別張單，丟掉舊結果
  if (error) return toast(friendlyErr(error), "err");
  if (!data) {
    // 查無工單 ≠ 不能做——現場常常 ERP 還來不及開單就要先動工。
    // 給一條「先開工」的路：直接用打的文字（中文也行）當識別開工，之後再補單。
    Report.current = null;
    $("#woInfo").classList.add("hide");
    $("#woNotFound").classList.remove("hide");
    $("#woNotFound").innerHTML = `<div class="job-card" style="border-left-color:var(--warn)">
      <div class="job-head"><strong>${t("wo_nf_title", { no: esc(no) })}</strong></div>
      <div class="job-sub">${t("wo_nf_hint")}</div>
      <div class="job-btns"><button id="btnTempStart" class="btn small go">⚡ ${t("wo_nf_btn")}</button></div></div>`;
    $("#btnTempStart").onclick = () => Report.setupTemp(no);
    return;
  }
  $("#woNotFound").classList.add("hide");
  Report.current = data;
  $("#woSku").textContent = data.sku || "-";
  $("#woProduct").textContent = (data.product_name || "-") + (window.Rework && data.rework_of ? "　" + Rework.tag(data) : "");
  $("#woSpec").textContent = data.spec || "-";
  $("#woMat1").textContent = data.material_body || "-";
  $("#woMat2").textContent = data.material_second || "-";
  $("#woSurf").textContent = data.surface_treatment || "-";
  $("#woCust").textContent = data.customer || "-";

  // 工序下拉：只列「這張工單的製程站」+ 新增站名選項
  const { data: routes } = await sb.from("work_order_routes")
    .select("*").eq("work_order_no", data.work_order_no).order("seq");
  if (req !== Report._qReq) return;
  Report._stProgress = null;
  Report._routes = routes || [];
  const opts = ['<option value="">' + t("select_station") + "</option>"];
  // 備料通常是第一站，途程裡沒有也直接列出來
  if (!Report._routes.some((r) => r.station === "備料")) opts.push('<option value="備料">' + stName("備料") + "</option>");
  Report._routes.forEach((r) => {
    const v = String(r.station).replace(/"/g, "&quot;");
    // 代碼跟著選項走：同站名有好幾道時，才分得出他選的是哪一道
    opts.push(`<option value="${v}" data-seq="${String(r.seq).replace(/"/g, "&quot;")}">${r.seq} ${esc(stName(r.station))}${r.closed_at ? "　🔒" : ""}</option>`);
  });
  // 學習、製作程式不在途程裡，直接列出來（料還沒到也能先做程式）
  Report.TEMP_STATIONS.filter((n) => window.Learn && Learn.is(n) && Report.progOk(n) && !Report._routes.some((r) => r.station === n))
    .forEach((n) => opts.push(`<option value="${n}">${esc(stName(n))}</option>`));
  opts.push(`<option value="__new__">${t("new_station")}</option>`);
  const sel = $("#selStation");
  sel.innerHTML = opts.join("");
  if (window.Fav) Fav.apply(sel);
  // 選「新增站名」時展開第二層下拉——跟臨時工單同一份固定站別清單，不讓現場手打
  Report.fillNewStationSel();
  sel.onchange = () => {
    const isNew = sel.value === "__new__";
    $("#selNewStation").classList.toggle("hide", !isNew);
    Report.updateDrawing();
    Report.updateStationProgress();
  };
  $("#stationProgress").innerHTML = "";
  $("#selNewStation").classList.add("hide");
  $("#drawingBox").innerHTML = "";

  // 機台下拉（全廠機台 + 新增機台；可不選）
  const mopts = ['<option value="">' + t("select_machine") + "</option>"];
  Report.machineList().forEach((m) => {
    const v = String(m.code).replace(/"/g, "&quot;");
    mopts.push(`<option value="${v}">${esc(m.name)}</option>`);
  });
  mopts.push(`<option value="__new__">${t("new_machine")}</option>`);
  const msel = $("#selMachine");
  msel.innerHTML = mopts.join("");
  // 52 台機台在手機上很難找，幫他選上次用的那台（還在清單裡才選）
  const lastM = Report.lastMachine.get();
  if (lastM && Report.machineList().some((m) => m.code === lastM)) msel.value = lastM;
  msel.onchange = () => {
    const isNew = msel.value === "__new__";
    $("#inNewMachine").classList.toggle("hide", !isNew);
    if (isNew) $("#inNewMachine").focus();
  };
  $("#inNewMachine").classList.add("hide");
  Report.toggleMachine();

  $("#woInfo").classList.remove("hide");
};

// 選到某站 → 顯示「這一站做了幾顆」。分批做的人才知道還剩多少、不會以為已經做完。
// 目前下拉選到的那一道的代碼（臨時工單／新增站名沒有代碼 → null）
Report.pickedSeq = function () {
  const sel = $("#selStation");
  const o = sel && sel.selectedOptions && sel.selectedOptions[0];
  return (o && o.dataset.seq) || null;
};

// 這一道是不是該站名在這張工單的第一道（舊報工紀錄沒有代碼，掛在第一道）
Report.isFirstPass = function (station, seq) {
  if (!seq) return true;
  const first = (Report._routes || []).find((r) => r.station === station);
  return !!first && String(first.seq) === String(seq);
};

// 工單總數量(work_orders.qty)還沒建欄位時，就只顯示已完成顆數。
Report.updateStationProgress = async function () {
  Report.toggleMachine();
  const box = $("#stationProgress");
  if (!box || !Report.current) return;
  const station = $("#selStation").value;
  Report._stProgress = null;
  Report._spFailed = false;
  if (!station || station === "__new__") { box.innerHTML = ""; return; }

  const reqId = (Report._spReq = (Report._spReq || 0) + 1);
  const all = await App.doneJobs([Report.current.work_order_no]);
  if (reqId !== Report._spReq || !Report.current) return;      // 期間又換了站，丟棄舊結果
  if (all.failed) { Report._spFailed = true; box.innerHTML = `<p class="proto-note">${t("err_qty_lookup")}</p>`; return; }
  const data = all.filter((j) => j.station === station);

  // 同站名有好幾道時，只算選到的那一道（舊資料沒代碼 → 算在第一道）
  const seq = Report.pickedSeq();
  const done = App.routeDone(data, station, seq, Report.isFirstPass(station, seq));
  const total = Number(Report.current.qty);
  const hasTotal = isFinite(total) && total > 0;
  const left = hasTotal ? Math.max(0, total - done) : null;
  // 記下來給「開始工作」判斷用：做滿了還要開，得先確認一次
  Report._stProgress = { wo: Report.current.work_order_no, station, seq, done, total: hasTotal ? total : null, full: hasTotal && left === 0 };

  let cls = "go", txt;
  if (!hasTotal) {
    txt = done > 0 ? t("st_done_n", { n: done }) : t("st_none_yet");
    cls = done > 0 ? "warn" : "mute";
  } else if (left > 0) {
    txt = t("st_of_total", { n: done, t: total, r: left });
    cls = done > 0 ? "warn" : "mute";
  } else {
    txt = t("st_all_done", { n: done, t: total });
    cls = "go";
  }
  const bar = hasTotal
    ? `<div class="bar" style="margin-top:6px"><div style="width:${Math.min(100, Math.round(done / total * 100))}%;background:var(--${cls === "go" ? "go" : "warn"})"></div></div>`
    : "";
  box.innerHTML = `<div class="station-progress">
    <span class="badge ${cls}">${t("st_progress")}</span>
    <span class="sp-txt">${txt}</span>${bar}</div>
    <div id="stationClose"></div>
    <div id="stationScore"></div>`;
  Report.updateStationScore(station, reqId);
  Report.updateStationClose(station, seq, (data || []).length > 0, reqId);
};

// 關閉單站（v123）：已關閉就標出來；主管、組長、在這站報過工的人可以關
Report.updateStationClose = async function (station, seq, mineDone, reqId) {
  const box = $("#stationClose");
  if (!box || !window.Floor || !Report.current) return;
  const routes = Report._routes || [];
  const r = (seq && routes.find((x) => String(x.seq) === String(seq) && x.station === station)) || routes.find((x) => x.station === station);
  if (!r) { box.innerHTML = ""; return; }
  if (r.closed_at) r._closedBy = await Floor.nameOf(r.closed_by);
  if (reqId !== Report._spReq) return;
  box.innerHTML = Floor.routeBox(Report.current.work_order_no, r, mineDone);
  Floor.bindRoute(box, async () => {
    // 重新抓這張單的製程，下拉的 🔒 跟狀態一起更新
    const keep = $("#selStation").value;
    const { data: rts } = await sb.from("work_order_routes").select("*").eq("work_order_no", Report.current.work_order_no).order("seq");
    Report._routes = rts || [];
    [...$("#selStation").options].forEach((o) => {
      const rr = Report._routes.find((x) => o.dataset.seq && String(x.seq) === o.dataset.seq);
      if (rr) o.textContent = `${rr.seq} ${rr.station}${rr.closed_at ? "　🔒" : ""}`;
    });
    if ($("#selStation").value !== keep) $("#selStation").value = keep;
    Report.updateStationProgress();
  });
};

// 本站分數：貨編總分 × 該站比例（要「已確認」才生效）。
// 還沒給分／還沒確認比例就明白告訴員工「完成後暫記待設定」，
// 別讓人做完才發現 0 分。
Report.updateStationScore = async function (station, reqId) {
  const box = $("#stationScore");
  if (!box || !Report.current || !Report.current.sku) return;
  const sku = Report.current.sku;
  const [{ data: sc }, { data: rt }, { data: st }] = await Promise.all([
    sb.from("sku_scores").select("score").eq("sku", sku).maybeSingle(),
    sb.from("sku_station_ratios").select("ratio").eq("sku", sku).eq("station", station).maybeSingle(),
    sb.from("sku_ratio_status").select("status").eq("sku", sku).maybeSingle(),
  ]);
  if (reqId !== Report._spReq) return;      // 期間又換了站
  const total = sc ? Number(sc.score) : null;
  const ratio = rt ? Number(rt.ratio) : null;
  const confirmed = st && st.status === "已確認";
  if (total != null && ratio != null && confirmed) {
    box.innerHTML = `<div class="sp-total" style="margin-top:6px">${t("sp_st_score")}　<b>${(total * ratio / 100).toFixed(2)}</b>
      <small class="muted">${t("st_score_calc", { s: total, r: ratio })}</small></div>`;
  } else {
    box.innerHTML = `<div class="sp-total none" style="margin-top:6px">${total == null ? t("st_no_score") : t("st_no_ratio")}</div>`;
  }
};

// 選到某站 → 自動在下方帶出「該站圖面」獨立預覽欄（可放大縮小）
Report.updateDrawing = async function () {
  Report.toggleMachine();
  const box = $("#drawingBox");
  if (!box) return;
  const station = $("#selStation").value;
  if (!station || station === "__new__") { box.innerHTML = ""; return; }
  const r = (Report._routes || []).find((x) => x.station === station && x.drawing_path);
  if (!r) { box.innerHTML = `<div class="drawing-empty">${t("no_drawing")}</div>`; return; }
  box.innerHTML = `<div class="drawing-empty">${t("drawing_loading")}</div>`;
  const reqId = (Report._drawReq = (Report._drawReq || 0) + 1);
  const { data, error } = await sb.storage.from("drawings").createSignedUrl(r.drawing_path, 3600);
  if (reqId !== Report._drawReq) return;            // 期間又換了站，丟棄舊結果
  if (error || !data) { box.innerHTML = `<div class="drawing-empty">${friendlyErr(error)}</div>`; return; }
  Report.renderDrawingPanel(box, data.signedUrl, station, r.drawing_path);
};

// 畫出預覽面板（圖片＝內嵌可縮放；PDF＝內嵌＋放大開新視窗）
Report.renderDrawingPanel = function (box, url, station, key) {
  const title = `📐 ${station} ${t("drawing")}`;
  const isPdf = /\.pdf(\?|$)/i.test(key) || /\.pdf(\?|$)/i.test(url);
  if (isPdf) {
    box.innerHTML = `
      <div class="drawing-panel">
        <div class="drawing-bar"><span class="drawing-title">${title}</span>
          <span class="drawing-tools"><button type="button" class="dbtn" data-act="full">⛶ ${t("zoom")}</button></span>
        </div>
        <div class="drawing-stage pdf"><iframe title="${title}"></iframe></div>
      </div>`;
    box.querySelector("iframe").src = url;
    box.querySelector('[data-act="full"]').onclick = () => window.open(url, "_blank");
    return;
  }
  box.innerHTML = `
    <div class="drawing-panel">
      <div class="drawing-bar"><span class="drawing-title">${title}</span>
        <span class="drawing-tools">
          <button type="button" class="dbtn" data-z="out">－</button>
          <button type="button" class="dbtn" data-z="reset">100%</button>
          <button type="button" class="dbtn" data-z="in">＋</button>
          <button type="button" class="dbtn" data-z="full">⛶</button>
        </span>
      </div>
      <div class="drawing-stage" data-stage><img draggable="false" alt="${title}"></div>
    </div>`;
  box.querySelector("img").src = url;
  Report.bindZoom(box.querySelector("[data-stage]"), box, url, title);
};

// 內嵌圖片縮放（按鈕＋滾輪＋拖曳平移），⛶ 開全螢幕
Report.bindZoom = function (stage, scope, url, title) {
  const img = stage.querySelector("img");
  let z = 1;
  const apply = () => { img.style.width = (z * 100) + "%"; };
  const set = (nz) => { z = Math.min(6, Math.max(1, Math.round(nz * 10) / 10)); apply(); };
  apply();
  scope.querySelector('[data-z="in"]').onclick = () => set(z + 0.5);
  scope.querySelector('[data-z="out"]').onclick = () => set(z - 0.5);
  scope.querySelector('[data-z="reset"]').onclick = () => set(1);
  scope.querySelector('[data-z="full"]').onclick = () => Report.openDrawingViewer(url, title);
  stage.onwheel = (e) => { e.preventDefault(); set(z + (e.deltaY < 0 ? 0.3 : -0.3)); };
  let drag = null;
  stage.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop }; try { stage.setPointerCapture(e.pointerId); } catch {} stage.style.cursor = "grabbing"; };
  stage.onpointermove = (e) => { if (!drag) return; stage.scrollLeft = drag.l - (e.clientX - drag.x); stage.scrollTop = drag.t - (e.clientY - drag.y); };
  stage.onpointerup = stage.onpointercancel = () => { drag = null; stage.style.cursor = "grab"; };
};

// 全螢幕檢視：按鈕＋滾輪縮放、單指拖曳、雙指縮放
Report.openDrawingViewer = function (url, title) {
  const dv = $("#drawingViewer"), img = $("#dvImg"), stage = $("#dvStage");
  $("#dvTitle").textContent = title;
  img.src = url;
  dv.classList.remove("hide");
  let z = 1;
  const apply = () => { img.style.width = (z * 100) + "%"; };
  const set = (nz) => { z = Math.min(8, Math.max(1, Math.round(nz * 100) / 100)); apply(); };
  set(1);
  $("#dvIn").onclick = () => set(z + 0.5);
  $("#dvOut").onclick = () => set(z - 0.5);
  $("#dvReset").onclick = () => set(1);
  $("#dvClose").onclick = () => { dv.classList.add("hide"); img.src = ""; };
  stage.onwheel = (e) => { e.preventDefault(); set(z + (e.deltaY < 0 ? 0.4 : -0.4)); };
  const pts = new Map(); let startDist = 0, startZ = 1, drag = null;
  stage.onpointerdown = (e) => {
    pts.set(e.pointerId, e); try { stage.setPointerCapture(e.pointerId); } catch {}
    if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop };
    if (pts.size === 2) { const a = [...pts.values()]; startDist = Math.hypot(a[0].clientX - a[1].clientX, a[0].clientY - a[1].clientY); startZ = z; drag = null; }
  };
  stage.onpointermove = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e);
    if (pts.size === 2) { const a = [...pts.values()]; const d = Math.hypot(a[0].clientX - a[1].clientX, a[0].clientY - a[1].clientY); if (startDist) set(startZ * d / startDist); }
    else if (drag) { stage.scrollLeft = drag.l - (e.clientX - drag.x); stage.scrollTop = drag.t - (e.clientY - drag.y); }
  };
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) startDist = 0; if (pts.size === 0) drag = null; };
  stage.onpointerup = up; stage.onpointercancel = up;
};

// 由 drawing_path 直接看圖（圖片→全螢幕縮放；PDF→開新視窗）
Report.viewDrawing = async function (path, title) {
  if (!path) return toast(t("no_drawing"));
  const { data, error } = await sb.storage.from("drawings").createSignedUrl(path, 3600);
  if (error || !data) return toast(friendlyErr(error), "err");
  if (/\.pdf(\?|$)/i.test(path)) window.open(data.signedUrl, "_blank");
  else Report.openDrawingViewer(data.signedUrl, title || t("drawing"));
};

Object.assign(window.I18N.zh, { wo_changed: "工單號碼改過了，已換成 {no}，請重新選站別", rp_kind_fail: "重工／整修沒有記到，請告訴主管" });
Object.assign(window.I18N.vi, { wo_changed: "Số lệnh đã đổi thành {no}, hãy chọn lại công đoạn", rp_kind_fail: "Chưa ghi được «làm lại / chỉnh sửa», hãy báo quản lý" });

Report.start = async function () {
  if (App._busy.startNow) return;
  if (!Report.current) return toast(t("wo_not_found"), "err");
  // 號碼改了卻沒再按查詢：先換成新的那張，免得報到上一張單
  const typed = $("#inWoNo").value.trim();
  if (typed && typed !== String(Report.current.work_order_no)) {
    await Report.queryWo();
    return toast(t("wo_changed", { no: typed }), "err");
  }
  let station = $("#selStation").value;
  if (station === "__new__") station = $("#selNewStation").value;
  if (!station) return toast(t("select_station"), "err");
  // 巡檢：不管上面打了哪張單，一律記成工單「巡檢」、不用機台，只累積巡檢時間
  if (station === "巡檢") return Report.startInsp();
  // 工作中學習／製作程式：不用機台、不問自主檢（料還沒到也能先做程式）
  if (window.Learn && station === Learn.STUDY) {
    const text = await Learn.askStudy();
    return text == null ? undefined : Report.startNow(station, null, null, text);
  }
  if (window.Learn && Learn.isProg(station)) return (await Learn.confirmAgain(Report.current.work_order_no, station)) ? Report.startNow(station, null, null) : undefined;
  // 委外站（加工戶）：不用選機台，改問是「送出」還是「取回」這一趟
  const _route = (Report._routes || []).find((r) => String(r.seq) === String(Report.pickedSeq()) && r.station === station)
    || (Report._routes || []).find((r) => r.station === station);
  if (_route && _route.station_type === "加工戶") return Report.askOsTrip(station, _route);
  const noMc = Report.noMachine(station);
  let machine = noMc ? null : $("#selMachine").value;
  if (machine === "__new__") machine = $("#inNewMachine").value.trim();
  if (!noMc && !machine) { $("#selMachine").focus(); return toast(t("machine_required"), "err"); }   // 機台必填（手工／文書站除外）
  // 這一站已經被關閉（已報工完畢）：不硬擋，問一次
  if (_route && _route.closed_at && window.Floor &&
      !(await Floor.confirm(t("fl_start_closed_q", { s: (_route.seq ? _route.seq + " " : "") + station })))) return;
  // 這一站已經做滿工單數量了還要開工：不硬擋（補做、退貨重工現場都會發生），
  // 但要他選是「異常修整」還是「重工製作」——重工會影響整張單的獎金，得記下來。
  // 開始前先問：前一站有沒有自主檢？沒有就退回、不給開始
  if (window.SelfCheck && window.Batch) {
    const okWos = await SelfCheck.gate([{ wo: Report.current.work_order_no, seq: Report.pickedSeq() }], station, Report._routes && Report._routes.length ? Report._routes : null);
    if (!okWos) return;
  }
  let p = Report._stProgress;
  if (!p || p.wo !== Report.current.work_order_no || p.station !== station || p.seq !== Report.pickedSeq()) {
    await Report.updateStationProgress();      // 進度還沒算好就按開始：等它算完再判斷
    p = Report._stProgress;
    if (Report._spFailed) return toast(t("err_qty_lookup"), "err");
  }
  if (p && p.full && p.station === station) return Report.askRework(station, machine, p);
  return Report.startNow(station, machine, null);
};

// 委外：選這一趟是送出還是取回（取回要先有送出）
Report.askOsTrip = async function (station, route) {
  const { data } = await sb.from("work_order_routes").select("sent_at,back_at")
    .eq("work_order_no", Report.current.work_order_no).eq("seq", route.seq).maybeSingle();
  const sent = !!(data && data.sent_at && !data.back_at);     // 已送出、還沒取回
  $("#osTripHint").textContent = route.seq + " " + station + (sent ? "　（" + t("os_trip_sent", { d: data.sent_at }) + "）" : "");
  const bBack = $("#btnOsTripBack");
  bBack.disabled = !sent;
  $("#osTripBackNote").textContent = sent ? "" : t("os_trip_need_send");
  const go = async (kind) => {
    $("#osTripModal").classList.add("hide");
    // 委外也要先問自主檢：送出問送出前那一站，取回問這家廠商做的
    if (window.SelfCheck && window.Batch) {
      const okWos = await SelfCheck.gate([{ wo: Report.current.work_order_no, seq: route.seq }], station, Report._routes && Report._routes.length ? Report._routes : null, kind);
      if (!okWos) return;
    }
    await Report.startNow(station, null, kind);
  };
  $("#btnOsTripSend").onclick = () => go("os_send");
  bBack.onclick = () => go("os_back");
  $("#btnOsTripCancel").onclick = () => $("#osTripModal").classList.add("hide");
  $("#osTripModal").classList.remove("hide");
};

Report.askRework = function (station, machine, p) {
  $("#rwHint").textContent = t("rw_hint", { st: station, n: p.done, t: p.total });
  $$("#reworkModal .rw-opt").forEach((b) => {
    b.onclick = async () => {
      $("#reworkModal").classList.add("hide");
      // 重工製作：開一張 R 單來做（臨時單、資料庫還沒升級就照舊）
      if (b.dataset.kind === "rework" && window.Rework && Report.current && !Report.current.temp && "rework_of" in Report.current) return Rework.open(station, machine);
      // 異常修整也要回報是哪一站的問題（臨時單查不到工單，照舊）
      if (b.dataset.kind === "touchup" && window.Rework && Report.current && !Report.current.temp && !(await Rework.touchup(Report.current.work_order_no, station))) return;
      await Report.startNow(station, machine, b.dataset.kind);
    };
  });
  $("#btnRwCancel").onclick = () => $("#reworkModal").classList.add("hide");
  $("#reworkModal").classList.remove("hide");
};

// kind：null＝一般開工、"touchup"＝異常修整（正常計分）、"other"＝其他（先正常計分，主管確認）、"rework"＝重工製作（做壞那輪 0 分、重工這輪 ×0.7）
Report.startNow = App.once("startNow", "#btnStart", async function (station, machine, kind, content) {
  if (!Report.current) return;               // 前一次已經開好了
  const { data, error } = await sb.rpc("start_job", {
    p_work_order_no: Report.current.work_order_no,
    p_station: station,
    p_machine: machine || null,
  });
  if (error) { toast(friendlyErr(error), "err"); await Report.loadRunning(); return; }
  if (content && data && data.id) {
    const r = await sb.rpc("job_set_content", { p_job_id: data.id, p_text: content });
    if (r.error) toast(friendlyErr(r.error), "err");
  }
  // 記下是第幾道／這次是重工還是異常修整（欄位／函式還沒建時靜靜略過，不影響開工）
  let kindFail = false;
  const seq = Report.pickedSeq();
  if (seq && data && data.id) {
    await sb.rpc("set_job_seq", { p_job_id: data.id, p_seq: seq }).then(() => {}, () => {});
  }
  if (kind && data && data.id) {
    // 會影響獎金，沒寫進去就再試一次；還是不行要講出來
    const setKind = () => sb.rpc("set_job_kind", { p_job_id: data.id, p_kind: kind }).then((r) => !r.error, () => false);
    if (!(await setKind()) && !(await setKind())) kindFail = true;
  }
  Report.lastMachine.set(machine);     // 下次自動帶這台
  Report._flashId = data && data.id;   // 新卡片高亮用
  toast(t(kindFail ? "rp_kind_fail" : "ok"), kindFail ? "err" : "ok");
  Report.stations = []; Report.machines = [];   // 下次重載（含剛新增的站/機台）
  await Report.ensureStations(); await Report.ensureMachines();
  Report.clearLookup();
  await Report.loadRunning();
});

Report.loadAssignments = async function () {
  const box = $("#assignList");
  if (!box) return;
  const { data, error } = await sb.from("assignments").select("work_order_no,station,due_date,assigned_by").eq("employee_id", App.ME.id).order("due_date", { ascending: true, nullsFirst: false });
  if (error) { box.innerHTML = ""; return; }
  let list = data || [];
  const gone = await App.shippedSet(list.map((a) => a.work_order_no));   // 出貨的不再列
  list = list.filter((a) => !gone.has(a.work_order_no));
  if (list.length === 0) { box.innerHTML = `<p class="muted">${t("no_assignments")}</p>`; return; }
  const nos = [...new Set(list.map((a) => a.work_order_no))];
  const { data: wos } = await sb.from("work_orders").select("work_order_no,customer,product_name,qty").in("work_order_no", nos);
  const map = {}; (wos || []).forEach((w) => (map[w.work_order_no] = w));

  // 做完的指派就別再擋在清單上。判定跟後台一致：
  //   有指定站別 → 自己在那一站做滿工單數量
  //   沒指定站別 → 整張單的廠內站都做滿（各站顆數不能相加，那是同一批貨走不同站）
  const [{ data: rts }, js] = await Promise.all([
    sb.from("work_order_routes").select("*").in("work_order_no", nos),
    App.doneJobs(nos),
  ]);
  const closedSt = new Set((rts || []).filter((r) => r.closed_at).map((r) => r.work_order_no + "|" + r.station));
  const mineQty = {}, anyQty = {};
  (js || []).forEach((j) => {
    const wk = j.work_order_no + "|" + (j.station || "");
    anyQty[wk] = (anyQty[wk] || 0) + (Number(j.qty) || 0);
    if (j.employee_id === App.ME.id) mineQty[wk] = (mineQty[wk] || 0) + (Number(j.qty) || 0);
  });
  const routeMap = {};
  (rts || []).forEach((r) => { (routeMap[r.work_order_no] = routeMap[r.work_order_no] || []).push(r); });
  const isDone = (a) => {
    if (a.station && closedSt.has(a.work_order_no + "|" + a.station)) return true;     // 已關閉這一站
    const total = Number((map[a.work_order_no] || {}).qty);
    const hasTotal = isFinite(total) && total > 0;
    if (a.station) {
      const d = mineQty[a.work_order_no + "|" + a.station] || 0;
      return hasTotal ? d >= total : d > 0;
    }
    const inhouse = (routeMap[a.work_order_no] || []).filter((r) => r.station_type !== "加工戶");
    if (!inhouse.length) return false;
    return inhouse.every((r) => {
      if (r.closed_at) return true;
      const d = anyQty[a.work_order_no + "|" + r.station] || 0;
      return hasTotal ? d >= total : d > 0;
    });
  };
  const doneCount = list.filter(isDone).length;
  list = list.filter((a) => !isDone(a));
  if (list.length === 0) {
    box.innerHTML = `<p class="muted">${t("no_assignments")}${doneCount ? "（" + t("as_done_hidden", { n: doneCount }) + "）" : ""}</p>`;
    return;
  }
  const ids = [...new Set(list.map((a) => a.assigned_by).filter(Boolean))];
  const aMap = {};
  if (ids.length) { const { data: es } = await sb.from("employees").select("id,name").in("id", ids); (es || []).forEach((e) => (aMap[e.id] = e.name)); }
  box.innerHTML = list.map((a) => {
    const w = map[a.work_order_no] || {};
    const wo = String(a.work_order_no).replace(/"/g, "&quot;");
    const st = a.station ? String(a.station).replace(/"/g, "&quot;") : "";
    const stTag = a.station ? ` · 🔧 ${esc(stName(a.station))}` : "";
    const dateTag = a.due_date ? `<span class="badge go">📅 ${a.due_date}</span>` : "";
    const assigner = a.assigned_by && aMap[a.assigned_by] ? ` · ${t("assigner")}: ${esc(aMap[a.assigned_by])}` : "";
    return `<div class="job-card" style="border-left-color:var(--primary)">
      <div class="job-head"><strong>${esc(a.work_order_no)}</strong>
        <button class="btn small primary" data-wo="${wo}" data-st="${st}">${t("act_report")}</button></div>
      <div class="job-sub">${esc(w.customer)} ${esc(w.product_name)}${stTag}</div>
      ${dateTag || assigner ? `<div class="job-sub">${dateTag}${assigner}</div>` : ""}</div>`;
  }).join("") + (doneCount
    ? `<p class="muted" style="font-size:14px;margin:8px 0 0">${t("as_done_hidden", { n: doneCount })}</p>` : "");
  $$("#assignList button[data-wo]").forEach((b) => {
    b.onclick = async () => {
      $("#inWoNo").value = b.dataset.wo;
      await Report.queryWo();
      const st = b.dataset.st;
      if (st) {
        const sel = $("#selStation");
        if ([...sel.options].some((o) => o.value === st)) { sel.value = st; Report.updateDrawing(); Report.updateStationProgress(); }
      }
      $("#inWoNo").scrollIntoView({ behavior: "smooth", block: "center" });
    };
  });
};

Report.loadRunning = async function () {
  const { data, error } = await sb.from("jobs")
    .select("*")
    .eq("employee_id", App.ME.id)
    .in("status", ["running", "paused"])
    .order("start_at", { ascending: true });
  if (error) return toast(friendlyErr(error), "err");
  // 合併報工（批次）開的報工由上面「合併報工」那一塊統一操作，這裡不重複列
  Report.jobs = (data || []).filter((j) => !j.batch_id);
  // 合併報工昨天以前還沒結束的，提醒時也要列
  Report.oldBatch = (data || []).filter((j) => j.batch_id && beforeToday(j));
  // 取進行中工單的客戶/品名
  Report.woMap = {};
  Report.routeDraw = {};
  const nos = [...new Set(Report.jobs.map((j) => j.work_order_no))];
  if (nos.length) {
    const { data: wos } = await sb.from("work_orders").select("work_order_no,customer,product_name").in("work_order_no", nos);
    (wos || []).forEach((w) => (Report.woMap[w.work_order_no] = w));
    const { data: rts } = await sb.from("work_order_routes").select("work_order_no,seq,station,drawing_path").in("work_order_no", nos);
    Report.routeSeq = {};
    (rts || []).forEach((r) => {
      if (r.drawing_path) Report.routeDraw[r.work_order_no + "|" + r.station] = r.drawing_path;
      // 站名前要顯示的序號；同站名多道就全列（050·070·090）
      const k = r.work_order_no + "|" + r.station;
      (Report.routeSeq[k] = Report.routeSeq[k] || []).push(r.seq);
    });
  }
  Report.renderRunning();
  Report.loadResume().catch((e) => console.error(e));
};

Report.renderRunning = function () {
  const box = $("#runningList");
  if (!Report.jobs || Report.jobs.length === 0) {
    box.innerHTML = `<p class="muted">${t("no_running")}</p>`;
    return;
  }
  const stMap = {};
  Report.stations.forEach((s) => (stMap[s.code] = s));
  box.innerHTML = Report.jobs.map((j) => {
    const st = stMap[j.station];
    const seqs = (Report.routeSeq || {})[j.work_order_no + "|" + j.station];
    const seqTag = seqs && seqs.length ? [...seqs].sort().join("·") + " " : "";
    const stBase = seqTag + (st ? stationName(st) : window.stName(j.station));
    let stName = stBase;
    if (j.machine) stName += ` · 🛠 ${j.machine}`;
    const paused = j.status === "paused";
    const _wo = (Report.woMap || {})[j.work_order_no] || {};
    const woLine = (_wo.customer || _wo.product_name)
      ? `<div class="job-sub">${esc(_wo.customer)}${_wo.product_name ? " · " + esc(_wo.product_name) : ""}</div>` : "";
    const wc = j.work_content ? `<div class="job-sub">📝 ${esc(j.work_content)}</div>` : "";
    // 逾時警示（進行中超過 8 小時，多半忘了結束）
    const mins = (Date.now() - new Date(j.start_at).getTime()) / 60000 - Number(j.paused_minutes || 0);
    const over = j.status !== "paused" && mins > 480;
    const overTag = over ? ` <span class="badge err">⚠ ${t("overtime")}</span>` : "";
    // 開工時選的「重工／異常修整」，讓本人跟主管一眼看到這張會影響獎金
    const kindTag = j.job_kind === "rework" ? ` <span class="badge err">🔁 ${t("kind_rework")}</span>`
      : j.job_kind === "touchup" ? ` <span class="badge warn">🔧 ${t("kind_touch")}</span>`
      : j.job_kind === "other" ? ` <span class="badge warn">📝 ${t("kind_other")}</span>`
      : j.job_kind === "os_send" ? ` <span class="badge warn">🚚 ${t("os_k_send")}</span>`
      : j.job_kind === "os_back" ? ` <span class="badge warn">📥 ${t("os_k_back")}</span>` : "";
    const flash = (Report._flashId && j.id === Report._flashId) ? " flash" : "";
    const _dp = (Report.routeDraw || {})[j.work_order_no + "|" + j.station];
    const drawBtn = `<button class="btn small ghost" data-act="drawing" data-draw="${_dp ? String(_dp).replace(/"/g, "&quot;") : ""}" data-dtitle="📐 ${String(stBase).replace(/"/g, "&quot;")} ${t("drawing")}">📐 ${t("drawing")}</button>`;
    // 三段時間（單張也分）：資料庫只在「真正的機台」那幾筆填 phase
    let phaseBox = "";
    if (j.phase != null) {
      const worked = (Date.now() - new Date(j.start_at).getTime() - (paused && j.paused_at ? Date.now() - new Date(j.paused_at).getTime() : 0)) / 60000 - Number(j.paused_minutes || 0);
      // 段落代號：3＝來料檢查（資料庫升級後才有 incoming_minutes 欄）、0 架模、1 加工、2 品檢
      const has4 = j.incoming_minutes !== undefined;
      const order = has4 ? [3, 0, 1, 2] : [0, 1, 2];
      const next = order[order.indexOf(j.phase) + 1];
      const pm = [j.setup_minutes, j.run_minutes, j.inspect_minutes, j.incoming_minutes].map((v) => Number(v || 0));
      pm[j.phase] += Math.max(0, worked - Number(j.phase_mark || 0));
      const segs = order.map((p) => `<button class="btn small ${j.phase === p ? "primary" : "ghost"}" data-act="phase" data-p="${p}">${t("bt_ph" + p)}<small>${Math.round(pm[p] * 10) / 10} ${t("bt_min")}</small></button>`);
      const five = window.Learn && Learn.needsProg(j.station);
      if (five) segs.splice(has4 ? 1 : 0, 0, Learn.segButton(j));
      phaseBox = `
      <div class="bt-phase${five ? " five" : ""}">
        ${segs.join("")}
      </div>
      <div class="bt-phase-now">${t("bt_ph_now", { p: "<b>" + t("bt_ph" + j.phase) + "</b>" })}
        ${next != null ? `<button class="btn small" data-act="phase" data-p="${next}">${t("bt_ph_next")}</button>` : ""}</div>`;
    }
    return `
    <div class="job-card ${paused ? "paused" : ""}${over ? " over" : ""}${flash}" data-id="${j.id}">
      <div class="job-head">
        <strong>${esc(j.work_order_no)}</strong>
        <span class="badge ${paused ? "warn" : "go"}">${paused ? t("status_paused") : t("status_running")}</span>${kindTag}${overTag}
      </div>
      ${woLine}
      <div class="job-sub">${esc(stName)}</div>
      ${wc}
      ${phaseBox}
      ${window.Learn && Learn.needsProg(j.station) ? `<div class="job-sub" data-lastprog="${esc(j.work_order_no)}"></div>
      ${j.phase == null ? `<button class="btn small ghost ln-prog" data-act="prog" data-wo="${esc(j.work_order_no)}" data-st="${esc(j.station)}">${t("ln_prog_btn")}（${Learn.progStation(j.station).split("-")[1]}）</button>` : ""}` : ""}
      <div class="job-timer" data-timer>${t("elapsed")}: …</div>
      <div class="job-btns">
        ${drawBtn}
        ${paused
          ? `<button class="btn small" data-act="resume">${t("resume")}</button>`
          : `<button class="btn small ghost" data-act="pause">${t("pause")}</button>`}
        <button class="btn small primary" data-act="finish">${t(j.phase != null ? "bt_quit" : "finish")}</button>
        ${Report.canCloseDay(j) ? `<button class="btn small ghost" data-act="closeday">🌙 ${t("cd_btn")}</button>` : ""}
      </div>
    </div>`;
  }).join("");

  $$("#runningList .job-card").forEach((card) => {
    const id = card.dataset.id;
    card.querySelectorAll("button").forEach((b) => {
      b.onclick = () => { if (b.dataset.act === "prog") Learn.startProg(b.dataset.wo, b.dataset.st); else if (b.dataset.act === "phase") Report.switchPhase(id, Number(b.dataset.p)); else if (b.dataset.act === "drawing") Report.viewDrawing(b.dataset.draw, b.dataset.dtitle); else if (b.dataset.act === "closeday") Report.openCloseDay(id); else Report.action(id, b.dataset.act); };
    });
  });
  Report._flashId = null;   // 高亮只觸發一次
  if (window.Learn) { Learn.fillLast($("#runningList")); Learn.refreshBatch(); }
  Report.tick();
};

// 每秒更新各卡片計時器（時:分:秒）；暫停時凍結
Report.tick = function () {
  if (!Report.jobs) return;
  const now = Date.now();
  const p2 = (n) => String(n).padStart(2, "0");
  $$("#runningList .job-card").forEach((card) => {
    const j = Report.jobs.find((x) => x.id === card.dataset.id);
    if (!j) return;
    let openPauseMs = 0;
    if (j.status === "paused" && j.paused_at) openPauseMs = now - new Date(j.paused_at).getTime();
    const ms = (now - new Date(j.start_at).getTime()) - Number(j.paused_minutes || 0) * 60000 - openPauseMs;
    let sec = Math.max(0, Math.floor(ms / 1000));
    const hh = Math.floor(sec / 3600); sec %= 3600;
    const mm = Math.floor(sec / 60); const ss = sec % 60;
    const el = card.querySelector("[data-timer]");
    if (el) el.textContent = `⏱ ${p2(hh)}:${p2(mm)}:${p2(ss)}`;
  });
};

Report.action = async function (id, act) {
  if (act === "pause") {
    Report.openPause(id);
  } else if (act === "resume") {
    await Report.resume(id);
  } else if (act === "finish") {
    if (!(Report.jobs || []).some((j) => j.id === id)) await Report.loadRunning();   // 從首頁按結束時清單可能還沒載入
    Report.openFinish(id);
  }
};

Report.resume = App.once("resume", null, async function (id) {
    // 順手把這次暫停的「恢復時間」補回 job_pauses（欄位還沒建就靜靜略過）
    sb.rpc("mark_pause_resumed", { p_job_id: id }).then(() => {}, () => {});
    const { error } = await sb.rpc("resume_job", { p_job_id: id });
    if (error) return toast(friendlyErr(error), "err");
    await Report.loadRunning();
    if (window.Home) Home.refreshIfActive();
});

// 暫停原因：先問原因再暫停。有原因才統計得出「停機主因」。
// 原因寫進 job_pauses（透過 log_pause_reason RPC）；那張表還沒建的話
// 暫停照樣成功，只是這次沒有原因可統計，不會擋住現場。
// code 是存進資料庫的值（固定中文，方便統計）；k 是顯示用的翻譯 key
Report.PAUSE_REASONS = [
  { code: "午休", k: "pr_lunch" }, { code: "抽菸", k: "pr_smoke" },
  { code: "品質調機", k: "pr_tune" }, { code: "設備故障", k: "pr_break" },
  { code: "插單", k: "pr_insert" }, { code: "其他", k: "pr_other" },
];

Report.openPause = function (id) {
  $("#pauseJobId").value = id;
  Report._pauseReason = null;
  $("#pauseOther").value = "";
  $("#pauseOther").classList.add("hide");
  $("#pauseReasons").innerHTML = Report.PAUSE_REASONS
    .map((r) => `<button type="button" class="btn ghost pause-r" data-r="${r.code}">${t(r.k)}</button>`).join("");
  $$("#pauseReasons .pause-r").forEach((b) => {
    b.onclick = () => {
      Report._pauseReason = b.dataset.r;
      $$("#pauseReasons .pause-r").forEach((x) => x.classList.toggle("sel", x === b));
      $("#pauseOther").classList.toggle("hide", b.dataset.r !== "其他");
      if (b.dataset.r === "其他") $("#pauseOther").focus();
    };
  });
  $("#pauseModal").classList.remove("hide");
  $("#btnPauseCancel").onclick = () => $("#pauseModal").classList.add("hide");
  $("#btnPauseConfirm").onclick = Report.confirmPause;
};

Report.confirmPause = App.once("pause", "#btnPauseConfirm", async function () {
  const id = $("#pauseJobId").value;
  let reason = Report._pauseReason;
  if (!reason) return toast(t("pause_pick"), "err");
  if (reason === "其他") {
    const txt = $("#pauseOther").value.trim();
    if (!txt) { $("#pauseOther").focus(); return toast(t("pause_pick"), "err"); }
    reason = txt;
  }
  const { error } = await sb.rpc("pause_job", { p_job_id: id });
  if (error) return toast(friendlyErr(error), "err");
  // 原因記錄失敗不影響暫停本身（例如 job_pauses 還沒建）
  try { await sb.rpc("log_pause_reason", { p_job_id: id, p_reason: reason }); } catch (e) { /* 忽略 */ }
  $("#pauseModal").classList.add("hide");
  toast(t("ok"), "ok");
  await Report.loadRunning();
  if (window.Home) Home.refreshIfActive();
});

// 結束報工小視窗
// 本站完成度：點檔位就好，不用打字。必填，不影響分數。
Report.PROGRESS_STEPS = [
  { v: 0, k: "pg_0" }, { v: 30, k: "pg_30" }, { v: 50, k: "pg_50" },
  { v: 70, k: "pg_70" }, { v: 90, k: "pg_90" }, { v: 100, k: "pg_100" },
];

Report.paintProgress = function () {
  const box = $("#finProgress");
  if (!box) return;
  box.innerHTML = Report.PROGRESS_STEPS.map((s) => {
    const cls = [Report._finPct === s.v ? "on" : "", Report._lastPct === s.v ? "last" : ""].filter(Boolean).join(" ");
    return `<button type="button" data-v="${s.v}"${cls ? ` class="${cls}"` : ""}>${t(s.k)}<small>${s.v === 100 ? "100%" : s.v + "%"}</small></button>`;
  }).join("");
  $("#finPgBar").style.width = (Report._finPct || 0) + "%";
  $$("#finProgress button").forEach((b) => {
    b.onclick = () => { Report._finPct = Number(b.dataset.v); box.classList.remove("need"); Report.paintProgress(); };
  });
};

// 開結束報工視窗時，把這張單這一站「上次報到幾成」標出來當參考。
// 不預先選好——預選的話按確認就會把舊進度原封不動再存一次，等於沒填。
Report.loadLastProgress = async function (job) {
  Report._finPct = null;
  Report._lastPct = null;
  $("#finPgHint").textContent = "";
  const box = $("#finProgress");
  if (box) box.classList.remove("need");
  Report.paintProgress();
  if (!job || !job.work_order_no || !job.station) return;
  const { data, error } = await sb.from("jobs")
    .select("progress_pct,start_at").eq("work_order_no", job.work_order_no).eq("station", job.station)
    .eq("status", "done").not("progress_pct", "is", null)
    .order("start_at", { ascending: false }).limit(1);
  if (error) return;                                   // 欄位還沒建就當作沒有紀錄
  const last = (data || [])[0];
  if (!last) return;
  Report._lastPct = Number(last.progress_pct);
  $("#finPgHint").textContent = t("pg_last", { n: last.progress_pct });
  Report.paintProgress();
};

// 換段前一定先問一次，免得點錯。回傳要換到哪一段；null＝不換
// 段落：3 來料檢查、0 架模校正、1 實機加工、2 品檢。不用架模的站，從來料檢查可以直接換到實機加工
Report.confirmPhase = function (from, to) {
  if (from === to) return Promise.resolve(null);
  const name = (p) => t("bt_ph" + p);
  const opt = (p, key) => `<button type="button" class="btn ghost rw-opt" data-to="${p}">▶ ${t(key, { p: name(p) })}</button>`;
  return new Promise((res) => {
    const c = Batch.modal(`
      <h3>${t("bt_sw_title")}</h3>
      <p class="muted" style="font-size:16px;margin:0 0 12px">${t("bt_sw_now", { p: name(from) })}</p>
      <div class="rw-opts">${opt(to, "bt_sw_go")}${from === 3 && to === 0 ? opt(1, "bt_sw_skip") : ""}</div>
      <div style="height:14px"></div>
      <button type="button" class="btn ghost" style="width:100%" data-to="">${t("bt_sw_no")}</button>`);
    c.querySelectorAll("button[data-to]").forEach((b) => (b.onclick = () => { Batch.close(); res(b.dataset.to === "" ? null : Number(b.dataset.to)); }));
  });
};

Report.switchPhase = async function (id, phase) {
  const j = (Report.jobs || []).find((x) => x.id === id);
  if (!j) return;
  const to = await Report.confirmPhase(j.phase, phase);
  if (to != null) await Report.setPhase(id, to);
};

Report.setPhase = async function (id, phase) {
  const { error } = await sb.rpc("job_set_phase", { p_job_id: id, p_phase: phase });
  if (error) toast(friendlyErr(error), "err");
  await Report.loadRunning();
  if (!error && phase !== 3 && window.Learn) Learn.askDone(id);
  return !error;
};

// 還在「架模校正」就按結束：先問是架機做完要開始加工，還是整張都做完（跟合併報工一樣）
Report.askEndPhase = function (j) {
  // 從頭到現在都在架機，才給「只做架機」（不用填數量）
  const setupOnly = !Number(j.run_minutes) && !Number(j.inspect_minutes);
  const c = Batch.modal(`
    <h3>${t(j.phase === 3 ? "bt_ep_title3" : "bt_ep_title")}</h3>
    <p class="muted" style="font-size:14px;margin:0 0 12px">${esc(j.work_order_no)}　${t("bt_ep_sub")}</p>
    <div class="rw-opts">
      <button type="button" class="btn ghost rw-opt" data-go="next">▶ ${t(j.phase === 3 ? "bt_ep_next3" : "bt_ep_next")}<small>${t("bt_ep_next_sub")}</small></button>
      ${setupOnly ? `<button type="button" class="btn ghost rw-opt" data-go="setup">🔧 ${t(j.phase === 3 ? "jp_in_only" : "jp_setup_only")}<small>${t("jp_setup_only_sub")}</small></button>` : ""}
      <button type="button" class="btn ghost rw-opt" data-go="all">■ ${t("jp_ep_all")}<small>${t("jp_ep_all_sub")}</small></button>
    </div>
    <div style="height:14px"></div>
    <button type="button" class="btn ghost" style="width:100%" data-go="cancel">${t("bt_ep_cancel")}</button>`);
  c.querySelectorAll("button[data-go]").forEach((bn) => (bn.onclick = async () => {
    const go = bn.dataset.go;
    Batch.close();
    if (go === "all") return Report.openFinish(j.id, true);
    if (go === "setup") return Report.endSetup(j);
    if (go === "next" && await Report.setPhase(j.id, 1)) toast(t("bt_ep_moved"), "ok");
  }));
};

// 只做架機就結束：不用填數量、完成度
Report.endSetup = App.once("endJob", null, async function (j) {
  const { error } = await sb.rpc("end_job", { p_job_id: j.id, p_qty: 0, p_scrap: 0, p_note: null, p_work_content: j.phase === 3 ? "只做來料檢查" : "只做架機" });
  if (error) return toast(friendlyErr(error), "err");
  toast(t("jp_setup_done"), "ok");
  await Report.loadRunning();
  if (window.Home) Home.refreshIfActive();
});

Report.openFinish = function (id, skipAsk) {
  const _j = (Report.jobs || []).find((x) => x.id === id);
  if (!skipAsk && _j && (_j.phase === 0 || _j.phase === 3) && window.Batch) return Report.askEndPhase(_j);
  if (_j && window.Learn && Learn.is(_j.station)) return Learn.end(_j);     // 學習／程式：不填數量
  if (_j && (_j.job_kind === "os_send" || _j.job_kind === "os_back")) return Report.openOsEnd(_j);
  if (_j && window.Floor && Floor.isInsp(_j)) return Floor.endInsp(_j.id);     // 巡檢：直接結束，只記時間
  $("#finishJobId").value = id;
  $("#finWork").value = "";
  $("#finQty").value = "";
  $("#finScrap").value = "";
  $("#finNote").value = "";
  Report._photo = window.Photo ? Photo.picker($("#finPhoto"), 1) : null;
  Report._closeDay = false;                             // 一般結束；下班收工由 openCloseDay 再打開
  $("#finishModal h3").textContent = t("finish_title");
  Report.loadLastProgress((Report.jobs || []).find((j) => j.id === id));
  $("#finForm").classList.remove("hide");
  $("#finDone").classList.add("hide");
  $("#finishModal").classList.remove("hide");
  $("#finQty").focus();                       // 一打開就對準必填的數量
  $("#btnFinCancel").onclick = () => $("#finishModal").classList.add("hide");
  $("#btnFinConfirm").onclick = Report.confirmFinish;
  $("#btnFinClose").onclick = () => $("#finishModal").classList.add("hide");
  $("#btnFinAgain").onclick = () => {
    $("#finishModal").classList.add("hide");
    App.go("report");
    // 清空並對準工單號，直接打下一張
    setTimeout(() => { const i = $("#inWoNo"); if (i) { i.value = ""; i.focus(); i.scrollIntoView({ behavior: "smooth", block: "center" }); } }, 60);
  };
};

// 委外「結束」：送出填送出數量＋預計回廠日；取回填取回數量＋不良數量。
// 這趟的時間／點數走一般報工；數量另外寫進委外追蹤（取代主管手動登記）
Report.openOsEnd = function (j) {
  const send = j.job_kind === "os_send";
  $("#osEndTitle").textContent = (send ? "🚚 " : "📥 ") + t(send ? "os_end_send" : "os_end_back");
  $("#osEndSend").classList.toggle("hide", !send);
  $("#osEndBack").classList.toggle("hide", send);
  $("#osEndSendQty").value = ""; $("#osEndBackQty").value = ""; $("#osEndBackNg").value = "0";
  const d = new Date(); d.setDate(d.getDate() + 3); $("#osEndDue").value = fmtDate(d);
  const rd = $("#osEndRound");
  rd.checked = false; $("#osEndRoundQty").value = ""; $("#osEndRoundNg").value = "0";
  rd.onchange = () => {
    $("#osEndRoundBox").classList.toggle("hide", !rd.checked);
    $("#osEndDueBox").classList.toggle("hide", rd.checked);
    if (rd.checked && !$("#osEndRoundQty").value) $("#osEndRoundQty").value = $("#osEndSendQty").value;
  };
  rd.onchange();
  $("#btnOsEndCancel").onclick = () => $("#osEndModal").classList.add("hide");
  $("#btnOsEndConfirm").onclick = () => Report.confirmOsEnd(j);
  $("#osEndModal").classList.remove("hide");
};

Report.confirmOsEnd = App.once("endJob", "#btnOsEndConfirm", async function (j) {
  const send = j.job_kind === "os_send";
  const qtyEl = $(send ? "#osEndSendQty" : "#osEndBackQty");
  const qty = qtyEl.value.trim();
  if (qty === "" || !isFinite(Number(qty)) || Number(qty) < 0) { qtyEl.focus(); return toast(t("qty_required"), "err"); }
  const ng = Number($("#osEndBackNg").value || 0);
  const seq = (j.route_seq != null && j.route_seq !== "") ? String(j.route_seq)
    : (((Report.routeSeq || {})[j.work_order_no + "|" + j.station] || [])[0] || null);
  if (!seq) return toast(t("err") + ": route", "err");
  const today = fmtDate(new Date());
  // 當趟去回（氮化、焊接這種馬上拿回來的）：一筆報工同時記送出和取回
  const round = send && $("#osEndRound").checked;
  const rQty = round ? $("#osEndRoundQty").value.trim() : "";
  const rNg = round ? Number($("#osEndRoundNg").value || 0) : 0;
  if (round && (rQty === "" || !isFinite(Number(rQty)) || Number(rQty) < 0)) { $("#osEndRoundQty").focus(); return toast(t("qty_required"), "err"); }
  // 先登記委外追蹤（失敗就不結束，免得時間算了、數量沒記）
  // 登記過的步驟記在 _os：後面失敗再按一次，只補沒做完的，不會重複登記
  const done = (j._os = j._os || {});
  const r = done.first ? {} : send
    ? await sb.rpc("os_send", { p_wo: j.work_order_no, p_seq: seq, p_sent_at: today, p_qty: Number(qty), p_due_back: round ? null : $("#osEndDue").value || null })
    : await sb.rpc("os_back", { p_wo: j.work_order_no, p_seq: seq, p_back_at: today, p_qty: Number(qty), p_ng: ng });
  if (r.error) return toast(friendlyErr(r.error), "err");
  done.first = true;
  if (round && !done.back) {
    const r2 = await sb.rpc("os_back", { p_wo: j.work_order_no, p_seq: seq, p_back_at: today, p_qty: Number(rQty), p_ng: rNg });
    if (r2.error) return toast(friendlyErr(r2.error), "err");
    done.back = true;
  }
  // 這一趟是跑腿，不是生產：生產數量記 0，不影響「這站做了幾顆」
  const { error } = await sb.rpc("end_job", { p_job_id: j.id, p_qty: 0, p_scrap: null, p_note: null, p_work_content: round ? "委外送出＋取回" : t(send ? "os_end_send" : "os_end_back") });
  if (error) return toast(friendlyErr(error), "err");
  $("#osEndModal").classList.add("hide");
  toast(t("ok"), "ok");
  await Report.loadRunning();
  if (window.Home) Home.refreshIfActive();
});

// 完成度選 100%：結束後順手問要不要「關閉這一站」（v123）
Report.offerClose = async function (job, pct) {
  const box = $("#finCloseBox");
  if (!box) return;
  box.innerHTML = "";
  if (!window.Floor || !Floor.ready || pct !== 100 || !job || job.batch_id || Floor.isInsp(job)) return;
  const { data: rts, error } = await sb.from("work_order_routes").select("*").eq("work_order_no", job.work_order_no).order("seq");
  if (error || !rts || !rts.length) return;
  const r = (job.route_seq && rts.find((x) => String(x.seq) === String(job.route_seq))) || rts.find((x) => x.station === job.station);
  if (!r || r.closed_at || !("closed_at" in r) || r.station_type === "加工戶") return;
  box.innerHTML = Floor.routeBox(job.work_order_no, r, true);
  Floor.bindRoute(box, () => { box.innerHTML = `<p class="muted" style="font-size:14px;margin:0 0 12px">${t("fl_closed")}</p>`; });
};

Report.confirmFinish = App.once("endJob", "#btnFinConfirm", async function () {
  const id = $("#finishJobId").value;
  // 生產數量必填：沒填就沒辦法累計「做了幾顆」，分批報工的進度會永遠停在 0。
  // 允許填 0（整批報廢的情況）。
  const qtyRaw = $("#finQty").value.trim();
  if (qtyRaw === "" || !isFinite(Number(qtyRaw)) || Number(qtyRaw) < 0) {
    $("#finQty").focus();
    return toast(t("qty_required"), "err");
  }
  const qty = Number(qtyRaw);
  // 報廢數量必填（沒有報廢填 0），作業內容必填
  const scrapRaw = $("#finScrap").value.trim();
  if (scrapRaw === "" || !isFinite(Number(scrapRaw)) || Number(scrapRaw) < 0) {
    $("#finScrap").focus();
    return toast(t("scrap_required"), "err");
  }
  if (!Report._closeDay && !$("#finWork").value.trim()) {
    $("#finWork").focus();
    return toast(t("work_required"), "err");
  }
  // 本站完成度必填：沒填的話機台日報表、隨行單都看不出這站做到哪
  if (Report._finPct == null) {
    const box = $("#finProgress");
    box.classList.add("need");
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    return toast(t("pg_required"), "err");
  }
  const scrap =$("#finScrap").value === "" ? null : Number($("#finScrap").value);
  // 工時 0 分、完成與報廢都是 0：多半是按錯，先問一次
  const zj = (Report.jobs || []).find((x) => String(x.id) === String(id));
  if (zj && !qty && !scrap) {
    const openPause = zj.paused_at ? Date.now() - new Date(zj.paused_at).getTime() : 0;
    const worked = (Date.now() - new Date(zj.start_at).getTime() - openPause) / 60000 - Number(zj.paused_minutes || 0);
    if (worked < 1 && !confirm(t("zero_end_ask"))) return;
  }
  if (zj) {
    const { data: wq, error: we } = await sb.from("work_orders").select("qty").eq("work_order_no", zj.work_order_no).maybeSingle();
    if (we) return toast(t("err_qty_lookup"), "err");
    const room = zj.job_kind ? null : await App.stationRoom(zj.work_order_no, zj.station, zj.route_seq, wq && wq.qty);
    if (!App.qtyGuard(zj.work_order_no, qty, scrap, wq && wq.qty, (m) => { $("#finQty").focus(); toast(m, "err"); }, room)) return;
  }
  const note = $("#finNote").value.trim() || null;
  // 下班收工：作業內容前面加記號，隔天靠它列出「繼續昨天的」；做到 100% 就不用再繼續
  const typedWork = $("#finWork").value.trim();
  const workContent = Report._closeDay
    ? (Report._finPct === 100 ? typedWork || "下班收工" : Report.CD_MARK + typedWork)
    : typedWork || null;
  const { data, error } = await sb.rpc("end_job", {
    p_job_id: id, p_qty: qty, p_scrap: scrap, p_note: note, p_work_content: workContent,
  });
  if (error) {
    toast(friendlyErr(error), "err");
    // 上一次其實有送到（網路慢、沒收到回覆）：關掉視窗、更新清單
    if (/ALREADY_DONE/.test(error.message || "")) {
      await sb.rpc("set_job_progress", { p_job_id: id, p_pct: Report._finPct }).then(() => {}, () => {});
      $("#finishModal").classList.add("hide");
      await Report.loadRunning();
      if (window.Home) Home.refreshIfActive();
    }
    return;
  }
  if (Report._photo) Report._photo.send({ job_id: id, work_order_no: zj ? zj.work_order_no : null });   // 不等它，網路慢也不卡住
  // 完成度另外寫；等它寫完再刷新畫面，失敗也不影響報工本身
  await sb.rpc("set_job_progress", { p_job_id: id, p_pct: Report._finPct }).then(() => {}, () => {});
  const st = data ? data.status : "";
  // 不直接關視窗，改成問要不要再開一單——現場常常一張接一張
  $("#finForm").classList.add("hide");
  $("#finDoneMsg").textContent = t("fin_qty_done", { n: qty }) + (st ? `　（${st}）` : "");
  $("#finDone").classList.remove("hide");
  Report.offerClose((Report.jobs || []).find((j) => j.id === id), Report._finPct);
  await Report.loadRunning();
  Report.updateStationProgress();      // 剛結束的顆數要立刻反映在進度上
  if (window.Home) Home.refreshIfActive();
});

// ---------- 下班收工／繼續昨天的（2026-12-25） ----------
// 下班按一下＝正常結束（填今天的數量和完成度）；隔天按「繼續」開一筆新的，時間分天算
Report.CD_MARK = "【收工】";
Object.assign(window.I18N.zh, { cd_btn: "下班收工（明天可繼續）", cd_title: "🌙 下班收工（填今天做的）", cd_resume_h: "收工了、還沒做完", cd_resume: "繼續做" });
Object.assign(window.I18N.vi, { cd_btn: "Tan ca (mai làm tiếp)", cd_title: "🌙 Tan ca (nhập phần làm hôm nay)", cd_resume_h: "Đã tan ca, chưa làm xong", cd_resume: "Làm tiếp" });

Report.canCloseDay = (j) => j.station !== "巡檢" && j.station !== "協助生產管理" && !/^os_/.test(j.job_kind || "") && !(window.Learn && Learn.is(j.station));

Report.openCloseDay = function (id) {
  Report.openFinish(id, true);
  Report._closeDay = true;
  $("#finishModal h3").textContent = t("cd_title");
  $("#finQty").value = "0";
  $("#finScrap").value = "0";
};

// 每張工單＋工站只看最後一筆；最後一筆是收工的才列
Report.loadResume = async function () {
  let box = $("#resumeList");
  if (!box) { box = document.createElement("div"); box.id = "resumeList"; $("#runningList").before(box); }
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data, error } = await sb.from("jobs").select("work_order_no,station,machine,route_seq,status,work_content,note,batch_id,progress_pct,start_at")
    .eq("employee_id", App.ME.id).neq("status", "void").gte("start_at", since).order("start_at", { ascending: false });
  if (error) return;
  const seen = new Set(), list = [];
  (data || []).forEach((j) => {
    const k = j.work_order_no + "|" + j.station + "|" + (j.route_seq || "");
    if (seen.has(k)) return;
    seen.add(k);
    if (j.status !== "done") return;
    const mark = String((j.batch_id ? j.note : j.work_content) || "").startsWith(Report.CD_MARK);
    if (!mark || (j.batch_id && j.progress_pct === 100)) return;
    const same = j.batch_id && list.find((x) => x.batch_id === j.batch_id);   // 合併報工：同一批併成一張卡
    if (same) return same.items.push(j);
    list.push(Object.assign(j, { items: [j] }));
  });
  box.innerHTML = !list.length ? "" : `<p class="muted" style="margin:0 0 6px">${t("cd_resume_h")}</p>` + list.map((j, i) => `
    <div class="job-card paused">
      <div class="job-head"><strong>${esc(j.items.map((x) => x.work_order_no).join("、"))}</strong>${j.items.length === 1 && j.progress_pct != null ? `<span class="badge mute">${j.progress_pct}%</span>` : ""}</div>
      <div class="job-sub">${esc(window.stName(j.station))}${j.machine ? " · 🛠 " + esc(j.machine) : ""}</div>
      <div class="job-btns"><button class="btn small primary" data-resume="${i}">▶ ${t("cd_resume")}</button></div>
    </div>`).join("");
  box.querySelectorAll("button[data-resume]").forEach((b) => (b.onclick = () => Report.resumeDay(list[Number(b.dataset.resume)])));
};

// 幫他把工單、工站、機台帶好，再走平常的「開始」（自主檢、數量檢查照舊）
Report.resumeDay = async function (j) {
  if (j.batch_id) return Report.resumeBatch(j);
  $("#inWoNo").value = j.work_order_no;
  await Report.queryWo();
  const sel = $("#selStation"), opts = [...sel.options];
  const o = opts.find((x) => j.route_seq && x.dataset.seq === String(j.route_seq) && x.value === j.station) || opts.find((x) => x.value === j.station);
  if (o) o.selected = true;
  else {                                                // 途程上沒有這一站（當初是自己新增的站）
    sel.value = "__new__"; sel.dispatchEvent(new Event("change"));
    $("#selNewStation").value = j.station;
  }
  Report.updateDrawing();
  await Report.updateStationProgress();
  const mc = $("#selMachine");
  const m = j.machine && mc && [...mc.options].find((x) => x.value && x.value !== "__new__" && (x.value === j.machine || x.textContent === j.machine || String(j.machine).startsWith(x.value + "-")));
  if (m) mc.value = m.value;
  await Report.start();
};

// 合併報工繼續做：同樣的工單、工站、機台開一批（只有自己，同事按「加入」）
Report.resumeBatch = App.once("resumeBatch", null, async function (j) {
  const seqs = {};
  j.items.forEach((x) => { if (x.route_seq) seqs[x.work_order_no] = String(x.route_seq); });
  let wos = j.items.map((x) => x.work_order_no);
  if (window.SelfCheck && window.Batch && !Batch.mode(j.station)) {
    const ok = await SelfCheck.gate(wos.map((w) => ({ wo: w, seq: seqs[w] || null })), j.station, null, null);
    if (!ok) return;
    wos = wos.filter((w) => ok.includes(w));
    if (!wos.length) return;
  }
  const { data, error } = await sb.rpc("batch_start", {
    p_station: j.station, p_machine: j.machine || null, p_wos: wos, p_members: [],
    p_trip: null, p_content: null, p_kinds: {}, p_seqs: seqs, p_phase: 0,
  });
  if (error) return toast(Batch.msg(error).text, "err");
  toast(t("bt_started", { no: data.batch_no }), "ok");
  await Batch.refreshMachines(); await Batch.load(); await Report.loadRunning();
});
