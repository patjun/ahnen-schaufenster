#!/usr/bin/env bash
# Smoke-Test Task 5: Baum-Endpunkt (Sanduhr). Voraussetzung: tests/smoke/setup-testkonten.sh wurde ausgeführt.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./lib.sh

PASSWORT="schaufenster-test"
API="/index.php?route=/tree/${TREE}/schaufenster/api/baum"
JAR_PATRICK="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-patrick.txt"
JAR_PFAD="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-pfad.txt"
BEISPIEL="../fixtures/baum-beispiel.json"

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

echo "== test-ohne-person: kein Betrachter =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-person.txt"
assert_eq "$(schaufenster_login test-ohne-person "$PASSWORT")" "302" "Anmeldung test-ohne-person"
for x in "$ICH" "$vater"; do
    o="$(baum "$x")"
    assert_eq "$(jqr "$o" '.baum != null')" "true" "test-ohne-person: Baum ${x} geladen"
    assert_eq "$(jqr "$o" '[.baum.knoten[].card | select(.visible) | .relation | select(. != "")] | length')" "0" "test-ohne-person: Baum ${x} ohne Verwandtschaftsnamen"
    assert_eq "$(jqr "$o" '[.baum.knoten[].card | select(.directLine == true)] | length')" "0" "test-ohne-person: Baum ${x} ohne directLine:true"
done

echo "== test-ohne-rolle: kein Baumzugang =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-rolle.txt"
assert_eq "$(login test-ohne-rolle "$PASSWORT")" "302" "webtrees-Anmeldung test-ohne-rolle"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "403" "Ohne Baumzugang -> 403"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "kein-zugang" "Ohne Baumzugang: {error:\"kein-zugang\"}"

smoke_ende
