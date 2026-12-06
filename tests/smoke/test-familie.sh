#!/usr/bin/env bash
# Smoke-Test: Familien-Endpunkt (linke Seite der Straße, „Deine Familie“). Voraussetzung: setup-testkonten.sh wurde ausgeführt.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./lib.sh

PASSWORT="schaufenster-test"
API="/index.php?route=/tree/${TREE}/schaufenster/api/familie"
JAR_PATRICK="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-patrick.txt"
JAR_PFAD="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-pfad.txt"

# Familie als JSON. Aufruf: familie <xref>
familie() {
    get_json "${API}/$1"
}

# Wert per jq. Aufruf: jqr <json> <filter>
jqr() {
    printf '%s' "$1" | jq -r "$2"
}

status_aus_kopf() {
    sed -n 's/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' "$SCHAUFENSTER_HEADER" | tail -1
}

echo "== Anonym =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-anonym.txt"
neue_sitzung
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "401" "Familie anonym -> 401"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "anmeldung" "Anonym: JSON {error:\"anmeldung\"}"
assert_contains "$(grep -i '^content-type' "$SCHAUFENSTER_HEADER")" "application/json" "Anonym: Typ application/json"

echo "== test-patrick: Familie ${ICH} =="
COOKIE_JAR="$JAR_PATRICK"
assert_eq "$(schaufenster_login test-patrick "$PASSWORT")" "302" "Anmeldung test-patrick"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "200" "Familie ${ICH} -> 200"
assert_contains "$(grep -i '^content-type' "$SCHAUFENSTER_HEADER")" "application/json" "Familie: Typ application/json"
assert_contains "$(grep -i '^cache-control' "$SCHAUFENSTER_HEADER")" "no-store" "Familie: cache-control no-store"
p_ich="$(cat "$SCHAUFENSTER_BODY")"
assert_eq "$(jqr "$p_ich" '.family.person.xref')" "$ICH" "Person der Antwort ist ${ICH}"
assert_eq "$(jqr "$p_ich" 'has("hidden")')" "false" "Sichtbare Person mit Familie: ohne hidden"
assert_eq "$(jqr "$p_ich" '.family.families | length')" "1" "Eine Ehefamilie"
assert_eq "$(jqr "$p_ich" '.family.families[0].spouse.xref')" "$PARTNERIN" "Partner(in) ist ${PARTNERIN}"
assert_eq "$(jqr "$p_ich" '.family.families[0].spouse.relation')" "$PARTNERIN_RELATION" "Partner(in) relation = ${PARTNERIN_RELATION}"
assert_eq "$(jqr "$p_ich" ".family.families[0].children[] | select(.xref==\"${KIND}\") | .relation")" "$KIND_RELATION" "Kind ${KIND} relation = ${KIND_RELATION}"
assert_eq "$(jqr "$p_ich" ".family.families[0].children[] | select(.xref==\"${KIND}\") | .hasFamily")" "$KIND_HAT_FAMILIE" "Kind ${KIND} hasFamily = ${KIND_HAT_FAMILIE}"
assert_eq "$(jqr "$p_ich" '[.family.families[].children[] | select(.visible == true) | select(has("hasFamily") | not)] | length')" "0" "Alle sichtbaren Kinder-Karten haben hasFamily"
assert_not_contains "$p_ich" "<span" "Keine HTML-Auszeichnung in der Antwort"
assert_not_contains "$p_ich" "<bdi>" "Keine bdi-Auszeichnung in der Antwort"

echo "== test-patrick: Person ohne zählende Familie =="
if [ "$KIND_HAT_FAMILIE" = "false" ]; then
    ohne="$KIND"
else
    ohne="${OHNE_FAMILIE_PERSON:-}"
fi
if [ -n "$ohne" ]; then
    p_ohne="$(familie "$ohne")"
    assert_eq "$(jqr "$p_ohne" '.family')" "null" "Person ${ohne} ohne Familie -> family:null"
    assert_eq "$(jqr "$p_ohne" 'has("hidden")')" "false" "Person ${ohne} ohne Familie: ohne hidden"
