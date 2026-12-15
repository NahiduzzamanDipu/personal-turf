/* Load the configured booking-page video only while its dialog is open. */
(function () {
  "use strict";

  const trigger = document.querySelector('[data-open="booking-video"]');
  const dialog = document.getElementById("booking-video");
  const frame = dialog && dialog.querySelector("iframe[data-video-src]");
  if (!trigger || !dialog || !frame) return;

  trigger.addEventListener("click", () => {
    const src = frame.dataset.videoSrc || "";
    if (src.startsWith("https://")) frame.src = src;
  });
  dialog.addEventListener("close", () => {
    frame.removeAttribute("src");
  });
})();
