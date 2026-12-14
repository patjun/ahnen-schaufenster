// Karten und Scheiben: die Personenkarte und der Inhalt eines Fensters (Elternpaar samt Hochzeitszeile),
// gemeinsam genutzt von der Straße der Vorfahren (street.js) und der Familie links davon (descendants.js);
// das Porträt (Foto oder Silhouette) auch von den Kästchen des Baums (baum.js).
//
// Alles aus der API wird per textContent bzw. Attribut gesetzt, nie als HTML (el() aus dom.js).

import { firstName, eventLine } from 'schaufenster/model.js';
import { el } from 'schaufenster/dom.js';
import { mitParameter } from 'schaufenster/baum-modell.js';

/**
 * Scheiben eines Fensters: zuerst das Elternpaar, dann weitere Ehen von Vater und Mutter.
 * Reine Funktion der Stationsdaten, braucht keinen Kontext.
 *
 * @param {{father?: object, mother?: object, marriage?: object, fatherOtherMarriages?: Array, motherOtherMarriages?: Array}} data
 * @returns {{left: object, right: object, marriage: object, caption: string}[]}
 */
export function panes(data) {
    const result = [{ left: data.father, right: data.mother, marriage: data.marriage, caption: '' }];
    for (const other of data.fatherOtherMarriages ?? []) {
        result.push({ left: data.father, right: other.spouse, marriage: other.marriage, caption: `Weitere Ehe von ${firstName(data.father) || 'ihm'}` });
    }
    for (const other of data.motherOtherMarriages ?? []) {
        result.push({ left: other.spouse, right: data.mother, marriage: other.marriage, caption: `Weitere Ehe von ${firstName(data.mother) || 'ihr'}` });
    }

    return result;
}

/**
 * Bild einer sichtbaren Person: Foto-Vorschau oder Silhouette nach Geschlecht; scheitert das Foto, die Silhouette.
 * Gemeinsam für die Karten der Straße und die Kästchen des Baums.
 *
 * @param {{image?: ?{thumb: string}, name?: string, sex?: string}} card
 * @param {{M?: string, F?: string, U?: string}} silhouettes
 * @param {string} [fallbackSex] Geschlecht, wenn die Karte keins nennt
 * @returns {HTMLImageElement}
 */
export function portraet(card, silhouettes = {}, fallbackSex = 'U') {
    const sex = card.sex ?? fallbackSex;
    const image = el('img', {
        src: card.image?.thumb ?? silhouettes[sex] ?? silhouettes.U ?? '',
        alt: card.image ? `Foto: ${card.name ?? ''}` : '',
        loading: 'lazy',
        decoding: 'async',
    });
    if (card.image) {
        image.addEventListener('error', () => {
            image.src = silhouettes[sex] ?? silhouettes.U ?? '';
            image.alt = '';
        }, { once: true });
    }

    return image;
}

/**
 * Adresse für „Im Baum zeigen“: die Baum-Ansicht mit `person=<XREF>`. Nur für sichtbare Karten, die im Baum vorkommen
 * (`imBaum`: von der Baum-Mitte aus erreichbar), und nur mit bekannter Baum-Adresse; sonst null (kein Verweis).
 *
 * @param {?{visible?: boolean, xref?: string, imBaum?: boolean}} card
 * @param {string} baumUrl Adresse der Baum-Ansicht ohne Parameter
 * @param {string} basis in der Regel location.href
 * @returns {?string}
 */
export function imBaumAdresse(card, baumUrl, basis) {
    if (!baumUrl || !card || card.visible === false || !card.imBaum || !card.xref) {
        return null;
    }

    return mitParameter(baumUrl, 'person', card.xref, basis);
}

/**
 * Fabrik für die Bausteine, die Silhouetten und den Klick auf eine Karte brauchen.
 *
 * @param {{silhouettes?: {M?: string, F?: string, U?: string},
 *          onOpenPerson?: (xref: string, trigger: HTMLElement) => void, baumUrl?: string}} [context]
 *        silhouettes: Bild-URLs für fehlende Fotos (nach Geschlecht M/F/U)
 *        onOpenPerson: wird mit der XREF und dem angeklickten Knopf aufgerufen
 *        baumUrl: Adresse der Baum-Ansicht ohne Parameter; nur dann tragen sichtbare Fenster den Verweis „Im Baum zeigen“ (und nur Personen mit imBaum)
 * @returns {{card: (card: ?object, fallbackSex?: string, options?: {small?: boolean, note?: string}) => HTMLElement,
 *            paneNode: (pane: {left: object, right: object, marriage: object, caption: string}) => HTMLElement}}
 */
