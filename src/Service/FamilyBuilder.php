<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Service;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Elements\PedigreeLinkageType;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Individual;

use function array_values;
use function strtoupper;

/**
 * Die linke Seite der Straße: die Ehefamilien einer Person mit Partner und Kindern („Deine Familie“).
 */
class FamilyBuilder
{
    /** Kurze Vermerke für Kinder, die nicht leiblich zu dieser Familie gehören (GEDCOM PEDI). */
    private const array CHILD_NOTES = [
        PedigreeLinkageType::VALUE_ADOPTED => 'adoptiert',
        PedigreeLinkageType::VALUE_FOSTER  => 'Pflegekind',
        PedigreeLinkageType::VALUE_SEALING => 'gesiegelt',
        PedigreeLinkageType::VALUE_RADA    => 'Milchkind',
    ];

    /**
     * Die Ehefamilien von $person mit Partner und Kindern; null, wenn keine Familie zählt (keine linke Seite).
     *
     * @return array{person:array<string,mixed>,families:list<array<string,mixed>>}|null
     */
    public function forPerson(Individual $person, Kinship $kinship): array|null
    {
        $counted = $this->countedFamilies($person);

        if ($counted === []) {
            return null;
        }

        $families = [];

        foreach ($counted as $family) {
            $spouse = $family->spouse($person, Auth::PRIV_HIDE);

            $families[] = [
                'family'   => $family->xref(),
                'spouse'   => $spouse instanceof Individual ? PersonCard::make($spouse, $kinship) : null,
                'marriage' => $this->marriage($family),
                'children' => $this->children($family, $kinship),
            ];
        }

        return [
            'person'   => PersonCard::make($person, $kinship),
            'families' => $families,
        ];
    }

    /**
     * Die Ehefamilien, die zählen (Regel familyCounts()), in der Reihenfolge von webtrees. Ohne Kartenbau und nicht
     * rekursiv – auch für die Frage „hat dieses Kind eine eigene Familie?“.
     *
     * @return list<Family>
     */
    public function countedFamilies(Individual $person): array
    {
        $counted = [];

        foreach ($person->spouseFamilies() as $family) {
            $spouse = $family->spouse($person, Auth::PRIV_HIDE);

            $visible_children = 0;

            foreach ($this->allChildren($family) as $child) {
                if ($child->canShow()) {
                    $visible_children++;
                }
            }

            if (self::familyCounts($family->canShow(), $spouse instanceof Individual && $spouse->canShow(), $visible_children)) {
                $counted[] = $family;
            }
        }

        return $counted;
    }

    /**
     * Die Regel „Familie zählt“: Die Familie ist sichtbar und hat mindestens einen sichtbaren Partner oder ein
     * sichtbares Kind. Sonst fällt sie weg.
     */
    public static function familyCounts(bool $familyVisible, bool $spouseVisible, int $visibleChildren): bool
    {
        return $familyVisible && ($spouseVisible || $visibleChildren > 0);
    }

    /**
     * Vermerk zu einem Kind nach Pedigree (GEDCOM PEDI) seiner Verbindung zur Familie; null bei leiblich, ohne Angabe
     * und bei unbekannten Werten.
     */
    public static function childNote(string $pedigree): string|null
    {
        return self::CHILD_NOTES[strtoupper($pedigree)] ?? null;
    }

    /**
     * Alle Kinder der Familie, auch die, deren Namen webtrees dem Benutzer nicht zeigt (children() filtert sonst
     * schon nach Zugriff). Verborgene erscheinen später über PersonCard::make() nur als {xref, visible:false}.
     *
     * @return list<Individual>
     */
    private function allChildren(Family $family): array
    {
        return array_values($family->children(Auth::PRIV_HIDE)->all());
    }

    /**
     * @return list<array<string,mixed>>
     */
    private function children(Family $family, Kinship $kinship): array
    {
        $cards = [];

        foreach ($this->allChildren($family) as $child) {
            $card = PersonCard::make($child, $kinship);

            if ($card['visible']) {
                $card['hasFamily'] = $this->countedFamilies($child) !== [];

                $note = self::childNote($this->pedigree($child, $family));

                if ($note !== null) {
                    $card['note'] = $note;
                }
            }

            $cards[] = $card;
        }

        return $cards;
    }

    /**
     * @return array{date:string|null,place:string|null}|null
     */
    private function marriage(Family $family): array|null
    {
        $fact = $family->facts(['MARR'])->first();

        return $fact instanceof Fact ? PersonCard::event($fact->date(), $fact->place()) : null;
    }

    /**
     * Pedigree der Verbindung Kind → Familie (wie StationBuilder); ohne Angabe gilt sie als leiblich.
     */
    private function pedigree(Individual $child, Family $family): string
    {
        $fact = $child->facts(['FAMC'])->first(static fn (Fact $fact): bool => $fact->target() === $family);
        $pedi = $fact instanceof Fact ? strtoupper($fact->attribute('PEDI')) : '';

        return $pedi === '' ? PedigreeLinkageType::VALUE_BIRTH : $pedi;
    }
}
