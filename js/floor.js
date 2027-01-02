// ============================================================
//  現場工具（v123）
//   ① 巡檢計時：巡檢員不用填工單，一鍵「開始巡檢／結束巡檢」，只累積巡檢時間
//   ② 異常計時：品質異常／插單…按開始、結束，另外累計；期間自己的報工自動暫停（不算製作工時）
//   ③ 開紅單：巡檢員填 工單／抽檢時間／被開單的人／缺失說明 → 對方首頁馬上跳紅卡
//   ④ 關閉單站：加工製程單上某一站已報工完畢 → 關掉（首頁、指派不再列）
//  資料庫還沒升級（supabase/_live_v123_floor.sql 沒跑）時：整塊隱藏，其他功能照舊。
// ============================================================
(function () {
  "use strict";
  const F = (window.Floor = { ready: false, insp: false, canRed: false, abn: null, reds: [], inspJobs: [], emps: [] });
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const p2 = (n) => String(n).padStart(2, "0");
  const hms = (ms) => { let s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); s %= 3600; return `${p2(h)}:${p2(Math.floor(s / 60))}:${p2(s % 60)}`; };
  const hm = (min) => { min = Math.round(min || 0); const h = Math.floor(min / 60), m = min % 60; return h ? t("fl_hm", { h, m }) : t("fl_m", { m }); };
  const when = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const monthStart = () => { const d = dayStart(); d.setDate(1); return d; };
  const isBoss = () => App.can("appeal");      // 開紅單、審紅單、巡檢
  const errMsg = (e) => {
    const m = String((e && e.message) || e || "");
    if (/ABN_ALREADY_OPEN/.test(m)) return t("fl_e_open");
    if (/FORBIDDEN/.test(m)) return t("fl_e_forbid");
    return window.friendlyErr ? friendlyErr(e) : m;
  };

  // ---------- 文字（中／越）----------
  Object.assign(window.I18N.zh, {
    fl_hm: "{h} 小時 {m} 分", fl_m: "{m} 分",
    fl_red_title: "紅單", fl_red_new: "你收到一張紅單", fl_red_by: "開單：{n}", fl_red_at: "抽檢 {d}",
    fl_red_ack: "我知道了", fl_red_acked: "已確認，請改善", fl_red_more: "還有 {n} 張",
    fl_abn_title: "異常計時", fl_abn_hint: "遇到品質異常、插單、設備故障…按「異常開始」，你進行中的報工會自動暫停（不算製作工時），異常時間另外累計。",
    fl_abn_start: "⚠ 異常開始", fl_abn_end: "異常結束", fl_abn_now: "異常中", fl_abn_pick: "選異常類別",
    fl_abn_wo: "相關工單（必填）", fl_abn_note: "說明（必填）", fl_abn_wo_req: "請填相關工單", fl_abn_note_req: "請說明是什麼異常", fl_abn_go: "開始計時",
    fl_abn_started: "異常計時開始，進行中的報工已暫停", fl_abn_ended: "異常 {m}，報工已自動繼續",
    fl_abn_paused: "已暫停 {n} 筆報工",
    fl_abn_pause: "⏸ 暫停", fl_abn_resume: "▶ 繼續異常", fl_abn_held: "異常暫停中", fl_abn_why: "為什麼暫停？", fl_abn_held_hint: "暫停的時間不算異常。回來記得按「繼續異常」。",
    fl_abn_p_meal: "吃飯／休息", fl_abn_p_off: "下班", fl_abn_p_meet: "開會／被叫去支援", fl_abn_p_other: "其他", fl_abn_p_text: "請寫原因", fl_abn_resumed: "異常繼續計時", fl_abn_end_q: "異常處理好了嗎？按確定後，剛才暫停的報工會自動繼續。",
    fl_c_quality: "品質異常", fl_c_insert: "插單", fl_c_break: "設備故障", fl_c_material: "待料", fl_c_drawing: "等圖面／等確認", fl_c_other: "其他",
    fl_insp_title: "巡檢", fl_insp_start: "▶ 開始巡檢", fl_insp_end: "■ 結束巡檢", fl_insp_now: "巡檢中",
    fl_insp_batch: "合併報工巡檢中（請在合併報工結束）", fl_my_red: "我的紅單：本月 {m} 張・累計 {n} 張", fl_red_cnt_m: "本月 {n} 張",
    fl_insp_quick: "🔍 巡檢（不用打工單）",
    fl_qc_go: "填巡檢表", fl_hold: "開始巡檢，原本的工單已先暫停", fl_hold_mate: "合併報工有同事一起做，沒有幫您暫停", fl_hold_err: "原本的工單沒有暫停成功，請自己按「暫停」", fl_back: "原本的工單已繼續計時", fl_back_no: "原本的工單還在暫停，回來做的時候請按「繼續」", fl_qc_cnt: "今天巡檢表已填 {n} 筆", fl_qc_end: "要結束巡檢嗎？",
    fl_qc_zero: "今天的巡檢表還沒填。", fl_qc_left: "這 {n} 張紅單還沒填進巡檢表：", fl_qc_stay: "先不結束", fl_qc_endgo: "結束巡檢",
    fl_insp_today: "今天巡檢累計 {t}", fl_insp_none: "今天還沒巡檢", fl_insp_ok: "開始巡檢，計時中", fl_insp_done: "巡檢結束，這次 {t}",
    fl_red_open: "🟥 開紅單", fl_red_form: "開紅單", fl_red_wo: "工單號碼", fl_red_time: "抽檢日期時間",
    fl_red_who: "被開單的人", fl_red_desc: "缺失說明", fl_red_desc_ph: "一句話，讓對方知道錯在哪",
    fl_red_send: "開單", fl_red_sent: "已開紅單給 {n}，對方首頁會馬上跳出", fl_red_need: "請填：{f}",
    fl_red_worked: "做過這張單的人", fl_red_all: "全部人員", fl_red_pick: "請選擇",
    fl_red_mine_today: "我今天開的紅單", fl_red_void: "撤銷", fl_red_void_q: "確定撤銷這張紅單？（開錯人／開錯單才撤銷）",
    fl_red_voided: "已撤銷", fl_red_ackd: "對方已確認", fl_red_wait: "對方未確認", fl_red_cnt: "今天開了 {n} 張",
    fl_e_open: "你已經有一筆異常在計時，請先按「異常結束」", fl_e_forbid: "沒有權限做這個動作",
    fl_close_btn: "🔒 這站已報工完畢，關閉這一站", fl_closed: "🔒 這一站已關閉", fl_closed_by: "{n} 於 {d} 關閉",
    fl_reopen: "重新打開", fl_close_q: "確定關閉「{s}」？關閉後首頁、指派清單不再列這一站（只有主管可以再打開）。",
    fl_close_ok: "已關閉這一站", fl_reopen_ok: "已重新打開", fl_close_note: "備註（選填）",
    fl_start_closed_q: "「{s}」這一站已經關閉了（已報工完畢）。確定還要再報工嗎？",
    fl_confirm: "確定", fl_cancel: "取消", fl_close: "關閉", fl_red_how: "要開紅單：先按「開始巡檢」，巡檢中發現異常再開。",
    fl_k_qc: "品檢不確實", fl_k_scrap: "製作報廢", fl_k_report: "報工不確實", fl_k_work: "作業缺失", fl_red_kind: "紅單類型",
    fl_red_sys: "系統自動開單", fl_red_mine: "我的紅單", fl_red_none: "沒有紅單",
    fl_ap_btn: "我要申訴", fl_ap_title: "紅單申訴", fl_ap_why: "申訴原因", fl_ap_note: "說明（選填）", fl_ap_send: "送出申訴",
    fl_ap_sent: "申訴已送出，等主管審核", fl_ap_until: "{d} 前可申訴", fl_ap_over: "已超過申訴期限", fl_ap_pending: "申訴中",
    fl_ap_ok: "申訴通過，已撤銷", fl_ap_keep: "紅單保留", fl_ap_no: "申訴不通過", fl_ap_reply: "主管回覆：{r}",
    fl_why_leave: "當天請假／提早下班", fl_why_notme: "原因不在我（材料、前一站、機台）", fl_why_wrong: "紀錄有誤（已申請更正或補登）", fl_why_did: "我有照規定做", fl_why_other: "其他",
    fl_rv_btn: "🟥 紅單申訴待審 {n} 件", fl_rv_title: "紅單申訴審核", fl_rv_ok: "通過（撤銷紅單）", fl_rv_no: "不通過", fl_rv_ph: "回覆（不通過時必填）", fl_rv_need: "不通過請填原因", fl_rv_none: "沒有待審的申訴",
    fl_d_forgot: "忘記按結束", fl_d_lunch: "午休沒按暫停", fl_d_dinner: "晚餐沒按暫停", fl_d_absent: "整天沒有報工", fl_d_tiny: "只報 0–3 分鐘 {n} 筆",
    fl_d_late: "超過 21:00 才按結束", fl_d_short: "當天只報 {h} 小時（不足 7 小時）", fl_d_scrap: "報廢 {n}（完成 {q}）", fl_d_selfcheck: "前一站沒做自主檢（下一站「{s}」開工時回報）",
    fl_x_day: "當天報工 {n} 筆・有報工 {h} 小時（扣午休、晚餐）", fl_x_job: "相關報工", fl_x_none: "當天沒有任何報工", fl_x_nojob: "找不到相關報工", fl_x_err: "明細讀取失敗，請關閉後再開一次",
    fl_x_gap: "沒報工 {a}–{b}（{m} 分鐘）", fl_x_min: "{m} 分鐘", fl_x_qty: "完成 {q}・報廢 {s}", fl_x_pause: "暫停 {m} 分", fl_x_abn: "異常：{c}　{a} → {b}（{m} 分）", fl_x_note: "備註：{n}", fl_x_work: "內容：{n}",
    fl_x_running: "進行中", fl_x_void: "已作廢", fl_x_batch: "合併報工", fl_x_tiny: "0–3 分", fl_x_late: "超過 21:00", fl_x_scrap: "有報廢",
    fl_x_all: "看整天（{n} 筆）", fl_x_w_tiny: "{n} 筆只做 0–3 分鐘（其中 {z} 筆完成 0）", fl_x_w_redo: "其中 {n} 筆後來同一張單有重做",
    fl_x_w_short: "只報 {h} 小時，還差 {m} 分鐘才滿 7 小時", fl_x_w_after: "{a} 之後沒有任何報工", fl_x_w_gap: "最長的空檔：{a}–{b}（{m} 分鐘）沒報工",
    fl_x_after: "{a} 之後沒有任何報工", fl_x_redo: "↳ 後來又做：{a}–{b}，完成 {q}",
    fl_x_ap: "同一天他也送了異常申訴", fl_x_ap_first: "建議先到「申訴處理」審這件，再回來審紅單",
  });
  Object.assign(window.I18N.vi, {
    fl_hm: "{h} giờ {m} phút", fl_m: "{m} phút",
    fl_red_title: "Phiếu đỏ", fl_red_new: "Bạn nhận được một phiếu đỏ", fl_red_by: "Người lập: {n}", fl_red_at: "Kiểm lúc {d}",
    fl_red_ack: "Tôi đã biết", fl_red_acked: "Đã xác nhận, hãy cải thiện", fl_red_more: "Còn {n} phiếu",
    fl_abn_title: "Tính giờ bất thường", fl_abn_hint: "Gặp lỗi chất lượng, chen đơn, hỏng máy… bấm «Bắt đầu bất thường»: công việc đang làm sẽ tự tạm dừng (không tính giờ sản xuất), giờ bất thường tính riêng.",
    fl_abn_start: "⚠ Bắt đầu bất thường", fl_abn_end: "Kết thúc bất thường", fl_abn_now: "Đang bất thường", fl_abn_pick: "Chọn loại bất thường",
    fl_abn_wo: "Lệnh SX liên quan (bắt buộc)", fl_abn_note: "Ghi chú (bắt buộc)", fl_abn_wo_req: "Hãy nhập lệnh SX liên quan", fl_abn_note_req: "Hãy ghi rõ bất thường gì", fl_abn_go: "Bắt đầu tính giờ",
    fl_abn_started: "Bắt đầu tính giờ bất thường, công việc đang làm đã tạm dừng", fl_abn_ended: "Bất thường {m}, công việc đã tự tiếp tục",
    fl_abn_paused: "Đã tạm dừng {n} công việc",
    fl_abn_pause: "⏸ Tạm dừng", fl_abn_resume: "▶ Tiếp tục bất thường", fl_abn_held: "Bất thường đang tạm dừng", fl_abn_why: "Vì sao tạm dừng?", fl_abn_held_hint: "Thời gian tạm dừng không tính. Quay lại nhớ bấm «Tiếp tục bất thường».",
    fl_abn_p_meal: "Ăn cơm / nghỉ", fl_abn_p_off: "Tan ca", fl_abn_p_meet: "Họp / đi hỗ trợ", fl_abn_p_other: "Khác", fl_abn_p_text: "Hãy ghi lý do", fl_abn_resumed: "Tiếp tục tính giờ bất thường", fl_abn_end_q: "Đã xử lý xong chưa? Bấm xác nhận, công việc vừa tạm dừng sẽ tự tiếp tục.",
    fl_c_quality: "Lỗi chất lượng", fl_c_insert: "Chen đơn", fl_c_break: "Hỏng máy", fl_c_material: "Chờ vật liệu", fl_c_drawing: "Chờ bản vẽ / xác nhận", fl_c_other: "Khác",
    fl_insp_title: "Tuần tra kiểm tra", fl_insp_start: "▶ Bắt đầu tuần tra", fl_insp_end: "■ Kết thúc tuần tra", fl_insp_now: "Đang tuần tra",
    fl_insp_batch: "Đang tuần tra trong báo công gộp (kết thúc ở đó)", fl_my_red: "Phiếu đỏ của tôi: tháng này {m}・tổng {n}", fl_red_cnt_m: "tháng này {n}",
    fl_insp_quick: "🔍 Tuần tra (không cần số lệnh)",
    fl_qc_go: "Điền bảng tuần tra", fl_hold: "Bắt đầu tuần tra, lệnh đang làm đã tạm dừng", fl_hold_mate: "Báo công gộp có đồng nghiệp cùng làm nên không tự tạm dừng", fl_hold_err: "Chưa tạm dừng được lệnh đang làm, hãy tự bấm Tạm dừng", fl_back: "Lệnh ban đầu đã tiếp tục tính giờ", fl_back_no: "Lệnh ban đầu vẫn đang tạm dừng, khi làm lại hãy bấm Tiếp tục", fl_qc_cnt: "Hôm nay đã ghi {n} dòng trong bảng tuần tra", fl_qc_end: "Kết thúc tuần tra?",
    fl_qc_zero: "Hôm nay chưa điền bảng tuần tra.", fl_qc_left: "{n} phiếu đỏ chưa ghi vào bảng tuần tra:", fl_qc_stay: "Chưa kết thúc", fl_qc_endgo: "Kết thúc tuần tra",
    fl_insp_today: "Hôm nay đã tuần tra {t}", fl_insp_none: "Hôm nay chưa tuần tra", fl_insp_ok: "Bắt đầu tuần tra, đang tính giờ", fl_insp_done: "Kết thúc tuần tra, lần này {t}",
    fl_red_open: "🟥 Lập phiếu đỏ", fl_red_form: "Lập phiếu đỏ", fl_red_wo: "Số lệnh SX", fl_red_time: "Ngày giờ kiểm",
    fl_red_who: "Người bị lập phiếu", fl_red_desc: "Mô tả lỗi", fl_red_desc_ph: "Một câu, cho người đó biết sai ở đâu",
    fl_red_send: "Lập phiếu", fl_red_sent: "Đã lập phiếu đỏ cho {n}", fl_red_need: "Hãy điền: {f}",
    fl_red_worked: "Người đã làm lệnh này", fl_red_all: "Tất cả nhân viên", fl_red_pick: "Chọn",
    fl_red_mine_today: "Phiếu đỏ tôi lập hôm nay", fl_red_void: "Hủy", fl_red_void_q: "Hủy phiếu đỏ này?",
    fl_red_voided: "Đã hủy", fl_red_ackd: "Đã xác nhận", fl_red_wait: "Chưa xác nhận", fl_red_cnt: "Hôm nay lập {n} phiếu",
    fl_e_open: "Bạn đang có một bất thường đang tính giờ, hãy kết thúc trước", fl_e_forbid: "Không có quyền",
    fl_close_btn: "🔒 Công đoạn này đã báo xong, đóng lại", fl_closed: "🔒 Công đoạn đã đóng", fl_closed_by: "{n} đóng lúc {d}",
    fl_reopen: "Mở lại", fl_close_q: "Đóng «{s}»? Sau khi đóng sẽ không hiện ở trang chủ / danh sách giao việc.",
    fl_close_ok: "Đã đóng công đoạn", fl_reopen_ok: "Đã mở lại", fl_close_note: "Ghi chú (không bắt buộc)",
    fl_start_closed_q: "Công đoạn «{s}» đã đóng (đã báo xong). Vẫn muốn báo công tiếp?",
    fl_confirm: "Xác nhận", fl_cancel: "Hủy", fl_close: "Đóng", fl_red_how: "Muốn lập phiếu đỏ: bấm «Bắt đầu tuần tra» trước, thấy bất thường mới lập.",
    fl_k_qc: "Kiểm tra chưa đúng", fl_k_scrap: "Có hàng phế", fl_k_report: "Báo công chưa đúng", fl_k_work: "Lỗi thao tác", fl_red_kind: "Loại phiếu đỏ",
    fl_red_sys: "Hệ thống tự lập", fl_red_mine: "Phiếu đỏ của tôi", fl_red_none: "Không có phiếu đỏ",
    fl_ap_btn: "Tôi muốn khiếu nại", fl_ap_title: "Khiếu nại phiếu đỏ", fl_ap_why: "Lý do", fl_ap_note: "Giải thích (không bắt buộc)", fl_ap_send: "Gửi khiếu nại",
    fl_ap_sent: "Đã gửi, chờ chủ quản duyệt", fl_ap_until: "Khiếu nại trước {d}", fl_ap_over: "Đã quá hạn khiếu nại", fl_ap_pending: "Đang khiếu nại",
    fl_ap_ok: "Được chấp nhận, đã hủy phiếu", fl_ap_keep: "Giữ phiếu đỏ", fl_ap_no: "Không được chấp nhận", fl_ap_reply: "Chủ quản trả lời: {r}",
    fl_why_leave: "Hôm đó nghỉ phép / về sớm", fl_why_notme: "Không phải lỗi của tôi (vật liệu, công đoạn trước, máy)", fl_why_wrong: "Ghi nhận sai (đã xin sửa / bổ sung)", fl_why_did: "Tôi đã làm đúng quy định", fl_why_other: "Khác",
    fl_rv_btn: "🟥 Khiếu nại chờ duyệt: {n}", fl_rv_title: "Duyệt khiếu nại phiếu đỏ", fl_rv_ok: "Chấp nhận (hủy phiếu)", fl_rv_no: "Không chấp nhận", fl_rv_ph: "Trả lời (bắt buộc nếu không chấp nhận)", fl_rv_need: "Hãy ghi lý do", fl_rv_none: "Không có khiếu nại",
    fl_d_forgot: "Quên bấm kết thúc", fl_d_lunch: "Không tạm dừng giờ nghỉ trưa", fl_d_dinner: "Không tạm dừng giờ ăn tối", fl_d_absent: "Cả ngày không báo công", fl_d_tiny: "Báo công 0–3 phút: {n} lần",
    fl_d_late: "Bấm kết thúc sau 21:00", fl_d_short: "Cả ngày chỉ báo {h} giờ (chưa đủ 7 giờ)", fl_d_scrap: "Phế {n} (hoàn thành {q})", fl_d_selfcheck: "Công đoạn trước không tự kiểm (công đoạn sau «{s}» báo)",
    fl_x_day: "Báo công trong ngày: {n} lần・có báo công {h} giờ (đã trừ nghỉ trưa, ăn tối)", fl_x_job: "Báo công liên quan", fl_x_none: "Cả ngày không có báo công", fl_x_nojob: "Không tìm thấy báo công liên quan", fl_x_err: "Không tải được chi tiết, hãy đóng rồi mở lại",
    fl_x_gap: "Không báo công {a}–{b} ({m} phút)", fl_x_min: "{m} phút", fl_x_qty: "Hoàn thành {q}・phế {s}", fl_x_pause: "tạm dừng {m} phút", fl_x_abn: "Bất thường: {c}　{a} → {b} ({m} phút)", fl_x_note: "Ghi chú: {n}", fl_x_work: "Nội dung: {n}",
    fl_x_running: "đang làm", fl_x_void: "đã hủy", fl_x_batch: "báo công gộp", fl_x_tiny: "0–3 phút", fl_x_late: "sau 21:00", fl_x_scrap: "có phế",
    fl_x_all: "Xem cả ngày ({n} lần)", fl_x_w_tiny: "{n} lần chỉ làm 0–3 phút ({z} lần hoàn thành 0)", fl_x_w_redo: "{n} lần sau đó có làm lại cùng lệnh",
    fl_x_w_short: "Chỉ báo {h} giờ, còn thiếu {m} phút mới đủ 7 giờ", fl_x_w_after: "Sau {a} không có báo công nào", fl_x_w_gap: "Khoảng trống dài nhất: {a}–{b} ({m} phút) không báo công",
    fl_x_after: "Sau {a} không có báo công nào", fl_x_redo: "↳ Làm lại: {a}–{b}, hoàn thành {q}",
    fl_x_ap: "Cùng ngày người này cũng gửi khiếu nại bất thường", fl_x_ap_first: "Nên duyệt ở «Xử lý khiếu nại» trước, rồi quay lại",
  });

  F.CATS = [
    { code: "品質異常", k: "fl_c_quality" }, { code: "插單", k: "fl_c_insert" }, { code: "設備故障", k: "fl_c_break" },
    { code: "待料", k: "fl_c_material" }, { code: "等圖面", k: "fl_c_drawing" }, { code: "其他", k: "fl_c_other" },
  ];
  F.INSP = "巡檢";       // 巡檢報工：工單號碼、站別都寫「巡檢」
  F.isInsp = (j) => !!j && j.station === F.INSP && j.work_order_no === F.INSP;

  // ---------- 紅單類型、內容、申訴期限（v133） ----------
  const KIND = { "品檢不確實": "fl_k_qc", "製作報廢": "fl_k_scrap", "報工不確實": "fl_k_report", "作業缺失": "fl_k_work" };
  F.kindName = (r) => t(KIND[r.kind] || "fl_k_qc");
  // 自動開的單有代碼 → 依介面語言顯示；手動開的單照原文
  F.desc = (r) => (Array.isArray(r.codes) && r.codes.length
    ? r.codes.map((c) => t("fl_d_" + c.c, c) + (c.wo ? `（${c.wo}）` : "")).join("、") : r.description);
  // 開單後 3 個上班日
  F.deadline = (r) => { const d = new Date(r.created_at); d.setHours(0, 0, 0, 0); let n = 0; while (n < 3) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n++; } return d; };
  F.canAppeal = (r) => F.v133 && App.ME && r.target_id === App.ME.id && !r.void_at && !r.appeal_at && dayStart() <= F.deadline(r);

  // ---------- 小視窗 ----------
  F.modal = function (html, wide) {
    let m = document.getElementById("flModal");
    if (m) m.classList.remove("fl-red-modal");
    if (!m) { m = document.createElement("div"); m.id = "flModal"; m.className = "modal hide"; m.innerHTML = `<div class="modal-card"></div>`; document.body.appendChild(m); }
    const c = m.querySelector(".modal-card");
    c.style.maxWidth = wide ? "560px" : "";
    c.innerHTML = html;
    m.classList.remove("hide");
    return c;
  };
  F.close = () => { const m = document.getElementById("flModal"); if (m) m.classList.add("hide"); };
  F.confirm = (msg, danger) => new Promise((res) => {
    const c = F.modal(`<p style="margin:0 0 16px;font-size:17px">${esc(msg)}</p>
      <div class="row"><button class="btn ghost grow" data-x="0">${t("fl_cancel")}</button>
      <button class="btn ${danger ? "danger" : "primary"} grow" data-x="1">${t("fl_confirm")}</button></div>`);
    c.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => { F.close(); res(b.dataset.x === "1"); }));
  });

  // ============================================================
  //  啟動（登入後）／停止（登出）
  // ============================================================
  F.start = async function () {
    F.stop();
    if (!App.ME || !window.sb) return;
    const r = await sb.from("work_abnormals").select("*").eq("employee_id", App.ME.id).is("ended_at", null).maybeSingle();
    F.ready = !r.error;                          // 表不存在＝資料庫還沒升級 → 全部不顯示
    if (!F.ready) return;
    F.abn = r.data || null;
    const ar = await sb.rpc("red_auto_run");          // 資料庫有 v133 才有；順便觸發「報工不確實」開單
    F.v133 = !ar.error;
    const m = await sb.from("qc_members").select("is_inspector").eq("employee_id", App.ME.id).maybeSingle();
    F.insp = !!(m.data && m.data.is_inspector);
    F.canRed = F.insp || isBoss();          // 開紅單：主管＋巡檢員（組長不行）
    F.canInsp = F.canRed;                   // 巡檢卡：巡檢員＋主管（紅單要在巡檢中才開得了）
    await Promise.all([F.loadReds(false), F.loadInsp()]);
    // 紅單即時推送：有人開給我就馬上跳。推送斷掉時才定時補查，接回來的那一刻也補查一次
    try {
      if (sb.channel) {
        F.ch = sb.channel("red-" + App.ME.id)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "red_tickets", filter: "target_id=eq." + App.ME.id }, () => F.loadReds(true))
          .subscribe((s) => { const was = F.live; F.live = s === "SUBSCRIBED"; if (F.live && was === false && F.ready && App.ME) F.loadReds(true); });
      }
    } catch (_) { F.ch = null; }
    F.poll = F.poll || Poll.make(() => F.loadReds(true), () => F.ready && !F.live, true);      // 紅單不分時段
    F.poll.at = Date.now(); F.poll.start();
    if (!F._vis) {
      F._vis = true;
      document.addEventListener("visibilitychange", () => { if (!document.hidden && F.ready && App.ME && Date.now() - F._redAt > 30000) F.loadReds(true); });      // 切來切去，30 秒內不重查
    }
    F.timer = setInterval(F.tick, 1000);
    F.repaint();
  };

  // 換頁進首頁／報工頁時：重抓自己的異常、巡檢、紅單（主管可能替你結束了異常）
  F.refresh = async function () {
    if (!F.ready || !App.ME) return;
    const r = await sb.from("work_abnormals").select("*").eq("employee_id", App.ME.id).is("ended_at", null).maybeSingle();
    if (!r.error) F.abn = r.data || null;
    await Promise.all([F.loadInsp(), F.loadReds(true)]);
    F.repaint();
  };

  F.stop = function () {
    if (F.poll) F.poll.stop();
    clearInterval(F.timer); F.timer = null;
    try { if (F.ch && sb.removeChannel) sb.removeChannel(F.ch); } catch (_) {}
    F.ch = null; F.live = undefined; F.ready = false; F.abn = null; F._abnKey = ""; F._myRedToday = 0; F.myRed = null; F.canInsp = F.canRed = F.insp = false; F.reds = []; F.inspJobs = []; F._seen = null;
    ["homeFloor", "homeInsp", "homeAbn"].forEach((id) => { const el = document.getElementById(id); if (el) el.innerHTML = ""; });
  };

  // ============================================================
  //  資料
  // ============================================================
  F.loadReds = async function (notify) {
    if (!App.ME) return;
    F._redAt = Date.now();
    const { data, error } = await sb.from("red_tickets").select("*")
      .eq("target_id", App.ME.id).is("ack_at", null).is("void_at", null).order("created_at", { ascending: false });
    if (error) return;
    const list = data || [];
    // 開單人姓名
    const ids = [...new Set(list.map((r) => r.issued_by).filter(Boolean))];
    if (ids.length) {
      const { data: es } = await sb.from("employees").select("id,name").in("id", ids);
      const nm = {}; (es || []).forEach((e) => (nm[e.id] = e.name));
      list.forEach((r) => (r._by = nm[r.issued_by] || ""));
    }
    const before = F._seen || new Set();
    // 有 v133：登入時有沒看過的紅單也跳出來
    const fresh = F._seen ? (notify ? list.filter((r) => !before.has(String(r.id))) : []) : (F.v133 ? list : []);
    F._seen = new Set(list.map((r) => String(r.id)));
    F.reds = list;
    F.repaint();
    if (fresh.length) F.popRed(fresh[0], list.length);
  };

  F.loadInsp = async function () {
    if (!App.ME) return;
    if (F.canRed) {      // 今天我開了幾張紅單
      const { data: rs } = await sb.from("red_tickets").select("id,void_at").eq("issued_by", App.ME.id).gte("created_at", dayStart().toISOString());
      F._myRedToday = (rs || []).filter((r) => !r.void_at).length;
    }
    // 我累積幾張紅單（本月／全部，撤銷的不算）
    const { data: all } = await sb.from("red_tickets").select("*").eq("target_id", App.ME.id);
    const mr = (all || []).filter((r) => !r.void_at);
    const ms = monthStart().getTime();
    F.myRed = { month: mr.filter((r) => new Date(r.created_at).getTime() >= ms).length, total: mr.length, all: (all || []).length };
    F.pendingAp = 0;
    if (F.v133 && isBoss()) F.pendingAp = (await F.loadPending()).length;
    if (!F.canInsp) { F.inspJobs = []; return; }
    const { data } = await sb.from("jobs").select("id,status,start_at,paused_at,paused_minutes,work_minutes,station,work_order_no,batch_id")
      .eq("employee_id", App.ME.id).eq("station", F.INSP).gte("start_at", dayStart().toISOString());
    F.inspJobs = (data || []).filter((j) => j.status !== "void");
  };
  // 單張的巡檢（可以在這裡按結束）；合併報工裡的巡檢要到合併報工那邊結束
  F.inspOpen = () => F.inspJobs.find((j) => (j.status === "running" || j.status === "paused") && F.isInsp(j) && !j.batch_id) || null;
  F.inspBatch = () => F.inspJobs.find((j) => (j.status === "running" || j.status === "paused") && j.batch_id) || null;
  F.jobMs = (j, now) => {
    if (j.status === "done") return Number(j.work_minutes || 0) * 60000;
    const open = j.status === "paused" && j.paused_at ? now - new Date(j.paused_at).getTime() : 0;
    return now - new Date(j.start_at).getTime() - Number(j.paused_minutes || 0) * 60000 - open;
  };
  F.inspTodayMs = (now) => F.inspJobs.reduce((s, j) => s + Math.max(0, F.jobMs(j, now)), 0);

  // ============================================================
  //  畫面：紅單在頁面最上面；巡檢在「開始報工」裡；異常在「我手上的工單」最上面
  // ============================================================
  F.repaint = function () {
    const on = F.ready && !!App.ME;
    [["homeFloor", F.html], ["homeInsp", F.inspHtml], ["homeAbn", F.abnBox]].forEach(([id, fn]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = on ? fn() : "";
      F.bind(el);
    });
    // 異常開始／結束：下面工單卡的說明也要跟著換
    const key = F.abn ? String(F.abn.id) : "";
    if (on && F._abnKey !== key) { F._abnKey = key; Report.renderRunning(); if (window.Batch) Batch.drawOpen(); Home.place(); }
    F.tick();
  };

  // 巡檢（巡檢員＋主管）：員工要巡檢中才能開紅單，主管隨時可以
  F.inspActive = () => !!(F.canInsp && (F.inspOpen() || F.inspBatch()));
  F.inspHtml = function () {
    if (!F.canInsp) return "";
    const open = F.inspOpen(), inB = !open && F.inspBatch();
    const today = `<small data-fl-insp-today></small>`;
    return (open ? `<button type="button" class="hb-in on" data-act="insp-end"><span>■ ${t("hb_insp_end")}</span><b data-fl-insp></b></button>`
      : inB ? `<div class="hb-in on"><span>${t("fl_insp_batch")}</span></div>`
      : `<button type="button" class="hb-in" data-act="insp-start"><span>${t("hb_insp")}</span>${today}</button>`)
      + ((open || inB) && !F.canQc() || (!open && !inB && F.v133 && isBoss()) ? `<button type="button" class="hb-in red" data-act="red-new">${t("hb_red")}</button>` : "")
      + ((open || inB) && F.canQc() ? `<button type="button" class="hb-in qc" data-act="qc-go"><span>${t("fl_qc_go")}</span></button>` : "");
  };

  // 異常計時：平常一整條紅色「異常開始」；異常中是紅框＋閃動的「異常結束」
  F.abnBox = function () {
    const a = F.abn;
    if (!a) return `<button type="button" class="ab-go" data-act="abn-start" title="${esc(t("fl_abn_hint"))}">⚠ ${t("hb_abn_start")}</button>`;
    // 資料庫有 v139 才有 paused_at 欄位；沒有就不顯示暫停鈕
    const canPause = "paused_at" in a, held = !!a.paused_at, tm = `<span data-fl-abn></span>`;
    return `<div class="ab-t"><b>${held ? "⏸ " + t("fl_abn_held") : "⚠ " + t("fl_abn_now")}：${esc(F.catName(a.category))}</b>　${esc(a.work_order_no || "")}${a.note ? `<br>${esc(a.note)}` : ""}${held ? `<br>${esc(a.pause_reason || "")}　${t("fl_abn_held_hint")}` : ""}</div>
      <div class="ab-r">${held ? `<button type="button" class="ab-go" data-act="abn-resume">${t("fl_abn_resume")}　${tm}</button><button type="button" class="btn" data-act="abn-end">■ ${t("fl_abn_end")}</button>`
      : `<button type="button" class="ab-go on" data-act="abn-end">■ ${t("fl_abn_end")}　${tm}</button>${canPause ? `<button type="button" class="btn" data-act="abn-pause">${t("fl_abn_pause")}</button>` : ""}`}</div>`;
  };

  F.html = function () {
    let h = F.reds.map((r) => `
        <div class="fl-red" data-red="${esc(r.id)}">
          <div class="fl-red-h"><span class="fl-red-tag">🟥 ${F.v133 ? F.kindName(r) : t("fl_red_title")}</span><b>${esc(r.work_order_no)}</b>${r.station ? `<span class="fl-red-st">${esc(stName(r.station))}</span>` : ""}</div>
          <div class="fl-red-d">${esc(F.desc(r))}</div>
          <div class="fl-red-s">${t("fl_red_at", { d: when(r.inspected_at) })}　·　${r._by ? esc(t("fl_red_by", { n: r._by })) : t("fl_red_sys")}</div>
          <button class="btn fl-red-btn" data-act="ack" data-id="${esc(r.id)}">✓ ${t("fl_red_ack")}</button>
          ${F.canAppeal(r) ? `<button class="btn fl-red-btn" data-act="appeal" data-id="${esc(r.id)}">${t("fl_ap_btn")}</button>
          <div class="fl-red-s">${t("fl_ap_until", { d: F.deadline(r).getMonth() + 1 + "/" + F.deadline(r).getDate() })}</div>` : ""}
        </div>`).join("");
    // 我累積的紅單張數（有被開過才顯示）、今天我開了幾張
    if (F.myRed && (F.myRed.total || F.myRed.all)) h += F.v133
      ? `<div class="fl-mycnt"><a href="#" data-act="red-list" style="color:inherit">🟥 ${t("fl_my_red", { m: F.myRed.month, n: F.myRed.total })} ›</a></div>`
      : `<div class="fl-mycnt">🟥 ${t("fl_my_red", { m: F.myRed.month, n: F.myRed.total })}</div>`;
    if (F.canRed && F._myRedToday) h += `<div class="fl-mycnt"><a href="#" data-act="red-mine" style="color:inherit">${t("fl_red_cnt", { n: F._myRedToday })} ›</a></div>`;
    return h;
  };

  F.catName = (code) => { const c = F.CATS.find((x) => x.code === code); if (c) return t(c.k); return String(code || "").replace(/^其他：/, t("fl_c_other") + "："); };

  F.bind = function (el) {
    el.querySelectorAll("[data-act]").forEach((b) => {
      b.onclick = async (e) => {
        e.preventDefault();
        const act = b.dataset.act;
        if (b.disabled) return;
        b.disabled = true;
        try {
          if (act === "ack") await F.ack(b.dataset.id);
          else if (act === "insp-start") await F.startInsp();
          else if (act === "insp-end") { const j = F.inspOpen(); if (j) await F.endInsp(j.id); }
          else if (act === "red-new") F.openRedForm();
          else if (act === "qc-go") F.goQc();
          else if (act === "red-mine") F.openRedMine();
          else if (act === "red-list") await F.openRedList();
          else if (act === "red-review") { if (window.Appeal1 && (await Appeal1.ready())) App.go("appeals"); else await F.openReview(); }
          else if (act === "appeal") await F.openAppeal(b.dataset.id);
          else if (act === "abn-start") F.openAbn();
          else if (act === "abn-end") await F.endAbn();
          else if (act === "abn-pause") F.pauseAbn();
          else if (act === "abn-resume") await F.resumeAbn();
        } finally { b.disabled = false; }
      };
    });
  };

  F.tick = function () {
    if (!F.ready) return;
    const now = Date.now();
    document.querySelectorAll("[data-fl-abn]").forEach((el) => { if (F.abn) el.textContent = hms((F.abn.paused_at ? new Date(F.abn.paused_at).getTime() : now) - new Date(F.abn.started_at).getTime() - Number(F.abn.paused_minutes || 0) * 60000); });
    const open = F.inspOpen();
    document.querySelectorAll("[data-fl-insp]").forEach((el) => { if (open) el.textContent = hms(F.jobMs(open, now)); });
    const tot = F.inspTodayMs(now);
    document.querySelectorAll("[data-fl-insp-today]").forEach((el) => {
      el.textContent = tot > 0 ? t("fl_insp_today", { t: hm(tot / 60000) }) : "";
    });
  };

  // 合併報工有開（資料庫有升級、畫面已畫出來）
  F.batchOn = () => !!(window.Batch && Batch.boot && Batch.boot.enabled && document.getElementById("btForm"));

  // 報工或批次狀態變了 → 重新整理報工頁上的清單
  F.refreshLists = async function () {
    if (App.activeView !== "home") return;
    await Report.loadRunning();
    if (F.batchOn()) { try { await Batch.load(); } catch (_) {} }
    Home.refreshIfActive();
  };

  // ============================================================
  //  ① 巡檢計時
  // ============================================================
  F.startInsp = async function () {
    const { error } = await sb.rpc("start_job", { p_work_order_no: F.INSP, p_station: F.INSP, p_machine: null });
    if (error) return toast(errMsg(error), "err");
    const h = await F.holdJobs().catch(() => ({ bad: 1 }));
    toast(h.bad ? t("fl_hold_err") : h.mate ? t("fl_insp_ok") + "。" + t("fl_hold_mate") : t(h.n ? "fl_hold" : "fl_insp_ok"), h.bad ? "err" : "ok");
    await F.loadInsp(); F.repaint();
    if (F.canQc()) return F.goQc();
    F.refreshLists();
  };

  // 開始巡檢：自己還在計時的工單先暫停，原因記「巡檢」。
  // 合併報工有同事一起做的不動（會把同事的時間也停掉）；委外外出的也不動
  const HELD = "inspHeld";
  F.holdJobs = async function () {
    const r = { n: 0, bad: 0, mate: 0 }, held = { u: App.ME.id, at: Date.now(), jobs: [], batches: [] };
    const { data, error } = await sb.from("jobs").select("id,work_order_no,station,batch_id,job_kind").eq("employee_id", App.ME.id).eq("status", "running");
    if (error) throw error;
    for (const j of (data || []).filter((x) => !x.batch_id && !F.isInsp(x) && !/^os_/.test(x.job_kind || ""))) {
      if ((await sb.rpc("pause_job", { p_job_id: j.id })).error) { r.bad++; continue; }
      r.n++; held.jobs.push(j.id);
      try { await sb.rpc("log_pause_reason", { p_job_id: j.id, p_reason: F.INSP }); } catch (_) { /* 原因沒記到不影響暫停 */ }
    }
    if ((data || []).some((x) => x.batch_id)) {
      const o = await sb.rpc("batch_my_open");
      if (o.error) r.bad++;
      for (const b of ((o.data || {}).batches || []).filter((x) => x.status === "running" && !x.trip && x.station !== F.INSP)) {
        if ((b.members || []).filter((m) => !m.left_at).length > 1) { r.mate++; continue; }
        if ((await sb.rpc("batch_pause", { p_batch: b.id, p_reason: F.INSP })).error) r.bad++;
        else { r.n++; held.batches.push(b.id); }
      }
    }
    try { localStorage.setItem(HELD, JSON.stringify(held)); } catch (_) {}
    return r;
  };

  // 結束巡檢：因為巡檢暫停的工單自動繼續。休息時間（12–13 點）、17 點以後不自動繼續，免得人走了時間還在跑
  F.releaseJobs = async function (insp) {
    let held = null; try { held = JSON.parse(localStorage.getItem(HELD) || "null"); localStorage.removeItem(HELD); } catch (_) {}
    if (!held || held.u !== App.ME.id || held.at < new Date(insp.start_at).getTime() - 60000) held = { jobs: [], batches: [] };
    const { data } = await sb.from("jobs").select("id,batch_id,paused_at").eq("employee_id", App.ME.id).eq("status", "paused");
    const mine = (data || []).filter((j) => !j.batch_id), why = {};
    if (mine.length) {
      const { data: ps } = await sb.from("job_pauses").select("job_id,reason,created_at").in("job_id", mine.map((j) => j.id)).order("created_at", { ascending: true });
      (ps || []).forEach((x) => (why[x.job_id] = x.reason));
    }
    // 看最後一次的暫停原因：自己先按「巡檢」暫停的也算；中途改成別的原因就不動
    const from = new Date(insp.start_at).getTime() - 30 * 60000;
    const jobs = mine.filter((j) => (why[j.id] === F.INSP || (!why[j.id] && held.jobs.includes(j.id))) && new Date(j.paused_at).getTime() >= from).map((j) => j.id);
    const bs = held.batches.filter((id) => (data || []).some((j) => j.batch_id === id && new Date(j.paused_at).getTime() <= held.at + 60000));
    if (!jobs.length && !bs.length) return "";
    const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    if ((m >= 720 && m < 780) || m >= 1020 || (F.abn && !F.abn.paused_at)) return "fl_back_no";
    let bad = 0;
    for (const id of jobs) { sb.rpc("mark_pause_resumed", { p_job_id: id }).then(() => {}, () => {}); if ((await sb.rpc("resume_job", { p_job_id: id })).error) bad++; }
    for (const id of bs) if ((await sb.rpc("batch_resume", { p_batch: id })).error) bad++;
    return bad ? "fl_back_no" : "fl_back";
  };

  // ---------- 線上巡檢表（/QC）：帶過去填、結束前提醒 ----------
  F.canQc = () => !!(window.Poll && Poll.QC_ONLINE) && F.canInsp && App.can("b_qc");      // 紙本期間一律不出現（開關在 js/poll.js）
  // 到巡檢表的填寫頁；有紅單就把工單、站別、時間、責任人、說明帶過去（放在這個分頁的暫存，不放網址）
  F.goQc = function (r) {
    const demo = !!window.__DEMO__;
    sessionStorage.setItem("qcBack", demo ? "/demo.html" : "/");
    if (r) {
      const d = new Date(r.inspected_at);
      sessionStorage.setItem("qcPrefill", JSON.stringify({ at: Date.now(), wo: r.work_order_no, st: r.station || "", who: r._who || "", desc: r.description || "",
        date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` }));
    } else sessionStorage.removeItem("qcPrefill");
    if (demo && window.__demoSave) window.__demoSave();
    location.href = demo ? "/QC/?demo=app#new" : "/QC#new";
  };
  // 今天我開的紅單，哪幾張還沒填進巡檢表；今天填了幾筆。讀不到就回 null（不擋任何事）
  F.qcCheck = async function () {
    if (!F.canQc()) return null;
    const day = (x) => { const d = new Date(x); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
    const today = day(Date.now()), from = day(Date.now() - 7 * 864e5);
    const [a, b, emps] = await Promise.all([
      sb.from("red_tickets").select("id,work_order_no,station,inspected_at,target_id,description,void_at").eq("issued_by", App.ME.id).gte("created_at", dayStart().toISOString()),
      sb.from("qc_inspections").select("id,insp_date,work_order,responsible,quality_result,behavior_result").eq("inspector", App.ME.name).gte("insp_date", from),
      F.loadEmps()]);
    if (a.error || b.error) return null;
    const key = (s) => String(s || "").trim().toUpperCase();
    const rows = (b.data || []).filter((x) => x.quality_result === "X" || x.behavior_result === "X");
    const reds = (a.data || []).filter((r) => !r.void_at).map((r) => ({ ...r, _who: (emps.find((e) => e.id === r.target_id) || {}).name || "" }));
    const used = new Set(), ok = new Set();
    // 一筆異常抵一張紅單：先找同工單同一個人，再找同工單
    [true, false].forEach((same) => reds.forEach((r) => {
      if (ok.has(r.id)) return;
      const hit = rows.find((x) => !used.has(x.id) && key(x.work_order) === key(r.work_order_no) && (x.insp_date === today || x.insp_date === day(r.inspected_at)) && (!same || key(x.responsible) === key(r._who)));
      if (hit) { used.add(hit.id); ok.add(r.id); }
    }));
    return { count: (b.data || []).filter((x) => x.insp_date === today).length, reds, left: reds.filter((r) => !ok.has(r.id)) };
  };
  // 結束巡檢前：一筆都沒填、或有紅單沒填 → 先提醒；只提醒，不擋
  F.askEnd = function (jobId, q) {
    const c = F.modal(`<h3>${t("fl_qc_end")}</h3>
      <p style="margin:0 0 10px">${t(q.count ? "fl_qc_cnt" : "fl_qc_zero", { n: q.count })}</p>
      ${q.left.length ? `<div class="fl-sub" style="margin-bottom:6px">${t("fl_qc_left", { n: q.left.length })}</div>` + q.left.map((r, i) => `
        <div class="fl-mine"><div><b>${esc(r.work_order_no)}</b>　${esc(r._who)}</div><div class="fl-sub">${esc(r.description)}</div>
        <div class="fl-row"><button class="btn small" data-qc="${i}">${t("fl_qc_go")}</button></div></div>`).join("")
        : `<button class="btn" style="width:100%" data-qc="-1">${t("fl_qc_go")}</button>`}
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" data-x="0">${t("fl_qc_stay")}</button><button class="btn primary grow" data-x="1">${t("fl_qc_endgo")}</button></div>`);
    c.querySelectorAll("[data-qc]").forEach((b) => (b.onclick = () => F.goQc(q.left[+b.dataset.qc])));
    c.querySelector('[data-x="0"]').onclick = F.close;
    c.querySelector('[data-x="1"]').onclick = (e) => { e.target.disabled = true; F.close(); F.endInsp(jobId, true); };
  };

  F.endInsp = async function (jobId, sure) {
    if (!sure && F.canQc()) {
      // 最多等 4 秒；網路慢或讀不到就照舊直接結束
      const q = await Promise.race([F.qcCheck().catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))]);
      if (q && (!q.count || q.left.length)) return F.askEnd(jobId, q);
    }
    const { data, error } = await sb.rpc("end_job", { p_job_id: jobId, p_qty: 0, p_scrap: 0, p_note: null, p_work_content: F.INSP });
    if (error) return toast(errMsg(error), "err");
    await F.loadInsp();
    const j = F.inspJobs.find((x) => x.id === jobId);
    const back = j ? await F.releaseJobs(j).catch(() => "fl_back_no") : "";
    toast(t("fl_insp_done", { t: hm(j ? Number(j.work_minutes || 0) : 0) }) + (back ? "。" + t(back) : ""), "ok");
    F.repaint(); F.refreshLists();
    return data;
  };

  // ============================================================
  //  ② 異常計時
  // ============================================================
  F.openAbn = function () {
    let cat = null;
    const mine = ((window.Report && Report.jobs) || []).filter((j) => !F.isInsp(j)).map((j) => j.work_order_no);
    const chips = [...new Set(mine)].slice(0, 6);
    const c = F.modal(`
      <h3>⚠ ${t("fl_abn_title")}</h3>
      <p class="muted" style="font-size:14px;margin:0 0 10px">${t("fl_abn_hint")}</p>
      <label>${t("fl_abn_pick")}</label>
      <div class="pause-reasons fl-cats">${F.CATS.map((x) => `<button type="button" class="btn ghost pause-r" data-c="${esc(x.code)}">${t(x.k)}</button>`).join("")}</div>
      <label>${t("fl_abn_wo")}</label>
      <input id="flAbnWo" autocomplete="off">
      ${chips.length ? `<div class="fl-chips">${chips.map((w) => `<button type="button" class="fl-chip" data-w="${esc(w)}">${esc(w)}</button>`).join("")}</div>` : ""}
      <label>${t("fl_abn_note")}</label>
      <input id="flAbnNote" autocomplete="off">
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flAbnCancel">${t("fl_cancel")}</button>
        <button class="btn danger grow" id="flAbnGo">${t("fl_abn_go")}</button></div>`, true);
    c.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
      cat = b.dataset.c;
      c.querySelectorAll("[data-c]").forEach((x) => x.classList.toggle("sel", x === b));
      if (cat === "其他") c.querySelector("#flAbnNote").focus();
    }));
    c.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => { c.querySelector("#flAbnWo").value = b.dataset.w; }));
    c.querySelector("#flAbnCancel").onclick = F.close;
    c.querySelector("#flAbnGo").onclick = async (e) => {
      if (!cat) return toast(t("fl_abn_pick"), "err");
      const wo = c.querySelector("#flAbnWo").value.trim();
      if (!wo) { c.querySelector("#flAbnWo").focus(); return toast(t("fl_abn_wo_req"), "err"); }
      let note = c.querySelector("#flAbnNote").value.trim();
      if (!note) { c.querySelector("#flAbnNote").focus(); return toast(t("fl_abn_note_req"), "err"); }
      let category = cat;
      if (cat === "其他") {
        category = "其他：" + note.slice(0, 30); note = note.length > 30 ? note : "";
      }
      e.target.disabled = true;
      const { data, error } = await sb.rpc("abn_start", { p_category: category, p_note: note || null, p_wo: wo });
      e.target.disabled = false;
      if (error) return toast(errMsg(error), "err");
      F.close();
      F.abn = data;
      const n = ((data && data.paused_jobs) || []).length + ((data && data.paused_batches) || []).length;
      toast(t("fl_abn_started") + (n ? "（" + t("fl_abn_paused", { n }) + "）" : ""), "ok");
      F.repaint(); F.refreshLists();
      if (window.Rework) Rework.ask(data);     // 品質異常＝重工：問是哪一站的問題
    };
  };

  // 暫停異常計時：吃飯、下班、開會…（原因存中文，主管看得懂）
  F.pauseAbn = function () {
    if (!F.abn) return;
    const c = F.modal(`
      <h3>⏸ ${t("fl_abn_why")}</h3>
      ${[["meal", "吃飯／休息"], ["off", "下班"], ["meet", "開會／被叫去支援"]].map(([k, v]) => `<button class="btn ghost" style="width:100%;margin-top:8px;font-size:17px" data-why="${v}">${t("fl_abn_p_" + k)}</button>`).join("")}
      <label style="margin-top:14px">${t("fl_abn_p_other")}</label><input type="text" id="flAbnWhy" maxlength="100" placeholder="${t("fl_abn_p_text")}">
      <div class="fl-btns"><button class="btn ghost grow" data-no>${t("fl_cancel")}</button><button class="btn primary grow" data-other>${t("fl_abn_pause")}</button></div>`);
    const go = async (why) => {
      const { data, error } = await sb.rpc("abn_pause", { p_id: F.abn.id, p_reason: why });
      if (error) return toast(errMsg(error), "err");
      F.close(); F.abn = data; F.repaint();
    };
    c.querySelectorAll("[data-why]").forEach((b) => (b.onclick = () => go(b.dataset.why)));
    c.querySelector("[data-no]").onclick = F.close;
    c.querySelector("[data-other]").onclick = () => {
      const why = c.querySelector("#flAbnWhy").value.trim();
      if (!why) { c.querySelector("#flAbnWhy").focus(); return toast(t("fl_abn_p_text"), "err"); }
      go(why);
    };
  };
  F.resumeAbn = async function () {
    if (!F.abn) return;
    const { data, error } = await sb.rpc("abn_resume", { p_id: F.abn.id });
    if (error) return toast(errMsg(error), "err");
    F.abn = data; toast(t("fl_abn_resumed"), "ok"); F.repaint();
  };

  F.endAbn = async function () {
    if (!F.abn) return;
    if (!(await F.confirm(t("fl_abn_end_q")))) return;
    const { data, error } = await sb.rpc("abn_end", { p_id: F.abn.id });
    if (error) return toast(errMsg(error), "err");
    F.abn = null;
    toast(t("fl_abn_ended", { m: hm(Number((data && data.minutes) || 0)) }), "ok");
    F.repaint(); F.refreshLists();
  };

  // ============================================================
  //  ③ 紅單：收到（首頁紅卡＋跳出視窗）
  // ============================================================
  F.ack = async function (id) {
    const { error } = await sb.rpc("red_ack", { p_id: Number(id) || id });
    if (error) return toast(errMsg(error), "err");
    toast(t("fl_red_acked"), "ok");
    F.close();
    await F.loadReds(false);
  };

  F.popRed = function (r, total) {
    try { if (navigator.vibrate) navigator.vibrate([300, 120, 300]); } catch (_) {}
    const c = F.modal(`
      <div class="fl-red fl-red-pop">
        <div class="fl-red-h"><span class="fl-red-tag">🟥 ${t("fl_red_new")}</span></div>
        <div class="fl-red-h" style="margin-top:6px"><b style="font-size:22px">${esc(r.work_order_no)}</b>${r.station ? `<span class="fl-red-st">${esc(stName(r.station))}</span>` : ""}</div>
        <div class="fl-red-d" style="font-size:20px">${esc(F.desc(r))}</div>
        <div class="fl-red-s">${F.v133 ? F.kindName(r) + "　·　" : ""}${t("fl_red_at", { d: when(r.inspected_at) })}　·　${r._by ? esc(t("fl_red_by", { n: r._by })) : t("fl_red_sys")}</div>
        ${total > 1 ? `<div class="fl-red-s">${t("fl_red_more", { n: total - 1 })}</div>` : ""}
        <button class="btn fl-red-btn" style="width:100%" id="flPopAck">✓ ${t("fl_red_ack")}</button>
        ${F.canAppeal(r) ? `<button class="btn fl-red-btn" style="width:100%" id="flPopAp">${t("fl_ap_btn")}</button>` : ""}
      </div>`);
    c.parentElement.classList.add("fl-red-modal");
    c.querySelector("#flPopAck").onclick = () => F.ack(r.id);
    const ap = c.querySelector("#flPopAp"); if (ap) ap.onclick = () => F.openAppeal(r.id);
  };

  // ============================================================
  //  ③ 紅單：申訴（本人）、我的紅單、主管審核（v133）
  // ============================================================
  const WHY = ["leave", "notme", "wrong", "did", "other"];
  const RED_ERR = { RED_APPEAL_LATE: "fl_ap_over", RED_APPEAL_CLOSED: "fl_ap_pending", RED_REPLY_REQUIRED: "fl_rv_need" };
  const redErr = (e) => { const k = Object.keys(RED_ERR).find((x) => String((e && e.message) || e).includes(x)); return k ? t(RED_ERR[k]) : errMsg(e); };
  const statusText = (r) => (r.decided_at ? (r.void_at ? t("fl_ap_ok") : r.keep ? t("fl_ap_keep") : t("fl_ap_no")) : r.void_at ? t("fl_red_voided") : r.appeal_at ? t("fl_ap_pending") : "");

  F.openAppeal = async function (id) {
    const c = F.modal(`
      <h3>🟥 ${t("fl_ap_title")}</h3>
      <label>${t("fl_ap_why")}</label>
      <select id="flApWhy">${WHY.map((w) => `<option value="${w}">${t("fl_why_" + w)}</option>`).join("")}</select>
      <label>${t("fl_ap_note")}</label>
      <input id="flApNote" maxlength="200" autocomplete="off">
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flApCancel">${t("fl_cancel")}</button>
        <button class="btn primary grow" id="flApGo">${t("fl_ap_send")}</button></div>`, true);
    c.querySelector("#flApCancel").onclick = F.close;
    c.querySelector("#flApGo").onclick = async (e) => {
      e.target.disabled = true;
      const { error } = await sb.rpc("red_appeal", { p_id: Number(id) || id, p_reason: c.querySelector("#flApWhy").value, p_note: c.querySelector("#flApNote").value.trim() || null });
      e.target.disabled = false;
      if (error) return toast(redErr(error), "err");
      F.close(); toast(t("fl_ap_sent"), "ok");
      await Promise.all([F.loadReds(false), F.loadInsp()]); F.repaint();
    };
  };

  F.openRedList = async function () {
    const { data } = await sb.from("red_tickets").select("*").eq("target_id", App.ME.id).order("created_at", { ascending: false }).limit(50);
    const list = data || [];
    const c = F.modal(`
      <h3>🟥 ${t("fl_red_mine")}</h3>
      ${list.map((r) => `<div class="fl-mine${r.void_at ? " void" : ""}">
        <div><b>${esc(F.kindName(r))}</b>　${esc(r.work_order_no)}　<span class="muted">${when(r.inspected_at)}</span></div>
        <div class="fl-sub">${esc(F.desc(r))}</div>
        ${r.reply ? `<div class="fl-sub">${esc(t("fl_ap_reply", { r: r.reply }))}</div>` : ""}
        <div class="fl-row">${statusText(r) ? `<span class="badge ${r.void_at ? "mute" : "warn"}">${statusText(r)}</span>` : ""}
          ${F.canAppeal(r) ? `<button class="btn small ghost" data-ap="${esc(r.id)}">${t("fl_ap_btn")}</button>` : ""}</div>
      </div>`).join("") || `<p class="muted">${t("fl_red_none")}</p>`}
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flRedCancel">${t("fl_close")}</button></div>`, true);
    c.querySelector("#flRedCancel").onclick = F.close;
    c.querySelectorAll("[data-ap]").forEach((b) => (b.onclick = () => F.openAppeal(b.dataset.ap)));
  };

  F.loadPending = async function () {
    const { data } = await sb.from("red_tickets").select("*").not("appeal_at", "is", null).is("decided_at", null).is("void_at", null).order("appeal_at");
    return data || [];
  };

  // ---------- 審核用明細：觸發這張紅單的報工 ----------
  //   報工不確實（ref = day:…）→ 那天全部報工＋中間沒報的時段；報廢（scrap:…）→ 那一筆；其他 → 這個人在這張工單的報工
  F.redJobs = async function (r) {
    const ref = String(r.ref || "");
    let q = sb.from("jobs").select("*").eq("employee_id", r.target_id);
    if (ref.startsWith("day:")) {
      const d0 = new Date(r.inspected_at); d0.setHours(0, 0, 0, 0);
      const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
      q = q.gte("start_at", d0.toISOString()).lt("start_at", d1.toISOString());
    } else if (ref.startsWith("scrap:")) q = q.eq("id", ref.slice(6));
    else q = q.eq("work_order_no", r.work_order_no);
    const { data, error } = await q.order("start_at").limit(100);
    if (error) return null;
    await F.addAbn(data || [], r.target_id);
    return data || [];
  };
  // 把「異常計時」掛到它暫停過的報工上（j.abn），主管審紅單／申訴時才看得到為什麼暫停
  F.addAbn = async function (jobs, empId) {
    if (!jobs.length) return;
    const since = jobs.reduce((a, j) => (j.start_at < a ? j.start_at : a), jobs[0].start_at);
    const { data } = await sb.from("work_abnormals").select("*").eq("employee_id", empId).gte("started_at", since).order("started_at").limit(200);
    jobs.forEach((j) => { j.abn = (data || []).filter((a) => (a.paused_jobs || []).includes(j.id) || (j.batch_id && (a.paused_batches || []).includes(j.batch_id))); });
  };
  F.abnHtml = (j) => (j.abn || []).map((a) => {
    const s = new Date(a.started_at), e = a.ended_at ? new Date(a.ended_at) : null;
    return `<div class="fl-x-info" style="color:#f0b24d;opacity:1">⚠ ${esc(t("fl_x_abn", { c: a.category, a: clock(s), b: e ? clock(e) : t("fl_x_running"), m: Math.round(e ? Number(a.minutes || 0) : (Date.now() - s) / 60000) }))}${a.note ? "｜" + esc(a.note) : ""}</div>`;
  }).join("");
  const clock = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  // 這筆報工的分鐘數（合併報工用實際時間，跟開單判斷一樣）
  const jobMin = (j) => (j.status !== "done" ? null
    : j.batch_id ? (new Date(j.end_at) - new Date(j.start_at)) / 60000 : Number(j.work_minutes || 0));
  // 只做來料檢查：做幾分鐘都不算太短（跟資料庫 v144 一樣）
  const incomingOnly = (j) => Number(j.incoming_minutes) > 0 && !(Number(j.setup_minutes) || Number(j.run_minutes) || Number(j.inspect_minutes));
  function jobFlags(r, j, day) {
    if (j.status === "void") return [];
    const out = [];
    (Array.isArray(r.codes) ? r.codes : []).forEach((c) => {
      if (["forgot", "lunch", "dinner"].includes(c.c) && c.wo === j.work_order_no && (!c.s || c.s === j.station)) out.push(t("fl_d_" + c.c));
      if (c.c === "tiny" && j.status === "done" && !["巡檢", "協助生產管理"].includes(j.station) && jobMin(j) <= 3 && !(j.abn || []).some((a) => a.category === "品質異常") && !incomingOnly(j)) out.push(t("fl_x_tiny"));
      if (c.c === "late" && (j.end_at ? new Date(j.end_at) : new Date()) - day > 21 * 3600000) out.push(t("fl_x_late"));
      if (c.c === "scrap" && Number(j.scrap_qty) > 0) out.push(t("fl_x_scrap"));
    });
    return [...new Set(out)];
  }
  // 這個人同一天（非整天型紅單：同一張工單）送過的異常申訴
  F.redAppeals = async function (r) {
    let q = sb.from("appeals").select("*").eq("employee_id", r.target_id);
    if (String(r.ref || "").startsWith("day:")) q = q.eq("work_date", String(r.ref).split(":")[2]);
    else q = q.eq("work_order_no", r.work_order_no);
    const { data } = await q.order("created_at");
    return data || [];
  };
  F.redDetail = function (r, jobs, appeals) {
    const ap = (appeals || []).length ? `<div class="fl-x-ap"><b>📌 ${t("fl_x_ap")}</b>${appeals.map((a) =>
      `<div>${esc((window.Appeals && Appeals.KIND && Appeals.KIND[a.kind]) || a.kind || "")}　<span class="badge ${a.status === "待處理" ? "warn" : "mute"}">${esc(a.status || "")}</span></div>
       <div class="fl-x-info">${esc([a.work_order_no, a.note].filter(Boolean).join("："))}</div>`).join("")}
      ${appeals.some((a) => a.status === "待處理") ? `<div class="fl-x-info">${t("fl_x_ap_first")}</div>` : ""}</div>` : "";
    if (!jobs) return `<div class="fl-x fl-sub">${t("fl_x_err")}</div>` + ap;
    const isDay = String(r.ref || "").startsWith("day:");
    const why = (lines) => (lines.length ? `<div class="fl-x-why">${lines.map((x) => `<div>⚠ ${esc(x)}</div>`).join("")}</div>` : "");
    if (!jobs.length) return isDay ? why([t("fl_x_none")]) + ap : `<div class="fl-x fl-sub">${t("fl_x_nojob")}</div>` + ap;
    const day = new Date(r.inspected_at); day.setHours(0, 0, 0, 0);
    const minOfDay = (d) => Math.min(1440, (d - day) / 60000);
    const at = (m) => `${p2(Math.floor(m / 60))}:${p2(Math.floor(m % 60))}`;
    const codes = Array.isArray(r.codes) ? r.codes : [];
    const has = (c) => codes.some((x) => x.c === c);
    // 中間沒報的時段：重疊只算一次，午休 12–13、晚餐 18:00–18:30 不算（跟開單判斷一樣）
    const BREAKS = [[720, 780], [1080, 1110]];
    const rest = (a, b) => BREAKS.reduce((s, x) => s + Math.max(0, Math.min(b, x[1]) - Math.max(a, x[0])), 0);
    const gaps = [];
    const gapHtml = ([s, e]) => `<div class="fl-x-gap">⏸ ${t("fl_x_gap", { a: at(s), b: at(e), m: Math.round(e - s) })}</div>`;
    const addGap = (a, b) => {
      let parts = [[a, b]];
      BREAKS.forEach(([x, y]) => { parts = parts.flatMap(([s, e]) => (e <= x || s >= y ? [[s, e]] : [[s, x], [y, e]].filter(([p, q]) => q > p))); });
      return parts.filter(([s, e]) => e - s >= 5).map((g) => { gaps.push(g); return gapHtml(g); }).join("");
    };
    let covered = 0, end = null, n = 0, all = "", bad = "", tiny = 0, tinyZero = 0, redo = 0;
    const flagged = [];
    jobs.forEach((j) => {
      const s = new Date(j.start_at), e = j.end_at ? new Date(j.end_at) : null, isVoid = j.status === "void";
      if (!isVoid) {
        n++;
        const a = minOfDay(s), b = minOfDay(e || new Date());
        if (isDay && end !== null && a > end) all += addGap(end, a);
        const from = end === null ? a : Math.max(a, end);
        if (b > from) covered += b - from - rest(from, b);
        end = end === null ? b : Math.max(end, b);
      }
      const flags = jobFlags(r, j, day), min = jobMin(j);
      const sameDay = e && e.toDateString() === s.toDateString();
      const info = [
        `${isDay ? "" : s.getMonth() + 1 + "/" + s.getDate() + " "}${clock(s)} → ${e ? (sameDay ? "" : e.getMonth() + 1 + "/" + e.getDate() + " ") + clock(e) : t("fl_x_running")}`,
        min === null ? "" : `<b>${t("fl_x_min", { m: Math.round(min) })}</b>`,
        j.status === "done" ? t("fl_x_qty", { q: Number(j.qty || 0), s: Number(j.scrap_qty || 0) }) : "",
        Number(j.paused_minutes) >= 1 ? t("fl_x_pause", { m: Math.round(j.paused_minutes) }) : "",
      ].filter(Boolean).join("　·　");
      const tags = [
        isVoid ? `<span class="badge mute">${t("fl_x_void")}</span>` : "",
        j.batch_id ? `<span class="badge mute">${t("fl_x_batch")}</span>` : "",
        ...flags.map((f) => `<span class="badge warn">${esc(f)}</span>`),
      ].join(" ");
      const row = (extra) => `<div class="fl-x-job${flags.length ? " bad" : ""}${isVoid ? " void" : ""}">
        <div><b>${esc(j.work_order_no)}</b>　${esc(stName(j.station))} ${tags}</div>
        <div class="fl-x-info">${info}</div>
        ${F.abnHtml(j)}
        ${j.note ? `<div class="fl-x-info">${esc(t("fl_x_note", { n: j.note }))}</div>` : ""}
        ${j.work_content && j.work_content !== j.station ? `<div class="fl-x-info">${esc(t("fl_x_work", { n: j.work_content }))}</div>` : ""}
        ${extra || ""}
      </div>`;
      all += row();
      if (!flags.length) { if ((j.abn || []).length && min !== null && min <= 3) bad += row(); return; }   // 按過異常的短報工：不算太短，但列出來給主管看
      flagged.push(j);
      let extra = "";
      if (flags.includes(t("fl_x_tiny"))) {
        tiny++; if (!Number(j.qty)) tinyZero++;
        const again = jobs.find((k) => k !== j && k.status === "done" && k.work_order_no === j.work_order_no && k.station === j.station && new Date(k.start_at) >= s && jobMin(k) > 3);
        if (again) { redo++; extra = `<div class="fl-x-redo">${t("fl_x_redo", { a: clock(new Date(again.start_at)), b: clock(new Date(again.end_at)), q: Number(again.qty || 0) })}</div>`; }
      }
      bad += row(extra);
    });
    if (!isDay) return `<div class="fl-x"><div class="fl-sub">${t("fl_x_job")}</div>${all}</div>` + ap;

    const lines = [], short = has("short");
    if (tiny) lines.push(t("fl_x_w_tiny", { n: tiny, z: tinyZero }) + (redo ? "，" + t("fl_x_w_redo", { n: redo }) : ""));
    const after = short && end !== null && end < 990 ? at(end) : "";       // 16:30 前就沒再報
    if (short) {
      lines.push(t("fl_x_w_short", { h: Math.round(covered / 6) / 10, m: Math.max(0, Math.round(420 - covered)) }));
      if (after) lines.push(t("fl_x_w_after", { a: after }));
      const big = gaps.slice().sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
      if (big && !after) lines.push(t("fl_x_w_gap", { a: at(big[0]), b: at(big[1]), m: Math.round(big[1] - big[0]) }));
    }
    ["forgot", "lunch", "dinner", "late"].forEach((c) => codes.filter((x) => x.c === c).forEach((x) => lines.push(t("fl_d_" + c) + (x.wo ? `（${x.wo}）` : ""))));
    const shown = bad + (short ? gaps.map(gapHtml).join("") + (after ? `<div class="fl-x-gap">⏸ ${t("fl_x_after", { a: after })}</div>` : "") : "");
    return `<div class="fl-x">${why(lines)}${shown}
      <details><summary>${t("fl_x_all", { n })}</summary><div class="fl-sub">${t("fl_x_day", { n, h: Math.round(covered / 6) / 10 })}</div>${all}</details></div>` + ap;
  };

  F.openReview = async function () {
    const old = document.querySelector("#flModal:not(.hide) .modal-card");
    const keepTop = old && old.querySelector("[data-rv]") ? old.scrollTop : 0;
    const [list, emps] = await Promise.all([F.loadPending(), F.loadEmps()]);
    const details = await Promise.all(list.map(async (r) => F.redDetail(r, ...(await Promise.all([F.redJobs(r), F.redAppeals(r)])))));
    const nm = (id) => (emps.find((e) => e.id === id) || {}).name || "";
    const c = F.modal(`
      <h3>🟥 ${t("fl_rv_title")}</h3>
      ${list.map((r, i) => `<div class="fl-mine" data-rv="${esc(r.id)}">
        <div><b>${esc(nm(r.target_id))}</b>　${esc(F.kindName(r))}　${esc(r.work_order_no)}　<span class="muted">${when(r.inspected_at)}</span></div>
        <div class="fl-sub">${esc(F.desc(r))}</div>
        ${details[i]}
        <div><b>${t("fl_ap_why")}：</b>${t("fl_why_" + r.appeal_reason)}${r.appeal_note ? "｜" + esc(r.appeal_note) : ""}</div>
        <input maxlength="200" placeholder="${esc(t("fl_rv_ph"))}" autocomplete="off">
        <div class="fl-row"><button class="btn small primary" data-ok="1">${t("fl_rv_ok")}</button>
          <button class="btn small ghost" data-ok="0">${t("fl_rv_no")}</button></div>
      </div>`).join("") || `<p class="muted">${t("fl_rv_none")}</p>`}
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flRedCancel">${t("fl_close")}</button></div>`, true);
    c.scrollTop = keepTop;
    c.querySelector("#flRedCancel").onclick = F.close;
    c.querySelectorAll("[data-rv] [data-ok]").forEach((b) => (b.onclick = async () => {
      const box = b.closest("[data-rv]"), ok = b.dataset.ok === "1", reply = box.querySelector("input").value.trim();
      if (!ok && !reply) { box.querySelector("input").focus(); return toast(t("fl_rv_need"), "err"); }
      b.disabled = true;
      const { error } = await sb.rpc("red_decide", { p_id: Number(box.dataset.rv) || box.dataset.rv, p_ok: ok, p_reply: reply || null });
      if (error) { b.disabled = false; return toast(redErr(error), "err"); }
      await F.loadInsp(); F.repaint(); F.openReview();
    }));
  };

  // ============================================================
  //  ③ 紅單：開單（巡檢員、主管）
  // ============================================================
  F.loadEmps = async function () {
    if (F.emps.length) return F.emps;
    const { data } = await sb.from("employees").select("id,name,team,role,active").eq("active", true).order("name");
    F.emps = (data || []).filter((e) => e.id !== App.ME.id);
    return F.emps;
  };

  F.localNow = () => { const d = new Date(); d.setSeconds(0, 0); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };

  // 每個人本月被開幾張（撤銷的不算）→ 開單時名字後面顯示，避免同一個人被重複開還不知道
  F.loadRedCounts = async function () {
    const { data } = await sb.from("red_tickets").select("target_id").is("void_at", null).gte("created_at", monthStart().toISOString());
    const m = {}; (data || []).forEach((r) => (m[r.target_id] = (m[r.target_id] || 0) + 1));
    return m;
  };

  F.openRedForm = async function () {
    const [emps, rc] = await Promise.all([F.loadEmps(), F.loadRedCounts()]);
    const cntTag = (id) => (rc[id] ? `　🟥${t("fl_red_cnt_m", { n: rc[id] })}` : "");
    const c = F.modal(`
      <h3>🟥 ${t("fl_red_form")}</h3>
      ${F.v133 ? `<label>${t("fl_red_kind")}</label>
      <select id="flRedKind"><option value="品檢不確實">${t("fl_k_qc")}</option><option value="作業缺失">${t("fl_k_work")}</option></select>` : ""}
      <label>${t("fl_red_wo")} <span class="req">*</span></label>
      <input id="flRedWo" autocomplete="off" inputmode="text">
      <label>${t("fl_red_time")} <span class="req">*</span></label>
      <input id="flRedTime" type="datetime-local" value="${F.localNow()}">
      <label>${t("fl_red_who")} <span class="req">*</span></label>
      <select id="flRedWho"></select>
      <label>${t("fl_red_desc")} <span class="req">*</span></label>
      <input id="flRedDesc" maxlength="100" placeholder="${esc(t("fl_red_desc_ph"))}" autocomplete="off">
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flRedCancel">${t("fl_cancel")}</button>
        <button class="btn fl-btn-red grow" id="flRedGo">${t("fl_red_send")}</button></div>
      <div id="flRedMine" style="margin-top:14px"></div>`, true);
    const sel = c.querySelector("#flRedWho");
    const fill = (workers) => {
      const keep = sel.value;
      const wk = workers || [];
      const wIds = new Set(wk.map((w) => w.employee_id));
      const opt = (id, label, st) => `<option value="${esc(id)}"${st ? ` data-st="${esc(st)}"` : ""}>${esc(label)}</option>`;
      let h = `<option value="">${t("fl_red_pick")}</option>`;
      if (wk.length) {
        const seen = new Set();
        h += `<optgroup label="${esc(t("fl_red_worked"))}">` + wk.filter((w) => { const k = w.employee_id + "|" + w.station; if (seen.has(k)) return false; seen.add(k); return w.employee_id !== App.ME.id; })
          .map((w) => opt(w.employee_id, `${w.name}　${w.station || ""}${cntTag(w.employee_id)}`, w.station)).join("") + "</optgroup>";
      }
      h += `<optgroup label="${esc(t("fl_red_all"))}">` + emps.filter((e) => !wIds.has(e.id)).map((e) => opt(e.id, e.name + (e.team ? `（${e.team}）` : "") + cntTag(e.id))).join("") + "</optgroup>";
      sel.innerHTML = h;
      if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
      else if (wk.length) sel.selectedIndex = 1;      // 最近做過這張單的人排第一個，先幫他選好
    };
    fill([]);
    // 打完工單號 → 查做過這張單的人
    let tm = null, reqNo = 0;
    c.querySelector("#flRedWo").oninput = (e) => {
      clearTimeout(tm);
      const wo = e.target.value.trim();
      tm = setTimeout(async () => {
        const my = ++reqNo;
        if (wo.length < 3) return fill([]);
        const { data } = await sb.rpc("red_wo_workers", { p_wo: wo });
        if (my === reqNo) fill(data || []);
      }, 450);
    };
    c.querySelector("#flRedCancel").onclick = F.close;
    c.querySelector("#flRedGo").onclick = async (e) => {
      const wo = c.querySelector("#flRedWo").value.trim();
      const tm_ = c.querySelector("#flRedTime").value;
      const who = sel.value;
      const desc = c.querySelector("#flRedDesc").value.trim();
      const miss = [!wo && t("fl_red_wo"), !tm_ && t("fl_red_time"), !who && t("fl_red_who"), !desc && t("fl_red_desc")].filter(Boolean);
      if (miss.length) return toast(t("fl_red_need", { f: miss.join("、") }), "err");
      const o = sel.selectedOptions[0];
      e.target.disabled = true;
      const { error } = await sb.from("red_tickets").insert({
        work_order_no: wo, station: (o && o.dataset.st) || null, inspected_at: new Date(tm_).toISOString(),
        target_id: who, description: desc, issued_by: App.ME.id,
        ...(F.v133 ? { kind: c.querySelector("#flRedKind").value } : {}),
      });
      e.target.disabled = false;
      if (error) return toast(errMsg(error), "err");
      const nm = (F.emps.find((x) => x.id === who) || {}).name || "";
      toast(t("fl_red_sent", { n: nm }), "ok");
      c.querySelector("#flRedWo").value = ""; c.querySelector("#flRedDesc").value = "";
      c.querySelector("#flRedTime").value = F.localNow(); fill([]); sel.value = "";
      F.drawMine(c);
    };
    F.drawMine(c);
    c.querySelector("#flRedWo").focus();
  };

  // 只看（撤銷）我今天開的紅單：巡檢結束後也能撤銷開錯的
  F.openRedMine = function () {
    const c = F.modal(`
      <h3>🟥 ${t("fl_red_mine_today")}</h3>
      <div id="flRedMine"></div>
      <div style="height:14px"></div>
      <div class="row"><button class="btn ghost grow" id="flRedCancel">${t("fl_close")}</button></div>`, true);
    c.querySelector("#flRedCancel").onclick = F.close;
    F.drawMine(c);
  };

  // 我今天開的紅單（可撤銷）
  F.drawMine = async function (c) {
    const box = c.querySelector("#flRedMine");
    if (!box) return;
    const { data } = await sb.from("red_tickets").select("*").eq("issued_by", App.ME.id)
      .gte("created_at", dayStart().toISOString()).order("created_at", { ascending: false });
    const list = data || [];
    F._myRedToday = list.filter((r) => !r.void_at).length;
    if (!list.length) { box.innerHTML = ""; F.repaint(); return; }
    const emps = await F.loadEmps();
    const nm = (id) => (emps.find((e) => e.id === id) || {}).name || "";
    box.innerHTML = `<div class="fl-sub" style="margin-bottom:6px">${t("fl_red_mine_today")}</div>` + list.map((r) => `
      <div class="fl-mine${r.void_at ? " void" : ""}">
        <div><b>${esc(r.work_order_no)}</b>　${esc(nm(r.target_id))}　<span class="muted">${when(r.inspected_at)}</span></div>
        <div class="fl-sub">${esc(r.description)}</div>
        <div class="fl-row">${r.void_at ? `<span class="badge mute">${t("fl_red_voided")}</span>`
          : `${r.ack_at ? `<span class="badge go">${t("fl_red_ackd")}</span>` : `<span class="badge warn">${t("fl_red_wait")}</span>`}
             <button class="btn small ghost" data-void="${esc(r.id)}">${t("fl_red_void")}</button>`}</div>
      </div>`).join("");
    box.querySelectorAll("[data-void]").forEach((b) => (b.onclick = async () => {
      if (!window.confirm(t("fl_red_void_q"))) return;
      const { error } = await sb.rpc("red_void", { p_id: Number(b.dataset.void) || b.dataset.void, p_reason: null });
      if (error) return toast(errMsg(error), "err");
      F.drawMine(c);
    }));
    F.repaint();
  };

  // ============================================================
  //  ④ 關閉單站
  // ============================================================
  // 報工頁選到某一道時，在「這一站做了幾顆」下面加關站狀態／按鈕
  //   route：work_order_routes 那一列（有 closed_at 欄位才會出現）；mineDone：自己在這站有完成報工
  F.routeBox = function (wo, route, mineDone) {
    if (!F.ready || !route || !("closed_at" in route)) return "";
    if (route.closed_at) {
      return `<div class="fl-closed"><span class="badge mute">${t("fl_closed")}</span>
        <span class="fl-sub">${esc(t("fl_closed_by", { n: route._closedBy || "", d: when(route.closed_at) }))}</span>
        ${App.can("progress") ? `<button class="btn small ghost" data-route="reopen" data-wo="${esc(wo)}" data-seq="${esc(route.seq)}">${t("fl_reopen")}</button>` : ""}</div>`;
    }
    if (!(App.can("progress") || mineDone)) return "";
    return `<div class="fl-closed"><button class="btn small ghost" data-route="close" data-wo="${esc(wo)}" data-seq="${esc(route.seq)}" data-st="${esc(route.station)}">${t("fl_close_btn")}</button></div>`;
  };

  F.bindRoute = function (el, after) {
    el.querySelectorAll("[data-route]").forEach((b) => (b.onclick = async () => {
      const ok = b.dataset.route === "close" ? await F.closeRoute(b.dataset.wo, b.dataset.seq, b.dataset.st) : await F.reopenRoute(b.dataset.wo, b.dataset.seq);
      if (ok && after) after();
    }));
  };

  F.closeRoute = async function (wo, seq, station) {
    if (!(await F.confirm(t("fl_close_q", { s: (seq ? seq + " " : "") + (station || "") })))) return false;
    const { error } = await sb.rpc("route_close", { p_wo: wo, p_seq: seq, p_note: null });
    if (error) { toast(errMsg(error), "err"); return false; }
    toast(t("fl_close_ok"), "ok");
    return true;
  };

  F.reopenRoute = async function (wo, seq) {
    const { error } = await sb.rpc("route_reopen", { p_wo: wo, p_seq: seq });
    if (error) { toast(errMsg(error), "err"); return false; }
    toast(t("fl_reopen_ok"), "ok");
    return true;
  };

  // 關站的人姓名（顯示用）
  F.nameOf = async function (id) {
    if (!id) return "";
    const e = (F.emps || []).find((x) => x.id === id);
    if (e) return e.name;
    if (App.ME && App.ME.id === id) return App.ME.name;
    const { data } = await sb.from("employees").select("name").eq("id", id).maybeSingle();
    return (data && data.name) || "";
  };
})();
