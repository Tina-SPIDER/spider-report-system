// ============================================================
//  行事曆（v131 個人化）：同一份工單資料，各人用自己習慣的方式看
//   檢視：日／週／月／工單清單／生產排程　　密度：精簡／標準／詳細　　欄位自己勾
//   設定存在 user_prefs（每人只看得到自己的），換裝置登入一樣
//   工單依「目前交期」排；出貨或收起的不列
//   改交期：只有主管、要填原因、每張一次（資料庫也擋）；原始交期不動
// ============================================================
window.Cal = { cursor: null, pref: null, prefFor: null, sort: "due", list: [], open: null, panel: false };

Object.assign(window.I18N.zh, {
  cx_day: "日", cx_week: "週", cx_month: "月", cx_list: "工單清單", cx_plan: "生產排程",
  cx_settings: "⚙ 顯示設定", cx_mine: "只看指派給我的", cx_count: "交期在這段期間 {n} 張", cx_count_plan: "排程中 {n} 張",
  cx_fields: "要顯示哪些資訊", cx_density: "資訊密度", cx_reset: "恢復預設",
  cx_compact: "精簡", cx_std: "標準", cx_detail: "詳細",
  cx_compact_h: "一張工單一行，看得到最多張", cx_std_h: "卡片兩三行", cx_detail_h: "每個欄位附名稱，字距加大",
  cx_f_cust: "客戶名稱", cx_f_no: "工單編號", cx_f_prod: "產品名稱／規格", cx_f_qty: "生產數量",
  cx_f_orig: "原始交期", cx_f_due: "變更後交期", cx_f_who: "負責人", cx_f_prog: "生產進度", cx_f_state: "工單狀態",
  cx_s_new: "未開工", cx_s_run: "製作中", cx_s_wait: "待出貨", cx_s_late: "逾期",
  cx_o: "原", cx_c: "改", cx_q: "量", cx_pcs: "{n} 顆", cx_min: "{n} 分", cx_more: "還有 {n} 張", cx_empty: "這段期間沒有工單。",
  cx_plan_h: "長條＝開單日到交期，綠色＝已完成的比例；黃線＝原始交期；綠線＝今天",
  cx_close: "✕ 關閉", cx_loading: "載入中…", cx_spec: "規格", cx_nochange: "沒有改過", cx_why: "原因：{w}（已改過一次，鎖定）",
  cx_assigned: "{n}（指派）", cx_teamonly: "{n}（未指派個人）", cx_stations: "各站進度 {d}/{t}", cx_st_done: "完成", cx_st_not: "未完成", cx_st_part: "部分",
  cx_os: "委外", cx_drawing: "看圖面", cx_newdue: "改交期", cx_newdue_h: "手機不能拖，用這裡改", cx_noroute: "這張工單沒有製程資料",
  cx_save_local: "設定先存在這台裝置（資料庫還沒升級）",
  cx_od_title: "⚠ 逾期未出貨 {n} 張", cx_od_oldest: "最久的已過期 {n} 天", cx_od_open: "展開 ▾", cx_od_close: "收起 ▴",
  cx_od_all: "全部", cx_od_month: "本月到期", cx_od_old: "更早", cx_od_wait: "做完待出貨", cx_od_new: "還沒開工",
  cx_od_days: "逾期", cx_od_nd: "{n} 天", cx_od_team: "組別", cx_od_where: "做到哪裡", cx_od_done: "做完，待出貨", cx_od_none: "還沒開工", cx_od_prog: "完成 {d}/{t} 站",
  cx_od_noroute: "已開工", cx_od_foot: "出貨資料更新到 {d}。按工單看明細。", cx_od_empty: "沒有",
  cx_ship: "出貨狀態", cx_ship_no: "尚未出貨（出貨資料更新到 {d}）", cx_ship_label: "貨已經出了", cx_ship_btn: "確認出貨", cx_ship_q: "{wo} 確定在 {d} 出貨了嗎？", cx_ship_ok: "{wo} 已記錄出貨",
});
Object.assign(window.I18N.vi, {
  cx_day: "Ngày", cx_week: "Tuần", cx_month: "Tháng", cx_list: "Danh sách đơn", cx_plan: "Tiến độ SX",
  cx_settings: "⚙ Hiển thị", cx_mine: "Chỉ đơn được giao cho tôi", cx_count: "{n} đơn đến hạn trong kỳ", cx_count_plan: "{n} đơn trong tiến độ",
  cx_fields: "Thông tin muốn hiện", cx_density: "Mật độ", cx_reset: "Mặc định",
  cx_compact: "Gọn", cx_std: "Chuẩn", cx_detail: "Chi tiết",
  cx_compact_h: "Mỗi đơn một dòng", cx_std_h: "Thẻ hai ba dòng", cx_detail_h: "Có tên từng mục, chữ thoáng",
  cx_f_cust: "Khách hàng", cx_f_no: "Số lệnh", cx_f_prod: "Sản phẩm / quy cách", cx_f_qty: "Số lượng",
  cx_f_orig: "Hạn gốc", cx_f_due: "Hạn sau khi đổi", cx_f_who: "Phụ trách", cx_f_prog: "Tiến độ", cx_f_state: "Trạng thái",
  cx_s_new: "Chưa làm", cx_s_run: "Đang làm", cx_s_wait: "Chờ xuất", cx_s_late: "Trễ hạn",
  cx_o: "Gốc", cx_c: "Đổi", cx_q: "SL", cx_pcs: "{n} cái", cx_min: "{n} phút", cx_more: "còn {n} đơn", cx_empty: "Kỳ này không có đơn.",
  cx_plan_h: "Thanh = từ ngày mở đơn đến hạn, xanh = phần đã xong; vạch vàng = hạn gốc; vạch xanh = hôm nay",
  cx_close: "✕ Đóng", cx_loading: "Đang tải…", cx_spec: "Quy cách", cx_nochange: "Chưa đổi", cx_why: "Lý do: {w} (đã đổi một lần, khóa)",
  cx_assigned: "{n} (được giao)", cx_teamonly: "{n} (chưa giao cá nhân)", cx_stations: "Tiến độ công đoạn {d}/{t}", cx_st_done: "Xong", cx_st_not: "Chưa", cx_st_part: "Một phần",
  cx_os: "Gia công ngoài", cx_drawing: "Xem bản vẽ", cx_newdue: "Đổi hạn", cx_newdue_h: "Trên điện thoại đổi ở đây", cx_noroute: "Đơn này không có dữ liệu công đoạn",
  cx_save_local: "Tạm lưu trên máy này (chưa nâng cấp CSDL)",
  cx_od_title: "⚠ Trễ hạn chưa xuất: {n} đơn", cx_od_oldest: "Lâu nhất đã trễ {n} ngày", cx_od_open: "Mở ▾", cx_od_close: "Thu gọn ▴",
  cx_od_all: "Tất cả", cx_od_month: "Hạn tháng này", cx_od_old: "Cũ hơn", cx_od_wait: "Xong, chờ xuất", cx_od_new: "Chưa làm",
  cx_od_days: "Trễ", cx_od_nd: "{n} ngày", cx_od_team: "Tổ", cx_od_where: "Đang ở đâu", cx_od_done: "Xong, chờ xuất", cx_od_none: "Chưa làm", cx_od_prog: "Xong {d}/{t} công đoạn",
  cx_od_noroute: "Đã làm", cx_od_foot: "Dữ liệu xuất hàng đến {d}. Bấm đơn để xem chi tiết.", cx_od_empty: "Không có",
  cx_ship: "Xuất hàng", cx_ship_no: "Chưa xuất (dữ liệu đến {d})", cx_ship_label: "Hàng đã xuất", cx_ship_btn: "Xác nhận xuất", cx_ship_q: "{wo} đã xuất ngày {d}?", cx_ship_ok: "Đã ghi xuất {wo}",
});

