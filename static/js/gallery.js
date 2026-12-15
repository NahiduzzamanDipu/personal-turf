(function () {
  "use strict";
  const grid = document.getElementById("gal-grid");
  const dataEl = document.getElementById("gal-data");
  const lb = document.getElementById("lightbox"), stage = document.getElementById("lb-stage"), title = document.getElementById("lb-title");
  const tabs = document.getElementById("gal-tabs"), prev = document.getElementById("lb-prev"), next = document.getElementById("lb-next");
  if (!grid || !dataEl || !lb || !stage || !title) return;
  const data = JSON.parse(dataEl.textContent);
  let cat = "ALL", idx = 0;
  const visible = () => data.map((d, i) => ({ ...d, i })).filter((d) => cat === "ALL" || d.category === cat);

  if (tabs) {
    tabs.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]"); if (!b) return;
      cat = b.dataset.cat;
      document.querySelectorAll("#gal-tabs [data-cat]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      grid.querySelectorAll("li").forEach((li) => (li.hidden = cat !== "ALL" && li.dataset.cat !== cat));
    });
  }

  function show() {
    const list = visible(); const d = list[idx]; if (!d) return;
    title.textContent = d.title;
    stage.replaceChildren();
    const m = document.createElement(d.type === "VIDEO" ? "video" : "img");
    m.src = d.url; m.className = "max-h-full max-w-full rounded-xl object-contain";
    if (d.type === "VIDEO") { m.controls = true; m.autoplay = true; m.playsInline = true; } else m.alt = d.alt;
    stage.append(m);
  }
  grid.addEventListener("click", (e) => {
    const b = e.target.closest("[data-index]"); if (!b) return;
    const found = visible().findIndex((d) => d.i === Number(b.dataset.index));
    if (found < 0) return;
    idx = found;
    show();
    if (lb.showModal) lb.showModal();
  });
  const step = (n) => { const len = visible().length; if (!len) return; idx = (idx + n + len) % len; show(); };
  if (prev) prev.onclick = () => step(-1);
  if (next) next.onclick = () => step(1);
  lb.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); });
  lb.addEventListener("close", () => stage.replaceChildren());
})();
