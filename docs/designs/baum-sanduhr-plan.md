# Umsetzungsplan 0.5.0 – Baum-Ansicht (Sanduhr)

> **Überholt.** Dieser Plan beschreibt den ersten Stand mit Mitte-Wechsel per Klick. Umgesetzt ist danach
> „Aufklappen statt Mitte-Wechsel“ (`docs/designs/baum-aufklappen-plan.md`, Entscheidungen E1–E7 und D14–D16) mit dem
> Nachtrag E8–E10 (Stern, „Nach Hause“, Kopf-Links) in `docs/designs/baum-sanduhr.md`.

Spec: `docs/designs/baum-sanduhr.md` (freigegeben, Eng-Review D1–D12 eingearbeitet). Bei Widerspruch gilt die Spec.
Wireframe (nur Anordnung, „▲ mehr“ entfällt): `~/.gstack/projects/patjun-ahnen-schaufenster/patrick-main-sketch-20261213-113657.html`

## Global Constraints

- webtrees 2.2, PHP 8.3+, Namespace `Jungbluth\AhnenSchaufenster`, `declare(strict_types=1)`. Code-Stil wie die vorhandenen Dateien
  (deutsche Kommentare und Bezeichner wie im Bestand, Docblocks mit Typangaben).
- Routen ohne `{tree}`-Platzhalter, Baumname aus `SchaufensterModule::TREE_NAME` (Muster in `SchaufensterModule.php` ab Zeile 80).
  Produktion hat `rewrite_urls=0`: alle Adressen erzeugt der Server per `route()`; der Client ändert Parameter nur über `URL`/`URLSearchParams`.
- Bezug für Verwandtschaftsnamen ist **immer der Betrachter** (`StartPerson::ownRecord()`), nie die Mitte. Daten/Beziehungsnamen auf Deutsch
  (`I18N::init('de')` im try/finally wie `StreetPage`).
- **Datenschutz:** verborgene Personen nur als `{"visible":false}` (keine XREF, kein Name, kein Geschlecht). Der Aufbau stoppt an verborgenen
  Personen in beide Richtungen. Keine echten Namen in Code, Tests oder Fixtures (`bin/datenschutz-pruefen.sh` muss grün bleiben); echte
  Testwerte nur in der git-ignorierten `tests/smoke/baum.sh` (Vorlage `tests/smoke/baum.beispiel.sh` mit Platzhaltern).
- JS: ES-Module, gegenseitige Importe über Namen der Import-Map (`schaufenster/<datei>.js`), keine Bibliotheken. DOM-freie Logik in
  `resources/js/baum-modell.js`, getestet mit `node --test` (`npm test`). Abrufe mit `AbortSignal.timeout?.(ms)`.
- Tests: PHPUnit (`vendor/bin/phpunit`), JS (`npm test`), Smoke (`tests/smoke/test-*.sh` gegen die lokale Installation
  `https://PRIVAT__webtrees.test`, Testkonten aus `tests/smoke/setup-testkonten.sh`), Browser (`tests/browser/*.test.mjs`, Playwright,
  Chromium + WebKit, nur lokal). Vor jedem Commit: `vendor/bin/phpunit`, `npm test`, `bin/datenschutz-pruefen.sh`.
