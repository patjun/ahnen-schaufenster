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
# „Im Baum zeigen“: Person, Partner(in) und Nachkommen von ICH sind im Baum erreichbar.
assert_eq "$(jqr "$p_ich" '.family.person.imBaum')" "true" "Person selbst imBaum:true"
assert_eq "$(jqr "$p_ich" '.family.families[0].spouse.imBaum')" "true" "Partner(in) imBaum:true"
assert_eq "$(jqr "$p_ich" '[.family.families[].children[] | select(.visible == true) | .imBaum] | all')" "true" "Alle sichtbaren Kinder imBaum:true"
assert_eq "$(jqr "$p_ich" '[.family.families[].children[] | select(.visible == false) | has("imBaum")] | any')" "false" "Verborgene Kinder ohne imBaum"
assert_not_contains "$p_ich" "<span" "Keine HTML-Auszeichnung in der Antwort"
assert_not_contains "$p_ich" "<bdi>" "Keine bdi-Auszeichnung in der Antwort"

# Value: protects=jede Ehefamilie trägt marriage; eine Ehe mit bekanntem Jahr (Eltern) liefert {date, place} mit dem Jahr;
#   fails_when=marriage() fehlt, liefert andere Schlüssel oder verliert das Datum; why_new=die Antwort wurde bisher nur auf
#   Partner und Kinder geprüft; seam=none; no_claim=Ort der Ehe (baum.sh nennt nur das Jahr); die Ehe von ICH selbst hat kein Datum
echo "== test-patrick: Hochzeitsangabe der Ehefamilie =="
assert_eq "$(jqr "$p_ich" '[.family.families[] | has("marriage")] | all')" "true" "Jede Ehefamilie hat den Schlüssel marriage"
assert_eq "$(jqr "$p_ich" '[.family.families[] | .marriage | select(. != null) | ((keys == ["date","place"]) and (.date != null or .place != null))] | all')" "true" "marriage: null oder {date, place} mit mindestens einem Wert"
# Eine Ehe mit bekanntem Jahr (Eltern von ICH laut baum.sh): das Datum steht in marriage.date.
vater_xref="$(get_json "/index.php?route=/tree/${TREE}/schaufenster/api/station/${ICH}" | jq -r '.station.father.xref // empty')"
if [ -n "$vater_xref" ] && [ -n "${ELTERNFAMILIE:-}" ] && [ -n "${ELTERN_HEIRAT_JAHR:-}" ]; then
    p_vater="$(familie "$vater_xref")"
    assert_eq "$(jqr "$p_vater" "[.family.families[] | select(.family == \"${ELTERNFAMILIE}\") | .marriage.date] | first | tostring | contains(\"${ELTERN_HEIRAT_JAHR}\")")" "true" "Ehe der Eltern: marriage.date enthält ${ELTERN_HEIRAT_JAHR}"
    assert_eq "$(jqr "$p_vater" "[.family.families[] | select(.family == \"${ELTERNFAMILIE}\") | .marriage | (keys == [\"date\",\"place\"])] | first")" "true" "Ehe der Eltern: marriage hat genau die Schlüssel date und place"
else
    echo "SKIP Ehe der Eltern (Vater, ELTERNFAMILIE oder ELTERN_HEIRAT_JAHR fehlt)"
fi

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
    "visible"
  ]
]' "Verborgene Karten haben genau den Schlüssel visible"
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

# Value: protects=Konto ohne verknüpfte eigene Person bekommt die Familie ohne Verwandtschaftsnamen und ohne Linienzeichen;
#   fails_when=FamilyApi nimmt statt ownRecord() die Ersatz-Startperson als Betrachter und nennt "deine Ehefrau";
#   why_new=test-station.sh prüft das nur für die Stations-API; seam=none;
#   no_claim=Sprache des Kontos (kein Testkonto mit englischer Oberfläche; Konten werden hier nicht angelegt)
echo "== test-ohne-person: kein Betrachter =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-person.txt"
assert_eq "$(schaufenster_login test-ohne-person "$PASSWORT")" "302" "Anmeldung test-ohne-person"
o_ich="$(familie "$ICH")"
assert_eq "$(jqr "$o_ich" '.family.person.xref')" "$ICH" "test-ohne-person: Familie von ${ICH} geladen"
assert_eq "$(jqr "$o_ich" '[.. | objects | select(has("relation"))] | length > 0')" "true" "test-ohne-person: sichtbare Karten vorhanden"
assert_eq "$(jqr "$o_ich" '[.. | objects | select(has("relation")) | select(.relation != "" and .relation != null)] | length')" "0" "test-ohne-person: ohne Verwandtschaftsnamen"
assert_not_contains "$o_ich" '"directLine":true' "test-ohne-person: ohne directLine:true"

echo "== test-ohne-rolle: kein Baumzugang =="
COOKIE_JAR="${TMPDIR:-/tmp}/schaufenster-smoke-cookies-ohne-rolle.txt"
assert_eq "$(login test-ohne-rolle "$PASSWORT")" "302" "webtrees-Anmeldung test-ohne-rolle"
wt_curl -o "$SCHAUFENSTER_BODY" -D "$SCHAUFENSTER_HEADER" -H 'Accept: application/json' "${BASE_URL}${API}/${ICH}"
assert_eq "$(status_aus_kopf)" "403" "Ohne Baumzugang -> 403"
assert_eq "$(jq -r '.error' "$SCHAUFENSTER_BODY" 2>/dev/null)" "kein-zugang" "Ohne Baumzugang: {error:\"kein-zugang\"}"

smoke_ende
