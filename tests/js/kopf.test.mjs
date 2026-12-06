// Head-Skript (resources/js/kopf.js): läuft vor dem ersten Zeichnen, übernimmt Konto- oder Browserwert und leitet
// data-kontrast-aktiv und data-schmal ab. Getestet in einer nachgebauten Minimal-Umgebung (vm).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const QUELLE = readFileSync(new URL('../../resources/js/kopf.js', import.meta.url), 'utf8');
const SCHLUESSEL = 'schaufenster-ansicht';

function umgebung({ attribute = {}, speicher = {}, breite = 1440, systemKontrast = false, speicherWirft = false } = {}) {
    const attrs = new Map(Object.entries(attribute));
    const beobachter = [];
    const lauscher = {};
    const systemLauscher = [];
    const meta = { content: '#1f1a14', setAttribute(n, v) { this[n] = v; } };
    const root = {
        getAttribute: (n) => (attrs.has(n) ? attrs.get(n) : null),
        hasAttribute: (n) => attrs.has(n),
        setAttribute(n, v) {
            const alt = attrs.get(n);
            attrs.set(n, String(v));
            if (alt !== String(v)) beobachter.forEach((b) => b.melden(n));
        },
        removeAttribute(n) {
            if (attrs.delete(n)) beobachter.forEach((b) => b.melden(n));
        },
    };
    const lager = new Map(Object.entries(speicher));
    const localStorage = {
        getItem: (k) => { if (speicherWirft) throw new Error('gesperrt'); return lager.has(k) ? lager.get(k) : null; },
        setItem: (k, v) => { if (speicherWirft) throw new Error('gesperrt'); lager.set(k, v); },
    };
    const system = { matches: systemKontrast, addEventListener: (_t, f) => systemLauscher.push(f) };
    const window = {
        innerWidth: breite,
        matchMedia: () => system,
        addEventListener: (t, f) => { (lauscher[t] ??= []).push(f); },
    };
    class MutationObserver {
        constructor(f) { this.f = f; }
        observe(_ziel, opts) { this.filter = opts.attributeFilter; beobachter.push(this); }
        melden(n) { if (!this.filter || this.filter.includes(n)) this.f([{ attributeName: n }]); }
    }
    const document = {
        documentElement: root,
        querySelector: (s) => (s === 'meta[name="theme-color"]' ? meta : null),
    };
    const getComputedStyle = () => ({
        getPropertyValue: (n) => (n === '--grund' ? (attrs.has('data-kontrast-aktiv') ? ' #000000' : ' #1f1a14') : ''),
    });
    const kontext = { window, document, localStorage, MutationObserver, getComputedStyle, JSON, parseInt, String };
    window.localStorage = localStorage;
    vm.runInNewContext(QUELLE, kontext);

    return {
        attrs, lager, meta, window, root,
        groesse(b) { window.innerWidth = b; (lauscher.resize ?? []).forEach((f) => f()); },
        system(an) { system.matches = an; systemLauscher.forEach((f) => f()); },
        gespeichert: () => JSON.parse(lager.get(SCHLUESSEL) ?? '{}'),
    };
}

test('Kontowert gilt und wird in den Browser gespiegelt', () => {
    const u = umgebung({ attribute: { 'data-kontrast': 'an', 'data-schrift': '150' }, speicher: { [SCHLUESSEL]: '{"kontrast":"aus","schrift":"100"}' } });
    assert.equal(u.attrs.get('data-kontrast'), 'an');
    assert.deepEqual(u.gespeichert(), { kontrast: 'an', schrift: '150' });
    assert.ok(u.attrs.has('data-kontrast-aktiv'));
});

test('leerer Kontowert übernimmt den Browserwert und löscht ihn nicht', () => {
    const u = umgebung({ speicher: { [SCHLUESSEL]: '{"kontrast":"an","schrift":"200"}' } });
    assert.equal(u.attrs.get('data-kontrast'), 'an');
    assert.equal(u.attrs.get('data-schrift'), '200');
    assert.deepEqual(u.gespeichert(), { kontrast: 'an', schrift: '200' });
});

test('ungültige Browserwerte werden ignoriert', () => {
    const u = umgebung({ speicher: { [SCHLUESSEL]: '{"kontrast":"ja","schrift":"9000"}' } });
    assert.equal(u.attrs.has('data-kontrast'), false);
    assert.equal(u.attrs.has('data-schrift'), false);
});

