/* Shared client helpers: CSRF-aware JSON fetch, toasts, sheets (<dialog>), AJAX forms, confirms. */
(function () {
  "use strict";

  function cookie(name) {
    if (!name || !document.cookie) return "";
    const prefix = name + "=";
    for (const part of document.cookie.split(";")) {
      const item = part.trim();
      if (item.startsWith(prefix)) {
        const raw = item.slice(prefix.length);
        try { return decodeURIComponent(raw); } catch (e) { return raw; }
      }
    }
    return "";
  }

  class ApiError extends Error {
    constructor(code, message, status, details) {
      super(message);
      this.code = code;
      this.status = status;
      this.details = details;
    }
  }

  async function api(path, opts) {
    opts = opts || {};
    const isForm = opts.body instanceof FormData;
    const method = opts.method || (opts.body !== undefined ? "POST" : "GET");
    const headers = { "X-Requested-With": "fetch" };
    if (method !== "GET" && method !== "HEAD") headers["X-CSRFToken"] = cookie("csrftoken");
    if (opts.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(path, { method, headers, credentials: "same-origin", signal: opts.signal, body: opts.body === undefined ? undefined : isForm ? opts.body : JSON.stringify(opts.body) });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw new ApiError("NETWORK", "You appear to be offline. Check your connection and try again.", 0);
    }
    let json = null;
    try { json = await res.json(); } catch (e) { /* non-JSON */ }
    if (!res.ok || !json || !json.ok) {
      const err = (json && json.error) || {};
      throw new ApiError(err.code || "HTTP_" + res.status, err.message || "Request failed (" + res.status + ")", res.status, err.details);
    }
    return json.data;
  }

  function toast(kind, message) {
    const wrap = document.getElementById("toasts");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "pointer-events-auto flex w-full max-w-sm animate-rise items-start gap-3 rounded-2xl border border-line bg-raised/95 p-3.5 text-sm shadow-card backdrop-blur";
    const dot = document.createElement("span");
    dot.className = "mt-1.5 h-2 w-2 shrink-0 rounded-full " + (kind === "error" ? "bg-bad" : "bg-ok");
    const p = document.createElement("p");
    p.className = "flex-1";
    p.textContent = message == null || message === "" ? "Something went wrong." : String(message);
    el.append(dot, p);
    wrap.append(el);
    while (wrap.children.length > 3) wrap.firstElementChild.remove();
    setTimeout(() => el.remove(), 4200);
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.setAttribute("aria-busy", on ? "true" : "false");
  }

  function showErrors(form, details) {
    if (!form) return;
    const targets = Array.from(form.querySelectorAll("[data-error]"));
    targets.forEach((e) => (e.textContent = ""));
    if (!details || typeof details !== "object") return;
    Object.entries(details).forEach(([k, v]) => {
      const el = targets.find((node) => node.dataset.error === k);
      if (el) el.textContent = Array.isArray(v) ? v[0] : String(v);
    });
  }

  // ── Sheets: data-open="dialogId", data-close inside a dialog ──
  document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open]");
    if (opener) {
      const d = document.getElementById(opener.dataset.open);
      if (d && d.showModal) { d.showModal(); e.preventDefault(); }
    }
    const closer = e.target.closest("[data-close]");
    if (closer) { const d = closer.closest("dialog"); if (d) d.close(); }
    if (e.target.tagName === "DIALOG" && e.target.classList.contains("sheet")) e.target.close(); // backdrop click
  });

  // ── Confirm before destructive submits ──
  document.addEventListener("submit", (e) => {
    const f = e.target;
    if (f.dataset.confirm && !window.confirm(f.dataset.confirm)) e.preventDefault();
  }, true);

  // ── AJAX JSON forms: <form data-ajax="/api/v1/…" data-success="message" data-redirect="…"> ──
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-ajax]");
    if (!f || e.defaultPrevented) return;
    e.preventDefault();
    const btn = f.querySelector('[type="submit"]');
    const body = {};
    const listNames = new Set(Array.from(f.querySelectorAll("[data-list]")).map((node) => node.name).filter(Boolean));
    new FormData(f).forEach((v, k) => {
      if (k === "csrfmiddlewaretoken") return;
      if (listNames.has(k)) { (body[k] = body[k] || []).push(v); return; }
      body[k] = v;
    });
    f.querySelectorAll("[data-iso]").forEach((inp) => {
      if (!inp.value) return;
      const dt = new Date(inp.value + ":00+06:00");
      if (!Number.isNaN(dt.getTime())) body[inp.name] = dt.toISOString();
    });
    busy(btn, true);
    try {
      const data = await api(f.dataset.ajax, { body });
      showErrors(f, null);
      if (f.dataset.success) toast("success", f.dataset.success);
      if (f.dataset.redirect === "lookup" && data && data.id) { window.location.href = "/booking/" + data.id + "/?access=" + encodeURIComponent(data.access); return; }
      if (f.dataset.redirect) { window.location.href = f.dataset.redirect; return; }
      if (f.dataset.replace) { const t = document.querySelector(f.dataset.replace); if (t) t.hidden = false; f.hidden = true; return; }
      if (f.dataset.reload !== undefined) setTimeout(() => window.location.reload(), 600);
      const dlg = f.closest("dialog"); if (dlg) dlg.close();
    } catch (err) {
      showErrors(f, err.details);
      toast("error", err.status === 404 && f.dataset.notfound ? f.dataset.notfound : err.message);
    } finally {
      busy(btn, false);
    }
  });

  document.addEventListener("change", (e) => { if (e.target.matches("[data-autosubmit]") && e.target.form) e.target.form.submit(); });

  document.querySelectorAll("[data-autohide]").forEach((el) => setTimeout(() => el.remove(), 4500));
  document.querySelectorAll("[data-print]").forEach((b) => b.addEventListener("click", () => window.print()));

  window.TZ = { api, toast, busy, showErrors, ApiError, cookie };
})();
