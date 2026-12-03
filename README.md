# GreenTrack – Fase 3

Portal escolar desarrollado con HTML, CSS, JavaScript, PHP y PostgreSQL en Aiven.

## Incluye
- Tablero público de cultivos con filtros por grupo y ciclo.
- Acceso privado por clave de equipo y aislamiento de cultivos por `id_equipo`.
- Edición del apodo y fecha de siembra.
- Bitácora de crecimiento y cuidados agrícolas.
- Registro de cosecha y actualización del estado.
- Historial de crecimiento y cuidados por planta.
- Administración docente protegida por `TEACHER_PASSWORD`.
- Alta de especies, equipos y macetas para futuros ciclos.

## Variables de Render
Configura en Environment:
- `DB_HOST`
- `DB_PORT`
- `DB_NAME`
- `DB_USER`
- `DB_PASSWORD` (contraseña nueva de Aiven; no la subas a GitHub)
- `TEACHER_PASSWORD` (crea una clave docente larga y exclusiva)

## Despliegue
Runtime: Docker. Root Directory vacío. Dockerfile: `./Dockerfile`.
No se necesita ejecutar migraciones ni borrar datos para desplegar este portal.

## Importante antes de usar
1. Confirma que la base de datos conserva las cinco tablas y columnas descritas en la Fase 1.
2. Cambia la contraseña de Aiven si alguna vez fue compartida.
3. Define `TEACHER_PASSWORD` en Render. Sin ella el módulo docente permanecerá cerrado.
4. Prueba los accesos de los diez equipos y verifica que cada uno vea solo sus cultivos.

## Nota sobre IDs
Para crear equipos y macetas, el módulo docente pide IDs explícitos porque el modelo de la actividad define esas llaves como identificadores ingresados por el administrador. Verifica que no existan antes de dar de alta un registro.
\n\n## Ajustes visuales y datos del proyecto\n- Estilo actualizado con una paleta azul, morado y verde, manteniendo las páginas, formularios y flujos existentes.\n- Proyecto mostrado como **Sistema de Cultivos OBJ**, grupo **503**.\n- Integrantes mostrados: **Obed Emmanuel**, **Brisa Karime** y **Giovanni Alberto**.\n- El formulario de administración viene prellenado con grupo e integrantes. Para guardarlos realmente en PostgreSQL, el docente debe completar ciclo, número e ID de equipo y clave, y enviar el formulario.\n

## Versión visual 2
- Rediseño integral de la interfaz con una estética botánica cálida: verde bosque, verde hoja, crema, amarillo suave y coral.
- Se quitaron los pies de página de todas las vistas, incluida la línea de autoría “Creado por”.
- Se conservaron los archivos de lógica y conexión originales.
