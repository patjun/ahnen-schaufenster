<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Service;

use Fisharebest\Webtrees\Contracts\UserInterface;

/**
 * Ansicht des Schaufensters (Kontrastmodus, Schriftgröße) am webtrees-Konto.
 *
 * Einzige Liste der erlaubten Werte: Das Menü wird aus ihr gerendert, die Speicher-Route prüft gegen sie, und ein
 * Test stellt sicher, dass schaufenster.css für jede Schriftstufe eine Regel hat. Ein leerer Wert heißt „keine eigene
 * Wahl“ (Kontrast folgt dann der Systemeinstellung, Schrift ist 100 %).
 */
final class Ansicht
{
    public const array KONTRAST = ['an', 'aus'];

    /** Schriftstufe (Prozent) → Bezeichnung im Menü. */
    public const array SCHRIFT = [
        '100' => 'Normal',
        '125' => 'Groß',
        '150' => 'Sehr groß',
        '200' => 'Riesig',
    ];

    public const string PREF_KONTRAST = 'schaufenster_kontrast';

    public const string PREF_SCHRIFT = 'schaufenster_schrift';

    /**
     * Gespeicherte Werte für den Seitenkopf; ungültige gelten als leer.
     *
     * @return array{kontrast:string,schrift:string}
     */
    public function fuerSeite(UserInterface $user): array
    {
        $kontrast = $user->getPreference(self::PREF_KONTRAST);
        $schrift  = $user->getPreference(self::PREF_SCHRIFT);

        return [
            'kontrast' => self::gueltigerKontrast($kontrast) ? $kontrast : '',
            'schrift'  => self::gueltigeSchrift($schrift) ? $schrift : '',
        ];
    }

    /**
     * Speichert die genannten Werte (null = unverändert). Ist ein genannter Wert ungültig oder keiner genannt, wird
     * nichts gespeichert.
     */
    public function speichern(UserInterface $user, ?string $kontrast, ?string $schrift): bool
    {
        if ($kontrast === null && $schrift === null) {
            return false;
        }
        if (($kontrast !== null && !self::gueltigerKontrast($kontrast)) || ($schrift !== null && !self::gueltigeSchrift($schrift))) {
            return false;
        }
        if ($kontrast !== null) {
            $user->setPreference(self::PREF_KONTRAST, $kontrast);
        }
        if ($schrift !== null) {
            $user->setPreference(self::PREF_SCHRIFT, $schrift);
        }

        return true;
    }

    public static function gueltigerKontrast(string $wert): bool
    {
        return in_array($wert, self::KONTRAST, true);
    }

    public static function gueltigeSchrift(string $wert): bool
    {
        return array_key_exists($wert, self::SCHRIFT);
    }
}
