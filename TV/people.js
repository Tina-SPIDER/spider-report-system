/* ============================================================
   現場產能看板（/TV）：計算（資料來自 floor_people()）
   規則（Tina 2026-12-08）：
   - 出勤：當天有報工就算出勤
   - 報工完整：當天沒有報工缺失（忘記按結束、午休／晚餐沒按暫停…）、報工涵蓋滿 7 小時、沒有超過 21:00 才按結束、沒有太短的報工（0–3 分鐘，巡檢不算）
   - 加班：平日 17:00 以後才算；週六（週日也一樣）整天都算加班；加班超過 2.5 小時才扣晚餐 18:00-18:30（2.5 小時內不扣）；最晚算到 20:30（20:45 也算 20:30）；
           以 0.5 小時為單位，不足 0.5 捨去。21:00 以後才按結束的那一筆不採計（當作忘記按結束）
   - 正常工時：當天第一筆開始 ～ 17:00，扣午休 12:00-13:00，最多 8 小時
   - 達交：全廠訂單（每張工單＝一張訂單，不分隊，每個人同一個數字）；ERP 交期（行事曆可調）；出貨日 ≤ 交期＝準時，過了交期還沒出貨＝逾期，還沒到期的不算
   - 良率：完成數 ÷（完成數＋報廢數）
   同一份檔案給看板用，也給 node 測試用
   ============================================================ */
