# Recapify — Guide d'installation et corrections

Ce document explique **comment installer et lancer le projet** (web et Android) et **quels bugs ont été corrigés**, avec la cause de chacun. Il a été écrit après une session de correction de bugs, pour que n'importe qui dans l'équipe puisse reprendre le projet sans bloquer sur les mêmes problèmes.

---

## 1. Vue d'ensemble

Recapify transforme de l'audio (fichier, micro, lien YouTube) en texte, puis permet de le **résumer**, de le **traduire** et de le **sauvegarder**. Il propose aussi des **réunions multilingues** en temps réel.

```
App mobile / web  (Ionic 8 + Angular 19 + Capacitor 7)      → port 8100 (web)
        │  HTTP + WebSocket
        ▼
Backend NestJS 11  (auth, textes, catégories, réunions, e-mails) → port 3000
        │                         └── MongoDB Atlas (via Prisma + Mongoose)
        │  HTTP
        ▼
Serveur IA FastAPI                                            → port 8001
   /transcribe  → Whisper (modèle « turbo » par défaut)
   /summarize   → résumé extractif (sans LLM, pas d'hallucination)
   /translate   → MarianMT (Helsinki-NLP) converti en ONNX
```

Les **3 parties doivent tourner en même temps**, chacune dans sa propre fenêtre de terminal.

---

## 2. Prérequis (Windows)

| Outil | Version | Remarque importante |
|---|---|---|
| **Node.js** | **22 LTS** (ou 24 LTS) | ❌ **Node 20** : le backend plante (`ERR_REQUIRE_ESM` avec `franc-min` v6). ❌ **Node 25/26** : le backend plante (`SlowBuffer` supprimé, utilisé par `jsonwebtoken`). |
| **Python** | **3.10 à 3.12** (testé avec 3.11.9) | `torch==2.2.2` n'existe pas pour Python 3.13+. |
| **ffmpeg** | récent | Doit être dans le **PATH**, et le backend l'attend dans `C:\ffmpeg\bin` (téléchargement YouTube avec yt-dlp). |
| **yt-dlp** | récent | Seulement pour les liens YouTube. |
| **MongoDB Atlas** | cluster gratuit M0 | Un MongoDB local simple ne suffit pas : Prisma exige un *replica set*. |
| **Android Studio** | récent | Seulement pour l'APK. SDK Android **36** requis. |

### Installer ffmpeg (PowerShell)
```powershell
Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile "$env:TEMP\ffmpeg.zip"
Expand-Archive -Path "$env:TEMP\ffmpeg.zip" -DestinationPath "C:\" -Force
Get-ChildItem C:\ -Directory -Filter "ffmpeg-*essentials*" | Select-Object -First 1 | Rename-Item -NewName "ffmpeg"
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";C:\ffmpeg\bin", "User")
```
Fermer puis rouvrir PowerShell, puis vérifier avec `ffmpeg -version`.

> 💡 **PowerShell 5** ne connaît pas `&&`. Il faut taper les commandes **une par une**.

---

## 3. Serveur IA (Python) — port 8001

```powershell
cd ai-server
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

- Si `Activate.ps1` est bloqué par Windows : `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.
- C'est prêt quand on voit `✅ Whisper chargé avec succès` puis `Uvicorn running on http://0.0.0.0:8001`.
- La documentation automatique des routes est sur http://localhost:8001/docs.

### Whisper « turbo » (nouveau modèle par défaut)
- Au **premier lancement**, Whisper télécharge le modèle **turbo** (environ **1,6 Go**). C'est normal que ce soit long.
- **turbo** (large-v3-turbo) est beaucoup plus précis que **small** en français et en arabe/tunisien (petits mots, mots rares, mélange arabe-français). Il est en revanche **plus lent sur CPU**.
- Pour revenir au modèle léger, si le PC est trop lent :
  ```powershell
  $env:WHISPER_MODEL="small"
  python main.py
  ```
- La première **traduction** d'une paire de langues (ex. fr→en) peut prendre plusieurs minutes : le modèle MarianMT est téléchargé puis converti en ONNX. Les suivantes sont rapides.

---

## 4. Backend NestJS — port 3000

