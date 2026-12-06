<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Fisharebest\Webtrees\Contracts\UserInterface;
use Jungbluth\AhnenSchaufenster\Service\Ansicht;
use PHPUnit\Framework\TestCase;

/**
 * Ansicht ist die einzige Liste der erlaubten Werte (Kontrast, Schriftstufen) und liest/schreibt sie am Konto.
 */
final class AnsichtTest extends TestCase
{
    private function konto(array $prefs = []): UserInterface
    {
        return new class ($prefs) implements UserInterface {
            /** @param array<string,string> $prefs */
            public function __construct(public array $prefs)
            {
            }

            public function id(): int
            {
                return 1;
            }

            public function email(): string
            {
                return '';
            }

            public function realName(): string
            {
                return '';
            }

            public function userName(): string
            {
                return 'test';
            }

            public function getPreference(string $setting_name, string $default = ''): string
            {
                return $this->prefs[$setting_name] ?? $default;
            }

            public function setPreference(string $setting_name, string $setting_value): void
            {
                $this->prefs[$setting_name] = $setting_value;
            }
        };
    }

    public function testErlaubteWerte(): void
    {
        self::assertSame(['an', 'aus'], Ansicht::KONTRAST);
        self::assertSame([100, 125, 150, 200], array_keys(Ansicht::SCHRIFT)); // PHP macht Zifferntexte zu int-Schlüsseln
        self::assertSame('Riesig', Ansicht::SCHRIFT['200']);
    }

    public function testLeeresKontoLiefertLeereWerte(): void
    {
        self::assertSame(['kontrast' => '', 'schrift' => ''], (new Ansicht())->fuerSeite($this->konto()));
    }

    public function testGespeicherteWerteKommenInDieSeite(): void
    {
        $konto = $this->konto([Ansicht::PREF_KONTRAST => 'an', Ansicht::PREF_SCHRIFT => '150']);

        self::assertSame(['kontrast' => 'an', 'schrift' => '150'], (new Ansicht())->fuerSeite($konto));
    }

    public function testUngueltigeGespeicherteWerteWerdenIgnoriert(): void
    {
        $konto = $this->konto([Ansicht::PREF_KONTRAST => 'ja', Ansicht::PREF_SCHRIFT => '175']);

        self::assertSame(['kontrast' => '', 'schrift' => ''], (new Ansicht())->fuerSeite($konto));
    }

    public function testSpeichernSchreibtNurGenannteGueltigeWerte(): void
    {
        $konto = $this->konto([Ansicht::PREF_SCHRIFT => '125']);

        self::assertTrue((new Ansicht())->speichern($konto, 'an', null));
        self::assertSame(['kontrast' => 'an', 'schrift' => '125'], (new Ansicht())->fuerSeite($konto));
    }

    public function testSpeichernLehntUngueltigeWerteAbUndSchreibtNichts(): void
    {
        $konto = $this->konto();

        self::assertFalse((new Ansicht())->speichern($konto, 'an', '175'));
        self::assertFalse((new Ansicht())->speichern($konto, 'vielleicht', null));
        self::assertFalse((new Ansicht())->speichern($konto, null, null));
        self::assertSame([], $konto->prefs);
    }
}
