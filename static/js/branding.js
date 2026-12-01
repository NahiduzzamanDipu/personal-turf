/* Branding image preview and duplicate-submit protection. Server validation remains authoritative. */
(function () {
  "use strict";

  const form = document.getElementById("branding-upload-form");
  const input = document.getElementById("branding-file");
  const preview = document.getElementById("branding-preview");
  const placeholder = document.getElementById("branding-placeholder");
  const status = document.getElementById("branding-file-status");
  const submit = document.getElementById("branding-upload-button");
  if (!form || !input || !preview || !placeholder || !status || !submit) return;

  let previewUrl = null;
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp"]);

  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const extension = file.name.split(".").pop().toLowerCase();
    if (!allowedTypes.has(file.type) && !allowedExtensions.has(extension)) {
      input.setCustomValidity("Choose a JPG, JPEG, PNG, or WEBP image.");
      input.reportValidity();
      input.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      input.setCustomValidity("The image must be 5 MB or smaller.");
      input.reportValidity();
      input.value = "";
      return;
    }
    input.setCustomValidity("");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.classList.remove("hidden");
    placeholder.classList.add("hidden");
    status.textContent = file.name + " selected. Save to publish the new picture.";
  });

  form.addEventListener("submit", () => {
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    const spinner = submit.querySelector("[data-spinner]");
    if (spinner) spinner.hidden = false;
    const label = submit.querySelector("[data-button-label]");
    if (label) label.textContent = "Uploading…";
    status.textContent = "Uploading profile picture…";
  });
})();
