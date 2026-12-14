// Die Straße: Gegenwart links, Vergangenheit rechts. Ein Fenster pro Elternpaar, Gabelung in Vater- und Mutterlinie,
// Scheiben für weitere Ehen, Seitengasse für Geschwister. Stationen werden beim Weiterbummeln nachgeladen.
//
// Alles aus der API wird per textContent bzw. Attribut gesetzt, nie als HTML (el() aus dom.js).

import {
    StreetState,
    signpost,
    signpostChoices,
    defaultSide,
    surname,
    firstName,
    generationLabel,
    halfSiblingNote,
} from 'schaufenster/model.js';
import { mitParameter } from 'schaufenster/baum-modell.js';
import { el, reducedMotion } from 'schaufenster/dom.js';
import { karten, panes as buildPanes, vorfahrenKnopf } from 'schaufenster/karte.js';
import { logoutForm } from 'schaufenster/abmelden.js';
import { mountAnsicht } from 'schaufenster/ansicht.js';

const SIDES = {
    father: { arrow: '↗', line: 'Vaterlinie', missing: 'Vater unbekannt' },
    mother: { arrow: '↘', line: 'Mutterlinie', missing: 'Mutter unbekannt' },
};

/**
 * Baut die Straße in `root` auf.
 *
 * @param {HTMLElement} root
 * @param {{apiBase: string, start: object, onOpenPerson: (xref: string) => void,
 *          silhouettes?: {M?: string, F?: string, U?: string}, loginUrl?: string, logoutUrl?: string,
 *          familie?: {element: HTMLElement, neustart: (card: object) => void},
 *          home?: object, baumUrl?: string, meldung?: string}} opts
 *        apiBase: Station-API mit dem Platzhalter "XREF-PLATZHALTER" für die XREF des Kindes
 *        home: Karte, zu der „Nach Hause“ führt (eigene Person bzw. Ersatz-Startperson); ohne Angabe die Startperson.
 *              Beginnt die Straße bei einer anderen Person (?start=), erscheint „Nach Hause“ sofort.
 *        baumUrl: Adresse der Baum-Ansicht ohne Parameter; dann tragen die Fenster den Verweis „Im Baum zeigen“
 *        meldung: Hinweis unter dem Kopf ('' = keiner)
 *        logoutUrl: Logout-Route von webtrees; dann trägt der Kopf „Abmelden“
 *        familie: Baustein „Deine Familie“ (descendants.js) für die linke Seite; ohne ihn nur die Vorfahren
 */
export function mountStreet(root, opts) {
    const street = new Street(root, opts);
    street.mount();

    return street;
}

class Street {
    constructor(root, opts) {
        this.root = root;
        this.apiBase = opts.apiBase;
        this.start = opts.start;
        /** Wohin „Nach Hause“ führt: der angemeldete Benutzer (bzw. Ersatz-Startperson); `start` wechselt mit restartFrom(). */
        this.home = opts.home ?? opts.start;
        this.meldung = opts.meldung ?? '';
        this.onOpenPerson = opts.onOpenPerson ?? (() => {});
        /** Karten und Scheiben (karte.js) mit den Silhouetten, dem Klick auf eine Person und dem Verweis in den Baum. */
        this.karten = karten({ silhouettes: opts.silhouettes ?? {}, onOpenPerson: this.onOpenPerson, baumUrl: opts.baumUrl ?? '' });
        /** Baum-Ansicht ohne Parameter; der Kopf-Link „Im Baum zeigen“ nimmt die Startperson als Mitte mit. */
        this.baumUrl = opts.baumUrl ?? '';
        this.loginUrl = opts.loginUrl ?? '';
        this.logoutUrl = opts.logoutUrl ?? '';
        /** Linke Seite „Deine Familie“ (descendants.js) oder null. */
        this.familie = opts.familie ?? null;
        this.state = new StreetState();
        /** Erhöht sich bei jeder Wahl; ältere Antworten werden verworfen. */
        this.epoch = 0;
    }

