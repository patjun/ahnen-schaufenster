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
     * Wahrheitstafel mit festen Erwartungswerten: Familie sichtbar × Partner sichtbar × sichtbare Kinder (0, 1, n).
     * Eine Familie zählt nur, wenn sie sichtbar ist und einen sichtbaren Partner oder mindestens ein sichtbares Kind hat.
     *
     * @return Generator<string,array{bool,bool,int,bool}>
     */
    public static function regelFaelle(): Generator
    {
        yield 'Familie verborgen, Partner verborgen, 0 Kinder' => [false, false, 0, false];
        yield 'Familie verborgen, Partner verborgen, 1 Kind'   => [false, false, 1, false];
        yield 'Familie verborgen, Partner verborgen, 3 Kinder' => [false, false, 3, false];
        yield 'Familie verborgen, Partner sichtbar, 0 Kinder'  => [false, true, 0, false];
        yield 'Familie verborgen, Partner sichtbar, 1 Kind'    => [false, true, 1, false];
        yield 'Familie verborgen, Partner sichtbar, 3 Kinder'  => [false, true, 3, false];
        yield 'Partner verborgen oder fehlt, 0 Kinder'         => [true, false, 0, false];
        yield 'nur ein Elternteil, 1 sichtbares Kind'          => [true, false, 1, true];
        yield 'nur ein Elternteil, 3 sichtbare Kinder'         => [true, false, 3, true];
        yield 'Paar ohne Kinder'                               => [true, true, 0, true];
        yield 'Paar mit 1 Kind'                                => [true, true, 1, true];
        yield 'Paar mit 3 Kindern'                             => [true, true, 3, true];
    }

    #[DataProvider('regelFaelle')]
    public function testFamilieZaehlt(bool $familie, bool $partner, int $kinder, bool $erwartet): void
    {
        self::assertSame($erwartet, FamilyBuilder::familyCounts($familie, $partner, $kinder));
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
