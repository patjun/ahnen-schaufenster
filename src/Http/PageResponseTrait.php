<?php

declare(strict_types=1);

namespace Jungbluth\AhnenSchaufenster\Http;

use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\RequestHandlers\Logout;
use Fisharebest\Webtrees\Registry;
use Jungbluth\AhnenSchaufenster\Service\Ansicht;
use Jungbluth\AhnenSchaufenster\SchaufensterModule;
use Psr\Http\Message\ResponseInterface;

use function csrf_token;
use function route;
use function view;

/**
 * Rendert eine Seite im eigenen Schaufenster-Gerüst (nicht im webtrees-Layout).
 */
trait PageResponseTrait
{
    /**
     * Seitenwerte, die Straße und Baum gemeinsam brauchen: Lebensweg-Route (mit Platzhalter für die XREF), Leaflet,
     * Anmelde- und Abmelde-Adresse, Silhouetten.
     *
     * @return array{leben:string,leaflet:array{js:string,css:string},login:string,abmelden:string,silhouetten:array<string,string>}
     */
    private function gemeinsameDaten(SchaufensterModule $module): array
    {
        return [
            'leben'       => route(LifeApi::class, ['xref' => StreetPage::XREF_PLACEHOLDER]),
            'leaflet'     => [
                'js'  => $module->assetUrl('vendor/leaflet/leaflet.js'),
                'css' => $module->assetUrl('vendor/leaflet/leaflet.css'),
            ],
            'login'       => route(LoginPage::class),
            // webtrees' eigene Abmeldung (POST, von der CSRF-Prüfung ausgenommen).
            'abmelden'    => route(Logout::class),
            'silhouetten' => [
                'M' => $module->assetUrl('img/silhouette-m.svg'),
                'F' => $module->assetUrl('img/silhouette-f.svg'),
                'U' => $module->assetUrl('img/silhouette-u.svg'),
            ],
        ];
    }

    /**
     * @param array<string,mixed>  $data
     * @param array{css?:list<string>,import_map?:array<string,string>,script?:string} $assets
     *        weitere Stylesheets (Asset-Pfade), Import-Map (Name → Asset-Pfad) und Einstiegsskript (Asset-Pfad)
     */
    private function pageResponse(
        SchaufensterModule $module,
        string $view,
        array $data,
        int $status = StatusCodeInterface::STATUS_OK,
        array $assets = []
    ): ResponseInterface {
        $content = view(SchaufensterModule::VIEW_NAMESPACE . '::' . $view, $data);

        $css_urls = [$module->assetUrl('css/schaufenster.css')];
        foreach ($assets['css'] ?? [] as $css) {
            $css_urls[] = $module->assetUrl($css);
        }

        // Die Asset-Route von webtrees trägt den Dateipfad als Query-Parameter: relative ES-Importe ("./model.js")
        // lösen dort nicht auf. Deshalb importieren die Module einander über Namen aus dieser Import-Map.
        $import_map = [];
        foreach ($assets['import_map'] ?? [] as $name => $asset) {
            $import_map[$name] = $module->assetUrl($asset);
        }

        // Angemeldet: Kontowerte der Ansicht in den Seitenkopf (kein Aufblitzen); leer = Kopf-Skript nimmt den Browserwert.
        $ansicht = Auth::check() ? (new Ansicht())->fuerSeite(Auth::user()) : ['kontrast' => '', 'schrift' => ''];

        $html = view(SchaufensterModule::VIEW_NAMESPACE . '::layout', [
            'title'      => 'Ahnen-Schaufenster',
            'kopf_url'   => $module->assetUrl('js/kopf.js'),
            'kontrast'   => $ansicht['kontrast'],
            'schrift'    => $ansicht['schrift'],
            'csrf'       => Auth::check() ? csrf_token() : '',
            // Ansicht-Menü (Schablone + Skript) nur für Angemeldete; die Anmeldeseite bekommt es erst in 0.2.1.
            'menue'      => Auth::check() ? view(SchaufensterModule::VIEW_NAMESPACE . '::ansicht-menue', [
                'api'       => route(AnsichtApi::class, ['tree' => SchaufensterModule::TREE_NAME]),
                'anmeldung' => route(LoginPage::class, ['abgelaufen' => '1']),
            ]) : '',
            'ansicht_url' => $module->assetUrl('js/ansicht.js'),
            'css_urls'   => $css_urls,
            'import_map' => $import_map,
            'script_url' => isset($assets['script']) ? $module->assetUrl($assets['script']) : '',
            'content'    => $content,
        ]);

        return Registry::responseFactory()->response($html, $status, [
            // Seiten enthalten Anmeldezustand und Personendaten: nicht zwischenspeichern.
            'cache-control' => 'no-store',
        ]);
    }
}
