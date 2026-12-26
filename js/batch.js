// ============================================================
//  合併報工（批次）＋自動拆分工時　v114
//    一次選好幾張工單 → 按一次開始 → 結束時填數量 → 系統照數量比例拆分工時。
//    只透過 sb.rpc 呼叫 batch_* 函式；資料庫還沒升級（函式不存在）或不在試用名單 → 整塊不顯示，
//    原本的單張報工完全不受影響。
// ============================================================
window.Batch = {
  boot: null, open: [], notices: [], at: 0, hits: [], rec: null, timer: null,
  F: { station: "", trip: "os_send", machine: "", wos: [], people: [], content: "", kinds: {} },
};

Object.assign(window.I18N.zh, {
  bt_title: "合併報工（多張工單一起做）", bt_sub: "同一站、同一台、一起做的工單選在一起，按一次開始；結束時填數量，系統自動照數量拆分工時。",
  bt_station: "工作站", bt_g_work: "現場工站", bt_g_rd: "RD／文書", bt_g_os: "委外廠商", bt_pick: "請選擇",
  bt_trip_send: "🚚 送出去", bt_trip_back: "📥 拿回來", bt_machine: "使用機台", bt_machine_new: "其他（自己輸入）", bt_machine_ph: "請輸入機台或工具名稱",
  bt_busy: "{who} 使用中", bt_mine: "我有一批開著", bt_content: "作業內容", bt_content_ph: "請輸入這次在做什麼（必填）",
  bt_wos: "工單（可多選）", bt_search_ph: "打工單號碼／品名／客戶，點一下加入（Enter 加第一筆）", bt_no_hit: "找不到符合的工單", bt_use_free: "直接用「{q}」當工單號碼", bt_use_cust: "➕ 用客戶名稱加入：{q}（{n} 筆）",
  bt_picked: "已選 {n} 張", bt_none_picked: "還沒選工單", bt_nowo_ok: "這一站可以不選工單", bt_pack: "📦 帶入全部還在外面的工單",
  bt_qty: "數量", bt_done: "已做", bt_out: "在外", bt_not_route: "不在途程", bt_shipped: "已出貨",
  bt_people: "一起做的人（選了對方就不用自己再報）", bt_start: "▶ 開始這一批", bt_need_station: "請先選工作站", bt_need_machine: "請選使用機台", bt_need_wo: "請至少選 1 張工單", bt_need_content: "請輸入作業內容",
  bt_started: "已開始 {no}", bt_running: "進行中的批次", bt_no_open: "目前沒有進行中的批次",
  bt_pause: "⏸ 暫停", bt_resume: "▶ 繼續", bt_pause_all: "⏸ 全部暫停", bt_resume_all: "▶ 全部繼續", bt_end: "✔ 結束並填數量", bt_change: "＋／－ 工單", bt_members: "👥 人員",
  bt_paused: "暫停中", bt_run: "進行中", bt_elapsed: "已做", bt_min: "分", bt_grace: "🕐 剛開始 5 分鐘內：漏加的工單可以直接補進這一批",
  bt_over12: "⚠ 超過 12 小時沒結束", bt_ph0: "架模校正", bt_ph1: "實機加工", bt_ph2: "品檢", bt_ph3: "來料檢查", bt_ep_title3: "現在還在「來料檢查」", bt_ep_next3: "檢查完，開始加工", jp_in_only: "只做來料檢查，結束報工", bt_ph_now: "現在計時：{p}", bt_ph_next: "這張繼續做，換下一段 →", bt_quit: "✔ 結束這張", bt_quit_batch: "✔ 結束這批",
  bt_reason_title: "已經暫停了。原因是？", bt_reason_sub: "已經先幫您停下來，原因可以現在選，也可以略過。", bt_skip: "略過", bt_reason_other_ph: "其他原因",
  bt_end_title: "結束 {no}：填數量", bt_chg_title: "變更工單前，先填目前為止的數量", bt_multi_hint: "👥 這一批有 {n} 個人：數量請填「每個人自己的份」。",
  bt_proc: "本批加工數量", bt_ok_qty: "完成（良品）", bt_scrap: "報廢", bt_pct: "本站完成度", bt_pct_pick: "請選", bt_pct_all: "本站完成度　全部工單一次選：", bt_pct_all_hint: "選了會套用到下面每一張，個別不一樣的再單獨改", bt_os_qty_send: "送出顆數", bt_os_qty_back: "取回良品", bt_os_ng: "不良", bt_due_back: "預計回廠日", bt_note: "備註",
  bt_wo_total: "工單 {q}／已做 {d}", bt_wo_out: "還在外面 {o}", bt_err_proc: "{wo}：本批加工數量必填，而且不可為 0", bt_err_sum: "{wo}：完成＋報廢 超過 本批加工數量", bt_err_os: "{wo}：數量必填，而且不可為 0", bt_err_pct: "{wo}：請選本站完成度",
  bt_confirm_end: "確定結束", bt_ended: "已結束 {no}，批次工時 {m} 分", bt_cancel: "取消", bt_ok: "確定",
  bt_same_title: "這台機台您已經有一批開著", bt_same_join: "把新選的工單加入那一批", bt_chg_h: "調整這一批的工單", bt_chg_grace: "這一批才剛開始（5 分鐘內），調整會直接併入，不用填數量。",
  bt_chg_split: "已超過 5 分鐘：調整後系統會先結束目前這一批（要填到目前為止的數量），再自動開新的一批接著算。", bt_chg_keep1: "至少要留 1 張工單；全部做完請直接按結束", bt_changed: "工單已調整", bt_changed_new: "已結束舊批，接著開 {no}",
  bt_mem_h: "這一批的人員", bt_mem_add: "加人進來", bt_leave: "我先離開", bt_remove: "移出", bt_left: "已離開", bt_mem_added: "已加入 {n}", bt_mem_left: "已離開這一批",
  bt_seen: "知道了", bt_not_me: "不是我，退出", bt_seq_title: "{wo} 的「{st}」有 {n} 道", bt_seq_sub: "這次做的是哪一道？", bt_seq_done: "已做 {d}", bt_rw_title: "{wo} 這一站已經做滿了", bt_rw_sub: "還要再做的話，請選是哪一種：",
  bt_rec: "📋 批次紀錄", bt_rec_load: "查詢", bt_rec_none: "這段期間沒有批次", bt_rec_no: "批次編號", bt_rec_where: "工站／機台", bt_rec_who: "人員", bt_rec_time: "開始–結束",
  bt_rec_work: "批次工時", bt_rec_labor: "人工工時", bt_rec_ph: "來料／架模／加工／品檢", bt_rec_pz: "暫停", bt_rec_st: "狀態", bt_rec_done: "已結束", bt_rec_alloc: "分攤工時", bt_rec_prev: "接續 {no}",
  bt_nowo: "無工單", bt_kind_rework: "重工", bt_kind_touchup: "異常修整", bt_kind_other: "其他",
});
Object.assign(window.I18N.vi, {
  bt_title: "Báo công gộp (làm nhiều lệnh cùng lúc)", bt_sub: "Các lệnh cùng trạm, cùng máy, làm chung thì chọn chung, bấm bắt đầu một lần; khi kết thúc nhập số lượng, hệ thống tự chia thời gian theo số lượng.",
  bt_station: "Trạm", bt_g_work: "Trạm sản xuất", bt_g_rd: "RD／Giấy tờ", bt_g_os: "Nhà gia công ngoài", bt_pick: "Chọn",
  bt_trip_send: "🚚 Gửi đi", bt_trip_back: "📥 Lấy về", bt_machine: "Máy sử dụng", bt_machine_new: "Khác (tự nhập)", bt_machine_ph: "Nhập tên máy hoặc dụng cụ",
  bt_busy: "{who} đang dùng", bt_mine: "Tôi đang có một lô", bt_content: "Nội dung công việc", bt_content_ph: "Nhập việc đang làm (bắt buộc)",
  bt_wos: "Lệnh sản xuất (chọn nhiều)", bt_search_ph: "Gõ số lệnh／tên hàng／khách, bấm để thêm (Enter thêm dòng đầu)", bt_no_hit: "Không tìm thấy lệnh phù hợp", bt_use_free: "Dùng「{q}」làm số lệnh", bt_use_cust: "➕ Thêm theo tên khách: {q} ({n})",
  bt_picked: "Đã chọn {n} lệnh", bt_none_picked: "Chưa chọn lệnh", bt_nowo_ok: "Trạm này có thể không chọn lệnh", bt_pack: "📦 Thêm tất cả lệnh còn ở ngoài",
  bt_qty: "SL", bt_done: "Đã làm", bt_out: "Ở ngoài", bt_not_route: "Không trong quy trình", bt_shipped: "Đã xuất",
  bt_people: "Người làm chung (đã chọn thì người đó không cần tự báo)", bt_start: "▶ Bắt đầu lô này", bt_need_station: "Hãy chọn trạm", bt_need_machine: "Hãy chọn máy", bt_need_wo: "Chọn ít nhất 1 lệnh", bt_need_content: "Hãy nhập nội dung công việc",
  bt_started: "Đã bắt đầu {no}", bt_running: "Lô đang làm", bt_no_open: "Hiện không có lô nào đang làm",
  bt_pause: "⏸ Tạm dừng", bt_resume: "▶ Tiếp tục", bt_pause_all: "⏸ Dừng tất cả", bt_resume_all: "▶ Tiếp tục tất cả", bt_end: "✔ Kết thúc và nhập số lượng", bt_change: "＋／－ Lệnh", bt_members: "👥 Người",
  bt_paused: "Đang dừng", bt_run: "Đang làm", bt_elapsed: "Đã làm", bt_min: "phút", bt_grace: "🕐 Trong 5 phút đầu: lệnh quên thêm có thể bổ sung thẳng vào lô này",
  bt_over12: "⚠ Quá 12 giờ chưa kết thúc", bt_ph0: "Gá khuôn・hiệu chỉnh", bt_ph1: "Gia công", bt_ph2: "Kiểm tra", bt_ph3: "Kiểm tra vật liệu", bt_ep_title3: "Đang ở bước「kiểm tra vật liệu」", bt_ep_next3: "Kiểm xong, bắt đầu gia công", jp_in_only: "Chỉ kiểm vật liệu, kết thúc", bt_ph_now: "Đang tính giờ: {p}", bt_ph_next: "Vẫn làm lệnh này, sang bước sau →", bt_quit: "✔ Kết thúc lệnh này", bt_quit_batch: "✔ Kết thúc lô này",
  bt_reason_title: "Đã tạm dừng. Lý do?", bt_reason_sub: "Đã dừng giúp bạn rồi, lý do có thể chọn bây giờ hoặc bỏ qua.", bt_skip: "Bỏ qua", bt_reason_other_ph: "Lý do khác",
  bt_end_title: "Kết thúc {no}: nhập số lượng", bt_chg_title: "Trước khi đổi lệnh, nhập số lượng đến lúc này", bt_multi_hint: "👥 Lô này có {n} người: nhập số lượng「phần của mỗi người」.",
  bt_proc: "SL gia công lô này", bt_ok_qty: "Hoàn thành (đạt)", bt_scrap: "Phế", bt_pct: "Tiến độ trạm này", bt_pct_pick: "Chọn", bt_pct_all: "Tiến độ trạm này　chọn một lần cho tất cả:", bt_pct_all_hint: "Sẽ áp dụng cho từng lệnh bên dưới, lệnh nào khác thì sửa riêng", bt_os_qty_send: "SL gửi đi", bt_os_qty_back: "SL đạt lấy về", bt_os_ng: "Không đạt", bt_due_back: "Ngày dự kiến về", bt_note: "Ghi chú",
  bt_wo_total: "Lệnh {q}／đã làm {d}", bt_wo_out: "Còn ở ngoài {o}", bt_err_proc: "{wo}: phải nhập SL gia công, không được bằng 0", bt_err_sum: "{wo}: Hoàn thành＋Phế vượt quá SL gia công", bt_err_os: "{wo}: phải nhập số lượng, không được bằng 0", bt_err_pct: "{wo}: hãy chọn tiến độ trạm này",
  bt_confirm_end: "Xác nhận kết thúc", bt_ended: "Đã kết thúc {no}, thời gian lô {m} phút", bt_cancel: "Hủy", bt_ok: "Xác nhận",
  bt_same_title: "Máy này bạn đang có một lô", bt_same_join: "Thêm các lệnh mới chọn vào lô đó", bt_chg_h: "Điều chỉnh lệnh của lô này", bt_chg_grace: "Lô vừa bắt đầu (trong 5 phút), điều chỉnh sẽ gộp thẳng, không cần nhập số lượng.",
  bt_chg_split: "Đã quá 5 phút: hệ thống sẽ kết thúc lô hiện tại (phải nhập số lượng đến lúc này) rồi tự mở lô mới tính tiếp.", bt_chg_keep1: "Phải giữ ít nhất 1 lệnh; làm xong hết thì bấm kết thúc", bt_changed: "Đã điều chỉnh lệnh", bt_changed_new: "Đã kết thúc lô cũ, mở tiếp {no}",
  bt_mem_h: "Người trong lô này", bt_mem_add: "Thêm người", bt_leave: "Tôi rời trước", bt_remove: "Đưa ra", bt_left: "Đã rời", bt_mem_added: "Đã thêm {n}", bt_mem_left: "Đã rời lô này",
  bt_seen: "Đã biết", bt_not_me: "Không phải tôi, rời lô", bt_seq_title: "{wo}「{st}」có {n} công đoạn", bt_seq_sub: "Lần này làm công đoạn nào?", bt_seq_done: "Đã làm {d}", bt_rw_title: "{wo} trạm này đã làm đủ", bt_rw_sub: "Nếu còn làm tiếp, hãy chọn loại:",
  bt_rec: "📋 Lịch sử lô", bt_rec_load: "Tra cứu", bt_rec_none: "Khoảng thời gian này không có lô", bt_rec_no: "Số lô", bt_rec_where: "Trạm／Máy", bt_rec_who: "Người", bt_rec_time: "Bắt đầu–Kết thúc",
  bt_rec_work: "Giờ lô", bt_rec_labor: "Giờ công", bt_rec_ph: "VL／Gá／Gia công／Kiểm", bt_rec_pz: "Dừng", bt_rec_st: "Trạng thái", bt_rec_done: "Đã kết thúc", bt_rec_alloc: "Giờ phân bổ", bt_rec_prev: "Nối tiếp {no}",
  bt_nowo: "Không lệnh", bt_kind_rework: "Làm lại", bt_kind_touchup: "Sửa lỗi", bt_kind_other: "Khác",
});

