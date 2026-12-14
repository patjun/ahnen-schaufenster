<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\RelationshipService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Jungbluth\AhnenSchaufenster\Service\FamilyBuilder;
use Jungbluth\AhnenSchaufenster\Service\Kinship;
use Jungbluth\AhnenSchaufenster\Service\StartPerson;
use Jungbluth\AhnenSchaufenster\Service\TreeBuilder;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET /tree/tree1/schaufenster/api/familie/{xref} → {family: …|null}
 *
 * Die linke Seite der Straße („Deine Familie“): Ehefamilien der Person mit Partner und Kindern. Verwandtschaft bezieht
 * sich immer auf die mit dem Konto verknüpfte Person (ohne sie: leer).
 */
class FamilyApi implements RequestHandlerInterface
{
    public function __construct(
        private readonly StartPerson $start_person,
        private readonly FamilyBuilder $family_builder,
        private readonly TreeBuilder $tree_builder,
        private readonly RelationshipService $relationship_service,
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        if (!Auth::check()) {
            return $this->json(['error' => 'anmeldung'], StatusCodeInterface::STATUS_UNAUTHORIZED);
        }

        $tree = Validator::attributes($request)->treeOptional();

        if (!$tree instanceof Tree) {
            return $this->json(['error' => 'kein-zugang'], StatusCodeInterface::STATUS_FORBIDDEN);
        }

        $user = Validator::attributes($request)->user();

        $mitte = $this->start_person->forUser($tree, $user);

        if (!$mitte instanceof Individual) {
            return $this->json(['error' => 'keine-person'], StatusCodeInterface::STATUS_FORBIDDEN);
        }

        // Bezug nur auf die eigene, verknüpfte Person; ohne sie (Ersatz-Startperson) keine Verwandtschaft.
        $viewer = $this->start_person->ownRecord($tree, $user);
        $xref   = Validator::attributes($request)->isXref()->string('xref', '');
        $person = $xref === '' ? null : Registry::individualFactory()->make($xref, $tree);

        // Unbekannt oder verborgen: dieselbe Antwort, damit nichts über die Existenz verraten wird.
        if (!$person instanceof Individual || !$person->canShow()) {
            return $this->json(['family' => null, 'hidden' => true]);
        }

        // Die Oberfläche ist deutsch: Daten und Beziehungsnamen in deutscher Form, unabhängig von der Kontosprache.
        $previous = I18N::languageTag();
        I18N::init('de');

        try {
            // „Im Baum zeigen“ nur an Personen, die der Baum von seiner Mitte aus erreicht.
            $kinship = new Kinship($this->relationship_service, $viewer, $this->tree_builder->erreichbar($mitte));
            $family  = $this->family_builder->forPerson($person, $kinship);
        } finally {
            I18N::init($previous);
        }

        // family:null ohne hidden: die Person ist sichtbar, hat aber keine zählende Familie.
        return $this->json(['family' => $family]);
    }

    /**
     * @param array<string,mixed> $data
     */
    private function json(array $data, int $status = StatusCodeInterface::STATUS_OK): ResponseInterface
    {
        // JSON_UNESCAPED_UNICODE (durch webtrees): Namen erscheinen im Klartext, nicht als \u-Folgen.
        return Registry::responseFactory()->response($data, $status, [
            'cache-control' => 'no-store',
        ]);
    }
}
