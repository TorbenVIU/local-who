# localWho

Chrome-Extension für macOS, die alle lokal laufenden Dev-Server (Next.js, Vite, Storybook, SPFx, Astro, Nuxt u.a.) im Side Panel auflistet: welches Repo auf welchem Port läuft, auf welchem Branch, seit wann, mit Screenshot-Vorschau und einem Stopp-Button.

Ein kleiner lokaler Helper (Node, Native Messaging) liefert Prozess- und Repo-Infos aus dem Betriebssystem. **Die Extension schickt nie einen HTTP-Request an einen Dev-Server**, auch nicht für Titel, Favicon oder Health-Checks. So lösen CMS-Apps (Storyblok, Sitecore) keine SSR- und Backend-Calls aus.

## Voraussetzungen

- macOS
- Google Chrome (stable)
- Node.js ≥ 22.18

## Installation

```bash
npm install
npm run build
npm run install-host
```

Danach die Extension laden:

1. `chrome://extensions` öffnen und oben rechts den **Entwicklermodus** einschalten.
2. **Entpackte Erweiterung laden** und den Ordner `extension/dist` wählen.
3. Auf das localWho-Icon in der Toolbar klicken. Das Side Panel öffnet sich.
4. Für Vorschaubilder im Panel auf **Erlauben** klicken (siehe [Berechtigungen](#berechtigungen)).

Die Extension-ID ist dank des Keys im Manifest fest (`ncdhchbbidbkkfoffmmliliidkgeaeho`). Nur diese ID darf mit dem Helper sprechen.

### Node-Pfad (nvm, fnm, volta)

Chrome startet den Helper ohne den `PATH` deiner Shell, z.B. wenn Chrome aus dem Dock kommt. `npm run install-host` schreibt deshalb den **absoluten Pfad** der Node-Version, mit der du es ausführst, in das Start-Script `helper/dist/localwho-host`.

- `nvm use` in einer Shell ändert nichts, der eingetragene Pfad bleibt gültig.
- Wird die eingetragene Version gelöscht (`nvm uninstall`), sucht das Start-Script die neueste nvm-, volta- oder Homebrew-Version. Findet es keine, zeigt das Panel «Der Helper wurde beendet».
- In diesem Fall, nach einem Wechsel der Node-Version oder nach dem Verschieben des Repos: `npm run install-host` erneut ausführen.

### Aktualisieren

```bash
git pull
npm install
npm run build
npm run install-host
```

Danach die Extension in `chrome://extensions` neu laden. Passen Helper und Extension nicht zusammen, zeigt das Panel einen Hinweis.

### Deinstallation

```bash
npm run uninstall-host
```

Das entfernt das Native-Messaging-Manifest aus `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/` und das Start-Script. Die Extension in `chrome://extensions` entfernen, damit sind auch alle Vorschaubilder gelöscht.

## Funktionen

- **Kachel pro Dev-Server:** Vorschau, Name (Repo-Ordner, bei Monorepos mit Package) und Port, aufsteigend nach Port sortiert. Oben rechts lässt sich auf eine Liste mit Mini-Vorschau umschalten, die noch mehr Server auf eine Seite bringt.
- **Öffnen:** Button oder Klick auf die Vorschau. Fokussiert einen bestehenden Tab mit diesem Port oder öffnet einen neuen.
- **Menü** (`⋯` oder Rechtsklick auf die Kachel): Branch, Framework, Adresse, «läuft seit», Prozess, Ordner, Remote, zuletzt gesehener Tab-Titel, dazu die Aktionen.
- **URL kopieren** und **Ordner öffnen** (Editor in den Einstellungen wählbar, Fallback Finder).
- **Stoppen:** zeigt vorher alle Prozesse, die beendet werden, z.B. `npm run dev` → `sh -c …` → `node`. Das Terminal bleibt offen.
- **Vorschaubilder:** Screenshot des sichtbaren Tabs, wenn du die App selbst geöffnet hast.
- **Einstellungen** (Zahnrad): Port-Bereiche, Abfrage-Intervall, Vorschauen, Aufbewahrung, Cache-Grösse und Cache leeren.

Standardmässig überwachte Ports: `3000-3099, 4173-4180, 4321, 5173-5199, 6006-6010`.

## So funktioniert es

```
┌────────────────────────┐   Native Messaging    ┌──────────────────────────┐
│ Chrome Extension (MV3) │ ◄──── stdin/stdout ──► │ Helper (Node, macOS)     │
│  Side Panel (Preact)   │                        │  lsof/ps: Ports, PIDs    │
│  Service Worker        │                        │  .git, package.json      │
│  IndexedDB (Vorschau)  │                        │  Prozessbaum beenden     │
└────────────────────────┘                        └──────────────────────────┘
```

- **Kein localhost-HTTP-Server:** Den könnte jede Webseite per `fetch` erreichen. Native Messaging startet Chrome selbst, und nur die eingetragene Extension-ID darf den Helper ansprechen.
- **Ports:** `lsof` liefert die TCP-Listener des eigenen Benutzers auf `127.0.0.1`, `::1`, `0.0.0.0` und `::`. Lauschen zwei Prozesse auf demselben Port (einer IPv4, einer IPv6), erscheinen beide Karten, aber keine Vorschau.
- **Repo:** vom Arbeitsverzeichnis des Prozesses aufwärts bis `.git` (auch Worktrees und Submodules). Branch und Remote werden direkt aus `.git` gelesen. Als Name dient der Ordnername, weil Remote-Namen oft generisch sind (`frontend`).
- **Framework:** aus der Kommandozeile, sonst aus den Dependencies. Ein konkretes Tool in der Kommandozeile (webpack, craco …) geht vor.
- **HTTPS-Erkennung:** ein TLS-Handshake, der sofort wieder geschlossen wird. Ein HTTP-Request wird nicht gesendet.
- **Stoppen:** Vom lauschenden Prozess geht es aufwärts, solange der Elternprozess ein Paketmanager oder eine Runtime im selben Repo ist. Ein `sh -c` von npm wird übersprungen, interaktive Shells, Terminals und Editoren nie. Der Helper beendet nur PIDs aus dem letzten Scan und prüft vor dem Signal die Startzeit. Ablauf: SIGTERM, nach 5 s SIGKILL.
- **Vorschaubilder:** 2 s nach dem Laden bzw. beim Wechsel auf den Tab, höchstens alle 5 Minuten pro App. Auf 480 px verkleinert, WebP, ca. 20–50 KB. Zugeordnet nach Repo + Package + Dienst (Framework bzw. Tool) statt Port, das Bild bleibt also beim Portwechsel erhalten, und Storybook und App aus demselben Package bekommen je ihr eigenes. Ein Bild pro App, maximal 50, gelöscht nach 30 Tagen ohne Sichtung. Bilder verlassen den Rechner nie. SPFx bekommt keine Vorschau, weil der Workbench auf SharePoint läuft.

## Berechtigungen

| Berechtigung              | Wofür                                                                                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nativeMessaging`         | Verbindung zum Helper                                                                                                                                                                                                                           |
| `sidePanel`               | Side Panel                                                                                                                                                                                                                                      |
| `storage`                 | Einstellungen, letzter Scan für den Service Worker                                                                                                                                                                                              |
| `alarms`                  | tägliche Bereinigung der Vorschaubilder                                                                                                                                                                                                         |
| `favicon`                 | Favicon aus Chromes eigenem Cache, ohne Request an den Dev-Server                                                                                                                                                                               |
| `localhost` / `127.0.0.1` | URLs der localhost-Tabs lesen (für «Öffnen» und Vorschauen)                                                                                                                                                                                     |
| `<all_urls>` (optional)   | nur für Vorschaubilder: `captureVisibleTab` verlangt `<all_urls>` oder `activeTab`, Host-Permissions für localhost reichen nicht. Wird erst abgefragt, wenn du Vorschauen aktivierst. Fotografiert werden nur localhost-Tabs überwachter Ports. |

## Entwicklung

```bash
npm run mock           # Panel mit Testdaten im normalen Browser-Tab, mit Hot Reload
npm run dev            # Extension im Watch-Modus bauen
npm test               # Unit- und Integrationstests (node:test)
npm run type           # TypeScript
npm run lint           # ESLint
npm run format:check   # Prettier
```

### Panel mit Testdaten (Mock-Modus)

`npm run mock` startet Vite auf <http://localhost:4400/mock/>. Das Panel läuft dort in einem gewöhnlichen Tab, ohne Extension und ohne Helper. Ein Ersatz für die `chrome`-APIs liefert Testdaten (13 Server mit erfundenen Vorschaubildern), Stoppen und Vorschau-Aktualisieren funktionieren simuliert. Änderungen an Komponenten und CSS erscheinen sofort.

In der Leiste oben:

- **Szenario:** wenige oder viele Server, leere Liste, langsamer Helper, Helper fehlt, falsche Extension-ID, Absturz, veraltete Version, Scan-Fehler.
- **Theme** hell oder dunkel, unabhängig vom System.
- **Vorschau-Berechtigung** und **Vorschaubilder** an oder aus.
- **Breite** des Panels: Presets oder am Rand ziehen.

Was in Chrome passieren würde (Tab öffnen, Ordner öffnen, Prozesse stoppen), steht rechts im Aktionen-Log. Die Panel-Einstellungen bleiben im `localStorage` des Mock-Tabs, «Einstellungen zurücksetzen» löscht sie.

### In Chrome entwickeln

`npm run dev` baut bei jeder Änderung neu nach `extension/dist`. Für Änderungen am Panel genügt es, das Side Panel zu schliessen und wieder zu öffnen. Service Worker und Manifest brauchen «Neu laden» in `chrome://extensions`.

### Helper ohne Chrome

Der Helper lässt sich ohne Chrome nutzen:

```bash
npm run build -w helper
node helper/dist/localwho-host.mjs --scan                  # Standard-Ports
node helper/dist/localwho-host.mjs --scan --ranges 3000-3099
node helper/dist/localwho-host.mjs --kill-plan 3000        # zeigt, was gestoppt würde
node helper/dist/localwho-host.mjs --kill 3000 --yes       # stoppt wirklich
```

Struktur:

```
shared/     Protokoll-Typen, Port-Bereiche, App-Schlüssel (von beiden Seiten genutzt)
helper/     Native Messaging Host, Install-Script (esbuild-Bundle, keine Runtime-Dependencies)
extension/  MV3-Extension: Side Panel (Preact), Service Worker, Vite-Build
scripts/    Icon-Generator
```

Die Extension-Icons entstehen mit `node scripts/generate-icons.mjs`.
