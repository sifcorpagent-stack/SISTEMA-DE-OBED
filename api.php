<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
require_once __DIR__ . '/conexion.php';

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>$https,'httponly'=>true,'samesite'=>'Lax']);
if (session_status() !== PHP_SESSION_ACTIVE) session_start();

function out(array $data, int $status=200): never {
  http_response_code($status);
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
  exit;
}
function input(): array {
  $data=json_decode(file_get_contents('php://input') ?: '[]',true);
  return is_array($data)?$data:[];
}
function needTeam(PDO $pdo): array {
  $id=(int)($_SESSION['team_id']??0);
  if($id<1) out(['ok'=>false,'error'=>'Tu sesión terminó. Inicia sesión nuevamente.'],401);
  $q=$pdo->prepare('SELECT id_equipo,ciclo_escolar,grupo,numero_equipo FROM equipos WHERE id_equipo=:id');
  $q->execute(['id'=>$id]);$r=$q->fetch();
  if(!$r) out(['ok'=>false,'error'=>'Equipo no encontrado.'],401);
  return $r;
}
function needTeacher(): void {
  if(($_SESSION['teacher']??false)!==true) out(['ok'=>false,'error'=>'Se requiere acceso docente.'],401);
}
function ownCrop(PDO $pdo,int $crop,int $team): void {
  $q=$pdo->prepare('SELECT 1 FROM cultivos WHERE id_cultivo=:c AND id_equipo=:e');
  $q->execute(['c'=>$crop,'e'=>$team]);
  if(!$q->fetchColumn()) out(['ok'=>false,'error'=>'Ese cultivo no pertenece a tu equipo.'],403);
}
try {
  $action=$_GET['action']??'';
  if($action==='health'){
    $pdo=db();out(['ok'=>true,'database'=>'connected','server'=>'GreenTrack API','postgresql'=>'PostgreSQL conectado']);
  }
  $pdo=db();$in=input();

  if($action==='login'){
    $key=trim((string)($in['clave']??''));
    if($key==='')out(['ok'=>false,'error'=>'Escribe la clave de acceso.'],422);
    $q=$pdo->prepare('SELECT id_equipo,ciclo_escolar,grupo,numero_equipo FROM equipos WHERE clave_acceso=:key LIMIT 1');
    $q->execute(['key'=>$key]);$team=$q->fetch();
    if(!$team)out(['ok'=>false,'error'=>'Clave incorrecta. Verifica la clave de tu equipo.'],401);
    session_regenerate_id(true);$_SESSION=['team_id'=>(int)$team['id_equipo']];
    out(['ok'=>true,'team'=>$team]);
  }
  if($action==='logout'){
    $_SESSION=[];if(ini_get('session.use_cookies')){$p=session_get_cookie_params();setcookie(session_name(),'',(int)(time()-42000),$p['path'],$p['domain']??'',$p['secure'],$p['httponly']);}
    session_destroy();out(['ok'=>true]);
  }
  if($action==='public_dashboard'){
    $group=trim((string)($in['grupo']??''));$cycle=trim((string)($in['ciclo_escolar']??''));
    $sql="SELECT c.id_cultivo,c.nombre_planta,c.fecha_siembra,c.fecha_cosecha,c.estado_actual,e.grupo,e.numero_equipo,e.ciclo_escolar,s.nombre_especie,g.altura_cm
      FROM cultivos c JOIN equipos e ON e.id_equipo=c.id_equipo LEFT JOIN especies s ON s.id_especie=c.id_especie
      LEFT JOIN LATERAL (SELECT b.altura_cm FROM bitacora_crecimiento b WHERE b.id_cultivo=c.id_cultivo ORDER BY b.fecha_registro DESC,b.id_bitacora DESC LIMIT 1) g ON TRUE
      WHERE (:grupo='' OR e.grupo::text=:grupo) AND (:ciclo='' OR e.ciclo_escolar::text=:ciclo) ORDER BY e.grupo,e.numero_equipo,c.id_cultivo";
    $q=$pdo->prepare($sql);$q->execute(['grupo'=>$group,'ciclo'=>$cycle]);$crops=$q->fetchAll();
    $filters=$pdo->query('SELECT DISTINCT grupo::text AS grupo, ciclo_escolar::text AS ciclo FROM equipos ORDER BY grupo,ciclo')->fetchAll();
    out(['ok'=>true,'cultivos'=>$crops,'filtros'=>['grupos'=>array_values(array_unique(array_column($filters,'grupo'))),'ciclos'=>array_values(array_unique(array_column($filters,'ciclo')))]]);
  }
  if($action==='teacher_login'){
    $configured=getenv('TEACHER_PASSWORD')?:'';
    $password=(string)($in['password']??'');
    if($configured==='' || !hash_equals($configured,$password))out(['ok'=>false,'error'=>'Clave docente incorrecta o no configurada en Render.'],401);
    session_regenerate_id(true);$_SESSION=['teacher'=>true];out(['ok'=>true]);
  }
  if($action==='teacher_logout'){
    $_SESSION=[];session_destroy();out(['ok'=>true]);
  }
  if($action==='admin_data'){
    needTeacher();
    $species=$pdo->query('SELECT id_especie,nombre_especie,dias_cosecha_aprox,notas_cuidado FROM especies ORDER BY nombre_especie')->fetchAll();
    $teams=$pdo->query('SELECT id_equipo,ciclo_escolar,grupo,numero_equipo,integrantes FROM equipos ORDER BY ciclo_escolar,grupo,numero_equipo')->fetchAll();
    out(['ok'=>true,'especies'=>$species,'equipos'=>$teams]);
  }
  if($action==='create_species'){
    needTeacher();$name=trim((string)($in['nombre_especie']??''));$days=filter_var($in['dias_cosecha_aprox']??null,FILTER_VALIDATE_INT);$notes=trim((string)($in['notas_cuidado']??''));
    if($name===''||$days===false||$days<1)out(['ok'=>false,'error'=>'Completa el nombre y los días aproximados de cosecha.'],422);
    $q=$pdo->prepare('INSERT INTO especies(nombre_especie,dias_cosecha_aprox,notas_cuidado) VALUES(:n,:d,:t)');$q->execute(['n'=>$name,'d'=>$days,'t'=>$notes]);out(['ok'=>true]);
  }
  if($action==='create_team'){
    needTeacher();$id=filter_var($in['id_equipo']??null,FILTER_VALIDATE_INT);$number=filter_var($in['numero_equipo']??null,FILTER_VALIDATE_INT);
    $cycle=trim((string)($in['ciclo_escolar']??''));$group=trim((string)($in['grupo']??''));$members=trim((string)($in['integrantes']??''));$key=trim((string)($in['clave_acceso']??''));
    if($id===false||$id<1||$number===false||$number<1||$cycle===''||$group===''||strlen($key)<6)out(['ok'=>false,'error'=>'Revisa los datos. La clave debe tener al menos 6 caracteres.'],422);
    $q=$pdo->prepare('INSERT INTO equipos(id_equipo,ciclo_escolar,grupo,numero_equipo,integrantes,clave_acceso) VALUES(:id,:cycle,:grp,:num,:members,:key)');
    $q->execute(['id'=>$id,'cycle'=>$cycle,'grp'=>$group,'num'=>$number,'members'=>$members,'key'=>$key]);out(['ok'=>true]);
  }
  if($action==='update_team'){
    needTeacher();
    
    $id=filter_var($in['id_equipo']??null,FILTER_VALIDATE_INT);
    $number=filter_var($in['numero_equipo']??null,FILTER_VALIDATE_INT);
    $cycle=trim((string)($in['ciclo_escolar']??''));
    $group=trim((string)($in['grupo']??''));
    $members=trim((string)($in['integrantes']??''));
    $key=trim((string)($in['clave_acceso']??''));

    if($id===false||$id<1||$number===false||$number<1||$cycle===''||$group===''||strlen($key)<6){
      out(['ok'=>false,'error'=>'Revisa los datos. La clave debe tener al menos 6 caracteres.'],422);
    }

    $q=$pdo->prepare('UPDATE equipos SET ciclo_escolar=:cycle, grupo=:grp, numero_equipo=:num, integrantes=:members, clave_acceso=:key WHERE id_equipo=:id');
    $q->execute([
      'id'=>$id,
      'cycle'=>$cycle,
      'grp'=>$group,
      'num'=>$number,
      'members'=>$members,
      'key'=>$key
    ]);

    if($q->rowCount()===0){
      $check=$pdo->prepare('SELECT 1 FROM equipos WHERE id_equipo=:id');
      $check->execute(['id'=>$id]);
      if(!$check->fetchColumn()){
        out(['ok'=>false,'error'=>'Equipo no encontrado.'],404);
      }
    }

    out(['ok'=>true]);
  }

  out(['ok'=>false,'error'=>'Acción no reconocida.'],404);

} catch(Throwable $e) {
  error_log('GreenTrack API: '.$e->getMessage());
  out(['ok'=>false,'error'=>'Error interno del servidor.'],500);
}

    $id=filter_var($in['id_equipo']??null,FILTER_VALIDATE_INT);
    $number=filter_var($in['numero_equipo']??null,FILTER_VALIDATE_INT);
