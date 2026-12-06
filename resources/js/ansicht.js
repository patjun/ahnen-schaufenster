// Ansicht-Menü (Kontrast, Schriftgröße). Ohne Importe, damit es auch auf den Hinweisseiten ohne Import-Map läuft.
//
// Die Schablone <template id="ansicht-menue"> rendert der Server aus Service/Ansicht (einzige Werteliste). Jede Kopie
// bekommt ein eigenes Kürzel für id/name/for. Eine Änderung setzt data-kontrast/data-schrift am <html> (kopf.js leitet
// daraus Kontrastmodus und schmale Ansicht ab und merkt die Wahl im Browser) und speichert sie im Konto.

const root = document.documentElement;
const alleKopien = new Set();
let zaehler = 0;

/** Menükopien im Dokument. Eine Kopie, die schon einmal eingehängt war und jetzt fehlt (Lebensweg zu), fällt weg. */
function* kopienIm() {
    for (const menue of alleKopien) {
        if (menue.isConnected) {
            menue.dataset.eingehaengt = '1';
            yield menue;
        } else if (menue.dataset.eingehaengt) {
            alleKopien.delete(menue);
        } else {
            yield menue; // gerade gebaut, noch nicht eingehängt
        }
    }
}

function vorlage() {
    return document.getElementById('ansicht-menue');
}

/** Stand aller Menükopien aus den Attributen am <html> herstellen. */
function abgleichen() {
    const kontrast = root.hasAttribute('data-kontrast-aktiv');
    const schrift = root.getAttribute('data-schrift') || '100';
    for (const menue of kopienIm()) {
        menue.querySelector('input[role=switch]').checked = kontrast;
        for (const radio of menue.querySelectorAll('input[type=radio]')) {
            radio.checked = radio.value === schrift;
        }
    }
}

function melden(text, link = null) {
    for (const menue of kopienIm()) {
        const meldung = menue.querySelector('.ansicht-meldung');
        meldung.replaceChildren(text);
        if (link) {
            const a = document.createElement('a');
            a.href = link.href;
            a.textContent = link.text;
            meldung.append(' ', a);
        }
        meldung.hidden = false;
    }
}

// Speichern nacheinander: Bei schnellen Wechseln darf eine ältere Anfrage nicht als letzte ankommen. Was während einer
// laufenden Anfrage gewählt wird, sammelt sich (je Wert nur der neueste) und geht danach in einer Anfrage hinaus.
let ausstehend = null;
let laeuft = false;

function speichern(werte) {
    ausstehend = { ...ausstehend, ...werte };
    if (!laeuft) {
        abarbeiten();
    }
}

async function abarbeiten() {
    laeuft = true;
    while (ausstehend) {
        const werte = ausstehend;
        ausstehend = null;
        try {
            await senden(werte);
        } catch {
            // Ein unerwarteter Fehler darf die Schlange nicht anhalten.
        }
    }
    laeuft = false;
}

const formular = (werte) => new URLSearchParams({ ...werte, _csrf: root.dataset.csrf ?? '' });

// Seite wird verlassen (Neuladen, Weiterklicken), während noch etwas wartet: zuletzt gewählte Werte als Beacon senden.
window.addEventListener('pagehide', () => {
    if (ausstehend && vorlage()) {
        navigator.sendBeacon(vorlage().dataset.api, formular(ausstehend));
        ausstehend = null;
    }
});

function meldungAus() {
    for (const menue of kopienIm()) {
        menue.querySelector('.ansicht-meldung').hidden = true;
    }
}

async function senden(werte) {
    const t = vorlage();
    let antwort;
    try {
        // redirect: 'manual' – webtrees leitet bei ungültigem Token (abgelaufene Sitzung) um, statt zu antworten.
        // keepalive – überlebt ein Neuladen direkt nach dem Wechsel; Zeitlimit – eine hängende Anfrage hält nichts auf.
        antwort = await fetch(t.dataset.api, {
            method: 'POST',
            body: formular(werte),
            credentials: 'same-origin',
            redirect: 'manual',
            keepalive: true,
            signal: AbortSignal.timeout?.(10000), // Safari < 16 kennt timeout() nicht: dann ohne Zeitlimit
        });
    } catch {
        antwort = null;
    }
    if (antwort?.status === 204) {
        meldungAus();
        return;
    }
    // Umleitung (CheckCsrf), 401 oder webtrees' Cookie-Prüfung (406, Sitzungscookie fehlt): Anmeldung abgelaufen.
    if (antwort && (antwort.type === 'opaqueredirect' || antwort.status === 401 || antwort.status === 406)) {
        melden('Deine Anmeldung ist abgelaufen, die Ansicht wurde nicht im Konto gespeichert.', { href: t.dataset.anmeldung, text: 'Neu anmelden' });
    } else {
        melden('Die Ansicht ließ sich nicht speichern. Bitte später noch einmal wählen.');
    }
}

