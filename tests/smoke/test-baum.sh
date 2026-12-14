#!/usr/bin/env bash
# Smoke-Test Baum: Graph-Endpunkt und Baum-Seite (docs/baum-json.md). Voraussetzung: tests/smoke/setup-testkonten.sh wurde ausgeführt.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./lib.sh

PASSWORT="schaufenster-test"
API="/index.php?route=/tree/${TREE}/schaufenster/api/baum"
JAR_PATRICK="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-patrick.txt"
JAR_PFAD="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-pfad.txt"
BEISPIEL="../fixtures/baum-graf.json"
SEITE="/index.php?route=/tree/${TREE}/schaufenster/baum"
STRASSE="/index.php?route=/tree/${TREE}/schaufenster"
MELDUNG="Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie."
MELDUNG_STRASSE="Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie."

# Graph als JSON. Aufruf: graf [<query-zusatz>]
graf() {
    get_json "${API}${1:-}"
}

# Wert per jq. Aufruf: jqr <json> <filter>
jqr() {
    printf '%s' "$1" | jq -r "$2"
}

status_aus_kopf() {
    sed -n 's/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' "$SCHAUFENSTER_HEADER" | tail -1
}

# Wert eines data-Attributs aus dem HTML auf stdin, entschlüsselt. Aufruf: <html> | attr <name>
attr() {
    sed -n "s/^ *data-$1=\"\(.*\)\".*\$/\1/p" | head -1 | sed "s/&quot;/\"/g;s/&#039;/'/g;s/&lt;/</g;s/&gt;/>/g;s/&amp;/\&/g"
}

# Seite ohne das CSRF-Token (steht im <html>-Tag) für den Byte-Vergleich.
ohne_csrf() {
    sed 's/ data-csrf="[^"]*"//'
}

# Seite ohne CSRF-Token und ohne data-ziel (das Ziel wiederholt nur die angefragte XREF-Form).
ohne_ziel() {
    ohne_csrf | sed '/^ *data-ziel="[^"]*"$/d'
}

# Formprüfung des Graphen (docs/baum-json.md); gibt je Verstoß eine Zeile aus, sonst nichts.
GRAF_PRUEFUNG='
.graf as $g
| ($g.personen | keys) as $p
| ([$g.personen[] | .elternfamilien[].family] | unique) as $ef
| ([$g.personen[] | .ehen[]] | unique) as $eh
| ([$g.familien[] | .V, .M, .kinder[] | strings] | unique) as $ref
| (if ($p | index($g.mitte)) == null then "Mitte fehlt in personen" else empty end),
  ($ref - $p | .[] | "verweist auf fehlende Person \(.)"),
  (($g.familien | keys) - ($ef + $eh) | .[] | "Familie ohne Verweis \(.)"),
  (($ef + $eh) - ($g.familien | keys) | .[] | "Familie fehlt \(.)"),
  ($g.familien | to_entries[] | select(.key as $k | .value.kinder != [] and ($eh | index($k)) == null) | "Kinder an einer Elternfamilie \(.key)"),
  ($p - $ref - [$g.mitte] | .[] | "Person ohne Platz in einer Familie \(.)"),
  ($g.personen | to_entries[] | select(.value.card.visible != true or .value.card.xref != .key) | "Karte passt nicht zu \(.key)"),
  ($g.familien | to_entries[] | select((.value.V | type) != "string" and (.value.M | type) != "string" and (.value.V != false or .value.M != false)) | "Slot-Regel verletzt \(.key)"),
  ($g.personen | to_entries[] | select(.value.elternVerborgen and .value.elternfamilien != []) | "elternVerborgen mit Elternfamilien \(.key)")
'

echo "== Beispiel-Fixture =="
assert_eq "$(jq -r "$GRAF_PRUEFUNG" "$BEISPIEL")" "" "baum-graf.json besteht die Formprüfung"

echo "== Anonym =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-anonym.txt"
neue_sitzung
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}"
assert_eq "$(status_aus_kopf)" "401" "Graph anonym -> 401"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "anmeldung" "Anonym: JSON {error:\"anmeldung\"}"

