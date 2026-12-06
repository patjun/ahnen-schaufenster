<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Jungbluth\AhnenSchaufenster\Service\Ansicht;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * POST /tree/tree1/schaufenster/api/ansicht (kontrast=an|aus, schrift=100|125|150|200, _csrf) → 204
 *
 * Den CSRF-Token prüft webtrees vorher (CheckCsrf): Bei falschem Token kommt eine Umleitung, keine Antwort von hier.
 * Anonym 401, ungültige oder fehlende Werte 400 (dann wird nichts gespeichert).
 */
class AnsichtApi implements RequestHandlerInterface
{
    public function __construct(private readonly Ansicht $ansicht)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        if (!Auth::check()) {
            return $this->antwort(StatusCodeInterface::STATUS_UNAUTHORIZED);
        }

        $kontrast = Validator::parsedBody($request)->string('kontrast', '');
        $schrift  = Validator::parsedBody($request)->string('schrift', '');

        $gespeichert = $this->ansicht->speichern(
            Auth::user(),
            $kontrast === '' ? null : $kontrast,
            $schrift === '' ? null : $schrift,
        );

        return $this->antwort($gespeichert ? StatusCodeInterface::STATUS_NO_CONTENT : StatusCodeInterface::STATUS_BAD_REQUEST);
    }

    private function antwort(int $status): ResponseInterface
    {
        return Registry::responseFactory()->response('', $status, ['cache-control' => 'no-store']);
    }
}
