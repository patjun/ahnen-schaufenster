import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    aufklappen,
    baue,
    grundzustand,
    layout,
    mehrfach,
    paare,
    pfad,
    tabFolge,
    waehleEhe,
    waehleEltern,
    zuklappen,
} from '../../resources/js/baum-modell.js';

const graf = JSON.parse(await readFile(new URL('../fixtures/baum-graf.json', import.meta.url), 'utf8')).graf;

const MASSE = { breite: 160, hoehe: 80, abstandX: 20, abstandY: 40, abstandPaar: 10 };
const REIHE = MASSE.hoehe + MASSE.abstandY;

const sichtbar = (key, xref) => ({ key, xref, card: { visible: true, xref, name: 'X', sex: 'U' } });
const verborgen = (key) => ({ key, xref: null, card: { visible: false } });
const baumAus = (knoten) => ({ knoten });

/** Knoten der baue-Ausgabe als Map key → Knoten. */
const nachKey = (baum) => new Map(baum.knoten.map((k) => [k.key, k]));
/** key → xref (null bei verborgenen) */
const belegung = (baum) => Object.fromEntries(baum.knoten.map((k) => [k.key, k.xref]));
/** Schlüssel mit `mehr`, als Objekt key → Richtung. */
const mehrAn = (baum) => Object.fromEntries(baum.knoten.filter((k) => k.mehr).map((k) => [k.key, k.mehr]));
const zustandMit = ({ offen = [], ehe = {}, eltern = {} } = {}) => ({ offen: new Set(offen), ehe, eltern });

/** Kästen als Map key → {x, y}. */
const lagen = (ergebnis) => new Map(ergebnis.kaesten.map((k) => [k.key, { x: k.x, y: k.y }]));

/** Ein Paar im Sinne des Abstands: Person und Partner (K / K.p) oder Vater und Mutter derselben Person (K.V / K.M). */
function istPaar(a, b) {
    const [l, r] = [a, b].sort();
    return r === `${l}.p` || (l.endsWith('.M') && r.endsWith('.V') && l.slice(0, -2) === r.slice(0, -2));
}

/** Prüft je Reihe: Nachbarn halten abstandX ein, Paare abstandPaar. */
function pruefeAbstaende(ergebnis, masse = MASSE) {
    const reihen = new Map();
    for (const k of ergebnis.kaesten) {
        reihen.set(k.y, [...(reihen.get(k.y) ?? []), k]);
    }
    for (const reihe of reihen.values()) {
        reihe.sort((a, b) => a.x - b.x);
        for (let i = 1; i < reihe.length; i++) {
            const luecke = reihe[i].x - reihe[i - 1].x - masse.breite;
            const soll = istPaar(reihe[i].key, reihe[i - 1].key) ? masse.abstandPaar : masse.abstandX;
            assert.ok(luecke >= soll - 1e-9, `${reihe[i - 1].key} / ${reihe[i].key}: Lücke ${luecke} < ${soll}`);
        }
    }
}

// ── Zustand ──────────────────────────────────────────────────────────────────

test('grundzustand: nichts offen, keine Wahlen', () => {
    const z = grundzustand();
    assert.ok(z.offen instanceof Set);
    assert.equal(z.offen.size, 0);
    assert.deepEqual(z.ehe, {});
    assert.deepEqual(z.eltern, {});
    // jedes Mal ein frischer Zustand
    assert.notEqual(grundzustand().offen, z.offen);
});

// ── baue ─────────────────────────────────────────────────────────────────────

test('baue Grundzustand: 3 Generationen hoch, 2 runter, Partner der Nachkommen auch am Rand', () => {
    const baum = baue(graf, grundzustand());
    assert.deepEqual(belegung(baum), {
        m: 'I1',
        'm.V': 'I4', 'm.M': 'I5',
        'm.V.V': 'I6', 'm.V.M': 'I8', 'm.M.V': 'I17', 'm.M.M': 'I18',
        // F11 hat keine Mutter (null) → kein Knoten m.V.M.M; I18 hat keine Elternfamilie → nichts darüber.
        'm.V.V.V': 'I7', 'm.V.V.M': 'I9', 'm.V.M.V': 'I16', 'm.M.V.V': 'I16', 'm.M.V.M': 'I19',
        'm.p': 'I2',
        'm.k0': 'I23', 'm.k1': null, 'm.k2': 'I24',
        'm.k0.p': 'I26',
        'm.k0.k0': 'I28',
        'm.k0.k0.p': 'I30',
    });
    const k = nachKey(baum);
    assert.deepEqual(k.get('m.k1').card, { visible: false });
    assert.equal(k.get('m.V.V.V').card.name, graf.personen.I7.card.name);
    // Ebenen: Vorfahren negativ, Nachkommen positiv, Partner auf der Ebene ihres Nachkommen.
    const ebenen = Object.fromEntries(baum.knoten.map((n) => [n.key, n.ebene]));
    assert.equal(ebenen.m, 0);
    assert.equal(ebenen['m.p'], 0);
    assert.equal(ebenen['m.V'], -1);
    assert.equal(ebenen['m.M.V.M'], -3);
    assert.equal(ebenen['m.k1'], 1);
    assert.equal(ebenen['m.k0.k0.p'], 2);
    assert.equal(Math.min(...Object.values(ebenen)), -3);
    assert.equal(Math.max(...Object.values(ebenen)), 2);
    // nichts offen
    assert.ok(baum.knoten.every((n) => n.offen === undefined));
});

