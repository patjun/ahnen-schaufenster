// Die Baum-Ansicht (Sanduhr): du in der Mitte (oder die mit ★ gewählte Person, ?mitte=), Vorfahren oben, Nachkommen
// unten. Der Graph aller von der Mitte erreichbaren Personen kommt einmal mit der Seite (data-graf); was davon sichtbar ist, bestimmt ein Zustand nur im Browser
// (aufgeklappte Ränder, gewählte Ehen und Elternfamilien, baum-modell.js). Kästchen stehen absolut nach layout(), Linien
// in einer SVG-Ebene; die Fläche lässt sich verschieben und zoomen.
//
// Klick auf ein sichtbares Kästchen öffnet den Lebensweg dieser Person. Am Kästchen sitzen Knöpfe: oben „▲ mehr“ bzw.
// „weniger“ und der Umschalter der Elternfamilie, unten „▼ mehr“ bzw. „weniger“ und der Ehe-Umschalter. Ein Knopf ändert
// nur den Zustand (kein Abruf, kein Eintrag im Verlauf); das betätigte Kästchen bleibt dabei an seiner Bildschirmstelle
// stehen, die übrigen gleiten an ihre neuen Plätze. Der Stern ★ in der Ecke eines Kästchens lädt die Seite mit dieser
// Person als Mitte (?mitte=, echter Link, mit ?von= der bisherigen Mitte, zu der der neue Baum den Weg aufklappt);
// „⌂ Nach Hause“ im Kopf führt zurück zu dir.
//
// Einstieg: liest die Daten, die TreePage in #baum ablegt (data-graf, data-ziel aus ?person=, data-meldung, data-home,
// data-mitte-meldung).
// Alles aus dem Graphen wird per textContent bzw. Attribut gesetzt, nie als HTML (el() aus dom.js).

import {
    grundzustand,
    baue,
    aufklappen,
    zuklappen,
    waehleEhe,
    waehleEltern,
    pfad,
    layout,
    mehrfach,
    paare,
    lebensjahre,
    istVerschiebung,
    zoomUm,
    zentriereAuf,
    naechsteFamilie,
    mitParameter,
} from 'schaufenster/baum-modell.js';
import { relationText } from 'schaufenster/model.js';
import { el, reducedMotion } from 'schaufenster/dom.js';
import { portraet } from 'schaufenster/karte.js';
import { logoutForm } from 'schaufenster/abmelden.js';
import { mountAnsicht } from 'schaufenster/ansicht.js';
import { openLife } from 'schaufenster/life.js';
import { useLeaflet } from 'schaufenster/map.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Dauer des Gleitens nach einem Knopf (ms). */
const DAUER = 450;

/** Zoomschritt der Knöpfe ＋/－. */
const ZOOMSCHRITT = 1.25;

/** Abstand der Knöpfe einer Gruppe (rem), wie `gap` von .baum-schalter in baum.css. */
const KNOPFABSTAND = 0.35;

/** Luft (px), die zwei benachbarte Knopfgruppen mindestens trennt. */
const GRUPPENSPIEL = 2;

/** Abstand (px) zum Rand der Fläche, ab dem ein fokussiertes Element als verdeckt gilt. */
const FOKUS_RAND = 16;

/**
 * Baut die Baum-Ansicht in `root` auf.
 *
 * @param {HTMLElement} root
 * @param {{graf: object, ziel?: string, von?: string, meldung?: string, home?: string, mitteMeldung?: string, baumUrl?: string,
 *          strasseUrl: string, leben?: string,
 *          leaflet?: {js?: string, css?: string}, silhouetten?: {M?: string, F?: string, U?: string},
 *          loginUrl?: string, logoutUrl?: string}} opts
 *        graf: Inhalt von `graf` im Graph-JSON (docs/baum-json.md)
 *        ziel: XREF aus ?person= ('' = kein Ziel; was nicht im Graphen ist, zeigt `meldung`)
 *        meldung: fester Hinweis, wenn das Ziel nicht im Baum vorkommt
 *        von: bisherige Mitte (?von=): der Weg zu ihr wird aufgeklappt, ohne Hervorhebung; fehlt sie, still nichts
 *        home: XREF des Betrachters (Ziel von „Nach Hause“; ohne Angabe die Mitte des Graphen)
 *        mitteMeldung: Hinweis, wenn ?mitte= nicht angezeigt werden konnte ('' = keiner)
 *        baumUrl: Adresse dieser Seite ohne Parameter (Stern und „Nach Hause“)
 *        strasseUrl: Adresse der Straße ohne Parameter (vom Server, auch als index.php?route=…)
 *        leben: Lebensweg-API mit dem Platzhalter "XREF-PLATZHALTER"; leaflet: Adressen der Karten-Bibliothek
 * @returns {Baum}
 */
export function mountBaum(root, opts) {
    const baum = new Baum(root, opts);
    baum.mount();

    return baum;
}

