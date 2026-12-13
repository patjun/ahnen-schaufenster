// Baum-Ansicht (Sanduhr) ohne DOM: Lage der Kästen, Linien, Ahnenschwund, Gleit-Paarung, Tab-Reihenfolge; dazu die
// reinen Hilfen der Ansicht (Lebensjahre, Adressen, Klick oder Verschieben, Zoom).
// Reines ES-Modul; der Browser lädt diese Datei direkt. Eingabe ist das Baum-JSON (docs/baum-json.md).

/**
 * @typedef {{key: string, card: {visible?: boolean, xref?: string}}} Knoten
 * @typedef {{breite: number, hoehe: number, abstandX: number, abstandY: number, abstandPaar: number}} Masse
 * @typedef {{key: string, x: number, y: number}} Kasten
 * @typedef {{von: string, nach: string, punkte: Array<[number, number]>}} Linie
 * @typedef {{links: number, oben: number, rechts: number, unten: number}} Rahmen
 */

/** Anzahl der Pfadsegmente eines Schlüssels ("m.V.M" -> 3). */
const segmente = (key) => key.split('.').length;

/** Kinder eines Schlüssels (`<key>.k<i>`), nach Index aufsteigend. */
function kinderVon(key, vorhanden) {
    const muster = new RegExp(`^${key.replace(/\./g, '\\.')}\\.k(\\d+)$`);

    return [...vorhanden]
        .map((k) => [k, muster.exec(k)])
        .filter(([, treffer]) => treffer)
        .sort((a, b) => Number(a[1][1]) - Number(b[1][1]))
        .map(([k]) => k);
}

/**
 * Vereinfachter Reingold-Tilford: legt einen Teilbaum relativ zur Mitte seiner Wurzel-Einheit an.
 * Eine Einheit ist ein Kasten oder ein Paar (Person + Partner); `kinder` sind die Einheiten der nächsten Reihe.
 * Geschwister werden von links nach rechts so weit geschoben, dass sie in jeder gemeinsamen Reihe Abstand halten
 * (direkte Geschwister `abstandGeschwister`, tiefere Reihen `abstandX`); die Wurzel steht mittig über dem ersten und
 * letzten Kind.
 *
 * @param {{key: string, breite: number, kinder: Array<object>}} einheit
 * @param {{geschwister: number, x: number}} abstaende
 * @returns {{kontur: Array<{l: number, r: number}>, lage: Map<string, number>}} Kontur je Reihe (Kanten) und Mitte je Einheit
 */
function teilbaum(einheit, abstaende) {
    const lage = new Map([[einheit.key, 0]]);
    const kontur = [{ l: -einheit.breite / 2, r: einheit.breite / 2 }];
    const teile = einheit.kinder.map((kind) => teilbaum(kind, abstaende));
    if (teile.length === 0) {
        return { kontur, lage };
    }

    const versatz = [];
    let gesamt = [];
    for (const teil of teile) {
        let dx = 0;
        if (versatz.length > 0) {
            dx = -Infinity;
            const tiefe = Math.min(gesamt.length, teil.kontur.length);
            for (let d = 0; d < tiefe; d++) {
                dx = Math.max(dx, gesamt[d].r - teil.kontur[d].l + (d === 0 ? abstaende.geschwister : abstaende.x));
            }
        }
        versatz.push(dx);
        teil.kontur.forEach((s, d) => {
            gesamt[d] = gesamt[d]
                ? { l: Math.min(gesamt[d].l, s.l + dx), r: Math.max(gesamt[d].r, s.r + dx) }
                : { l: s.l + dx, r: s.r + dx };
        });
    }

    const mitte = (versatz[0] + versatz[versatz.length - 1]) / 2;
    teile.forEach((teil, i) => {
        for (const [key, x] of teil.lage) {
            lage.set(key, x + versatz[i] - mitte);
        }
    });
    gesamt.forEach((s) => kontur.push({ l: s.l - mitte, r: s.r - mitte }));

    return { kontur, lage };
}

