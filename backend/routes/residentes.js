// routes/residentes.js — residentes, solicitudes, edición, estados y departamentos.
// Propósito: permite al administrador mantener el padrón del edificio.
// Si se elimina: CU11 y la gestión administrativa de residentes dejarían de funcionar.
const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb } = require('../db');
const {
  MEDIOS_VALIDOS,
  TIPOS_RESIDENTE,
  parsePositiveInt,
  normalizarRut,
  rutValido,
  validarNombrePersona,
  validarTelefonoChileno,
  validarCorreo,
  escapeLike,
  getDepartamentosDisponibilidad,
  getOcupanteActivoDepto,
} = require('../utils/validators');

const router = express.Router();

const ADMIN_RESIDENTE_COLUMNS = `
  r.id_residente,
  r.nombre,
  r.apellidos,
  r.id_departamento,
  r.telefono,
  r.correo,
  r.medio_preferido,
  r.rut,
  r.tipo_residente,
  r.activo,
  r.fecha_registro,
  r.estado_cuenta
`;

const CONSERJE_RESIDENTE_COLUMNS = `
  r.id_residente,
  r.nombre,
  r.apellidos,
  r.id_departamento,
  r.medio_preferido,
  r.activo
`;

// GET /api/residentes
router.get('/residentes', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar residentes' });
  }
  const db = getDb();
  const cols = req.user.id_rol === 1 ? CONSERJE_RESIDENTE_COLUMNS : ADMIN_RESIDENTE_COLUMNS;
  const { id_departamento, departamento, numero_departamento, nombre, rut, piso, estado } = req.query;

  const clauses = [];
  const params = [];

  const rawIdDepto = id_departamento !== undefined && id_departamento !== '' ? id_departamento : departamento;
  if (rawIdDepto !== undefined && rawIdDepto !== '') {
    const idDepto = parsePositiveInt(rawIdDepto);
    if (!idDepto) {
      return res.status(400).json({ error: 'id_departamento debe ser un entero positivo válido.' });
    }
    clauses.push('r.id_departamento = ?');
    params.push(idDepto);
  }

  if (numero_departamento !== undefined && numero_departamento !== '') {
    const numDepto = parsePositiveInt(numero_departamento);
    if (!numDepto) {
      return res.status(400).json({ error: 'numero_departamento debe ser un entero positivo válido.' });
    }
    clauses.push('d.numero = ?');
    params.push(numDepto);
  }

  if (typeof nombre === 'string' && nombre.trim() !== '') {
    const pattern = `%${escapeLike(nombre.trim())}%`;
    clauses.push("(r.nombre LIKE ? ESCAPE '\\' OR r.apellidos LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }

  if (req.user.id_rol === 2 && typeof rut === 'string' && rut.trim() !== '') {
    const rutLimpio = normalizarRut(rut);
    if (rutLimpio) {
      clauses.push("r.rut LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(rutLimpio)}%`);
    }
  }

  if (piso !== undefined && piso !== '') {
    const pisoNum = parsePositiveInt(piso);
    if (!pisoNum) {
      return res.status(400).json({ error: 'piso debe ser un entero positivo válido.' });
    }
    clauses.push('CAST(d.numero / 100 AS INTEGER) = ?');
    params.push(pisoNum);
  }

  if (estado !== undefined && estado !== '') {
    if (!['Activa', 'Inactiva'].includes(estado)) {
      return res.status(400).json({ error: 'estado debe ser Activa o Inactiva.' });
    }
    clauses.push('r.estado_cuenta = ?');
    params.push(estado);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const residentes = db
    .prepare(
      `SELECT ${cols}, d.numero AS numero_departamento, CAST(d.numero / 100 AS INTEGER) AS piso
       FROM RESIDENTE r
       JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
       ${whereSql}
       ORDER BY r.nombre`
    )
    .all(...params);

  return res.json(residentes);
});

// POST /api/residentes (solo Administrador)
router.post('/residentes', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede registrar residentes' });
  }
  const db = getDb();
  const { nombre, nombres, apellidos, rut, usuario, password, id_departamento, telefono, correo, medio_preferido, tipo_residente } = req.body;

  const nombreTrim = typeof (nombres ?? nombre) === 'string' ? String(nombres ?? nombre).trim() : '';
  const apellidosTrim = typeof apellidos === 'string' ? apellidos.trim() : '';
  const deptoId = parsePositiveInt(id_departamento);
  const medio = typeof medio_preferido === 'string' && medio_preferido.trim() ? medio_preferido.trim() : 'mensaje';
  const tipoRes = typeof tipo_residente === 'string' && tipo_residente.trim() ? tipo_residente.trim().toLowerCase() : 'propietario';
  const rutNorm = rut !== undefined && rut !== null && String(rut).trim() !== '' ? normalizarRut(rut) : null;
  const telTrim = telefono !== undefined && telefono !== null && String(telefono).trim() !== '' ? String(telefono).trim() : null;
  const correoTrim = correo !== undefined && correo !== null && String(correo).trim() !== '' ? String(correo).trim().toLowerCase() : null;
  const usuarioTrim = usuario !== undefined && usuario !== null && String(usuario).trim() !== '' ? String(usuario).trim() : null;
  const passwordTrim = password !== undefined && password !== null && String(password).trim() !== '' ? String(password).trim() : null;

  if (!deptoId || !validarNombrePersona(nombreTrim)) {
    return res.status(400).json({ error: 'Nombre válido e id_departamento positivo son requeridos.' });
  }
  if (apellidosTrim && !validarNombrePersona(apellidosTrim)) {
    return res.status(400).json({ error: 'Los apellidos ingresados no son válidos.' });
  }
  if (!MEDIOS_VALIDOS.includes(medio)) {
    return res.status(400).json({ error: 'medio_preferido inválido' });
  }
  if (!TIPOS_RESIDENTE.includes(tipoRes)) {
    return res.status(400).json({ error: 'Tipo de residente inválido' });
  }
  if (correoTrim && !validarCorreo(correoTrim)) {
    return res.status(400).json({ error: 'Formato de correo inválido' });
  }
  if (telTrim && !validarTelefonoChileno(telTrim)) {
    return res.status(400).json({ error: 'El teléfono debe tener formato chileno (+56912345678).' });
  }
  if (rutNorm && !rutValido(rutNorm)) {
    return res.status(400).json({ error: 'El RUT chileno no es válido' });
  }
  if ((usuarioTrim && !passwordTrim) || (!usuarioTrim && passwordTrim)) {
    return res.status(400).json({ error: 'Debe indicar usuario y contraseña juntos para crear cuenta de acceso.' });
  }
  if (usuarioTrim && !/^[A-Za-z0-9._-]{3,40}$/.test(usuarioTrim)) {
    return res.status(400).json({ error: 'El nombre de usuario debe tener entre 3 y 40 caracteres válidos.' });
  }
  if (passwordTrim && (passwordTrim.length < 8 || passwordTrim.length > 12)) {
    return res.status(400).json({ error: 'La contraseña debe tener entre 8 y 12 caracteres.' });
  }

  const deptoExiste = db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE id_departamento = ?').get(deptoId);
  if (!deptoExiste) {
    return res.status(400).json({ error: 'El departamento seleccionado no existe' });
  }
  const ocupante = getOcupanteActivoDepto(db, deptoId);
  if (ocupante) {
    return res.status(409).json({ error: `Departamento no disponible — ocupado por ${ocupante.tipo_residente}.` });
  }
  if (
    rutNorm &&
    db
      .prepare(
        `SELECT 1 FROM RESIDENTE WHERE rut = ?
         UNION
         SELECT 1 FROM SOLICITUD_REGISTRO WHERE rut = ? AND estado = 'Pendiente'`
      )
      .get(rutNorm, rutNorm)
  ) {
    return res.status(409).json({ error: 'El RUT ya está registrado o tiene una solicitud pendiente' });
  }
  if (
    usuarioTrim &&
    db
      .prepare(
        `SELECT 1 FROM USUARIO WHERE usuario = ?
         UNION
         SELECT 1 FROM RESIDENTE WHERE usuario_login = ?
         UNION
         SELECT 1 FROM SOLICITUD_REGISTRO WHERE usuario_login = ? AND estado = 'Pendiente'`
      )
      .get(usuarioTrim, usuarioTrim, usuarioTrim)
  ) {
    return res.status(409).json({ error: 'El nombre de usuario ya está registrado o tiene una solicitud pendiente' });
  }

  const hasAccount = Boolean(usuarioTrim && passwordTrim);
  const passwordHash = hasAccount ? bcrypt.hashSync(passwordTrim, 10) : null;
  const now = new Date().toISOString();
  let newResId;

  db.exec('BEGIN');
  try {
    const result = db
      .prepare(
        `INSERT INTO RESIDENTE
          (nombre, apellidos, rut, usuario_login, password_hash, id_departamento, telefono, correo, medio_preferido, tipo_residente, activo, estado_cuenta, fecha_registro)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nombreTrim,
        apellidosTrim,
        rutNorm,
        usuarioTrim,
        passwordHash,
        deptoId,
        telTrim,
        correoTrim,
        medio,
        tipoRes,
        hasAccount ? 0 : 1,
        hasAccount ? 'Inactiva' : 'Activa',
        now
      );

    newResId = Number(result.lastInsertRowid);
    if (hasAccount) {
      db.prepare('INSERT INTO USUARIO (nombre, usuario, password_hash, id_rol, id_residente) VALUES (?, ?, ?, 3, ?)')
        .run(`${nombreTrim} ${apellidosTrim}`.trim(), usuarioTrim, passwordHash, newResId);
    }

    db.prepare('INSERT INTO AUDITORIA (id_usuario, accion, detalle, fecha) VALUES (?, ?, ?, ?)')
      .run(
        req.user.id_usuario,
        'CREAR_RESIDENTE',
        JSON.stringify({ id_residente: newResId, id_departamento: deptoId, con_cuenta: hasAccount }),
        now
      );

    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    if (String(error.message).includes('UNIQUE constraint')) {
      return res.status(409).json({ error: 'El RUT o usuario ya está registrado.' });
    }
    return res.status(500).json({ error: 'No se pudo registrar el residente.' });
  }

  const residente = db
    .prepare(
      `SELECT ${ADMIN_RESIDENTE_COLUMNS}, d.numero AS numero_departamento
       FROM RESIDENTE r
       JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
       WHERE r.id_residente = ?`
    )
    .get(newResId);

  return res.status(201).json(residente);
});

// Bandeja administrativa de solicitudes de registro público (excluye password_hash).
router.get('/solicitudes-registro', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede revisar solicitudes' });
  }
  const rows = getDb()
    .prepare(
      `SELECT s.id_solicitud, s.nombres, s.apellidos, s.rut, s.telefono, s.correo,
              s.id_departamento, s.tipo_residente, s.usuario_login, s.medio_preferido,
              s.estado, s.fecha_registro, s.fecha_resolucion, s.id_usuario_resolutor, s.motivo_rechazo,
              d.numero AS numero_departamento, CAST(d.numero / 100 AS INTEGER) AS piso
       FROM SOLICITUD_REGISTRO s
       JOIN DEPARTAMENTO d ON d.id_departamento = s.id_departamento
       ORDER BY s.fecha_registro DESC`
    )
    .all();
  return res.json(rows);
});

router.patch('/solicitudes-registro/:id/aprobar', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede aprobar solicitudes' });
  }
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'ID de solicitud inválido' });
  }
  const db = getDb();
  const s = db.prepare("SELECT * FROM SOLICITUD_REGISTRO WHERE id_solicitud = ? AND estado = 'Pendiente'").get(id);
  if (!s) {
    return res.status(404).json({ error: 'Solicitud pendiente no encontrada' });
  }
  const ocupante = getOcupanteActivoDepto(db, s.id_departamento);
  if (ocupante) {
    return res.status(409).json({ error: `Departamento no disponible — ocupado por ${ocupante.tipo_residente}.` });
  }

  try {
    db.exec('BEGIN');
    const r = db
      .prepare(
        `INSERT INTO RESIDENTE
          (nombre, apellidos, rut, usuario_login, password_hash, id_departamento, telefono, correo, medio_preferido, tipo_residente, activo, estado_cuenta, fecha_registro)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Activa', ?)`
      )
      .run(
        s.nombres,
        s.apellidos,
        s.rut,
        s.usuario_login,
        s.password_hash,
        s.id_departamento,
        s.telefono,
        s.correo,
        s.medio_preferido,
        s.tipo_residente,
        s.fecha_registro
      );
    db.prepare('INSERT INTO USUARIO (nombre, usuario, password_hash, id_rol, id_residente) VALUES (?, ?, ?, 3, ?)')
      .run(`${s.nombres} ${s.apellidos}`.trim(), s.usuario_login, s.password_hash, Number(r.lastInsertRowid));
    db.prepare("UPDATE SOLICITUD_REGISTRO SET estado = 'Aprobada', fecha_resolucion = ?, id_usuario_resolutor = ? WHERE id_solicitud = ?")
      .run(new Date().toISOString(), req.user.id_usuario, id);
    db.prepare('INSERT INTO AUDITORIA (id_usuario, accion, detalle, fecha) VALUES (?, ?, ?, ?)')
      .run(req.user.id_usuario, 'APROBAR_SOLICITUD_RESIDENTE', JSON.stringify({ id_solicitud: id, id_residente: Number(r.lastInsertRowid) }), new Date().toISOString());
    db.exec('COMMIT');
    return res.json({ ok: true, id_residente: Number(r.lastInsertRowid) });
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(409).json({ error: 'No se pudo aprobar: RUT o usuario duplicado.' });
  }
});

