// Deine Familie: die linke Seite der Straße, fortgesetzt wie die rechte. Das Startfenster zeigt die Startperson mit
// Partner (street.js, startPaar). Links daneben steht eine Gabelung mit einem Wegweiser-Schild je Kind, links davon das
// Fenster des gewählten Kindes – Kind mit Partner, eine Scheibe je Ehe, wie die Elternpaare rechts – und wieder eine
// Gabelung für dessen Kinder. Wie rechts der Vaterlinie folgt die Straße links von selbst dem ersten sichtbaren Kind
// (weiter()), und wie rechts erst, wenn der Abschnitt beim Scrollen in die Nähe kommt (vormerken()); ein anderes
// Schild ersetzt den Zweig ab dort. Abschnitt 0 ist nur die Gabelung der Startperson,
// Abschnitt n ≥ 1 Fenster + Gabelung der n-ten Generation. Die Abschnitte leben in einem eigenen Behälter
// `div.nachkommen` als erstem Kind der Bahn.
//
// Inhalt links vom Startfenster verschiebt die Bahn. Deshalb gibt es genau eine Korrektur (korrigieren()): Sie misst
// die Breite des Behälters und setzt `lane.scrollLeft` auf den Stand vor der Änderung plus die Differenz zur zuletzt
// gemessenen Breite. Sie läuft synchron nach jedem Einfügen/Entfernen (aendern()) und aus einem ResizeObserver
// (Schriftstufe, schmale Ansicht, Fenstergröße). Weil beide dieselbe gespeicherte Breite nutzen, gleicht der Observer
// nach einer synchronen Korrektur 0 aus. Ausgangspunkt ist der Stand *vor* der Änderung, nicht der aktuelle: Mit
// `scroll-snap-type` rastet der Browser beim erzwungenen Layout (Messen) schon selbst nach – ein `+=` würde doppelt
// verschieben.
//
// Damit die Bahn überhaupt so weit scrollen kann, hält auffuellen() rechts gerade so viel Platz frei, dass das
// Startfenster an den linken Rand passt (CSS-Variable --nachkommen-rest an der Bahn, fließt in padding-right).
// Neu berechnet bei jeder Korrektur und wenn sich Inhalt oder Breite der Bahn ändern; 0, sobald rechts genug steht.
//
// Alles aus der API wird per textContent bzw. Attribut gesetzt, nie als HTML (el() aus dom.js).

import { DescendantState, firstName, surname } from 'schaufenster/model.js';
import { el, reducedMotion } from 'schaufenster/dom.js';
import { karten, vorfahrenKnopf } from 'schaufenster/karte.js';
import { logoutForm } from 'schaufenster/abmelden.js';

const GENERATIONEN = ['Kinder', 'Enkel', 'Urenkel', 'Ururenkel', 'Urururenkel'];

/** Bezeichnung der Generation im Fenster des Abschnitts `index` (1 = Kinder der Startperson). */
function kinderGeneration(index) {
    return GENERATIONEN[index - 1] ?? `${index}. Generation der Nachkommen`;
}

/** Zeile über dem Namen auf einem Kind-Schild: Verwandtschaft, sonst Tochter/Sohn/Kind; dazu ein Hinweis (adoptiert …). */
function schildLinie(child) {
    const art = child.relation && child.relation !== 'du'
        ? child.relation
        : ({ F: 'Tochter', M: 'Sohn' }[child.sex] ?? 'Kind');

    return child.note ? `${art} · ${child.note}` : art;
}

/**
 * Baustein „Deine Familie“ für die Straße.
 *
 * @param {{api: string, silhouettes?: {M?: string, F?: string, U?: string},
 *          onOpenPerson?: (xref: string, trigger: HTMLElement) => void, onRestartFrom?: (xref: string, card: object) => void,
 *          loginUrl?: string, logoutUrl?: string, baumUrl?: string}} opts
 *        api: Familien-API mit dem Platzhalter "XREF-PLATZHALTER"
 *        baumUrl: Adresse der Baum-Ansicht; dann tragen die Fenster den Verweis „Im Baum zeigen“
 * @returns {{element: HTMLElement, neustart: (card: object) => void,
 *            verbinden: (options: {lane: HTMLElement, onFamilie?: (vorhanden: boolean, family?: object|null) => void}) => void,
 *            zeigen: () => void}}
 */