test('baue: mehr nur an Rändern mit sichtbarem Jenseits', () => {
    // Rand oben: I7 (F5 sichtbar) ja; I9, I16, I19 ohne Elternfamilie nein. Rand unten: I28 (F17 mit I31) ja.
    assert.deepEqual(mehrAn(baue(graf, grundzustand())), { 'm.V.V.V': 'oben', 'm.k0.k0': 'unten' });

    // Aufgeklappt: neuer Rand bei Generation 5. I12 (F8 sichtbar) ja; I13 (F10: V und M verborgen) nein;
    // die verborgenen Eltern von I11 (elternVerborgen) nie.
    const offen = baue(graf, zustandMit({ offen: ['m.V.V.V'] }));
    assert.deepEqual(mehrAn(offen), { 'm.V.V.V.V.V': 'oben', 'm.k0.k0': 'unten' });

    // Adoptiveltern der Mitte: I20 mit elternVerborgen, Mutter verborgen → zwei verborgene Kästchen, nirgends mehr oben.
    const adoptiv = baue(graf, zustandMit({ eltern: { m: 'F9' } }));
    assert.deepEqual(Object.fromEntries(Object.entries(belegung(adoptiv)).filter(([key]) => /^m\.[VM]/.test(key))), {
        'm.V': 'I20', 'm.M': null, 'm.V.V': null, 'm.V.M': null,
    });
    assert.deepEqual(mehrAn(adoptiv), { 'm.k0.k0': 'unten' });
});

test('baue: Umschalter an Mitte, Vorfahren (≥ 2 Elternfamilien) und Nachkommen (≥ 2 Ehen)', () => {
    const k = nachKey(baue(graf, grundzustand()));
    assert.deepEqual(k.get('m').ehen, [{ family: 'F1', label: 'Ehe 1 von 2 ⇄' }, { family: 'F7', label: 'Ehe 2 von 2 ⇄' }]);
    assert.equal(k.get('m').ehe, 'F1');
    assert.deepEqual(k.get('m').elternfamilien, graf.personen.I1.elternfamilien);
    assert.equal(k.get('m').familie, 'F2');
    assert.deepEqual(k.get('m.V').elternfamilien, graf.personen.I4.elternfamilien);
    assert.equal(k.get('m.V').familie, 'F3');
    assert.deepEqual(k.get('m.k0').ehen, [{ family: 'F15', label: 'Ehe 1 von 2 ⇄' }, { family: 'F16', label: 'Ehe 2 von 2 ⇄' }]);
    assert.equal(k.get('m.k0').ehe, 'F15');
    // eine Ehe bzw. eine Elternfamilie: kein Umschalter
    for (const key of ['m.k0.k0', 'm.M', 'm.p', 'm.k1', 'm.k0.p']) {
        assert.equal(k.get(key).ehen, undefined, key);
        assert.equal(k.get(key).elternfamilien, undefined, key);
    }

    // gewählte Ehe/Elternfamilie aus dem Zustand; unbekannte Wahl → Standard
    const gewaehlt = nachKey(baue(graf, zustandMit({ ehe: { m: 'F7', 'm.k2': 'F99' }, eltern: { 'm.V': 'F12' } })));
    assert.equal(gewaehlt.get('m').ehe, 'F7');
    assert.equal(gewaehlt.get('m.p').xref, 'I3');
    assert.equal(gewaehlt.get('m.k0').xref, 'I25');
    assert.equal(gewaehlt.has('m.k1'), false);
    assert.equal(gewaehlt.get('m.V').familie, 'F12');
    assert.equal(gewaehlt.get('m.V.V').xref, 'I21');
    assert.equal(gewaehlt.get('m.V.M').xref, 'I22');
    assert.equal(gewaehlt.has('m.V.V.V'), false);
    assert.deepEqual(mehrAn(baue(graf, zustandMit({ eltern: { m: 'F99' } }))), mehrAn(baue(graf, grundzustand())));
});

