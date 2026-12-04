<?php
// GREEN_TRACK_API_COMPLETE_BUILD_2026_12_03
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require_once __DIR__ . '/conexion.php';

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $https,
    'httponly' => true,
    'samesite' => 'Lax'
]);

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}

function out(array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode(
        $data,
        JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE
    );
    exit;
}

function input(): array {
    $data = json_decode(file_get_contents('php://input') ?: '[]', true);
    return is_array($data) ? $data : [];
}

function needTeam(PDO $pdo): array {
    $id = (int)($_SESSION['team_id'] ?? 0);

    if ($id < 1) {
        out(['ok' => false, 'error' => 'Tu sesión terminó. Inicia sesión nuevamente.'], 401);
    }

    $q = $pdo->prepare(
        'SELECT id_equipo, ciclo_escolar, grupo, numero_equipo
         FROM equipos
         WHERE id_equipo = :id'
    );
    $q->execute(['id' => $id]);
    $team = $q->fetch();

    if (!$team) {
        out(['ok' => false, 'error' => 'Equipo no encontrado.'], 401);
    }

    return $team;
}

function needTeacher(): void {
    if (($_SESSION['teacher'] ?? false) !== true) {
        out(['ok' => false, 'error' => 'Se requiere acceso docente.'], 401);
    }
}

function ownCrop(PDO $pdo, int $crop, int $team): void {
    $q = $pdo->prepare(
        'SELECT 1
         FROM cultivos
         WHERE id_cultivo = :crop AND id_equipo = :team'
    );
    $q->execute(['crop' => $crop, 'team' => $team]);

    if (!$q->fetchColumn()) {
        out(['ok' => false, 'error' => 'Ese cultivo no pertenece a tu equipo.'], 403);
    }
}

try {
    $action = $_GET['action'] ?? '';

    if ($action === 'health') {
        $pdo = db();
        out([
            'ok' => true,
            'database' => 'connected',
            'server' => 'GreenTrack API',
            'postgresql' => 'PostgreSQL conectado'
        ]);
    }

    $pdo = db();
    $in = input();

    if ($action === 'login') {
        $key = trim((string)($in['clave'] ?? ''));
