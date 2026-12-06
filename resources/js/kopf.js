// Ansicht vor dem ersten Zeichnen (klassisches Skript im <head>, nach den Stylesheets).
//
// - data-kontrast / data-schrift am <html> kommen vom Server (Kontowert). Fehlen sie (Anmeldeseite, leeres Konto),
//   gilt der im Browser gespeicherte Wert. Ein Kontowert wird in den Browser gespiegelt, ein leerer überschreibt nichts.
// - Abgeleitet: data-kontrast-aktiv (eigene Wahl „an“, oder ohne Wahl die Systemeinstellung „mehr Kontrast“) und
//   data-schmal (Fensterbreite ÷ Schriftfaktor ≤ 760 px, wie beim Browser-Zoom), dazu die theme-color.
// - Ändert das Ansicht-Menü data-kontrast oder data-schrift, rechnet das Skript neu und speichert im Browser.
(function () {
    'use strict';

    var root = document.documentElement;
    var SPEICHER = 'schaufenster-ansicht';
    var SCHMAL_BIS = 760;
    // Wie Service/Ansicht::SCHRIFT (ein Test vergleicht beide); andere Browserwerte gelten als keine Wahl.
    var SCHRIFTSTUFEN = ['100', '125', '150', '200'];
    var GUELTIG = {
        kontrast: function (w) { return w === 'an' || w === 'aus'; },
        schrift: function (w) { return SCHRIFTSTUFEN.indexOf(w) !== -1; },
    };

    function lesen() {
        try {
            var werte = JSON.parse(localStorage.getItem(SPEICHER) || '{}');
            return werte && typeof werte === 'object' ? werte : {};
        } catch (e) {
            return {};
        }
    }

    function schreiben(werte) {
        try {
            localStorage.setItem(SPEICHER, JSON.stringify(werte));
        } catch (e) {
            // Privates Fenster o. Ä.: Die Ansicht gilt dann nur für diese Seite.
        }
    }

    function umschalten(name, an) {
        if (an && !root.hasAttribute(name)) {
            root.setAttribute(name, '');
        } else if (!an && root.hasAttribute(name)) {
            root.removeAttribute(name);
        }
    }

    var system = window.matchMedia ? window.matchMedia('(prefers-contrast: more)') : null;

    function ableiten() {
        var kontrast = root.getAttribute('data-kontrast');
        umschalten('data-kontrast-aktiv', kontrast === 'an' || (kontrast !== 'aus' && !!(system && system.matches)));

        var faktor = (parseInt(root.getAttribute('data-schrift'), 10) || 100) / 100;
        umschalten('data-schmal', window.innerWidth / faktor <= SCHMAL_BIS);

        var meta = document.querySelector('meta[name="theme-color"]');
        var grund = getComputedStyle(root).getPropertyValue('--grund').trim();
        if (meta && grund) {
            meta.setAttribute('content', grund);
        }
    }

    // Start: Kontowert gewinnt und wird gespiegelt; ohne Kontowert gilt ein gültiger Browserwert.
    var gespeichert = lesen();
    var werte = {};
    ['kontrast', 'schrift'].forEach(function (name) {
        var vomKonto = root.getAttribute('data-' + name);
        if (vomKonto && GUELTIG[name](vomKonto)) {
            werte[name] = vomKonto;
        } else if (typeof gespeichert[name] === 'string' && GUELTIG[name](gespeichert[name])) {
            werte[name] = gespeichert[name];
            root.setAttribute('data-' + name, gespeichert[name]);
        }
    });
    schreiben(werte);
    ableiten();

    new MutationObserver(function () {
        var neu = {};
        ['kontrast', 'schrift'].forEach(function (name) {
            var wert = root.getAttribute('data-' + name);
            if (wert && GUELTIG[name](wert)) {
                neu[name] = wert;
            }
        });
        schreiben(neu);
        ableiten();
    }).observe(root, { attributes: true, attributeFilter: ['data-kontrast', 'data-schrift'] });

    window.addEventListener('resize', ableiten);
    if (system && system.addEventListener) {
        system.addEventListener('change', ableiten);
    }
}());