test('baue: Rand-Nachkomme mit zwei Ehen zeigt Partner und Umschalter, „mehr“ nur bei sichtbarem Kind (D16)', () => {
    const person = (xref, ehen = []) => ({
        card: { visible: true, xref, name: 'X', sex: 'U', imBaum: true }, elternfamilien: [], elternVerborgen: false, ehen,
    });
    const g = {
        mitte: 'I1',
        personen: {
            I1: person('I1', ['F1']), I2: person('I2'), I3: person('I3', ['F2']), I4: person('I4'),
            I5: person('I5', ['F4', 'F5', 'F6']), I8: person('I8'), I9: person('I9'), I10: person('I10'), I11: person('I11'),
        },
        familien: {
            F1: { V: 'I1', M: 'I2', kinder: ['I3'] },
            F2: { V: 'I3', M: 'I4', kinder: ['I5'] },
            F4: { V: 'I5', M: 'I8', kinder: ['I9'] },
            F5: { V: 'I5', M: 'I10', kinder: [false] },
            F6: { V: 'I5', M: 'I11', kinder: [] },
        },
    };
    // I5 steht als Enkel (m.k0.k0) am unteren Rand.
    const grund = baue(g, grundzustand());
    assert.equal(belegung(grund)['m.k0.k0'], 'I5');
    assert.equal(belegung(grund)['m.k0.k0.p'], 'I8', 'Partner der ersten Ehe schon am Rand');
    assert.deepEqual(nachKey(grund).get('m.k0.k0').ehen.map((e) => e.label), ['Ehe 1 von 3 ⇄', 'Ehe 2 von 3 ⇄', 'Ehe 3 von 3 ⇄']);
    assert.deepEqual(mehrAn(grund), { 'm.k0.k0': 'unten' });

    // Zweite Ehe: Partnerin da, das einzige Kind ist verborgen → kein „mehr“; dritte Ehe ohne Kinder ebenso.
    for (const [ehe, partner] of [['F5', 'I10'], ['F6', 'I11']]) {
        const baum = baue(g, zustandMit({ ehe: { 'm.k0.k0': ehe } }));
        assert.equal(belegung(baum)['m.k0.k0.p'], partner, `${ehe}: Partner am Rand`);
        assert.deepEqual(mehrAn(baum), {}, `${ehe}: nichts Sichtbares darunter`);
        assert.equal(nachKey(baum).get('m.k0.k0').ehe, ehe);
        assert.equal(nachKey(baum).get('m.k0.k0').ehen.length, 3, `${ehe}: Umschalter bleibt`);
    }
});

test('baue: zweite Ehe eines Nachkommen – verborgener Partner ohne Kasten, verborgenes Kind als Kästchen', () => {
    const baum = baue(graf, zustandMit({ ehe: { 'm.k0': 'F16' } }));
    const b = belegung(baum);
    assert.equal('m.k0.p' in b, false);
    assert.equal(b['m.k0.k0'], null);
    assert.equal(b['m.k0.k1'], 'I29');
    assert.equal(nachKey(baum).get('m.k0').ehe, 'F16');
    assert.deepEqual(mehrAn(baum), { 'm.V.V.V': 'oben' });
});

test('aufklappen: +2 Generationen an genau einem Ast, offen markiert, unveränderlich', () => {
    const vorher = grundzustand();
    const z = aufklappen(vorher, 'm.V.V.V');
    assert.equal(vorher.offen.size, 0);
    assert.deepEqual([...z.offen], ['m.V.V.V']);

    const grund = belegung(baue(graf, vorher));
    const baum = baue(graf, z);
    const neu = Object.fromEntries(Object.entries(belegung(baum)).filter(([key]) => !(key in grund)));
    assert.deepEqual(neu, {
        'm.V.V.V.V': 'I10', 'm.V.V.V.M': 'I11',
        'm.V.V.V.V.V': 'I12', 'm.V.V.V.V.M': 'I13',
        'm.V.V.V.M.V': null, 'm.V.V.V.M.M': null,
    });
    assert.equal(Math.min(...baum.knoten.map((n) => n.ebene)), -5);
    const k = nachKey(baum);
    assert.equal(k.get('m.V.V.V').offen, true);
    assert.equal(k.get('m.V.V.V').mehr, undefined);

    // unten: Urenkel unter dem aufgeklappten Enkel, Partner bleibt
    const unten = baue(graf, aufklappen(vorher, 'm.k0.k0'));
    const ku = nachKey(unten);
    assert.equal(ku.get('m.k0.k0.k0').xref, 'I31');
    assert.equal(ku.get('m.k0.k0.k0').ebene, 3);
    assert.equal(ku.get('m.k0.k0').offen, true);
    assert.equal(ku.get('m.k0.k0.k0').mehr, undefined);

    // weiter aufklappen am neuen Rand: Generation 6 und 7 (die Fixture endet bei 6)
    const tiefer = baue(graf, aufklappen(z, 'm.V.V.V.V.V'));
    assert.equal(belegung(tiefer)['m.V.V.V.V.V.V'], 'I14');
    assert.equal(belegung(tiefer)['m.V.V.V.V.V.M'], 'I15');
    assert.equal(Math.min(...tiefer.knoten.map((n) => n.ebene)), -6);
});

