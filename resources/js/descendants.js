// Deine Familie: die linke Seite der Straße. Ein Fenster pro Generation der Nachkommen – oben das Paar (eine Scheibe
// je Ehe), darunter die Kinder dieser Ehe. Unter einem Kind mit eigener Familie führt „‹ Familie“ eine Generation
// weiter nach links. Die Fenster leben in einem eigenen Behälter `div.nachkommen` als erstem Kind der Bahn.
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
import { karten } from 'schaufenster/karte.js';
import { logoutForm } from 'schaufenster/abmelden.js';

const GENERATIONEN = ['Kinder', 'Enkel', 'Urenkel', 'Ururenkel', 'Urururenkel'];

/** Bezeichnung der Kinderreihe in Fenster `index` (0 = Kinder der Startperson). */
function kinderGeneration(index) {
    return GENERATIONEN[index] ?? `${index + 1}. Generation der Nachkommen`;
}

/**
 * Baustein „Deine Familie“ für die Straße.
 *
 * @param {{api: string, silhouettes?: {M?: string, F?: string, U?: string},
 *          onOpenPerson?: (xref: string, trigger: HTMLElement) => void, loginUrl?: string, logoutUrl?: string}} opts
 *        api: Familien-API mit dem Platzhalter "XREF-PLATZHALTER"
 * @returns {{element: HTMLElement, neustart: (card: object) => void,
 *            verbinden: (options: {lane: HTMLElement, onFamilie?: (vorhanden: boolean) => void}) => void,
 *            zeigen: () => void}}
 */
export function nachkommen(opts) {
    return new Nachkommen(opts);
}

class Nachkommen {
    constructor({ api, silhouettes = {}, onOpenPerson = () => {}, loginUrl = '', logoutUrl = '' }) {
        this.api = api;
        this.loginUrl = loginUrl;
        this.logoutUrl = logoutUrl;
        this.karten = karten({ silhouettes, onOpenPerson });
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
            this.stand = lane.scrollLeft;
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
    async load(index, xref, epoch, { placeholder = null, reveal = true } = {}) {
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
                    this.load(index, xref, this.state.epoch, { placeholder: retry, reveal: true });
                }), reveal);
            }

            return;
        }

        // Inzwischen anders gewählt oder neu begonnen: diese Antwort gehört nicht mehr zur Familie.
        if (!current() || !this.state.receive(epoch, index, response)) {
            return;
        }

        if (!response?.family) {
            // Keine (sichtbare) Familie: keine linke Seite bzw. kein weiteres Fenster.
            this.aendern(() => placeholder?.remove());
            if (index === 0) {
                this.onFamilie(false);
            }

            return;
        }

        this.setzen(index, placeholder, this.familienFenster(index), reveal);
        if (index === 0) {
            this.onFamilie(true);
        }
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

    wahl(index, familyXref, childXref) {
        const result = this.state.choose(index, familyXref, childXref);
        if (result.action === 'reveal') {
            // Das Folgefenster kann noch laden oder fehlgeschlagen sein: nur hinscrollen, wenn es da ist.
            const node = this.fenster(result.index);
            if (node) {
                this.reveal(node);
            }

            return;
        }

        this.knoepfe(index);
        const placeholder = this.platzhalter(result.index, result.xref);
        this.enter(placeholder);
        this.aendern(() => {
            this.entfernenNach(index);
            this.element.append(placeholder);
        });
        this.load(result.index, result.xref, result.epoch, { placeholder, reveal: true });
    }

    /** aria-pressed und `gewaehlt` der Zweig-Knöpfe in Fenster `index` nach dem Zustand. */
    knoepfe(index) {
        const node = this.fenster(index);
        if (!node) {
            return;
        }
        const chosen = this.state.chosen[index];
        for (const button of node.querySelectorAll('.zweig')) {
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

    familienFenster(index) {
        const data = this.state.families[index].family;
        const person = data.person;
        const marriages = data.families ?? [];
        const name = firstName(person);
        const shopName = surname(person);

        const paneHost = el('div', { class: 'scheibe' });
        const frame = el('article', { class: 'fenster', 'aria-label': name ? `Familie von ${name}` : 'Familie' },
            el('header', { class: 'schild' },
                el('span', { class: 'schild-name' }, shopName ? `Familie ${shopName}` : 'Familie'),
                el('span', { class: 'schild-gen' }, kinderGeneration(index))),
            paneHost,
        );

        let current = 0;
        const counter = el('span', { class: 'scheiben-zahl' });
        const showPane = (next) => {
            current = (next + marriages.length) % marriages.length;
            paneHost.replaceChildren(this.scheibe(index, person, marriages[current], current));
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

        return el('section', { class: 'familie', 'data-index': index, 'data-xref': person?.xref }, frame);
    }

    /** Eine Scheibe: das Paar (ohne Partner nur die Person) samt Hochzeitszeile, darunter die Kinder dieser Ehe. */
    scheibe(index, person, marriage, position) {
        let paar;
        if (marriage.spouse) {
            // Frau rechts wie bei den Eltern auf der Straße.
            const [left, right] = person?.sex === 'F' ? [marriage.spouse, person] : [person, marriage.spouse];
            paar = this.karten.paneNode({
                left,
                right,
                marriage: marriage.marriage,
                caption: position > 0 ? `Weitere Ehe von ${firstName(person) || 'dieser Person'}` : '',
            });
        } else {
            paar = el('div', { class: 'scheibe-inhalt' },
                position > 0 ? el('p', { class: 'scheibe-titel' }, `Weitere Familie von ${firstName(person) || 'dieser Person'}`) : null,
                el('div', { class: 'paar paar-allein' }, this.karten.card(person)),
                el('p', { class: 'heirat' }, ' '));
        }

        const children = marriage.children ?? [];
        const liste = el('ul', { class: 'kinder-liste' });
        for (const child of children) {
            liste.append(el('li', { class: 'kind' },
                this.karten.card(child, 'U', { small: true, note: child.note ?? '' }),
                this.zweig(index, marriage.family, child)));
        }

        return el('div', { class: 'familie-scheibe', 'data-family': marriage.family },
            paar,
            children.length > 0
                ? el('div', { class: 'kinder' }, el('p', { class: 'kinder-titel' }, 'Kinder'), liste)
                : null);
    }

    /** Knopf „‹ Familie“ unter einem sichtbaren Kind mit eigener Familie; sonst nichts. */
    zweig(index, familyXref, child) {
        if (!child || child.visible === false || !child.hasFamily) {
            return null;
        }
        const chosen = this.state.chosen[index];
        const pressed = Boolean(chosen) && chosen.family === familyXref && this.state.isChosen(index, child.xref);
        const name = firstName(child);

        return el('button', {
            type: 'button',
            class: `zweig${pressed ? ' gewaehlt' : ''}`,
            'data-xref': child.xref,
            'data-family': familyXref,
            'aria-pressed': String(pressed),
            'aria-label': name ? `Familie von ${name} zeigen` : 'Familie zeigen',
            onclick: () => this.wahl(index, familyXref, child.xref),
        }, el('span', { class: 'zweig-pfeil', 'aria-hidden': 'true' }, '‹ '), 'Familie');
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