class Baum {
    constructor(root, opts) {
        this.root = root;
        this.graf = opts.graf;
        this.ziel = opts.ziel ?? '';
        this.von = opts.von ?? '';
        this.hinweis = opts.meldung ?? '';
        this.strasseUrl = opts.strasseUrl;
        this.baumUrl = opts.baumUrl ?? '';
        this.home = opts.home || this.graf.mitte;
        this.mitteMeldung = opts.mitteMeldung ?? '';
        this.leben = opts.leben ?? '';
        this.leaflet = opts.leaflet ?? {};
        this.silhouetten = opts.silhouetten ?? {};
        this.loginUrl = opts.loginUrl ?? '';
        this.logoutUrl = opts.logoutUrl ?? '';
        /** Aufgeklappte Ränder und gewählte Familien (baum-modell.js); nie in der Adresse. */
        this.zustand = grundzustand();
        /** Hervorgehobene Person („Im Baum zeigen“, ?person=): Schlüssel und XREF, oder null. */
        this.hervor = null;
        /** Verschiebung (x, y) und Maßstab z der Ebene. */
        this.ansicht = { x: 0, y: 0, z: 1 };
        /** Sichtbarer Baum (baue), seine Lage (layout) und die Kästchen: key → Element. */
        this.baum = null;
        this.lage = null;
        this.kaesten = new Map();
        /** Laufender Übergang (Geist-Ebene und Animationen) oder null. */
        this.uebergang = null;
        /** Aktive Zeiger (pointerId → Lage) und die laufende Geste. */
        this.zeiger = new Map();
        this.geste = null;
        this.klickSperre = false;
    }

    mount() {
        useLeaflet(this.leaflet);
        this.root.replaceChildren();
        this.root.classList.add('baum');

        const anderswo = this.graf.mitte !== this.home;
        const header = el('header', { class: 'kopf baum-kopf' },
            el('div', { class: 'kopf-links' },
                el('p', { class: 'kopf-titel' }, 'Ahnen-Schaufenster · Baum'),
                // Nur mit einer anderen Mitte: zurück zu dir (Seite ohne Parameter).
                anderswo && this.baumUrl ? el('a', {
                    class: 'heimweg baum-heim',
                    href: this.baumUrl,
                    'aria-label': 'Nach Hause – zurück zu deinem Baum',
                }, el('span', { class: 'heimweg-zeichen', 'aria-hidden': 'true' }, '⌂'), 'Nach Hause') : null),
            this.kopfRechts = el('div', { class: 'kopf-rechts' },
                // Die Straße beginnt bei der Mitte des Baums (bei dir ohne Parameter).
                el('a', {
                    class: 'kopf-verweis baum-strasse',
                    href: anderswo ? mitParameter(this.strasseUrl, 'start', this.graf.mitte, window.location.href) : this.strasseUrl,
                }, 'In der Straße zeigen'),
                this.logoutUrl ? logoutForm(this.logoutUrl, this.loginUrl) : null),
        );
        // Ansicht-Menü vor „Abmelden“ (wie in der Straße).
        mountAnsicht(this.kopfRechts, this.kopfRechts.querySelector('form.abmelden'));

        this.meldung = el('p', { class: 'meldung baum-meldung', role: 'status' });
        this.ebene = el('div', { class: 'baum-ebene' });
        this.flaeche = el('main', {
            class: 'baum-flaeche',
            'aria-label': 'Stammbaum: oben die Vorfahren, unten die Nachkommen',
        }, this.ebene);
        const zoom = el('div', { class: 'baum-zoom' },
            el('button', { type: 'button', 'aria-label': 'Vergrößern', onclick: () => this.zoomen(ZOOMSCHRITT) }, '＋'),
            el('button', { type: 'button', 'aria-label': 'Verkleinern', onclick: () => this.zoomen(1 / ZOOMSCHRITT) }, '－'),
            el('button', { type: 'button', onclick: () => this.zurMitte() }, '⊙ Mitte'));
        this.probe = this.probeKasten();
        this.probeSchalter = el('div', { class: 'baum-schalter baum-probe', 'aria-hidden': 'true' },
            el('button', { type: 'button', class: 'schalter', tabindex: '-1' }, '▲ mehr'));

        this.root.append(header, el('div', { class: 'baum-buehne' }, this.flaeche, this.meldung, zoom), this.probe, this.probeSchalter);

        this.gestenEinrichten();
        this.flaeche.addEventListener('focusin', (event) => this.fokusZeigen(event.target));
        // Ein fokussiertes Kästchen am Rand darf die Fläche nicht scrollen lassen (sie verschiebt sich nur per transform).
        this.flaeche.addEventListener('scroll', () => {
            this.flaeche.scrollTop = 0;
            this.flaeche.scrollLeft = 0;
        });
        // Schriftstufe, Kontrast oder schmale Ansicht im Ansicht-Menü gewechselt: Proben neu messen, neu anordnen.
        new MutationObserver(() => this.neuMessenBald()).observe(document.documentElement,
            { attributes: true, attributeFilter: ['data-schrift', 'data-kontrast-aktiv', 'data-schmal'] });

        this.masse = this.messen();
        const start = this.ziel ? pfad(this.graf, this.ziel) : null;
        if (start) {
            this.zustand = start.zustand;
            this.hervor = { key: start.ziel, xref: this.ziel };
        } else if (!this.ziel && this.von) {
            // Nach dem Stern: den Weg zur bisherigen Mitte aufklappen (richtige Ehe bzw. Elternfamilie), Mitte bleibt im Bild.
            this.zustand = pfad(this.graf, this.von)?.zustand ?? this.zustand;
        }
        this.anzeigen({ gleiten: false });
        const mitte = this.lage.kaesten.find((k) => k.key === (start ? start.ziel : 'm')) ?? { x: 0, y: 0 };
        this.ansichtSetzen(zentriereAuf([mitte.x, mitte.y], 1, this.flaecheMasse()));
        this.meldungSetzen(this.ziel && !start ? this.hinweis : this.mitteMeldung);
    }

