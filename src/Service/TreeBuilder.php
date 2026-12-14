<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Service;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Elements\PedigreeLinkageType;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Services\RelationshipService;

use function array_fill_keys;
use function array_keys;
use function array_map;
use function array_unshift;
use function count;

/**
 * Der Graph der Baum-Ansicht (Sanduhr): alle Personen, die von der Mitte aus erreichbar sind, mit ihren Eltern- und
 * Ehefamilien. Den sichtbaren Ausschnitt (Aufklappen, Umschalten) wählt der Browser. Format: docs/baum-json.md.
 * Die Suche stoppt an verborgenen Personen in beide Richtungen.
 */
class TreeBuilder
{
    /** Slot-Zustände der Elternregel. */
    public const string SICHTBAR  = 'sichtbar';
    public const string VERBORGEN = 'verborgen';
    public const string FEHLT     = 'fehlt';

    /** Suchrichtungen: zu den Eltern bzw. zu Partnern und Kindern. */
    private const string HOCH   = 'hoch';
    private const string RUNTER = 'runter';

    public function __construct(
        private readonly StationBuilder $station_builder,
        private readonly FamilyBuilder $family_builder,
    ) {
    }

    /**
     * Wie graf(), aber mit deutschen Daten und Beziehungsnamen (unabhängig von der Kontosprache) und mit dem Betrachter
     * als Bezug für die Verwandtschaft; ohne Betrachter (Ersatz-Startperson) gibt es keine Verwandtschaftsnamen.
     *
     * @return array{mitte:string,personen:object,familien:object}
     */
    public function grafFuerBetrachter(Individual $mitte, Individual|null $viewer, RelationshipService $relationship_service): array
    {
        $previous = I18N::languageTag();
        I18N::init('de');

        try {
            return $this->graf($mitte, new Kinship($relationship_service, $viewer));
        } finally {
            I18N::init($previous);
        }
    }

    /**
     * Der Graph um $mitte (muss für den Benutzer sichtbar sein). personen und familien sind Objekte (XREF → Eintrag),
     * damit sie auch leer oder mit Ziffern-XREFs als JSON-Objekt erscheinen.
     *
     * @return array{mitte:string,personen:object,familien:object}
     */
    public function graf(Individual $mitte, Kinship $kinship): array
    {
        $suche = $this->suche($mitte);

        // Alle Personen des Graphen kommen im Baum vor; die Menge liefert die Suche, eine zweite ist nicht nötig.
        $kinship = $kinship->mitErreichbar(array_fill_keys(array_keys($suche['personen']), true));

        // Familien, deren Kinder der Graph braucht: die zählenden Ehen der Mitte und der Nachkommen.
        $ehefamilien = [];

        foreach ($suche['ehen'] as $ehen) {
            foreach ($ehen as $familie) {
                $ehefamilien[$familie->xref()] = $familie;
            }
        }

        $personen = [];
        $familien = [];

        foreach ($suche['personen'] as $person) {
            $xref   = $person->xref();
            $eltern = $suche['eltern'][$xref] ?? [];
            $ehen   = $suche['ehen'][$xref] ?? [];

            $personen[$xref] = [
                'card'            => PersonCard::make($person, $kinship),
                'elternfamilien'  => $eltern,
                'elternVerborgen' => $suche['elternVerborgen'][$xref] ?? false,
                'ehen'            => array_map(static fn (Family $familie): string => $familie->xref(), $ehen),
            ];
        }

        foreach ($suche['familien'] as $familie) {
            $familien[$familie->xref()] = self::familienSlots(
                $this->slotWert($familie->husband(Auth::PRIV_HIDE)),
                $this->slotWert($familie->wife(Auth::PRIV_HIDE)),
            ) + [
                'kinder' => isset($ehefamilien[$familie->xref()]) ? array_map(
                    fn (Individual $kind): string|false => $this->slotWert($kind) ?? false,
                    $this->family_builder->allChildren($familie),
                ) : [],
            ];
        }

        return [
            'mitte'    => $mitte->xref(),
            'personen' => (object) $personen,
            'familien' => (object) $familien,
        ];
    }

