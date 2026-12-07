# TODOS

## Ansicht

- **P2 – Ansicht-Menü auf der Anmeldeseite (0.2.1)**
  - **What:** Kontrast und Schriftgröße schon vor der Anmeldung umschaltbar; Wahl beim Anmelden ins Konto übernehmen.
  - **Why:** Erstbesucher lesen die Anmeldeseite sonst in Normalgröße.
  - **Pros:** vollständige Lösung auch vor dem Login.
  - **Cons:** Merker-Logik, versteckte Formularfelder, Sonderfall geteiltes Gerät (mehrere Konten).
  - **Context:** in 0.2.0 bewusst zurückgestellt; Regeln im Designdokument `docs/designs/ansicht-kontrast-schrift.md` (Abschnitt R5/D7). Einstieg: `src/Http/LoginPage.php`, `src/Http/LoginAction.php`.
  - **Depends on:** 0.2.0 ist veröffentlicht.

- **P3 – Reihenfolge beim Speichern, wenn direkt nach der Wahl neu geladen wird (0.2.1)**
  - **What:** Wählt jemand eine Stufe und lädt sofort neu, während die vorige Speicheranfrage noch läuft, können der
    `pagehide`-Beacon und die laufende `keepalive`-Anfrage in beliebiger Reihenfolge ankommen; das Konto behält dann
    womöglich die ältere Wahl, und `kopf.js` übernimmt beim Laden den Kontowert.
  - **Why:** Die Ansicht springt in diesem Fall scheinbar von selbst zurück; man muss noch einmal wählen.
  - **Pros:** Wahl bleibt auch bei schnellem Neuladen sicher erhalten.
  - **Cons:** braucht eine Reihenfolgenummer, die der Server prüft (ältere Anfragen verwerfen), plus Tests.
  - **Context:** im Ship-Review von 0.2.0 von zwei Prüfern unabhängig gefunden, auf Wunsch zurückgestellt.
    Einstieg: `resources/js/ansicht.js` (`speichern`, `pagehide`), `src/Http/AnsichtApi.php`, `src/Service/Ansicht.php`.
  - **Depends on:** 0.2.0 ist veröffentlicht.

## Nachkommen

- **P3 – Wegweiser für die linke Seite (0.3.x)**
  - **What:** Wegweiser-Text im Kopf auch für die gewählten Nachkommen, z. B. „Deine Familie → Anna → Ben“.
  - **Why:** Orientierung, wenn links mehrere Generationen offen sind.
  - **Pros:** man sieht jederzeit, in welchem Zweig man steht.
  - **Cons:** zweite Wegweiser-Logik; Platz im Kopf bei Schrift 200 %.
  - **Context:** in 0.3.0 bewusst zurückgestellt (Eng-Review D10, Designdokument `docs/designs/nachkommen-familie.md`). Einstieg: `resources/js/model.js` (`signpost`), `resources/js/street.js` (`updateSignpost`), `resources/js/descendants.js`.
  - **Depends on:** 0.3.0 ist fertig.

- **P3 – Zweig-Knopf bleibt gedrückt, wenn die Familie des Kindes verschwunden ist (0.3.1)**
  - **What:** Liefert `api/familie` für ein Kind mit `hasFamily: true` beim Klick `{family: null}` (Baum zwischen
    Seitenaufbau und Klick geändert, Familie verborgen), wird der Platzhalter entfernt, die Wahl bleibt aber stehen; jeder
    weitere Klick zeigt nur ein nicht vorhandenes Fenster (`choose()` → `reveal`).
  - **Why:** Knopf hängt, bis man ein anderes Kind wählt.
  - **Pros:** sauberer Zustand auch bei Änderungen im Baum.
  - **Cons:** kleine Änderung in `descendants.js`/`model.js` (Wahl zurücknehmen, kurzer Hinweis) plus Browser-Test.
  - **Context:** im adversarialen Ship-Review von 0.3.0 gefunden, auf Wunsch zurückgestellt. Einstieg:
    `resources/js/model.js` (`choose`), `resources/js/descendants.js` (`load`, Zweig `!response?.family`).
  - **Depends on:** 0.3.0 ist veröffentlicht.

- **P3 – Tests der linken Seite robuster (0.3.1)**
  - **What:** (a) Feste Pausen in `tests/browser/familie.test.mjs` (400–800 ms) durch Warten auf einen stabilen Zustand
    ersetzen (`waitForFunction` auf ruhiges `scrollLeft` bzw. Platzhalter weg). (b) PHPUnit-Test für
    `FamilyBuilder::countedFamilies()` mit verborgenem Partner/verborgenen Kindern, statt nur optionaler Smoke-Variablen.
    (c) Kleine Lücken: Beschriftung des linken Pfeils mit/ohne Nachkommen-Seite; Wiederholen nach Fehler, das
    `{family: null}` liefert, blendet den Verweis wieder aus.
  - **Why:** sporadische Fehlschläge auf langsamen Rechnern; Datenschutzregel sonst nur bei gesetzten Variablen geprüft.
  - **Pros:** verlässlichere Suite.
  - **Cons:** Umbau vieler Wartestellen; Individual-Attrappen für PHPUnit.
  - **Context:** Ship-Review 0.3.0 (Testing-Spezialist, Kern-Checkliste), auf Wunsch zurückgestellt.
  - **Depends on:** nichts.

- **P4 – Hover und Lesereihenfolge (Gestaltung)**
  - **What:** (a) `:hover`-Verschiebung von `.zweig`, `.familie-verweis` und `.gabel` nur bei echter Maus
    (`@media (hover: hover) and (pointer: fine)`), damit sie auf Touchgeräten nicht „klebt“. (b) Mit Screenreader prüfen,
    ob die Familienfenster vor dem Startfenster vorgelesen werden dürfen (DOM-Reihenfolge wegen `row-reverse`).
  - **Why:** Touch-Bedienung und Vorlesereihenfolge.
  - **Pros:** einheitliches Verhalten aller Knöpfe.
  - **Cons:** ändert den Stil-Schnappschuss der bestehenden Gabel-Knöpfe.
  - **Context:** Ship-Review 0.3.0 (Design-Checkliste); (b) bei `/design-review` mit Screenreader klären.
  - **Depends on:** nichts.

## Completed
