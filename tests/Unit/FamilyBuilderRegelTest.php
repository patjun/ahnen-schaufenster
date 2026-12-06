<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Generator;
use Jungbluth\AhnenSchaufenster\Service\FamilyBuilder;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

#[CoversClass(FamilyBuilder::class)]
final class FamilyBuilderRegelTest extends TestCase
{
    /**
     * Alle Kombinationen: Familie sichtbar × Partner sichtbar × sichtbare Kinder (0, 1, n).
     *
     * @return Generator<string,array{bool,bool,int,bool}>
     */
    public static function regelFaelle(): Generator
    {
        foreach ([false, true] as $familie) {
            foreach ([false, true] as $partner) {
                foreach ([0, 1, 3] as $kinder) {
                    $erwartet = $familie && ($partner || $kinder > 0);
                    $name     = ($familie ? 'Familie sichtbar' : 'Familie verborgen')
                        . ', ' . ($partner ? 'Partner sichtbar' : 'Partner verborgen oder fehlt')
                        . ', ' . $kinder . ' sichtbare Kinder';

                    yield $name => [$familie, $partner, $kinder, $erwartet];
                }
            }
        }
    }

    #[DataProvider('regelFaelle')]
    public function testFamilieZaehlt(bool $familie, bool $partner, int $kinder, bool $erwartet): void
    {
        self::assertSame($erwartet, FamilyBuilder::familyCounts($familie, $partner, $kinder));
    }

    public function testVerborgenerPartnerOhneSichtbareKinderZaehltNicht(): void
    {
        self::assertFalse(FamilyBuilder::familyCounts(true, false, 0));
    }

    public function testNurEinElternteilMitSichtbaremKindZaehlt(): void
    {
        self::assertTrue(FamilyBuilder::familyCounts(true, false, 1));
    }

    /**
     * @return Generator<string,array{string,string|null}>
     */
    public static function vermerke(): Generator
    {
        yield 'adoptiert' => ['ADOPTED', 'adoptiert'];
        yield 'Pflegekind' => ['FOSTER', 'Pflegekind'];
        yield 'gesiegelt' => ['SEALING', 'gesiegelt'];
        yield 'Milchkind' => ['RADA', 'Milchkind'];
        yield 'leiblich' => ['BIRTH', null];
        yield 'ohne Angabe' => ['', null];
        yield 'unbekannter Wert' => ['SONSTIGES', null];
    }

    #[DataProvider('vermerke')]
    public function testKindVermerkNachPedigree(string $pedigree, string|null $erwartet): void
    {
        self::assertSame($erwartet, FamilyBuilder::childNote($pedigree));
    }
}
