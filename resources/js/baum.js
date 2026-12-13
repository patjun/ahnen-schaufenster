// Die Baum-Ansicht (Sanduhr): die Mitte in der Mitte, Vorfahren oben, Nachkommen unten. Kästchen stehen absolut nach
// layout() (baum-modell.js), Linien in einer SVG-Ebene; die Fläche lässt sich verschieben und zoomen. Klick auf ein
// sichtbares Kästchen macht die Person zur Mitte (TreeApi, pushState), die Kästchen gleiten dabei um.
//
// An der Mitte sitzen die Bedienelemente: „Lebensweg ▸“ und, wo es mehrere gibt, die Umschalter für Ehe und
// Elternfamilie. Ein Umschalten holt den ganzen Baum neu (TreeApi mit ehe=/familie=) und ändert die Adresse nicht.
//
// Einstieg: liest die Daten, die TreePage in #baum ablegt (data-baum = Baum der Mitte im TreeApi-Format).
// Alles aus der API wird per textContent bzw. Attribut gesetzt, nie als HTML (el() aus dom.js).

import {
    layout,
    mehrfach,
    paare,
    lebensjahre,
    mitParameter,
    apiAdresse,
    istVerschiebung,
    zoomUm,
    zentriereAuf,
    hinweiszeilen,
    naechsteFamilie,
} from 'schaufenster/baum-modell.js';
import { relationText } from 'schaufenster/model.js';
import { el, reducedMotion } from 'schaufenster/dom.js';
import { portraet } from 'schaufenster/karte.js';
import { logoutForm } from 'schaufenster/abmelden.js';
import { mountAnsicht } from 'schaufenster/ansicht.js';
import { openLife } from 'schaufenster/life.js';
import { useLeaflet } from 'schaufenster/map.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Wie TreePage::MELDUNG_UNSICHTBAR. */
const MELDUNG_UNSICHTBAR = 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.';

/** Dauer des Mitte-Wechsels (ms). */
const DAUER = 450;

/** Zeitlimit eines Abrufs (ms). */
const ZEITLIMIT = 15000;

/** Zoomschritt der Knöpfe ＋/－. */
const ZOOMSCHRITT = 1.25;

/** Abstand (px) zum Rand der Fläche, ab dem ein fokussiertes Kästchen als verdeckt gilt. */
const FOKUS_RAND = 16;

