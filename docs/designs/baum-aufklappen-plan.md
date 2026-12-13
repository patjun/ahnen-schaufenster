# Umsetzungsplan: Baum „Aufklappen statt Mitte-Wechsel“ (U1–U7)

Spec (bindend): `~/.gstack/projects/patjun-ahnen-schaufenster/patrick-main-design-20261213-113716.md`, Abschnitte
„Änderung nach erstem Ausprobieren (13.12.2026)“ (Tabelle E1–E7) und „# Eng-Review 2“ bis vor „## GSTACK REVIEW REPORT“
(vor allem „Decision ledger (Eng-Review 2)“ D14–D16 und „Abschnitt 1 – Architektur, überarbeitet nach D14“; A2-2 bis A2-5 sind
dadurch ersetzt, A2-1 und A2-6 gelten). Testplan: `~/.gstack/projects/patjun-ahnen-schaufenster/patrick-entwicklung-eng-review-test-plan-20261213-172451.md`.
Vorgänger-Plan (Hintergrund, Format-Altstand): `docs/designs/baum-sanduhr-plan.md`.

## Global Constraints

- webtrees 2.2, PHP 8.3+, Namespace `Jungbluth\AhnenSchaufenster`, `declare(strict_types=1)`, Stil wie der Bestand (deutsche Bezeichner
  und Kommentare, Docblocks mit Typen).
- Routen ohne `{tree}`-Platzhalter (`SchaufensterModule::TREE_NAME`). Produktion `rewrite_urls=0`: Adressen erzeugt der Server per
  `route()`; der Client ändert Parameter nur über `URL`/`URLSearchParams` (`mitParameter`/`ohneParameter`).
- **Mitte ist immer der Betrachter** (E1): `StartPerson::forUser()` (eigene Person, sonst Ersatz-Startperson). Verwandtschaftsnamen
  beziehen sich auf `StartPerson::ownRecord()` (ohne eigene Person: keine). Daten/Beziehungsnamen deutsch (`I18N::init('de')` in try/finally).
- **Datenschutz:** verborgene Personen erscheinen nie mit XREF, Name oder Geschlecht. `PersonCard::make()` liefert für sie genau
  `{"visible":false}`. Der Graph stoppt an verborgenen Personen in beide Richtungen (nichts über oder unter ihnen). Keine echten Namen in
  Code, Tests, Fixtures (`bin/datenschutz-pruefen.sh` grün); echte Testwerte nur in der git-ignorierten `tests/smoke/baum.sh`
  (Platzhalter-Vorlage `tests/smoke/baum.beispiel.sh`).
- JS: ES-Module über die Import-Map (`schaufenster/<datei>.js`), keine Bibliotheken. DOM-freie Logik in `resources/js/baum-modell.js`
  (`npm test`). Kein Nachladen je Klick: der Graph kommt einmal mit der Seite (D14).
- Tests: `vendor/bin/phpunit`, `npm test`, Smoke `tests/smoke/test-*.sh` gegen `https://PRIVAT__webtrees.test` (Testkonten
  `tests/smoke/setup-testkonten.sh`, Passwort `schaufenster-test`), Browser `tests/browser/*.test.mjs` (Playwright lokal, Chromium; WebKit mit
  `BROWSER=webkit`). Browser-Tests nie parallel mit demselben Testkonto. Vor jedem Commit: phpunit, `npm test`, `bin/datenschutz-pruefen.sh`.