    // ── Messen und Zeichnen ──────────────────────────────────────────────────

    /** Unsichtbares Kästchen mit allen Zeilen in voller Länge und dem Hinweis: seine Größe gilt für alle Kästchen. */
    probeKasten() {
        return el('div', { class: 'kasten baum-probe', 'aria-hidden': 'true' },
            el('span', { class: 'portraet' }),
            el('span', { class: 'kasten-name' }, 'Mustername Mustername Mustername Mustername'),
            el('span', { class: 'kasten-jahre' }, '1888–1988'),
            el('span', { class: 'kasten-bezug' }, 'Urgroßmutter väterlicherseits väterlicherseits'),
            el('span', { class: 'kasten-hinweis' }, '◇ kommt mehrfach vor'));
    }

    /**
     * Maße für layout(): Kästchen aus der Probe, Abstände aus der Schriftgröße. Zwischen zwei Reihen stehen die Knöpfe:
     * der Reihenabstand fasst einen Knopf (Telefon: 44 px) mit Luft zu beiden Kästchen, bei möglichem Umbruch einer Gruppe
     * (siehe gruppenBreite) zwei Knöpfe. Der Reihenabstand hängt nur von der Messung ab, nie vom gezeichneten Zustand:
     * Aufklappen und Umschalten verschieben keine Reihe (D15).
     */
    messen() {
        const r = this.probe.getBoundingClientRect();
        const knopf = this.probeSchalter.firstChild.getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        const breite = Math.ceil(r.width);
        const abstandPaar = Math.round(rem * 0.75);
        const zeilen = this.gruppenBreite(rem * KNOPFABSTAND) > breite + abstandPaar - GRUPPENSPIEL ? 2 : 1;

        return {
            breite,
            hoehe: Math.ceil(r.height),
            abstandX: Math.round(rem * 1.25),
            abstandY: Math.max(Math.round(rem * 2.5), zeilen * Math.ceil(knopf.height) + (zeilen - 1) * Math.round(rem * KNOPFABSTAND) + Math.round(rem * 0.75)),
            abstandPaar,
        };
    }

    /**
     * Breiteste Knopfgruppe, die der Graph je hervorbringen kann: der breiteste Zustandsknopf („▲ mehr“, „▼ mehr“, „weniger“)
     * neben dem breitesten Umschalter (jede Bezeichnung einer Person mit mehreren Elternfamilien, „Ehe n von n ⇄“ für die
     * größte Zahl der Ehen), mit `abstand` dazwischen. 0, wenn es nirgends einen Umschalter gibt.
     */
    gruppenBreite(abstand) {
        const personen = Object.values(this.graf.personen);
        const umschalter = personen.filter((p) => p.elternfamilien?.length >= 2).flatMap((p) => p.elternfamilien.map((f) => `⇄ ${f.label}`));
        const ehen = Math.max(0, ...personen.map((p) => p.ehen?.length ?? 0));
        if (ehen >= 2) {
            umschalter.push(`Ehe ${ehen} von ${ehen} ⇄`);
        }
        if (umschalter.length === 0) {
            return 0;
        }
        const knopf = this.probeSchalter.firstChild;
        const breiteVon = (text) => {
            knopf.textContent = text;

            return knopf.getBoundingClientRect().width;
        };
        const breit = (texte) => Math.max(...texte.map(breiteVon));
        const summe = breit(['▲ mehr', '▼ mehr', 'weniger']) + abstand + breit(umschalter);
        knopf.textContent = '▲ mehr';

        return summe;
    }

    neuMessenBald() {
        cancelAnimationFrame(this.messFrame);
        this.messFrame = requestAnimationFrame(() => {
            const masse = this.messen();
            if (['breite', 'hoehe', 'abstandX', 'abstandY'].every((m) => masse[m] === this.masse[m])) {
                return;
            }
            this.masse = masse;
            const fokus = this.fokusMerken();
            // Die Mitte bleibt an ihrer Bildschirmstelle.
            this.anzeigen({ gleiten: false, anker: 'm' });
            this.fokusWiederherstellen(fokus);
        });
    }

