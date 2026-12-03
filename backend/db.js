// db.js — Inicializa SQLite, crea tablas, aplica migraciones y carga datos de ejemplo.
// Si se elimina: el backend no tendría persistencia ni estructura de datos.
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');
const { calcularDvRut } = require('./utils/validators');
const { restoreLatestBackup } = require('./utils/backup');

// En pruebas se puede usar DB_PATH para aislar los datos y no tocar la base real.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'encomiendas.db');

let db;

function getDb() {
  if (!db) {
    try {
      initializeDatabase();
    } catch (error) {
      try { if (db) db.close(); } catch {}
      db = null;
      const recovered = restoreLatestBackup(DB_PATH);
      if (!recovered) throw error;
      initializeDatabase();
      console.warn('[db] Base recuperada automáticamente desde ' + recovered.filename);
    }
  }
  return db;
}

function initializeDatabase() {
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  initSchema();
  migrateSchema();
  seedData();
  const check = db.prepare('PRAGMA quick_check').get();
  if (!check || check.quick_check !== 'ok') {
    throw new Error('La comprobación de integridad SQLite no fue satisfactoria.');
  }
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ROL (
      id_rol INTEGER PRIMARY KEY,
      nombre TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS DEPARTAMENTO (
      id_departamento INTEGER PRIMARY KEY AUTOINCREMENT,
      numero          INTEGER UNIQUE NOT NULL CHECK (numero BETWEEN 101 AND 1210)
    );

    CREATE TABLE IF NOT EXISTS RESIDENTE (
      id_residente    INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre          TEXT NOT NULL
        CHECK (length(trim(nombre)) >= 2 AND nombre NOT GLOB '*[0-9@#$%^&*()_=+/<>{}|\\]*'),
      id_departamento INTEGER NOT NULL REFERENCES DEPARTAMENTO(id_departamento),
      telefono        TEXT
        CHECK (telefono IS NULL OR telefono GLOB '+569[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR telefono GLOB '569[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
      correo          TEXT
        CHECK (correo IS NULL OR (correo LIKE '%_@_%._%' AND length(correo) <= 120)),
      medio_preferido TEXT NOT NULL DEFAULT 'mensaje'
        CHECK (medio_preferido IN ('mensaje', 'llamada', 'correo', 'WhatsApp')),
      apellidos       TEXT,
      rut             TEXT
        CHECK (rut IS NULL OR (length(rut) = 9 AND rut GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9Kk]')),
      usuario_login   TEXT,
      password_hash   TEXT,
      tipo_residente  TEXT NOT NULL DEFAULT 'propietario'
        CHECK (tipo_residente IN ('propietario', 'arrendatario')),
      activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
      fecha_registro  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      estado_cuenta   TEXT NOT NULL DEFAULT 'Activa' CHECK (estado_cuenta IN ('Activa', 'Inactiva'))
    );

    CREATE TABLE IF NOT EXISTS USUARIO (
      id_usuario        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre            TEXT NOT NULL,
      usuario           TEXT UNIQUE NOT NULL,
      password_hash     TEXT NOT NULL,
      id_rol            INTEGER NOT NULL REFERENCES ROL(id_rol),
      intentos_fallidos INTEGER DEFAULT 0 CHECK (intentos_fallidos >= 0),
      bloqueado_hasta   TEXT,
      id_residente      INTEGER REFERENCES RESIDENTE(id_residente)
    );

    CREATE TABLE IF NOT EXISTS TURNO (
      id_turno       INTEGER PRIMARY KEY AUTOINCREMENT,
      id_usuario     INTEGER NOT NULL REFERENCES USUARIO(id_usuario),
      tipo_turno     TEXT NOT NULL
        CHECK (tipo_turno IN ('Mañana', 'Tarde', 'Noche')),
      fecha_apertura TEXT NOT NULL,
      fecha_cierre   TEXT
    );

    CREATE TABLE IF NOT EXISTS SOLICITUD_REGISTRO (
      id_solicitud         INTEGER PRIMARY KEY AUTOINCREMENT,
      nombres              TEXT NOT NULL,
      apellidos            TEXT NOT NULL,
      rut                  TEXT NOT NULL,
      telefono             TEXT NOT NULL,
      correo               TEXT NOT NULL,
      id_departamento      INTEGER NOT NULL REFERENCES DEPARTAMENTO(id_departamento),
      tipo_residente       TEXT NOT NULL
        CHECK (tipo_residente IN ('propietario', 'arrendatario')),
      usuario_login        TEXT NOT NULL,
      password_hash        TEXT NOT NULL,
      medio_preferido      TEXT NOT NULL
        CHECK (medio_preferido IN ('mensaje', 'llamada', 'correo', 'WhatsApp')),
      estado               TEXT NOT NULL DEFAULT 'Pendiente'
        CHECK (estado IN ('Pendiente', 'Aprobada', 'Rechazada')),
      fecha_registro       TEXT NOT NULL,
      fecha_resolucion     TEXT,
      id_usuario_resolutor INTEGER REFERENCES USUARIO(id_usuario),
      motivo_rechazo       TEXT
    );

    CREATE TABLE IF NOT EXISTS ENCOMIENDA (
      id_encomienda        INTEGER PRIMARY KEY AUTOINCREMENT,
      id_departamento      INTEGER NOT NULL REFERENCES DEPARTAMENTO(id_departamento),
      id_residente         INTEGER REFERENCES RESIDENTE(id_residente),
      nombre_destinatario  TEXT NOT NULL
        CHECK (length(trim(nombre_destinatario)) >= 2 AND nombre_destinatario NOT GLOB '*[0-9@#$%^&*()_=+/<>{}|\\]*'),
      tipo                 TEXT NOT NULL
        CHECK (tipo IN ('Carta', 'Documento', 'Paquete', 'Encomienda')),
      tamano               TEXT NOT NULL
        CHECK (tamano IN ('Pequeño', 'Mediano', 'Grande')),
      estado               TEXT NOT NULL DEFAULT 'Pendiente'
        CHECK (estado IN ('Pendiente', 'Rezagada', 'Entregada')),
      fecha_recepcion      TEXT NOT NULL,
      id_usuario_recepcion INTEGER REFERENCES USUARIO(id_usuario),
      id_turno_recepcion   INTEGER REFERENCES TURNO(id_turno),
      observacion          TEXT
    );

    CREATE TABLE IF NOT EXISTS ENTREGA (
      id_entrega    INTEGER PRIMARY KEY AUTOINCREMENT,
      id_encomienda INTEGER NOT NULL REFERENCES ENCOMIENDA(id_encomienda),
      id_usuario    INTEGER REFERENCES USUARIO(id_usuario),
      id_turno      INTEGER REFERENCES TURNO(id_turno),
      id_residente  INTEGER REFERENCES RESIDENTE(id_residente),
      nombre_retira TEXT NOT NULL
        CHECK (length(trim(nombre_retira)) >= 2 AND nombre_retira NOT GLOB '*[0-9@#$%^&*()_=+/<>{}|\\]*'),
      es_tercero    INTEGER NOT NULL DEFAULT 0 CHECK (es_tercero IN (0, 1)),
      observacion   TEXT,
      fecha_entrega TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS NOTIFICACION (
      id_notificacion INTEGER PRIMARY KEY AUTOINCREMENT,
      id_encomienda   INTEGER NOT NULL REFERENCES ENCOMIENDA(id_encomienda),
      medio           TEXT NOT NULL,
      resultado       TEXT NOT NULL,
      fecha           TEXT NOT NULL,
      id_residente    INTEGER REFERENCES RESIDENTE(id_residente),
      contenido       TEXT,
      leida           INTEGER NOT NULL DEFAULT 0 CHECK (leida IN (0, 1)),
      fecha_lectura   TEXT
    );

    CREATE TABLE IF NOT EXISTS AUDITORIA (
      id_auditoria INTEGER PRIMARY KEY AUTOINCREMENT,
      id_usuario   INTEGER REFERENCES USUARIO(id_usuario),
      id_turno     INTEGER REFERENCES TURNO(id_turno),
      accion       TEXT NOT NULL,
      detalle      TEXT,
      fecha        TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS CONFIGURACION (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
        CHECK (clave <> 'plazo_rezago_dias' OR (valor GLOB '[0-9]*' AND CAST(valor AS INTEGER) BETWEEN 1 AND 90))
    );

    CREATE TABLE IF NOT EXISTS SESION (
      id_sesion        INTEGER PRIMARY KEY AUTOINCREMENT,
      id_usuario       INTEGER NOT NULL REFERENCES USUARIO(id_usuario),
      token_hash       TEXT UNIQUE NOT NULL,
      fecha_creacion   TEXT NOT NULL,
      fecha_expiracion TEXT NOT NULL,
      revocada         INTEGER NOT NULL DEFAULT 0 CHECK (revocada IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS CONVERSACION (
      id_conversacion INTEGER PRIMARY KEY AUTOINCREMENT,
      id_residente    INTEGER NOT NULL REFERENCES RESIDENTE(id_residente),
      id_encomienda   INTEGER REFERENCES ENCOMIENDA(id_encomienda),
      fecha_creacion  TEXT NOT NULL,
      activa          INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS MENSAJE (
      id_mensaje           INTEGER PRIMARY KEY AUTOINCREMENT,
      id_conversacion      INTEGER NOT NULL REFERENCES CONVERSACION(id_conversacion),
      id_usuario_remitente INTEGER NOT NULL REFERENCES USUARIO(id_usuario),
      contenido            TEXT NOT NULL,
      fecha                TEXT NOT NULL,
      leido                INTEGER NOT NULL DEFAULT 0 CHECK (leido IN (0, 1)),
      fecha_lectura        TEXT
    );
  `);
}

function migrateSchema() {
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  const addColumn = (table, name, definition) => {
    if (!columns(table).includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };

  addColumn('USUARIO', 'id_residente', 'INTEGER');
  addColumn('RESIDENTE', 'apellidos', 'TEXT');
  addColumn('RESIDENTE', 'rut', 'TEXT');
  addColumn('RESIDENTE', 'usuario_login', 'TEXT');
  addColumn('RESIDENTE', 'password_hash', 'TEXT');
  addColumn('RESIDENTE', 'tipo_residente', "TEXT NOT NULL DEFAULT 'propietario'");
  addColumn('RESIDENTE', 'activo', 'INTEGER NOT NULL DEFAULT 1');
  addColumn('RESIDENTE', 'fecha_registro', 'TEXT');
  addColumn('RESIDENTE', 'estado_cuenta', "TEXT NOT NULL DEFAULT 'Activa'");
  addColumn('ENTREGA', 'es_tercero', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('ENTREGA', 'observacion', 'TEXT');
  addColumn('NOTIFICACION', 'id_residente', 'INTEGER');
  addColumn('NOTIFICACION', 'contenido', 'TEXT');
  addColumn('NOTIFICACION', 'leida', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('NOTIFICACION', 'fecha_lectura', 'TEXT');
  addColumn('AUDITORIA', 'detalle', 'TEXT');

  // Índices de integridad y rendimiento
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_entrega_encomienda_unica ON ENTREGA(id_encomienda);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_residente_rut_unico ON RESIDENTE(rut) WHERE rut IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_residente_usuario_unico ON RESIDENTE(usuario_login) WHERE usuario_login IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_usuario_residente_unico ON USUARIO(id_residente) WHERE id_residente IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_solicitud_rut_pendiente ON SOLICITUD_REGISTRO(rut) WHERE estado = 'Pendiente';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_solicitud_usuario_pendiente ON SOLICITUD_REGISTRO(usuario_login) WHERE estado = 'Pendiente';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_depto_un_ocupante_activo ON RESIDENTE(id_departamento) WHERE activo = 1;
    CREATE INDEX IF NOT EXISTS idx_encomienda_depto ON ENCOMIENDA(id_departamento);
    CREATE INDEX IF NOT EXISTS idx_encomienda_estado_fecha ON ENCOMIENDA(estado, fecha_recepcion);
    CREATE INDEX IF NOT EXISTS idx_encomienda_residente ON ENCOMIENDA(id_residente);
    CREATE INDEX IF NOT EXISTS idx_notificacion_residente ON NOTIFICACION(id_residente);
    CREATE INDEX IF NOT EXISTS idx_notificacion_encomienda ON NOTIFICACION(id_encomienda);
    CREATE INDEX IF NOT EXISTS idx_mensaje_conversacion ON MENSAJE(id_conversacion);
    CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON AUDITORIA(fecha);
  `);

  // Triggers de blindaje contra manipulación directa en SQLite
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_no_delete_encomienda
    BEFORE DELETE ON ENCOMIENDA
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: no se permite eliminar encomiendas del historial');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_delete_entrega
    BEFORE DELETE ON ENTREGA
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: no se permite eliminar registros de entrega');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_delete_auditoria
    BEFORE DELETE ON AUDITORIA
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: la bitácora de auditoría es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_update_auditoria
    BEFORE UPDATE ON AUDITORIA
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: la bitácora de auditoría es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_update_encomienda_entregada
    BEFORE UPDATE ON ENCOMIENDA
    WHEN OLD.estado = 'Entregada'
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: una encomienda entregada no puede modificarse');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_doble_entrega_db
    BEFORE INSERT ON ENTREGA
    WHEN (SELECT estado FROM ENCOMIENDA WHERE id_encomienda = NEW.id_encomienda) = 'Entregada'
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: la encomienda ya fue entregada');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_delete_departamento
    BEFORE DELETE ON DEPARTAMENTO
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: no se permite eliminar departamentos');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_no_delete_residente
    BEFORE DELETE ON RESIDENTE
    BEGIN
      SELECT RAISE(ABORT, 'Operación prohibida: desactive el residente en lugar de eliminarlo');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_fk_residente_depto
    BEFORE INSERT ON RESIDENTE
    WHEN NOT EXISTS (SELECT 1 FROM DEPARTAMENTO WHERE id_departamento = NEW.id_departamento)
    BEGIN
      SELECT RAISE(ABORT, 'Departamento inexistente');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_fk_residente_depto_upd
    BEFORE UPDATE OF id_departamento ON RESIDENTE
    WHEN NOT EXISTS (SELECT 1 FROM DEPARTAMENTO WHERE id_departamento = NEW.id_departamento)
    BEGIN
      SELECT RAISE(ABORT, 'Departamento inexistente');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_fk_encomienda_depto
    BEFORE INSERT ON ENCOMIENDA
    WHEN NOT EXISTS (SELECT 1 FROM DEPARTAMENTO WHERE id_departamento = NEW.id_departamento)
    BEGIN
      SELECT RAISE(ABORT, 'Departamento inexistente');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_fk_encomienda_depto_upd
    BEFORE UPDATE OF id_departamento ON ENCOMIENDA
    WHEN NOT EXISTS (SELECT 1 FROM DEPARTAMENTO WHERE id_departamento = NEW.id_departamento)
    BEGIN
      SELECT RAISE(ABORT, 'Departamento inexistente');
    END;
  `);

  db.prepare("UPDATE RESIDENTE SET fecha_registro = COALESCE(fecha_registro, datetime('now')) WHERE fecha_registro IS NULL").run();
  db.prepare("UPDATE RESIDENTE SET estado_cuenta = CASE WHEN activo = 1 THEN 'Activa' ELSE 'Inactiva' END WHERE estado_cuenta IS NULL OR estado_cuenta = ''").run();
  db.prepare("INSERT OR IGNORE INTO ROL (id_rol, nombre) VALUES (3, 'Residente')").run();
}

function generarRutSeed(idResidente) {
  const cuerpo = String(20000000 + Number(idResidente));
  return `${cuerpo}${calcularDvRut(cuerpo)}`;
}

function seedResidentAccounts() {
  const residentes = db.prepare('SELECT id_residente, nombre, usuario_login FROM RESIDENTE ORDER BY id_residente').all();
  if (!residentes.length) return;

  const passwordHash = bcrypt.hashSync('residente123', 10);
  const now = new Date().toISOString();

  const updateRes = db.prepare(`
    UPDATE RESIDENTE
    SET usuario_login = COALESCE(usuario_login, ?),
        password_hash = COALESCE(password_hash, ?),
        rut = COALESCE(rut, ?),
        apellidos = COALESCE(apellidos, ''),
        fecha_registro = COALESCE(fecha_registro, ?)
    WHERE id_residente = ?
  `);
  const findUserByRes = db.prepare('SELECT id_usuario FROM USUARIO WHERE id_residente = ?');
  const insertUser = db.prepare(
    'INSERT INTO USUARIO (nombre, usuario, password_hash, id_rol, id_residente) VALUES (?, ?, ?, 3, ?)'
  );

  for (const residente of residentes) {
    const username = residente.usuario_login || `residente${residente.id_residente}`;
    updateRes.run(
      username,
      passwordHash,
      generarRutSeed(residente.id_residente),
      now,
      residente.id_residente
    );
    if (!findUserByRes.get(residente.id_residente)) {
      insertUser.run(residente.nombre, username, passwordHash, residente.id_residente);
    }
  }
}

function seedAllDeptResidents() {
  const deptosSinRes = db.prepare(`
    SELECT d.id_departamento, d.numero
    FROM DEPARTAMENTO d
    LEFT JOIN RESIDENTE r ON r.id_departamento = d.id_departamento
    WHERE r.id_residente IS NULL AND d.numero < 1200
    ORDER BY d.numero
  `).all();
  if (!deptosSinRes.length) return;

  const nombres = [
    'Juan Soto', 'Camila Rojas', 'Matías Silva', 'Valentina Muñoz', 'Sebastián Díaz',
    'Javiera Morales', 'Tomás Contreras', 'Francisca Vargas', 'Nicolás Castro', 'Isidora Flores',
    'Benjamín Herrera', 'Antonia Ramírez', 'Vicente Torres', 'Catalina Araya', 'Martín Fuentes',
    'Constanza Espinoza', 'Joaquín Valenzuela', 'Fernanda Tapia', 'Diego Reyes', 'Paula Núñez'
  ];
  const medios = ['WhatsApp', 'mensaje', 'llamada', 'correo'];
  const insertResidente = db.prepare(
    'INSERT INTO RESIDENTE (nombre, id_departamento, telefono, correo, medio_preferido, tipo_residente) VALUES (?, ?, ?, ?, ?, ?)'
  );

  deptosSinRes.forEach((d, idx) => {
    const nombre = nombres[idx % nombres.length];
    const tel = `+569${String(10000000 + d.numero * 137).slice(0, 8)}`;
    const slug = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.');
    const correo = `${slug}.${d.numero}@edificio.cl`;
    const medio = medios[idx % medios.length];
    const tipoRes = idx % 2 === 0 ? 'propietario' : 'arrendatario';
    insertResidente.run(nombre, d.id_departamento, tel, correo, medio, tipoRes);
  });
}

function seedData() {
  const deptCount = db.prepare('SELECT COUNT(*) as c FROM DEPARTAMENTO').get().c;
  if (deptCount > 0) return;

  // Roles
  db.prepare("INSERT OR IGNORE INTO ROL (id_rol, nombre) VALUES (1, 'Conserje')").run();
  db.prepare("INSERT OR IGNORE INTO ROL (id_rol, nombre) VALUES (2, 'Administrador')").run();
  db.prepare("INSERT OR IGNORE INTO ROL (id_rol, nombre) VALUES (3, 'Residente')").run();

  // Usuarios internos
  const insertUser = db.prepare(
    'INSERT INTO USUARIO (nombre, usuario, password_hash, id_rol) VALUES (?, ?, ?, ?)'
  );
  insertUser.run('Conserje Uno', 'conserje1', bcrypt.hashSync('pass123', 10), 1);
  insertUser.run('Conserje Dos', 'conserje2', bcrypt.hashSync('pass123', 10), 1);
  insertUser.run('Administrador', 'admin', bcrypt.hashSync('admin123', 10), 2);

  // 120 Departamentos (101-110 ... 1201-1210)
  const insertDepto = db.prepare('INSERT INTO DEPARTAMENTO (numero) VALUES (?)');
  for (let piso = 1; piso <= 12; piso++) {
    for (let num = 1; num <= 10; num++) {
      insertDepto.run(piso * 100 + num);
    }
  }

  // Residentes principales + pisos 1 al 11 (piso 12 queda disponible)
  const getDepto = db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE numero = ?');
  const insertResidente = db.prepare(
    'INSERT INTO RESIDENTE (nombre, id_departamento, telefono, correo, medio_preferido, tipo_residente) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const residentes = [
    { nombre: 'María González', depto: 101, tel: '+56912345678', correo: 'maria@email.com', medio: 'WhatsApp', tipo: 'propietario' },
    { nombre: 'Carlos Pérez', depto: 203, tel: '+56923456789', correo: 'carlos@email.com', medio: 'llamada', tipo: 'arrendatario' },
    { nombre: 'Ana Martínez', depto: 305, tel: '+56934567890', correo: 'ana@email.com', medio: 'correo', tipo: 'propietario' },
    { nombre: 'Luis Rodríguez', depto: 410, tel: '+56945678901', correo: 'luis@email.com', medio: 'mensaje', tipo: 'arrendatario' },
    { nombre: 'Sofía Hernández', depto: 502, tel: '+56956789012', correo: 'sofia@email.com', medio: 'WhatsApp', tipo: 'propietario' },
    { nombre: 'Diego López', depto: 608, tel: '+56967890123', correo: 'diego@email.com', medio: 'llamada', tipo: 'arrendatario' },
  ];
  for (const r of residentes) {
    const d = getDepto.get(r.depto);
    if (d) {
      insertResidente.run(r.nombre, d.id_departamento, r.tel, r.correo, r.medio, r.tipo);
    }
  }

  seedAllDeptResidents();
  seedResidentAccounts();

  // Turnos iniciales
  const daysAgo = (n) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
  const insertTurno = db.prepare(
    'INSERT INTO TURNO (id_usuario, tipo_turno, fecha_apertura, fecha_cierre) VALUES (?, ?, ?, ?)'
  );
  insertTurno.run(1, 'Mañana', daysAgo(8), daysAgo(7.5));
  insertTurno.run(1, 'Tarde', daysAgo(3), daysAgo(2.5));

  // 15 Encomiendas de demostración (todas con catálogo RF01 válido)
  const insertEnc = db.prepare(`
    INSERT INTO ENCOMIENDA (id_departamento, id_residente, nombre_destinatario, tipo, tamano, estado, fecha_recepcion, id_usuario_recepcion, id_turno_recepcion, observacion)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertNot = db.prepare(`
    INSERT INTO NOTIFICACION (id_encomienda, id_residente, medio, resultado, contenido, fecha)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertEntrega = db.prepare(`
    INSERT INTO ENTREGA (id_encomienda, id_usuario, id_turno, id_residente, nombre_retira, es_tercero, observacion, fecha_entrega)
    VALUES (?, ?, ?, ?, ?, 0, NULL, ?)
  `);

  const getResidente = (idx) =>
    db.prepare('SELECT id_residente, medio_preferido FROM RESIDENTE ORDER BY id_residente LIMIT 1 OFFSET ?').get(idx);

  const encomiendas = [
    // Rezagadas (> 5 días, estado Pendiente)
    { depto: 101, res: 0, dest: 'María González', tipo: 'Paquete', tam: 'Grande', est: 'Pendiente', dias: 10, obs: 'Caja frágil' },
    { depto: 203, res: 1, dest: 'Carlos Pérez', tipo: 'Documento', tam: 'Pequeño', est: 'Pendiente', dias: 8, obs: null },
    { depto: 305, res: 2, dest: 'Ana Martínez', tipo: 'Paquete', tam: 'Mediano', est: 'Pendiente', dias: 12, obs: 'Requiere firma' },
    // Pendientes recientes
    { depto: 410, res: 3, dest: 'Luis Rodríguez', tipo: 'Paquete', tam: 'Pequeño', est: 'Pendiente', dias: 1, obs: null },
    { depto: 502, res: 4, dest: 'Sofía Hernández', tipo: 'Documento', tam: 'Mediano', est: 'Pendiente', dias: 2, obs: 'Contiene documentos' },
    { depto: 608, res: 5, dest: 'Diego López', tipo: 'Paquete', tam: 'Grande', est: 'Pendiente', dias: 3, obs: null },
    { depto: 101, res: 0, dest: 'María González', tipo: 'Encomienda', tam: 'Mediano', est: 'Pendiente', dias: 4, obs: null },
    { depto: 203, res: 1, dest: 'Carlos Pérez', tipo: 'Carta', tam: 'Grande', est: 'Pendiente', dias: 0, obs: 'Frágil' },
    // Entregadas
    { depto: 305, res: 2, dest: 'Ana Martínez', tipo: 'Paquete', tam: 'Pequeño', est: 'Entregada', dias: 15, obs: null },
    { depto: 410, res: 3, dest: 'Luis Rodríguez', tipo: 'Documento', tam: 'Mediano', est: 'Entregada', dias: 20, obs: null },
    { depto: 502, res: 4, dest: 'Sofía Hernández', tipo: 'Paquete', tam: 'Grande', est: 'Entregada', dias: 10, obs: null },
    { depto: 608, res: 5, dest: 'Diego López', tipo: 'Carta', tam: 'Pequeño', est: 'Entregada', dias: 7, obs: 'Recogido por familiar' },
    { depto: 101, res: 0, dest: 'María González', tipo: 'Documento', tam: 'Grande', est: 'Entregada', dias: 5, obs: null },
    { depto: 203, res: 1, dest: 'Carlos Pérez', tipo: 'Paquete', tam: 'Mediano', est: 'Entregada', dias: 6, obs: null },
    { depto: 305, res: 2, dest: 'Ana Martínez', tipo: 'Encomienda', tam: 'Grande', est: 'Entregada', dias: 9, obs: 'Firmado' },
  ];

  const markEntregada = db.prepare("UPDATE ENCOMIENDA SET estado = 'Entregada' WHERE id_encomienda = ?");

  for (const e of encomiendas) {
    const d = getDepto.get(e.depto);
    const r = getResidente(e.res);
    if (!d || !r) continue;

    const fechaRec = daysAgo(e.dias);
    const estadoInicial = e.est === 'Entregada' ? 'Pendiente' : e.est;
    const result = insertEnc.run(
      d.id_departamento, r.id_residente, e.dest, e.tipo, e.tam, estadoInicial,
      fechaRec, 1, 1, e.obs
    );
    const encId = Number(result.lastInsertRowid);

    const contenido = `Hola ${e.dest}, tienes una encomienda (${e.tipo} - ${e.tam}) disponible en conserjería.`;
    insertNot.run(encId, r.id_residente, 'interna', 'Enviada', contenido, fechaRec);

    if (e.est === 'Entregada') {
      insertEntrega.run(encId, 1, 1, r.id_residente, e.dest, daysAgo(Math.max(0, e.dias - 2)));
      markEntregada.run(encId);
    }
  }

  // Configuración inicial
  db.prepare("INSERT OR IGNORE INTO CONFIGURACION (clave, valor) VALUES (?, ?)").run('plazo_rezago_dias', '5');

  console.log('[db] Datos de ejemplo insertados correctamente.');
}

module.exports = { getDb, closeDb };
