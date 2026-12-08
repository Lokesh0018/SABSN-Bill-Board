<?php
/**
 * LOCAL TEST SERVER ONLY (php -S). Copies the protections of the .htaccess files,
 * so security tests on this laptop match the real Hostinger server.
 *   server/        PHP API + uploads (same folder layout as on Hostinger)
 *   client/dist/   the built web app (cd client && npm run build)
 * Start: dev/start-server.sh   (for UI work use `npm run dev` in client/: it proxies /api here)
 */
$root = realpath(__DIR__ . '/../server');
$web = realpath(__DIR__ . '/../client/dist') ?: null;
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?? '/');

$deny = function () { http_response_code(403); header('Content-Type: text/plain'); echo 'Forbidden'; return true; };

if (str_contains($path, "\0") || preg_match('#(^|/)\.#', $path)) return $deny();
if (preg_match('#^/(sql|tests|\.git|\.dev|api/lib)(/|$)#i', $path)) return $deny();
if (preg_match('#^/config\.php$#i', $path)) return $deny();
if (preg_match('#\.(sql|md|log|ini|bak|sh|py|dist|lock|env|yml|yaml|zip|tar|gz|7z|rar)$#i', $path)) return $deny();
if (preg_match('#^/uploads/#i', $path) && !preg_match('#^/uploads/products/(s\d{1,7}/)?[a-f0-9]{24}\.jpg$#i', $path)) return $deny();

$csp = "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.razorpay.com; font-src 'self'; connect-src 'self' https://*.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Cross-Origin-Opener-Policy: same-origin-allow-popups');
header('Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com"), usb=(self), serial=(self), bluetooth=(self)');
header('Content-Security-Policy: ' . $csp);

if ($path === '/api/' || $path === '/api/index.php' || $path === '/api') {
    chdir($root . '/api');
    require $root . '/api/index.php';
    return true;
}
if (preg_match('#^/api/(rzp|tg|legal)\.php$#', $path, $m)) {   // Razorpay + Telegram entry points, legal page
    chdir($root . '/api');
    require $root . '/api/' . $m[1] . '.php';
    return true;
}
if (preg_match('#\.php$#i', $path)) return $deny();     // no other PHP file may run

$types = ['html' => 'text/html; charset=utf-8', 'css' => 'text/css', 'js' => 'text/javascript', 'json' => 'application/json', 'webmanifest' => 'application/manifest+json',
          'jpg' => 'image/jpeg', 'png' => 'image/png', 'svg' => 'image/svg+xml', 'woff2' => 'font/woff2', 'ico' => 'image/x-icon', 'txt' => 'text/plain'];
$send = function (string $file) use ($types) {
    header('Cache-Control: no-cache');
    header('Content-Type: ' . ($types[strtolower(pathinfo($file, PATHINFO_EXTENSION))] ?? 'application/octet-stream'));
    readfile($file);
    return true;
};
$inside = fn(?string $base, string $p) => $base && ($f = realpath($base . $p)) && str_starts_with($f, $base) && is_file($f) ? $f : null;

if ($path !== '/' && ($f = $inside($root, $path))) return $send($f);          // uploads, robots.txt
if ($web && $path !== '/' && ($f = $inside($web, $path))) return $send($f);   // built web app files
if (preg_match('#^/(api|uploads)/#', $path) || preg_match('#\.[a-z0-9]{2,5}$#i', $path)) { http_response_code(404); echo 'Not found'; return true; }
if (!$web || !is_file($web . '/index.html')) { http_response_code(503); header('Content-Type: text/plain'); echo "Web app not built yet: run `npm run build` in client/ (or use `npm run dev`)."; return true; }
return $send($web . '/index.html');                                           // every screen URL → the web app
