import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";

test("appairage, catalogue, aperçu, copie protégée, sauvegarde et erreurs partielles", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nuvio-integration-"));
  const rows = [
    {
      profile_index: 1,
      name: "Source test",
      user_id: "test-user",
      avatar_color_hex: "#1E88E5",
      avatar_id: "avatar_test",
      avatar_url: null,
      uses_primary_addons: false,
      uses_primary_plugins: false,
    },
    {
      profile_index: 2,
      name: "Destination test",
      user_id: "test-user",
      avatar_color_hex: "#43A047",
      avatar_id: null,
      avatar_url: null,
      uses_primary_addons: false,
      uses_primary_plugins: false,
    },
  ];
  const settings = {
    1: {
      tv: { theme: "ocean", nested: { size: 2 } },
      mobile: { language: "fr" },
    },
    2: {
      tv: { theme: "white", nested: { size: 8 } },
      mobile: { language: "en" },
    },
  };
  const versions = { 1: "2026-01-01T00:00:00Z", 2: "2026-01-02T00:00:00Z" };
  const addonRows = { 1: [], 2: [] }; // installed addons per profile_index (stateful)
  const failAddons = new Map(); // profile_index -> remaining failed addon writes (Infinity = always)
  let writes = 0,
    failPlugins = false,
    profilePatch,
    restoredBackup;
  const mock = http.createServer(async (req, res) => {
    const parts = [];
    for await (const p of req) parts.push(p);
    const b = JSON.parse(Buffer.concat(parts).toString() || "{}");
    const route = new URL(req.url, "http://local").pathname;
    const reply = (value, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (route.endsWith("start_tv_login_session"))
      return reply([
        {
          code: "TEST12",
          web_url: "https://nuvio.tv/tv-login?code=TEST12",
          expires_at: new Date(Date.now() + 300000).toISOString(),
          poll_interval_seconds: 3,
        },
      ]);
    if (route.endsWith("poll_tv_login_session"))
      return reply([{ status: "approved" }]);
    if (route.endsWith("tv-logins-exchange"))
      return reply({
        access_token: "secret-test",
        refresh_token: "refresh-test",
        expires_in: 3600,
      });
    if (route === "/auth/v1/user")
      return reply({ id: "test-user", email: "test@example.invalid" });
    if (route.endsWith("sync_pull_profiles")) return reply(rows);
    if (route.endsWith("get_avatar_catalog"))
      return reply([{ id: "avatar_test", display_name: "Avatar test", storage_path: "avatar-test.png", category: "test", bg_color: "#1E88E5" }]);
    if (route.endsWith("sync_patch_profile")) {
      profilePatch = b;
      return reply([rows.find((row) => row.profile_index === b.p_profile_id)]);
    }
    if (route.endsWith("sync_pull_watched_items"))
      return reply(b.p_profile_id === 1 ? [
        { content_id: "tt-common", content_type: "movie", title: "Film commun", season: null, episode: null, watched_at: "2026-09-13T20:00:00Z" },
      ] : [
        { content_id: "tt-common", content_type: "movie", title: "Film commun", season: null, episode: null, watched_at: "2026-09-12T20:00:00Z" },
        { content_id: "tt-series", content_type: "series", title: "Série test", season: 1, episode: 2, watched_at: "2026-09-11T20:00:00Z" },
      ]);
    if (route.endsWith("sync_pull_watch_progress"))
      return reply(b.p_profile_id === 1 ? [
        { content_id: "tt-common", season: null, episode: null, position: 3600000, duration: 7200000, last_watched: "2026-09-13T20:00:00Z" },
      ] : []);
    if (route.endsWith("sync_pull_profile_settings_blob"))
      return reply([
        {
          settings_json: settings[b.p_profile_id][b.p_platform],
          updated_at: versions[b.p_profile_id],
        },
      ]);
    if (route === "/rest/v1/addons") {
      const pid = Number(
        (new URL(req.url, "http://local").searchParams.get("profile_id") || "").replace("eq.", ""),
      );
      return reply(addonRows[pid] || []);
    }
    if (route === "/rest/v1/plugins") return reply([]);
    if (route.endsWith("sync_push_addons")) {
      if (failAddons.get(b.p_profile_id) > 0) {
        failAddons.set(b.p_profile_id, failAddons.get(b.p_profile_id) - 1);
        return reply({ message: "Simulated addon failure" }, 500);
      }
      addonRows[b.p_profile_id] = b.p_addons;
      return reply(null);
    }
    if (route.endsWith("sync_export_account_backup"))
      return reply({ format: "nuvio_account_backup", version: 1, data: { settings } });
    if (route.endsWith("sync_restore_account_backup")) {
      restoredBackup = b.p_backup;
      return reply({ restored: true });
    }
    if (route.endsWith("sync_push_profile_settings_blob_guarded")) {
      if (b.p_expected_updated_at !== versions[b.p_profile_id])
        return reply({ message: "Concurrent update" }, 409);
      settings[b.p_profile_id][b.p_platform] = b.p_settings_json;
      writes++;
      return reply(versions[b.p_profile_id]);
    }
    if (route.endsWith("sync_push_plugins"))
      return failPlugins
        ? reply({ message: "Simulated plugin failure" }, 500)
        : reply(null);
    return reply({ message: "Unexpected mock route: " + route }, 404);
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: "0",
      HOST: "127.0.0.1",
      DATA_DIR: folder,
      NUVIO_API_URL: `http://127.0.0.1:${mock.address().port}`,
      LIBRARY_REMOVE_RETRY_MS: "20,20",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    child.kill();
    await once(child, "exit");
    await new Promise((r) => mock.close(r));
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const startup = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(
      () => reject(Error("Server startup timeout")),
      10000,
    );
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const m = output.match(/http:\/\/localhost:(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ base: "http://127.0.0.1:" + m[1] });
      }
    });
    child.once("error", reject);
  });
  const { base } = startup;
  let cookie = "";
  const call = async (route, data, extra = {}) => {
    const res = await fetch(base + "/api/" + route, {
      headers: {
        Cookie: cookie,
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...extra,
      },
      ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
    });
    return {
      status: res.status,
      data: await res.json(),
      cookie: res.headers.get("set-cookie"),
    };
  };
  assert.equal((await call("setup")).data.required, true);
  assert.equal((await call("state")).status, 428);
  const setup = await call("setup", {
    username: "admin",
    password: "test-password",
    publicUrl: base,
  });
  assert.equal(setup.status, 200);
  cookie = setup.cookie.split(";")[0];
  assert.equal((await call("setup")).data.required, false);
  assert.equal((await call("setup", { username: "other", password: "another-password", publicUrl: base })).status, 409);
  assert.equal(
    (await call("pair/start", {}, { Origin: "https://evil.example" })).status,
    403,
  );
  const pairing = await call("pair/start", {});
  assert.equal(pairing.status, 200);
  assert.equal(
    (await call("pair/poll", { id: pairing.data.id })).data.status,
    "connected",
  );
  const state = await call("state");
  assert.equal(state.data.accounts.length, 1);
  assert.equal(JSON.stringify(state.data).includes("secret-test"), false);
  const profileRows = await call("profiles?accountId=test-user");
  assert.match(profileRows.data[0].avatar_image_url, /storage\/v1\/object\/public\/avatars\/avatar-test\.png$/);
  const identity = await call("profile/identity", {
    accountId: "test-user",
    profileId: 1,
    name: "Source test",
    color: "#8E24AA",
    avatarId: "avatar_test",
    avatarUrl: "",
    inheritAddons: false,
    inheritPlugins: false,
  });
  assert.equal(identity.status, 200);
  assert.equal(profilePatch.p_avatar_color_hex, "#8E24AA");
  assert.equal(profilePatch.p_avatar_id, "avatar_test");
  assert.equal(profilePatch.p_avatar_id_provided, true);
  assert.equal(profilePatch.p_avatar_url_provided, false);
  const statistics = await call("statistics?days=0");
  assert.equal(statistics.status, 200);
  assert.deepEqual(statistics.data.totals, { profiles: 2, plays: 3, uniqueTitles: 2, trackedMinutes: 60 });
  assert.equal(statistics.data.overlap[0].common, 1);
  const oneProfile = await call("statistics?days=0&profiles=test-user%3A1");
  assert.equal(oneProfile.data.totals.profiles, 1);
  assert.equal(oneProfile.data.availableProfiles.length, 2);
  const lib = await call("library/save", {
    name: "Test addon",
    url: "https://example.invalid/addon",
  });
  assert.equal(lib.data.url, "https://example.invalid/addon/manifest.json");
  // Addon library: multi-assign, mode replace (no duplicate) and per-profile removal.
  const lib2 = await call("library/save", { name: "Second addon", url: "https://example.invalid/second" });
  const bulk = await call("preview", {
    accountId: "test-user",
    profileId: 1,
    assignment: { ids: [lib.data.id, lib2.data.id], mode: "none" },
  });
  assert.equal((await call("apply", { id: bulk.data.id })).status, 200);
  assert.equal(addonRows[1].length, 2); // both addons added in one pass
  const reassign = await call("preview", {
    accountId: "test-user",
    profileId: 1,
    assignment: { id: lib.data.id, mode: "none" },
  });
  assert.equal((await call("apply", { id: reassign.data.id })).status, 200);
  assert.equal(addonRows[1].length, 2); // re-assigning the same addon does not duplicate it
  const detach = await call("preview", {
    accountId: "test-user",
    profileId: 1,
    assignment: { id: lib.data.id, mode: "remove" },
  });
  assert.equal((await call("apply", { id: detach.data.id })).status, 200);
  assert.equal(addonRows[1].length, 1);
  assert.equal(addonRows[1][0].name, "Second addon");
  // Deleting a library addon removes it from every profile first; any failure
  // keeps the library entry and explains which profiles failed / were done.
  addonRows[2] = [
    { url: lib2.data.url, name: "Second addon", enabled: true, sort_order: 0 },
    { url: "https://example.invalid/other/manifest.json", name: "Other", enabled: true, sort_order: 1 },
  ];
  failAddons.set(2, Infinity); // persistent failure: still failing after every attempt
  const blocked = await call("library/remove", { id: lib2.data.id });
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error, /n’a pas été supprimé de la bibliothèque/);
  assert.match(blocked.data.error, /après 3 essais/);
  assert.match(blocked.data.error, /Destination test/);
  assert.deepEqual(blocked.data.removed.map((r) => r.ref), ["test-user:1"]);
  assert.equal(addonRows[1].length, 0); // already removed from profile 1
  assert.ok((await call("state")).data.library.some((item) => item.id === lib2.data.id)); // kept
  failAddons.set(2, 1); // transient failure: the next attempt succeeds, no error shown
  const deleted = await call("library/remove", { id: lib2.data.id });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.data.removed.map((r) => r.ref), ["test-user:2"]);
  assert.deepEqual(addonRows[2].map((row) => row.name), ["Other"]);
  assert.ok(!(await call("state")).data.library.some((item) => item.id === lib2.data.id));
  // Reconfigure guards: same URL refused; an unreadable new manifest is refused
  // before any profile, the library or the relay is touched.
  const before = JSON.stringify(addonRows);
  const same = await call("library/reconfigure", { id: lib.data.id, url: lib.data.url });
  assert.equal(same.status, 400);
  const unreadable = await call("library/reconfigure", { id: lib.data.id, url: "https://example.invalid/new-config/manifest.json" });
  assert.equal(unreadable.status, 400);
  assert.match(unreadable.data.error, /Impossible de lire le manifest de la nouvelle URL/);
  assert.equal(JSON.stringify(addonRows), before);
  assert.equal((await call("state")).data.library.find((item) => item.id === lib.data.id).url, lib.data.url);
  // Scrob: address and key are checked before anything is saved.
  assert.equal((await call("connections/scrob", { accountId: "test-user", profileId: 1, url: "pas une url", apiKey: "k" })).status, 400);
  assert.equal((await call("connections/scrob", { accountId: "test-user", profileId: 1, url: "http://127.0.0.1:9", apiKey: "" })).status, 400);
  const unreachable = await call("connections/scrob", { accountId: "test-user", profileId: 1, url: "http://127.0.0.1:9", apiKey: "k" });
  assert.equal(unreachable.status, 502);
  assert.equal(unreachable.data.error, "Serveur Scrob injoignable");
  assert.equal((await call("connections?accountId=test-user&profileId=1")).data.connections.scrob.connected, false);
  // Health: an explicit check reports an unreachable manifest right away.
  assert.equal((await call("library/health/check", { id: "unknown" })).status, 404);
  const checked = await call("library/health/check", { id: lib.data.id });
  assert.equal(checked.status, 200);
  assert.equal(checked.data.items[lib.data.id].status, "down");
  assert.equal(checked.data.items[lib.data.id].paths.direct.ok, false);
  assert.equal((await call("library/health")).data.items[lib.data.id].status, "down");
  addonRows[1] = []; // reset so later assertions see a clean profile
  addonRows[2] = [];
  const plan = await call("preview", {
    accountId: "test-user",
    profileId: 2,
    source: { accountId: "test-user", profileId: 1 },
    selection: { tv: [["theme"]] },
  });
  assert.equal(plan.data.count, 1);
  assert.equal(writes, 0);
  const applied = await call("apply", { id: plan.data.id });
  assert.equal(applied.status, 200);
  assert.equal(settings[2].tv.theme, "ocean");
  assert.equal(settings[2].tv.nested.size, 8);
  assert.equal(writes, 1);
  const stale = await call("preview", {
    accountId: "test-user",
    profileId: 2,
    desired: { tv: { theme: "crimson" } },
  });
  settings[2].tv.theme = "changed-elsewhere";
  assert.equal((await call("apply", { id: stale.data.id })).status, 409);
  assert.equal(writes, 1);
  const failing = await call("preview", {
    accountId: "test-user",
    profileId: 2,
    desired: { mobile: { language: "de" }, plugins: [] },
  });
  failPlugins = true;
  const partial = await call("apply", { id: failing.data.id });
  assert.equal(partial.data.partial, true);
  assert.deepEqual(partial.data.completed, ["mobile"]);
  assert.ok(partial.data.backupId);
  const backup = await call("backup/download?id=" + applied.data.backupId);
  assert.equal(backup.status, 200);
  assert.equal(backup.data.data.settings[2].tv.theme, "white");
  for (let index = 0; index < 4; index++)
    assert.equal((await call("backup/create", { accountId: "test-user" })).status, 200);
  const limitedBackups = await call("state");
  const accountBackups = limitedBackups.data.backups.filter((item) => item.accountId === "test-user");
  // Manual backups are kept; only automatic ones rotate (15 per profile).
  assert.equal(accountBackups.filter((item) => item.manual).length, 4);
  assert.ok(accountBackups.filter((item) => !item.manual).length <= 15);
  assert.ok(accountBackups.every((item) => Array.isArray(item.profiles)));
  // A profile that is not in the backup cannot be restored from it.
  assert.equal(
    (await call("backup/restore-profile", { accountId: "test-user", id: accountBackups[0].id, profileId: 6, parts: ["addons"] })).status,
    400,
  );
  const deletedBackupId = limitedBackups.data.backups[0].id;
  assert.equal((await call("backup/delete", { id: deletedBackupId })).status, 200);
  assert.equal((await call("backup/download?id=" + deletedBackupId)).status, 404);
  const uploadedBackup = {
    format: "nuvio_account_backup",
    version: 1,
    data: { profiles: [], addons: [], plugins: [] },
  };
  const restored = await call("backup/restore-file", {
    accountId: "test-user",
    backup: uploadedBackup,
  });
  assert.equal(restored.status, 200);
  assert.deepEqual(restoredBackup, uploadedBackup);
  assert.ok(restored.data.safetyBackupId);
  const notPublic = await fetch(base + "/relay/direct/api/state");
  assert.equal(notPublic.status, 404);
  assert.equal(
    (await call("library/save", { name: "evil", url: "javascript:alert(1)" }))
      .status,
    400,
  );
  rows[1].uses_primary_addons = true;
  assert.equal(
    (
      await call("preview", {
        accountId: "test-user",
        profileId: 2,
        desired: { addons: [] },
      })
    ).status,
    400,
  );
  // Panel settings never expose stored secrets and require reauthentication.
  assert.equal((await call('settings')).data.username, 'admin');
  assert.equal((await call('settings/tmdb',{key:'tmdb-test-secret'})).status,200);
  // Simkl: no new Auth V1 setup; the V2 field is checked with Simkl, so it stays empty here.
  assert.equal((await call('settings/trackers',{traktClientId:'trakt-client',traktClientSecret:'trakt-secret',simklClientId:'',simklV1ClientId:'simkl-v1'})).status,400);
  assert.equal((await call('settings/trackers',{traktClientId:'trakt-client',traktClientSecret:'trakt-secret',simklClientId:''})).status,200);
  assert.equal((await call('settings')).data.addonHealth.intervalMinutes,15);
  assert.equal((await call('settings/addon-health',{intervalMinutes:3})).status,400);
  assert.equal((await call('settings/addon-health',{intervalMinutes:20})).status,200);
  assert.equal((await call('settings')).data.addonHealth.intervalMinutes,20);
  assert.equal((await call('library/health')).data.intervalMinutes,20);
  // Discord: only Discord webhook URLs; alerts can be switched without a webhook.
  assert.equal((await call('settings')).data.discord.configured,false);
  assert.equal((await call('settings/discord',{url:'https://evil.example/api/webhooks/1/2'})).status,400);
  assert.equal((await call('settings/discord',{summaryHour:25})).status,400);
  assert.equal((await call('settings/discord/test',{})).status,400);
  const discordSaved=await call('settings/discord',{events:{relay:false},summaryHour:8,timeZone:'Europe/Paris'});
  assert.equal(discordSaved.status,200);
  assert.equal(discordSaved.data.events.relay,false);
  assert.equal(discordSaved.data.events.down,true);
  assert.equal((await call('settings')).data.discord.summaryHour,8);
  assert.equal((await call('settings')).data.discord.timeZone,'Europe/Paris');
  assert.equal((await call('settings/proxy',{url:'ftp://proxy.invalid:21'})).status,400);
  assert.equal((await call('settings/proxy',{url:'socks5://proxy-user:proxy-secret@proxy.example:1080'})).status,200);
  const panelSettings = await call('settings');
  assert.equal(panelSettings.data.tmdbConfigured,true);
  assert.equal(panelSettings.data.publicUrl,base);
  assert.equal(panelSettings.data.externalProxy.configured,true);
  assert.equal(panelSettings.data.externalProxy.type,'SOCKS');
  assert.equal(panelSettings.data.externalProxy.display,'socks5://proxy.example:1080');
  assert.equal(panelSettings.data.trackers.trakt.configured,true);
  assert.equal(panelSettings.data.trackers.trakt.clientId,'trakt-client');
  assert.equal(panelSettings.data.trackers.simkl.clientId,'');
  assert.equal(panelSettings.data.trackers.simkl.legacy.configured,false);
  assert.equal((await call('state')).data.notices.simklV1,null); // nothing on Auth V1: no banner
  assert.equal((await call('notices/dismiss',{id:'other'})).status,400);
  assert.equal(JSON.stringify(panelSettings.data).includes('trakt-secret'),false);
  assert.equal(JSON.stringify(panelSettings.data).includes('tmdb-test-secret'),false);
  assert.equal(JSON.stringify(panelSettings.data).includes('proxy-secret'),false);
  // Saved proxy list: the first one is used, others are added without switching.
  assert.equal(panelSettings.data.proxies.length,1);
  assert.equal(panelSettings.data.proxies[0].active,true);
  assert.equal(panelSettings.data.proxies[0].credentials,true);
  const second=await call('settings/proxy',{url:'http://second-proxy.example:8080'});
  assert.equal(second.status,200);
  assert.equal(second.data.active,false);
  assert.equal((await call('settings/proxy',{url:'http://second-proxy.example:8080'})).data.id,second.data.id); // no duplicate
  assert.equal((await call('settings/proxy',{url:''})).status,400);
  assert.equal((await call('settings/proxy/select',{id:'unknown'})).status,404);
  let proxies=(await call('settings/proxy/select',{id:second.data.id})).data.proxies;
  assert.deepEqual(proxies.map(p=>[p.display,p.active]),[['socks5://proxy.example:1080',false],['http://second-proxy.example:8080',true]]);
  proxies=(await call('settings/proxy/remove',{id:second.data.id})).data.proxies;
  assert.deepEqual(proxies.map(p=>p.active),[false]); // removing the proxy in use leaves none in use
  assert.equal((await call('settings')).data.externalProxy.configured,false);
  proxies=(await call('settings/proxy/select',{id:proxies[0].id})).data.proxies;
  assert.equal(proxies[0].active,true);
  assert.equal((await call('settings/public-url',{url:'ftp://manager.invalid'})).status,400);
  assert.equal((await call('settings/public-url',{url:base})).status,200);
  assert.equal((await call('settings/admin',{username:'owner',currentPassword:'wrong',newPassword:'new-test-password'})).status,403);
  assert.equal((await call('settings/admin',{username:'owner',currentPassword:'test-password',newPassword:'short'})).status,400);
  const updatedAdmin=await call('settings/admin',{username:'owner',currentPassword:'test-password',newPassword:'new-test-password'});
  assert.equal(updatedAdmin.status,200);
  assert.equal((await call('state')).status,401); // Old session is revoked.
  cookie=updatedAdmin.cookie.split(';')[0];
  assert.equal((await call('settings')).data.username,'owner');
  assert.equal((await call('login',{user:'admin',password:'test-password'})).status,401);
  assert.equal((await call('login',{user:'owner',password:'new-test-password'})).status,200);
  const {vault}=await import('../server/core.js');
  const {verifyPassword}=await import('../server/panel-auth.js');
  const stored=vault(folder).read('panel-settings');
  assert.equal(stored.tmdbKey,'tmdb-test-secret');
  assert.equal(stored.proxyUrl,'socks5://proxy-user:proxy-secret@proxy.example:1080');
  assert.equal(stored.trackerApps.trakt.clientSecret,'trakt-secret');
  assert.equal(verifyPassword('new-test-password',stored.admin),true);
  assert.equal(JSON.stringify(stored).includes('new-test-password'),false);
  assert.equal(fs.readFileSync(path.join(folder,'panel-settings.enc')).includes(Buffer.from('tmdb-test-secret')),false);
  assert.equal(fs.readFileSync(path.join(folder,'panel-settings.enc')).includes(Buffer.from('trakt-secret')),false);
  assert.equal(fs.readFileSync(path.join(folder,'panel-settings.enc')).includes(Buffer.from('proxy-secret')),false);

});