    mount() {
        this.root.replaceChildren();
        this.root.classList.add('strasse');

        this.signpostText = el('span', { class: 'wegweiser-text' });
        const header = el('header', { class: 'kopf' },
            el('div', { class: 'kopf-links' },
                el('p', { class: 'kopf-titel' }, 'Ahnen-Schaufenster'),
                this.homeButton = el('button', {
                    type: 'button',
                    class: 'heimweg',
                    hidden: true,
                    'aria-label': this.home.relation === 'du' ? 'Nach Hause – zurück zu deinem Fenster' : 'Nach Hause – zurück zum Anfang',
                    onclick: () => this.goHome(),
                }, el('span', { class: 'heimweg-zeichen', 'aria-hidden': 'true' }, '⌂'), 'Nach Hause')),
            el('p', { class: 'wegweiser', 'aria-live': 'polite' },
                el('span', { class: 'wegweiser-label' }, this.home.relation === 'du' ? 'Dein Weg' : 'Der Weg'),
                this.signpostText),
            this.headerRight = el('div', { class: 'kopf-rechts' },
                this.baumLink = this.baumUrl ? el('a', { class: 'kopf-verweis strasse-baum', href: this.baumAdresse() }, 'Im Baum zeigen') : null,
                this.logoutUrl ? logoutForm(this.logoutUrl, this.loginUrl) : null,
                el('p', { class: 'richtung', 'aria-hidden': 'true' },
                    el('span', {}, 'Heute'), el('span', { class: 'richtung-linie' }), el('span', {}, 'Vergangenheit'))),
        );

        // Ansicht-Menü vor „Abmelden“.
        mountAnsicht(this.headerRight, this.headerRight.querySelector('form.abmelden') ?? this.headerRight.querySelector('.richtung'));

        this.lane = el('main', {
            class: 'bahn',
            tabindex: '0',
            'aria-label': this.familie ? 'Straße: links Nachkommen, rechts Vorfahren' : 'Straße der Vorfahren, nach rechts in die Vergangenheit',
        });
        this.root.append(header, ...(this.meldung ? [el('p', { class: 'meldung strasse-meldung', role: 'status' }, this.meldung)] : []),
            this.lane,
            el('button', { type: 'button', class: 'blaettern zurueck', 'aria-label': this.familie ? 'Nach links, Richtung Gegenwart und Familie' : 'Zurück in die Gegenwart', onclick: () => this.page(-1) }, '‹'),
            el('button', { type: 'button', class: 'blaettern vor', 'aria-label': 'Weiter in die Vergangenheit', onclick: () => this.page(1) }, '›'),
        );

        this.observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting && entry.target.dataset.status === 'wartet') {
                    this.load(entry.target);
                }
            }
        }, { root: this.lane, rootMargin: '0px 320px 0px 0px' });

        this.lane.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
        this.lane.addEventListener('scroll', () => {
            this.updateArrows();
            this.scheduleHome();
        }, { passive: true });
        window.addEventListener('resize', () => {
            this.updateArrows();
            this.scheduleHome();
        });

        const start = this.startStation();
        this.lane.append(start);
        if (this.familie) {
            this.lane.prepend(this.familie.element);
            this.familie.verbinden?.({
                lane: this.lane,
                onFamilie: (vorhanden, family = null) => {
                    this.showFamilyLink(vorhanden);
                    this.startPaar(family);
                },
            });
            this.familie.neustart(this.start);
            this.scrollToStart(start);
        }
        this.continueAfter(-1);
        this.updateSignpost();
        this.updateArrows();
        this.updateHome();
    }

    // ── Von außen: Lebensweg ↔ Straße ──────────────────────────────────────

    /** Station (Index, -1 = Startfenster), in deren Fenster die Person als Elternteil steht; undefined = nicht auf der Straße. */
    stationOf(xref) {
        if (this.start.xref === xref) {
            return -1;
        }
        const index = this.state.stations.findIndex((entry) => ['father', 'mother']
            .some((side) => entry?.station?.[side]?.visible !== false && entry?.station?.[side]?.xref === xref));

        return index === -1 ? undefined : index;
    }

    /** Steht die Person gerade als Fenster auf der Straße (Startperson oder Elternteil einer geladenen Station)? */
    isOnStreet(xref) {
        return this.stationOf(xref) !== undefined;
    }

    /** Lässt die Straße sanft zum Fenster der Person gleiten und hebt ihre Karte kurz hervor. */
    navigateTo(xref) {
        const index = this.stationOf(xref);
        if (index === undefined) {
            return;
        }
        const node = this.lane.querySelector(`.station[data-index="${index}"]:not(.station-laden)`);
        if (!node) {
            return;
        }
        this.reveal(node);
        const card = node.querySelector(`.karte[data-xref="${CSS.escape(xref)}"]:not(.karte-klein)`);
        if (card) {
            card.focus({ preventScroll: true });
            card.classList.remove('gefunden');
            void card.offsetWidth;
            card.classList.add('gefunden');
            card.addEventListener('animationend', () => card.classList.remove('gefunden'), { once: true });
        }
    }

    /**
     * Beginnt die Straße neu bei `card` (PersonCard aus dem Lebensweg). Verwandtschaft und direkte Linie bleiben auf
     * den angemeldeten Benutzer bezogen, denn sie kommen so vom Server.
     */
    restartFrom(xref, card) {
        if (!card || card.xref !== xref || card.visible === false) {
            return;
        }
        this.epoch++;
        this.observer.disconnect();
        this.start = card;
        this.state = new StreetState();
        const first = this.startStation();
        if (this.familie) {
            this.lane.replaceChildren(this.familie.element, first);
            this.familie.neustart(card);
            this.scrollToStart(first);
        } else {
            this.lane.replaceChildren(first);
            this.lane.scrollTo({ left: 0 });
        }
        this.enter(first);
        this.continueAfter(-1);
        this.updateSignpost();
        this.updateArrows();
        this.updateHome();
        if (this.baumLink) {
            this.baumLink.href = this.baumAdresse();
        }
    }

    /** Baum mit der Startperson als Mitte; bei der eigenen Person (bzw. Ersatz-Startperson) ohne Parameter. */
    baumAdresse() {
        return this.start.xref === this.home.xref ? this.baumUrl : mitParameter(this.baumUrl, 'mitte', this.start.xref, window.location.href);
    }

    /**
     * „Nach Hause“: nach einem Neustart beginnt die Straße wieder beim angemeldeten Benutzer; sonst gleitet sie zurück
     * zum eigenen Startfenster.
     */
    goHome() {
        if (this.start.xref !== this.home.xref) {
            this.restartFrom(this.home.xref, this.home);

            return;
        }
        const start = this.lane.querySelector('.station-start');
        if (start) {
            this.reveal(start);
        }
    }

    /** Höchstens eine Prüfung je Bild beim Scrollen. */
    scheduleHome() {
        if (this.homeFrame) {
            return;
        }
        this.homeFrame = requestAnimationFrame(() => {
            this.homeFrame = 0;
            this.updateHome();
        });
    }

    /**
     * Der Knopf erscheint, sobald man sich „verlaufen“ hat: nach einem Neustart bei einer anderen Person oder wenn vom
     * eigenen Startfenster weniger als die Hälfte zu sehen ist.
     */
    updateHome() {
        if (!this.homeButton) {
            return;
        }
        let away = this.start.xref !== this.home.xref;
        const start = this.lane.querySelector('.station-start .fenster-start');
        if (!away && start) {
            const s = start.getBoundingClientRect();
            const l = this.lane.getBoundingClientRect();
            const visible = Math.min(s.right, l.right) - Math.max(s.left, l.left);
            away = s.width > 0 && visible < s.width / 2;
        }
        this.homeButton.hidden = !away;
    }

    // ── Laden ────────────────────────────────────────────────────────────────

    url(xref, family) {
        let url = this.apiBase.replace('XREF-PLATZHALTER', encodeURIComponent(xref));
        if (family) {
            url += `${url.includes('?') ? '&' : '?'}family=${encodeURIComponent(family)}`;
        }

        return url;
    }

    /** Die Karte des Kindes, dessen Eltern Station `index` zeigt. */
    childOf(index) {
        if (index === 0) {
            return this.start;
        }
        const previous = this.state.stations[index - 1]?.station;
        const side = this.state.sides[index - 1];

        return previous && side ? previous[side] : null;
    }

    /** Was nach Station `index` kommt (-1 = nach dem Startfenster): Platzhalter zum Nachladen oder ein Ende. */
    continueAfter(index, { eager = false, reveal = false } = {}) {
        let next;
        if (index === -1) {
            next = this.placeholder(0, this.start.xref, null);
        } else {
            const side = this.state.sides[index];
            const parent = this.state.stations[index]?.station?.[side];
            if (!parent) {
                next = this.endSign();
            } else if (parent.visible === false) {
                next = this.hiddenStation(index + 1);
            } else {
                next = this.placeholder(index + 1, parent.xref, null);
            }
        }

        this.append(next, reveal);
        if (next.dataset.status === 'wartet') {
            if (eager) {
                this.load(next, reveal);
            } else {
                this.observer.observe(next);
            }
        }
    }

    placeholder(index, xref, family) {
        return el('section', {
            class: 'station station-laden',
            'data-index': index,
            'data-xref': xref,
            'data-family': family,
            'data-status': 'wartet',
            'aria-label': 'Wird geladen',
        }, el('div', { class: 'laterne', 'aria-hidden': 'true' }), el('p', { class: 'laden-text' }, 'Die nächste Generation …'));
    }

    async load(placeholder, reveal = false) {
        placeholder.dataset.status = 'laedt';
        this.observer.unobserve(placeholder);
        const epoch = this.epoch;
        const index = Number(placeholder.dataset.index);

        let response;
        try {
            const reply = await fetch(this.url(placeholder.dataset.xref, placeholder.dataset.family), {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            if (reply.status === 401) {
                if (epoch === this.epoch) {
                    placeholder.replaceWith(this.messageStation('Deine Anmeldung ist abgelaufen.', 'Neu anmelden', () => {
                        window.location.href = this.loginUrl;
                    }));
                }

                return;
            }
            if (reply.status === 403) {
                // Kein Zugang (mehr) zum Baum oder keine sichtbare Person: Wiederholen hilft nicht.
                if (epoch === this.epoch) {
                    placeholder.replaceWith(this.noAccessStation());
                }

                return;
            }
            if (!reply.ok) {
                throw new Error(`HTTP ${reply.status}`);
            }
            response = await reply.json();
        } catch (error) {
            if (epoch === this.epoch && placeholder.isConnected) {
                placeholder.replaceWith(this.messageStation('Diese Station ließ sich nicht laden.', 'Nochmal versuchen', (event) => {
                    const retry = this.placeholder(index, placeholder.dataset.xref, placeholder.dataset.family || null);
                    event.target.closest('.station').replaceWith(retry);
                    this.load(retry, true);
                }));
            }

            return;
        }

        // Inzwischen anders gewählt: diese Antwort gehört nicht mehr zur Straße.
        if (epoch !== this.epoch || !placeholder.isConnected) {
            return;
        }

        this.state.setStation(index, response);

        let node;
        if (response.station) {
            this.state.choose(index, defaultSide(response.station));
            node = this.stationNode(index);
        } else if (response.hidden) {
            node = this.hiddenStation(index);
        } else {
            node = this.endSign();
        }

        this.enter(node);
        placeholder.replaceWith(node);
        this.updateSignpost();
        this.updateArrows();
        if (reveal) {
            this.reveal(node);
        }
        if (response.station) {
            this.continueAfter(index);
        }
    }

    // ── Wahl ─────────────────────────────────────────────────────────────────

    choose(index, side) {
        const stationNode = this.lane.querySelector(`.station[data-index="${index}"]:not(.station-laden)`);
        if (this.state.sides[index] === side) {
            const next = stationNode?.nextElementSibling;
            if (next) {
                this.reveal(next);
            }

            return;
        }

        this.epoch++;
        this.state.choose(index, side);
        this.removeAfter(stationNode);
        for (const button of stationNode.querySelectorAll('.gabel')) {
            const chosen = button.dataset.side === side;
            button.classList.toggle('gewaehlt', chosen);
            button.setAttribute('aria-pressed', String(chosen));
        }
        this.updateSignpost();
        this.continueAfter(index, { eager: true, reveal: true });
    }

    /** Andere Elternfamilie (Adoption, Pflege …) an Station `index`. */
    chooseFamily(index, family) {
        const stationNode = this.lane.querySelector(`.station[data-index="${index}"]`);
        const child = this.childOf(index);
        if (!stationNode || !child) {
            return;
        }

        this.epoch++;
        this.removeAfter(stationNode);
        this.state.setStation(index, null);
        this.state.stations.length = index;   // Station `index` kommt mit der Antwort neu
        const placeholder = this.placeholder(index, child.xref, family);
        stationNode.replaceWith(placeholder);
        this.updateSignpost();
        this.load(placeholder);
    }

    removeAfter(node) {
        while (node?.nextElementSibling) {
            this.observer.unobserve(node.nextElementSibling);
            node.nextElementSibling.remove();
        }
    }

    // ── Bausteine ────────────────────────────────────────────────────────────

    startStation() {
        const card = this.start;
        /** Inhalt des Startfensters: zuerst die Person allein, mit der Familie (startPaar) das Paar je Ehe. */
        this.startScheibe = el('div', { class: 'scheibe' }, el('div', { class: 'paar paar-allein' }, this.karten.card(card)));
        const frame = el('article', { class: 'fenster fenster-start' },
            el('header', { class: 'schild' },
                el('span', { class: 'schild-name' }, card.relation === 'du' ? 'Hier beginnt dein Weg' : 'Hier beginnt der Weg'),
                el('span', { class: 'schild-gen' }, card.xref === this.home.xref ? 'Heute' : 'Neuer Ausgangspunkt')),
            this.startScheibe,
        );
        this.startFrame = frame;
        this.familyLink = null;
        if (this.familie) {
            // Verweis zur Familie links; sichtbar erst, wenn die Startperson eine Familie hat oder ihr Laden scheitert (showFamilyLink).
            const own = card.relation === 'du';
            this.familyLink = el('button', {
                type: 'button',
                class: 'familie-verweis',
                hidden: true,
                'aria-label': own ? 'Deine Familie zeigen' : (firstName(card) ? `Familie von ${firstName(card)} zeigen` : 'Familie zeigen'),
                onclick: () => this.familie.zeigen?.(),
            }, el('span', { class: 'verweis-pfeil', 'aria-hidden': 'true' }, '‹ '), own ? 'Deine Familie' : 'Familie');
            frame.append(this.familyLink);
        }

        return el('section', { class: 'station station-start', 'data-index': '-1', 'data-start-xref': card.xref },
            el('div', { class: 'station-raster' },
                frame,
                el('div', { class: 'gabelung gabelung-start' },
                    el('button', {
                        type: 'button', class: 'gabel gewaehlt', onclick: (event) => {
                            const next = event.target.closest('.station').nextElementSibling;
                            if (next) {
                                this.reveal(next);
                            }
                        },
                    }, el('span', { class: 'gabel-pfeil', 'aria-hidden': 'true' }, '→'),
                    el('span', { class: 'gabel-text' }, el('span', { class: 'gabel-linie' }, 'Zu den Eltern'),
                        el('span', { class: 'gabel-name' }, 'in die Vergangenheit'))),
                ),
            ),
        );
    }

    stationNode(index) {
        const data = this.state.stations[index].station;
        const child = this.childOf(index);
        const side = this.state.sides[index];

        const shopName = surname(data.father) || surname(data.mother);
        const panes = buildPanes(data);
        const paneHost = el('div', { class: 'scheibe' });
        const frame = el('article', { class: 'fenster', 'aria-label': `${generationLabel(index + 1)}${shopName ? ` – Familie ${shopName}` : ''}` },
            el('header', { class: 'schild' },
                el('span', { class: 'schild-name' }, shopName ? `Familie ${shopName}` : 'Familie'),
                el('span', { class: 'schild-gen' }, generationLabel(index + 1))),
            paneHost,
        );

        let current = 0;
        const counter = el('span', { class: 'scheiben-zahl' });
        const showPane = (next) => {
            current = (next + panes.length) % panes.length;
            paneHost.replaceChildren(this.karten.paneNode(panes[current]));
            counter.textContent = `${current + 1}/${panes.length}`;
            paneHost.classList.remove('wechsel');
            if (!reducedMotion()) {
                void paneHost.offsetWidth;
                paneHost.classList.add('wechsel');
            }
        };
        showPane(0);

        if (panes.length > 1) {
            frame.append(el('nav', { class: 'scheiben-nav', 'aria-label': 'Ehen umblättern' },
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Vorige Ehe', onclick: () => showPane(current - 1) }, '‹'),
                counter,
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Nächste Ehe', onclick: () => showPane(current + 1) }, '›'),
            ));
        }

        for (const alternative of data.alternatives ?? []) {
            frame.append(el('button', {
                type: 'button',
                class: 'abzweig',
                onclick: () => this.chooseFamily(index, alternative.family),
            }, el('span', { 'aria-hidden': 'true' }, '↳ '), `Abzweig: ${alternative.label}`));
        }

        const fork = el('nav', { class: 'gabelung', 'aria-label': 'Welcher Linie folgen?' });
        for (const which of ['father', 'mother']) {
            const parent = data[which];
            if (!parent) {
                continue;
            }
            const chosen = which === side;
            fork.append(el('button', {
                type: 'button',
                class: `gabel gabel-${which}${chosen ? ' gewaehlt' : ''}`,
                'data-side': which,
                'aria-pressed': String(chosen),
                onclick: () => this.choose(index, which),
            },
            el('span', { class: 'gabel-pfeil', 'aria-hidden': 'true' }, SIDES[which].arrow),
            el('span', { class: 'gabel-text' },
                el('span', { class: 'gabel-linie' }, SIDES[which].line),
                el('span', { class: 'gabel-name' }, parent.visible === false ? 'nicht sichtbar' : surname(parent) || firstName(parent)))));
        }

        return el('section', { class: 'station', 'data-index': index },
            el('div', { class: 'station-raster' }, frame, fork, this.alley(data.siblings ?? [], child)),
        );
    }

    /** Seitengasse: Geschwister des Kindes dieser Station, nach unten aufklappbar. */
    alley(siblings, child) {
        if (siblings.length === 0) {
            return null;
        }
        const childName = firstName(child);
        const list = el('ul', { class: 'gasse-liste' });
        for (const sibling of siblings) {
            list.append(el('li', {}, this.karten.card(sibling, 'U', { small: true, note: halfSiblingNote(sibling, childName) })));
        }
        const body = el('div', { class: 'gasse-koerper', id: `gasse-${Math.random().toString(36).slice(2)}` },
            el('div', { class: 'gasse-innen' },
                el('p', { class: 'gasse-titel' }, childName ? `Geschwister von ${childName}` : 'Geschwister'),
                list));
        const button = el('button', {
            type: 'button',
            class: 'gasse-knopf',
            'aria-expanded': 'false',
            'aria-controls': body.id,
            onclick: () => {
                const open = button.getAttribute('aria-expanded') !== 'true';
                button.setAttribute('aria-expanded', String(open));
                body.classList.toggle('offen', open);
                body.inert = !open;
            },
        }, el('span', { class: 'gasse-pfeil', 'aria-hidden': 'true' }, '▾'), `Geschwister (${siblings.length})`);
        body.inert = true;

        return el('div', { class: 'gasse' }, button, body);
    }

    hiddenStation(index) {
        return el('section', { class: 'station station-ende', 'data-index': index },
            el('article', { class: 'fenster fenster-verborgen' },
                el('header', { class: 'schild' },
                    el('span', { class: 'schild-name' }, 'nicht sichtbar'),
                    el('span', { class: 'schild-gen' }, generationLabel(index + 1))),
                el('div', { class: 'paar paar-allein' }, this.karten.card({ visible: false })),
                el('p', { class: 'fenster-hinweis' }, 'Diese Vorfahren sind für dein Konto nicht sichtbar. Hier endet der Weg.')));
    }

    endSign() {
        return el('section', { class: 'station station-ende' },
            el('div', { class: 'endschild' },
                el('span', { class: 'endschild-zier', 'aria-hidden': 'true' }, '❧'),
                el('p', { class: 'endschild-titel' }, 'Hier endet das Bekannte'),
                el('p', { class: 'endschild-text' }, 'Weiter zurück ist noch nichts erforscht.')));
    }

    /** Hinweis bei 403: ruhig, ohne „Nochmal versuchen“, mit der Möglichkeit, sich abzumelden. */
    noAccessStation() {
        return el('section', { class: 'station station-ende' },
            el('div', { class: 'endschild' },
                el('p', { class: 'endschild-text' }, 'Dein Konto hat im Moment keinen Zugang zu diesen Daten.'),
                this.logoutUrl ? logoutForm(this.logoutUrl, this.loginUrl) : null));
    }

    messageStation(text, action, onclick) {
        return el('section', { class: 'station station-ende' },
            el('div', { class: 'endschild' },
                el('p', { class: 'endschild-text' }, text),
                el('button', { type: 'button', class: 'gabel gewaehlt', onclick }, action)));
    }

    // ── Bewegung ─────────────────────────────────────────────────────────────

    append(node, reveal) {
        this.enter(node);
        this.lane.append(node);
        if (reveal && node.dataset.status !== 'wartet') {
            this.reveal(node);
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

    page(direction) {
        this.lane.scrollBy({ left: direction * this.lane.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }

    /** Mausrad: senkrechtes Drehen bewegt die Straße waagerecht, außer über einer Spalte, die selbst noch scrollt. */
    wheel(event) {
        if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
            return;
        }
        const column = event.target.closest?.('.station, .familie');
        if (column && column.scrollHeight > column.clientHeight + 1) {
            const atTop = column.scrollTop <= 0;
            const atBottom = column.scrollTop + column.clientHeight >= column.scrollHeight - 1;
            if ((event.deltaY < 0 && !atTop) || (event.deltaY > 0 && !atBottom)) {
                return;
            }
        }
        event.preventDefault();
        this.lane.scrollLeft += event.deltaY;
    }

    /** Einstiegs-Offset: das Startfenster steht am linken Rand, die Familie liegt links außer Sicht. */
    scrollToStart(start) {
        this.lane.scrollLeft = start.getBoundingClientRect().left - this.lane.getBoundingClientRect().left
            + this.lane.scrollLeft - parseFloat(getComputedStyle(this.lane).paddingLeft);
    }

    /**
     * Startfenster mit Partner: eine Scheibe je Ehe der Startperson (Frau rechts wie bei den Eltern), bei mehreren Ehen
     * zum Umblättern. Ohne Familie (oder ohne Partner in allen Ehen) bleibt die Person allein im Fenster.
     */
    startPaar(family) {
        const host = this.startScheibe;
        if (!host?.isConnected) {
            return;
        }
        this.startFrame.querySelector(':scope > .scheiben-nav')?.remove();
        const person = this.start;
        const marriages = (family?.person?.xref === person.xref ? family.families : null) ?? [];
        if (!marriages.some((marriage) => marriage.spouse)) {
            host.replaceChildren(el('div', { class: 'paar paar-allein' }, this.karten.card(person)));

            return;
        }
        const name = firstName(person) || (person.relation === 'du' ? 'dir' : 'dieser Person');
        const pane = (marriage, position) => {
            if (!marriage.spouse) {
                return el('div', { class: 'scheibe-inhalt' },
                    el('p', { class: 'scheibe-titel' }, `Weitere Familie von ${name}`),
                    el('div', { class: 'paar paar-allein' }, this.karten.card(person)),
                    el('p', { class: 'heirat' }, ' '));
            }
            const [left, right] = person.sex === 'F' ? [marriage.spouse, person] : [person, marriage.spouse];

            const node = this.karten.paneNode({
                left,
                right,
                marriage: marriage.marriage,
                caption: position > 0 ? `Weitere Ehe von ${name}` : '',
            });
            const knopf = vorfahrenKnopf(marriage.spouse, (xref, card) => this.restartFrom(xref, card));
            if (knopf) {
                node.append(knopf);
            }

            return node;
        };
        let current = 0;
        const counter = el('span', { class: 'scheiben-zahl' });
        const show = (next) => {
            current = (next + marriages.length) % marriages.length;
            host.replaceChildren(pane(marriages[current], current));
            counter.textContent = `${current + 1}/${marriages.length}`;
        };
        show(0);
        if (marriages.length > 1) {
            const nav = el('nav', { class: 'scheiben-nav', 'aria-label': 'Ehen umblättern' },
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Vorige Ehe', onclick: () => show(current - 1) }, '‹'),
                counter,
                el('button', { type: 'button', class: 'scheiben-knopf', 'aria-label': 'Nächste Ehe', onclick: () => show(current + 1) }, '›'));
            // Vor dem Verweis „Deine Familie“, damit er unten bleibt.
            this.startFrame.insertBefore(nav, this.familyLink ?? null);
        }
    }

    showFamilyLink(vorhanden) {
        if (this.familyLink) {
            this.familyLink.hidden = !vorhanden;
        }
    }

    updateArrows() {
        const max = this.lane.scrollWidth - this.lane.clientWidth;
        this.root.querySelector('.blaettern.zurueck').disabled = this.lane.scrollLeft <= 2;
        this.root.querySelector('.blaettern.vor').disabled = this.lane.scrollLeft >= max - 2;
    }

    updateSignpost() {
        const text = signpost(signpostChoices(this.state.lineChoices()));
        this.signpostText.textContent = text || surname(this.start) || '…';
    }
}
