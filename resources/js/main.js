// Einstieg: liest die Daten, die StreetPage in #strasse ablegt, baut die Straße auf und öffnet beim Klick auf eine
// Person ihren Lebensweg. Von dort und von jedem Fenster aus führt „Im Baum zeigen“ in die Baum-Ansicht.
import { mountStreet } from 'schaufenster/street.js';
import { mitParameter, ohneParameter } from 'schaufenster/baum-modell.js';
import { nachkommen } from 'schaufenster/descendants.js';
import { openLife } from 'schaufenster/life.js';
import { useLeaflet } from 'schaufenster/map.js';
// Abmelden über Ajax, danach auf die Schaufenster-Anmeldeseite (auch für Formulare, die street.js/life.js bauen).
import 'schaufenster/abmelden.js';

const root = document.getElementById('strasse');

if (root && root.dataset.startCard) {
    const silhouettes = JSON.parse(root.dataset.silhouetten ?? '{}');
    const loginUrl = root.dataset.login ?? '';
    const logoutUrl = root.dataset.abmelden ?? '';
    const baumUrl = root.dataset.baumUrl ?? '';
    useLeaflet(JSON.parse(root.dataset.leaflet ?? '{}'));

    const openPerson = (xref, origin) => {
        root.dispatchEvent(new CustomEvent('schaufenster:person', { detail: { xref }, bubbles: true }));
        openLife(xref, {
            apiBase: root.dataset.leben,
            origin,
            inertRoot: root,
            silhouettes,
            loginUrl,
            logoutUrl,
            isOnStreet: (other) => street.isOnStreet(other),
            isStart: (other) => street.start.xref === other,
            onNavigate: (other) => street.navigateTo(other),
            onRestartFrom: (other, card) => street.restartFrom(other, card),
            // Ohne Baum-Adresse (Hinweisseiten) gibt es den Knopf nicht.
            onShowInTree: baumUrl ? (other) => {
                window.location.href = mitParameter(baumUrl, 'person', other, window.location.href);
            } : undefined,
        });
    };

    // Linke Seite „Deine Familie“: nur, wenn die Seite die Familien-API mitbringt.
    const familie = root.dataset.familie
        ? nachkommen({
            api: root.dataset.familie,
            silhouettes,
            loginUrl,
            logoutUrl,
            onOpenPerson: openPerson,
            onRestartFrom: (xref, card) => street.restartFrom(xref, card),
            baumUrl,
        })
        : null;

    const street = mountStreet(root, {
        apiBase: root.dataset.api,
        start: JSON.parse(root.dataset.startCard),
        silhouettes,
        loginUrl,
        logoutUrl,
        familie,
        onOpenPerson: openPerson,
        // Karte der eigenen Person: „Nach Hause“ führt dorthin, auch wenn die Straße bei einer anderen beginnt (?start=).
        home: root.dataset.homeCard ? JSON.parse(root.dataset.homeCard) : undefined,
        baumUrl,
        meldung: root.dataset.meldung ?? '',
    });

    // ?start= war nur für den Einstieg gedacht: aus der Adresse nehmen, damit Neuladen und Lesezeichen nicht dabei bleiben.
    const adresse = new URL(window.location.href);
    if (adresse.searchParams.has('start')) {
        window.history.replaceState(window.history.state, '', ohneParameter(adresse.href, 'start'));
    }
}
