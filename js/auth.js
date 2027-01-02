// ============================================================
//  共用工具 + 登入/登出 + 導覽
// ============================================================
window.App = window.App || {};
App.ME = null;          // 目前登入員工 { id, account, name, team, role, lang }
App.activeView = "home";

// ---- 小工具 ----
window.$ = (sel, root) => (root || document).querySelector(sel);
window.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const JOB_ERR = ["job_dup", "already_done", "qty_negative", "qty_over_wo", "qty_over_station", "rework_void", "rw_qty", "account_disabled"];
Object.assign(window.I18N.zh, {
  err_account_disabled: "這個帳號已經停用，請找主管", err_profile: "找不到這個帳號的員工資料，請找主管",
  off_title: "連線失敗", off_sub: "網路不穩，還沒連上系統。你沒有被登出，連上後會自動繼續。", off_retry: "重試", off_login: "改用其他帳號登入",
  err_rework_void: "這張重工單已經作廢，不能再開工", err_rw_qty: "重做顆數要大於 0，而且不能超過原單數量",
  err_qty_lookup: "網路不穩，查不到這一站已經做了幾顆，請再按一次",
  err_job_dup: "這一站你已經在做了，請到下面「進行中」繼續或結束", err_already_done: "這一筆已經結束了",
  err_qty_negative: "數量不能是負數", err_qty_over_wo: "完成＋報廢超過工單數量，請再確認",
  err_qty_over_station: "這一站累計數量會超過工單數量，請再確認",
});
Object.assign(window.I18N.vi, {
  err_account_disabled: "Tài khoản này đã bị ngừng sử dụng, hãy gặp quản lý", err_profile: "Không tìm thấy dữ liệu nhân viên của tài khoản này, hãy gặp quản lý",
  off_title: "Mất kết nối", off_sub: "Mạng không ổn định, chưa kết nối được hệ thống. Bạn chưa bị đăng xuất, khi có mạng sẽ tự tiếp tục.", off_retry: "Thử lại", off_login: "Đăng nhập tài khoản khác",
  err_rework_void: "Lệnh làm lại này đã bị hủy, không thể bắt đầu", err_rw_qty: "Số lượng làm lại phải lớn hơn 0 và không vượt số lượng lệnh gốc",
  err_qty_lookup: "Mạng không ổn định, chưa tra được số lượng đã làm của công đoạn này, hãy bấm lại",
  err_job_dup: "Bạn đang làm công đoạn này rồi, hãy tiếp tục hoặc kết thúc ở mục «Đơn đang làm» bên dưới", err_already_done: "Lần báo công này đã kết thúc rồi",
  err_qty_negative: "Số lượng không được là số âm", err_qty_over_wo: "Hoàn thành + phế vượt số lượng lệnh, hãy kiểm tra lại",
  err_qty_over_station: "Tổng số lượng công đoạn này sẽ vượt số lượng lệnh, hãy kiểm tra lại",
});

// 防連按：同一個動作還沒做完就再按，不會再送一次。btn 有給就順便變灰
App._busy = {};
App.once = function (key, btn, fn) {
  return async function (...a) {
    if (App._busy[key]) return;
    App._busy[key] = true;
    const b = btn && $(btn);
    if (b) b.disabled = true;
    try { return await fn.apply(this, a); }
    finally { delete App._busy[key]; if (b) b.disabled = false; }
  };
};

// 一筆報工「真正算幾分鐘」：合併報工每張單都記整段時間，要用分攤後的工時才不會重複加
App.jobMin = (j) => Number(j.alloc_minutes != null ? j.alloc_minutes : j.work_minutes) || 0;

// 良率（%，小數一位）＝完成 ÷（完成＋報廢）。完成數量＝良品，不含報廢（2026-12-24 Tina 定案）；兩個都是 0 回 null
App.yieldPct = (qty, scrap) => {
  const q = Number(qty) || 0, s = Number(scrap) || 0;
  return q + s > 0 ? Math.round(q / (q + s) * 1000) / 10 : null;
};

// 資料庫一次最多給 1000 筆：分頁抓到完。make() 每次都要回傳新的查詢，而且要有固定排序
App.fetchAll = async function (make) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await make().range(i, i + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 1000) return out;
  }
};
// 依一串號碼查詢：每 100 個一組，每組都抓到完
App.fetchIn = async function (list, make) {
  const ids = [...new Set(list)], parts = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  const out = [];
  for (let i = 0; i < parts.length; i += 5) {
    (await Promise.all(parts.slice(i, i + 5).map((p) => App.fetchAll(() => make(p))))).forEach((r) => out.push(...r));
  }
  return out;
};