test('zuklappen: entfernt den Schlüssel und alles darunter, Segmentgrenze beachtet (m.k1 vs m.k10)', () => {
    const z = zustandMit({
        offen: ['m.k1', 'm.k1.k0', 'm.k10', 'm.k10.k2', 'm.V.V.V'],
        ehe: { 'm.k1': 'F1', 'm.k1.k0': 'F2', 'm.k10': 'F3', 'm.k10.k0': 'F4' },
        eltern: { 'm.k1.x': 'F5', 'm.V': 'F6' },
    });
    const neu = zuklappen(z, 'm.k1');
    assert.deepEqual([...neu.offen].sort(), ['m.V.V.V', 'm.k10', 'm.k10.k2']);
    assert.deepEqual(neu.ehe, { 'm.k1': 'F1', 'm.k10': 'F3', 'm.k10.k0': 'F4' });
    assert.deepEqual(neu.eltern, { 'm.V': 'F6' });
    // unveränderlich
    assert.equal(z.offen.size, 5);
    assert.equal(z.ehe['m.k1.k0'], 'F2');

    // aufklappen → zuklappen → aufklappen zeigt wieder genau dasselbe
    const einmal = aufklappen(aufklappen(grundzustand(), 'm.V.V.V'), 'm.V.V.V.V.V');
    const wieder = aufklappen(zuklappen(einmal, 'm.V.V.V'), 'm.V.V.V');
    assert.deepEqual(belegung(baue(graf, wieder)), belegung(baue(graf, aufklappen(grundzustand(), 'm.V.V.V'))));
});

test('waehleEhe / waehleEltern: setzen die Wahl, Aufklappungen im Ast verfallen, andere Äste bleiben', () => {
    const z = zustandMit({
        offen: ['m.k0.k0', 'm.V.V.V', 'm.k10'],
        ehe: { 'm.k0.k0': 'F17' },
        eltern: { 'm.V.V.V.V': 'F6' },
    });

    const ehe = waehleEhe(z, 'm.k0', 'F16');
    assert.deepEqual([...ehe.offen].sort(), ['m.V.V.V', 'm.k10']);
    assert.deepEqual(ehe.ehe, { 'm.k0': 'F16' });
    assert.deepEqual(ehe.eltern, { 'm.V.V.V.V': 'F6' });
    assert.equal(z.ehe['m.k0'], undefined);

    const eltern = waehleEltern(z, 'm.V', 'F12');
    assert.deepEqual([...eltern.offen].sort(), ['m.k0.k0', 'm.k10']);
    assert.deepEqual(eltern.eltern, { 'm.V': 'F12' });
    assert.deepEqual(eltern.ehe, { 'm.k0.k0': 'F17' });

    // An der Mitte: die Ehe-Wahl verwirft nur die Nachkommen-Seite, die Eltern-Wahl nur die Vorfahren-Seite.
    const mitteEhe = waehleEhe(z, 'm', 'F7');
    assert.deepEqual([...mitteEhe.offen], ['m.V.V.V']);
    assert.deepEqual(mitteEhe.ehe, { m: 'F7' });
    assert.deepEqual(mitteEhe.eltern, { 'm.V.V.V.V': 'F6' });
    const mitteEltern = waehleEltern(z, 'm', 'F9');
    assert.deepEqual([...mitteEltern.offen].sort(), ['m.k0.k0', 'm.k10']);
    assert.deepEqual(mitteEltern.eltern, { m: 'F9' });
    assert.deepEqual(mitteEltern.ehe, { 'm.k0.k0': 'F17' });

    // ein aufgeklappter Rand, an dem umgeschaltet wird, klappt selbst zu
    const rand = waehleEltern(zustandMit({ offen: ['m.V.V.V'] }), 'm.V.V.V', 'F5');
    assert.equal(rand.offen.has('m.V.V.V'), false);
});

