# Ahnen-Schaufenster

webtrees-2.2-Modul: ein animierter Schaufensterbummel durch die Vorfahren des angemeldeten Benutzers.
Voraussetzung: webtrees 2.2.6 mit PHP 8.5.
Modulordner: `modules_v4/ahnen-schaufenster`, Namespace `Jungbluth\AhnenSchaufenster`.
Aktuelle Version: siehe `latest-version.txt` und [CHANGELOG.md](CHANGELOG.md). Lizenz: GPL-3.0 oder später (wie webtrees).

## Installation auf dem Server

Das Paket `ahnen-schaufenster-<version>.zip` (auch als Anhang jedes GitHub-Releases) enthält nur, was im Betrieb gebraucht wird: kein Composer-`vendor/`, keine Tests,
keine `composer.*`/`phpunit.xml`/`package.json`, kein `docs/` und keine `TODOS.md`. Leaflet liegt unter `resources/vendor/leaflet/` und gehört dazu.

1. Paket bauen (lokal, aus dem letzten Commit): `bin/paket.sh` → `ahnen-schaufenster-<version>.zip`. Das Archiv entpackt zu einem
   Ordner `ahnen-schaufenster/` mit `module.php` an oberster Stelle.
2. ZIP auf dem Server in `modules_v4/` entpacken, sodass `modules_v4/ahnen-schaufenster/module.php` entsteht.
   Ein vorhandener Ordner wird vorher ersetzt (nicht darüberkopieren, sonst bleiben entfernte Dateien liegen).
3. In webtrees als Administrator: Systemverwaltung → Module → Alle Module → „Ahnen-Schaufenster“ einschalten und speichern.
4. Link für Verwandte: `https://<webtrees-adresse>/index.php?route=%2Fschaufenster`
   (die Form mit `index.php?route=` funktioniert immer; mit `rewrite_urls=1` geht auch `/schaufenster`).
5. Das Modul arbeitet auf dem Baum `tree1` („Mein Stammbaum“); der Baumname ist in `SchaufensterModule::TREE_NAME` festgelegt.

Das Ausrollen entscheidet Patrick; dieses Repository berührt die Produktion nicht.

### Konten für Verwandte

- Ein normales webtrees-Konto mit der Rolle **„Mitglied“** im Baum (Konto genehmigt und E-Mail bestätigt, sonst bleibt
  die Anmeldung auf der Schaufenster-Seite mit einer deutschen Meldung stehen).
- Im Baum bei diesem Benutzer **„Persönlicher Datensatz“** (`gedcomid`) auf die **eigene Person** setzen. Von dort aus
  gehen Startfenster, Verwandtschaftsbezeichnungen und die Kennzeichnung „◆ direkte Linie“. Ohne verknüpfte Person
  (auch beim Administrator) beginnt die Straße bei der Standardperson des Baums, aber **ohne Bezug**: Das Startschild
  heißt „Hier beginnt der Weg“, niemand ist „du“, es gibt keine Verwandtschaftsnamen und keine direkte Linie.
- **Abmelden**: Knopf „Abmelden“ oben rechts in der Straße und auf den Hinweisseiten (kein Zugang, keine sichtbare
  Person). Er schickt webtrees' eigene Abmeldung (`POST /logout`, ohne CSRF-Token, das nimmt webtrees davon aus) und
  führt danach auf die Schaufenster-Anmeldung („Du bist abgemeldet.“); ohne JavaScript landet man auf der
  webtrees-Startseite.
- **Passwort vergessen?** auf der Anmeldeseite führt auf webtrees' Seite „Neues Passwort anfordern“ (webtrees-Layout,
  E-Mail-Versand durch webtrees).
- **Ansicht** (seit 0.2.0): Knopf „Ansicht“ neben „Abmelden“ in der Straße, im Lebensweg und auf den Hinweisseiten.
  Das Menü schaltet **hohen Kontrast** (weiß auf Schwarz, gelbe Akzente) und die **Schriftgröße** in vier Stufen
  (Normal, Groß 125 %, Sehr groß 150 %, Riesig 200 %). Die Wahl wird am webtrees-Konto gespeichert
  (Benutzereinstellungen `schaufenster_kontrast`, `schaufenster_schrift`) und zusätzlich im Browser gemerkt; ohne eigene
  Wahl folgt der Kontrast der Systemeinstellung „Mehr Kontrast“. Die Anmeldeseite hat noch kein Menü (geplant für
  0.2.1), zeigt aber die zuletzt im Browser gemerkte Ansicht.
- Die Oberfläche ist immer deutsch, auch wenn die Kontosprache eine andere ist: Verwandte mit englischem oder
  französischem Konto sehen trotzdem Deutsch (Texte, Beziehungsnamen, Ereignisbezeichnungen); die übrige
  webtrees-Oberfläche folgt weiterhin der Kontosprache.