// 排程調整日（生產排程看板調的，v171）：只多顯示，不影響交期、逾期、達交率。
// 兩分鐘內不重抓；資料庫還沒裝或斷線就沿用上次的，不擋畫面。
Object.assign(window.I18N.zh, { pl_due: "排程調整", pl_due_h: "排程看板調整的日期，原交期不變", pl_line: "排程調整 {d}（客戶交期 {o}）" });
Object.assign(window.I18N.vi, { pl_due: "Lịch điều chỉnh", pl_due_h: "Ngày điều chỉnh theo lịch sản xuất, hạn gốc không đổi", pl_line: "Lịch điều chỉnh {d} (hạn khách {o})" });
App.plan = {};
App.planDues = async function () {
  if (App._planAt && Date.now() - App._planAt < 120000) return App.plan;
  const { data, error } = await sb.rpc("plan_dues");
  if (!error) { App.plan = {}; (data || []).forEach((r) => (App.plan[r.work_order_no] = r.plan_due)); }
  App._planAt = Date.now();
  return App.plan;
};
App.planTag = (no, full) => { const d = App.plan[no]; return d ? `<span class="badge plan" title="${t("pl_due_h")}">${t("pl_due")} ${full ? d : Number(d.slice(5, 7)) + "/" + Number(d.slice(8))}</span>` : ""; };

// 把技術性錯誤轉成白話
window.friendlyErr = function (e) {
  const m = ((e && e.message) ? e.message : String(e || "")).toLowerCase();
  if (m.includes("invalid login")) return t("err_login");
  const code = JOB_ERR.find((k) => m.includes(k));       // 資料庫擋下重複報工、數量超過（v147）
  if (code === "account_disabled" && App.ME) setTimeout(App.logout, 1500);       // 用到一半被停用：說明原因後登出
  if (code) return t("err_" + code);
  if (m.includes("failed to fetch") || m.includes("networkerror") || m.includes("load failed") || m.includes("fetch")) return t("err_network");
  if (m.includes("jwt") || m.includes("expired") || m.includes("not_authenticated") || m.includes("session")) return t("err_expired");
  return t("err_generic");
};

// RPC 裡用 raise exception 丟出來的訊息（P0001）本身就是給人看的中文，
// 直接顯示；其他錯誤才走 friendlyErr 的白話轉換
window.rpcErr = function (e) {
  if (e && JOB_ERR.some((k) => String(e.message || "").toLowerCase().includes(k))) return friendlyErr(e);
  return (e && e.code === "P0001" && e.message) ? dbText(e.message) : friendlyErr(e);
};

// 使用者打的字要放進畫面前一律過這個，當成純文字
window.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

window.toast = function (msg, type) {
  const box = $("#toast");
  box.textContent = msg;
  box.className = "toast show " + (type || "");
  clearTimeout(window.__toastT);
  window.__toastT = setTimeout(() => (box.className = "toast"), 3000);
};

// work_orders.qty（工單總數量）目前可能還沒建欄位，探測一次並記住。
// 有欄位 → 顯示「已完成 2 / 5，還差 3」；沒有 → 只顯示「已完成 2 顆」。
App.hasWoQty = null;
App.checkWoQty = async function () {
  if (App.hasWoQty !== null) return App.hasWoQty;
  const { error } = await sb.from("work_orders").select("qty").limit(1);
  App.hasWoQty = !error;
  return App.hasWoQty;
};

// 某工單某站「已完成顆數」＝該站所有 done 報工的 qty 加總（分批報工會有多筆）
App.stationDone = function (jobs, station) {
  return (jobs || [])
    .filter((j) => j.station === station && j.status === "done")
    .reduce((a, j) => a + (Number(j.qty) || 0), 0);
};

// 同一張工單裡同一個站名可能出現好幾道（例：010 與 030 都是 CNC車床加工）。
// 報工從 v93 起會記下道次代碼(route_seq)，這裡就能分開算：
//   ① 有記代碼的 → 只算代碼對得上的那一道
//   ② 舊資料沒代碼 → 掛在「該站名的第一道」，歷史數字不會憑空消失
// jobs 需含 station / status / qty / route_seq；seq 傳 null 代表不分道（沿用舊行為）。
App.routeDone = function (jobs, station, seq, isFirstPass) {
  return (jobs || [])
    .filter((j) => j.status === "done" && j.station === station)
    .filter((j) => (j.route_seq != null && j.route_seq !== "")
      ? String(j.route_seq) === String(seq)
      : (seq == null || isFirstPass))
    .reduce((a, j) => a + (Number(j.qty) || 0), 0);
};