// ── pfad ─────────────────────────────────────────────────────────────────────

test('pfad: Mitte, Standardwege, unbekannt → null', () => {
    assert.deepEqual(pfad(graf, 'I1'), { zustand: grundzustand(), ziel: 'm' });
    assert.deepEqual(pfad(graf, 'I8'), { zustand: grundzustand(), ziel: 'm.V.M' });
    assert.deepEqual(pfad(graf, 'I30'), { zustand: grundzustand(), ziel: 'm.k0.k0.p' });
    assert.equal(pfad(graf, 'I999'), null);
    assert.equal(pfad(graf, '?'), null);
    assert.equal(pfad(graf, ''), null);
});

test('pfad: über die Adoptivfamilie setzt die Eltern-Wahl', () => {
    assert.deepEqual(pfad(graf, 'I20'), { zustand: zustandMit({ eltern: { m: 'F9' } }), ziel: 'm.V' });
    assert.deepEqual(pfad(graf, 'I22'), { zustand: zustandMit({ eltern: { 'm.V': 'F12' } }), ziel: 'm.V.M' });
});

test('pfad: über die 2. Ehe setzt die Ehe-Wahl', () => {
    assert.deepEqual(pfad(graf, 'I3'), { zustand: zustandMit({ ehe: { m: 'F7' } }), ziel: 'm.p' });
    assert.deepEqual(pfad(graf, 'I25'), { zustand: zustandMit({ ehe: { m: 'F7' } }), ziel: 'm.k0' });
    assert.deepEqual(pfad(graf, 'I29'), { zustand: zustandMit({ ehe: { 'm.k0': 'F16' } }), ziel: 'm.k0.k1' });
});

test('pfad: Ahnenschwund – gleich lang, segmentweise V vor M', () => {
    // I16 ist m.V.M.V und m.M.V.V
    assert.deepEqual(pfad(graf, 'I16'), { zustand: grundzustand(), ziel: 'm.V.M.V' });
});

test('pfad: Gleichstand segmentweise – p vor k0, numerisch k2 vor k10', () => {
    const karte = (xref) => ({ visible: true, xref, name: 'X', sex: 'U', imBaum: true });
    const person = (xref, ehen = []) => ({ card: karte(xref), elternfamilien: [], elternVerborgen: false, ehen });
    // I9 ist Partner (m.p) und erstes Kind (m.k0) derselben Ehe: gleich lang, p kommt vor k0.
    const partnerVorKind = {
        mitte: 'I1',
        personen: { I1: person('I1', ['F1']), I9: person('I9') },
        familien: { F1: { V: 'I1', M: 'I9', kinder: ['I9'] } },
    };
    assert.deepEqual(pfad(partnerVorKind, 'I9'), { zustand: grundzustand(), ziel: 'm.p' });

    // I9 steht als drittes (k2) und als elftes Kind (k10): numerisch k2 < k10, nicht textlich.
    const kinder = Array.from({ length: 11 }, (_, i) => (i === 2 || i === 10 ? 'I9' : false));
    const zahlen = {
        mitte: 'I1',
        personen: { I1: person('I1', ['F1']), I9: person('I9') },
        familien: { F1: { V: 'I1', M: null, kinder } },
    };
    assert.deepEqual(pfad(zahlen, 'I9'), { zustand: grundzustand(), ziel: 'm.k2' });
});

test('pfad: jenseits der Ränder werden 3, 5 … oben bzw. 2, 4 … unten aufgeklappt', () => {
    assert.deepEqual(pfad(graf, 'I10'), { zustand: zustandMit({ offen: ['m.V.V.V'] }), ziel: 'm.V.V.V.V' });
    assert.deepEqual(pfad(graf, 'I12'), { zustand: zustandMit({ offen: ['m.V.V.V'] }), ziel: 'm.V.V.V.V.V' });
    assert.deepEqual(pfad(graf, 'I15'), {
        zustand: zustandMit({ offen: ['m.V.V.V', 'm.V.V.V.V.V'] }),
        ziel: 'm.V.V.V.V.V.M',
    });
    assert.deepEqual(pfad(graf, 'I31'), { zustand: zustandMit({ offen: ['m.k0.k0'] }), ziel: 'm.k0.k0.k0' });
});

test('pfad: jede Person des Graphen steht nach baue am Zielschlüssel', () => {
    for (const xref of Object.keys(graf.personen)) {
        const treffer = pfad(graf, xref);
        assert.ok(treffer, xref);
        const knoten = nachKey(baue(graf, treffer.zustand)).get(treffer.ziel);
        assert.equal(knoten?.xref, xref, `${xref} an ${treffer.ziel}`);
    }
});