- Commits auf `entwicklung`, deutsche Nachrichten, Schlusszeile `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Kein Push, kein
  Tag, nichts an der Produktion. Zwischen Task 1 und Task 4 dürfen Baum-Browser-Tests rot sein (Format-Umstellung); Task 4 macht sie grün.
- Feste Texte (wörtlich):
  - Hinweis bei `person=` nicht erreichbar/verborgen/unbekannt/ungültig: `Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie.`
  - Knöpfe: `▲ mehr`, `▼ mehr`, `weniger`, `Ehe {i} von {n} ⇄`, `⇄ {Bezeichnung der nächsten Elternfamilie}` (Bezeichnungen aus
    `StationBuilder::PEDIGREE_LABELS`, z. B. „Leibliche Eltern“, „Adoptiveltern“), `Im Baum zeigen`, `◇ kommt mehrfach vor`, `nicht sichtbar`,
    Zoom `＋`, `－`, `⊙ Mitte`.
  - Entfallen: `★ Zur Mitte machen`, `⌂ Nach Hause`, `weitere Ehe`, `⇄ weitere Eltern`, `Laden fehlgeschlagen – erneut versuchen` (im Baum).

## Graph-JSON (verbindlich, ersetzt das Baum-JSON)

Inhalt von `data-graf` auf der Baum-Seite und Antwort von `GET …/schaufenster/api/baum` (ohne `{xref}`):

```json
{
  "graf": {
    "mitte": "I1",
    "personen": {
      "I1": {"card": {"visible": true, "xref": "I1", "name": "…", "imBaum": true, "…": "…"},
             "elternfamilien": [{"family": "F2", "label": "Leibliche Eltern"}, {"family": "F9", "label": "Adoptiveltern"}],
             "elternVerborgen": false,
             "ehen": ["F1", "F7"]},
      "I2": {"card": {"…": "…"}, "elternfamilien": [], "elternVerborgen": true, "ehen": []}
    },
    "familien": {
      "F2": {"V": "I2", "M": false, "kinder": ["I1"]},
      "F1": {"V": "I1", "M": "I3", "kinder": ["I5", false, "I6"]}
    }
  }
}
```

- `personen`: genau die von der Mitte aus **erreichbaren** sichtbaren Personen (A2-1): Mitte; alle Vorfahren über **alle** sichtbaren
  Elternfamilien; alle Nachkommen über die zählenden Familien (`FamilyBuilder::countedFamilies()`, Kinder über `FamilyBuilder::allChildren()`);
  die Partner der Mitte und jedes Nachkommen in jeder zählenden Ehe. Partner tragen `elternfamilien: []`, `elternVerborgen: false`,
  `ehen: []` (sie bekommen nie eigene Eltern, E3). Geschwister, Onkel usw. sind **nicht** enthalten.
- `elternfamilien`: sichtbare Elternfamilien der Person (nur für Mitte und Vorfahren), sortiert wie `TreeBuilder::elternWahl()` die
  Standardwahl trifft (Standard zuerst: leiblich bzw. ohne PEDI, sonst erste); `label` wie `StationBuilder::pedigreeLabel()`.
- `elternVerborgen: true`, wenn die Person mit mindestens einer Elternfamilie verknüpft ist, aber keine davon sichtbar ist (Client zeigt
  dann zwei Kästchen `nicht sichtbar`, wie die bisherige Slot-Regel).
- `ehen`: zählende Ehen (nur Mitte und Nachkommen), webtrees-Reihenfolge; Standard ist die erste.
- `familien`: jede in `elternfamilien` oder `ehen` genannte Familie. `V`/`M` (Ehemann/Ehefrau): XREF, wenn sichtbar; `false`, wenn
  verknüpft, aber verborgen; `null`, wenn nicht verknüpft. Slot-Regel: hat eine Elternfamilie **keinen** sichtbaren Elternteil, sind
  `V` und `M` beide `false` (auch bei nur einem verknüpften Elternteil). `kinder`: alle Kinder der Familie (webtrees-Reihenfolge) als XREF oder
  `false` für verborgene; nur für Familien aus `ehen` gefüllt, sonst `[]`.
- `card`: `PersonCard::make()`; sichtbare Karten tragen zusätzlich `imBaum` (immer `true` im Graphen).
- Es gibt keine „verborgen“-Antwort mehr: die Mitte ist immer sichtbar (sonst greift die vorhandene 403-Logik für „keine Person“).

## Baum-Zustand und Schlüssel (nur im Browser, `baum-modell.js`)

- Zustand: `{offen: Set<string>, ehe: {[key]: familyXref}, eltern: {[key]: familyXref}}`. Grundzustand: alles leer.
- Schlüssel: `m` Mitte; `m.p` Partner der gewählten Ehe der Mitte; oben `<k>.V`/`<k>.M` rekursiv; unten `<k>.k<i>` = i-tes Kind (Index über
  **alle** Einträge von `kinder` inkl. `false`) der gewählten Ehe von `<k>`, `<k>.p` = Partner der gewählten Ehe eines Nachkommen `<k>`.
- Sichtbare Tiefe: Vorfahren bis Generation 3 über `m`, Nachkommen bis Generation 2 unter `m` (Partner zählen zur Generation ihres
  Nachkommen). Ein Randknoten `R` mit `R ∈ offen` zeigt 2 weitere Generationen über bzw. unter `R`; an den neuen Rändern wieder `mehr`.
- `mehr` an einem Vorfahren-Rand nur, wenn seine gewählte Elternfamilie mindestens einen sichtbaren Elternteil hat; an einem
  Nachkommen-Rand nur, wenn seine gewählte Ehe mindestens ein sichtbares Kind hat. `weniger` an jedem Knoten in `offen`.
- Partner aller sichtbaren Nachkommen werden immer gezeigt, auch am Rand (D16). Umschalter `Ehe {i} von {n} ⇄` an Mitte und jedem
  Nachkommen mit ≥ 2 Ehen; `⇄ {nächste Bezeichnung}` an Mitte und jedem Vorfahren mit ≥ 2 Elternfamilien (E6).
- Zuklappen (`weniger` an `K`) und Umschalten an `K` entfernen `K` aus `offen` und alle Einträge in `offen`, `ehe`, `eltern`, deren Schlüssel mit
  `K + "."` beginnt (Segmentgrenze beachten: `m.k1` trifft nicht `m.k10`).
- Pfad zu einer Ziel-XREF: Suche über alle Schlüssel (alle Elternfamilien, alle Ehen); kürzester Schlüssel (Anzahl Segmente); Gleichstand →
  segmentweise kleiner nach Reihenfolge `V` < `M` < `p` < `k0` < `k1` < … (Zahl numerisch). Ergebnis: Zustand mit den nötigen `offen`
  (Ränder 3, 5, 7 … oben bzw. 2, 4 … unten entlang des Pfads) und `eltern`/`ehe`-Wahlen; dazu `ziel: key`. Nicht im Graphen → `null`.

### Task 1: Graph-API (U1)

- `TreeBuilder` neu ausrichten: öffentliche Methoden `erreichbar(Individual $mitte): array<string,true>` (A2-1, eine Breitensuche, auch
  von Task 2 genutzt) und `graf(Individual $mitte, Kinship $kinship): array` bzw. `grafFuerBetrachter(Individual $mitte, Individual|null $viewer,
  RelationshipService $rs): array` (deutsches I18N wie bisher `buildFuerBetrachter`). Format genau „Graph-JSON“. Wiederverwenden:
  `elternWahl`, `elternSlots`, `countedFamilies`, `allChildren`, `pedigreeLabel`, `PersonCard::make`. Altes `build`/`vorfahren`/`nachkommen`
  und Konstanten, die niemand mehr braucht, entfernen.
- `TreeApi`: Route `…/schaufenster/api/baum` ohne `{xref}` (in `SchaufensterModule.php` ändern), keine Query-Parameter; Antwort
  `{"graf": …}` für die Mitte `forUser()`; 401/403 wie bisher.
- `TreePage`: liest nur `person` (isXref, sonst leer); bettet `data-graf` (JSON) und `data-ziel` (geprüfte XREF oder leer) ein, dazu
  `data-meldung` mit dem festen Hinweistext (der Browser zeigt ihn, wenn das Ziel nicht im Graphen ist). `data-mitte`, `data-baum`,
  `data-home`, `mitte`/`ehe`/`familie` entfallen. `resources/views/baum.phtml` entsprechend.
- `docs/baum-json.md` auf das Graph-JSON umschreiben. Fixtures: `tests/fixtures/baum-graf.json` (erfundene Namen; enthält: Mitte mit 2 Ehen,
  Adoptivfamilie an der Mitte und an einem Vorfahren, Vorfahren bis Generation 6 auf einem Ast, eine Elternfamilie mit `V:false, M:false`,
  eine Person mit `elternVerborgen`, Ahnenschwund (eine Person über zwei Wege), Kinder mit `false`, ein Nachkomme mit 2 Ehen, Urenkel);
  alte `baum-beispiel.json`/`baum-verborgen.json` entfernen, sobald nichts sie mehr liest (JS-Tests in Task 3 stellen um – bis dahin behalten).
- PHPUnit: statische Teile (Sortierung `elternfamilien`, Slot-Regel → `V/M`). Smoke `tests/smoke/test-baum.sh` neu: Graph für
  test-patrick enthält Mitte, keine XREF verborgener Testpersonen (vorhandene Platzhalter in `baum.beispiel.sh` wiederverwenden/ergänzen),
  Geschwister der Mitte fehlen, `baum?person=<verborgen>` / `<unbekannt>` / `<nicht erreichbar>` / `FOO` liefern 200 mit identischer Seite bis auf
  nichts Personenbezogenes (gleiches `data-ziel`-Verhalten: Ziel bleibt die geprüfte XREF-Form, der Graph enthält sie nicht).
- Verify: phpunit, test-baum.sh, datenschutz. Commit.

### Task 2: „Im Baum zeigen“ nur an Erreichbaren (U2)

- `Kinship` bekommt optional die Erreichbarkeitsmenge (Konstruktor-Parameter `array $erreichbar = []`, Getter `istImBaum(Individual)`).
  `PersonCard::make()` setzt bei **sichtbaren** Karten `imBaum` (bool); verborgene bleiben genau `{"visible":false}`.
- Alle Stellen, die `new Kinship(` bauen (`StationApi`, `FamilyApi`, `LifeApi`, `StreetPage`, `TreeBuilder`), übergeben
  `TreeBuilder::erreichbar(StartPerson::forUser(...))` — Bezug ist die Baum-Mitte inkl. Ersatz-Startperson, nicht der Kinship-Betrachter.
- `resources/js/karte.js` (Link `a.im-baum`) und `resources/js/main.js` (~Zeile 34, Lebensweg-Knopf „Im Baum zeigen“ der Straße): nur, wenn
  `card.imBaum`; Ziel `baum?person=<xref>` statt `?mitte=`.
- Tests: Smoke (station/familie/leben: `imBaum` true an Vorfahr, false an Geschwister, nie an verborgenen), node `karte.test.mjs`,
  Browser `strasse-baum.test.mjs` (Knopf fehlt an nicht erreichbarer Person, Link nutzt `person=`). Commit.

### Task 3: Baum-Modell (U3)

- `baum-modell.js`: neue reine Funktionen (Namen verbindlich):
  - `grundzustand()` → `{offen: new Set(), ehe: {}, eltern: {}}`
  - `baue(graf, zustand)` → `{knoten: [{key, xref|null, card, ebene, mehr?: 'oben'|'unten', offen?: true, ehen?: [{family,label}], ehe?: F,
    elternfamilien?: [{family,label}], familie?: F}]}` gemäß „Baum-Zustand und Schlüssel“; verborgene Kästchen `card: {visible:false}`,
    `xref: null`; Elternslots wie Graph-`V/M` (`null` → kein Knoten), `elternVerborgen` → zwei verborgene Kästchen.
  - `aufklappen(zustand, key)`, `zuklappen(zustand, key)`, `waehleEhe(zustand, key, family)`, `waehleEltern(zustand, key, family)` → neuer
    Zustand (unveränderlich, Bereinigung per Segment-Präfix).
  - `pfad(graf, zielXref)` → `{zustand, ziel}` oder `null` (Tie-Break siehe oben).
  - `layout`, `paare`, `tabFolge`, `mehrfach`: arbeiten auf der `baue`-Ausgabe, Nachkommen rekursiv beliebig tief (Grenzen `tiefe < 2` fallen),
    ungleich tiefe Äste. `hinweiszeilen`/`naechsteFamilie` anpassen oder entfernen, wenn die Umschalter sie ersetzen. `apiAdresse` entfernen,
    falls ungenutzt.
- Tests in `tests/js/baum-modell.test.mjs` gegen `tests/fixtures/baum-graf.json`: Grundzustand 3/2; `mehr` nur bei sichtbarem Jenseits;
  Aufklappen +2 an genau einem Ast; Zuklappen/Umschalten bereinigt (inkl. `m.k1` vs `m.k10`); Partner am Rand; Pfad über Adoptivfamilie,
  über 2. Ehe, Ahnenschwund-Tie-Break, unbekannt → `null`; Layout: Mitte bei (0,0), Zeilen je Generation fest, ungleich tiefe Äste
  überlappen nicht. Alte Fixtures und ihre Tests umstellen/entfernen. Commit.

### Task 4: Baum-Ansicht (U4 + U5)

- `resources/js/baum.js`: Mitte-Wechsel komplett entfernen (`wechsle`, pushState/popstate, Epochen-Wächter, `⌂ Nach Hause`,
  `★ Zur Mitte machen`, Hinweiszeilen). Zustand lokal (`grundzustand()`), Anzeige `baue(graf, zustand)` → `layout` → Gleiten per `paare()`.
  - Klick/Enter auf ein sichtbares Kästchen öffnet den Lebensweg dieser Person (E2) über `life.js` (`isStart` = Mitte/Betrachter;
    `onShowInTree(xref)`: im Graphen → `pfad` anwenden, Ziel hervorheben und ins Bild; sonst Hinweistext).
  - Knöpfe `▲ mehr` / `▼ mehr` / `weniger` / Ehe- und Eltern-Umschalter als `<button>` am Kästchen, Tab-Reihenfolge nach `tabFolge`.
  - Anker (D15): vor jeder Zustandsänderung die Bildschirmlage des betätigten Kästchens merken; nach dem Layout die Ansicht so verschieben,
    dass derselbe Schlüssel an derselben Bildschirmstelle steht (±2 px). Keine Neueinpassung der ganzen Ansicht.
  - Start: `data-ziel` gesetzt → `pfad`; Ergebnis → Zustand + Ziel-Hervorhebung (Klasse `ziel`) + Ziel ins Bild; `null` → Grundzustand und
    `data-meldung` sichtbar. Ohne Ziel: Grundzustand, Mitte ins Bild.
  - Keine History-Einträge (E7); Kopfkommentar der Datei (Zeile ~3) neu schreiben. Link zur Straße ohne `?start=` der früheren Mitte.
- `resources/css/baum.css`: Knöpfe mehr/weniger/Umschalter (Telefon: Trefferfläche ≥ 44 px), Ziel-Hervorhebung, Kontrast in allen
  Farbmodi; neue Farbpaare in `tests/js/farben.test.mjs`. `tests/browser/erlaubt.json`/Stil-Schnappschuss nur, wenn nötig.
- Browser-Tests `tests/browser/baum.test.mjs` neu für: Grundzustand; mehr/weniger oben und unten; Anker ±2 px; Umschalter Ehe an
  Nachkomme und Eltern an Vorfahr (nur dieser Ast ändert sich, Aufklappungen darin verfallen); Klick → Lebensweg; `person=` → Pfad offen, Ziel
  markiert und sichtbar; `person=` unbekannt → Hinweis; Telefonbreite: Knöpfe treffbar, Pan/Zoom intakt; Neuladen = Grundzustand. Tests für den
  Mitte-Wechsel entfernen. Chromium grün, WebKit einmal laufen lassen. Commit.

### Task 5: Testplan-Abgleich (U6)

- Den Testplan (Pfad oben) Punkt für Punkt gegen die vorhandenen Tests prüfen; fehlende Fälle ergänzen (Smoke, node, Browser),
  „Tests to Retire“ erledigen, `tests/browser/strasse-baum.test.mjs` und `familie.test.mjs` auf `imBaum`/`person=` prüfen.
- Alle Läufe: phpunit, npm test, alle `tests/smoke/test-*.sh`, `baum.test.mjs` und `strasse-baum.test.mjs` (Chromium, dann WebKit),
  datenschutz. Commit.

### Task 6: Doku (U7)

- `README.md` Abschnitt „Baum (Sanduhr)“ und API-Liste (`api/baum` ohne XREF, `baum?person=`), Vermerk: Verwandtschaftsnamen enden bei 16
  Schritten (Kinship `MAX_STEPS`). `CHANGELOG.md` [0.5.0] auf das neue Verhalten. `docs/designs/baum-sanduhr.md`: Abschnitt mit E1–E7 und
  D14–D16 ergänzen (Repo-Kopie der Spec). Datenschutz grün. Commit.
