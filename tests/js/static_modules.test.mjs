import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function makeElement(tag = "div") {
  const listeners = new Map();
  const children = [];
  const attrs = new Map();
  const classSet = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    value: "",
    disabled: false,
    hidden: false,
    open: false,
    dataset: {},
    style: {},
    children,
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      contains: (c) => classSet.has(c),
      toggle: (c, force) => (force === undefined ? (classSet.has(c) ? classSet.delete(c) : classSet.add(c)) : force ? classSet.add(c) : classSet.delete(c)),
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); if (k === "src") delete el.src; },
    append(...nodes) { children.push(...nodes); },
    replaceChildren(...nodes) { children.splice(0, children.length, ...nodes); },
    remove() { el.removed = true; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn({ target: el, preventDefault() {}, ...event });
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest() { return null; },
    matches() { return false; },
    setCustomValidity(msg) { el._validity = msg; },
    reportValidity() { el._reported = true; },
    showModal() { el.open = true; },
    close() { el.open = false; el.dispatch("close"); },
  };
  return el;
}

function runScript(relPath, sandbox) {
  const code = fs.readFileSync(path.join(ROOT, relPath), "utf8");
  vm.runInNewContext(code, sandbox, { filename: relPath });
  return sandbox;
}

test("app.js cookie parsing, error selector safety, and api() CSRF handling", async () => {
  const docListeners = new Map();
  const toastWrap = makeElement("div");
  const errEl = makeElement("span");
  errEl.dataset.error = 'bad"key';
  const form = makeElement("form");
  form.querySelectorAll = (sel) => (sel === "[data-error]" ? [errEl] : []);

  let lastFetch = null;
  const windowObj = {
    addEventListener() {},
    confirm: () => true,
    location: { href: "" },
    print() {},
  };
  const documentObj = {
    cookie: "other=1; csrftoken=tok%20123; broken=%E0%A4%A",
    getElementById: (id) => (id === "toasts" ? toastWrap : null),
    querySelectorAll: () => [],
    createElement: (tag) => makeElement(tag),
    addEventListener: (t, fn) => docListeners.set(t, fn),
  };

  runScript("static/js/app.js", {
    window: windowObj,
    document: documentObj,
    FormData: class {},
    fetch: async (url, init) => {
      lastFetch = { url, init };
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { saved: true } }) };
    },
    setTimeout: () => 1,
    URLSearchParams,
  });

  assert.equal(windowObj.TZ.cookie("csrftoken"), "tok 123");
  assert.equal(windowObj.TZ.cookie("broken"), "%E0%A4%A");
  assert.equal(windowObj.TZ.cookie("missing.*"), "");

  windowObj.TZ.showErrors(form, { 'bad"key': ["Invalid value"] });
  assert.equal(errEl.textContent, "Invalid value");

  windowObj.TZ.toast("error", "");
  assert.equal(toastWrap.children.length, 1);
  assert.equal(toastWrap.children[0].children[1].textContent, "Something went wrong.");

  const res = await windowObj.TZ.api("/api/v1/test", { body: { a: 1 } });
  assert.deepEqual(res, { saved: true });
  assert.equal(lastFetch.init.headers["X-CSRFToken"], "tok 123");
});

