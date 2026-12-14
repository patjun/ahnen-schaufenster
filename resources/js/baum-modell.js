// Baum-Ansicht (Sanduhr) ohne DOM: aus dem Graphen und dem Zustand (aufgeklappt, gewählte Ehen und Elternfamilien) die
// sichtbaren Knoten, ihre Lage, Linien, Ahnenschwund, Gleit-Paarung, Tab-Reihenfolge und den Pfad zu einer Person; dazu
// die reinen Hilfen der Ansicht (Lebensjahre, Adressen, Klick oder Verschieben, Zoom).
// Reines ES-Modul; der Browser lädt diese Datei direkt. Eingabe ist das Graph-JSON (docs/baum-json.md).

/**
 * @typedef {{card: object, elternfamilien: Array<{family: string, label: string}>, elternVerborgen: boolean, ehen: Array<string>}} Person
 * @typedef {{V: string|false|null, M: string|false|null, kinder: Array<string|false>}} Familie
 * @typedef {{mitte: string, personen: Object<string, Person>, familien: Object<string, Familie>}} Graf
 * @typedef {{offen: Set<string>, ehe: Object<string, string>, eltern: Object<string, string>}} Zustand
 * @typedef {{key: string, xref: ?string, card: {visible?: boolean, xref?: string}, ebene: number,
 *            mehr?: 'oben'|'unten', offen?: true, ehen?: Array<{family: string, label: string}>, ehe?: string,
 *            elternfamilien?: Array<{family: string, label: string}>, familie?: string}} Knoten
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

// ── Zustand und sichtbarer Baum ──────────────────────────────────────────────

/** Sichtbare Generationen im Grundzustand über bzw. unter der Mitte und Zuwachs je Aufklappen. */
const TIEFE_OBEN = 3;
const TIEFE_UNTEN = 2;
const SCHRITT = 2;

/** Sichtbare Person (XREF) in einem Slot; `false` = verborgen, `null` = nicht verknüpft. */
const istXref = (slot) => typeof slot === 'string';

/**
 * Zustand ohne Aufklappungen und Wahlen: 3 Generationen hoch, 2 runter, überall die Standardfamilien.
 *
 * @returns {Zustand}
 */
export function grundzustand() {
    return { offen: new Set(), ehe: {}, eltern: {} };
}

/** Die gewählte Familie, wenn sie in der Liste steht, sonst die erste (Standard); `null` bei leerer Liste. */
function gewaehlteFamilie(liste, wahl) {
    return liste.includes(wahl) ? wahl : (liste[0] ?? null);
}

/**
 * Die sichtbaren Knoten für einen Zustand (Schlüssel und Regeln: docs/designs/baum-aufklappen-plan.md, „Baum-Zustand und
 * Schlüssel“). `ebene` ist die Generation relativ zur Mitte (Vorfahren negativ, Nachkommen positiv, Partner wie ihr
 * Nachkomme). Verborgene Kästchen tragen `xref: null` und `card: {visible: false}`; nicht verknüpfte Slots (`null`)
 * und verborgene Partner ergeben keinen Knoten. `mehr` steht an Rändern, hinter denen Sichtbares liegt, `offen` an
 * aufgeklappten Rändern; `ehen`/`ehe` an Mitte und Nachkommen mit ≥ 2 Ehen, `elternfamilien`/`familie` an Mitte und
 * Vorfahren mit ≥ 2 Elternfamilien.
 *
 * @param {Graf} graf
 * @param {Zustand} zustand
 * @returns {{knoten: Array<Knoten>}}
 */