/** Entfernt doppelte Punkte und Zwischenpunkte auf gerader Strecke zwischen ihren Nachbarn. */
function vereinfache(punkte) {
    const ohneDoppelte = punkte.filter((p, i) => i === 0 || p[0] !== punkte[i - 1][0] || p[1] !== punkte[i - 1][1]);
    const zwischen = (a, b, c) => Math.min(a, c) <= b && b <= Math.max(a, c);

    return ohneDoppelte.filter((b, i, alle) => {
        const a = alle[i - 1];
        const c = alle[i + 1];
        if (!a || !c) {
            return true;
        }

        return !((a[0] === b[0] && b[0] === c[0] && zwischen(a[1], b[1], c[1]))
            || (a[1] === b[1] && b[1] === c[1] && zwischen(a[0], b[0], c[0])));
    });
}

/**
 * Rechtwinkliger Zweig vom Kind zu seinen Eltern (oben bei Vorfahren, unten bei Nachkommen): von der Kante des Kindes
 * zur halben Höhe zwischen den Reihen, waagerecht unter/über die Eltern, dann bei einem Paar in die Lücke zwischen
 * beiden auf halber Kastenhöhe mit einem Querstrich von Kasten zu Kasten (der Querstrich wird ab der Mitte doppelt
 * gezogen), bei einem einzelnen Elternteil bis an dessen Kante.
 */
function zweig(kind, eltern, masse) {
    const richtung = Math.sign(eltern[0].y - kind.y);
    const halbeHoehe = masse.hoehe / 2;
    const ebene = (kind.y + eltern[0].y) / 2;
    const ziel = eltern.length === 2 ? (eltern[0].x + eltern[1].x) / 2 : eltern[0].x;
    const punkte = [[kind.x, kind.y + richtung * halbeHoehe], [kind.x, ebene], [ziel, ebene]];
    if (eltern.length === 2) {
        punkte.push([ziel, eltern[0].y], [eltern[0].x + masse.breite / 2, eltern[0].y], [eltern[1].x - masse.breite / 2, eltern[1].y]);
    } else {
        punkte.push([ziel, eltern[0].y - richtung * halbeHoehe]);
    }

    return vereinfache(punkte);
}

/**
 * Lage aller Kästen der Sanduhr. Die Mitte steht bei (0, 0); x, y sind Kastenmittelpunkte. Vorfahren-Generation g
 * liegt bei y = -g·(hoehe+abstandY), Kinder bei +1·, Enkel bei +2·. Der Partner steht rechts im Abstand abstandPaar.
 * Vorfahren stehen mittig über ihrem Kind (Wurzel: Mitte), Nachkommen mittig unter dem Paar Mitte∞Partner bzw.
 * Kind∞Partner. Nachbarn derselben Reihe halten abstandX, auch über Teilbäume hinweg. Fehlende Knoten belegen keinen
 * Platz, verborgene denselben wie sichtbare.
 *
 * Linien: je Kind mit Eltern im Baum genau eine; `von` ist immer das Kind, `nach` der linke Elternteil des Paars
 * (Vater bzw. die Person vor ihrem Partner) oder der einzige vorhandene. Partner haben keine eigene Linie.
 *
 * @param {{knoten: Array<Knoten>}} baum Inhalt von `baum` im Baum-JSON
 * @param {Masse} masse Pixel
 * @returns {{kaesten: Array<Kasten>, linien: Array<Linie>, rahmen: Rahmen}} Kästen in Tab-Reihenfolge
 */