    /**
     * Zeichnet den Baum für `this.zustand`. Mit `anker` (Schlüssel) steht dieses Kästchen danach an derselben
     * Bildschirmstelle wie vorher (D15); die Ansicht wird nie neu eingepasst. Mit `gleiten` und einem vorigen Baum gleiten
     * gepaarte Kästchen (paare()) von ihrem alten Platz an den neuen, die übrigen blenden aus bzw. ein.
     *
     * @param {{gleiten?: boolean, anker?: ?string}} [optionen]
     */
    anzeigen({ gleiten = true, anker = null } = {}) {
        // Erst einen laufenden Übergang beenden (sein Geist fällt weg), dann den Stand festhalten: Die Kästchen stehen
        // dann an ihren Plätzen nach layout() und gleiten von dort weiter.
        this.uebergangBeenden();
        const alt = { baum: this.baum, kaesten: this.kaesten, lage: this.lage, ansicht: { ...this.ansicht }, inhalt: [...this.ebene.children] };
        const altAnker = anker && alt.lage?.kaesten.find((k) => k.key === anker);

        this.baum = baue(this.graf, this.zustand);
        this.zeichnen();

        const neuAnker = altAnker && this.lage.kaesten.find((k) => k.key === anker);
        if (neuAnker) {
            const z = this.ansicht.z;
            this.ansichtSetzen({
                x: this.ansicht.x + (altAnker.x - neuAnker.x) * z,
                y: this.ansicht.y + (altAnker.y - neuAnker.y) * z,
                z,
            });
        }
        if (gleiten && alt.lage && !reducedMotion()) {
            this.gleiten(alt);
        }
    }

    /** Ordnet `this.baum` mit `this.masse` an und ersetzt den Inhalt der Ebene (Kästchen, Knopfgruppen, Linien). */
    zeichnen() {
        this.lage = layout(this.baum, this.masse);
        const doppelt = mehrfach(this.baum.knoten);
        const nachKey = new Map(this.baum.knoten.map((k) => [k.key, k]));
        this.kaesten = new Map();
        const liste = el('div', { class: 'baum-kaesten' });
        // DOM-Reihenfolge = Tab-Reihenfolge: layout() liefert die Kästen in tabFolge(), die Knöpfe folgen ihrem Kästchen.
        for (const { key, x, y } of this.lage.kaesten) {
            const knoten = nachKey.get(key);
            const kasten = this.kasten(knoten, doppelt.has(key));
            kasten.style.left = `${x - this.masse.breite / 2}px`;
            kasten.style.top = `${y - this.masse.hoehe / 2}px`;
            this.kaesten.set(key, kasten);
            liste.append(kasten, ...[this.stern(knoten, x, y)].filter(Boolean), ...this.schalter(knoten, x, y));
        }
        this.linien = this.linienEbene(this.lage);
        this.ebene.style.setProperty('--kasten-h', `${this.masse.hoehe}px`);
        this.ebene.replaceChildren(this.linien, liste);
    }

    /**
     * Ein Kästchen. Sichtbar: Knopf (öffnet den Lebensweg) mit Porträt, Name, Lebensjahren, Verwandtschaft (fehlt ohne
     * Bezug) und dem Hinweis auf Ahnenschwund. Verborgen: „nicht sichtbar“, kein Knopf, keine Daten.
     */
    kasten(knoten, istMehrfach) {
        const card = knoten.card ?? {};
        if (card.visible !== true || !card.xref) {
            return el('div', { class: 'kasten verborgen', 'data-key': knoten.key },
                el('span', { class: 'portraet' }, el('img', { src: this.silhouetten.U ?? '', alt: '' })),
                el('span', { class: 'kasten-name' }, 'nicht sichtbar'));
        }

        const istMitte = knoten.key === 'm';
        const istZiel = this.hervor?.key === knoten.key && this.hervor.xref === card.xref;
        const jahre = lebensjahre(card);
        const bezug = relationText(card.relation);
        const klassen = ['kasten', istMitte && 'mitte', istZiel && 'ziel', card.directLine && 'direkt', card.image && 'mit-foto'];

        const kasten = el('button', {
            type: 'button',
            class: klassen.filter(Boolean).join(' '),
            'data-key': knoten.key,
            'data-xref': card.xref,
            'aria-current': istMitte ? 'true' : null,
            onclick: () => this.lebensweg(card.xref, kasten),
        },
        el('span', { class: 'portraet' }, portraet(card, this.silhouetten)),
        el('span', { class: 'kasten-name' }, card.name ?? 'Name nicht sichtbar'),
        jahre ? el('span', { class: 'kasten-jahre' }, jahre) : null,
        bezug ? el('span', { class: 'kasten-bezug' }, bezug) : null,
        istMehrfach ? el('span', { class: 'kasten-hinweis' }, '◇ kommt mehrfach vor') : null);

        return kasten;
    }

    /**
     * Stern ★ in der oberen rechten Ecke eines sichtbaren Kästchens (nicht an der Mitte): Link auf diese Seite mit der
     * Person als Mitte (?mitte=). Ein Geschwister des Kästchens, denn ein Link darf nicht in dessen Knopf stehen.
     *
     * @returns {HTMLElement|null}
     */
    stern(knoten, x, y) {
        const card = knoten.card ?? {};
        if (card.visible !== true || !card.xref || card.xref === this.graf.mitte || !this.baumUrl) {
            return null;
        }
        const stern = el('a', {
            class: 'baum-stern',
            href: this.mitteAdresse(card.xref),
            'data-key': knoten.key,
            'data-aktion': 'mitte',
            'aria-label': `${card.name ?? 'Diese Person'} zur Mitte machen`,
            title: 'Zur Mitte machen',
        }, '★');
        stern.style.left = `${x + this.masse.breite / 2}px`;
        stern.style.top = `${y - this.masse.hoehe / 2}px`;

        return stern;
    }