// Excel 的日期欄可能是 Date 物件、序號(45000)或字串(2026/07/30)，統一轉成 YYYY-MM-DD
window.excelDate = function (v) {
  if (v == null || v === "") return null;
  let d = null;
  if (v instanceof Date) d = v;
  else if (typeof v === "number" && isFinite(v) && v > 20000 && v < 80000) {
    d = new Date(Math.round((v - 25569) * 86400000));       // Excel 1900 日期系統
  } else {
    const s = String(v).trim().replace(/\//g, "-");
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  if (!d || isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

window.fmtDate = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
};
window.fmtTime = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(x.getHours())}:${p(x.getMinutes())}`;
};

// ---- 啟動 ----
App.init = async function () {
  applyI18n();

  // 語言切換鈕
  $("#langZh").onclick = () => setLang("zh");
  $("#langVi").onclick = () => setLang("vi");

  // 登入表單
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    await App.login($("#inAccount").value.trim(), $("#inPassword").value);
  };
  // 密碼顯示/隱藏
  const pwBtn = $("#btnPwToggle");
  if (pwBtn) pwBtn.onclick = () => {
    const p = $("#inPassword");
    p.type = p.type === "password" ? "text" : "password";
    pwBtn.textContent = p.type === "password" ? "👁" : "🙈";
  };
  $("#btnLogout").onclick = App.logout;

  // 導覽
  $$("#nav button").forEach((b) => {
    b.onclick = () => App.go(b.dataset.view);
  });

  // 已登入？
  await App.loadProfile();
};

// 連不上網路：留在原地等，不要把人登出。連上就自動繼續
App.showOffline = function () {
  let v = $("#offlineView");
  if (!v) {
    v = document.createElement("div");
    v.id = "offlineView";
    v.className = "card";
    v.style.cssText = "max-width:420px;margin:40px auto;text-align:center";
    $("#loginView").after(v);
    window.addEventListener("online", () => { if (!v.classList.contains("hide")) App.loadProfile(); });
    setInterval(() => { if (!document.hidden && !v.classList.contains("hide")) App.loadProfile(); }, 15000);
  }
  v.innerHTML = `<h2>📶 ${t("off_title")}</h2><p>${t("off_sub")}</p>
    <button type="button" class="btn primary" data-retry style="width:100%;font-size:18px;padding:14px">${t("off_retry")}</button>
    <button type="button" class="btn ghost" data-out style="width:100%;margin-top:10px">${t("off_login")}</button>`;
  v.querySelector("[data-retry]").onclick = (e) => { e.target.disabled = true; App.loadProfile(); };
  v.querySelector("[data-out]").onclick = App.logout;
  v.classList.remove("hide");
  $("#loginView").classList.add("hide");
  $("#appView").classList.add("hide");
};

App.showLogin = function () {
  if ($("#offlineView")) $("#offlineView").classList.add("hide");
  $("#loginView").classList.remove("hide");
  $("#appView").classList.add("hide");
  $("#btnLogout").classList.add("hide");
  $("#btnMenu").classList.add("hide");
  App.paintMe();
};

App.login = async function (account, password) {
  if (!account || !password) return toast(t("err"), "err");
  await App._out;                                 // 上一個人的登出還沒跑完就先等，免得把新的登入清掉
  const email = `${account}@report.local`;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return toast(friendlyErr(error), "err");
  await App.loadProfile();
};

App.SESSION_KEY = "spider-report-auth";      // 跟 config.js 的 storageKey 一樣
App.loadProfile = async function () {
  if (App._busy.profile) return;
  App._busy.profile = true;
  let data = null, bad = null;
  // 斷線時連線元件會自己重試半分鐘才放棄；等 4 秒還沒好就先說明，不要讓人對著登入畫面
  const slow = setTimeout(() => { if (localStorage.getItem(App.SESSION_KEY)) App.showOffline(); }, 4000);
  try {
    const { data: s } = await sb.auth.getSession();
    // 沒拿到登入狀態、但這台還記得登入過＝只是連不上，不是被登出
    if (!s.session) return localStorage.getItem(App.SESSION_KEY) ? App.showOffline() : App.showLogin();
    const r = await sb.from("employees").select("*").eq("id", s.session.user.id).maybeSingle();
    data = r.data;
    if (r.error) {
      const m = String(r.error.message || "") + " " + String(r.error.code || "");
      if (/ACCOUNT_DISABLED/i.test(m)) bad = "err_account_disabled";
      else if (/jwt|PGRST30[0-3]/i.test(m)) bad = "err_expired";
      else return App.showOffline();
    } else if (!data) bad = "err_profile";
    else if (data.active === false) bad = "err_account_disabled";
  } catch (e) { return App.showOffline(); }
  finally { App._busy.profile = false; clearTimeout(slow); }
  if (bad) { toast(t(bad), "err"); return App.logout(); }
  if ($("#offlineView")) $("#offlineView").classList.add("hide");
  // 語言：這台裝置上他自己選過的優先，沒選過才用員工資料裡的
  const lang = localStorage.getItem("lang_" + data.id) || data.lang;
  if (lang) { data.lang = lang; setLang(lang); }
  await App.loadPerm(data);            // 這個人能看、能改哪些區塊（perm.js）
  App.ME = data;

  App.paintMe();
  $("#btnLogout").classList.remove("hide");
  $("#btnMenu").classList.remove("hide");
  // 「工具/下載」只有主管用得到
  const tools = $("#btnTools");
  tools.classList.toggle("hide", !App.can("dl", "v"));
  tools.onclick = () => { Admin.tab = "download"; App.go("admin"); };

  Nav.render();
  Nav.bindDrawer();
  Notify.start();
  if (window.Floor) Floor.start();     // 紅單、巡檢、異常計時（v123）

  $("#loginView").classList.add("hide");
  $("#appView").classList.remove("hide");
  Report._remind = true;               // 登入後提醒還沒結束的報工
  App.go("home");
  if (window.MyStats) MyStats.dailyPopup();   // 每天第一次登入：跳出最近沒做好的事
};

App.logout = async function () {
  App.ME = null; App.PERM = {}; Perm.reset();
  if (window.Notify) Notify.stop();
  if (window.Floor) Floor.stop();
  document.body.classList.remove("nav-open");
  App.showLogin();
  // 斷線時伺服器收不到登出，這台一定要自己忘記，免得下一個人開到別人的帳號
  App._out = sb.auth.signOut().catch((e) => ({ error: e }));
  const r = await App._out;
  if (r && r.error) localStorage.removeItem(App.SESSION_KEY);
};

// 切換分頁
// ---- 新版本自動重新整理 ----
// 換頁或回到畫面時，偷看一下伺服器上的 index.html 版本號（?v=N）；
// 跟自己載入的不同就重新整理。抓的是 Vercel 上的網頁，不吃 Supabase 流量。
App.MY_VER = (document.querySelector('script[src*="auth.js?v="]') || {}).src?.match(/v=(\d+)/)?.[1];
App._verAt = 0;
App.checkVersion = async function () {
  if (!App.MY_VER || Date.now() - App._verAt < 60000) return;   // 最多一分鐘查一次
  App._verAt = Date.now();
  try {
    const html = await fetch("index.html?_=" + Date.now(), { cache: "no-store" }).then((r) => r.text());
    const v = html.match(/auth\.js\?v=(\d+)/);
    if (!v || v[1] === App.MY_VER) return App.bar("ver");
    if (!App.busy()) return location.reload();
    App._verAt = 0;       // 正在填東西：不要洗掉，先提示，換頁時再更新
    App.bar("ver", t("ver_new"), t("ver_go"), () => location.reload());
  } catch (e) { /* 沒網路就算了，下次再查 */ }
};
document.addEventListener("visibilitychange", () => { if (!document.hidden) App.checkVersion(); });

// 正在填東西嗎：有視窗開著，或這一頁打過字還沒離開
App.busy = () => !!App._dirty || $$('.modal,.fl-modal,[id$="Modal"]').some((m) => m.getClientRects().length > 0);
document.addEventListener("input", (e) => { if (e.isTrusted && e.target.closest && e.target.closest(".view,.modal,.fl-modal,[id$='Modal']")) App._dirty = true; });

// 畫面最下面的提示條（網路不穩、有新版本）；不給文字＝收掉
App.bar = function (id, text, btn, fn) {
  let b = document.getElementById("bar_" + id);
  if (!text) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("div"); b.id = "bar_" + id; b.className = "app-bar"; document.body.appendChild(b); }
  b.innerHTML = `<span>${esc(text)}</span><button type="button" class="btn small primary">${esc(btn)}</button>`;
  b.lastElementChild.onclick = fn;
};
// 連線成敗（config.js 每次連線都會呼叫）：失敗才提示，恢復就收掉
App.net = function (ok) {
  if (ok) { clearTimeout(App._netT); App._netT = null; if (App._netBad) { App._netBad = false; App.bar("net"); } return; }
  if (!App.ME || App._netT || App._netBad) return;
  App._netT = setTimeout(() => {       // 1.5 秒內自己恢復就不打擾
    App._netT = null; App._netBad = true;
    App.bar("net", t("net_bad"), t("net_retry"), () => { App.bar("net"); App._netBad = false; if (App.busy()) sb.from("employees").select("id").limit(1).then(() => {}); else window.renderActiveView(); });
  }, 1500);
};

// 同一筆報工（或同一張紅單）已經有待處理的申請
App.appealDup = async function (row) {
  const k = row.selfcheck_id ? "selfcheck_id" : row.job_id ? "job_id" : row.red_ticket_id ? "red_ticket_id" : null;
  if (!k) return false;
  const { data } = await sb.from("appeals").select("id").eq("employee_id", row.employee_id).eq("status", "待處理").eq(k, row[k]).limit(1);
  return !!(data && data.length);
};

// 手機上把清單變成一筆一張卡片：把欄名放到每一格（樣式在 style.css 的 table.cards）
App.cards = function (sel) {
  const tb = $(sel + " table");
  if (!tb) return;
  const [head, ...rows] = [...tb.rows], names = [...head.cells].map((c) => c.textContent.trim());
  tb.classList.add("cards");
  rows.forEach((r) => { r.dataset.card = ""; [...r.cells].forEach((c, i) => { c.dataset.l = names[i] || ""; if (!c.children.length && !c.textContent.trim()) c.classList.add("nil"); }); });
};
// 清單太長先列前 n 筆，按一下再全部顯示
App.more = function (sel, n) {
  const box = $(sel), rows = $$(sel + " tr").slice(1);
  if (rows.length <= n) return;
  rows.slice(n).forEach((r) => (r.style.display = "none"));
  const b = document.createElement("button");
  b.type = "button"; b.className = "btn small ghost"; b.style.marginTop = "10px"; b.textContent = t("show_all_n", { n: rows.length });
  b.onclick = () => { rows.forEach((r) => (r.style.display = "")); b.remove(); };
  box.appendChild(b);
};

// 看板和報工是同一頁（2026-12-27），"report" 一律到看板的「開始報工」
App.go = function (view) {
  const toNew = view === "report";
  if (toNew) view = "home";
  App._dirty = false;
  App.checkVersion();
  App.activeView = view;
  $$(".view").forEach((v) => v.classList.toggle("hide", v.id !== "view-" + view));
  if (window.Nav) Nav.setActive();
  window.renderActiveView();
  if (toNew) { Home.setTab("one"); Home.toNew(); }
};

// 右上角：日期、姓名選單（組別、語言、登出）
App.paintMe = function () {
  const on = !!App.ME, d = new Date();
  $("#hdDate").classList.toggle("hide", !on);
  $("#hdMe").classList.toggle("hide", !on);
  $("#langBox").classList.toggle("hide", on);
  if (!on) return $("#meMenu").classList.add("hide");
  const [y, m, dd] = fmtDate(d).split("-");
  $("#hdDate").innerHTML = `<span class="hd-y">${y}-</span>${m}-${dd} · ${t("wd" + d.getDay())}`;
  $("#btnMe").textContent = App.ME.name + " ▾";
  $("#meName").textContent = App.ME.name;
  $("#whoami").textContent = [t(App.ME.role === "主管" ? "hb_r_boss" : App.ME.role === "組長" ? "hb_r_lead" : !App.can("report") ? "hb_r_view" : window.Floor && Floor.insp ? "hb_r_insp" : "hb_r_emp"), App.ME.team].filter(Boolean).join(" · ");
  $$("#meLang button").forEach((b) => {
    b.classList.toggle("on", b.dataset.l === window.LANG);
    b.onclick = () => { localStorage.setItem("lang_" + App.ME.id, b.dataset.l); App.ME.lang = b.dataset.l; setLang(b.dataset.l); };
  });
  $("#btnMe").onclick = (e) => { e.stopPropagation(); App.paintMe(); $("#meMenu").classList.toggle("hide"); };
  $("#meMenu").onclick = (e) => e.stopPropagation();
};
document.addEventListener("click", () => { const m = $("#meMenu"); if (m) m.classList.add("hide"); });

window.renderActiveView = function () {
  if (!App.ME) return;
  App.paintMe();
  // 離開管理頁就停掉看板自動更新
  if (App.activeView !== "admin" && window.Admin && Admin.dashTimer) {
    clearInterval(Admin.dashTimer); Admin.dashTimer = null;
  }
  // 離開看板頁就停掉計時器
  if (App.activeView !== "home" && window.Home && Home.timer) {
    clearInterval(Home.timer); Home.timer = null;
  }
  if (App.activeView === "home") Home.render();
  else if (App.activeView === "cal") Cal.render();
  else if (App.activeView === "incident") Incident.render();
  else if (App.activeView === "todo") Todo.render();
  else if (App.activeView === "score") Score.renderMine();
  else if (App.activeView === "team") Score.renderTeam();
  else if (App.activeView === "board") Board.render();
  else if (App.activeView === "appeals") Appeals.render();
  else if (App.activeView === "admin") Admin.render();
};

document.addEventListener("DOMContentLoaded", App.init);

// 已出貨或已收起的工單要從報工清單移除（資料庫不刪）。傳工單號清單，回傳其中不用列的。
App.shippedSet = async function (nos) {
  const out = new Set(), list = [...new Set(nos)];
  for (let i = 0; i < list.length; i += 200) {
    const { data } = await sb.from("work_orders").select("*").in("work_order_no", list.slice(i, i + 200));
    (data || []).forEach((w) => { if (w.shipped_at || w.list_hidden_at) out.add(w.work_order_no); });
  }
  return out;
};

// 這一站還能報幾顆。站不在這張單的製程上（文書、臨時工作）回 null＝不比累計。
// 同一站有好幾道：知道是第幾道就只算那一道，不知道就用「工單數量 × 道數」。
App.stationRoom = async function (wo, station, seq, total) {
  total = Number(total) || 0;
  if (!total || !station) return null;
  const { data, error } = await sb.from("work_order_routes").select("seq,station,station_type").eq("work_order_no", wo).eq("station", station);
  if (error) return { failed: true };          // 查不到就不能當成 0 顆放行
  const rs = (data || []).filter((r) => r.station_type === "工作站").sort((a, b) => String(a.seq).localeCompare(String(b.seq)));
  if (!rs.length) return null;
  const all = await App.doneJobs([wo]);
  if (all.failed) return { failed: true };
  let js = all.filter((j) => j.station === station), cap = total * rs.length;
  if (seq && rs.some((r) => String(r.seq) === String(seq))) {
    js = js.filter((j) => String(j.route_seq || rs[0].seq) === String(seq));
    cap = total;
  }
  return { done: js.reduce((a, j) => a + (Number(j.qty) || 0), 0), cap };
};

// 數量防呆。直接擋下：⓪ 報廢超過工單數量 ① 這次完成＋報廢超過工單數量 ② 這一站累計完成超過工單數量（room；重工／整修不傳）
// 報廢比完成多＝問一次。回傳 true 才可以送出。
App.qtyGuard = function (wo, qty, scrap, total, warn, room) {
  qty = Number(qty) || 0; scrap = Number(scrap) || 0; total = Number(total) || 0;
  const p = { wo, q: qty, s: scrap, t: total || "—" };
  if (total && scrap > total) { warn(t("qg_scrap", p)); return false; }
  if (total && qty + scrap > total) { warn(t("qg_over_one", Object.assign({ n: qty + scrap }, p))); return false; }
  if (room && room.failed) { warn(t("err_qty_lookup")); return false; }
  if (room && qty > 0 && room.done + qty > room.cap) {
    const r = Math.max(0, room.cap - room.done);
    warn(t(r ? "qg_over_sum" : "qg_full", { wo, d: room.done, q: qty, t: room.cap, r })); return false;
  }
  if (scrap > qty) return confirm(t("qg_ask", p));
  return true;
};

// 看不到全廠報工的人直接讀 jobs 會少算 → 用 doneJobs（所有人的）；看得到的（App.seesAll，perm.js）直接讀
App.isBoss = () => !!(App.ME && App.ME.role === "主管");

// 每顆預估工時：① 加工製程單的製程時間 ② 製程單沒填 → 同貨編同站過去實際中位數 ③ 再沒有 → 其他製程單同一站的中位數
// 傳入製程站的資料列和「工單 → 貨編」，回傳 (站) => { per, src, n } 或 null（2026-12-30 Tina 定案：以製程單為準）
App.stdEst = async function (routes, skuOf) {
  const has = (r) => Number(r.std_minutes) > 0;
  const miss = routes.filter((r) => r.station_type !== "加工戶" && !has(r));
  const med = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const act = {}, stStd = {};
  const skus = [...new Set(miss.map((r) => skuOf[r.work_order_no]).filter(Boolean))];
  if (skus.length) {
    const same = await App.fetchIn(skus, (p) => sb.from("work_orders").select("work_order_no,sku").in("sku", p).order("work_order_no"));
    const sk = {}; same.forEach((w) => (sk[w.work_order_no] = w.sku));
    const js = await App.doneJobs(Object.keys(sk));
    if (js.failed) throw new Error("network");
    js.forEach((j) => {
      const per = App.jobMin(j) / Math.max(1, Number(j.qty) || 1);
      if (per > 0 && per <= 480) (act[sk[j.work_order_no] + "|" + j.station] = act[sk[j.work_order_no] + "|" + j.station] || []).push(per);   // 超過 8 小時＝忘記按結束
    });
  }
  const left = miss.filter((r) => !act[skuOf[r.work_order_no] + "|" + r.station]).map((r) => r.station);
  if (left.length) {
    (await App.fetchIn(left, (p) => sb.from("work_order_routes").select("work_order_no,seq,station,std_minutes").in("station", p).order("work_order_no").order("seq")))
      .filter(has).forEach((r) => (stStd[r.station] = stStd[r.station] || []).push(Number(r.std_minutes)));
  }
  const r1 = (n) => Math.round(n * 10) / 10;
  return (r) => {
    if (has(r)) return { per: Number(r.std_minutes), src: "erp", n: 0 };
    const a = act[skuOf[r.work_order_no] + "|" + r.station];
    if (a) return { per: r1(med(a)), src: "actual", n: a.length };
    const b = stStd[r.station];
    return b ? { per: r1(med(b)), src: "station", n: b.length } : null;
  };
};

// 已派工作還剩多少（人員負荷頁和首頁負載卡共用）。算進來的：期間內、沒排日期、日期已過但還沒做完
// only＝只算這些人（同一站派給好幾個人要平均分，所以 assigns 還是要給全部的）
App.planLoad = async function (assigns, sKey, eKey, only) {
  const today = fmtDate(new Date());
  let list = (assigns || []).filter((a) => (!only || only.has(a.employee_id)) && (!a.due_date || (a.due_date <= eKey && (a.due_date >= sKey || a.due_date < today))));
  const gone = await App.shippedSet(list.map((a) => a.work_order_no));
  list = list.filter((a) => !gone.has(a.work_order_no));
  const out = { items: [], noEst: 0, guess: 0 }, nos = [...new Set(list.map((a) => a.work_order_no))];
  if (!nos.length) return out;
  const [wos, routes, done] = await Promise.all([
    App.fetchIn(nos, (p) => sb.from("work_orders").select("work_order_no,sku,qty,customer,product_name,due_date").in("work_order_no", p).order("work_order_no")),
    App.fetchIn(nos, (p) => sb.from("work_order_routes").select("*").in("work_order_no", p).order("work_order_no").order("seq")),
    App.doneJobs(nos),
  ]);
  if (done.failed) throw new Error("network");            // 沒抓齊就不要算出錯的數字
  const wMap = {}, skuOf = {}, rOf = {}, dSeq = {}, dSt = {};
  wos.forEach((w) => { wMap[w.work_order_no] = w; skuOf[w.work_order_no] = w.sku; });
  routes.forEach((r) => (rOf[r.work_order_no] = rOf[r.work_order_no] || []).push(r));
  done.forEach((j) => {
    const k = j.work_order_no + "|" + j.station, q = Number(j.qty) || 0;
    if (j.route_seq) dSeq[k + "|" + j.route_seq] = (dSeq[k + "|" + j.route_seq] || 0) + q; else dSt[k] = (dSt[k] || 0) + q;
  });
  const est = await App.stdEst(routes, skuOf);
  // 每一道還剩幾顆。同一站有好幾道時一道一道算；沒記是第幾道的報工，從前面的道次補起
  const leftOf = {};
  nos.forEach((no) => {
    const total = Number((wMap[no] || {}).qty) || 0, pool = {};
    (rOf[no] || []).forEach((r) => {
      const k = no + "|" + r.station, only = rOf[no].filter((x) => x.station === r.station).length === 1;
      if (!(k in pool)) pool[k] = dSt[k] || 0;
      let d = dSeq[k + "|" + r.seq] || 0;
      if (only) d = Object.keys(dSeq).filter((x) => x.startsWith(k + "|")).reduce((s, x) => s + dSeq[x], 0);
      const take = only ? pool[k] : Math.min(pool[k], Math.max(0, (total || 1) - d));
      pool[k] -= take; d += take;
      leftOf[no + "|" + r.seq] = r.closed_at ? 0 : total ? Math.max(0, total - d) : (d > 0 ? 0 : 1);   // 已關閉的站當作做完
    });
  });
  // 這一站派給幾個人（不管排哪一天；派「不限站」的人每一站都算有份）
  const share = (no, st) => new Set((assigns || []).filter((x) => x.work_order_no === no && (!x.station || x.station === st)).map((x) => x.employee_id)).size || 1;
  const seen = new Set();
  list.forEach((a) => {
    const w = wMap[a.work_order_no] || {}, total = Number(w.qty) || null, all = rOf[a.work_order_no] || [];
    let rs = all.filter((r) => r.station_type !== "加工戶" && (!a.station || r.station === a.station));
    if (a.station && !all.some((r) => r.station === a.station)) rs = [{ work_order_no: a.work_order_no, seq: "?" + a.station, station: a.station }];   // 製程單上找不到這一站
    if (!all.length && !a.station) out.noEst++;            // 整張單沒有製程站：算不出來，要提醒，不能默默當 0
    rs.forEach((r) => {
      const k = a.employee_id + "|" + a.work_order_no + "|" + r.seq;
      if (seen.has(k)) return;                             // 派「不限站」又派其中一站，只算一次
      seen.add(k);
      const lk = a.work_order_no + "|" + r.seq, left = lk in leftOf ? leftOf[lk] : (total || 1);
      if (!(left > 0)) return;
      const e = est(r), n = share(a.work_order_no, r.station);
      if (!e) out.noEst++; else if (e.src !== "erp") out.guess++;
      out.items.push({ employee_id: a.employee_id, wo: a.work_order_no, customer: w.customer, product_name: w.product_name,
        station: r.station, left, total, share: n, per: e ? e.per : null, src: e ? e.src : "", mins: e ? Math.round(e.per * left / n) : 0,
        due: w.due_date, plan: a.due_date });             // due＝客戶交期、plan＝主管排的製作日期
    });
  });
  return out;
};

// 這些工單「所有人」做完的報工（jobs 只讀得到自己的，進度要走資料庫函式 v130；還沒裝就退回直接讀）。
App.doneJobs = async function (nos) {
  const list = [...new Set(nos)], out = [];
  const parts = [];
  for (let i = 0; i < list.length; i += 40) parts.push(list.slice(i, i + 40));
  while (parts.length) {
    const part = parts.shift();
    const r = await sb.rpc("wo_done_jobs", { p_wos: part });
    // 剛好滿 1000 筆＝後面被切掉了 → 拆成兩半重抓
    if (!r.error && Array.isArray(r.data) && r.data.length >= 1000 && part.length > 1) {
      const h = Math.ceil(part.length / 2);
      parts.unshift(part.slice(0, h), part.slice(h));
      continue;
    }
    if (!r.error && Array.isArray(r.data)) { r.data.forEach((j) => out.push(Object.assign(j, { employees: { name: j.employee_name } }))); continue; }
    const q = await sb.from("jobs").select("work_order_no,station,route_seq,qty,status,end_at,work_minutes,alloc_minutes,employee_id,employees(name)")
      .eq("status", "done").in("work_order_no", part);
    if (q.error || !/PGRST202|42883/.test(r.error && r.error.code || "")) out.failed = true;      // 不是「函式還沒裝」＝查詢失敗，資料不完整
    out.push(...(q.data || []));
  }
  return out;
};