export function layout(baum, masse) {
    const vorhanden = new Set(baum.knoten.map((k) => k.key));
    const reihe = masse.hoehe + masse.abstandY;
    const paarAbstand = masse.breite + masse.abstandPaar;
    /** @type {Map<string, {x: number, y: number}>} */
    const lage = new Map();
    const linien = [];
    if (!vorhanden.has('m')) {
        return { kaesten: [], linien, rahmen: { links: 0, oben: 0, rechts: 0, unten: 0 } };
    }

    // Vorfahren: Einheit = ein Kasten, Kinder im Teilbaum = Vater und Mutter.
    const vorfahr = (key) => ({
        key,
        breite: masse.breite,
        kinder: [`${key}.V`, `${key}.M`].filter((k) => vorhanden.has(k)).map(vorfahr),
    });
    const oben = teilbaum(vorfahr('m'), { geschwister: masse.abstandPaar, x: masse.abstandX });
    for (const [key, x] of oben.lage) {
        lage.set(key, { x, y: (1 - segmente(key)) * reihe });
    }

    // Nachkommen: Einheit = Person oder Paar Person∞Partner, Mitte der Einheit = Paarmitte.
    const hatPartner = (key) => vorhanden.has(`${key}.p`);
    const nachkomme = (key, tiefe) => ({
        key,
        breite: hatPartner(key) ? masse.breite + paarAbstand : masse.breite,
        kinder: tiefe < 2 ? kinderVon(key, vorhanden).map((k) => nachkomme(k, tiefe + 1)) : [],
    });
    const unten = teilbaum(nachkomme('m', 0), { geschwister: masse.abstandX, x: masse.abstandX });
    const wurzelMitte = hatPartner('m') ? paarAbstand / 2 : 0;
    for (const [key, mitte] of unten.lage) {
        const x = mitte + wurzelMitte;
        const y = (segmente(key) - 1) * reihe;
        const versatz = hatPartner(key) ? paarAbstand / 2 : 0;
        if (key !== 'm') {
            lage.set(key, { x: x - versatz, y });
        }
        if (hatPartner(key)) {
            lage.set(`${key}.p`, { x: x + versatz, y });
        }
    }

    for (const key of lage.keys()) {
        const ahnen = [`${key}.V`, `${key}.M`].filter((k) => lage.has(k));
        if (ahnen.length > 0) {
            linien.push({ von: key, nach: ahnen[0], punkte: zweig(lage.get(key), ahnen.map((k) => lage.get(k)), masse) });
        }
        const elternKey = key.match(/^(.*)\.k\d+$/)?.[1];
        if (elternKey) {
            const eltern = [elternKey, `${elternKey}.p`].filter((k) => lage.has(k));
            linien.push({ von: key, nach: elternKey, punkte: zweig(lage.get(key), eltern.map((k) => lage.get(k)), masse) });
        }
    }

    const kaesten = tabFolge(baum.knoten).map((key) => ({ key, ...lage.get(key) }));
    const xs = kaesten.map((k) => k.x);
    const ys = kaesten.map((k) => k.y);
    const rahmen = {
        links: Math.min(...xs) - masse.breite / 2,
        oben: Math.min(...ys) - masse.hoehe / 2,
        rechts: Math.max(...xs) + masse.breite / 2,
        unten: Math.max(...ys) + masse.hoehe / 2,
    };

    return { kaesten, linien, rahmen };
}

/** Sichtbare Knoten mit XREF. */
const sichtbare = (knoten) => knoten.filter((k) => k.card?.visible === true && k.card.xref);

/**
 * Ahnenschwund: Schlüssel sichtbarer Knoten, deren XREF mindestens zweimal vorkommt. Verborgene nie.
 *
 * @param {Array<Knoten>} knoten
 * @returns {Set<string>}
 */
export function mehrfach(knoten) {
    const anzahl = new Map();
    for (const k of sichtbare(knoten)) {
        anzahl.set(k.card.xref, (anzahl.get(k.card.xref) ?? 0) + 1);
    }

    return new Set(sichtbare(knoten).filter((k) => anzahl.get(k.card.xref) >= 2).map((k) => k.key));
}

/**
 * Hinweiszeilen eines sichtbaren Kästchens, höchstens zwei: „weitere Ehe“ (Kind mit mehreren zählenden Ehen) bzw.
 * „⇄ weitere Eltern“ (Vorfahr mit weiterer sichtbarer Elternfamilie), dann „◇ kommt mehrfach vor“.
 *
 * @param {{weitereEhe?: boolean, weitereEltern?: boolean}} knoten
 * @param {boolean} istMehrfach
 * @returns {Array<string>}
 */
export function hinweiszeilen(knoten, istMehrfach) {
    return [
        knoten.weitereEhe ? 'weitere Ehe' : (knoten.weitereEltern ? '⇄ weitere Eltern' : null),
        istMehrfach ? '◇ kommt mehrfach vor' : null,
    ].filter(Boolean);
}

