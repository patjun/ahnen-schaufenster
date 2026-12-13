<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Services\RelationshipService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Jungbluth\AhnenSchaufenster\SchaufensterModule;
use Jungbluth\AhnenSchaufenster\Service\Kinship;
use Jungbluth\AhnenSchaufenster\Service\PersonCard;
use Jungbluth\AhnenSchaufenster\Service\StartPerson;
use Jungbluth\AhnenSchaufenster\Service\TreeBuilder;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function redirect;
use function route;

/**
 * Die Straße: Startfenster (serverseitig als JSON) und Gerüst, in das street.js die Stationen nachlädt.
 * Bezug ist immer der angemeldete Benutzer.
 *
 * ?start=<XREF>: die Straße beginnt bei dieser Person (wie nach „Zur Hauptperson machen“; nichts wird gemerkt). Ist sie
 * unbekannt, keine Person oder verborgen, zeigt die Seite (identisch für alle drei Fälle) den eigenen Datensatz bzw. die
 * Ersatz-Startperson und dieselbe Meldung wie die Baum-Seite. „Nach Hause“ führt immer zur eigenen Person (data-home-card).
 */
class StreetPage implements RequestHandlerInterface
{
    use PageResponseTrait;

    /** Platzhalter in der API-Adresse, den das Frontend durch die XREF ersetzt. */
    public const string XREF_PLACEHOLDER = 'XREF-PLATZHALTER';

    /** Assets der Straße: Stylesheets, Import-Map der ES-Module, Einstieg. Leaflet lädt map.js erst bei Bedarf. */
    private const array ASSETS = [
        'css'        => ['css/strasse.css', 'css/leben.css'],
        'import_map' => [
            'schaufenster/dom.js'    => 'js/dom.js',
            'schaufenster/model.js'  => 'js/model.js',
            'schaufenster/karte.js'  => 'js/karte.js',
            'schaufenster/street.js' => 'js/street.js',
            'schaufenster/descendants.js' => 'js/descendants.js',
            'schaufenster/baum-modell.js' => 'js/baum-modell.js',
            'schaufenster/life.js'   => 'js/life.js',
            'schaufenster/map.js'    => 'js/map.js',
            'schaufenster/abmelden.js' => 'js/abmelden.js',
            'schaufenster/ansicht.js'  => 'js/ansicht.js',
        ],
        'script'     => 'js/main.js',
    ];

    /** Hinweisseiten (kein Zugang, keine sichtbare Person): nur das Abmelden. */
    private const array MESSAGE_ASSETS = ['script' => 'js/abmelden.js'];

    public function __construct(
        private readonly SchaufensterModule $module,
        private readonly StartPerson $start_person,
        private readonly TreeBuilder $tree_builder,
        private readonly RelationshipService $relationship_service,
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        if (!Auth::check()) {
            return redirect(route(LoginPage::class));
        }

        $tree = Validator::attributes($request)->treeOptional();
        $user = Validator::attributes($request)->user();

        // Angemeldet, aber der Baum ist für dieses Konto unsichtbar (kein Rollenzugang): Hinweis statt Umleitungsschleife.
        if (!$tree instanceof Tree) {
            return $this->pageResponse($this->module, 'street', $this->data(
                tree: SchaufensterModule::TREE_NAME,
                hinweis: 'Dein Konto hat noch keinen Zugang zum Stammbaum.',
            ), assets: self::MESSAGE_ASSETS);
        }

        $start = $this->start_person->forUser($tree, $user);

        if (!$start instanceof Individual) {
            return $this->pageResponse($this->module, 'street', $this->data(
                tree: $tree->name(),
                hinweis: 'Für dein Konto ist keine Person sichtbar.',
            ), assets: self::MESSAGE_ASSETS);
        }

        // Gewünschter Anfang: sichtbare Person oder – bei jeder Art von Fehlschlag, nicht unterscheidbar – die Startperson.
        // Roh gelesen, damit auch ungültige Eingaben (isXref() liefert dafür '') die Meldung auslösen und nicht still ignoriert werden.
        $angefragt = Validator::queryParams($request)->string('start', '');
        $xref      = Validator::queryParams($request)->isXref()->string('start', '');
        $anfang    = $xref === '' ? null : $this->start_person->visible($tree, $xref);
        $meldung   = '';

        if (!$anfang instanceof Individual) {
            $meldung = $angefragt === '' ? '' : TreePage::MELDUNG_UNSICHTBAR;
            $anfang  = $start;
        }

        // Die Oberfläche ist deutsch: Daten und Beziehungsnamen in deutscher Form, unabhängig von der Kontosprache.
        $previous = I18N::languageTag();
        I18N::init('de');

        try {
            // Bezug nur auf die eigene, verknüpfte Person; bei einer Ersatz-Startperson gibt es keinen Betrachter.
            // „Im Baum zeigen“ nur an Personen, die der Baum von seiner Mitte (Startperson des Kontos) aus erreicht.
            $kinship = new Kinship(
                $this->relationship_service,
                $this->start_person->ownRecord($tree, $user),
                $this->tree_builder->erreichbar($start),
            );
            $card    = PersonCard::make($anfang, $kinship);
            $home    = $anfang->xref() === $start->xref() ? $card : PersonCard::make($start, $kinship);
        } finally {
            I18N::init($previous);
        }

        return $this->pageResponse($this->module, 'street', $this->data(
            tree: $tree->name(),
            start: $anfang->xref(),
            card: $card,
            home: $home,
            meldung: $meldung,
        ), assets: self::ASSETS);
    }

    /**
     * @param array<string,mixed>|null $card Karte der Startperson
     * @param array<string,mixed>|null $home Karte der eigenen Person bzw. Ersatz-Startperson
     *
     * @return array<string,mixed>
     */
    private function data(
        string $tree,
        string $hinweis = '',
        string $start = '',
        array|null $card = null,
        array|null $home = null,
        string $meldung = '',
    ): array {
        return [
            'start'       => $start,
            'tree'        => $tree,
            'hinweis'     => $hinweis,
            'card'        => $card,
            'home'        => $home,
            'meldung'     => $meldung,
            'baum_url'    => route(TreePage::class),
            'api'         => route(StationApi::class, ['xref' => self::XREF_PLACEHOLDER]),
            'familie'     => route(FamilyApi::class, ['xref' => self::XREF_PLACEHOLDER]),
        ] + $this->gemeinsameDaten($this->module);
    }
}