export function nachkommen(opts) {
    return new Nachkommen(opts);
}

class Nachkommen {
    constructor({ api, silhouettes = {}, onOpenPerson = () => {}, onRestartFrom = () => {}, loginUrl = '', logoutUrl = '', baumUrl = '' }) {
        /** Straße bei einer anderen Person neu beginnen (Knopf „Vorfahren von …“ unter angeheirateten Partnern). */
        this.onRestartFrom = onRestartFrom;
        this.api = api;
        this.loginUrl = loginUrl;
        this.logoutUrl = logoutUrl;
        this.onOpenPerson = onOpenPerson;
        this.karten = karten({ silhouettes, onOpenPerson, baumUrl });
        this.state = new DescendantState();
        /** Der Behälter (Vertrag mit der Straße). */
        this.element = el('div', { class: 'nachkommen' });
        /** Die Bahn, deren scrollLeft korrigiert wird; kommt über verbinden(). */
        this.lane = null;
        /** Zuletzt gemessene Breite des Behälters – gemeinsam für die synchrone Korrektur und den Observer. */
        this.breite = 0;
        /** scrollLeft der Bahn vor der nächsten Breitenänderung (aus dem Scroll-Ereignis bzw. vor jedem Einfügen). */
        this.stand = 0;
        /** Aktuelle Auffüllung rechts an der Bahn in px (--nachkommen-rest). */
        this.rest = 0;
        this.onFamilie = () => {};
        this.observer = null;
        /** Beobachtet die Abschnitte: kommt einer in die Nähe, folgt die Straße der nächsten Generation. */
        this.sicht = null;
    }

