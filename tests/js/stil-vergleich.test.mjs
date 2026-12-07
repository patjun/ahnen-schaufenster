// Vergleich der Stil-Schnappschüsse (tests/browser/stil-schnappschuss.mjs): erlaubte Abweichungen fallen heraus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abweichungen, optionen } from '../browser/stil-schnappschuss.mjs';

const seite = (elemente) => ({ s: { html: '16px', elemente } });

test('geänderter Wert zählt, erlaubter nicht', () => {
    const a = seite({ k: { color: 'red' } });
    const b = seite({ k: { color: 'blue' } });
    assert.equal(abweichungen(a, b).length, 1);
    assert.equal(abweichungen(a, b, [{ seite: 's', schluessel: 'k', eigenschaft: 'color' }]).length, 0);
});

test('neues oder fehlendes Element zählt, erlaubtes nicht', () => {
    const a = seite({});
    const b = seite({ neu: { color: 'red' } });
    assert.equal(abweichungen(a, b).length, 1);
    assert.equal(abweichungen(a, b, [{ seite: 's', schluessel: 'neu', eigenschaft: '(Element)' }]).length, 0);
    assert.equal(abweichungen(b, a, [{ seite: 's', schluessel: 'neu', eigenschaft: '(Element)' }]).length, 0);
});

test('Option --ohne-nachkommen wird von den Argumenten getrennt', () => {
    assert.deepEqual(optionen(['aufnehmen', 'ordner', '--ohne-nachkommen']), { argumente: ['aufnehmen', 'ordner'], ohneNachkommen: true });
    assert.deepEqual(optionen(['aufnehmen', 'ordner']), { argumente: ['aufnehmen', 'ordner'], ohneNachkommen: false });
});
