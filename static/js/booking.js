/* Booking flow (turf + gaming, public + staff). Config: <script id="flow-config" type="application/json">. */
(function () {
  "use strict";
  const root = document.getElementById("booking-flow");
  if (!root) return;
  const { api, toast, busy, showErrors } = window.TZ;
  const cfg = JSON.parse(document.getElementById("flow-config").textContent);
  const admin = root.dataset.admin === "1";
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ── Dhaka time helpers (UTC+6, no DST) ──
  const OFF = 6 * 3600e3;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const local = (d) => new Date(d.getTime() + OFF);
  const ymd = (d) => local(d).toISOString().slice(0, 10);
  const today = ymd(new Date());
  const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const fmtTime = (iso) => {
    const raw = new Date(iso);
    if (Number.isNaN(raw.getTime())) return "—";
    const d = local(raw); let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, "0"); const s = h < 12 ? "AM" : "PM"; h = h % 12 || 12; return h + ":" + m + " " + s;
  };
  const fmtDate = (s) => {
    const parts = String(s || "").split("-");
    if (parts.length !== 3 || !MONTHS[+parts[1] - 1]) return "—";
    return parts[2] + " " + MONTHS[+parts[1] - 1] + " " + parts[0];
  };
  const safeBgUrl = (u) => 'url("' + encodeURI(String(u)).replace(/"/g, '\\"') + '")';
  const bdt = (n) => (n < 0 ? "-" : "") + "৳" + Math.abs(Math.round(n)).toLocaleString("en-IN");
  const dur = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? (m ? h + " hr " + m + " min" : h + " hr") : m + " min"; };
  const METHOD = { CASH: "Cash at venue", BKASH: "bKash", NAGAD: "Nagad", ROCKET: "Rocket", BANK: "Bank transfer", CARD: "Card", OTHER: "Other" };

  const st = {
    categoryId: null, gameId: cfg.initialGameId || null, resourceId: cfg.type === "TURF" ? cfg.initialResourceId : null,
    date: today, session: "all", avail: null, selected: [], hold: null, quote: null, coupon: null, method: (cfg.methods || ["CASH"])[0], timer: null, ctl: null,
  };
  if (st.gameId) { const g = cfg.games.find((x) => x.id === st.gameId); st.categoryId = g ? g.categoryId : null; }
  if (cfg.type === "GAMING" && !st.categoryId && cfg.categories && cfg.categories.length) st.categoryId = cfg.categories[0].id;

  // ── Renderers ──
  function renderGames() {
    if (cfg.type !== "GAMING") return;
    const cats = $("bf-cats"); cats.replaceChildren();
    cfg.categories.forEach((c) => {
      const b = el("button", "chip", c.name); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(st.categoryId === c.id));
      b.onclick = () => { st.categoryId = c.id; st.gameId = null; st.resourceId = null; renderAll(); };
      cats.append(b);
    });
    const list = $("bf-games"); list.replaceChildren();
    cfg.games.filter((g) => !st.categoryId || g.categoryId === st.categoryId).forEach((g) => {
      const b = el("button", "focus-ring overflow-hidden rounded-2xl border text-left transition " + (st.gameId === g.id ? "border-neon ring-1 ring-neon" : "border-line"));
      b.type = "button";
      const img = el("div", "aspect-[16/9] bg-raised bg-cover bg-center"); if (g.coverUrl) img.style.backgroundImage = safeBgUrl(g.coverUrl);
      const body = el("div", "p-3");
      body.append(el("p", "truncate font-semibold", g.name), el("p", "text-xs text-muted", g.platform + " · " + (g.minPlayers === g.maxPlayers ? g.maxPlayers : g.minPlayers + "–" + g.maxPlayers) + " players"));
      b.append(img, body);
      b.onclick = () => { st.gameId = g.id; st.resourceId = null; renderAll(); };
      list.append(b);
    });
  }

  function visibleResources() {
    return cfg.type === "GAMING" && st.gameId ? cfg.resources.filter((r) => (r.gameIds || []).includes(st.gameId)) : cfg.resources;
  }

  function renderResources() {
    const sec = $("bf-res-section");
    sec.hidden = cfg.type === "GAMING" && !st.gameId;
    const wrap = $("bf-resources"); wrap.replaceChildren();
    const list = visibleResources();
    if (!list.length) { wrap.append(el("p", "w-full rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted", "No setups currently offer this game.")); return; }
    list.forEach((r) => {
      const b = el("button", "focus-ring flex w-[78%] shrink-0 snap-start items-center gap-3 rounded-2xl border p-3 text-left transition sm:w-72 " + (st.resourceId === r.id ? "border-neon bg-neon/[0.06] ring-1 ring-neon" : "border-line bg-surface"));
      b.type = "button";
      const img = el("div", "h-14 w-14 shrink-0 rounded-xl bg-raised bg-cover bg-center"); if (r.image) img.style.backgroundImage = safeBgUrl(r.image);
      const t = el("div", "min-w-0");
      t.append(el("p", "truncate font-semibold", r.name)); if (r.subtitle) t.append(el("p", "truncate text-xs text-muted", r.subtitle)); t.append(el("p", "mt-0.5 text-xs text-neon", "from " + bdt(r.pricePerHour) + "/hr"));
      b.append(img, t);
      b.onclick = () => { if (st.resourceId !== r.id) { st.resourceId = r.id; st.selected = []; st.avail = null; renderAll(); load(); } };
      wrap.append(b);
    });
  }

  function renderDates() {
    const wrap = $("bf-dates"); wrap.replaceChildren();
    for (let i = 0; i < (cfg.days || 14); i++) {
      const d = addDays(today, i);
      const on = d === st.date;
      const b = el("button", "focus-ring flex h-[72px] w-[60px] shrink-0 snap-start flex-col items-center justify-center rounded-2xl border transition " + (on ? "border-neon bg-neon text-neon-ink" : "border-line bg-surface"));
      b.type = "button"; b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(on));
      const dt = new Date(d + "T00:00:00Z");
      b.append(el("span", "text-[11px] font-medium " + (on ? "text-neon-ink/70" : "text-muted"), i === 0 ? "Today" : DAYS[dt.getUTCDay()]), el("span", "font-display text-xl font-semibold leading-tight", d.slice(8)), el("span", "text-[10px] " + (on ? "text-neon-ink/70" : "text-muted"), MONTHS[dt.getUTCMonth()]));
      b.onclick = () => { st.date = d; st.selected = []; st.avail = null; renderDates(); renderSlots(); renderCta(); load(); };
      wrap.append(b);
    }
  }

  function renderSessions() {
    const wrap = $("bf-sessions"); wrap.replaceChildren();
    const a = st.avail; if (!a || !a.sessions.length) return;
    const counts = {};
    a.slots.forEach((s) => { if (s.sessionKey && s.status === "AVAILABLE") counts[s.sessionKey] = (counts[s.sessionKey] || 0) + 1; });
    [{ key: "all", name: "All" }].concat(a.sessions).forEach((s) => {
      const b = el("button", "chip", s.name); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(st.session === s.key));
      if (s.key !== "all") b.append(el("span", "rounded-full bg-raised px-1.5 text-[11px] tabular-nums", String(counts[s.key] || 0)));
      b.onclick = () => { st.session = s.key; renderSessions(); renderSlots(); };
      wrap.append(b);
    });
  }

  const STATUS_TEXT = { AVAILABLE: "Available", BOOKED: "Booked", PENDING: "Reserved", UNAVAILABLE: "Unavailable", MAINTENANCE: "Maintenance" };

  function renderSlots() {
    const wrap = $("bf-slots"); wrap.replaceChildren();
    const a = st.avail;
    if (!a) { const g = el("div", "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"); for (let i = 0; i < 8; i++) g.append(el("div", "h-16 animate-pulse rounded-xl bg-raised")); wrap.append(g); return; }
    if (a.blackout) { wrap.append(el("p", "rounded-2xl border border-line p-6 text-center text-sm text-muted", "Closed on this date — " + a.blackout)); return; }
    const shown = st.session === "all" ? a.slots : a.slots.filter((s) => s.sessionKey === st.session);
    if (!shown.length) { wrap.append(el("p", "rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted", "No slots in this session.")); return; }
    const ul = el("ul", "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4");
    shown.forEach((s) => {
      const sel = st.selected.includes(s.startsAt);
      const b = el("button", "slot slot-" + s.status + (sel ? " is-selected" : ""));
      b.type = "button"; b.disabled = s.status !== "AVAILABLE" && !s.heldByMe; b.setAttribute("aria-pressed", String(sel));
      b.setAttribute("aria-label", s.label + ", " + (sel ? "selected" : STATUS_TEXT[s.status]) + ", " + bdt(s.price));
      const line = el("span", "mt-0.5 flex w-full items-center justify-between text-[11px]");
      line.append(el("span", sel ? "text-info" : "opacity-80", sel ? "Selected" : s.status === "AVAILABLE" || s.heldByMe ? bdt(s.price) : STATUS_TEXT[s.status]));
      if (s.status === "AVAILABLE" && s.priceLabel !== "STANDARD" && !sel) line.append(el("span", "rounded bg-raised px-1 text-[10px] uppercase tracking-wide text-muted", s.priceLabel.replace("_", "-").toLowerCase()));
      b.append(el("span", "text-[15px] font-semibold tabular-nums", s.label), line);
      b.onclick = () => toggle(s);
      const li = el("li"); li.append(b); ul.append(li);
    });
    wrap.append(ul);
  }

  function renderCta() {
    $("bf-cta").hidden = !st.resourceId;
    const a = st.avail;
    const slots = a ? a.slots.filter((s) => st.selected.includes(s.startsAt)) : [];
    const sum = $("bf-summary"); sum.replaceChildren();
    if (slots.length) {
      sum.append(el("p", "truncate text-sm font-semibold", fmtTime(slots[0].startsAt) + " – " + fmtTime(slots[slots.length - 1].endsAt)));
      const p = el("p", "text-xs text-muted", slots.length + " slot" + (slots.length > 1 ? "s" : "") + " · "); p.append(el("span", "font-semibold text-ink", bdt(slots.reduce((t, s) => t + s.price, 0)))); sum.append(p);
    } else {
      const min = a ? a.resource.minSlots : 1;
      sum.append(el("p", "text-sm text-muted", min > 1 ? "Select " + min + "+ consecutive slots" : "Select one or more slots"));
    }
    $("bf-continue").disabled = !slots.length;
    if (a) $("bf-rules").textContent = dur(a.resource.slotMinutes) + " slots · max " + a.resource.maxSlots;
  }

  function renderAll() {
    renderGames(); renderResources();
    $("bf-time").hidden = !st.resourceId;
    if (st.resourceId) { renderDates(); renderSessions(); renderSlots(); }
    renderCta();
  }

  // Selection stays a consecutive run; clicking outside the run starts a new one.
  function toggle(s) {
    const all = st.avail.slots, idx = (iso) => all.findIndex((x) => x.startsAt === iso);
    let sel = st.selected.slice().sort((a, b) => idx(a) - idx(b));
    const max = st.avail.resource.maxSlots;
    if (sel.includes(s.startsAt)) {
      if (sel[0] === s.startsAt) sel = sel.slice(1); else if (sel[sel.length - 1] === s.startsAt) sel = sel.slice(0, -1); else sel = [s.startsAt];
    } else if (!sel.length) sel = [s.startsAt];
    else {
      const first = idx(sel[0]), last = idx(sel[sel.length - 1]), i = idx(s.startsAt);
      if ((i === last + 1 || i === first - 1) && sel.length < max) sel = i > last ? sel.concat(s.startsAt) : [s.startsAt].concat(sel); else sel = [s.startsAt];
    }
    st.selected = sel; renderSlots(); renderCta();
  }

  async function load() {
    if (!st.resourceId) return;
    if (st.ctl) st.ctl.abort();
    st.ctl = new AbortController();
    const qs = new URLSearchParams({ type: cfg.type, resourceId: st.resourceId, date: st.date });
    if (st.hold) qs.set("holdToken", st.hold.token);
    try {
      st.avail = await api("/api/v1/availability?" + qs, { signal: st.ctl.signal });
      st.selected = st.selected.filter((s) => st.avail.slots.find((x) => x.startsAt === s && (x.status === "AVAILABLE" || x.heldByMe)));
    } catch (e) {
      if (e.name === "AbortError") return;
      st.avail = null;
      $("bf-slots").replaceChildren(el("p", "rounded-2xl border border-bad/30 bg-bad/5 p-5 text-sm text-bad", e.message));
      return;
    }
    renderSessions(); renderSlots(); renderCta();
  }

  // ── Checkout ──
  const dlg = $("bf-checkout"), form = $("bf-form");
  if (cfg.me) { form.name.value = cfg.me.name || ""; form.phone.value = cfg.me.phone || ""; form.email.value = cfg.me.email || ""; }

  function renderMethods() {
    const wrap = $("bf-methods"); wrap.replaceChildren();
    cfg.methods.forEach((m) => {
      const on = st.method === m;
      const l = el("label", "flex h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-neon/60 " + (on ? "border-neon bg-neon/[0.07] text-ink" : "border-line text-muted"));
      const r = el("input", "sr-only"); r.type = "radio"; r.name = "method"; r.value = m; r.checked = on; r.onchange = () => { st.method = m; renderMethods(); renderPay(); };
      l.append(r, el("span", "grid h-4 w-4 place-items-center rounded-full border " + (on ? "border-neon" : "border-line")), document.createTextNode(METHOD[m] || m));
      if (on) l.children[1].append(el("span", "h-2 w-2 rounded-full bg-neon"));
      wrap.append(l);
    });
  }

  function renderPay() {
    const extra = $("bf-pay-extra");
    extra.hidden = st.method === "CASH";
    const q = st.quote;
    $("bf-instructions").textContent = ((cfg.instructions || {})[st.method] || "") + (q && q.depositRequired ? " Amount: " + bdt(q.depositRequired) + "." : "");
    $("bf-pay-label").textContent = q && q.depositRequired > 0 && !admin ? "Advance now: " + bdt(q.depositRequired) : "Total";
    $("bf-total").textContent = q ? bdt(q.total) : "—";
  }

  function row(k, v, strong) { const d = el("div", "flex items-start justify-between gap-4"); d.append(el("span", "text-muted", k), el("span", "text-right" + (strong ? " font-semibold" : ""), v)); return d; }

  function renderQuote() {
    const q = st.quote, box = $("bf-quote"); box.replaceChildren();
    const r = cfg.resources.find((x) => x.id === st.resourceId), g = cfg.games && cfg.games.find((x) => x.id === st.gameId);
    box.append(row(cfg.type === "TURF" ? "Turf" : "Setup", r ? r.name : ""));
    if (g) box.append(row("Game", g.name));
    box.append(row("Date", fmtDate(st.date)));
    if (q) {
      box.append(row("Time", fmtTime(q.startsAt) + " – " + fmtTime(q.endsAt) + " · " + dur(q.durationMinutes)), el("hr", "border-line/60"), row("Subtotal", bdt(q.subtotal)));
      if (q.discount) box.append(row("Discount (" + q.coupon.code + ")", "−" + bdt(q.discount)));
      box.append(row("Total", bdt(q.total), true));
      if (q.depositRequired) box.append(row("Advance (" + st.avail.resource.depositPercent + "%)", bdt(q.depositRequired)), row("Pay at venue", bdt(q.total - q.depositRequired)));
    }
    $("bf-players-wrap").hidden = !g;
    if (g) { form.players.min = g.minPlayers; form.players.max = g.maxPlayers; form.players.placeholder = g.minPlayers + "–" + g.maxPlayers; }
    renderPay();
  }

  async function fetchQuote(code) {
    st.quote = await api("/api/v1/quote", { body: { type: cfg.type, resourceId: st.resourceId, date: st.date, slotStarts: st.selected, couponCode: code || null, phone: form.phone.value || null, gameId: st.gameId } });
    renderQuote();
    return st.quote;
  }

  function startTimer() {
    clearInterval(st.timer);
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(st.hold.expires).getTime() - Date.now()) / 1000));
      $("bf-countdown").textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
      $("bf-hold").classList.toggle("text-warn", left < 60);
      if (left === 0) { clearInterval(st.timer); st.hold = null; dlg.close(); toast("error", "Your slot hold expired. Please select again."); load(); }
    };
    tick(); st.timer = setInterval(tick, 1000);
  }

  $("bf-continue").onclick = async () => {
    const btn = $("bf-continue"); busy(btn, true);
    try {
      const h = await api("/api/v1/holds", { body: { type: cfg.type, resourceId: st.resourceId, date: st.date, slotStarts: st.selected, previousToken: st.hold ? st.hold.token : null } });
      st.hold = { token: h.holdToken, expires: h.expiresAt };
      await fetchQuote(st.coupon);
      renderMethods(); showErrors(form, null);
      dlg.showModal();
      if (!admin) startTimer();
    } catch (e) { toast("error", e.message); load(); } finally { busy(btn, false); }
  };

  dlg.addEventListener("close", () => {
    clearInterval(st.timer);
    if (st.hold && !st.done) { api("/api/v1/holds?token=" + encodeURIComponent(st.hold.token), { method: "DELETE" }).catch(() => {}); st.hold = null; }
  });

  $("bf-apply").onclick = async () => {
    const code = form.coupon.value.trim();
    if (!code) {
      if (!st.coupon) return;
      st.coupon = null;
      try { await fetchQuote(null); toast("success", "Coupon removed"); } catch (e) { toast("error", e.message); }
      return;
    }
    try { const q = await fetchQuote(code); if (q.couponError) toast("error", q.couponError); else { st.coupon = code.toUpperCase(); toast("success", "Coupon applied"); } } catch (e) { toast("error", e.message); }
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errs = {};
    const name = form.name.value.trim();
    const phone = form.phone.value.trim();
    const email = form.email.value.trim();
    const reference = form.reference.value.trim();
    const note = form.note.value.trim();
    const playersRaw = form.players.value.trim();
    const players = playersRaw ? Number(playersRaw) : null;
    if (name.length < 2) errs.name = "Enter your name";
    if (!/^(?:\+?880|0)?1[3-9]\d{8}$/.test(phone.replace(/[\s-]/g, ""))) errs.phone = "Enter a valid Bangladesh mobile number (01XXXXXXXXX)";
    if (email && !/^\S+@\S+\.\S+$/.test(email)) errs.email = "Invalid email";
    if (!admin && st.method !== "CASH" && st.quote && st.quote.depositRequired > 0 && !reference) errs.reference = "Enter the transaction ID after you send the advance";
    showErrors(form, errs);
    if (Object.keys(errs).length) return;
    const btn = $("bf-submit"); busy(btn, true);
    const payload = {
      type: cfg.type, resourceId: st.resourceId, date: st.date, slotStarts: st.selected, gameId: st.gameId, players: Number.isInteger(players) ? players : null,
      couponCode: st.coupon, customer: { name, phone, email }, paymentMethod: st.method,
      paymentReference: reference || null, customerNote: note || null, holdToken: st.hold ? st.hold.token : null,
    };
    if (admin) { payload.source = form.source.value; payload.initialStatus = form.status.value; }
    try {
      const r = await api("/api/v1/bookings", { body: payload });
      st.done = true; dlg.close();
      if (admin) { window.location.href = "/panel/bookings/" + r.id + "/"; return; }
      done(r);
    } catch (err) {
      const d = err.details && err.details.phone ? err.details : err.details;
      showErrors(form, d);
      toast("error", err.message);
      if (err.status === 409) { st.hold = null; dlg.close(); load(); }
    } finally { busy(btn, false); }
  });

  function done(r) {
    const tpl = $("bf-done-tpl").content.cloneNode(true);
    const q = st.quote, res = cfg.resources.find((x) => x.id === st.resourceId), g = cfg.games && cfg.games.find((x) => x.id === st.gameId);
    tpl.querySelector('[data-f="title"]').textContent = r.status === "CONFIRMED" ? "You're booked!" : "Booking received";
    tpl.querySelector('[data-f="sub"]').textContent = r.status === "CONFIRMED" ? "We've sent the details by SMS." : r.status === "AWAITING_PAYMENT" ? "We'll confirm by SMS once your advance is verified." : "We'll confirm your booking by SMS shortly.";
    const rows = tpl.querySelector('[data-f="rows"]');
    const code = row("Booking ID", r.code); code.lastChild.className = "font-mono text-base font-semibold text-neon"; rows.append(code);
    rows.append(row(cfg.type === "TURF" ? "Turf" : "Setup", res ? res.name : ""));
    if (g) rows.append(row("Game", g.name));
    rows.append(row("Date", fmtDate(st.date)));
    if (q) rows.append(row("Time", fmtTime(q.startsAt) + " – " + fmtTime(q.endsAt)), row("Total", bdt(q.total)));
    tpl.querySelector('[data-f="view"]').href = "/booking/" + r.id + "/?access=" + encodeURIComponent(r.access);
    root.replaceChildren(tpl);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  renderAll();
  load();
  setInterval(() => { if (!dlg.open && !st.done) load(); }, 30000);
})();
