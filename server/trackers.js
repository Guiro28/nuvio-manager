import { assert } from "./core.js";
import { log } from "./logger.js";

const TRAKT = "https://api.trakt.tv";
const SIMKL = "https://api.simkl.com";
const requestJson = async (url, options = {}, fetchImpl = fetch) => {
  const method = options.method || "GET";
  const started = Date.now();
  let response;
  try {
    response = await fetchImpl(url, {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      ...options,
    });
  } catch (error) {
    log.warn("tracker", `${method} échec réseau`, { url, ms: Date.now() - started, error: error.message });
    throw error;
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  // 400/429/418 are normal device-flow control codes, so no warn here.
  log.debug("tracker", `${method} ${response.status}`, { url, ms: Date.now() - started });
  return { response, data };
};
const jsonHeaders = { "Content-Type": "application/json", Accept: "application/json" };

export async function startTrakt(config, fetchImpl = fetch) {
  assert(config?.clientId && config?.clientSecret, "Configure d’abord l’application Trakt dans Paramètres");
  const { response, data } = await requestJson(`${TRAKT}/oauth/device/code`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ client_id: config.clientId }),
  }, fetchImpl);
  assert(response.ok && data?.device_code && data?.user_code, "Impossible de créer le code Trakt", 502);
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUrl: data.verification_url || "https://trakt.tv/activate",
    interval: Math.max(Number(data.interval || 5), 5),
    expiresAt: Date.now() + Number(data.expires_in || 600) * 1000,
  };
}

export async function pollTrakt(pairing, config, fetchImpl = fetch) {
  assert(pairing?.expiresAt > Date.now(), "Code Trakt expiré", 410);
  const { response, data } = await requestJson(`${TRAKT}/oauth/device/token`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      code: pairing.deviceCode,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  }, fetchImpl);
  if (response.status === 400) return { status: "pending" };
  if (response.status === 429) return { status: "pending", interval: pairing.interval + 5 };
  assert(response.status !== 410, "Code Trakt expiré", 410);
  assert(response.status !== 418, "Autorisation Trakt refusée", 403);
  assert(response.ok && data?.access_token, "Connexion Trakt impossible", 502);
  return {
    status: "connected",
    connection: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      createdAt: Number(data.created_at || Math.floor(Date.now() / 1000)) * 1000,
      expiresIn: Number(data.expires_in || 604800) * 1000,
      connectedAt: Date.now(),
    },
  };
}

// ── Simkl ────────────────────────────────────────────────────────────────
// Two generations live side by side:
// - Auth V1 (legacy, retired around April 2027): PIN flow, a token that never
//   expires. Kept only for instances that were already set up with it.
// - Auth V2: OAuth 2 device flow on /oauth2/*, access token 7 days + sliding
//   refresh token 180 days (non-rotating), revocable. Every new setup uses it.
// Every Simkl request carries client_id, app-name, app-version and a User-Agent.
const simklUrl = (path, config) => {
  const url = new URL(`${SIMKL}${path}`);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("app-name", "nuvio-manager");
  url.searchParams.set("app-version", config.appVersion || "0");
  return url;
};
const simklBaseHeaders = (config) => ({ Accept: "application/json", "User-Agent": `nuvio-manager/${config.appVersion || "0"}` });
const formHeaders = (config) => ({ ...simklBaseHeaders(config), "Content-Type": "application/x-www-form-urlencoded" });
// A V2 access token is prefixed; a V1 token is 64 hex characters.
export const isSimklV2 = (connection) => connection?.version === 2 || String(connection?.accessToken || "").startsWith("simkl_at_");

export async function startSimkl(config, fetchImpl = fetch) {
  assert(config?.clientId, "Configure d’abord l’application Simkl dans Paramètres");
  const url = simklUrl("/oauth/pin", config);
  url.searchParams.set("redirect_uri", "urn:ietf:wg:oauth:2.0:oob");
  const { response, data } = await requestJson(url, { headers: simklBaseHeaders(config) }, fetchImpl);
  assert(response.ok && data?.user_code, "Impossible de créer le code Simkl", 502);
  return {
    userCode: data.user_code,
    verificationUrl: data.verification_url || "https://simkl.com/pin",
    interval: Math.max(Number(data.interval || 5), 5),
    expiresAt: Date.now() + Number(data.expires_in || 900) * 1000,
  };
}

