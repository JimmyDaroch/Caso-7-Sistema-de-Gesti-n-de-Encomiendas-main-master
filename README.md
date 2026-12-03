# Caso 7 — Sistema de Gestión de Encomiendas

Aplicación web para registrar, avisar, consultar, editar y entregar encomiendas de un edificio residencial de 120 departamentos. El sistema reemplaza los registros manuales de conserjería por una base de datos centralizada, con control de usuarios, turnos, estados, notificaciones, auditoría y paneles diferenciados para conserjes, administración y residentes.

## 1. Requisitos

- Windows, macOS o Linux.
- Node.js `>= 22.5.0` (requerido por `node:sqlite`, declarado en `backend/package.json`).
- npm, incluido con Node.js.
- Un navegador web actualizado.

Comprobar las versiones:

~~~bash
node --version
npm --version
~~~

## 2. Estructura principal

~~~text
Caso7/
├─ backend/
│  ├─ server.js                 # Servidor Express, cabeceras de seguridad, auth y rutas
│  ├─ db.js                     # SQLite WAL, CHECK, 12 triggers (FK/DELETE), índices únicos y seed
│  ├─ utils/validators.js       # Validadores Caja Negra, RUT 9 chars Mód 11 y disponibilidad
│  ├─ routes/                   # Endpoints de autenticación y módulos del sistema
│  ├─ patterns/                 # Observer, State y Strategy
│  ├─ test/                     # 7 suites automatizadas (30 pruebas con DB_PATH temporal)
│  ├─ package.json              # Dependencias: express y bcryptjs
│  └─ encomiendas.db            # Base SQLite local
├─ frontend/
│  ├─ index.html                # Resumen público 12×10, registro de residente y login
│  ├─ conserje.html/js          # Recepción, búsqueda/edición, entrega, turnos y mensajes
│  ├─ admin.html/js             # Dashboard, rezagadas, residentes, turnos, config, auditoría
│  ├─ residente.html/js         # Portal privado del residente
│  ├─ app.js                    # Sesión, fetchAPI (manejo 401), escapeHtml y validadores
│  └─ style.css                 # Estilos comunes y diseño responsivo
├─ documentacion/
│  └─ GUIA_DEFENSA_TECNICA.md   # Guía técnica, trazabilidad RF/RNF y defensa
└─ AUDITORIA_TECNICA.md         # Estado técnico, controles verificados y pruebas
~~~

## 3. Instalación

Abrir una terminal en la carpeta del proyecto y ejecutar:

~~~bash
cd backend
npm install
~~~

`npm install` instala únicamente `express` y `bcryptjs`. No requiere instalar motor de base de datos externo: la implementación local funcional utiliza SQLite embebido (`node:sqlite` en modo WAL). Para el despliegue productivo objetivo planteado en el informe oficial del proyecto, la arquitectura contempla PostgreSQL.

## 4. Iniciar la aplicación

Desde `backend/`:

~~~bash
npm start
~~~

Luego abrir `http://localhost:3000`. Para usar otro puerto:

~~~powershell
$env:PORT=3001
npm start
~~~

## 5. Usuarios de demostración

Los usuarios de ejemplo se crean desde `backend/db.js`:

| Rol | Usuario | Contraseña | Detalle |
|---|---|---|---|
| Administrador | `admin` | `admin123` | Acceso administrativo completo |
| Conserje | `conserje1` | `pass123` | Conserje de turno |
| Conserje | `conserje2` | `pass123` | Conserje secundario |
| Residente (depto 101) | `residente1` | `residente123` | María González (id_residente 1) |
| Residentes (102..1110) | `residente2` .. `residente110` | `residente123` | 110 ocupados iniciales (pisos 1–11); piso 12 (`1201`–`1210`) disponible (total 113 usuarios iniciales) |

En un entorno real se deben cambiar todas las credenciales de demostración.

## 6. Flujo funcional por rol

### 6.1 Portada y registro público (`frontend/index.html`)

- Carga métricas agregadas y grilla completa de 12 pisos × 10 departamentos desde `GET /api/resumen-publico` sin exponer datos personales.
- El botón **Registrarse como residente** abre un modal conectado a `GET /api/departamentos-publicos` y `POST /api/registro-residente`.
- El selector de turno en login aplica únicamente cuando el perfil seleccionado es **Conserje**.