const calEsc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const calKey = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const calAdd = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const calMidnight = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const calMd = (s) => (s ? String(s).slice(5, 10).replace("-", "/") : "—");
// 品名後面多半掛著尺寸規格，清單上只取第一個括號前的主體（開頭就是括號的跳過那組）
const calShortName = (s) => {
  const str = String(s == null ? "" : s).trim();
  let from = 0;
  if (str[0] === "(" || str[0] === "（") { const c = str.search(/[)）]/); if (c > 0) from = c + 1; }
  const i = str.slice(from).search(/[(（]/);
  return (i > 0 ? str.slice(0, from + i) : str).trim();
};

Cal.VIEWS = ["day", "week", "month", "list", "plan"];
Cal.DENS = ["compact", "std", "detail"];
Cal.FIELDS = ["cust", "no", "prod", "qty", "orig", "due", "who", "prog", "state"];
Cal.defaults = () => ({ view: "week", density: "std", fields: ["cust", "no", "prod", "qty", "due", "state"], mine: false });

// ---------- 個人設定 ----------
const calClean = (p) => {
  const d = Cal.defaults(); p = p || {};
  return {
    view: Cal.VIEWS.includes(p.view) ? p.view : d.view,
    density: Cal.DENS.includes(p.density) ? p.density : d.density,
    fields: Array.isArray(p.fields) ? Cal.FIELDS.filter((f) => p.fields.includes(f)) : d.fields,
    mine: !!p.mine,
  };
};
const calLocalKey = () => "cal-pref:" + App.ME.id;
Cal.loadPref = async function () {
  if (Cal.prefFor === App.ME.id) return;
  let v = null;
  const r = await sb.from("user_prefs").select("value").eq("employee_id", App.ME.id).eq("key", "calendar").maybeSingle();
  if (!r.error && r.data) v = r.data.value;
  if (!v) { try { v = JSON.parse(localStorage.getItem(calLocalKey())); } catch (_) {} }
  Cal.pref = calClean(v);
  Cal.prefFor = App.ME.id;
  Cal.cursor = null; Cal.panel = false; Cal.sort = "due";
};
Cal.savePref = function () {
  try { localStorage.setItem(calLocalKey(), JSON.stringify(Cal.pref)); } catch (_) {}
  clearTimeout(Cal._save);
  const row = { employee_id: App.ME.id, key: "calendar", value: Cal.pref, updated_at: new Date().toISOString() };
  Cal._save = setTimeout(async () => {
    const { error } = await sb.from("user_prefs").upsert(row, { onConflict: "employee_id,key" });
    if (error && !Cal._warned) { Cal._warned = true; toast(t("cx_save_local"), "err"); }
  }, 400);
};

