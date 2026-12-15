// Reads the live captions on the meeting page and hands them to background.js.
// Meet and Teams change their page layout now and then; if captions stop being picked up, fix the selectors here.
const SOURCE = location.hostname === "meet.google.com" ? "meet" : "teams";
const SELECTORS = {
  meet: {
    region: '[role="region"][aria-label*="aption" i], [jsname="dsyhDe"]',
    block: ".nMcdL",
    speaker: ".NWpY1d, .KcIKyf",
    text: ".ygicle, .bh44bd, .iTTPOb",
  },
  teams: {
    region: '[data-tid="closed-caption-renderer-wrapper"], [data-tid="closed-captions-renderer"], [data-tid="closed-caption-v2-window-wrapper"]',
    text: '[data-tid="closed-caption-text"]',
    speaker: '[data-tid="author"]',
  },
};

const lines = []; // { speaker, text } in the order they were first seen
let seen = new WeakMap(); // caption element -> its entry in lines
let title = cleanTitle();
const date = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

function cleanTitle() {
  const t = document.title.replace(/\s*[|\-–]\s*(Microsoft Teams|Google Meet)\s*$/i, "").replace(/^Meet\s*[-–]\s*/i, "").trim();
  return t.length >= 3 ? t.slice(0, 200) : `${SOURCE === "meet" ? "Google Meet" : "Teams"} meeting`;
}

// Captions are rewritten as words are recognised, and Meet drops the start of long turns.
// Keep what scrolled off: if the new text starts inside the old, join them; otherwise the new text is a revision.
function merge(old, cur) {
  if (!old || cur.startsWith(old.slice(0, 30))) return cur;
  const i = old.indexOf(cur.slice(0, 30));
  return i > 0 ? old.slice(0, i) + cur : cur;
}

/** Caption turns on screen now: [element, speaker, text]. */
function captionsOnScreen() {
  const s = SELECTORS[SOURCE];
  if (SOURCE === "teams") {
    return [...document.querySelectorAll(s.text)].map((el) => {
      let item = el.parentElement;
      while (item && item !== document.body && !item.querySelector(s.speaker)) item = item.parentElement;
      const who = item && item !== document.body ? item.querySelector(s.speaker).textContent : "";
      return [el, who.trim(), el.textContent.trim()];
    });
  }
  const region = document.querySelector(s.region);
  if (!region) return [];
  const blocks = region.querySelectorAll(s.block);
  if (blocks.length) return [...blocks].map((b) => [b, b.querySelector(s.speaker)?.textContent.trim() ?? "", (b.querySelector(s.text)?.textContent ?? "").trim()]);
  // Fallback when Meet's class names change: each turn is a child block showing "Name\ntext".
  return [...(region.firstElementChild?.children ?? [])].map((b) => {
    const [who = "", ...rest] = b.innerText.split("\n").map((x) => x.trim()).filter(Boolean);
    return [b, rest.length ? who : "", rest.length ? rest.join(" ") : who];
  });
}

let captionsSeen = false;
function scan() {
  const found = captionsOnScreen();
  if (found.length) captionsSeen = true;
  let changed = false;
  for (const [el, speaker, text] of found) {
    if (!text) continue;
    let entry = seen.get(el);
    if (!entry) {
      entry = { speaker, text: "" };
      lines.push(entry);
      seen.set(el, entry);
    }
    const next = merge(entry.text, text);
    if (next !== entry.text || (speaker && speaker !== entry.speaker)) {
      entry.text = next;
      if (speaker) entry.speaker = speaker;
      changed = true;
    }
  }
  if (changed) save();
  render();
}

const transcript = () => lines.filter((l) => l.text).map((l) => (l.speaker ? `${l.speaker}: ${l.text}` : l.text)).join("\n");

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => chrome.runtime.sendMessage({ type: "captions", source: SOURCE, title, date, transcript: transcript() }), 1500);
}

// --- the small panel in the corner ---
const host = document.createElement("div");
host.style.cssText = "position:fixed;left:12px;bottom:84px;z-index:2147483647";
const root = host.attachShadow({ mode: "closed" });
root.innerHTML = `<style>
  .p{font:12px system-ui,sans-serif;background:#fff;color:#111;border:1px solid #ccc;border-radius:8px;padding:8px;width:230px;box-shadow:0 2px 8px #0003}
  .p.min{width:auto} .p.min .body{display:none}
  input{width:100%;box-sizing:border-box;font:inherit;margin:4px 0;padding:3px}
  button{font:inherit;margin:2px 4px 0 0;padding:3px 6px;cursor:pointer} .msg{color:#555;margin-top:4px}
  .head{display:flex;justify-content:space-between;gap:8px;cursor:pointer;font-weight:600}
</style>
<div class="p"><div class="head"><span id="status">AI notes</span><span id="toggle">–</span></div>
<div class="body"><input id="title" maxlength="200" title="Meeting title in the portal">
<button id="send">Send to portal now</button><button id="notice">Copy notice</button><div class="msg" id="msg"></div></div></div>`;
const $ = (id) => root.getElementById(id);
$("title").value = title;
$("title").addEventListener("input", () => { title = $("title").value.trim().slice(0, 200) || cleanTitle(); save(); });
$("toggle").parentElement.addEventListener("click", () => root.querySelector(".p").classList.toggle("min"));
$("notice").addEventListener("click", async () => {
  await navigator.clipboard.writeText("Heads up: I'm taking AI notes of this meeting from the live captions, to write up the summary and action items.");
  $("msg").textContent = "Copied. Paste it in the meeting chat.";
});
$("send").addEventListener("click", () => {
  clearTimeout(saveTimer);
  $("msg").textContent = "Sending…";
  chrome.runtime.sendMessage({ type: "send", source: SOURCE, title, date, transcript: transcript() }, (r) => {
    $("msg").textContent = r?.ok ? "Sent. The summary is on the portal's Meeting notes page." : r?.error ?? "Couldn't send.";
    if (r?.ok) { lines.length = 0; seen = new WeakMap(); } // a later part of the meeting goes as a new entry
    render();
  });
});
function render() {
  const n = lines.filter((l) => l.text).length;
  $("status").textContent = n ? `AI notes: ${n} caption line${n === 1 ? "" : "s"}` : captionsSeen ? "AI notes: listening" : "AI notes: turn captions on";
}

function start() {
  document.documentElement.appendChild(host);
  // At most one scan every half second: captions change many times a second.
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; scan(); }, 500);
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
  render();
}
start();