(function () {
  const B = window.Batch;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const q1 = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const num = (v) => (v === "" || v == null ? null : Number(v));
  const r1 = (n) => Math.round(Number(n || 0) * 10) / 10;
  const hm = (iso) => { if (!iso) return ""; const d = new Date(iso); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  const md = (iso) => { const d = new Date(iso); return (d.getMonth() + 1) + "/" + d.getDate(); };
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const NOWO = "無工單";

  B.rpc = async function (fn, args) {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) throw error;
    return data;
  };
  // 資料庫丟出來的訊息：BATCH_代碼|參數|給人看的中文
  B.msg = function (e) {
    const m = String((e && e.message) || e || "");
    if (/^BATCH_/.test(m)) { const p = m.split("|"); return { code: p[0], arg: p[1], text: p[p.length - 1] }; }
    return { code: "", text: window.rpcErr ? rpcErr(e) : m };
  };
  B.fail = (e) => toast(B.msg(e).text, "err");

  // 合併報工可以選的機台：主管指定的清單與順序（2026-12-07）。要增減就改這一行的編號
  B.MACHINES = ["A0101","A0102","A0104","A0105","A0106","A0107","A0108","A0109","A0111","A0112","A0313","A0214","A0315","A0316","A0117","A0218","A0219","A0220","A0121","A0122","A0323","A0327","A0228","A0230","B0101","C0201","C0102","C0103","C0204","C0105","C0306","C0307","C0308","C0109","C0110","C0111","C0113","C0114","C0115","C0116","A0329"];

  // ---------- 工站分類 ----------
  B.st = (code) => (B.boot.stations || []).find((s) => s.code === code) || { code, zh: code, vi: code, mode: null };
  B.stName = (code) => { const s = B.st(code); return window.LANG === "vi" && s.vi && s.vi !== s.zh ? s.vi : stName(s.zh || code); };
  B.isOS = (code) => (B.boot.os_stations || []).includes(code);
  B.mode = (code) => B.st(code).mode || (["報價", "開製程單", "製作品檢單"].includes(code) ? "desk" : null);   // 這三站比照開單類（資料庫沒有這一站的分類）                          // desk / other / meeting
  B.NO_MACHINE = ["巡檢"];                                             // 不用選機台的站
  B.needMachine = (code) => !!code && !B.isOS(code) && !B.mode(code) && !B.NO_MACHINE.includes(code) && !(window.Report && Report.noMachine(code));
  B.noWoOk = (code) => code === "巡檢" || ["other", "meeting"].includes(B.mode(code));   // 巡檢不用打工單，自動記成「巡檢」
  B.woName = (w) => (w === NOWO ? t("bt_nowo") : w);

  // 委外廠商排序用：近 60 天各廠商的委外報工次數（常用的排前面）。查不到就照名稱排，不影響使用
  B.loadOsRank = async function () {
    if (B.osRank || !sb.from) return;
    try {
      const since = new Date(Date.now() - 60 * 864e5).toISOString();
      const { data, error } = await sb.from("jobs").select("station").in("job_kind", ["os_send", "os_back"]).gte("start_at", since).limit(2000);
      if (error) throw error;
      const r = {}; (data || []).forEach((j) => (r[j.station] = (r[j.station] || 0) + 1));
      B.osRank = r;
    } catch (_) { B.osRank = {}; }
  };

  // 途程站名跟固定清單只差「加工／低階加工」字尾的，當成同一站（拋光加工＝拋光、傳統車床低階加工＝傳統車床）
  B.SAME = { "銀焊加工": "乙炔加工" };                                   // 名字完全不同但其實同一站：途程站名 → 固定清單站名
  B.fixedSt = () => (window.Report && Report.TEMP_STATIONS) || [];
  B.canon = function (name) {
    const L = B.fixedSt(); if (!name || L.includes(name)) return name;
    if (B.SAME[name] && L.includes(B.SAME[name])) return B.SAME[name];
    const m = String(name).replace(/(低階)?加工$/, "");
    return m !== name && L.includes(m) ? m : name;
  };
  B.alts = (st) => (B.fixedSt().includes(st) ? [st, st + "加工", st + "低階加工"].concat(Object.keys(B.SAME).filter((k) => B.SAME[k] === st)) : [st]);

  // 未出貨工單的途程裡出現的「工作站」：固定清單沒有的，自動補進選單（例如 拋光加工、傳統車床低階加工）
  B.loadRouteStations = async function () {
    if (B.routeSt || !sb.from) return;
    try {
      const { data: ws, error } = await sb.from("work_orders").select("work_order_no").is("shipped_at", null).is("list_hidden_at", null).limit(3000);
      if (error) throw error;
      const nos = (ws || []).map((w) => w.work_order_no), set = new Set();
      for (let i = 0; i < nos.length; i += 100) {
        const { data: rs, error: e2 } = await sb.from("work_order_routes").select("station").eq("station_type", "工作站").in("work_order_no", nos.slice(i, i + 100));
        if (e2) throw e2;
        (rs || []).forEach((r) => set.add(B.canon(r.station)));
      }
      B.routeSt = [...set];
    } catch (_) { B.routeSt = []; }
  };

  // 搜尋結果補判斷：途程用的是別名站（拋光加工）也算在途程內
  B.fixRoute = async function (hits, station) {
    const al = B.alts(station), miss = (hits || []).filter((h) => !h.in_route);
    if (al.length < 2 || !miss.length || !sb.from || B.isOS(station)) return;
    try {
      const { data: rs } = await sb.from("work_order_routes").select("work_order_no,seq").in("station", al).in("work_order_no", miss.map((h) => h.wo));
      (rs || []).forEach((r) => { const h = miss.find((x) => x.wo === r.work_order_no); if (h) { h.in_route = true; if (!h.seq || r.seq < h.seq) h.seq = r.seq; } });
    } catch (_) {}
  };

  // 同一張工單、同一站有好幾道（050 拋光、070 拋光）→ 回傳每一道的序號與已做數量
  B.routeSeqs = async function (wo, station) {
    if (!sb.from) return [];
    try {
      const { data: rs, error } = await sb.from("work_order_routes").select("*").eq("work_order_no", wo).in("station", B.alts(station)).order("seq");
      if (error) throw error;
      // 已經關掉的那一道不給選（全部都關了才照列，讓他看得到）
      const open = (rs || []).filter((r) => !r.closed_at);
      const seqs = [...new Set((open.length ? open : rs || []).map((r) => r.seq))].sort();
      if (seqs.length < 2) return seqs.map((s) => ({ seq: s, done: 0 }));
      const { data: js } = await sb.from("jobs").select("route_seq,qty").eq("work_order_no", wo).eq("station", station).eq("status", "done");
      return seqs.map((s, i) => ({ seq: s, done: (js || []).filter((j) => j.route_seq === s || (i === 0 && !j.route_seq)).reduce((a, j) => a + Number(j.qty || 0), 0) }));
    } catch (_) { return []; }
  };

  // ---------- 進報工頁時呼叫 ----------
  B.render = async function () {
    const root = q1("#batchRoot"), me = App.ME && App.ME.id;
    if (!root || !window.sb || !me) return;
    if (B.who !== me) { B.who = me; B.boot = null; B.open = []; B.notices = []; B.rec = null; Object.assign(B.F, { station: "", machine: "", machineNew: false, wos: [], people: [], kinds: {}, content: "" }); }   // 換人登入：不沿用上一個人的
    const off = () => { Home.batchOn(false); root.innerHTML = q1("#btNotices").innerHTML = q1("#btOpen").innerHTML = ""; };
    try {
      if (!B.boot) B.boot = await B.rpc("batch_bootstrap");
    } catch (_) { return off(); }                                       // 資料庫還沒升級 → 不顯示
    if (B.who !== me) return;
    if (!B.boot || !B.boot.enabled) return off();
    if (!q1("#btForm")) root.innerHTML = `<div id="btForm"></div><div id="btRec"></div>`;
    Home.batchOn(true);
    B.loadOsRank().then(() => B.loadRouteStations()).then(() => { if (q1("#btForm") && !root.contains(document.activeElement)) B.drawForm(); });   // 常用排序慢一點沒關係，先讓他看到手上的
    B.drawForm(); B.drawRec();
    try { await B.rpc("batch_check_overdue"); } catch (_) {}
    await B.load();
    if (!B.timer) B.timer = setInterval(B.tick, 1000);
  };

  B.load = async function () {
    try {
      const d = await B.rpc("batch_my_open");
      B.open = d.batches || []; B.notices = d.notices || []; B.at = Date.now();
    } catch (e) { return B.fail(e); }
    B.drawOpen();
    const key = B.open.map((b) => b.id).join();
    if (B._key != null && B._key !== key) Home.refreshIfActive();      // 有開新批、有結束 → 今天的工單跟著更新
    B._key = key;
    if (window.Report && Report.jobs && Report.jobs.some((j) => j.batch_id)) Report.loadRunning();
  };
  B.refreshMachines = async function () { try { B.boot = await B.rpc("batch_bootstrap"); } catch (_) {} B.drawForm(); };

  // ---------- 通知＋進行中的批次 ----------
  B.liveMin = (b) => Number(b.minutes || 0) + (b.status === "running" ? (Date.now() - B.at) / 60000 : 0);
  B.clock = function (min) {
    const s = Math.max(0, Math.floor(min * 60)), p = (n) => String(n).padStart(2, "0");
    return p(Math.floor(s / 3600)) + ":" + p(Math.floor((s % 3600) / 60)) + ":" + p(s % 60);
  };
  B.tick = function () {
    if (App.activeView !== "home") return;
    qa("[data-bt-timer]").forEach((el) => {
      const b = B.open.find((x) => x.id === el.dataset.btTimer);
      if (b) el.textContent = B.clock(B.liveMin(b));
    });
  };
  B.hasPhase = (b) => !b.trip && !b.mode && !(window.Report && Report.noMachine(b.station)) && /^[A-Z][0-9]{4}/.test(b.machine || "");   // 三段時間只有真正的設備才需要

  B.drawOpen = function () {
    const nb = q1("#btNotices"), ob = q1("#btOpen");
    if (!nb || !ob) return;
    Home.place();
    if (window.Report && Report.jobs && !Report.jobs.length) Report.renderRunning();   // 「手上沒有工單」要跟著批次更新
    nb.innerHTML = B.notices.map((n) => `
      <div class="bt-notice" data-id="${n.id}">
        <div>${n.kind === "over12h" ? "⏰" : n.kind === "left" ? "👋" : "👥"} ${esc(n.message)} <span class="muted" style="font-size:12px">${md(n.created_at)} ${hm(n.created_at)}</span></div>
        <div class="job-btns">
          <button class="btn small primary" data-act="seen">${t("bt_seen")}</button>
          ${n.kind === "added" && n.open ? `<button class="btn small danger" data-act="notme" data-batch="${n.batch_id}">${t("bt_not_me")}</button>` : ""}
        </div>
      </div>`).join("");
    qa("button", nb).forEach((bn) => (bn.onclick = async () => {
      const id = Number(bn.closest(".bt-notice").dataset.id);
      try {
        if (bn.dataset.act === "notme") await B.rpc("batch_leave", { p_batch: bn.dataset.batch });
        await B.rpc("batch_notice_seen", { p_id: id });
      } catch (e) { B.fail(e); }
      B.load();
    }));

    if (!B.open.length) { ob.innerHTML = ""; return; }
    const anyRun = B.open.some((b) => b.status === "running"), anyPz = B.open.some((b) => b.status === "paused");
    ob.innerHTML = (B.open.length < 2 ? "" : `
      <div class="row" style="justify-content:space-between;align-items:center;margin:4px 0 8px">
        <strong>${t("bt_running")}（${B.open.length}）</strong>
        <span>
          ${anyRun ? `<button class="btn small ghost" id="btPauseAll">${t("bt_pause_all")}</button>` : ""}
          ${anyPz ? `<button class="btn small" id="btResumeAll">${t("bt_resume_all")}</button>` : ""}
        </span>
      </div>`) + B.open.map((b) => {
      const pz = b.status === "paused", byAbn = pz && Report.byAbn(b.id, "paused_batches");
      const mem = (b.members || []).filter((m) => !m.left_at).map((m) => esc(m.name)).join("、");
      const tripTag = b.trip === "os_send" ? ` <span class="badge warn">${t("bt_trip_send")}</span>` : b.trip === "os_back" ? ` <span class="badge warn">${t("bt_trip_back")}</span>` : "";
      const has4 = (b.phase_minutes || []).length === 4;
      const order = has4 ? [3, 0, 1, 2] : [0, 1, 2];
      const next = order[order.indexOf(b.phase) + 1];
      const five = B.hasPhase(b) && window.Learn && Learn.needsProg(b.station);
      const wos = (b.items || []).map((i) => i.wo);
      const segs = order.map((p) => `<button class="btn small ${b.phase === p ? "primary" : "ghost"}" data-act="phase" data-p="${p}">${t("bt_ph" + p)}<small>${r1((b.phase_minutes || [])[p])} ${t("bt_min")}</small></button>`);
      if (five) segs.splice(has4 ? 1 : 0, 0, Learn.segButton(b, wos));
      const phase = B.hasPhase(b) ? `
        <div class="bt-phase${five ? " five" : ""}">
          ${segs.join("")}
        </div>
        <div class="bt-phase-now">${t("bt_ph_now", { p: "<b>" + t("bt_ph" + b.phase) + "</b>" })}
          ${next != null ? `<button class="btn small" data-act="phase" data-p="${next}">${t("bt_ph_next")}</button>` : ""}</div>` : "";
      return `
      <div class="run${pz ? " off" : ""}" data-id="${b.id}">
        ${Report.stBar(pz, b.pause_reason, b.paused_at)}<div class="run-b">
        <div><strong>${t("hb_batch_n", { n: wos.length })}</strong>${tripTag}${b.over12h ? ` <span class="badge err">${t("bt_over12")}</span>` : ""}</div>
        <div class="job-sub">${esc(b.batch_no)} · ${esc(B.stName(b.station))}${b.machine ? " · 🛠 " + esc(b.machine) : ""}${b.content ? " · 📝 " + esc(b.content) : ""} · ${hm(b.start_at)}～</div>
        <div class="bt-wos">${(b.items || []).map((i) => `<span class="bt-chip" title="${esc(i.product || "")}">${esc(B.woName(i.wo))}${i.kind && !b.trip ? " 🔁" : ""}</span>`).join("")}</div>
        <div class="job-sub">${t("hb_with")}${mem}</div>
        ${phase}
        ${five && wos.length === 1 ? `<div class="job-sub" data-lastprog="${esc(wos[0])}"></div>` : ""}
        ${b.grace ? `<div class="muted" style="font-size:13px">${t("bt_grace")}</div>` : ""}
        <div class="run-tm" data-bt-timer="${b.id}">${B.clock(B.liveMin(b))}</div>
        ${byAbn ? `<p class="run-note">${t("hb_by_abn")}</p>` : Report.byAbn(b.id, "away_batches") ? `<p class="run-note">${t("hb_away")}</p>` : ""}
        <div class="job-btns">
          ${pz ? `<button class="btn${byAbn ? "" : " go-on"}" data-act="resume">▶ ${t("resume")}</button>` : `<button class="btn" data-act="pause">${t("pause")}</button>`}
          <button class="btn" data-act="end">${t(B.hasPhase(b) ? "bt_quit_batch" : "bt_end")}</button>
        </div>
        <div class="job-btns">
          <button class="btn" data-act="change">${t("bt_change")}</button>
          <button class="btn" data-act="members">${t("bt_members")}</button>
          ${B.canCloseDay(b) ? `<button class="btn" data-act="closeday">${t("hb_cd")}<small>${t("hb_cd_s")}</small></button>` : ""}
        </div>
      </div></div>`;
    }).join("");

    const pa = q1("#btPauseAll"), ra = q1("#btResumeAll");
    if (pa) pa.onclick = async () => { try { await B.rpc("batch_pause_all", { p_reason: null }); await B.load(); B.askReason(B.open.filter((b) => b.status === "paused").map((b) => b.id)); } catch (e) { B.fail(e); } };
    if (ra) ra.onclick = async () => { try { await B.rpc("batch_resume_all"); } catch (e) { B.fail(e); } B.load(); };
    qa(".run", ob).forEach((card) => qa("button", card).forEach((bn) => (bn.onclick = () => B.act(card.dataset.id, bn.dataset.act, bn))));
    if (window.Learn) Learn.fillLast(ob);
  };

  B.act = async function (id, act, bn) {
    const b = B.open.find((x) => x.id === id);
    if (!b) return;
    try {
      if (act === "pause") { await B.rpc("batch_pause", { p_batch: id, p_reason: null }); await B.load(); return B.askReason([id]); }
      if (act === "resume") { await B.rpc("batch_resume", { p_batch: id }); return B.load(); }
      if (act === "phase") {
        const to = await Report.confirmPhase(b.phase, Number(bn.dataset.p));
        if (to == null) return;
        await B.rpc("batch_set_phase", { p_batch: id, p_phase: to });
        await B.load();
        if (to !== 3 && window.Learn) Learn.askDoneFor((b.items || []).map((i) => i.wo), b.station);
        return;
      }
      if (act === "prog") return Learn.batchProg(b);
      if (act === "closeday") return B.openCloseDay(b);
      if (act === "end") return B.hasPhase(b) && (b.phase === 0 || b.phase === 3) ? B.askEndPhase(b) : B.openEnd(b);
      if (act === "change") return B.openChange(b, []);
      if (act === "members") return B.openMembers(b);
    } catch (e) { B.fail(e); B.load(); }
  };

  // ---------- 共用小視窗 ----------
  B.modal = function (html, wide) {
    let m = q1("#btModal");
    if (!m) { m = document.createElement("div"); m.id = "btModal"; m.className = "modal hide"; m.innerHTML = `<div class="modal-card"></div>`; document.body.appendChild(m); }
    const c = q1(".modal-card", m);
    c.style.maxWidth = wide ? "560px" : "";
    c.innerHTML = html;
    m.classList.remove("hide");
    return c;
  };
  B.close = () => { const m = q1("#btModal"); if (m) m.classList.add("hide"); };

  // ---------- 暫停原因（已經先停了，原因可略過）----------
  B.askReason = function (ids) {
    if (!ids.length) return;
    const list = (window.Report && Report.PAUSE_REASONS) || [];
    const c = B.modal(`
      <h3>${t("bt_reason_title")}</h3>
      <p class="muted" style="font-size:14px;margin:0 0 10px">${t("bt_reason_sub")}</p>
      <div class="pause-reasons">${list.map((r) => `<button type="button" class="pause-r" data-code="${esc(r.code)}">${t(r.k)}</button>`).join("")}</div>
      <input id="btReasonOther" class="hide" placeholder="${t("bt_reason_other_ph")}" style="margin-top:8px">
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="btRsSkip">${t("bt_skip")}</button><button class="btn primary grow" id="btRsOk">${t("bt_ok")}</button></div>`);
    let code = null;
    qa(".pause-r", c).forEach((x) => (x.onclick = () => {
      code = x.dataset.code; qa(".pause-r", c).forEach((y) => y.classList.toggle("sel", y === x));
      q1("#btReasonOther", c).classList.toggle("hide", code !== "其他");
    }));
    q1("#btRsSkip", c).onclick = B.close;
    q1("#btRsOk", c).onclick = async () => {
      let reason = code;
      const o = q1("#btReasonOther", c).value.trim();
      if (code === "其他" && o) reason = "其他：" + o;
      if (reason) { try { for (const id of ids) await B.rpc("batch_set_pause_reason", { p_batch: id, p_reason: reason }); } catch (e) { B.fail(e); } }
      B.close(); B.load();
    };
  };

  // ---------- 開新批次的表單 ----------
  B.drawForm = function () {
    const box = q1("#btForm");
    if (!box) return;
    const F = B.F, st = F.station, os = B.isOS(st), mode = B.mode(st);
    const sts = B.boot.stations || [];
    const grp = (label, arr) => (arr.length ? `<optgroup label="${label}">${arr.map((s) => `<option value="${esc(s.code)}"${s.code === st ? " selected" : ""}>${esc(B.stName(s.code))}</option>`).join("")}</optgroup>` : "");
    // 站別照原本報工頁那份固定清單與順序（Report.TEMP_STATIONS），再加上 RD 新增的三站；委外廠商另外一組
    const base = window.Report && Report.TEMP_STATIONS;
    let main;
    if (base && base.length) {
      const list = base.slice();   // 「開製程單＋品管單」已拆成「開製程單」「製作品檢單」
      (B.routeSt || []).filter((c) => !list.includes(c) && !B.isOS(c) && c !== "開製程單＋品管單").sort((a, b) => a.localeCompare(b, "zh-Hant")).forEach((c) => list.push(c));
      list.push("其他", "開會");
      // 學習、製作程式一次一個人一張單，不放在合併報工裡
      main = list.filter((c) => !(window.Learn && Learn.is(c))).filter((c) => c !== "巡檢" || !!(window.Floor && Floor.canInsp)).map((c) => B.st(c));
    } else main = sts.filter((s) => !B.isOS(s.code));
    const rank = B.osRank || {};
    const osl = (B.boot.os_stations || []).slice().sort((a, b) => (rank[b] || 0) - (rank[a] || 0) || a.localeCompare(b, "zh-Hant")).map((c) => B.st(c));
    const mopts = B.MACHINES.map((c) => (B.boot.machines || []).find((m) => m.code.startsWith(c + "-"))).filter(Boolean).map((m) => {
      const lock = m.busy && !m.mine;
      return `<option value="${esc(m.code)}"${m.code === F.machine ? " selected" : ""}${lock ? " disabled" : ""}>${esc(m.name)}${m.busy ? "（" + (m.mine ? t("bt_mine") : t("bt_busy", { who: esc(m.busy) })) + "）" : ""}</option>`;
    }).join("");
    const others = (B.boot.employees || []).filter((e) => e.id !== App.ME.id);
    box.innerHTML = `
      <div class="bt-new">
        <label>${t("bt_station")} <span class="req">*</span></label>
        <select id="btStation"><option value="">${t("bt_pick")}</option>${grp(t("bt_station"), main)}${grp(t("bt_g_os"), osl)}</select>
        ${os ? `<div class="seg" style="margin-top:8px">
            <button type="button" class="btn small ${F.trip === "os_send" ? "primary" : "ghost"}" data-trip="os_send">${t("bt_trip_send")}</button>
            <button type="button" class="btn small ${F.trip === "os_back" ? "primary" : "ghost"}" data-trip="os_back">${t("bt_trip_back")}</button></div>` : ""}
        ${B.needMachine(st) ? `<label>${t("bt_machine")} <span class="req">*</span></label>
          <select id="btMachine"><option value="">${t("bt_pick")}</option>${mopts}<option value="__new"${F.machineNew ? " selected" : ""}>${t("bt_machine_new")}</option></select>
          <input id="btMachineNew" class="${F.machineNew ? "" : "hide"}" placeholder="${t("bt_machine_ph")}" value="${esc(F.machineNew ? F.machine : "")}" style="margin-top:8px">` : ""}
        ${mode === "other" ? `<label>${t("bt_content")} <span class="req">*</span></label><input id="btContent" placeholder="${t("bt_content_ph")}" value="${esc(F.content)}">` : ""}
        ${st ? `<label>${t("bt_wos")}${B.noWoOk(st) ? ` <span class="muted" style="font-size:13px">（${t("bt_nowo_ok")}）</span>` : ` <span class="req">*</span>`}</label>
          <input id="btSearch" placeholder="${t("bt_search_ph")}" autocomplete="off">
          ${os && F.trip === "os_back" ? `<button type="button" class="btn small ghost" id="btPack" style="margin-top:8px">${t("bt_pack")}</button>` : ""}
          <div id="btHits" class="bt-hits"></div>
          <div id="btPicked"></div>
          <label>${t("bt_people")}</label>
          <div class="bt-people">${others.map((e) => `<button type="button" class="bt-chip pick${F.people.includes(e.id) ? " sel" : ""}" data-emp="${e.id}">${esc(e.name)}</button>`).join("")}</div>
          <div style="height:12px"></div>
          <button id="btStart" class="btn go block"></button>` : ""}
      </div>`;
    Fav.apply(q1("#btStation", box));
    q1("#btStation", box).onchange = (ev) => { Object.assign(F, { station: ev.target.value, wos: [], kinds: {}, machine: "", machineNew: false, content: "" }); B.hits = []; B.drawForm(); };
    qa("[data-trip]", box).forEach((x) => (x.onclick = () => { F.trip = x.dataset.trip; F.wos = []; B.drawForm(); }));
    const ms = q1("#btMachine", box);
    if (ms) ms.onchange = () => { F.machineNew = ms.value === "__new"; F.machine = F.machineNew ? "" : ms.value; const x = q1("#btMachineNew", box); x.classList.toggle("hide", !F.machineNew); if (F.machineNew) { x.value = ""; x.focus(); } };
    const mn = q1("#btMachineNew", box); if (mn) mn.oninput = () => { F.machine = mn.value.trim(); };
    const ct = q1("#btContent", box); if (ct) ct.oninput = () => { F.content = ct.value; };
    qa("[data-emp]", box).forEach((x) => (x.onclick = () => {
      const id = x.dataset.emp; F.people = F.people.includes(id) ? F.people.filter((p) => p !== id) : [...F.people, id]; x.classList.toggle("sel");
    }));
    const sr = q1("#btSearch", box);
    if (sr) {
      B.bindSearch(sr, q1("#btHits", box), () => ({ station: st, trip: os ? F.trip : null, picked: F.wos.map((w) => w.wo) }), (h) => B.pick(h));
      B.drawPicked();
    }
    const pk = q1("#btPack", box);
    if (pk) pk.onclick = async () => {
      try { const hs = await B.rpc("batch_search_wos", { p_station: st, p_q: "", p_trip: "os_back" }); hs.forEach((h) => { if (!F.wos.some((w) => w.wo === h.wo)) F.wos.push(h); }); B.drawPicked(); } catch (e) { B.fail(e); }
    };
    const sb2 = q1("#btStart", box); if (sb2) sb2.onclick = B.start;
  };

  // 搜尋框：打字就查，點一下加入；Enter 加第一筆。沒有符合的可以直接用打的字當工單號碼（跟舊流程一樣允許自由輸入）
  B.bindSearch = function (input, hitsBox, ctx, onPick) {
    let tm = null, seq = 0, hits = [];
    // 報價沒有工單號：直接打客戶名稱，多家用頓號、逗號或句點隔開（同仁習慣打「.」），各算一筆
    const custNames = (qv) => [...new Set(qv.split(/[、,，;；.．。]+/).map((x) => x.trim()).filter(Boolean))];
    const addCust = async (names) => {
      input.value = ""; hits = []; hitsBox.innerHTML = ""; input._first = null; clearTimeout(tm); seq++;
      for (const wo of names) await onPick({ wo, product: "", wo_qty: null, done: 0, in_route: false });
      input.focus();
    };
    const draw = (qv) => {
      const c = ctx(), names = c.station === "報價" ? custNames(qv) : [];
      const cust = names.length ? `<button type="button" class="btn primary" data-cust="1" style="width:100%;margin-bottom:6px">${t("bt_use_cust", { q: esc(names.join("、")), n: names.length })}</button>` : "";
      const list = hits.filter((h) => !c.picked.includes(h.wo));
      hitsBox.innerHTML = cust + list.map((h, i) => `
        <div class="bt-hit" data-i="${i}">
          <div><strong>${esc(h.wo)}</strong> <span class="muted">${esc(h.customer || "")}${h.product ? " · " + esc(h.product) : ""}</span></div>
          <div class="muted" style="font-size:13px">${t("bt_qty")} ${h.wo_qty == null ? "-" : h.wo_qty}${c.trip ? "・" + t("bt_out") + " " + Number(h.out || 0) : "・" + t("bt_done") + " " + Number(h.done || 0)}${h.in_route ? "" : ` <span class="badge mute">${t("bt_not_route")}</span>`}${h.shipped ? ` <span class="badge mute">${t("bt_shipped")}</span>` : ""}</div>
        </div>`).join("") + (qv && !list.length && !c.trip && !cust ? `<div class="muted" style="padding:6px 2px">${t("bt_no_hit")} <button type="button" class="btn small ghost" data-free="1">${t("bt_use_free", { q: esc(qv) })}</button></div>` : qv && !list.length && !cust ? `<div class="muted" style="padding:6px 2px">${t("bt_no_hit")}</div>` : "");
      const cb = q1("[data-cust]", hitsBox);
      if (cb) cb.onclick = () => addCust(names);
      qa(".bt-hit", hitsBox).forEach((el) => (el.onclick = () => { onPick(list[Number(el.dataset.i)]); input.value = ""; hits = []; hitsBox.innerHTML = ""; input.focus(); }));
      const fr = q1("[data-free]", hitsBox);
      if (fr) fr.onclick = () => { onPick({ wo: qv, product: "", wo_qty: null, done: 0, in_route: false }); input.value = ""; hitsBox.innerHTML = ""; input.focus(); };
      input._first = list[0] || null;
    };
    const run = async () => {
      const qv = input.value.trim(), c = ctx(), my = ++seq;
      if (!qv) { hits = []; hitsBox.innerHTML = ""; input._first = null; return; }
      try { const r = await B.rpc("batch_search_wos", { p_station: c.station, p_q: qv, p_trip: c.trip }); if (my !== seq) return; hits = r || []; await B.fixRoute(hits, c.station); if (my !== seq) return; draw(qv); } catch (e) { B.fail(e); }
    };
    input.oninput = () => { clearTimeout(tm); tm = setTimeout(run, 220); };
    input.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); const nm = ctx().station === "報價" ? custNames(input.value) : []; if (nm.length) return addCust(nm); if (input._first) { onPick(input._first); input.value = ""; hits = []; hitsBox.innerHTML = ""; input._first = null; } } };
  };

  // 這一站已經做滿的工單 → 問是異常修整／重工／其他（委外、文書類不問）
  B.needKind = (h, station) => !B.isOS(station) && !B.mode(station) && Number(h.wo_qty) > 0 && Number(h.done) >= Number(h.wo_qty);
  B.askKind = function (h, ctxStation) {
    return new Promise((res) => {
      const c = B.modal(`
        <h3>${t("bt_rw_title", { wo: esc(h.wo) })}</h3>
        <p class="muted" style="font-size:14px;margin:0 0 12px">${t("bt_rw_sub")}</p>
        <div class="rw-opts">
          <button type="button" class="btn ghost rw-opt" data-kind="touchup">🔧 ${t("rw_touch")}<small>${t("rw_touch_sub")}</small></button>
          <button type="button" class="btn ghost rw-opt" data-kind="rework">🔁 ${t("rw_rework")}<small>${t("rw_rework_sub")}</small></button>
        </div><div style="height:14px"></div>
        <button class="btn ghost" style="width:100%" id="btRwCancel">${t("rw_cancel")}</button>`);
      qa(".rw-opt", c).forEach((x) => (x.onclick = async () => {
        B.close();
        // 異常修整、重工都要寫是什麼狀況（重工在合併報工不開 R 單，只送回報）
        if (window.Rework && !(await Rework.touchup(h.wo, ctxStation, x.dataset.kind))) return res(null);
        res(x.dataset.kind);
      }));
      q1("#btRwCancel", c).onclick = () => { B.close(); res(null); };
    });
  };
  B.askSeq = function (h, station, seqs) {
    return new Promise((res) => {
      const c = B.modal(`
        <h3>${t("bt_seq_title", { wo: esc(h.wo), st: esc(B.stName(station)), n: seqs.length })}</h3>
        <p class="muted" style="font-size:14px;margin:0 0 12px">${t("bt_seq_sub")}</p>
        <div class="rw-opts">${seqs.map((s, i) => `<button type="button" class="btn ghost rw-opt" data-i="${i}"><b>${esc(s.seq)}</b> ${esc(B.stName(station))}<small>${t("bt_seq_done", { d: s.done })}${h.wo_qty != null ? "／" + h.wo_qty : ""}</small></button>`).join("")}</div>
        <div style="height:14px"></div>
        <button class="btn ghost" style="width:100%" id="btSeqCancel">${t("bt_cancel")}</button>`);
      qa(".rw-opt", c).forEach((x) => (x.onclick = () => { B.close(); res(seqs[Number(x.dataset.i)]); }));
      q1("#btSeqCancel", c).onclick = () => { B.close(); res(null); };
    });
  };
  // 加入工單前要問的事：哪一道（同站多道時）→ 是否重工（那一道已做滿時）。取消回傳 null
  B.prepPick = async function (h, station) {
    let asked = false, kind = null;
    if (!B.isOS(station) && !B.mode(station) && h.in_route) {
      const seqs = await B.routeSeqs(h.wo, station);
      if (seqs.length > 1) {
        asked = true;
        const s = await B.askSeq(h, station, seqs);
        if (!s) return null;
        h.seq = s.seq; h.done = s.done; h.multi = true;
      }
    }
    if (B.needKind(h, station)) { asked = true; kind = await B.askKind(h, station); if (!kind) return null; }
    return { asked, kind };
  };
  B.pick = async function (h) {
    const F = B.F;
    if (F.wos.some((w) => w.wo === h.wo)) return;
    const r = await B.prepPick(h, F.station);
    if (!r) return;
    if (r.kind) F.kinds[h.wo] = r.kind;
    if (F.wos.some((w) => w.wo === h.wo)) return;
    F.wos.push(h); B.drawPicked();
  };
  B.drawPicked = function () {
    const box = q1("#btPicked"), F = B.F, go = q1("#btStart");
    if (!box) return;
    if (go) go.textContent = t("bt_start") + (F.wos.length ? t("hb_n_wo", { n: F.wos.length }) : "");
    box.innerHTML = F.wos.length
      ? `<div class="muted" style="font-size:13px;margin:8px 0 4px">${t("bt_picked", { n: F.wos.length })}</div><div class="bt-wos">` +
        F.wos.map((w) => `<span class="bt-chip" title="${esc(w.product || "")}">${esc(w.wo)}${w.multi ? "・" + esc(w.seq) : ""}${F.kinds[w.wo] ? " 🔁" : ""} <b data-rm="${esc(w.wo)}">✕</b></span>`).join("") + `</div>`
      : `<div class="muted" style="font-size:13px;margin:8px 0 4px">${t("bt_none_picked")}</div>`;
    qa("[data-rm]", box).forEach((x) => (x.onclick = () => { F.wos = F.wos.filter((w) => w.wo !== x.dataset.rm); delete F.kinds[x.dataset.rm]; B.drawPicked(); }));
  };

  B.start = async function () {
    const F = B.F, st = F.station;
    if (!st) return toast(t("bt_need_station"), "err");
    if (B.needMachine(st) && !F.machine) return toast(t("bt_need_machine"), "err");
    if (B.mode(st) === "other" && !F.content.trim()) return toast(t("bt_need_content"), "err");
    // 開始前先問：前一站有沒有自主檢？沒有的工單退回、不開始
    if (F.wos.length && !B.mode(st) && st !== "巡檢") {
      const okWos = await SelfCheck.gate(F.wos.map((w) => ({ wo: w.wo, seq: w.seq })), st, null, B.isOS(st) ? F.trip : null);
      if (!okWos) { B.drawPicked(); return; }
      if (okWos.length < F.wos.length) { F.wos.filter((w) => !okWos.includes(w.wo)).forEach((w) => delete F.kinds[w.wo]); F.wos = F.wos.filter((w) => okWos.includes(w.wo)); B.drawPicked(); }
    }
    let wos = st === "巡檢" ? ["巡檢"] : F.wos.map((w) => w.wo);
    if (!wos.length) { if (B.noWoOk(st)) wos = [NOWO]; else return toast(t("bt_need_wo"), "err"); }
    const seqs = {}; F.wos.forEach((w) => { if (w.seq) seqs[w.wo] = w.seq; });
    const btn = q1("#btStart"); if (btn) btn.disabled = true;
    try {
      const b = await B.rpc("batch_start", {
        p_station: st, p_machine: B.needMachine(st) ? F.machine : null, p_wos: wos, p_members: F.people,
        p_trip: B.isOS(st) ? F.trip : null, p_content: B.mode(st) === "other" ? F.content.trim() : null,
        p_kinds: F.kinds, p_seqs: seqs, p_phase: 0,
      });
      toast(t("bt_started", { no: b.batch_no }), "ok");
      Object.assign(F, { wos: [], people: [], kinds: {}, content: "" });
      await B.refreshMachines(); await B.load();
      Home.toRun();
    } catch (e) {
      const m = B.msg(e);
      if (m.code === "BATCH_SAME_MACHINE") {
        await B.load();
        const o = B.open.find((x) => x.id === m.arg);
        const c = B.modal(`<h3>${t("bt_same_title")}</h3><p>${esc(m.text)}</p>
          <div class="row"><button class="btn ghost grow" id="btSmNo">${t("bt_cancel")}</button>${o ? `<button class="btn primary grow" id="btSmYes">${t("bt_same_join")}</button>` : ""}</div>`);
        q1("#btSmNo", c).onclick = B.close;
        if (o) q1("#btSmYes", c).onclick = () => { const add = F.wos.slice(), kinds = Object.assign({}, F.kinds); F.wos = []; F.kinds = {}; B.drawPicked(); B.openChange(o, add, kinds); };
      } else toast(m.text, "err");
    } finally { const b2 = q1("#btStart"); if (b2) b2.disabled = false; }
  };

  // ---------- 填數量（結束／變更工單前 共用）----------
  B.defProc = function (b, i) {
    if (b.trip === "os_send") return i.wo_qty != null ? Number(i.wo_qty) : "";
    if (b.trip === "os_back") return Number(i.out || 0) || "";
    if (b.mode || B.mode(b.station)) return 1;                                                // 文書類預設 1
    if (i.wo_qty == null) return "";
    const remain = Number(i.wo_qty) - Number(i.done || 0);
    return remain > 0 ? remain : Number(i.wo_qty);                       // 預設＝這一站還沒做的數量
  };
  // 多人分配：照參與時間，算到 0.01，尾差給最後一位（跟資料庫 batch_share 一樣）
  B.share = function (total, w) {
    const s = w.reduce((a, x) => a + x, 0); let used = 0;
    return w.map((x, i) => {
      let v = i === w.length - 1 ? total - used : s > 0 ? total * x / s : total / w.length;
      v = Math.max(0, Math.round(v * 100) / 100); used += v; return v;
    });
  };
  B.qtyForm = async function (b, title, okLabel, onOk, closing) {
    const os = !!b.trip, n = (b.members || []).filter((m) => !m.left_at).length;
    // 資料庫升到 v135 才有這個函式：有＝填整批總數、系統分；沒有＝照舊填每人自己的份
    let ppl = null;
    if (!os && (b.members || []).length > 1) { try { ppl = await B.rpc("batch_share_info", { p_batch: b.id }); } catch (_) {} }
    if (ppl && ppl.length < 2) ppl = null;
    const pcts = ["", 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const c = B.modal(`
      <h3>${esc(title)}</h3>
      <p class="muted" style="font-size:14px;margin:0 0 8px">${esc(B.stName(b.station))}${b.machine ? " · " + esc(b.machine) : ""} · ${t("bt_elapsed")} ${r1(B.liveMin(b))} ${t("bt_min")}</p>
      ${ppl ? `<p class="bt-hint">${t("bt_total_hint", { n: ppl.length })}</p>` : n > 1 && !os ? `<p class="bt-hint">${t("bt_multi_hint", { n })}</p>` : ""}
      ${!os && (b.items || []).length > 1 ? `<div class="bt-pctall"><b>${t("bt_pct_all")}</b>
        <div class="bt-pctbtns">${[100, 90, 80, 70, 60, 50, 40, 30, 20, 10].map((p) => `<button type="button" class="btn small ghost" data-pctall="${p}">${p}%</button>`).join("")}</div>
        <div class="muted" style="font-size:13px">${t("bt_pct_all_hint")}</div></div>` : ""}
      ${(b.items || []).map((i, k) => {
        const d = closing ? 0 : B.defProc(b, i);       // 下班收工：填今天做的，預設 0
        return `<div class="bt-item" data-k="${k}">
          <div><strong>${esc(B.woName(i.wo))}</strong>${i.seq && !os ? ` <span class="badge mute">${esc(i.seq)}</span>` : ""} <span class="muted" style="font-size:13px">${esc(i.product || "")}</span></div>
          <div class="muted" style="font-size:13px">${os ? t("bt_wo_out", { o: Number(i.out || 0) }) + (i.wo_qty != null ? "・" + t("bt_qty") + " " + i.wo_qty : "") : (i.wo_qty != null ? t("bt_wo_total", { q: i.wo_qty, d: Number(i.done || 0) }) : "")}</div>
          <div class="bt-grid">
            ${os ? `
              <label>${t(b.trip === "os_send" ? "bt_os_qty_send" : "bt_os_qty_back")}<input type="number" inputmode="decimal" min="0" data-f="qty" value="${d}"></label>
              ${b.trip === "os_back" ? `<label>${t("bt_os_ng")}<input type="number" inputmode="decimal" min="0" data-f="ng" value="0"></label>` : ""}` : `
              <label${closing ? ' class="hide"' : ""}>${t(ppl ? "bt_proc_all" : "bt_proc")} *<input type="number" inputmode="decimal" min="0" data-f="proc" value="${d}"></label>
              <label>${t(ppl ? "bt_ok_all" : "bt_ok_qty")}<input type="number" inputmode="decimal" min="0" data-f="qty" value="${d}"></label>
              <label>${t(ppl ? "bt_scrap_all" : "bt_scrap")}<input type="number" inputmode="decimal" min="0" data-f="scrap" value="0"></label>
              <label>${t("bt_pct")} *<select data-f="pct">${pcts.map((p) => `<option value="${p}">${p === "" ? t("bt_pct_pick") : p + "%"}</option>`).join("")}</select></label>`}
          </div>${ppl ? `<div class="bt-share muted" style="font-size:14px;margin-top:6px"></div>` : ""}</div>`;
      }).join("")}
      ${b.trip === "os_send" ? `<label style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="btRound" style="width:22px;height:22px;flex:none"><span>${t("os_round")}</span></label>
      <label id="btDueBox">${t("bt_due_back")}<input type="date" id="btDue"></label>` : ""}
      <label>${t("bt_note")}<input id="btNote"></label>
      <div id="btPhoto"></div>
      <div id="btQErr" class="bt-err hide"></div>
      <div style="height:12px"></div>
      <div class="row"><button class="btn ghost grow" id="btQNo">${t("bt_cancel")}</button><button class="btn primary grow" id="btQOk">${esc(okLabel)}</button></div>`, true);
    const shot = window.Photo && !os ? Photo.picker(q1("#btPhoto", c), 1) : null;
    // 每人分到幾件（打字就更新）
    const paint = () => ppl && qa(".bt-item", c).forEach((row) => {
      const val = (f) => Number((q1(`[data-f="${f}"]`, row) || {}).value || 0), w = ppl.map((p) => Number(p.minutes) || 0);
      const g = B.share(val("qty"), w), s = B.share(val("scrap"), w);
      q1(".bt-share", row).textContent = t("bt_share_to") + ppl.map((p, i) => `${p.name} ${g[i]}` + (s[i] ? `（${t("bt_scrap")} ${s[i]}）` : "")).join("、");
    });
    if (ppl) { c.addEventListener("input", paint); setTimeout(paint); }
    // 完成數量跟著「本批加工數量」走，直到使用者自己改過完成或報廢
    qa(".bt-item", c).forEach((row) => {
      const p = q1('[data-f="proc"]', row), g = q1('[data-f="qty"]', row), s = q1('[data-f="scrap"]', row);
      if (!p) return;
      let touched = false;
      g.oninput = () => { touched = true; };
      const sync = () => { if (!touched && p.value !== "") g.value = Math.max(0, Number(p.value) - Number(s.value || 0)); };
      p.oninput = sync; s.oninput = sync;
    });
    qa("[data-pctall]", c).forEach((x) => (x.onclick = () => {
      qa('.bt-item [data-f="pct"]', c).forEach((sel) => { sel.value = x.dataset.pctall; });
      qa("[data-pctall]", c).forEach((y) => { y.classList.toggle("primary", y === x); y.classList.toggle("ghost", y !== x); });
    }));
    // 當趟去回：每張工單多出「取回／不良」兩格，取回預設＝送出數量
    const rd = q1("#btRound", c);
    if (rd) rd.onchange = () => {
      q1("#btDueBox", c).classList.toggle("hide", rd.checked);
      qa(".bt-item", c).forEach((row) => {
        qa("[data-round]", row).forEach((x) => x.remove());
        if (!rd.checked) return;
        const d = q1('[data-f="qty"]', row).value;
        q1(".bt-grid", row).insertAdjacentHTML("beforeend", `<label data-round>${t("bt_os_qty_back")}<input type="number" inputmode="decimal" min="0" data-f="back" value="${esc(d)}"></label><label data-round>${t("bt_os_ng")}<input type="number" inputmode="decimal" min="0" data-f="back_ng" value="0"></label>`);
      });
    };
    q1("#btQNo", c).onclick = B.close;
    q1("#btQOk", c).onclick = async () => {
      const items = [], errBox = q1("#btQErr", c);
      let err = "";
      qa(".bt-item", c).forEach((row) => {
        const i = b.items[Number(row.dataset.k)], v = (f) => { const el = q1(`[data-f="${f}"]`, row); return el ? el.value : ""; };
        if (os) {
          const qy = num(v("qty")) || 0, ng = num(v("ng")) || 0;
          if (qy + ng <= 0) err = err || t("bt_err_os", { wo: i.wo });
          const it = { wo: i.wo, qty: qy, ng };
          if (rd && rd.checked) {
            Object.assign(it, { back: num(v("back")) || 0, back_ng: num(v("back_ng")) || 0 });
            if (it.back + it.back_ng <= 0) err = err || t("bt_err_os", { wo: i.wo });
          }
          items.push(it);
        } else {
          const qy = num(v("qty")) || 0, sc = num(v("scrap")) || 0, pr = closing ? qy + sc : num(v("proc"));
          if (!closing && (!pr || pr <= 0)) err = err || t("bt_err_proc", { wo: i.wo });
          else if (qy + sc > pr) err = err || t("bt_err_sum", { wo: i.wo });
          else if (v("pct") === "") err = err || t("bt_err_pct", { wo: i.wo });   // 完成度必填（跟單張報工一樣）
          items.push({ wo: i.wo, proc: pr, qty: qy, scrap: sc, pct: v("pct") === "" ? null : Number(v("pct")) });
        }
      });
      if (err) { errBox.textContent = err; errBox.classList.remove("hide"); return; }
      const ok = q1("#btQOk", c);
      if (ok.disabled) return;
      ok.disabled = true;                          // 檢查數量要等一下，先鎖住免得連按送兩次
      const bad = (m) => { errBox.textContent = m; errBox.classList.remove("hide"); };
      let pass = true;
      try { if (!os) for (const it of items) {          // 數量防呆（逐張工單）
        const wq = (b.items || []).find((x) => x.wo === it.wo);
        const room = !wq || wq.kind || b.mode || B.mode(b.station) ? null : await App.stationRoom(it.wo, b.station, wq.seq, wq.wo_qty);
        if (!App.qtyGuard(it.wo, it.qty, it.scrap, wq && wq.wo_qty, bad, room)) { pass = false; break; }
      } } catch (e) { pass = false; bad(B.msg(e).text); }
      if (!pass) { ok.disabled = false; return; }
      try { await onOk(items, (q1("#btDue", c) || {}).value || null, q1("#btNote", c).value.trim() || null); if (shot) shot.send({ batch_id: b.id, work_order_no: items[0] && items[0].wo }); B.close(); }
      catch (e) { errBox.textContent = B.msg(e).text; errBox.classList.remove("hide"); ok.disabled = false; }
    };
  };

  Object.assign(window.I18N.zh, {
    bt_total_hint: "👥 這一批有 {n} 個人：請填整批的總數，系統照參與時間分給每個人。",
    bt_proc_all: "本批加工總數", bt_ok_all: "完成總數", bt_scrap_all: "報廢總數", bt_share_to: "分給每人完成：",
  });
  Object.assign(window.I18N.vi, {
    bt_total_hint: "👥 Lô này có {n} người: nhập TỔNG số lượng cả lô, hệ thống chia theo thời gian tham gia.",
    bt_proc_all: "Tổng SL gia công lô", bt_ok_all: "Tổng hoàn thành", bt_scrap_all: "Tổng phế", bt_share_to: "Mỗi người hoàn thành: ",
  });

  // 還在「架模校正」就按結束：先問是架機做完要開始加工，還是整批都做完（避免誤把整批收掉）
  Object.assign(window.I18N.zh, {
    bt_ep_title: "現在還在「架模校正」", bt_ep_sub: "你是要結束哪一個？",
    bt_ep_next: "架機做完，開始加工", bt_ep_next_sub: "繼續計時，換成「實機加工」",
    bt_ep_all: "整批都做完了", bt_ep_all_sub: "填數量、結束這一批", bt_ep_cancel: "取消", bt_ep_moved: "已換成「實機加工」，繼續計時中", bt_sw_title: "確定要換段嗎？", bt_sw_now: "現在是「{p}」", bt_sw_go: "換到「{p}」", bt_sw_skip: "不用架模，直接「{p}」", bt_sw_no: "按錯了，不要換",
  });
  Object.assign(window.I18N.vi, {
    bt_ep_title: "Hiện vẫn đang «Gá khuôn – hiệu chỉnh»", bt_ep_sub: "Bạn muốn kết thúc phần nào?",
    bt_ep_next: "Gá máy xong, bắt đầu gia công", bt_ep_next_sub: "Tiếp tục tính giờ, chuyển sang «Gia công»",
    bt_ep_all: "Cả lô đã làm xong", bt_ep_all_sub: "Nhập số lượng, kết thúc lô này", bt_ep_cancel: "Hủy", bt_ep_moved: "Đã chuyển sang «Gia công», vẫn đang tính giờ", bt_sw_title: "Chắc chắn đổi bước?", bt_sw_now: "Đang ở «{p}»", bt_sw_go: "Chuyển sang «{p}»", bt_sw_skip: "Không cần gá khuôn, sang «{p}»", bt_sw_no: "Bấm nhầm, không đổi",
  });
  Object.assign(window.I18N.zh, { jp_ep_all: "整張都做完了", jp_ep_all_sub: "填數量、結束這張",
    jp_setup_only: "只做架機，結束報工", jp_setup_only_sub: "不用填數量", jp_setup_done: "已結束（只做架機）" });
  Object.assign(window.I18N.vi, { jp_ep_all: "Cả lệnh đã làm xong", jp_ep_all_sub: "Nhập số lượng, kết thúc lệnh này",
    jp_setup_only: "Chỉ gá máy, kết thúc", jp_setup_only_sub: "Không cần nhập số lượng", jp_setup_done: "Đã kết thúc (chỉ gá máy)" });
  B.askEndPhase = function (b) {
    const c = B.modal(`
      <h3>${t(b.phase === 3 ? "bt_ep_title3" : "bt_ep_title")}</h3>
      <p class="muted" style="font-size:14px;margin:0 0 12px">${esc(b.batch_no)}　${t("bt_ep_sub")}</p>
      <div class="rw-opts">
        <button type="button" class="btn ghost rw-opt" data-go="next">▶ ${t(b.phase === 3 ? "bt_ep_next3" : "bt_ep_next")}<small>${t("bt_ep_next_sub")}</small></button>
        ${!Number((b.phase_minutes || [])[1]) && !Number((b.phase_minutes || [])[2]) ? `<button type="button" class="btn ghost rw-opt" data-go="setup">🔧 ${t(b.phase === 3 ? "jp_in_only" : "jp_setup_only")}<small>${t("jp_setup_only_sub")}</small></button>` : ""}
        <button type="button" class="btn ghost rw-opt" data-go="all">■ ${t("bt_ep_all")}<small>${t("bt_ep_all_sub")}</small></button>
      </div>
      <div style="height:14px"></div>
      <button type="button" class="btn ghost" style="width:100%" data-go="cancel">${t("bt_ep_cancel")}</button>`);
    qa("button[data-go]", c).forEach((bn) => (bn.onclick = async () => {
      const go = bn.dataset.go;
      B.close();
      if (go === "all") return B.openEnd(b);
      if (go === "setup") {
        try {
          await B.rpc("batch_end_setup", { p_batch: b.id });
          toast(t("jp_setup_done"), "ok");
          await B.refreshMachines();
        } catch (e) { B.fail(e); }
        B.load();
      }
      if (go === "next") {
        try {
          await B.rpc("batch_set_phase", { p_batch: b.id, p_phase: 1 }); toast(t("bt_ep_moved"), "ok");
          if (window.Learn) Learn.askDoneFor((b.items || []).map((i) => i.wo), b.station);
        } catch (e) { B.fail(e); }
        B.load();
      }
    }));
  };

  // 下班收工：整批一起收。今天做幾顆填幾顆（可以 0），隔天按「繼續做」
  B.canCloseDay = (b) => !b.trip && b.station !== "巡檢" && b.station !== "協助生產管理" && !(window.Learn && Learn.is(b.station));
  B.openCloseDay = function (b) {
    B.qtyForm(b, t("cd_title"), t("cd_btn"), async (items, due, note) => {
      const r = await B.rpc("batch_close_day", { p_batch: b.id, p_items: items, p_note: Report.CD_MARK + (note || "") });
      toast(t("bt_ended", { no: r.batch_no, m: r1(r.work_minutes) }), "ok");
      await B.refreshMachines(); await B.load();
      if (window.Report && Report.loadRunning) Report.loadRunning();
    }, true);
  };

  B.openEnd = function (b) {
    B.qtyForm(b, t("bt_end_title", { no: b.batch_no }), t("bt_confirm_end"), async (items, due, note) => {
      const round = items.some((i) => i.back != null);
      // 工時 0 分、完成與報廢都是 0：多半是按錯，先問一次（委外送收不算）
      if (!b.trip && B.liveMin(b) < 1 && items.every((i) => !i.qty && !i.scrap) && !confirm(t("zero_end_ask"))) throw new Error("BATCH_KEPT|" + t("zero_end_kept"));
      const r = round
        ? await B.rpc("batch_end_round", { p_batch: b.id, p_items: items, p_note: note })
        : await B.rpc("batch_end", { p_batch: b.id, p_items: items, p_due_back: due, p_note: note });
      toast(t("bt_ended", { no: r.batch_no, m: r1(r.work_minutes) }), "ok");
      await B.refreshMachines(); await B.load();
      if (B.rec) B.loadRec();
      if (window.Report && Report.loadRunning) Report.loadRunning();
    });
  };

  // ---------- 中途加入／移出工單 ----------
  B.openChange = function (b, adds, addKinds) {
    let list = (b.items || []).map((i) => ({ wo: i.wo, product: i.product, old: true }));
    const kinds = Object.assign({}, addKinds || {});
    (adds || []).forEach((h) => { if (!list.some((x) => x.wo === h.wo)) list.push(h); });
    const c = B.modal(`
      <h3>${t("bt_chg_h")}　${esc(b.batch_no)}</h3>
      <p class="bt-hint">${t(b.grace ? "bt_chg_grace" : "bt_chg_split")}</p>
      <div id="btChgList" class="bt-wos"></div>
      <input id="btChgSearch" placeholder="${t("bt_search_ph")}" autocomplete="off" style="margin-top:10px">
      <div id="btChgHits" class="bt-hits"></div>
      <div style="height:12px"></div>
      <div class="row"><button class="btn ghost grow" id="btChgNo">${t("bt_cancel")}</button><button class="btn primary grow" id="btChgOk">${t("bt_ok")}</button></div>`, true);
    const draw = () => {
      q1("#btChgList", c).innerHTML = list.map((w) => `<span class="bt-chip${w.old ? "" : " sel"}" title="${esc(w.product || "")}">${esc(B.woName(w.wo))} <b data-rm="${esc(w.wo)}">✕</b></span>`).join("");
      qa("[data-rm]", c).forEach((x) => (x.onclick = () => { list = list.filter((w) => w.wo !== x.dataset.rm); draw(); }));
    };
    draw();
    B.bindSearch(q1("#btChgSearch", c), q1("#btChgHits", c), () => ({ station: b.station, trip: b.trip, picked: list.map((w) => w.wo) }), async (h) => {
      const r = await B.prepPick(h, b.station);
      if (r && r.kind) kinds[h.wo] = r.kind;
      if (r) list.push(h);
      if (!r || r.asked) return B.openChange(b, list.filter((w) => !w.old), kinds);   // 問完回到這個視窗
      draw();
    });
    q1("#btChgNo", c).onclick = B.close;
    q1("#btChgOk", c).onclick = async () => {
      if (!list.length) return toast(t("bt_chg_keep1"), "err");
      const wos = list.map((w) => w.wo), seqs = {};
      list.forEach((w) => { if (w.seq) seqs[w.wo] = w.seq; });
      const call = (items) => B.rpc("batch_change_items", { p_batch: b.id, p_wos: wos, p_items: items, p_kinds: kinds, p_seqs: seqs });
      const done = async (r) => { toast(r.id === b.id ? t("bt_changed") : t("bt_changed_new", { no: r.batch_no }), "ok"); await B.load(); if (B.rec) B.loadRec(); };
      try { const r = await call(null); B.close(); await done(r); }
      catch (e) {
        if (B.msg(e).code !== "BATCH_NEED_ITEMS") return B.fail(e);
        B.qtyForm(b, t("bt_chg_title"), t("bt_ok"), async (items) => { await done(await call(items)); });
      }
    };
  };

  // ---------- 人員加入／先離開 ----------
  B.openMembers = function (b) {
    const act = (b.members || []).filter((m) => !m.left_at), ids = (b.members || []).map((m) => m.id);
    const isOp = ["主管", "組長"].includes(App.ME.role);
    const cand = (B.boot.employees || []).filter((e) => !ids.includes(e.id));
    const c = B.modal(`
      <h3>${t("bt_mem_h")}　${esc(b.batch_no)}</h3>
      ${(b.members || []).map((m) => `<div class="row" style="justify-content:space-between;align-items:center;margin:6px 0">
          <span>${esc(m.name)} <span class="muted" style="font-size:13px">${hm(m.joined_at)}～${m.left_at ? hm(m.left_at) + "（" + t("bt_left") + "）" : ""}</span></span>
          ${!m.left_at && act.length > 1 && (m.id === App.ME.id || isOp) ? `<button class="btn small ${m.id === App.ME.id ? "danger" : "ghost"}" data-leave="${m.id}">${m.id === App.ME.id ? t("bt_leave") : t("bt_remove")}</button>` : ""}
        </div>`).join("")}
      <label>${t("bt_mem_add")}</label>
      <div class="bt-people">${cand.map((e) => `<button type="button" class="bt-chip pick" data-add="${e.id}">＋ ${esc(e.name)}</button>`).join("")}</div>
      <div style="height:12px"></div>
      <button class="btn ghost" style="width:100%" id="btMemClose">${t("bt_ok")}</button>`);
    const again = async () => { await B.load(); const nb = B.open.find((x) => x.id === b.id); if (nb) B.openMembers(nb); else B.close(); };
    qa("[data-leave]", c).forEach((x) => (x.onclick = async () => {
      try { await B.rpc("batch_leave", { p_batch: b.id, p_employee: x.dataset.leave }); toast(t("bt_mem_left"), "ok"); } catch (e) { B.fail(e); }
      again();
    }));
    qa("[data-add]", c).forEach((x) => (x.onclick = async () => {
      try { await B.rpc("batch_add_member", { p_batch: b.id, p_employee: x.dataset.add }); toast(t("bt_mem_added", { n: x.textContent.replace("＋ ", "") }), "ok"); } catch (e) { B.fail(e); }
      again();
    }));
    q1("#btMemClose", c).onclick = B.close;
  };

  // ---------- 批次紀錄（主管／組長看全部，員工看自己參加過的）----------
  B.drawRec = function () {
    const box = q1("#btRec");
    if (!box) return;
    const today = ymd(new Date());
    box.innerHTML = `
      <details class="bt-rec"${B.rec ? " open" : ""}>
        <summary>${t("bt_rec")}</summary>
        <div class="row" style="margin:8px 0;align-items:center;flex-wrap:wrap;gap:8px">
          <input type="date" id="btRecFrom" value="${today}" style="width:auto"> ～ <input type="date" id="btRecTo" value="${today}" style="width:auto">
          <button class="btn small primary" id="btRecGo">${t("bt_rec_load")}</button>
        </div>
        <div id="btRecList"></div>
      </details>`;
    q1("#btRecGo", box).onclick = B.loadRec;
    q1("details", box).ontoggle = (ev) => { if (ev.target.open && !B.rec) B.loadRec(); };
  };
  B.loadRec = async function () {
    const box = q1("#btRecList");
    if (!box) return;
    try { B.rec = await B.rpc("batch_admin_list", { p_from: q1("#btRecFrom").value, p_to: q1("#btRecTo").value }); }
    catch (e) { return B.fail(e); }
    if (!B.rec.length) { box.innerHTML = `<p class="muted">${t("bt_rec_none")}</p>`; return; }
    const isOp = ["主管", "組長"].includes(App.ME.role);
    box.innerHTML = `<div style="overflow-x:auto"><table class="bt-table">
      <tr><th>${t("bt_rec_no")}</th><th>${t("bt_rec_where")}</th><th>${t("bt_rec_who")}</th><th>${t("bt_rec_time")}</th><th>${t("bt_rec_work")}</th><th>${t("bt_rec_labor")}</th><th>${t("bt_rec_ph")}</th><th>${t("bt_rec_pz")}</th><th>${t("bt_rec_st")}</th></tr>
      ${B.rec.map((b, k) => {
        const done = b.status === "done", ph = b.phase_minutes || [];
        return `<tr class="bt-row" data-k="${k}">
          <td><b>${esc(b.batch_no)}</b>${b.prev ? `<br><small class="muted">${t("bt_rec_prev", { no: esc(b.prev) })}</small>` : ""}</td>
          <td>${esc(B.stName(b.station))}${b.machine ? "<br><small>" + esc(b.machine) + "</small>" : ""}${b.trip ? "<br><small>" + t(b.trip === "os_send" ? "bt_trip_send" : "bt_trip_back") + "</small>" : ""}${b.content ? "<br><small>📝 " + esc(b.content) + "</small>" : ""}</td>
          <td>${(b.members || []).map((m) => esc(m.name) + (done ? " " + r1(m.labor) : "")).join("<br>")}</td>
          <td>${md(b.start_at)} ${hm(b.start_at)}–${b.end_at ? hm(b.end_at) : ""}</td>
          <td>${r1(b.minutes)}</td><td>${done ? r1(b.labor_minutes) : ""}</td>
          <td>${B.hasPhase(b) ? (ph.length === 4 ? [ph[3], ph[0], ph[1], ph[2]] : ph).map(r1).join("／") : ""}</td><td>${r1(b.paused_minutes)}</td>
          <td>${done ? t("bt_rec_done") : `<span class="badge ${b.status === "paused" ? "warn" : "go"}">${t(b.status === "paused" ? "bt_paused" : "bt_run")}</span>${b.over12h ? " ⚠" : ""}${isOp ? `<br><button class="btn small" data-end="${k}" style="margin-top:4px">${t("bt_end")}</button>` : ""}`}</td>
        </tr>
        <tr class="bt-sub"><td colspan="9"><table class="bt-table inner">
          <tr><th>${t("wo_no")}</th><th>${t("product")}</th><th>${t(b.trip ? "bt_qty" : "bt_proc")}</th><th>${t("bt_ok_qty")}</th><th>${t(b.trip ? "bt_os_ng" : "bt_scrap")}</th><th>${t("bt_pct")}</th><th>${t("bt_rec_alloc")}</th></tr>
          ${(b.items || []).map((i) => `<tr><td>${esc(B.woName(i.wo))}${i.kind && !b.trip ? " 🔁" : ""}</td><td>${esc(i.product || "")}</td><td>${i.proc ?? ""}</td><td>${i.qty ?? ""}</td><td>${i.scrap ?? ""}</td><td>${i.pct != null ? i.pct + "%" : ""}</td><td>${i.alloc ?? ""}</td></tr>`).join("")}
        </table>${(b.pauses || []).length ? `<div class="muted" style="font-size:13px;margin-top:4px">⏸ ${(b.pauses || []).map((p) => esc(p.reason) + " " + hm(p.from) + "–" + (p.to ? hm(p.to) : "")).join("、")}</div>` : ""}${b.note ? `<div class="muted" style="font-size:13px">📝 ${esc(b.note)}</div>` : ""}</td></tr>`;
      }).join("")}</table></div>`;
    qa("[data-end]", box).forEach((x) => (x.onclick = () => { B.at = Date.now(); B.openEnd(B.rec[Number(x.dataset.end)]); }));
  };
})();

