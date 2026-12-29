// ============================================================
//  RD 工作量分析（週／月）— 主管看兩人；兩位 RD 本人只看自己的（資料庫本來就只讓員工讀自己的報工）
//  只讀現有資料，不寫入、不改資料表；選單與頁面框都由本檔自己掛上。
//  一頁橫式：兩人各一個圓餅圖看時間花在哪，點一塊看工單明細。
//  案件＝期間內有報工的不重複工單（跨多天仍算 1 件）。耗時不等於難度。
// ============================================================
(function () {
  const RD = (window.RDLoad = { mode: "week", anchor: null, filter: {}, charts: [], showAll: false, seq: 0 });
  // 要分析的 RD（employees.id）。要增減改這裡
  RD.PEOPLE = [
    { id: "2cd6adb8-31b1-4931-ab06-2f368178d561", name: "鍾政興", color: "#60a5fa" },
    { id: "4a2b53df-36e9-4003-8b14-d31b81e55462", name: "劉義春", color: "#34d399" },
  ];
  // 這個人看得到誰的資料
  RD.visible = () => !App.ME ? [] : App.can("daily", "v") ? RD.PEOPLE : RD.PEOPLE.filter((x) => x.id === App.ME.id);
  // 工作類型＝報工選的工站。清單以外的站併到「其他工站」；要單獨列出就在這裡加一行
  RD.TYPES = [
    ["畫圖-客戶給圖畫圖", "#38bdf8"], ["畫圖-客戶給樣品", "#818cf8"], ["畫圖-從頭到尾設計", "#c084fc"],
    ["開工作單", "#94a3b8"], ["開製程單", "#f472b6"], ["製作品檢單", "#fbbf24"], ["開製程單＋品管單", "#f87171"],
    ["報價", "#fb923c"], ["品包", "#2dd4bf"], ["協助生產管理", "#22d3ee"], ["巡檢", "#a3e635"], ["組裝", "#d6a35c"], ["其他工站", "#64748b"],
  ].map(([k, c]) => ({ k, c }));
  RD.typeOf = (j) => { const i = RD.TYPES.findIndex((t) => t.k === j.station); return i < 0 ? RD.TYPES.length - 1 : i; };

  // 圓餅圖的分類：[名稱, 哪些工站, 單位, 數量只算哪些工站, 顏色]
  RD.GROUPS = [
    ["畫圖", (s) => s.startsWith("畫圖"), "張", null, "#3b82f6"],
    ["開單", (s) => ["開工作單", "開製程單", "開製程單＋品管單"].includes(s), "張", null, "#f59e0b"],
    ["製作品檢單", (s) => s === "製作品檢單", "張", null, "#f472b6"],
    ["品包組裝", (s) => s === "品包" || s === "組裝", "顆", (s) => s === "品包", "#10b981"],
    ["支援、其他", () => true, "", null, "#a78bfa"],
  ].map(([k, f, u, q, c]) => ({ k, f, u, q: q || f, c }));
  RD.groupOf = (station) => RD.GROUPS.findIndex((g) => g.f(station || ""));

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const md = (d) => d.getMonth() + 1 + "/" + d.getDate();
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

  RD.period = function () {
    const a = RD.anchor || new Date();
    if (RD.mode === "week") { const s = monday(a); return { s, e: addDays(s, 7), label: md(s) + "～" + md(addDays(s, 6)) }; }
    const s = new Date(a.getFullYear(), a.getMonth(), 1);
    return { s, e: new Date(a.getFullYear(), a.getMonth() + 1, 1), label: a.getFullYear() + " 年 " + (a.getMonth() + 1) + " 月" };
  };
  // 拿來比較的上一週／上一月。本期還沒過完時，只比同樣長度的期間
  RD.prev = function (p) {
    const week = RD.mode === "week", now = new Date();
    const s = week ? addDays(p.s, -7) : new Date(p.s.getFullYear(), p.s.getMonth() - 1, 1);
    const e = now < p.e ? new Date(Math.min(+p.s, +s + (now - p.s))) : p.s;
    return { s, e, label: (week ? "比上週" : "比上月") + (now < p.e ? "同期" : "") };
  };
  const historyStart = (p) => RD.prev(p).s;
  const diff = (min, was) => {
    const d = +hr(min) - +hr(was);
    return Math.abs(d) < 0.05 ? "持平" : (d > 0 ? "▲ " : "▼ ") + Math.abs(d).toFixed(1);
  };

  // ---------- 耗時（小時的依據） ----------
  // 合併報工用分攤工時；跨夜超過 10 小時視為忘記按結束，不計；
  // 同一人同時段多筆、加起來超過實際經過時間時，按比例縮回
  RD.hours = function (jobs) {
    const skipped = [], byEmp = {};
    jobs.forEach((j) => {
      j.min = Number(j.alloc_minutes != null ? j.alloc_minutes : j.work_minutes) || 0;
      if (!j.end_at) return;
      if (j.min > 600 && fmtDate(j.start_at) !== fmtDate(j.end_at)) { j.min = 0; skipped.push(j); return; }
      if (fmtDate(j.start_at) !== fmtDate(j.end_at)) return;   // 跨天的不併組，否則會把好幾天串成一組而漏扣
      (byEmp[j.employee_id] = byEmp[j.employee_id] || []).push(j);
    });
    const cut = [];
    Object.values(byEmp).forEach((list) => {
      list.sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
      let group = [], end = 0;
      const flush = () => {
        if (group.length < 2) return;
        const span = (end - new Date(group[0].start_at)) / 60000, sum = group.reduce((a, j) => a + j.min, 0);
        if (sum > span + 1) group.forEach((j) => { cut.push({ j, min: j.min * (1 - span / sum) }); j.min *= span / sum; });
      };
      list.forEach((j) => {
        const from = +new Date(j.start_at), to = +new Date(j.end_at);
        if (group.length && from < end) { group.push(j); end = Math.max(end, to); }
        else { flush(); group = [j]; end = to; }
      });
      flush();
    });
    return { skipped, cut };
  };
  const hr = (min) => (min / 60).toFixed(1);

  // ---------- 統計（週、月、趨勢全部走同一套） ----------
  RD.cases = function (jobs, pid, s, e) {
    const map = new Map();
    jobs.forEach((j) => {
      const at = new Date(j.start_at);
      if (j.employee_id !== pid || at < s || at >= e || !j.formal) return;
      let c = map.get(j.work_order_no);
      if (!c) map.set(j.work_order_no, (c = { no: j.work_order_no, pid, types: new Set(), days: new Set(), n: 0, stations: new Set(), contents: new Set(), open: false, min: 0, last: at }));
      c.types.add(RD.typeOf(j));
      c.days.add(fmtDate(at)); c.n++; c.min += j.min || 0; c.stations.add(j.station);
      if (j.work_content && !/^[0-9]?$/.test(j.work_content.trim())) c.contents.add(j.work_content.trim());
      if (j.status !== "done") c.open = true;
      if (at > c.last) c.last = at;
    });
    return [...map.values()];
  };

  // ---------- 讀資料（全部唯讀） ----------
  async function pages(make) {
    let out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await make().range(i, i + 999);
      if (error) throw error;
      out = out.concat(data || []);
      if (!data || data.length < 1000) return out;
    }
  }
  RD.fetch = async function (p) {
    const ids = RD.visible().map((x) => x.id);
    const cols = "id,employee_id,work_order_no,station,status,start_at,work_content,job_kind,voided_at,end_at,work_minutes,alloc_minutes,qty";
    const [jobs, open, asg] = await Promise.all([
      pages(() => sb.from("jobs").select(cols).in("employee_id", ids).gte("start_at", historyStart(p).toISOString()).lt("start_at", p.e.toISOString()).order("start_at").order("id")),
      pages(() => sb.from("jobs").select("id,employee_id,work_order_no,status,voided_at").in("employee_id", ids).in("status", ["running", "paused"]).order("id")),
      pages(() => sb.from("assignments").select("id,employee_id,work_order_no").in("employee_id", ids).order("id")),
    ]);
    const nos = [...new Set(jobs.concat(asg).map((j) => j.work_order_no))];
    const wo = {};
    for (let i = 0; i < nos.length; i += 200) {
      const { data, error } = await sb.from("work_orders").select("work_order_no,customer,product_name,sku").in("work_order_no", nos.slice(i, i + 200));
      if (error) throw error;
      (data || []).forEach((w) => (wo[w.work_order_no] = w));
    }
    const live = jobs.filter((j) => !j.voided_at && j.status !== "void");
    // 正式工單：系統裡有，或符合工單號格式（舊單可能已清掉）。「報價、開會」這類文字不算案件
    const adj = RD.hours(live);
    live.forEach((j) => (j.formal = !!wo[j.work_order_no] || /^(A\d{4}|\d{5})$/.test(j.work_order_no)));
    const gone = asg.length ? await App.shippedSet(asg.map((a) => a.work_order_no)) : new Set();
    return { jobs: live, adj, open: open.filter((j) => !j.voided_at), asg: asg.filter((a) => !gone.has(a.work_order_no)), wo };
  };

  // ---------- 畫面 ----------
  const css = `
  #view-rdload .rd-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
  #view-rdload .rd-pick{display:flex;flex-wrap:wrap;gap:6px}
  #view-rdload .rd-pick .btn{padding:6px 9px;font-size:14px}
  #view-rdload .rd-bar .btn{padding:6px 12px;font-size:15px}
  #view-rdload .rd-seg .btn.on{background:var(--primary);border-color:var(--primary);color:#fff}
  #view-rdload .card{margin:0;min-width:0;padding:10px 14px}
  #view-rdload .rd-2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px}
  #view-rdload .rd-main{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(0,1fr);gap:10px}
  #view-rdload .rd-who{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;font-size:14px;color:var(--muted)}
  #view-rdload .rd-who b{color:var(--txt)}
  #view-rdload .rd-who .n{font-size:19px;font-weight:700}
  #view-rdload .rd-who .h{font-size:32px;font-weight:800;line-height:1.1;margin-right:-10px}
  #view-rdload .rd-row{display:grid;grid-template-columns:minmax(0,1fr) 116px minmax(0,1fr);align-items:center;width:100%;min-height:44px;border:0;border-top:1px solid var(--line);background:none;color:var(--txt);font:inherit;font-size:14px;padding:0;cursor:pointer}
  #view-rdload .rd-row:hover,#view-rdload .rd-row.on{background:var(--card2)}
  #view-rdload .rd-row .k{text-align:center;font-weight:700}
  #view-rdload .rd-side{display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap}
  #view-rdload .rd-side.l{flex-direction:row-reverse}
  #view-rdload .rd-side i{display:block;height:16px;border-radius:4px;flex:none}
  #view-rdload .rd-side b{font-size:17px}
  #view-rdload .rd-side small{color:var(--muted);font-size:13px}
  #view-rdload h3{margin:0 0 6px;font-size:16px}
  #view-rdload .rd-col{display:flex;flex-direction:column;gap:10px;min-width:0}
  #view-rdload .rd-chart{position:relative;height:320px}
  #view-rdload .rd-pie{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:10px;align-items:center}
  #view-rdload .rd-leg{display:flex;justify-content:space-between;align-items:baseline;gap:6px;width:100%;border:0;border-top:1px solid var(--line);background:none;color:var(--txt);font:inherit;font-size:15px;padding:7px 0;cursor:pointer;text-align:left}
  #view-rdload .rd-leg i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:7px}
  #view-rdload .rd-leg b{font-size:22px}
  #view-rdload .rd-leg>span:last-child{white-space:nowrap;flex:none}
  #view-rdload .rd-leg>span:last-child{text-align:right}
  #view-rdload .rd-leg>span:last-child small{margin:0}
  #view-rdload .rd-leg small{display:block;color:var(--muted);font-size:13px;margin-left:19px}
  #view-rdload ul{margin:0;padding-left:18px;font-size:14px;line-height:1.55}
  #view-rdload .rd-foot{display:flex;gap:12px;align-items:center;justify-content:space-between;margin:8px 0 0;font-size:13px;color:var(--muted)}
  #view-rdload table{width:100%;border-collapse:collapse;font-size:15px}
  #view-rdload th,#view-rdload td{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:top}
  #view-rdload th{color:var(--muted);font-weight:600;white-space:nowrap}
  #view-rdload .rd-tag{display:inline-block;border-radius:6px;padding:1px 7px;font-size:13px;color:#0b1220;font-weight:700;white-space:nowrap}
  @media(max-width:900px){#view-rdload .rd-2,#view-rdload .rd-pie{grid-template-columns:1fr}}`;

  function box() {
    let v = document.getElementById("view-rdload");
    if (v) return v;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    v = document.createElement("div"); v.id = "view-rdload"; v.className = "view";
    document.getElementById("view-board").parentNode.appendChild(v);
    return v;
  }
  const loadChart = () => window.Chart ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "js/vendor/chart.umd.min.js?v=101"; s.onload = ok; s.onerror = no; document.head.appendChild(s);
  });
  // 在圓餅上直接寫名稱和百分比（太小的不寫）
  const sliceText = { id: "rdSliceText", afterDatasetsDraw(c) {
    const g = c.ctx, data = c.data.datasets[0].data, sum = data.reduce((a, v) => a + v, 0);
    c.getDatasetMeta(0).data.forEach((arc, i) => {
      if (!sum || data[i] / sum < 0.07) return;
      const at = arc.tooltipPosition();
      g.save(); g.textAlign = "center"; g.fillStyle = "#0b1220";
      g.font = "700 15px 'Microsoft JhengHei',sans-serif"; if (data[i] / sum >= 0.15) g.fillText(c.data.labels[i].split("、")[0], at.x, at.y - 4);
      g.font = "800 20px 'Segoe UI',sans-serif"; g.fillText(Math.round((data[i] / sum) * 100) + "%", at.x, at.y + 18);
      g.restore();
    });
  } };
  function chart(id, data, onPick) {
    RD.charts.push(new Chart(document.getElementById(id), { type: "pie", data, plugins: [sliceText], options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => " " + c.parsed + " 小時" } } },
      onClick: (ev, els) => { if (els.length) onPick(els[0].index); },
    } }));
  }
  const pick = (f) => {
    RD.filter = f; RD.showAll = false; drawDetail();
    const el = document.getElementById("rdDetail"); el.hidden = false; el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  RD.render = async function () {
    const v = box();
    if (!RD.visible().length) { v.innerHTML = '<p class="muted">這一頁只開給主管和 RD。</p>'; return; }
    if (!RD.anchor) RD.anchor = addDays(new Date(), -1);   // 預設看到昨天：週一看上週、1 號看上月，一早打開才不會是空的
    const p = RD.period(), seq = ++RD.seq;
    const week = RD.mode === "week";
    // 直接列出可選的週（近 8 週）或月份（近 6 個月），不用自己按日期
    const n = week ? 8 : 6, now = new Date();
    const list = [];
    for (let k = n - 1; k >= 0; k--) {
      const back = k + (RD.page || 0) * n;
      const d = week ? addDays(monday(now), -7 * back) : new Date(now.getFullYear(), now.getMonth() - back, 1);
      list.push({ d, on: +d === +p.s, label: week ? md(d) + "～" + md(addDays(d, 6)) : d.getFullYear() + "/" + (d.getMonth() + 1) + " 月" });
    }
    v.innerHTML = `
      <div class="rd-bar">
        <span class="rd-seg"><button class="btn${week ? " on" : ""}" data-mode="week">週檢視</button> <button class="btn${week ? "" : " on"}" data-mode="month">月檢視</button></span>
        <button class="btn" data-page="1">◀ 更早</button>
        <span class="rd-seg rd-pick">${list.map((x) => `<button class="btn${x.on ? " on" : ""}" aria-pressed="${x.on}" data-at="${+x.d}">${x.label}</button>`).join("")}</span>
        ${RD.page ? '<button class="btn" data-page="-1">較新 ▶</button>' : ""}
      </div>
      <div id="rdBody"><p class="muted">讀取中…</p></div>`;
    v.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { RD.mode = b.dataset.mode; RD.page = 0; RD.filter = {}; RD.render(); }));
    v.querySelectorAll("[data-at]").forEach((b) => (b.onclick = () => { RD.anchor = new Date(+b.dataset.at); RD.filter = {}; RD.render(); }));
    v.querySelectorAll("[data-page]").forEach((b) => (b.onclick = () => { RD.page = (RD.page || 0) + +b.dataset.page; RD.render(); }));
    try {
      const [data] = await Promise.all([RD.fetch(p), loadChart()]);
      if (seq !== RD.seq) return;   // 使用者已經切到別的期間
      RD.data = data; RD.p = p;
      drawBody();
    } catch (err) {
      if (seq === RD.seq) v.querySelector("#rdBody").innerHTML = '<p class="muted">資料讀取失敗：' + esc(err.message || err) + "</p>";
    }
  };

  // 這段期間扣掉了什麼，寫給主管看
  function adjNote() {
    const { adj } = RD.data, p = RD.p, inP = (j) => new Date(j.start_at) >= p.s && new Date(j.start_at) < p.e;
    const cut = adj.cut.filter((x) => inP(x.j)).reduce((a, x) => a + x.min, 0), skip = adj.skipped.filter(inP).length;
    const out = [cut >= 6 && "已扣除同時段重複計時 " + hr(cut) + " 小時", skip && "跨夜忘記結束 " + skip + " 筆不計"].filter(Boolean);
    return out.length ? "（" + out.join("、") + "）" : "";
  }

  function drawBody() {
    const { jobs, open, asg } = RD.data, p = RD.p, week = RD.mode === "week";
    RD.charts.forEach((c) => c.destroy()); RD.charts = [];
    const sum = (list) => list.reduce((a, j) => a + j.min, 0);
    const P = RD.visible().map((x) => {
      const cs = RD.cases(jobs, x.id, p.s, p.e);
      const mine = jobs.filter((j) => j.employee_id === x.id && new Date(j.start_at) >= p.s && new Date(j.start_at) < p.e);
      const rest = {};
      mine.filter((j) => RD.groupOf(j.station) === RD.GROUPS.length - 1).forEach((j) => {
        const k = j.station === "其他" && j.work_content ? "其他站（" + j.work_content + "）" : j.station;
        rest[k] = (rest[k] || 0) + j.min;
      });
      const q = RD.prev(p), before = jobs.filter((j) => j.employee_id === x.id && new Date(j.start_at) >= q.s && new Date(j.start_at) < q.e);
      return Object.assign({}, x, {
        was: sum(before), wasG: RD.GROUPS.map((g, i) => sum(before.filter((j) => RD.groupOf(j.station) === i))),
        restText: Object.entries(rest).filter((e) => e[1] >= 3).sort((a, b) => b[1] - a[1]).map(([k, m]) => k + " " + hr(m)).join("、"),
        cs, days: new Set(mine.map((j) => fmtDate(j.start_at))).size, min: sum(mine),
        other: mine.filter((j) => !j.formal),
        rest: mine.filter((j) => RD.groupOf(j.station) === RD.GROUPS.length - 1),
        open: new Set(open.filter((j) => j.employee_id === x.id).map((j) => j.work_order_no)).size,
        asg: new Set(asg.filter((a) => a.employee_id === x.id).map((a) => a.work_order_no)).size,
        g: RD.GROUPS.map((g, i) => {
          const l = mine.filter((j) => RD.groupOf(j.station) === i);
          if (g.k === "開單" || g.k === "製作品檢單") return { min: sum(l), qty: new Set(l.map((j) => j.work_order_no)).size };   // 開單數工單號，不加總數量欄
          return { min: sum(l), qty: Math.round(l.filter((j) => g.q(j.station || "")).reduce((a, j) => a + (Number(j.qty) || 0), 0)) };
        }),
      });
    });
    RD.P = P;
    RD.shared = new Set(P.length < 2 ? [] : P[0].cs.map((c) => c.no).filter((no) => P[1].cs.some((c) => c.no === no)));
    document.getElementById("rdBody").innerHTML = `
      <div class="rd-2"${P.length < 2 ? ' style="grid-template-columns:1fr"' : ""}>${P.map((x, k) => `
        <div class="card">
          <div class="rd-who"><span class="n" style="color:${x.color}">${x.name}</span><b class="h">${hr(x.min)}</b><span>小時</span><span>平均一天 <b>${x.days ? hr(x.min / x.days) : "0.0"}</b></span><span>工單 <b>${x.cs.length}</b> 張</span><span>手上 <b>${x.open}</b> 件</span><span>${x.was ? RD.prev(p).label + " <b>" + diff(x.min, x.was) + "</b>" : (week ? "上週沒紀錄" : "上月沒紀錄")}</span></div>
          ${x.min ? `<div class="rd-pie"><div class="rd-chart"><canvas id="rdPie${k}" role="img" aria-label="${x.name}時間分配：${RD.GROUPS.map((g, i) => g.k + " " + pct(x.g[i].min, x.min) + "%").join("、")}"></canvas></div>
            <div>${RD.GROUPS.map((g, i) => `<button class="rd-leg" data-k="${k}" data-g="${i}"><span><i style="background:${g.c}"></i>${g.k}${g.u && x.g[i].qty ? `<small>完成 ${x.g[i].qty} ${g.u}</small>` : ""}${i === RD.GROUPS.length - 1 && x.restText ? `<small>${esc(x.restText)}</small>` : ""}</span><span><b>${hr(x.g[i].min)}</b> 小時${x.was ? `<small>${diff(x.g[i].min, x.wasG[i])}</small>` : ""}</span></button>`).join("")}</div></div>`
          : '<p class="muted">這段期間沒有報工紀錄。</p>'}
        </div>`).join("")}
      </div>
      <div class="rd-foot"><span>開單＝工作單、製程單（含附的品管單）；支援、其他＝協助生產管理、報價、巡檢、開會等。耗時是報工開著的時間${adjNote()}，不代表難度。▲▼＝${RD.prev(p).label}多／少幾小時。</span><button class="btn" id="rdAll" style="white-space:nowrap">看工單明細</button></div>
      <div class="card" id="rdDetail" style="margin-top:10px" hidden></div>`;
    document.querySelectorAll("#view-rdload .rd-leg").forEach((r) => (r.onclick = () => pick({ pid: P[+r.dataset.k].id, group: +r.dataset.g })));
    document.getElementById("rdAll").onclick = () => pick({});
    P.forEach((x, k) => x.min && chart("rdPie" + k,
      { labels: RD.GROUPS.map((g) => g.k), datasets: [{ data: x.g.map((v) => +hr(v.min)), backgroundColor: RD.GROUPS.map((g) => g.c), borderColor: "#141d2e", borderWidth: 2 }] },
      (i) => pick({ pid: x.id, group: i })));
    drawDetail();
  }

  function drawDetail() {
    const el = document.getElementById("rdDetail"), f = RD.filter, p = RD.p, wo = RD.data.wo;
    const who = RD.P.filter((x) => !f.pid || x.id === f.pid);
    const rows = who.flatMap((x) => RD.cases(RD.data.jobs, x.id, f.s || p.s, f.e || p.e))
      .filter((c) => f.group == null || [...c.stations].some((st) => RD.groupOf(st) === f.group))
      .sort((a, b) => b.min - a.min || b.last - a.last);
    const shown = RD.showAll ? rows : rows.slice(0, 20);
    const cond = [f.pid && who[0].name, f.s && md(f.s) + "～" + md(addDays(f.e, -1)), f.group != null && RD.GROUPS[f.group].k].filter(Boolean).join("・");
    const other = {};
    who.forEach((x) => x.other.forEach((j) => { const k = x.name + "｜" + j.work_order_no; other[k] = (other[k] || 0) + 1; }));
    el.innerHTML = `
      <div class="rd-bar"><h3 style="margin:0">案件明細（${rows.length} 件）${cond ? "：" + esc(cond) : ""}</h3>${cond ? '<button class="btn" id="rdClear">看全部</button>' : ''}</div>
      <div style="overflow-x:auto"><table>
        <thead><tr><th>工單</th><th>RD</th><th>工站</th><th>客戶／品名</th><th>作業內容</th><th>耗時(小時)</th><th>投入天數</th><th>次數</th></tr></thead>
        <tbody>${shown.map((c) => {
          const w = wo[c.no] || {}, x = RD.P.find((q) => q.id === c.pid), tags = [...c.types].sort((a, b) => a - b).map((i) => `<span class="rd-tag" style="background:${RD.TYPES[i].c}">${RD.TYPES[i].k}</span>`).join(" ");
          return `<tr><td><b>${esc(c.no)}</b>${c.open ? '<br><span class="muted">進行中</span>' : ""}${RD.shared.has(c.no) ? '<br><span class="muted">共同案件</span>' : ""}</td>
            <td style="white-space:nowrap">${x.name}</td><td>${tags}</td>
            <td>${esc(w.customer || "—")}<br><span class="muted">${esc(w.product_name || "")}</span></td>
            <td>${esc([...c.contents].join("、") || "（未填）")}</td>
            <td>${hr(c.min)}</td><td>${c.days.size}</td><td>${c.n}</td></tr>`;
        }).join("") || '<tr><td colspan="8" class="muted">沒有符合的案件</td></tr>'}</tbody>
      </table></div>
      ${rows.length > shown.length ? `<p><button class="btn" id="rdMore">顯示全部 ${rows.length} 件</button></p>` : ""}
      ${Object.keys(other).length ? `<p class="muted" style="font-size:14px">本期非案件工作（不計件）：${Object.entries(other).map(([k, n]) => esc(k) + " " + n + " 次").join("、")}</p>` : ""}`;
    const clear = el.querySelector("#rdClear"), more = el.querySelector("#rdMore");
    if (clear) clear.onclick = () => { RD.filter = {}; drawDetail(); };
    if (more) more.onclick = () => { RD.showAll = true; drawDetail(); };
  }

  // ---------- 掛到系統上 ----------
  if (window.I18N) { window.I18N.zh.nav_rdload = "RD 工作量"; window.I18N.vi.nav_rdload = "Khối lượng RD"; }
  const grp = window.Nav && Nav.GROUPS.find((g) => g.key === "watch");
  if (grp) {
    grp.items.push({ view: "rdload", label: "nav_rdload" });
    const see = Nav.canSee;
    Nav.canSee = (it) => (it.view === "rdload" ? RD.visible().length > 0 : see(it));
  }
  const prev = window.renderActiveView;
  window.renderActiveView = function () {
    if (App.ME && App.activeView === "rdload") return RD.render();
    return prev.apply(this, arguments);
  };
  box().classList.add("hide");
})();
