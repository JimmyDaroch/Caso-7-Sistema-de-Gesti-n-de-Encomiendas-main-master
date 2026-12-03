# Auditoría técnica — Caso 7

Fecha de actualización: 03-12-2026  
Entorno verificado: Windows, Node.js `v24.13.1`, Express 4, SQLite (`node:sqlite`, modo `WAL`), sin dependencias externas adicionales (`express` y `bcryptjs`).

## Resumen de estado tras el blindaje (Sprints 1, 2, 3 y Ronda Final)

- **Pruebas automatizadas (`npm test` en `backend/`):** `30` ejecutadas, `30` aprobadas, `0` fallidas, `0` omitidas (7 archivos de prueba con bases temporales en `os.tmpdir()`, sin modificar `backend/encomiendas.db`).
- **Verificación de sintaxis (`node --check`):** aprobada al 100 % en todos los `.js` de `backend/` y `frontend/` (`25/25`).
- **Integridad de `backend/encomiendas.db` regenerada:**
  - `PRAGMA integrity_check = ok`
  - `PRAGMA foreign_key_check = []`
  - `120` departamentos (`101`–`1210`), `110` residentes iniciales (`101`–`1110`, dejando piso 12 `1201`–`1210` disponible), `113` usuarios iniciales (`1` admin + `2` conserjes + `110` residentes; `0` huérfanos, `0` duplicados `residente101`, RUTs reales Módulo 11 de 9 caracteres).
  - Restricciones `CHECK` estrictas (incluyendo nombre sin dígitos/símbolos, RUT de 9 chars, teléfono chileno y correo), índice único parcial `idx_depto_un_ocupante_activo` en `RESIDENTE(id_departamento) WHERE activo = 1`, `2` índices únicos parciales en `SOLICITUD_REGISTRO` (`Pendiente`) y `12` triggers anti-manipulación (incluyendo bloqueo de `DELETE` en `DEPARTAMENTO`/`RESIDENTE` e integridad referencial `id_departamento` aun con `PRAGMA foreign_keys = OFF`).
  - `0` caracteres rotos `\uFFFD`, catálogo único `Carta`/`Documento`/`Paquete`/`Encomienda`, notificaciones con `id_residente` y `contenido` válido, y columnas `es_tercero` y `observacion` en `ENTREGA`.
- **Nota de arquitectura:** SQLite WAL es la implementación local funcional para ejecución y evaluación; el informe oficial proyecta PostgreSQL como arquitectura objetivo de despliegue productivo, y `backend/routes/levantamiento.js` cumple un rol demostrativo de evidencia académica en el panel Admin.
- **Extensión de roles (Tabla 12):** además de `Conserje` (`id_rol = 1`) y `Administrador` (`id_rol = 2`) definidos en la Tabla 12 del informe base, el sistema incorpora el rol `Residente` (`id_rol = 3`) con portal privado y auto-registro para cubrir la consulta online solicitada por el `83 %` de los residentes en el levantamiento.

## Correcciones aplicadas y verificadas

| Área | Archivo(s) | Hallazgo corregido | Evidencia |
|---|---|---|---|
| Validación Caja Negra | `backend/utils/validators.js` | Aceptaba nombres numéricos/simbólicos/sin sentido y `parseInt` parcial (`"1@1"`). | `parsePositiveInt`, `validarNombrePersona`, `rutValido` Mód 11, `validarTelefonoChileno`, `validarCorreo`, `validarFechaISO`, `escapeLike`. |
| Seguridad HTTP y payloads | `backend/server.js`, `backend/package.json` | Faltaban cabeceras básicas, normalización de `req.body` y sobraba `uuid`. | Eliminado `uuid`; cabeceras `nosniff`/`DENY`/`same-origin`; `req.body` garantizado como objeto plano (`400` ante JSON/tipos malformados). |
| Autenticación y sesiones | `backend/routes/auth.js`, `backend/routes/residentes.js` | Enumeración en login, reseteo tardío de `bloqueado_hasta`, exposición de `password_hash` en `/solicitudes-registro` y falta de revocación al desactivar. | Contraseña evaluada antes de rol/estado; reseteo previo si expiró bloqueo; exclusión explícita de `password_hash`; revocación inmediata de `SESION` en `PATCH /api/residentes/:id/estado`. |
| RBAC e IDOR | `backend/routes/residente.js`, `backend/routes/configuracion.js`, `backend/routes/residentes.js` | Admin accedía a `/conversaciones`, Residente leía `/configuracion/plazo_rezago`, colisión `OR` en `?departamento=101`, exposición de PII a Conserje. | `403` para Admin en `/conversaciones*`; `403` para Residente en configuración; filtro estricto `r.id_departamento = ?`; columnas operativas para Conserje. |
| Flujo operativo encomiendas | `backend/routes/encomiendas.js`, `backend/routes/dashboard.js`, `backend/routes/turnos.js` | Faltaba edición de pendientes (`PATCH /api/encomiendas/:id`), historial (`GET /api/encomiendas/:id/notificaciones`), `es_tercero` en entrega, `telefono` en `/rezagadas`, `entregadas_hoy` y `id_turno` en auditoría de cierre. | Implementados todos los endpoints y transacciones; regla unificada `dias > plazo` (`calcularEstadoReal`). |
| Frontend XSS y UI completa | `frontend/*.js`, `frontend/*.html`, `frontend/style.css` | Interpolación `innerHTML` sin escape, widget musical Web Audio, registro público desconectado, falta de `try/catch` en `residente.js`, `for` faltantes en `admin.html` y estilos muertos. | `escapeHtml()` en todas las vistas y errores, manejo de `401` en `fetchAPI`, widget musical eliminado, registro público real, Turnos/Auditoría/Entrega/Edición conectados y menú móvil `<= 768px`. |