// ---------- 期間 ----------
Cal.range = function () {
  const c = Cal.cursor, v = Cal.pref.view;
  if (v === "day") return [c, c];
  if (v === "week" || v === "plan") { const s = calAdd(c, -c.getDay()); return [s, calAdd(s, v === "week" ? 6 : 13)]; }
  return [new Date(c.getFullYear(), c.getMonth(), 1), new Date(c.getFullYear(), c.getMonth() + 1, 0)];
};

// ---------- 資料 ----------
const calChunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

Cal.load = async function () {
  const [s, e] = Cal.range();
  let from = calKey(s), to = calKey(e);
  if (Cal.pref.view === "month") { const g = calAdd(s, -s.getDay()); from = calKey(g); to = calKey(calAdd(g, 41)); }
  let q = sb.from("work_orders").select("*").is("shipped_at", null).gte("due_date", from);
  if (Cal.pref.view !== "plan") q = q.lte("due_date", to);
  const res = await q.order("due_date").limit(1000);
  if (res.error) toast(friendlyErr(res.error), "err");
  let wos = (res.data || []).filter((w) => !w.list_hidden_at);
  if (Cal.pref.view === "plan") wos = wos.filter((w) => String(w.created_at || "").slice(0, 10) <= to);

  const mineQ = await sb.from("assignments").select("work_order_no,station").eq("employee_id", App.ME.id);
  const mine = {};
  (mineQ.data || []).forEach((a) => { mine[a.work_order_no] = a.work_order_no in mine ? "" : a.station || ""; });   // 派了好幾站就不預選，讓他自己選
  if (Cal.pref.mine) wos = wos.filter((w) => w.work_order_no in mine);

  Cal.list = await Cal.build(wos, mine);
};

Cal.build = async function (wos, mine) {
  const nos = wos.map((w) => w.work_order_no);
  const routes = {}, jobs = {}, info = {};
  const [, done] = await Promise.all([
    Promise.all(calChunks(nos, 40).map(async (part) => {
      const [r, i] = await Promise.all([
        sb.from("work_order_routes").select("*").in("work_order_no", part).order("seq"),
        sb.rpc("wo_cal_info", { p_wos: part }),
      ]);
      (r.data || []).forEach((x) => (routes[x.work_order_no] = routes[x.work_order_no] || []).push(x));
      (Array.isArray(i.data) ? i.data : []).forEach((x) => (info[x.work_order_no] = x));
    })),
    nos.length ? App.doneJobs(nos) : [],
  ]);
  done.forEach((j) => (jobs[j.work_order_no] = jobs[j.work_order_no] || []).push(j));

  const today = calKey(new Date());
  return wos.map((w) => {
    const rs = (routes[w.work_order_no] || []).slice().sort((a, b) => String(a.seq).localeCompare(String(b.seq)));
    const js = jobs[w.work_order_no] || [];
    // 各道完成量：有 route_seq 歸那一道，舊資料歸該站名的第一道（跟「工單進度」頁同一套）
    const first = {}, got = {};
    rs.forEach((r) => { if (!(r.station in first)) first[r.station] = String(r.seq); });
    js.forEach((j) => {
      const k = j.route_seq != null && j.route_seq !== "" ? String(j.route_seq) : first[j.station];
      if (k == null) return;
      const g = (got[k] = got[k] || { qty: 0, mins: 0 });
      g.qty += Number(j.qty) || 0; g.mins += App.jobMin(j);
    });
    const total = Number(w.qty) || 0;
    const stations = rs.map((r) => {
      const g = got[String(r.seq)];
      const state = r.closed_at ? "done" : !g ? "none" : !total || g.qty >= total ? "done" : "part";
      return { seq: r.seq, station: r.station, os: r.station_type !== "工作站", drawing: r.drawing_path, state, qty: g ? g.qty : 0, mins: g ? g.mins : 0 };
    });
    const inhouse = stations.filter((x) => !x.os);
    const nDone = inhouse.filter((x) => x.state === "done").length;
    const inf = info[w.work_order_no] || {};
    const state = w.due_date < today ? "late"
      : inhouse.length && nDone === inhouse.length ? "wait"
      : js.length || inf.running ? "run" : "new";
    return {
      no: w.work_order_no, cust: w.customer || "", prod: w.product_name || "", spec: w.spec || "", qty: w.qty,
      due: w.due_date, orig: w.due_date_original || w.due_date, changed: !!w.due_changed_at, why: w.due_change_reason || "",
      start: String(w.created_at || w.due_date).slice(0, 10), assignees: inf.assignees || "", team: w.team || "",
      mineStation: mine[w.work_order_no] || "", stations, nDone, nAll: inhouse.length, started: !!(js.length || inf.running),
      pct: inhouse.length ? Math.round((nDone / inhouse.length) * 100) : 0, state,
    };
  });
};

