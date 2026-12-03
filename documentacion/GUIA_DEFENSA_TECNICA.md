# Guía de defensa técnica — Caso 7

## 1. Propósito y arquitectura real

La plataforma administra las encomiendas de un edificio residencial de **120 departamentos** (12 pisos × 10 unidades, del `101` al `1210`). Centraliza recepción, avisos internos, consulta/edición de pendientes, entrega física (residente o tercero), mensajería residente-conserje, turnos, configuración de rezago y auditoría.

- **Implementación local funcional:** Node.js (`>= 22.5.0`), Express 4, SQLite embebido (`node:sqlite` en modo `WAL` con `PRAGMA foreign_keys = ON`) y frontend HTML/CSS/JS Vanilla en `http://localhost:3000`.
- **Arquitectura objetivo de despliegue productivo (según informe oficial, Secc. 7.4 / 7.5):** PostgreSQL, Nginx, HTTPS y servidor de respaldo. En este repositorio SQLite WAL provee persistencia ACID autocontenida para ejecución inmediata sin infraestructura externa durante la evaluación académica.
- **Extensión de roles (Tabla 12 del informe vs implementación):** además de `Conserje` (`id_rol = 1`) y `Administrador` (`id_rol = 2`), el sistema incorpora el rol `Residente` (`id_rol = 3`) con portal privado, auto-registro público con aprobación administrativa y mensajería interna, dando respuesta al 83 % de demanda de consulta online reflejado en el levantamiento.
- **Módulo demostrativo (Anexo A del informe):** `backend/routes/levantamiento.js` expone resultados simulados basados en la pauta del Anexo A para visualización demostrativa dentro del panel administrativo.
- **Canales de aviso (Secc. 10.6 y patrón Strategy):** `WhatsApp`, `llamada`, `correo` y `mensaje` utilizan `ExternalNotificationStrategy` (`'No configurada'` al no existir pasarela externa de pago), y `NotificationObserver` garantiza la emisión real de la notificación interna en el portal del residente.
- **Mapeo de departamentos en Caja Negra (`Actividad_Practica_19112026_.docx`):** en la interfaz visual el `<select>` muestra `101..1210` y envía su PK `id_departamento` (`1..120`) a `POST /api/encomiendas` (donde `1` corresponde a `101` y `120` a `1210`), mientras que `GET /api/encomiendas?departamento=502` y `POST /api/registro-residente` reciben directamente el número de departamento (`101..1210`).

## 2. Credenciales reales de demostración (`backend/db.js`)

| Rol | Usuario | Contraseña | Nota |
|---|---|---|---|
| Administrador | `admin` | `admin123` | Gestión completa y auditoría |
| Conserje 1 | `conserje1` | `pass123` | Operación y cierre de turno |
| Conserje 2 | `conserje2` | `pass123` | Operación y cierre de turno |
| Residente (depto `101`) | `residente1` | `residente123` | María González |
| Residentes (`102`–`1110`) | `residente2` .. `residente110` | `residente123` | `110` ocupados iniciales; piso 12 (`1201`–`1210`) disponible (`113` usuarios iniciales en total) |

## 3. Flujo de demostración completo (punta a punta)

1. En `frontend/index.html`, revisar las métricas y la grilla 12×10 alimentadas en vivo desde `GET /api/resumen-publico` (sin datos personales) y probar el modal de registro (`POST /api/registro-residente`).
2. Ingresar como `conserje1` / `pass123` seleccionando turno.
3. Registrar una encomienda para el departamento `101` (`María González`). `Observer` genera la notificación interna real (`Enviada`) y el registro en `AUDITORIA`.
4. En **Buscar Encomiendas**, filtrar por texto/estado/fecha, abrir **Detalle / Editar** para ver el historial de notificaciones (`CU10`) o corregir datos mientras siga pendiente (`PATCH /api/encomiendas/:id`).
5. Ingresar como `residente1` / `residente123` en otro navegador/sesión, revisar la encomienda (incluyendo estado `Rezagada` si supera el plazo), leer la notificación y enviar un mensaje en **Conserjería**.
6. Como conserje, responder el mensaje en **Mensajes** y luego registrar la entrega eligiendo **El residente destinatario** o **Otra persona del mismo departamento** (`es_tercero` booleano estricto).
7. Verificar que `State` cambia a `Entregada` en transacción y bloquea una segunda entrega (HTTP `400` con detalle de quien retiró y cuándo).
8. Cerrar el turno desde el botón **Cerrar turno** (`POST /api/turnos/cerrar`), lo que registra `id_turno` en `AUDITORIA`.
9. Ingresar como `admin` / `admin123` para revisar métricas (`Dashboard`), rezagadas con teléfono, residentes/solicitudes, turnos, plazo de rezago (`1..90`) y auditoría con columna `Detalle`.

## 4. Patrones de diseño implementados (`backend/patterns/`)

El sistema también dispone de `POST /api/encomiendas/:id/notificaciones/reintentar`, disponible para Conserje y Administrador. Este endpoint crea un nuevo aviso **interno** y una entrada de auditoría. No simula envíos por WhatsApp, correo o llamada.

- **Observer (`observer.js`):** `EncomiendaSubject` notifica a `NotificationObserver` y `AuditObserver` dentro de la transacción de `POST /api/encomiendas`.
- **State (`state.js`):** `EncomiendaStateContext` modela `EstadoPendiente`, `EstadoRezagada` y `EstadoEntregada`; valida transiciones, lanza error explícito ante estado desconocido y bloquea dobles entregas.
- **Strategy (`strategy.js`):** `getNotificationStrategy` selecciona el canal (`interna`, `mensaje`, `WhatsApp`, `llamada`, `correo`). Cuando un canal externo devuelve `'No configurada'`, `NotificationObserver` genera el aviso interno real mediante `InternalNotificationStrategy` para garantizar información útil al residente.

