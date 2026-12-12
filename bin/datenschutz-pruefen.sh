#!/usr/bin/env bash
# Datenschutz-Wächter: Das Repository ist öffentlich, echte Namen, Orte und Kennungen aus dem Familienbaum
# dürfen nicht hinein. Prüft alle eingecheckten Dateien (und optional Commit-Nachrichten) gegen eine Liste
# verbotener Begriffe.
#
# Die Liste selbst ist nie im Repository:
#   lokal:  .datenschutz-liste (steht in .gitignore), ein Begriff pro Zeile, # leitet Kommentare ein
#   GitHub: Secret DATENSCHUTZ_LISTE mit demselben Inhalt, kommt als Umgebungsvariable herein
#
# Aufruf: bin/datenschutz-pruefen.sh [COMMIT-BEREICH]   z. B. origin/main..HEAD
# Die Ausgabe nennt nur Datei und Zeile bzw. Commit, nie den gefundenen Begriff – die Protokolle der
# GitHub-Prüfungen sind öffentlich.
set -euo pipefail

cd "$(dirname "$0")/.."
bereich="${1:-}"
fehler=0

liste="$(mktemp)"
trap 'rm -f "$liste"' EXIT
if [ -n "${DATENSCHUTZ_LISTE:-}" ]; then
  printf '%s\n' "$DATENSCHUTZ_LISTE" > "$liste"
elif [ -f .datenschutz-liste ]; then
  cat .datenschutz-liste > "$liste"
fi
# Kommentare, Leerzeilen und Wagenrückläufe entfernen.
sed -i.bak -e 's/\r$//' -e '/^[[:space:]]*#/d' -e '/^[[:space:]]*$/d' "$liste" && rm -f "$liste.bak"

# 1. Dateien, die nie eingecheckt sein dürfen.
verboten_dateien="$(git ls-files -- 'tests/smoke/baum.sh' '.datenschutz-liste' '*.ged' '*.GED' '*.gedcom' '*.sql' '.env' '*.env')"
if [ -n "$verboten_dateien" ]; then
  echo "FEHLER: Diese Dateien dürfen nicht im Repository liegen:"
  printf '  %s\n' $verboten_dateien
  fehler=1
fi

# 2. Verbotene Begriffe.
if [ ! -s "$liste" ]; then
  if [ "${DATENSCHUTZ_OPTIONAL:-}" = "1" ]; then
    echo "Hinweis: Keine Begriffsliste vorhanden (Pull Request aus einem Fork) – Begriffsprüfung übersprungen."
    exit "$fehler"
  fi
  echo "FEHLER: Keine Begriffsliste gefunden (.datenschutz-liste oder Secret DATENSCHUTZ_LISTE)."
  exit 1
fi
anzahl="$(wc -l < "$liste" | tr -d ' ')"

# -I: Binärdateien (Bilder) auslassen; -w: nur ganze Wörter; nur Datei:Zeile ausgeben.
treffer="$(git grep -I -n -i -w -F -f "$liste" -- . | cut -d: -f1,2 || true)"
if [ -n "$treffer" ]; then
  echo "FEHLER: Verbotene Begriffe in eingecheckten Dateien (Datei:Zeile):"
  printf '  %s\n' $treffer
  fehler=1
fi

if [ -n "$bereich" ]; then
  commits="$(git log --format=%H "$bereich")"
  for c in $commits; do
    if git log -1 --format=%B "$c" | grep -q -i -w -F -f "$liste"; then
      echo "FEHLER: Verbotener Begriff in der Nachricht von Commit ${c:0:7}."
      fehler=1
    fi
  done
fi

if [ "$fehler" -eq 0 ]; then
  echo "Datenschutz: in Ordnung (${anzahl} Begriffe geprüft${bereich:+, Commits $bereich})."
fi
exit "$fehler"
