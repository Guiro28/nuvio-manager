import { t } from "./i18n.js";

const esc = (value) => String(value ?? "").replace(
  /[&<>"']/g,
  (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character],
);

// Discord notifications, grouped as shown in the settings.
const NOTIFY_GROUPS = [
  ["Addons", [["down", "Addon injoignable"], ["recovered", "Addon de nouveau en ligne"], ["updated", "Addon mis à jour"], ["changed", "Manifest d’un addon modifié"]]],
  ["Proxy et relais", [["proxy", "Proxy externe injoignable ou rétabli"], ["relay", "Plusieurs lectures en échec au relais"]]],
  ["Comptes", [["device", "Nouvel appareil connecté (comptes Nuvio)"], ["reconnect", "Compte à reconnecter"], ["sync", "Synchronisation de l’historique en échec"]]],
  ["Sauvegardes et sécurité", [["backup", "Sauvegarde automatique échouée"], ["login", "Connexions échouées répétées au manager"]]],
  ["Système", [["started", "Démarrage ou mise à jour du manager"], ["summary", "Résumé quotidien"]]],
];
// Settings tabs; the open one is kept while the page re-renders (session only).
const SETTINGS_TABS = [
  ["general", "Général"],
  ["services", "Services"],
  ["proxy", "Proxy"],
  ["notifications", "Notifications"],
  ["access", "Accès et sécurité"],
];
let settingsTab = (() => {
  try {
    return sessionStorage.getItem("nm-settings-tab") || "general";
  } catch {
    return "general";
  }
})();
const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
};