- Was jemand sieht, bestimmen die Datenschutzregeln von webtrees (Rolle, Beziehungs-Datenschutz, Lebende); verborgene
  Personen erscheinen als Fenster „nicht sichtbar“ ohne Namen, Daten und Bild; für sie liefert das Schaufenster auch keine
  XREF aus (die Karte besteht nur aus `{"visible": false}`).
- **Datenschutz-Voraussetzung für „Deine Familie“** (seit 0.3.0): Die linke Seite zeigt nur, was webtrees dem Benutzer
  zeigt. Damit Verwandte ihre Familie wirklich sehen, muss in den Baumeinstellungen (Datenschutz) „Lebende Personen
  zeigen“ auf **Mitglieder** stehen (ebenso „Den Stammbaum zeigen“), und am Konto des Verwandten darf „Beschränken auf
  Personen in der Nähe“ (Beziehungs-Datenschutz) nicht gesetzt sein. Sonst erscheinen die Lebenden links als „nicht
  sichtbar“. Zu ändern ist dann die webtrees-Einstellung, nicht das Modul.
- Die Testkonten (`test-…`, siehe unten) gibt es **nur lokal**; auf der Produktion werden sie nicht angelegt.

### Bilder im Fenster

Ins Fenster kommt nur ein Bild der Person selbst: ein Medium vom Typ **Foto** oder **Gemälde**, das **direkt an der
Person** hängt (GEDCOM `1 OBJE`). Bei mehreren gilt die Reihenfolge aus webtrees' „Medien sortieren“. Medien anderer
Typen oder ohne Typ (Urkunden, Adress- und Telefonbücher, Scans) und Bilder an Ereignissen (`2 OBJE`, z. B. die
Taufkirche) erscheinen nie im Fenster, sondern im Lebensweg. Ohne passendes Bild zeigt das Fenster die Silhouette.

Pflege in webtrees: Porträts beim Hochladen oder unter „Mediendatei bearbeiten“ auf den Typ „Foto“ (bzw. „Gemälde“)
setzen und mit der Person selbst verknüpfen, nicht mit einem Ereignis. Gruppenfotos besser als Ausschnitt anlegen.

### Baum (Sanduhr)

Seit 0.5.0 zeigt `/tree/tree1/schaufenster/baum` den Stammbaum als Sanduhr: **du** stehst zunächst in der Mitte (die mit dem
Konto verknüpfte Person, ohne sie die Standardperson des Baums, dann ohne Bezug zum Konto), oben die Vorfahren, unten
Kinder und Enkel mit ihren Partnern. Adresse: `index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fbaum` (mit
`rewrite_urls=1` auch `/tree/tree1/schaufenster/baum`). Beim Aufklappen wechselt die Mitte nie; die Ebenen bleiben
stehen. Eine andere Mitte wählt man ausdrücklich mit dem Stern (siehe unten).

Die Seite lädt **einmal** den ganzen Graphen aller Personen, die du erreichst (Vorfahren, Nachkommen, Partner von dir und
deinen Nachkommen). Aufklappen und Umschalten laufen danach nur im Browser, ohne Nachladen und ohne Einträge im
Verlauf. Die Adresse enthält nur die Mitte (`mitte=`) und ein Ziel (`person=`), keine Aufklappungen: Neuladen und
geteilte Links zeigen den Grundzustand (drei Generationen hoch, zwei runter, erste Ehe, leibliche Eltern), dazu den
aufgeklappten Weg zum Ziel.

- **Aufklappen:** „▲ mehr“ am obersten Rand-Kästchen jedes Vorfahrenastes und „▼ mehr“ am untersten jedes
  Nachkommenastes (nur, wenn dahinter etwas Sichtbares liegt) zeigen je zwei weitere Generationen, ohne Obergrenze.
  „weniger“ klappt den Ast wieder zu. Das Kästchen, an dem man den Knopf betätigt, bleibt an seiner Bildschirmstelle;
  die anderen gleiten an ihre neuen Plätze. Partner stehen als Einzelkästchen ohne eigene Eltern, auch am Rand.
- **Umschalter:** An dir und jedem Nachkommen mit mehreren Ehen steht „Ehe 1 von 2 ⇄“ (darunter nur die Kinder dieser
  Ehe), an jedem Vorfahren mit weiterer sichtbarer Elternfamilie „⇄ Adoptiveltern“ (bzw. die Art der nächsten
  Familie). Umschalten ersetzt nur diesen Ast; Aufklappungen darin verfallen. „◇ kommt mehrfach vor“ markiert einen
  Vorfahren, der über mehrere Linien im Baum auftaucht.
