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

## Completed