- Commits auf Branch `entwicklung`, deutsche Commit-Nachrichten, Schluss-Zeile `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  Kein Push, kein Tag, keine Änderung an der Produktion.
- Feste Texte (wörtlich verwenden):
  - Meldung verborgen/unbekannt: `Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.`
  - Netzfehler: `Laden fehlgeschlagen – erneut versuchen`
  - Knöpfe/Hinweise: `Lebensweg ▸`, `Im Baum zeigen`, `In der Straße zeigen`, `★ Zur Mitte machen`, `⌂ Nach Hause`, `weitere Ehe`,
    `⇄ weitere Eltern`, `◇ kommt mehrfach vor`, `nicht sichtbar`, `Ehe {i} von {n} ⇄`, `⇄ {Bezeichnung der nächsten Elternfamilie}`
    (Bezeichnungen wie `StationBuilder::PEDIGREE_LABELS`: „Leibliche Eltern“, „Adoptiveltern“, „Pflegeeltern“ …), Zoom `＋`, `－`, `⊙ Mitte`.

## Baum-JSON (verbindlich für alle Tasks)

Antwort von `TreeApi` und Inhalt von `data-baum`:

```json
{
  "baum": {
    "mitte": "I1",
    "ehe": "F1",
    "ehen": [{"family": "F1", "label": "Ehe 1 von 2 ⇄"}, {"family": "F7", "label": "Ehe 2 von 2 ⇄"}],
    "familie": "F2",
    "elternfamilien": [{"family": "F2", "label": "Leibliche Eltern"}, {"family": "F9", "label": "Adoptiveltern"}],
    "knoten": [
      {"key": "m", "card": {"visible": true, "xref": "I1", "name": "…", "sex": "M", "birth": null, "death": null, "image": null, "relation": "…", "directLine": true}},
      {"key": "m.p", "card": {"visible": false}},
      {"key": "m.V", "card": {}, "weitereEltern": true},
      {"key": "m.k0", "card": {}, "weitereEhe": true}
    ]
  }
}
```

- Verborgen/unbekannt/Familien-XREF/keine Person: HTTP 200 `{"baum": null, "hidden": true}` (für alle Fälle byte-gleich).
- `card` = Ausgabe von `PersonCard::make()` (sichtbar: wie heute; verborgen: genau `{"visible": false}`).
- Schlüssel: `m` Mitte; `m.p` Partner der gewählten Ehe der Mitte; oben `m.V`/`m.M` (Vater/Mutter), rekursiv `m.V.V`, `m.V.M` … bis Tiefe 3
  (`m.X.X.X`); unten `m.k<i>` = i-tes Kind der gewählten Ehe (Index über **alle** Kinder der Familie inkl. verborgener, Reihenfolge webtrees),
  `m.k<i>.p` = Partner der ersten zählenden Ehe des Kindes (`FamilyBuilder::countedFamilies()`), `m.k<i>.k<j>` = j-tes Kind dieser Ehe.
  Keine tieferen Knoten, keine Partner der Enkel.
- `ehe`: gewählte Ehefamilie der Mitte (aus `?ehe=`, wenn eine zählende Ehe der Mitte, sonst die erste zählende), `null` ohne Ehe.
  `ehen`: nur wenn die Mitte ≥ 2 zählende Ehen hat, sonst `[]`; Bezeichnung `Ehe {i} von {n} ⇄`.
- `familie`: gewählte Elternfamilie der Mitte (aus `?familie=`, wenn eine Elternfamilie der Mitte und sichtbar, sonst leibliche zuerst
  (PEDI birth oder ohne PEDI), sonst erste), `null` ohne Elternfamilie. `elternfamilien`: alle **sichtbaren** Elternfamilien der Mitte, nur wenn
  ≥ 2 vorhanden sind oder die gewählte verborgen ist und es eine sichtbare Alternative gibt, sonst `[]`.
- `weitereEltern: true` an einem **Vorfahren-Knoten** (nicht `m`), wenn er außer der gezeigten noch eine sichtbare Elternfamilie hat.
  `weitereEhe: true` an einem **Kind** (`m.k<i>`), wenn es ≥ 2 zählende Ehen hat. Felder fehlen, wenn falsch.
- Elternslots (Slot-Regel): keine Elternfamilie verknüpft → keine Knoten; Familie vorhanden, **kein** Elternteil sichtbar → **immer zwei**
  Knoten `V` und `M` mit `{"visible": false}` (auch wenn die Familie nur einen Elternteil hat); mindestens ein Elternteil sichtbar → sichtbare
  als Karte, verborgene als `{"visible": false}`, **fehlende gar nicht**. Über verborgenen Knoten keine Eltern, unter verborgenen Knoten keine
  Partner/Kinder.
- Kein Feld `mehrfach` vom Server: „◇ kommt mehrfach vor“ berechnet der Client.

### Task 1: Baum-JSON-Beispieldatei und Formatbeschreibung

- Lege `tests/fixtures/baum-beispiel.json` an: eine vollständige Antwort im Format oben mit **erfundenen** Namen/XREFs, die alle Fälle enthält:
  Mitte mit 2 Ehen (`ehen` gefüllt), Partner, `elternfamilien` mit Adoptiveltern, Vorfahren bis Tiefe 3 mit einer Lücke (fehlender Elternteil),
  ein Paar zwei verborgener Eltern (`{"visible": false}` an `m.M.V` und `m.M.M`), ein Vorfahre mit `weitereEltern`, Ahnenschwund (dieselbe XREF an
  zwei Stellen oben), drei Kinder (eines verborgen, eines mit `weitereEhe` und Partner und zwei Enkeln, eines ohne Partner).
- Lege `tests/fixtures/baum-verborgen.json` an: `{"baum": null, "hidden": true}`.
- Beschreibe das Format knapp in `docs/baum-json.md` (Abschnitt „Baum-JSON“ dieses Plans sinngemäß, deutsch).
- Verify: `node -e` parst beide Dateien; `bin/datenschutz-pruefen.sh` grün. Commit.

### Task 2: PersonCard ohne XREF für Verborgene (D5)

- `PersonCard::make()`: verborgene oder fehlende Person → genau `['visible' => false]`. Docblock (Zeile ~29) anpassen.
- Kommentar in `FamilyBuilder.php` (~Zeile 110, „nur als {xref, visible:false}“) auf `{visible:false}` korrigieren.
- Alle Aufrufer prüfen (StationBuilder, FamilyBuilder, LifeBuilder, JS `street.js`, `descendants.js`, `model.js`, `karte.js`, `life.js`): nichts darf
  bei `visible:false` auf `xref` zugreifen. Fundstellen anpassen, falls doch.
- PHPUnit-Test (neu, z. B. `tests/Unit/PersonCardHiddenTest.php`): `make(null, …)` und verborgene Person → genau `['visible' => false]`
  (Kinship/Individual als Attrappe nach Muster der vorhandenen Tests).
- `tests/smoke/test-familie.sh` Zeilen ~105–110: erwartete Schlüssel der verborgenen Karte `["visible"]` statt `["visible","xref"]`; andere
  Smoke-Tests, die eine XREF verborgener Personen erwarten, ebenso.
- README: im Datenschutzabsatz ergänzen, dass für verborgene Personen keine XREF ausgeliefert wird.
- Verify: phpunit, npm test, alle `tests/smoke/test-*.sh`, `tests/browser/familie.test.mjs` und `ansicht.test.mjs` (lokal) grün. Commit.

### Task 3: Gemeinsame Seitendaten (D7)

- `PageResponseTrait::gemeinsameDaten(SchaufensterModule $module): array` mit `leben` (LifeApi-Route mit Platzhalter
  `StreetPage::XREF_PLACEHOLDER`), `leaflet` (js/css), `login`, `abmelden`, `silhouetten` – genau die Werte, die heute in `StreetPage::data()` stehen.
- `StreetPage::data()` nutzt sie (Ausgabe unverändert). Unit-Test für die Schlüssel, falls ohne webtrees-Laufzeit möglich; sonst Smoke
  `test-station.sh`/`test-anmeldung.sh` als Nachweis.
- Verify: Smoke-Tests der Straße grün, HTML der Straße unverändert (vorher/nachher `curl` vergleichen). Commit.

### Task 4: baum-modell.js (DOM-frei) mit Tests

Neue Datei `resources/js/baum-modell.js`, Tests `tests/js/baum-modell.test.mjs` (nutzen `tests/fixtures/baum-beispiel.json`). Exporte:

- `layout(baum, masse)` – `masse = {breite, hoehe, abstandX, abstandY, abstandPaar}` (px). Ergebnis
  `{kaesten: [{key, x, y}], linien: [{von, nach, punkte: [[x, y], …]}], rahmen: {links, oben, rechts, unten}}`; `x, y` = **Mittelpunkt** des Kastens,
  Mitte bei `(0, 0)`. Regeln: Generation g über der Mitte bei `y = -g·(hoehe+abstandY)`, Kinder bei `+1·(…)`, Enkel bei `+2·(…)`; Partner der Mitte
  rechts neben ihr im Abstand `abstandPaar`; Kind ∞ Partner als Paar-Einheit (Partner rechts, `abstandPaar`), Enkel mittig unter dem Paar;
  Elternpaar mittig über dem Kind; Nachkommen mittig unter dem Paar Mitte∞Partner (ohne Partner unter der Mitte); Mindestabstand `abstandX`
  zwischen Nachbarn derselben Reihe; Teilbäume schieben sich bei Überlappung auseinander (vereinfachter Reingold-Tilford je Richtung,
  Vorfahren und Nachkommen getrennt). Fehlende Knoten belegen keinen Platz. Linien rechtwinklig („Zweige“): Kind → Elternpaar und
  Paar → Kinder.
- `mehrfach(knoten)` – Set der Schlüssel sichtbarer Knoten, deren `card.xref` ≥ 2-mal vorkommt; verborgene nie.
- `paare(altKnoten, neuKnoten)` – `Map<neuKey, altKey>` für das Gleiten: Paarung über `card.xref` sichtbarer Knoten. Kommt eine XREF in einem der
  beiden mehrfach vor, wird je Seite das Vorkommen mit dem kürzesten Pfad (Anzahl Segmente) genommen, bei Gleichstand der lexikografisch
  kleinste Schlüssel; die übrigen bleiben ungepaart. Verborgene nie.
- `tabFolge(knoten)` – Schlüssel in Tab-Reihenfolge: `m`, `m.p`, dann Vorfahren nach Generation (nah → fern), innerhalb einer Generation von
  links nach rechts (V vor M), dann Nachkommen tiefen-zuerst je Kind: `m.k0`, `m.k0.p`, `m.k0.k0`, `m.k0.k1`, `m.k1`, ….
- Tests: Grundfall (Fixture), Kind mit Partner (Paar-Einheit, Enkel mittig), Ahnenschwund (`mehrfach`), leere Hälfte (ohne Eltern bzw. ohne
  Kinder), zwei verborgene Eltern (belegen Platz wie sichtbare), keine Überlappung zweier Kästen derselben Reihe bei vielen Kindern,
  `paare` mit Duplikat, Gleichstand und Verborgen, `tabFolge`.
- Verify: `npm test`. Commit.

### Task 5: TreeBuilder und TreeApi

- `src/Service/TreeBuilder.php`: baut das Baum-JSON oben für eine Mitte (`build(Individual $mitte, Kinship $kinship, ?string $ehe, ?string $familie): array`).
  Nutzt `PersonCard::make()`, `FamilyBuilder::countedFamilies()` (ggf. öffentlich machen/teilen) und `StationBuilder::hasParentLink()`.
  - **Elternwahl** als reine statische Funktion (ohne webtrees-Laufzeit testbar), z. B.
    `elternWahl(list<array{family:string, pedigree:string, sichtbar:bool}> $familien, ?string $gewuenscht): array{gewaehlt:?string, alternativen:list<string>}`:
    gewünschte, falls vorhanden und sichtbar; sonst erste leibliche; sonst erste. `alternativen` = übrige **sichtbare** Familien – auch wenn die
    Eltern der gewählten verborgen sind (D11).
  - **Slot-Regel** als reine statische Funktion, z. B. `elternSlots(bool $familieVorhanden, ?bool $vaterSichtbar, ?bool $mutterSichtbar): array`
    (null = Elternteil fehlt) mit Ergebnis je Slot `sichtbar` | `verborgen` | `fehlt` nach der Regel oben (kein Elternteil sichtbar → zwei verborgen).
  - Tiefe fest: 3 nach oben, 2 nach unten. Keine Query-Parameter für die Tiefe.
- `src/Http/TreeApi.php`: `GET /tree/tree1/schaufenster/api/baum/{xref}[?ehe=&familie=]`, Anmelde-/Zugangsprüfung und Antwortform wie
  `StationApi` (401/403 unverändert übernehmen); unbekannt/keine Person/verborgen → 200 `{"baum":null,"hidden":true}`. Route in
  `SchaufensterModule` registrieren.
- PHPUnit: `elternWahl` (gewünscht, leiblich zuerst, verborgene Alternative ausgeschlossen, leibliche verborgen + Adoptiv sichtbar → Alternative),
  `elternSlots` (fehlt/verborgen/sichtbar, „nur Mutter, verborgen → zwei verborgen“).
- Smoke `tests/smoke/test-baum.sh` (Muster `test-station.sh`, Werte aus `baum.sh`, neue Variablen auch in `baum.beispiel.sh` mit Platzhaltern):
  Ausschnitt für die eigene Person (Schlüssel `m`, Vorfahren vorhanden, Antwortform), Gleichlaut unbekannt/Familien-XREF/verborgen (byte-gleich),
  keine XREF in Knoten mit `visible:false`, zweites Konto sieht eigene Verwandtschaftsnamen, Laufzeit per `time` ausgeben.
- Verify: phpunit, Smoke grün. Commit.

### Task 6: TreePage, Route und Template

- `src/Http/TreePage.php`: `GET /tree/tree1/schaufenster/baum`, Anmelde-/Zugangs-/Hinweisseiten wie `StreetPage`. Liest `?mitte=`: sichtbare Person →
  diese, sonst eigener Datensatz (`StartPerson::forUser`) und Meldung (Text oben). Bettet das Baum-JSON der Mitte (`TreeBuilder`) als `data-baum` ein
  (kein zweiter Abruf), dazu `data-mitte` (tatsächliche Mitte), `data-meldung` (leer oder Meldung), `data-api` (TreeApi mit Platzhalter),
  `data-baum-url` (eigene Route ohne Parameter), `data-strasse-url` (StreetPage-Route), `data-home` (XREF eigener Datensatz bzw. Ersatz-Start)
  und `gemeinsameDaten()` (leben, leaflet, login, abmelden, silhouetten).
- Assets: `css/baum.css`, `css/leben.css`, Import-Map wie Straße plus `schaufenster/baum-modell.js`, `schaufenster/baum.js`; Einstieg `js/baum.js`.
- `resources/views/baum.phtml` (Muster `street.phtml`), leere `resources/css/baum.css`/`resources/js/baum.js` als Gerüst, Route registrieren.
- Smoke in `test-baum.sh` ergänzen: Seite lädt (200), `data-baum` enthält die eigene XREF als `mitte`; `?mitte=<verborgen>` und `?mitte=<unbekannt>`
  liefern beide die Meldung und dieselbe Mitte; nicht angemeldet → Umleitung zur Anmeldung.
- Verify: phpunit, Smoke grün. Commit.

### Task 7: baum.js – Rendern, Verschieben/Zoomen, Mitte-Wechsel

- `resources/js/baum.js` + `resources/css/baum.css` im Schaufenster-Stil (Farben/Schrift/Silhouetten von `strasse.css`, Kästchen als kleine
  Fensterrahmen, Linien wie Zweige; Kontrastmodus mit eigenen Tokens und Kontrastpaaren in `tests/js/farben.test.mjs`).
- Kästchen = `<button>` mit rundem Porträt/Silhouette, Name, Lebensjahren (`1887–1962`), Verwandtschaftsname als dritte Zeile (fehlt ohne Bezug);
  verborgene: `nicht sichtbar`, nicht anklickbar (kein Button oder `disabled`), Hinweis `◇ kommt mehrfach vor` laut `mehrfach()`.
  Absolut positioniert nach `layout()`, Linien in einer SVG-Ebene.
- **Kästchengröße:** unsichtbares Probe-Kästchen messen (keine em-Media-Queries), bei Wechsel im Ansicht-Menü neu messen und neu layouten.
- **Verschieben/Zoomen:** Pointer Events + `transform` (eine Fläche mit `touch-action: none`), Mausrad, Zwei-Finger-Zoom, Knöpfe `＋`, `－`, `⊙ Mitte`.
  Bewegung > 8 px zwischen Drücken und Loslassen = Verschieben, kein Klick. Start zentriert auf die Mitte.
- **Mitte-Wechsel:** Klick auf sichtbares Kästchen → `TreeApi` abrufen (Epochen-Wächter wie `street.js`: jüngster Klick/popstate gewinnt),
  bei Erfolg `pushState({mitte}, '', url mit mitte=)`, dann animieren: gepaarte Kästchen (`paare()`) gleiten, übrige blenden aus/ein;
  `prefers-reduced-motion` → sofort. Fokus danach auf die neue Mitte. `hidden` → eigener Baum (`data-home`) mit Meldung, `replaceState`.
  Netzfehler → Mitte bleibt, Meldung `Laden fehlgeschlagen – erneut versuchen`, keine History-Änderung.
- **History:** beim Start `replaceState({mitte}, '', url mit tatsächlicher mitte)`; `popstate` → Mitte aus `state` (oder URL) laden, Grundzustand,
  gleicher Übergang. Nur die Mitte steht in Adresse/State.
- **Kopf:** `⌂ Nach Hause` (wenn Mitte ≠ home), `In der Straße zeigen` (→ Straße mit `?start=<mitte>`), Ansicht-Menü und Abmelden wie in der Straße.
- **Tastatur (D8):** DOM-Reihenfolge der Kästchen = `tabFolge()`; Enter/Leertaste = Klick; bei `focusin` Fläche zum Kästchen schieben,
  `focus({preventScroll: true})`.
- Verify: npm test; Seite lokal im Browser (Playwright-Skript oder `tests/browser/baum.test.mjs` Grundgerüst) zeigt Baum, Klick wechselt Mitte. Commit.

### Task 8: Umschalter an der Mitte, Hinweise, Lebensweg im Baum

- An der Mitte: Ehe-Umschalter (aus `ehen`, Text der nächsten Ehe), Elternfamilien-Umschalter (aus `elternfamilien`, Text `⇄ <Bezeichnung der nächsten>`),
  jeweils vollständiger Neuabruf `TreeApi` mit `ehe=`/`familie=` (ohne pushState; Adresse bleibt `mitte=`). Hinweise `weitere Ehe` (Kinder) und
  `⇄ weitere Eltern` (Vorfahren) am Kästchen, rein informativ (Klick auf das Kästchen macht die Person zur Mitte).
- `Lebensweg ▸` an der Mitte öffnet den Lebensweg (`main.js`/`life.js` wie in der Straße) mit Optionen: Hauptperson-Knopf beschriftet
  `★ Zur Mitte machen` (schließt Lebensweg, Person wird Mitte mit pushState), `isStart` = aktuelle Mitte, `onNavigate`: Person im geladenen Baum →
  Lebensweg schließen und Person wird Mitte; sonst wie in der Straße; `inertRoot` = Baumfläche samt Kopf. `life.js` bekommt die optionale
  Beschriftung des Hauptperson-Knopfs und die optionale Option `onShowInTree(xref)` (Knopf `Im Baum zeigen` nur, wenn gesetzt – im Baum nicht gesetzt).
- Verify: npm test, Browser-Test Umschalter + Lebensweg. Commit.

### Task 9: Straße ↔ Baum

- `StreetPage`: optional `?start=<XREF>` – sichtbare Person → Straße beginnt bei ihr (Startkarte dieser Person, Verwandtschaftsnamen vom Betrachter,
  nichts wird gemerkt); unbekannt/verborgen → eigener Datensatz und Meldung (Text oben). Zusätzlich immer `data-home-card` (Karte der eigenen Person
  bzw. Ersatz-Startperson). `street.js`: `home = opts.home ?? opts.start`, sodass `⌂ Nach Hause` sofort erscheint und zu dir führt; `main.js` reicht
  `home` durch; nach dem Laden `start` per `replaceState` aus der Adresse entfernen.
- Knopf `Im Baum zeigen` an jedem **sichtbaren** Straßenfenster (links und rechts) als Geschwister-Element neben dem Fensterknopf (`karte.js:70`,
  die Karte selbst ist ein `<button>`), neue Stilregeln in `strasse.css`; Ziel `…/baum?mitte=<XREF>` (Baum-URL vom Server als `data-baum-url`).
  Im Lebensweg der Straße: `onShowInTree` setzen. Fenster „nicht sichtbar“ ohne Knopf.
- Smoke: `?start=<sichtbar>` → Startkarte dieser Person + `data-home-card` eigene; `?start=<verborgen>` und `<unbekannt>` → gleiche Antwort mit Meldung.
- Browser-Test „Nach Hause nach ?start=“; Stil-Schnappschuss (`npm run stil:aufnehmen` / `stil:vergleichen`, erlaubte Abweichungen in `erlaubt.json`).
- Verify: phpunit, npm test, Smoke, Browser familie/ansicht grün. Commit.

### Task 10: Browser-Tests Baum und Regressionslauf

- `tests/browser/baum.test.mjs` (Muster `familie.test.mjs`/`ansicht.test.mjs`, Chromium + WebKit, Testkonto `test-patrick`): Start (Mitte = eigene
  Person, Vorfahren/Kinder sichtbar, Adresse mit `mitte=`), Klick auf Vorfahren → Mitte-Wechsel + Adresse + Fokus, Ziehen > 8 px ohne Wechsel,
  Zoom-Knöpfe, Zurück → vorige Mitte, `?mitte=<unbekannt>` → Meldung, Netzfehler (Playwright `route` → abort) → Meldung und Mitte bleibt, schnelle
  Doppelklicks (verzögerte Antwort) → jüngste gewinnt, Schrift 200 % und Hochkontrast ohne Überlappung der Kästen, `prefers-reduced-motion`,
  Tastatur (Tab-Reihenfolge Kopf → Mitte → Partner → Vorfahren → Nachkommen, Enter = Mitte), Konto ohne Personenverknüpfung → keine
  Verwandtschaftszeile.
- Kontrastpaare der neuen Tokens in `tests/js/farben.test.mjs`.
- Regressionslauf: alle Browser-Tests, Smoke-Tests, phpunit, npm test.
- Verify: alles grün (lokal). Commit.

### Task 11: Version 0.5.0 und Dokumentation

- `SchaufensterModule::VERSION` und `latest-version.txt` auf `0.5.0`, `CHANGELOG.md` (Abschnitt 0.5.0: Baum-Ansicht, Straße `?start=`, „Im Baum zeigen“,
  verborgene ohne XREF), README-Abschnitt „Baum“ (Adresse, `mitte=`, Bedienung, Datenschutz), `VersionTest` grün.
- Verify: phpunit, npm test, datenschutz grün. Commit. (Kein Tag, kein Push – /ship macht später Patrick bzw. auf Zuruf.)