// ── mehrfach, paare, tabFolge ─────────────────────────────────────────────────

test('mehrfach: sichtbare Knoten mit doppelter XREF, verborgene nie', () => {
    assert.deepEqual(mehrfach(baue(graf, grundzustand()).knoten), new Set(['m.V.M.V', 'm.M.V.V']));
    assert.deepEqual(mehrfach([verborgen('m.V'), verborgen('m.M'), sichtbar('m', 'I1')]), new Set());
    assert.deepEqual(mehrfach([]), new Set());
});

test('paare: gleicher Schlüssel mit derselben Person (oder verborgen) gleitet, andere nicht', () => {
    const alt = baue(graf, grundzustand()).knoten;
    const neu = baue(graf, waehleEhe(grundzustand(), 'm', 'F7')).knoten;
    const p = paare(alt, neu);
    // Vorfahren und Mitte bleiben gepaart, Schlüssel für Schlüssel
    for (const key of ['m', 'm.V', 'm.M.V.M', 'm.V.M.V', 'm.M.V.V']) {
        assert.equal(p.get(key), key, key);
    }
    // Partner und Kind wechseln die Person → ungepaart
    assert.equal(p.has('m.p'), false);
    assert.equal(p.has('m.k0'), false);
    assert.ok([...p].every(([n, a]) => n === a));

    assert.deepEqual(paare([verborgen('m.k1')], [verborgen('m.k1')]), new Map([['m.k1', 'm.k1']]));
    assert.deepEqual(paare([verborgen('m.k1')], [sichtbar('m.k1', 'I5')]), new Map());
    assert.deepEqual(paare([sichtbar('m.V', 'I2')], [sichtbar('m.M', 'I2')]), new Map());
});

test('tabFolge: Mitte, Partner, Vorfahren nah → fern links → rechts, Nachkommen tiefen-zuerst beliebig tief', () => {
    assert.deepEqual(tabFolge(baue(graf, aufklappen(grundzustand(), 'm.k0.k0')).knoten), [
        'm', 'm.p',
        'm.V', 'm.M',
        'm.V.V', 'm.V.M', 'm.M.V', 'm.M.M',
        'm.V.V.V', 'm.V.V.M', 'm.V.M.V', 'm.M.V.V', 'm.M.V.M',
        'm.k0', 'm.k0.p', 'm.k0.k0', 'm.k0.k0.p', 'm.k0.k0.k0', 'm.k1', 'm.k2',
    ]);
    const zahlen = ['m.k10', 'm.k2', 'm', 'm.k2.k11', 'm.k2.k3', 'm.k2.p', 'm.M.V', 'm.V.M', 'm.k2.k3.k0.k1', 'm.k2.k3.k0']
        .map((k) => sichtbar(k, 'I1'));
    assert.deepEqual(tabFolge(zahlen),
        ['m', 'm.V.M', 'm.M.V', 'm.k2', 'm.k2.p', 'm.k2.k3', 'm.k2.k3.k0', 'm.k2.k3.k0.k1', 'm.k2.k11', 'm.k10']);
});

// ── layout ───────────────────────────────────────────────────────────────────

test('layout auf baue: Mitte bei (0,0), eine feste Zeile je Generation, Kästen in Tab-Reihenfolge', () => {
    for (const zustand of [grundzustand(), zustandMit({ offen: ['m.V.V.V', 'm.V.V.V.V.V', 'm.k0.k0'] })]) {
        const baum = baue(graf, zustand);
        const e = layout(baum, MASSE);
        const l = lagen(e);
        assert.deepEqual(l.get('m'), { x: 0, y: 0 });
        for (const n of baum.knoten) {
            assert.equal(l.get(n.key).y, n.ebene * REIHE, n.key);
        }
        assert.deepEqual(e.kaesten.map((k) => k.key), tabFolge(baum.knoten));
        pruefeAbstaende(e);
    }
});

test('layout: Aufklappen verschiebt keine Zeile, die Mitte bleibt bei (0,0)', () => {
    const vorher = lagen(layout(baue(graf, grundzustand()), MASSE));
    const nachher = lagen(layout(baue(graf, aufklappen(grundzustand(), 'm.V.V.V')), MASSE));
    assert.deepEqual(nachher.get('m'), { x: 0, y: 0 });
    for (const [key, { y }] of vorher) {
        assert.equal(nachher.get(key).y, y, key);
    }
});