export function baue(graf, zustand) {
    /** @type {Array<Knoten>} */
    const knoten = [];
    const neu = (key, slot, ebene) => {
        const k = istXref(slot)
            ? { key, xref: slot, card: graf.personen[slot].card, ebene }
            : { key, xref: null, card: { visible: false }, ebene };
        knoten.push(k);

        return k;
    };

    /** Eltern über `k` bis zur Generation `grenze`; `gen` ist die Generation von `k` (Mitte 0). */
    const vorfahren = (k, gen, grenze) => {
        const person = graf.personen[k.xref];
        const liste = person.elternfamilien;
        const familie = gewaehlteFamilie(liste.map((e) => e.family), zustand.eltern[k.key]);
        if (liste.length >= 2) {
            k.elternfamilien = liste;
            k.familie = familie;
        }
        let slots = [null, null];
        if (familie) {
            slots = [graf.familien[familie].V, graf.familien[familie].M];
        } else if (person.elternVerborgen) {
            slots = [false, false];
        }
        if (gen === grenze) {
            if (!zustand.offen.has(k.key)) {
                if (slots.some(istXref)) {
                    k.mehr = 'oben';
                }

                return;
            }
            k.offen = true;
            grenze += SCHRITT;
        }
        ['V', 'M'].forEach((seite, i) => {
            if (slots[i] === null || slots[i] === undefined) {
                return;
            }
            const elternteil = neu(`${k.key}.${seite}`, slots[i], -(gen + 1));
            if (elternteil.xref) {
                vorfahren(elternteil, gen + 1, grenze);
            }
        });
    };

    /** Partner (immer) und Kinder unter `k` bis zur Generation `grenze`. */
    const nachkommen = (k, gen, grenze) => {
        const ehen = graf.personen[k.xref].ehen;
        const familie = gewaehlteFamilie(ehen, zustand.ehe[k.key]);
        if (ehen.length >= 2) {
            k.ehen = ehen.map((family, i) => ({ family, label: `Ehe ${i + 1} von ${ehen.length} ⇄` }));
            k.ehe = familie;
        }
        if (!familie) {
            return;
        }
        const { V, M, kinder } = graf.familien[familie];
        const partner = V === k.xref ? M : V;
        if (istXref(partner)) {
            neu(`${k.key}.p`, partner, gen);
        }
        if (gen === grenze) {
            if (!zustand.offen.has(k.key)) {
                if (kinder.some(istXref)) {
                    k.mehr = 'unten';
                }

                return;
            }
            k.offen = true;
            grenze += SCHRITT;
        }
        kinder.forEach((kind, i) => {
            const kindKnoten = neu(`${k.key}.k${i}`, kind, gen + 1);
            if (kindKnoten.xref) {
                nachkommen(kindKnoten, gen + 1, grenze);
            }
        });
    };

    if (!Object.hasOwn(graf.personen, graf.mitte)) {
        return { knoten };
    }
    const mitte = neu('m', graf.mitte, 0);
    vorfahren(mitte, 0, TIEFE_OBEN);
    nachkommen(mitte, 0, TIEFE_UNTEN);

    return { knoten };
}

/**
 * Zustand ohne `key` in `offen` und ohne alle Einträge unterhalb von `key` (Präfix `key + "."`, also an der
 * Segmentgrenze: `m.k1` trifft nicht `m.k10`). `naechstes` beschränkt das auf Schlüssel, deren nächstes Segment passt
 * (an der Mitte: Ehe-Wahl nur Nachkommen-Seite, Eltern-Wahl nur Vorfahren-Seite).
 *
 * @param {Zustand} zustand
 * @param {string} key
 * @param {?RegExp} naechstes
 * @returns {Zustand} neuer Zustand
 */
function ohneAst(zustand, key, naechstes = null) {
    const praefix = `${key}.`;
    const bleibt = (k) => !(k.startsWith(praefix) && (naechstes === null || naechstes.test(k.slice(praefix.length).split('.')[0])));
    const filtere = (wahlen) => Object.fromEntries(Object.entries(wahlen).filter(([k]) => bleibt(k)));

    return {
        offen: new Set([...zustand.offen].filter((k) => k !== key && bleibt(k))),
        ehe: filtere(zustand.ehe),
        eltern: filtere(zustand.eltern),
    };
}

/**
 * „mehr“ an einem Rand: zeigt 2 weitere Generationen über bzw. unter `key`.
 *
 * @param {Zustand} zustand
 * @param {string} key
 * @returns {Zustand} neuer Zustand
 */
export function aufklappen(zustand, key) {
    return { offen: new Set([...zustand.offen, key]), ehe: { ...zustand.ehe }, eltern: { ...zustand.eltern } };
}

/**
 * „weniger“: klappt `key` zu und verwirft alle Aufklappungen und Wahlen darunter.
 *
 * @param {Zustand} zustand
 * @param {string} key
 * @returns {Zustand} neuer Zustand
 */
export function zuklappen(zustand, key) {
    return ohneAst(zustand, key);
}

/**
 * Ehe-Umschalter: wählt `family` an `key`; Aufklappungen und Wahlen unter `key` (Partner, Kinder) verfallen.
 *
 * @param {Zustand} zustand
 * @param {string} key
 * @param {string} family
 * @returns {Zustand} neuer Zustand
 */
