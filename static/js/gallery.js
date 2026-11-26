(function () {
  "use strict";
  const grid = document.getElementById("gal-grid");
  if (!grid) return;
  const data = JSON.parse(document.getElementById("gal-data").textContent);
  const lb = document.getElementById("lightbox"), stage = document.getElementById("lb-stage"), title = document.getElementById("lb-title");
  let cat = "ALL", idx = 0;
  const visible = () => data.map((d, i) => ({ ...d, i })).filter((d) => cat === "ALL" || d.category === cat);

  document.getElementById("gal-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    cat = b.dataset.cat;
    document.querySelectorAll("#gal-tabs [data-cat]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    grid.querySelectorAll("li").forEach((li) => (li.hidden = cat !== "ALL" && li.dataset.cat !== cat));
  });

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
    idx = visible().findIndex((d) => d.i === Number(b.dataset.index));
    show(); lb.showModal();
  });
  const step = (n) => { const len = visible().length; idx = (idx + n + len) % len; show(); };
  document.getElementById("lb-prev").onclick = () => step(-1);
  document.getElementById("lb-next").onclick = () => step(1);
  lb.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); });
  lb.addEventListener("close", () => stage.replaceChildren());
})();
