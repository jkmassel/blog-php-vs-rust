<?php
declare(strict_types=1);

const STATUSES = ['public', 'private', 'archived'];

/**
 * Returns the request's database connection, opening it on first use.
 */
function db(): PDO
{
    static $pdo = null;

    return $pdo ??= new PDO(
        sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', getenv('DB_HOST'), getenv('DB_NAME')),
        getenv('DB_USER'),
        getenv('DB_PASSWORD'),
        [
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            // Off by default, as in WordPress and Laravel: each request opens its own connection.
            PDO::ATTR_PERSISTENT => getenv('DB_PERSISTENT') === '1',
        ],
    );
}

function e(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

/**
 * Renders a view inside the layout and ends the request.
 */
function render(string $view, array $vars = [], int $status = 200): never
{
    http_response_code($status);
    extract($vars);

    ob_start();
    require __DIR__ . "/../views/$view.php";
    $content = ob_get_clean();

    require __DIR__ . '/../views/layout.php';
    exit;
}

function redirect(string $location, int $status = 302): never
{
    header("Location: $location", true, $status);
    exit;
}

function not_found(): never
{
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit("Not found\n");
}

/**
 * Ends the request with 401 unless it carries the guide's HTTP Basic credentials.
 */
function require_basic_auth(): void
{
    $name     = $_SERVER['PHP_AUTH_USER'] ?? '';
    $password = $_SERVER['PHP_AUTH_PW'] ?? '';

    if (hash_equals('dhh', $name) && hash_equals('secret', $password)) {
        return;
    }

    http_response_code(401);
    header('WWW-Authenticate: Basic realm="Application"');
    header('Content-Type: text/plain; charset=utf-8');
    exit("HTTP Basic: Access denied.\n");
}

function csrf_is_signed(string $token): bool
{
    $parts = explode('.', $token, 2);

    return count($parts) === 2
        && hash_equals(hash_hmac('sha256', $parts[0], getenv('SECRET_KEY_BASE')), $parts[1]);
}

/**
 * Returns the token forms must send back. Reuses the visitor's cookie, or sets a new one.
 */
function csrf_token(): string
{
    static $token = null;

    if ($token !== null) {
        return $token;
    }

    $cookie = $_COOKIE['csrf_token'] ?? '';

    if (is_string($cookie) && csrf_is_signed($cookie)) {
        return $token = $cookie;
    }

    $nonce = bin2hex(random_bytes(16));
    $token = $nonce . '.' . hash_hmac('sha256', $nonce, getenv('SECRET_KEY_BASE'));
    header("Set-Cookie: csrf_token=$token; Path=/; HttpOnly; SameSite=Lax");

    return $token;
}

/**
 * Ends the request with 422 unless the form's token matches the visitor's signed cookie.
 */
function verify_csrf(): void
{
    $cookie = $_COOKIE['csrf_token'] ?? '';
    $form   = $_POST['authenticity_token'] ?? '';

    if (is_string($cookie) && is_string($form) && csrf_is_signed($cookie) && hash_equals($cookie, $form)) {
        return;
    }

    http_response_code(422);
    header('Content-Type: text/plain; charset=utf-8');
    exit("Can't verify CSRF token authenticity.\n");
}

/**
 * Returns one field of a posted form such as article[title], or '' when it is missing.
 */
function form_field(string $form, string $field): string
{
    $value = $_POST[$form][$field] ?? '';

    return is_string($value) ? $value : '';
}