// ---------- 逾期未出貨（全部人看得到；不受目前看的日期影響） ----------
Cal.loadLate = async function () {
  const today = calKey(new Date());
  const [res, ship, mineQ] = await Promise.all([
    sb.from("work_orders").select("*").is("shipped_at", null).lt("due_date", today).order("due_date").limit(1000),
    sb.from("work_orders").select("shipped_at").not("shipped_at", "is", null).order("shipped_at", { ascending: false }).limit(1),
    sb.from("assignments").select("work_order_no,station").eq("employee_id", App.ME.id),
  ]);
  const mine = {};
  (mineQ.data || []).forEach((a) => { mine[a.work_order_no] = a.work_order_no in mine ? "" : a.station || ""; });   // 派了好幾站就不預選，讓他自己選
  let wos = (res.data || []).filter((w) => !w.list_hidden_at);
  if (Cal.pref.mine) wos = wos.filter((w) => w.work_order_no in mine);
  Cal.lateRaw = wos; Cal.lateMine = mine; Cal.lateList = null;
  Cal.shipData = String((ship.data && ship.data[0] && ship.data[0].shipped_at) || "").slice(0, 10);
  if (Cal.lateOpen) Cal.lateList = await Cal.build(wos, mine);
  Cal.paintLate();
};

const calDays = (due) => Math.round((calMidnight(new Date()) - new Date(due + "T00:00")) / 864e5);
const calWhere = (w) => (w.nAll && w.nDone === w.nAll ? t("cx_od_done") : !w.started && !w.nDone ? t("cx_od_none") : w.nAll ? t("cx_od_prog", { d: w.nDone, t: w.nAll }) : t("cx_od_noroute"));
Cal.LATE = {
  all: () => true,
  month: (w) => w.due.slice(0, 7) === calKey(new Date()).slice(0, 7),
  old: (w) => w.due.slice(0, 7) !== calKey(new Date()).slice(0, 7),
  wait: (w) => w.nAll > 0 && w.nDone === w.nAll,
  new: (w) => !w.started && !w.nDone,
};

