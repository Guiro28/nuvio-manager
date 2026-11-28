import test from "node:test";
import assert from "node:assert/strict";
import { startTrakt, pollTrakt, startSimkl, pollSimkl, startSimklV2, pollSimklV2, checkSimklV2App, revokeSimkl, isSimklV2, traktHistory, simklHistory } from "../server/trackers.js";

const reply = (data, status = 200, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(data),
  headers: new Headers(headers),
});

test("Trakt device flow creates a code and handles pending authorization", async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url: String(url), body: options.body });
    return requests.length === 1
      ? reply({ device_code: "device", user_code: "CODE1234", verification_url: "https://trakt.tv/activate", interval: 5, expires_in: 600 })
      : reply({ error: "authorization_pending" }, 400);
  };
  const config = { clientId: "client", clientSecret: "secret" };
  const pairing = await startTrakt(config, fetchImpl);
  assert.equal(pairing.userCode, "CODE1234");
  assert.equal(JSON.parse(requests[0].body).client_id, "client");
  assert.equal((await pollTrakt(pairing, config, fetchImpl)).status, "pending");
});

test("Trakt history follows pagination and normalizes movies and episodes", async () => {
  let page = 0;
  const fetchImpl = async (url, options) => {
    page++;
    assert.equal(options.headers["trakt-api-key"], "client");
    return page === 1
      ? reply([{ watched_at: "2026-09-10T10:00:00Z", movie: { title: "Film", runtime: 110, ids: { imdb: "tt1" } } }], 200, { "x-pagination-page-count": "2" })
      : reply([{ watched_at: "2026-09-11T10:00:00Z", episode: { season: 2, number: 3, title: "Episode", runtime: 48 }, show: { title: "Série", ids: { imdb: "tt2" } } }], 200, { "x-pagination-page-count": "2" });
  };
  const result = await traktHistory({ accessToken: "token", refreshToken: "refresh", createdAt: Date.now(), expiresIn: 600000 }, { clientId: "client", clientSecret: "secret" }, fetchImpl);
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.events.map((event) => [event.contentId, event.kind]), [["tt1", "movie"], ["tt2", "episode"]]);
  assert.equal(result.events[1].episode, 3);
  assert.deepEqual(result.events.map((event) => event.durationMinutes), [110, 48]);
});

test("Simkl PIN and history normalize detailed episode timestamps", async () => {
  let call = 0;
  const authFetch = async () => ++call === 1
    ? reply({ user_code: "12345", verification_url: "https://simkl.com/pin", expires_in: 600, interval: 5 })
    : reply({ result: "OK", access_token: "token" });
  const pairing = await startSimkl({ clientId: "client" }, authFetch);
  assert.equal((await pollSimkl(pairing, { clientId: "client" }, authFetch)).status, "connected");
  let historyCalls = 0;
  const historyFetch = async (url, options) => {
    historyCalls++;
    assert.equal(options.headers["simkl-api-key"], "client");
    assert.equal(url.searchParams.get("client_id"), "client");
    assert.equal(url.searchParams.get("include_all_episodes"), "yes");
    if (url.pathname.endsWith("/movies")) return reply({ movies: [
      { status: "completed", last_watched: "2026-09-01T00:00:00Z", movie: { title: "Film", runtime: "120 min", ids: { imdb: "tt10" } } },
      { status: "plantowatch", movie: { title: "Plus tard", ids: { imdb: "tt11" } } },
    ] });
    if (url.pathname.endsWith("/shows")) return reply({ shows: [
      { status: "completed", show: { title: "Série", runtime: 46, ids: { imdb: "tt20" } }, seasons: [{ number: 1, episodes: [{ number: 2, watched_at: "2026-09-02T00:00:00Z" }] }] },
    ] });
    return reply({ anime: [] });
  };
  const result = await simklHistory({ accessToken: "token" }, { clientId: "client" }, historyFetch);
  assert.equal(historyCalls, 3);
  assert.equal(result.events.length, 2);
  assert.equal(result.events[1].contentId, "tt20");
  assert.equal(result.events[1].episode, 2);
  assert.deepEqual(result.events.map((event) => event.durationMinutes), [120, 46]);
});

// ── Simkl Auth V2 ────────────────────────────────────────────────────────
const V2 = { clientId: "v2-client", appVersion: "0.3.17" };

