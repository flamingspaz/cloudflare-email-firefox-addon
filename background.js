const API_BASE = "https://api.cloudflare.com/client/v4";
const MAX_ATTEMPTS = 10;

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

// --- API helpers ---

class ApiError extends Error {
  constructor(status, body) {
    super(`API error ${status}: ${body}`);
    this.status = status;
    this.body = body;
  }
}

async function apiFetch(path, apiKey, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(response.status, body);
  }

  return response.json();
}

async function listZones(apiKey) {
  const json = await apiFetch("/zones?per_page=50", apiKey);
  return json.result || [];
}

async function getEmailRoutingStatus(apiKey, zoneId) {
  const json = await apiFetch(`/zones/${zoneId}/email/routing`, apiKey);
  return json.result;
}

async function listDestinationAddresses(apiKey, accountId) {
  const json = await apiFetch(
    `/accounts/${accountId}/email/routing/addresses?verified=true`,
    apiKey
  );
  return (json.result || []).map(a => a.email);
}

async function createRoutingRule(apiKey, zoneId, aliasAddress, destinationEmail) {
  return apiFetch(`/zones/${zoneId}/email/routing/rules`, apiKey, {
    method: "POST",
    body: JSON.stringify({
      name: aliasAddress,
      enabled: true,
      matchers: [{ type: "literal", field: "to", value: aliasAddress }],
      actions: [{ type: "forward", value: [destinationEmail] }],
    }),
  });
}

// --- Core logic ---

async function initData(apiKey) {
  const zones = await listZones(apiKey);
  const accountId = zones[0]?.account?.id;
  if (!accountId) return { zones: [], addresses: [] };

  const [enabledZones, addresses] = await Promise.all([
    Promise.all(
      zones.map(async zone => {
        try {
          const r = await getEmailRoutingStatus(apiKey, zone.id);
          return r?.enabled ? { id: zone.id, name: zone.name } : null;
        } catch (_) {
          return null;
        }
      })
    ).then(results => results.filter(Boolean)),
    listDestinationAddresses(apiKey, accountId),
  ]);

  return { zones: enabledZones, addresses, accountId };
}

async function generateAndCreate(apiKey, slug, destination, zoneId, domainName, customLocalPart) {
  if (customLocalPart) {
    const aliasAddress = `${customLocalPart}@${domainName}`;
    try {
      await createRoutingRule(apiKey, zoneId, aliasAddress, destination);
      return aliasAddress;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        throw new Error(`"${aliasAddress}" is already in use. Edit the alias and try again.`);
      }
      throw err;
    }
  }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const word = WORDS[Math.floor(Math.random() * WORDS.length)];
    const digits = String(Math.floor(1000 + Math.random() * 9000));
    const aliasAddress = `${slug}-${word}${digits}@${domainName}`;

    try {
      await createRoutingRule(apiKey, zoneId, aliasAddress, destination);
      return aliasAddress;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        continue;
      }
      throw err;
    }
  }

  throw new Error(
    `Could not find an available alias after ${MAX_ATTEMPTS} attempts. Please try again.`
  );
}

// --- Message handler for popup ---

browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "INIT_DATA") {
    initData(message.apiKey)
      .then(data => sendResponse({ ok: true, ...data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "GENERATE_ALIAS") {
    const { apiKey, slug, destination, zoneId, domainName, customLocalPart } = message;
    generateAndCreate(apiKey, slug, destination, zoneId, domainName, customLocalPart)
      .then(alias => sendResponse({ ok: true, alias }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
