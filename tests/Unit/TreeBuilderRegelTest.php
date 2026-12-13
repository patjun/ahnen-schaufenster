<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Generator;
use Jungbluth\AhnenSchaufenster\Service\TreeBuilder;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

#[CoversClass(TreeBuilder::class)]
final class TreeBuilderRegelTest extends TestCase
{
    public function testKeineElternfamilie(): void
    {
        self::assertSame(['gewaehlt' => null, 'alternativen' => []], TreeBuilder::elternWahl([], null));
        self::assertSame(['gewaehlt' => null, 'alternativen' => []], TreeBuilder::elternWahl([], 'F1'));
    }

    public function testGewuenschteSichtbareFamilieWirdGenommen(): void
    {
        $familien = [
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true],
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F2', 'alternativen' => ['F1']], TreeBuilder::elternWahl($familien, 'F2'));
    }

    public function testLeiblicheZuerstOhneWunsch(): void
    {
        $familien = [
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => true],
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => ['F2']], TreeBuilder::elternWahl($familien, null));
    }

    public function testUnbekannterOderFremderWunschFaelltZurueck(): void
    {
        $familien = [
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => true],
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => ['F2']], TreeBuilder::elternWahl($familien, 'F99'));
    }

    public function testVerborgenerWunschFaelltZurueck(): void
    {
        $familien = [
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true],
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => false],
        ];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => []], TreeBuilder::elternWahl($familien, 'F2'));
    }

    public function testOhneLeiblicheWirdDieErsteGenommen(): void
    {
        $familien = [
            ['family' => 'F3', 'pedigree' => 'FOSTER', 'sichtbar' => true],
            ['family' => 'F4', 'pedigree' => 'ADOPTED', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F3', 'alternativen' => ['F4']], TreeBuilder::elternWahl($familien, null));
    }

    public function testVerborgeneAlternativeIstAusgeschlossen(): void
    {
        $familien = [
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true],
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => false],
            ['family' => 'F3', 'pedigree' => 'FOSTER', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => ['F3']], TreeBuilder::elternWahl($familien, null));
    }

    public function testVerborgeneLeiblicheMitSichtbarerAdoptivfamilie(): void
    {
        $familien = [
            ['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => false],
            ['family' => 'F2', 'pedigree' => 'ADOPTED', 'sichtbar' => true],
        ];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => ['F2']], TreeBuilder::elternWahl($familien, null));
    }

    public function testEinzigeFamilieHatKeineAlternative(): void
    {
        $familien = [['family' => 'F1', 'pedigree' => 'BIRTH', 'sichtbar' => true]];

        self::assertSame(['gewaehlt' => 'F1', 'alternativen' => []], TreeBuilder::elternWahl($familien, null));
    }

    /**
     * Familie vorhanden × Vater (null = fehlt, sonst sichtbar?) × Mutter.
     *
     * @return Generator<string,array{bool,bool|null,bool|null,array{V:string,M:string}}>
     */
    public static function slotFaelle(): Generator
    {
        $s = TreeBuilder::SICHTBAR;
        $v = TreeBuilder::VERBORGEN;
        $f = TreeBuilder::FEHLT;

        yield 'keine Familie'                          => [false, null, null, ['V' => $f, 'M' => $f]];
        yield 'keine Familie, Angaben werden ignoriert' => [false, true, true, ['V' => $f, 'M' => $f]];
        yield 'beide sichtbar'                         => [true, true, true, ['V' => $s, 'M' => $s]];
        yield 'Vater sichtbar, Mutter verborgen'       => [true, true, false, ['V' => $s, 'M' => $v]];
        yield 'Vater verborgen, Mutter sichtbar'       => [true, false, true, ['V' => $v, 'M' => $s]];
        yield 'beide verborgen'                        => [true, false, false, ['V' => $v, 'M' => $v]];
        yield 'nur Vater, sichtbar'                    => [true, true, null, ['V' => $s, 'M' => $f]];
        yield 'nur Mutter, sichtbar'                   => [true, null, true, ['V' => $f, 'M' => $s]];
        yield 'nur Mutter, verborgen -> zwei verborgen' => [true, null, false, ['V' => $v, 'M' => $v]];
        yield 'nur Vater, verborgen -> zwei verborgen' => [true, false, null, ['V' => $v, 'M' => $v]];
        yield 'Familie ohne Eltern -> zwei verborgen'  => [true, null, null, ['V' => $v, 'M' => $v]];
    }

    /**
     * @param array{V:string,M:string} $erwartet
     */
    #[DataProvider('slotFaelle')]
    public function testElternSlots(bool $familie, bool|null $vater, bool|null $mutter, array $erwartet): void
    {
        self::assertSame($erwartet, TreeBuilder::elternSlots($familie, $vater, $mutter));
    }
}
