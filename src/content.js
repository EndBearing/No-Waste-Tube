const MODAL_ID = "yt-intent-gate-modal";
const OVERLAY_ID = "yt-intent-gate-overlay";
const REDIRECT_FALLBACK_URL = "https://www.google.com/";
let overlayRef = null;
let textareaRef = null;
let submitButtonRef = null;
let cancelButtonRef = null;
let focusOrigin = null;

async function sendMessage(payload) {
  try {
    return await chrome.runtime.sendMessage(payload);
  } catch (error) {
    console.error("Intent Gate message failed", error);
    return null;
  }
}

async function fetchIntentStatus() {
  const response = await sendMessage({ type: "getIntentStatus" });
  return response;
}

async function redirectToChromeTop(reason = "user-cancel") {
  await sendMessage({ type: "redirectToChromeTop", reason });
  setTimeout(() => {
    window.location.href = REDIRECT_FALLBACK_URL;
  }, 200);
}

function destroyModal() {
  if (overlayRef) {
    overlayRef.remove();
    overlayRef = null;
  }
  textareaRef = null;
  submitButtonRef = null;
  cancelButtonRef = null;
  document.documentElement.classList.remove("intent-gate--locked");
  if (focusOrigin && typeof focusOrigin.focus === "function") {
    focusOrigin.focus();
  }
  focusOrigin = null;
}

function createModalElements() {
  if (overlayRef) {
    return;
  }
  document.documentElement.classList.add("intent-gate--locked");
  focusOrigin = document.activeElement;

  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.className = "intent-gate-overlay";

  const modal = document.createElement("div");
  modal.id = MODAL_ID;
  modal.className = "intent-gate-modal";

  const title = document.createElement("h1");
  title.textContent = "今から YouTube で何をしますか？";

  const description = document.createElement("p");
  description.textContent = "具体的な目的を書き出さない限り、このタブでは YouTube を再生できません。";

  const form = document.createElement("form");
  form.className = "intent-gate-form";

  const label = document.createElement("label");
  label.textContent = "今回の目的";

  const textarea = document.createElement("textarea");
  textarea.required = true;
  textarea.rows = 3;
  textarea.placeholder = "例: 推しの新曲 MV を1回だけ視聴";
  textarea.autofocus = true;
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  textareaRef = textarea;

  const buttonRow = document.createElement("div");
  buttonRow.className = "intent-gate-actions";

  const submitButton = document.createElement("button");
  submitButton.type = "submit";
  submitButton.className = "intent-gate-primary";
  submitButton.textContent = "視聴目的を確定";
  submitButtonRef = submitButton;

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "intent-gate-secondary";
  cancelButton.textContent = "今はやめておく";
  cancelButton.addEventListener("click", (event) => {
    event.preventDefault();
    redirectToChromeTop("user-cancel");
  });
  cancelButtonRef = cancelButton;

  buttonRow.append(submitButton, cancelButton);
  label.append(textarea);
  form.append(label, buttonRow);
  modal.append(title, description, form);
  overlay.append(modal);

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      redirectToChromeTop("overlay-click");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const intentText = textareaRef?.value?.trim() ?? "";
    if (!intentText) {
      redirectToChromeTop("empty-intent");
      return;
    }
    submitButtonRef.disabled = true;
    submitButtonRef.textContent = "記録中...";
    cancelButtonRef.disabled = true;

    const response = await sendMessage({ type: "setIntent", intent: intentText });
    if (response?.ok) {
      destroyModal();
    } else {
      submitButtonRef.disabled = false;
      submitButtonRef.textContent = "視聴目的を確定";
      cancelButtonRef.disabled = false;
      textareaRef.focus();
      console.warn("Intent Gate: failed to store intent", response);
    }
  });

  overlayRef = overlay;
  document.body.appendChild(overlay);
  textarea.focus();
}

async function ensureIntentBeforeViewing() {
  const status = await fetchIntentStatus();
  if (status?.status === "valid") {
    destroyModal();
    return;
  }
  if (!document.body) {
    const observer = new MutationObserver(() => {
      if (document.body) {
        observer.disconnect();
        createModalElements();
      }
    });
    observer.observe(document.documentElement, { childList: true });
    return;
  }
  createModalElements();
}

function bootstrapIntentGate() {
  ensureIntentBeforeViewing();
  window.addEventListener("yt-navigate-finish", ensureIntentBeforeViewing);
  window.addEventListener("popstate", ensureIntentBeforeViewing);
}

if (document.readyState === "complete" || document.readyState === "interactive") {
  bootstrapIntentGate();
} else {
  window.addEventListener("DOMContentLoaded", bootstrapIntentGate);
}