/**
 * Die Familie nach der gewählten in einer Umschalter-Liste (`ehen` bzw. `elternfamilien`), nach der letzten wieder die
 * erste. Ist die gewählte nicht in der Liste (z. B. `familie: null`, weil die gewählte Elternfamilie verborgen ist), die
 * erste. `null`, wenn es nichts umzuschalten gibt (leere Liste oder nur die gewählte Familie).
 *
 * @param {Array<{family: string, label: string}>|undefined} liste
 * @param {?string} gewaehlt XREF der gewählten Familie
 * @returns {?{family: string, label: string}}
 */
export function naechsteFamilie(liste, gewaehlt) {
    if (!liste?.length) {
        return null;
    }
    const i = liste.findIndex((eintrag) => eintrag.family === gewaehlt);
    const naechste = liste[(i + 1) % liste.length];

    return naechste.family === gewaehlt ? null : naechste;
}

/** Je XREF der Schlüssel mit dem kürzesten Pfad, bei Gleichstand der lexikografisch kleinste. */
function besteJeXref(knoten) {
    const beste = new Map();
    for (const { key, card } of sichtbare(knoten)) {
        const bisher = beste.get(card.xref);
        if (bisher === undefined || segmente(key) < segmente(bisher) || (segmente(key) === segmente(bisher) && key < bisher)) {
            beste.set(card.xref, key);
        }
    }

    return beste;
}

/**
 * Paarung alter und neuer Kästen für das Gleiten über die XREF sichtbarer Knoten. Bei mehrfachen XREFs zählt je Seite
 * nur das Vorkommen mit dem kürzesten Pfad (Gleichstand: kleinster Schlüssel); die übrigen bleiben ungepaart.
 *
 * @param {Array<Knoten>} altKnoten
 * @param {Array<Knoten>} neuKnoten
 * @returns {Map<string, string>} neuKey → altKey
 */
export function paare(altKnoten, neuKnoten) {
    const alt = besteJeXref(altKnoten);
    const ergebnis = new Map();
    for (const [xref, neuKey] of besteJeXref(neuKnoten)) {
        if (alt.has(xref)) {
            ergebnis.set(neuKey, alt.get(xref));
        }
    }

    return ergebnis;
}

/**
 * Tab-Reihenfolge: `m`, `m.p`, Vorfahren nach Generation (nah → fern), je Generation von links nach rechts (V vor M),
 * dann Nachkommen tiefen-zuerst je Kind (`m.k0`, `m.k0.p`, `m.k0.k0`, …, `m.k1`, …).
 *
 * @param {Array<Knoten>} knoten
 * @returns {Array<string>}
 */
export function tabFolge(knoten) {
    const vorhanden = new Set(knoten.map((k) => k.key));
    const folge = ['m', 'm.p'].filter((k) => vorhanden.has(k));

    // V = 0, M = 1: der binäre Vergleich gleich langer Pfade ist die Reihenfolge von links nach rechts.
    const binaer = (key) => key.replace(/V/g, '0').replace(/M/g, '1');
    const vorfahren = [...vorhanden].filter((k) => /^m(\.[VM])+$/.test(k));
    vorfahren.sort((a, b) => segmente(a) - segmente(b) || (binaer(a) < binaer(b) ? -1 : 1));
    folge.push(...vorfahren);

    const absteigen = (key, tiefe) => {
        for (const kind of kinderVon(key, vorhanden)) {
            folge.push(kind);
            if (vorhanden.has(`${kind}.p`)) {
                folge.push(`${kind}.p`);
            }
            if (tiefe < 2) {
                absteigen(kind, tiefe + 1);
            }
        }
    };
    absteigen('m', 1);

    return folge;
}

// ── Hilfen der Ansicht (ohne DOM, von baum.js genutzt) ───────────────────────

/**
 * Jahr eines Lebensdatums: die erste drei- oder vierstellige Zahl („3. Mai 1950“ → „1950“, „um 1850“ → „1850“).
 *
 * @param {{date?: ?string}|null} ereignis
 * @returns {string} '' ohne Jahr
 */