test("Simkl Auth V2 device flow: form requests, app parameters, pending, slow_down, expiry", async () => {
  const calls = [];
  const answers = [
    reply({ device_code: "dev", user_code: "BDWP-HQPK", verification_uri: "https://simkl.com/pin", verification_uri_complete: "https://simkl.com/pin?user_code=BDWP-HQPK", expires_in: 900, interval: 5 }),
    reply({ error: "authorization_pending" }, 400),
    reply({ error: "slow_down" }, 400),
    reply({ access_token: "simkl_at_x", token_type: "Bearer", expires_in: 604800, refresh_token: "simkl_rt_x", scope: "media:read" }),
  ];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return answers.shift();
  };
  const pairing = await startSimklV2(V2, fetchImpl);
  assert.equal(pairing.version, 2);
  assert.equal(pairing.userCode, "BDWP-HQPK");
  assert.equal(pairing.verificationUrl, "https://simkl.com/pin?user_code=BDWP-HQPK");
  assert.equal(calls[0].url.pathname, "/oauth2/device");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.equal(calls[0].options.headers["User-Agent"], "nuvio-manager/0.3.17");
  assert.equal(calls[0].url.searchParams.get("app-name"), "nuvio-manager");
  assert.equal(calls[0].url.searchParams.get("app-version"), "0.3.17");
  assert.equal(calls[0].options.body.get("scope"), "media:read");

  assert.equal((await pollSimklV2(pairing, V2, fetchImpl)).status, "pending");
  assert.deepEqual(await pollSimklV2(pairing, V2, fetchImpl), { status: "pending", interval: 10 });
  const done = await pollSimklV2(pairing, V2, fetchImpl);
  assert.equal(done.status, "connected");
  assert.equal(done.connection.version, 2);
  assert.equal(done.connection.refreshToken, "simkl_rt_x");
  assert.ok(done.connection.expiresAt > Date.now() + 6 * 864e5);
  assert.equal(calls[1].options.body.get("grant_type"), "urn:ietf:params:oauth:grant-type:device_code");
  assert.equal(calls[1].options.body.get("device_code"), "dev");

  await assert.rejects(pollSimklV2(pairing, V2, async () => reply({ error: "expired_token" }, 400)), /Code Simkl expiré/);
  await assert.rejects(pollSimklV2({ ...pairing, expiresAt: Date.now() - 1 }, V2, fetchImpl), /Code Simkl expiré/);
});

test("a V1 Client ID is refused as a Simkl Auth V2 application", async () => {
  await assert.rejects(checkSimklV2App({ clientId: "old" }, async () => reply({ error: "invalid_client" }, 401)), /pas une application Simkl Auth V2/);
});

test("an expiring V2 token is refreshed once for concurrent syncs; a refused refresh asks for re-association", async () => {
  let refreshes = 0;
  const seen = [];
  const fetchImpl = async (url, options) => {
    if (url.pathname === "/oauth2/token") {
      refreshes++;
      assert.equal(options.body.get("grant_type"), "refresh_token");
      assert.equal(options.body.get("refresh_token"), "simkl_rt_x");
      await new Promise((resolve) => setTimeout(resolve, 10));
      return reply({ access_token: "simkl_at_new", expires_in: 604800, refresh_token: "simkl_rt_x", scope: "media:read" });
    }
    seen.push(options.headers.Authorization);
    return reply({ [url.pathname.split("/").pop()]: [] });
  };
  const connection = { version: 2, accessToken: "simkl_at_old", refreshToken: "simkl_rt_x", expiresAt: Date.now() + 60e3 };
  const [a, b] = await Promise.all([simklHistory(connection, V2, fetchImpl), simklHistory(connection, V2, fetchImpl)]);
  assert.equal(refreshes, 1);
  assert.equal(a.connection.accessToken, "simkl_at_new");
  assert.equal(b.connection.accessToken, "simkl_at_new");
  assert.ok(seen.every((header) => header === "Bearer simkl_at_new"));

  await assert.rejects(
    simklHistory({ ...connection, refreshToken: "simkl_rt_dead" }, V2, async () => reply({ error: "invalid_grant" }, 400)),
    (error) => error.status === 401 && /ré-associé/.test(error.message),
  );
});