function aendern(name, wert) {
    root.setAttribute(`data-${name}`, wert);
    abgleichen();
    speichern({ [name]: wert });
}

function schliessen(menue, fokus = false) {
    const knopf = menue.querySelector('.ansicht-knopf');
    menue.querySelector('.ansicht-panel').hidden = true;
    knopf.setAttribute('aria-expanded', 'false');
    if (fokus) {
        knopf.focus();
    }
}

function oeffnen(menue) {
    for (const andere of kopienIm()) {
        if (andere !== menue) schliessen(andere);
    }
    const knopf = menue.querySelector('.ansicht-knopf');
    const panel = menue.querySelector('.ansicht-panel');
    panel.hidden = false;
    knopf.setAttribute('aria-expanded', 'true');
    // Nicht über den linken Rand hinaus (der Knopf steht nicht immer ganz rechts).
    panel.style.right = '0';
    const links = panel.getBoundingClientRect().left;
    if (links < 8) {
        panel.style.right = `${links - 8}px`;
    }
    // Platz bis zum unteren Rand messen, damit das Menü auch mit Browser-Werkzeugleisten ganz sichtbar bleibt.
    const unten = knopf.getBoundingClientRect().bottom;
    panel.style.setProperty('--menue-max-h', `${Math.max(120, window.innerHeight - unten - 12)}px`);
}

/** Klont das Menü in `platz` (an den Anfang oder vor `vor`). Gibt das Menü zurück oder null ohne Schablone. */
export function mountAnsicht(platz, vor = null) {
    const t = vorlage();
    if (!t || !platz) {
        return null;
    }
    const kuerzel = `k${++zaehler}`;
    const html = t.innerHTML.replaceAll('§§', kuerzel);
    const huelle = document.createElement('div');
    huelle.innerHTML = html;
    const menue = huelle.firstElementChild;
    platz.insertBefore(menue, vor);
    alleKopien.add(menue);

    const knopf = menue.querySelector('.ansicht-knopf');
    knopf.addEventListener('click', () => {
        if (knopf.getAttribute('aria-expanded') === 'true') {
            schliessen(menue);
        } else {
            oeffnen(menue);
        }
    });
    menue.querySelector('input[role=switch]').addEventListener('change', (event) => {
        aendern('kontrast', event.target.checked ? 'an' : 'aus');
    });
    for (const radio of menue.querySelectorAll('input[type=radio]')) {
        radio.addEventListener('change', () => aendern('schrift', radio.value));
    }
    // Escape schließt nur das Menü (nicht den Lebensweg dahinter); Berührungen hier sind keine Wischgesten.
    menue.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && knopf.getAttribute('aria-expanded') === 'true') {
            event.stopPropagation();
            schliessen(menue, true);
        }
    });
    for (const art of ['touchstart', 'touchend']) {
        menue.addEventListener(art, (event) => event.stopPropagation(), { passive: true });
    }
    abgleichen();

    return menue;
}

// Klick außerhalb schließt offene Menüs.
document.addEventListener('click', (event) => {
    for (const menue of kopienIm()) {
        if (!menue.contains(event.target)) schliessen(menue);
    }
});

// Kontrast über die Systemeinstellung (ohne eigene Wahl) geändert: Schalter nachziehen.
new MutationObserver(abgleichen).observe(root, { attributes: true, attributeFilter: ['data-kontrast-aktiv', 'data-schrift'] });

// Serverseitige Plätze (Hinweisseiten).
for (const platz of document.querySelectorAll('[data-ansicht-platz]')) {
    mountAnsicht(platz, platz.firstElementChild);
}
