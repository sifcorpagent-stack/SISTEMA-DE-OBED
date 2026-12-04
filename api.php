<?php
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

    $q->execute([
        'crop' => $crop,
        'team' => $team
    ]);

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

    // INICIO DE SESIÓN DE EQUIPO
    if ($action === 'login') {
        $key = trim((string)($in['clave'] ?? ''));

        if ($key === '') {
            out(['ok' => false, 'error' => 'Escribe la clave de acceso.'], 422);
        }

        $q = $pdo->prepare(
            'SELECT id_equipo, ciclo_escolar, grupo, numero_equipo
             FROM equipos
             WHERE clave_acceso = :key
             LIMIT 1'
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

    // CERRAR SESIÓN DE EQUIPO
    if ($action === 'logout') {
        $_SESSION = [];

        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();

            setcookie(
                session_name(),
                '',
                time() - 42000,
                $params['path'],
                $params['domain'] ?? '',
                $params['secure'],
                $params['httponly']
            );
        }

        session_destroy();
        out(['ok' => true]);
    }

    // TABLERO PÚBLICO
    if ($action === 'public_dashboard') {
        $group = trim((string)($in['grupo'] ?? ''));
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));

        $sql = "SELECT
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
                WHERE (:grupo_check = '' OR e.grupo::text = :grupo_value)
                  AND (:ciclo_check = '' OR e.ciclo_escolar::text = :ciclo_value)
                ORDER BY e.grupo, e.numero_equipo, c.id_cultivo";

        $q = $pdo->prepare($sql);

        $q->execute([
            'grupo_check' => $group,
            'grupo_value' => $group,
            'ciclo_check' => $cycle,
            'ciclo_value' => $cycle
        ]);

        $crops = $q->fetchAll();

        $filters = $pdo->query(
            'SELECT DISTINCT grupo::text AS grupo, ciclo_escolar::text AS ciclo
             FROM equipos
             ORDER BY grupo, ciclo'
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

    // INICIO DE SESIÓN DOCENTE
    if ($action === 'teacher_login') {
        $configured = getenv('TEACHER_PASSWORD') ?: '';
        $password = (string)($in['password'] ?? '');

        if ($configured === '' || !hash_equals($configured, $password)) {
            out(['ok' => false, 'error' => 'Clave docente incorrecta o no configurada en Render.'], 401);
        }

        session_regenerate_id(true);
        $_SESSION = ['teacher' => true];

        out(['ok' => true]);
    }

    // CERRAR SESIÓN DOCENTE
    if ($action === 'teacher_logout') {
        $_SESSION = [];
        session_destroy();

        out(['ok' => true]);
    }

    // DATOS PARA ADMINISTRACIÓN
    if ($action === 'admin_data') {
        needTeacher();

        $species = $pdo->query(
            'SELECT id_especie, nombre_especie, dias_cosecha_aprox, notas_cuidado
             FROM especies
             ORDER BY nombre_especie'
        )->fetchAll();

        $teams = $pdo->query(
            'SELECT id_equipo, ciclo_escolar, grupo, numero_equipo, integrantes
             FROM equipos
             ORDER BY ciclo_escolar, grupo, numero_equipo'
        )->fetchAll();

        out([
            'ok' => true,
            'especies' => $species,
            'equipos' => $teams
        ]);
    }

    // CREAR ESPECIE
    if ($action === 'create_species') {
        needTeacher();

        $name = trim((string)($in['nombre_especie'] ?? ''));
        $days = filter_var($in['dias_cosecha_aprox'] ?? null, FILTER_VALIDATE_INT);
        $notes = trim((string)($in['notas_cuidado'] ?? ''));

        if ($name === '' || $days === false || $days < 1) {
            out(['ok' => false, 'error' => 'Completa el nombre y los días aproximados de cosecha.'], 422);
        }

        $q = $pdo->prepare(
            'INSERT INTO especies (nombre_especie, dias_cosecha_aprox, notas_cuidado)
             VALUES (:name, :days, :notes)'
        );

        $q->execute([
            'name' => $name,
            'days' => $days,
            'notes' => $notes
        ]);

        out(['ok' => true]);
    }

    // CREAR EQUIPO
    if ($action === 'create_team') {
        needTeacher();

        $id = filter_var($in['id_equipo'] ?? null, FILTER_VALIDATE_INT);
        $number = filter_var($in['numero_equipo'] ?? null, FILTER_VALIDATE_INT);
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));
        $group = trim((string)($in['grupo'] ?? ''));
        $members = trim((string)($in['integrantes'] ?? ''));
        $key = trim((string)($in['clave_acceso'] ?? ''));

        if (
            $id === false || $id < 1 ||
            $number === false || $number < 1 ||
            $cycle === '' || $group === '' ||
            strlen($key) < 6
        ) {
            out(['ok' => false, 'error' => 'Revisa los datos. La clave debe tener al menos 6 caracteres.'], 422);
        }

        $q = $pdo->prepare(
            'INSERT INTO equipos
                (id_equipo, ciclo_escolar, grupo, numero_equipo, integrantes, clave_acceso)
             VALUES (:id, :cycle, :group, :number, :members, :key)'
        );

        $q->execute([
            'id' => $id,
            'cycle' => $cycle,
            'group' => $group,
            'number' => $number,
            'members' => $members,
            'key' => $key
        ]);

        out(['ok' => true]);
    }

    // ACTUALIZAR EQUIPO
    if ($action === 'update_team') {
        needTeacher();

        $id = filter_var($in['id_equipo'] ?? null, FILTER_VALIDATE_INT);
        $number = filter_var($in['numero_equipo'] ?? null, FILTER_VALIDATE_INT);
        $cycle = trim((string)($in['ciclo_escolar'] ?? ''));
        $group = trim((string)($in['grupo'] ?? ''));
        $members = trim((string)($in['integrantes'] ?? ''));
        $key = trim((string)($in['clave_acceso'] ?? ''));

        if (
            $id === false || $id === null || $id < 1 ||
            $number === false || $number === null || $number < 1 ||
            $cycle === '' || $group === '' ||
            strlen($key) < 6
        ) {
            out(['ok' => false, 'error' => 'Revisa los datos. La clave debe tener al menos 6 caracteres.'], 422);
        }

        $q = $pdo->prepare(
            'UPDATE equipos
             SET ciclo_escolar = :cycle,
                 grupo = :group,
                 numero_equipo = :number,
                 integrantes = :members,
                 clave_acceso = :key
             WHERE id_equipo = :id'
        );

        $q->execute([
            'cycle' => $cycle,
            'group' => $group,
            'number' => $number,
            'members' => $members,
            'key' => $key,
            'id' => $id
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

    // CREAR CULTIVO DESDE ADMINISTRACIÓN
    if ($action === 'create_crop') {
        needTeacher();

        $team = filter_var($in['id_equipo'] ?? null, FILTER_VALIDATE_INT);
        $species = filter_var($in['id_especie'] ?? null, FILTER_VALIDATE_INT);
        $name = trim((string)($in['nombre_planta'] ?? ''));
        $date = trim((string)($in['fecha_siembra'] ?? ''));

        if (
            $team === false || $team === null || $team < 1 ||
            $species === false || $species === null || $species < 1
        ) {
            out(['ok' => false, 'error' => 'Selecciona un equipo y una especie válidos.'], 422);
        }

        // El ID se calcula dentro de una transacción y con bloqueo para evitar duplicados.
        $pdo->beginTransaction();
        $pdo->exec('LOCK TABLE cultivos IN EXCLUSIVE MODE');

        $nextId = (int)$pdo->query(
            'SELECT COALESCE(MAX(id_cultivo), 0) + 1 FROM cultivos'
        )->fetchColumn();

        $q = $pdo->prepare(
            'INSERT INTO cultivos
                (id_cultivo, id_equipo, id_especie, nombre_planta, fecha_siembra, estado_actual)
             VALUES (:id, :team, :species, :name, :date, :state)'
        );

        $q->execute([
            'id' => $nextId,
            'team' => $team,
            'species' => $species,
            'name' => $name,
            'date' => $date !== '' ? $date : null,
            'state' => $date !== '' ? 'En crecimiento' : 'Pendiente de siembra'
        ]);

        $pdo->commit();

        out([
            'ok' => true,
            'id_cultivo' => $nextId
        ]);
    }

    // DE AQUÍ EN ADELANTE SE REQUIERE SESIÓN DE EQUIPO
    $team = needTeam($pdo);
    $teamId = (int)$team['id_equipo'];

    // CREAR CULTIVO DESDE EL PANEL DEL EQUIPO
    if ($action === 'create_team_crop') {
        $species = filter_var($in['id_especie'] ?? null, FILTER_VALIDATE_INT);
        $name = trim((string)($in['nombre_planta'] ?? ''));
        $date = trim((string)($in['fecha_siembra'] ?? ''));

        if (
            $species === false || $species === null || $species < 1 ||
            $name === ''
        ) {
            out(['ok' => false, 'error' => 'Selecciona una especie y escribe el apodo de la planta.'], 422);
        }

        $checkSpecies = $pdo->prepare(
            'SELECT 1 FROM especies WHERE id_especie = :id'
        );

        $checkSpecies->execute(['id' => $species]);

        if (!$checkSpecies->fetchColumn()) {
            out(['ok' => false, 'error' => 'La especie seleccionada no existe. Actualiza el panel.'], 422);
        }

        $pdo->beginTransaction();
        $pdo->exec('LOCK TABLE cultivos IN EXCLUSIVE MODE');

        $nextId = (int)$pdo->query(
            'SELECT COALESCE(MAX(id_cultivo), 0) + 1 FROM cultivos'
        )->fetchColumn();

        $q = $pdo->prepare(
            'INSERT INTO cultivos
                (id_cultivo, id_equipo, id_especie, nombre_planta, fecha_siembra, estado_actual)
             VALUES (:id, :team, :species, :name, :date, :state)'
        );

        $q->execute([
            'id' => $nextId,
            'team' => $teamId,
            'species' => $species,
            'name' => $name,
            'date' => $date !== '' ? $date : null,
            'state' => $date !== '' ? 'En crecimiento' : 'Pendiente de siembra'
        ]);

        $pdo->commit();

        out([
            'ok' => true,
            'id_cultivo' => $nextId
        ]);
    }

    // INFORMACIÓN DEL EQUIPO ACTUAL
    if ($action === 'team') {
        out([
            'ok' => true,
            'team' => $team
        ]);
    }

    // TABLERO DEL EQUIPO
    if ($action === 'dashboard') {
        $q = $pdo->prepare(
            "SELECT
                c.id_cultivo,
                c.nombre_planta,
                c.fecha_siembra,
                c.fecha_cosecha,
                c.estado_actual,
                s.nombre_especie,
                g.altura_cm,
                g.fecha_registro::text AS fecha_medicion
             FROM cultivos c
             LEFT JOIN especies s ON s.id_especie = c.id_especie
             LEFT JOIN LATERAL (
                SELECT b.altura_cm, b.fecha_registro
                FROM bitacora_crecimiento b
                WHERE b.id_cultivo = c.id_cultivo
                ORDER BY b.fecha_registro DESC, b.id_bitacora DESC
                LIMIT 1
             ) g ON TRUE
             WHERE c.id_equipo = :id
             ORDER BY c.id_cultivo"
        );

        $q->execute(['id' => $teamId]);
        $crops = $q->fetchAll();

        // El catálogo de especies se devuelve aunque el equipo aún no tenga macetas.
        $speciesQuery = $pdo->query(
            'SELECT id_especie, nombre_especie, dias_cosecha_aprox, notas_cuidado
             FROM especies
             ORDER BY id_especie'
        );

        $species = $speciesQuery->fetchAll();

        out([
            'ok' => true,
            'cultivos' => $crops,
            'especies' => $species
        ]);
    }

    // ACTUALIZAR IDENTIDAD DE UNA PLANTA EXISTENTE
    if ($action === 'update_plant') {
        $crop = (int)($in['id_cultivo'] ?? 0);
        ownCrop($pdo, $crop, $teamId);

        $name = trim((string)($in['nombre_planta'] ?? ''));
        $date = trim((string)($in['fecha_siembra'] ?? ''));

        if ($name === '') {
            out(['ok' => false, 'error' => 'Escribe el apodo de la planta.'], 422);
        }

        $q = $pdo->prepare(
            "UPDATE cultivos
             SET nombre_planta = :name,
                 fecha_siembra = :date,
                 estado_actual = CASE
                    WHEN :date2 IS NOT NULL THEN 'En crecimiento'
                    ELSE estado_actual
                 END
             WHERE id_cultivo = :id"
        );

        $q->execute([
            'name' => $name,
            'date' => $date !== '' ? $date : null,
            'date2' => $date !== '' ? $date : null,
            'id' => $crop
        ]);

        out(['ok' => true]);
    }

    // REGISTRAR CRECIMIENTO
    if ($action === 'growth') {
        $crop = (int)($in['id_cultivo'] ?? 0);
        ownCrop($pdo, $crop, $teamId);

        $height = filter_var($in['altura_cm'] ?? null, FILTER_VALIDATE_FLOAT);
        $leaves = filter_var($in['cantidad_hojas'] ?? null, FILTER_VALIDATE_INT);
        $date = trim((string)($in['fecha_registro'] ?? date('Y-m-d')));

        if (
            $height === false || $height < 0 ||
            $leaves === false || $leaves < 0
        ) {
            out(['ok' => false, 'error' => 'Revisa altura y cantidad de hojas.'], 422);
        }

        $q = $pdo->prepare(
            'INSERT INTO bitacora_crecimiento
                (id_cultivo, fecha_registro, altura_cm, cantidad_hojas, cambios_observados)
             VALUES (:id, :date, :height, :leaves, :notes)'
        );

        $q->execute([
            'id' => $crop,
            'date' => $date,
            'height' => $height,
            'leaves' => $leaves,
            'notes' => trim((string)($in['cambios_observados'] ?? ''))
        ]);

        out(['ok' => true]);
    }

    // REGISTRAR CUIDADOS Y ESTADO DE COSECHA
    if ($action === 'care') {
        $crop = (int)($in['id_cultivo'] ?? 0);
        ownCrop($pdo, $crop, $teamId);

        $type = trim((string)($in['tipo_cuidado'] ?? ''));
        $details = trim((string)($in['detalles'] ?? ''));
        $date = trim((string)($in['fecha_cuidado'] ?? date('Y-m-d')));
        $harvestStatus = trim((string)($in['estado_cosecha'] ?? ''));

        $allowed = [
            'Riego',
            'Polinización',
            'Abono',
            'Poda',
            'Limpieza',
            'Otro',
            'Cosecha'
        ];

        if (!in_array($type, $allowed, true) || $details === '') {
            out(['ok' => false, 'error' => 'Selecciona un tipo de cuidado y escribe los detalles.'], 422);
        }

        if (
            $type === 'Cosecha' &&
            !in_array($harvestStatus, ['Cosechado', 'Aún no cosechado'], true)
        ) {
            out(['ok' => false, 'error' => 'Selecciona si el cultivo está cosechado o aún no cosechado.'], 422);
        }

        $pdo->beginTransaction();

        $q = $pdo->prepare(
            'INSERT INTO cuidados_agricolas
                (id_cultivo, tipo_cuidado, fecha_cuidado, detalles)
             VALUES (:id, :type, :date, :details)'
        );

        $q->execute([
            'id' => $crop,
            'type' => $type,
            'date' => $date,
            'details' => $details
        ]);

        if ($type === 'Cosecha' && $harvestStatus === 'Cosechado') {
            $u = $pdo->prepare(
                "UPDATE cultivos
                 SET estado_actual = 'Cosechado',
                     fecha_cosecha = :date
                 WHERE id_cultivo = :id
                   AND id_equipo = :team"
            );

            $u->execute([
                'date' => $date,
                'id' => $crop,
                'team' => $teamId
            ]);

        } elseif ($type === 'Cosecha' && $harvestStatus === 'Aún no cosechado') {
            $u = $pdo->prepare(
                "UPDATE cultivos
                 SET estado_actual = 'Aún no cosechado',
                     fecha_cosecha = NULL
                 WHERE id_cultivo = :id
                   AND id_equipo = :team"
            );

            $u->execute([
                'id' => $crop,
                'team' => $teamId
            ]);
        }

        $pdo->commit();

        out(['ok' => true]);
    }

    // HISTORIAL DE CRECIMIENTO Y CUIDADOS
    if ($action === 'history') {
        $crop = (int)($in['id_cultivo'] ?? 0);
        ownCrop($pdo, $crop, $teamId);

        $q = $pdo->prepare(
            "SELECT
                fecha_registro::text AS fecha,
                'Crecimiento'::text AS tipo,
                altura_cm,
                cantidad_hojas,
                COALESCE(cambios_observados, '') AS detalles
             FROM bitacora_crecimiento
             WHERE id_cultivo = :id

             UNION ALL

             SELECT
                fecha_cuidado::text AS fecha,
                tipo_cuidado::text AS tipo,
                NULL::numeric AS altura_cm,
                NULL::integer AS cantidad_hojas,
                COALESCE(detalles, '') AS detalles
             FROM cuidados_agricolas
             WHERE id_cultivo = :id2

             ORDER BY fecha DESC"
        );

        $q->execute([
            'id' => $crop,
            'id2' => $crop
        ]);

        out([
            'ok' => true,
            'historial' => $q->fetchAll()
        ]);
    }

    out([
        'ok' => false,
        'error' => 'Acción no reconocida.'
    ], 404);

} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log('[GreenTrack API] ' . $e->getMessage());

    out([
        'ok' => false,
        'error' => 'Error interno. Revisa los logs de Render y la estructura de la base de datos.'
    ], 500);
}
