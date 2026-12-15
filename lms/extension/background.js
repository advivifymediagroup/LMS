// Keeps each meeting tab's captions and sends them to the portal when the tab closes,
// leaves the meeting site, or the person clicks "Send to portal now". Failed sends are kept to retry from the settings page.
const MEETING_HOSTS = /^https:\/\/(meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|teams\.cloud\.microsoft)\//;

async function settings() {
  const { portal = "https://staging.portal.advivify.com", key = "" } = await chrome.storage.local.get(["portal", "key"]);
  return { portal: portal.replace(/\/+$/, ""), key };
}

async function post(meeting) {
  const { portal, key } = await settings();
  if (!key) return { error: "Add your key in the extension's settings first." };
  try {
    const r = await fetch(`${portal}/meetings/import`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(meeting),
    });
    const data = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, ...data } : { error: data.error ?? `The portal answered ${r.status}.` };
  } catch {
    return { error: "Couldn't reach the portal. Check the address in the extension's settings." };
  }
}

/** Sends a meeting; if that fails it's kept in "unsent" (unless it's too short to ever be accepted). */
async function deliver(meeting) {
  if (!meeting?.transcript || meeting.transcript.length < 50) return { error: "No captions yet. Turn captions on in the meeting." };
  const r = await post(meeting);
  if (!r.ok) {
    const { unsent = [] } = await chrome.storage.local.get("unsent");
    unsent.push({ ...meeting, error: r.error });
    await chrome.storage.local.set({ unsent });
  }
  return r;
}

async function flush(tabId) {
  const k = `tab:${tabId}`;
  const { [k]: meeting } = await chrome.storage.session.get(k);
  if (!meeting) return;
  await chrome.storage.session.remove(k);
  await deliver(meeting);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = sender.tab?.id;
  if (msg.type === "captions" && tabId != null) chrome.storage.session.set({ [`tab:${tabId}`]: msg });
  if (msg.type === "send" && tabId != null) {
    chrome.storage.session.remove(`tab:${tabId}`).then(() => deliver(msg)).then(reply);
    return true;
  }
  if (msg.type === "check") {
    settings().then(async ({ portal, key }) => {
      try {
        const r = await fetch(`${portal}/meetings/import`, { headers: { authorization: `Bearer ${key}` } });
        const data = await r.json().catch(() => ({}));
        reply(r.ok ? { ok: true, name: data.name } : { error: data.error ?? `The portal answered ${r.status}.` });
      } catch {
        reply({ error: "Couldn't reach the portal at that address." });
      }
    });
    return true;
  }
  if (msg.type === "retry") {
    chrome.storage.local.get("unsent").then(async ({ unsent = [] }) => {
      await chrome.storage.local.set({ unsent: [] });
      for (const m of unsent) await deliver({ title: m.title, date: m.date, source: m.source, transcript: m.transcript });
      reply({ ok: true });
    });
    return true;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => flush(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url && !MEETING_HOSTS.test(info.url)) flush(tabId);
});
