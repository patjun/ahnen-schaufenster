# Änderungen

Alle nennenswerten Änderungen am Ahnen-Schaufenster. Versionen nach [Semantic Versioning](https://semver.org/lang/de/):
**MAJOR** bei Änderungen, nach denen Links, Konten oder Einstellungen angepasst werden müssen; **MINOR** für neue
Funktionen; **PATCH** für Fehlerbehebungen.

## [0.5.0] – 2026-12-14

Die Baum-Ansicht („Sanduhr“): du in der Mitte, oben deine Vorfahren, darunter deine Nachkommen, mit Aufklappen statt
Mitte-Wechsel.

### Neu
- **Baum-Ansicht („Sanduhr“)** unter `/tree/tree1/schaufenster/baum`. Du bist die Mitte (die mit dem Konto
  verknüpfte Person, ohne sie die Standardperson des Baums), bis du mit ★ eine andere wählst. Im Grundzustand zeigt der Baum drei Generationen Vorfahren
  nach oben und Kinder und Enkel mit den Partnern nach unten. Die Ebenen bleiben stehen. Verschieben und Zoomen mit
  Ziehen, Mausrad, Zwei-Finger-Geste sowie ＋ － und ⊙ Mitte.
- **Aufklappen:** „▲ mehr“ an jedem Rand-Ast der Vorfahren und „▼ mehr“ an jedem Rand-Ast der Nachkommen (nur, wenn
  dahinter etwas Sichtbares liegt) zeigen je zwei weitere Generationen, ohne Obergrenze; „weniger“ klappt wieder zu.
  Das betätigte Kästchen bleibt an seiner Bildschirmstelle, die übrigen gleiten an ihre neuen Plätze. Partner stehen
  als Einzelkästchen ohne eigene Eltern, auch am Rand.
- **Umschalter an jedem Kästchen:** „Ehe 1 von 2 ⇄“ an dir und jedem Nachkommen mit mehreren Ehen (darunter nur die
  Kinder dieser Ehe), „⇄ Adoptiveltern“ (bzw. die Art der nächsten Familie) an jedem Vorfahren mit weiterer sichtbarer
  Elternfamilie. Umschalten ersetzt nur diesen Ast; Aufklappungen darin verfallen. „◇ kommt mehrfach vor“ markiert
  Vorfahren, die über mehrere Linien erscheinen.
- **Lebensweg:** Ein Klick oder Tipp auf ein sichtbares Kästchen öffnet den Lebensweg der Person; Personenlinks im
  Lebensweg öffnen im Baum deren Lebensweg.
- **Einmal laden:** Die Seite bringt den Graphen aller erreichbaren Personen mit; Aufklappen und Umschalten laufen im
  Browser, ohne Nachladen und ohne Einträge im Verlauf. Neuladen und geteilte Links zeigen den Grundzustand (mit
  `person=` den aufgeklappten Weg zu dieser Person, mit `mitte=` die gewählte Mitte).
- **„Im Baum zeigen“** an sichtbaren Fenstern der Straße und im Lebensweg, aber nur an Personen, die im Baum vorkommen
  (Vorfahren, Nachkommen, Partner von dir und deinen Nachkommen). `baum?person=<XREF>` klappt die Äste bis zu dieser
  Person auf, hebt sie hervor und schiebt sie ins Bild. Ist sie nicht erreichbar, verborgen oder unbekannt, zeigt der
  Baum den Grundzustand mit dem Hinweis „Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie.“
  (immer derselbe Text und dieselbe Seite).
- **Andere Mitte mit dem Stern:** ★ oben rechts in jedem sichtbaren Kästchen und „★ Zur Mitte machen“ im Lebensweg
  laden den Baum mit dieser Person als Mitte (`baum?mitte=<XREF>`); der Weg zur bisherigen Mitte ist aufgeklappt.
  Zurück im Browser und Neuladen behalten die Mitte. **„⌂ Nach Hause“** im Kopf führt zurück zu deinem Baum.
- **Wechsel zwischen den Ansichten im Kopf:** „In der Straße zeigen“ im Baum öffnet die Straße bei der Mitte,
  „Im Baum zeigen“ in der Straße den Baum mit der Hauptperson der Straße als Mitte.
- **Tastatur:** Die Reihenfolge mit Tab folgt dem Aufbau, Enter öffnet den Lebensweg. Hoher Kontrast und die
  Schriftstufen gelten auch hier.
- **Straße bei einer bestimmten Person:** `?start=<XREF>` öffnet die Straße bei dieser Person; „Nach Hause“ führt
  dann zurück zur eigenen Person.
- **Schnittstelle** `GET /tree/tree1/schaufenster/api/baum` (ohne XREF, ohne Parameter) liefert den Graphen des
  Betrachters, Format in `docs/baum-json.md`. Die Baum-Seite trägt ihn als `data-graf`.
- **Verwandtschaftsnamen** („Urgroßvater“ …) enden nach 16 Schritten; sehr ferne Vorfahren erscheinen im Baum ohne
  Bezeichnung.

### Geändert
- Verborgene Personen kommen überall nur noch als `{"visible": false}` aus dem Server, ohne Kennung (XREF), Namen
  und Geschlecht.
- Verborgene Elternfamilien verraten ihre Kennung nicht mehr.
- Der Stammbaum endet an verborgenen Personen, in beide Richtungen.
- Hat eine Elternfamilie keinen sichtbaren Elternteil, zeigt die Straße immer zwei Kästchen „nicht sichtbar“.

### Entwicklung
- Automatische Prüfungen auf GitHub für jeden Pull Request: JavaScript- und PHP-Tests (PHP 8.5 mit webtrees
  2.2.6), Syntaxprüfung, Paketinhalt und ein Datenschutz-Wächter gegen echte Namen im Repository
  (`bin/datenschutz-pruefen.sh`). Dazu wöchentliche Dependabot-Aktualisierungen.
- PHP 8.5 als Zielversion (webtrees 2.2.6 unterstützt PHP 8.3 bis 8.5), PHPUnit 13.

## [0.4.0] – 2026-12-11

Die linke Seite ist jetzt wie die rechte gebaut: Paar in der Mitte, links die Nachkommen.

### Neu
- **Paar in der Mitte:** Das Startfenster zeigt die Startperson mit Partner, wie die Elternpaare rechts. Mehrere Ehen
  lassen sich umblättern.
- **Links geht die Straße weiter wie rechts:** neben dem Startfenster Wegweiser-Schilder für die Kinder („Deine
  Tochter · Anna“), links davon das Fenster des Kindes mit seinem Partner, dann wieder Schilder für die Enkel und so
  weiter. Die Straße folgt von selbst dem ersten Kind (sein Schild ist golden, wie rechts die Vaterlinie) – wie rechts
  Generation für Generation erst beim Hinscrollen; ein anderes Schild ersetzt den Weg ab dort. Kinder ohne eigene Familie stehen allein im Fenster. Bei mehreren Ehen sind die
  Schilder nach Ehen gruppiert („mit …“), verborgene Kinder erscheinen als Schild „nicht sichtbar“.
- **„→ Vorfahren von …“** unter jedem angeheirateten Partner (im Startfenster und in den Fenstern links): Die Straße
  beginnt bei ihm, rechts erscheinen seine Eltern und weiteren Vorfahren.
- **„⌂ Nach Hause“** oben links: erscheint, sobald man sich verlaufen hat (Straße beginnt bei jemand anderem, oder das
  eigene Fenster ist aus dem Bild gescrollt), und führt zur eigenen Person zurück. Ersetzt „Zurück zu dir“.
- **„★ Zur Hauptperson machen“** im Lebensweg jeder Person außer der aktuellen Hauptperson, auch bei Vorfahren auf der
  Straße. Die Wahl wird nicht gemerkt; „Nach Hause“ hebt sie auf. Ersetzt „Von hier aus weiterbummeln“.

### Behoben
- Im Lebensweg lag die Karte in Safari über dem Menü „Ansicht“ (seit 0.2.0).
- Wechsel der Schriftgröße von „Riesig“ zurück auf „Normal“ verschob die Straße, wenn links viel stand.

## [0.3.0] – 2026-12-06

„Deine Familie“: die Nachkommen links vom Startfenster.

### Neu
- **Deine Familie** links vom Startfenster: oben das Paar, darunter die Kinder. Mehrere Ehen erscheinen als weitere
  Scheiben, Kinder ohne gemeinsamen Partner stehen für sich.
- Unter einem Kind mit eigener Familie führt der Knopf „‹ Familie“ eine Generation weiter nach links; so geht es über
  Enkel und Urenkel immer weiter. Ein anderes Kind zu wählen schließt den bisherigen Zweig.
- Am Startfenster verweist „‹ Deine Familie“ nach links (bei anderen Startpersonen „‹ Familie“); er erscheint nur,
  wenn es dort etwas zu sehen gibt.
- Adoptiv- und Pflegekinder tragen einen Vermerk („adoptiert“, „Pflegekind“, „gesiegelt“, „Milchkind“).
- Gilt für jede Startperson, auch nach „Von hier aus weiterbummeln“: Die Straße beginnt neu, und links steht die
  Familie der neuen Startperson.
- Hoher Kontrast, große Schrift und schmale Ansicht gelten auch auf der linken Seite; die Bedienung per Tastatur ist
  dieselbe wie rechts.
- Wer etwas links nicht sieht: Es gelten die Datenschutzregeln von webtrees (Lebende sind für Mitglieder sichtbar;
  die Einstellung „Beschränken auf Personen in der Nähe“ am Konto kann sie einschränken). Verborgene Personen
  erscheinen als „nicht sichtbar“, ohne Namen, Daten und Bild.
- Verwandtschaftsnamen („deine Tochter“, „dein Enkel“) gibt es für Personen bis 16 Schritte Abstand; bei entfernten
  Nachkommen eines sehr frühen Vorfahren zeigt das Fenster Name und Daten, aber keine Verwandtschaftsbezeichnung.

### Geändert
- Karten und Scheiben werden für beide Seiten gemeinsam gebaut (`resources/js/karte.js`); keine sichtbare Änderung
  rechts.

## [0.2.0] – 2026-12-06

Ansicht für schwächeres Sehen.

### Neu
- Knopf „Ansicht“ oben rechts neben „Abmelden“ (auch im Lebensweg und auf Hinweisseiten) mit einem Menü:
  - **Hoher Kontrast:** weiß auf Schwarz mit gelben Akzenten, Texte mindestens 7:1, alle Rahmen mindestens 3:1;
    die Karte zeichnet Linie und Punkte in Gelb mit schwarzem Saum.
  - **Schriftgröße** in vier Stufen: Normal, Groß (125 %), Sehr groß (150 %), Riesig (200 %). Bei großer Schrift
    rückt die Straße zusammen wie auf dem Handy, Elternpaare stehen untereinander.
- Die Wahl wird am webtrees-Konto gespeichert und gilt auf jedem Gerät; der Browser merkt sie sich zusätzlich, sodass
  schon die Anmeldeseite in der gewählten Ansicht erscheint.
- Ohne eigene Wahl folgt der Kontrast der Systemeinstellung „Mehr Kontrast“.
- Ist die Anmeldung beim Umstellen abgelaufen, gilt die Ansicht für die geöffnete Seite, und ein Hinweis führt zur
  neuen Anmeldung.

### Geändert
- Rahmen von drei Knöpfen im normalen Farbschema auf mindestens 3:1 angehoben (Gasse-Knopf, „zurück“ im Lebensweg,
  externe Verweise); alle übrigen Farben bleiben unverändert.
- Schriftgrößen im Lebensweg und in der Straße in `rem`, damit sie mit der gewählten Stufe wachsen.

## [0.1.0] – 2026-11-08

Erste Fassung.

### Neu
- Eigene Anmeldeseite mit direktem Link; jeder beginnt bei der eigenen, verknüpften Person.
- Die Straße: ein Schaufenster je Elternpaar, Gabelung in Vater- und Mutterlinie, Geschwister in der Seitengasse,
  weitere Ehen als zusätzliche Scheiben, Kennzeichnung „direkte Linie“ und Verwandtschaft zum angemeldeten Benutzer.
- Lebensweg: Diaschau nach Datum mit eigenen und Verwandten-Ereignissen, Bildern, Dokumenten, Notizen und Quellen;
  Karte mit den Wohn- und Ereignisorten (daneben, mobil darunter).
- Bild im Fenster nur von Medien des Typs Foto oder Gemälde, die direkt an der Person hängen; sonst ein Scherenschnitt-Profil (Mann nach rechts, Frau mit Haarknoten nach links, sodass Paare einander ansehen; unbekannt blasser).
- Datenschutz über die Regeln von webtrees; verborgene Personen erscheinen ohne Namen, Daten und Bild.
- Kontraste nach WCAG 2.2 AA: Texte mindestens 5,8:1, Bedienelemente mindestens 3:1, auch die nicht gewählte Linie.
- Tastatur: Straße und Lebensweg vollständig per Tab, Enter, Pfeiltasten und Escape bedienbar; Dia-Punkte als eine Gruppe (ein Tab-Halt), Kartenpunkte benannt und per Enter wählbar.
- Abmelden, „Passwort vergessen?“, deutsche Oberfläche unabhängig von der Kontosprache.

[0.5.0]: https://github.com/patjun/ahnen-schaufenster/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/patjun/ahnen-schaufenster/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/patjun/ahnen-schaufenster/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/patjun/ahnen-schaufenster/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/patjun/ahnen-schaufenster/releases/tag/v0.1.0
