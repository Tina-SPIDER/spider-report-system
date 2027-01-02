// 生產排程看板：讀資料、四種檢視、拖曳排序、調整交期（存 plan_orders，不動 work_orders）
(() => {
  const $ = (id) => document.getElementById(id), R = window.PlanRules, PRE = window.PLAN_PREVIEW;   // PLAN_PREVIEW：本機預覽檔用
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n) => Number(n || 0).toLocaleString("en-US");
  const DAY = 864e5, dn = (s) => Math.round(Date.parse(s) / DAY), ds = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const wd = (s) => "日一二三四五六"[new Date(s + "T00:00:00Z").getUTCDay()];
  const md = (s) => (!s ? "—" : R.isDate(s) ? `${s.slice(0, 4) === today.slice(0, 4) ? "" : s.slice(0, 4) + "/"}${+s.slice(5, 7)}/${+s.slice(8, 10)}` : esc(s));
  const ts = (t) => (t ? `${md(R.dayOf(Date.parse(t)))} ${new Date(Date.parse(t) + 8 * 36e5).toISOString().slice(11, 16)}` : "");
  const hm = (m) => (m >= 60 ? `${num(Math.round(m / 6) / 10)} 小時` : `${Math.round(m)} 分`);
  // 檢視習慣：存在這台電腦，照登入的帳號分開記（uid）
  let uid = "";
  const keep = { get: (k, d) => { try { return localStorage.getItem(`plan_${uid}_${k}`) || d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(`plan_${uid}_${k}`, v); } catch { /* 無痕模式 */ } } };

  let D = null, V = null, today = "", loadedAt = "", canEdit = !!PRE, canAsg = !!PRE, noTable = false, busy = false, saving = 0;
  let view = "gantt", sort = "", pick = "all", at = "", q = "", mine = false, open = "", tw = 46, dw = 46;                    // tw＝一天想要多寬，dw＝排滿畫面後實際多寬
  const VIEWS = { boss: "主管總覽", gantt: "甘特圖", cards: "卡片看板", list: "清單表格", load: "產能負荷", people: "人員派工" };
  const F = { all: () => true, late: (x) => x.left != null && x.left < 0, soon: (x) => x.left != null && x.left >= 0 && x.left <= R.CFG.soonDays, os: (x) => x.os, stuck: (x) => x.stuck, adj: (x) => x.adjusted, unset: (x) => x.unset };
  function habits() {                                                              // 讀回這個帳號上次的看法
    view = new URLSearchParams(location.search).get("view") || keep.get("view", "boss"); if (!VIEWS[view]) view = "boss";
    sort = keep.get("sort", ""); pick = keep.get("pick", "all"); if (!F[pick]) pick = "all";
    mine = keep.get("mine", "") === "1"; tw = Number(keep.get("dw", 46)) || 46; setLeft(Number(keep.get("left", 0)));
  }

  // ---------- 目前要顯示的工單（四種檢視共用） ----------
  const full = () => R.sorted(V.rows, sort);
  function shown() {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return full().filter((x) => F[pick](x) && (!at || at.wos.has(x.wo)) && (!mine || x.asg.some((a) => a.employee_id === D.uid)) &&
      words.every((k) => `${x.wo} ${x.cust} ${x.name} ${x.at} ${x.group} ${x.who} ${x.asg.map((a) => a.who).join(" ")}`.toLowerCase().includes(k)));
  }
  const get = (wo) => V.rows.find((x) => x.wo === wo);

  // ---------- 小零件 ----------
  const rel = (x) => (x.left == null ? "" : x.left < 0 ? `晚 ${-x.left} 天` : x.left === 0 ? "今天交" : `剩 ${x.left} 天`);
  const dueBtn = (x, tag = "button") => (canEdit && tag === "button" ? `<button type="button" class="due" data-due="${esc(x.wo)}" aria-label="修改 ${esc(x.wo)} 的交期">${x.due ? md(x.due) : "填交期"}</button>` : `<span class="due">${x.due ? md(x.due) : "沒有交期"}</span>`);
  const was = (x) => (x.adjusted ? `<span class="was"><i class="dia"></i>原 ${md(x.orig)}</span>` : "");
  const TC = { stuck: "y", os: "v", ready: "g", doing: "b", new: "" };
  const state = (x) => `<span class="tag ${x.label === "異常處理中" || x.label === "停滯" ? "r" : TC[x.phase]}">${x.label}</span>`;
  const warnTags = (x) => x.tags.filter(([, t]) => t !== x.label && t !== "停滯").map(([c, t]) => `<span class="tag ${c}">${esc(t)}</span>`).join(" ");
  const mover = (x) => (canEdit ? `<div class="mv"><button type="button" class="grip" data-grip aria-label="拖曳 ${esc(x.wo)} 調整順序" title="按住上下拖曳">⋮⋮</button><button type="button" data-mv="-1" aria-label="${esc(x.wo)} 往上移">↑</button><button type="button" data-mv="1" aria-label="${esc(x.wo)} 往下移">↓</button></div>` : "");
  const todo = (x) => (x.hereMin ? `<small>這站未做 ${x.hereGuess ? "估 " : ""}${hm(x.hereMin)}</small>` : "");
  // 派給誰、哪一天
  const who1 = (a) => `${esc(a.who)}${a.due_date ? " " + md(a.due_date) : ""}`, whos = (l) => (l.length > 1 && new Set(l.map((a) => a.due_date)).size < 2 ? l.map((a) => esc(a.who)).join("、") + (l[0].due_date ? " " + md(l[0].due_date) : "") : l.map(who1).join("、"));
  const asgBtn = (x) => { const l = x.nowAsg; if (x.finished || (x.os && !x.asg.length)) return ""; return canAsg ? `<button type="button" class="due asg${l.length ? "" : " no"}" data-asg="${esc(x.wo)}" aria-label="${esc(x.wo)} 派工">${l.length ? "派 " + whos(l) : "＋ 派工"}</button>` : l.length ? `<span class="due">派 ${whos(l)}</span>` : ""; };
  const pct = (x) => (x.pct == null ? "無製程單" : x.pct + "%");

  // ---------- 畫面 ----------
  function render() {
    const c = (k) => V.rows.filter(F[k]), qty = (l) => l.reduce((t, x) => t + (Number(x.qty) || 0), 0);
    $("day").textContent = `${+today.slice(5, 7)}月${+today.slice(8)}日 星期${wd(today)}`;
    $("updated").textContent = "更新 " + loadedAt;
    $("tabs").innerHTML = Object.entries(VIEWS).map(([v, t]) => `<button type="button" class="btn" role="tab" data-view="${v}" aria-selected="${view === v}">${t}</button>`).join("");
    $("pills").innerHTML = [["all", "全部"], ["late", "晚交"], ["soon", "3天內"], ["os", "委外"], ["stuck", "卡關"], ["unset", "未派工"], ...(c("adj").length ? [["adj", "改過廠交"]] : [])].map(([id, t]) => `<button type="button" class="btn" data-pick="${id}" aria-pressed="${pick === id}">${t} ${num(c(id).length)}</button>`).join("") +
      (at ? `<button type="button" class="btn" data-clear aria-label="取消站別篩選">${esc(at.name)} ✕</button>` : "");
    $("sort").value = sort; $("mine").checked = mine;
    $("zoom").innerHTML = view === "gantt" ? `<button type="button" class="btn" data-pan="-7" aria-label="往前看一週">◀ 前一週</button><button type="button" class="btn" data-today ${off ? "" : "disabled"}>回到今天</button><button type="button" class="btn" data-pan="7" aria-label="往後看一週">後一週 ▶</button><button type="button" class="btn" data-zoom="-1" aria-label="縮小日期" ${tw <= 14 ? "disabled" : ""}>－</button><button type="button" class="btn" data-zoom="1" aria-label="放大日期" ${tw >= 66 ? "disabled" : ""}>＋</button>` : "";
    $("warn").hidden = !noTable; $("warn").textContent = noTable ? "順序和交期的資料表還沒安裝，目前只能看，不能拖曳或改交期。" : "";
    const l = shown(); $("main").classList.toggle("boss", view === "boss");
    $("view").innerHTML = view === "boss" ? bossView() : view === "load" ? loadView() : view === "people" ? peopleView() : !l.length ? `<p class="empty">${mine && !D.asg.some((a) => a.employee_id === D.uid) ? "目前沒有工單指派給您。" : "找不到符合的工單。"}</p>` : { gantt, cards, list }[view](l);
    $("foot").innerHTML = view === "boss" ? `只看還救得回來的，同一張單可能同時出現在兩格。已經超過廠內交期的另有 ${num(V.rows.filter(F.late).length)} 張，只有快到客戶交期的才會列在上面。` : view === "people" ? `工時＝這一站還沒做的工時，同一站派好幾個人就平分；做完的不列。一天以 8 小時算。派工和報工 APP 的「工單指派」是同一份，兩邊會一起變。` : view === "load" ? `100%＝該站近 4 週最忙 5 天的平均產量 × 5 個工作天。製程單沒填工時的，照近半年實際報工估（先看同樣產品，沒有就看同一站、數量相近的），一半以上靠估的會標「估」。製程單沒有排機台，所以只能照站別算。`
      : view === "list" ? `${num(l.length)} 張，${num(qty(l))} 顆。滑鼠移到那一列看更多，點工單看明細。改廠交只改這個看板，不影響達交率。`
      : `顯示 ${num(l.length)} 張，${num(qty(l))} 顆。${view === "gantt" ? "淡色外框從開單日到交期，黑色直條是交期。每一格是一站，做過的照報工時間對準上面的日期，太短的會放寬到看得見；" : ""}<i class="dia" style="margin:0 6px 0 4px"></i>是原交期。調整交期只影響這個看板，達交率仍照原交期算。${view === "gantt" ? legend() : ""}`;
    if (open) drawer(false);
  }

  // 長條一站一格：[站名, 一個字, 顏色, 說明]
  const SHORT = [[/磨/, "磨", "#8A5A00", "研磨"], [/線切割/, "線", "#3F7A1A", "線切割"], [/放電/, "電", "#B0246F", "放電"], [/銑/, "銑", "#0F766E", "銑床"], [/車/, "車", "#1D5FBF", "車床"], [/拋光/, "拋", "#334155", "拋光"], [/乙炔|焊/, "焊", "#6B5B4B", "乙炔、銀焊"], [/噴砂/, "噴", "#5F6773", "噴砂"], [/組裝/, "組", "#5F6773", "組裝"], [/品包|包裝/, "包", "#0B7490", "品包"]];
  const OUT = [null, "外", "#7C3AED", "委外"], short = (s) => (s.vendor ? OUT : SHORT.find(([re]) => re.test(s.station)) || [null, s.station.slice(0, 1), "#5F6773", s.station]);
  // 每一站照報工時間排：做過的對準日期，同時在做的分上下排；沒報工的補在前一站後面；還沒做的排在今天之後（只代表順序）
  function lay(x, a) {
    const big = dw >= 24, min = big ? 21 : 8, soon = big ? 24 : 12, tol = Math.max(dw / 2, min), T = (ms) => ((ms + 288e5) / DAY - a) * dw, nowX = (dn(today) - a + 0.5) * dw, lanes = [[]], out = [], dated = [], blank = [], next = [];
    const put = (n, s, l, w, k) => { (lanes[n] = lanes[n] || []).push([l, l + w]); out.push({ s, n, l, w, k }); };
    const free = (n, l, w) => { for (const [p, r] of [...(lanes[n] || [])].sort((m, o) => m[0] - o[0])) if (l < r && l + w > p) l = r; return l; };   // 這一排從 l 往右第一個放得下的位置
    let prev = Date.parse(x.start + "T00:00:00+08:00") || Date.now();
    x.steps.forEach((s) => {
      const f = [s.from, s.sent].filter(Boolean).map((t) => Date.parse(t)), e = [s.to, s.back, s.from, s.sent].filter(Boolean).map((t) => Date.parse(t));
      if (f.length) { const l = T(Math.min(...f)), r = T(Math.max(...e)); dated.push({ s, l, w: Math.max((s.run || s.state === "os" ? Math.max(r, nowX) : r) - l, min) }); prev = Math.max(...e); }
      else if (s.state === "done") blank.push({ s, l: T(prev) }); else next.push(s);
    });
    dated.sort((m, o) => m.l - o.l).forEach(({ s, l, w }) => {                      // 差半天以內就排同一排，超過才換排，最多三排
      const at = [0, 1, 2].map((n) => free(n, l, w)); let n = at.findIndex((v) => v - l <= tol); if (n < 0) n = at.indexOf(Math.min(...at));
      put(n, s, at[n], w, s.state === "done" ? "ok" : s.now ? "cur" : "");
    });
    blank.forEach(({ s, l }) => { const at = lanes.map((_, n) => free(n, l, min)), n = at.indexOf(Math.min(...at)); put(n, s, at[n], min, "miss"); });
    let end = Math.max(nowX + 6, ...out.map((o) => o.l + o.w + 2)); const n = lanes.length;
    next.forEach((s) => {                                                            // 有派工的排在製作日期那天
      const d = s.asg.map((v) => v.due_date).filter(Boolean).sort()[0]; if (d && d > today) end = Math.max(end, (dn(d) - a) * dw + 2);
      out.push({ s, n: -1, l: end, w: soon, k: (s.now ? "cur" : "") + (s.asg.length ? " set" : "") }); end += soon;
    });
    return { out, n, end: out.length ? Math.max(...out.map((o) => o.l + o.w)) : 0 };
  }
  const segs = ({ out, n }) => {
    const h = [28, 28, 26][n - 1] || 28;
    return out.map(({ s, n: r, l, w, k }) => {
      const [, c, col] = short(s), when = s.from || s.sent ? `${ts(s.from || s.sent)}${s.run ? " 到現在" : s.to && s.to !== s.from ? " 到 " + ts(s.to) : ""}` : s.state === "done" ? "沒有報工，當作做完" : "還沒開始";
      const top = r < 0 ? -h / 2 : (r - n / 2) * (h + 1);
      return `<u class="sg ${k}" style="--k:${col};left:${l.toFixed(1)}px;width:${(w - 1).toFixed(1)}px;height:${h}px;margin-top:${top}px" title="${esc(s.station)}：${ST[s.state][0]}${s.now ? "（現在這站）" : ""}　${when}${s.asg.length && s.state !== "done" ? "　派給 " + whos(s.asg) : ""}">${w >= 18 ? esc(c) : ""}</u>`;
    }).join("");
  };
  const legend = () => `<span class="lgd">${[...SHORT, OUT].map(([, c, col, t]) => `<span><u class="ok" style="--k:${col}">${c}</u>${t}</span>`).join("")}<span>深色＝做完</span><span><u class="miss" style="--k:#1D5FBF">車</u>虛線框＝沒報工（後面已在做，當作做完）</span><span><u class="cur" style="--k:#1D5FBF">車</u>黑框＝現在這站</span><span><u style="--k:#1D5FBF">車</u>淺色＝還沒做，只代表順序</span><span><u class="set" style="--k:#1D5FBF">車</u>有底線＝已派工，排在製作日期</span></span>`;
  // 甘特圖長條旁邊的字：現在在哪一站、完成幾 %、接下來還有哪幾站
  const where = (x) => {
    const i = x.steps.findIndex((s) => s.now), next = i < 0 ? [] : x.steps.slice(i + 1).filter((s) => s.state !== "done").map((s) => s.station);
    return `${esc(x.at)}　${pct(x)}${x.nowAsg.length ? `<small class="to">派給 ${whos(x.nowAsg)}</small>` : ""}${next.length ? `<small>接下來：${next.slice(0, 3).map(esc).join(" → ")}${next.length > 3 ? ` 等 ${next.length} 站` : ""}</small>` : ""}`;
  };
  // 整頁式：日期剛好排滿一個畫面寬，不用左右捲。off＝往前或往後看幾天，0＝今天在中間
  let off = 0, gw = 0;
  const narrow = () => innerWidth <= 760, leftW = () => parseInt(getComputedStyle(document.documentElement).getPropertyValue("--left")) || 560;
  function setLeft(px) { const el = document.documentElement; if (!px || narrow()) el.style.removeProperty("--left"); else el.style.setProperty("--left", Math.round(Math.max(330, Math.min(px, innerWidth * 0.6))) + "px"); }
  function range() {
    gw = Math.max(80, $("view").clientWidth - leftW() - 2); const n = Math.max(3, Math.floor(gw / tw)); dw = gw / n;
    const a = dn(today) - Math.floor(n * 0.45) + off; return [a, a + n - 1];
  }
  const MINW = 34;                                                                  // 開單到交期的外框至少這麼寬
  // 長條右邊的字：右邊放不下就往左靠到最後一格後面；整個在畫面外就不寫
  const words = (x, l, g, now) => { if (gw - l < 230) l = Math.max(g.end, now) + 14; return narrow() || l > gw - 60 || l < 0 ? "" : `<span class="pc" style="left:${l.toFixed(1)}px;max-width:${(gw - l - 6).toFixed(1)}px">${where(x)}</span>`; };
  function gantt(l) {
    const [a, b] = range(), n = b - a + 1, t = dn(today), X = (d) => (d - a) * dw, head = [], we = [];
    for (let d = a - n; d <= b + n; d++) {                                         // 左右多畫一個畫面，拖著看時不會空白
      const s = ds(d), w = new Date(d * DAY).getUTCDay(), md1 = `${+s.slice(5, 7)}/${+s.slice(8)}`;
      if (w === 6) we.push(`<div class="we" style="left:${X(d)}px"></div>`);
      if (Math.abs(d - t) * dw < 78) continue;                                     // 讓位給「今天」標籤
      if (dw >= 45) head.push(`<div class="gd" style="left:${X(d)}px;width:${dw}px">${md1}<small>${wd(s)}</small></div>`);
      else if (w === 1) head.push(`<div class="gd" style="left:${X(d)}px;width:${dw * 5}px;text-align:left">${md1}<small>週一</small></div>`);
    }
    const row = (x) => {
      const g = lay(x, a), sg = segs(g); nx = X(t) + dw / 2; let bar = sg + words(x, Math.max(nx, g.end) + 18, g, nx);
      if (x.due) {
        const e = dn(x.due) + 1, s0 = Math.min(dn(x.start), e - 1), s = Math.max(s0, a - n - 1), w = Math.max((e - s) * dw, MINW), left = X(e) - w;
        const oe = x.adjusted && x.orig ? X(dn(x.orig) + 1) : null, lateBy = x.left < 0 ? X(t) + dw / 2 : 0, right = Math.max(X(e), oe || 0, lateBy, g.end) + 18;
        bar = `<div class="gb${s0 < a - n - 1 ? " clip" : ""}" data-bar style="left:${left}px;width:${w}px" title="${esc(x.wo)}　${md(x.start)} 開單，${md(x.due)} 交，${pct(x)}">${canEdit ? `<button type="button" class="hd" data-hd aria-label="拖曳調整 ${esc(x.wo)} 的交期" title="左右拖曳調整交期"></button>` : ""}</div>${sg}${words(x, right, g, nx)}` + (lateBy ? `<div class="tail" style="left:${X(e) + 12}px;width:${Math.max(0, lateBy - X(e) - 12)}px"></div>` : "") + (oe == null ? "" : `<div class="ol" style="left:${Math.min(oe, X(e))}px;width:${Math.abs(oe - X(e))}px"></div><i class="od" style="left:${oe}px" title="原交期 ${md(x.orig)}"></i>`);
      }
      return `<div class="gr tone-${x.tone}" data-wo="${esc(x.wo)}"><div class="gl">${mover(x)}<div class="info" data-open>
        <div class="l1"><span class="c">${esc(x.cust)}</span><button type="button" class="wo">${esc(x.wo)}</button>${state(x)}</div>
        <div class="l2"><span>${esc(x.name)}</span><em>${x.qty == null ? "—" : num(x.qty)} 顆</em></div>
        <div class="l3"><span class="st">${esc(x.at)}</span><span class="rel">${x.due ? md(x.due) + " " + rel(x) : "沒有交期"}</span></div></div></div><div class="gt"><div class="gi">${bar}</div></div></div>`;
    };
    return `<div class="gx" data-scroll="gantt"><div class="gw" style="--dw:${dw}px"><div class="gh"><div class="gl">客戶、工單、目前站別</div><div class="gt"><div class="gi">${head.join("")}<span class="nowt" style="left:${X(t) + dw / 2}px">今天 ${today.slice(5).replace("-", "/")}</span></div></div></div>
      <div class="wl"><div class="gi">${we.join("")}</div></div><div class="wl nl"><div class="gi"><div class="now" style="left:${X(t) + dw / 2}px"></div></div></div><div class="sz" data-sz title="左右拖曳調整寬度，點兩下恢復"></div><div data-list>${l.map(row).join("")}</div></div></div>`;
  }

  function cards(l) {
    const cols = [["new", "未開工"], ["doing", "製作中"], ["os", "待送／委外中"], ["stuck", "異常/停工"], ["ready", "待出貨"]];
    return `<div class="kb" data-scroll="cards">${cols.map(([p, t]) => { const g = l.filter((x) => x.phase === p); return `<section><h2>${t}<small>${g.length} 張</small></h2><div class="col" data-list>${g.map((x) => `<article class="cd tone-${x.tone}" data-wo="${esc(x.wo)}">${mover(x)}<div class="info" data-open>
        <div class="l1"><button type="button" class="wo">${esc(x.wo)}</button><span class="c">${esc(x.cust)}</span></div><div class="l2"><span>${esc(x.name)}</span><em>${x.qty == null ? "—" : num(x.qty)} 顆</em></div>
        <div class="l3"><span class="st">${esc(x.at)}</span><em style="margin-left:auto;font-style:normal;font-weight:700">${pct(x)}</em></div><div class="pg"><i style="width:${x.pct || 0}%"></i></div></div>
        <div class="more">${dueBtn(x)}<span class="rel">${rel(x)}</span>${was(x)}${asgBtn(x)}${warnTags(x)}</div></article>`).join("") || `<p class="empty" style="margin:0;padding:18px">沒有工單</p>`}</div></section>`; }).join("")}</div>`;
  }

  // 一張一列，每格只放一件事；其他次要的放在滑鼠提示，點工單看明細
  function list(l) {
    const sd = (s) => (R.isDate(s) ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : esc(s || "—"));                // 清單只寫月/日，年份放滑鼠提示
    const need = (x) => (!x.hereMin ? "" : x.hereMin >= 60 ? `還要 ${num(Math.round(x.hereMin / 6) / 10)}h` : `剩 ${Math.max(1, Math.round(x.hereMin))} 分`);
    const asg = (x) => { const a = x.nowAsg, t = a.length ? `<span>${a.map((v) => esc(v.who)).join("、")}</span>${a[0].due_date ? `<i>·</i>${sd(a[0].due_date)}` : ""}` : "＋ 派工"; return x.finished || (x.os && !x.asg.length) ? "" : canAsg ? `<button type="button" class="pl${a.length ? "" : " no"}" data-asg="${esc(x.wo)}" aria-label="${esc(x.wo)} 派工">${t}</button>` : a.length ? `<div class="pl">${t}</div>` : ""; };
    const due = (x) => { const t = x.due ? sd(x.due) : "填日期"; return canEdit ? `<button type="button" class="pl" data-due="${esc(x.wo)}" aria-label="修改 ${esc(x.wo)} 的廠交">${t}</button>` : t; };
    const more = (x) => esc([x.name, `${x.at}${x.who ? `（${x.who}）` : ""}`, x.hereMin && x.hereGuess ? "工時是照以前報工估的" : "", `廠交 ${x.due || "沒有"}${x.promise ? `，客交 ${x.promise}` : ""}`, x.adjusted ? `原廠交 ${md(x.orig)}` : "", x.idle >= 1 ? `停了 ${Math.floor(x.idle)} 個工作天` : "", [...new Set([x.label, ...x.tags.map(([, t]) => t)])].join("、")].filter(Boolean).join("\n"));
    return `<div class="tx" data-scroll="list"><table><thead><tr>${canEdit ? "<th class=\"ord\">順序</th>" : ""}<th>工單</th><th>客戶</th><th class="nm">品名</th><th class="n">數量</th><th>站別</th><th>還要多久</th><th>派工</th><th class="n prg">進度</th><th>廠交</th><th>客交</th><th>狀態</th></tr></thead><tbody data-list>${
      l.map((x) => `<tr class="tone-${x.tone}" data-wo="${esc(x.wo)}" title="${more(x)}">${canEdit ? `<td class="ord">${mover(x)}</td>` : ""}<td><button type="button" class="wo" data-open>${esc(x.wo)}</button></td><td class="el cu">${esc(x.cust)}</td><td class="nm"><div><span>${esc(x.name)}</span>${x.rush ? '<i class="mk r">急</i>' : ""}${x.sens ? '<i class="mk y">敏</i>' : ""}</div></td><td class="n">${x.qty == null ? "—" : num(x.qty)}</td>
        <td class="el sa">${x.finished ? "做完" : esc(x.at.replace(/^(在外|待送)：/, ""))}</td><td class="nw">${need(x)}</td><td class="as1">${asg(x)}</td><td class="n prg">${x.pct == null ? "—" : x.pct + "%"}</td><td class="nw">${due(x)} <span class="rel">${rel(x)}</span></td><td class="nw${x.custLate ? " bad" : ""}">${sd(x.promise)}</td><td class="nw"><b class="vd ${x.sum[0]}">${esc(x.sum[1])}</b></td></tr>`).join("")}</tbody></table></div>`;
  }

  function loadView() {
    const os = V.rows.filter((x) => x.os), H = (m) => num(Math.round(m / 60));
    const B = (l, w, t, wos, min, guess) => `<button type="button" class="btn hb" data-at="${l.name}" data-w="${w}" ${wos.length ? "" : "disabled"}>${t} ${wos.length} 張<small>${guess > min / 2 ? "估 " : ""}${hm(min)}</small></button>`;
    return `<div class="ld"><p class="note" style="margin:0">未來 5 個工作天（到 ${md(V.until)}）前要交的單，每一站還要做多久。右邊三格是<b>還沒做的工時</b>，點下去看是哪些單。</p>${[...V.load].sort((a, b) => (b.pct || 0) - (a.pct || 0)).map((l) => `<div class="lr ${l.level}"><h2>${l.name}</h2><div class="track"><i style="width:${Math.min(100, l.pct || 0)}%"></i></div><div class="p">${l.pct == null ? "—" : l.pct + "%"}</div>
      <div class="h">${l.guess > l.min / 2 ? "估 " : ""}${H(l.min)}／可用 ${H(l.cap)} 小時<small>${l.level === "full" ? "超過產能，瓶頸站" : l.level === "warn" ? "快滿了" : ""}</small></div>
      <div class="bs">${B(l, "here", "現在在這站", l.here, l.hereMin, l.hereGuess)}${B(l, "soon", "5 天內要做", l.soon, l.min, l.guess)}${B(l, "all", "全部未做", l.all, l.allMin, l.allGuess)}</div></div>`).join("")}
      <div class="lr"><h2>委外</h2><div class="h" style="grid-column:2/5">輪到委外的有 ${os.length} 張，其中 ${os.filter((x) => x.tags.some(([, t]) => t === "委外沒登記送出")).length} 張沒登記送出<small>廠商產能沒有資料，只列張數</small></div><button type="button" class="btn" data-at="委外" data-w="os" ${os.length ? "" : "disabled"}>現在在委外 ${os.length}</button></div></div>`;
  }

  // ---------- 主管總覽：只放領先指標，點下去才看是哪些單 ----------
  function bossView() {
    const L = R.lead(V), H = (m) => num(Math.round(m / 60)), o = L.over[0], soon = R.CFG.soonDays;
    const card = (cls, t, big, unit, say, k, more) => `<${k ? `button type="button" data-lead="${k}"` : "div"} class="bc ${cls}"><span>${t}</span><b>${big}<i>${unit}</i></b><p>${say}</p>${more ? `<p class="mo">${more}</p>` : ""}</${k ? "button" : "div"}>`;
    const cnt = (l, cls, t, say, none, k, more) => (l.length ? card(cls, t, num(l.length), "張", say, k, more) : card("g", t, "0", "張", none));
    const sens = (n) => (n == null ? "" : n ? `含 ${n} 張敏感單，建議優先搶救` : "裡面沒有敏感單"), man = o ? (o.min - o.cap) / (480 * R.CFG.loadDays) : 0;
    const why = [[L.rd, "缺圖／未開單", "RD"], [L.mat, "缺料", "採購"], [L.go, "可以開工", "現場"]].filter(([n]) => n).map(([n, t, w]) => `${t} ${n} 張（${w}）`).join("、");
    const head = !L.due.length ? "未來 5 個工作天沒有要交的單" : `未來 5 個工作天要交 ${num(L.due.length)} 張，${L.dueRisk ? `預估 <em>${num(L.dueRisk)} 張來不及</em>` : "廠內都來得及"}${L.dueMaybe ? `，另有 ${num(L.dueMaybe)} 張要先確認委外` : ""}`;
    return `<div class="bs1"><h2>${head}</h2>${L.stale.length ? `<button type="button" class="btn st8" data-lead="stale" data-name="停滯警示"><b>停滯警示 ${num(L.stale.length)} 張</b>同一站超過 ${R.CFG.stallHours} 小時沒有報工，最久 ${L.staleMax} 個工作天${L.staleSens ? `，含 ${L.staleSens} 張敏感單` : ""}</button>` : ""}<div class="bg">
      ${cnt(L.risk, "r w", "會遲交", `剩下的工時做不完。${L.riskSoon ? `其中 ${L.riskSoon} 張 ${soon} 天內就到期` : `都還有 ${soon} 天以上`}${L.stuckAt ? `，最多卡在${esc(L.stuckAt[0])}（${L.stuckAt[1]} 張）` : ""}。`, "目前沒有做不完的單。", "risk", sens(L.riskSens))}
      ${o ? card("r w", "瓶頸站", esc(o.name), o.pct + "%", `5 天內要做 ${H(o.min)} 小時，只有 ${H(o.cap)} 小時產能，還差 ${H(o.min - o.cap)} 小時。${L.over.length > 1 ? `另外 ${L.over.slice(1).map((l) => `${esc(l.name)} ${l.pct}%`).join("、")} 也超過。` : ""}`, "load", `建議：補約 ${man < 0.1 ? "0.1" : num(Math.round(man * 10) / 10)} 人力，或加班／轉委外共 ${H(o.min - o.cap)} 小時`) : L.top ? card(L.top.level === "warn" ? "y w" : "w", "瓶頸站", esc(L.top.name), L.top.pct + "%", `目前最滿的一站。5 天內要做 ${H(L.top.min)} 小時，可用 ${H(L.top.cap)} 小時，還剩 ${H(L.top.cap - L.top.min)} 小時。`, "load") : card("w", "瓶頸站", "—", "", "還沒有產能資料。")}
      ${cnt(L.cust, "r", "快到客戶交期", `${soon} 天內就是答應客戶的日期，還沒做完。`, `${soon} 天內沒有答應客戶要交的單。`, "cust", sens(L.custSens))}
      ${cnt(L.notStarted, "y", "該開工還沒開工", `${R.CFG.notStartedDays} 天內要交，現場還沒開始做。`, `${R.CFG.notStartedDays} 天內要交的都開工了。`, "notStarted", why)}
      ${cnt(L.os, "y", "委外要追", `${R.CFG.notStartedDays} 天內要交，還沒登記送出，或廠商過期沒回來。${L.maybe ? `其中 ${L.maybe} 張如果真的還沒送，會來不及。` : ""}`, `${R.CFG.notStartedDays} 天內要交的委外都正常。`, "os")}</div></div>`;
  }

  // ---------- 人員派工：每個人這幾天排了什麼 ----------
  function peopleView() {
    const days = [], t0 = dn(today); for (let d = t0; d <= dn(V.until); d++) { const s = ds(d); if ((d + 4) % 7 % 6 || V.people.some((p) => p.items.some((i) => i.day === s))) days.push(s); }
    const cols = [["過期／沒排日期", (i) => i.day < today], ...days.map((s) => [`${md(s)}（${wd(s)}）${s === today ? " 今天" : ""}`, (i) => i.day === s, 1]), ["之後", (i) => i.day > V.until]];
    const n = V.rows.filter(F.unset).length, words = q.trim().toLowerCase(), P = V.people.filter((p) => !words || p.name.toLowerCase().includes(words) || p.items.some((i) => `${i.x.wo} ${i.x.cust} ${i.x.name} ${i.station}`.toLowerCase().includes(words)));
    const chip = (i) => `<button type="button" class="chip tone-${i.x.tone}" data-asg="${esc(i.x.wo)}" title="${esc(i.x.cust)}　${esc(i.x.name)}　交期 ${i.x.due ? md(i.x.due) : "沒有"}"><b>${esc(i.x.wo)}</b> ${esc(i.station)}<small>${i.guess ? "估 " : ""}${hm(i.min)}${i.share > 1 ? `，${i.share} 人分` : ""}${i.x.left < 0 ? "　<em>已逾期</em>" : i.x.due && i.day > i.x.due ? "　<em>晚於交期</em>" : ""}</small></button>`;
    return `<div class="ppx"><p class="note" style="margin:0 0 10px">未來 5 個工作天（到 ${md(V.until)}）每個人排了多少。${canAsg ? "點工單可以改派。" : ""}${n ? `<button type="button" class="btn" data-unset style="margin-left:10px">還沒派工 ${n} 張，去派工</button>` : ""}</p>
      <div class="pp" style="--n:${cols.length}"><div class="ph"><span>人員</span>${cols.map(([t]) => `<span>${t}</span>`).join("")}</div>${P.map((p) => { const r = Math.round((p.min / p.cap) * 100); return `<div class="pr"><div class="pn"><b>${esc(p.name)}</b><span class="${r > 100 ? "over" : ""}">${hm(p.min)}／${hm(p.cap)}</span><div class="pg"><i style="width:${Math.min(100, r)}%;background:var(--${r > 100 ? "redt" : r > 85 ? "amber" : "blue"})"></i></div></div>${cols.map(([t, f, day]) => { const l = p.items.filter(f), m = l.reduce((s, i) => s + i.min, 0); return `<div class="pc1${l.length ? "" : " nil"}"><h4>${t}</h4>${l.map(chip).join("")}${l.length > 1 || m > 480 ? `<div class="tt${day && m > 480 ? " over" : ""}">共 ${hm(m)}${day && m > 480 ? "，超過 8 小時" : ""}</div>` : ""}</div>`; }).join("")}</div>`; }).join("") || `<p class="empty">找不到這個人。</p>`}</div></div>`;
  }

  // ---------- 派工 ----------
  // A＝正在編輯的內容：{ wo, rows: [{ station, eid, day, id }] }，一站可以好幾個人
  let A = null;
  function askAsg(wo) {
    const x = get(wo); if (!x || !canAsg) return;
    const todo = []; x.steps.filter((s) => s.left && !s.vendor).forEach((s) => { const t = todo.find((v) => v.station === s.station); if (t) { t.min += s.left * s.per; t.n++; t.guess = t.guess || s.guess; } else todo.push({ station: s.station, min: s.left * s.per, left: s.left, n: 1, guess: s.guess, now: s.now }); });
    if (!x.steps.length) todo.push({ station: "", min: 0, n: 1, now: true });
    if (!todo.length) return toast(`${wo} 廠內的站都做完了，不用派工`);
    const old = x.asg.filter((a) => todo.some((t) => t.station === (a.station || ""))), whole = x.steps.length ? x.asg.filter((a) => !a.station) : [];
    if (whole.length) todo.unshift({ station: "", min: 0, n: 1, whole: true }), old.unshift(...whole);
    A = { wo, x, todo, old: x.asg.map((a) => ({ ...a })), rows: todo.flatMap((t) => { const l = old.filter((a) => (a.station || "") === t.station); return l.length ? l.map((a) => ({ station: t.station, eid: a.employee_id, day: a.due_date || "", id: a.id })) : [{ station: t.station, eid: "", day: "" }]; }) };
    asgForm(); const d = $("ad"); if (!d.open) d.showModal();
  }
  // 這個人 5 天內已經排多少（不含這張單正在改的）
  const busyMin = (eid) => { const p = V.people.find((v) => v.id === eid); return p ? p.items.filter((i) => i.day <= V.until && i.x.wo !== A.wo).reduce((s, i) => s + i.min, 0) : 0; };
  function asgForm() {
    const x = A.x, opt = (r, p) => `<option value="${p.id}"${p.id === r.eid ? " selected" : ""}>${esc(p.name)}（已排 ${hm(busyMin(p.id))}）</option>`;
    const pick = (r) => { const u = R.usual(D.recent, r.station), a = u.map((id) => D.staff.find((p) => p.id === id)).filter(Boolean), b = D.staff.filter((p) => !u.includes(p.id)), gone = r.eid && !D.staff.some((p) => p.id === r.eid) ? A.old.find((o) => o.employee_id === r.eid) : null;
      return `<option value="">不派</option>${gone ? `<option value="${r.eid}" selected>${esc(gone.who)}</option>` : ""}${a.length ? `<optgroup label="常做這一站">${a.map((p) => opt(r, p)).join("")}</optgroup><optgroup label="其他人">${b.map((p) => opt(r, p)).join("")}</optgroup>` : b.map((p) => opt(r, p)).join("")}`; };
    const row = (t) => `<section class="as${t.now ? " cur" : ""}"><h3>${t.station ? esc(t.station) : t.whole ? "整張單（不分站）" : "整張單"}${t.n > 1 ? `<small>共 ${t.n} 道，一起派</small>` : ""}${t.now ? '<span class="tag b">現在這站</span>' : ""}<em>${t.min ? `未做 ${t.guess ? "估 " : ""}${hm(t.min)}` : ""}</em></h3>${A.rows.map((r, i) => (r.station !== t.station ? "" : `<div class="ar"><select data-ae="${i}" aria-label="${esc(t.station)} 派給誰">${pick(r)}</select><input type="date" data-ad="${i}" value="${r.day}" aria-label="${esc(t.station)} 製作日期" ${r.eid ? "" : "disabled"}><p class="hint">${hint(r)}</p></div>`)).join("")}${A.rows.some((r) => r.station === t.station && !r.eid) ? "" : `<button type="button" class="btn add" data-aa="${esc(t.station)}">＋ 這站再加一個人</button>`}</section>`;
    const top = $("aB").scrollTop;
    $("aT").textContent = `${x.cust}　${x.wo}　派工`; $("aP").textContent = `${x.name}　${x.qty == null ? "—" : num(x.qty)} 顆　交期 ${x.due ? md(x.due) + "，" + rel(x) : "沒有"}`;
    $("aB").innerHTML = A.todo.map(row).join(""); $("aB").scrollTop = top; $("aS").disabled = !diff().n;
  }
  function hint(r) {
    if (!r.eid) return ""; const h = [];
    if (!r.day) h.push("沒填日期，會直接出現在他今天要做的清單");
    else { if (r.day < today) h.push("日期已經過了"); if (A.x.left < 0) h.push("這張已逾期，越早越好"); else if (A.x.due && r.day > A.x.due) h.push(`晚於交期 ${md(A.x.due)}`); if (new Date(r.day + "T00:00:00Z").getUTCDay() % 6 === 0) h.push("這天是週末"); if (r.day.endsWith("-01-01")) h.push("這天是元旦"); }
    if (A.rows.filter((o) => o.station === r.station && o.eid === r.eid).length > 1) h.push("同一站重複派給同一個人");
    const own = A.rows.filter((o) => o.eid === r.eid && (!o.day || o.day <= V.until)).reduce((s, o) => s + (A.todo.find((t) => t.station === o.station) || { min: 0 }).min / A.rows.filter((v) => v.station === o.station && v.eid).length, 0), m = busyMin(r.eid) + own;
    if (own && m > 2400) h.push(`5 天內共 ${hm(m)}，超過 40 小時`);
    return h.join("；");
  }
  // 跟原本比，算出要新增、修改、刪除哪些
  function diff() {
    const ok = A.rows.filter((r, i) => r.eid && A.rows.findIndex((o) => o.station === r.station && o.eid === r.eid) === i), key = (st, e) => `${st || ""}|${e}`, O = new Map(A.old.map((a) => [key(a.station, a.employee_id), a])), used = new Set();
    const add = [], upd = [];
    ok.forEach((r) => { const o = O.get(key(r.station, r.eid)); if (!o) add.push({ work_order_no: A.wo, station: r.station || null, employee_id: r.eid, due_date: r.day || null }); else { used.add(o); if ((o.due_date || "") !== r.day) upd.push({ ...o, due_date: r.day || null }); } });
    const shownSt = new Set(A.todo.map((t) => t.station)), del = A.old.filter((o) => shownSt.has(o.station || "") && !used.has(o));
    return { add, upd, del, n: add.length + upd.length + del.length };
  }
  const nameOf = (id) => (D.staff.find((p) => p.id === id) || {}).name || (D.asg.find((a) => a.employee_id === id) || {}).who || "";
  const sig = (l) => l.map((a) => [a.id, a.station || "", a.employee_id, a.due_date || ""].join("|")).sort().join("\n");
  // 存檔：先確認別人沒有剛改過，再寫；中間失敗就重讀，畫面一定跟資料庫一樣
  async function saveAsg(wo, old, { add, upd, del }, undo) {
    const put = (l) => { D.asg = D.asg.filter((a) => a.work_order_no !== wo).concat(l.map((a) => ({ ...a, who: a.who || nameOf(a.employee_id) }))); rebuild(); render(); };
    let next;
    if (PRE) next = old.filter((a) => !del.some((d) => d.id === a.id)).map((a) => upd.find((u) => u.id === a.id) || a).concat(add.map((a) => ({ ...a, id: "p" + Math.random() })));
    else {
      const T = () => sb.from("assignments"), read = async () => { const { data, error } = await T().select("id,work_order_no,employee_id,station,due_date").eq("work_order_no", wo).order("id"); if (error) throw error; return data; }, run = async (p) => { const { data, error } = await p.select("id"); if (error) throw error; if (!data.length) throw new Error("這筆派工剛被別人改過"); };
      saving++;
      try {
        const cur = await read(); if (sig(cur) !== sig(old)) { put(cur); return toast(`${wo} 的派工剛被別人改過，已更新成最新的，請再派一次`); }
        for (const d of del) await run(T().delete().eq("id", d.id));
        for (const u of upd) await run(T().update({ due_date: u.due_date, assigned_by: D.uid }).eq("id", u.id));
        if (add.length) await run(T().insert(add.map((a) => ({ work_order_no: a.work_order_no, station: a.station, employee_id: a.employee_id, due_date: a.due_date, assigned_by: D.uid }))));
        next = await read();
      } catch (e) { try { put(await read()); } catch { /* 連線斷了，等下次重讀 */ } return toast("派工沒有全部存成功，請看目前的內容：" + why(e)); }
      finally { saving--; }
    }
    put(next);
    const say1 = [add.length ? `新增 ${add.length} 筆` : "", upd.length ? `改日期 ${upd.length} 筆` : "", del.length ? `取消 ${del.length} 筆` : ""].filter(Boolean).join("、"), cur = D.asg.filter((a) => a.work_order_no === wo), k = (a) => `${a.station || ""}|${a.employee_id}`;
    toast(undo ? `${wo} 的派工已復原` : `${wo} 派工已存：${say1}`, undo ? null : () => saveAsg(wo, cur, { add: old.filter((o) => !cur.some((c) => k(c) === k(o))), del: cur.filter((c) => !old.some((o) => k(c) === k(o))), upd: cur.flatMap((c) => { const o = old.find((v) => k(v) === k(c)); return o && (o.due_date || "") !== (c.due_date || "") ? [{ ...c, due_date: o.due_date }] : []; }) }, true));
  }
  $("aB").addEventListener("change", (e) => {
    const s = e.target.dataset; if (s.ae != null) { const r = A.rows[s.ae]; r.eid = e.target.value; if (!r.eid) r.day = ""; } else if (s.ad != null) A.rows[s.ad].day = e.target.value; else return;
    const sel = s.ae != null ? `[data-ae="${s.ae}"]` : `[data-ad="${s.ad}"]`; asgForm(); const f = $("aB").querySelector(sel); if (f) f.focus({ preventScroll: true });
  });
  $("aB").addEventListener("click", (e) => { const b = e.target.closest("[data-aa]"); if (b) { A.rows.push({ station: b.dataset.aa, eid: "", day: (A.rows.find((r) => r.station === b.dataset.aa) || {}).day || "" }); asgForm(); } });
  $("ad").onclose = () => { const d = A && diff(); if ($("ad").returnValue === "ok" && d && d.n) saveAsg(A.wo, A.old, d); $("ad").returnValue = ""; };

  // ---------- 明細抽屜 ----------
  const ST = { done: ["已完成", "g"], doing: ["進行中", "b"], wait: ["待排程", ""], os: ["委外中", "v"], tosend: ["待送委外", "v"], pause: ["異常暫停", "y"] };
  let back = null;
  function drawer(focus = true) {
    const x = get(open), el = $("dr"); if (!x) return close();
    const log = D.log.filter((g) => g.work_order_no === x.wo), top = el.scrollTop;
    const act = x.steps.reduce((t, s) => t + s.act, 0), est = x.steps.filter((s) => !s.vendor).reduce((t, s) => t + s.est, 0);
    const step = (s) => {
      const [t, c] = ST[s.state], who = [...s.machine, ...s.who].map(esc).join("、");
      const plan = s.vendor ? `預估 ${num(Math.round(s.est / 48) / 10)} 天${s.guess ? "（估）" : ""}　${s.sent ? "送出 " + md(s.sent.slice(0, 10)) : s.state === "done" ? "" : "沒登記送出"}${s.dueBack ? "　預計回廠 " + md(s.dueBack.slice(0, 10)) : ""}` : `預估 ${hm(s.est)}${s.guess ? "（估）" : ""}`;
      // 實際時間一定寫一行：有報工寫工時和起訖，沒有就寫清楚原因
      const span = s.from ? `${ts(s.from)}${s.run ? " 到現在" : s.to && s.to !== s.from ? " 到 " + ts(s.to) : ""}` : "", over = s.act > s.est && !s.guess && !s.vendor;
      const work = s.run ? (s.act ? `已報 ${hm(s.act)}，計時中` : "計時中") : s.act >= 1 ? hm(s.act) : "不到 1 分";
      const real = s.from ? `實際 <strong${over ? ' style="color:var(--amber)"' : ""}>${s.vendor ? (s.run ? "委外站計時中" : "委外站報工") : work}</strong>　${span}` : s.state === "done" ? (s.back ? `實際回廠 ${ts(s.back)}` : "實際時間：沒有報工，看不到") : s.sent ? "實際時間：已送出，還沒回廠" : "實際時間：還沒開始";
      const made = [s.qty ? `完成 ${num(s.qty)} 顆` : "", s.scrap ? `報廢 ${num(s.scrap)} 顆` : ""].filter(Boolean).join("　");
      return `<div class="sp1${s.now ? " cur" : ""}"><span class="sq">${esc(s.seq)}</span><b>${esc(s.station)}</b><span class="tag ${c}">${t}</span><p class="re">${real}</p><p>${plan}${made ? "　" + made : ""}</p>${who ? `<p>${who}</p>` : ""}${s.asg.length && s.state !== "done" ? `<p class="re">派給 <strong>${whos(s.asg)}</strong></p>` : ""}</div>`;
    };
    el.innerHTML = `<div class="dh"><h2>${esc(x.cust)}　${esc(x.wo)}<br><span style="font-size:19px;font-weight:500">${esc(x.name)}　${x.qty == null ? "—" : num(x.qty)} 顆</span></h2><button type="button" class="btn" data-close>關閉</button></div>
      <div class="dt">${state(x)} ${warnTags(x)}</div>
      <div class="box tone-${x.tone}">交期 <b style="font-size:22px">${x.due ? md(x.due) : "沒有"}</b><span class="rel">${rel(x)}</span>${was(x)}${canEdit ? `<button type="button" class="btn" data-due="${esc(x.wo)}">調整交期</button>` : ""}</div>
      <p class="note">客交 ${md(x.promise)}　開單 ${md(x.start)}　目前在 ${esc(x.at)}${x.idle > 0.5 ? `，停了 ${Math.floor(x.idle * 10) / 10} 天` : ""}</p>
      ${canAsg && !x.finished ? `<div class="box" style="margin-top:10px">派工 <span>${x.nowAsg.length ? `現在這站：<b>${whos(x.nowAsg)}</b>` : x.asg.length ? "現在這站還沒派" : "還沒派"}</span><button type="button" class="btn go" data-asg="${esc(x.wo)}">派工</button></div>` : ""}
      <h3>製程路線　${pct(x)}</h3>${x.steps.length ? `<p class="note" style="margin:0 0 8px">廠內預估 ${hm(est)}，目前實際 ${hm(act)}${x.hereMin ? `，現在這站未做 ${x.hereGuess ? "估 " : ""}${hm(x.hereMin)}` : ""}</p><div class="steps">${x.steps.map(step).join("")}</div>` : `<p class="note">系統沒有這張單的製程單，看不到路線。</p>`}
      ${x.other.length ? `<h3>圖面、開單與其他報工</h3><ul class="lg">${x.other.map((o) => `<li>${esc(o.station)}　${o.live ? "進行中" : hm(o.act)}<small>${esc(o.who)}　${ts(o.at)}</small></li>`).join("")}</ul>` : ""}
      <h3>異常與備註</h3>${x.notes.length ? `<ul class="lg">${x.notes.map((o) => `<li>${esc(o.text)}${o.open ? ' <span class="tag r">處理中</span>' : ""}<small>${esc(o.who)}　${ts(o.at)}${o.min ? `　${hm(o.min)}` : ""}</small></li>`).join("")}</ul>` : `<p class="note">沒有紀錄</p>`}
      <h3>交期異動紀錄</h3>${log.length ? `<ul class="lg">${log.map((g) => `<li>${md(g.old_due)} → ${md(g.new_due)}${g.kind === "復原" ? "（復原）" : ""}<small>${esc(g.changed_name || "")}　${ts(g.changed_at)}</small></li>`).join("")}</ul>` : `<p class="note">沒有調整過</p>`}`;
    el.hidden = $("shade").hidden = false; el.scrollTop = focus ? 0 : top; if (focus) el.focus({ preventScroll: true });
  }
  function close() { const w = open; open = ""; $("dr").hidden = $("shade").hidden = true; const r = back && document.contains(back) ? back : w && document.querySelector(`[data-wo="${CSS.escape(w)}"] button`); if (r) r.focus({ preventScroll: true }); }

  // ---------- 提示與復原 ----------
  let tm = 0;
  function toast(text, undo) {
    const el = $("toast"), b = el.querySelector("button"); el.firstElementChild.textContent = text; b.hidden = !undo; el.hidden = false;
    b.onclick = () => { el.hidden = true; undo(); };
    clearTimeout(tm); tm = setTimeout(() => { el.hidden = true; }, undo ? 10000 : 5000);
  }
  const why = (e) => (/JWT|expired/i.test(e.message || "") ? "登入過期，請重新整理後再登入" : /fetch|network/i.test(e.message || "") ? "連線失敗" : e.message || "沒有存成功");

  // ---------- 調整交期 ----------
  const rebuild = () => { V = R.build(D, D.now || Date.now()); today = V.today; };
  async function setDue(wo, to, undo = false) {
    const x = get(wo), o = D.orders.find((w) => w.work_order_no === wo); if (!x || !o || !canEdit) return;
    const from = x.due, target = to || x.orig, prev = o.plan_due; if (!target || target === from) return render();
    const entry = { work_order_no: wo, old_due: from || null, new_due: target, kind: undo ? "復原" : "調整", changed_at: new Date(D.now || Date.now()).toISOString(), changed_name: D.me || "" };
    o.plan_due = target === x.orig ? null : target; D.log.unshift(entry); rebuild(); render();
    if (!PRE) {
      saving++;
      try { const { error } = await sb.rpc("plan_set_due", { p_wo: wo, p_due: target, p_expect: from || null, p_undo: undo }); if (error) throw error; }
      catch (e) { o.plan_due = prev; D.log = D.log.filter((g) => g !== entry); rebuild(); render(); return toast("交期沒有改成：" + why(e)); }
      finally { saving--; }
    }
    const over = R.isDate(x.promise) && target > x.promise ? `，已超過答應客戶的 ${md(x.promise)}` : "";
    toast(`${wo} 交期 ${md(from)} → ${md(target)}${over}`, undo || !from ? null : () => setDue(wo, from, true));
  }
  function askDue(wo) {
    const x = get(wo), d = $("dlg"); $("dT").textContent = `${x.cust}　${x.wo}`; $("dP").textContent = `目前交期 ${x.due ? md(x.due) : "沒有"}${x.adjusted ? `，原交期 ${md(x.orig)}` : ""}。只改這個看板的交期，不影響達交率。`;
    $("dD").value = x.due || today; $("dO").hidden = !x.adjusted || !x.orig; d.returnValue = "";
    d.onclose = () => { if (d.returnValue === "ok" && $("dD").value) setDue(wo, $("dD").value); else if (d.returnValue === "orig") setDue(wo, x.orig); };
    d.showModal();
  }

  // ---------- 調整順序 ----------
  async function setOrder(wos, undo) {
    const old = new Map(D.orders.map((o) => [o.work_order_no, o.sort_order])), oldSort = sort, i = new Map(wos.map((w, n) => [w, n + 1]));
    const auto = sort !== "custom";
    D.orders.forEach((o) => { o.sort_order = i.get(o.work_order_no) ?? o.sort_order ?? null; }); sort = "custom"; keep.set("sort", sort); rebuild(); render();
    const restore = () => { D.orders.forEach((o) => { o.sort_order = old.get(o.work_order_no) ?? null; }); sort = oldSort; keep.set("sort", sort); rebuild(); render(); };
    if (!PRE) {
      saving++;
      try { const { error } = await sb.rpc("plan_set_order", { p_wos: wos }); if (error) throw error; }
      catch (e) { restore(); return toast("順序沒有存成功：" + why(e)); }
      finally { saving--; }
    }
    if (undo) toast(auto ? "已改成自訂順序並存好" : "順序已存好", undo);
  }
  function moveTo(wo, ref, after) {
    const f = full().map((x) => x.wo), n = R.move(f, wo, ref, after), s0 = sort; if (n.join() === f.join()) return render();
    setOrder(n, async () => { await setOrder(f); sort = s0; keep.set("sort", sort); render(); });
  }

  // ---------- 拖曳（滑鼠、觸控共用） ----------
  let skipClick = false;
  function drag(e, { cls, box, move, done }) {
    e.preventDefault(); busy = true; document.body.classList.add(cls);
    let last = e, moved = false, raf = 0; const id = e.pointerId;
    const edge = (p, a, b) => (p < a + 50 ? -1 : p > b - 50 ? 1 : 0);
    const tick = () => {                                                           // 拖到邊緣自動捲動
      const r = box ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight, left: 0, right: innerWidth }, y = edge(last.clientY, Math.max(0, r.top), Math.min(innerHeight, r.bottom)), x = edge(last.clientX, r.left, r.right);
      if (moved) { if (cls === "sizing" || cls === "panning") ; else if (box && box.scrollHeight > box.clientHeight + 2) box.scrollTop += y * 12; else scrollBy(0, y * 12); move(last); }
      raf = requestAnimationFrame(tick);
    };
    const mv = (ev) => { if (ev.pointerId !== id) return; if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 4) moved = true; last = ev; if (moved) move(ev); };
    const end = (ok) => (ev) => {
      if (ev.type === "keydown" ? ev.key !== "Escape" : ev.pointerId !== id) return;
      cancelAnimationFrame(raf); removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", no); removeEventListener("keydown", no);
      document.body.classList.remove(cls); $("drop").hidden = $("tip").hidden = true; busy = false; skipClick = moved || cls !== "panning"; setTimeout(() => { skipClick = false; }, 0);
      done(ok && moved);
    }, up = end(true), no = end(false);
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", no); addEventListener("keydown", no); raf = requestAnimationFrame(tick);
  }
  function dragRow(e) {
    const el = e.target.closest("[data-wo]"), l = el.closest("[data-list]"), items = [...l.children].filter((c) => c.dataset.wo && c !== el), wo = el.dataset.wo; let to = null;
    el.classList.add("lift");
    drag(e, { cls: "dragging", box: null,
      move: (ev) => {
        to = null; if (!items.length) return;
        const i = items.findIndex((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }), c = i < 0 ? items[items.length - 1] : items[i], r = c.getBoundingClientRect(), d = $("drop");
        to = [c.dataset.wo, i < 0]; const b = el.closest("[data-scroll]").getBoundingClientRect(), L = Math.max(r.left, b.left);
        d.style.cssText = `left:${L}px;width:${Math.min(r.right, b.right) - L}px;top:${(i < 0 ? r.bottom : r.top) - 2}px`; d.hidden = false;
      },
      done: (ok) => { el.classList.remove("lift"); if (ok && to) moveTo(wo, to[0], to[1]); } });
  }
  function dragDue(e) {
    const bar = e.target.closest("[data-bar]"), x = get(bar.closest("[data-wo]").dataset.wo), w0 = bar.offsetWidth, l0 = bar.offsetLeft; let to = x.due;
    drag(e, { cls: "sizing", box: null,
      move: (ev) => {
        const n = Math.round((ev.clientX - e.clientX) / dw), w = Math.max(MINW, w0 + n * dw); to = R.addDays(x.due, n);
        bar.style.width = w + "px"; bar.style.left = l0 + w0 + n * dw - w + "px";
        const t = $("tip"); t.textContent = n ? `${md(x.due)} → ${md(to)}（週${wd(to)}，${n > 0 ? "延後" : "提前"} ${Math.abs(n)} 天）` : `${md(x.due)}（沒有變）`; t.hidden = false;
        t.style.left = Math.min(innerWidth - t.offsetWidth - 8, Math.max(8, ev.clientX - t.offsetWidth / 2)) + "px"; t.style.top = bar.getBoundingClientRect().top - 46 + "px";
      },
      done: (ok) => (ok ? setDue(x.wo, to) : render()) });
  }

  function dragLeft(e) {                                                            // 左邊欄位和圖中間的分隔線
    const w0 = leftW(); let w = w0;
    drag(e, { cls: "sizing", box: null, move: (ev) => { w = w0 + ev.clientX - e.clientX; setLeft(w); }, done: (ok) => { if (ok) keep.set("left", leftW()); else setLeft(Number(keep.get("left", 0))); render(); } });
  }
  function dragPan(e) {                                                             // 按住圖的空白處左右拖，看前後的日期
    const el = $("view").querySelector(".gw"), lim = gw; let n = 0;
    drag(e, { cls: "panning", box: null, move: (ev) => { const d = Math.max(-lim, Math.min(lim, ev.clientX - e.clientX)); n = Math.round(-d / dw); el.style.setProperty("--pan", d + "px"); }, done: (ok) => { if (ok) { off += n; render(); } } });
  }

  // ---------- 操作 ----------
  $("view").addEventListener("pointerdown", (e) => { if (e.button) return; if (e.target.closest("[data-grip]")) dragRow(e); else if (e.target.closest("[data-hd]")) dragDue(e); else if (e.target.closest("[data-sz]")) dragLeft(e); else if (e.target.closest(".gx .gt")) dragPan(e); });
  $("view").addEventListener("dblclick", (e) => { if (e.target.closest("[data-sz]")) { keep.set("left", ""); setLeft(0); render(); } });
  let vw = innerWidth; addEventListener("resize", () => { if (innerWidth === vw || busy) return; vw = innerWidth; setLeft(Number(keep.get("left", 0))); if (V) render(); });
  document.addEventListener("click", (e) => {
    if (skipClick) return; const on = (s) => e.target.closest(s); let b;
    if ((b = on("[data-pick]"))) { const k = b.dataset.pick; pick = pick === k ? "all" : k; keep.set("pick", pick); if (pick !== "all" && (view === "load" || view === "people")) { view = "list"; keep.set("view", view); } render(); }
    else if (on("[data-clear]")) { at = ""; render(); }
    else if ((b = on("[data-view]"))) { view = b.dataset.view; keep.set("view", view); render(); $("tabs").querySelector(`[data-view=${view}]`).focus(); }
    else if (on("[data-today]")) { off = 0; render(); }
    else if ((b = on("[data-pan]"))) { off += Number(b.dataset.pan); render(); }
    else if ((b = on("[data-zoom]"))) { const z = [14, 24, 46, 66], i = z.indexOf(tw); tw = z[Math.max(0, Math.min(3, (i < 0 ? 2 : i) + Number(b.dataset.zoom)))]; keep.set("dw", tw); render(); }
    else if ((b = on("[data-lead]"))) {
      const k = b.dataset.lead, L = R.lead(V); at = { name: k === "load" ? `${L.top.name}：5 天內要做` : b.dataset.name || b.querySelector("span").textContent, wos: new Set(L[k]) }; pick = "all"; q = $("q").value = ""; mine = false; view = "list"; render(); scrollTo(0, 0); }
    else if ((b = on("[data-at]"))) { const l = V.load.find((x) => x.name === b.dataset.at), w = b.dataset.w; at = { name: `${b.dataset.at}：${w === "soon" ? "5 天內要做" : w === "all" ? "全部未做" : "現在在這站"}`, wos: new Set(w === "os" ? V.rows.filter((x) => x.os).map((x) => x.wo) : l[w]) }; pick = "all"; q = $("q").value = ""; mine = false; view = "list"; render(); scrollTo(0, 0); }
    else if ((b = on("[data-mv]"))) {
      const el = b.closest("[data-wo]"), dir = Number(b.dataset.mv), nb = dir < 0 ? el.previousElementSibling : el.nextElementSibling, wo = el.dataset.wo;
      if (nb && nb.dataset.wo) { moveTo(wo, nb.dataset.wo, dir > 0); const f = $("view").querySelector(`[data-wo="${CSS.escape(wo)}"] [data-mv="${dir}"]`); if (f) { f.focus({ preventScroll: true }); f.closest("[data-wo]").scrollIntoView({ block: "nearest" }); } }
    }
    else if ((b = on("[data-due]"))) askDue(b.dataset.due);
    else if ((b = on("[data-asg]"))) askAsg(b.dataset.asg);
    else if (on("[data-unset]")) { pick = "unset"; q = $("q").value = ""; mine = false; at = ""; view = "list"; render(); scrollTo(0, 0); }
    else if (on("dialog")) return;
    else if (on("[data-close]") || e.target.id === "shade") close();
    else if (on("[data-grip],[data-hd]")) return;
    else if ((b = on("#view [data-wo]"))) { back = on("button"); open = b.dataset.wo; drawer(); }
  });
  addEventListener("keydown", (e) => {
    if (!open || modal()) return;
    if (e.key === "Escape") close();
    else if (e.key === "Tab") { const f = [...$("dr").querySelectorAll("button")], i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } }
  });
  $("q").oninput = () => { q = $("q").value; render(); };
  $("sort").onchange = () => { sort = $("sort").value; keep.set("sort", sort); render(); const b = $("view").querySelector("[data-scroll]"); if (b) b.scrollTop = 0; };
  $("mine").onchange = () => { mine = $("mine").checked; keep.set("mine", mine ? "1" : ""); render(); };

  // ---------- 讀資料 ----------
  const show = (id) => ["login", "msg", "main"].forEach((x) => { $(x).hidden = x !== id; });
  const say = (t) => { $("msg").textContent = t; show("msg"); };
  const sb = window.sb;                                                           // js/config.js 建好的連線，跟報工系統共用登入
  async function every(make) {                                                     // 一次最多 1000 筆，分頁讀完
    const out = [];
    for (let i = 0; ; i += 1000) { const { data, error } = await make().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
  }
  let H = null;                                                                    // 近半年實際報工（估工時用），開著看板時一天重讀一次
  async function history() {
    const day = new Date().toDateString(); if (H && H.day === day) return H;
    const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
    const [jobs, names] = await Promise.all([
      every(() => sb.rpc("plan_jobs").select("id,work_order_no,station,qty,work_minutes,alloc_minutes").eq("status", "done").gt("qty", 0).gte("start_at", ago(180)).order("id")),
      every(() => sb.from("work_orders").select("work_order_no,product_name").gte("created_at", ago(240)).order("work_order_no")),
    ]);
    return (H = { day, jobs, names });
  }
  let C = null;                                                                    // 近 28 天全廠報工（只拿來算平常產能、誰常做哪一站），30 分鐘重讀一次
  // plan_jobs 是資料庫函式：拿來排序的欄位（id）一定要一起選，不然會讀不到
  async function recent28() {
    if (!C || Date.now() - C.at > 30 * 60000) C = { at: Date.now(), rows: await every(() => sb.rpc("plan_jobs").select("id,work_order_no,employee_id,station,status,start_at,work_minutes,alloc_minutes").eq("status", "done").gte("start_at", new Date(Date.now() - 28 * DAY).toISOString()).order("start_at").order("id")) };
    return C.rows;
  }
  async function staffAll() { const { data, error } = await Poll.emps(); if (error) throw error; return data; }      // 員工名單 30 分鐘內不重抓（js/poll.js）
  async function fetchAll() {
    if (PRE) return D || { ...PRE, asg: PRE.asg || [], staff: PRE.staff || [], log: PRE.log || [] };
    const chunk = async (nos, make) => { const p = []; for (let i = 0; i < nos.length; i += 50) p.push(every(() => make(nos.slice(i, i + 50)))); return (await Promise.all(p)).flat(); };
    const { data: { user } } = await sb.auth.getUser(); if (!user) throw new Error("登入過期，請重新登入");
    const plan = async () => {                                                      // 資料表還沒安裝時照樣能看
      try { const [o, l] = await Promise.all([every(() => sb.from("plan_orders").select("work_order_no,sort_order,plan_due").order("work_order_no")), every(() => sb.from("plan_log").select("id,work_order_no,old_due,new_due,kind,changed_at,changed_name").order("id", { ascending: false }))]); return { o, l }; }
      catch (e) { if (e.code === "PGRST205" || e.code === "42P01") return null; throw e; }
    };
    const [orders, snap, emps, recent, abns, asg, pl, edit, noRep, sens, hist] = await Promise.all([
      every(() => sb.from("work_orders").select("work_order_no,customer,product_name,qty,due_date,created_at,shipped_at,list_hidden_at,rework_of").is("shipped_at", null).is("list_hidden_at", null).order("work_order_no")),
      sb.from("board_snapshot").select("html").eq("id", "promise").maybeSingle(),
      staffAll(),
      recent28(),
      every(() => sb.rpc("plan_abns").select("id,work_order_no,employee_id,category,note,started_at,ended_at,minutes").not("work_order_no", "is", null).order("id")),
      every(() => sb.from("assignments").select("id,work_order_no,employee_id,station,due_date").order("id")),
      plan(), sb.rpc("has_perm", { p_key: "b_plan" }), sb.rpc("perm_no_report"),
      sb.from("qc_sensitive_customers").select("customer"), history(),
    ]);
    if (snap.error) throw snap.error;
    noTable = !pl; canAsg = edit.data === true; canEdit = !!pl && canAsg;           // 權限設定的「生產排程」勾編輯＝調整交期、派工
    const no = new Set((noRep.data || []).map((x) => (typeof x === "string" ? x : x.perm_no_report))), staff = emps.filter((e) => e.active && ["員工", "組長"].includes(e.role) && !no.has(e.id)).sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    const nos = orders.map((w) => w.work_order_no), name = Object.fromEntries(emps.map((e) => [e.id, e.name])), P = new Map((pl ? pl.o : []).map((x) => [x.work_order_no, x]));
    const [routes, jobs] = await Promise.all([
      chunk(nos, (p) => sb.from("work_order_routes").select("work_order_no,seq,station,station_type,std_minutes,sent_at,due_back,back_at,closed_at").in("work_order_no", p).order("work_order_no").order("seq")),
      chunk(nos, (p) => sb.rpc("plan_jobs").select("id,work_order_no,employee_id,station,status,start_at,end_at,paused_at,qty,scrap_qty,progress_pct,route_seq,machine,note,work_minutes,alloc_minutes").in("work_order_no", p).order("start_at").order("id")),
    ]);
    [...jobs, ...abns, ...asg].forEach((j) => { j.who = name[j.employee_id] || ""; });
    orders.forEach((w) => { const p = P.get(w.work_order_no) || {}; w.sort_order = p.sort_order ?? null; w.plan_due = p.plan_due || null; });
    return { orders, routes, jobs, recent, abns, promise: snap.data ? JSON.parse(snap.data.html) : {}, noPromise: !snap.data, hist, sens: sens.data && sens.data.length ? sens.data.map((x) => x.customer) : null, asg, uid: user.id, staff, log: pl ? pl.l : [], me: name[user.id] || "" };
  }
  const modal = () => $("dlg").open || $("ad").open;
  const load = (window.Poll ? Poll.make : (f) => f)(async () => {
    if (busy || saving || modal()) return;                                    // 正在拖曳或存檔時不要換掉畫面
    try {
      const d = await fetchAll(); if (busy || saving || modal()) return;
      D = d; rebuild(); if (!sort) sort = D.orders.some((o) => o.sort_order != null) ? "custom" : "due";
      loadedAt = new Date((D.now || Date.now()) + 8 * 36e5).toISOString().slice(11, 16) + (D.noPromise ? "（讀不到答應客戶交期）" : ""); show("main"); render();
    } catch (e) { console.error(e); if (V) $("updated").textContent = `連線失敗，畫面是 ${loadedAt} 的資料`; else say("讀不到資料：" + (e.message || e)); }
  }, () => !busy && !saving && !modal());
  async function boot() {
    if (PRE) { habits(); return load(); }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show("login");
    uid = session.user.id; habits(); $("logout").hidden = false;
    const { data: ok, error } = await sb.rpc("has_perm", { p_key: "b_plan", p_mode: "v" });   // 權限設定的「生產排程」
    if (error) return say("讀不到帳號資料：" + error.message);
    if (!ok) return say("這個帳號沒有開放生產排程看板，請主管在「權限設定」開放。");
    $("reload").hidden = false; say("讀取資料中"); await load(); load.start();                                // 每 5 分鐘更新，背景不抓（js/poll.js）
  }
  $("reload").onclick = load;
  $("logout").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $("login").onsubmit = async (e) => {
    e.preventDefault();
    const acc = $("acc").value.trim(), pw = $("pw").value; if (!acc || !pw) return;
    const { error } = await sb.auth.signInWithPassword({ email: `${acc}@report.local`, password: pw });
    if (error) $("loginMsg").textContent = "帳號或密碼錯誤"; else boot();
  };
  boot();
})();