test('layout: ungleich tiefe Äste unten (Urenkel und tiefer) überlappen nicht', () => {
    const knoten = [sichtbar('m', 'I1'), sichtbar('m.p', 'I2')];
    let n = 3;
    // m.k0: tiefer Ast bis Generation 5, m.k1: breit, aber flach, m.k2: mittel
    let key = 'm.k0';
    for (let g = 1; g <= 5; g++) {
        knoten.push(sichtbar(key, `I${n++}`), sichtbar(`${key}.p`, `I${n++}`));
        for (let j = 1; j < 3; j++) {
            knoten.push(sichtbar(`${key}.k${j}`, `I${n++}`));
        }
        key = `${key}.k0`;
    }
    for (let j = 0; j < 4; j++) {
        knoten.push(sichtbar(`m.k1.k${j}`, `I${n++}`));
    }
    knoten.push(sichtbar('m.k1', `I${n++}`), sichtbar('m.k2', `I${n++}`), sichtbar('m.k2.k0', `I${n++}`),
        sichtbar('m.k2.k0.k0', `I${n++}`), sichtbar('m.k2.k0.k0.p', `I${n++}`));
    const e = layout(baumAus(knoten), MASSE);
    assert.equal(e.kaesten.length, knoten.length);
    const l = lagen(e);
    assert.equal(l.get('m.k0.k0.k0.k0.k0').y, 5 * REIHE);
    assert.equal(l.get('m.k2.k0.k0.p').y, 3 * REIHE);
    pruefeAbstaende(e);
    // Linie vom tiefsten Kind zu seinem Paar
    assert.ok(e.linien.some((li) => li.von === 'm.k0.k0.k0.k0.k0' && li.nach === 'm.k0.k0.k0.k0'));
});

test('layout: viele Kinder mit Partnern und Enkeln überlappen nie, Rahmen umschließt alle Kästen', () => {
    const knoten = [sichtbar('m', 'I1'), sichtbar('m.p', 'I2')];
    let n = 3;
    for (let i = 0; i < 9; i++) {
        // jedes vierte Kind ist verborgen (Kästchen ohne Partner und ohne Kinder)
        knoten.push(i % 4 === 3 ? verborgen(`m.k${i}`) : sichtbar(`m.k${i}`, `I${n++}`));
        if (i % 2 === 0) {
            knoten.push(sichtbar(`m.k${i}.p`, `I${n++}`));
        }
        for (let j = 0; j < (i % 3) * 2; j++) {
            if (i % 4 !== 3) {
                knoten.push(sichtbar(`m.k${i}.k${j}`, `I${n++}`));
            }
        }
    }
    const e = layout(baumAus(knoten), MASSE);
    assert.equal(e.kaesten.length, knoten.length);
    pruefeAbstaende(e);
    // Geschwister bleiben in Schlüsselreihenfolge von links nach rechts, auch das verborgene (k3, k7).
    const l = lagen(e);
    for (let i = 1; i < 9; i++) {
        assert.ok(l.get(`m.k${i}`).x > l.get(`m.k${i - 1}`).x, `m.k${i} rechts von m.k${i - 1}`);
    }
    // Rahmen umschließt jeden Kasten.
    for (const k of e.kaesten) {
        assert.ok(k.x - MASSE.breite / 2 >= e.rahmen.links && k.x + MASSE.breite / 2 <= e.rahmen.rechts, k.key);
        assert.ok(k.y - MASSE.hoehe / 2 >= e.rahmen.oben && k.y + MASSE.hoehe / 2 <= e.rahmen.unten, k.key);
    }
});

test('layout: Kind mit Partner als Paar-Einheit, Enkel mittig unter dem Paar', () => {
    const e = layout(baumAus([
        sichtbar('m', 'I1'),
        sichtbar('m.k0', 'I2'), sichtbar('m.k0.p', 'I3'),
        sichtbar('m.k0.k0', 'I4'), sichtbar('m.k0.k1', 'I5'), sichtbar('m.k0.k2', 'I6'),
    ]), MASSE);
    const l = lagen(e);
    const kind = l.get('m.k0');
    const partner = l.get('m.k0.p');
    assert.equal(partner.x - kind.x, MASSE.breite + MASSE.abstandPaar);
    assert.equal(partner.y, kind.y);
    const paarMitte = (kind.x + partner.x) / 2;
    // Ohne Partner der Mitte: Nachkommen mittig unter der Mitte.
    assert.equal(paarMitte, 0);
    const enkel = ['m.k0.k0', 'm.k0.k1', 'm.k0.k2'].map((k) => l.get(k).x);
    assert.equal((enkel[0] + enkel[2]) / 2, paarMitte);
    assert.equal(l.get('m.k0.k1').x, paarMitte);
    assert.ok(enkel.every((x, i) => i === 0 || x > enkel[i - 1]));
    pruefeAbstaende(e);
});

