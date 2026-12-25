# Persistenz-Log

## 2026-12-25 — Release #244 deployt, Auto-Reboot #246 aktiv

* **Update**: `STATE.md` (zwei neue Einträge: Release #244, Auto-Reboot #246;
  Status-Datum auf 2026-12-25), `HANDOFF.md` (neuer Stand-Block ganz oben,
  #246-Verifikation als offener Punkt).
* **Reason**: `dev` (57 Commits, 2 Migrationen) per PR #247 nach `master`
  gemergt (Merge-Commit `a14e308`) und per `production-deploy.yml` Run
  `51758297203` auf Prod deployt (Release `a14e3082…`, 51 s, Health 200,
  10 Migrationen, 0 offen, Zählwerte unverändert). Zusätzlich auf
  `catchlogx-server` den automatischen Reboot nach `unattended-upgrades` auf
  nachts 03:30 UTC gestellt (Bordmittel, Backup der apt-Config unter `/root`).
* **Verifikation**: CI auf `master` `51758167185` grün; Prod-Check: `current`
  → `a14e3082…`, App 3001/80/141.244.222.191 je 200, `UserRoles` = `{ADMIN,
  VIEWER}`, beide Unique-Indizes da, BOKU-Runner online; Dev 200 und
  unverändert auf `2cee13b`. `apt-config dump` zeigt die drei Reboot-Settings.

## 2026-12-14 — #242 und #243 umgesetzt: /issue projektlokal, merge-to-master (#242, #243)

* **Update**: `STATE.md` (neuer Eintrag „OpenCode-Tooling projektlokal",
  Status-Datum auf 2026-12-14), `HANDOFF.md` (neuer Stand-Block: Merge-Backlog
  als nächster Einsatz des neuen Skills, `npm ci`-Hinweis für diesen Host).
* **Reason**: Die `/issue`-Pipeline (drei Agents, Skill + State-Skript,
  Command) ist jetzt Bestandteil des Repos (#242) und läuft damit auf jedem
  Clone inkl. Dev-VPS. Neu gebaut ist der Skill **merge-to-master** (#243),
  der Dev→Master-Merge und den interim, dispatch-only Prod-Deploy
  (`production-deploy.yml`) in sechs Phasen mit einer Owner-Green-Light-Runde
  begleitet; sobald #144 die Push-Trigger zurückbringt, kollabieren die
  Phasen 4–6.
* **Verifikation**: State-Skript aus dem Repo-Pfad (`tmpdir`, `init` →
  `NEW planning`, Re-Init → `RESUME planning`); merge-to-master live in der
  Session entdeckt; Trockenlauf der Phasen 1–2 (CI grün am Dev-Head
  `d3c3417`, Delta 49 Commits, Prod = master = `f98b9f2`, 2 Migrationen);
  Lint 0 Fehler, Typecheck, 464 Tests grün; Pre-Push-Hook erzwang den
  Testlauf. Stolperstelle: lokaler Klon auf TS 5.9.2 statt Lockfile-6.0.3 —
  `npm ci` behob den falschen Typecheck-Fehler.
* **Commits**: `cf810f1` (#242), `7ce42ad` (#243), gepusht auf `dev`;
  Knowledge-Nachtrag `0e1f6d4`. Beide Issues noch im selben Zug geschlossen
  (Implementierung vollständig, Gate grün, keine Sub-Issues).

## 2026-12-11 — #103 und #173 geschlossen, #230 umgesetzt (#103, #173, #230)

* **Update**: `STATE.md` (drei neue Einträge, Stand 2026-12-11), `HANDOFF.md`
  (Aufgabe 23 korrigiert, neue Aufgabe 24: Alex' Frontend-Restposten),
  `PITFALLS.md` (react-hooks-Regel und `await`, `min-w-0`, `break-all` in
  Tabellen, lokale Klone von vor #129), `CONVENTIONS.md` (Seitenlayout mit
  Sidebar, 375-px-Check, Effects ohne synchrones setState, neue reine Helper),
  `ARCHITECTURE.md` (`Sidebar`, `lib/`-Überschrift, drei neue lib-Module),
  `HISTORY.md` (zwei überholte Einträge).
* **Reason**: Drilldown (#103) und Lint-Altlasten (#173) erledigt und
  geschlossen; Handy-Layout (#230) im Code fertig, Test auf einem echten Handy
  steht aus. Zwei Abweichungen beobachtet: Armins Strang ist zugewiesen, und
  `lib/` ist seit #97 nicht mehr server-only.
* **Verifikation**: CI-Run zu `f5addff` grün. Lint 0 Fehler, Typecheck, 464
  Tests. Jeder Zwischen-Commit (`640d1ff`, `2205ced`) einzeln im Worktree grün.
  Browser bei 375 px: alle 5 Seiten exakt 375 px breit. Rauchtest gegen
  `clx_smoke` (Demo-Seed). `okf-check` nicht verfügbar (liegt nur in
  `~/svn/georg`).

## 2026-12-01 — #174 geschlossen (#174)

* **Update**: `HANDOFF.md` (Aufgabe 21: #174 und #175 zu, TypeScript 7 bewusst
  zurückgestellt).
* **Reason**: Der #174-Rest ist gepusht und auf Dev deployt, alle
  Akzeptanzkriterien sind erfüllt.
* **Verifikation**: CI-Run 46638453125 grün (Node 24, 31 Testdateien),
  Deploy-Run 46638580979 grün (Release `4fd61f9`, Health-Check ok), Dev
  antwortet mit 200.

## 2026-12-01 — #174-Rest: lucide 1.x, eslint 10, TypeScript 6.0, Audit 0 Funde (#174)

* **Update**: `HANDOFF.md` (Aufgabe 21: #174-Rest umgesetzt, TypeScript 7 offen),
  `PITFALLS.md` (drei eslint-Plugin-Overrides, `typescript` auf `~6.0.3`),
  `STATE.md` (Audit-Bilanz 0 Funde).
* **Reason**: Die drei Majors aus #174 sind geprüft. eslint 10 und lucide 1.x
  ließen sich umsetzen, TypeScript 7 scheitert an typescript-eslint. Dazu kam am
  selben Tag ein critical-Advisory für cross-spawn.
* **Verifikation**: Plugin-Probe unter eslint 9 und 10 mit identischen Treffern
  (jetzt als Test `eslint.config.test.ts`, rot ohne `nextVitals`), dieselben
  130 Dateien und 12 Warnungen. Lucide-SVGs für 0.577 und 1.85 per
  react-dom/server verglichen: 20 von 25 gleich, 3 nur mit Alias-Klassen, 2
  leicht neu gezeichnet. TS 7 in einer Wegwerf-Kopie: tsc und build grün, Lint
  bricht ab. Gates: lint 0 Fehler, typecheck, 450 Tests, build, npm@10 ci ohne
  ERESOLVE, `npm audit` 0.

## 2026-11-30 — #175 geschlossen, #174 auf Dev deployt (#174, #175)

* **Update**: `HANDOFF.md` (Aufgabe 21 auf den gepushten Stand, #175 und #218
  zu), `PITFALLS.md` (Änderungen an `deploy-dev.yml` wirken erst nach dem Merge
  nach `master`).
* **Reason**: Der Deploy-Run zu `1341693` baute trotz der Umstellung noch auf
  Node 20, weil `workflow_run` die Workflow-Datei vom Default-Branch nimmt.
* **Verifikation**: CI-Run 46475818594 grün auf Node 24.22.3, Deploy-Run
  46476075833 grün (Release `1341693`, Health-Check ok, `npm ci` holt xlsx vom
  CDN), `https://catchlogx.graf.priv.at` antwortet mit 200.

## 2026-11-30 — Dependency-Upgrades #174 (Sicherheit) und #175 (Angleichung)

* **Update**: `DECISIONS.md` (neu: xlsx kommt vom SheetJS-CDN), `PITFALLS.md`
  (gezielte `overrides` für next-auth, exceljs und @prisma/config; npm 12 und
  `allow-remote`), `HANDOFF.md` (Aufgabe 21 auf den Reststand), `STATE.md`
  (Audit-Bilanz).
* **Reason**: xlsx 0.18.5 (CVE-2023-30533 im Upload-Lesepfad) und nodemailer 7
  waren high. Dependabot-PR #218 scheiterte am Prisma-6.19-Bytes-Typ, die CI lief
  auf dem EOL-Node 20. Beim Umsetzen kamen drei Befunde dazu, die nicht in #174
  standen: npm 12 verweigert URL-Abhängigkeiten, next-auth blockiert nodemailer 10
  per Peer, und Prisma 6.19.3 bringt neue highs über `@prisma/config` mit.
* **Verifikation**: 399 Tests, Typecheck, Lint (0 Fehler), `npm run build`,
  `npm ci` unter npm 10 und 12, `npm audit` 0 high. Datei-Smoke über 14
  Lieferungen vor/nach identisch, Reset-Mail über einen lokalen SMTP-Sink,
  App-Smoke auf einer Wegwerf-DB (Upload, Download, Duplikat, Template).

## 2026-11-16 — #194 und #182 gepusht und geschlossen (#194)

* **Update**: `HANDOFF.md` (#194-Absatz: Freigabe durch Georg am 2026-11-13,
  gepusht als `5d648ca`, Issue zu; offen bleibt nur der Mail-Beleg auf Dev).
* **Reason**: Der Absatz nannte die Freigabe noch als Voraussetzung für den Push.
* **Verifikation**: Push `f98b9f2..5d648ca`, Pre-Push-Gate grün (391 Tests).

## 2026-11-15 — Status-Spalte bei Imports entfernt (#225)

* **Update**: `STATE.md` (Eintrag zu #225).
* **Creation**: #225 (Admin-GUI: Status-Spalte bei Imports entfernen, Label
  `diplomarbeit`).
* **Reason**: Die Spalte zeigte immer denselben hart verdrahteten Badge
  „Active"; `model Imports` hat kein Status-Feld (mit `UploadStates` fiel der
  letzte Rest der Review-Statemachine in #202). Kein Code-Pfad konnte je etwas
  anderes setzen — die Spalte war irreführend.
* **Verifikation**: Lint 0 Fehler / 12 vorbestehende Warnungen, Typecheck,
  382 Tests grün; kein Unit-Test möglich (Client-Komponente, kein jsdom).
  Issue #225 geschlossen.

## 2026-11-15 — Docker-Reste auf beiden Hosts abgeräumt (#220)

* **Update**: `PITFALLS.md` (Compose-Guard-, `docker0`- und `clx-web`-Einträge
  ersetzt; Dev-Fallback-Container, `~/dev-stack/.env` und der 5432-Clash
  korrigiert; apt-Blacklist auf `claw`/SearXNG umgeschrieben; neue Messung zur
  `wait-online`-Unit), `ARCHITECTURE.md` (Prod ohne Runtime, Dev-Rootless-Store
  weg, Secret-Pfad, Dateitabelle), `STATE.md` (Prod-/Dev-Blöcke,
  unattended-upgrades, MinIO-Volume), `DECISIONS.md` (neue Entscheidung
  2026-11-15; drei ältere Einträge als überholt markiert), `HANDOFF.md`
  (Aufgabe 11 und 16c erledigt, neue Aufgabe 22), `deploy/prod/README.md`,
  `deploy/prod/postgres/README.md` (Rollback = Restore, Fenster als historisch
  markiert), `.github/workflows/production-deploy.yml` (Kommentare),
  `.github/dependabot.yml` (Kommentar). **Gelöscht**: `docker-compose.prod.yml`.
* **Creation**: keine.
* **Reason**: Kein Pfad nutzt Docker mehr; der dokumentierte Rückfallweg
  (Volume mit dem Pre-Cutover-Stand) war durch das Nachtarchiv überholt, und
  die Vorbedingung „grüne Monatsprobe" war erfüllt (2026-11-01 `ok`, plus
  Probe gegen den Post-Cutover-Satz am 2026-11-15).
* **Verifikation**: Prod nach Reboot App 200 / nginx 200 / Cluster aktiv /
  128 594 Fänge / 9 Imports / 12 Blobs / `NRestarts=0` / Runner aktiv, kein
  `docker`-Binary, keine Bridge, leeres nft-Regelset, 6,2 GB frei; Dev-App 200,
  SearXNG-Container unverändert `Up` (`:8888` → 200), `clx_readonly`-Login über
  TCP grün (SELECT ok, DDL `permission denied`). Offsite vorher: Hand-Satz
  `cutover-20261018T085752Z` (48 399 960 B) auf `claw`, sha256 geprüft.
  **Nebenbefund und mitgefixt**: `catchlogx-backup status` starb an
  `36291: command not found`, weil `OFFSITE_KNOCK_PORTS` in
  `/etc/catchlogx-backup.env` unquoted stand und `backup.sh` die Datei für
  Handläufe sourced (systemd toleriert das, bash nicht) — auf dem Host gequotet,
  Beispiel + README nachgezogen, echter Lauf grün (19M/104 Einträge, Offsite
  19 110 143 B, 8 s).

## 2026-11-15 — Arten-Admin: Importe je Art, Index auf `FishCatch.speciesId` (#224)

* **Update**: `STATE.md` (Eintrag zu #224: Aufklappzeile, lazy API, Query-Form,
  Index, Gate), `PITFALLS.md` (neuer Eintrag: `gh run list` zeigt bei
  `workflow_run`-Runs den Default-Branch, nicht den auslösenden Commit),
  `HISTORY.md` (der #221-Eintrag aus `HANDOFF.md` als widerlegt archiviert),
  `HANDOFF.md` (Aufgabe 19 entfernt, 20 → 19).
* **Creation**: #224 (Catches-Zahl öffnet die Importe der Art mit Importeur).
* **Reason**: Die Fangzahl war toter Text; die Herkunft (Fischfang → Sampling →
  Import → User) lag bereits vollständig im Schema. Beim Deploy-Nachweis zeigte
  sich, dass die #221-Beobachtung ein Artefakt der `gh run list`-Metadaten war —
  der Deploy-Lauf loggt den richtigen `DEPLOY_SHA` und `branches: [dev]` greift.
* **Verifikation**: 382 Tests grün (11 neu), Lint 0 Fehler / 12 vorbestehende
  Warnungen, Typecheck; Index-Guard in `lib/schemaIndexes.test.ts` rot ohne den
  Index. Beide Deploys grün (`824ff72`, `d4968d9`), Migration
  `20261115182236_fish_catch_species_id_index` angewendet, Health-Check 200,
  neue Route ohne Session 401. Issues #224 und #221 geschlossen.

## 2026-11-15 — „All Imports" und Namenskonvention Import vs. Upload (#223)

* **Update**: `CONVENTIONS.md` (neuer Abschnitt „Terminology" — Import =
  Domänenobjekt, Upload = Byte-Transport, Vorlage = Upload), `DOMAIN.md` und
  `ARCHITECTURE.md` („an import commits directly", Seiten-/Komponentenbeschreibung
  nachgezogen), `STATE.md` (Eintrag zu #223).
* **Creation**: #223 (Admin-GUI: Tab „All Imports", Spalte „Imported by",
  Namenskonvention).
* **Reason**: „Upload" und „Import" wurden gemischt verwendet (Sidebar „Upload"
  neben „My Imports", Seite „Upload Excel Files" neben „Importing…", Code
  `uploadService` vs. `importService`). Entscheidung: „Import" ist der Datensatz,
  „Upload" nur der Transport; die Spalte „Uploaded by" im Admin-Tab hieß falsch.
* **Verifikation**: Lint 0 Fehler / 12 vorbestehende Warnungen, Typecheck,
  370 Tests grün; Komponenten ohne jsdom nicht testbar (Commit-Message).
  Issue #223 geschlossen.

## 2026-11-15 — Backlog-Triage: 27 Issues geschlossen, Doku-Drift nachgezogen (#222)

* **Update**: `STATE.md` (zwei Aussagen „`QUERY_DATABASE_URL` fehlt auf Prod"
  korrigiert — seit dem Cutover gesetzt), `DECISIONS.md` (Adoption 2026-10-18 als
  überholt markiert; neue Entscheidung „Artenpflege im Admin-GUI,
  `species.json` nur Bootstrap"), `DOMAIN.md` (`Imports` statt
  `Uploads`-State-Machine, Rollen `USER`/`ADMIN`/`SUPER_ADMIN`, Import- und
  Artenregeln, Runner „läuft" statt „geplant"), `HANDOFF.md` (Triage-Block,
  Checkboxen 7/9/10/18 auf erledigt, Items 11/16c auf #220, Item 19 auf #221).
* **Creation**: #221 (`deploy-dev.yml` deployt auch auf `master`), #219
  (inhaltliche Duplikaterkennung beim Upload), #220 (Docker-Reste auf dem
  Prod-Host), #222 (dieses Triage-Issue).
* **Reason**: 54 offene Issues waren über Wochen gewachsen; 27 waren erledigt
  oder durch #200/#202/#184 überholt. Jede Schließung hat einen Beleg-Kommentar
  (Commit, Datei:Zeile oder Nachfolger-Issue). Live-Befund dabei: Docker läuft
  auf dem Prod-Host noch (`29.9.3`, `enabled`+`active`, `clx-postgres` gestoppt,
  drei benannte plus vier anonyme Volumes) — Grundlage für #220 und für die
  Neubewertung von #159.
* **Verifikation**: `gh issue list` zeigt 31 offene Issues (27 Rest + 4 neue);
  keine Schließung mit offenen Sub-Issues (#132 vor #88 geschlossen; #204 und
  #183 hatten nur geschlossene). Issue #222 geschlossen.

## 2026-11-15 (Nachtrag) — #174 Stufe 3 reisefertig entschieden

* **Update**: `HANDOFF.md` Aufgabe 21 — xlsx → CDN-Pin 0.20.3 (Variante A, Rückfall A′
  `vendor/`), nodemailer 7.0.13 → 10.5.0, exceljs bleibt gepinnt (optional `overrides`
  uuid ^11.1.1), eslint 10 / typescript 7 / lucide 1.x separat.
* **Reason**: Das Advisory CVE-2023-30533 (CVSS 7.8) trifft genau unseren Lesepfad
  (`XLSX.read` auf Nutzer-Uploads); 0.20.3 ist die aktuelle CDN-Version und von der
  Prod-Maschine erreichbar (200, 61 ms). Paket-Bilanz als Nebenargument: xlsx 9 Pakete,
  exceljs 102 (80 exklusiv) — der Aufräum-Kandidat wäre exceljs, nicht xlsx.
* **Verifikation**: Entscheidung samt Zahlen im Kommentar von #174; Umsetzung offen.

## 2026-11-15 — Dependabot konfiguriert, 42 stale Alerts geschlossen (#109)

* **Creation**: `.github/dependabot.yml` — npm + docker, wöchentlich (Mo 06:00
  Wien), `target-branch: dev`, Minor/Patch gebündelt, Majors ignoriert,
  `exceljs`/`xlsx` ausgenommen.
* **Update**: `STATE.md` (Dependabot-Posten von „Pending" nach „Completed"),
  `HANDOFF.md` (Aufgabe 21 entfällt), `DECISIONS.md` (Entscheidung 2026-11-15),
  `ARCHITECTURE.md` (Abschnitt Dependency-Pflege), `package-lock.json`
  (`@typescript-eslint` 8.72.1 → 8.72.2, dev-only).
* **Reason**: Es gab keine Dependabot-Konfiguration — der Scanner meldete 42
  Alerts, ohne je einen PR zu öffnen. Alle 42 waren stale (26 × `next` gegen
  `<= 15.5.27` bei installiertem 16.4.3 usw.), einzeln per node-semver gegen das
  Lockfile geprüft und mit Grund `inaccurate` dismissed.
* **Verifikation**: GitHubs Schema-Check für `dependabot.yml` grün; Alerts
  **0 offen / 42 dismissed**; `npm audit` 13 (0 critical, 4 high → #174);
  Gate: lint 0 Fehler, typecheck, 370 Tests.

## 2026-11-15 — Release, Post-Cutover-Backup repariert, Dev-Reseed (#204)

* **Update**: `HANDOFF.md` (neuer Stand-Block; vier überholte Aussagen korrigiert:
  Dev-Startzustand für Phase 1b, „dev-restore scheitert an jedem Prod-Archiv",
  doppeltes „Nächster Schritt: Phase 1b", `QUERY_DATABASE_URL` als offen),
  `STATE.md` (Stand-Block + Relativierung des #212-Bullets), `PITFALLS.md`
  (gelöschte Tabelle = kein Backup).
* **Creation**: `deploy/prod/backup/backup.sh` zählt `Imports` statt `Uploads`
  (#216); README-Zeile nachgezogen.
* **Reason**: Der erste Backup-Lauf nach dem Cutover starb nach 2 s an der
  gedroppten Tabelle `Uploads` — Produktion war seit dem Cutover ohne Backup,
  der 02:30-Timer wäre genauso gescheitert. Nachweis ist der reale Lauf
  (`Result=success`, 13 s, Offsite-Upload 19 110 104 Bytes).
* **Verifikation**: Prod-Deploy `9eefb21` grün (Health 200, 0 offene
  Migrationen); Backup-Satz `20261115T124937Z` gegen `sha256sum -c` auf `claw`
  geprüft; Dev-Reseed `EXIT=0`, Zählwerte identisch, `clx_readonly` auf vier
  Tabellen, `clx_prev` weg, App 200; Restore-Probe auf Prod (`catchlogx-backup
  probe`) grün in 1 s; `okf-check` 8 Concepts, nur die bekannten Host-Tag-Warnungen.
* **Offen (HANDOFF 19/20)**: `deploy-dev.yml` feuert auch auf `master`-Pushes
  (Run 43716280746, `head_branch: master` trotz `branches: [dev]`);
  `P2010`/`42601` aus der SQL-Seite im Prod-Journal (11:45 UTC) ohne bekannte
  Herkunft.

## 2026-11-14 — Fischarten-Verwaltung im Admin-Panel (#201) und schnelleres Lint-Gate (#195)

* **Creation**: `services/fishSpeciesService.ts`, `app/api/admin/fish-species/`
  (GET/POST, PATCH/DELETE), `lib/fish-species-client.ts`,
  `components/AdminFishSpeciesManager.tsx` — Arten anlegen, umbenennen,
  löschen; Löschen wird bei vorhandenen Fängen mit 409 und Fangzahl
  abgelehnt. `lib/fish-species-client.ts` heißt bewusst **nicht**
  `lib/fish-species.ts`: das kollidiert auf macOS/Windows mit
  `lib/fishSpecies.ts` (#183).
* **Update**: `prisma/schema.prisma` (`FishCatch.species` explizit
  `onDelete: Restrict`, nachgewiesen migrationsfrei per `prisma migrate diff`),
  `ARCHITECTURE.md` (Komponente/Service/Client ergänzt), `STATE.md`,
  `HANDOFF.md` (#201 erledigt, #202 als nächster Schritt), `DECISIONS.md`
  (harte Löschung ohne Tombstone), `eslint.config.mjs` + `package.json`
  (`.claude/**` ignoriert, `--cache`).
* **Reason**: Die strittigen Artnamen (id 44, 85, Rutilus-Dublette) müssen vor
  dem Cutover eingeloggt in der App geklärt werden, nicht per
  Excel-Roundtrip. Server-seitig normalisiert `cleanSpeciesName` zusätzlich
  U+00A0, damit ein direkter API-Aufruf die Near-Duplikate aus #80 nicht neu
  anlegen kann.
* **Verifikation**: 25 Dateien / 346 Tests, Lint 0 Fehler / 12 Warnungen,
  Typecheck sauber; `prisma migrate diff` → „This is an empty migration.",
  `prisma generate` grün. Lint-Gate: 6,29 s kalt, 1,75 s warm (vorher ~16 s).
  **Offen:** die React-Komponente hat keinen Unit-Test (kein jsdom im
  Projekt) und wurde nicht im Browser durchgeklickt.

## 2026-11-14 — Cutover statt Migration, Epic #200 mit sechs Untersissues

* **Creation**: `deploy/prod/cutover/README.md` — Runbook-Gerüst mit
  Entscheidung, Input-Menge (13 Dateien / 183 855 Zeilen), Validierungsstand,
  Phase 0 (Blob-Export, read-only), Phase 1 (Dev-Trockenlauf), Phase 2
  (Prod-Fenster), Verifikation, Rollback, Ankündigung. Unverifizierte Schritte
  sind als `TODO (#204)` markiert.
* **Update**: `DECISIONS.md` (Cutover-Entscheidung, ids neu, M geparkt),
  `STATE.md` (Epic + Untersissues, beantwortete 38k-Lücke), `HANDOFF.md`
  (Reihenfolge der nächsten Schritte; P4/P5 aus #198 als ersetzt markiert).
* **Reason**: Die Prod-DB hat keine Herkunft (kein `importId`, kein
  `Imports`-Modell, kein Unique-Key auf `samplings`), deshalb ist ein
  Import-Löschen heute nicht möglich und ein Re-Import nicht wiederholbar.
  Neuaufbau statt Migration macht die Herkunft per Konstruktion wahr.
* **Verifikation**: Zahlen gegen die 19 Dateien im -data-Repo geprüft
  (Summe 426 251 Zeilen, `should_work` 13 = 183 855, M = 63 385, Legacy 5 =
  178 011); Validator-Lauf gegen `2026_M_final.xlsx` (1 638 ×
  `site_name` fehlt); Arten-Abgleich gegen `assets/species.json` (6 Strings,
  davon 3 NBSP/`(hybrid)`); PIT-Dublettenprüfung über alle 19 Dateien (0).
  Kein Code geändert, Gate nicht nötig.

## 2026-11-14 — GUI-Sprache: deutsche Reststrings entfernt (#199)

* **Update**: 24 deutsche Strings in sechs Dateien übersetzt (`app/api/query/route.ts`,
  `app/api/query/save/route.ts`, `components/SqlQueryComponent.tsx`,
  `components/MyUploadsPageComponent.tsx`, `components/MapComponent.tsx`,
  `app/api/admin/fetch-all/route.ts`), darunter der 403-Text, der der
  Forschungsgruppe die Whitelist erklärt, und das Spaltenlabel
  `"Ø Länge (mm)"` im Detail-Preset (→ `"Avg Length (mm)"`).
* **Reason**: `CONVENTIONS.md`/`AGENTS.md` sagen „UI text: English"; der
  Befund fiel beim Entwurf der Lösch-/Download-Dialoge für #184 auf
  (Observed-Drift-Regel: im selben Zug beheben oder festhalten).
* **Verifikation**: Umlaut-/Stichwort-Scan über `app/`, `components/`,
  `services/`, `lib/` leer; kein Test prüft die Strings; Gate grün.

## 2026-11-14 — Basisdaten-Cutover, Seed-Guard, `scripts/` nach Risikoklasse (#198)

* **Creation**: `lib/seedGuard.ts` + `lib/seedGuard.test.ts` (21 Tests:
  Entscheidungsmatrix, Ziel-Leser mit gemocktem Prisma, statischer Import-Check
  über `scripts/demo/`).
* **Update**: `scripts/` in `demo/`, `data/`, `prod/`, `ops/`; 15 Dateien per
  `git mv`, Referenzen in `package.json`, beiden Compose-Dateien, beiden
  Deploy-Workflows, `AGENTS.md`, `README.md`, `deploy/prod/postgres/README.md`
  und `docs/ai/*`. Fünf relative Importe hätten den Move nicht überlebt und
  stehen jetzt auf `@/*`; der tote `scripts/create-user.mjs`-Eintrag in
  `tsconfig.json` ist entfernt.
* **Update**: `docker-compose.yml` seedet nicht mehr; `npm run db:init` ist der
  Einstieg, der Demo-Seed einmal pro Datenbank.
* **Decision**: `DECISIONS.md` 2026-11-14 (Definition, mechanisches Kriterium,
  Cutover-Daten, Grenze des Guards, Befund zum Excel-Archiv); `PITFALLS.md`
  mit den vier Fallen (Dev ist Prod-Klon, Compose seedet nicht mehr, Guard
  erkennt Prod nicht, `wipe-fish` scheitert an `ON DELETE RESTRICT`).
* **Verifikation**: Wegwerf-Postgres (`:5433`) — `db:init` grün, zweiter Seed
  Exit 1, `wipe-fish` ohne/mit falscher Freigabe Exit 1 und mit `think/clx`
  grün, `wipe-and-seed` wischt und seedet. Pre-Push-Gate grün (23 Dateien,
  302 Tests).

## 2026-11-14 — docs/ai als OKF-v0.2-Bundle (#196)

* **Migration**: alle acht Konzeptdateien mit dem OKF-Envelope versehen
  (`type`, `title`, `description`, `tags`, `generated`, `status`); Body
  unverändert. Kein `verified` — eine Migration ist keine Verifikation.
* **Creation**: [index.md](index.md) als Einstiegspunkt, [log.md](log.md) als
  Chronik.
* **Update**: `.opencode/skills/knowledge-persistence/` von
  `opencode-helpers@547b70f` (2026-10-31) auf `b32d0f2` (2026-11-11) gehoben:
  `SKILL.md` 227 → 486 Zeilen, `FILE-TEMPLATES.md` 194 → 615, `OKF-SPEC.md`
  (774 Zeilen) neu. Die vendored Kopie war die einzige OKF-freie Stelle im
  Repo — sie enthielt keinen Treffer für „OKF", während der globale Symlink
  längst die OKF-Version lieferte.
* **Verifikation**: jede Datei beginnt mit einem parsebaren Frontmatter-Block
  mit nicht-leerem `type`; `index.md` trägt `okf_version: "0.2"`.