export function jahr(ereignis) {
    return String(ereignis?.date ?? '').match(/(?<!\d)\d{3,4}(?!\d)/)?.[0] ?? '';
}

/**
 * Lebensjahre eines Kästchens: „1887–1962“, nur Geburt „1979“, nur Tod „† 1931“, sonst ''.
 *
 * @param {{visible?: boolean, birth?: ?object, death?: ?object}} card
 * @returns {string}
 */
export function lebensjahre(card) {
    if (!card || card.visible === false) {
        return '';
    }
    const geburt = jahr(card.birth);
    const tod = jahr(card.death);
    if (geburt && tod) {
        return `${geburt}–${tod}`;
    }

    return geburt || (tod ? `† ${tod}` : '');
}

/**
 * Adresse mit genau einem gesetzten Parameter. Der Server erzeugt die Adressen (auch `index.php?route=…`), der Client
 * ändert nur Parameter.
 *
 * @param {string} adresse absolut oder relativ zu `basis`
 * @param {string} name
 * @param {string} wert
 * @param {string} basis in der Regel location.href
 * @returns {string} absolute Adresse
 */
export function mitParameter(adresse, name, wert, basis) {
    const url = new URL(adresse, basis);
    url.searchParams.set(name, wert);

    return url.href;
}

/**
 * Adresse ohne einen Parameter; alle anderen (auch `route=`) und der Anker bleiben.
 *
 * @param {string} adresse absolut oder relativ zu `basis`
 * @param {string} name
 * @param {string} [basis] in der Regel location.href
 * @returns {string} absolute Adresse
 */
export function ohneParameter(adresse, name, basis = undefined) {
    const url = new URL(adresse, basis);
    url.searchParams.delete(name);

    return url.href;
}

/**
 * Adresse der Baum-API für eine Mitte. `parameter` (z. B. ehe, familie) nur mit Wert.
 *
 * @param {string} api Adresse mit dem Platzhalter XREF-PLATZHALTER
 * @param {string} xref
 * @param {Object<string, ?string>} [parameter]
 * @returns {string}
 */
export function apiAdresse(api, xref, parameter = {}) {
    const url = new URL(api.replace('XREF-PLATZHALTER', encodeURIComponent(xref)));
    for (const [name, wert] of Object.entries(parameter)) {
        if (wert) {
            url.searchParams.set(name, wert);
        }
    }

    return url.href;
}

/** Ab dieser Strecke (px, ausschließlich) zwischen Drücken und Loslassen ist es Verschieben, kein Klick. */
export const KLICK_GRENZE = 8;

/** Verschieben statt Klick? */
export function istVerschiebung(dx, dy) {
    return Math.hypot(dx, dy) > KLICK_GRENZE;
}

/** Grenzen des Zooms. */
export const ZOOM = Object.freeze({ min: 0.3, max: 2.5 });

export function zoomBegrenzen(z) {
    return Math.min(ZOOM.max, Math.max(ZOOM.min, z));
}

/**
 * Ansicht = Verschiebung (x, y) und Maßstab z der Ebene: Bildschirm = (x + ex·z, y + ey·z).
 * Zoomt um `faktor` so, dass der Punkt `punkt` (Fläche) auf derselben Stelle der Ebene bleibt.
 *
 * @param {{x: number, y: number, z: number}} ansicht
 * @param {number} faktor
 * @param {[number, number]} punkt
 * @returns {{x: number, y: number, z: number}}
 */
export function zoomUm(ansicht, faktor, [px, py]) {
    const z = zoomBegrenzen(ansicht.z * faktor);
    const k = z / ansicht.z;

    return { x: px - (px - ansicht.x) * k, y: py - (py - ansicht.y) * k, z };
}

/**
 * Ansicht, in der der Ebenen-Punkt `punkt` in der Mitte der Fläche steht.
 *
 * @param {[number, number]} punkt
 * @param {number} z
 * @param {{breite: number, hoehe: number}} flaeche
 * @returns {{x: number, y: number, z: number}}
 */
export function zentriereAuf([ex, ey], z, flaeche) {
    return { x: flaeche.breite / 2 - ex * z, y: flaeche.hoehe / 2 - ey * z, z };
}
