# La nostra famiglia

Application web installable (PWA) pour compléter l'arbre des familles De Paola et Pelliccia avec les cousins.

- Les cousins entrent avec un **code d'invitation**, consultent l'arbre et **proposent** des informations : modifier une fiche ou ajouter un proche.
- L'administrateur (Christopher, connecté avec Google) **accepte ou refuse** chaque proposition. Il peut aussi modifier les fiches directement.
- L'interface est en italien et en français. Elle s'installe sur l'écran d'accueil du téléphone et s'ouvre aussi hors ligne.
- Il n'y a pas d'étape de build : HTML et JavaScript simples, Firebase est chargé depuis son CDN.

## Confidentialité

L'arbre contient des noms et des dates de personnes vivantes, dont des mineurs. Le dépôt GitHub est public, donc :

- **Les données de la famille ne sont pas dans le dépôt.** Elles se trouvent dans `dati/famiglia.json`, que `.gitignore` exclut de Git. Tu les importes une seule fois dans Firestore depuis l'écran « Gestion ».
- Dans Firestore, seuls l'administrateur et les personnes entrées avec un code valide peuvent lire l'arbre (voir `firestore.rules`).
- Désactive un code quand la famille concernée est entrée. Pour retirer l'accès à quelqu'un, supprime son document dans la collection `members`.

## Structure

```
docs/                l'app, servie telle quelle
  index.html, styles.css
  app.js             écrans et actions
  store.js           accès aux données (Firebase, ou démo locale)
  model.js           logique de l'arbre (relations, générations, ajouts)
  i18n.js            textes italien et français
  firebase-config.js configuration du projet Firebase (à remplir)
  sw.js, manifest.webmanifest, icons/   partie PWA
firestore.rules      règles de sécurité de Firestore
firebase.json        configuration de Firebase Hosting et des règles
dati/famiglia.json   données de départ (jamais publiées)
```

## Essayer en local (mode démo)

Avec `?demo` dans l'adresse (ou tant que `apiKey` est vide dans `docs/firebase-config.js`), l'app tourne en **mode démo** : les données restent dans le navigateur, et un bouton permet de passer de la vue « Administrateur » à la vue « Cousin ».

```bash
python3 -m http.server 8765
```

Ouvre ensuite http://localhost:8765/docs/?demo. Lancé depuis la racine du dépôt, le mode démo charge `dati/famiglia.json`.

## Mise en ligne

### 1. Créer le projet Firebase

1. Sur https://console.firebase.google.com, crée un projet. Google Analytics n'est pas nécessaire.
2. **Ajoute une application Web** (icône `</>`), puis copie l'objet `firebaseConfig` dans `docs/firebase-config.js`. Ces valeurs ne sont pas secrètes et peuvent être publiées.
3. Dans **Authentication > Sign-in method**, active **Anonyme** et **Google**.
4. Dans **Firestore Database**, crée la base en **mode production**, de préférence dans la région `europe-west`.
5. Dans l'onglet **Règles** de Firestore, colle le contenu de `firestore.rules`, puis clique sur **Publier**.

### 2. Publier l'app

**Option A : GitHub Pages (rien à installer)**

1. Sur GitHub, va dans **Settings > Pages**. Sous **Source**, choisis **Deploy from a branch**, puis la branche `main` et le dossier **`/docs`**, et enregistre.
2. Chaque push sur `main` republie l'app en une ou deux minutes.
3. L'app sera disponible à l'adresse https://christoru-svg.github.io/genealogia/.
4. Dans Firebase, ajoute `christoru-svg.github.io` dans **Authentication > Settings > Authorized domains**. Sans ça, la connexion Google est refusée.

**Option B : Firebase Hosting (nécessite Node.js)**

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

```bash
firebase use --add
```

```bash
firebase deploy
```

Cette commande publie à la fois l'app et les règles Firestore. L'adresse est alors `https://<projet>.web.app`.

### 3. Devenir administrateur

1. Ouvre l'app et touche **« Sono l'amministratore »**, puis connecte-toi avec Google.
2. L'app affiche ton **UID**. Dans Firestore, crée la collection `admins` avec un document dont l'**ID est cet UID**. Le contenu importe peu, par exemple un champ `role` égal à `admin`.
3. Recharge la page. L'onglet **Gestione** apparaît.

### 4. Importer l'arbre

Dans **Gestione > Importa l'albero**, choisis `dati/famiglia.json`. L'import ne fonctionne que si l'arbre est vide.

### 5. Inviter les cousins

Dans **Gestione > Codici di invito**, crée un code par famille, par exemple « famiglia di Fabio », puis touche **Copia il link** et envoie le lien par WhatsApp. Le lien remplit déjà le code : le cousin n'a plus qu'à écrire son nom.

Sur iPhone, pour installer l'app, il faut ouvrir le lien dans Safari, toucher **Partager**, puis **Sur l'écran d'accueil**. Sur Android, Chrome propose « Installer l'app ».

## Format de `dati/famiglia.json`

Le fichier contient une liste de personnes. Seul `id` est obligatoire.

```json
{ "id": "marco", "first": "Marco", "last": "Esempio", "sex": "m", "birth": "1980", "birthPlace": "Lucca",
  "parents": ["anna", "luca"], "spouses": [{ "id": "giulia" }] }
```

- `spouses` : unions. Ajoute `"kind": "ex"` pour une séparation. Indique l'union sur les deux personnes.
- `siblings` : frères et sœurs dont les parents ne sont pas dans l'arbre.
- `check` : champs à vérifier, par exemple `["birth"]`.
- Autres champs : `marriedLast` (nom d'épouse), `death`, `deathPlace`, `note`.

## Mettre l'app à jour

Après une modification des fichiers de l'app, change le nom du cache dans `docs/sw.js` (par exemple `albero-v2`). Les téléphones récupèrent alors la nouvelle version.
