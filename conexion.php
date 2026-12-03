<?php
declare(strict_types=1);
/** Conexión PostgreSQL Aiven mediante variables de entorno. */
function db(): PDO {
  static $pdo=null;
  if($pdo instanceof PDO)return $pdo;
  $host=getenv('DB_HOST')?:'';$port=getenv('DB_PORT')?:'11242';$name=getenv('DB_NAME')?:'defaultdb';$user=getenv('DB_USER')?:'avnadmin';$password=getenv('DB_PASSWORD')?:'';
  if($host===''||$password==='')throw new RuntimeException('Faltan DB_HOST o DB_PASSWORD en Render.');
  $pdo=new PDO("pgsql:host={$host};port={$port};dbname={$name};sslmode=require",$user,$password,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_TIMEOUT=>10]);
  return $pdo;
}
