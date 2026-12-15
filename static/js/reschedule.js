/* Reschedule picker (customer and staff) + footage download + segment toggle. */
(function () {
  "use strict";
  const { api, toast, busy } = window.TZ;

  // Footage: custom range toggle and download links
  const seg = document.getElementById("seg");
  const segCustom = document.getElementById("seg-custom");
  if (seg && segCustom) seg.addEventListener("change", () => (segCustom.hidden = seg.value !== "CUSTOM"));
  document.querySelectorAll("form[data-download]").forEach((f) => {
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      try { const r = await api(f.dataset.ajax, { body: { access: f.access ? f.access.value : undefined } }); window.location.href = r.url; } catch (err) { toast("error", err.message); }
    }, true);
  });

  const cfgEl = document.getElementById("rs-config");
  const dlg = document.getElementById("resched");
  if (!cfgEl || !dlg) return;
  const cfg = JSON.parse(cfgEl.textContent);
  const OFF = 6 * 3600e3, DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const today = new Date(Date.now() + OFF).toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const bdt = (n) => "৳" + Math.round(n).toLocaleString("en-IN");
  const max = cfg.slotCount || 1;
  const makeEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let date = null, slots = [], sel = [], ctl = null;

  function renderDates() {
    const wrap = document.getElementById("rs-dates");
    if (!wrap) return;
    wrap.replaceChildren();
    for (let i = 0; i < (cfg.days || 30); i++) {
      const d = addDays(today, i), dt = new Date(d + "T00:00:00Z"), on = d === date;
      const b = makeEl("button", "focus-ring flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border text-xs " + (on ? "border-neon bg-neon text-neon-ink" : "border-line"));
      b.type = "button";
      b.append(makeEl("span", "", DAYS[dt.getUTCDay()]), makeEl("span", "text-base font-semibold", d.slice(8)), makeEl("span", "", MONTHS[dt.getUTCMonth()]));
      b.onclick = () => load(d);
      wrap.append(b);
    }
  }

  function renderSlots() {
    const wrap = document.getElementById("rs-slots");
    if (!wrap) return;
    wrap.replaceChildren();
    const ul = makeEl("ul", "grid grid-cols-2 gap-2 sm:grid-cols-3");
    slots.forEach((s) => {
      const on = sel.includes(s.startsAt);
      const b = makeEl("button", "slot slot-" + s.status + (on ? " is-selected" : ""));
      b.type = "button"; b.disabled = s.status !== "AVAILABLE";
      const priceOrStatus = on ? "Selected" : s.status === "AVAILABLE" ? bdt(s.price) : String(s.status || "").toLowerCase();
      b.append(makeEl("span", "font-semibold", s.label), makeEl("span", "text-[11px] opacity-80", priceOrStatus));
      b.onclick = () => {
        const idx = (iso) => slots.findIndex((x) => x.startsAt === iso);
        let cur = sel.slice().sort((a, c) => idx(a) - idx(c));
        if (cur.includes(s.startsAt)) cur = cur[0] === s.startsAt ? cur.slice(1) : cur[cur.length - 1] === s.startsAt ? cur.slice(0, -1) : [s.startsAt];
        else if (cur.length && cur.length < max && (idx(s.startsAt) === idx(cur[cur.length - 1]) + 1 || idx(s.startsAt) === idx(cur[0]) - 1)) cur = idx(s.startsAt) > idx(cur[0]) ? cur.concat(s.startsAt) : [s.startsAt].concat(cur);
        else cur = [s.startsAt];
        sel = cur; renderSlots();
      };
      const li = document.createElement("li"); li.append(b); ul.append(li);
    });
    wrap.append(ul);
    const save = document.getElementById("rs-save");
    if (save) {
      save.disabled = sel.length !== max;
      save.textContent = sel.length === max ? "Move booking here" : "Select " + max + " consecutive slot" + (max > 1 ? "s" : "");
    }
  }

  async function load(d) {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    date = d; sel = []; slots = []; renderDates();
    const wrap = document.getElementById("rs-slots");
    if (wrap) wrap.replaceChildren(makeEl("p", "text-sm text-muted", "Loading…"));
    const save = document.getElementById("rs-save");
    if (save) save.disabled = true;
    try {
      const resp = await api("/api/v1/availability?" + new URLSearchParams({ type: cfg.type, resourceId: cfg.resourceId, date: d }), { signal: ctl.signal });
      slots = (resp && resp.slots) || [];
      renderSlots();
    } catch (e) {
      if (e && e.name === "AbortError") return;
      slots = []; renderSlots();
      toast("error", e.message);
    }
  }

  const saveBtn = document.getElementById("rs-save");
  if (saveBtn) {
    saveBtn.onclick = async (e) => {
      if (!date || sel.length !== max) return;
      busy(e.currentTarget, true);
      try {
        await api("/api/v1/bookings/" + cfg.bookingId + "/reschedule", { body: { date, slotStarts: sel, access: cfg.access || undefined } });
        toast("success", "Booking moved"); setTimeout(() => window.location.reload(), 500);
      } catch (err) { toast("error", err.message); } finally { busy(e.currentTarget, false); }
    };
  }
  document.querySelectorAll('[data-open="resched"]').forEach((b) => b.addEventListener("click", () => { if (!date) load(today); }));
  renderDates();
})();
