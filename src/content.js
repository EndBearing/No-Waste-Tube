const MODAL_ID = "yt-intent-gate-modal";
const OVERLAY_ID = "yt-intent-gate-overlay";
const REDIRECT_FALLBACK_URL = "https://www.google.com/";
let overlayRef = null;
let textareaRef = null;
let submitButtonRef = null;
let cancelButtonRef = null;
let focusOrigin = null;
let feedbackRef = null;

async function isAIAvailable() {
  if (typeof LanguageModel === "undefined") {
    console.log("[IntentGate] LanguageModel is undefined → AI unavailable");
    return false;
  }
  try {
    const state = await LanguageModel.availability();
    console.log("[IntentGate] LanguageModel.availability():", state);
    return state === "available";
  } catch (err) {
    console.warn("[IntentGate] availability() threw:", err);
    return false;
  }
}

async function validateIntentWithAI(intentText) {
  let session = null;
  try {
    console.log("[IntentGate] Creating AI session...");
    session = await LanguageModel.create();
    console.log("[IntentGate] Session created. Sending prompt:", intentText);

    const prompt =
      "あなたはYouTube視聴目的の具体性を評価するAIです。\n" +
      "良い例:「推しの新曲MVを1本見る」「ReactのuseEffectを学ぶ」→ valid:true\n" +
      "悪い例:「YouTube見る」「暇だから」「なんとなく」→ valid:false\n\n" +
      `評価対象の視聴目的:「${intentText}」\n\n` +
      "以下のJSON形式だけで回答してください。説明文は不要です。\n" +
      '具体的な場合: {"valid":true,"feedback":""}\n' +
      '曖昧な場合:  {"valid":false,"feedback":"改善案を30字以内で"}';

    const responseConstraint = {
      type: "object",
      properties: {
        valid: { type: "boolean" },
        feedback: { type: "string" },
      },
      required: ["valid", "feedback"],
    };

    let raw;
    try {
      raw = await session.prompt(prompt, { responseConstraint });
      console.log("[IntentGate] AI raw response (with responseConstraint):", raw);
    } catch {
      raw = await session.prompt(prompt);
      console.log("[IntentGate] AI raw response (without responseConstraint):", raw);
    }

    const match = raw.match(/\{[\s\S]*?\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      console.log("[IntentGate] Parsed result:", parsed);
      if (typeof parsed.valid === "boolean") {
        return { valid: parsed.valid, feedback: parsed.feedback ?? "" };
      }
    }
    console.warn("[IntentGate] Could not parse JSON from response, falling back to valid=true");
  } catch (err) {
    console.warn("[IntentGate] AI validation error:", err);
  } finally {
    session?.destroy();
  }
  return { valid: true, feedback: "" };
}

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
  feedbackRef = null;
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

  const feedback = document.createElement("p");
  feedback.className = "intent-gate-feedback";
  feedbackRef = feedback;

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
  form.append(label, feedback, buttonRow);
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
    cancelButtonRef.disabled = true;
    if (feedbackRef) {
      feedbackRef.textContent = "";
      delete feedbackRef.dataset.state;
    }

    const aiReady = await isAIAvailable();
    if (aiReady) {
      submitButtonRef.textContent = "AIが確認中…";
      const { valid, feedback } = await validateIntentWithAI(intentText);
      if (!valid) {
        if (feedbackRef) {
          feedbackRef.textContent = feedback || "もう少し具体的に書いてみましょう。";
          feedbackRef.dataset.state = "warn";
        }
        submitButtonRef.disabled = false;
        submitButtonRef.textContent = "視聴目的を確定";
        cancelButtonRef.disabled = false;
        textareaRef?.focus();
        return;
      }
    }

    submitButtonRef.textContent = "記録中…";
    const response = await sendMessage({ type: "setIntent", intent: intentText });
    if (response?.ok) {
      destroyModal();
    } else {
      submitButtonRef.disabled = false;
      submitButtonRef.textContent = "視聴目的を確定";
      cancelButtonRef.disabled = false;
      textareaRef?.focus();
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
