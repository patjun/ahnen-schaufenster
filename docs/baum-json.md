# Baum-JSON

Antwort von `TreeApi` und Inhalt des Attributs `data-baum` auf der Baum-Seite. Beispiel:
`tests/fixtures/baum-beispiel.json`; verborgene oder unbekannte Mitte: `tests/fixtures/baum-verborgen.json`.

## Aufbau

- `baum.mitte`: XREF der Mitte.
- `baum.ehe`: gewählte Ehefamilie der Mitte (aus `?ehe=`, sonst die erste zählende), `null` ohne Ehe.
- `baum.ehen`: alle zählenden Ehen der Mitte, nur ab zwei Ehen, sonst `[]`. Bezeichnung `Ehe {i} von {n} ⇄`.
- `baum.familie`: gewählte Elternfamilie der Mitte (aus `?familie=`, sonst die leibliche), `null` ohne Elternfamilie.
- `baum.elternfamilien`: alle sichtbaren Elternfamilien der Mitte, nur wenn es mehrere gibt (oder die gewählte verborgen ist
  und eine sichtbare Alternative existiert), sonst `[]`. Bezeichnungen: „Leibliche Eltern“, „Adoptiveltern“, „Pflegeeltern“ …
- `baum.knoten`: Liste der Karten. Jeder Knoten hat `key` und `card`.

## Schlüssel

| Schlüssel | Bedeutung |
|---|---|
| `m` | Mitte |
| `m.p` | Partner der gewählten Ehe der Mitte |
| `m.V`, `m.M` | Vater, Mutter; rekursiv bis Tiefe 3 (`m.V.M.V`) |
| `m.k<i>` | i-tes Kind der gewählten Ehe (Index über alle Kinder, auch verborgene, in webtrees-Reihenfolge) |
| `m.k<i>.p` | Partner der ersten zählenden Ehe des Kindes |
| `m.k<i>.k<j>` | j-tes Kind dieser Ehe |

Mehr Knoten gibt es nicht: keine Partner der Enkel, keine tieferen Vorfahren.

## Karten

- `card` ist die Ausgabe von `PersonCard::make()`: `visible`, `xref`, `name`, `sex`, `birth` und `death` als
  `{date, place}` oder `null`, `image`, `relation`, `directLine`.
- Verborgene Personen sind genau `{"visible": false}`: keine XREF, kein Name, kein Geschlecht.
- Fehlende Elternteile erscheinen nicht. Ist eine Elternfamilie vorhanden, aber kein Elternteil sichtbar, stehen
  immer zwei verborgene Knoten `V` und `M` da.
- Verborgene Knoten haben keine Eltern, Partner oder Kinder darunter.

## Flags

- `weitereEltern: true` an einem Vorfahren (nicht `m`): außer der gezeigten gibt es eine weitere sichtbare Elternfamilie.
- `weitereEhe: true` an einem Kind (`m.k<i>`): das Kind hat zwei oder mehr zählende Ehen.
- Fehlt ein Flag, ist es falsch. Es wird dann nicht ausgegeben.
- „◇ kommt mehrfach vor“ (Ahnenschwund) gibt der Server nicht aus; der Client berechnet es aus den XREFs.

## Verborgen

Ist die Mitte verborgen, unbekannt, eine Familien-XREF oder keine Person, lautet die Antwort (HTTP 200) für alle
Fälle gleich: `{"baum": null, "hidden": true}`.
