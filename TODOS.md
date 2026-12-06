# TODOS

## Ansicht

- **P2 – Ansicht-Menü auf der Anmeldeseite (0.2.1)**
  - **What:** Kontrast und Schriftgröße schon vor der Anmeldung umschaltbar; Wahl beim Anmelden ins Konto übernehmen.
  - **Why:** Erstbesucher lesen die Anmeldeseite sonst in Normalgröße.
  - **Pros:** vollständige Lösung auch vor dem Login.
  - **Cons:** Merker-Logik, versteckte Formularfelder, Sonderfall geteiltes Gerät (mehrere Konten).
  - **Context:** in 0.2.0 bewusst zurückgestellt; Regeln im Designdokument `docs/designs/ansicht-kontrast-schrift.md` (Abschnitt R5/D7). Einstieg: `src/Http/LoginPage.php`, `src/Http/LoginAction.php`.
  - **Depends on:** 0.2.0 ist veröffentlicht.

## Completed