## Suites automatizadas vigentes (`npm test` en `backend/`)

| Suite | Pruebas | Cobertura principal |
|---|---:|---|
| `backend/test/auth.test.js` | 3 | Acceso sin token/inválido (`401`), login/RBAC/logout, clave errónea (`401`). |
| `backend/test/patterns.test.js` | 4 | Observer, State (`Pendiente`/`Rezagada`/`Entregada`) y Strategy. |
| `backend/test/registro.test.js` | 4 | Validación registro público (`8–12` chars, RUT 9 chars), depto ocupado (`409`), RUT duplicado (`409`), aprobación admin (`1201`) y login. |
| `backend/test/encomiendas.test.js` | 4 | Casos válidos/inválidos de Caja Negra (`Actividad_Practica_19112026_.docx`), edición, notificaciones, entrega a tercero, bloqueo doble entrega, `/rezagadas`, orden `CU05` y blindaje SQLite (`12` triggers, `PRAGMA foreign_keys = OFF`, `idx_depto_un_ocupante_activo` y `CHECK`). |
| `backend/test/seguridad_roles.test.js` | 8 | Bloqueo/expiración de 5 intentos, ausencia de `password_hash`, RBAC/IDOR, revocación inmediata al desactivar, colisión `101`, RUT 9 chars + clave >12 chars + cruce de duplicados (`409`), disponibilidad de deptos (`110`/`120`) y cuerpos malformados (`400`). |
| `backend/test/turnos_dashboard.test.js` | 3 | Cierre de turno + `AUDITORIA.id_turno`, `GET /api/dashboard` (`desde > hasta` y `entregadas_hoy`) y `GET /api/resumen-publico` (`120` deptos sin PII). |
| `backend/test/operacion.test.js` | 3 | Health SQLite, respaldo administrativo consistente y recuperación automática desde respaldo. |
| **Total** | **30** | **30 aprobadas, 0 fallidas.** |

## Mejoras recientes y límites de evidencia

- Se agregó `POST /api/encomiendas/:id/notificaciones/reintentar` para reenviar un aviso **interno** y registrar la acción `REENVIO_NOTIFICACION_INTERNA` en `AUDITORIA`.
- La interfaz del conserje muestra el botón **Reenviar aviso interno** solo cuando la encomienda tiene un residente activo asociado.
- Las notificaciones externas (`WhatsApp`, correo, llamada y mensaje externo) siguen sin proveedor configurado; el sistema no las presenta como enviadas.
- HTTPS/TLS, respaldos automáticos, réplica, monitoreo, disponibilidad 99,5 %, pruebas de carga y pruebas formales de usabilidad son objetivos productivos pendientes de evidencia.
- El levantamiento disponible en `backend/routes/levantamiento.js` es demostrativo/simulado mientras no existan instrumentos aplicados.

Si SQLite no puede abrir o superar `PRAGMA quick_check`, `db.js` recupera automáticamente la última copia válida del directorio de respaldos; este escenario está cubierto por una prueba con archivo corrupto.

## Trazabilidad con el informe oficial (`RF01–RF15` y `RNF01–RNF07`)

- **`RF01`–`RF03`:** `POST /api/encomiendas`, `validators.js` (`TIPOS_ENCOMIENDA`, `TAMANOS_ENCOMIENDA`, `parsePositiveInt`, `validarNombrePersona`) y `conserje.js`.
- **`RF04`–`RF05`:** `Observer` + `Strategy` (`observer.js`, `strategy.js`), tabla `NOTIFICACION` y `GET /api/encomiendas/:id/notificaciones` (`CU10`).
- **`RF06`–`RF07`:** `GET /api/encomiendas` (filtros `departamento`, `estado`, `desde`, `hasta`, `q`) y `frontend/conserje.js`.
- **`RF08`–`RF09`:** `PATCH /api/encomiendas/:id/entregar` (`es_tercero`, `nombre_retira`, `observacion`), `PATCH /api/encomiendas/:id` y `EncomiendaStateContext` (`state.js`).
- **`RF10`–`RF11`:** `POST /api/login` (apertura/reutilización de turno), `POST /api/turnos/cerrar`, `GET /api/turnos` y trazabilidad de conserje en `ENCOMIENDA`/`ENTREGA`/`AUDITORIA`.
- **`RF12`–`RF14`:** `GET /api/dashboard` (`entregadas_hoy`, `total_entregadas`, `por_departamento`), `GET /api/rezagadas`, `PUT /api/configuracion/plazo_rezago` (`1..90`) y `admin.js`.
- **`RF15`:** `120` departamentos, CRUD de residentes (`residentes.js`), registro público y bandeja de aprobación (`auth.js`, `residentes.js`).
- **`RNF01`–`RNF07`:** UI directa con pocos clics y responsive (`<= 768px`), SQLite WAL centralizado (`db.js`), RBAC por rol + revocación + `escapeHtml` (`RNF05`), patrones desacoplados (`RNF06`) y arquitectura web ligera Node/Express (`RNF07`).