### 6.2 Conserje (`frontend/conserje.html` / `conserje.js`)

1. Visualiza pendientes, entregadas hoy (`entregadas_hoy`) y rezagadas.
2. Registra recepciones (`Carta`, `Documento`, `Paquete`, `Encomienda`; `Pequeño`, `Mediano`, `Grande`) con validación de nombre de destinatario y advertencia si no figura en el departamento (`CU03`).
3. Busca encomiendas por texto, estado y rango de fechas (`Desde`/`Hasta`), consulta historial de notificaciones (`CU10`) y edita encomiendas aún no entregadas (`PATCH /api/encomiendas/:id`).
4. Registra entregas indicando mediante radio si retira el residente o un tercero del mismo departamento (`es_tercero` booleano estricto), bloqueando dobles entregas (`CU08`).
5. Responde mensajes de residentes y cierra su turno desde la barra superior (`POST /api/turnos/cerrar`).

### 6.3 Administrador (`frontend/admin.html` / `admin.js`)

- Dashboard con filtros por fecha y mapa interactivo 12×10.
- Encomiendas rezagadas (`dias > plazo`) con teléfono de contacto.
- Gestión y filtrado de residentes (alta, edición, `WhatsApp`, `tipo_residente`, activar/desactivar con revocación de sesiones) y aprobación/rechazo de solicitudes públicas.
- Consulta de turnos (`GET /api/turnos`), configuración de plazo de rezago (`1..90` días), auditoría con columna `Detalle` y módulo demostrativo de levantamiento (`routes/levantamiento.js`).

### 6.4 Residente (`frontend/residente.html` / `residente.js`)

- Consulta sus propias encomiendas (con cálculo dinámico de `Rezagada`), notificaciones internas (con lectura) y conversaciones con conserjería.

## 7. Arquitectura backend y patrones

- **`server.js`**: configura Express, cabeceras (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), límite JSON `100kb`, normalización de `req.body` a objeto plano y `requireAuth` por token Bearer SHA-256 en tabla `SESION`.
- **Operación y rendimiento**: `GET /api/health` verifica SQLite con `PRAGMA quick_check`; `GET /api/encomiendas` admite `limit`/`offset`; el servidor realiza cierre seguro; el Administrador puede crear respaldos consistentes mediante `POST /api/backups` o `npm run backup`.
- Si la base local se corrompe y existe un respaldo válido, `db.js` recupera automáticamente la última copia disponible antes de continuar el servicio.
- **`utils/validators.js`**: centraliza `parsePositiveInt`, `rutValido` (9 caracteres Módulo 11), `validarNombrePersona`, `validarTelefonoChileno`, `validarCorreo`, `validarFechaISO`, `escapeLike`, `getPlazoRezago`, `calcularEstadoReal` (`dias > plazo`) y disponibilidad de departamentos.
- **Patrones (`backend/patterns/`):**
  - **Observer (`observer.js`)**: desacopla recepción, notificación y auditoría (`EncomiendaSubject`, `NotificationObserver`, `AuditObserver`).
  - **State (`state.js`)**: controla transiciones `Pendiente` / `Rezagada` / `Entregada` y bloquea doble entrega.
  - **Strategy (`strategy.js`)**: selecciona estrategia de notificación; cuando un canal externo devuelve `'No configurada'`, `NotificationObserver` genera el aviso interno real mediante `InternalNotificationStrategy`.

## 8. API principal

