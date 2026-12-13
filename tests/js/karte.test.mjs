// Scheiben eines Fensters (resources/js/karte.js, panes()): zuerst das Elternpaar, dann weitere Ehen von Vater und Mutter.
// Die Funktion wurde in 0.3.0 aus street.js nach karte.js verschoben; die Straße rechts hängt daran.
//
// Value: protects=panes() liefert zuerst das Elternpaar ohne Titel, dann die weiteren Ehen des Vaters, dann die der Mutter,
//   je mit Titel "Weitere Ehe von <Rufname>" (ohne Namen "ihm"/"ihr"), richtiger Seite des Partners und der Hochzeit;
//   fails_when=Reihenfolge, Seite (links/rechts), Titel oder Hochzeit einer weiteren Ehe beim Verschieben verrutscht;
//   why_new=kein Test erreichte panes(): der Stil-Schnappschuss zeigt nur die erste Scheibe, die Smoke-Tests nur die API;
//   seam=none; no_claim=Darstellung der Scheiben und Blättern (Browser; dom.js wird hier nicht ausgeführt)
import { registerHooks } from 'node:module';
import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';

// karte.js importiert wie im Browser über die Import-Map ('schaufenster/…'); in Node löst ein Hook im Test diese Namen auf.
// Kein Eingriff in den Produktionscode.
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith('schaufenster/')) {
            return nextResolve(new URL(`../../resources/js/${specifier.slice('schaufenster/'.length)}`, import.meta.url).href, context);
        }

        return nextResolve(specifier, context);
    },
});

const { panes } = await import('../../resources/js/karte.js');

const person = (xref, name, sex) => ({ xref, visible: true, name, sex });
const vater = person('V', 'Hans /Muster/', 'M');
const mutter = person('M', 'Anna /Muster/', 'F');
const ehe = (jahr) => ({ date: `${jahr}`, place: null });

nodeTest('nur das Elternpaar: eine Scheibe ohne Titel, Vater links, Mutter rechts, Hochzeit durchgereicht', () => {
    const result = panes({ father: vater, mother: mutter, marriage: ehe(1960) });

    assert.equal(result.length, 1);
    assert.deepEqual(result[0], { left: vater, right: mutter, marriage: ehe(1960), caption: '' });
});

nodeTest('weitere Ehen des Vaters: Vater bleibt links, die neue Partnerin rechts, Titel mit Rufname des Vaters', () => {
    const stief = person('S', 'Eva /Beispiel/', 'F');
    const result = panes({ father: vater, mother: mutter, marriage: ehe(1960), fatherOtherMarriages: [{ spouse: stief, marriage: ehe(1975) }] });

    assert.equal(result.length, 2);
    assert.deepEqual(result[1], { left: vater, right: stief, marriage: ehe(1975), caption: 'Weitere Ehe von Hans' });
});

nodeTest('weitere Ehen der Mutter: der neue Partner links, die Mutter bleibt rechts, Titel mit Rufname der Mutter', () => {
    const stiefvater = person('T', 'Paul /Beispiel/', 'M');
    const result = panes({ father: vater, mother: mutter, marriage: ehe(1960), motherOtherMarriages: [{ spouse: stiefvater, marriage: ehe(1980) }] });

    assert.equal(result.length, 2);
    assert.deepEqual(result[1], { left: stiefvater, right: mutter, marriage: ehe(1980), caption: 'Weitere Ehe von Anna' });
});

nodeTest('Reihenfolge: Elternpaar, dann alle weiteren Ehen des Vaters, dann alle der Mutter, je in Eingabereihenfolge', () => {
    const f1 = person('F1', 'A /X/', 'F');
    const f2 = person('F2', 'B /X/', 'F');
    const m1 = person('M1', 'C /X/', 'M');
    const m2 = person('M2', 'D /X/', 'M');
    const result = panes({
        father: vater,
        mother: mutter,
        marriage: null,
        motherOtherMarriages: [{ spouse: m1, marriage: null }, { spouse: m2, marriage: null }],
        fatherOtherMarriages: [{ spouse: f1, marriage: null }, { spouse: f2, marriage: null }],
    });

    assert.deepEqual(result.map((pane) => [pane.left.xref, pane.right.xref]), [['V', 'M'], ['V', 'F1'], ['V', 'F2'], ['M1', 'M'], ['M2', 'M']]);
});

nodeTest('Titel ohne sichtbaren Namen: "ihm" beim Vater, "ihr" bei der Mutter; fehlende oder verborgene Elternteile brechen nichts', () => {
    const verborgen = { visible: false };
    const result = panes({
        father: verborgen,
        mother: undefined,
        marriage: null,
        fatherOtherMarriages: [{ spouse: mutter, marriage: null }],
        motherOtherMarriages: [{ spouse: vater, marriage: null }],
    });

    assert.equal(result[1].caption, 'Weitere Ehe von ihm');
    assert.equal(result[2].caption, 'Weitere Ehe von ihr');
    assert.equal(result[2].right, undefined);
});

// „Im Baum zeigen“ (imBaumAdresse): der Verweis nur an Personen, die im Baum vorkommen.
//
// Value: protects=imBaumAdresse() liefert nur für sichtbare Karten mit imBaum und bekannter Baum-Adresse eine Adresse, mit
//   person=<XREF> (nicht mehr mitte=); fails_when=der Verweis erscheint an Personen außerhalb des Baums (Geschwister von
//   Vorfahren, Stiefeltern), an verborgenen Karten oder ohne Baum-Adresse, oder die Adresse nutzt wieder mitte=;
//   why_new=karte.js bekam imBaum erst mit U2; seam=none; no_claim=das DOM der Karte (Browser: strasse-baum.test.mjs)
const { imBaumAdresse } = await import('../../resources/js/karte.js');
const BAUM = 'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fbaum';
const BASIS = 'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster';

nodeTest('imBaumAdresse: Person im Baum bekommt die Baum-Adresse mit person=<XREF>, route= bleibt', () => {
    const adresse = new URL(imBaumAdresse({ ...vater, imBaum: true }, BAUM, BASIS));

    assert.equal(adresse.searchParams.get('person'), 'V');
    assert.equal(adresse.searchParams.get('route'), '/tree/tree1/schaufenster/baum');
    assert.equal(adresse.searchParams.has('mitte'), false);
});

nodeTest('imBaumAdresse: kein Verweis ohne imBaum, an verborgenen oder fehlenden Karten und ohne Baum-Adresse', () => {
    assert.equal(imBaumAdresse({ ...vater, imBaum: false }, BAUM, BASIS), null, 'nicht im Baum');
    assert.equal(imBaumAdresse(vater, BAUM, BASIS), null, 'imBaum fehlt');
    assert.equal(imBaumAdresse({ visible: false }, BAUM, BASIS), null, 'verborgen');
    assert.equal(imBaumAdresse(null, BAUM, BASIS), null, 'fehlend');
    assert.equal(imBaumAdresse({ ...vater, imBaum: true }, '', BASIS), null, 'ohne Baum-Adresse (Hinweisseiten)');
});