- **Lebensweg:** Klick oder Tipp auf ein sichtbares Kästchen öffnet den Lebensweg der Person; Personenlinks darin
  öffnen deren Lebensweg. Verschieben und Zoomen mit Ziehen, Mausrad, Zwei-Finger-Geste oder ＋ － ⊙ Mitte. Über die
  Tastatur erreichbar (Tab, Enter); Kontrast und Schriftstufen gelten wie in der Straße.
- **Andere Mitte:** Der Stern ★ oben rechts in jedem sichtbaren Kästchen (außer der Mitte) und „★ Zur Mitte machen“ im
  Lebensweg laden den Baum mit dieser Person als Mitte (`baum?mitte=<XREF>&von=<bisherige Mitte>`; der Weg zur
  bisherigen Mitte ist aufgeklappt, mit der passenden Ehe). Verwandtschaftsnamen bleiben auf dich bezogen. Die Adresse
  trägt die Mitte: Zurück im Browser, Neuladen und geteilte Links zeigen sie wieder. „⌂ Nach Hause“ oben links führt
  zurück zu deinem Baum. „Im Baum zeigen“ an einer Person, die nur in deinem Baum vorkommt, öffnet deinen Baum bei ihr.
  Eine verborgene, unbekannte oder ungültige Mitte ergibt deinen Baum mit dem Hinweis „Diese Person ist für dich nicht
  sichtbar. Du siehst deine eigene Familie.“
- **Verbindung zur Straße:** „In der Straße zeigen“ im Kopf des Baums öffnet die Straße bei der Mitte des Baums;
  „Im Baum zeigen“ im Kopf der Straße öffnet den Baum mit der Hauptperson der Straße als Mitte (bei dir jeweils ohne
  Parameter). Außerdem führt „Im Baum zeigen“ (an
  sichtbaren Fenstern der Straße und im Lebensweg) zu `baum?person=<XREF>`: die Äste bis zu dieser Person werden
  aufgeklappt (der Weg zählt in Zwei-Generationen-Schritten ab dem Grundrand; eigene Aufklappungen verfallen), die
  Person ist hervorgehoben und wird ins Bild geschoben. „Im Baum zeigen“ erscheint nur an Personen, die im Baum
  vorkommen. Die Straße behält `?start=<XREF>` (Einstieg bei einer bestimmten Person, „Nach Hause“ führt zur eigenen).
- **Nicht im Baum:** Ist die Person aus `person=` weder Vorfahre noch Nachkomme noch Partner von dir oder deinen
  Nachkommen (Geschwister, Onkel, Tanten und Partner von Vorfahren gehören nicht dazu), ist sie verborgen, unbekannt oder
  die Angabe ungültig, zeigt der Baum den Grundzustand mit dem Hinweis „Diese Person kommt in deinem Baum nicht vor. Du
  siehst deine eigene Familie.“ – in allen Fällen derselbe Text und dieselbe Seite.
- **Verwandtschaftsnamen** („Urgroßvater“, „Großonkel“ …) enden nach 16 Schritten (Kinship `MAX_STEPS`): sehr ferne
  Vorfahren erscheinen ohne Bezeichnung, bleiben aber im Baum.
- **Datenschutz:** Der Baum folgt denselben Regeln wie die Straße. Verborgene Personen erscheinen als „nicht sichtbar“
  ohne Kennung, Namen und Bild, und der Aufbau endet an ihnen, in beide Richtungen. Hat eine Elternfamilie keinen
  sichtbaren Elternteil, stehen immer zwei „nicht sichtbar“-Kästchen. Ist für das Konto keine Person sichtbar, antwortet
  die Schnittstelle mit 403.

### Kartenkacheln (OpenStreetMap)

Die Karte im Lebensweg lädt Kacheln von `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (mit „© OpenStreetMap-Mitwirkende“).
Das ist die einzige externe Verbindung des Moduls; alles andere (Leaflet, Schrift, Bilder) wird vom eigenen Server
geliefert. Bei diesen Kachelanfragen sendet der Browser die **Herkunft der Seite** (z. B. `https://stammbaum.example.org`)
als Referer mit, ohne Pfad. OSM verlangt das (Kacheln ohne Herkunftsangabe werden gesperrt); webtrees selbst sendet sonst
`Referrer-Policy: same-origin`, deshalb setzt die Karte `referrerPolicy: 'strict-origin'` ausdrücklich. Außerdem sieht
OSM die IP-Adresse der Besucher. Die Karte wird erst beim ersten Lebensweg mit Koordinaten geladen.

## Entwicklung

```bash
composer install          # nur PHPUnit 13 (require-dev, braucht PHP 8.5); im Betrieb wird kein vendor/ gebraucht
vendor/bin/phpunit        # Unit-Tests (laden webtrees' vendor/autoload.php aus ../../vendor)
npm test                  # JS-Tests der DOM-freien Logik (node --test tests/js/*.test.mjs)
bin/paket.sh              # baut ahnen-schaufenster-<version>.zip aus HEAD (ohne vendor/, tests/ usw.)
```