### 4.1 MongoDB Atlas
1. Créer un cluster gratuit **M0** sur https://cloud.mongodb.com.
2. **Database Access** → créer un utilisateur (mot de passe **sans caractères spéciaux**, sinon il faut les encoder dans l'URL).
3. **Network Access** → **Add IP Address** → saisir `0.0.0.0/0` → **Confirm**.
   > ⚠️ Si on autorise seulement « l'IP actuelle », le backend ne démarre plus dès que la box change d'adresse IP publique. Erreur : `MongooseServerSelectionError ... IP that isn't whitelisted`.
4. **Connect → Drivers** → copier l'adresse et **ajouter le nom de la base** (`/recapify`) avant le `?`.

### 4.2 Mot de passe d'application Gmail
Le backend envoie des e-mails : le **code de vérification à chaque Login**, le mot de passe oublié et les invitations aux réunions. Gmail **refuse le mot de passe normal** (erreur `535 Username and Password not accepted`).
1. Activer la **validation en 2 étapes** sur le compte Google.
2. Aller sur https://myaccount.google.com/apppasswords et créer un mot de passe « Recapify ».
3. Copier les **16 lettres sans espaces** dans `EMAIL_PASS`.

### 4.3 Fichier `backend/.env`
Partir de `.env.example`. Ce fichier n'est **jamais** envoyé sur Git : il est dans le `.gitignore`.
```env
DATABASE_URL=mongodb+srv://<utilisateur>:<motdepasse>@<cluster>.mongodb.net/recapify?retryWrites=true&w=majority
JWT_SECRET=<une longue phrase secrète>
JWT_GUEST_SECRET=<une autre longue phrase secrète>
GOOGLE_CLIENT_ID=<client id Google>
EMAIL_USER=<adresse>@gmail.com
EMAIL_PASS=<mot de passe d'application, 16 lettres>
FRONTEND_URL=http://localhost:8100
SUMMARIZER_URL=http://localhost:8001/summarize/
```
- `GOOGLE_CLIENT_ID` est **obligatoire** : sans lui, le backend refuse de démarrer.
- Il faut toujours définir `JWT_SECRET`. Les valeurs de secours dans le code sont **différentes** entre `auth.module.ts` et `jwt.strategy.ts` (voir § 8).

### 4.4 Lancer
```powershell
cd backend
npm install
npx prisma generate
npx prisma db push
npm run start:dev
```
C'est prêt quand on voit `Nest application successfully started`. Test : http://localhost:3000/health doit afficher `{"ok":true}`.

---

## 5. Frontend web — port 8100

```powershell
cd Frontend
npm install            # en cas d'erreur ERESOLVE : npm install --legacy-peer-deps
npm start -- --port 8100
```
Ouvrir http://localhost:8100 dans Chrome.

- **F12 → Console** : voir les erreurs. **Ctrl + Shift + M** : afficher la page à la taille d'un téléphone.
- Le **design web et le design mobile sont volontairement différents** : classe `native-app` ajoutée au `<body>` dans `app.component.ts`, conditions `*ngIf="isNative"` dans les pages. Ce n'est pas un bug.
- Sur le web, si une langue est choisie, le micro utilise la **reconnaissance vocale de Chrome** (`SpeechRecognition`) et **pas Whisper**. Whisper n'est utilisé qu'en mode **Auto**. Sur mobile, c'est **toujours Whisper**.

---

## 6. Application Android (APK)

### 6.1 Adresse du PC
Le téléphone doit joindre le backend du PC. L'adresse est écrite dans :
- `Frontend/src/environments/environment.ts`
- `Frontend/src/environments/environment.prod.ts`
- `Frontend/android/app/src/main/res/xml/network_security_config.xml`

Remplacer l'IP par l'**adresse IPv4 Wi-Fi** du PC (`ipconfig`, section « Carte réseau sans fil Wi-Fi »).
> Les adresses `192.168.56.x` (VirtualBox) et `192.168.64.x` (Hyper-V) sont des cartes virtuelles : le téléphone ne peut pas les joindre.

### 6.2 Pare-feu Windows (PowerShell administrateur)
```powershell
Get-NetFirewallRule | Where-Object { $_.DisplayName -like "*node*" -and $_.Action -eq "Block" } | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "Recapify 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any
```
**Test :** depuis Chrome sur le téléphone, `http://<IP_DU_PC>:3000/health` doit afficher `{"ok":true}`.

**Alternative par câble USB**, si le Wi-Fi isole les appareils : `adb reverse tcp:3000 tcp:3000`, puis mettre `http://localhost:3000` dans `lanApiUrl` et `nativeApiUrl`. Le tunnel est à refaire à chaque branchement.

### 6.3 Compiler et installer
```powershell
cd Frontend
npm run build
npx cap sync android
npx cap open android
```
Dans Android Studio : attendre la fin de **Gradle sync**, choisir le téléphone, puis cliquer sur **▶ Run**.
> ⚠️ Ne **pas** accepter « Start AGP Upgrade Assistant » : la mise à jour du plugin Gradle peut casser la compilation.

Côté téléphone : activer les **Options pour les développeurs** (7 appuis sur « Numéro de build »), puis le **Débogage USB**. Sur Infinix/Xiaomi/Oppo, activer aussi **Installer via USB**.

**À refaire après chaque modification du code frontend :** `npm run build` → `npx cap sync android` → ▶ Run.

### 6.4 Déboguer l'application sur le téléphone
Téléphone branché en USB, ouvrir **`chrome://inspect`** dans Chrome sur le PC, puis cliquer sur **inspect** sous « WebView in io.ionic.starter ». On obtient la Console et le Network de l'application qui tourne sur le téléphone.

---

## 7. Bugs corrigés

### 7.1 L'enregistrement vocal sur mobile n'envoyait aucun fichier
- **Symptôme :** sur l'APK, « Start recording » ne donnait aucun texte. Le backend affichait `ERROR [AIController] No file provided`.
- **Cause :** le projet active **CapacitorHttp** (`capacitor.config.ts`). Sur Android, les requêtes passent par du code Java natif. Dans `CapacitorHttpUrlConnection.setRequestBody()`, Capacitor **n'écrit aucun corps de requête si l'en-tête `Content-Type` est absent** :
  ```java
  if (contentType == null || contentType.isEmpty()) return;
  ```
  Or, avec un `FormData`, Angular ne met jamais de `Content-Type` (dans un navigateur, c'est le navigateur qui l'ajoute). Le fichier audio partait donc **vide**.
- **Correction :**
  - nouveau fichier `Frontend/src/app/core/multipart.ts` : la fonction `multipartHeaders()` ajoute `Content-Type: multipart/form-data; boundary=...` **uniquement sur mobile**. Le code natif réutilise cette *boundary* pour construire le corps. Rien ne change sur le web.
  - utilisée aux 3 endroits qui envoient de l'audio : `acceuil-user/acceuil-user.page.ts`, `meeting/meeting.page.ts`, `meeting-guest/meeting-guest.page.ts`.

### 7.2 Les messages (toasts) ne s'affichaient pas
- **Symptôme :** Sign Up recevait une erreur 400 (« Email already in use »), mais l'application restait muette, comme bloquée.
- **Cause :** l'application démarre avec la version **standalone** d'Ionic (`provideIonicAngular` importé de `@ionic/angular/standalone` dans `main.ts`), alors que `NotificationService` importait `ToastController` de **`@ionic/angular`**. Avec la version standalone, le composant `<ion-toast>` n'est chargé que s'il est importé depuis `@ionic/angular/standalone`. `toast.present()` attendait donc un composant jamais défini.
- **Correction :** `Frontend/src/app/shared/notification.service.ts` importe maintenant `ToastController` depuis `@ionic/angular/standalone`.

### 7.3 Le tunisien était réécrit en arabe standard
- **Symptôme :** une phrase en derja (« نحب… ») devenait de l'arabe standard (« أريد أن أقوم… »), et les mots français étaient écrits en lettres arabes (« informatique » → « انفالماتيك »).
- **Cause :** dans `ai-server/main.py`, `TRANSCRIPTION_PROMPTS["ar"]` était une **consigne** en arabe standard. Or Whisper ne lit pas `initial_prompt` comme une consigne : il le prend comme **le texte qui précède l'audio** et imite son style.
- **Correction :** le prompt arabe est maintenant un **exemple de derja tunisienne** avec des mots français en lettres latines. ⚠️ Il n'est utilisé que si la langue **« العربية / التونسي »** est choisie dans l'application (pas en mode Auto).

### 7.4 Qualité de transcription : passage à Whisper « turbo »
- **Symptôme :** erreurs sur les petits mots et les mots rares (« j'ai 25 ans » → « je 25 ans », « handballeur » → « randeboleur », « IIT » → « unité »).
- **Cause :** le modèle `small` (environ 240 millions de paramètres) est trop limité.
- **Correction :** dans `ai-server/main.py`, le modèle par défaut est maintenant `turbo`. On peut toujours le changer avec la variable `WHISPER_MODEL`.
- Pour le tunisien, un modèle spécialisé existe sur Hugging Face (**FarukSTT**, un Whisper large-v3 ré-entraîné sur la derja). Il demanderait une modification de `main.py` (chargement via `transformers`) et il est lent sur CPU. Non intégré pour l'instant.

### 7.5 Dépendances Python manquantes
`ai-server/requirements.txt` ne listait pas trois paquets pourtant indispensables. Ils ont été ajoutés :
- `python-multipart` : sans lui, FastAPI refuse de démarrer à cause de la route `/transcribe/`, qui reçoit des fichiers,
- `imageio-ffmpeg` : importé par `file.py`,
- `openai-whisper>=20240930` : version minimale pour le modèle `turbo`.

---

## 8. Bugs connus, pas encore corrigés

| Bug | Où | Conséquence |
|---|---|---|
| Mélange `@ionic/angular` / `@ionic/angular/standalone` ailleurs | `view.page.ts`, `history.page.ts`, `meeting.page.ts`, `popover-menu.component.ts`… | Certains toasts, alertes ou popovers peuvent ne pas s'afficher (même cause que § 7.2). |
| `case 'save':` en double | `view.page.ts` (lignes ~282 et ~291) | Le second bloc ne s'exécute jamais. |
| Aucun *timeout* sur les requêtes HTTP | `auth.service.ts`, pages d'envoi audio | Si le serveur ne répond pas, l'application reste bloquée sans message. |
| Secrets JWT de secours différents | `auth.module.ts` (`fallback_secret`) / `jwt.strategy.ts` (`your_secret_key`) | Si `JWT_SECRET` manque, les tokens créés ne sont pas reconnus. |
| L'e-mail n'est jamais vérifié à l'inscription | `auth.service.ts` (`emailVerified: true`) | La vérification d'e-mail est contournée. |
| Nom de fichier temporaire fixe | `ai-server/main.py` (`temp_uploaded{ext}`) | Deux transcriptions simultanées s'écrasent. |
| `/transcribe/` renvoie 200 en cas d'erreur | `ai-server/main.py` | Les erreurs ne sont pas détectées comme telles. |
| Contrôleurs et services déclarés deux fois | `backend/src/app.module.ts` | Routes enregistrées en double, Prisma connecté 4 fois. |
| WebSocket des réunions sans contrôle d'accès | `meeting.gateway.ts` | Connaître le `meetingId` suffit pour rejoindre la salle. |
| Chemin ffmpeg écrit en dur | `backend/src/ai/ai.service.ts` (`C:\ffmpeg\bin`) | Ne fonctionne que sous Windows avec ce chemin. |

---

## 9. Dépannage rapide

| Message / symptôme | Cause | Solution |
|---|---|---|
| `Le jeton « && » n'est pas un séparateur…` | PowerShell 5 | Taper les commandes une par une. |
| `ModuleNotFoundError: imageio_ffmpeg` / `python-multipart` | Dépendance manquante | `pip install -r requirements.txt` (déjà corrigé). |
| `ffmpeg n'est pas reconnu` | ffmpeg absent du PATH | § 2, puis rouvrir PowerShell. |
| `ERR_REQUIRE_ESM ... franc-min` | Node 20 | Installer Node 22 LTS. |
| `Cannot read properties of undefined (reading 'prototype')` (SlowBuffer) | Node 25/26 | Installer Node 22 LTS. |
| `MongooseServerSelectionError ... whitelisted` | IP non autorisée sur Atlas | Network Access → `0.0.0.0/0`. |
| `535 Username and Password not accepted` | Mauvais identifiants Gmail | Mot de passe d'application (§ 4.2). |
| Site inaccessible depuis le téléphone | Backend arrêté, pare-feu ou isolation Wi-Fi | Tester `/health` sur le PC puis sur le téléphone, § 6.2. |
| Le bouton reste sans réaction dans l'APK | Requête sans réponse ou erreur non affichée | `chrome://inspect` → Console / Network. |

---

## 10. Ce qu'il ne faut pas envoyer sur Git
- `backend/.env` : identifiants MongoDB et Gmail (déjà dans `.gitignore`).
- Les **adresses IP locales** dans `environment*.ts` et `network_security_config.xml` : chaque développeur met la sienne.
- Les fichiers modifiés automatiquement par `npm install` / `npx cap sync` (`package-lock.json`, `capacitor.build.gradle`, `capacitor.settings.gradle`), sauf si une dépendance a volontairement changé.