test("V1 links stay V1, V2 grants are revoked on Simkl", async () => {
  assert.equal(isSimklV2({ accessToken: "a".repeat(64) }), false);
  assert.equal(isSimklV2({ accessToken: "simkl_at_abc" }), true);
  const calls = [];
  await revokeSimkl({ version: 2, accessToken: "simkl_at_x", refreshToken: "simkl_rt_x" }, V2, async (url, options) => {
    calls.push([url.pathname, options.body.get("token")]);
    return reply({});
  });
  await revokeSimkl({ accessToken: "a".repeat(64) }, V2, async () => assert.fail("V1 has no revocation"));
  assert.deepEqual(calls, [["/oauth2/revoke", "simkl_rt_x"]]);
});

// ── Scrob ────────────────────────────────────────────────────────────────
import { normalizeScrobUrl, checkScrob, scrobHistory } from "../server/trackers.js";

test("Scrob addresses are normalised and checked with the API key", async () => {
  assert.equal(normalizeScrobUrl(" https://scrob.example.com/ "), "https://scrob.example.com");
  assert.equal(normalizeScrobUrl("http://192.168.1.20:7330/scrob//"), "http://192.168.1.20:7330/scrob");
  for (const bad of ["", "ftp://x", "https://user:pass@scrob.example.com", "pas une url"])
    assert.throws(() => normalizeScrobUrl(bad), /Adresse du serveur Scrob invalide/);
  const connection = { url: "https://scrob.example.com", apiKey: "key" };
  let seen;
  assert.deepEqual(await checkScrob(connection, async (url, options) => {
    seen = { url, key: options.headers["X-Api-Key"] };
    return reply({ total_results: 5447, total_pages: 5447, results: [{}] });
  }), { plays: 5447 });
  assert.deepEqual(seen, { url: "https://scrob.example.com/api/proxy/history?page=1&page_size=1", key: "key" });
  await assert.rejects(checkScrob(connection, async () => reply({ detail: "Not authenticated" }, 401)), (e) => e.status === 401 && /refusée/.test(e.message));
  await assert.rejects(checkScrob(connection, async () => ({ ok: true, status: 200, text: async () => "<html>login</html>", headers: new Headers() })), /pas comme un serveur Scrob/);
  await assert.rejects(checkScrob(connection, async () => { throw new Error("connect ECONNREFUSED 10.0.0.5:7330"); }), (e) => e.message === "Serveur Scrob injoignable");
});

test("Scrob history: every page, UTC dates, IMDb ids for movies and mapped shows", async () => {
  const pages = {
    1: { total_pages: 2, results: [
      { watched_at: "2026-11-27T15:51:30.636000", source: "nuvio", media: { type: "episode", title: "From Valinor", show_title: "The Rings of Power", season_number: 3, episode_number: 6, runtime: 65, show_tmdb_id: 84773 } },
      { watched_at: null, media: { type: "movie", title: "No date", imdb_id: "tt1" } },
    ] },
    2: { total_pages: 2, results: [
      { watched_at: "2026-11-22T22:44:10.967000", source: "simkl", media: { type: "movie", title: "The Beast", imdb_id: "tt29256561", tmdb_id: 1185344, runtime: 99 } },
      { watched_at: "2026-11-20T10:00:00+02:00", media: { type: "episode", title: "Pilot", show_title: "Unknown show", season_number: 1, episode_number: 1, show_tmdb_id: 999 } },
    ] },
  };
  const { events } = await scrobHistory({ url: "https://scrob.example.com", apiKey: "key" }, {
    fetchImpl: async (url) => reply(pages[new URL(url).searchParams.get("page")]),
    showImdb: async (id) => (id === 84773 ? "tt7631058" : null),
  });
  assert.equal(events.length, 3); // the row without a date is skipped
  assert.deepEqual(events[0], { source: "scrob", contentId: "tt7631058", title: "The Rings of Power", kind: "episode", season: 3, episode: 6, durationMinutes: 65, at: Date.parse("2026-11-27T15:51:30.636Z") });
  assert.equal(events[1].contentId, "tt29256561");
  assert.equal(events[1].kind, "movie");
  assert.equal(events[2].contentId, "scrob:tv:999");
  assert.equal(events[2].at, Date.parse("2026-11-20T08:00:00Z"));
});
