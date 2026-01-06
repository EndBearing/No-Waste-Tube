const CACHE_KEY = "intentStatus";
const INTENT_TTL_MS = 1 * 60 * 60 * 1000; // 1 hour

async function readIntentEntry() {
  const stored = await chrome.storage.local.get(CACHE_KEY);
  return stored[CACHE_KEY];
}

async function writeIntentEntry(intent) {
  const payload = { intent, timestamp: Date.now() };
  await chrome.storage.local.set({ [CACHE_KEY]: payload });
  return payload;
}

async function clearIntentEntry() {
  await chrome.storage.local.remove(CACHE_KEY);
}

async function redirectTabToChromeTop(tabId) {
  if (typeof tabId !== "number") {
    return { ok: false, reason: "invalid-tab" };
  }
  await chrome.tabs.update(tabId, { url: "chrome://newtab/" });
  return { ok: true };
}

function isEntryValid(entry) {
  if (!entry || typeof entry.timestamp !== "number") {
    return false;
  }
  return Date.now() - entry.timestamp < INTENT_TTL_MS;
}

async function getIntentStatus() {
  const entry = await readIntentEntry();
  if (!isEntryValid(entry)) {
    if (entry) {
      await clearIntentEntry();
    }
    return { status: "missing" };
  }
  return {
    status: "valid",
    intent: entry.intent,
    expiresAt: entry.timestamp + INTENT_TTL_MS
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return;
  }

  (async () => {
    switch (message.type) {
      case "getIntentStatus": {
        const status = await getIntentStatus();
        sendResponse(status);
        break;
      }
      case "setIntent": {
        const intent = (message.intent || "").trim();
        if (!intent) {
          await clearIntentEntry();
          sendResponse({ ok: false, reason: "empty-intent" });
          break;
        }
        const entry = await writeIntentEntry(intent);
        sendResponse({
          ok: true,
          intent: entry.intent,
          expiresAt: entry.timestamp + INTENT_TTL_MS
        });
        break;
      }
      case "clearIntent": {
        await clearIntentEntry();
        sendResponse({ ok: true });
        break;
      }
      case "redirectToChromeTop": {
        const tabId = message.tabId ?? (message.senderTabId || sender?.tab?.id);
        const result = await redirectTabToChromeTop(tabId);
        sendResponse(result);
        break;
      }
      default:
        sendResponse({ ok: false, reason: "unknown-message" });
        break;
    }
  })();

  return true; // keep message channel open for async work
});
