// ============================================================
//  越南文補充：站名、扣分說明、資料庫訊息（資料本身是中文，只換顯示，不改資料）
// ============================================================
(function () {
  const ST = {
    "畫圖-客戶給圖畫圖": "Vẽ - theo bản vẽ khách", "畫圖-客戶給樣品": "Vẽ - theo mẫu khách", "畫圖-從頭到尾設計": "Vẽ - thiết kế từ đầu",
    "開工作單": "Lập lệnh sản xuất", "開製程單": "Lập phiếu công đoạn", "製作品檢單": "Lập phiếu kiểm phẩm", "開製程單＋品管單": "Lập phiếu công đoạn + QC", "報價": "Báo giá",
    "備料": "Chuẩn bị vật liệu", "傳統車床": "Tiện cơ", "傳統車床-免對前斜專用機": "Tiện cơ - máy vát chuyên dụng", "傳統車床-5度專用機": "Tiện cơ - máy 5 độ chuyên dụng",
    "傳統車床低階加工": "Tiện cơ - đơn giản", "傳統車床中階加工": "Tiện cơ - trung cấp", "乙炔加工": "Hàn/cắt gió đá", "銀焊加工": "Hàn bạc", "傳統銑床": "Phay cơ", "傳統銑床低階加工": "Phay cơ - đơn giản",
    "CNC車床加工": "Tiện CNC", "CNC車床": "Tiện CNC", "CNC銑床加工": "Phay CNC", "CNC銑床": "Phay CNC", "CNC研磨加工": "Mài CNC", "CNC研磨": "Mài CNC",
    "細孔放電加工": "Bắn lỗ EDM", "線切割": "Cắt dây", "成型放電": "Xung điện EDM", "無心研磨": "Mài vô tâm", "無心研磨加工": "Mài vô tâm", "同心研磨": "Mài đồng tâm",
    "噴砂": "Phun cát", "拋光": "Đánh bóng", "拋光加工": "Đánh bóng", "鑽床加工": "Khoan", "平面研磨": "Mài phẳng", "圓筒磨床": "Mài tròn", "組裝": "Lắp ráp",
    "品包": "Kiểm hàng và đóng gói", "包裝": "Đóng gói", "巡檢": "Kiểm tra tuần tra", "大型立式車": "Tiện đứng cỡ lớn", "押出機": "Máy đùn", "工作中學習": "Học trong giờ làm",
    "製作程式-CNC車床": "Lập trình - Tiện CNC", "製作程式-CNC銑床": "Lập trình - Phay CNC", "製作程式-CNC研磨": "Lập trình - Mài CNC", "製作程式-線切割": "Lập trình - Cắt dây",
    "協助生產管理": "Hỗ trợ quản lý sản xuất", "開會": "Họp", "其他": "Khác",
  };
  const vi = () => window.LANG === "vi";
  // 站名：越南文畫面顯示「越文（中文）」，跟紙本工單對得起來；沒有翻譯的（廠商名）照原樣
  window.stName = (n) => (vi() && ST[n] ? `${ST[n]} (${n})` : n == null ? "" : String(n));

  const SAY = [
    ["不扣分，請記得填本站完成度", "Không trừ điểm, hãy nhớ điền mức hoàn thành của công đoạn"],
    [/這一站你的點數歸零（約 ([\d,.\-]+) 點），同一張工令其他人也被 ×([\d.]+)/g, "Điểm công đoạn này của bạn về 0 (khoảng $1 điểm), người khác cùng lệnh SX cũng bị ×$2"],
    [/本單實際獎金 ([\d,.\-]+) 點 × ([\d.]+)%（含主管調整）/g, "Thưởng thực tế của lệnh $1 điểm × $2% (gồm điều chỉnh của quản lý)"],
    [/重工：做壞那一輪整單 ([\d,.]+) 點/g, "Làm lại: lượt làm hỏng, cả lệnh $1 điểm"], [/重工那一輪整單 ×([\d.]+)/g, "Lượt làm lại, cả lệnh ×$1"],
    [/ ?違規，全單其他人 ×([\d.]+)/g, " vi phạm, những người khác trong lệnh ×$1"],
    ["午休沒按暫停", "nghỉ trưa không bấm tạm dừng"], ["晚餐沒按暫停", "nghỉ tối không bấm tạm dừng"], ["忘記按結束", "quên bấm kết thúc"],
    ["未完成報工", "chưa báo công xong"], ["完成度未填", "chưa điền mức hoàn thành"], ["前站未自主檢", "công đoạn trước chưa tự kiểm"],
  ];
  const long = Object.keys(ST).sort((a, b) => b.length - a.length);
  // 系統寫的說明（扣分原因）：只換認得的句子和站名，其他原樣留著
  window.sysText = (s) => {
    let x = String(s == null ? "" : s);
    if (!vi() || !x) return x;
    SAY.forEach(([a, b]) => { x = typeof a === "string" ? x.split(a).join(b) : x.replace(a, b); });
    long.forEach((n, i) => { x = x.split(n).join("\u0001" + i + "\u0002"); });
    return x.replace(/\u0001(\d+)\u0002/g, (_, i) => ST[long[i]]).replace(/、/g, ", ").replace(/（/g, " (").replace(/）/g, ")");
  };

  // 資料庫丟出來的中文訊息
  const DB = [
    ["請先登入", "Hãy đăng nhập trước"], ["找不到這筆報工", "Không tìm thấy bản ghi báo công này"], ["數量不可為負數", "Số lượng không được âm"], ["數量不能小於 0", "Số lượng không được nhỏ hơn 0"],
    ["還沒填數量", "Chưa điền số lượng"], ["請填每張工單的數量", "Hãy điền số lượng cho từng lệnh SX"], ["本批加工數量必填", "Phải điền số lượng gia công của lô, và không được bằng 0"], ["數量必填", "Phải điền số lượng, và không được bằng 0"],
    ["完成度必須是", "Mức hoàn thành phải từ 0 đến 100"], ["超過本批加工數量", "Hoàn thành + phế phẩm vượt số lượng của lô"], ["超過還在外面的數量", "Số lượng nhận về vượt số đang gửi ngoài"],
    ["這一批已經開始加工", "Lô này đã bắt đầu gia công, hãy điền số lượng để kết thúc"], ["這筆報工不能切換段落", "Bản ghi này không thể đổi giai đoạn"], ["請選擇工作站", "Hãy chọn công đoạn"], ["請至少選", "Hãy chọn ít nhất 1 lệnh SX"],
    ["結束時間必須晚於開始時間", "Giờ kết thúc phải sau giờ bắt đầu"], ["結束時間不能晚於現在", "Giờ kết thúc không được sau hiện tại"], ["一起做的人裡面有", "Trong nhóm có tài khoản không tồn tại hoặc đã ngừng"],
    ["這一批已經結束了", "Lô này đã kết thúc"], ["找不到這個批次", "Không tìm thấy lô này"], ["屬於合併報工批次", "Bản ghi này thuộc báo công gộp, hãy thao tác trên thẻ «báo công gộp»"],
    ["這一批只剩一個人", "Lô này chỉ còn 1 người, hãy bấm kết thúc"], ["這位同事已經離開過", "Đồng nghiệp này đã rời lô, hãy kết thúc rồi mở lô mới"], ["這位同事不在這一批裡", "Đồng nghiệp này không ở trong lô"],
    ["至少要留 1 張工單", "Phải giữ ít nhất 1 lệnh SX; nếu xong hết hãy bấm kết thúc"], ["請填寫變更原因", "Hãy điền lý do thay đổi"], ["這筆報工已經作廢", "Bản ghi này đã bị hủy"], ["沒有這張工單", "Không có lệnh SX này"], ["找不到工單", "Không tìm thấy lệnh SX"],
    ["預計回廠日不能早於送出日", "Ngày dự kiến về không được trước ngày gửi"], ["段落不正確", "Giai đoạn không đúng"],
  ];
  window.dbText = (m) => { if (!vi()) return m; const h = DB.find(([a]) => String(m).includes(a)); return h ? h[1] : t("err_generic") + "（" + m + "）"; };
})();

