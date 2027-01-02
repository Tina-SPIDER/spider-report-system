// ============================================================
//  每人權限：可檢視／可編輯哪些區塊（v159；戰情室看板 v173）
//  * App.can("jobs")＝能編輯；App.can("jobs","v")＝看得到
//  * 真正擋住的是資料庫（_live_v173_board_perms.sql），這裡只是讓畫面一致
//  * 資料庫還沒升級、或讀不到時，照原本的身分（員工／主管）
// ============================================================
(function () {
  "use strict";
  // [代號, 名稱, 編輯是指什麼（空＝這一塊只有看）, 只有編輯沒有檢視]
  const GROUPS = [
    ["grp_board", [["b_tv"], ["b_plan", 0, 1], ["b_os", 0, 1], ["b_qc", 0, 1], ["b_rd"], ["b_score"]]],
    ["grp_floor", [["report", 0, 1, 1], ["assign", 0, 1], ["jobs", 0, 1], ["jobdel", 0, 1, 1], ["ship", 0, 1], ["incident", 0, 1]]],
    ["grp_watch", [["dash"], ["machine"], ["daily"], ["os", 0, 1], ["progress", 0, 1], ["load"], ["due", 0, 1, 1]]],
    ["grp_perf", [["appeal", 0, 1], ["audit"], ["ot"]]],
    ["grp_sys", [["emp", 0, 1], ["mach", 0, 1], ["wo", 0, 1, 1], ["todo"], ["dl"], ["perm", 0, 1, 1]]],
  ];
  const ALL = GROUPS.flatMap((g) => g[1]), KEYS = ALL.map((x) => x[0]);
  const EDIT = new Set(ALL.filter((x) => x[2]).map((x) => x[0])), ONLY = new Set(ALL.filter((x) => x[3]).map((x) => x[0]));
  const EMP_SEE = ["assign", "incident", "os", "progress", "load"];
  const FULL = ["jobs", "dash", "machine", "daily", "ship", "appeal", "audit", "ot", "dl"];   // 跟資料庫 sees_all() 一樣

  const roleOf = (role) => {
    const o = {};
    if (role === "主管") KEYS.forEach((k) => { if (k !== "perm") o[k] = EDIT.has(k) ? "e" : "v"; });
    else { o.report = "e"; EMP_SEE.forEach((k) => (o[k] = "v")); if (role === "組長") ["assign", "incident", "os", "progress"].forEach((k) => (o[k] = "e")); }
    return o;
  };
  const PRESET = {
    emp: roleOf("員工"),
    view: Object.fromEntries(KEYS.filter((k) => !ONLY.has(k) && k !== "emp" && k !== "b_score").map((k) => [k, "v"])),
    boss: roleOf("主管"),
    none: {},
  };

  App.PERM = {};
  App.can = (key, mode) => { const v = App.ME && App.PERM[key]; return mode === "v" ? v === "v" || v === "e" : v === "e"; };
  App.seesAll = () => FULL.some((k) => App.can(k, "v"));          // 讀得到全廠報工
  App.noReport = new Set();                                        // 不能報工的人：選人清單不列

  App.loadPerm = async function (me) {
    let p = null;
    try {
      const [a, b] = await Promise.all([sb.rpc("my_perms"), sb.rpc("perm_no_report")]);
      if (!a.error && a.data) p = a.data;
      App.noReport = new Set(b.error ? [] : (b.data || []).map((x) => (typeof x === "string" ? x : x.perm_no_report)));
    } catch (_) { /* 照身分 */ }
    App.permReady = !!p;
    App.PERM = p || roleOf(me.role);
    KEYS.forEach((k) => document.body.classList.toggle("ro-" + k, App.PERM[k] !== "e"));
    document.body.classList.toggle("ro-osdo", App.PERM.report !== "e" && App.PERM.os !== "e");
  };
  App.reporters = (list) => (list || []).filter((e) => !App.noReport.has(e.id));

  // 後台分頁 → 權限代號（報工紀錄大家都有：沒有權限的人只看得到自己的）
  const TAB = { dashboard: "dash", machine: "machine", streport: "daily", os: "os", progress: "progress", load: "load", assign: "assign", ship: "ship", incident: "incident",
    audit: "audit", ot: "ot", emp: "emp", machmgr: "mach", wo: "wo", todos: "todo", download: "dl", perm: "perm" };
  App.canTab = (tab) => tab === "jobs" || (TAB[tab] ? App.can(TAB[tab], "v") && (tab !== "perm" || App.permReady) : !!(App.ME && App.ME.role === "主管"));

  Object.assign(window.I18N.zh, {
    admin_perm: "權限設定", hb_r_view: "檢視", px_look: "去看", px_boss_do: "等主管處理的事",
    grp_board: "戰情室看板", px_own: "自己", px_board: "看板一張表",
    px_b_tv: "生產狀況", px_b_tv_d: "現場狀態、加班、每人產能", px_b_plan: "生產排程", px_b_plan_d: "編輯＝調整交期、派工", px_b_os: "委外狀況", px_b_os_d: "編輯＝登記送出、回廠",
    px_b_qc: "QC 狀況", px_b_qc_d: "編輯＝填巡檢紀錄", px_b_rd: "RD 產能負荷", px_b_rd_d: "待辦進度、工時分析", px_b_score: "個人分數", px_b_score_d: "勾＝看全部人的金額；沒勾＝只看自己",
    px_report: "報工", px_report_d: "可以開始、暫停、結束報工", px_assign: "工單指派", px_assign_d: "派工、改站別和日期",
    px_jobs: "報工紀錄（全廠）", px_jobs_d: "修改、強制結束、作廢", px_jobdel: "刪除報工", px_jobdel_d: "永久刪除，建議只給一兩個人",
    px_ship: "出貨確認", px_ship_d: "確認出貨、取消出貨", px_incident: "異常處理", px_incident_d: "標記已處理、撤銷缺失",
    px_dash: "即時看板", px_machine: "機台使用率", px_daily: "每日站別回報", px_os: "委外追蹤", px_os_d: "指派送貨、修改送收紀錄", px_progress: "工單進度", px_progress_d: "關站、重新打開",
    px_load: "人員負荷", px_due: "行事曆改交期", px_due_d: "每張工單限改一次", px_appeal: "申訴、紅單、重工", px_appeal_d: "審核、開紅單、巡檢", px_audit: "報工稽核", px_ot: "加班時數",
    px_emp: "員工管理", px_emp_d: "改資料、停用、重設密碼", px_mach: "機台管理", px_mach_d: "新增、停用、刪除機台", px_wo: "工單匯入", px_wo_d: "匯入 ERP 工單", px_todo: "員工待辦", px_dl: "資料下載", px_perm: "權限設定", px_perm_d: "就是這一頁",
    px_one: "一次設定一個人", px_all: "全部人一張表", px_who: "這個人：", px_quick: "快速套用：", px_p_emp: "員工", px_p_view: "只能看", px_p_boss: "主管", px_p_none: "全部不給",
    px_see: "檢視", px_edit: "編輯", px_name: "姓名", px_tip: "點格子會輪流換：", px_l_n: "— 不給看", px_l_v: "看 只能看", px_l_e: "改 可編輯", px_c_v: "看", px_c_e: "改",
    px_locked: "管理員固定全部可用，不能改", px_self: "這是你自己，不能改自己的權限", px_std: "照「{r}」身分", px_custom: "已個別設定", px_unsaved: "還沒儲存（{n} 人）", px_none: "沒有改任何設定",
    px_note: "「我的看板、行事曆、我的待辦、我的績效、異常回報」每個人都有，不用設定。改好要按儲存，對方重新整理畫面後選單就會更新。",
    px_ask: "要改這些人的權限嗎？\n\n{l}", px_ok: "已儲存 {n} 人", px_fail: "{n} 沒有存成功：{m}", px_wait: "資料庫還沒升級（_live_v173_board_perms.sql）",
  });
  Object.assign(window.I18N.vi, {
    admin_perm: "Phân quyền", hb_r_view: "Chỉ xem", px_look: "Xem", px_boss_do: "Việc chờ quản lý xử lý",
    grp_board: "Bảng điều hành", px_own: "Của mình", px_board: "Bảng quyền xem bảng",
    px_b_tv: "Tình hình sản xuất", px_b_tv_d: "Hiện trường, tăng ca, năng suất", px_b_plan: "Lịch sản xuất", px_b_plan_d: "Sửa = đổi ngày giao, phân công", px_b_os: "Gia công ngoài (bảng)", px_b_os_d: "Sửa = ghi ngày gửi, ngày về",
    px_b_qc: "Tình hình QC", px_b_qc_d: "Sửa = nhập phiếu tuần tra", px_b_rd: "Tải công việc RD", px_b_rd_d: "Việc cần làm, giờ công", px_b_score: "Điểm cá nhân", px_b_score_d: "Có chọn = xem tiền của mọi người；không chọn = chỉ xem của mình",
    px_report: "Báo công", px_report_d: "Bắt đầu, tạm dừng, kết thúc", px_assign: "Phân công lệnh", px_assign_d: "Phân công, sửa công đoạn và ngày",
    px_jobs: "Lịch sử báo công (toàn xưởng)", px_jobs_d: "Sửa, buộc kết thúc, hủy", px_jobdel: "Xóa báo công", px_jobdel_d: "Xóa vĩnh viễn, chỉ nên cho 1–2 người",
    px_ship: "Xác nhận xuất hàng", px_ship_d: "Xác nhận, hủy xuất hàng", px_incident: "Xử lý bất thường", px_incident_d: "Đánh dấu đã xử lý, hủy lỗi",
    px_dash: "Bảng trực tiếp", px_machine: "Tỷ lệ dùng máy", px_daily: "Báo cáo công đoạn hằng ngày", px_os: "Gia công ngoài", px_os_d: "Phân công giao, sửa giao nhận", px_progress: "Tiến độ lệnh", px_progress_d: "Đóng, mở lại công đoạn",
    px_load: "Tải công việc", px_due: "Đổi ngày giao trên lịch", px_due_d: "Mỗi lệnh chỉ đổi một lần", px_appeal: "Khiếu nại, phiếu đỏ, làm lại", px_appeal_d: "Duyệt, mở phiếu đỏ, tuần tra", px_audit: "Kiểm tra báo công", px_ot: "Giờ tăng ca",
    px_emp: "Quản lý nhân viên", px_emp_d: "Sửa, ngừng, đặt lại mật khẩu", px_mach: "Quản lý máy", px_mach_d: "Thêm, ngừng, xóa máy", px_wo: "Nhập lệnh SX", px_wo_d: "Nhập từ ERP", px_todo: "Việc cần làm của NV", px_dl: "Tải dữ liệu", px_perm: "Phân quyền", px_perm_d: "Chính là trang này",
    px_one: "Từng người", px_all: "Tất cả trong một bảng", px_who: "Nhân viên:", px_quick: "Áp dụng nhanh:", px_p_emp: "Nhân viên", px_p_view: "Chỉ xem", px_p_boss: "Quản lý", px_p_none: "Không cho",
    px_see: "Xem", px_edit: "Sửa", px_name: "Tên", px_tip: "Bấm ô để đổi:", px_l_n: "— Không cho", px_l_v: "Xem", px_l_e: "Sửa được", px_c_v: "Xem", px_c_e: "Sửa",
    px_locked: "Quản trị viên luôn có toàn quyền", px_self: "Không thể sửa quyền của chính mình", px_std: "Theo vai trò «{r}»", px_custom: "Đã thiết lập riêng", px_unsaved: "Chưa lưu ({n} người)", px_none: "Chưa thay đổi gì",
    px_note: "Bảng của tôi, lịch, việc cần làm, thành tích và báo bất thường thì ai cũng có. Sửa xong phải bấm Lưu; người kia tải lại trang thì menu mới đổi.",
    px_ask: "Đổi quyền của những người này?\n\n{l}", px_ok: "Đã lưu {n} người", px_fail: "{n} chưa lưu được: {m}", px_wait: "Cơ sở dữ liệu chưa nâng cấp (_live_v173_board_perms.sql)",
  });

  const css = document.createElement("style");
  css.textContent = `
    /* 只能看的人：把會改資料的東西收起來 */
    .ro-ship #shTable :is([data-ship],[data-unship],[data-shd]), .ro-mach #pane-machmgr > .card:first-child, .ro-mach #machMgrTable [data-del],
    .ro-emp #pane-emp > .card:first-child, .ro-emp #empTable [data-pw], .ro-incident #scVoidBox [data-scvoid], .ro-osdo #osTable :is([data-os="send"],[data-os="back"]),
    .ro-appeal #appealsBox :is(.ap-go,.ap-ok,.ap-no,.ap-red-ok,.ap-red-no,.ap-sum,[data-rw] [data-ok]), .ro-appeal #flModal [data-rv] :is([data-ok],input) { display: none !important; }
    .ro-emp #empTable :is(input,select), .ro-mach #machMgrTable [data-act], .ro-appeal #appealsBox .card :is(input,select,textarea) { pointer-events: none; opacity: .75; }
    .ro-appeal #appealsBox .card label { pointer-events: none; }   /* 點整列文字也會勾到方塊，一起鎖 */
    .ro-report #hbNew, .ro-report #myRun, .ro-report #calDrawer [data-report] { display: none !important; }
    .pm-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px}.pm-bar select,.pm-bar button{width:auto}.pm-bar .sp{flex:1}
    .pm-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(228px,1fr));gap:12px;align-items:start}
    .pm-c{border:1px solid var(--line);border-radius:12px;overflow:hidden}
    .pm-i,.pm-h{display:grid;grid-template-columns:minmax(0,1fr) 40px 40px;align-items:center;padding:8px 8px 8px 12px;border-bottom:1px solid var(--line)}
    .pm-h{background:var(--card2);font-weight:700}.pm-h span{font-size:14px;color:var(--muted);text-align:center}
    .pm-i{min-height:58px}.pm-i:last-child{border:0}.pm-i small{display:block;color:var(--muted);font-size:14px}.pm-i>label,.pm-i>span{text-align:center;margin:0}
    .pm-i input[type=checkbox]{width:22px!important;height:22px;cursor:pointer;margin:0;vertical-align:middle}.pm-i.off b{color:var(--muted);font-weight:400}.pm-no{color:var(--muted);opacity:.6}
    .pm-w{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
    table.pm-t{border-collapse:separate;border-spacing:0;width:auto}.pm-t th,.pm-t td{border-bottom:1px solid var(--line);border-right:1px solid var(--line);padding:5px 1px;text-align:center;white-space:nowrap}
    .pm-t thead th{background:var(--card2);font-size:14px;line-height:1.35;white-space:normal}.pm-t tbody tr:last-child td{border-bottom:0}
    .pm-t .p{position:sticky;left:0;background:var(--card);text-align:left;padding:6px 10px;z-index:1;min-width:76px}.pm-t thead .p{background:var(--card2)}
    .pm-t .gl{border-left:2px solid var(--muted)}.pm-t .chg{box-shadow:inset 0 0 0 2px #fbbf24}
    .pm-s{width:38px;min-height:40px;padding:4px 0;font:inherit;font-size:15px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--muted);cursor:pointer}
    .pm-s.v,.pm-lg.v{background:#22304a;color:#bcd4f7;border-color:#3b5380}.pm-s.e,.pm-lg.e{background:#166534;color:#dcfce7;border-color:#22c55e}.pm-s:disabled{opacity:.55;cursor:default}
    .pm-b{width:100%!important}.pm-b th small,.pm-b td small{display:block;font-size:14px;font-weight:400;color:var(--muted);white-space:normal}.pm-t.pm-b thead th{font-size:17px;padding:8px 6px;vertical-align:top}
    .pm-b .pm-s{width:min(110px,94%);min-width:64px;min-height:44px;font-size:17px}.pm-b .p{min-width:110px}
    .pm-lg{border:1px solid var(--line);border-radius:8px;padding:2px 12px;font-size:15px}.pm-warn{color:#fbbf24}`;
  document.head.appendChild(css);
  // 只能看申訴的人：勾選、輸入框全部停用（鍵盤也按不動）
  document.addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("appealsBox"); if (!box) return;
    new MutationObserver(() => { if (document.body.classList.contains("ro-appeal")) box.querySelectorAll(".card :is(input,select,textarea)").forEach((i) => { if (!i.disabled) i.disabled = true; }); })
      .observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  });

  // ---------- 權限設定頁 ----------
  const P = (window.Perm = { way: "board", cur: null, rows: [], KEYS });
  const same = (a, b) => KEYS.every((k) => (a[k] || "") === (b[k] || ""));
  const std = (r) => PRESET[r.role === "主管" ? "boss" : "emp"];
  const clean = (p) => { const o = {}; KEYS.forEach((k) => { if (p[k]) o[k] = EDIT.has(k) ? p[k] : "v"; }); return o; };
  const lock = (r) => (r.admin ? "px_locked" : r.id === App.ME.id ? "px_self" : "");
  const permLock = (k) => k === "perm" && App.ME.account !== "admin";     // 「權限設定」只有管理員能給
  const dirty = () => P.rows.filter((r) => !same(r.now, r.was));
  P.dirty = () => dirty().length > 0;

  const set = (r, k, mode, on) => {
    const p = r.now;
    if (ONLY.has(k)) { if (on) p[k] = "e"; else delete p[k]; }
    else if (mode === "e") p[k] = on ? "e" : "v";
    else if (on) p[k] = p[k] || "v"; else delete p[k];
    if (k === "jobdel" && on) p.jobs = "e";
    if (p.jobs !== "e") delete p.jobdel;
  };

  const oneHtml = () => {
    const r = P.rows.find((x) => x.id === P.cur) || P.rows[0], lk = lock(r), hit = Object.keys(PRESET).find((n) => same(PRESET[n], r.now));
    P.cur = r.id;
    const box = (k, m, on) => `<label><input type="checkbox" data-k="${k}" data-m="${m}" aria-label="${esc(t("px_" + k))} ${t(m === "v" ? "px_see" : "px_edit")}"${on ? " checked" : ""}${lk || permLock(k) ? " disabled" : ""}></label>`, no = '<span class="pm-no">—</span>';
    return `<div class="pm-bar"><label for="pmWho" style="margin:0">${t("px_who")}</label><select id="pmWho">${P.rows.map((x) => `<option value="${x.id}"${x === r ? " selected" : ""}>${esc(x.name)}${same(x.now, x.was) ? "" : " ＊"}</option>`).join("")}</select>
      <span class="muted">${t("px_quick")}</span>${Object.keys(PRESET).map((n) => `<button type="button" class="btn small ${hit === n ? "primary" : "ghost"}" data-p="${n}"${lk ? " disabled" : ""}>${t("px_p_" + n)}</button>`).join("")}
      <span class="muted">${lk ? t(lk) : same(r.now, std(r)) ? t("px_std", { r: t(r.role === "主管" ? "px_p_boss" : "px_p_emp") }) : t("px_custom")}</span></div>
      <div class="pm-cols">${GROUPS.map(([g, it]) => `<section class="pm-c"><div class="pm-h">${t(g)}<span>${t("px_see")}</span><span>${t("px_edit")}</span></div>${it.map(([k]) => `<div class="pm-i${r.now[k] ? "" : " off"}">
        <div><b>${t("px_" + k)}</b>${EDIT.has(k) || k.startsWith("b_") ? `<small>${t("px_" + k + "_d")}</small>` : ""}</div>${ONLY.has(k) ? no : box(k, "v", !!r.now[k])}${EDIT.has(k) ? box(k, "e", r.now[k] === "e") : no}</div>`).join("")}</section>`).join("")}</div>`;
  };
  const brk = (s) => { s = s.replace(/（.*?）/g, ""); return window.LANG === "vi" ? esc(s) : esc(s).replace(/、/g, "<br>").replace(/^([^<]{2})([^<]{2,3})$/, "$1<br>$2").replace("機台<br>使用率", "機台<br>使用<br>率").replace("每日站別回報", "每日<br>站別<br>回報").replace("行事曆改交期", "改<br>交期"); };
  const allHtml = () => `<div class="pm-bar"><span class="muted">${t("px_tip")}</span><span class="pm-lg">${t("px_l_n")}</span><span class="pm-lg v">${t("px_l_v")}</span><span class="pm-lg e">${t("px_l_e")}</span></div>
      <div class="pm-w"><table class="pm-t"><thead><tr><th class="p" rowspan="2">${t("px_name")}</th>${GROUPS.map(([g, it]) => `<th class="gl" colspan="${it.length}">${t(g)}</th>`).join("")}</tr>
      <tr>${GROUPS.map(([, it]) => it.map(([k], i) => `<th${i ? "" : ' class="gl"'}>${brk(t("px_" + k))}</th>`).join("")).join("")}</tr></thead><tbody>
      ${P.rows.map((r) => `<tr><td class="p">${esc(r.name)}</td>${GROUPS.map(([, it]) => it.map(([k], i) => { const v = r.now[k] || "", w = t(v ? "px_c_" + v : "px_l_n");
        return `<td class="${i ? "" : "gl "}${(r.was[k] || "") === v ? "" : "chg"}"><button type="button" class="pm-s ${v}" data-u="${r.id}" data-c="${k}" aria-label="${esc(r.name)} ${esc(t("px_" + k))} ${esc(w)}"${lock(r) || permLock(k) ? " disabled" : ""}>${v ? w : "—"}</button></td>`; }).join("")).join("")}</tr>`).join("")}</tbody></table></div>`;

  const BOARDS = GROUPS[0][1].map((x) => x[0]);
  const boardHtml = () => `<div class="pm-bar"><span class="muted">${t("px_tip")}</span><span class="pm-lg">${t("px_l_n")}</span><span class="pm-lg v">${t("px_l_v")}</span><span class="pm-lg e">${t("px_l_e")}</span></div>
      <div class="pm-w"><table class="pm-t pm-b"><thead><tr><th class="p">${t("px_name")}</th>${BOARDS.map((k) => `<th>${t("px_" + k)}<small>${t("px_" + k + "_d").replace("；", "<br>")}</small></th>`).join("")}</tr></thead><tbody>
      ${P.rows.map((r) => `<tr><td class="p">${esc(r.name)}<small>${lock(r) ? t(lock(r)) : esc(t(r.role === "主管" ? "px_p_boss" : "px_p_emp"))}</small></td>${BOARDS.map((k) => { const v = r.now[k] || "", w = v ? t("px_c_" + v) : k === "b_score" ? t("px_own") : "—";
        return `<td class="${(r.was[k] || "") === v ? "" : "chg"}"><button type="button" class="pm-s ${v}" data-u="${r.id}" data-c="${k}" aria-label="${esc(r.name)} ${t("px_" + k)} ${v ? w : t("px_l_n")}"${lock(r) ? " disabled" : ""}>${w}</button></td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;

  P.draw = function () {
    const w = document.querySelector("#pmBody .pm-w"), left = w ? w.scrollLeft : 0, n = dirty().length;
    $$("#pane-perm [data-way]").forEach((b) => (b.className = "btn small " + (b.dataset.way === P.way ? "primary" : "ghost")));
    $("#pmMsg").textContent = n ? t("px_unsaved", { n }) : "";
    $("#btnPmSave").disabled = !n;
    $("#pmBody").innerHTML = !P.rows.length ? `<p class="muted">${t("no_data")}</p>` : P.way === "one" ? oneHtml() : P.way === "board" ? boardHtml() : allHtml();
    const w2 = document.querySelector("#pmBody .pm-w"); if (w2) w2.scrollLeft = left;
  };

  P.render = async function () {
    if (!App.can("perm")) return;
    const pane = $("#pane-perm");
    pane.innerHTML = `<div class="card"><div class="pm-bar"><h3 style="margin:0">${t("admin_perm")}</h3><button type="button" data-way="board">${t("px_board")}</button><button type="button" data-way="one">${t("px_one")}</button><button type="button" data-way="all">${t("px_all")}</button>
      <span class="sp"></span><span id="pmMsg" class="pm-warn" role="status"></span><button type="button" id="btnPmSave" class="btn primary">${t("save")}</button></div>
      <div id="pmBody"><p class="muted">${t("loading")}</p></div><p class="muted" style="font-size:14px;margin:12px 0 0">${t("px_note")}</p></div>`;
    $("#btnPmSave").onclick = P.save;
    pane.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.way) { P.way = b.dataset.way; return P.draw(); }
      if (b.dataset.p) {
        const r = P.rows.find((x) => x.id === P.cur), keep = r.now.perm;
        r.now = Object.assign({}, PRESET[b.dataset.p]); if (keep && App.ME.account !== "admin") r.now.perm = keep;
        return P.draw();
      }
      if (b.dataset.c) {
        const k = b.dataset.c, r = P.rows.find((x) => x.id === b.dataset.u), v = r.now[k];
        if (ONLY.has(k)) set(r, k, "e", !v); else if (!v) set(r, k, "v", true); else if (v === "v" && EDIT.has(k)) set(r, k, "e", true); else set(r, k, "v", false);
        P.draw(); const x = pane.querySelector(`[data-u="${r.id}"][data-c="${k}"]`); if (x) x.focus();
      }
    };
    pane.onchange = (e) => {
      const i = e.target;
      if (i.id === "pmWho") { P.cur = i.value; return P.draw(); }
      if (!i.dataset.k) return;
      set(P.rows.find((x) => x.id === P.cur), i.dataset.k, i.dataset.m, i.checked);
      P.draw(); const x = pane.querySelector(`[data-k="${i.dataset.k}"][data-m="${i.dataset.m}"]`); if (x) x.focus();
    };
    if (!P.dirty()) {                       // 換頁回來時，還沒存的不要洗掉
      const { data, error } = await sb.rpc("perm_list");
      if (error) { $("#pmBody").innerHTML = `<p class="muted">${esc(/schema cache|PGRST202/i.test(error.message + error.code) ? t("px_wait") : friendlyErr(error))}</p>`; return; }
      P.rows = (data || []).map((r) => Object.assign(r, { now: clean(r.perms), was: clean(r.perms) }));
    }
    P.draw();
  };

  P.save = async function () {
    const list = dirty();
    if (!list.length) return toast(t("px_none"), "err");
    if (!confirm(t("px_ask", { l: list.map((r) => r.name).join("、") }))) return;
    $("#btnPmSave").disabled = true;
    let n = 0;
    for (const r of list) {
      // 跟原本身分一樣就不另外存，之後改身分才會跟著變
      const { error } = await sb.rpc("perm_save", { p_emp: r.id, p_perms: same(r.now, std(r)) ? null : r.now, p_ver: 2 });
      if (error) toast(t("px_fail", { n: r.name, m: error.message }), "err"); else { r.was = Object.assign({}, r.now); n++; }
    }
    if (n) { Poll.empsChanged(); toast(t("px_ok", { n }), "ok"); }      // 會連帶改「免報工」
    const b = await sb.rpc("perm_no_report"); if (!b.error) App.noReport = new Set((b.data || []).map((x) => (typeof x === "string" ? x : x.perm_no_report)));
    P.draw();
  };
  window.addEventListener("beforeunload", (e) => { if (App.ME && P.dirty()) { e.preventDefault(); e.returnValue = ""; } });
  P.reset = () => { P.rows = []; P.cur = null; };
})();
