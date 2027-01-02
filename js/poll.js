// ============================================================
//  自動更新：所有頁面的更新頻率都在這裡設定（2027-01-03，省 Supabase 流量）
//   ・頁面在背景時不抓；切回來時，離上次更新滿 5 分鐘才補抓一次
//   ・同一份資料上一次還沒抓完，不會同時再抓第二次
//   ・所有看板、主管首頁只在 FROM～TO 自動更新；時段外打開網頁、按重新整理照樣抓得到
// ============================================================
(() => {
  const CFG = { MIN: 5, EMP_MIN: 30, FROM: "08:00", TO: "21:00" };      // 看板、主管首頁、紅單補查幾分鐘一次；員工名單留幾分鐘；自動更新時段

  const today = (hm) => { const [h, m] = hm.split(":").map(Number), d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
  const isOpen = () => { const n = Date.now(); return n >= today(CFG.FROM) && n < today(CFG.TO); };

  // make(讀資料的函式, 什麼時候可以自動更新, 是否全天) → 換成「不會重複送」的版本，按鈕、存檔後也用它；.start() 開始自動更新、.stop() 停止
  const on = new Set();
  function make(fn, when, allDay) {
    let cur = null, next = null;
    const go = () => { run.at = Date.now(); next = null; const p = (cur = Promise.resolve().then(fn).finally(() => { if (cur === p) cur = null; })); return p; };
    const stuck = () => cur && Date.now() - run.at > 60000;                      // 網路卡住超過 1 分鐘沒回應：不再等它，可以重抓
    // 正在抓的時候又要求更新（例如剛存檔）：等這次抓完再抓一次，才看得到剛存的內容
    const run = () => { if (stuck()) cur = next = null; return next || (cur ? (next = cur.then(go, go)) : go()); };
    run.at = 0;
    run.tick = () => { if (!document.hidden && (!cur || stuck()) && (allDay || isOpen()) && Date.now() - run.at >= CFG.MIN * 60000 && (!when || when())) run().catch((e) => console.error(e)); };
    run.start = () => { on.add(run); };
    run.stop = () => { on.delete(run); };
    return run;
  }
  const all = () => on.forEach((r) => r.tick());
  let timer = setInterval(all, 10000);                                          // 只是看時間到了沒，不連線
  document.addEventListener("visibilitychange", () => { if (!document.hidden) all(); });
  window.addEventListener("pagehide", () => { clearInterval(timer); timer = null; });
  window.addEventListener("pageshow", () => { if (!timer) timer = setInterval(all, 10000); });

  // 員工名單：全部的人（含停用），30 分鐘內不重抓。改過員工資料要呼叫 empsChanged()，這台瀏覽器開著的頁面都會重抓
  const KEY = "emp_ver", ver = () => { try { return localStorage.getItem(KEY) || ""; } catch (_) { return ""; } };
  let E = null;
  function emps() {
    if (E && E.ver === ver() && Date.now() - E.at < CFG.EMP_MIN * 60000) return E.p;
    const mine = (E = { at: Date.now(), ver: ver() });
    mine.p = Promise.resolve(sb.from("employees").select("id,account,name,role,active,created_at,report_exempt").order("account")).then((r) => {
      if (r.error && E === mine) E = null;                                      // 沒抓到就不留，下次再試
      return r;
    }, (error) => { if (E === mine) E = null; return { data: null, error }; });
    return mine.p;
  }
  const clear = () => { E = null; };
  const empsChanged = () => { clear(); try { localStorage.setItem(KEY, String(Date.now())); } catch (_) {} };
  try { sb.auth.onAuthStateChange((e) => { if (e === "SIGNED_OUT") clear(); }); } catch (_) {}      // 換人登入不沿用

  // 巡檢表用紙本還是線上：false＝紙本（APP 不跳巡檢表、不提醒漏填，紅單在 APP 開）；true＝線上（按開始巡檢就打開巡檢表，紅單在巡檢表一起開）
  const QC_ONLINE = false;

  window.Poll = { QC_ONLINE, CFG, make, isOpen, openFrom: () => today(CFG.FROM), emps, empsChanged };
})();
