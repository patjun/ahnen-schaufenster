<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Services\RelationshipService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Jungbluth\AhnenSchaufenster\SchaufensterModule;
use Jungbluth\AhnenSchaufenster\Service\StartPerson;
use Jungbluth\AhnenSchaufenster\Service\TreeBuilder;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function redirect;
use function route;

/**
 * Die Baum-Ansicht (Sanduhr): Gerüst, in das baum.js den Baum zeichnet. Der Baum der Mitte steckt schon im Seitenkopf
 * (data-baum), die weiteren Mitten lädt die Seite über TreeApi nach. Bezug ist immer der angemeldete Benutzer.
 *
 * ?mitte=<XREF>: die Person in der Mitte. Ist sie unbekannt, keine Person oder verborgen, zeigt die Seite (identisch für
 * alle drei Fälle) den eigenen Datensatz bzw. die Ersatz-Startperson und eine Meldung.
 */
class TreePage implements RequestHandlerInterface
{
    use PageResponseTrait;

    /** Meldung, wenn die gewünschte Mitte nicht angezeigt werden kann (für unbekannt und verborgen gleich). */
    public const string MELDUNG_UNSICHTBAR = 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.';

    /**
     * Assets der Baum-Ansicht: wie die Straße, plus baum-modell.js und baum.js; Lebensweg und Karte laden bei Bedarf.
     * strasse.css liefert den gemeinsamen Kopf (Titel, „⌂ Nach Hause“, Abmelden), baum.css den Baum.
     */
    private const array ASSETS = [
        'css'        => ['css/strasse.css', 'css/baum.css', 'css/leben.css'],
        'import_map' => [
            'schaufenster/dom.js'         => 'js/dom.js',
            'schaufenster/model.js'       => 'js/model.js',
            'schaufenster/karte.js'       => 'js/karte.js',
            'schaufenster/life.js'        => 'js/life.js',
            'schaufenster/map.js'         => 'js/map.js',
            'schaufenster/abmelden.js'    => 'js/abmelden.js',
            'schaufenster/ansicht.js'     => 'js/ansicht.js',
            'schaufenster/baum-modell.js' => 'js/baum-modell.js',
            'schaufenster/baum.js'        => 'js/baum.js',
        ],
        'script'     => 'js/baum.js',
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
            return $this->pageResponse($this->module, 'baum', $this->data(
                hinweis: 'Dein Konto hat noch keinen Zugang zum Stammbaum.',
            ), assets: self::MESSAGE_ASSETS);
        }

        $start = $this->start_person->forUser($tree, $user);

        if (!$start instanceof Individual) {
            return $this->pageResponse($this->module, 'baum', $this->data(
                hinweis: 'Für dein Konto ist keine Person sichtbar.',
            ), assets: self::MESSAGE_ASSETS);
        }

        // Gewünschte Mitte: sichtbare Person oder – bei jeder Art von Fehlschlag, nicht unterscheidbar – die Startperson.
        // Roh gelesen, damit auch ungültige Eingaben (isXref() liefert dafür '') die Meldung auslösen und nicht still ignoriert werden.
        $angefragt = Validator::queryParams($request)->string('mitte', '');
        $xref      = Validator::queryParams($request)->isXref()->string('mitte', '');
        $mitte     = $xref === '' ? null : $this->start_person->visible($tree, $xref);
        $meldung   = '';

        if (!$mitte instanceof Individual) {
            $meldung = $angefragt === '' ? '' : self::MELDUNG_UNSICHTBAR;
            $mitte   = $start;
        }

        $baum = $this->tree_builder->buildFuerBetrachter(
            $mitte,
            // Bezug nur auf die eigene, verknüpfte Person; bei einer Ersatz-Startperson gibt es keinen Betrachter.
            $this->start_person->ownRecord($tree, $user),
            $this->relationship_service,
            // Nur die Mitte gehört in die Adresse: Neuladen und geteilte Links zeigen die Grundstellung (erste Ehe, leibliche Eltern).
            null,
            null,
        );

        return $this->pageResponse($this->module, 'baum', $this->data(
            baum: ['baum' => $baum],
            mitte: $mitte->xref(),
            meldung: $meldung,
            home: $start->xref(),
        ), assets: self::ASSETS);
    }

    /**
     * @param array<string,mixed>|null $baum Antwort im Format der TreeApi
     *
     * @return array<string,mixed>
     */
    private function data(string $hinweis = '', array|null $baum = null, string $mitte = '', string $meldung = '', string $home = ''): array
    {
        return [
            'hinweis'     => $hinweis,
            'baum'        => $baum,
            'mitte'       => $mitte,
            'meldung'     => $meldung,
            'home'        => $home,
            'api'         => route(TreeApi::class, ['xref' => StreetPage::XREF_PLACEHOLDER]),
            'baum_url'    => route(self::class),
            'strasse_url' => route(StreetPage::class),
        ] + $this->gemeinsameDaten($this->module);
    }
}