test("booking-video.js only loads https video sources on open and clears on close", () => {
  const trigger = makeElement("button");
  const dialog = makeElement("dialog");
  const frame = makeElement("iframe");
  frame.dataset.videoSrc = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1";
  dialog.querySelector = () => frame;

  runScript("static/js/booking-video.js", {
    document: {
      querySelector: (sel) => (sel === '[data-open="booking-video"]' ? trigger : null),
      getElementById: (id) => (id === "booking-video" ? dialog : null),
    },
  });

  trigger.dispatch("click");
  assert.equal(frame.src, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");

  dialog.close();
  assert.equal(frame.src, undefined);

  frame.dataset.videoSrc = "javascript:alert(1)";
  trigger.dispatch("click");
  assert.equal(frame.src, undefined);
});

test("branding.js rejects zero-byte uploads and revokes blob URLs on pagehide", () => {
  const form = makeElement("form");
  const input = makeElement("input");
  const preview = makeElement("img");
  const placeholder = makeElement("div");
  const status = makeElement("p");
  const submit = makeElement("button");
  const revoked = [];
  const winListeners = new Map();

  const elements = {
    "branding-upload-form": form,
    "branding-file": input,
    "branding-preview": preview,
    "branding-placeholder": placeholder,
    "branding-file-status": status,
    "branding-upload-button": submit,
  };

  runScript("static/js/branding.js", {
    document: { getElementById: (id) => elements[id] || null },
    window: { addEventListener: (t, fn) => winListeners.set(t, fn) },
    URL: {
      createObjectURL: () => "blob:preview-1",
      revokeObjectURL: (u) => revoked.push(u),
    },
  });

  input.files = [{ name: "empty.png", type: "image/png", size: 0 }];
  input.dispatch("change");
  assert.equal(input._validity, "Choose a non-empty image file.");
  assert.equal(status.textContent, "Choose a non-empty image file.");

  input.files = [{ name: "logo.png", type: "image/png", size: 1024 }];
  input.dispatch("change");
  assert.equal(input._validity, "");
  assert.equal(preview.src, "blob:preview-1");

  winListeners.get("pagehide")();
  assert.deepEqual(revoked, ["blob:preview-1"]);
});

test("gallery.js handles empty visible items without NaN modulo", () => {
  const grid = makeElement("ul");
  const dataEl = makeElement("script");
  dataEl.textContent = JSON.stringify([]);
  const lb = makeElement("dialog");
  const stage = makeElement("div");
  const title = makeElement("p");
  const prev = makeElement("button");
  const next = makeElement("button");
  const tabs = makeElement("div");

  const elements = {
    "gal-grid": grid,
    "gal-data": dataEl,
    lightbox: lb,
    "lb-stage": stage,
    "lb-title": title,
    "lb-prev": prev,
    "lb-next": next,
    "gal-tabs": tabs,
  };

  runScript("static/js/gallery.js", {
    document: {
      getElementById: (id) => elements[id] || null,
      querySelectorAll: () => [],
      createElement: (tag) => makeElement(tag),
    },
  });

  prev.onclick();
  next.onclick();
  assert.equal(title.textContent, "");
  assert.equal(stage.children.length, 0);
});

test("reschedule.js renders slot labels via textContent without innerHTML injection", async () => {
  const rsConfig = makeElement("script");
  rsConfig.textContent = JSON.stringify({ type: "TURF", resourceId: "1", bookingId: 42, slotCount: 1, days: 3 });
  const dlg = makeElement("dialog");
  const dates = makeElement("div");
  const slots = makeElement("div");
  const save = makeElement("button");
  const openBtn = makeElement("button");

  const elements = {
    "rs-config": rsConfig,
    resched: dlg,
    "rs-dates": dates,
    "rs-slots": slots,
    "rs-save": save,
  };

  runScript("static/js/reschedule.js", {
    window: {
      TZ: {
        api: async () => ({
          slots: [{ startsAt: "2026-12-16T10:00:00Z", label: "<img src=x onerror=alert(1)>", status: "AVAILABLE", price: 1500 }],
        }),
        toast() {},
        busy() {},
      },
      location: { reload() {} },
    },
    document: {
      getElementById: (id) => elements[id] || null,
      querySelectorAll: (sel) => (sel === '[data-open="resched"]' ? [openBtn] : []),
      createElement: (tag) => makeElement(tag),
    },
    AbortController,
    URLSearchParams,
    setTimeout: () => 1,
  });

  openBtn.dispatch("click");
  await new Promise((r) => setImmediate(r));
  const ul = slots.children[0];
  const btn = ul.children[0].children[0];
  assert.equal(btn.children[0].textContent, "<img src=x onerror=alert(1)>");
  assert.equal(btn.innerHTML, undefined);
});
