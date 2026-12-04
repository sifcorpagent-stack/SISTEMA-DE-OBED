
<?php
declare(strict_types=1);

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

function out(array $data, int $status = 200): never {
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
         FROM equipos WHERE id_equipo = :id'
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
        'SELECT 1 FROM cultivos
         WHERE id_cultivo = :c AND id_equipo = :e'
    );
    $q->execute(['c' => $crop, 'e' => $team]);

    if (!$q->fetchColumn()) {
        out(['ok' => false, 'error' => 'Ese cultivo no pertenece a tu equipo.'], 403);
    }
}

function positiveId($value): int|false {
    $id = filter_var($value, FILTER_VALIDATE_INT);
    return ($id !== false && $id > 0) ? $id : false;
}

try {
    $action = $_GET['action'] ?? '';
    $pdo = db();
    $in = input();

    /* CONEXIÓN */
    if ($action === 'health') {
        out([
            'ok' => true,
            'database' => 'connected',
            'server' => 'GreenTrack API',
            'postgresql' => 'PostgreSQL conectado'
        ]);
    }

    /* INICIO DE SESIÓN DE EQUIPO */
    if ($action === 'login') {
        $key = trim((string)($in['clave'] ?? ''));

        if ($key === '') {
            out(['ok' => false, 'error' => 'Escribe la clave de acceso.'], 422);
        }

        $q = $pdo->prepare(
            'SELECT id_equipo, ciclo_escolar, grupo, numero_equipo
             FROM equipos WHERE clave_acceso = :key LIMIT 1'
        );
        $q->execute(['key' => $key]);
        $team = $q->fetch();

        if (!$team) {
            out(['ok' => false, 'error' => 'Clave incorrecta. Verifica la clave de tu equipo.'], 401);
        }

        session_regenerate_id(true);
        $_SESSION = ['team_id' => (int)$team['id_equipo']];

        out(['ok' => true, 'team' => $team]);
    }

    /* CERRAR SESIÓN DE EQUIPO */
    if ($action === 'logout') {
        $_SESSION = [];

        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $p['path'],
                'domain' => $p['domain'],
                'secure' => $p['secure'],
                'httponly' => $p['httponly'],
                'samesite' => 'Lax'
            ]);
        }

        session_destroy();
        out(['ok' => true]);
    }

    /* DATOS DEL EQUIPO */
    if ($action === 'team') {
        $team = needTeam($pdo);
        out(['ok' => true, 'team' => $team]);
    }

    /* TABLERO PÚBLICO */
    if ($action === 'public_dashboard') {
        $group = trim((string)($in['grupo'] ?? ''));
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));

        $sql = "
            SELECT
                c.id_cultivo,
                c.nombre_planta,
                c.fecha_siembra,
                c.fecha_cosecha,
                c.estado_actual,
                e.grupo,
                e.numero_equipo,
                e.ciclo_escolar,
                s.nombre_especie,
                g.altura_cm
            FROM cultivos c
            JOIN equipos e ON e.id_equipo = c.id_equipo
            LEFT JOIN especies s ON s.id_especie = c.id_especie
            LEFT JOIN LATERAL (
                SELECT b.altura_cm
                FROM bitacora_crecimiento b
                WHERE b.id_cultivo = c.id_cultivo
                ORDER BY b.fecha_registro DESC, b.id_bitacora DESC
                LIMIT 1
            ) g ON TRUE
            WHERE (:grupo_filtro = '' OR e.grupo::text = :grupo_valor)
              AND (:ciclo_filtro = '' OR e.ciclo_escolar::text = :ciclo_valor)
            ORDER BY e.grupo, e.numero_equipo, c.id_cultivo
        ";

        $q = $pdo->prepare($sql);
        $q->execute([
            'grupo_filtro' => $group,
            'grupo_valor' => $group,
            'ciclo_filtro' => $cycle,
            'ciclo_valor' => $cycle
        ]);

        $crops = $q->fetchAll();

        $filters = $pdo->query(
            'SELECT DISTINCT grupo::text AS grupo,
             ciclo_escolar::text AS ciclo
             FROM equipos ORDER BY grupo, ciclo'
        )->fetchAll();

        out([
            'ok' => true,
            'cultivos' => $crops,
            'filtros' => [
                'grupos' => array_values(array_unique(array_column($filters, 'grupo'))),
                'ciclos' => array_values(array_unique(array_column($filters, 'ciclo')))
            ]
        ]);
    }

    /* TABLERO PRIVADO */
    if ($action === 'dashboard') {
        $team = needTeam($pdo);

        $q = $pdo->prepare("
            SELECT
                c.id_cultivo,
                c.nombre_planta,
                c.fecha_siembra,
                c.fecha_cosecha,
                c.estado_actual,
                s.nombre_especie,
                g.altura_cm,
                g.fecha_medicion
            FROM cultivos c
            LEFT JOIN especies s ON s.id_especie = c.id_especie
            LEFT JOIN LATERAL (
                SELECT
                    b.altura_cm,
                    b.fecha_registro AS fecha_medicion
                FROM bitacora_crecimiento b
                WHERE b.id_cultivo = c.id_cultivo
                ORDER BY b.fecha_registro DESC, b.id_bitacora DESC
                LIMIT 1
            ) g ON TRUE
            WHERE c.id_equipo = :team
            ORDER BY c.id_cultivo
        ");

        $q->execute(['team' => $team['id_equipo']]);

        out([
            'ok' => true,
            'cultivos' => $q->fetchAll()
        ]);
    }

    /* ACCESO DOCENTE */
    if ($action === 'teacher_login') {
        $configured = getenv('TEACHER_PASSWORD') ?: '';
        $password = (string)($in['password'] ?? '');

        if ($configured === '' || !hash_equals($configured, $password)) {
            out([
                'ok' => false,
                'error' => 'Clave docente incorrecta o no configurada en Render.'
            ], 401);
        }

        session_regenerate_id(true);
        $_SESSION = ['teacher' => true];

        out(['ok' => true]);
    }

    /* CERRAR SESIÓN DOCENTE */
    if ($action === 'teacher_logout') {
        $_SESSION = [];
        session_destroy();
        out(['ok' => true]);
    }

    /* INFORMACIÓN ADMINISTRATIVA */
    if ($action === 'admin_data') {
        needTeacher();

        $species = $pdo->query(
            'SELECT id_especie, nombre_especie,
             dias_cosecha_aprox, notas_cuidado
             FROM especies ORDER BY nombre_especie'
        )->fetchAll();

        $teams = $pdo->query(
            'SELECT id_equipo, ciclo_escolar, grupo,
             numero_equipo, integrantes
             FROM equipos
             ORDER BY ciclo_escolar, grupo, numero_equipo'
        )->fetchAll();

        out([
            'ok' => true,
            'especies' => $species,
            'equipos' => $teams
        ]);
    }

    /* CREAR ESPECIE */
    if ($action === 'create_species') {
        needTeacher();

        $name = trim((string)($in['nombre_especie'] ?? ''));
        $days = filter_var(
            $in['dias_cosecha_aprox'] ?? null,
            FILTER_VALIDATE_INT
        );
        $notes = trim((string)($in['notas_cuidado'] ?? ''));

        if ($name === '' || $days === false || $days < 1) {
            out(['ok' => false, 'error' => 'Completa el nombre y los días aproximados de cosecha.'], 422);
        }

        $q = $pdo->prepare(
            'INSERT INTO especies
             (nombre_especie, dias_cosecha_aprox, notas_cuidado)
             VALUES (:n, :d, :t)'
        );
        $q->execute(['n' => $name, 'd' => $days, 't' => $notes]);

        out(['ok' => true]);
    }

    /* CREAR EQUIPO */
    if ($action === 'create_team') {
        needTeacher();

        $id = positiveId($in['id_equipo'] ?? null);
        $number = positiveId($in['numero_equipo'] ?? null);
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));
        $group = trim((string)($in['grupo'] ?? ''));
        $members = trim((string)($in['integrantes'] ?? ''));
        $key = trim((string)($in['clave_acceso'] ?? ''));

        if ($id === false || $number === false || $cycle === ''
            || $group === '' || strlen($key) < 6) {
            out(['ok' => false, 'error' => 'Revisa los datos. La clave debe tener al menos 6 caracteres.'], 422);
        }

        $q = $pdo->prepare(
            'INSERT INTO equipos
             (id_equipo, ciclo_escolar, grupo, numero_equipo, integrantes, clave_acceso)
             VALUES (:id, :cycle, :grp, :num, :members, :key)'
        );

        $q->execute([
            'id' => $id,
            'cycle' => $cycle,
            'grp' => $group,
            'num' => $number,
            'members' => $members,
            'key' => $key
        ]);

        out(['ok' => true]);
    }

    /* ACTUALIZAR EQUIPO */
    if ($action === 'update_team') {
        needTeacher();

        $id = positiveId($in['id_equipo'] ?? null);
        $number = positiveId($in['numero_equipo'] ?? null);
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));
        $group = trim((string)($in['grupo'] ?? ''));
        $members = trim((string)($in['integrantes'] ?? ''));
        $key = trim((string)($in['clave_acceso'] ?? ''));

        if ($id === false || $number === false || $cycle === ''
            || $group === '' || strlen($key) < 6) {
            out(['ok' => false, 'error' => 'Revisa los datos. La clave debe tener al menos 6 caracteres.'], 422);
        }

        $q = $pdo->prepare(
            'UPDATE equipos SET
             ciclo_escolar = :cycle,
             grupo = :grp,
             numero_equipo = :num,
             integrantes = :members,
             clave_acceso = :key
             WHERE id_equipo = :id'
        );

        $q->execute([
            'id' => $id,
            'cycle' => $cycle,
            'grp' => $group,
            'num' => $number,
            'members' => $members,
            'key' => $key
        ]);

        if ($q->rowCount() === 0) {
            $check = $pdo->prepare('SELECT 1 FROM equipos WHERE id_equipo = :id');
            $check->execute(['id' => $id]);

            if (!$check->fetchColumn()) {
                out(['ok' => false, 'error' => 'Equipo no encontrado.'], 404);
            }
        }

        out(['ok' => true]);
    }

    /* CREAR CULTIVO CON ID AUTOMÁTICO */
    if ($action === 'create_crop') {
        needTeacher();

        $teamId = positiveId($in['id_equipo'] ?? null);
        $speciesId = positiveId($in['id_especie'] ?? null);
        $name = trim((string)($in['nombre_planta'] ?? ''));
        $date = trim((string)($in['fecha_siembra'] ?? ''));

        if ($teamId === false || $speciesId === false) {
            out(['ok' => false, 'error' => 'Selecciona un equipo y una especie válidos.'], 422);
        }

        if ($date !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            out(['ok' => false, 'error' => 'La fecha de siembra no es válida.'], 422);
        }

        $pdo->beginTransaction();

        try {
            $pdo->exec('LOCK TABLE cultivos IN EXCLUSIVE MODE');

            $nextId = (int)$pdo->query(
                'SELECT COALESCE(MAX(id_cultivo), 0) + 1 FROM cultivos'
            )->fetchColumn();

            $q = $pdo->prepare(
                'INSERT INTO cultivos
                 (id_cultivo, id_equipo, id_especie, nombre_planta, fecha_siembra)
                 VALUES (:id, :team, :species, :name, :date)'
            );

            $q->execute([
                'id' => $nextId,
                'team' => $teamId,
                'species' => $speciesId,
                'name' => $name !== '' ? $name : null,
                'date' => $date !== '' ? $date : null
            ]);

            $pdo->commit();

            out(['ok' => true, 'id_cultivo' => $nextId]);

        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    /* ACTUALIZAR PLANTA */
    if ($action === 'update_plant') {
        $team = needTeam($pdo);

        $crop = positiveId($in['id_cultivo'] ?? null);
        $name = trim((string)($in['nombre_planta'] ?? ''));
        $date = trim((string)($in['fecha_siembra'] ?? ''));

        if ($crop === false || $name === '') {
            out(['ok' => false, 'error' => 'Selecciona un cultivo y escribe el sobrenombre.'], 422);
        }

        if (strlen($name) > 120) {
            out(['ok' => false, 'error' => 'El sobrenombre no puede superar 120 caracteres.'], 422);
        }

        if ($date !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            out(['ok' => false, 'error' => 'La fecha de siembra no es válida.'], 422);
        }

        ownCrop($pdo, $crop, (int)$team['id_equipo']);

        $q = $pdo->prepare(
            'UPDATE cultivos
             SET nombre_planta = :name, fecha_siembra = :date
             WHERE id_cultivo = :id AND id_equipo = :team'
        );

        $q->execute([
            'name' => $name,
            'date' => $date !== '' ? $date : null,
            'id' => $crop,
            'team' => $team['id_equipo']
        ]);

        out(['ok' => true]);
    }

    /* REGISTRAR CRECIMIENTO */
    if ($action === 'growth') {
        $team = needTeam($pdo);

        $crop = positiveId($in['id_cultivo'] ?? null);
        $date = trim((string)($in['fecha_registro'] ?? ''));
        $height = filter_var($in['altura_cm'] ?? null, FILTER_VALIDATE_FLOAT);
        $leaves = filter_var($in['cantidad_hojas'] ?? null, FILTER_VALIDATE_INT);
        $changes = trim((string)($in['cambios_observados'] ?? ''));

        if ($crop === false || $height === false || $height < 0
            || $leaves === false || $leaves < 0) {
            out(['ok' => false, 'error' => 'Revisa el cultivo, la altura y la cantidad de hojas.'], 422);
        }

        if ($date === '') {
            $date = date('Y-m-d');
        }

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            out(['ok' => false, 'error' => 'La fecha de medición no es válida.'], 422);
        }

        ownCrop($pdo, $crop, (int)$team['id_equipo']);

        $q = $pdo->prepare(
            'INSERT INTO bitacora_crecimiento
             (id_cultivo, fecha_registro, altura_cm, cantidad_hojas, cambios_observados)
             VALUES (:crop, :date, :height, :leaves, :changes)'
        );

        $q->execute([
            'crop' => $crop,
            'date' => $date,
            'height' => $height,
            'leaves' => $leaves,
            'changes' => $changes !== '' ? $changes : null
        ]);

        out(['ok' => true]);
    }

    /* REGISTRAR CUIDADOS */
    if ($action === 'care') {
        $team = needTeam($pdo);

        $crop = positiveId($in['id_cultivo'] ?? null);
        $type = trim((string)($in['tipo_cuidado'] ?? ''));
        $date = trim((string)($in['fecha_cuidado'] ?? ''));
        $details = trim((string)($in['detalles'] ?? ''));

        if ($crop === false || $type === '' || $details === '') {
            out(['ok' => false, 'error' => 'Completa el cultivo, tipo de cuidado y detalles.'], 422);
        }

        if ($date === '') {
            $date = date('Y-m-d');
        }

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            out(['ok' => false, 'error' => 'La fecha del cuidado no es válida.'], 422);
        }

        ownCrop($pdo, $crop, (int)$team['id_equipo']);

        $q = $pdo->prepare(
            'INSERT INTO cuidados_agricolas
             (id_cultivo, tipo_cuidado, fecha_cuidado, detalles)
             VALUES (:crop, :type, :date, :details)'
        );

        $q->execute([
            'crop' => $crop,
            'type' => $type,
            'date' => $date,
            'details' => $details
        ]);

        if (strtolower($type) === 'cosecha') {
            $update = $pdo->prepare(
                "UPDATE cultivos
                 SET estado_actual = 'Cosechado',
                     fecha_cosecha = :date
                 WHERE id_cultivo = :crop AND id_equipo = :team"
            );

            $update->execute([
                'date' => $date,
                'crop' => $crop,
                'team' => $team['id_equipo']
            ]);
        }

        out(['ok' => true]);
    }

    /* HISTORIAL */
    if ($action === 'history') {
        $team = needTeam($pdo);

        $crop = positiveId($in['id_cultivo'] ?? null);

        if ($crop === false) {
            out(['ok' => false, 'error' => 'Selecciona un cultivo válido.'], 422);
        }

        ownCrop($pdo, $crop, (int)$team['id_equipo']);

        $q = $pdo->prepare("
            SELECT fecha, tipo, altura_cm, cantidad_hojas, detalles
            FROM (
                SELECT
                    fecha_registro AS fecha,
                    'Crecimiento'::text AS tipo,
                    altura_cm,
                    cantidad_hojas,
                    COALESCE(cambios_observados, '') AS detalles,
                    fecha_registro AS orden_fecha,
                    id_bitacora AS orden_id
                FROM bitacora_crecimiento
                WHERE id_cultivo = :crop1

                UNION ALL

                SELECT
                    fecha_cuidado AS fecha,
                    tipo_cuidado AS tipo,
                    NULL::numeric AS altura_cm,
                    NULL::integer AS cantidad_hojas,
                    detalles,
                    fecha_cuidado AS orden_fecha,
                    id_cuidado AS orden_id
                FROM cuidados_agricolas
                WHERE id_cultivo = :crop2
            ) historial
            ORDER BY orden_fecha DESC, orden_id DESC
        ");

        $q->execute([
            'crop1' => $crop,
            'crop2' => $crop
        ]);

        out([
            'ok' => true,
            'historial' => $q->fetchAll()
        ]);
    }

    out(['ok' => false, 'error' => 'Acción no reconocida.'], 404);

} catch (Throwable $e) {
    error_log('GreenTrack API: ' . $e->getMessage());

    out([
        'ok' => false,
        'error' => 'Error interno del servidor.'
    ], 500);
}