/**
 * Baut die Baum-Ansicht in `root` auf.
 *
 * @param {HTMLElement} root
 * @param {{baum: object, api: string, baumUrl: string, strasseUrl: string, home: string, meldung?: string,
 *          leben?: string, leaflet?: {js?: string, css?: string},
 *          silhouetten?: {M?: string, F?: string, U?: string}, loginUrl?: string, logoutUrl?: string}} opts
 *        baum: Inhalt von `baum` im Baum-JSON (docs/baum-json.md)
 *        api: TreeApi mit dem Platzhalter "XREF-PLATZHALTER"
 *        baumUrl/strasseUrl: Adressen ohne Parameter (vom Server, auch als index.php?route=…)
 *        home: XREF des eigenen Datensatzes bzw. der Ersatz-Startperson
 *        meldung: Hinweis zur Mitte beim Laden ('' = keiner)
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
        this.baum = opts.baum;
        this.api = opts.api;
        this.baumUrl = opts.baumUrl;
        this.strasseUrl = opts.strasseUrl;
        this.home = opts.home;
        this.startMeldung = opts.meldung ?? '';
        this.leben = opts.leben ?? '';
        this.leaflet = opts.leaflet ?? {};
        this.silhouetten = opts.silhouetten ?? {};
        this.loginUrl = opts.loginUrl ?? '';
        this.logoutUrl = opts.logoutUrl ?? '';
        /** Verschiebung (x, y) und Maßstab z der Ebene. */
        this.ansicht = { x: 0, y: 0, z: 1 };
        /** Erhöht sich bei jedem Mitte-Wechsel; ältere Antworten werden verworfen (jüngster Klick/popstate gewinnt). */
        this.epoche = 0;
        /** Kästchen der aktuellen Mitte: key → Element. */
        this.kaesten = new Map();
        /** Ergebnis von layout() für den aktuellen Baum. */
        this.lage = null;
        /** Laufender Übergang (Geist-Ebene und Animationen) oder null. */
        this.uebergang = null;
        /** Aktive Zeiger (pointerId → Lage) und die laufende Geste. */
        this.zeiger = new Map();
        this.geste = null;
        this.klickSperre = false;
        /** Bedienelemente an der Mitte: Gruppe (Element oder null) und die Knöpfe nach Name (ehe, eltern, lebensweg). */
        this.steuerung = null;
        this.steuerKnoepfe = {};
    }

    mount() {
        useLeaflet(this.leaflet);
        this.root.replaceChildren();
        this.root.classList.add('baum');

        const header = el('header', { class: 'kopf baum-kopf' },
            el('div', { class: 'kopf-links' },
                el('p', { class: 'kopf-titel' }, 'Ahnen-Schaufenster · Baum'),
                this.heimKnopf = el('button', {
                    type: 'button',
                    class: 'heimweg',
                    hidden: true,
                    onclick: () => this.wechsle(this.home),
                }, el('span', { class: 'heimweg-zeichen', 'aria-hidden': 'true' }, '⌂'), 'Nach Hause')),
            this.kopfRechts = el('div', { class: 'kopf-rechts' },
                this.strassenLink = el('a', { class: 'baum-strasse', href: this.strasseUrl }, 'In der Straße zeigen'),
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

        this.root.append(header, el('div', { class: 'baum-buehne' }, this.flaeche, this.meldung, zoom), this.probe);

        this.gestenEinrichten();
        this.flaeche.addEventListener('focusin', (event) => this.fokusZeigen(event.target));
        // Ein fokussiertes Kästchen am Rand darf die Fläche nicht scrollen lassen (sie verschiebt sich nur per transform).
        this.flaeche.addEventListener('scroll', () => {
            this.flaeche.scrollTop = 0;
            this.flaeche.scrollLeft = 0;
        });
        window.addEventListener('popstate', (event) => {
            const xref = event.state?.mitte ?? new URL(window.location.href).searchParams.get('mitte') ?? this.home;
            this.wechsle(xref, { verlauf: 'keiner' });
        });
        // Schriftstufe oder Kontrast im Ansicht-Menü gewechselt: Probe neu messen, neu anordnen.
        new MutationObserver(() => this.neuMessenBald())
            .observe(document.documentElement, { attributes: true, attributeFilter: ['data-schrift', 'data-kontrast-aktiv'] });

        this.masse = this.messen();
        this.anzeigen(this.baum, { gleiten: false });
        window.history.replaceState({ mitte: this.baum.mitte }, '', this.adresse(this.baum.mitte));
        this.meldungSetzen(this.startMeldung);
    }

    // ── Messen und Zeichnen ──────────────────────────────────────────────────

    /** Unsichtbares Kästchen mit allen Zeilen in voller Länge und zwei Hinweisen: seine Größe gilt für alle Kästchen. */
    probeKasten() {
        return el('div', { class: 'kasten baum-probe', 'aria-hidden': 'true' },
            el('span', { class: 'portraet' }),
            el('span', { class: 'kasten-name' }, 'Mustername Mustername Mustername Mustername'),
            el('span', { class: 'kasten-jahre' }, '1888–1988'),
            el('span', { class: 'kasten-bezug' }, 'Urgroßmutter väterlicherseits väterlicherseits'),
            // Zwei Hinweiszeilen: der schlimmste Fall (hinweiszeilen() liefert höchstens zwei).
            el('span', { class: 'kasten-hinweis' }, '⇄ weitere Eltern'),
            el('span', { class: 'kasten-hinweis' }, '◇ kommt mehrfach vor'));
    }

    /** Maße für layout(): Kästchen aus der Probe, Abstände aus der Schriftgröße. */
    messen() {
        const r = this.probe.getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

        return {
            breite: Math.ceil(r.width),
            hoehe: Math.ceil(r.height),
            abstandX: Math.round(rem * 1.25),
            abstandY: Math.round(rem * 2.5),
            abstandPaar: Math.round(rem * 0.75),
        };
    }

    neuMessenBald() {
        cancelAnimationFrame(this.messFrame);
        this.messFrame = requestAnimationFrame(() => {
            const masse = this.messen();
            if (masse.breite === this.masse.breite && masse.hoehe === this.masse.hoehe && masse.abstandX === this.masse.abstandX) {
                return;
            }
            this.masse = masse;
            const fokus = this.flaeche.contains(document.activeElement) ? document.activeElement.dataset.key : null;
            this.anzeigen(this.baum, { gleiten: false });
            if (fokus) {
                this.kaesten.get(fokus)?.focus({ preventScroll: true });
            }
        });
    }

    /**
     * Zeigt `baum` (Inhalt von `baum` im Baum-JSON) zentriert auf die Mitte. Mit `gleiten` und einem vorigen Baum
     * gleiten gepaarte Kästchen von ihrem alten Platz an den neuen, die übrigen blenden aus bzw. ein. `fokus`: Name eines
     * Bedienelements an der Mitte (ehe, eltern, lebensweg), das den Fokus bekommt, sonst (true) die Mitte selbst.
     *
     * @param {object} baum
     * @param {{gleiten?: boolean, fokus?: boolean|string}} [optionen]
     */
    anzeigen(baum, { gleiten = true, fokus = false } = {}) {
        // Erst einen laufenden Übergang beenden (sein Geist fällt weg), dann den Stand festhalten: Die Kästchen stehen
        // dann an ihren Plätzen nach layout() und gleiten von dort weiter.
        this.uebergangBeenden();
        const alt = { baum: this.baum, kaesten: this.kaesten, lage: this.lage, ansicht: { ...this.ansicht }, inhalt: [...this.ebene.children] };

        this.baum = baum;
        this.lage = layout(baum, this.masse);
        const doppelt = mehrfach(baum.knoten);
        const nachKey = new Map(baum.knoten.map((k) => [k.key, k]));
        this.kaesten = new Map();
        const liste = el('div', { class: 'baum-kaesten' });
        // DOM-Reihenfolge = Tab-Reihenfolge: layout() liefert die Kästen in tabFolge().
        for (const { key, x, y } of this.lage.kaesten) {
            const kasten = this.kasten(nachKey.get(key), doppelt.has(key));
            kasten.style.left = `${x - this.masse.breite / 2}px`;
            kasten.style.top = `${y - this.masse.hoehe / 2}px`;
            this.kaesten.set(key, kasten);
            liste.append(kasten);
        }
        this.linien = this.linienEbene(this.lage);
        this.ebene.style.setProperty('--kasten-h', `${this.masse.hoehe}px`);
        this.ebene.replaceChildren(this.linien, liste);
        this.steuerungAnDerMitte(this.kaesten.get('m'));

        const ziel = zentriereAuf([0, 0], this.ansicht.z, this.flaecheMasse());
        this.ansichtSetzen(ziel);
        if (gleiten && alt.lage && !reducedMotion()) {
            this.gleiten(alt, ziel);
        }
        this.kopfAktualisieren();
        if (fokus) {
            (this.steuerKnoepfe[fokus] ?? this.kaesten.get('m'))?.focus({ preventScroll: true });
        }
    }

    /**
     * Ein Kästchen. Sichtbar: Knopf mit Porträt, Name, Lebensjahren, Verwandtschaft (fehlt ohne Bezug) und Hinweisen.
     * Verborgen: „nicht sichtbar“, kein Knopf, keine Daten.
     */
    kasten(knoten, istMehrfach) {
        const card = knoten.card ?? {};
        if (card.visible !== true || !card.xref) {
            return el('div', { class: 'kasten verborgen', 'data-key': knoten.key },
                el('span', { class: 'portraet' }, el('img', { src: this.silhouetten.U ?? '', alt: '' })),
                el('span', { class: 'kasten-name' }, 'nicht sichtbar'));
        }

        const istMitte = knoten.key === 'm';
        const jahre = lebensjahre(card);
        const bezug = relationText(card.relation);

        return el('button', {
            type: 'button',
            class: `kasten${istMitte ? ' mitte' : ''}${card.directLine ? ' direkt' : ''}${card.image ? ' mit-foto' : ''}`,
            'data-key': knoten.key,
            'data-xref': card.xref,
            'aria-current': istMitte ? 'true' : null,
            onclick: () => this.kastenGeklickt(knoten),
        },
        el('span', { class: 'portraet' }, portraet(card, this.silhouetten)),
        el('span', { class: 'kasten-name' }, card.name ?? 'Name nicht sichtbar'),
        jahre ? el('span', { class: 'kasten-jahre' }, jahre) : null,
        bezug ? el('span', { class: 'kasten-bezug' }, bezug) : null,
        hinweiszeilen(knoten, istMehrfach).map((text) => el('span', { class: 'kasten-hinweis' }, text)));
    }

    /**
     * Bedienelemente an der Mitte, links neben ihrem Kästchen (dort laufen keine Linien): oben der Umschalter der
     * Elternfamilie, in der Mitte „Lebensweg ▸“, unten der Ehe-Umschalter. Wird nach jedem Zeichnen mit dem Kästchen der
     * Mitte aufgerufen; der aktuelle Baum steht in `this.baum`. Die Umschalter zeigen den Text der jeweils nächsten Ehe
     * („Ehe 2 von 2 ⇄“) bzw. „⇄“ und die Bezeichnung der nächsten Elternfamilie; sie fehlen, wo es nichts umzuschalten gibt.
     *
     * @param {HTMLElement|undefined} kasten verborgene Mitte (kein Knopf) bekommt nichts
     */
    steuerungAnDerMitte(kasten) {
        this.steuerung = null;
        this.steuerKnoepfe = {};
        if (kasten?.tagName !== 'BUTTON') {
            return;
        }
        const knopf = (name, text, onclick) => {
            this.steuerKnoepfe[name] = el('button', { type: 'button', class: `baum-steuer baum-steuer-${name}`, onclick }, text);

            return this.steuerKnoepfe[name];
        };
        const eltern = naechsteFamilie(this.baum.elternfamilien, this.baum.familie);
        const ehe = naechsteFamilie(this.baum.ehen, this.baum.ehe);
        // Beide Umschalter behalten die Wahl des jeweils anderen (familie ist null, wenn die gewählte verborgen ist).
        const umschalten = (name, parameter) => this.wechsle(this.baum.mitte, { verlauf: 'keiner', parameter, fokus: name });

        this.steuerung = el('div', { class: 'baum-steuerung', role: 'group', 'aria-label': 'An der Mitte' },
            eltern ? knopf('eltern', `⇄ ${eltern.label}`, () => umschalten('eltern', { familie: eltern.family, ehe: this.baum.ehe })) : null,
            knopf('lebensweg', 'Lebensweg ▸', () => this.lebensweg(kasten.dataset.xref)),
            ehe ? knopf('ehe', ehe.label, () => umschalten('ehe', { ehe: ehe.family, familie: this.baum.familie })) : null);
        this.steuerung.style.left = kasten.style.left;
        this.steuerung.style.top = `${parseFloat(kasten.style.top) + this.masse.hoehe / 2}px`;
        kasten.after(this.steuerung);
    }

    // ── Lebensweg ────────────────────────────────────────────────────────────

    /**
     * Öffnet den Lebensweg von `xref` über dem Baum. Wer darin zu einer Person im geladenen Baum wechselt, macht sie zur
     * Mitte (der Lebensweg schließt); „★ Zur Mitte machen“ erscheint, sobald man bei jemand anderem als der Mitte ist.
     */
    lebensweg(xref) {
        const wirdMitte = (andere) => this.wechsle(andere);

        openLife(xref, {
            apiBase: this.leben,
            origin: this.steuerKnoepfe.lebensweg,
            inertRoot: this.root,
            silhouettes: this.silhouetten,
            loginUrl: this.loginUrl,
            logoutUrl: this.logoutUrl,
            restartLabel: 'Zur Mitte machen',
            isOnStreet: (andere) => this.baum.knoten.some((k) => k.card?.visible === true && k.card.xref === andere),
            isStart: (andere) => andere === this.baum.mitte,
            onNavigate: wirdMitte,
            onRestartFrom: wirdMitte,
        });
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
            const pfad = document.createElementNS(SVG, 'path');
            pfad.setAttribute('d', `M ${linie.punkte.map(([x, y]) => `${x} ${y}`).join(' L ')}`);
            pfad.dataset.von = linie.von;
            pfad.dataset.nach = linie.nach;
            svg.append(pfad);
        }

        return svg;
    }

    // ── Übergang ─────────────────────────────────────────────────────────────

    /**
     * Gleiten vom alten zum neuen Baum. Die neue Ansicht steht schon; alte Inhalte liegen in einer „Geist“-Ebene, die so
     * verschoben ist, dass sie auf dem Bildschirm unverändert erscheint. Gepaarte Kästchen (paare()) starten an ihrem
     * alten Platz und gleiten an den neuen, die übrigen alten blenden aus, die übrigen neuen und die Linien blenden ein.
     */
    gleiten(alt, ziel) {
        const dx = (alt.ansicht.x - ziel.x) / ziel.z;
        const dy = (alt.ansicht.y - ziel.y) / ziel.z;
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
        if (this.steuerung) {
            // Die Bedienelemente stehen am Ziel; sie erscheinen, wenn die Mitte dort angekommen ist.
            animationen.push(this.steuerung.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }],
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

    /** Laufenden Übergang sofort beenden (neuer Wechsel, neues Messen). */
    uebergangBeenden() {
        if (!this.uebergang) {
            return;
        }
        const { geist, animationen } = this.uebergang;
        this.uebergang = null;
        animationen.forEach((a) => a.cancel());
        geist.remove();
    }

    // ── Mitte wechseln ───────────────────────────────────────────────────────

    kastenGeklickt(knoten) {
        if (knoten.key === 'm') {
            this.zurMitte();

            return;
        }
        this.wechsle(knoten.card.xref);
    }

    /** Adresse dieser Seite mit `mitte`. */
    adresse(xref) {
        return mitParameter(this.baumUrl, 'mitte', xref, window.location.href);
    }

    /**
     * Lädt den Baum um `xref` und zeigt ihn mit Übergang. Erst nach erfolgreichem Laden ändert sich der Verlauf
     * (`verlauf`: 'push' bei Klick, 'keiner' bei Zurück/Vor). Verborgen → eigener Baum mit Meldung (replaceState);
     * Netzfehler → Mitte bleibt, Meldung mit „erneut versuchen“, Verlauf unverändert.
     *
     * @param {string} xref
     * @param {{verlauf?: 'push'|'keiner', parameter?: Object<string, ?string>, fokus?: string}} [optionen]
     *        parameter: z. B. ehe, familie (nur für den Abruf, nie in der Adresse);
     *        fokus: 'mitte' oder der Name eines Bedienelements an der Mitte (ehe, eltern), das den Fokus bekommt
     */
    async wechsle(xref, { verlauf = 'push', parameter = {}, fokus = 'mitte' } = {}) {
        const epoche = ++this.epoche;
        const nochmal = () => this.wechsle(xref, { verlauf, parameter, fokus });
        this.flaeche.setAttribute('aria-busy', 'true');
        try {
            let antwort = await this.abrufen(xref, parameter);
            if (epoche !== this.epoche) {
                return;
            }
            if (antwort.abgelaufen) {
                this.abgelaufen();

                return;
            }
            if (antwort.baum) {
                if (verlauf === 'push') {
                    window.history.pushState({ mitte: antwort.baum.mitte }, '', this.adresse(antwort.baum.mitte));
                }
                this.meldungSetzen('');
                this.anzeigen(antwort.baum, { fokus });

                return;
            }

            // Verborgen oder unbekannt: der eigene Baum, mit Meldung, ohne neuen Eintrag im Verlauf.
            antwort = xref === this.home ? antwort : await this.abrufen(this.home);
            if (epoche !== this.epoche) {
                return;
            }
            if (antwort.abgelaufen) {
                this.abgelaufen();

                return;
            }
            if (!antwort.baum) {
                throw new Error('Eigener Baum nicht sichtbar');
            }
            window.history.replaceState({ mitte: antwort.baum.mitte }, '', this.adresse(antwort.baum.mitte));
            this.anzeigen(antwort.baum, { fokus: 'mitte' });
            this.meldungSetzen(MELDUNG_UNSICHTBAR);
        } catch {
            if (epoche === this.epoche) {
                this.meldungSetzen('', nochmal);
            }
        } finally {
            if (epoche === this.epoche) {
                this.flaeche.removeAttribute('aria-busy');
            }
        }
    }

    /** TreeApi abrufen: `{baum, hidden}` oder `{abgelaufen: true}` bei 401; wirft bei Netz- und Serverfehlern. */
    async abrufen(xref, parameter = {}) {
        const antwort = await fetch(apiAdresse(this.api, xref, parameter), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
            signal: AbortSignal.timeout?.(ZEITLIMIT), // Safari < 16 kennt timeout() nicht: dann ohne Zeitlimit
        });
        if (antwort.status === 401) {
            return { abgelaufen: true };
        }
        if (!antwort.ok) {
            throw new Error(`HTTP ${antwort.status}`);
        }

        return antwort.json();
    }

    /**
     * Meldung über dem Baum ('' = keine). Mit `erneut` die Netzfehler-Meldung, deren Ende „erneut versuchen“ ein Knopf ist.
     */
    meldungSetzen(text, erneut = null) {
        if (erneut) {
            this.meldung.replaceChildren('Laden fehlgeschlagen – ',
                el('button', { type: 'button', class: 'baum-erneut', onclick: erneut }, 'erneut versuchen'));
        } else {
            this.meldung.replaceChildren(...(text ? [text] : []));
        }
    }

    abgelaufen() {
        this.meldung.replaceChildren('Deine Anmeldung ist abgelaufen. ', el('a', { href: this.loginUrl }, 'Neu anmelden'));
    }

    kopfAktualisieren() {
        this.heimKnopf.hidden = this.baum.mitte === this.home;
        this.strassenLink.href = mitParameter(this.strasseUrl, 'start', this.baum.mitte, window.location.href);
    }

    // ── Verschieben und Zoomen ───────────────────────────────────────────────

    flaecheMasse() {
        return { breite: this.flaeche.clientWidth, hoehe: this.flaeche.clientHeight };
    }

    /** Setzt die Ansicht; `weich` gleitet per CSS-Übergang (Knöpfe, Fokus), sonst sofort (Ziehen, Zoomen). */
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
     * verschieben mit ihr; das Mausrad zoomt um den Zeiger.
     */
    gestenEinrichten() {
        const f = this.flaeche;

        // Porträts sind Bilder: ihr natives Ziehen würde die Geste mit pointercancel abbrechen.
        f.addEventListener('dragstart', (event) => event.preventDefault());

        f.addEventListener('pointerdown', (event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) {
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
     * Tastaturfokus auf einem Kästchen am Rand oder außerhalb: Fläche gleitet, bis es mittig steht. Fokus durch einen
     * Mausklick (nicht :focus-visible) verschiebt nichts, sonst spränge die Fläche beim Ziehen.
     */
    fokusZeigen(ziel) {
        const kasten = ziel.closest?.('.kasten');
        if (!kasten?.matches(':focus-visible')) {
            return;
        }
        const lage = kasten && this.lage?.kaesten.find((k) => k.key === kasten.dataset.key);
        if (!lage) {
            return;
        }
        const k = kasten.getBoundingClientRect();
        const f = this.flaeche.getBoundingClientRect();
        if (k.left < f.left + FOKUS_RAND || k.right > f.right - FOKUS_RAND || k.top < f.top + FOKUS_RAND || k.bottom > f.bottom - FOKUS_RAND) {
            this.ansichtSetzen(zentriereAuf([lage.x, lage.y], this.ansicht.z, this.flaecheMasse()), { weich: true });
        }
    }
}

const root = document.getElementById('baum');

if (root && root.dataset.baum) {
    mountBaum(root, {
        baum: JSON.parse(root.dataset.baum).baum,
        api: root.dataset.api,
        baumUrl: root.dataset.baumUrl,
        strasseUrl: root.dataset.strasseUrl,
        home: root.dataset.home,
        meldung: root.dataset.meldung ?? '',
        leben: root.dataset.leben ?? '',
        leaflet: JSON.parse(root.dataset.leaflet ?? '{}'),
        silhouetten: JSON.parse(root.dataset.silhouetten ?? '{}'),
        loginUrl: root.dataset.login ?? '',
        logoutUrl: root.dataset.abmelden ?? '',
    });
}
