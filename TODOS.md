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

- **P3 – Tests der linken Seite robuster (0.3.1)**
  - **What:** (a) Feste Pausen in `tests/browser/familie.test.mjs` (400–800 ms; `linksRuhig()` wartet schon auf das Ende des Ladens) durch Warten auf einen stabilen Zustand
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
  - **What:** (a) `:hover`-Verschiebung von `.gabel`, `.familie-verweis` und `.vorfahren-knopf` nur bei echter Maus
    (`@media (hover: hover) and (pointer: fine)`), damit sie auf Touchgeräten nicht „klebt“. (b) Mit Screenreader prüfen,
    ob die Abschnitte der linken Seite vor dem Startfenster vorgelesen werden dürfen (DOM-Reihenfolge wegen `row-reverse`).
  - **Why:** Touch-Bedienung und Vorlesereihenfolge.
  - **Pros:** einheitliches Verhalten aller Knöpfe.
  - **Cons:** ändert den Stil-Schnappschuss der bestehenden Gabel-Knöpfe.
  - **Context:** Ship-Review 0.3.0 (Design-Checkliste); (b) bei `/design-review` mit Screenreader klären.
  - **Depends on:** nichts.

## Baum

- **P2 – Aufklappen der Äste im Baum (0.5.1)**
  - **What:** „▲ mehr“ / „▼ mehr“ an den Rand-Ästen lädt 2 weitere Generationen dieses Astes; „weniger“ klappt zurück.
  - **Why:** weit zurückschauen und sich selbst gleichzeitig im Bild behalten.
  - **Pros:** ursprünglicher Wunsch aus der Planung (C2).
  - **Cons:** Teilbaum-Einsetzen mit relativen Pfadschlüsseln, Layout einseitig gewachsener Äste, API-Grenzen (oben ≤ 4).
  - **Context:** im Eng-Review 0.5.0 verschoben (D9). Regeln stehen im Designdokument `docs/designs/baum-sanduhr.md` (Abschnitt Aufklappen, R3-1/R3-2). Einstieg: `resources/js/baum-modell.js`, `src/Service/TreeBuilder.php`.
  - **Depends on:** 0.5.0 veröffentlicht.

- **P3 – Umschalter an inneren Knoten (0.5.1)**
  - **What:** „Ehe 1 von 2 ⇄“ an Kindern und „⇄ Adoptiveltern“ an Vorfahren direkt im Baum umschalten (heute nur an der Mitte, sonst Hinweis + Klick zur Mitte).
  - **Why:** ein Klick weniger.
  - **Pros:** nutzt dieselbe Teilbaum-Mechanik wie das Aufklappen.
  - **Cons:** Teilbaum-Ersatz, Aufklappungen darunter verfallen.
  - **Context:** verschoben per D10. **Depends on:** Aufklappen (0.5.1).

- **P3 – Zurück stellt den ganzen Baumzustand wieder her (0.5.1)**
  - **What:** Browser-Zurück/Vor stellt neben der Mitte auch Aufklappungen und Umschalter aus `history.state` wieder her.
  - **Why:** Komfort beim Hin- und Herwandern.
  - **Pros:** fühlt sich „perfekt“ an. **Cons:** Nachladen in fester Reihenfolge, Teilfehler.
  - **Context:** verschoben per D1. **Depends on:** Aufklappen und innere Umschalter.

- **P3 – Pfeiltasten-Wandern im Baum**
  - **What:** Mit Pfeiltasten von Kästchen zu Kästchen (hoch = Eltern, runter = Kinder, seitlich = Nachbarn).
  - **Why:** schnellere Tastaturbedienung. **Pros:** ergänzt den Grundumfang aus 0.5.0. **Cons:** eigene Fokuslogik, Vorleser-Ansagen.
  - **Context:** D8 (Grundumfang Tab/Enter in 0.5.0). **Depends on:** 0.5.0.

- **P3 – Druckfassung des Baums**
  - **What:** Baum als druckbare Ahnentafel (SVG/PDF) auf demselben Layout-Modell.
  - **Why:** Verwandte möchten ihn aufhängen oder verschenken.
  - **Pros:** baut auf `baum-modell.js` auf. **Cons:** Druck-CSS, Seitenumbrüche, hochaufgelöste Bilder, eigener Testaufwand.
  - **Context:** Ansatz C aus der Planung (D12). **Depends on:** 0.5.0 fertig.

## Completed

## Wartung

- **P3 – Leaflet von Hand aktuell halten**
  - **What:** `resources/vendor/leaflet/` ist von Hand eingecheckt; Dependabot sieht es nicht. Bei jedem Release kurz
    nach einer neuen Leaflet-Version (Sicherheitshinweise) schauen.
  - **Why:** sonst bleibt eine alte Bibliothek unbemerkt im Paket.