test("an existing administrator can securely migrate the public URL", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nuvio-public-url-migration-"));
  const { vault } = await import("../server/core.js");
  const { hashPassword } = await import("../server/panel-auth.js");
  vault(folder).write("panel-settings", {
    admin: { ...hashPassword("existing-password"), username: "existing-admin" },
  });
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: "0", HOST: "127.0.0.1", DATA_DIR: folder },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    child.kill();
    await once(child, "exit");
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const startup = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(Error("Server startup timeout")), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const portMatch = output.match(/http:\/\/localhost:(\d+)/);
      if (portMatch) {
        clearTimeout(timer);
        resolve({ base: `http://127.0.0.1:${portMatch[1]}` });
      }
    });
    child.once("error", reject);
  });
  const request = async (route, data) => {
    const response = await fetch(`${startup.base}/api/${route}`, {
      ...(data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}),
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie") };
  };
  const before = await request("setup");
  assert.equal(before.data.required, false);
  assert.equal(before.data.publicUrlRequired, true);
  assert.equal((await request("setup", { publicUrl: startup.base })).data.requiresLogin, true);
  const after = await request("setup");
  assert.equal(after.data.publicUrlRequired, false);
  assert.equal((await request("login", { user: "existing-admin", password: "existing-password" })).status, 200);
  assert.equal(vault(folder).read("panel-settings").publicUrl, startup.base);
});