export async function pollSimkl(pairing, config, fetchImpl = fetch) {
  assert(pairing?.expiresAt > Date.now(), "Code Simkl expiré", 410);
  const url = simklUrl(`/oauth/pin/${encodeURIComponent(pairing.userCode)}`, config);
  const { response, data } = await requestJson(url, { headers: simklBaseHeaders(config) }, fetchImpl);
  assert(response.ok, "Connexion Simkl impossible", 502);
  if (data?.result !== "OK" || !data?.access_token) return { status: "pending" };
  return {
    status: "connected",
    connection: { version: 1, accessToken: data.access_token, connectedAt: Date.now() },
  };
}

const v2Connection = (data, previous = {}) => ({
  ...previous,
  version: 2,
  accessToken: data.access_token,
  refreshToken: data.refresh_token || previous.refreshToken,
  expiresAt: Date.now() + Number(data.expires_in || 604800) * 1000,
  scope: data.scope || previous.scope || "media:read",
});

// Auth V2 device flow: read-only access (history), code shown as XXXX-YYYY.
export async function startSimklV2(config, fetchImpl = fetch) {
  assert(config?.clientId, "Configure d’abord l’application Simkl (Auth V2) dans Paramètres");
  const { response, data } = await requestJson(simklUrl("/oauth2/device", config), {
    method: "POST",
    headers: formHeaders(config),
    body: new URLSearchParams({ client_id: config.clientId, scope: "media:read" }),
  }, fetchImpl);
  assert(response.status !== 401, "Ce Client ID n’est pas une application Simkl Auth V2", 400);
  assert(response.ok && data?.device_code && data?.user_code, "Impossible de créer le code Simkl", 502);
  return {
    version: 2,
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUrl: data.verification_uri_complete || data.verification_uri || "https://simkl.com/pin",
    interval: Math.max(Number(data.interval || 5), 5),
    expiresAt: Date.now() + Number(data.expires_in || 900) * 1000,
  };
}

export async function pollSimklV2(pairing, config, fetchImpl = fetch) {
  // Simkl never reports a refusal (the user stays "pending"): the code's own
  // 15-minute expiry is the timeout.
  assert(pairing?.expiresAt > Date.now(), "Code Simkl expiré", 410);
  const { response, data } = await requestJson(simklUrl("/oauth2/token", config), {
    method: "POST",
    headers: formHeaders(config),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", client_id: config.clientId, device_code: pairing.deviceCode }),
  }, fetchImpl);
  if (response.ok && data?.access_token) return { status: "connected", connection: { ...v2Connection(data), connectedAt: Date.now() } };
  const error = data?.error;
  if (error === "authorization_pending") return { status: "pending" };
  if (error === "slow_down") return { status: "pending", interval: pairing.interval + 5 };
  assert(error !== "expired_token", "Code Simkl expiré", 410);
  assert(response.status !== 401, "Ce Client ID n’est pas une application Simkl Auth V2", 400);
  assert(false, "Connexion Simkl impossible", 502);
}

// Checks a Client ID is a Simkl Auth V2 application (a V1 one is refused by
// /oauth2/* with 401 invalid_client). The device code it creates is unused.
export async function checkSimklV2App(config, fetchImpl = fetch) {
  await startSimklV2(config, fetchImpl);
}

// One refresh at a time per grant: a second refresh would invalidate the first
// access token (Simkl replaces it), so concurrent callers share the same one.
const refreshing = new Map();
async function refreshSimkl(connection, config, fetchImpl) {
  if (Number(connection.expiresAt) > Date.now() + 3600e3) return connection;
  assert(connection.refreshToken, "Simkl doit être ré-associé à ce profil", 401);
  const key = connection.refreshToken;
  if (!refreshing.has(key))
    refreshing.set(key, (async () => {
      const { response, data } = await requestJson(simklUrl("/oauth2/token", config), {
        method: "POST",
        headers: formHeaders(config),
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: config.clientId, refresh_token: connection.refreshToken }),
      }, fetchImpl);
      assert(response.ok && data?.access_token, "Simkl doit être ré-associé à ce profil", response.status >= 500 ? 502 : 401);
      return v2Connection(data, connection);
    })().finally(() => refreshing.delete(key)));
  return refreshing.get(key);
}

// Ends a V2 grant on Simkl's side (always 200, so the answer proves nothing).
export async function revokeSimkl(connection, config, fetchImpl = fetch) {
  if (!isSimklV2(connection) || !config?.clientId) return;
  await requestJson(simklUrl("/oauth2/revoke", config), {
    method: "POST",
    headers: formHeaders(config),
    body: new URLSearchParams({ token: connection.refreshToken || connection.accessToken, client_id: config.clientId }),
  }, fetchImpl).catch(() => {});
}

const traktHeaders = (config, token) => ({
  Accept: "application/json",
  Authorization: `Bearer ${token}`,
  "trakt-api-key": config.clientId,
  "trakt-api-version": "2",
});

