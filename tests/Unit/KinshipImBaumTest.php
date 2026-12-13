<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Services\RelationshipService;
use Jungbluth\AhnenSchaufenster\Service\Kinship;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;

/**
 * „Im Baum zeigen“ nur an Personen, die in der Erreichbarkeitsmenge der Baum-Mitte stehen.
 *
 * Value: protects=Kinship::istImBaum() ist wahr genau für die XREFs der übergebenen Menge, ohne Menge für niemanden, und
 *   mitErreichbar() tauscht die Menge aus; fails_when=Personen außerhalb der Menge (Geschwister von Vorfahren) oder bei leerer
 *   Menge irgendjemand als „im Baum“ gilt; why_new=imBaum kam erst mit U2; seam=none;
 *   no_claim=die Menge selbst (TreeBuilder::erreichbar(), Smoke-Tests mit echten Daten)
 */
#[CoversClass(Kinship::class)]
final class KinshipImBaumTest extends TestCase
{
    public function testNurPersonenDerMengeSindImBaum(): void
    {
        $kinship = new Kinship($this->createStub(RelationshipService::class), null, ['I1' => true, 'I2' => true]);

        self::assertTrue($kinship->istImBaum($this->person('I1')));
        self::assertTrue($kinship->istImBaum($this->person('I2')));
        self::assertFalse($kinship->istImBaum($this->person('I3')));
    }

    public function testOhneMengeIstNiemandImBaum(): void
    {
        $kinship = new Kinship($this->createStub(RelationshipService::class), null);

        self::assertFalse($kinship->istImBaum($this->person('I1')));
    }

    public function testMitErreichbarTauschtDieMengeAus(): void
    {
        $kinship = new Kinship($this->createStub(RelationshipService::class), null, ['I1' => true]);
        $neu     = $kinship->mitErreichbar(['I3' => true]);

        self::assertFalse($neu->istImBaum($this->person('I1')));
        self::assertTrue($neu->istImBaum($this->person('I3')));
        self::assertTrue($kinship->istImBaum($this->person('I1')), 'das Original bleibt unverändert');
    }

    private function person(string $xref): Individual
    {
        $person = $this->createStub(Individual::class);
        $person->method('xref')->willReturn($xref);

        return $person;
    }
}
