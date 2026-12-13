<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Service;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Elements\PedigreeLinkageType;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Services\RelationshipService;

use function array_filter;
use function array_map;
use function array_values;
use function count;

/**
 * Der Ausschnitt der Baum-Ansicht (Sanduhr) um eine Mitte: Vorfahren bis Tiefe 3, Partner, Kinder und Enkel.
 * Format: docs/baum-json.md. Der Aufbau stoppt an verborgenen Personen in beide Richtungen.
 */
class TreeBuilder
{
    /** Vorfahrengenerationen über der Mitte (m.V = 1 … m.V.V.V = 3). */
    private const int TIEFE_OBEN = 3;

    /** Slot-Zustände der Elternregel. */
    public const string SICHTBAR  = 'sichtbar';
    public const string VERBORGEN = 'verborgen';
    public const string FEHLT     = 'fehlt';

    public function __construct(
        private readonly StationBuilder $station_builder,
        private readonly FamilyBuilder $family_builder,
    ) {
    }

    /**
     * Wie build(), aber mit deutschen Daten und Beziehungsnamen (unabhängig von der Kontosprache) und mit dem Betrachter
     * als Bezug für die Verwandtschaft; ohne Betrachter (Ersatz-Startperson) gibt es keine Verwandtschaftsnamen.
     *
     * @return array<string,mixed>
     */
    public function buildFuerBetrachter(
        Individual $mitte,
        Individual|null $viewer,
        RelationshipService $relationship_service,
        string|null $ehe,
        string|null $familie,
    ): array {
        $previous = I18N::languageTag();
        I18N::init('de');

        try {
            return $this->build($mitte, new Kinship($relationship_service, $viewer), $ehe, $familie);
        } finally {
            I18N::init($previous);
        }
    }