async function refreshTrakt(connection, config, fetchImpl) {
  if (connection.createdAt + connection.expiresIn > Date.now() + 60000)
    return connection;
  assert(connection.refreshToken, "Le compte Trakt doit être reconnecté", 401);
  const { response, data } = await requestJson(`${TRAKT}/oauth/token`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      refresh_token: connection.refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: "urn:ietf:wg:oauth:2.0:oob",
      grant_type: "refresh_token",
    }),
  }, fetchImpl);
  assert(response.ok && data?.access_token, "Le compte Trakt doit être reconnecté", 401);
  return {
    ...connection,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || connection.refreshToken,
    createdAt: Number(data.created_at || Math.floor(Date.now() / 1000)) * 1000,
    expiresIn: Number(data.expires_in || 604800) * 1000,
  };
}

export async function traktHistory(connection, config, fetchImpl = fetch) {
  const fresh = await refreshTrakt(connection, config, fetchImpl);
  const events = [];
  for (let page = 1; page <= 50; page++) {
    const url = new URL(`${TRAKT}/sync/history`);
    url.searchParams.set("page", page);
    url.searchParams.set("limit", "100");
    url.searchParams.set("extended", "full");
    const { response, data } = await requestJson(url, { headers: traktHeaders(config, fresh.accessToken) }, fetchImpl);
    assert(response.ok && Array.isArray(data), "Historique Trakt indisponible", response.status === 401 ? 401 : 502);
    for (const item of data) {
      const movie = item.movie,
        episode = item.episode,
        show = item.show;
      const ids = movie?.ids || show?.ids || episode?.ids || {};
      events.push({
        source: "trakt",
        contentId: String(ids.imdb || `trakt:${ids.trakt || item.id}`),
        title: String(movie?.title || show?.title || episode?.title || ""),
        kind: movie ? "movie" : "episode",
        season: episode?.season ?? null,
        episode: episode?.number ?? null,
        durationMinutes: runtimeMinutes(
          movie?.runtime,
          episode?.runtime,
          show?.runtime,
        ),
        at: Date.parse(item.watched_at) || 0,
      });
    }
    const pages = Number(response.headers.get("x-pagination-page-count") || 0);
    if (!data.length || (pages && page >= pages) || (!pages && data.length < 100)) break;
  }
  return { events, connection: fresh };
}

const simklHeaders = (config, token) => ({
  ...simklBaseHeaders(config),
  Authorization: `Bearer ${token}`,
  "simkl-api-key": config.clientId,
});

const runtimeMinutes = (...values) => {
  for (const value of values) {
    const match = String(value ?? "").match(/\d+(?:[.,]\d+)?/);
    const minutes = match ? Number(match[0].replace(",", ".")) : 0;
    if (Number.isFinite(minutes) && minutes > 0 && minutes <= 24 * 60)
      return Math.round(minutes);
  }
  return 0;
};

function simklEvents(rows, sourceType) {
  const events = [];
  for (const item of rows || []) {
    const media = item.movie || item.show || item.anime || item;
    const ids = media.ids || item.ids || {};
    const contentId = String(ids.imdb || `simkl:${ids.simkl || ids.simkl_id || "unknown"}`);
    const lastWatched = Date.parse(
      item.last_watched_at || item.last_watched || item.watched_at || item.completed_at,
    ) || 0;
    if (sourceType === "movies") {
      if (item.status === "completed" || lastWatched)
        events.push({ source: "simkl", contentId, title: String(media.title || ""), kind: "movie", season: null, episode: null, durationMinutes: runtimeMinutes(media.runtime, media.duration, item.runtime, item.duration), at: lastWatched });
      continue;
    }
    let detailed = false;
    for (const season of item.seasons || media.seasons || [])
      for (const episode of season.episodes || []) {
        const at = Date.parse(episode.watched_at || episode.last_watched_at);
        if (!at) continue;
        detailed = true;
        events.push({ source: "simkl", contentId, title: String(media.title || ""), kind: "episode", season: season.number ?? season.season, episode: episode.number ?? episode.episode, durationMinutes: runtimeMinutes(episode.runtime, episode.duration, media.runtime, media.duration, item.runtime, item.duration), at });
      }
    if (!detailed && lastWatched && item.status !== "plantowatch")
      events.push({ source: "simkl", contentId, title: String(media.title || ""), kind: "episode", season: null, episode: null, durationMinutes: runtimeMinutes(media.runtime, media.duration, item.runtime, item.duration), at: lastWatched });
  }
  return events.filter((event) => event.at > 0);
}