test('layout: Linien Kind → Elternpaar und Paar → Kinder', () => {
    const e = layout(baumAus([
        sichtbar('m', 'I1'), sichtbar('m.p', 'I2'), sichtbar('m.V', 'I3'), sichtbar('m.M', 'I4'), sichtbar('m.V.V', 'I5'),
        sichtbar('m.k0', 'I6'), sichtbar('m.k1', 'I7'),
    ]), MASSE);
    const linie = (von) => e.linien.filter((li) => li.von === von);
    assert.deepEqual(e.linien.map((li) => li.von).sort(), ['m', 'm.V', 'm.k0', 'm.k1']);

    // Mitte → Eltern: von der Oberkante der Mitte hoch in die Lücke zwischen Vater und Mutter, Querstrich zwischen beiden.
    const [mitte] = linie('m');
    assert.equal(mitte.nach, 'm.V');
    assert.deepEqual(mitte.punkte, [[0, -40], [0, -REIHE], [-5, -REIHE], [5, -REIHE]]);

    // Ein einzelner Elternteil: gerade hoch an dessen Unterkante.
    const [vv] = linie('m.V');
    assert.equal(vv.nach, 'm.V.V');
    assert.deepEqual(vv.punkte, [[-85, -REIHE - 40], [-85, -2 * REIHE + 40]]);

    // Paar → Kind: Linie endet am Querstrich zwischen Mitte und Partner; nach = linker Elternteil.
    const [k1] = linie('m.k1');
    assert.equal(k1.nach, 'm');
    assert.deepEqual(k1.punkte.slice(-2), [[80, 0], [90, 0]]);
});

test('layout: leere Hälften – nur die Mitte, ohne Eltern, ohne Kinder', () => {
    const allein = layout(baumAus([sichtbar('m', 'I1')]), MASSE);
    assert.deepEqual(allein.kaesten, [{ key: 'm', x: 0, y: 0 }]);
    assert.deepEqual(allein.linien, []);
    assert.deepEqual(allein.rahmen, { links: -80, oben: -40, rechts: 80, unten: 40 });

    const ohneEltern = layout(baumAus([sichtbar('m', 'I1'), sichtbar('m.p', 'I2'), sichtbar('m.k0', 'I3')]), MASSE);
    assert.ok(ohneEltern.kaesten.every((k) => k.y >= 0));
    assert.equal(ohneEltern.rahmen.oben, -40);
    assert.deepEqual(lagen(ohneEltern).get('m.k0'), { x: 85, y: REIHE });

    const ohneKinder = layout(baumAus([sichtbar('m', 'I1'), sichtbar('m.V', 'I2')]), MASSE);
    assert.ok(ohneKinder.kaesten.every((k) => k.y <= 0));
    assert.equal(ohneKinder.rahmen.unten, 40);
    assert.deepEqual(lagen(ohneKinder).get('m.V'), { x: 0, y: -REIHE });
    assert.equal(ohneKinder.rahmen.rechts, 80);
});

test('layout: zwei verborgene Eltern belegen Platz wie sichtbare', () => {
    const mitVerborgenen = layout(baumAus([sichtbar('m', 'I1'), verborgen('m.V'), verborgen('m.M')]), MASSE);
    const mitSichtbaren = layout(baumAus([sichtbar('m', 'I1'), sichtbar('m.V', 'I2'), sichtbar('m.M', 'I3')]), MASSE);
    assert.deepEqual(mitVerborgenen, mitSichtbaren);
    const l = lagen(mitVerborgenen);
    assert.deepEqual(l.get('m.V'), { x: -85, y: -REIHE });
    assert.deepEqual(l.get('m.M'), { x: 85, y: -REIHE });
});

test('layout: volle Vorfahren über fünf Generationen überlappen nicht, Eltern mittig über dem Kind', () => {
    const knoten = [sichtbar('m', 'I0')];
    let n = 1;
    const ebene = (praefixe) => praefixe.flatMap((p) => [`${p}.V`, `${p}.M`]);
    let reihe = ['m'];
    for (let g = 0; g < 5; g++) {
        reihe = ebene(reihe);
        reihe.forEach((key) => knoten.push(sichtbar(key, `I${n++}`)));
    }
    const e = layout(baumAus(knoten), MASSE);
    pruefeAbstaende(e);
    const l = lagen(e);
    for (const { key } of knoten) {
        if (l.has(`${key}.V`)) {
            assert.equal((l.get(`${key}.V`).x + l.get(`${key}.M`).x) / 2, l.get(key).x, key);
        }
    }
    assert.equal(l.get('m').x, 0);
});