echo "== test-patrick: Graph =="
COOKIE_JAR="$JAR_PATRICK"
assert_eq "$(schaufenster_login test-patrick "$PASSWORT")" "302" "Anmeldung test-patrick"
LAUFZEIT="$(wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -w '%{time_total}' -H 'Accept: application/json' "${BASE_URL}${API}")"
echo "INFO Laufzeit Graph: ${LAUFZEIT} s"
assert_eq "$(status_aus_kopf)" "200" "Graph -> 200"
assert_contains "$(grep -i '^content-type' "$SCHAUFENSTER_HEADER")" "application/json" "Typ application/json"
assert_contains "$(grep -i '^cache-control' "$SCHAUFENSTER_HEADER")" "no-store" "cache-control no-store"
g="$(cat "$SCHAUFENSTER_BODY")"
echo "INFO Personen im Graphen: $(jqr "$g" '.graf.personen | length'), Familien: $(jqr "$g" '.graf.familien | length')"
assert_eq "$(jqr "$g" "$GRAF_PRUEFUNG")" "" "Formprüfung des Graphen"
assert_eq "$(jqr "$g" '.graf.mitte')" "$ICH" "Mitte ist ${ICH}"
assert_eq "$(jqr "$g" ".graf.personen[\"${ICH}\"].card.relation")" "du" "Mitte: relation = du (Betrachter)"
assert_eq "$(jqr "$g" ".graf.personen[\"${ICH}\"].elternfamilien[0].family")" "$ELTERNFAMILIE" "Mitte: erste Elternfamilie ${ELTERNFAMILIE}"
assert_eq "$(jqr "$g" ".graf.personen[\"${ICH}\"].elternfamilien[0].label")" "Leibliche Eltern" "Mitte: Bezeichnung Leibliche Eltern"
assert_eq "$(jqr "$g" ".graf.personen[\"${ICH}\"].elternVerborgen")" "false" "Mitte: elternVerborgen false"
vater="$(jqr "$g" ".graf.familien[\"${ELTERNFAMILIE}\"].V")"
mutter="$(jqr "$g" ".graf.familien[\"${ELTERNFAMILIE}\"].M")"
assert_eq "$(jqr "$g" ".graf.personen[\"${vater}\"].card.relation")" "dein Vater" "Vater: relation = dein Vater"
assert_eq "$(jqr "$g" ".graf.personen[\"${mutter}\"].card.directLine")" "true" "Mutter: directLine true"
assert_eq "$(jqr "$g" ".graf.familien[\"${ELTERNFAMILIE}\"].kinder")" "[]" "Elternfamilie ohne Kinderliste (keine Geschwister im Graphen)"
assert_eq "$(jqr "$g" ".graf.personen[\"${vater}\"].ehen")" "[]" "Vorfahr ohne Ehen (seine weitere Ehe gehört nicht in den Graphen)"
assert_eq "$(jqr "$g" ".graf.familien | has(\"${VATER_WEITERE_EHE}\")")" "false" "Weitere Ehe des Vaters fehlt"
assert_eq "$(jqr "$g" "[.graf.personen[\"${ICH}\"].ehen[] as \$f | .graf.familien[\$f] | select(.V == \"${PARTNERIN}\" or .M == \"${PARTNERIN}\")] | length")" "1" "Ehe der Mitte mit ${PARTNERIN}"
assert_eq "$(jqr "$g" ".graf.personen[\"${PARTNERIN}\"] | [.elternfamilien, .elternVerborgen, .ehen] | tostring")" '[[],false,[]]' "Partnerin ohne Eltern und Ehen"
assert_eq "$(jqr "$g" ".graf.personen[\"${PARTNERIN}\"].card.relation")" "$PARTNERIN_RELATION" "Partnerin: relation = ${PARTNERIN_RELATION}"
assert_eq "$(jqr "$g" "[.graf.personen[\"${ICH}\"].ehen[] as \$f | .graf.familien[\$f].kinder[] | select(. == \"${KIND}\")] | length")" "1" "Kind ${KIND} unter den Kindern der Mitte"
assert_eq "$(jqr "$g" ".graf.personen[\"${KIND}\"].card.relation")" "$KIND_RELATION" "Kind: relation = ${KIND_RELATION}"
assert_eq "$(jqr "$g" ".graf.personen[\"${KIND}\"].elternfamilien")" "[]" "Nachkomme ohne elternfamilien"
assert_eq "$(jqr "$g" '[.graf.personen[] | select(.card.directLine and .ehen == [])] | length > 14')" "true" "Vorfahren über Generation 3 hinaus enthalten"
# Nicht erreichbar: Stiefmutter (Partnerin eines Vorfahren), Eltern der Partnerin, Geschwister eines Vorfahren.
for x in "$STIEFMUTTER" "$SCHWIEGERMUTTER" "$SCHWIEGERVATER" "${NICHT_ERREICHBAR:-}"; do
    [ -n "$x" ] || continue
    assert_not_contains "$g" "\"$x\"" "Nicht erreichbar: ${x} nicht im Graphen"
done
assert_not_contains "$g" "$STIEFMUTTER_NAME" "Name der Stiefmutter nicht im Graphen"
assert_not_contains "$g" "<span" "Keine HTML-Auszeichnung in der Antwort"
# Form wie das Beispiel (docs/baum-json.md), auch imBaum an den Karten.
assert_eq "$(jqr "$g" '.graf | keys | join(",")')" "$(jq -r '.graf | keys | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel von graf wie im Beispiel"
assert_eq "$(jqr "$g" '[.graf.personen[] | keys[]] | unique | join(",")')" "$(jq -r '[.graf.personen[] | keys[]] | unique | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel der Personen wie im Beispiel"
assert_eq "$(jqr "$g" '[.graf.familien[] | keys[]] | unique | join(",")')" "$(jq -r '[.graf.familien[] | keys[]] | unique | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel der Familien wie im Beispiel"
assert_eq "$(jqr "$g" '[.graf.personen[].card | keys[]] | unique | join(",")')" "$(jq -r '[.graf.personen[].card | keys[]] | unique | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel der Karten wie im Beispiel (mit imBaum)"
assert_eq "$(jqr "$g" '[.graf.personen[].card.imBaum] | all')" "true" "Alle Karten im Graphen: imBaum true"
assert_eq "$(graf "&person=${vater}&mitte=${vater}&ehe=${VATER_WEITERE_EHE}&familie=${ELTERNFAMILIE}")" "$g" "Query-Parameter ändern den Graphen nicht"

# Optional: Vorfahr mit mehr als einer sichtbaren Elternfamilie (BAUM_ALT_ELTERN_FAMILIE = die nicht leibliche).
if [ -n "${BAUM_ALT_ELTERN_PERSON:-}" ]; then
    echo "== test-patrick: weitere Eltern =="
    assert_eq "$(jqr "$g" ".graf.personen[\"${BAUM_ALT_ELTERN_PERSON}\"].elternfamilien | length >= 2")" "true" "Zwei sichtbare Elternfamilien gelistet"
    assert_eq "$(jqr "$g" "[.graf.personen[\"${BAUM_ALT_ELTERN_PERSON}\"].elternfamilien[1:][].family] | index(\"${BAUM_ALT_ELTERN_FAMILIE}\") != null")" "true" "Alternative ${BAUM_ALT_ELTERN_FAMILIE} nicht an erster Stelle"
fi

echo "== Baum-Seite: nicht angemeldet =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-anonym.txt"
neue_sitzung
wt_curl -o /dev/null -D "$SCHAUFENSTER_HEADER" "${BASE_URL}${SEITE}"
assert_eq "$(status_aus_kopf)" "302" "Seite anonym -> 302"
assert_contains "$(grep -i '^location' "$SCHAUFENSTER_HEADER")" "schaufenster" "Seite anonym: Umleitung zur Schaufenster-Anmeldung"

echo "== test-patrick: Baum-Seite =="
COOKIE_JAR="$JAR_PATRICK"
assert_eq "$(schaufenster_login test-patrick "$PASSWORT")" "302" "Anmeldung test-patrick (Seite)"
assert_eq "$(get_status "$SEITE")" "200" "Seite -> 200"
seite="$(get "$SEITE")"
assert_eq "$(printf '%s' "$seite" | attr graf | jq -c '.graf')" "$(graf | jq -c '.graf')" "data-graf ist gleich der API-Antwort"
assert_eq "$(printf '%s' "$seite" | attr ziel)" "" "Ohne ?person=: data-ziel leer"
assert_eq "$(printf '%s' "$seite" | attr meldung)" "$MELDUNG" "data-meldung: fester Hinweistext"
# Attribute des #baum-Elements stehen je auf einer eigenen Zeile (das Ansicht-Menü hat ein eigenes data-api).
assert_eq "$(grep -cE '^ +data-(baum|mitte|api)=' <<< "$seite")" "0" "data-baum, data-mitte, data-api entfallen"
assert_eq "$(printf '%s' "$seite" | attr home)" "$ICH" "data-home: die eigene Person (Ziel von „Nach Hause“)"
assert_eq "$(printf '%s' "$seite" | attr mitte-meldung)" "" "Ohne ?mitte=: data-mitte-meldung leer"
assert_contains "$(printf '%s' "$seite" | attr baum-url)" "schaufenster%2Fbaum" "data-baum-url"
assert_not_contains "$(printf '%s' "$seite" | attr baum-url)" "person=" "data-baum-url ohne Parameter"
assert_contains "$(printf '%s' "$seite" | attr strasse-url)" "schaufenster" "data-strasse-url"
assert_contains "$(printf '%s' "$seite" | attr leben)" "api%2Fleben%2FXREF-PLATZHALTER" "data-leben mit Platzhalter"
assert_contains "$seite" 'schaufenster/baum-modell.js' "Import-Map enthält baum-modell.js"
assert_contains "$seite" 'schaufenster/baum.js' "Import-Map enthält baum.js"
s_vater="$(get "${SEITE}&person=${vater}")"
assert_eq "$(printf '%s' "$s_vater" | attr ziel)" "$vater" "?person= Vorfahr -> data-ziel ${vater}"
assert_eq "$(printf '%s' "$s_vater" | ohne_ziel)" "$(printf '%s' "$seite" | ohne_ziel)" "?person= ändert außer data-ziel nichts an der Seite"
s_stief="$(get "${SEITE}&person=${STIEFMUTTER}")"
assert_eq "$(printf '%s' "$s_stief" | attr ziel)" "$STIEFMUTTER" "?person= sichtbar, nicht erreichbar -> data-ziel bleibt die XREF"
assert_eq "$(printf '%s' "$s_stief" | ohne_ziel)" "$(printf '%s' "$seite" | ohne_ziel)" "Nicht erreichbar: Seite bis auf data-ziel gleich"
assert_not_contains "$s_stief" "$STIEFMUTTER_NAME" "Nicht erreichbar: Name nicht auf der Seite"

echo "== test-patrick: Baum-Seite mit anderer Mitte (?mitte=) =="
sm_vater="$(get "${SEITE}&mitte=${vater}")"
gm="$(printf '%s' "$sm_vater" | attr graf)"
assert_eq "$(jqr "$gm" "$GRAF_PRUEFUNG")" "" "?mitte=: Formprüfung des Graphen"
assert_eq "$(jqr "$gm" '.graf.mitte')" "$vater" "?mitte= sichtbar: Graph um ${vater}"
assert_eq "$(jqr "$gm" ".graf.personen[\"${vater}\"].card.relation")" "dein Vater" "?mitte=: Verwandtschaft bleibt auf dich bezogen"
assert_eq "$(jqr "$gm" ".graf.personen[\"${ICH}\"].card.relation")" "du" "?mitte=: du als Nachkomme der neuen Mitte"
assert_eq "$(jqr "$gm" ".graf.familien | has(\"${VATER_WEITERE_EHE}\")")" "true" "?mitte=: weitere Ehe der neuen Mitte im Graphen"
assert_eq "$(printf '%s' "$sm_vater" | attr home)" "$ICH" "?mitte=: data-home bleibt die eigene Person"
assert_eq "$(printf '%s' "$sm_vater" | attr mitte-meldung)" "" "?mitte= sichtbar: keine Meldung"
assert_eq "$(get "${SEITE}&mitte=${vater}&person=${ICH}" | attr ziel)" "$ICH" "?mitte= mit ?person=: data-ziel"
assert_eq "$(get "${SEITE}&mitte=${vater}&von=${ICH}" | attr von)" "$ICH" "?von=: data-von (bisherige Mitte)"
assert_eq "$(get "${SEITE}&von=%3Cb%3E" | attr von)" "" "?von= ungültig: data-von leer"
assert_eq "$(get "${SEITE}&mitte=${ICH}" | ohne_csrf)" "$(printf '%s' "$seite" | ohne_csrf)" "?mitte= = eigene Person: Seite wie ohne Parameter"
assert_eq "$(get "${SEITE}&mitte=" | ohne_csrf)" "$(printf '%s' "$seite" | ohne_csrf)" "Leeres ?mitte=: Seite wie ohne Parameter"

echo "== test-patrick: Straße mit ?start= =="
st_ohne="$(get "$STRASSE")"
assert_eq "$(printf '%s' "$st_ohne" | attr start-card | jq -r '.xref')" "$ICH" "Straße ohne ?start=: Startkarte ${ICH}"
assert_eq "$(printf '%s' "$st_ohne" | attr home-card | jq -c '.')" "$(printf '%s' "$st_ohne" | attr start-card | jq -c '.')" "Straße ohne ?start=: data-home-card = Startkarte"
assert_eq "$(printf '%s' "$st_ohne" | attr meldung)" "" "Straße ohne ?start=: keine Meldung"
assert_contains "$(printf '%s' "$st_ohne" | attr baum-url)" "schaufenster%2Fbaum" "Straße: data-baum-url zeigt auf die Baum-Seite"
assert_not_contains "$(printf '%s' "$st_ohne" | attr baum-url)" "mitte=" "Straße: data-baum-url ohne Parameter"
assert_contains "$st_ohne" 'schaufenster/baum-modell.js' "Straße: Import-Map enthält baum-modell.js"
st_vater="$(get "${STRASSE}&start=${vater}")"
assert_eq "$(printf '%s' "$st_vater" | attr start)" "$vater" "?start= sichtbar: data-start"
assert_eq "$(printf '%s' "$st_vater" | attr start-card | jq -r '.xref')" "$vater" "?start= sichtbar: Startkarte dieser Person"
assert_eq "$(printf '%s' "$st_vater" | attr start-card | jq -r '.relation')" "dein Vater" "?start= sichtbar: Verwandtschaftsname vom Betrachter"
assert_eq "$(printf '%s' "$st_vater" | attr home-card | jq -r '.xref')" "$ICH" "?start= sichtbar: data-home-card ist die eigene Person"
assert_eq "$(printf '%s' "$st_vater" | attr home-card | jq -r '.relation')" "du" "?start= sichtbar: data-home-card relation = du"
assert_eq "$(printf '%s' "$st_vater" | attr meldung)" "" "?start= sichtbar: keine Meldung"
assert_eq "$(printf '%s' "$st_ohne" | attr home-card | jq -c '.')" "$(printf '%s' "$st_vater" | attr home-card | jq -c '.')" "data-home-card hängt nicht von ?start= ab"

echo "== test-pfad (Beziehungspfad 1): Graph ohne verborgene Personen =="
COOKIE_JAR="$JAR_PFAD"
assert_eq "$(schaufenster_login test-pfad "$PASSWORT")" "302" "Anmeldung test-pfad"
q="$(graf)"
assert_eq "$(jqr "$q" "$GRAF_PRUEFUNG")" "" "test-pfad: Formprüfung des Graphen"
assert_eq "$(jqr "$q" '.graf.mitte')" "$ICH" "test-pfad: Mitte ${ICH}"
for x in "$STIEFMUTTER" "$SCHWIEGERMUTTER" "$SCHWIEGERVATER" "$EHE_KIND_LEBEND"; do
    assert_not_contains "$q" "\"$x\"" "test-pfad: verborgene ${x} nicht im Graphen"
done
assert_not_contains "$q" "$STIEFMUTTER_NAME" "test-pfad: Name der Stiefmutter nicht im Graphen"
assert_not_contains "$q" "$PARTNERIN_VATER_VORNAMEN" "test-pfad: Vorname des Schwiegervaters nicht im Graphen"
assert_not_contains "$q" "$SCHWIEGERMUTTER_NACHNAME" "test-pfad: Name der Schwiegermutter nicht im Graphen"
assert_eq "$(jqr "$q" ".graf.personen[\"${vater}\"].card.relation")" "dein Vater" "test-pfad: Vater relation = dein Vater"

echo "== test-pfad: Baum-Seite mit verborgenem, unbekanntem, nicht erreichbarem oder ungültigem Ziel =="
sp_ohne="$(get "$SEITE")"
sp_stief="$(get "${SEITE}&person=${STIEFMUTTER}")"
sp_unbekannt="$(get "${SEITE}&person=I999999999")"
sp_familie="$(get "${SEITE}&person=${ELTERNFAMILIE}")"
sp_foo="$(get "${SEITE}&person=FOO")"
sp_unsinn="$(get "${SEITE}&person=%3Cb%3E")"
assert_eq "$(get_status "${SEITE}&person=${STIEFMUTTER}")" "200" "Verborgenes Ziel -> 200"
assert_eq "$(printf '%s' "$sp_stief" | attr ziel)" "$STIEFMUTTER" "Verborgenes Ziel: data-ziel bleibt die XREF-Form"
assert_eq "$(printf '%s' "$sp_unbekannt" | attr ziel)" "I999999999" "Unbekanntes Ziel: data-ziel bleibt die XREF-Form"
assert_eq "$(printf '%s' "$sp_foo" | attr ziel)" "FOO" "FOO: data-ziel bleibt die XREF-Form"
assert_eq "$(printf '%s' "$sp_unsinn" | attr ziel)" "?" "Ungültige Form: data-ziel = ? (nie im Graphen, Hinweis erscheint)"
assert_eq "$(get "${SEITE}&person=" | attr ziel)" "" "Leeres person=: data-ziel leer"
assert_eq "$(printf '%s' "$sp_stief" | attr meldung)" "$MELDUNG" "Verborgenes Ziel: data-meldung"
assert_eq "$(printf '%s' "$sp_stief" | attr graf | jq -r '.graf.mitte')" "$ICH" "Verborgenes Ziel: Graph von ${ICH}"
for paar in "sp_stief:verborgen" "sp_unbekannt:unbekannt" "sp_familie:Familien-XREF" "sp_foo:FOO" "sp_unsinn:ungültig"; do
    v_name="${paar%%:*}"; fall="${paar#*:}"
    assert_eq "$(printf '%s' "${!v_name}" | ohne_ziel)" "$(printf '%s' "$sp_ohne" | ohne_ziel)" "Ziel ${fall}: Seite bis auf data-ziel gleich der Seite ohne Ziel"
done
if [ -n "${NICHT_ERREICHBAR:-}" ]; then
    assert_eq "$(get "${STRASSE}&start=${NICHT_ERREICHBAR}" | attr meldung)" "" "Vorbedingung: ${NICHT_ERREICHBAR} ist für test-pfad sichtbar"
    sp_fern="$(get "${SEITE}&person=${NICHT_ERREICHBAR}")"
    assert_eq "$(printf '%s' "$sp_fern" | attr ziel)" "$NICHT_ERREICHBAR" "Nicht erreichbares Ziel: data-ziel bleibt die XREF"
    assert_eq "$(printf '%s' "$sp_fern" | ohne_ziel)" "$(printf '%s' "$sp_ohne" | ohne_ziel)" "Ziel nicht erreichbar: Seite bis auf data-ziel gleich der Seite ohne Ziel"
else
    echo "SKIP nicht erreichbares Ziel (NICHT_ERREICHBAR nicht gesetzt)"
fi
assert_not_contains "$sp_stief" "$STIEFMUTTER_NAME" "Verborgenes Ziel: Name nicht auf der Seite"

echo "== test-pfad: Baum-Seite mit verborgener, unbekannter oder ungültiger Mitte =="
sm_stief="$(get "${SEITE}&mitte=${STIEFMUTTER}")"
sm_unbekannt="$(get "${SEITE}&mitte=I999999999")"
sm_familie="$(get "${SEITE}&mitte=${ELTERNFAMILIE}")"
sm_unsinn="$(get "${SEITE}&mitte=%3Cb%3E")"
assert_eq "$(get_status "${SEITE}&mitte=${STIEFMUTTER}")" "200" "Verborgene Mitte -> 200"
assert_eq "$(printf '%s' "$sm_stief" | attr mitte-meldung)" "$MELDUNG_STRASSE" "Verborgene Mitte: data-mitte-meldung"
assert_eq "$(printf '%s' "$sm_stief" | attr graf | jq -r '.graf.mitte')" "$ICH" "Verborgene Mitte: stattdessen der Graph von ${ICH}"
for paar in "sm_unbekannt:unbekannt" "sm_familie:Familien-XREF" "sm_unsinn:ungültig"; do
    v_name="${paar%%:*}"; fall="${paar#*:}"
    assert_eq "$(printf '%s' "${!v_name}" | ohne_csrf)" "$(printf '%s' "$sm_stief" | ohne_csrf)" "Mitte ${fall}: Seite byte-gleich der mit verborgener Mitte"
done
assert_not_contains "$sm_stief" "$STIEFMUTTER_NAME" "Verborgene Mitte: Name nicht auf der Seite"

echo "== test-pfad: Straße mit verborgenem oder unbekanntem ?start= =="
ss_stief="$(get "${STRASSE}&start=${STIEFMUTTER}")"
ss_unbekannt="$(get "${STRASSE}&start=I999999999")"
ss_familie="$(get "${STRASSE}&start=${ELTERNFAMILIE}")"
ss_unsinn="$(get "${STRASSE}&start=%3Cb%3E")"
assert_eq "$(printf '%s' "$ss_stief" | attr meldung)" "$MELDUNG_STRASSE" "Verborgener Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_unbekannt" | attr meldung)" "$MELDUNG_STRASSE" "Unbekannter Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_familie" | attr meldung)" "$MELDUNG_STRASSE" "Familien-XREF als Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_unsinn" | attr meldung)" "$MELDUNG_STRASSE" "Ungültiger Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_stief" | attr start-card | jq -r '.xref')" "$ICH" "Verborgener Anfang: stattdessen die Karte von ${ICH}"
assert_eq "$(printf '%s' "$ss_stief" | attr home-card | jq -r '.xref')" "$ICH" "Verborgener Anfang: data-home-card ${ICH}"
assert_eq "$(printf '%s' "$ss_stief" | ohne_csrf)" "$(printf '%s' "$ss_unbekannt" | ohne_csrf)" "Straße: verborgen und unbekannt byte-gleich (ohne CSRF-Token)"
assert_eq "$(printf '%s' "$ss_familie" | ohne_csrf)" "$(printf '%s' "$ss_unbekannt" | ohne_csrf)" "Straße: Familien-XREF und unbekannt byte-gleich (ohne CSRF-Token)"
assert_not_contains "$ss_stief" "$STIEFMUTTER_NAME" "Verborgener Anfang: Name nicht auf der Seite"
assert_not_contains "$ss_stief" "\"$STIEFMUTTER\"" "Verborgener Anfang: XREF nicht in den Daten"
assert_eq "$(printf '%s' "$(get "$STRASSE")" | attr meldung)" "" "Straße ohne ?start=: keine Meldung"

echo "== test-ohne-person: kein Betrachter =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-person.txt"
assert_eq "$(schaufenster_login test-ohne-person "$PASSWORT")" "302" "Anmeldung test-ohne-person"
o="$(graf)"
assert_eq "$(jqr "$o" "$GRAF_PRUEFUNG")" "" "test-ohne-person: Formprüfung des Graphen"
assert_eq "$(jqr "$o" '.graf.mitte | length > 0')" "true" "test-ohne-person: Graph um die Ersatz-Startperson"
assert_eq "$(jqr "$o" '[.graf.personen[].card | .relation | select(. != "")] | length')" "0" "test-ohne-person: keine Verwandtschaftsnamen"
assert_eq "$(jqr "$o" '[.graf.personen[].card | select(.directLine == true)] | length')" "0" "test-ohne-person: kein directLine:true"
o_seite="$(get "$SEITE")"
assert_eq "$(get_status "$SEITE")" "200" "Seite ohne verknüpfte Person -> 200"
assert_eq "$(printf '%s' "$o_seite" | attr graf | jq -c '.graf')" "$(printf '%s' "$o" | jq -c '.graf')" "test-ohne-person: data-graf gleich der API-Antwort"

echo "== test-ohne-rolle: kein Baumzugang =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-rolle.txt"
assert_eq "$(login test-ohne-rolle "$PASSWORT")" "302" "webtrees-Anmeldung test-ohne-rolle"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}"
assert_eq "$(status_aus_kopf)" "403" "Ohne Baumzugang -> 403"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "kein-zugang" "Ohne Baumzugang: {error:\"kein-zugang\"}"
assert_contains "$(get "$SEITE")" "noch keinen Zugang" "Seite ohne Baumzugang: Hinweis statt Baum"

smoke_ende
