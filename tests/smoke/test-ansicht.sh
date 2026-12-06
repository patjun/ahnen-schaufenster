#!/usr/bin/env bash
# Smoke-Test 0.2.0: Ansicht (Kontrast, Schrift) am Konto speichern und im Seitenkopf ausliefern.
# Voraussetzung: tests/smoke/setup-testkonten.sh wurde ausgeführt. Setzt am Ende Kontrast „aus“ und Schrift 100.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./lib.sh

LOGIN="/index.php?route=/schaufenster"
STRASSE="/index.php?route=/tree/${TREE}/schaufenster"
API="/index.php?route=/tree/${TREE}/schaufenster/api/ansicht"
PASSWORT="schaufenster-test"

html_tag() { printf '%s' "$1" | grep -o '<html[^>]*>' | head -1; }
csrf_aus_kopf() { html_tag "$1" | sed -n 's/.*data-csrf="\([^"]*\)".*/\1/p'; }
speichern() { # speichern <csrf> <feld=wert>...
    local csrf="$1"; shift
    local args=()
    for f in "$@"; do args+=(--data-urlencode "$f"); done
    wt_curl -o /dev/null -w '%{http_code}' -D "$SCHAUFENSTER_HEADER" ${args[@]+"${args[@]}"} --data-urlencode "_csrf=${csrf}" "${BASE_URL}${API}"
}

echo "== Anonym =="
neue_sitzung
body="$(get "$LOGIN")"
assert_contains "$body" "js%2Fkopf.js" "Anmeldeseite lädt das Kopf-Skript"
assert_not_contains "$(html_tag "$body")" "data-kontrast=" "Anmeldeseite ohne Kontowert"
csrf="$(printf '%s' "$body" | csrf_aus_html)"
assert_eq "$(speichern "$csrf" kontrast=an)" "401" "POST api/ansicht anonym -> 401"

echo "== Angemeldet =="
schaufenster_login test-patrick "$PASSWORT" >/dev/null
body="$(get "$STRASSE")"
assert_contains "$body" "js%2Fkopf.js" "Straße lädt das Kopf-Skript"
csrf="$(csrf_aus_kopf "$body")"
assert_eq "$([ -n "$csrf" ] && echo ja)" "ja" "Straße trägt data-csrf am <html>"

assert_eq "$(speichern "$csrf" kontrast=an schrift=150)" "204" "Kontrast an + Schrift 150 speichern -> 204"
kopf="$(html_tag "$(get "$STRASSE")")"
assert_contains "$kopf" 'data-kontrast="an"' "Seitenkopf: data-kontrast=an"
assert_contains "$kopf" 'data-schrift="150"' "Seitenkopf: data-schrift=150"

assert_eq "$(speichern "$csrf" schrift=175)" "400" "ungültige Schriftstufe -> 400"
assert_eq "$(speichern "$csrf" kontrast=vielleicht schrift=125)" "400" "ungültiger Kontrast -> 400"
assert_eq "$(speichern "$csrf")" "400" "ohne Werte -> 400"
assert_contains "$(html_tag "$(get "$STRASSE")")" 'data-schrift="150"' "nach Ablehnung unverändert 150"

echo "== Ohne gültigen Token =="
status="$(speichern "falsch" kontrast=aus)"
assert_eq "$status" "302" "falscher Token -> Umleitung durch webtrees (CheckCsrf)"
assert_contains "$(html_tag "$(get "$STRASSE")")" 'data-kontrast="an"' "falscher Token speichert nichts"
# Die CSRF-Meldung von webtrees bleibt in der Sitzung; die Anmeldeseite zeigt sie (ohne ?abgelaufen=1) weiterhin an.

echo "== Zurücksetzen =="
assert_eq "$(speichern "$csrf" kontrast=aus schrift=100)" "204" "zurück auf aus/100"

echo "== Abgelaufene Anmeldung: Hinweis auf der Anmeldeseite =="
neue_sitzung
speichern "falsch" kontrast=an >/dev/null
body="$(get "${LOGIN}&abgelaufen=1")"
assert_contains "$body" "Deine Anmeldung war abgelaufen." "?abgelaufen=1 zeigt die deutsche Meldung"
assert_not_contains "$body" 'class="meldung"' "?abgelaufen=1 ersetzt die webtrees-Meldung"
assert_not_contains "$(get "$LOGIN")" 'class="meldung"' "Meldung ist danach verbraucht"
neue_sitzung
speichern "falsch" kontrast=an >/dev/null
body="$(get "$LOGIN")"
assert_contains "$body" 'class="meldung"' "ohne Parameter: webtrees-Hinweis wie bisher"
assert_not_contains "$body" "Deine Anmeldung war abgelaufen." "ohne Parameter keine eigene Meldung"

smoke_ende
