import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { layout, mehrfach, paare, tabFolge } from '../../resources/js/baum-modell.js';

const beispiel = JSON.parse(await readFile(new URL('../fixtures/baum-beispiel.json', import.meta.url), 'utf8')).baum;

const MASSE = { breite: 160, hoehe: 80, abstandX: 20, abstandY: 40, abstandPaar: 10 };
const REIHE = MASSE.hoehe + MASSE.abstandY;

const sichtbar = (key, xref) => ({ key, card: { visible: true, xref, name: 'X', sex: 'U' } });
const verborgen = (key) => ({ key, card: { visible: false } });
const baumAus = (knoten) => ({ knoten });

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

test('layout Grundfall: Lage aller Kästen der Beispieldatei', () => {
    const l = lagen(layout(beispiel, MASSE));
    const erwartet = {
        m: [0, 0], 'm.p': [170, 0],
        'm.V': [-177.5, -REIHE], 'm.M': [177.5, -REIHE],
        'm.V.V': [-267.5, -2 * REIHE], 'm.V.M': [-87.5, -2 * REIHE], 'm.M.V': [92.5, -2 * REIHE], 'm.M.M': [262.5, -2 * REIHE],
        'm.V.V.V': [-267.5, -3 * REIHE], 'm.V.M.V': [-87.5, -3 * REIHE],
        'm.k0': [-180, REIHE], 'm.k1': [0, REIHE], 'm.k1.p': [170, REIHE], 'm.k2': [350, REIHE],
        'm.k1.k0': [-5, 2 * REIHE], 'm.k1.k1': [175, 2 * REIHE],
    };
    assert.equal(l.size, Object.keys(erwartet).length);
    for (const [key, [x, y]] of Object.entries(erwartet)) {
        assert.deepEqual(l.get(key), { x, y }, key);
    }
});

test('layout Grundfall: Kästen in Tab-Reihenfolge, Rahmen umschließt alle Kästen', () => {
    const e = layout(beispiel, MASSE);
    assert.deepEqual(e.kaesten.map((k) => k.key), tabFolge(beispiel.knoten));
    assert.deepEqual(e.rahmen, { links: -347.5, oben: -3 * REIHE - 40, rechts: 430, unten: 2 * REIHE + 40 });
    pruefeAbstaende(e);
});