    /** Diese Seite mit `xref` als Mitte; von = die jetzige Mitte, damit der neue Baum den Weg zurück zeigt. */
    mitteAdresse(xref) {
        return mitParameter(mitParameter(this.baumUrl, 'mitte', xref, window.location.href), 'von', this.graf.mitte);
    }

    /**
     * Knöpfe an einem Kästchen, je eine Gruppe in der Lücke über und unter ihm: oben „▲ mehr“/„weniger“ (Vorfahren-Rand)
     * und „⇄ {nächste Elternfamilie}“, unten „▼ mehr“/„weniger“ (Nachkommen-Rand) und „Ehe {i} von {n} ⇄“ (gewählte Ehe).
     *
     * @param {object} knoten aus baue()
     * @param {number} x Kastenmitte (Ebene)
     * @param {number} y
     * @returns {Array<HTMLElement>} 0 bis 2 Gruppen
     */
    schalter(knoten, x, y) {
        const name = knoten.card?.name ?? '';
        const istVorfahr = /^m(\.[VM])+$/.test(knoten.key);
        const oben = [];
        const unten = [];
        const klappen = (seite, liste) => {
            if (knoten.mehr === seite) {
                liste.push(this.knopf(knoten.key, 'klappen', seite === 'oben' ? '▲ mehr' : '▼ mehr',
                    `mehr ${seite === 'oben' ? 'Vorfahren' : 'Nachkommen'} von ${name}`,
                    () => aufklappen(this.zustand, knoten.key)));
            } else if (knoten.offen && (seite === 'oben') === istVorfahr) {
                liste.push(this.knopf(knoten.key, 'klappen', 'weniger',
                    `weniger ${istVorfahr ? 'Vorfahren' : 'Nachkommen'} von ${name}`,
                    () => zuklappen(this.zustand, knoten.key)));
            }
        };

        klappen('oben', oben);
        const eltern = naechsteFamilie(knoten.elternfamilien, knoten.familie);
        if (eltern) {
            oben.push(this.knopf(knoten.key, 'eltern', `⇄ ${eltern.label}`, `${eltern.label} von ${name} zeigen`,
                () => waehleEltern(this.zustand, knoten.key, eltern.family)));
        }
        klappen('unten', unten);
        const ehe = knoten.ehen?.find((e) => e.family === knoten.ehe);
        const naechsteEhe = naechsteFamilie(knoten.ehen, knoten.ehe);
        if (ehe && naechsteEhe) {
            unten.push(this.knopf(knoten.key, 'ehe', ehe.label, `${ehe.label.replace(' ⇄', '')} von ${name}, nächste Ehe zeigen`,
                () => waehleEhe(this.zustand, knoten.key, naechsteEhe.family)));
        }

        const luecke = this.masse.hoehe / 2 + this.masse.abstandY / 2;
        // Zwei Knopfgruppen nebeneinander (Paar: Abstand abstandPaar) dürfen sich nicht berühren: Breite höchstens Kästchen
        // plus Paarabstand, was darüber hinausgeht, bricht in eine zweite Zeile um (der Reihenabstand rechnet damit: messen()).
        const hoechstBreite = this.masse.breite + this.masse.abstandPaar - GRUPPENSPIEL;
        const gruppe = (knoepfe, seite, mitteY) => {
            if (knoepfe.length === 0) {
                return null;
            }
            const g = el('div', { class: `baum-schalter baum-schalter-${seite}`, 'data-key': knoten.key }, ...knoepfe);
            g.style.left = `${x}px`;
            g.style.top = `${mitteY}px`;
            g.style.maxWidth = `${hoechstBreite}px`;

            return g;
        };

        return [gruppe(oben, 'oben', y - luecke), gruppe(unten, 'unten', y + luecke)].filter(Boolean);
    }

    /** Ein Knopf am Kästchen; `neuerZustand` liefert den Zustand nach dem Betätigen. */
    knopf(key, aktion, text, beschriftung, neuerZustand) {
        return el('button', {
            type: 'button',
            class: `schalter schalter-${aktion}`,
            'data-key': key,
            'data-aktion': aktion,
            'aria-label': beschriftung,
            onclick: () => this.zustandAendern(key, aktion, neuerZustand()),
        }, text);
    }

    /**
     * Neuer Zustand nach einem Knopf an `key`: neu zeichnen, `key` bleibt an seiner Bildschirmstelle (D15); der Fokus
     * kommt auf den Knopf derselben Art am selben Kästchen (aus „▲ mehr“ wird „weniger“).
     */
    zustandAendern(key, aktion, zustand) {
        const tastatur = this.flaeche.contains(document.activeElement);
        this.zustand = zustand;
        // Der Hinweis zu einem unbekannten ?person= gilt nur für den Anfang.
        this.meldungSetzen('');
        this.anzeigen({ anker: key });
        if (tastatur) {
            this.fokusWiederherstellen({ key, aktion });
        }
    }

