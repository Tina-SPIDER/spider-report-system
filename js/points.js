// ============================================================
//  點數開關（2026-12-25 主管：點數計分先拿掉，之後要再開）
//  要再打開：把下面的 false 改成 true 重新發布，
//  並刪掉公司電腦 auto-import 資料夾裡的 points_off.flag（試算表、隨行單）。
//  關掉時只是不顯示：工時、缺失、紅單、申訴、良率照常；舊點數資料都留著。
// ============================================================
App.POINTS = false;

(function () {
  "use strict";
  if (App.POINTS) return;
  document.body.classList.add("no-points");

  // ① 整頁都是點數的，選單收起來
  const VIEWS = ["team", "board"], TABS = ["grade", "scoreplan", "overview"];
  const keep = (it) => !(VIEWS.includes(it.view) || (it.view === "admin" && TABS.includes(it.atab)));
  Nav.GROUPS.concat([Nav.SYS]).forEach((g) => { g.items = g.items.filter(keep); });
  const can = Admin.canTab;
  Admin.canTab = (tab) => !TABS.includes(tab) && can(tab);
  const go = App.go;
  App.go = (view) => go(VIEWS.includes(view) ? "home" : view);
  Admin.DL_TABLES = Admin.DL_TABLES.filter((x) => x !== "score_log");

  // ② 首頁今日得分／本月目標、報工頁本站分數：不查也不畫
  Home.loadScore = async () => { Home.data.score = 0; Home.data.month = 0; };
  Home.paintTarget = () => {};
  Report.updateStationScore = async () => {};

  // ③ 缺失說明裡「點數歸零、×0.7」那句拿掉（資料本身不改）
  const say = window.sysText;
  window.sysText = (s) => say(String(s == null ? "" : s)
    .replace(/這一站你的點數歸零(（約 [\d,.\-]+ 點）)?(，同一張工令其他人也被 ×[\d.]+)?/g, "")
    .replace("學習時段不算點數，也不影響工令；", "").replace("不扣分，", ""));

  // ④ 文字
  Object.assign(I18N.zh, {
    ms_popup_sub: "下次請注意", ms_penalty: "缺失", ms_not_ready: "資料讀取失敗，請稍後再試",
    rw_touch_sub: "修毛邊、補做幾顆、微調", rw_rework_sub: "做壞了，整批重新做", rw_other_sub: "不是上面兩種，主管會再確認",
    ship_hint: "最後一站做滿數量只代表「可以出貨」，還要主管在這裡按確認才算出貨。日期預設帶最後一站的完成日，可以改。",
    ship_cancel_ask: "取消這張工單的出貨標記？",
    wo_temp_note: "⚡ 臨時開工：這筆會用你輸入的名稱記錄。ERP 尚未開單，暫時沒有圖面，正式工單建立後由主管核對。",
    au_s2_hint: I18N.zh.au_s2_hint.replace("（跟扣點規則同一個標準）", ""),
    void_ask: I18N.zh.void_ask.replace("工時、點數和報表", "工時和報表"),
  });
  Object.assign(I18N.vi, {
    ms_popup_sub: "Lần sau hãy chú ý", ms_penalty: "Thiếu sót", ms_not_ready: "Không tải được dữ liệu, vui lòng thử lại sau",
    rw_touch_sub: "Mài ba-via, làm bù vài cái, chỉnh nhỏ", rw_rework_sub: "Làm hỏng, làm lại cả lô", rw_other_sub: "Không phải hai loại trên, quản lý sẽ xác nhận lại",
    ship_hint: "Công đoạn cuối đủ số lượng chỉ nghĩa là «có thể xuất», phải quản lý bấm xác nhận ở đây mới tính là đã xuất hàng. Ngày mặc định lấy ngày hoàn thành công đoạn cuối, có thể sửa.",
    ship_cancel_ask: "Hủy đánh dấu xuất hàng đơn này?",
    wo_temp_note: "⚡ Bắt đầu tạm: bản ghi dùng tên bạn nhập. ERP chưa mở lệnh nên tạm không có bản vẽ, khi có lệnh chính thức quản lý sẽ đối chiếu.",
    void_ask: I18N.vi.void_ask.replace("giờ, điểm và báo cáo", "giờ và báo cáo"),
  });
  Object.assign(MyStats.TX.zh, {
    a_title: "缺失的申訴／補正", a_sub: "覺得記錯了？或忘記按結束想補正實際時間？在這裡告訴主管",
    a_steps: "① 你送出 → ② 主管確認 → ③ 通過：紀錄會改正　／　駁回：會寫原因",
    a_modal: "缺失 申訴與補正", a_hint: "送出後主管會確認，通過後紀錄會改正。", a_void_hint: "只能選你自己最近的報工。通過後那一筆不再計入工時。",
  });
  Object.assign(MyStats.TX.vi, {
    a_title: "Khiếu nại / điều chỉnh thiếu sót", a_sub: "Cảm thấy bị ghi sai, hoặc quên bấm kết thúc và muốn sửa giờ thực tế? Hãy báo cho quản lý tại đây",
    a_steps: "① Bạn gửi → ② Quản lý xác nhận → ③ Được duyệt: ghi nhận sẽ được sửa / Bị từ chối: có ghi lý do",
    a_modal: "Khiếu nại / điều chỉnh thiếu sót", a_hint: "Sau khi gửi quản lý sẽ xác nhận, nếu được duyệt ghi nhận sẽ được sửa.", a_void_hint: "Chỉ chọn được các lần báo công gần đây của bạn. Sau khi được duyệt, lần đó không còn tính giờ.",
  });
})();