Cal.paintLate = function () {
  const box = $("#calOverdue"), raw = Cal.lateRaw || [];
  if (!box) return;
  if (!raw.length) { box.innerHTML = ""; return; }
  const head = `<button type="button" class="cx-od-bar" data-od="toggle"><span><b>${t("cx_od_title", { n: raw.length })}</b>　<span class="muted">${t("cx_od_oldest", { n: calDays(raw[0].due_date) })}</span></span><span>${t(Cal.lateOpen ? "cx_od_close" : "cx_od_open")}</span></button>`;
  if (!Cal.lateOpen) { box.innerHTML = head; return; }
  if (!Cal.lateList) { box.innerHTML = head + `<p class="muted">${t("cx_loading")}</p>`; return; }
  const list = Cal.lateList, tab = Cal.lateTab || "all", rows = list.filter(Cal.LATE[tab]);
  box.innerHTML = head + `<div class="cx-od-panel">
    <div class="cx-od-chips">${Object.keys(Cal.LATE).map((k) => `<button type="button" class="btn small ${k === tab ? "primary" : "ghost"}" data-od="${k}">${t("cx_od_" + k)} ${list.filter(Cal.LATE[k]).length}</button>`).join("")}</div>
    <div class="cx-od-scroll">${rows.length ? `<table class="cx-table"><thead><tr>${["cx_od_days", "cx_f_orig", "cx_od_team", "cx_f_cust", "cx_f_no", "cx_f_prod", "cx_f_qty", "cx_od_where"].map((k) => `<th>${t(k)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((w) => `<tr data-no="${calEsc(w.no)}"><td class="cx-od-late">${t("cx_od_nd", { n: calDays(w.due) })}</td><td>${calMd(w.orig)}${w.changed ? ` <span class="cx-changed">→ ${calMd(w.due)}</span>` : ""} ${App.planTag(w.no)}</td><td>${calEsc(w.team) || "—"}</td><td>${calEsc(w.cust)}</td><td><b>${calEsc(w.no)}</b></td><td>${calEsc(calShortName(w.prod))}</td><td>${calEsc(w.qty || "—")}</td><td>${calWhere(w)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">${t("cx_od_empty")}</p>`}</div>
    <div class="muted">${t("cx_od_foot", { d: Cal.shipData || "—" })}</div></div>`;
};

Cal.lateClick = async function (key) {
  if (key === "toggle") {
    Cal.lateOpen = !Cal.lateOpen;
    Cal.paintLate();
    if (Cal.lateOpen && !Cal.lateList) { Cal.lateList = await Cal.build(Cal.lateRaw, Cal.lateMine); Cal.paintLate(); }
    return;
  }
  Cal.lateTab = key; Cal.paintLate();
};

// 主管在明細裡直接記出貨
Cal.ship = async function (no, date) {
  if (!date || !confirm(t("cx_ship_q", { wo: no, d: date }))) return;
  const { error } = await sb.rpc("set_wo_shipped", { p_wo: no, p_date: date });
  if (error) { toast(friendlyErr(error), "err"); return; }
  toast(t("cx_ship_ok", { wo: no }), "ok");
  Cal.closeDetail();
  await Cal.render();
};

// ---------- 欄位 ----------
const calOwner = (w) => w.assignees || w.team || "—";
const calState = (w) => `<span class="cx-st ${w.state}">${t("cx_s_" + w.state)}</span>`;
Cal.val = {
  cust: (w) => calEsc(w.cust),
  no: (w) => `<b>${calEsc(w.no)}</b>`,
  prod: (w) => calEsc(Cal.pref.density === "detail" ? w.prod : calShortName(w.prod)),
  qty: (w) => (w.qty ? t("cx_pcs", { n: calEsc(w.qty) }) : "—"),
  orig: (w) => calMd(w.orig),
  due: (w) => (w.changed ? `<span class="cx-changed">${calMd(w.due)}</span>` : "—"),
  who: (w) => calEsc(calOwner(w)),
  prog: (w) => (w.nAll ? `<span class="cx-bar"><i style="width:${w.pct}%"></i></span> <small>${w.nDone}/${w.nAll}</small>` : "—"),
  state: calState,
};
const calFields = () => (Cal.pref.fields.length ? Cal.pref.fields : ["no"]);
const calInner = (w) => {
  const fs = calFields(), d = Cal.pref.density;
  const pl = App.planTag(w.no);                          // 排程看板調整過的，一定顯示
  if (d === "compact") return fs.filter((f) => f !== "due" || w.changed).map((f) => Cal.val[f](w)).join("　") + (pl && "　" + pl);
  if (d === "detail") return fs.map((f) => `<div><span class="cx-k">${t("cx_f_" + f)}</span>${Cal.val[f](w)}</div>`).join("") + (pl && `<div>${pl}</div>`);
  const head = fs.filter((f) => ["cust", "no", "state"].includes(f));
  const rest = fs.filter((f) => !["cust", "no", "state"].includes(f) && (f !== "due" || w.changed));
  const lab = { orig: "cx_o", due: "cx_c", qty: "cx_q" };
  return `<div class="cx-l">${head.map((f) => Cal.val[f](w)).join(" ")}</div>` +
    (rest.length ? `<div class="cx-l cx-sub">${rest.map((f) => `<span>${lab[f] ? `<span class="cx-k">${t(lab[f])}</span>` : ""}${Cal.val[f](w)}</span>`).join("")}</div>` : "") + (pl && `<div class="cx-l">${pl}</div>`);
};

Cal.find = (no) => Cal.list.find((x) => x.no === no) || (Cal.lateList || []).find((x) => x.no === no);

// ---------- 改交期 ----------
// 只有主管能改；員工看得到但拖不動
Cal.canMove = (w) => App.can("due") && (!w || !w.changed);
const calDrag = (w) => (Cal.canMove(w) ? ` draggable="true" data-drag="${calEsc(w.no)}"` : "");
const calLock = (w) => (w.changed ? "🔒 " : "");
const calTip = (w) => calEsc([w.cust, w.no, w.prod].filter(Boolean).join(" · "));
const calCard = (w) => `<button type="button" class="cx-wo ${w.state}" data-no="${calEsc(w.no)}"${calDrag(w)} title="${calTip(w)}">${calLock(w)}${calInner(w)}</button>`;

Cal.move = async function (no, to) {
  const w = Cal.find(no);
  if (!w || !to || to === w.due || !Cal.canMove()) return false;
  if (w.changed) { toast(t("cal_locked", { o: w.orig }), "err"); return false; }
  const why = (prompt(t("cal_due_reason", { wo: no, o: w.orig || "—", d: to })) || "").trim();
  if (!why) { toast(t("cal_not_moved"), "err"); return false; }
  const { error } = await sb.rpc("set_wo_due_date", { p_wo: no, p_date: to, p_reason: why });
  if (error) { toast(t("cal_move_fail") + "：" + friendlyErr(error), "err"); return false; }
  toast(t("cal_moved", { wo: no, d: to }), "ok");
  await Cal.render();
  return true;
};

// ---------- 畫面 ----------
Cal.render = async function () {
  if (!App.ME) return;
  await Cal.loadPref();
  if (!Cal.cursor) Cal.cursor = calMidnight(new Date());
  Cal.bind();
  Cal.paintTools();
  const req = (Cal._req = (Cal._req || 0) + 1);
  await App.planDues();
  await Promise.all([Cal.load(), Cal.loadLate()]);
  if (req !== Cal._req) return;          // 期間又切換了，丟掉舊結果
  Cal.paintTools();
  Cal.paint();
  if (Cal.open) Cal.openDetail(Cal.open);
};

Cal.paintTools = function () {
  const p = Cal.pref, [s, e] = Cal.range(), c = Cal.cursor;
  $("#calViews").innerHTML = Cal.VIEWS.map((v) => `<button type="button" class="${p.view === v ? "active" : ""}" data-v="${v}">${t("cx_" + v)}</button>`).join("");
  $("#calDensity").innerHTML = Cal.DENS.map((d) => `<button type="button" class="${p.density === d ? "active" : ""}" data-den="${d}">${t("cx_" + d)}</button>`).join("");
  $("#calDensityHint").textContent = t("cx_" + p.density + "_h");
  $("#calFields").innerHTML = Cal.FIELDS.map((f) => `<label><input type="checkbox" data-f="${f}"${p.fields.includes(f) ? " checked" : ""}>${t("cx_f_" + f)}</label>`).join("");
  $("#calMine").checked = p.mine;
  $("#calPanel").classList.toggle("hide", !Cal.panel);
  $("#calTitle").textContent =
    p.view === "day" ? `${calKey(c)} ${t("wd" + c.getDay())}`
    : p.view === "week" || p.view === "plan" ? `${calMd(calKey(s))} ～ ${calMd(calKey(e))}`
    : t("cal_ym", { y: c.getFullYear(), m: String(c.getMonth() + 1).padStart(2, "0") });
};

Cal.paint = function () {
  const p = Cal.pref, [s, e] = Cal.range(), sk = calKey(s), ek = calKey(e), today = calKey(new Date());
  const inView = Cal.list.filter((w) => w.due >= sk && w.due <= ek);
  $("#calCount").textContent = p.view === "plan" ? t("cx_count_plan", { n: Cal.list.length }) : t("cx_count", { n: inView.length });
  const box = $("#calGrid");
  box.className = "cx-d-" + p.density;
  const on = (k) => Cal.list.filter((w) => w.due === k);

  if (p.view === "day" || p.view === "week") {
    const days = [];
    for (let d = new Date(s); d <= e; d = calAdd(d, 1)) {
      const k = calKey(d), items = on(k);
      days.push(`<div class="cx-col${k === today ? " today" : ""}" data-drop="${k}">
        <div class="cx-colh"><span>${calMd(k)} ${t("wd" + d.getDay())}</span><span class="muted">${items.length || ""}</span></div>
        ${items.map(calCard).join("") || '<span class="muted">—</span>'}</div>`);
    }
    box.innerHTML = `<div class="cx-cols ${p.view}">${days.join("")}</div>`;
  } else if (p.view === "month") {
    const g = calAdd(s, -s.getDay()), max = p.density === "compact" ? 4 : p.density === "std" ? 2 : 1;
    const fs = calFields().filter((f) => ["cust", "no", "qty", "state"].includes(f));
    const mini = (fs.length ? fs : ["no"]).slice(0, p.density === "compact" ? 1 : 3);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = calAdd(g, i), k = calKey(d), items = on(k);
      cells.push(`<div class="cx-cell${d.getMonth() !== Cal.cursor.getMonth() ? " other" : ""}${k === today ? " today" : ""}" data-day="${k}" data-drop="${k}">
        <div class="cx-dn">${d.getDate()}</div>
        ${items.slice(0, max).map((w) => `<button type="button" class="cx-wo ${w.state}" data-no="${calEsc(w.no)}"${calDrag(w)} title="${calTip(w)}">${calLock(w)}${mini.map((f) => Cal.val[f](w)).join(" ")} ${App.planTag(w.no)}</button>`).join("")}
        ${items.length > max ? `<span class="cx-more">${t("cx_more", { n: items.length - max })}</span>` : ""}</div>`);
    }
    box.innerHTML = `<div class="cx-month">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<div class="cx-wd">${t("wd" + i)}</div>`).join("")}${cells.join("")}</div>`;
  } else if (p.view === "list") {
    const key = { cust: (w) => w.cust, no: (w) => w.no, prod: (w) => w.prod, qty: (w) => w.qty || 0, orig: (w) => w.orig, due: (w) => w.due, who: calOwner, prog: (w) => w.pct, state: (w) => w.state };
    const rows = inView.slice().sort((a, b) => String(key[Cal.sort](a)).localeCompare(String(key[Cal.sort](b)), "zh-Hant", { numeric: true }));
    const cols = calFields(), planCol = ["orig", "due", "no"].find((f) => cols.includes(f)) || cols[0];
    box.innerHTML = rows.length ? `<div class="cx-scroll"><table class="cx-table"><thead><tr>${cols.map((f) => `<th data-sort="${f}">${t("cx_f_" + f)}${Cal.sort === f ? " ▲" : ""}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((w) => `<tr data-no="${calEsc(w.no)}">${cols.map((f) => `<td>${Cal.val[f](w)}${f === planCol ? " " + App.planTag(w.no) : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">${t("cx_empty")}</p>`;
  } else {
    const days = Array.from({ length: 14 }, (_, i) => calAdd(s, i));
    const x = (k) => (Math.round((new Date(k + "T00:00") - new Date(sk + "T00:00")) / 864e5) / 14) * 100;
    const cell = (d, txt) => `<span class="${d.getDay() % 6 === 0 ? "we" : ""}">${txt}</span>`;
    const rows = Cal.list.map((w) => {
      const a = Math.min(100 - 100 / 14, Math.max(0, x(w.start))), b = Math.min(100, x(w.due) + 100 / 14);
      return `<div class="cx-gr"><div class="cx-gl" data-no="${calEsc(w.no)}">${calInner(w)}</div>
        <div class="cx-gt" data-track="${sk}">${days.map((d) => cell(d, "")).join("")}
          <div class="cx-gbar ${w.state}" data-no="${calEsc(w.no)}"${calDrag(w)} title="${calTip(w)}" style="left:${a}%;width:${Math.max(b - a, 100 / 14)}%"><i style="width:${w.pct}%"></i><b>${calLock(w)}${w.pct}%</b></div>
          ${w.changed && w.orig >= sk && w.orig <= ek ? `<div class="cx-orig" style="left:${x(w.orig) + 100 / 14}%"></div>` : ""}
          ${today >= sk && today <= ek ? `<div class="cx-now" style="left:${x(today) + 50 / 14}%"></div>` : ""}
        </div></div>`;
    }).join("");
    box.innerHTML = rows ? `<div class="muted cx-hint">${t("cx_plan_h")}</div><div class="cx-scroll"><div class="cx-gantt">
      <div class="cx-gr"><div class="cx-gl muted">${t("cx_f_no")}</div><div class="cx-gt">${days.map((d) => cell(d, `${d.getMonth() + 1}/${d.getDate()}`)).join("")}</div></div>${rows}</div></div>`
      : `<p class="muted">${t("cx_empty")}</p>`;
  }
  if (!inView.length && (p.view === "day" || p.view === "week")) box.insertAdjacentHTML("beforeend", `<p class="muted">${t("cx_empty")}</p>`);
};

// ---------- 工單詳細（從右邊滑出，不離開行事曆） ----------
Cal.closeDetail = function () {
  Cal.open = null;
  const d = $("#calDrawer"); if (d) d.classList.remove("open");
  const sh = $("#calShade"); if (sh) sh.classList.add("hide");
};

Cal.openDetail = function (no) {
  const w = Cal.find(no);
  if (!w) return Cal.closeDetail();
  Cal.open = no;
  const d = $("#calDrawer");
  const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  const badge = { done: ["go", "cx_st_done"], part: ["warn", "cx_st_part"], none: ["mute", "cx_st_not"] };
  d.innerHTML = `<div class="cx-dh"><h3>${calEsc(w.no)}</h3>${calState(w)}<span class="grow"></span><button type="button" class="btn small ghost" data-close>${t("cx_close")}</button></div>
    <dl>
      ${row(t("cx_f_cust"), calEsc(w.cust) || "—")}
      ${row(t("product"), calEsc(w.prod) || "—")}
      ${row(t("cx_spec"), calEsc(w.spec) || "—")}
      ${row(t("cx_f_qty"), w.qty ? t("cx_pcs", { n: calEsc(w.qty) }) : "—")}
      ${row(t("cx_f_orig"), calEsc(w.orig))}
      ${row(t("cx_f_due"), w.changed ? `${calEsc(w.due)}<div class="muted">${t("cx_why", { w: calEsc(w.why || "—") })}</div>` : t("cx_nochange"))}
      ${App.plan[w.no] ? row(t("pl_due"), `<b class="cx-plan">${App.plan[w.no]}</b><div class="muted">${t("pl_due_h")}</div>`) : ""}
      ${row(t("cx_ship"), t("cx_ship_no", { d: Cal.shipData || "—" }))}
      ${row(t("cx_f_who"), w.assignees ? t("cx_assigned", { n: calEsc(w.assignees) }) : w.team ? t("cx_teamonly", { n: calEsc(w.team) }) : "—")}
    </dl>
    ${w.stations.length ? `<b>${t("cx_stations", { d: w.nDone, t: w.nAll })}</b>
    <table class="cx-table"><tbody>${w.stations.map((x, i) => `<tr><td>${calEsc(stName(x.station))}${x.os ? ` <small class="muted">${t("cx_os")}</small>` : ""}</td>
      <td>${x.os ? "—" : `<span class="badge ${badge[x.state][0]}">${t(badge[x.state][1])}</span>`}</td>
      <td class="muted">${x.qty || x.mins ? `${t("cx_pcs", { n: x.qty })}・${t("cx_min", { n: Math.round(x.mins) })}` : ""}</td>
      <td>${x.drawing ? `<button type="button" class="btn small ghost" data-draw="${i}">${t("cx_drawing")}</button>` : ""}</td></tr>`).join("")}</tbody></table>
    <div id="calDrawing"></div>` : `<p class="muted">${t("cx_noroute")}</p>`}
    ${Cal.canMove(w) ? `<div class="cx-row"><label for="calNewDue">${t("cx_newdue")}</label><input type="date" id="calNewDue" value="${calEsc(w.due)}"><span class="muted">${t("cx_newdue_h")}</span></div>` : ""}
    ${App.can("ship") ? `<div class="cx-row"><label for="calShipDate">${t("cx_ship_label")}</label><input type="date" id="calShipDate" value="${calKey(new Date())}" max="${calKey(new Date())}"><button type="button" class="btn small" data-ship>${t("cx_ship_btn")}</button></div>` : ""}
    <div class="cx-row"><button type="button" class="btn primary" data-report>${t("act_report")}</button></div>`;
  d.classList.add("open");
  d.scrollTop = 0;
  $("#calShade").classList.remove("hide");
  d.querySelector("[data-close]").onclick = Cal.closeDetail;
  d.querySelector("[data-report]").onclick = () => {
    Cal.closeDetail();
    Report._pendingWo = { wo: w.no, st: w.mineStation };
    App.go("report");
  };
  d.querySelectorAll("[data-draw]").forEach((b) => {
    b.onclick = async () => {
      const x = w.stations[Number(b.dataset.draw)];
      const { data, error } = await sb.storage.from("drawings").createSignedUrl(x.drawing, 3600);
      if (error || !data) return toast(friendlyErr(error), "err");
      Report.renderDrawingPanel($("#calDrawing"), data.signedUrl, calEsc(x.station), x.drawing);
    };
  });
  const sp = d.querySelector("[data-ship]");
  if (sp) sp.onclick = () => Cal.ship(w.no, $("#calShipDate").value);
  const nd = $("#calNewDue");
  if (nd) nd.onchange = async () => { if (!(await Cal.move(w.no, nd.value))) nd.value = w.due; };
};

// ---------- 互動（只綁一次） ----------
Cal.step = function (dir) {
  const c = Cal.cursor, v = Cal.pref.view;
  if (v === "month" || v === "list") Cal.cursor = new Date(c.getFullYear(), c.getMonth() + dir, 1);
  else Cal.cursor = calAdd(c, dir * (v === "day" ? 1 : 7));
  Cal.render();
};

Cal.bind = function () {
  if (Cal._bound) return;
  Cal._bound = true;
  const view = $("#view-cal");
  const change = (patch, reload) => {
    Object.assign(Cal.pref, patch); Cal.savePref();
    if (reload) Cal.render(); else { Cal.paintTools(); Cal.paint(); }
  };
  view.addEventListener("click", (ev) => {
    const od = ev.target.closest("[data-od]");
    if (od) return void Cal.lateClick(od.dataset.od);
    const el = ev.target.closest("[data-v],[data-den],[data-no],[data-sort],[data-day]");
    if (!el) return;
    if (el.dataset.v) change({ view: el.dataset.v }, true);
    else if (el.dataset.den) change({ density: el.dataset.den });
    else if (el.dataset.no) Cal.openDetail(el.dataset.no);
    else if (el.dataset.sort) { Cal.sort = el.dataset.sort; Cal.paint(); }
    else { Cal.cursor = new Date(el.dataset.day + "T00:00"); change({ view: "day" }, true); }
  });
  $("#calFields").addEventListener("change", (ev) => {
    const f = ev.target.dataset.f;
    change({ fields: Cal.FIELDS.filter((x) => (x === f ? ev.target.checked : Cal.pref.fields.includes(x))) });
  });
  $("#calMine").onchange = (ev) => change({ mine: ev.target.checked }, true);
  $("#btnCalGear").onclick = () => { Cal.panel = !Cal.panel; $("#calPanel").classList.toggle("hide", !Cal.panel); };
  $("#btnCalReset").onclick = () => change(Cal.defaults(), true);
  $("#btnCalPrev").onclick = () => Cal.step(-1);
  $("#btnCalNext").onclick = () => Cal.step(1);
  $("#btnCalToday").onclick = () => { Cal.cursor = calMidnight(new Date()); Cal.render(); };
  $("#calShade").onclick = Cal.closeDetail;
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && Cal.open) Cal.closeDetail(); });

  // 拖曳改期：日／週／月放到那一天；生產排程拖長條，放到哪一欄就是哪天
  let dragNo = null;
  const target = (ev) => {
    const z = ev.target.closest("[data-drop]");
    if (z) return [z, z.dataset.drop];
    const tr = ev.target.closest("[data-track]");
    if (!tr) return [null, null];
    const r = tr.getBoundingClientRect();
    const i = Math.min(13, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * 14)));
    return [tr, calKey(calAdd(new Date(tr.dataset.track + "T00:00"), i))];
  };
  const cool = () => view.querySelectorAll(".drop-hot").forEach((x) => x.classList.remove("drop-hot"));
  view.addEventListener("dragstart", (ev) => {
    const el = ev.target.closest("[data-drag]"); if (!el) return;
    dragNo = el.dataset.drag;
    try { ev.dataTransfer.setData("text/plain", dragNo); ev.dataTransfer.effectAllowed = "move"; } catch (_) {}
  });
  view.addEventListener("dragover", (ev) => { const [z] = target(ev); if (!dragNo || !z) return; ev.preventDefault(); cool(); z.classList.add("drop-hot"); });
  view.addEventListener("dragend", () => { dragNo = null; cool(); });
  view.addEventListener("drop", (ev) => {
    const [z, day] = target(ev); if (!dragNo || !z) return;
    ev.preventDefault();
    const no = dragNo; dragNo = null; cool();
    Cal.move(no, day);
  });
};