### Prüfungen auf GitHub

Jeder Pull Request und jeder Stand auf `main` durchläuft `.github/workflows/pruefungen.yml`: JS-Syntax und
`npm test`, PHP-Syntax und PHPUnit (PHP 8.5, in einer Kopie von webtrees 2.2.6), `bin/paket.sh` mit
Prüfung des ZIP-Inhalts und den Datenschutz-Wächter. Browser- und Smoke-Tests brauchen einen laufenden webtrees mit
echtem Baum und laufen weiter nur lokal (vor jedem Release).

**Datenschutz-Wächter** (`bin/datenschutz-pruefen.sh [origin/main..HEAD]`): Das Repository ist öffentlich. Das
Skript sucht in allen eingecheckten Dateien und, mit Bereich, in den Commit-Nachrichten nach verbotenen Begriffen
(echte Namen, Orte, die eigene Domain) und lehnt Dateien wie `tests/smoke/baum.sh`, GEDCOM- und SQL-Dateien ab. Die
Liste liegt nie im Repository: lokal in `.datenschutz-liste` (in `.gitignore`, ein Begriff pro Zeile), auf GitHub im
Secret `DATENSCHUTZ_LISTE` mit demselben Inhalt. Nach einer Änderung der Liste das Secret erneuern:
`gh secret set DATENSCHUTZ_LISTE < .datenschutz-liste`. Die Ausgabe nennt nur Datei und Zeile, nie den Begriff.

## Versionen

