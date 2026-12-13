#!/usr/bin/env bash
# Smoke-Test Tasks 5 und 6: Baum-Endpunkt und Baum-Seite (Sanduhr). Voraussetzung: tests/smoke/setup-testkonten.sh wurde ausgeführt.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./lib.sh

PASSWORT="schaufenster-test"
API="/index.php?route=/tree/${TREE}/schaufenster/api/baum"
JAR_PATRICK="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-patrick.txt"
JAR_PFAD="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-pfad.txt"
BEISPIEL="../fixtures/baum-beispiel.json"
SEITE="/index.php?route=/tree/${TREE}/schaufenster/baum"
STRASSE="/index.php?route=/tree/${TREE}/schaufenster"
MELDUNG="Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie."

# Baum als JSON. Aufruf: baum <xref> [<query-zusatz>]
baum() {
    get_json "${API}/$1${2:-}"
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

# Erlaubte Schlüssel der Knoten (Tiefe 3 oben, 2 unten).
SCHLUESSEL_REGEL='^m(\\.[VM]){0,3}$|^m\\.p$|^m\\.k[0-9]+(\\.p|\\.k[0-9]+)?$'

echo "== Anonym =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-anonym.txt"
neue_sitzung
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "401" "Baum anonym -> 401"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "anmeldung" "Anonym: JSON {error:\"anmeldung\"}"

echo "== test-patrick: Baum um ${ICH} =="
COOKIE_JAR="$JAR_PATRICK"
assert_eq "$(schaufenster_login test-patrick "$PASSWORT")" "302" "Anmeldung test-patrick"
LAUFZEIT="$(wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -w '%{time_total}' -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}")"
echo "INFO Laufzeit Baum ${ICH}: ${LAUFZEIT} s"
assert_eq "$(status_aus_kopf)" "200" "Baum ${ICH} -> 200"
assert_contains "$(grep -i '^content-type' "$SCHAUFENSTER_HEADER")" "application/json" "Typ application/json"
assert_contains "$(grep -i '^cache-control' "$SCHAUFENSTER_HEADER")" "no-store" "cache-control no-store"
b="$(cat "$SCHAUFENSTER_BODY")"
assert_eq "$(jqr "$b" '.baum.mitte')" "$ICH" "Mitte ist ${ICH}"
assert_eq "$(jqr "$b" '.baum.knoten[0].key')" "m" "Erster Knoten hat den Schlüssel m"
assert_eq "$(jqr "$b" '.baum.knoten[0].card.xref')" "$ICH" "Knoten m ist ${ICH}"
assert_eq "$(jqr "$b" '.baum.knoten[0].card.relation')" "du" "Knoten m: relation = du (Betrachter)"
assert_eq "$(jqr "$b" '[.baum.knoten[].key] | (length == (unique | length))')" "true" "Schlüssel eindeutig"
assert_eq "$(jqr "$b" "[.baum.knoten[].key | select(test(\"${SCHLUESSEL_REGEL}\") | not)] | length")" "0" "Nur erlaubte Schlüssel (Tiefe 3 oben, 2 unten)"
assert_eq "$(jqr "$b" '[.baum.knoten[] | select(.key == "m.V" or .key == "m.M")] | length')" "2" "Vater und Mutter vorhanden"
assert_eq "$(jqr "$b" '[.baum.knoten[] | select(.key | test("^m(\\.[VM]){3}$")) | select(.card.visible)] | length > 0')" "true" "Vorfahren bis Tiefe 3 vorhanden"
assert_eq "$(jqr "$b" '.baum.knoten[] | select(.key == "m.V") | .card.relation')" "dein Vater" "m.V relation = dein Vater"
assert_eq "$(jqr "$b" '.baum.knoten[] | select(.key == "m.M") | .card.directLine')" "true" "m.M directLine:true"
assert_eq "$(jqr "$b" '.baum.knoten[] | select(.key == "m.p") | .card.xref')" "$PARTNERIN" "m.p ist ${PARTNERIN}"
assert_eq "$(jqr "$b" '.baum.knoten[] | select(.key == "m.p") | .card.relation')" "$PARTNERIN_RELATION" "m.p relation = ${PARTNERIN_RELATION}"
assert_eq "$(jqr "$b" "[.baum.knoten[] | select(.key | test(\"^m\\\\.k[0-9]+\$\")) | select(.card.xref == \"${KIND}\")] | length")" "1" "Kind ${KIND} unter den Kindern"
assert_eq "$(jqr "$b" ".baum.knoten[] | select(.card.xref == \"${KIND}\") | .card.relation")" "$KIND_RELATION" "Kind relation = ${KIND_RELATION}"
assert_eq "$(jqr "$b" '.baum.ehe != null')" "true" "Gewählte Ehe vorhanden"
assert_eq "$(jqr "$b" '.baum.ehen')" "[]" "ehen leer bei einer Ehe"
assert_eq "$(jqr "$b" '.baum.familie')" "$ELTERNFAMILIE" "Elternfamilie ${ELTERNFAMILIE}"
assert_eq "$(jqr "$b" '.baum.elternfamilien')" "[]" "elternfamilien leer ohne Alternative"
assert_not_contains "$b" "<span" "Keine HTML-Auszeichnung in der Antwort"
# Form wie das Beispiel (docs/baum-json.md): gleiche Schlüssel im Baum, an den Knoten und in sichtbaren Karten.
assert_eq "$(jqr "$b" '.baum | keys | join(",")')" "$(jq -r '.baum | keys | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel von baum wie im Beispiel"
assert_eq "$(jqr "$b" '[.baum.knoten[] | keys[]] | unique | join(",")')" "$(jq -r '[.baum.knoten[] | keys[]] | unique | join(",")' "$BEISPIEL" | sed 's/,weitereEhe//;s/,weitereEltern//')" "Antwortform: Schlüssel der Knoten wie im Beispiel (ohne optionale Flags)"
assert_eq "$(jqr "$b" '[.baum.knoten[].card | select(.visible) | keys[]] | unique | join(",")')" "$(jq -r '[.baum.knoten[].card | select(.visible) | keys[]] | unique | join(",")' "$BEISPIEL")" "Antwortform: Schlüssel sichtbarer Karten wie im Beispiel"

echo "== test-patrick: Mehrere Ehen, ?ehe= =="
vater="$(jqr "$b" '.baum.knoten[] | select(.key == "m.V") | .card.xref')"
v="$(baum "$vater")"
assert_eq "$(jqr "$v" '.baum.ehen | length')" "2" "Vater hat zwei zählende Ehen"
assert_eq "$(jqr "$v" '.baum.ehen[0].label')" "Ehe 1 von 2 ⇄" "Bezeichnung Ehe 1 von 2 ⇄"
assert_eq "$(jqr "$v" '.baum.ehen[1].label')" "Ehe 2 von 2 ⇄" "Bezeichnung Ehe 2 von 2 ⇄"
assert_eq "$(jqr "$v" '.baum.ehe')" "$VATER_WEITERE_EHE" "Ohne ?ehe= die erste zählende Ehe"
assert_eq "$(jqr "$v" '.baum.knoten[] | select(.key == "m.p") | .card.xref')" "$STIEFMUTTER" "Partner der ersten Ehe ist ${STIEFMUTTER}"
assert_eq "$(jqr "$v" '.baum.knoten[0].card.relation')" "dein Vater" "Mitte Vater: relation bezieht sich auf den Betrachter"
v2="$(baum "$vater" "&ehe=${ELTERNFAMILIE}")"
assert_eq "$(jqr "$v2" '.baum.ehe')" "$ELTERNFAMILIE" "?ehe= wählt die zweite Ehe"
assert_eq "$(jqr "$v2" "[.baum.knoten[] | select(.card.xref == \"${ICH}\")] | length")" "1" "Kinder der zweiten Ehe enthalten ${ICH}"
assert_eq "$(jqr "$v2" "[.baum.knoten[] | select(.key == \"m.p\") | .card.xref] | .[0] != \"${STIEFMUTTER}\"")" "true" "Partner wechselt mit der Ehe"
assert_eq "$(jqr "$(baum "$vater" "&ehe=${PARTNERIN_ELTERNFAMILIE}")" '.baum.ehe')" "$VATER_WEITERE_EHE" "?ehe= mit fremder Familie fällt auf die erste zurück"
k_ehe="$(baum "$vater" "&ehe=${ELTERNFAMILIE}")"
assert_eq "$(jqr "$k_ehe" ".baum.knoten[] | select(.card.xref == \"${ICH}\") | .weitereEhe // false")" "false" "Kind mit einer zählenden Ehe: kein weitereEhe"
assert_eq "$(jqr "$k_ehe" '[.baum.knoten[] | select(.weitereEltern)] | length')" "0" "Keine weitere Elternfamilie im Testbaum"

echo "== test-patrick: ?familie= =="
assert_eq "$(jqr "$(baum "$ICH" "&familie=${ELTERNFAMILIE}")" '.baum.familie')" "$ELTERNFAMILIE" "?familie= mit eigener Elternfamilie"
assert_eq "$(jqr "$(baum "$ICH" "&familie=${PARTNERIN_ELTERNFAMILIE}")" '.baum.familie')" "$ELTERNFAMILIE" "?familie= mit fremder Familie fällt auf die leibliche zurück"

# Optional: Person mit mehr als einer sichtbaren Elternfamilie (BAUM_ALT_ELTERN_PERSON, BAUM_ALT_ELTERN_FAMILIE = die nicht gewählte).
if [ -n "${BAUM_ALT_ELTERN_PERSON:-}" ]; then
    echo "== test-patrick: weitere Eltern =="
    a="$(baum "$BAUM_ALT_ELTERN_PERSON")"
    assert_eq "$(jqr "$a" '.baum.elternfamilien | length >= 2')" "true" "Mitte mit zwei sichtbaren Elternfamilien: elternfamilien gefüllt"
    assert_eq "$(jqr "$a" "[.baum.elternfamilien[].family] | index(\"${BAUM_ALT_ELTERN_FAMILIE}\") != null")" "true" "Alternative ${BAUM_ALT_ELTERN_FAMILIE} gelistet"
    assert_eq "$(jqr "$(baum "$BAUM_ALT_ELTERN_PERSON" "&familie=${BAUM_ALT_ELTERN_FAMILIE}")" '.baum.familie')" "$BAUM_ALT_ELTERN_FAMILIE" "?familie= wählt die Alternative"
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
assert_eq "$(printf '%s' "$seite" | attr baum | jq -r '.baum.mitte')" "$ICH" "data-baum: Mitte ist ${ICH}"
assert_eq "$(printf '%s' "$seite" | attr baum | jq -r '.baum.knoten[0].card.relation')" "du" "data-baum: Knoten m ist der Betrachter"
assert_eq "$(printf '%s' "$seite" | attr baum | jq -c '.baum')" "$(baum "$ICH" | jq -c '.baum')" "data-baum ist gleich der API-Antwort"
assert_eq "$(printf '%s' "$seite" | attr mitte)" "$ICH" "data-mitte"
assert_eq "$(printf '%s' "$seite" | attr meldung)" "" "data-meldung leer"
assert_eq "$(printf '%s' "$seite" | attr home)" "$ICH" "data-home"
assert_contains "$(printf '%s' "$seite" | attr api)" "XREF-PLATZHALTER" "data-api mit Platzhalter"
assert_contains "$(printf '%s' "$seite" | attr api)" "schaufenster%2Fapi%2Fbaum%2F" "data-api zeigt auf die Baum-API"
assert_contains "$(printf '%s' "$seite" | attr baum-url)" "schaufenster%2Fbaum" "data-baum-url"
assert_not_contains "$(printf '%s' "$seite" | attr baum-url)" "mitte=" "data-baum-url ohne Parameter"
assert_contains "$(printf '%s' "$seite" | attr strasse-url)" "schaufenster" "data-strasse-url"
assert_contains "$(printf '%s' "$seite" | attr leben)" "api%2Fleben%2FXREF-PLATZHALTER" "data-leben mit Platzhalter"
assert_contains "$seite" 'schaufenster/baum-modell.js' "Import-Map enthält baum-modell.js"
assert_contains "$seite" 'schaufenster/baum.js' "Import-Map enthält baum.js"
s_vater="$(get "${SEITE}&mitte=${vater}")"
assert_eq "$(printf '%s' "$s_vater" | attr mitte)" "$vater" "?mitte= sichtbare Person -> diese Mitte"
assert_eq "$(printf '%s' "$s_vater" | attr meldung)" "" "?mitte= sichtbar: keine Meldung"
assert_eq "$(printf '%s' "$s_vater" | attr baum | jq -r '.baum.mitte')" "$vater" "?mitte= sichtbar: Baum der Mitte"
assert_eq "$(printf '%s' "$s_vater" | attr home)" "$ICH" "?mitte= sichtbar: home bleibt der eigene Datensatz"
# Ehe und Elternfamilie gehören nicht in die Adresse: ?ehe=/?familie= ändern den eingebetteten Baum nicht (Grundstellung).
assert_eq "$(get "${SEITE}&mitte=${vater}&ehe=${ELTERNFAMILIE}&familie=${ELTERNFAMILIE}" | attr baum)" "$(printf '%s' "$s_vater" | attr baum)" "?ehe=/?familie= im Seitenaufruf ändern data-baum nicht"
assert_eq "$(printf '%s' "$s_vater" | attr baum | jq -r '.baum.ehe')" "$VATER_WEITERE_EHE" "Seite: Mitte mit zwei Ehen zeigt die erste Ehe"
s_stief_p="$(get "${SEITE}&mitte=${STIEFMUTTER}")"
assert_eq "$(printf '%s' "$s_stief_p" | attr mitte)" "$STIEFMUTTER" "test-patrick sieht die Stiefmutter als Mitte"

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

echo "== Gleichlaut: unbekannt / Familien-XREF / verborgen =="
H_UNBEKANNT="$(baum "I999999999")"
H_FAMILIE="$(baum "$ELTERNFAMILIE")"
assert_eq "$H_UNBEKANNT" '{"baum":null,"hidden":true}' "Unbekannte Kennung -> {baum:null,hidden:true}"
assert_eq "$H_FAMILIE" "$H_UNBEKANNT" "Familien-XREF byte-gleich zu unbekannt"
assert_eq "$(baum "I999999999" "&ehe=${ELTERNFAMILIE}")" "$H_UNBEKANNT" "Query-Parameter ändern die Antwort für Unbekanntes nicht"

echo "== test-pfad (Beziehungspfad 1): verborgene Personen =="
COOKIE_JAR="$JAR_PFAD"
assert_eq "$(schaufenster_login test-pfad "$PASSWORT")" "302" "Anmeldung test-pfad"
H_STIEF="$(baum "$STIEFMUTTER")"
assert_eq "$H_STIEF" "$H_UNBEKANNT" "Verborgene ${STIEFMUTTER} byte-gleich zu unbekannt"
assert_eq "$(baum "$ELTERNFAMILIE")" "$H_UNBEKANNT" "Familien-XREF auch für test-pfad byte-gleich"

q_ich="$(baum "$ICH")"
q_vater="$(baum "$vater")"
q_partnerin="$(baum "$PARTNERIN")"
for paar in "${ICH}:q_ich" "${vater}:q_vater" "${PARTNERIN}:q_partnerin"; do
    x="${paar%%:*}"; q_name="${paar#*:}"; q="${!q_name}"
    assert_eq "$(jqr "$q" '[.baum.knoten[] | select(.card.visible == false) | select((.card | keys) != ["visible"])] | length')" "0" "Baum ${x}: verborgene Karten genau {visible:false}"
    assert_eq "$(jqr "$q" '[.baum.knoten[] | select(.card.visible == false) | select(has("weitereEltern") or has("weitereEhe"))] | length')" "0" "Baum ${x}: verborgene Knoten ohne Flags"
    assert_eq "$(jqr "$q" '[.baum.knoten[] | select(.card.visible == false) | .key] | map(select(test("^m\\.k[0-9]+\\.")) ) | length')" "0" "Baum ${x}: nichts unter verborgenen Kindern"
done
assert_not_contains "$q_vater" "$STIEFMUTTER_NAME" "test-pfad: Name der Stiefmutter nicht im Baum des Vaters"
assert_not_contains "$q_vater" "\"$STIEFMUTTER\"" "test-pfad: XREF der Stiefmutter nicht im Baum des Vaters"
assert_eq "$(jqr "$q_vater" '.baum.ehen')" "[]" "test-pfad: Ehe mit verborgener Partnerin zählt nicht"
assert_eq "$(jqr "$q_vater" '.baum.knoten[0].card.relation')" "dein Vater" "test-pfad: Mitte Vater: relation = dein Vater"
echo "== test-pfad: Eltern der Partnerin verborgen =="
assert_eq "$(jqr "$q_partnerin" '.baum.knoten[] | select(.key == "m") | .card.xref')" "$PARTNERIN" "Mitte ${PARTNERIN} sichtbar"
assert_eq "$(jqr "$q_partnerin" '[.baum.knoten[] | select(.key | test("^m\\.[VM]")) | [.key, .card.visible]] | sort | tostring')" '[["m.M",false],["m.V",false]]' "Beide Eltern: genau zwei verborgene Knoten, nichts darüber"
assert_not_contains "$q_partnerin" "$PARTNERIN_VATER_VORNAMEN" "Verborgene Eltern: kein Vorname des Vaters"
assert_not_contains "$q_partnerin" "$SCHWIEGERMUTTER_NACHNAME" "Verborgene Eltern: kein Name der Mutter"
assert_not_contains "$q_partnerin" "\"$SCHWIEGERMUTTER\"" "Verborgene Eltern: keine XREF der Mutter"
COOKIE_JAR="$JAR_PATRICK"
p_partnerin="$(baum "$PARTNERIN")"
assert_eq "$(jqr "$p_partnerin" '[.baum.knoten[] | select(.key == "m.V" or .key == "m.M") | .card.visible] | all')" "true" "Gegenprobe test-patrick: Eltern der Partnerin sichtbar"
assert_contains "$(jqr "$p_partnerin" '.baum.knoten[] | select(.key == "m.V") | .card.name')" "$PARTNERIN_VATER_NACHNAME" "Gegenprobe test-patrick: Name des Vaters"

echo "== test-pfad: Baum-Seite mit verborgener oder unbekannter Mitte =="
COOKIE_JAR="$JAR_PFAD"
assert_eq "$(schaufenster_login test-pfad "$PASSWORT")" "302" "Anmeldung test-pfad (Seite)"
sp_stief="$(get "${SEITE}&mitte=${STIEFMUTTER}")"
sp_unbekannt="$(get "${SEITE}&mitte=I999999999")"
sp_familie="$(get "${SEITE}&mitte=${ELTERNFAMILIE}")"
sp_unsinn="$(get "${SEITE}&mitte=%3Cb%3E")"
assert_eq "$(printf '%s' "$sp_stief" | attr meldung)" "$MELDUNG" "Verborgene Mitte: Meldung"
assert_eq "$(printf '%s' "$sp_unbekannt" | attr meldung)" "$MELDUNG" "Unbekannte Mitte: Meldung"
assert_eq "$(printf '%s' "$sp_familie" | attr meldung)" "$MELDUNG" "Familien-XREF als Mitte: Meldung"
assert_eq "$(printf '%s' "$sp_unsinn" | attr meldung)" "$MELDUNG" "Ungültige Mitte: Meldung"
assert_eq "$(printf '%s' "$sp_stief" | attr mitte)" "$ICH" "Verborgene Mitte: stattdessen ${ICH}"
assert_eq "$(printf '%s' "$sp_unbekannt" | attr mitte)" "$ICH" "Unbekannte Mitte: stattdessen ${ICH}"
assert_eq "$(printf '%s' "$sp_stief" | attr baum | jq -r '.baum.mitte')" "$ICH" "Verborgene Mitte: Baum von ${ICH}"
assert_eq "$(printf '%s' "$sp_stief" | attr home)" "$ICH" "Verborgene Mitte: home ${ICH}"
assert_eq "$(printf '%s' "$sp_stief" | ohne_csrf)" "$(printf '%s' "$sp_unbekannt" | ohne_csrf)" "Verborgen und unbekannt: Seite byte-gleich (ohne CSRF-Token)"
assert_eq "$(printf '%s' "$sp_familie" | ohne_csrf)" "$(printf '%s' "$sp_unbekannt" | ohne_csrf)" "Familien-XREF und unbekannt: Seite byte-gleich (ohne CSRF-Token)"
assert_not_contains "$sp_stief" "$STIEFMUTTER_NAME" "Verborgene Mitte: Name nicht auf der Seite"
assert_not_contains "$sp_stief" "\"$STIEFMUTTER\"" "Verborgene Mitte: XREF nicht in den Daten"
assert_eq "$(printf '%s' "$(get "$SEITE")" | attr meldung)" "" "Ohne ?mitte=: keine Meldung"

echo "== test-pfad: Straße mit verborgenem oder unbekanntem ?start= =="
ss_stief="$(get "${STRASSE}&start=${STIEFMUTTER}")"
ss_unbekannt="$(get "${STRASSE}&start=I999999999")"
ss_familie="$(get "${STRASSE}&start=${ELTERNFAMILIE}")"
ss_unsinn="$(get "${STRASSE}&start=%3Cb%3E")"
assert_eq "$(printf '%s' "$ss_stief" | attr meldung)" "$MELDUNG" "Verborgener Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_unbekannt" | attr meldung)" "$MELDUNG" "Unbekannter Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_familie" | attr meldung)" "$MELDUNG" "Familien-XREF als Anfang: Meldung"
assert_eq "$(printf '%s' "$ss_unsinn" | attr meldung)" "$MELDUNG" "Ungültiger Anfang: Meldung"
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
for x in "$ICH" "$vater"; do
    o="$(baum "$x")"
    assert_eq "$(jqr "$o" '.baum != null')" "true" "test-ohne-person: Baum ${x} geladen"
    assert_eq "$(jqr "$o" '[.baum.knoten[].card | select(.visible) | .relation | select(. != "")] | length')" "0" "test-ohne-person: Baum ${x} ohne Verwandtschaftsnamen"
    assert_eq "$(jqr "$o" '[.baum.knoten[].card | select(.directLine == true)] | length')" "0" "test-ohne-person: Baum ${x} ohne directLine:true"
done

echo "== test-ohne-person: Baum-Seite =="
o_seite="$(get "$SEITE")"
assert_eq "$(get_status "$SEITE")" "200" "Seite ohne verknüpfte Person -> 200"
assert_eq "$(printf '%s' "$o_seite" | attr home)" "$(printf '%s' "$o_seite" | attr mitte)" "test-ohne-person: Mitte = Ersatz-Start (home)"
assert_eq "$(printf '%s' "$o_seite" | attr baum | jq -r '.baum != null')" "true" "test-ohne-person: Seite bringt einen Baum mit"
assert_eq "$(printf '%s' "$o_seite" | attr baum | jq -r '[.baum.knoten[].card | select(.visible) | .relation | select(. != "")] | length')" "0" "test-ohne-person: Seite ohne Verwandtschaftsnamen"

echo "== test-ohne-rolle: kein Baumzugang =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-rolle.txt"
assert_eq "$(login test-ohne-rolle "$PASSWORT")" "302" "webtrees-Anmeldung test-ohne-rolle"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "403" "Ohne Baumzugang -> 403"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "kein-zugang" "Ohne Baumzugang: {error:\"kein-zugang\"}"
assert_contains "$(get "$SEITE")" "noch keinen Zugang" "Seite ohne Baumzugang: Hinweis statt Baum"

smoke_ende