test('ohne eigene Wahl folgt der Kontrast der Systemeinstellung, „aus“ setzt sich durch', () => {
    assert.ok(umgebung({ systemKontrast: true }).attrs.has('data-kontrast-aktiv'));
    assert.equal(umgebung({ systemKontrast: true, attribute: { 'data-kontrast': 'aus' } }).attrs.has('data-kontrast-aktiv'), false);
    const u = umgebung();
    assert.equal(u.attrs.has('data-kontrast-aktiv'), false);
    u.system(true);
    assert.ok(u.attrs.has('data-kontrast-aktiv'));
});

test('schmale Ansicht bei Fensterbreite ÷ Schriftfaktor ≤ 760 px', () => {
    assert.equal(umgebung({ breite: 1440 }).attrs.has('data-schmal'), false);
    assert.ok(umgebung({ breite: 760 }).attrs.has('data-schmal'));
    assert.ok(umgebung({ breite: 1440, attribute: { 'data-schrift': '200' } }).attrs.has('data-schmal'));
    assert.equal(umgebung({ breite: 1440, attribute: { 'data-schrift': '150' } }).attrs.has('data-schmal'), false);
    assert.ok(umgebung({ breite: 1100, attribute: { 'data-schrift': '150' } }).attrs.has('data-schmal'));
});

test('Größenwechsel des Fensters rechnet die schmale Ansicht neu', () => {
    const u = umgebung({ breite: 1440 });
    u.groesse(700);
    assert.ok(u.attrs.has('data-schmal'));
    u.groesse(1440);
    assert.equal(u.attrs.has('data-schmal'), false);
});

test('Wechsel über das Menü (Attribut) leitet ab und speichert im Browser', () => {
    const u = umgebung({ breite: 1440 });
    const root = u.root;
    root.setAttribute('data-schrift', '200');
    assert.ok(u.attrs.has('data-schmal'));
    root.setAttribute('data-kontrast', 'an');
    assert.ok(u.attrs.has('data-kontrast-aktiv'));
    assert.equal(u.meta.content, '#000000');
    assert.deepEqual(u.gespeichert(), { schrift: '200', kontrast: 'an' });
});

test('gesperrter Browserspeicher bricht nichts', () => {
    const u = umgebung({ speicherWirft: true, attribute: { 'data-schrift': '200' }, breite: 1440 });
    assert.ok(u.attrs.has('data-schmal'));
});

test('Browserwert außerhalb der erlaubten Stufen wird ignoriert', () => {
    const u = umgebung({ speicher: { [SCHLUESSEL]: '{"schrift":"175"}' } });
    assert.equal(u.attrs.has('data-schrift'), false);
    assert.equal(u.attrs.has('data-schmal'), false);
});

test('Schriftstufen in kopf.js = Service/Ansicht::SCHRIFT', () => {
    const php = readFileSync(new URL('../../src/Service/Ansicht.php', import.meta.url), 'utf8');
    const block = php.match(/SCHRIFT = \[([\s\S]*?)\];/)[1];
    const server = [...block.matchAll(/'(\d+)'\s*=>/g)].map((m) => m[1]);
    const kopf = JSON.parse(QUELLE.match(/var SCHRIFTSTUFEN = (\[[^\]]*\])/)[1].replaceAll("'", '"'));
    assert.deepEqual(kopf, server);
});

// Value: protects=Kopfskript übersteht unlesbaren Browserspeicher; fails_when=try/catch oder Objektprüfung in lesen()
//   fällt weg und JSON.parse wirft oder null wird gelesen, dann fehlen Kontrast und schmale Ansicht ab dem ersten Bild;
//   why_new=bisher nur werfender Speicher getestet, nicht kaputter Inhalt; seam=none; no_claim=voller Speicher (Quota)
test('kaputter Inhalt im Browserspeicher bricht nichts', () => {
    for (const inhalt of ['{kaputt', 'null', '[]', '"200"']) {
        const u = umgebung({ speicher: { [SCHLUESSEL]: inhalt }, breite: 700 });
        assert.equal(u.attrs.has('data-schrift'), false, inhalt);
        assert.ok(u.attrs.has('data-schmal'), `Ableitung läuft trotz ${inhalt}`);
        assert.deepEqual(u.gespeichert(), {}, inhalt);
    }
});