    /**
     * Von der Straße aufgerufen, sobald `element` in der Bahn steht: Bahn für die Scroll-Korrektur und Rückmeldung,
     * ob die Startperson eine Familie hat (für den Verweis am Startfenster).
     */
    verbinden({ lane, onFamilie = () => {} }) {
        this.lane = lane;
        this.onFamilie = onFamilie;
        this.breite = this.messen();
        this.stand = lane.scrollLeft;
        lane.addEventListener('scroll', () => {
            // Hat sich die Breite des Behälters schon geändert (Schriftstufe, schmale Ansicht), ist dieses Scrollen das
            // Klemmen des Browsers an das neue Maximum: nicht übernehmen, sonst rechnet die Korrektur vom falschen
            // Stand aus.
            if (Math.abs(this.messen() - this.breite) < 0.5) {
                this.stand = lane.scrollLeft;
            }
        }, { passive: true });
        this.observer?.disconnect();
        this.observer = new ResizeObserver(() => this.korrigieren());
        this.observer.observe(this.element);

        // Inhalt rechts (Stationen kommen, gehen, wachsen) oder Breite der Bahn ändert sich: Auffüllung nachführen.
        const bahnGroesse = new ResizeObserver(() => this.auffuellen());
        bahnGroesse.observe(lane);
        for (const child of lane.children) {
            bahnGroesse.observe(child);
        }
        new MutationObserver((records) => {
            for (const record of records) {
                for (const node of record.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        bahnGroesse.observe(node);
                    }
                }
                for (const node of record.removedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        bahnGroesse.unobserve(node);
                    }
                }
            }
            this.auffuellen();
        }).observe(lane, { childList: true });
        this.auffuellen();
    }

    /** Neue Startperson: alle Fenster verwerfen und die Familie von `card` laden (verborgen → keine linke Seite). */
    neustart(card) {
        const epoch = this.state.reset();
        this.sicht?.disconnect();
        this.aendern(() => this.element.replaceChildren());
        this.onFamilie(false);
        if (!card || card.visible === false || !card.xref) {
            return;
        }
        // Ohne Platzhalter: Fenster 0 liegt beim Einstieg außer Sicht links vom Startfenster.
        this.load(0, card.xref, epoch, { reveal: false });
    }

    /** Sanft zum ersten Familienfenster (Verweis am Startfenster). */
    zeigen() {
        const node = this.fenster(0);
        if (node) {
            this.reveal(node);
        }
    }

    // ── Laden ────────────────────────────────────────────────────────────────

    url(xref) {
        return this.api.replace('XREF-PLATZHALTER', encodeURIComponent(xref));
    }

    /**
     * Lädt die Familie von `xref` als Fenster `index`. `placeholder` (falls vorhanden) wird durch das Ergebnis ersetzt,
     * sonst wird angehängt.
     */
    async load(index, xref, epoch, { placeholder = null, reveal = true, kind = null } = {}) {
        const current = () => epoch === this.state.epoch && (!placeholder || placeholder.isConnected);

        let response;
        try {
            const reply = await fetch(this.url(xref), {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            if (reply.status === 401) {
                if (current()) {
                    this.fehlerSetzen(index, placeholder, this.meldung(index, 'Deine Anmeldung ist abgelaufen.', 'Neu anmelden', () => {
                        window.location.href = this.loginUrl;
                    }), reveal);
                }

                return;
            }
            if (reply.status === 403) {
                // Kein Zugang (mehr) zum Baum oder keine sichtbare Person: Wiederholen hilft nicht.
                if (current()) {
                    this.fehlerSetzen(index, placeholder, this.keinZugang(index), reveal);
                }

                return;
            }
            if (!reply.ok) {
                throw new Error(`HTTP ${reply.status}`);
            }
            response = await reply.json();
        } catch (error) {
            if (current()) {
                this.fehlerSetzen(index, placeholder, this.meldung(index, 'Diese Familie ließ sich nicht laden.', 'Nochmal versuchen', (event) => {
                    const retry = this.platzhalter(index, xref);
                    this.aendern(() => event.target.closest('.familie').replaceWith(retry));
                    this.load(index, xref, this.state.epoch, { placeholder: retry, reveal: true, kind });
                }), reveal);
            }

            return;
        }

        // Inzwischen anders gewählt oder neu begonnen: diese Antwort gehört nicht mehr zur Familie.
        if (!current() || !this.state.receive(epoch, index, response)) {
            return;
        }

        if (!response?.family) {
            if (index > 0 && kind) {
                // Familie inzwischen verborgen oder weg: das Kind steht trotzdem allein im Fenster.
                this.state.receive(epoch, index, { family: { person: kind, families: [] } });
                this.setzen(index, placeholder, this.familienFenster(index), reveal);

                return;
            }
            // Keine (sichtbare) Familie: keine linke Seite.
            this.aendern(() => placeholder?.remove());
            if (index === 0) {
                this.onFamilie(false);
            }

            return;
        }

        const hatKinder = (response.family.families ?? []).some((marriage) => (marriage.children ?? []).length > 0);
        if (index === 0 && !hatKinder) {
            // Nur Partner, keine Kinder: der Partner steht im Startfenster, links bleibt nichts zu zeigen.
            this.aendern(() => placeholder?.remove());
            this.onFamilie(false, response.family);

            return;
        }
        this.setzen(index, placeholder, this.familienFenster(index), reveal);
        if (index === 0) {
            this.onFamilie(true, response.family);
        }
        this.vormerken(index);
    }

    /**
     * Wie rechts die Stationen: Die nächste Generation folgt erst, wenn Abschnitt `index` in die Nähe des Sichtfelds
     * kommt (320 px Vorlauf nach links). So lädt ein früher Ahn als Hauptperson nicht alle Generationen auf einmal.
     */
    vormerken(index) {
        const node = this.fenster(index);
        if (!node || !this.lane) {
            return;
        }
        this.sicht ??= new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) {
                    continue;
                }
                this.sicht.unobserve(entry.target);
                const i = Number(entry.target.dataset.index);
                // Inzwischen ersetzt (anderer Zweig, Neustart): nichts tun.
                if (entry.target.isConnected && this.fenster(i) === entry.target) {
                    this.weiter(i);
                }
            }
        }, { root: this.lane, rootMargin: '0px 0px 0px 320px' });
        this.sicht.observe(node);
    }

    /**
     * Setzt eine Fehlermeldung wie `setzen`. Beim ersten Fenster liegt sie außer Sicht links vom Startfenster: dann
     * erscheint der Verweis am Startfenster, damit die Meldung (und ggf. „Nochmal versuchen“) erreichbar ist.
     */
    fehlerSetzen(index, placeholder, node, reveal) {
        this.setzen(index, placeholder, node, reveal);
        if (index === 0) {
            this.onFamilie(true);
        }
    }

    /** Setzt `node` an die Stelle des Platzhalters (oder hängt es an), korrigiert die Bahn und scrollt ggf. hin. */
    setzen(index, placeholder, node, reveal) {
        this.enter(node);
        this.aendern(() => {
            if (placeholder) {
                placeholder.replaceWith(node);
            } else {
                this.element.append(node);
            }
        });
        if (reveal) {
            this.reveal(node);
        }
    }

    // ── Wahl ─────────────────────────────────────────────────────────────────

    /**
     * Schild eines Kindes in Abschnitt `index` gewählt: Abschnitt `index + 1` zeigt das Kind. Mit eigener Familie wird
     * sie geladen (Fenster mit Partner, Schilder der Enkel); ohne steht das Kind sofort allein im Fenster.
     */
    wahl(index, familyXref, child, { reveal = true } = {}) {
        const result = this.state.choose(index, familyXref, child.xref);
        if (result.action === 'reveal') {
            // Das Folgefenster kann noch laden oder fehlgeschlagen sein: nur hinscrollen, wenn es da ist.
            const node = this.fenster(result.index);
            if (node) {
                this.reveal(node);
            }

            return;
        }

        this.knoepfe(index);
        if (!child.hasFamily) {
            this.state.receive(result.epoch, result.index, { family: { person: child, families: [] } });
            const node = this.familienFenster(result.index);
            this.enter(node);
            this.aendern(() => {
                this.entfernenNach(index);
                this.element.append(node);
            });
            if (reveal) {
                this.reveal(node);
            }

            return;
        }

        const placeholder = this.platzhalter(result.index, result.xref);
        this.enter(placeholder);
        this.aendern(() => {
            this.entfernenNach(index);
            this.element.append(placeholder);
        });
        this.load(result.index, result.xref, result.epoch, { placeholder, reveal, kind: child });
    }

    /**
     * Wie rechts der Vaterlinie: Ist in Abschnitt `index` noch nichts gewählt, folgt die Straße dem ersten sichtbaren
     * Kind (Reihenfolge wie webtrees, über die Ehen hinweg) – ohne hinzuscrollen; das Schild ist golden wie die gefolgte
     * Linie rechts.
     */
    weiter(index) {
        if (this.state.chosen[index]) {
            return;
        }
        // Schutz vor Schleifen im Stammbaum (jemand als sein eigener Nachfahre): wer schon auf der Straße steht, wird
        // nicht noch einmal von selbst gefolgt.
        const schonDa = new Set(this.state.families.slice(0, index + 1).map((entry) => entry?.family?.person?.xref));
        for (const marriage of this.state.families[index]?.family?.families ?? []) {
            const child = (marriage.children ?? []).find((c) => c && c.visible !== false && c.xref && !schonDa.has(c.xref));
            if (child) {
                this.wahl(index, marriage.family, child, { reveal: false });

                return;
            }
        }
    }

    /** aria-pressed und `gewaehlt` der Kind-Schilder in Abschnitt `index` nach dem Zustand. */
    knoepfe(index) {
        const node = this.fenster(index);
        if (!node) {
            return;
        }
        const chosen = this.state.chosen[index];
        for (const button of node.querySelectorAll('.gabel[data-xref]')) {
            const pressed = Boolean(chosen) && chosen.family === button.dataset.family && chosen.child === button.dataset.xref;
            button.classList.toggle('gewaehlt', pressed);
            button.setAttribute('aria-pressed', String(pressed));
        }
    }

    /** Entfernt alle Fenster jenseits von `index` (auch Platzhalter und Meldungen). */
    entfernenNach(index) {
        for (const node of [...this.element.children]) {
            if (Number(node.dataset.index) > index) {
                node.remove();
            }
        }
    }

    fenster(index) {
        return this.element.querySelector(`:scope > .familie[data-index="${index}"]`);
    }

    // ── Bausteine ────────────────────────────────────────────────────────────

    /**
     * Abschnitt `index`. 0: nur die Gabelung der Startperson (ihr Fenster ist das Startfenster). n ≥ 1: das Fenster
     * des gewählten Kindes (Kind mit Partner, eine Scheibe je Ehe) und links davon die Schilder seiner Kinder.
     */
    familienFenster(index) {
        const data = this.state.families[index].family;
        const person = data.person;
        const marriages = data.families ?? [];
        const raster = el('div', { class: 'station-raster raster-links' });
        if (index > 0) {
            raster.append(this.kindFenster(index, person, marriages));
        }
        const fork = this.gabelung(index, person, marriages);
        if (fork) {
            raster.append(fork);
        }

        return el('section', {
            class: `familie${index === 0 ? ' familie-start' : ''}`,
            'data-index': index,
            'data-xref': person?.xref,
        }, raster);
    }

    /** Fenster eines Kindes wie ein Elternpaar rechts: Schild, Scheibe(n) mit Partner und Hochzeit, Ehen umblättern. */
    kindFenster(index, person, marriages) {
        const name = firstName(person);
        const shopName = surname(person);
        const paneHost = el('div', { class: 'scheibe' });
        const frame = el('article', { class: 'fenster', 'aria-label': `${kinderGeneration(index)}${name ? ` – ${name}` : ''}` },
            el('header', { class: 'schild' },
                el('span', { class: 'schild-name' }, shopName ? `Familie ${shopName}` : 'Familie'),
                el('span', { class: 'schild-gen' }, kinderGeneration(index))),
            paneHost,
        );

        if (marriages.length === 0) {
            paneHost.append(el('div', { class: 'scheibe-inhalt' },
                el('div', { class: 'paar paar-allein' }, this.karten.card(person)),
                el('p', { class: 'heirat' }, ' ')));

            return frame;
        }

        let current = 0;
        const counter = el('span', { class: 'scheiben-zahl' });
        const showPane = (next) => {
            current = (next + marriages.length) % marriages.length;
            paneHost.replaceChildren(this.scheibe(person, marriages[current], current));
            counter.textContent = `${current + 1}/${marriages.length}`;
            paneHost.classList.remove('wechsel');
            if (!reducedMotion()) {
                void paneHost.offsetWidth;
                paneHost.classList.add('wechsel');
            }
        };
        // D5: das Fenster öffnet auf der Ehe der Wahl; Blättern ändert den Zustand nicht.
        showPane(this.state.initialPane(index));

        if (marriages.length > 1) {
            frame.append(el('nav', { class: 'scheiben-nav', 'aria-label': 'Ehen umblättern' },
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Vorige Ehe', onclick: () => showPane(current - 1) }, '‹'),
                counter,
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Nächste Ehe', onclick: () => showPane(current + 1) }, '›'),
            ));
        }

        return frame;
    }

    /** Eine Scheibe: das Paar (ohne Partner nur die Person) samt Hochzeitszeile. */
    scheibe(person, marriage, position) {
        if (marriage.spouse) {
            // Frau rechts wie bei den Eltern auf der Straße.
            const [left, right] = person?.sex === 'F' ? [marriage.spouse, person] : [person, marriage.spouse];

            const node = this.karten.paneNode({
                left,
                right,
                marriage: marriage.marriage,
                caption: position > 0 ? `Weitere Ehe von ${firstName(person) || 'dieser Person'}` : '',
            });
            const knopf = vorfahrenKnopf(marriage.spouse, this.onRestartFrom);
            if (knopf) {
                node.append(knopf);
            }

            return node;
        }

        return el('div', { class: 'scheibe-inhalt' },
            position > 0 ? el('p', { class: 'scheibe-titel' }, `Weitere Familie von ${firstName(person) || 'dieser Person'}`) : null,
            el('div', { class: 'paar paar-allein' }, this.karten.card(person)),
            el('p', { class: 'heirat' }, ' '));
    }

    /**
     * Gabelung links: ein Schild je Kind, nach Ehen gruppiert; bei mehreren Ehen steht über jeder Gruppe
     * „mit <Partner>“. Ohne Kinder und ohne Gruppenzeile: keine Gabelung.
     */
    gabelung(index, person, marriages) {
        // Der Partner steht im Fenster daneben (bei Abschnitt 0 im Startfenster); die Zeile „mit …“ braucht es nur, um
        // die Kinder mehrerer Ehen auseinanderzuhalten.
        const mitTitel = marriages.length > 1;
        const fork = el('nav', {
            class: 'gabelung gabelung-links',
            'aria-label': firstName(person) ? `Kinder von ${firstName(person)}` : 'Kinder',
        });
        for (const marriage of marriages) {
            const children = marriage.children ?? [];
            const titel = mitTitel ? this.gruppenTitel(marriage, marriages.length) : null;
            if (!titel && children.length === 0) {
                continue;
            }
            fork.append(el('div', { class: 'gabel-gruppe', 'data-family': marriage.family },
                titel,
                ...children.map((child) => this.kindSchild(index, marriage.family, child)),
                children.length === 0 ? el('p', { class: 'gabel-leer' }, 'Keine Kinder eingetragen') : null));
        }

        return fork.children.length > 0 ? fork : null;
    }

    /** „mit Susanne“ samt Verwandtschaft; der Name öffnet den Lebensweg des Partners. */
    gruppenTitel(marriage, anzahl) {
        const spouse = marriage.spouse;
        if (!spouse) {
            return anzahl > 1 ? el('p', { class: 'gabel-gruppe-titel' }, 'ohne Partner') : null;
        }
        if (spouse.visible === false) {
            return el('p', { class: 'gabel-gruppe-titel' }, 'mit ', el('span', { class: 'gruppe-name' }, '(nicht sichtbar)'));
        }
        const relation = spouse.relation && spouse.relation !== 'du' ? spouse.relation : '';

        return el('p', { class: 'gabel-gruppe-titel' },
            'mit ',
            el('button', {
                type: 'button',
                class: 'gruppe-partner',
                'data-xref': spouse.xref,
                'aria-label': `Lebensweg von ${spouse.name ?? 'Partner'} öffnen`,
                onclick: (event) => this.onOpenPerson(spouse.xref, event.currentTarget),
            }, spouse.name ?? 'Partner'),
            relation ? el('span', { class: 'gruppe-beziehung' }, relation) : null);
    }

    /** Wegweiser-Schild eines Kindes (Pfeil nach links). Verborgene Kinder: Schild ohne Namen, nicht wählbar. */
    kindSchild(index, familyXref, child) {
        if (!child || child.visible === false) {
            return el('span', { class: 'gabel gabel-verborgen' },
                el('span', { class: 'gabel-pfeil', 'aria-hidden': 'true' }, '←'),
                el('span', { class: 'gabel-text' },
                    el('span', { class: 'gabel-linie' }, 'Kind'),
                    el('span', { class: 'gabel-name' }, 'nicht sichtbar')));
        }
        const chosen = this.state.chosen[index];
        const pressed = Boolean(chosen) && chosen.family === familyXref && this.state.isChosen(index, child.xref);
        const name = firstName(child) || child.name || 'Kind';

        return el('button', {
            type: 'button',
            class: `gabel${pressed ? ' gewaehlt' : ''}`,
            'data-xref': child.xref,
            'data-family': familyXref,
            'aria-pressed': String(pressed),
            'aria-label': `${schildLinie(child)}: ${child.name ?? name} zeigen`,
            onclick: () => this.wahl(index, familyXref, child),
        },
        el('span', { class: 'gabel-pfeil', 'aria-hidden': 'true' }, '←'),
        el('span', { class: 'gabel-text' },
            el('span', { class: 'gabel-linie' }, schildLinie(child)),
            el('span', { class: 'gabel-name' }, name)));
    }

    platzhalter(index, xref) {
        return el('section', {
            class: 'familie familie-laden',
            'data-index': index,
            'data-xref': xref,
            'aria-label': 'Wird geladen',
        }, el('div', { class: 'laterne', 'aria-hidden': 'true' }), el('p', { class: 'laden-text' }, 'Die nächste Generation …'));
    }

    /** Hinweis bei 403: ruhig, ohne „Nochmal versuchen“, mit der Möglichkeit, sich abzumelden. */
    keinZugang(index) {
        return el('section', { class: 'familie familie-ende', 'data-index': index },
            el('div', { class: 'endschild' },
                el('p', { class: 'endschild-text' }, 'Dein Konto hat im Moment keinen Zugang zu diesen Daten.'),
                this.logoutUrl ? logoutForm(this.logoutUrl, this.loginUrl) : null));
    }

    meldung(index, text, action, onclick) {
        return el('section', { class: 'familie familie-ende', 'data-index': index },
            el('div', { class: 'endschild' },
                el('p', { class: 'endschild-text' }, text),
                el('button', { type: 'button', class: 'gabel gewaehlt', onclick }, action)));
    }

    // ── Bewegung ─────────────────────────────────────────────────────────────

    messen() {
        return this.element.getBoundingClientRect().width;
    }

    /** Ändert den Behälter (Einfügen/Entfernen) und korrigiert die Bahn noch im selben Task, vor dem Zeichnen. */
    aendern(mutation) {
        if (this.lane) {
            this.stand = this.lane.scrollLeft;
        }
        mutation();
        this.korrigieren();
    }

    /**
     * Die einzige Scroll-Korrektur: Breitenänderung des Behälters seit der letzten Messung auf den Stand vor der
     * Änderung aufschlagen, damit das Startfenster (und alles rechts davon) stehen bleibt.
     */
    korrigieren() {
        if (!this.lane) {
            return;
        }
        const breite = this.messen();
        const differenz = breite - this.breite;
        this.breite = breite;
        // Erst Platz schaffen, dann scrollen – sonst klemmt der Browser scrollLeft auf das alte Maximum.
        this.auffuellen();
        if (differenz !== 0) {
            this.lane.scrollLeft = this.stand + differenz;
            this.stand = this.lane.scrollLeft;
        }
    }

    /**
     * Auffüllung rechts: so viel, dass die Bahn mindestens bis zum Startfenster (= Breite des Behälters) scrollen
     * kann (scrollWidth ≥ Behälter + clientWidth), und nicht mehr. scrollWidth taugt dafür nicht, solange der Inhalt
     * schmaler als die Bahn ist (dann ist scrollWidth = clientWidth); deshalb wird das rechte Ende des Inhalts am
     * letzten Kind gemessen – ohne dessen Einblend-Verschiebung (.kommt, translateX).
     */
    auffuellen() {
        const lane = this.lane;
        const last = lane?.lastElementChild;
        if (!last) {
            return;
        }
        const style = getComputedStyle(lane);
        const verschiebung = new DOMMatrixReadOnly(getComputedStyle(last).transform === 'none' ? undefined : getComputedStyle(last).transform).m41;
        const ende = last.getBoundingClientRect().right - verschiebung - lane.getBoundingClientRect().left - lane.clientLeft
            + lane.scrollLeft + parseFloat(style.paddingRight) - this.rest;
        // Ohne Familie (Breite 0) reicht jede Bahn: scrollWidth ist nie kleiner als clientWidth.
        const rest = this.breite > 0 ? Math.max(0, Math.ceil(this.breite + lane.clientWidth - ende)) : 0;
        if (rest === this.rest) {
            return;
        }
        this.rest = rest;
        if (rest > 0) {
            lane.style.setProperty('--nachkommen-rest', `${rest}px`);
        } else {
            lane.style.removeProperty('--nachkommen-rest');
        }
    }

    /** Einblenden mit leichtem Hereingleiten (CSS-Übergang, bei reduzierter Bewegung ohne). */
    enter(node) {
        if (reducedMotion()) {
            return;
        }
        node.classList.add('kommt');
        requestAnimationFrame(() => requestAnimationFrame(() => node.classList.remove('kommt')));
    }

    reveal(node) {
        node.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    }
}
