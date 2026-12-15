const $ = (id) => document.getElementById(id);

async function load() {
  const { portal = "https://staging.portal.advivify.com", key = "", unsent = [] } = await chrome.storage.local.get(["portal", "key", "unsent"]);
  $("portal").value = portal;
  $("key").value = key;
  $("unsent").innerHTML = "";
  if (unsent.length) {
    $("unsent").textContent = `${unsent.length} meeting${unsent.length === 1 ? "" : "s"} not sent yet (${unsent[unsent.length - 1].error}) `;
    const b = document.createElement("button");
    b.textContent = "Try again";
    b.onclick = () => chrome.runtime.sendMessage({ type: "retry" }, load);
    $("unsent").append(b);
  }
}

$("save").onclick = async () => {
  await chrome.storage.local.set({ portal: $("portal").value.trim(), key: $("key").value.trim() });
  $("msg").textContent = "Checking…";
  chrome.runtime.sendMessage({ type: "check" }, (r) => {
    $("msg").textContent = r?.ok ? `Connected as ${r.name}.` : r?.error ?? "Couldn't check.";
  });
};

load();
