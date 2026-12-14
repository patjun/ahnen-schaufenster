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
 * Die Baum-Ansicht (Sanduhr): Gerüst, in das baum.js den Baum zeichnet. Der ganze Graph um die Mitte steckt in
 * data-graf (docs/baum-json.md); Aufklappen und Umschalten laufen im Browser, ohne Nachladen. Mitte ist der Betrachter
 * (StartPerson::forUser(), data-home), mit ?mitte= eine andere sichtbare Person.
 *
 * ?mitte=<XREF>: Graph um diese Person („★ Zur Mitte machen“). Verwandtschaft und direkte Linie bleiben auf den Betrachter
 * bezogen. Ist sie unbekannt, keine Person, verborgen oder die Form ungültig, zeigt die Seite (identisch für alle Fälle)
 * den eigenen Graphen und data-mitte-meldung (MELDUNG_UNSICHTBAR, wie die Straße bei ?start=).
 *
 * ?von=<XREF>: bisherige Mitte (setzt der Stern mit). Der Browser klappt den Weg zu ihr auf, damit man sieht, woher man
 * kommt; ist sie nicht im Graphen, still nichts. data-von trägt nur die geprüfte XREF-Form (ungültig: leer).
 *
 * ?person=<XREF>: Ziel, zu dem der Browser die Äste aufklappt (data-ziel: die geprüfte XREF-Form; ohne oder mit leerem
 * person= leer; bei ungültiger Form ZIEL_UNGUELTIG). Ob die Person im Graphen vorkommt, entscheidet erst der Browser; ist
 * sie nicht darin (nicht erreichbar, verborgen, unbekannt, ungültig), zeigt er data-meldung. Die Seite verrät damit nichts: sie hängt außer data-ziel nicht von ?person= ab.
 */
class TreePage implements RequestHandlerInterface
{
    use PageResponseTrait;

    /** Meldung, wenn die gewünschte Startperson (Straße ?start=) bzw. Mitte (Baum ?mitte=) nicht angezeigt werden kann (unbekannt und verborgen gleich). */
    public const string MELDUNG_UNSICHTBAR = 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.';

    /** Hinweis, den der Browser zeigt, wenn das Ziel (?person=) nicht im Graphen ist (nicht erreichbar, verborgen, unbekannt, ungültig gleich). */
    public const string MELDUNG_NICHT_IM_BAUM = 'Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie.';

    /** data-ziel bei ungültiger XREF-Form: keine XREF, kommt also nie im Graphen vor – der Browser zeigt den Hinweis. */
    public const string ZIEL_UNGUELTIG = '?';

    /**
     * Assets der Baum-Ansicht: wie die Straße, plus baum-modell.js und baum.js; Lebensweg und Karte laden bei Bedarf.
     * strasse.css liefert den gemeinsamen Kopf (Titel, Abmelden), baum.css den Baum.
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

        $mitte = $this->start_person->forUser($tree, $user);

        if (!$mitte instanceof Individual) {
            return $this->pageResponse($this->module, 'baum', $this->data(
                hinweis: 'Für dein Konto ist keine Person sichtbar.',
            ), assets: self::MESSAGE_ASSETS);
        }

        $home = $mitte;
        // Gewünschte Mitte: sichtbare Person oder – bei jeder Art von Fehlschlag, nicht unterscheidbar – der Betrachter.
        // Roh gelesen, damit auch ungültige Eingaben (isXref() liefert dafür '') die Meldung auslösen.
        $angefragt     = Validator::queryParams($request)->string('mitte', '');
        $xref          = Validator::queryParams($request)->isXref()->string('mitte', '');
        $andere        = $xref === '' ? null : $this->start_person->visible($tree, $xref);
        $mitte_meldung = '';

        if ($andere instanceof Individual) {
            $mitte = $andere;
        } elseif ($angefragt !== '') {
            $mitte_meldung = self::MELDUNG_UNSICHTBAR;
        }

        $graf = $this->tree_builder->grafFuerBetrachter(
            $mitte,
            // Bezug nur auf die eigene, verknüpfte Person; bei einer Ersatz-Startperson gibt es keinen Betrachter.
            $this->start_person->ownRecord($tree, $user),
            $this->relationship_service,
        );

        return $this->pageResponse($this->module, 'baum', $this->data(
            graf: ['graf' => $graf],
            ziel: $this->ziel($request),
            von: Validator::queryParams($request)->isXref()->string('von', ''),
            home: $home->xref(),
            mitte_meldung: $mitte_meldung,
        ), assets: self::ASSETS);
    }

    /**
     * data-ziel aus ?person=: die XREF bei gültiger Form, ZIEL_UNGUELTIG bei ungültiger, leer ohne Angabe. Nur die Form wird
     * geprüft, nicht die Person: sonst unterschiede sich die Seite für verborgen, unbekannt und nicht erreichbar.
     */
    private function ziel(ServerRequestInterface $request): string
    {
        $angefragt = Validator::queryParams($request)->string('person', '');
        $xref      = Validator::queryParams($request)->isXref()->string('person', '');

        return $angefragt !== '' && $xref === '' ? self::ZIEL_UNGUELTIG : $xref;
    }

    /**
     * @param array<string,mixed>|null $graf Antwort im Format der TreeApi ({graf: …})
     *
     * @return array<string,mixed>
     */
    private function data(
        string $hinweis = '',
        array|null $graf = null,
        string $ziel = '',
        string $von = '',
        string $home = '',
        string $mitte_meldung = '',
    ): array {
        return [
            'hinweis'       => $hinweis,
            'graf'          => $graf,
            'ziel'          => $ziel,
            'von'           => $von,
            'home'          => $home,
            'mitte_meldung' => $mitte_meldung,
            'meldung'       => self::MELDUNG_NICHT_IM_BAUM,
            'baum_url'      => route(self::class),
            'strasse_url'   => route(StreetPage::class),
        ] + $this->gemeinsameDaten($this->module);
    }
}