export function karten({ silhouettes = {}, onOpenPerson = () => {}, baumUrl = '' } = {}) {
    /**
     * Personenkarte. Sichtbar: Knopf mit Bild/Silhouette, Name, Lebensdaten, Verwandtschaft, Zeichen der direkten Linie;
     * ein Fenster (nicht die kleine Geschwisterkarte) trägt daneben den Verweis „Im Baum zeigen“, wenn die Baum-Adresse
     * bekannt ist und die Person im Baum vorkommt (card.imBaum). Verborgen: neutrale Karte „nicht sichtbar“ ohne Daten, ohne Verweis. Fehlend: „unbekannt“.
     */
    function card(card, fallbackSex = 'U', { small = false, note = '' } = {}) {
        const size = small ? ' karte-klein' : '';
        if (!card || card.visible === false) {
            const label = card ? 'nicht sichtbar' : 'unbekannt';

            return el('div', { class: `karte karte-leer${size}` },
                el('span', { class: 'bild' }, el('img', { src: silhouettes.U ?? '', alt: '' })),
                el('span', { class: 'karte-text' }, el('span', { class: 'name' }, label)));
        }

        const image = portraet(card, silhouettes, fallbackSex);
        const relation = card.relation === 'du' ? 'das bist du' : card.relation;

        const knopf = el('button', {
            type: 'button',
            class: `karte${size}${card.directLine ? ' direkt' : ''}${card.image ? ' mit-foto' : ''}`,
            'data-xref': card.xref,
            onclick: (event) => onOpenPerson(card.xref, event.currentTarget),
        },
        el('span', { class: 'bild' }, image),
        el('span', { class: 'karte-text' },
            el('span', { class: 'name' }, card.name ?? 'Name nicht sichtbar'),
            el('span', { class: 'lebensdaten' },
                el('span', {}, eventLine('*', card.birth)),
                el('span', {}, eventLine('†', card.death))),
            relation ? el('span', { class: 'beziehung' }, relation) : null,
            note ? el('span', { class: 'halb' }, note) : null,
            card.directLine ? el('span', { class: 'direkt-zeichen' }, '◆ direkte Linie') : null));

        const baumAdresse = small ? null : imBaumAdresse(card, baumUrl, window.location.href);

        if (!baumAdresse) {
            return knopf;
        }

        // Der Verweis ist ein Geschwister des Kartenknopfs (ein Link im Knopf wäre ungültig) und ein echter Link, damit
        // auch Mittelklick und „In neuem Tab öffnen“ gehen.
        return el('div', { class: 'karte-feld' },
            knopf,
            el('a', {
                class: 'im-baum',
                href: baumAdresse,
                'aria-label': card.name ? `Im Baum zeigen: ${card.name}` : null,
            }, 'Im Baum zeigen'));
    }

    /** Inhalt einer Scheibe: Titel (nur bei weiteren Ehen), das Paar mit Ehezeichen und die Hochzeitszeile. */
    function paneNode(pane) {
        return el('div', { class: 'scheibe-inhalt' },
            pane.caption ? el('p', { class: 'scheibe-titel' }, pane.caption) : null,
            el('div', { class: 'paar' },
                card(pane.left, 'M'),
                el('span', { class: 'ehe-zeichen', 'aria-hidden': 'true' }, '⚭'),
                card(pane.right, 'F')),
            el('p', { class: 'heirat' }, eventLine('⚭', pane.marriage) || (pane.caption ? '' : ' ')),
        );
    }

    return { card, paneNode };
}

/**
 * Knopf unter einem angeheirateten Partner: beginnt die Straße bei ihm, damit seine Eltern und weiteren Vorfahren
 * rechts erscheinen („Nach Hause“ führt zurück). Nur für sichtbare Partner; sonst null.
 *
 * @param {?object} spouse   PersonCard des Partners
 * @param {(xref: string, card: object) => void} onRestart
 */
export function vorfahrenKnopf(spouse, onRestart) {
    if (!spouse || spouse.visible === false || !spouse.xref) {
        return null;
    }
    const name = firstName(spouse);

    return el('button', {
        type: 'button',
        class: 'vorfahren-knopf',
        'data-xref': spouse.xref,
        'aria-label': name ? `Straße bei ${name} beginnen: Vorfahren von ${name} zeigen` : 'Vorfahren des Partners zeigen',
        onclick: () => onRestart(spouse.xref, spouse),
    }, el('span', { class: 'vorfahren-pfeil', 'aria-hidden': 'true' }, '→ '), name ? `Vorfahren von ${name}` : 'Vorfahren');
}
