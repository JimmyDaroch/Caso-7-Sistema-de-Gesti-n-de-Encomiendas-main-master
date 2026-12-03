/**
 * Portal de residente y mensajería interna.
 * Los residentes solo consultan información asociada a su propia cuenta.
 * Los conserjes pueden responder conversaciones, pero no acceder a datos
 * privados fuera de las funciones operativas del sistema.
 */
// routes/residente.js.
// Propósito: limita al residente a sus encomiendas, avisos y conversaciones.
// Si se elimina: desaparecería el portal privado del residente.
const express = require('express');
const { getDb } = require('../db');
const { parsePositiveInt, getPlazoRezago, calcularEstadoReal } = require('../utils/validators');

const router = express.Router();

function requireResident(req, res, next) {
  if (req.user.id_rol !== 3 || !req.user.id_residente) {
    return res.status(403).json({ error: 'Se requiere una cuenta de residente' });
  }
  next();
}

function requireConserjeOrResident(req, res, next) {
  if (req.user.id_rol === 1) return next();
  if (req.user.id_rol === 3 && req.user.id_residente) return next();
  return res.status(403).json({ error: 'Solo conserjería y residentes pueden acceder a conversaciones.' });
}

function conversationForUser(db, id, user) {
  const conversation = db
    .prepare(
      `SELECT c.*, r.nombre AS nombre_residente, d.numero AS numero_departamento
       FROM CONVERSACION c
       JOIN RESIDENTE r ON r.id_residente = c.id_residente
       JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
       WHERE c.id_conversacion = ?`
    )
    .get(id);
  if (!conversation) return null;
  if (user.id_rol === 3 && conversation.id_residente !== user.id_residente) return null;
  return conversation;
}

router.get('/residente/me', requireResident, (req, res) => {
  const db = getDb();
  const data = db
    .prepare(
      `SELECT r.id_residente, r.nombre, r.apellidos, r.rut, r.usuario_login,
              r.telefono, r.correo, r.tipo_residente, r.medio_preferido, r.activo,
              d.numero AS departamento, CAST(d.numero / 100 AS INTEGER) AS piso
       FROM RESIDENTE r
       JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
       WHERE r.id_residente = ?`
    )
    .get(req.user.id_residente);
  res.json(data);
});

router.get('/residente/encomiendas', requireResident, (req, res) => {
  const db = getDb();
  const plazo = getPlazoRezago(db);
  const list = db
    .prepare(
      `SELECT e.id_encomienda, e.nombre_destinatario, e.tipo, e.tamano,
              e.estado, e.fecha_recepcion, e.observacion, u.nombre AS nombre_conserje,
              d.numero AS departamento
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       LEFT JOIN USUARIO u ON u.id_usuario = e.id_usuario_recepcion
       WHERE e.id_residente = ?
       ORDER BY e.fecha_recepcion DESC`
    )
    .all(req.user.id_residente)
    .map((enc) => ({
      ...enc,
      estado: calcularEstadoReal(enc, plazo),
    }));
  res.json(list);
});

router.get('/residente/notificaciones', requireResident, (req, res) => {
  const list = getDb()
    .prepare(
      `SELECT id_notificacion, id_encomienda, medio, resultado, contenido, fecha, leida, fecha_lectura
       FROM NOTIFICACION
       WHERE id_residente = ?
       ORDER BY fecha DESC`
    )
    .all(req.user.id_residente);
  res.json(list);
});

router.patch('/residente/notificaciones/:id/leer', requireResident, (req, res) => {
  const notifId = parsePositiveInt(req.params.id);
  if (!notifId) {
    return res.status(400).json({ error: 'ID de notificación inválido' });
  }
  const result = getDb()
    .prepare('UPDATE NOTIFICACION SET leida = 1, fecha_lectura = ? WHERE id_notificacion = ? AND id_residente = ?')
    .run(new Date().toISOString(), notifId, req.user.id_residente);
  if (!result.changes) return res.status(404).json({ error: 'Notificación no encontrada' });
  res.json({ ok: true });
});

router.get('/conversaciones', requireConserjeOrResident, (req, res) => {
  const db = getDb();
  const sql =
    req.user.id_rol === 3
      ? `SELECT c.*, r.nombre AS nombre_residente, d.numero AS numero_departamento
         FROM CONVERSACION c
         JOIN RESIDENTE r ON r.id_residente = c.id_residente
         JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
         WHERE c.id_residente = ?
         ORDER BY c.fecha_creacion DESC`
      : `SELECT c.*, r.nombre AS nombre_residente, d.numero AS numero_departamento
         FROM CONVERSACION c
         JOIN RESIDENTE r ON r.id_residente = c.id_residente
         JOIN DEPARTAMENTO d ON d.id_departamento = r.id_departamento
         ORDER BY c.fecha_creacion DESC`;
  res.json(req.user.id_rol === 3 ? db.prepare(sql).all(req.user.id_residente) : db.prepare(sql).all());
});

