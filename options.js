const apiKeyInput = document.getElementById("apiKey");
const saveButton  = document.getElementById("save");
const statusEl    = document.getElementById("status");

browser.storage.local.get("apiKey").then(({ apiKey }) => {
  if (apiKey) apiKeyInput.value = apiKey;
});

function setStatus(text, isError) {
  statusEl.textContent = text;
  statusEl.className = isError ? "err" : "ok";
  setTimeout(() => {
    statusEl.textContent = "";
    statusEl.className = "";
  }, 4000);
}

saveButton.addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();

  if (!key) {
    setStatus("Please enter an API token.", true);
    return;
  }

  saveButton.disabled = true;
  setStatus("Validating…", false);

  try {
    const resp = await fetch("https://api.cloudflare.com/client/v4/zones", {
      headers: {
        "Authorization": `Bearer ${key}`,
        "Accept": "application/json",
      },
    });

    const json = await resp.json().catch(() => null);

    if (resp.status === 401 || resp.status === 403 || (json && !json.success)) {
      setStatus("Invalid API token — please check and try again.", true);
      saveButton.disabled = false;
      return;
    }
  } catch (_err) {
    // Network error — save regardless so the user is not blocked
  }

  await browser.storage.local.set({ apiKey: key });
  setStatus("API token saved.", false);
  saveButton.disabled = false;
});