    /**
     * Der Baum um $mitte (muss für den Benutzer sichtbar sein). $ehe und $familie sind die gewünschte Ehefamilie bzw.
     * Elternfamilie der Mitte; Unpassendes wird ignoriert.
     *
     * @return array<string,mixed>
     */
    public function build(Individual $mitte, Kinship $kinship, string|null $ehe, string|null $familie): array
    {
        $knoten = [['key' => 'm', 'card' => PersonCard::make($mitte, $kinship)]];

        // Ehen der Mitte: die gewünschte zählende, sonst die erste.
        $ehen          = $this->family_builder->countedFamilies($mitte);
        $gewaehlte_ehe = null;

        foreach ($ehen as $kandidat) {
            if ($kandidat->xref() === $ehe) {
                $gewaehlte_ehe = $kandidat;
            }
        }

        $gewaehlte_ehe ??= $ehen[0] ?? null;

        $ehen_liste = [];

        if (count($ehen) >= 2) {
            foreach ($ehen as $i => $kandidat) {
                $ehen_liste[] = ['family' => $kandidat->xref(), 'label' => 'Ehe ' . ($i + 1) . ' von ' . count($ehen) . ' ⇄'];
            }
        }

        if ($gewaehlte_ehe instanceof Family) {
            $partner = $gewaehlte_ehe->spouse($mitte, Auth::PRIV_HIDE);

            if ($partner instanceof Individual) {
                $knoten[] = ['key' => 'm.p', 'card' => PersonCard::make($partner, $kinship)];
            }
        }

        // Eltern der Mitte und darüber.
        $eltern = $this->elternInfo($mitte, $familie);

        $this->vorfahren($eltern, 'm', 1, $kinship, $knoten);

        if ($gewaehlte_ehe instanceof Family) {
            $this->nachkommen($gewaehlte_ehe, $kinship, $knoten);
        }

        return [
            'mitte'          => $mitte->xref(),
            'ehe'            => $gewaehlte_ehe?->xref(),
            'ehen'           => $ehen_liste,
            'familie'        => $eltern['familie']?->xref(),
            'elternfamilien' => $this->elternfamilienListe($eltern),
            'knoten'         => $knoten,
        ];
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
     * Gewählte Elternfamilie einer Person samt Alternativen. „vorhanden“ ist auch wahr, wenn nur eine für den Benutzer
     * verborgene Elternfamilie verknüpft ist (dann ohne Familienobjekt: zwei verborgene Slots).
     *
     * @return array{vorhanden:bool,familie:Family|null,alternativen:list<string>,sichtbare:list<array{family:string,pedigree:string}>}
     */
    private function elternInfo(Individual $person, string|null $gewuenscht): array
    {
        $liste    = [];
        $familien = [];

        foreach ($person->childFamilies() as $familie) {
            // childFamilies() filtert bei SHOW_PRIVATE_RELATIONSHIPS=1 nicht nach Zugriff: selbst prüfen.
            if (!$familie->canShow()) {
                continue;
            }

            $familien[$familie->xref()] = $familie;
            $liste[]                    = [
                'family'   => $familie->xref(),
                'pedigree' => $this->station_builder->pedigree($person, $familie),
                'sichtbar' => $this->hatSichtbareEltern($familie),
            ];
        }

        $wahl = self::elternWahl($liste, $gewuenscht);

        return [
            'vorhanden'    => $liste !== [] || $this->station_builder->hasParentLink($person),
            'familie'      => $wahl['gewaehlt'] === null ? null : $familien[$wahl['gewaehlt']],
            'alternativen' => $wahl['alternativen'],
            'sichtbare'    => array_values(array_map(
                static fn (array $eintrag): array => ['family' => $eintrag['family'], 'pedigree' => $eintrag['pedigree']],
                array_filter($liste, static fn (array $eintrag): bool => $eintrag['sichtbar']),
            )),
        ];
    }

    /**
     * Alle sichtbaren Elternfamilien der Mitte zum Umschalten – nur, wenn es eine Alternative zur gewählten gibt
     * (also ≥ 2 sichtbare, oder die gewählte ist verborgen und es gibt eine sichtbare).
     *
     * @param array{vorhanden:bool,familie:Family|null,alternativen:list<string>,sichtbare:list<array{family:string,pedigree:string}>} $eltern
     *
     * @return list<array{family:string,label:string}>
     */
    private function elternfamilienListe(array $eltern): array
    {
        if ($eltern['alternativen'] === []) {
            return [];
        }

        return array_map(
            static fn (array $eintrag): array => ['family' => $eintrag['family'], 'label' => StationBuilder::pedigreeLabel($eintrag['pedigree'])],
            $eltern['sichtbare'],
        );
    }

    /**
     * Die Elternknoten von $person (Schlüssel $key) und rekursiv deren Eltern bis Tiefe 3.
     *
     * @param array{vorhanden:bool,familie:Family|null,alternativen:list<string>,sichtbare:list<array{family:string,pedigree:string}>} $eltern
     * @param list<array<string,mixed>>                                                                                                  $knoten
     */
    private function vorfahren(array $eltern, string $key, int $tiefe, Kinship $kinship, array &$knoten): void
    {
        $familie = $eltern['familie'];
        $vater   = $familie?->husband(Auth::PRIV_HIDE);
        $mutter  = $familie?->wife(Auth::PRIV_HIDE);

        $slots = self::elternSlots(
            $eltern['vorhanden'],
            $vater instanceof Individual ? $vater->canShow() : null,
            $mutter instanceof Individual ? $mutter->canShow() : null,
        );

        foreach (['V' => $vater, 'M' => $mutter] as $slot => $person) {
            if ($slots[$slot] === self::FEHLT) {
                continue;
            }

            $kind_key = $key . '.' . $slot;

            if ($slots[$slot] === self::VERBORGEN || !$person instanceof Individual) {
                $knoten[] = ['key' => $kind_key, 'card' => ['visible' => false]];

                continue;
            }

            $eigene = $tiefe < self::TIEFE_OBEN ? $this->elternInfo($person, null) : null;
            $node   = ['key' => $kind_key, 'card' => PersonCard::make($person, $kinship)];

            if ($eigene !== null && $eigene['alternativen'] !== []) {
                $node['weitereEltern'] = true;
            }

            $knoten[] = $node;

            if ($eigene !== null) {
                $this->vorfahren($eigene, $kind_key, $tiefe + 1, $kinship, $knoten);
            }
        }
    }

    /**
     * Kinder der gewählten Ehe (alle, auch verborgene) mit Partner und Kindern ihrer ersten zählenden Ehe.
     *
     * @param list<array<string,mixed>> $knoten
     */
    private function nachkommen(Family $ehe, Kinship $kinship, array &$knoten): void
    {
        foreach ($this->family_builder->allChildren($ehe) as $i => $kind) {
            $key  = 'm.k' . $i;
            $card = PersonCard::make($kind, $kinship);

            // Verborgenes Kind: nur der Platzhalter, nichts darunter.
            if (!$card['visible']) {
                $knoten[] = ['key' => $key, 'card' => $card];

                continue;
            }

            $ehen = $this->family_builder->countedFamilies($kind);
            $node = ['key' => $key, 'card' => $card];

            if (count($ehen) >= 2) {
                $node['weitereEhe'] = true;
            }

            $knoten[] = $node;

            if ($ehen === []) {
                continue;
            }

            $partner = $ehen[0]->spouse($kind, Auth::PRIV_HIDE);

            if ($partner instanceof Individual) {
                $knoten[] = ['key' => $key . '.p', 'card' => PersonCard::make($partner, $kinship)];
            }

            foreach ($this->family_builder->allChildren($ehen[0]) as $j => $enkel) {
                $knoten[] = ['key' => $key . '.k' . $j, 'card' => PersonCard::make($enkel, $kinship)];
            }
        }
    }

    /**
     * Eine Elternfamilie ist umschaltbar, wenn sie selbst sichtbar ist und mindestens ein Elternteil sichtbar ist.
     */
    private function hatSichtbareEltern(Family $familie): bool
    {
        if (!$familie->canShow()) {
            return false;
        }

        $vater  = $familie->husband(Auth::PRIV_HIDE);
        $mutter = $familie->wife(Auth::PRIV_HIDE);

        return ($vater instanceof Individual && $vater->canShow()) || ($mutter instanceof Individual && $mutter->canShow());
    }
}