router.get('/conversaciones/:id/mensajes', requireConserjeOrResident, (req, res) => {
  const convId = parsePositiveInt(req.params.id);
  if (!convId) {
    return res.status(400).json({ error: 'ID de conversación inválido' });
  }
  const db = getDb();
  if (!conversationForUser(db, convId, req.user)) {
    return res.status(404).json({ error: 'Conversación no encontrada' });
  }
  res.json(
    db
      .prepare(
        `SELECT m.*, u.nombre AS nombre_remitente, r.nombre AS rol_remitente
         FROM MENSAJE m
         JOIN USUARIO u ON u.id_usuario = m.id_usuario_remitente
         JOIN ROL r ON r.id_rol = u.id_rol
         WHERE m.id_conversacion = ?
         ORDER BY m.fecha`
      )
      .all(convId)
  );
});

router.post('/conversaciones', requireResident, (req, res) => {
  const { id_encomienda, contenido } = req.body;
  const text = typeof contenido === 'string' ? contenido.trim() : '';
  if (!text || text.length > 1000) {
    return res.status(400).json({ error: 'El mensaje es obligatorio y no puede superar 1000 caracteres' });
  }

  const db = getDb();
  let encIdValid = null;
  if (id_encomienda !== undefined && id_encomienda !== null && id_encomienda !== '') {
    const parsedEncId = parsePositiveInt(id_encomienda);
    if (!parsedEncId) {
      return res.status(400).json({ error: 'ID de encomienda inválido' });
    }
    const enc = db
      .prepare('SELECT id_encomienda FROM ENCOMIENDA WHERE id_encomienda = ? AND id_residente = ?')
      .get(parsedEncId, req.user.id_residente);
    if (!enc) {
      return res.status(400).json({ error: 'La encomienda no pertenece al residente' });
    }
    encIdValid = parsedEncId;
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const conversation = db
      .prepare('INSERT INTO CONVERSACION (id_residente, id_encomienda, fecha_creacion) VALUES (?, ?, ?)')
      .run(req.user.id_residente, encIdValid, now);
    const id = Number(conversation.lastInsertRowid);
    db.prepare('INSERT INTO MENSAJE (id_conversacion, id_usuario_remitente, contenido, fecha) VALUES (?, ?, ?, ?)')
      .run(id, req.user.id_usuario, text, now);
    db.exec('COMMIT');
    return res.status(201).json({ id_conversacion: id });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo crear la conversación.' });
  }
});

router.post('/conversaciones/:id/mensajes', requireConserjeOrResident, (req, res) => {
  const convId = parsePositiveInt(req.params.id);
  if (!convId) {
    return res.status(400).json({ error: 'ID de conversación inválido' });
  }
  const text = typeof req.body.contenido === 'string' ? req.body.contenido.trim() : '';
  if (!text || text.length > 1000) {
    return res.status(400).json({ error: 'El mensaje es obligatorio y no puede superar 1000 caracteres' });
  }
  const db = getDb();
  if (!conversationForUser(db, convId, req.user)) {
    return res.status(404).json({ error: 'Conversación no encontrada' });
  }
  const now = new Date().toISOString();
  const result = db
    .prepare('INSERT INTO MENSAJE (id_conversacion, id_usuario_remitente, contenido, fecha) VALUES (?, ?, ?, ?)')
    .run(convId, req.user.id_usuario, text, now);
  res.status(201).json({ id_mensaje: Number(result.lastInsertRowid), fecha: now });
});

router.patch('/conversaciones/:id/leer', requireConserjeOrResident, (req, res) => {
  const convId = parsePositiveInt(req.params.id);
  if (!convId) {
    return res.status(400).json({ error: 'ID de conversación inválido' });
  }
  const db = getDb();
  if (!conversationForUser(db, convId, req.user)) {
    return res.status(404).json({ error: 'Conversación no encontrada' });
  }
  db.prepare('UPDATE MENSAJE SET leido = 1, fecha_lectura = ? WHERE id_conversacion = ? AND id_usuario_remitente <> ?')
    .run(new Date().toISOString(), convId, req.user.id_usuario);
  res.json({ ok: true });
});

module.exports = router;
