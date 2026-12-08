<?php
declare(strict_types=1);

require __DIR__ . '/../src/http.php';
require __DIR__ . '/../src/Article.php';
require __DIR__ . '/../src/Comment.php';
require __DIR__ . '/../src/controllers.php';

$path   = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];

// HTML forms can only POST, so edit and delete forms name the method they mean in a hidden field.
if ($method === 'POST' && isset($_POST['_method'])) {
    $method = strtoupper((string) $_POST['_method']);
}

$route = "$method $path";

match (true) {
    $route === 'GET /', $route === 'GET /articles' => articles_index(),
    $route === 'GET /articles/new' => articles_new(),
    $route === 'POST /articles' => articles_create(),
    preg_match('#^GET /articles/(\d+)$#', $route, $m) === 1 => articles_show((int) $m[1]),
    preg_match('#^GET /articles/(\d+)/edit$#', $route, $m) === 1 => articles_edit((int) $m[1]),
    preg_match('#^(PATCH|PUT) /articles/(\d+)$#', $route, $m) === 1 => articles_update((int) $m[2]),
    preg_match('#^DELETE /articles/(\d+)$#', $route, $m) === 1 => articles_destroy((int) $m[1]),
    preg_match('#^POST /articles/(\d+)/comments$#', $route, $m) === 1 => comments_create((int) $m[1]),
    preg_match('#^DELETE /articles/(\d+)/comments/(\d+)$#', $route, $m) === 1 => comments_destroy((int) $m[1], (int) $m[2]),
    default => not_found(),
};
