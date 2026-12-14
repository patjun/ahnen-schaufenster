<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Fisharebest\Webtrees\Individual;
use Jungbluth\AhnenSchaufenster\Service\Kinship;
use Jungbluth\AhnenSchaufenster\Service\PersonCard;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;

#[CoversClass(PersonCard::class)]
final class PersonCardHiddenTest extends TestCase
{
    public function testFehlendePersonIstNurNichtSichtbar(): void
    {
        self::assertSame(['visible' => false], PersonCard::make(null, $this->createStub(Kinship::class)));
    }

    public function testVerborgenePersonIstNurNichtSichtbarOhneXref(): void
    {
        $person = $this->createStub(Individual::class);
        $person->method('canShow')->willReturn(false);
        $person->method('xref')->willReturn('I123');

        self::assertSame(['visible' => false], PersonCard::make($person, $this->createStub(Kinship::class)));
    }
}