// ============================================================
//  常用工站（星星）：每個人自己標，標了的站排在下拉最上面。
//    記在這台裝置的瀏覽器裡（依登入的人分開），不動資料庫。單張報工與合併報工共用同一份。
// ============================================================
Object.assign(window.I18N.zh, { fav_group: "★ 我的常用", fav_add: "加到我的常用", fav_del: "從常用移除", fav_added: "已加到常用：{s}", fav_removed: "已從常用移除：{s}" });
Object.assign(window.I18N.vi, { fav_group: "★ Thường dùng", fav_add: "Thêm vào thường dùng", fav_del: "Bỏ khỏi thường dùng", fav_added: "Đã thêm: {s}", fav_removed: "Đã bỏ: {s}" });
window.Fav = {
  key: () => "favStations:" + ((window.App && App.ME && App.ME.id) || "anon"),
  list() { try { const a = JSON.parse(localStorage.getItem(Fav.key()) || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; } },
  has: (v) => Fav.list().includes(v),
  ok: (v) => !!v && v !== "__new__",
  toggle(v) {
    const a = Fav.list(), i = a.indexOf(v);
    if (i < 0) a.push(v); else a.splice(i, 1);
    try { localStorage.setItem(Fav.key(), JSON.stringify(a)); } catch (_) {}
    return i < 0;
  },
  // 把下拉裡「我的常用」的選項搬到最上面一組
  arrange(sel) {
    const v = sel.value, so = sel.selectedOptions && sel.selectedOptions[0], sq = so ? so.getAttribute("data-seq") : null;
    sel.innerHTML = sel._favHtml;
    const favs = Fav.list(), hit = [...sel.options].filter((o) => Fav.ok(o.value) && favs.includes(o.value));
    if (hit.length) {
      const g = document.createElement("optgroup");
      g.label = t("fav_group");
      hit.sort((a, b) => favs.indexOf(a.value) - favs.indexOf(b.value)).forEach((o) => g.appendChild(o));
      const first = sel.options[0];
      if (first && first.value === "" && first.parentNode === sel) first.after(g); else sel.prepend(g);
    }
    sel.value = v;
    if (sel.value !== v) sel.value = "";
    else if (sq != null) { const o = [...sel.options].find((x) => x.value === v && x.getAttribute("data-seq") === sq); if (o) o.selected = true; }
  },
  star(sel) {
    const b = sel._favBtn; if (!b) return;
    const v = sel.value, on = Fav.ok(v) && Fav.has(v);
    b.textContent = on ? "★" : "☆";
    b.classList.toggle("on", on);
    b.disabled = !Fav.ok(v);
    b.title = on ? t("fav_del") : t("fav_add");
  },
  // 每次重新產生下拉內容後呼叫一次
  apply(sel) {
    if (!sel) return;
    sel._favHtml = sel.innerHTML;
    if (!sel.parentNode.classList.contains("fav-wrap")) {
      const w = document.createElement("div"); w.className = "fav-wrap";
      sel.before(w); w.appendChild(sel);
      const b = document.createElement("button"); b.type = "button"; b.className = "fav-btn";
      w.appendChild(b);
      b.onclick = () => {
        const s = w.querySelector("select"), v = s.value; if (!Fav.ok(v)) return;
        const on = Fav.toggle(v), o = [...s.options].find((x) => x.value === v);
        Fav.arrange(s); Fav.star(s);
        if (window.toast) toast(t(on ? "fav_added" : "fav_removed", { s: o ? o.textContent.replace(/^d+s+/, "") : v }));
      };
      sel.addEventListener("change", () => Fav.star(sel));
    }
    sel._favBtn = sel.parentNode.querySelector(".fav-btn");
    Fav.arrange(sel); Fav.star(sel);
  },
};

// ============================================================
//  開工前自主檢確認：每一站開始前先問「前一站是否有自主檢？」
//    有 → 照常開始。沒有 → 退回上一站、擋住不給開始，並自動記一筆到「異常回報」（主管在異常處理看得到）。
//    沒有前一站（途程第一站）、文書類（畫圖／開單／其他／開會）→ 不問。
//    委外也要問：送出＝問送出前那一站；取回＝問這家廠商做的；下一站開工時前一站是廠商也照問。
//    不動資料庫結構：退回紀錄用原本的 incidents 表。查詢失敗時不擋（寧可放行也不要卡住現場）。
// ============================================================
Object.assign(window.I18N.zh, {
  sc_title: "前一站是否有自主檢？", sc_prev: "前一站：{p}", sc_who: "最後報工：{n}", sc_yes: "✔ 有", sc_no: "✘ 沒有", sc_cancel: "取消",
  sc_multi_title: "這 {n} 張工單，前一站都有自主檢嗎？", sc_all_yes: "✔ 全部都有", sc_some_no: "✘ 有的沒有",
  sc_pick_title: "哪幾張沒有自主檢？", sc_pick_sub: "勾選的工單會退回上一站，這次不開始。", sc_pick_ok: "確定退回勾選的工單", sc_pick_none: "請至少勾 1 張",
  sc_blocked_title: "已退回上一站，不能開始", sc_blocked_sub: "請前一站完成自主檢後再開始。已記錄到「異常回報」，主管看得到。", sc_blocked_rest: "其餘 {n} 張繼續開始。", sc_ok: "知道了",
});
Object.assign(window.I18N.vi, {
  sc_title: "Công đoạn trước đã tự kiểm chưa?", sc_prev: "Công đoạn trước: {p}", sc_who: "Người báo công cuối: {n}", sc_yes: "✔ Có", sc_no: "✘ Chưa", sc_cancel: "Hủy",
  sc_multi_title: "{n} lệnh này, công đoạn trước đều đã tự kiểm chưa?", sc_all_yes: "✔ Tất cả đều có", sc_some_no: "✘ Có lệnh chưa",
  sc_pick_title: "Lệnh nào chưa tự kiểm?", sc_pick_sub: "Lệnh được chọn sẽ trả về công đoạn trước, lần này không bắt đầu.", sc_pick_ok: "Xác nhận trả về", sc_pick_none: "Hãy chọn ít nhất 1 lệnh",
  sc_blocked_title: "Đã trả về công đoạn trước, không thể bắt đầu", sc_blocked_sub: "Hãy để công đoạn trước tự kiểm xong rồi mới bắt đầu. Đã ghi vào «Báo bất thường», quản lý sẽ thấy.", sc_blocked_rest: "{n} lệnh còn lại tiếp tục bắt đầu.", sc_ok: "Đã hiểu",
});
window.SelfCheck = {
  CATEGORY: "前站未自主檢",
  esc: (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  isDesk: (st) => /^畫圖/.test(st || "") || ["開工作單", "開製程單＋品管單", "報價", "開製程單", "製作品檢單", "其他", "開會"].includes(st),
  names(st) { const c = Batch.canon(st); return [...new Set([st, c].concat(Batch.alts(c)))]; },
  _emp: {},
  async empName(id) {
    if (!id) return "";
    if (SelfCheck._emp[id]) return SelfCheck._emp[id];
    const e = ((Batch.boot && Batch.boot.employees) || []).find((x) => x.id === id);
    let n = e ? e.name : "";
    if (!n) { try { const { data } = await sb.from("employees").select("id,name").eq("id", id); n = (data && data[0] && data[0].name) || ""; } catch (_) {} }
    return (SelfCheck._emp[id] = n);
  },
  // 找這張工單在這一站的「前一站」。沒有前一站／前一站是文書 → null。trip＝os_back（委外取回）時，要檢查的就是這家廠商
  async prev(wo, station, seq, routes, trip) {
    if (trip === "os_back") return { station, seq: seq || "", type: "加工戶", who: "" };
    if (!routes) { const { data, error } = await sb.from("work_order_routes").select("seq,station,station_type").eq("work_order_no", wo); if (error) throw error; routes = data || []; }
    // 一般員工只看得到自己的報工，所以用資料庫函式查「這張單誰做過」；函式還沒裝（v126 SQL 沒跑）就退回舊查法
    let js = null;
    try { const r = await sb.rpc("selfcheck_done_jobs", { p_wo: wo }); if (!r.error) js = r.data; } catch (_) {}
    if (!js) { const { data, error: e2 } = await sb.from("jobs").select("station,employee_id,end_at,status").eq("work_order_no", wo).eq("status", "done"); if (e2) throw e2; js = data; }
    const done = (js || []).slice().sort((a, b) => String(b.end_at || "").localeCompare(String(a.end_at || "")));
    const mine = SelfCheck.names(station), rs = routes.slice().sort((a, b) => String(a.seq).localeCompare(String(b.seq)));
    let p = null;
    const i = seq ? rs.findIndex((r) => String(r.seq) === String(seq)) : rs.findIndex((r) => mine.includes(r.station));
    if (i >= 0) {
      // 備料通常不在途程裡：第一站之前如果有人備料，就問備料有沒有自主檢
      if (i === 0) { const b = done.find((x) => x.station === "備料"); if (!b || mine.includes("備料")) return null; return { station: "備料", seq: "", type: "", who: b.name || (await SelfCheck.empName(b.employee_id)) }; }
      p = { station: rs[i - 1].station, seq: rs[i - 1].seq, type: rs[i - 1].station_type }; }
    else { const j = done.find((x) => !mine.includes(x.station)); if (!j) return null; p = { station: j.station, seq: "", type: "" }; }   // 不在途程裡：看這張單最後做完的是哪一站
    if (SelfCheck.isDesk(p.station)) return null;
    if (p.type === "加工戶") { p.who = ""; return p; }
    const pn = SelfCheck.names(p.station), last = done.find((x) => pn.includes(x.station));
    p.who = last ? last.name || (await SelfCheck.empName(last.employee_id)) : "";
    return p;
  },
  label: (p) => (p.seq ? p.seq + " " : "") + p.station,
  async reject(it, station) {
    const p = it.prev, content = "【退回上一站】工單 " + it.wo + "：要開始「" + (it.seq ? it.seq + " " : "") + station + "」時，前一站「" + SelfCheck.label(p) + "」" + (p.who ? "（最後報工：" + p.who + "）" : "") + "沒有自主檢，已退回，未開工。";
    // 新做法：寫進「前站未自主檢」紀錄表（算在前一站那個人的缺失），資料庫同時補一筆異常回報；函式還沒裝就照舊只寫異常回報
    try {
      const r = await sb.rpc("selfcheck_reject", { p_wo: it.wo, p_station: station, p_seq: it.seq || null, p_prev_station: p.station, p_prev_seq: p.seq || null, p_prev_type: p.type || null, p_prev_names: SelfCheck.names(p.station) });
      if (!r.error) { if (r.data && r.data.prev_name) p.who = r.data.prev_name; return; }
    } catch (_) {}
    try { await sb.from("incidents").insert({ employee_id: App.ME.id, category: SelfCheck.CATEGORY, content }); } catch (_) {}
  },
  dlg(html, wide) { return Batch.modal(html, wide); },
  // items: [{wo, seq}]。回傳可以開始的工單號碼陣列；全部退回或取消 → null
  async gate(items, station, routes, trip) {
    const E = SelfCheck.esc, all = items.map((x) => x.wo);
    if (!items.length || !window.sb || !sb.from || SelfCheck.isDesk(station) || station === "備料") return all;
    let need;
    try {
      const ps = await Promise.all(items.map((it) => SelfCheck.prev(it.wo, station, it.seq, items.length === 1 ? routes : null, trip)));
      need = items.map((it, i) => Object.assign({}, it, { prev: ps[i] })).filter((x) => x.prev);
    } catch (_) { return all; }
    if (!need.length) return all;
    const line = (x) => `<div class="sc-line"><b>${E(x.wo)}</b><span>${E(t("sc_prev", { p: SelfCheck.label(x.prev) }))}${x.prev.who ? "・" + E(t("sc_who", { n: x.prev.who })) : ""}</span></div>`;
    const bad = await new Promise((res) => {
      const one = need.length === 1;
      const c = SelfCheck.dlg(`<h3>${one ? t("sc_title") : t("sc_multi_title", { n: need.length })}</h3>
        <div class="sc-list">${need.map(line).join("")}</div>
        <div class="row sc-btns"><button class="btn danger grow" id="scNo">${one ? t("sc_no") : t("sc_some_no")}</button><button class="btn primary grow" id="scYes">${one ? t("sc_yes") : t("sc_all_yes")}</button></div>
        <button class="btn ghost" style="width:100%;margin-top:10px" id="scCancel">${t("sc_cancel")}</button>`, !one);
      c.querySelector("#scYes").onclick = () => { Batch.close(); res([]); };
      c.querySelector("#scCancel").onclick = () => { Batch.close(); res(null); };
      c.querySelector("#scNo").onclick = () => {
        if (one) { Batch.close(); return res(need); }
        const c2 = SelfCheck.dlg(`<h3>${t("sc_pick_title")}</h3><p class="muted" style="font-size:14px;margin:0 0 10px">${t("sc_pick_sub")}</p>
          <div class="sc-list">${need.map((x, i) => `<label class="sc-line sc-pick"><input type="checkbox" data-i="${i}"><b>${E(x.wo)}</b><span>${E(t("sc_prev", { p: SelfCheck.label(x.prev) }))}</span></label>`).join("")}</div>
          <div class="row sc-btns"><button class="btn ghost grow" id="scBack">${t("sc_cancel")}</button><button class="btn danger grow" id="scPickOk">${t("sc_pick_ok")}</button></div>`, true);
        c2.querySelector("#scBack").onclick = () => { Batch.close(); res(null); };
        c2.querySelector("#scPickOk").onclick = () => {
          const pick = [...c2.querySelectorAll("input:checked")].map((x) => need[Number(x.dataset.i)]);
          if (!pick.length) return window.toast && toast(t("sc_pick_none"), "err");
          Batch.close(); res(pick);
        };
      };
    });
    if (bad === null) return null;
    if (!bad.length) return all;
    for (const x of bad) await SelfCheck.reject(x, station);
    const rest = all.filter((w) => !bad.some((x) => x.wo === w));
    await new Promise((res) => {
      const c = SelfCheck.dlg(`<h3>⛔ ${t("sc_blocked_title")}</h3><div class="sc-list">${bad.map(line).join("")}</div>
        <p style="margin:10px 0 14px">${t("sc_blocked_sub")}${rest.length ? "<br>" + t("sc_blocked_rest", { n: rest.length }) : ""}</p>
        <button class="btn primary" style="width:100%" id="scOk">${t("sc_ok")}</button>`, bad.length > 1);
      c.querySelector("#scOk").onclick = () => { Batch.close(); res(); };
    });
    return rest.length ? rest : null;
  },
};