else
    echo "SKIP Person ohne zählende Familie (KIND_HAT_FAMILIE=true und OHNE_FAMILIE_PERSON nicht gesetzt)"
fi

echo "== test-patrick: unbekannte Kennung =="
p_unbekannt="$(familie "X999999")"
assert_eq "$p_unbekannt" '{"family":null,"hidden":true}' "Unbekannte Kennung -> {family:null,hidden:true}"

echo "== test-pfad (Beziehungspfad 1): verborgen = unbekannt =="
COOKIE_JAR="$JAR_PFAD"
assert_eq "$(schaufenster_login test-pfad "$PASSWORT")" "302" "Anmeldung test-pfad"
for x in "$SCHWIEGERMUTTER" "$EHE_KIND_LEBEND"; do
    q="$(familie "$x")"
    assert_eq "$q" '{"family":null,"hidden":true}' "Verborgene ${x} -> byte-gleich {family:null,hidden:true}"
done
assert_eq "$(familie X999999)" '{"family":null,"hidden":true}' "Unbekannte Kennung für test-pfad ebenso"
q_ich="$(familie "$ICH")"
assert_eq "$(jqr "$q_ich" '.family.person.xref')" "$ICH" "Gegenprobe test-pfad: ${ICH} sichtbar mit Familie"
assert_eq "$(jqr "$q_ich" '.family.families[0].spouse.visible')" "true" "Gegenprobe test-pfad: Partner(in) sichtbar (Pfadlänge 1)"
assert_not_contains "$q_ich" "$SCHWIEGERMUTTER_NACHNAME" "test-pfad: kein Name der verborgenen Schwiegermutter in der Antwort"

echo "== test-pfad: verborgene Karte in sichtbarer Familie =="
if [ -n "${VERBORGEN_KARTE_PERSON:-}" ]; then
    q_v="$(familie "$VERBORGEN_KARTE_PERSON")"
    verborgene="$(jqr "$q_v" '[.family.families[] | (.spouse // empty), .children[] | select(.visible == false)] | length')"
    assert_eq "$([ "$verborgene" -gt 0 ] && echo ja)" "ja" "Familie von ${VERBORGEN_KARTE_PERSON} enthält eine verborgene Karte (${verborgene})"
    assert_eq "$(jqr "$q_v" '[.family.families[] | (.spouse // empty), .children[] | select(.visible == false) | keys] | unique')" '[
  [
    "visible",
    "xref"
  ]
]' "Verborgene Karten haben genau die Schlüssel xref, visible"
else
    echo "SKIP verborgene Karte (VERBORGEN_KARTE_PERSON nicht gesetzt)"
fi

echo "== PEDI-Vermerk =="
if [ -n "${PEDI_ELTERNTEIL:-}" ] && [ -n "${PEDI_KIND:-}" ] && [ -n "${PEDI_VERMERK:-}" ]; then
    COOKIE_JAR="$JAR_PATRICK"
    p_pedi="$(familie "$PEDI_ELTERNTEIL")"
    assert_eq "$(jqr "$p_pedi" ".family.families[].children[] | select(.xref==\"${PEDI_KIND}\") | .note")" "$PEDI_VERMERK" "Kind ${PEDI_KIND}: Vermerk ${PEDI_VERMERK}"
else
    echo "SKIP PEDI-Vermerk (PEDI_ELTERNTEIL/PEDI_KIND/PEDI_VERMERK nicht gesetzt)"
fi

echo "== test-ohne-rolle: kein Baumzugang =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-rolle.txt"
assert_eq "$(login test-ohne-rolle "$PASSWORT")" "302" "webtrees-Anmeldung test-ohne-rolle"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "403" "Ohne Baumzugang -> 403"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "kein-zugang" "Ohne Baumzugang: {error:\"kein-zugang\"}"

smoke_ende