    /** Fokus in der Fläche als Schlüssel und Art (Kästchen: aktion null), oder null. */
    fokusMerken() {
        const a = document.activeElement;
        if (!this.flaeche.contains(a) || !a.dataset.key) {
            return null;
        }

        return { key: a.dataset.key, aktion: a.dataset.aktion ?? null };
    }

    fokusWiederherstellen(fokus) {
        if (!fokus) {
            return;
        }
        const knopf = fokus.aktion
            ? this.ebene.querySelector(`.baum-kaesten :is(.schalter, .baum-stern)[data-key="${CSS.escape(fokus.key)}"][data-aktion="${fokus.aktion}"]`)
            : null;
        (knopf ?? this.kaesten.get(fokus.key))?.focus({ preventScroll: true });
    }

    // ── Lebensweg und „Im Baum zeigen“ ───────────────────────────────────────

    /**
     * Öffnet den Lebensweg von `xref` über dem Baum. Verlinkte Personen öffnen ihren Lebensweg darin; „Im Baum zeigen“
     * (nur an Personen, die im Baum vorkommen) schließt ihn und zeigt die Person im Baum.
     */
    lebensweg(xref, kasten) {
        openLife(xref, {
            apiBase: this.leben,
            origin: kasten,
            // Zeichnet der Baum neu, während der Lebensweg offen ist (Schriftstufe), gibt es das Kästchen nur noch neu.
            findOrigin: () => this.kastenZu(xref, kasten.dataset.key),
            inertRoot: this.root,
            silhouettes: this.silhouetten,
            loginUrl: this.loginUrl,
            logoutUrl: this.logoutUrl,
            isOnStreet: () => false,
            isStart: (andere) => andere === this.graf.mitte,
            onNavigate: () => {},
            // „★ Zur Mitte machen“: dieselbe Seite mit der Person als Mitte (wie der Stern am Kästchen).
            onRestartFrom: this.baumUrl ? (andere) => {
                window.location.href = this.mitteAdresse(andere);
            } : undefined,
            restartLabel: 'Zur Mitte machen',
            onShowInTree: (andere) => this.zeigeImBaum(andere),
        });
    }

    /**
     * Klappt die Äste bis zu `xref` auf (pfad), hebt die Person hervor und schiebt sie ins Bild. Kommt sie im Graphen
     * nicht vor, öffnet eine andere Mitte deinen eigenen Baum bei ihr (der Knopf steht nur an Personen aus deinem Baum,
     * `imBaum`); bei dir bleibt der Baum, wie er ist, und der feste Hinweis erscheint.
     */
    zeigeImBaum(xref) {
        const ergebnis = pfad(this.graf, xref);
        if (!ergebnis && this.graf.mitte !== this.home && this.baumUrl) {
            window.location.href = mitParameter(this.baumUrl, 'person', xref, window.location.href);

            return;
        }
        if (!ergebnis) {
            this.meldungSetzen(this.hinweis);

            return;
        }
        this.meldungSetzen('');
        this.zustand = ergebnis.zustand;
        this.hervor = { key: ergebnis.ziel, xref };
        this.anzeigen({ anker: 'm' });
        const ziel = this.lage.kaesten.find((k) => k.key === ergebnis.ziel);
        this.ansichtSetzen(zentriereAuf([ziel.x, ziel.y], this.ansicht.z, this.flaecheMasse()), { weich: true });
        this.kaesten.get(ergebnis.ziel)?.focus({ preventScroll: true });
    }

    /** Das aktuelle Kästchen der Person: am alten Schlüssel, sonst irgendeines mit dieser XREF; sonst null. */
    kastenZu(xref, key) {
        const dort = this.kaesten.get(key);

        return dort?.dataset.xref === xref ? dort : ([...this.kaesten.values()].find((k) => k.dataset.xref === xref) ?? null);
    }

    meldungSetzen(text) {
        this.meldung.replaceChildren(...(text ? [text] : []));
    }

    /** SVG-Ebene mit allen Linien, deckungsgleich mit den Ebenen-Koordinaten der Kästchen. */
    linienEbene(lage) {
        const rand = 4;
        const { links, oben, rechts, unten } = lage.rahmen;
        const svg = document.createElementNS(SVG, 'svg');
        const breite = rechts - links + 2 * rand;
        const hoehe = unten - oben + 2 * rand;
        svg.setAttribute('class', 'baum-linien');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('width', String(breite));
        svg.setAttribute('height', String(hoehe));
        svg.setAttribute('viewBox', `${links - rand} ${oben - rand} ${breite} ${hoehe}`);
        svg.style.left = `${links - rand}px`;
        svg.style.top = `${oben - rand}px`;
        for (const linie of lage.linien) {
            const weg = document.createElementNS(SVG, 'path');
            weg.setAttribute('d', `M ${linie.punkte.map(([x, y]) => `${x} ${y}`).join(' L ')}`);
            weg.dataset.von = linie.von;
            weg.dataset.nach = linie.nach;
            svg.append(weg);
        }

        return svg;
    }

    // ── Übergang ─────────────────────────────────────────────────────────────

