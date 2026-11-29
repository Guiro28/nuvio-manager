# Nuvio Manager

Dashboard auto-hébergé pour gérer plusieurs comptes et profils [Nuvio](https://nuvio.tv), ainsi que les comptes [Tuvora](https://tuvora.co).

> Projet communautaire indépendant, non affilié à Nuvio ni à Tuvora.

## Aperçu

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/accueil.png"><img src="docs/screenshots/accueil.png" alt="Accueil"></a>
      <br><sub><b>Accueil</b> — système, historique CPU/RAM, trafic du proxy et vue d’ensemble de l’instance.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/cloner-profil.png"><img src="docs/screenshots/cloner-profil.png" alt="Cloner un profil"></a>
      <br><sub><b>Clonage</b> — copie complète ou partielle d’un profil vers un autre, y compris entre comptes.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/bibliotheque-addons.png"><img src="docs/screenshots/bibliotheque-addons.png" alt="Bibliothèque d’addons"></a>
      <br><sub><b>Bibliothèque d’addons</b> — chaque addon avec les profils qui l’utilisent.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/bibliotheque-modes-proxy.png"><img src="docs/screenshots/bibliotheque-modes-proxy.png" alt="Modes de proxy par profil"></a>
      <br><sub><b>Proxy par profil</b> — sans proxy, proxy interne ou externe, modifiables d’un coup.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/statistiques.png"><img src="docs/screenshots/statistiques.png" alt="Statistiques et lectures en cours"></a>
      <br><sub><b>Statistiques</b> — lectures en cours en direct (release, débit), activité quotidienne et classements.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/profil-identite.png"><img src="docs/screenshots/profil-identite.png" alt="Identité du profil"></a>
      <br><sub><b>Profils</b> — identité, couleur et avatars Nuvio ou Xperience.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="middle">
      <a href="docs/screenshots/profil-sources-suivi.png"><img src="docs/screenshots/profil-sources-suivi.png" alt="Sources de suivi du profil"></a>
      <br><sub><b>Sources de suivi</b> — Trakt, Simkl ou Scrob par profil, historique Nuvio inclus ou non dans les statistiques.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/screenshots/catalogues-apercu.jpg"><img src="docs/screenshots/catalogues-apercu.jpg" alt="Aperçu des catalogues d’accueil" width="45%"></a>
      <br><sub><b>Catalogues & collections</b> — aperçu de l’accueil tel qu’il s’affiche dans l’application.</sub>
    </td>
  </tr>
</table>

## Fonctionnalités

### Comptes & profils

- Plusieurs comptes **Nuvio** et **Tuvora**, chacun avec plusieurs profils.
- Connexion Nuvio par appairage TV (code), Tuvora par e-mail + mot de passe. **Le mot de passe n’est jamais stocké.**
- Identité de profil : nom, couleur, avatar (galerie Nuvio ou Xperience), héritage des addons/plugins du profil principal.
- Onglet **Appareils** : appareils connectés au compte Nuvio (application, plateforme, version, première connexion, dernière activité).
- Les comptes Nuvio peuvent se connecter au dashboard pour gérer leurs propres profils ; un compte peut être promu administrateur.
- Interface multilingue : français, anglais, espagnol, allemand, italien.

### Réglages & contenu

- Réglages **TV** et **Mobile** par profil.
- **Catalogues d’accueil** : ordre d’affichage, activation, titres personnalisés, aperçu des affiches.
- **Collections** : création et édition complète (dossiers, sources Addon / TMDB / Trakt), à l’image du dashboard officiel.

### Bibliothèque d’addons

- Bibliothèque centrale : chaque addon avec son logo, les profils qui l’utilisent et leur mode de proxy.
- Attribution à un ou plusieurs profils d’un coup, changement du mode de proxy profil par profil.
- **Configurer** (comme dans Stremio) : ouvre la page de configuration de l’addon, puis met à jour la nouvelle URL sur les profils sans proxy ; les profils en proxy gardent leur lien.
- Supprimer un addon de la bibliothèque le retire de **tous les profils** (plusieurs essais par profil, rien n’est supprimé si un profil échoue).
- **Santé des addons** : le manifest de chaque addon est vérifié régulièrement (depuis le serveur et via le proxy externe), avec l’état « En ligne » / « Injoignable depuis… », la disponibilité sur 7 jours, la version et les mises à jour détectées.

### Proxy d’addons intégré

- Relais **interne** (IP du serveur) ou via **proxy externe** HTTP, HTTPS, SOCKS4 ou SOCKS5 : plusieurs proxys peuvent être enregistrés, en choisissant celui qui est utilisé.
- **URL de relais uniques par profil et révocables** (`/relay/interne/…`, `/relay/externe/…`) : supprimer un compte ou retirer un addon coupe immédiatement le lien ; le clonage régénère des URL propres au profil cible.
- **Lectures en cours** en direct : titre, épisode, release, débit, position et logo de l’addon, à partir du relais et des informations envoyées par Nuvio.
- Compteurs de bande passante (interne / externe) et addons les plus utilisés.

### Clonage de profils

- Copie **complète ou partielle** entre profils (réglages TV/Mobile, addons, plugins, catalogues, collections), y compris entre comptes et entre Nuvio et Tuvora.
- Garde-fous : sens de la copie affiché, avertissement en cas de perte de données, protection contre l’écrasement par une source vide.

### Suivi & statistiques

- Sources de suivi par profil, **en lecture seule** : **Trakt**, **Simkl** (Auth V2) et **[Scrob](https://github.com/ellite/scrob)** (serveur auto-hébergé). Le manager n’écrit jamais dans l’historique des services.
- Historique Nuvio / Tuvora inclus ou non dans les statistiques, profil par profil (utile pour éviter de compter deux fois une lecture déjà importée par Scrob).
- Historique, progression et bibliothèque par profil, conservés dans une copie locale synchronisée en arrière-plan : statistiques et historique s’affichent instantanément.
- **Statistiques** avec activité quotidienne cliquable (détail par jour : profils et contenus vus, fiches films/séries) et enrichissement **TMDB** (titres localisés, synopsis, affiches).

### Notifications Discord

- Alertes dans un salon Discord via un webhook, chacune activable dans les paramètres : addon injoignable / de nouveau en ligne / mis à jour, proxy externe injoignable, lectures en échec au relais, nouvel appareil sur un compte, compte à reconnecter, synchronisation en échec, sauvegarde automatique échouée, connexions échouées répétées au manager, démarrage ou mise à jour du manager.
- **Résumé quotidien** à l’heure choisie : titres regardés, profils les plus actifs, bande passante, addons à surveiller.
- Messages illustrés (logo de l’addon, de Nuvio ou du manager), sans spam : pannes confirmées avant alerte, délais minimum entre deux alertes.

### Spécifique Tuvora

- **Playlists IPTV** par profil (Xtream, M3U, Stalker).
- **Guide des sports** : ligues et équipes suivies.

### Sauvegardes & données

- **Sauvegardes chiffrées** créées automatiquement avant chaque modification (15 conservées par profil) ou à la demande.
- **Restauration par profil** : tout ou partie (identité, addons, plugins, réglages TV / Mobile, catalogues, collections), ou le compte entier.
- Sauvegardes Tuvora construites par le manager (Tuvora n’en propose pas).
- Toutes les données locales (comptes, sessions, réglages, sauvegardes) sont **chiffrées au repos**.

### Interface & exploitation

- Tableau de bord d’accueil : mémoire, processeur, disponibilité, bande passante et état réseau/proxy.
- Paramètres rangés par onglets : Général, Services, Proxy, Notifications, Accès et sécurité.
- Thème sombre et clair.
- Version du manager affichée dans la barre latérale (clic vers le commit) et liens Discord et GitHub.
- Journaux structurés (`LOG_LEVEL`, `LOG_FORMAT`), secrets masqués.
- Images Docker multi-architecture (AMD64 / ARM64).

## Installation avec Docker

```sh
git clone https://github.com/Guiro28/nuvio-manager.git
cd nuvio-manager
docker compose pull
docker compose up -d
docker logs nuvio-manager
```

Ouvrir ensuite :

```text
http://ADRESSE-DU-SERVEUR:3100
```

Au premier démarrage, l’administrateur peut être créé de deux façons :

- **Depuis le `compose`** (recommandé, notamment derrière une authentification externe) en définissant les variables d’environnement :

  ```yaml
  environment:
    ADMIN_USERNAME: admin
    ADMIN_PASSWORD: change-moi-12-caracteres-minimum   # 12 caractères minimum
    PUBLIC_URL: https://manager.example.com            # adresse publique HTTPS (= hôte de confiance)
    # DISABLE_LOGIN: "true"                            # désactive la page de connexion (voir ci-dessous)
  ```

  Quand l’administrateur est défini par l’environnement, sa modification est masquée dans les paramètres.

  Ces valeurs sont appliquées à chaque démarrage (elles priment sur la configuration stockée) : le dashboard s’ouvre déjà configuré, sans écran de première configuration.

- **Sinon, à la première ouverture**, le dashboard demande le nom d’utilisateur, le mot de passe de l’administrateur et l’adresse publique. (Il n’y a plus de code de configuration.)

Le mot de passe de l’administrateur n’est jamais stocké en clair.

## Configuration

Tout se règle depuis **Paramètres**.

### Sources de suivi (onglet Services, puis l’onglet « Sources de suivi » de chaque profil)

- **Trakt** : crée une application sur [trakt.tv/oauth/applications](https://trakt.tv/oauth/applications), avec `urn:ietf:wg:oauth:2.0:oob` comme URI de redirection, puis colle son Client ID et son Client Secret. Chaque profil s’associe ensuite avec un code affiché par Trakt.
- **Simkl (Auth V2)** : crée une application sur [simkl.com/settings/developer](https://simkl.com/settings/developer/) en choisissant le type **TV, devices & command line** (ni secret ni adresse de retour), puis colle son Client ID : le manager vérifie auprès de Simkl qu’il s’agit bien d’une application Auth V2. Chaque profil s’associe avec un code à saisir sur simkl.com/pin.
  > L’Auth V1 de Simkl doit s’arrêter vers avril 2027. Les instances déjà configurées en V1 continuent de fonctionner ; chaque profil peut passer en V2 avec le bouton « Passer en Auth V2 ». Les nouvelles configurations sont obligatoirement en V2.
- **Scrob** : aucune application à créer. Sur la carte Scrob du profil, indique l’adresse du serveur Scrob et la clé d’API de l’utilisateur (dans Scrob : Connections › API Key). Les adresses locales ou privées sont réservées aux administrateurs du manager.
- **TMDB** (facultatif, recommandé) : une clé API ou un jeton de lecture TMDB enrichit les statistiques (affiches, titres localisés) et relie les séries importées de Scrob aux autres sources.

### Notifications (onglet Notifications)

Dans Discord : paramètres du salon › Intégrations › Webhooks › Nouveau webhook, puis copie son URL et colle-la dans le manager. « Envoyer un test » vérifie le rendu ; chaque alerte se coche ou se décoche, et l’heure du résumé quotidien se choisit dans ton fuseau horaire.

### Proxy externe (onglet Proxy)

Ajoute un ou plusieurs proxys HTTP(S) ou SOCKS (identifiants acceptés dans l’URL, chiffrés sur le serveur), teste-les, puis choisis celui qu’utilisent les addons en mode « Proxy externe ». Dans Docker, `127.0.0.1` désigne le conteneur du manager : utilise le nom du service ou l’adresse de la machine.

### Vérification des addons (onglet Général)

L’intervalle de vérification de la santé des addons est réglable (15 minutes par défaut, entre 5 et 1440).

## Reverse proxy

Pour utiliser un domaine HTTPS, placer Caddy, Nginx ou Traefik devant le port `3100`, puis enregistrer le domaine dans **Paramètres > Adresse publique**.

Exemple Caddy :

```caddy
manager.example.com {
    reverse_proxy 127.0.0.1:3100
}
```

Le reverse proxy doit transmettre l’en-tête `Host` d’origine (ou `X-Forwarded-Host`, également accepté). Renseigne le domaine dans `PUBLIC_URL` : son hôte devient automatiquement l’hôte de confiance.

### Derrière une authentification externe (OAuth)

Le manager fonctionne derrière un portail OAuth (oauth2-proxy, Authelia, Authentik, Cloudflare Access…). À la première ouverture, l’assistant de configuration demande le mode d’**authentification** :

- **Interne** — le manager a sa propre page de connexion (recommandé en accès direct).
- **Externe** — derrière oauth2-proxy, Authelia… : le manager fait confiance à l’identité injectée par le proxy (`X-Auth-Request-User` / `X-Forwarded-User`) et entre directement en administrateur, tout en gardant le login local en repli (pas de double connexion).

Ce choix est modifiable ensuite dans **Paramètres > Authentification externe**. Pour éviter l’écran de configuration initial (que l’OAuth peut bloquer), tu peux aussi définir `ADMIN_USERNAME`, `ADMIN_PASSWORD` et `PUBLIC_URL` dans le `compose` : le dashboard démarre déjà configuré.

Ces deux variables d’environnement restent disponibles (et verrouillent le réglage) pour un déploiement automatisé :

- **`AUTH_PROXY: "true"`** : équivaut au mode « Externe ». Restreins les sources avec `TRUST_PROXY_IPS` (IPs/CIDR, défaut : boucle locale + réseau privé).
- **`DISABLE_LOGIN: "true"`** : supprime complètement la page de connexion du manager (délégation totale). ⚠️ À n’utiliser **que** derrière une authentification externe : sans page de connexion, toute personne pouvant atteindre le dashboard y a un accès administrateur complet.

Le relais d’addons public `/relay/**` doit être exempté du proxy d’auth (sinon les addons proxyfiés ne fonctionnent plus) : utilise `--skip-auth-route=^/relay/`, un routeur dédié, ou expose-le séparément via `RELAY_PORT`. Évite aussi d’appliquer un middleware qui réécrit les réponses 401/403 du manager.

Configuration détaillée (Traefik ForwardAuth + oauth2-proxy, cookies, dépannage) : [docs/oauth2-proxy.md](docs/oauth2-proxy.md).

## Mise à jour

```sh
git pull
docker compose pull
docker compose up -d
```

## Développement local

Nécessite Node.js 24 ou supérieur.

```sh
npm ci
npm run dev
```

Le dashboard est disponible sur [http://localhost:3100](http://localhost:3100).

Lancer les tests :

```sh
npm test
```

## Données

Les comptes, sessions, réglages et sauvegardes sont conservés dans le volume Docker `manager-data`. Conservez ce volume lors des mises à jour ou migrations.

Les images Docker sont publiées pour les architectures AMD64 et ARM64 :

```text
ghcr.io/guiro28/nuvio-manager:latest
```
