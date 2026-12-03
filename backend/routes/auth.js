// routes/auth.js — resumen público, registro público, login y logout.
// Propósito: controla identidad, credenciales, sesiones y permisos iniciales.
// Si se elimina: nadie podría iniciar sesión ni registrar una solicitud de residente.
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { getDb } = require('../db');
const {
  MEDIOS_VALIDOS,
  TIPOS_RESIDENTE,
  TIPOS_TURNO,
  parsePositiveInt,
  normalizarRut,
  rutValido,
  validarNombrePersona,
  validarTelefonoChileno,
  validarCorreo,
  getPlazoRezago,
  calcularEstadoReal,
  getDepartamentosDisponibilidad,
  getOcupanteActivoDepto,
} = require('../utils/validators');

const router = express.Router();

// Estado mínimo para monitoreo local sin exponer datos personales.
router.get('/health', (req, res) => {
  try {
    const db = getDb();
    const check = db.prepare('PRAGMA quick_check').get();
    if (!check || check.quick_check !== 'ok') {
      return res.status(503).json({ status: 'degraded', database: 'error' });
    }
    return res.json({ status: 'ok', database: 'ok', timestamp: new Date().toISOString() });
  } catch (error) {
    return res.status(503).json({ status: 'unavailable', database: 'error' });
  }
});

// Solo expone número, piso y disponibilidad; no entrega información personal.
router.get('/departamentos-publicos', (req, res) => {
  const list = getDepartamentosDisponibilidad(getDb()).map(({ numero, piso, disponible, ocupado_tipo }) => ({
    numero,
    piso,
    disponible,
    ocupado_tipo,
  }));
  res.json(list);
});

// Resumen público agregado (120 departamentos y conteos por estado, sin datos personales).
router.get('/resumen-publico', (req, res) => {
  const db = getDb();
  const plazo = getPlazoRezago(db);

  const deptos = db
    .prepare('SELECT id_departamento, numero, CAST(numero / 100 AS INTEGER) AS piso FROM DEPARTAMENTO ORDER BY numero')
    .all();

  const activas = db
    .prepare("SELECT id_departamento, estado, fecha_recepcion FROM ENCOMIENDA WHERE estado = 'Pendiente'")
    .all();

  const conteosPorDepto = new Map();
  let pendientes = 0;
  let rezagadas = 0;

  for (const enc of activas) {
    const estadoReal = calcularEstadoReal(enc, plazo);
    const actual = conteosPorDepto.get(enc.id_departamento) || { pendientes: 0, rezagadas: 0 };
    if (estadoReal === 'Rezagada') {
      actual.rezagadas += 1;
      rezagadas += 1;
    } else {
      actual.pendientes += 1;
      pendientes += 1;
    }
    conteosPorDepto.set(enc.id_departamento, actual);
  }

  let sinNovedad = 0;
  const departamentos = deptos.map((d) => {
    const c = conteosPorDepto.get(d.id_departamento) || { pendientes: 0, rezagadas: 0 };
    let estado = 'sin_novedad';
    if (c.rezagadas > 0) estado = 'rezagada';
    else if (c.pendientes > 0) estado = 'pendiente';
    else sinNovedad += 1;

    return {
      numero: d.numero,
      piso: d.piso,
      estado,
      pendientes: c.pendientes,
      rezagadas: c.rezagadas,
    };
  });

  return res.json({
    total_departamentos: deptos.length,
    pendientes,
    rezagadas,
    sin_novedad: sinNovedad,
    departamentos,
  });
});