const freePort = async () => {
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
};

async function startManager(t, env) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nuvio-auth-proxy-"));
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: "0", HOST: "127.0.0.1", DATA_DIR: folder, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    child.kill();
    await once(child, "exit");
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(Error("Server startup timeout")), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const manager = output.match(/http:\/\/localhost:(\d+)/);
      if (manager) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${manager[1]}`);
      }
    });
    child.once("error", reject);
  });
  return { folder, base };
}

test("proxy d'auth externe : identité de confiance, origine déduite, cookie et relais public", async (t) => {
  const relayPort = await freePort();
  const { base } = await startManager(t, {
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "test-password-env",
    AUTH_PROXY: "true",
    RELAY_PORT: String(relayPort),
  });
  const proxyHeaders = {
    "X-Auth-Request-User": "alice@example.com",
    "X-Forwarded-Host": "manager.example.com",
    "X-Forwarded-Proto": "https",
  };
  // A trusted identity is accepted as admin without any local session.
  const state = await fetch(base + "/api/state", { headers: proxyHeaders });
  assert.equal(state.status, 200);
  assert.equal((await state.json()).viewer.role, "admin");
  // A POST origin is derived from X-Forwarded-* for trusted proxies.
  const saved = await fetch(base + "/api/library/save", {
    method: "POST",
    headers: { ...proxyHeaders, "Content-Type": "application/json", Origin: "https://manager.example.com" },
    body: JSON.stringify({ name: "Trusted addon", url: "https://example.invalid/addon" }),
  });
  assert.equal(saved.status, 200);
  // Without the proxy identity, the manager falls back to its own login.
  assert.equal((await fetch(base + "/api/state")).status, 401);
  // Local login still works and sets a SameSite=Lax session cookie.
  const login = await fetch(base + "/api/login", {
    method: "POST",
    headers: { ...proxyHeaders, "Content-Type": "application/json", Origin: "https://manager.example.com" },
    body: JSON.stringify({ user: "admin", password: "test-password-env" }),
  });
  assert.equal(login.status, 200);
  const cookieHeader = login.headers.get("set-cookie");
  assert.match(cookieHeader, /nm_session=[a-f0-9]+/);
  assert.match(cookieHeader, /SameSite=Lax/i);
  // The dedicated relay listener serves the public relay without any auth.
  const relay = await fetch(`http://127.0.0.1:${relayPort}/relay/direct/api/state`);
  assert.equal(relay.status, 404);
});