[Semantic Versioning](https://semver.org/lang/de/): **MAJOR** wenn Links, Konten oder Einstellungen angepasst werden
müssen, **MINOR** für neue Funktionen, **PATCH** für Fehlerbehebungen. Vor 1.0.0 darf auch MINOR noch brechen.

Die Version steht an drei Stellen, `tests/Unit/VersionTest.php` hält sie gleich:
`SchaufensterModule::VERSION`, `latest-version.txt` und die Überschrift in `CHANGELOG.md`.

Arbeitsweise:
1. Entwicklung auf Zweigen, Pull Request nach `main`; Änderungen unter „Unveröffentlicht“ im CHANGELOG sammeln.
2. Release: Version an den drei Stellen erhöhen, „Unveröffentlicht“ zur neuen Versionsüberschrift mit Datum machen,
   nach `main` bringen, dann `git tag -a vX.Y.Z -m "vX.Y.Z"` und `git push origin vX.Y.Z`.
3. `bin/paket.sh` bauen und das ZIP mit `gh release create vX.Y.Z ahnen-schaufenster-X.Y.Z.zip --notes-file …` anhängen.

Update-Hinweis: webtrees liest `latest-version.txt` aus `main` auf GitHub
(`customModuleLatestVersionUrl`) und zeigt in der Modulverwaltung an, wenn eine neuere Version vorliegt. Deshalb kommt
eine neue Nummer erst mit dem Release nach `main`.

## Smoke-Tests (lokale Instanz `https://privat__webtrees.test`, Baum `tree1`)

Die Smoke-Tests prüfen gegen echte Baumdaten. Kennungen und Namen dafür stehen in `tests/smoke/baum.sh`, die **nicht**
eingecheckt wird. Vorlage mit der Beschreibung jedes Werts: `tests/smoke/baum.beispiel.sh` nach `baum.sh` kopieren und
mit Personen aus dem eigenen Baum füllen. Echte Namen gehören nie ins Repository.

Für „Deine Familie“ (`test-familie.sh`, `familie.test.mjs`) braucht `baum.sh` zusätzlich: `PARTNERIN_RELATION` (Beziehungsname
der Partnerin der Testperson, z. B. „deine Ehefrau“), `KIND`, `KIND_RELATION` (ein Kind aus dieser Ehe und sein
Beziehungsname) und `KIND_HAT_FAMILIE` (`true`/`false`: hat dieses Kind selbst eine zählende Familie?). Optional, der
jeweilige Prüfpunkt entfällt sonst: `VERBORGEN_KARTE_PERSON` (eine Person, in deren Familie für `test-pfad` jemand
verborgen ist) sowie `PEDI_ELTERNTEIL`, `PEDI_KIND`, `PEDI_VERMERK` (adoptiertes oder Pflegekind mit erwartetem
Vermerk). Die Bedeutung jedes Werts steht in `tests/smoke/baum.beispiel.sh`.

```bash
tests/smoke/setup-testkonten.sh   # legt die Testkonten an (idempotent)
tests/smoke/test-anmeldung.sh     # Anmeldung und Startperson
tests/smoke/test-station.sh       # Station-Endpunkt, Verwandtschaft, verborgene Personen (braucht jq)
tests/smoke/test-leben.sh         # Lebensweg-Endpunkt (Diaschau + Karte), verborgene Personen (braucht jq)
tests/smoke/test-familie.sh       # Familien-Endpunkt: Partner und Kinder, Heirat, Beziehungsnamen, Konto ohne Person, verborgene Personen, Vermerk (braucht jq)
tests/smoke/test-ansicht.sh       # Ansicht speichern (204/400/401, Umleitung bei falschem Token), Seitenkopf, ?abgelaufen=1
tests/smoke/test-baum.sh          # Graph-Endpunkt und Baum-Seite: Formprüfung, Erreichbarkeit, imBaum, ?person=/?mitte=/?von=, Straße ?start=, verborgene Personen (braucht jq)
source tests/smoke/lib.sh         # login, get, get_json, get_status, assert_eq
```

Browser-Tests mit Playwright (Entwicklungsabhängigkeit, `npm install`), ebenfalls gegen die lokale Instanz mit dem
Testkonto `test-patrick` (`BASE_URL`, `KONTO`, `PASSWORT` überschreibbar):

```bash
node --test tests/browser/ansicht.test.mjs   # Abläufe des Ansicht-Menüs; setzt das Konto am Ende auf aus/100 zurück
node --test tests/browser/baum.test.mjs      # Baum-Ansicht: Aufklappen, Umschalter, Stern/Nach Hause, ?person=, Telefon, Tastatur, Kontrast (WebKit: BROWSER=webkit)
node --test tests/browser/strasse-baum.test.mjs  # Straße ↔ Baum: Kopf-Link, „Im Baum zeigen“ an Fenstern und im Lebensweg, ?start=
node --test tests/browser/familie.test.mjs   # „Deine Familie“: Paar im Startfenster, Gabelung, automatisches Weiterfolgen, Kante beim Laden/Wählen, „Vorfahren von …“, „Nach Hause“, Neustart, Kontrast/Schrift, Tastatur, Fehlerfälle (401/403/5xx)
npm run stil:aufnehmen                       # Stil-Schnappschuss nach tests/browser/ergebnis/ (mit --ohne-nachkommen, siehe unten)
npm run stil:vergleichen                     # vergleicht tests/browser/basis/ mit ergebnis/, Ausnahmen in erlaubt.json
npm run stil:aufnehmen-voll                  # Schnappschuss mit linker Seite nach tests/browser/basis-familie/ (Basis für spätere Versionen)
```

`familie.test.mjs` liest seine Testdaten zur Laufzeit aus `tests/smoke/baum.sh` (fehlt die Datei, werden die Tests mit
Grund übersprungen) und schreibt die Ansicht nie ins Konto. Der Stil-Schnappschuss `stil:aufnehmen` läuft mit
`--ohne-nachkommen`: Das blendet `div.nachkommen` (die linke Seite, die es in 0.2.0 nicht gab) aus, damit sich die
rechte Seite weiter mit der 0.2.0-Basis vergleichen lässt; gewollte Abweichungen rechts stehen in `erlaubt.json`.

Die Schnappschuss-Ordner `tests/browser/basis/`, `tests/browser/basis-familie/` und `tests/browser/ergebnis/` werden nicht eingecheckt.

Testkonten (Passwort `schaufenster-test`): `test-patrick` (Mitglied, `ICH`),
`test-ohne-person` (Mitglied, keine Person), `test-ohne-rolle` (keine Rolle, `ICH`),
`test-unverifiziert` (E-Mail unbestätigt) und `test-ungenehmigt` (nicht freigeschaltet), beide Mitglied mit `ICH`,
`test-pfad` (Mitglied, `ICH`, Beziehungs-Datenschutz `RELATIONSHIP_PATH_LENGTH` = 1: Lebende nur bis Pfadlänge 1 sichtbar).
Die Konten werden ausschließlich über die webtrees-CLI (`php index.php user …`) angelegt.

## JSON-Endpunkte

- `GET /tree/tree1/schaufenster/api/station/{xref}[?family={xref}]` → `{station: …|null}`: Elternpaar des Kindes `{xref}`
  mit weiteren Ehen (Scheiben), Geschwistern (Seitengasse, `half` für Halbgeschwister) und weiteren Elternfamilien
  (`alternatives`). Verwandtschaft (`relation`, immer deutsch) und `directLine` beziehen sich auf die mit dem Konto
  verknüpfte Person; ohne sie ist `relation` immer `""` und `directLine` immer `false`. Verborgene Personen: nur `{visible:false}`. Unbekanntes oder verborgenes `{xref}`:
  `{station:null, hidden:true}`. Nicht angemeldet: 401 `{error:"anmeldung"}`.
- `GET /tree/tree1/schaufenster/api/leben/{xref}` → `{person, slides, route}`: Lebensweg als Diaschau. Dias aus den
  eigenen Fakten, den Fakten der eigenen Ehen (`own:true`) und den Ereignissen naher Verwandter, wie sie der
  Fakten-Reiter von webtrees zeigt (`own:false`), nur was webtrees dem Benutzer zeigt. Je Dia: `id`, `sortKey`
  (julianischer Tag oder `null`), `date`, `title` (deutsch), `text` (Wert, z. B. Beruf), `place`, `point` (aus
  `PLAC/MAP/LATI/LONG`), `persons` (nur sichtbare: `xref`, `name`, `relation`, `directLine`), `media`
  (`image`/`pdf`/`link`), `notes`, `sources`. Sortiert nach Datum, Dias ohne Datum am Ende; danach „Bilder und
  Dokumente“ (Medien an der Person und an ihren sichtbaren Ehen, die an keinem Dia hängen) und „Geschichte“ (Notizen
  der Person und ihrer sichtbaren Ehen, dazu als `sources` die Quellen am Personendatensatz; ohne Notizen heißt das Dia
  „Quellen“, `id` `quellen`). Notizen, die nur aus Importkennungen bestehen („Referenznummer: MH:…“), entfallen;
  Medientitel, die wie Dateinamen aussehen, werden zu `""` (das Frontend zeigt dann „Foto“/„Dokument“).
  `route`: Punkte der eigenen Dias, gleiche aufeinanderfolgende Punkte einmal. Unbekannt oder verborgen:
  `{person:null, hidden:true}`. Nicht angemeldet: 401 `{error:"anmeldung"}`.
- `GET /tree/tree1/schaufenster/api/familie/{xref}` → `{family: {person, families: [{family, spouse|null, marriage|null,
  children: […]}]}|null}`: die linke Seite („Deine Familie“). `person` ist die Karte der Person `{xref}`; `families` sind
  ihre Ehefamilien (`family` = Kennung der Familie), je Familie der Partner (`spouse`, `null` bei unbekanntem Partner),
  die Heirat (`marriage` mit `date`, `place`, sonst `null`) und die Kinder. Jedes sichtbare Kind ist eine Personenkarte
  mit `hasFamily` (zählt eine eigene Familie des Kindes? Dann lädt das Frontend sie beim Schild des Kindes) und bei
  Adoptiv-/Pflegekindern mit `note` („adoptiert“, „Pflegekind“, „gesiegelt“, „Milchkind“; leibliche Kinder ohne `note`).
  **Regel „Familie zählt“:** Eine Ehefamilie erscheint nur, wenn sie für den Benutzer sichtbar ist **und** einen
  sichtbaren Partner oder mindestens ein sichtbares Kind hat; zählt keine Familie, ist `family` `null`. Verborgene
  Personen (Partner oder Kinder) stehen als `{visible:false}` da und zählen für die Regel nicht. Verwandtschaft
  (`relation`, deutsch) und `directLine` beziehen sich wie bei `station` auf die mit dem Konto verknüpfte Person. Ein
  unbekanntes oder verborgenes `{xref}` ergibt `{family:null, hidden:true}` (dieselbe Antwort, damit nichts über die
  Existenz verraten wird); eine sichtbare Person ohne zählende Familie `{family:null}`. Nicht angemeldet: 401
  `{error:"anmeldung"}`; angemeldet ohne Zugang zum Baum oder ohne sichtbare Startperson: 403 (wie bei `station`).
- `GET /tree/tree1/schaufenster/api/baum` (ohne XREF, ohne Parameter) → `{graf: …}`: der Graph aller Personen, die der
  Betrachter erreicht, einmal und vollständig; die Mitte ist immer der Betrachter (Konto-Person, sonst Ersatz-Startperson).
  Format: [docs/baum-json.md](docs/baum-json.md). Dieselben Daten steckt die Baum-Seite `baum[?person=<XREF>]` in
  `data-graf`; `person=` bestimmt dort nur `data-ziel` (der Browser klappt die Äste dorthin auf, oder zeigt den Hinweis).
  Mit `mitte=<XREF>` trägt die Seite den Graphen um diese sichtbare Person (die API kennt nur den Betrachter).
  Verborgene Personen stehen nie mit Kennung darin. Nicht angemeldet: 401 `{error:"anmeldung"}`; ohne Zugang zum Baum
  oder ohne sichtbare Person: 403.
- `POST /tree/tree1/schaufenster/api/ansicht` (Formularfelder `kontrast=an|aus`, `schrift=100|125|150|200`, `_csrf`)
  → 204 ohne Inhalt, speichert die genannten Werte am Konto. Ungültige oder fehlende Werte: 400, es wird nichts
  gespeichert. Nicht angemeldet: 401. Einen falschen CSRF-Token fängt webtrees vorher ab (Umleitung). Die erlaubten
  Werte stehen nur in `Service/Ansicht`.

## Frontend (Straße und Lebensweg)

- `resources/js/abmelden.js`: Abmelden per Ajax an webtrees' Logout-Route, danach Schaufenster-Anmeldung; läuft auch
  allein auf den Hinweisseiten. 403 der Endpunkte (kein Zugang mehr) zeigen Straße und Lebensweg als ruhigen Hinweis mit
  „Abmelden“ statt „Nochmal versuchen“.
- `resources/js/main.js` (Einstieg) → `street.js` (`mountStreet(root, {apiBase, start, onOpenPerson, silhouettes, loginUrl})`)
  und `life.js` (`openLife(xref, {apiBase, onNavigate, onRestartFrom, isOnStreet, isStart?, origin?, inertRoot?, silhouettes?, loginUrl?})`)
  → `map.js` (`createRouteMap(el, route, {onSelect?, onFail?})` → `{highlight, playTo, resize, destroy}` oder `null`),
  `dom.js` (`el()`, `reducedMotion()`, `narrowScreen()`), `model.js` (DOM-freie Logik, `npm test`).
  Die Asset-Route von webtrees trägt den Dateipfad als Query-Parameter, relative ES-Importe lösen dort nicht auf: Die
  Module importieren einander über die Import-Map der Seite (`schaufenster/*.js`), die `StreetPage` mit `assetUrl()` füllt.
- Linke Seite „Deine Familie“ (seit 0.3.0): `resources/js/descendants.js` (`nachkommen({api, silhouettes, onOpenPerson, …})`
  → `{element, neustart, verbinden, zeigen}`) baut den Behälter `div.nachkommen` als erstes Kind der Bahn. Seit 0.4.0 ist
  die linke Seite wie die rechte gebaut: Das Startfenster zeigt die Startperson mit Partner (`Street.startPaar()`, eine
  Scheibe je Ehe, gefüllt aus der Antwort der Familien-API über `onFamilie(vorhanden, family)`). Abschnitt 0
  (`section.familie.familie-start`) ist nur die Gabelung der Startperson (`nav.gabelung.gabelung-links`): ein
  Wegweiser-Schild `button.gabel[data-xref]` je Kind (`aria-pressed`, Klasse `gewaehlt`), bei mehreren Ehen nach Ehen
  gruppiert mit „mit *Partner*“ (`.gabel-gruppe`); verborgene Kinder sind ein nicht wählbares Schild „nicht sichtbar“
  ohne Kennung. Abschnitt n ≥ 1 ist das Fenster des gewählten Kindes (Kind mit Partner, eine Scheibe je Ehe; ohne
  eigene Familie das Kind allein, ohne Anfrage) und links davon die Gabelung seiner Kinder. Wie rechts der Vaterlinie
  folgt die Straße links von selbst dem ersten sichtbaren Kind (`weiter()`, ohne Hinscrollen; wie rechts erst, wenn der Abschnitt bis auf 320 px ins Bild kommt – `vormerken()`, ein
  IntersectionObserver –, und nie zu einer Person, die schon auf der Straße steht); ein anderes Schild
  verwirft den Zweig ab dort und folgt wieder von selbst. Unter jedem angeheirateten Partner (linke Fenster und
  Startfenster) beginnt „→ Vorfahren von *Vorname*“ (`vorfahrenKnopf()` in `karte.js`, `button.vorfahren-knopf`) die
  Straße bei ihm (`onRestartFrom`).
  `karte.js` (`panes()`, `karten()`) liefert Personenkarte und Scheiben gemeinsam für beide Seiten (`street.js` und
  `descendants.js`). `DescendantState` in `model.js` ist der DOM-freie Zustand (Antworten und Wahl je Fensterindex,
  Zähler `epoch` gegen späte Antworten). Weil Inhalt links vom Startfenster die Bahn verschiebt, gibt es genau eine
  **Scroll-Korrektur** (`korrigieren()`): Sie setzt `scrollLeft` auf den Stand vor der Änderung plus die Differenz der
  Behälterbreite, synchron nach jedem Einfügen/Entfernen und aus einem `ResizeObserver` (Schriftstufe, schmale Ansicht).
  Der Stand vor der Änderung wird beim Scrollen nur übernommen, solange die Behälterbreite unverändert ist; sonst ist das
  Scrollen das Klemmen des Browsers an das neue Maximum und würde die Korrektur verfälschen.
  Damit die Bahn so weit scrollen kann, hält die **Endpolsterung** `--nachkommen-rest` (CSS-Variable an der Bahn, fließt in
  `padding-right`) rechts gerade so viel Platz frei, dass das Startfenster an den linken Rand passt. Ohne `opts.familie`
  verhält sich `Street` wie in 0.2.0. Der Verweis „‹ Deine Familie“ (bei anderen Startpersonen „‹ Familie“) am
  Startfenster erscheint erst, wenn die Familie der Startperson da ist, oder wenn ihr Laden scheitert (dann führt er zur
  Fehlermeldung, ggf. mit „Nochmal versuchen“, die sonst außer Sicht links läge). Zugängliche Namen: der Verweis heißt
  „Deine Familie zeigen“ bzw. „Familie von *Vorname* zeigen“ (ohne Vornamen „Familie zeigen“), ein Kind-Schild
  „*Beziehung*: *Name* zeigen“; mit linker Seite heißt der Pfeil ‹ „Nach links, Richtung Gegenwart und Familie“ (sonst „Zurück in die
  Gegenwart“). `StreetPage` legt die Familien-API als
  `data-familie` ab. Hoher Kontrast, Schriftstufen und die schmale Ansicht gelten über dieselben Farb-Tokens und `rem`-Größen
  wie rechts.
- Verwandtschaftsnamen (`Kinship`) werden nur bis **16 Schritte** (`Kinship::MAX_STEPS`) Abstand vom angemeldeten
  Benutzer gesucht. Beginnt die Straße neu bei einem sehr frühen Vorfahren (z. B. zehn Generationen zurück), liegen viele
  seiner Nachkommen weiter weg: Sie erscheinen mit Name und Daten, aber ohne Verwandtschaftsnamen (`relation` leer). Das
  ist so entschieden (Eng-Review D9), die Grenze gilt rechts genauso.
- Ansicht: `layout.phtml` setzt am `<html>` die Kontowerte `data-kontrast`/`data-schrift` und `data-csrf` (nur
  angemeldet) und lädt `resources/js/kopf.js` als klassisches Skript im Kopf: Es nimmt ohne Kontowert den
  Browserwert, leitet `data-kontrast-aktiv` und `data-schmal` (Fensterbreite ÷ Schriftfaktor ≤ 760 px) ab und setzt die
  `theme-color`. `resources/js/ansicht.js` (ohne Importe, `mountAnsicht(platz, vor)`) klont die vom Server gerenderte
  Schablone `<template id="ansicht-menue">` in Kopfzeile, Lebensweg-Werkzeugleiste und Hinweisseiten und speichert
  über `api/ansicht`; bei abgelaufener Anmeldung führt die Meldung auf `/schaufenster?abgelaufen=1`.
- `StreetPage` legt in `#strasse` ab: `data-start-card` (PersonCard der Startperson, JSON), `data-api` (Station-API mit
  `XREF-PLATZHALTER`), `data-leben` (Lebensweg-API, ebenso), `data-leaflet` (`{js, css}`), `data-login`, `data-abmelden` (Logout-Route), `data-silhouetten`.
- Straße: `isOnStreet(xref)`, `navigateTo(xref)` (gleitet zum Fenster, hebt die Karte kurz hervor),
  `restartFrom(xref, card)` (Straße beginnt neu bei `card`; Knopf „Nach Hause“ führt heim). Verwandtschaft und direkte
  Linie bleiben auf den angemeldeten Benutzer bezogen.
- Lebensweg: Die angeklickte Karte zoomt (FLIP, 400 ms) zur Vollansicht. Diaschau mit Pfeilen, Punktleiste,
  Pfeiltasten und Wischen; datierte Dias zuerst. Familienereignisse gedämpft mit „in der Familie“. Bilder groß (Klick:
  Großansicht), PDFs im Rahmen mit dem PDF-Betrachter des Browsers (mobil neuer Tab), externe Verweise nur http(s).
  Genannte Personen: auf der Straße → Straße gleitet hin; sonst deren Lebensweg mit „Zurück zu …“. Jeder Lebensweg
  außer dem der aktuellen Hauptperson hat „★ Zur Hauptperson machen“: Die Straße beginnt bei dieser Person (nicht
  gemerkt); „⌂ Nach Hause“ führt immer zur eigenen Person zurück. Schließen: ×, Esc, Wischen nach unten (mobil).
- Karte: Leaflet 1.9.4 (`resources/vendor/leaflet`, BSD-2-Clause, unverändert aus dem offiziellen Release, wird erst
  beim ersten Lebensweg mit Koordinaten geladen). Kacheln von `tile.openstreetmap.org` mit „© OpenStreetMap-Mitwirkende“.
  Weil webtrees `Referrer-Policy: same-origin` sendet, setzen die Kacheln `referrerPolicy: 'strict-origin'` (OSM sperrt
  Kacheln ohne Herkunftsangabe); an OSM geht nur der Ursprung der Seite, kein Pfad.