// Registro público: nunca recibe un rol desde el cliente. Toda solicitud queda pendiente.
router.post('/registro-residente', (req, res) => {
  const b = req.body;
  const db = getDb();

  const nombres = typeof b.nombres === 'string' ? b.nombres.trim() : '';
  const apellidos = typeof b.apellidos === 'string' ? b.apellidos.trim() : '';
  const rut = normalizarRut(b.rut);
  const usuario = typeof b.usuario === 'string' ? b.usuario.trim() : '';
  const correo = typeof b.correo === 'string' ? b.correo.trim().toLowerCase() : '';
  const telefono = typeof b.telefono === 'string' ? b.telefono.trim() : '';
  const tipo = typeof b.tipo_residente === 'string' ? b.tipo_residente.trim().toLowerCase() : '';
  const medio = typeof b.medio_preferido === 'string' && b.medio_preferido.trim() ? b.medio_preferido.trim() : 'mensaje';
  const password = typeof b.password === 'string' ? b.password.trim() : '';
  const confirmacion = typeof b.confirmacion === 'string' ? b.confirmacion.trim() : '';
  const numDepto = parsePositiveInt(b.departamento);

  if (!nombres || !apellidos || !rut || !usuario || !correo || !telefono || !password || !confirmacion || !numDepto) {
    return res.status(400).json({ error: 'Complete todos los campos obligatorios y seleccione un departamento válido.' });
  }
  if (!validarNombrePersona(nombres) || !validarNombrePersona(apellidos)) {
    return res.status(400).json({ error: 'Nombres y apellidos deben contener solo letras latinas válidas.' });
  }
  const depto = db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE numero = ?').get(numDepto);
  if (!depto) {
    return res.status(400).json({ error: 'El departamento seleccionado no existe.' });
  }
  const ocupante = getOcupanteActivoDepto(db, depto.id_departamento);
  if (ocupante) {
    return res.status(409).json({
      error: `El departamento ${numDepto} no está disponible (ocupado por ${ocupante.tipo_residente}).`,
    });
  }
  if (!rutValido(rut)) {
    return res.status(400).json({ error: 'El RUT chileno no es válido.' });
  }
  if (!validarCorreo(correo)) {
    return res.status(400).json({ error: 'El correo electrónico no es válido.' });
  }
  if (!validarTelefonoChileno(telefono)) {
    return res.status(400).json({ error: 'El teléfono debe tener formato chileno (+56912345678).' });
  }
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(usuario)) {
    return res.status(400).json({ error: 'El usuario debe tener entre 3 y 40 caracteres alfanuméricos, ".", "_" o "-".' });
  }
  if (password.length < 8 || password.length > 12) {
    return res.status(400).json({ error: 'La contraseña debe tener entre 8 y 12 caracteres.' });
  }
  if (password !== confirmacion) {
    return res.status(400).json({ error: 'La confirmación de contraseña no coincide.' });
  }
  if (!TIPOS_RESIDENTE.includes(tipo)) {
    return res.status(400).json({ error: 'El tipo de residente debe ser propietario o arrendatario.' });
  }
  if (!MEDIOS_VALIDOS.includes(medio)) {
    return res.status(400).json({ error: 'El medio de notificación seleccionado no es válido.' });
  }

  const duplicado = db
    .prepare(
      `SELECT 1 FROM RESIDENTE WHERE rut = ? OR usuario_login = ?
       UNION
       SELECT 1 FROM USUARIO WHERE usuario = ?
       UNION
       SELECT 1 FROM SOLICITUD_REGISTRO WHERE (rut = ? OR usuario_login = ?) AND estado = 'Pendiente'`
    )
    .get(rut, usuario, usuario, rut, usuario);
  if (duplicado) {
    return res.status(409).json({ error: 'El RUT o nombre de usuario ya está registrado o tiene una solicitud pendiente.' });
  }

  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare(
      `INSERT INTO SOLICITUD_REGISTRO
        (nombres, apellidos, rut, telefono, correo, id_departamento, tipo_residente, usuario_login, password_hash, medio_preferido, fecha_registro)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(nombres, apellidos, rut, telefono, correo, depto.id_departamento, tipo, usuario, hash, medio, now);

  return res.status(201).json({
    id_solicitud: Number(result.lastInsertRowid),
    estado: 'Pendiente',
    mensaje: 'Solicitud enviada. Queda pendiente de aprobación administrativa.',
  });
});

router.post('/login', (req, res) => {
  const { usuario, password, tipo_turno, perfil } = req.body;
  if (typeof usuario !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'usuario y password deben ser texto válido.' });
  }

  const usuarioTrim = usuario.trim();
  if (!usuarioTrim || !password || password.length > 72) {
    return res.status(400).json({ error: 'usuario y password válidos son requeridos (máx. 72 caracteres).' });
  }

  const db = getDb();
  const user = db
    .prepare(
      `SELECT u.id_usuario, u.nombre, u.password_hash, u.id_rol, u.id_residente, resident.activo,
              u.intentos_fallidos, u.bloqueado_hasta, r.nombre AS rol
       FROM USUARIO u
       JOIN ROL r ON r.id_rol = u.id_rol
       LEFT JOIN RESIDENTE resident ON resident.id_residente = u.id_residente
       WHERE u.usuario = ?`
    )
    .get(usuarioTrim);

  if (!user) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }

  // Verificar bloqueo temporal y resetear si ya expiró ANTES de validar contraseña
  if (user.bloqueado_hasta) {
    const bloqueadoHasta = new Date(user.bloqueado_hasta);
    if (!Number.isNaN(bloqueadoHasta.getTime()) && bloqueadoHasta > new Date()) {
      db.prepare('INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)')
        .run(user.id_usuario, null, 'LOGIN_BLOQUEADO', JSON.stringify({ usuario: usuarioTrim }), new Date().toISOString());
      return res.status(403).json({ error: `Cuenta bloqueada hasta ${user.bloqueado_hasta}` });
    }
    db.prepare('UPDATE USUARIO SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id_usuario = ?')
      .run(user.id_usuario);
    user.intentos_fallidos = 0;
    user.bloqueado_hasta = null;
  }

  // Verificar contraseña antes de exponer errores de rol o estado (evita enumeración)
  const passwordOk = bcrypt.compareSync(password, user.password_hash);
  if (!passwordOk) {
    const nuevoIntentos = (user.intentos_fallidos || 0) + 1;
    const now = new Date().toISOString();
    if (nuevoIntentos >= 5) {
      const bloqueadoHasta = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE USUARIO SET intentos_fallidos = ?, bloqueado_hasta = ? WHERE id_usuario = ?')
          .run(nuevoIntentos, bloqueadoHasta, user.id_usuario);
        db.prepare('INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)')
          .run(user.id_usuario, null, 'LOGIN_BLOQUEADO', JSON.stringify({ usuario: usuarioTrim, intentos: nuevoIntentos }), now);
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch {}
        return res.status(500).json({ error: 'No se pudo procesar el intento de acceso.' });
      }
      return res.status(403).json({ error: 'Cuenta bloqueada por 15 minutos por múltiples intentos fallidos' });
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE USUARIO SET intentos_fallidos = ? WHERE id_usuario = ?')
        .run(nuevoIntentos, user.id_usuario);
      db.prepare('INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)')
        .run(user.id_usuario, null, 'LOGIN_FALLIDO', JSON.stringify({ usuario: usuarioTrim, intentos: nuevoIntentos }), now);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      return res.status(500).json({ error: 'No se pudo procesar el intento de acceso.' });
    }
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }

  if (user.id_rol === 3 && user.activo !== 1) {
    return res.status(403).json({ error: 'La cuenta de residente está inactiva.' });
  }

  const perfilPorRol = { 1: 'Conserje', 2: 'Administrador', 3: 'Residente' };
  if (perfil && perfilPorRol[user.id_rol] !== perfil) {
    return res.status(403).json({ error: 'El tipo de acceso no corresponde a esta cuenta' });
  }

  const now = new Date().toISOString();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expira = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  let id_turno = null;

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE USUARIO SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id_usuario = ?')
      .run(user.id_usuario);

    // Abrir turno exclusivamente para conserjería; mantener abierto si coincide tipo_turno (CU01)
    if (user.id_rol === 1) {
      const turnoTipo = TIPOS_TURNO.includes(tipo_turno) ? tipo_turno : 'Mañana';
      const turnoAbierto = db
        .prepare('SELECT id_turno, tipo_turno FROM TURNO WHERE id_usuario = ? AND fecha_cierre IS NULL ORDER BY fecha_apertura DESC LIMIT 1')
        .get(user.id_usuario);

      if (turnoAbierto && turnoAbierto.tipo_turno === turnoTipo) {
        id_turno = turnoAbierto.id_turno;
      } else {
        if (turnoAbierto) {
          db.prepare('UPDATE TURNO SET fecha_cierre = ? WHERE id_turno = ?').run(now, turnoAbierto.id_turno);
        }
        const turnoResult = db
          .prepare('INSERT INTO TURNO (id_usuario, tipo_turno, fecha_apertura, fecha_cierre) VALUES (?, ?, ?, NULL)')
          .run(user.id_usuario, turnoTipo, now);
        id_turno = Number(turnoResult.lastInsertRowid);
      }
    }

    db.prepare('INSERT INTO AUDITORIA (id_usuario, id_turno, accion, fecha) VALUES (?, ?, ?, ?)')
      .run(user.id_usuario, id_turno, 'LOGIN', now);

    db.prepare('INSERT INTO SESION (id_usuario, token_hash, fecha_creacion, fecha_expiracion) VALUES (?, ?, ?, ?)')
      .run(user.id_usuario, tokenHash, now, expira);

    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo iniciar sesión.' });
  }

  return res.json({
    id_usuario: user.id_usuario,
    nombre: user.nombre,
    rol: user.rol,
    id_residente: user.id_residente || null,
    id_turno,
    token,
    expira,
  });
});

router.post('/logout', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
  if (token) {
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    getDb().prepare('UPDATE SESION SET revocada = 1 WHERE token_hash = ?').run(hash);
  }
  res.status(204).end();
});

module.exports = router;
