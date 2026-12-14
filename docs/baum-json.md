# Graph-JSON

Antwort von `GET /tree/tree1/schaufenster/api/baum` (`TreeApi`, ohne XREF, ohne Parameter) und Inhalt des Attributs
`data-graf` auf der Baum-Seite. Beispiel mit erfundenen Daten: `tests/fixtures/baum-graf.json`.

Der Graph enthält alle Personen, die von der Mitte aus erreichbar sind, einmal und vollständig. Was davon zu sehen ist
(Aufklappen, Umschalten von Ehe und Elternfamilie), entscheidet der Browser (`resources/js/baum-modell.js`); er lädt
dafür nichts nach. Pfadschlüssel (`m`, `m.V`, `m.k0.p` …) kennt nur der Browser, der Server nicht.

## Aufbau

```json
{
  "graf": {
    "mitte": "I1",
    "personen": {
      "I1": {"card": {"visible": true, "xref": "I1", "name": "…", "imBaum": true},
             "elternfamilien": [{"family": "F2", "label": "Leibliche Eltern"}, {"family": "F9", "label": "Adoptiveltern"}],
             "elternVerborgen": false,
             "ehen": ["F1", "F7"]},
      "I2": {"card": {"…": "…"}, "elternfamilien": [], "elternVerborgen": true, "ehen": []}
    },
    "familien": {
      "F2": {"V": "I2", "M": false, "kinder": []},
      "F1": {"V": "I1", "M": "I3", "kinder": ["I5", false, "I6"]}
    }
  }
}
```

- `mitte`: XREF der Mitte. Die Mitte ist immer der Betrachter: die mit dem Konto verknüpfte Person, ohne sie die
  Ersatz-Startperson (`StartPerson::forUser()`). Sie ist immer sichtbar; ist für das Konto keine Person sichtbar,
  antwortet die API mit 403 (`{"error": "keine-person"}`).
- `personen` und `familien` sind Objekte (XREF → Eintrag), auch wenn sie leer sind.

## Personen

`personen` enthält genau die von der Mitte aus **erreichbaren** sichtbaren Personen:

- die Mitte,
- alle Vorfahren über **alle** sichtbaren Elternfamilien (Ahnenschwund: eine Person, die über mehrere Wege erreichbar
  ist, steht nur einmal da),
- alle Nachkommen über die zählenden Familien (`FamilyBuilder::countedFamilies()`, Kinder über
  `FamilyBuilder::allChildren()`),
- die Partner der Mitte und jedes Nachkommen in jeder zählenden Ehe.

Geschwister, Onkel, Partner von Vorfahren, Eltern von Partnern usw. sind **nicht** enthalten.

Felder je Person:

- `card`: Ausgabe von `PersonCard::make()`: `visible`, `xref`, `name`, `sex`, `birth` und `death` als
  `{date, place}` oder `null`, `image`, `relation`, `directLine`; dazu `imBaum` (im Graphen immer `true`).
- `elternfamilien`: die sichtbaren Elternfamilien (nur bei Mitte und Vorfahren, sonst `[]`). Reihenfolge: die
  Standardwahl zuerst (die erste leibliche bzw. ohne PEDI, sonst die erste), danach die übrigen in webtrees-Reihenfolge.
  `label` nach Pedigree: „Leibliche Eltern“, „Adoptiveltern“, „Pflegeeltern“, „Siegelungseltern“, „Milcheltern“,
  sonst „Eltern“.
- `elternVerborgen`: `true`, wenn die Person mit mindestens einer Elternfamilie verknüpft ist, aber keine davon sichtbar
  ist. Der Browser zeigt dann zwei Kästchen „nicht sichtbar“. Sonst `false`.
- `ehen`: die zählenden Ehen (nur bei Mitte und Nachkommen, sonst `[]`), in webtrees-Reihenfolge; Standard ist die erste.

Partner tragen immer `elternfamilien: []`, `elternVerborgen: false`, `ehen: []`: sie bekommen keine eigenen Eltern.

## Familien

`familien` enthält jede Familie, die in einem `elternfamilien` oder `ehen` genannt ist, und nur diese.

- `V` (Ehemann) und `M` (Ehefrau): XREF, wenn sichtbar; `false`, wenn verknüpft, aber verborgen; `null`, wenn nicht
  verknüpft.
- Slot-Regel: hat eine Familie **keinen** sichtbaren Elternteil, sind `V` und `M` beide `false`, auch wenn nur ein
  Elternteil (oder keiner) verknüpft ist. Der Browser zeigt dann zwei Kästchen „nicht sichtbar“.
- `kinder`: alle Kinder der Familie in webtrees-Reihenfolge, als XREF oder `false` für verborgene. Nur für Familien aus
  `ehen` gefüllt; bei reinen Elternfamilien `[]` (Geschwister gehören nicht in den Graphen).

Jede XREF in `V`, `M` und `kinder` ist ein Schlüssel von `personen`.

## Datenschutz

- Verborgene Personen erscheinen nie mit XREF, Name oder Geschlecht: nur als `false` in `V`, `M` oder `kinder`.
- Der Graph stoppt an verborgenen Personen in beide Richtungen: nichts über oder unter ihnen.

## Baum-Seite

`baum[&mitte=<XREF>][&von=<XREF>][&person=<XREF>]` bettet den Graphen als `data-graf` ein (`{"graf": …}` wie die API;
mit `mitte=` um diese sichtbare Person, Verwandtschaft weiter vom Betrachter aus) und dazu:

- `data-ziel`: die angefragte XREF, wenn sie die XREF-Form hat; `?`, wenn `person=` angegeben, aber keine gültige
  XREF-Form ist (kommt nie im Graphen vor, der Browser zeigt also den Hinweis); leer ohne oder mit leerem `person=`.
  Der Server prüft nicht, ob die Person
  existiert, sichtbar oder erreichbar ist; ob sie im Graphen vorkommt, entscheidet der Browser.
- `data-meldung`: der feste Hinweis „Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie.“,
  den der Browser zeigt, wenn das Ziel nicht im Graphen ist (nicht erreichbar, verborgen, unbekannt, ungültig).

- `data-home`: XREF des Betrachters (bzw. der Ersatz-Startperson), Ziel von „⌂ Nach Hause“.
- `data-mitte-meldung`: leer, oder „Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.“, wenn
  `mitte=` angegeben war, aber keine sichtbare Person bezeichnet (verborgen, unbekannt, keine Person, ungültige Form;
  die Seite ist für alle diese Fälle gleich und zeigt den Graphen des Betrachters).
- `data-von`: die XREF aus `von=` bei gültiger Form, sonst leer. Der Browser klappt den Weg zu ihr auf; steht sie nicht
  im Graphen, still nichts.

Bis auf `data-ziel` ist die Seite für jedes `person=` gleich.
