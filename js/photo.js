// ============================================================
//  拍照（全部選填，2026-12-25）：回報異常修整／重工、結束報工時可以拍；主管在回報卡片和報工紀錄看
//  照片放 Supabase 的私人資料夾 photos（_live_v153_photos.sql）。還沒跑 SQL 時完全不出現。
// ============================================================
(function () {
  "use strict";
  const P = (window.Photo = {});
  const TX = {
    zh: { add: "📷 拍照（選填）", full: "最多 {n} 張", fail: "照片沒有傳上去（報工已經送出）", none: "沒有照片", close: "關閉" },
    vi: { add: "📷 Chụp ảnh (không bắt buộc)", full: "Tối đa {n} ảnh", fail: "Ảnh chưa gửi được (đã báo công xong)", none: "Không có ảnh", close: "Đóng" },
  };
  const tx = (k) => TX[window.App && App.ME && App.ME.lang === "vi" ? "vi" : "zh"][k];

  let ready = null;
  P.ready = () => ready || (ready = Promise.resolve(sb.from("photos").select("id").limit(1)).then((r) => { if (r.error) ready = null; return !r.error; }, () => { ready = null; return false; }));

  // 手機原圖好幾 MB：長邊縮到 1600、轉 JPEG，大約 0.3 MB
  P.shrink = async function (file) {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", 0.72));
  };

  // 在 host 裡放拍照鈕；回傳 { files, send(meta) }
  P.picker = function (host, max) {
    const files = [];
    host.innerHTML = `<div class="hide" style="margin-top:12px">
      <label class="btn ghost" style="display:block;text-align:center;cursor:pointer;margin:0">${tx("add")}<input type="file" accept="image/*" capture="environment" style="display:none"></label>
      <div data-list style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"></div></div>`;
    const box = host.firstElementChild, input = box.querySelector("input"), list = box.querySelector("[data-list]");
    const paint = () => {
      list.querySelectorAll("img").forEach((i) => URL.revokeObjectURL(i.src));
      list.innerHTML = files.map((f, i) => `<button type="button" data-i="${i}" style="position:relative;padding:0;border:1px solid #2a3649;border-radius:8px;overflow:hidden;background:none;cursor:pointer"><img src="${URL.createObjectURL(f)}" alt="" style="display:block;width:80px;height:80px;object-fit:cover"><span style="position:absolute;top:0;right:0;background:#000a;color:#fff;padding:0 7px">✕</span></button>`).join("");
      list.querySelectorAll("button").forEach((b) => (b.onclick = () => { files.splice(Number(b.dataset.i), 1); paint(); }));
    };
    input.onchange = () => {
      const f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      if (files.length >= max) { if (max > 1) return toast(tx("full").replace("{n}", max), "err"); files.length = 0; }   // 只收一張：重拍就換掉
      files.push(f); paint();
    };
    P.ready().then((ok) => box.classList.toggle("hide", !ok));
    return { files, send: (meta) => P.upload(files.slice(), meta) };
  };

  // 上傳失敗不擋報工，只提醒
  P.upload = async function (files, meta) {
    let bad = false;
    for (let i = 0; i < files.length; i++) {
      try {
        const path = `${App.ME.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const up = await sb.storage.from("photos").upload(path, await P.shrink(files[i]), { contentType: "image/jpeg" });
        if (up.error) throw up.error;
        const ins = await sb.from("photos").insert(Object.assign({ path, employee_id: App.ME.id }, meta));
        if (ins.error) throw ins.error;
      } catch (e) { console.error(e); bad = true; }
    }
    if (bad) toast(tx("fail"), "err");
  };

  const urls = async (rows) => (await Promise.all(rows.map((r) => sb.storage.from("photos").createSignedUrl(r.path, 3600)))).map((x) => x.data && x.data.signedUrl).filter(Boolean);
  const imgs = (list, size) => list.map((u) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="" style="display:block;width:${size};height:${size === "100%" ? "auto" : size};object-fit:cover;border-radius:8px"></a>`).join("");

  // 回報卡片上的縮圖
  P.thumbs = async function (reportId, host) {
    const { data, error } = await sb.from("photos").select("path").eq("report_id", reportId).order("id");
    if (error || !data || !data.length || !host) return;
    host.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:8px";
    host.innerHTML = imgs(await urls(data), "96px");
  };

  P.view = async function (rows) {
    const list = await urls(rows);
    const m = document.createElement("div");
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.8);z-index:95;overflow:auto;padding:16px";
    m.innerHTML = `<div style="max-width:720px;margin:0 auto;display:grid;gap:12px">${imgs(list, "100%") || `<p style="color:#fff">${tx("none")}</p>`}<button type="button" class="btn">${tx("close")}</button></div>`;
    m.querySelector("button").onclick = () => m.remove();
    document.body.appendChild(m);
  };

  // 報工紀錄表格：有照片的那一列，備註欄多一顆 📷（rows 的順序＝表格列順序）
  P.decorate = async function (rows, trs) {
    const jobs = rows.map((j) => j.id), batches = [...new Set(rows.map((j) => j.batch_id).filter(Boolean))];
    if (!jobs.length) return;
    const ors = [`job_id.in.(${jobs.join(",")})`];
    if (batches.length) ors.push(`batch_id.in.(${batches.join(",")})`);
    const { data, error } = await sb.from("photos").select("path,job_id,batch_id").or(ors.join(","));
    if (error || !data || !data.length) return;
    rows.forEach((j, i) => {
      const mine = data.filter((p) => p.job_id === j.id || (j.batch_id && p.batch_id === j.batch_id));
      const td = trs[i + 1] && trs[i + 1].children[13];
      if (!mine.length || !td) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn small ghost"; b.textContent = "📷 " + mine.length;
      b.onclick = () => P.view(mine);
      td.appendChild(b);
    });
  };
})();