    /**
     * Gleiten vom alten zum neuen Baum. Die neue Ansicht steht schon; alte Inhalte liegen in einer „Geist“-Ebene, die so
     * verschoben ist, dass sie auf dem Bildschirm unverändert erscheint. Gepaarte Kästchen (paare()) starten an ihrem
     * alten Platz und gleiten an den neuen, die übrigen alten blenden aus, die übrigen neuen, die Knöpfe und die Linien
     * blenden ein.
     */
    gleiten(alt) {
        const z = this.ansicht.z;
        const dx = (alt.ansicht.x - this.ansicht.x) / z;
        const dy = (alt.ansicht.y - this.ansicht.y) / z;
        const paarung = paare(alt.baum.knoten, this.baum.knoten);
        const altLage = new Map(alt.lage.kaesten.map((k) => [k.key, k]));
        for (const altKey of paarung.values()) {
            alt.kaesten.get(altKey)?.remove();
        }

        const geist = el('div', { class: 'baum-geist', 'aria-hidden': 'true', inert: true });
        geist.style.transform = `translate(${dx}px, ${dy}px)`;
        geist.append(...alt.inhalt);
        this.ebene.prepend(geist);

        const animationen = [
            geist.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DAUER * 0.6, easing: 'ease-out', fill: 'forwards' }),
            this.linien.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DAUER, easing: 'ease-in' }),
        ];
        for (const gruppe of this.ebene.querySelectorAll(':scope > .baum-kaesten > :is(.baum-schalter, .baum-stern)')) {
            // Knöpfe und Sterne stehen am Ziel; sie erscheinen, wenn ihr Kästchen dort angekommen ist.
            animationen.push(gruppe.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }],
                { duration: DAUER, easing: 'ease-in' }));
        }
        for (const { key, x, y } of this.lage.kaesten) {
            const kasten = this.kaesten.get(key);
            const von = altLage.get(paarung.get(key));
            animationen.push(von
                ? kasten.animate([{ transform: `translate(${von.x + dx - x}px, ${von.y + dy - y}px)` }, { transform: 'none' }],
                    { duration: DAUER, easing: 'ease-in-out' })
                : kasten.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DAUER, easing: 'ease-in' }));
        }

        const uebergang = { geist, animationen };
        this.uebergang = uebergang;
        Promise.all(animationen.map((a) => a.finished)).then(() => {
            if (this.uebergang === uebergang) {
                this.uebergangBeenden();
            }
        }, () => {});
    }

    /** Laufenden Übergang sofort beenden (neuer Knopf, neues Messen). */
    uebergangBeenden() {
        if (!this.uebergang) {
            return;
        }
        const { geist, animationen } = this.uebergang;
        this.uebergang = null;
        animationen.forEach((a) => a.cancel());
        geist.remove();
    }

    // ── Verschieben und Zoomen ───────────────────────────────────────────────

    flaecheMasse() {
        return { breite: this.flaeche.clientWidth, hoehe: this.flaeche.clientHeight };
    }

    /** Setzt die Ansicht; `weich` gleitet per CSS-Übergang (Knöpfe, Fokus), sonst sofort (Ziehen, Zoomen, Anker). */
    ansichtSetzen(ansicht, { weich = false } = {}) {
        this.ansicht = ansicht;
        this.ebene.classList.toggle('weich', weich && !reducedMotion());
        this.ebene.style.transform = `translate(${ansicht.x}px, ${ansicht.y}px) scale(${ansicht.z})`;
    }

    zoomen(faktor) {
        const { breite, hoehe } = this.flaecheMasse();
        this.ansichtSetzen(zoomUm(this.ansicht, faktor, [breite / 2, hoehe / 2]), { weich: true });
    }

    /** „⊙ Mitte“: Ausgangsansicht, die Mitte zentriert in normaler Größe. */
    zurMitte() {
        this.ansichtSetzen(zentriereAuf([0, 0], 1, this.flaecheMasse()), { weich: true });
    }

    /** Punkt eines Zeigers relativ zur Fläche. */
    punkt(x, y) {
        const r = this.flaeche.getBoundingClientRect();

        return [x - r.left, y - r.top];
    }

    /**
     * Ein Zeiger verschiebt (erst ab mehr als 8 px, vorher bleibt es ein Klick), zwei Zeiger zoomen um ihre Mitte und
     * verschieben mit ihr; das Mausrad zoomt um den Zeiger. Ein Druck auf einen Knopf am Kästchen startet keine Geste:
     * ein zittriger Daumen soll ihn nicht verfehlen.
     */
    gestenEinrichten() {
        const f = this.flaeche;

        // Porträts sind Bilder: ihr natives Ziehen würde die Geste mit pointercancel abbrechen.
        f.addEventListener('dragstart', (event) => event.preventDefault());

        f.addEventListener('pointerdown', (event) => {
            if ((event.pointerType === 'mouse' && event.button !== 0) || event.target.closest?.('.schalter')) {
                return;
            }
            this.zeiger.set(event.pointerId, [event.clientX, event.clientY]);
            if (this.zeiger.size === 1) {
                this.geste = { start: [event.clientX, event.clientY], ansicht: this.ansicht, verschoben: false, paar: null };
            } else if (this.zeiger.size === 2) {
                this.geste.verschoben = true;
                for (const id of this.zeiger.keys()) {
                    f.setPointerCapture?.(id);
                }
                this.geste.paar = this.paarMass();
            }
        });

        f.addEventListener('pointermove', (event) => {
            if (!this.zeiger.has(event.pointerId) || !this.geste) {
                return;
            }
            this.zeiger.set(event.pointerId, [event.clientX, event.clientY]);
            if (this.zeiger.size === 1) {
                const dx = event.clientX - this.geste.start[0];
                const dy = event.clientY - this.geste.start[1];
                if (!this.geste.verschoben && istVerschiebung(dx, dy)) {
                    this.geste.verschoben = true;
                    f.setPointerCapture?.(event.pointerId);
                    f.classList.add('zieht');
                }
                if (this.geste.verschoben) {
                    this.ansichtSetzen({ x: this.geste.ansicht.x + dx, y: this.geste.ansicht.y + dy, z: this.geste.ansicht.z });
                }
            } else if (this.zeiger.size === 2 && this.geste.paar) {
                const jetzt = this.paarMass();
                const gezoomt = zoomUm(this.ansicht, jetzt.abstand / this.geste.paar.abstand, jetzt.mitte);
                this.ansichtSetzen({
                    x: gezoomt.x + jetzt.mitte[0] - this.geste.paar.mitte[0],
                    y: gezoomt.y + jetzt.mitte[1] - this.geste.paar.mitte[1],
                    z: gezoomt.z,
                });
                this.geste.paar = jetzt;
            }
        });

        const ende = (event) => {
            if (!this.zeiger.delete(event.pointerId) || !this.geste) {
                return;
            }
            if (this.zeiger.size === 1) {
                // Vom Zoomen zurück zu einem Finger: von hier aus weiter verschieben.
                const [rest] = this.zeiger.values();
                this.geste.start = rest;
                this.geste.ansicht = this.ansicht;
                this.geste.paar = null;
            } else if (this.zeiger.size === 0) {
                f.classList.remove('zieht');
                if (this.geste.verschoben) {
                    // Der Klick nach dem Loslassen gehört zur Geste, nicht zum Kästchen darunter.
                    this.klickSperre = true;
                    setTimeout(() => { this.klickSperre = false; }, 0);
                }
                this.geste = null;
            }
        };
        f.addEventListener('pointerup', ende);
        f.addEventListener('pointercancel', ende);
        f.addEventListener('click', (event) => {
            if (this.klickSperre) {
                event.stopPropagation();
                event.preventDefault();
                this.klickSperre = false;
            }
        }, true);

        f.addEventListener('wheel', (event) => {
            event.preventDefault();
            const zeilen = { 1: 16, 2: 400 }[event.deltaMode] ?? 1;
            // ctrlKey: Zwei-Finger-Zoom auf dem Trackpad (kleine Schritte), sonst Mausrad.
            const faktor = Math.exp(-event.deltaY * zeilen * (event.ctrlKey ? 0.01 : 0.0015));
            this.ansichtSetzen(zoomUm(this.ansicht, faktor, this.punkt(event.clientX, event.clientY)));
        }, { passive: false });
    }

    /** Abstand und Mitte der beiden aktiven Zeiger (Fläche). */
    paarMass() {
        const [[ax, ay], [bx, by]] = [...this.zeiger.values()];

        return { abstand: Math.max(1, Math.hypot(bx - ax, by - ay)), mitte: this.punkt((ax + bx) / 2, (ay + by) / 2) };
    }

    /**
     * Tastaturfokus auf einem Kästchen oder Knopf am Rand oder außerhalb: Fläche gleitet, bis sein Kästchen mittig steht.
     * Fokus durch einen Mausklick (nicht :focus-visible) verschiebt nichts, sonst spränge die Fläche beim Ziehen.
     */
    fokusZeigen(ziel) {
        if (!ziel.matches?.(':focus-visible') || !ziel.dataset?.key) {
            return;
        }
        const lage = this.lage?.kaesten.find((k) => k.key === ziel.dataset.key);
        if (!lage) {
            return;
        }
        const k = ziel.getBoundingClientRect();
        const f = this.flaeche.getBoundingClientRect();
        if (k.left < f.left + FOKUS_RAND || k.right > f.right - FOKUS_RAND || k.top < f.top + FOKUS_RAND || k.bottom > f.bottom - FOKUS_RAND) {
            this.ansichtSetzen(zentriereAuf([lage.x, lage.y], this.ansicht.z, this.flaecheMasse()), { weich: true });
        }
    }
}

const root = document.getElementById('baum');

if (root && root.dataset.graf) {
    mountBaum(root, {
        graf: JSON.parse(root.dataset.graf).graf,
        ziel: root.dataset.ziel ?? '',
        von: root.dataset.von ?? '',
        meldung: root.dataset.meldung ?? '',
        home: root.dataset.home ?? '',
        mitteMeldung: root.dataset.mitteMeldung ?? '',
        baumUrl: root.dataset.baumUrl ?? '',
        strasseUrl: root.dataset.strasseUrl,
        leben: root.dataset.leben ?? '',
        leaflet: JSON.parse(root.dataset.leaflet ?? '{}'),
        silhouetten: JSON.parse(root.dataset.silhouetten ?? '{}'),
        loginUrl: root.dataset.login ?? '',
        logoutUrl: root.dataset.abmelden ?? '',
    });
}