    /**
     * Die XREFs aller von $mitte aus erreichbaren sichtbaren Personen (A2-1): Mitte, Vorfahren über alle sichtbaren
     * Elternfamilien, Nachkommen über die zählenden Familien und die Partner der Mitte und der Nachkommen.
     *
     * @return array<string,true>
     */
    public function erreichbar(Individual $mitte): array
    {
        $erreichbar = [];

        foreach ($this->suche($mitte)['personen'] as $person) {
            $erreichbar[$person->xref()] = true;
        }

        return $erreichbar;
    }

    /**
     * Wahl der Elternfamilie aus den Familien eines Kindes (in webtrees-Reihenfolge): die gewünschte, falls vorhanden
     * und sichtbar; sonst die erste leibliche; sonst die erste. Alternativen sind die übrigen sichtbaren Familien –
     * auch wenn die Eltern der gewählten verborgen sind.
     *
     * @param list<array{family:string,pedigree:string,sichtbar:bool}> $familien
     *
     * @return array{gewaehlt:string|null,alternativen:list<string>}
     */
    public static function elternWahl(array $familien, string|null $gewuenscht): array
    {
        $gewaehlt = null;

        foreach ($familien as $familie) {
            if ($familie['family'] === $gewuenscht && $familie['sichtbar']) {
                $gewaehlt = $familie['family'];
            }
        }

        if ($gewaehlt === null) {
            foreach ($familien as $familie) {
                if ($familie['pedigree'] === PedigreeLinkageType::VALUE_BIRTH) {
                    $gewaehlt = $familie['family'];
                    break;
                }
            }
        }

        $gewaehlt ??= $familien[0]['family'] ?? null;

        $alternativen = [];

        foreach ($familien as $familie) {
            if ($familie['sichtbar'] && $familie['family'] !== $gewaehlt) {
                $alternativen[] = $familie['family'];
            }
        }

        return ['gewaehlt' => $gewaehlt, 'alternativen' => $alternativen];
    }

    /**
     * Slot-Regel für Vater (V) und Mutter (M): null = Elternteil fehlt in der Familie, sonst sichtbar oder nicht.
     * Keine Familie: beide fehlen. Familie, aber kein Elternteil sichtbar: immer zwei verborgene Slots (auch wenn die
     * Familie nur einen Elternteil hat). Sonst sichtbar, verborgen oder fehlend je Slot.
     *
     * @return array{V:string,M:string}
     */
    public static function elternSlots(bool $familieVorhanden, bool|null $vaterSichtbar, bool|null $mutterSichtbar): array
    {
        if (!$familieVorhanden) {
            return ['V' => self::FEHLT, 'M' => self::FEHLT];
        }

        if ($vaterSichtbar !== true && $mutterSichtbar !== true) {
            return ['V' => self::VERBORGEN, 'M' => self::VERBORGEN];
        }

        $slot = static fn (bool|null $sichtbar): string => $sichtbar === null ? self::FEHLT : ($sichtbar ? self::SICHTBAR : self::VERBORGEN);

        return ['V' => $slot($vaterSichtbar), 'M' => $slot($mutterSichtbar)];
    }

    /**
     * V und M einer Familie im Graphen nach der Slot-Regel (elternSlots()). Eingabe und Ausgabe je Elternteil: XREF =
     * sichtbar, false = verknüpft, aber verborgen, null = nicht verknüpft. Ohne sichtbaren Elternteil sind beide false.
     *
     * @return array{V:string|false|null,M:string|false|null}
     */
    public static function familienSlots(string|false|null $vater, string|false|null $mutter): array
    {
        $sichtbar = static fn (string|false|null $wert): bool|null => $wert === null ? null : $wert !== false;
        $slots    = self::elternSlots(true, $sichtbar($vater), $sichtbar($mutter));
        $wert     = static fn (string $slot, string|false|null $eingabe): string|false|null => match ($slot) {
            self::SICHTBAR  => $eingabe,
            self::VERBORGEN => false,
            default         => null,
        };

        return ['V' => $wert($slots['V'], $vater), 'M' => $wert($slots['M'], $mutter)];
    }