(function (root) {
  const LUNCH = [720, 780], DINNER = [1080, 1110], OT_START = 1020, OT_END = 1230, LATEST = 1260, FULL_MIN = 420;
  const TARGET = { yield: 95, deliv: 80 };
  const ov = (a, b, r) => Math.max(0, Math.min(b, r[1]) - Math.max(a, r[0]));
  const floorHalf = (h) => Math.floor(h * 2 + 1e-9) / 2;
  const d10 = (x) => String(x).slice(0, 10);

  // 當天「有效的最後結束」：21:00 以後才結束的不採計，改用 21:00 前最後一次結束
  const lastEnd = (d) => (d.l <= LATEST ? d.l : (d.l2 != null ? d.l2 : d.f));

  // 週六、週日：整天算加班
  const isRest = (date) => { if (!date) return false; const w = parse(date).getDay(); return w === 6 || w === 0; };

  // 加班晚餐（Tina 2026-12-10）：加班 2.5 小時以內不扣吃飯時間，超過才扣
  const dinnerCut = (mins, from, to) => (mins <= 150 ? 0 : ov(from, to, DINNER));

  // 加班（小時，0.5 為單位）；date＝'YYYY-MM-DD'
  function overtime(d, date) {
    if (!d) return 0;
    const end = Math.min(lastEnd(d), OT_END);
    if (isRest(date)) {             // 週末：第一筆開始就算，扣午休、晚餐，一樣最多算到 20:30
      if (end <= d.f) return 0;
      const mins = end - d.f - ov(d.f, end, LUNCH);
      return floorHalf((mins - dinnerCut(mins, d.f, end)) / 60);
    }
    if (end <= OT_START) return 0;
    const start = Math.max(d.f, OT_START);
    if (end <= start) return 0;
    return floorHalf((end - start - dinnerCut(end - start, start, end)) / 60);
  }

  // 正常工時（小時）：第一筆開始 ～ 17:00（或更早結束），扣午休，最多 8 小時
  function regular(d, date) {
    if (!d || isRest(date)) return 0;
    const end = Math.min(lastEnd(d), OT_START);
    if (end <= d.f) return 0;
    return Math.min(8, Math.round((end - d.f - ov(d.f, end, LUNCH)) / 60 * 10) / 10);
  }

  // ---------- 日期 ----------
  const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const parse = (s) => { const [y, m, d] = d10(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const monday = (s) => { const d = parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
  const md = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const wk = (s) => '週' + WD[parse(s).getDay()];

  // 四個期間：今天／昨天（前一個上班日）／上週／上上週（週一～週日）
  function periods(P) {
    const t = P.today, wd = (P.workdays || []).filter((d) => d <= t);
    const prev = wd.filter((d) => d < t && isWorkday(P, d)).pop() || addD(t, -1);   // 週末有人加班不算「前一工作日」
    const m0 = monday(t), w1 = addD(m0, -7), w2 = addD(m0, -14);
    return [
      { key: 'today', label: '今天', short: '今天', sub: `${md(t)}（${wk(t)}）`, from: t, to: t, day: true },
      { key: 'prev', label: prev === addD(t, -1) ? '昨天' : '前一工作日', short: prev === addD(t, -1) ? '昨天' : `週${'日一二三四五六'[parse(prev).getDay()]}`, sub: `${md(prev)}（${wk(prev)}）`, from: prev, to: prev, day: true },
      { key: 'w1', label: '上週', short: '上週', sub: `${md(w1)}–${md(addD(w1, 6))}`, from: w1, to: addD(w1, 6) },
      { key: 'w2', label: '上上週', short: '上上週', sub: `${md(w2)}–${md(addD(w2, 6))}`, from: w2, to: addD(w2, 6) },
    ];
  }
  const inP = (d, p) => d10(d) >= p.from && d10(d) <= p.to;

  // ---------- 一個人、一天 ----------
  function dayInfo(P, person, d) {
    const v = (person.days || {})[d];
    const err = (person.iss || []).filter((x) => d10(x[0]) === d).length;
    if (!v) return { att: false, err, short: false, ok: false };
    const live = d === P.today || !!v.run;          // 今天／還在做：先不判「不足 7 小時」
    const short = !live && Number(v.cov || 0) < FULL_MIN;
    const late = !!v.n21;                           // 21:00 以後才按結束（或到現在還沒按）
    const tiny = Number(v.s3 || 0);                 // 太短的報工（0–3 分鐘，巡檢不算）
    return { att: true, err, short, late, tiny, live, ok: !err && !short && !late && !tiny, v };
  }

  // ---------- 整天沒報工（Tina 2026-12-15：算一天不完整） ----------
  // 上班日＝週一到週五且至少三成的人有報工（否則當作放假，跟紅單同一個算法）；今天不算；到職前、免報工、請假申訴通過的不算
  function isWorkday(P, d) {
    const w = parse(d).getDay();
    if (w === 0 || w === 6) return false;
    const all = P.people || [];
    return all.filter((x) => (x.days || {})[d]).length >= Math.max(1, Math.ceil(all.length * 0.3));
  }
  const absentDays = (P, person, p) => (person.id === 'plant' || person.exempt ? [] : (P.workdays || []).filter((d) => inP(d, p) && d < P.today
    && !(person.days || {})[d] && (!person.since || d >= person.since) && !(person.leave || []).includes(d) && isWorkday(P, d)));

  // ---------- 一個人、一個期間 ----------
  function stats(P, person, p) {
    const wd = (P.workdays || []).filter((d) => inP(d, p) && d <= P.today);
    const days = Object.keys(person.days || {}).filter((d) => inP(d, p)).sort();
    let okDays = 0, errDays = 0, shortDays = 0, q = 0, sc = 0, ot = 0, reg = 0, tm = 0, bm = 0, n21 = 0, s3 = 0, s3Days = 0;
    days.forEach((d) => {
      const i = dayInfo(P, person, d), v = i.v;
      if (i.ok) okDays++; if (i.err) errDays++; if (i.short) shortDays++; if (v.n21) n21++; if (i.tiny) { s3 += i.tiny; s3Days++; }
      q += Number(v.q || 0); sc += Number(v.sc || 0); ot += overtime(v, d); reg += regular(v, d);
      tm += Number(v.tm || 0); bm += Number(v.bm || 0);
    });
    const err = (person.iss || []).filter((x) => inP(x[0], p)).length;
    const reds = (person.red || []).filter((x) => inP(x[0], p)).length;
    const abn = (person.abn || []).filter((x) => inP(x[0], p));
    let on = 0, late = 0;
    // 達交率＝全廠訂單（每張工單＝一張訂單，不分 A／B 隊，每個人都看同一個數字）；讀不到才退回「這個人做過的工單」
    (P.orders || person.wos || []).forEach(([, due, ship]) => {
      due = d10(due); ship = ship ? d10(ship) : null;
      if (!inP(due, p)) return;
      if (ship && ship <= due) on++; else if (ship || due < P.today) late++;
    });
    return {
      redKinds: (person.red || []).filter((x) => inP(x[0], p)).reduce((m, x) => ((m[x[3] || '品檢不確實'] = (m[x[3] || '品檢不確實'] || 0) + 1), m), {}),
      absent: absentDays(P, person, p).length,
      wd: wd.length, att: days.length, okDays, errDays, shortDays, err, n21, s3, s3Days, reds, abn,
      q, sc, yieldPct: q + sc > 0 ? q / (q + sc) * 100 : null,
      on, late, deliv: on + late ? on / (on + late) * 100 : null,
      ot, reg, tm, bm, batchPct: tm ? bm / tm * 100 : null,
    };
  }

  // 前 n 個整週（不含本週）
  const pastWeeks = (P, n) => { const m0 = monday(P.today); return Array.from({ length: n }, (_, k) => ({ from: addD(m0, -7 * (k + 1)), to: addD(m0, -7 * (k + 1) + 6) })); };
  // 平常一週加班（前 4 週有出勤的週平均）
  function usualOT(P, person) {
    const s = pastWeeks(P, 4).map((w) => stats(P, person, w)).filter((x) => x.att);
    return s.length ? s.reduce((a, x) => a + x.ot, 0) / s.length : null;
  }
  // 前 4 週準時達交率
  function deliv4(P, person) {
    let on = 0, late = 0; pastWeeks(P, 4).forEach((w) => { const s = stats(P, person, w); on += s.on; late += s.late; });
    return on + late ? on / (on + late) * 100 : null;
  }

  // ---------- 近 N 個上班日 ----------
  const recent = (P, n) => (P.workdays || []).filter((d) => d <= P.today).slice(-n);
  function chart(P, person, n) {
    return recent(P, n).map((d) => { const v = (person.days || {})[d]; return { d, reg: v ? regular(v, d) : 0, ot: v ? overtime(v, d) : 0, att: !!v }; });
  }

  // 機台時數：每台 → 各期間小時、主要站別（近 22 個上班日排序）
  function machines(P, list, pers, n) {
    const r22 = new Set(recent(P, n || 22)), m = {};
    list.forEach((person) => Object.entries(person.days || {}).forEach(([d, v]) => Object.entries(v.mc || {}).forEach(([k, min]) => {
      const [mach, st] = k.split('|'); const x = m[mach] || (m[mach] = { mach, st: {}, tot: 0, per: {} });
      min = Number(min || 0);
      if (r22.has(d)) { x.tot += min; x.st[st] = (x.st[st] || 0) + min; }
      pers.forEach((p) => { if (inP(d, p)) x.per[p.key] = (x.per[p.key] || 0) + min; });
    })));
    return Object.values(m).filter((x) => x.tot > 0).sort((a, b) => b.tot - a.tot).map((x) => {
      const i = x.mach.indexOf('-');
      return { code: i > 0 ? x.mach.slice(0, i) : x.mach, name: i > 0 ? x.mach.slice(i + 1) : '', station: Object.entries(x.st).sort((a, b) => b[1] - a[1])[0][0], per: x.per, tot: x.tot };
    });
  }

  // ---------- 全廠：把所有人加起來（達交用工單去重複）----------
  function plantPerson(P) {
    const all = P.people || [], wos = {};
    all.forEach((p) => (p.wos || []).forEach((w) => (wos[w[0]] = w)));
    return { id: 'plant', name: '全廠', days: {}, iss: [], red: all.flatMap((p) => p.red || []), abn: all.flatMap((p) => p.abn || []), wos: Object.values(wos) };
  }
  function plantStats(P, p) {
    const s = (P.people || []).map((x) => stats(P, x, p));
    const sum = (k) => s.reduce((a, x) => a + (x[k] || 0), 0);
    const pp = stats(P, plantPerson(P), p);       // 紅單、達交（去重複）
    const q = sum('q'), sc = sum('sc'), tm = sum('tm'), bm = sum('bm');
    return {
      wd: s.length ? Math.max(...s.map((x) => x.wd)) : 0, absent: sum('absent'), att: sum('att'), okDays: sum('okDays'), errDays: sum('errDays'), shortDays: sum('shortDays'),
      err: sum('err'), n21: sum('n21'), s3: sum('s3'), s3Days: sum('s3Days'), reds: pp.reds, redKinds: pp.redKinds, abn: pp.abn, people: s.filter((x) => x.att).length,
      q, sc, yieldPct: q + sc > 0 ? q / (q + sc) * 100 : null, on: pp.on, late: pp.late, deliv: pp.deliv,
      ot: sum('ot'), reg: sum('reg'), tm, bm, batchPct: tm ? bm / tm * 100 : null,
    };
  }
  function plantUsualOT(P) {
    const s = pastWeeks(P, 4).map((w) => plantStats(P, w)).filter((x) => x.att);
    return s.length ? s.reduce((a, x) => a + x.ot, 0) / s.length : null;
  }
  // 全廠每天：平均每位出勤人員的正常／加班
  function plantChart(P, n) {
    return recent(P, n).map((d) => {
      const vs = (P.people || []).map((p) => (p.days || {})[d]).filter(Boolean);
      if (!vs.length) return { d, reg: 0, ot: 0, att: false };
      return { d, att: true, n: vs.length, reg: vs.reduce((a, v) => a + regular(v, d), 0) / vs.length, ot: vs.reduce((a, v) => a + overtime(v, d), 0) / vs.length };
    });
  }

  // ---------- 本月加班（1 號～月底；Tina 2026-12-13：上限 45 小時，40 小時起紅色提醒） ----------
  const monthDays = (P) => {
    const t = parse(P.today), last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    return Array.from({ length: last }, (_, k) => ymd(new Date(t.getFullYear(), t.getMonth(), k + 1)));
  };
  const monthOT = (P, person) => monthDays(P).filter((d) => d <= P.today).reduce((a, d) => a + overtime((person.days || {})[d], d), 0);
  // 圖表：本月每一天的加班；還沒到的日子 future＝true
  function monthChart(P, person) {
    return monthDays(P).map((d) => { const v = (person.days || {})[d]; return { d, ot: v ? overtime(v, d) : 0, att: !!v, future: d > P.today }; });
  }
  function plantMonthChart(P) {      // 全廠：平均每位出勤人員
    return monthDays(P).map((d) => {
      const vs = (P.people || []).map((p) => (p.days || {})[d]).filter(Boolean);
      return { d, ot: vs.length ? vs.reduce((a, v) => a + overtime(v, d), 0) / vs.length : 0, att: !!vs.length, future: d > P.today };
    });
  }

  // 停最多：期間內異常分鐘最多的類別
  function topStop(abn) {
    const m = {}; let tot = 0;
    abn.forEach((x) => { const c = String(x[1]).replace(/^其他：.*/, '其他'); m[c] = (m[c] || 0) + Number(x[2] || 0); tot += Number(x[2] || 0); });
    const top = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
    return top ? { cat: top[0], pct: tot ? top[1] / tot * 100 : 0, hours: tot / 60, n: abn.length } : null;
  }

  const api = { isWorkday, absentDays, OT_WARN: 40, OT_MAX: 45, monthOT, monthChart, plantMonthChart, TARGET, FULL_MIN, isRest, overtime, regular, lastEnd, periods, dayInfo, stats, usualOT, deliv4, recent, chart, machines,
    plantPerson, plantStats, plantUsualOT, plantChart, topStop, md, wk, addD, monday, inP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.People = api;
})(typeof window !== 'undefined' ? window : globalThis);