// `config` is the application matching the connection (V1 or V2).
export async function simklHistory(connection, config, fetchImpl = fetch) {
  assert(config?.clientId, isSimklV2(connection) ? "Application Simkl (Auth V2) non configurée" : "Application Simkl (Auth V1) supprimée : ré-associe Simkl en Auth V2", 401);
  const fresh = isSimklV2(connection) ? await refreshSimkl(connection, config, fetchImpl) : connection;
  const events = [];
  for (const type of ["movies", "shows", "anime"]) {
    const url = simklUrl(`/sync/all-items/${type}`, config);
    url.searchParams.set("extended", "full");
    url.searchParams.set("episode_watched_at", "yes");
    url.searchParams.set("include_all_episodes", "yes");
    const { response, data } = await requestJson(
      url,
      { headers: simklHeaders(config, fresh.accessToken) },
      fetchImpl,
    );
    const rows = Array.isArray(data) ? data : data?.[type];
    const detail = data?.error_description || data?.message || data?.error;
    assert(
      response.ok && Array.isArray(rows),
      `Historique Simkl indisponible${detail ? ` : ${detail}` : ` (HTTP ${response.status})`}`,
      response.status === 401 ? 401 : response.status === 429 ? 429 : 502,
    );
    events.push(...simklEvents(rows, type));
  }
  return { events, connection: fresh };
}

// ── Scrob (self-hosted tracker, github.com/ellite/scrob) ─────────────────────
// Read-only: each profile stores its own Scrob server address and the API key
// of its Scrob user (Connections › API Key). The history is read through the
// server's /api/proxy/ (the key goes in X-Api-Key, which Scrob forwards), one
// row per play. Nothing is ever written to Scrob.
export function normalizeScrobUrl(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    assert(false, "Adresse du serveur Scrob invalide (ex. http://192.168.1.20:7330)", 400);
  }
  assert(["http:", "https:"].includes(url.protocol) && url.hostname && !url.username && !url.password, "Adresse du serveur Scrob invalide (ex. http://192.168.1.20:7330)", 400);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

async function scrobGet(connection, path, fetchImpl) {
  let result;
  try {
    result = await requestJson(`${connection.url}/api/proxy${path}`, {
      headers: { Accept: "application/json", "X-Api-Key": connection.apiKey, "User-Agent": "nuvio-manager" },
    }, fetchImpl);
  } catch {
    // Never the transport detail: it would describe the network behind the URL.
    assert(false, "Serveur Scrob injoignable", 502);
  }
  const { response, data } = result;
  assert(response.status !== 401 && response.status !== 403, "Clé d’API Scrob refusée", 401);
  assert(response.ok && data && Array.isArray(data.results), "Ce serveur ne répond pas comme un serveur Scrob", 502);
  return data;
}

// Address + key check before saving: one history row.
export async function checkScrob(connection, fetchImpl = fetch) {
  const data = await scrobGet(connection, "/history?page=1&page_size=1", fetchImpl);
  return { plays: Number(data.total_results) || 0 };
}

// Scrob dates carry no zone: they are UTC.
const scrobTime = (value) => {
  if (!value) return 0;
  const text = String(value);
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`) || 0;
};

// `showImdb(tmdbId)` maps a show's TMDB id to its IMDb id (the key the other
// sources use, so titles group and get posters); null when unknown.
export async function scrobHistory(connection, { fetchImpl = fetch, showImdb = async () => null } = {}) {
  const rows = [];
  for (let page = 1; page <= 500; page++) {
    const data = await scrobGet(connection, `/history?page=${page}&page_size=100`, fetchImpl);
    rows.push(...data.results);
    if (page >= Number(data.total_pages || 1) || !data.results.length) break;
  }
  const shows = new Map();
  for (const row of rows)
    if (row.media?.type === "episode" && row.media.show_tmdb_id && !shows.has(row.media.show_tmdb_id))
      shows.set(row.media.show_tmdb_id, await showImdb(row.media.show_tmdb_id).catch(() => null));
  const events = [];
  for (const row of rows) {
    const media = row.media || {};
    const at = scrobTime(row.watched_at);
    if (!at) continue;
    const episode = media.type === "episode";
    const contentId = episode
      ? shows.get(media.show_tmdb_id) || `scrob:tv:${media.show_tmdb_id || media.show_tvdb_id || media.id}`
      : media.imdb_id || `scrob:movie:${media.tmdb_id || media.id}`;
    events.push({
      source: "scrob",
      contentId: String(contentId),
      title: String((episode ? media.show_title : media.title) || media.title || ""),
      kind: episode ? "episode" : "movie",
      season: episode ? media.season_number ?? null : null,
      episode: episode ? media.episode_number ?? null : null,
      durationMinutes: runtimeMinutes(media.runtime),
      at,
    });
  }
  return { events, connection };
}