## 5. Seguridad, Caja Negra y trazabilidad `RF01–RF15` / `RNF01–RNF07`

| Requerimiento | Cobertura real en código |
|---|---|
| `RF01`–`RF03` | `POST /api/encomiendas` + `utils/validators.js` (catálogo `Carta`/`Documento`/`Paquete`/`Encomienda`, tamaño `Pequeño`/`Mediano`/`Grande`, `parsePositiveInt`, `validarNombrePersona`) + `conserje.js` (`CU03`). |
| `RF04`–`RF05` | `NotificationObserver` + `Strategy` persisten en `NOTIFICACION`; consulta por encomienda en `GET /api/encomiendas/:id/notificaciones` (`CU10`). |
| `RF06`–`RF07` | `GET /api/encomiendas` con filtros `departamento`, `estado`, `desde`, `hasta`, `q` (`escapeLike`). |
| `RF08`–`RF09` | `PATCH /api/encomiendas/:id/entregar` (`es_tercero`, `nombre_retira`, `observacion`), `PATCH /api/encomiendas/:id` y `State`. |
| `RF10`–`RF11` | `POST /api/login` (turno por conserje), `POST /api/turnos/cerrar`, `GET /api/turnos` y trazabilidad en `ENCOMIENDA`, `ENTREGA` y `AUDITORIA`. |
| `RF12`–`RF14` | `GET /api/dashboard` (`total_recibidas`, `total_entregadas`, `entregadas_hoy`, `por_departamento`), `GET /api/rezagadas` (`dias > plazo` + `telefono`) y `PUT /api/configuracion/plazo_rezago`. |
| `RF15` | `120` departamentos, CRUD/filtros de residentes (`residentes.js`), registro público y aprobación/rechazo de solicitudes. |
| `RNF01`–`RNF07` | Operación con pocos clics y responsive (`<= 768px`), SQLite WAL centralizado, RBAC + hashing `bcryptjs` + tokens SHA-256 + `escapeHtml` contra XSS + revocación inmediata de sesiones, diseño modular con patrones y stack ligero Node/Express. |

## 6. Pruebas automatizadas (`npm test`)

### Límites que deben declararse en la defensa

El prototipo local funciona con SQLite/WAL y HTTP. HTTPS/TLS, respaldos, réplica, monitoreo, disponibilidad del 99,5 %, pruebas de carga, pruebas formales de usabilidad e integraciones externas de notificación pertenecen a la arquitectura productiva propuesta y no están verificadas en este repositorio. Los datos del levantamiento mostrados en el panel son simulados/demostrativos mientras no se apliquen entrevistas o encuestas reales.

Desde `backend/`, ejecutar `npm test` (usa `DB_PATH` temporal en `os.tmpdir()` sin tocar `backend/encomiendas.db`):

- `auth.test.js`: 3 pruebas
- `patterns.test.js`: 4 pruebas
- `registro.test.js`: 4 pruebas (validaciones `8–12` chars/RUT 9 chars, depto ocupado `409`, RUT duplicado `409`, aprobación `1201` y login)
- `encomiendas.test.js`: 4 pruebas (Caja Negra del `.docx` + ciclo recepción/edición/notificaciones/entrega/doble entrega/rezagadas + orden `CU05` + `12` triggers/índice único/`CHECK` SQLite incluso con `PRAGMA foreign_keys = OFF`)
- `seguridad_roles.test.js`: 8 pruebas (bloqueo 5 intentos + expiración, sin `password_hash`, RBAC/IDOR, revocación al desactivar, filtro depto `101`, RUT 9 chars/clave >12/duplicados `409`, disponibilidad deptos `110`/`120`, payloads malformados)
- `turnos_dashboard.test.js`: 3 pruebas (cierre de turno con `id_turno` en auditoría, `dashboard` con `entregadas_hoy` y validación fechas, `resumen-publico` sin PII)
- **Total verificado:** **30 pruebas ejecutadas, 30 aprobadas, 0 fallidas.** Incluye cinco consultas concurrentes sobre 10.000 registros usando paginación, verificación de salud SQLite, respaldo administrativo y recuperación automática desde respaldo.

## 7. Preguntas frecuentes de defensa

- **¿Cómo evitan la doble entrega o manipulación directa incluso desde una extensión SQLite?** `EncomiendaStateContext` rechaza la transición desde `Entregada` con HTTP `400`, `ENTREGA` tiene `idx_entrega_encomienda_unica(id_encomienda)`, `RESIDENTE` exige `idx_depto_un_ocupante_activo` (`WHERE activo = 1`), y **12 triggers SQLite** (`trg_no_doble_entrega_db`, `trg_no_update_encomienda_entregada`, `trg_no_delete_*`, `trg_no_update_auditoria` y `trg_fk_*_depto*`) más los `CHECK` estrictos impiden borrados, datos corruptos y referencias inexistentes aun con `PRAGMA foreign_keys = OFF`.
- **¿Cómo garantizan que no exista XSS en las bandejas?** Todo texto proveniente de BD o errores (`err.message`) pasa por `escapeHtml()` o se asigna mediante `textContent` en `app.js`, `conserje.js`, `admin.js` y `residente.js`.
- **¿Cómo se impide que un residente vea datos de otro (IDOR)?** `requireAuth` resuelve la identidad desde el token SHA-256 en `SESION` (`req.user.id_residente`) y las rutas de `residente.js` filtran estrictamente por `req.user.id_residente`, rechazando además al rol Administrador (`403`) en las conversaciones privadas.
