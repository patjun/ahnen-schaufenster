<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Tests\Unit;

use Jungbluth\AhnenSchaufenster\Service\Ansicht;
use PHPUnit\Framework\TestCase;

/**
 * Ansicht ist die einzige Liste der Schriftstufen: schaufenster.css braucht für jede eine Regel, sonst bliebe eine im
 * Menü wählbare Stufe ohne Wirkung.
 */
final class CssRegelnTest extends TestCase
{
    public function testJedeSchriftstufeHatEineRegel(): void
    {
        $css = (string) file_get_contents(__DIR__ . '/../../resources/css/schaufenster.css');

        foreach (array_keys(Ansicht::SCHRIFT) as $stufe) {
            $regel = sprintf('/:root\[data-schrift="%1$s"\]\s*\{\s*font-size:\s*%1$s%%;/', $stufe);
            self::assertMatchesRegularExpression($regel, $css, 'Schriftstufe ' . $stufe);
        }
    }
}
