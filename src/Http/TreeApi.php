<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\RelationshipService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Jungbluth\AhnenSchaufenster\Service\StartPerson;
use Jungbluth\AhnenSchaufenster\Service\TreeBuilder;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET /tree/tree1/schaufenster/api/baum → {graf: …} (docs/baum-json.md)
 *
 * Mitte ist immer der Betrachter (StartPerson::forUser(), ohne eigene Person die Ersatz-Startperson); keine Parameter.
 * Verwandtschaft und direkte Linie beziehen sich auf die mit dem Konto verknüpfte Person (ohne sie: leer bzw. false).
 */
class TreeApi implements RequestHandlerInterface
{
    public function __construct(
        private readonly StartPerson $start_person,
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

        $user  = Validator::attributes($request)->user();
        $mitte = $this->start_person->forUser($tree, $user);

        if (!$mitte instanceof Individual) {
            return $this->json(['error' => 'keine-person'], StatusCodeInterface::STATUS_FORBIDDEN);
        }

        $graf = $this->tree_builder->grafFuerBetrachter(
            $mitte,
            // Bezug nur auf die eigene, verknüpfte Person; ohne sie (Ersatz-Startperson) keine Verwandtschaft, keine direkte Linie.
            $this->start_person->ownRecord($tree, $user),
            $this->relationship_service,
        );

        return $this->json(['graf' => $graf]);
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