Object.assign(window.I18N.zh, {
  del_ask_job: "確定要刪除這筆報工嗎？\n\n{x}\n\n刪掉就救不回來。如果只是打錯，請按「取消」，改用「作廢」。",
  del_ask: "確定要刪除「{x}」嗎？\n刪掉就救不回來。", del_ask_mach: "確定要刪除機台「{x}」嗎？\n以前的報工紀錄會留著。只是暫時不用的話，請改成取消勾選「啟用」。",
  net_bad: "⚠ 網路不穩，畫面上的資料可能不完整。", net_retry: "重新讀取", ver_new: "有新版本。先把手上的填完送出，再按這裡更新。", ver_go: "更新",
  ap_dup: "這一筆已經有申請在等主管處理，不用再送一次", show_all_n: "顯示全部 {n} 筆", au_go: "去處理",
  ln_rep: "🎓 學習報表", ln_rep_none: "這個月沒有學習紀錄", ln_rep_stu: "學生", ln_rep_who: "師傅／內容", ln_rep_hr: "小時", ln_rep_sum: "合計 {n} 小時", ln_close: "關閉",
  inc_st_done: "已處理", inc_st_wait: "待處理",
});
Object.assign(window.I18N.vi, {
  del_ask_job: "Bạn chắc chắn muốn xóa bản ghi báo công này?\n\n{x}\n\nXóa rồi không khôi phục được. Nếu chỉ nhập sai, hãy bấm hủy bỏ và dùng nút «Hủy» (giữ lại bản ghi).",
  del_ask: "Bạn chắc chắn muốn xóa «{x}»?\nXóa rồi không khôi phục được.", del_ask_mach: "Bạn chắc chắn muốn xóa máy «{x}»?\nCác bản ghi báo công cũ vẫn được giữ.",
  net_bad: "⚠ Mạng không ổn định, dữ liệu trên màn hình có thể chưa đủ.", net_retry: "Tải lại", ver_new: "Có phiên bản mới. Hãy điền và gửi xong việc đang làm, rồi bấm đây để cập nhật.", ver_go: "Cập nhật",
  ap_dup: "Bản ghi này đã có yêu cầu đang chờ quản lý xử lý, không cần gửi lại", show_all_n: "Hiện tất cả {n} dòng", au_go: "Xử lý",
  ln_rep: "🎓 Báo cáo học tập", ln_rep_none: "Tháng này không có bản ghi học tập", ln_rep_stu: "Người học", ln_rep_who: "Người dạy / nội dung", ln_rep_hr: "Giờ", ln_rep_sum: "Tổng {n} giờ", ln_close: "Đóng",
  inc_st_done: "Đã xử lý", inc_st_wait: "Chờ xử lý",
});