export function waehleEhe(zustand, key, family) {
    const neu = ohneAst(zustand, key, /^(p|k\d+)$/);
    neu.ehe[key] = family;

    return neu;
}

/**
 * Eltern-Umschalter: wählt die Elternfamilie `family` an `key`; Aufklappungen und Wahlen über `key` verfallen.
 *
 * @param {Zustand} zustand
 * @param {string} key
 * @param {string} family
 * @returns {Zustand} neuer Zustand
 */
export function waehleEltern(zustand, key, family) {
    const neu = ohneAst(zustand, key, /^[VM]$/);
    neu.eltern[key] = family;

    return neu;
}

/** Rang eines Segments für den Gleichstand: V < M < p < k0 < k1 < … */
const rang = (segment) => ({ V: 0, M: 1, p: 2 })[segment] ?? 3 + Number(segment.slice(1));

/** Kürzerer Schlüssel zuerst, bei gleicher Länge segmentweise nach `rang`. */
function vergleicheSchluessel(a, b) {
    const sa = a.split('.');
    const sb = b.split('.');
    if (sa.length !== sb.length) {
        return sa.length - sb.length;
    }
    for (let i = 1; i < sa.length; i++) {
        const d = rang(sa[i]) - rang(sb[i]);
        if (d !== 0) {
            return d;
        }
    }

    return 0;
}

/**
 * Pfad zu einer Person: Suche über alle Schlüssel (alle Elternfamilien, alle Ehen), kürzester Schlüssel, bei Gleichstand
 * segmentweise kleiner (V < M < p < k0 < k1 < …). Der Zustand enthält die Wahlen abseits der Standardfamilien und die
 * Aufklappungen entlang des Pfads (Ränder 3, 5 … oben bzw. 2, 4 … unten), sodass `baue` die Person an `ziel` zeigt.
 *
 * @param {Graf} graf
 * @param {string} zielXref
 * @returns {?{zustand: Zustand, ziel: string}} `null`, wenn die Person nicht im Graphen ist
 */
export function pfad(graf, zielXref) {
    if (!Object.hasOwn(graf.personen, zielXref) || !Object.hasOwn(graf.personen, graf.mitte)) {
        return null;
    }
    // art: mitte | oben (Vorfahr) | unten (Nachkomme) | partner; wahlen: [art, key, family] abseits des Standards
    let ebene = [{ key: 'm', xref: graf.mitte, art: 'mitte', wahlen: [] }];
    const besucht = new Set();
    while (ebene.length > 0) {
        ebene.sort((a, b) => vergleicheSchluessel(a.key, b.key));
        ebene = ebene.filter((e) => {
            const id = `${e.art}:${e.xref}`;
            const neuBesucht = !besucht.has(id);
            besucht.add(id);

            return neuBesucht;
        });
        const treffer = ebene.find((e) => e.xref === zielXref);
        if (treffer) {
            return pfadErgebnis(treffer);
        }

        const naechste = [];
        for (const e of ebene) {
            const person = graf.personen[e.xref];
            if (e.art === 'mitte' || e.art === 'oben') {
                person.elternfamilien.forEach(({ family }, i) => {
                    const wahlen = i === 0 ? e.wahlen : [...e.wahlen, ['eltern', e.key, family]];
                    for (const seite of ['V', 'M']) {
                        const slot = graf.familien[family][seite];
                        if (istXref(slot)) {
                            naechste.push({ key: `${e.key}.${seite}`, xref: slot, art: 'oben', wahlen });
                        }
                    }
                });
            }
            if (e.art === 'mitte' || e.art === 'unten') {
                person.ehen.forEach((family, i) => {
                    const wahlen = i === 0 ? e.wahlen : [...e.wahlen, ['ehe', e.key, family]];
                    const { V, M, kinder } = graf.familien[family];
                    const partner = V === e.xref ? M : V;
                    if (istXref(partner)) {
                        naechste.push({ key: `${e.key}.p`, xref: partner, art: 'partner', wahlen });
                    }
                    kinder.forEach((kind, j) => {
                        if (istXref(kind)) {
                            naechste.push({ key: `${e.key}.k${j}`, xref: kind, art: 'unten', wahlen });
                        }
                    });
                });
            }
        }
        ebene = naechste;
    }

    return null;
}