export async function renderPanelSettings(container, { api, run, toast, onSaved, tab }) {
  if (tab) settingsTab = tab;
  const config = await api("settings");
  const proxies = config.proxies || [];
  const simklLegacy = config.trackers?.simkl?.legacy || { configured: false, clientId: "", profiles: 0 };
  const history = config.history || { enabled: true, intervalMinutes: 30, lastFullSync: 0 };
  const addonHealth = config.addonHealth || { intervalMinutes: 15 };
  const discord = config.discord || { configured: false, events: {}, summaryHour: 20, timeZone: "" };
  const lastSyncLabel = (ms) =>
    ms ? t("Dernière synchronisation : {date}", { date: new Date(ms).toLocaleString() }) : t("Jamais synchronisé.");
  if (!SETTINGS_TABS.some(([key]) => key === settingsTab)) settingsTab = "general";
  container.innerHTML = `
    <div class="settings-section-tabs settings-page-tabs" role="tablist" aria-label="${esc(t("Catégories de paramètres"))}">
      ${SETTINGS_TABS.map(([key, label]) => `<button type="button" role="tab" data-settings-page="${key}" aria-selected="${settingsTab === key}" class="${settingsTab === key ? "active" : ""}">${esc(t(label))}</button>`).join("")}
    </div>
    <section class="panel" data-settings-tab="services">
      <h2>TMDB</h2>
      <p class="muted">${esc(t("Clé API ou jeton de lecture TMDB pour enrichir la progression, la bibliothèque et les contenus vus avec les jaquettes et fiches françaises. La valeur est conservée chiffrée sur le serveur."))}</p>
      <p>${config.tmdbConfigured ? esc(t("✓ Une clé TMDB est enregistrée et l’enrichissement est actif.")) : esc(t("Aucune clé TMDB enregistrée."))}</p>
      <form id="tmdb-form" class="form">
        <label>${esc(t("Clé API / API Read Access Token"))}<input name="tmdbKey" type="password" autocomplete="off" maxlength="4096" placeholder="${config.tmdbConfigured ? esc(t("Saisir une nouvelle clé pour la remplacer")) : esc(t("Saisir votre clé TMDB"))}" required></label>
        <div class="actions"><button class="primary">${esc(t("Enregistrer la clé"))}</button>${config.tmdbConfigured ? `<button type="button" id="remove-tmdb">${esc(t("Supprimer la clé"))}</button>` : ""}</div>
      </form>
      <p class="muted">${esc(t("Les résultats sont mis en cache pendant 7 jours."))}</p>
    </section>

    <section class="panel" data-settings-tab="general">
      <h2>${esc(t("Adresse publique"))}</h2>
      <p class="muted">${esc(t("Adresse utilisée pour générer les manifests et les liens des addons proxifiés. Indique le domaine HTTPS de ton reverse proxy, sans chemin final."))}</p>
      <form id="public-url-form" class="form">
        <label>${esc(t("URL du dashboard"))}<input name="publicUrl" type="url" value="${esc(config.publicUrl)}" autocomplete="off" spellcheck="false" placeholder="https://manager.example.com" required></label>
        <div class="actions"><button class="primary">${esc(t("Enregistrer l’adresse"))}</button></div>
        <p id="public-url-result" class="muted"></p>
      </form>
    </section>

    <section class="panel" data-settings-tab="proxy">
      <h2>${esc(t("Proxy externe"))}</h2>
      <p class="muted">${esc(t("Enregistre un ou plusieurs proxys HTTP(S) ou SOCKS accessibles depuis le serveur, puis choisis celui qu’utilisent les addons attribués au mode « Proxy externe »."))}</p>
      <div class="proxy-list">
        ${proxies.length ? proxies.map((proxy) => `
        <div class="proxy-entry${proxy.active ? " is-active" : ""}">
          <div class="proxy-entry-copy">
            <div><code>${esc(proxy.display)}</code> ${proxy.type ? `<span class="badge neutral">${esc(proxy.type)}</span>` : ""}${proxy.credentials ? ` <span class="badge neutral">${esc(t("avec identifiants"))}</span>` : ""}${proxy.active ? ` <span class="badge">${esc(t("Utilisé"))}</span>` : ""}</div>
            ${proxy.valid ? "" : `<p class="error">${esc(proxy.error)}</p>`}
            <p class="muted" data-proxy-result="${esc(proxy.id)}"></p>
          </div>
          <div class="actions">
            ${proxy.active
              ? `<button type="button" data-proxy-select="">${esc(t("Ne plus utiliser"))}</button>`
              : `<button type="button" class="primary" data-proxy-select="${esc(proxy.id)}" ${proxy.valid ? "" : "disabled"}>${esc(t("Utiliser"))}</button>`}
            <button type="button" data-proxy-test="${esc(proxy.id)}" ${proxy.valid ? "" : "disabled"}>${esc(t("Tester"))}</button>
            <button type="button" class="quiet" data-proxy-remove="${esc(proxy.id)}">${esc(t("Supprimer"))}</button>
          </div>
        </div>`).join("") : `<p class="muted">${esc(t("Aucun proxy enregistré."))}</p>`}
      </div>
      ${proxies.length && !proxies.some((proxy) => proxy.active) ? `<p class="error">${esc(t("Aucun proxy n’est utilisé : les addons en mode « Proxy externe » ne fonctionnent pas tant qu’un proxy n’est pas choisi."))}</p>` : ""}
      <form id="proxy-form" class="form">
        <h3>${esc(t("Ajouter un proxy"))}</h3>
        <label>${esc(t("URL du proxy"))}<input name="externalProxyUrl" type="text" inputmode="url" autocomplete="off" data-form-type="other" spellcheck="false" maxlength="4096" placeholder="socks5://utilisateur:mot-de-passe@serveur:1080" required></label>
        <p class="muted">${esc(t("Protocoles acceptés : HTTP, HTTPS, SOCKS, SOCKS4 et SOCKS5. Les identifiants peuvent être inclus dans l’URL et restent chiffrés sur le serveur."))}</p>
        <p class="muted">${esc(t("Dans Docker, 127.0.0.1 désigne le conteneur du manager, pas l’hôte : utilise le nom du service ou l’adresse de la machine."))}</p>
        <div class="actions"><button class="primary">${esc(t("Ajouter le proxy"))}</button><button type="button" id="test-proxy">${esc(t("Tester cette adresse"))}</button></div>
        <p id="proxy-test-result" class="muted"></p>
      </form>
    </section>

    <section class="panel" data-settings-tab="services">
      <h2>${esc(t("Trakt et Simkl"))}</h2>
      <p class="muted">${esc(t("Configure les applications utilisées pour associer un compte de suivi à chaque profil Nuvio. Les secrets restent chiffrés côté serveur."))}</p>
      <form id="trackers-form" class="form">
        <h3>${esc(t("Application Trakt"))}</h3>
        <p class="muted">${t("Crée une application depuis {link}. L’association des profils utilise ensuite le code affiché par Trakt.", { link: `<a href="https://trakt.tv/oauth/applications" target="_blank" rel="noopener noreferrer">${esc(t("les applications API Trakt"))}</a>` })}</p>
        <label>Client ID<input name="traktClientId" value="${esc(config.trackers?.trakt?.clientId)}" autocomplete="off" maxlength="4096"></label>
        <label>Client Secret<input name="traktClientSecret" type="password" autocomplete="off" maxlength="4096" placeholder="${config.trackers?.trakt?.configured ? esc(t("Secret déjà enregistré — laisser vide pour le conserver")) : esc(t("Client Secret Trakt"))}"></label>
        <h3>${esc(t("Application Simkl · Auth V2"))}</h3>
        <p class="muted">${t("Crée une application dans {link} en choisissant le type {type} (ni secret ni adresse de retour). Le manager vérifie auprès de Simkl qu’il s’agit bien d’une application Auth V2.", { link: `<a href="https://simkl.com/settings/developer/" target="_blank" rel="noopener noreferrer">${esc(t("les réglages développeur Simkl"))}</a>`, type: "<strong>TV, devices &amp; command line</strong>" })}</p>
        <label>${esc(t("Client ID (Auth V2)"))}<input name="simklClientId" value="${esc(config.trackers?.simkl?.clientId)}" autocomplete="off" maxlength="4096"></label>
        <div class="simkl-v1">
          <div class="simkl-v1-warning" role="note">
            <strong>⚠ ${esc(t("Simkl Auth V1 va s’arrêter"))}</strong>
            <p>${esc(t("Simkl retire l’Auth V1 vers avril 2027 : les profils encore associés en V1 ne se synchroniseront plus. Configure l’application Auth V2 ci-dessus, puis ré-associe Simkl sur chaque profil."))}</p>
            ${simklLegacy.profiles ? `<p><strong>${esc(t("{n} profil(s) encore en Auth V1.", { n: simklLegacy.profiles }))}</strong></p>` : ""}
          </div>
          <h3>${esc(t("Application Simkl · Auth V1 (obsolète)"))}</h3>
          <label>${esc(t("Client ID (Auth V1)"))}<input name="simklV1ClientId" value="${esc(simklLegacy.clientId)}" autocomplete="off" maxlength="4096" ${simklLegacy.configured ? "" : "disabled"}></label>
          ${simklLegacy.configured ? "" : `<p class="muted">${esc(t("Simkl n’accepte plus de nouvelle application Auth V1 : utilise l’Auth V2."))}</p>`}
        </div>
        <button class="primary">${esc(t("Enregistrer les applications"))}</button>
        <p class="muted">${esc(t("Associe ensuite Trakt ou Simkl depuis l’onglet dédié de chaque profil."))}</p>
      </form>
    </section>

    <section class="panel" data-settings-tab="general">
      <h2>${esc(t("Synchronisation de l’historique"))}</h2>
      <p class="muted">${esc(t("Le manager garde une copie locale de l’historique de chaque profil (visionnages, progression, bibliothèque, Trakt et Simkl) et la rafraîchit automatiquement, pour afficher les statistiques et l’historique instantanément."))}</p>
      <p id="history-last">${esc(lastSyncLabel(history.lastFullSync))}</p>
      <form id="history-form" class="form">
        <label class="check-label"><input type="checkbox" name="enabled" ${history.enabled ? "checked" : ""}>${esc(t("Activer la synchronisation automatique"))}</label>
        <label>${esc(t("Intervalle (minutes)"))}<input name="intervalMinutes" type="number" min="5" max="1440" step="1" value="${esc(history.intervalMinutes)}" required></label>
        <div class="actions"><button class="primary">${esc(t("Enregistrer"))}</button><button type="button" id="history-sync">${esc(t("Synchroniser maintenant"))}</button></div>
        <p id="history-result" class="muted"></p>
      </form>
    </section>

    <section class="panel" data-settings-tab="general">
      <h2>${esc(t("Vérification des addons"))}</h2>
      <p class="muted">${esc(t("Le manager lit régulièrement le manifest de chaque addon de la bibliothèque, depuis le serveur et à travers le proxy externe si un profil l’utilise, pour signaler ceux qui ne répondent plus."))}</p>
      <form id="addon-health-form" class="form">
        <label>${esc(t("Intervalle (minutes)"))}<input name="intervalMinutes" type="number" min="5" max="1440" step="1" value="${esc(addonHealth.intervalMinutes)}" required></label>
        <div class="actions"><button class="primary">${esc(t("Enregistrer"))}</button></div>
        <p id="addon-health-result" class="muted"></p>
      </form>
    </section>

    <section class="panel" data-settings-tab="notifications">
      <h2>${esc(t("Notifications Discord"))}</h2>
      <p class="muted">${esc(t("Le manager envoie ses alertes dans un salon Discord. Crée un webhook dans les paramètres du salon (Intégrations › Webhooks › Nouveau webhook), copie son URL et colle-la ici."))}</p>
      <p>${discord.configured ? `${esc(t("✓ Webhook enregistré :"))} <strong>${esc(discord.name)}</strong>` : esc(t("Aucun webhook enregistré."))}</p>
      <form id="discord-form" class="form">
        <label>${esc(discord.configured ? t("Remplacer par un autre webhook") : t("URL du webhook"))}<input name="webhook" type="password" autocomplete="off" spellcheck="false" maxlength="512" placeholder="https://discord.com/api/webhooks/…" ${discord.configured ? "" : "required"}></label>
        <div class="actions"><button class="primary">${esc(t("Enregistrer le webhook"))}</button>${discord.configured ? `<button type="button" id="discord-test">${esc(t("Envoyer un test"))}</button><button type="button" id="discord-remove" class="quiet">${esc(t("Supprimer le webhook"))}</button>` : ""}</div>
      </form>
      <h3>${esc(t("Alertes envoyées"))}</h3>
      <div class="notify-groups">
        ${NOTIFY_GROUPS.map(([group, events]) => `
        <fieldset class="notify-group">
          <legend>${esc(t(group))}</legend>
          ${events.map(([key, label]) => `<label class="check-label"><input type="checkbox" data-notify="${key}" ${discord.events?.[key] !== false ? "checked" : ""}>${esc(t(label))}</label>`).join("")}
          ${group === "Système" ? `<label class="notify-hour">${esc(t("Heure du résumé"))}<select id="discord-hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === discord.summaryHour ? "selected" : ""}>${esc(t("{h} h", { h }))}</option>`).join("")}</select></label><p class="muted">${esc(t("Fuseau horaire : {zone}", { zone: discord.timeZone || browserTimeZone() || "UTC" }))}</p>` : ""}
        </fieldset>`).join("")}
      </div>
      ${discord.configured ? `<div class="actions"><button type="button" id="discord-summary">${esc(t("Envoyer le résumé maintenant"))}</button></div>` : ""}
    </section>

    ${(config.accounts || []).length ? `
    <section class="panel" data-settings-tab="access">
      <h2>${esc(t("Administrateurs"))}</h2>
      <p class="muted">${esc(t("Un compte Nuvio promu administrateur obtient un accès complet au dashboard, sans aucune restriction. Il perd ces droits dès qu’il est retiré. Le compte local reste indépendant : il ne peut être modifié que depuis la connexion locale."))}</p>
      <div class="admin-accounts">
        ${config.accounts.map((account) => `<label class="admin-account-row"><span class="admin-account-id"><strong>${esc(account.name)}</strong>${account.email ? `<small>${esc(account.email)}</small>` : ""}</span><input type="checkbox" data-admin-account="${esc(account.id)}" ${(config.adminAccounts || []).includes(account.id) ? "checked" : ""}></label>`).join("")}
      </div>
    </section>` : ""}

    <section class="panel" data-settings-tab="access">
      <h2>${esc(t("Page de connexion"))}</h2>
      <p class="muted">${esc(t("À n’activer que derrière une authentification externe (OAuth) : sans page de connexion, toute personne pouvant atteindre le dashboard y dispose d’un accès administrateur complet."))}</p>
      <label class="check-label"><input type="checkbox" id="login-disabled" ${config.loginDisabled ? "checked" : ""} ${config.loginManaged ? "disabled" : ""}>${esc(t("Désactiver la page de connexion"))}</label>
      ${config.loginManaged ? `<p class="muted">${esc(t("Géré par l’environnement (DISABLE_LOGIN)."))}</p>` : ""}
    </section>

    <section class="panel" data-settings-tab="access">
      <h2>${esc(t("Authentification externe"))}</h2>
      <p class="muted">${esc(t("Faire confiance à l’identité injectée par un proxy d’auth en amont (oauth2-proxy, Authelia…). À n’activer que si l’application n’est accessible qu’à travers ce proxy contrôlant chaque connexion : sinon un client pourrait forger son identité."))}</p>
      <label class="check-label"><input type="checkbox" id="auth-proxy" ${config.authProxy ? "checked" : ""} ${config.authProxyManaged ? "disabled" : ""}>${esc(t("Faire confiance au proxy d’authentification"))}</label>
      ${config.authProxyManaged ? `<p class="muted">${esc(t("Géré par l’environnement (AUTH_PROXY)."))}</p>` : ""}
    </section>

    <section class="panel" data-settings-tab="access">
      <h2>${esc(t("Administrateur du panel (compte local)"))}</h2>
      ${config.adminManaged
        ? `<p class="muted">${esc(t("L’administrateur est géré par l’environnement (compose) et ne peut pas être modifié ici."))}</p>`
        : config.isLocalAdmin === false
        ? `<p class="muted">${esc(t("Ces identifiants ne peuvent être modifiés que depuis la connexion locale (compte administrateur local)."))}</p>`
        : `<p class="muted">${config.authEnabled ? esc(t("Le mot de passe actuel est requis pour modifier les identifiants.")) : esc(t("L’accès local est actuellement sans mot de passe. Définis un mot de passe pour activer la connexion administrateur."))}</p>
      <form id="admin-form" class="form">
        <label>${esc(t("Nom d’utilisateur"))}<input name="username" value="${esc(config.username)}" autocomplete="username" maxlength="80" required></label>
        ${config.authEnabled ? `<label>${esc(t("Mot de passe actuel"))}<input name="currentPassword" type="password" autocomplete="current-password" required></label>` : ""}
        <label>${esc(t("Nouveau mot de passe"))}<input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="1024" ${config.authEnabled ? `placeholder="${esc(t("Laisser vide pour le conserver"))}"` : "required"}></label>
        <label>${esc(t("Confirmer le nouveau mot de passe"))}<input name="confirmation" type="password" autocomplete="new-password" maxlength="1024"></label>
        <p class="muted">${esc(t("12 caractères minimum. Les autres sessions seront déconnectées après enregistrement."))}</p>
        <button class="primary">${esc(t("Enregistrer les identifiants"))}</button>
      </form>`}
    </section>`;

  const $ = (selector) => container.querySelector(selector);
  const showTab = (key) => {
    settingsTab = key;
    try {
      sessionStorage.setItem("nm-settings-tab", key);
    } catch {}
    container.querySelectorAll("[data-settings-page]").forEach((button) => {
      const active = button.dataset.settingsPage === key;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    container.querySelectorAll("[data-settings-tab]").forEach((section) => {
      section.hidden = section.dataset.settingsTab !== key;
    });
  };
  container.querySelectorAll("[data-settings-page]").forEach((button) => {
    button.onclick = () => showTab(button.dataset.settingsPage);
  });
  showTab(settingsTab);
  $("#tmdb-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      await api("settings/tmdb", { key: new FormData(event.target).get("tmdbKey") });
      toast(t("Clé TMDB enregistrée."));
      await onSaved();
    });
  };
  if ($("#remove-tmdb"))
    $("#remove-tmdb").onclick = () => run(async () => {
      await api("settings/tmdb", { key: "" });
      toast(t("Clé TMDB supprimée."));
      await onSaved();
    });

  $("#public-url-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api("settings/public-url", { url: new FormData(event.target).get("publicUrl") });
      $("#public-url-result").textContent = result.url === location.origin
        ? t("Adresse publique enregistrée.")
        : t("Adresse enregistrée. Ouvre maintenant {url}", { url: result.url });
      toast(t("Adresse publique enregistrée."));
      if (result.url === location.origin) await onSaved();
    });
  };

  const proxyInput = $("#proxy-form [name=externalProxyUrl]");
  const testResult = (result) => result.ok
    ? t("Connexion réussie · IP de sortie : {ip}", { ip: result.ip })
    : t("Échec : {error}", { error: result.error });
  $("#proxy-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api("settings/proxy", { url: proxyInput.value });
      toast(result.active ? t("Proxy ajouté et utilisé.") : t("Proxy ajouté à la liste."));
      await onSaved();
    });
  };
  $("#test-proxy").onclick = () => run(async () => {
    $("#proxy-test-result").textContent = t("Test en cours…");
    $("#proxy-test-result").textContent = testResult(await api("settings/proxy/test", { url: proxyInput.value.trim() }));
  });
  container.querySelectorAll("[data-proxy-select]").forEach((button) => {
    button.onclick = () => run(async () => {
      await api("settings/proxy/select", { id: button.dataset.proxySelect || null });
      toast(button.dataset.proxySelect ? t("Proxy externe changé.") : t("Plus aucun proxy externe utilisé."));
      await onSaved();
    });
  });
  container.querySelectorAll("[data-proxy-test]").forEach((button) => {
    button.onclick = () => run(async () => {
      const output = container.querySelector(`[data-proxy-result="${CSS.escape(button.dataset.proxyTest)}"]`);
      output.textContent = t("Test en cours…");
      output.textContent = testResult(await api("settings/proxy/test", { id: button.dataset.proxyTest }));
    });
  });
  container.querySelectorAll("[data-proxy-remove]").forEach((button) => {
    button.onclick = () => {
      const proxy = proxies.find((entry) => entry.id === button.dataset.proxyRemove);
      const message = proxy?.active
        ? t("Supprimer {proxy} ? C’est le proxy utilisé : les addons en mode « Proxy externe » n’auront plus de sortie tant qu’un autre proxy n’est pas choisi.", { proxy: proxy.display })
        : t("Supprimer {proxy} de la liste ?", { proxy: proxy?.display || "" });
      if (!confirm(message)) return;
      run(async () => {
        await api("settings/proxy/remove", { id: button.dataset.proxyRemove });
        toast(t("Proxy supprimé."));
        await onSaved();
      });
    };
  });

  $("#trackers-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const values = Object.fromEntries(new FormData(event.target));
      await api("settings/trackers", values);
      toast(t("Applications Trakt et Simkl enregistrées."));
      await onSaved();
    });
  };
  $("#history-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api("settings/history", {
        enabled: $("#history-form [name=enabled]").checked,
        intervalMinutes: Number(new FormData(event.target).get("intervalMinutes")),
      });
      toast(t("Réglages de synchronisation enregistrés."));
      $("#history-result").textContent = t("Intervalle : {n} min", { n: result.intervalMinutes });
    });
  };
  $("#discord-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const url = String(new FormData(event.target).get("webhook") || "").trim();
      if (!url) throw Error(t("Colle l’URL du webhook Discord."));
      await api("settings/discord", { url, timeZone: discord.timeZone || browserTimeZone() });
      toast(t("Webhook Discord enregistré."));
      await onSaved();
    });
  };
  if ($("#discord-test"))
    $("#discord-test").onclick = () => run(async () => {
      await api("settings/discord/test", {});
      toast(t("Notification de test envoyée sur Discord."));
    });
  if ($("#discord-summary"))
    $("#discord-summary").onclick = () => run(async () => {
      await api("settings/discord/summary", {});
      toast(t("Résumé envoyé sur Discord."));
    });
  if ($("#discord-remove"))
    $("#discord-remove").onclick = () => {
      if (!confirm(t("Supprimer le webhook Discord ? Plus aucune notification ne sera envoyée."))) return;
      run(async () => {
        await api("settings/discord/remove", {});
        toast(t("Webhook Discord supprimé."));
        await onSaved();
      });
    };
  const notifyEvents = () => Object.fromEntries([...container.querySelectorAll("[data-notify]")].map((box) => [box.dataset.notify, box.checked]));
  container.querySelectorAll("[data-notify]").forEach((box) => {
    box.onchange = () => run(async () => {
      try {
        await api("settings/discord", { events: notifyEvents() });
        toast(box.checked ? t("Alerte activée.") : t("Alerte désactivée."));
      } catch (error) {
        box.checked = !box.checked;
        throw error;
      }
    });
  });
  $("#discord-hour").onchange = (event) => run(async () => {
    await api("settings/discord", { summaryHour: Number(event.target.value), timeZone: browserTimeZone() });
    toast(t("Heure du résumé enregistrée."));
  });
  $("#addon-health-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api("settings/addon-health", { intervalMinutes: Number(new FormData(event.target).get("intervalMinutes")) });
      toast(t("Intervalle de vérification des addons enregistré."));
      $("#addon-health-result").textContent = t("Intervalle : {n} min", { n: result.intervalMinutes });
    });
  };
  $("#history-sync").onclick = () => run(async () => {
    $("#history-result").textContent = t("Synchronisation en cours…");
    const status = await api("history/sync", {});
    $("#history-last").textContent = lastSyncLabel(status.lastFullSync);
    $("#history-result").textContent = t("Synchronisation terminée.");
    toast(t("Synchronisation terminée."));
  });

  if ($("#login-disabled") && !config.loginManaged)
    $("#login-disabled").onchange = (event) =>
      run(async () => {
        try {
          await api("settings/login", { disabled: event.target.checked });
          toast(event.target.checked ? t("Page de connexion désactivée.") : t("Page de connexion réactivée."));
        } catch (error) {
          event.target.checked = !event.target.checked;
          throw error;
        }
      });

  if ($("#auth-proxy") && !config.authProxyManaged)
    $("#auth-proxy").onchange = (event) =>
      run(async () => {
        try {
          await api("settings/auth-proxy", { enabled: event.target.checked });
          toast(event.target.checked ? t("Authentification externe activée.") : t("Authentification externe désactivée."));
        } catch (error) {
          event.target.checked = !event.target.checked;
          throw error;
        }
      });

  container.querySelectorAll("[data-admin-account]").forEach((box) => {
    box.onchange = () => run(async () => {
      try {
        await api("settings/admins", { accountId: box.dataset.adminAccount, admin: box.checked });
        toast(box.checked ? t("Compte promu administrateur.") : t("Droits administrateur retirés."));
      } catch (error) {
        box.checked = !box.checked;
        throw error;
      }
    });
  });
  if ($("#admin-form"))
    $("#admin-form").onsubmit = (event) => {
      event.preventDefault();
      const values = new FormData(event.target);
      run(async () => {
        if (values.get("newPassword") !== values.get("confirmation"))
          throw Error(t("Les deux mots de passe ne correspondent pas."));
        await api("settings/admin", {
          username: values.get("username"),
          currentPassword: values.get("currentPassword") || "",
          newPassword: values.get("newPassword"),
        });
        toast(t("Identifiants administrateur enregistrés."));
        await onSaved();
      });
    };
}
