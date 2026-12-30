// ============================================================
//  教學影片：左邊選單一頁（照一天的順序）＋登入頁「不會登入？看教學」（只播第 1 支）
//  影片檔在 teach/，換影片後把下面的 VER 加 1，手機才會抓新的
// ============================================================
(function () {
  "use strict";
  const T = (window.Teach = { n: 0 });
  const VER = 2;
  Object.assign(window.I18N.zh, { nav_teach: "🎬 教學影片", tc_login: "不會登入？看教學", tc_back: "← 回目錄", tc_prev: "← 上一支", tc_next: "下一支 →", tc_close: "關閉", tc_bad: "影片載入失敗，請檢查網路後再試一次", tc_retry: "再試一次" });
  Object.assign(window.I18N.vi, { nav_teach: "🎬 Video hướng dẫn", tc_login: "Không biết đăng nhập? Xem hướng dẫn", tc_back: "← Về danh mục", tc_prev: "← Trước", tc_next: "Tiếp →", tc_close: "Đóng", tc_bad: "Không tải được video, hãy kiểm tra mạng rồi thử lại", tc_retry: "Thử lại" });

  // [分類, 越南文, 影片編號]
  const CATS = [["① 上工，開始做","Bắt đầu làm",[1,2,9,11,12]],["② 正在做","Đang làm",[6,7,8,19]],["③ 吃飯、下班","Ăn cơm, tan ca",[4,5]],["④ 做完了","Làm xong",[3,10]],["⑤ 有問題","Có vấn đề",[13,14,15,16]],["⑥ 出去送貨、巡檢","Đi giao hàng, tuần kiểm",[17,18]]];
  // [圖示, 中文標題, 什麼時候看, 越南文標題, 越南文說明]；第幾個＝影片編號
  const LIST = [
    ["🔑","登入、換成越南文","第一次用手機打開","Đăng nhập, đổi sang tiếng Việt","Lần đầu mở trên điện thoại"],
    ["▶️","開始一張工單","要動手做之前","Bắt đầu một lệnh","Trước khi bắt tay vào làm"],
    ["✅","做完了，填數量","這一站做完的時候","Làm xong, nhập số lượng","Khi làm xong công đoạn"],
    ["🍱","吃飯按暫停，回來按繼續","午休、晚餐","Tạm dừng khi ăn, quay lại bấm tiếp tục","Nghỉ trưa, ăn tối"],
    ["🌙","下班收工，明天繼續","還沒做完就要下班","Tan ca, mai làm tiếp","Chưa làm xong mà phải về"],
    ["🔍","來料檢查","料剛到機台","Kiểm tra vật liệu","Khi vật liệu vừa tới máy"],
    ["⏭️","換下一段：架機、加工、品檢","每做完一段","Chuyển bước: gá máy, gia công, kiểm tra","Mỗi khi xong một bước"],
    ["💻","製作程式","用電腦寫機台程式","Làm chương trình","Khi viết chương trình cho máy"],
    ["📑","合併報工：開始","幾張工單要一起做","Báo công gộp: bắt đầu","Khi làm chung nhiều lệnh"],
    ["☑️","合併報工：結束、填數量","一起做的都做完了","Báo công gộp: kết thúc, nhập số lượng","Khi cả lô đã xong"],
    ["👥","找同事一起做","兩個人以上做同一批","Làm cùng đồng nghiệp","Khi từ hai người làm một lô"],
    ["✋","前一站沒做自主檢","開始時被擋住","Trạm trước chưa tự kiểm","Khi bị chặn lúc bắt đầu"],
    ["⚠️","品質異常怎麼按","發現尺寸或外觀不對","Báo bất thường chất lượng","Khi kích thước hoặc bề ngoài không đúng"],
    ["🔁","做壞了要重做","東西要重新做","Làm hỏng, phải làm lại","Khi phải làm lại hàng"],
    ["🟥","收到紅單怎麼處理","登入跳出紅單、首頁有紅色卡片","Nhận phiếu đỏ thì xử lý thế nào","Đăng nhập hiện phiếu đỏ, trang chủ có thẻ đỏ"],
    ["📝","被記缺失、報錯了，怎麼申訴","覺得缺失記錯、按錯、填錯、忘記按","Bị ghi thiếu sót, báo sai: khiếu nại thế nào","Thiếu sót ghi sai, bấm nhầm, nhập sai, quên bấm"],
    ["🚚","委外送出、取回","送去廠商或拿回來","Gửi và lấy hàng gia công ngoài","Khi mang đi hoặc lấy về"],
    ["📋","巡檢","巡檢員開始巡檢","Tuần kiểm","Khi người tuần kiểm bắt đầu"],
    ["🎓","工作中學習","跟師傅學的時候","Học trong công việc","Khi học với thợ chính"]];
  // 檔名：沒列的就是 編號.mp4；一個主題有好幾支的列在這裡
  const FILES = { 2: ["02", "02-3", "02-2"] };
  const PART = {
    "02": ["從打工單到開始計時", "Từ nhập số lệnh đến tính giờ"],
    "02-3": ["每顆按鈕什麼時候按", "Khi nào bấm nút nào"],
    "02-2": ["暫停、收工、結束、異常", "Tạm dừng, tan ca, kết thúc, bất thường"],
  };
  const ORDER = CATS.flatMap((c) => c[2]);
  const vi = () => window.LANG === "vi";
  const files = (n) => FILES[n] || [String(n).padStart(2, "0")];
  const title = (n) => LIST[n - 1][vi() ? 3 : 1], when = (n) => LIST[n - 1][vi() ? 4 : 2];

  const st = document.createElement("style");
  st.textContent = `
  .tc{max-width:1040px;margin:0 auto}
  .tc h2{font-size:21px;margin:24px 0 10px}.tc>h2:first-child{margin-top:4px}
  .tc-list{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(min(100%,310px),1fr))}
  .tc-item{font:inherit;color:var(--txt);text-align:left;display:grid;grid-template-columns:56px 1fr;gap:14px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;min-height:84px;cursor:pointer}
  .tc-item:hover{background:var(--card2)}
  .tc-ic{width:56px;height:56px;border-radius:10px;background:var(--track);display:grid;place-items:center;font-size:28px}
  .tc-item b{display:block;font-size:19px;line-height:1.35}
  .tc-item span{display:block;color:var(--muted);font-size:15px;line-height:1.4;margin-top:2px}
  .tc-one{max-width:860px;margin:0 auto}
  .tc-one h2{font-size:25px;margin:16px 0 4px}
  .tc-when{font-size:18px;margin:0 0 14px;color:var(--muted)}
  .tc-part{font-size:18px;font-weight:700;margin:18px 0 8px}
  .tc-v{position:relative}
  .tc-v video{display:block;width:100%;aspect-ratio:16/9;background:#0c121d;border:1px solid var(--line);border-radius:12px}
  .tc-bad{border:1px solid var(--line);border-radius:12px;padding:28px 16px;text-align:center;font-size:18px;background:var(--card)}
  .tc-bad .btn{margin-top:14px}
  .tc-nav{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
  .tc-nav .btn,.tc-back{min-height:56px;width:100%}
  .tc-back{margin-bottom:6px}
  .nav-teach{width:100%;text-align:left;font-weight:700}
  .tc-link{display:block;width:100%;min-height:48px;margin-top:14px;background:none;border:0;color:var(--ac-t);font:inherit;font-size:17px;text-decoration:underline;text-underline-offset:4px;cursor:pointer}
  #tcModal .modal-card{max-width:860px}
  #tcModal .btn{min-height:56px;margin-top:14px}`;
  document.head.appendChild(st);

  // 影片：先只抓開頭，按播放才下載整支；抓不到就給「再試一次」
  const videoHtml = (f) => `<div class="tc-v" data-f="${f}"><video src="teach/${f}.mp4?v=${VER}" poster="teach/${f}.jpg?v=${VER}" controls preload="metadata" playsinline></video></div>`;
  const bind = (root) => root.querySelectorAll(".tc-v").forEach((box) => {
    const v = box.querySelector("video");
    v.onplay = () => document.querySelectorAll(".tc-v video").forEach((o) => { if (o !== v) o.pause(); });     // 一次只播一支
    v.onerror = () => {
      box.innerHTML = `<div class="tc-bad">${t("tc_bad")}<br><button type="button" class="btn primary">${t("tc_retry")}</button></div>`;
      box.querySelector("button").onclick = () => { box.outerHTML = videoHtml(box.dataset.f); bind(root); };
    };
  });
  // 換頁、關視窗前放掉影片：不放的話舊影片會一直佔著連線，看多了新的會載不出來
  const free = (root) => root.querySelectorAll("video").forEach((v) => { v.onerror = null; v.pause(); v.removeAttribute("src"); v.load(); });
  T.stop = () => document.querySelectorAll(".tc-v video").forEach((v) => v.pause());

  // ---------- 選單裡的那一頁 ----------
  const view = document.createElement("div");
  view.id = "view-teach"; view.className = "view hide";
  document.querySelector("#appView main").appendChild(view);
  T.render = function () {
    const key = T.n + "|" + window.LANG;
    if (view.dataset.key === key) return;                 // 沒換影片、沒換語言就不重畫，才不會播到一半斷掉
    view.dataset.key = key;
    free(view);
    const n = T.n;
    if (!n) {
      view.innerHTML = `<div class="tc">${CATS.map((c) => `<h2>${c[vi() ? 1 : 0]}</h2><div class="tc-list">${c[2].map((i) =>
        `<button type="button" class="tc-item" data-n="${i}"><div class="tc-ic">${LIST[i - 1][0]}</div><div><b>${title(i)}</b><span>${when(i)}</span></div></button>`).join("")}</div>`).join("")}</div>`;
    } else {
      const k = ORDER.indexOf(n), fs = files(n), prev = ORDER[k - 1], next = ORDER[k + 1];
      view.innerHTML = `<div class="tc-one"><button type="button" class="btn ghost tc-back" data-n="0">${t("tc_back")}</button>
        <h2>${title(n)}</h2><p class="tc-when">${when(n)}</p>
        ${fs.map((f, i) => (fs.length > 1 ? `<div class="tc-part">${"①②③④⑤"[i]} ${PART[f][vi() ? 1 : 0]}</div>` : "") + videoHtml(f)).join("")}
        <div class="tc-nav">${prev ? `<button type="button" class="btn ghost" data-n="${prev}">${t("tc_prev")}</button>` : "<span></span>"}${next ? `<button type="button" class="btn primary" data-n="${next}">${t("tc_next")}</button>` : ""}</div></div>`;
      bind(view);
    }
    view.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => T.show(Number(b.dataset.n))));
  };
  T.show = (n) => { if (!T.n) T._y = window.scrollY; T.n = n; T.render(); window.scrollTo(0, n ? 0 : T._y || 0); };

  const go = App.go;
  App.go = function (v) {
    T.stop();
    if (v === "teach") { T.n = 0; T._y = 0; }             // 從選單點進來一律先看目錄
    const r = go.apply(this, arguments);
    if (v === "teach") window.scrollTo(0, 0);
    return r;
  };
  const draw = window.renderActiveView;
  window.renderActiveView = function () {
    if (App.ME && App.activeView === "teach") { App.paintMe(); return T.render(); }
    return draw.apply(this, arguments);
  };
  // 影片播放中不要自動更新網頁
  const busy = App.busy;
  App.busy = () => busy() || [...document.querySelectorAll(".tc-v video")].some((v) => !v.paused);

  // ---------- 登入頁：只播「登入」那一支 ----------
  T.login = function () {
    const m = document.createElement("div");
    m.id = "tcModal"; m.className = "modal";
    m.innerHTML = `<div class="modal-card"><h3 style="margin:0 0 12px">${title(1)}</h3>${videoHtml("01")}<button type="button" class="btn primary block" data-x>${t("tc_close")}</button></div>`;
    document.body.appendChild(m);
    bind(m);
    const close = () => { free(m); m.remove(); };
    m.querySelector("[data-x]").onclick = close;
    m.onclick = (e) => { if (e.target === m) close(); };
    const p = m.querySelector("video").play(); if (p) p.catch(() => {});      // 有些手機不讓自動播，就等他自己按
  };
  const link = document.createElement("button");
  link.type = "button"; link.className = "tc-link"; link.dataset.i18n = "tc_login"; link.textContent = t("tc_login");
  link.onclick = T.login;
  document.querySelector("#loginForm").after(link);
})();
