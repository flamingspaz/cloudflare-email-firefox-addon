const MULTI_TLDS = new Set([
  "co.uk", "co.nz", "co.za", "co.jp", "com.au", "com.br",
  "com.mx", "com.ar", "org.uk", "net.au",
]);

function domainToSlug(hostname) {
  const parts = hostname.split(".");
  let domain;

  if (parts.length <= 1) {
    domain = hostname;
  } else {
    const twoPartSuffix = parts.slice(-2).join(".");
    if (MULTI_TLDS.has(twoPartSuffix) && parts.length >= 3) {
      domain = parts[parts.length - 3];
    } else {
      domain = parts[parts.length - 2];
    }
  }

  return domain
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "alias";
}

const noKeyEl       = document.getElementById("no-key");
const mainEl        = document.getElementById("main");
const realEmailEl   = document.getElementById("real-email");
const aliasLocalEl  = document.getElementById("alias-local");
const aliasDomainEl = document.getElementById("alias-domain");
const generateEl    = document.getElementById("generate");
const manageLinkEl  = document.getElementById("manage-link");
const statusEl      = document.getElementById("status");

function updateManageLink(accountId) {
  const zoneId = aliasDomainEl.value;
  if (accountId && zoneId) {
    manageLinkEl.href =
      `https://dash.cloudflare.com/${accountId}/email-service/routing/${zoneId}/routing-rules`;
  }
}

function setStatus(text, type) {
  statusEl.textContent = text;
  statusEl.className = type || "";
}

async function init() {
  const [{ apiKey }, tabs] = await Promise.all([
    browser.storage.local.get("apiKey"),
    browser.tabs.query({ active: true, currentWindow: true }),
  ]);

  if (!apiKey) {
    noKeyEl.style.display = "block";
    return;
  }

  mainEl.style.display = "block";

  const tab = tabs[0];
  let slug = "alias";
  try {
    slug = domainToSlug(new URL(tab.url).hostname);
  } catch (_) {}

  const word = WORDS[Math.floor(Math.random() * WORDS.length)];
  const digits = String(Math.floor(1000 + Math.random() * 9000));
  aliasLocalEl.value = `${slug}-${word}${digits}`;

  const resp = await browser.runtime.sendMessage({ type: "INIT_DATA", apiKey });

  // Populate destination address dropdown
  realEmailEl.textContent = "";
  if (!resp.ok || !resp.addresses || resp.addresses.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = resp.ok ? "No verified addresses found" : "Error loading addresses";
    realEmailEl.appendChild(opt);
  } else {
    for (const a of resp.addresses) {
      const opt = document.createElement("option");
      opt.value = a;
      opt.textContent = a;
      realEmailEl.appendChild(opt);
    }
    realEmailEl.disabled = false;
  }

  // Populate alias domain dropdown
  aliasDomainEl.textContent = "";
  if (!resp.ok || !resp.zones || resp.zones.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = resp.ok ? "No email routing domains found" : "Error loading domains";
    aliasDomainEl.appendChild(opt);
  } else {
    for (const zone of resp.zones) {
      const opt = document.createElement("option");
      opt.value = zone.id;
      opt.textContent = zone.name;
      aliasDomainEl.appendChild(opt);
    }
    aliasDomainEl.disabled = false;
    updateManageLink(resp.accountId);
    aliasDomainEl.addEventListener("change", () => updateManageLink(resp.accountId));
  }

  generateEl.addEventListener("click", async () => {
    const destination = realEmailEl.value;
    const zoneId = aliasDomainEl.value;
    const domainName = aliasDomainEl.options[aliasDomainEl.selectedIndex]?.textContent;

    if (!destination || realEmailEl.disabled) {
      setStatus("No destination address available.", "err");
      return;
    }
    if (!zoneId || aliasDomainEl.disabled) {
      setStatus("No email routing domain available.", "err");
      return;
    }

    const customLocalPart = aliasLocalEl.value.trim() || undefined;

    generateEl.disabled = true;
    generateEl.textContent = "Generating…";
    setStatus("");

    const response = await browser.runtime.sendMessage({
      type: "GENERATE_ALIAS",
      apiKey,
      slug,
      destination,
      zoneId,
      domainName,
      customLocalPart,
    });

    generateEl.disabled = false;
    generateEl.textContent = "Generate & Copy";

    if (!response.ok) {
      setStatus(response.error, "err");
      return;
    }

    aliasLocalEl.value = response.alias.split("@")[0];

    try {
      await navigator.clipboard.writeText(response.alias);
      setStatus("Copied to clipboard!", "ok");
    } catch (_) {
      setStatus("Generated — copy it above.", "ok");
    }
  });
}

document.getElementById("open-options").addEventListener("click", () => {
  browser.runtime.openOptionsPage();
});

init();