/** Zustand für einen gefundenen Pfad: Wahlen übernehmen, Ränder entlang des Pfads aufklappen. */
function pfadErgebnis({ key, art, wahlen }) {
    const zustand = grundzustand();
    for (const [welche, k, family] of wahlen) {
        zustand[welche][k] = family;
    }
    const teile = key.split('.');
    // Generation der Person: Segmente ohne `m`, beim Partner ohne `p`.
    const gen = teile.length - (art === 'partner' ? 2 : 1);
    for (let rand = art === 'oben' ? TIEFE_OBEN : TIEFE_UNTEN; rand < gen; rand += SCHRITT) {
        zustand.offen.add(teile.slice(0, rand + 1).join('.'));
    }

    return { zustand, ziel: key };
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
 * Lage aller Kästen der Sanduhr. Die Mitte steht bei (0, 0); x, y sind Kastenmittelpunkte. Jede Generation hat eine feste
 * Zeile: Vorfahren-Generation g bei y = -g·(hoehe+abstandY), Nachkommen-Generation g bei +g·, beliebig tief und je Ast
 * verschieden tief. Der Partner steht rechts im Abstand abstandPaar.
 * Vorfahren stehen mittig über ihrem Kind (Wurzel: Mitte), Nachkommen mittig unter dem Paar Mitte∞Partner bzw.
 * Kind∞Partner. Nachbarn derselben Reihe halten abstandX, auch über Teilbäume hinweg. Fehlende Knoten belegen keinen
 * Platz, verborgene denselben wie sichtbare.
 *
 * Linien: je Kind mit Eltern im Baum genau eine; `von` ist immer das Kind, `nach` der linke Elternteil des Paars
 * (Vater bzw. die Person vor ihrem Partner) oder der einzige vorhandene. Partner haben keine eigene Linie.
 *
 * @param {{knoten: Array<Knoten>}} baum Ausgabe von `baue`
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
    const nachkomme = (key) => ({
        key,
        breite: hatPartner(key) ? masse.breite + paarAbstand : masse.breite,
        kinder: kinderVon(key, vorhanden).map(nachkomme),
    });
    const unten = teilbaum(nachkomme('m'), { geschwister: masse.abstandX, x: masse.abstandX });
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

/** Sichtbarer Knoten mit XREF? */
const istSichtbar = (k) => k.card?.visible === true && Boolean(k.card.xref);

/** Sichtbare Knoten mit XREF. */
const sichtbare = (knoten) => knoten.filter(istSichtbar);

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
 * Die Familie nach der gewählten in einer Umschalter-Liste eines Knotens (`ehen` bzw. `elternfamilien`), nach der letzten
 * wieder die erste: Ziel des Umschalters; bei `elternfamilien` liefert `label` den Knopftext „⇄ {label}“. Ist die gewählte
 * nicht in der Liste, die erste. `null`, wenn es nichts umzuschalten gibt (leere Liste oder nur die gewählte Familie).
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

/** Zeigen zwei Knoten dieselbe Person (gleiche XREF) bzw. beide ein verborgenes Kästchen? */
function gleicherInhalt(a, b) {
    return istSichtbar(a) ? istSichtbar(b) && a.card.xref === b.card.xref : !istSichtbar(b);
}

/**
 * Paarung alter und neuer Kästen für das Gleiten: über den Schlüssel, wenn er vorher und nachher dieselbe Person zeigt
 * (oder beide Male ein verborgenes Kästchen). Schlüssel, die nach einem Umschalten eine andere Person zeigen, bleiben
 * ungepaart (blenden aus bzw. ein).
 *
 * @param {Array<Knoten>} altKnoten
 * @param {Array<Knoten>} neuKnoten
 * @returns {Map<string, string>} neuKey → altKey
 */
export function paare(altKnoten, neuKnoten) {
    const alt = new Map(altKnoten.map((k) => [k.key, k]));
    const ergebnis = new Map();
    for (const k of neuKnoten) {
        if (alt.has(k.key) && gleicherInhalt(alt.get(k.key), k)) {
            ergebnis.set(k.key, k.key);
        }
    }

    return ergebnis;
}

/**
 * Tab-Reihenfolge: `m`, `m.p`, Vorfahren nach Generation (nah → fern), je Generation von links nach rechts (V vor M),
 * dann Nachkommen tiefen-zuerst je Kind, beliebig tief (`m.k0`, `m.k0.p`, `m.k0.k0`, …, `m.k1`, …).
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

    const absteigen = (key) => {
        for (const kind of kinderVon(key, vorhanden)) {
            folge.push(kind);
            if (vorhanden.has(`${kind}.p`)) {
                folge.push(`${kind}.p`);
            }
            absteigen(kind);
        }
    };
    absteigen('m');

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