test('layout Grundfall: Linien Kind → Elternpaar und Paar → Kinder', () => {
    const e = layout(beispiel, MASSE);
    const linie = (von) => e.linien.filter((li) => li.von === von);

    // Jedes Kind mit Eltern hat genau eine Linie; Partner und Wurzelloses haben keine.
    const mitLinie = e.linien.map((li) => li.von).sort();
    assert.deepEqual(mitLinie, ['m', 'm.M', 'm.V', 'm.V.M', 'm.V.V', 'm.k0', 'm.k1', 'm.k1.k0', 'm.k1.k1', 'm.k2'].sort());

    // Mitte → Eltern: von der Oberkante der Mitte hoch in die Lücke zwischen Vater und Mutter, Querstrich zwischen beiden.
    const [mitte] = linie('m');
    assert.equal(mitte.nach, 'm.V');
    // Doppelte und auf gerader Strecke liegende Zwischenpunkte entfallen.
    assert.deepEqual(mitte.punkte, [[0, -40], [0, -REIHE], [-97.5, -REIHE], [97.5, -REIHE]]);

    // Ein einzelner Elternteil: gerade hoch an dessen Unterkante.
    const [vv] = linie('m.V.V');
    assert.equal(vv.nach, 'm.V.V.V');
    assert.deepEqual(vv.punkte, [[-267.5, -2 * REIHE - 40], [-267.5, -3 * REIHE + 40]]);

    // Paar → Kind: Linie endet am Querstrich zwischen Mitte und Partner; nach = linker Elternteil.
    const [k2] = linie('m.k2');
    assert.equal(k2.nach, 'm');
    assert.deepEqual(k2.punkte, [[350, 80], [350, 60], [85, 60], [85, 0], [80, 0], [90, 0]]);

    // Enkel unter dem Paar Kind ∞ Partner.
    const [enkel] = linie('m.k1.k0');
    assert.equal(enkel.nach, 'm.k1');
    assert.deepEqual(enkel.punkte.at(0), [-5, 2 * REIHE - 40]);
    assert.deepEqual(enkel.punkte.slice(-2), [[80, REIHE], [90, REIHE]]);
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
    // Nur ein Elternteil: direkt über dem Kind, fehlende Mutter belegt keinen Platz.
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

test('layout: viele Kinder mit Partnern und Enkeln überlappen nie', () => {
    const knoten = [sichtbar('m', 'I1'), sichtbar('m.p', 'I2')];
    let n = 3;
    for (let i = 0; i < 9; i++) {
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
    // Kinder bleiben in Schlüsselreihenfolge von links nach rechts.
    const l = lagen(e);
    for (let i = 1; i < 9; i++) {
        assert.ok(l.get(`m.k${i}`).x > l.get(`m.k${i - 1}`).x);
    }
    // Rahmen umschließt jeden Kasten.
    for (const k of e.kaesten) {
        assert.ok(k.x - 80 >= e.rahmen.links && k.x + 80 <= e.rahmen.rechts);
        assert.ok(k.y - 40 >= e.rahmen.oben && k.y + 40 <= e.rahmen.unten);
    }
});

test('layout: volle Vorfahren über drei Generationen überlappen nicht, Eltern mittig über dem Kind', () => {
    const knoten = [sichtbar('m', 'I0')];
    let n = 1;
    const ebene = (praefixe) => praefixe.flatMap((p) => [`${p}.V`, `${p}.M`]);
    let reihe = ['m'];
    for (let g = 0; g < 3; g++) {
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

test('mehrfach: sichtbare Knoten mit doppelter XREF, verborgene nie', () => {
    assert.deepEqual(mehrfach(beispiel.knoten), new Set(['m.V.V.V', 'm.V.M.V']));
    assert.deepEqual(mehrfach([verborgen('m.V'), verborgen('m.M'), sichtbar('m', 'I1')]), new Set());
    assert.deepEqual(mehrfach([]), new Set());
});

test('paare: Paarung über XREF, Duplikate nach kürzestem Pfad, Gleichstand lexikografisch, Verborgene nie', () => {
    const alt = [
        sichtbar('m', 'I1'),
        sichtbar('m.V', 'I2'),
        sichtbar('m.V.V.V', 'I7'), sichtbar('m.V.M.V', 'I7'),
        sichtbar('m.M.V', 'I8'), sichtbar('m.M.M.V', 'I8'),
        verborgen('m.M'),
        sichtbar('m.k0', 'I9'),
    ];
    const neu = [
        sichtbar('m', 'I2'),
        sichtbar('m.k0', 'I1'),
        sichtbar('m.V.V', 'I7'), sichtbar('m.M.V', 'I7'),
        sichtbar('m.V', 'I8'),
        verborgen('m.M'),
        sichtbar('m.k1', 'I99'),
    ];
    assert.deepEqual(paare(alt, neu), new Map([
        ['m', 'm.V'],
        ['m.k0', 'm'],
        // Gleichstand neu (zwei Segmente): m.M.V < m.V.V; alt: m.V.M.V < m.V.V.V.
        ['m.M.V', 'm.V.M.V'],
        // Alt kürzester Pfad m.M.V (drei Segmente) statt m.M.M.V.
        ['m.V', 'm.M.V'],
    ]));
    assert.deepEqual(paare([verborgen('m')], [verborgen('m')]), new Map());
});

test('tabFolge: Mitte, Partner, Vorfahren nah → fern links → rechts, Nachkommen tiefen-zuerst', () => {
    assert.deepEqual(tabFolge(beispiel.knoten), [
        'm', 'm.p',
        'm.V', 'm.M',
        'm.V.V', 'm.V.M', 'm.M.V', 'm.M.M',
        'm.V.V.V', 'm.V.M.V',
        'm.k0', 'm.k1', 'm.k1.p', 'm.k1.k0', 'm.k1.k1', 'm.k2',
    ]);
    const zahlen = ['m.k10', 'm.k2', 'm', 'm.k2.k11', 'm.k2.k3', 'm.k2.p', 'm.M.V', 'm.V.M'].map((k) => sichtbar(k, 'I1'));
    assert.deepEqual(tabFolge(zahlen), ['m', 'm.V.M', 'm.M.V', 'm.k2', 'm.k2.p', 'm.k2.k3', 'm.k2.k11', 'm.k10']);
});