    /**
     * Die Elternfamilien einer Person in der Reihenfolge des Graphen: die Standardwahl von elternWahl() zuerst
     * (leiblich bzw. ohne PEDI, sonst die erste), danach die übrigen in webtrees-Reihenfolge; mit Bezeichnung.
     *
     * @param list<array{family:string,pedigree:string}> $familien
     *
     * @return list<array{family:string,label:string}>
     */
    public static function elternfamilienReihenfolge(array $familien): array
    {
        $standard = self::elternWahl(
            array_map(static fn (array $eintrag): array => $eintrag + ['sichtbar' => true], $familien),
            null,
        )['gewaehlt'];

        $liste = [];

        foreach ($familien as $eintrag) {
            $zeile = ['family' => $eintrag['family'], 'label' => StationBuilder::pedigreeLabel($eintrag['pedigree'])];

            if ($eintrag['family'] === $standard) {
                array_unshift($liste, $zeile);
            } else {
                $liste[] = $zeile;
            }
        }

        return $liste;
    }

    /**
     * Die eine Breitensuche (A2-1). Nach oben über alle sichtbaren Elternfamilien, nach unten über die zählenden
     * Familien; Partner kommen hinzu, werden aber nicht weiter verfolgt (keine eigenen Eltern, E3). Verborgene Personen
     * werden nicht aufgenommen, die Suche geht an ihnen nicht weiter.
     *
     * @return array{
     *     personen:array<string,Individual>,
     *     eltern:array<string,list<array{family:string,label:string}>>,
     *     elternVerborgen:array<string,bool>,
     *     ehen:array<string,list<Family>>,
     *     familien:array<string,Family>
     * }
     */
    private function suche(Individual $mitte): array
    {
        $personen         = [$mitte->xref() => $mitte];
        $eltern           = [];
        $eltern_verborgen = [];
        $ehen             = [];
        $familien         = [];
        $warteschlange    = [[$mitte, self::HOCH], [$mitte, self::RUNTER]];

        // Lesezeiger statt array_shift(): kein Umkopieren der Warteschlange je Schritt.
        for ($i = 0; $i < count($warteschlange); $i++) {
            [$person, $richtung] = $warteschlange[$i];
            $xref                = $person->xref();

            if ($richtung === self::HOCH) {
                if (isset($eltern[$xref])) {
                    continue;
                }

                $liste = [];

                foreach ($person->childFamilies() as $familie) {
                    // childFamilies() filtert bei SHOW_PRIVATE_RELATIONSHIPS=1 nicht nach Zugriff: selbst prüfen.
                    if (!$familie->canShow()) {
                        continue;
                    }

                    $familien[$familie->xref()] = $familie;
                    $liste[]                    = ['family' => $familie->xref(), 'pedigree' => $this->station_builder->pedigree($person, $familie)];

                    foreach ([$familie->husband(Auth::PRIV_HIDE), $familie->wife(Auth::PRIV_HIDE)] as $elternteil) {
                        if ($elternteil instanceof Individual && $elternteil->canShow()) {
                            $personen[$elternteil->xref()] ??= $elternteil;
                            $warteschlange[]                = [$elternteil, self::HOCH];
                        }
                    }
                }

                $eltern[$xref]           = self::elternfamilienReihenfolge($liste);
                $eltern_verborgen[$xref] = $liste === [] && $this->station_builder->hasParentLink($person);

                continue;
            }

            if (isset($ehen[$xref])) {
                continue;
            }

            $ehen[$xref] = $this->family_builder->countedFamilies($person);

            foreach ($ehen[$xref] as $familie) {
                $familien[$familie->xref()] = $familie;
                $partner                    = $familie->spouse($person, Auth::PRIV_HIDE);

                if ($partner instanceof Individual && $partner->canShow()) {
                    $personen[$partner->xref()] ??= $partner;
                }

                foreach ($this->family_builder->allChildren($familie) as $kind) {
                    if ($kind->canShow()) {
                        $personen[$kind->xref()] ??= $kind;
                        $warteschlange[]          = [$kind, self::RUNTER];
                    }
                }
            }
        }

        return [
            'personen'        => $personen,
            'eltern'          => $eltern,
            'elternVerborgen' => $eltern_verborgen,
            'ehen'            => $ehen,
            'familien'        => $familien,
        ];
    }

    /**
     * Ein Elternteil oder Kind im Graphen: XREF, wenn sichtbar; false, wenn verknüpft, aber verborgen; null ohne Person.
     */
    private function slotWert(Individual|null $person): string|false|null
    {
        if (!$person instanceof Individual) {
            return null;
        }

        return $person->canShow() ? $person->xref() : false;
    }
}