| Ruta | Método | Acceso | Descripción |
|---|---|---|---|
| `/api/resumen-publico` | `GET` | Público | Conteos agregados y estado por departamento |
| `/api/health` | `GET` | Público | Estado del servidor y verificación SQLite |
| `/api/departamentos-publicos` | `GET` | Público | Lista número, piso y disponibilidad real (`120` deptos: `110` ocupados, `10` libres en piso 12) |
| `/api/registro-residente` | `POST` | Público | Solicitud de registro pendiente de aprobación |
| `/api/login` / `/api/logout` | `POST` | Público / Auth | Autenticación, bloqueo por intentos y sesión |
| `/api/encomiendas` | `GET`, `POST` | Conserje / Admin | Consulta filtrada y recepción (solo Conserje) |
| `/api/encomiendas/:id` | `PATCH` | Conserje | Edición de encomienda no entregada + auditoría |
| `/api/encomiendas/:id/notificaciones` | `GET` | Conserje / Admin | Historial de notificaciones de la encomienda |
| `/api/encomiendas/:id/notificaciones/reintentar` | `POST` | Conserje / Admin | Reenvío de aviso interno con registro de auditoría |
| `/api/encomiendas/:id/entregar` | `PATCH` | Conserje | Entrega a residente o tercero (`es_tercero`) |
| `/api/rezagadas` | `GET` | Conserje / Admin | Encomiendas pendientes con `dias > plazo` |
| `/api/residentes` | `GET`, `POST` | Conserje / Admin | Padrón filtrado (columnas operativas para Conserje) |
| `/api/residentes/:id` / `/estado` | `PATCH` | Admin | Edición y activación/desactivación con revocación |
| `/api/solicitudes-registro` | `GET`, `PATCH` | Admin | Revisión, aprobación y rechazo (sin `password_hash`) |
| `/api/dashboard` | `GET` | Conserje / Admin | Métricas (`entregadas_hoy`, etc.) y resumen por depto |
| `/api/turnos` / `/api/turnos/cerrar` | `GET` / `POST` | Admin / Conserje | Consulta y cierre transaccional de turno |
| `/api/configuracion/plazo_rezago` | `GET`, `PUT` | Conserje-Admin / Admin | Consulta y actualización (`1..90` días) |
| `/api/auditoria` / `/api/levantamiento` | `GET` | Admin | Bitácora de auditoría y datos demo de levantamiento |
| `/api/backups` | `POST` | Admin | Crea un respaldo SQLite consistente |
| `/api/residente/*` y `/api/conversaciones*` | `GET`, `POST`, `PATCH` | Residente / Conserje | Portal privado y mensajería (Admin bloqueado con 403) |

## 9. Ejecutar las pruebas

Desde `backend/`:

~~~bash
npm test
~~~

Todas las suites utilizan bases SQLite temporales aisladas en `os.tmpdir()` vía `DB_PATH`, sin tocar `backend/encomiendas.db`. Resultado verificado:

~~~text
tests 30
pass 30
fail 0
~~~

Suites incluidas en `backend/test/`:
- `auth.test.js` (3 pruebas)
- `patterns.test.js` (4 pruebas)
- `registro.test.js` (4 pruebas: validaciones 8–12 chars/RUT 9 chars, depto ocupado `409`, RUT duplicado `409` y aprobación en `1201`)
- `encomiendas.test.js` (4 pruebas: Caja Negra + flujo completo + orden CU05 + 12 triggers, índice único activo y `CHECK` con `foreign_keys = OFF`)
- `seguridad_roles.test.js` (8 pruebas: bloqueo, RBAC, IDOR, revocación, RUT 9 chars/duplicados, clave >12 chars, disponibilidad de deptos y payloads)
- `turnos_dashboard.test.js` (3 pruebas: cierre de turno, dashboard y resumen público)
- `operacion.test.js` (3 pruebas: health, respaldo y recuperación automática de SQLite)

## 10. Estado de implementación y limitaciones

### Implementado y verificado

- Recepción, consulta, edición de pendientes, entrega a residente o tercero y bloqueo de doble entrega.
- Autenticación, roles, bloqueo temporal por intentos fallidos, revocación de sesiones y auditoría.
- Notificación interna en el portal del residente, historial de notificaciones y reenvío interno trazable.
- Validaciones de datos en servidor, restricciones SQLite, transacciones, índices y triggers de integridad.
- Suite automatizada ejecutada desde `backend/`: **30 pruebas aprobadas, 0 fallidas**, incluyendo cinco consultas concurrentes sobre 10.000 registros con paginación y recuperación automática desde respaldo.

### Propuesto para un despliegue productivo, pero no implementado en este prototipo

- HTTPS/TLS, PostgreSQL, réplica, respaldos automáticos, monitoreo y alta disponibilidad.
- Integración real con WhatsApp, correo o telefonía. Esos canales se registran como no configurados y se utiliza el aviso interno como alternativa funcional.
- Pruebas formales de usabilidad, carga con 10.000 registros y medición de disponibilidad mensual del 99,5 %.

El módulo de levantamiento contiene información **simulada/demostrativa** mientras no se apliquen entrevistas o encuestas reales. Estas limitaciones no deben presentarse como resultados medidos.