test("proxy d'auth externe : en-têtes ignorés hors IP de confiance", async (t) => {
  const { base } = await startManager(t, {
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "test-password-env",
    AUTH_PROXY: "true",
    TRUST_PROXY_IPS: "203.0.113.1",
  });
  const state = await fetch(base + "/api/state", {
    headers: {
      "X-Auth-Request-User": "mallory@example.com",
      "X-Forwarded-Host": "manager.example.com",
      "X-Forwarded-Proto": "https",
    },
  });
  assert.equal(state.status, 401);
});

test("assistant : le mode d'authentification externe est persisté et exploité", async (t) => {
  const { base } = await startManager(t, {});
  const before = await (await fetch(base + "/api/setup")).json();
  assert.equal(before.authProxy, false);
  assert.equal(before.authProxyManaged, false);
  const setup = await fetch(base + "/api/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "test-password-wizard", publicUrl: base, authProxy: true }),
  });
  assert.equal(setup.status, 200);
  const after = await (await fetch(base + "/api/setup")).json();
  assert.equal(after.authProxy, true);
  // The proxy identity is trusted without any local session.
  const headers = { "X-Auth-Request-User": "alice@example.com" };
  assert.equal((await fetch(base + "/api/state", { headers })).status, 200);
  // Turning external authentication off re-enables the local login requirement.
  const off = await fetch(base + "/api/settings/auth-proxy", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(off.status, 200);
  assert.equal((await fetch(base + "/api/state", { headers })).status, 401);
});

test("AUTH_PROXY par environnement : le réglage est verrouillé", async (t) => {
  const { base } = await startManager(t, {
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "test-password-env",
    AUTH_PROXY: "true",
  });
  const initial = await (await fetch(base + "/api/setup")).json();
  assert.equal(initial.authProxy, true);
  assert.equal(initial.authProxyManaged, true);
  const res = await fetch(base + "/api/settings/auth-proxy", {
    method: "POST",
    headers: { "X-Auth-Request-User": "alice@example.com", "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(res.status, 409);
});