router.patch('/solicitudes-registro/:id/rechazar', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede rechazar solicitudes' });
  }
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'ID de solicitud inválido' });
  }
  const motivo = typeof req.body.motivo === 'string' && req.body.motivo.trim() ? req.body.motivo.trim().slice(0, 500) : 'No indicado';
  const now = new Date().toISOString();
  const db = getDb();

  db.exec('BEGIN');
  try {
    const result = db
      .prepare("UPDATE SOLICITUD_REGISTRO SET estado = 'Rechazada', motivo_rechazo = ?, fecha_resolucion = ?, id_usuario_resolutor = ? WHERE id_solicitud = ? AND estado = 'Pendiente'")
      .run(motivo, now, req.user.id_usuario, id);
    if (!result.changes) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Solicitud pendiente no encontrada' });
    }
    db.prepare('INSERT INTO AUDITORIA (id_usuario, accion, detalle, fecha) VALUES (?, ?, ?, ?)')
      .run(req.user.id_usuario, 'RECHAZAR_SOLICITUD_RESIDENTE', JSON.stringify({ id_solicitud: id, motivo }), now);
    db.exec('COMMIT');
    return res.json({ ok: true });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo rechazar la solicitud.' });
  }
});

router.patch('/residentes/:id', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede editar residentes' });
  }
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'ID de residente inválido' });
  }

  const db = getDb();
  const actual = db.prepare('SELECT * FROM RESIDENTE WHERE id_residente = ?').get(id);
  if (!actual) {
    return res.status(404).json({ error: 'Residente no encontrado' });
  }

  const b = req.body;
  const nombre = b.nombre === undefined ? actual.nombre : (typeof b.nombre === 'string' ? b.nombre.trim() : '');
  const apellidos = b.apellidos === undefined ? (actual.apellidos || '') : (typeof b.apellidos === 'string' ? b.apellidos.trim() : '');

  let idDepartamento = actual.id_departamento;
  if (b.id_departamento !== undefined) {
    const parsedDepto = parsePositiveInt(b.id_departamento);
    if (!parsedDepto) {
      return res.status(400).json({ error: 'El departamento seleccionado no es válido' });
    }
    idDepartamento = parsedDepto;
  }

  const telefono = b.telefono === undefined ? (actual.telefono || null) : (String(b.telefono || '').trim() || null);
  const correo = b.correo === undefined ? (actual.correo || null) : (String(b.correo || '').trim().toLowerCase() || null);
  const medio = b.medio_preferido === undefined ? actual.medio_preferido : b.medio_preferido;
  const rut = b.rut === undefined ? (actual.rut || null) : (normalizarRut(b.rut) || null);
  const tipoResidente = b.tipo_residente === undefined ? (actual.tipo_residente || 'propietario') : String(b.tipo_residente || '').trim().toLowerCase();

  if (!validarNombrePersona(nombre)) {
    return res.status(400).json({ error: 'El nombre del residente no es válido.' });
  }
  if (apellidos && !validarNombrePersona(apellidos)) {
    return res.status(400).json({ error: 'Los apellidos ingresados no son válidos.' });
  }
  if (!MEDIOS_VALIDOS.includes(medio)) {
    return res.status(400).json({ error: 'Medio preferido inválido' });
  }
  if (!TIPOS_RESIDENTE.includes(tipoResidente)) {
    return res.status(400).json({ error: 'Tipo de residente inválido' });
  }
  if (correo && !validarCorreo(correo)) {
    return res.status(400).json({ error: 'Formato de correo inválido' });
  }
  if (telefono && !validarTelefonoChileno(telefono)) {
    return res.status(400).json({ error: 'El teléfono debe tener formato chileno (+56912345678).' });
  }
  if (rut && !rutValido(rut)) {
    return res.status(400).json({ error: 'El RUT chileno no es válido' });
  }
  if (!db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE id_departamento = ?').get(idDepartamento)) {
    return res.status(400).json({ error: 'El departamento seleccionado no existe' });
  }
  if (idDepartamento !== actual.id_departamento) {
    const ocupante = getOcupanteActivoDepto(db, idDepartamento, id);
    if (ocupante) {
      return res.status(409).json({ error: `Departamento no disponible — ocupado por ${ocupante.tipo_residente}.` });
    }
  }
  if (
    rut &&
    db
      .prepare(
        `SELECT 1 FROM RESIDENTE WHERE rut = ? AND id_residente <> ?
         UNION
         SELECT 1 FROM SOLICITUD_REGISTRO WHERE rut = ? AND estado = 'Pendiente'`
      )
      .get(rut, id, rut)
  ) {
    return res.status(409).json({ error: 'El RUT ya está registrado o tiene una solicitud pendiente' });
  }

  const nombreCompleto = `${nombre} ${apellidos}`.trim();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE RESIDENTE
       SET nombre = ?, apellidos = ?, rut = ?, id_departamento = ?, telefono = ?, correo = ?, medio_preferido = ?, tipo_residente = ?
       WHERE id_residente = ?`
    ).run(nombre, apellidos, rut, idDepartamento, telefono, correo, medio, tipoResidente, id);

    db.prepare('UPDATE USUARIO SET nombre = ? WHERE id_residente = ?').run(nombreCompleto, id);

    db.prepare('INSERT INTO AUDITORIA (id_usuario, accion, detalle, fecha) VALUES (?, ?, ?, ?)')
      .run(req.user.id_usuario, 'EDITAR_RESIDENTE', JSON.stringify({ id_residente: id, id_departamento: idDepartamento }), now);

    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo actualizar el residente.' });
  }

  const residente = db
    .prepare(
      `SELECT ${ADMIN_RESIDENTE_COLUMNS}, d.numero AS numero_departamento
       FROM RESIDENTE r
       JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
       WHERE r.id_residente = ?`
    )
    .get(id);

  return res.json(residente);
});

router.patch('/residentes/:id/estado', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede cambiar estados' });
  }
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'ID de residente inválido' });
  }
  const estado = req.body.estado === 'Activa' ? 'Activa' : req.body.estado === 'Inactiva' ? 'Inactiva' : null;
  if (!estado) {
    return res.status(400).json({ error: 'Estado inválido' });
  }

  const db = getDb();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    const result = db
      .prepare('UPDATE RESIDENTE SET activo = ?, estado_cuenta = ? WHERE id_residente = ?')
      .run(estado === 'Activa' ? 1 : 0, estado, id);

    if (!result.changes) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Residente no encontrado' });
    }

    if (estado === 'Activa') {
      const resActual = db.prepare('SELECT id_departamento FROM RESIDENTE WHERE id_residente = ?').get(id);
      const ocupante = resActual ? getOcupanteActivoDepto(db, resActual.id_departamento, id) : null;
      if (ocupante) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: `Departamento no disponible — ocupado por ${ocupante.tipo_residente}.` });
      }
      db.prepare('UPDATE USUARIO SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id_residente = ?').run(id);
    } else {
      db.prepare(
        `UPDATE SESION SET revocada = 1
         WHERE id_usuario IN (SELECT id_usuario FROM USUARIO WHERE id_residente = ?) AND revocada = 0`
      ).run(id);
    }

    db.prepare('INSERT INTO AUDITORIA (id_usuario, accion, detalle, fecha) VALUES (?, ?, ?, ?)')
      .run(req.user.id_usuario, 'CAMBIO_ESTADO_RESIDENTE', JSON.stringify({ id_residente: id, estado }), now);

    db.exec('COMMIT');
    return res.json({ ok: true, estado });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo actualizar el estado del residente.' });
  }
});

// GET /api/departamentos
router.get('/departamentos', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar departamentos' });
  }
  return res.json(getDepartamentosDisponibilidad(getDb()));
});

module.exports = router;
