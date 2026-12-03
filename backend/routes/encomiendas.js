// routes/encomiendas.js.
// Propósito: registra, consulta, edita, notifica, entrega y detecta encomiendas rezagadas.
// Si se elimina: desaparece el flujo operativo principal de conserjería.
// Patrones: State (EncomiendaStateContext), Observer (notifyAndAudit), Strategy (getNotificationStrategy)
const express = require('express');
const { getDb } = require('../db');
const { getNotificationStrategy } = require('../patterns/strategy');
const { EncomiendaStateContext } = require('../patterns/state');
const { EncomiendaSubject, NotificationObserver, AuditObserver } = require('../patterns/observer');
const {
  TIPOS_ENCOMIENDA,
  TAMANOS_ENCOMIENDA,
  parsePositiveInt,
  validarNombrePersona,
  validarFechaISO,
  escapeLike,
  getPlazoRezago,
  calcularDiasSinRetiro,
  calcularEstadoReal,
} = require('../utils/validators');

const router = express.Router();

function notifyAndAudit(db, userId, turnoId, medio, encomienda, residente, accion = 'REGISTRO_ENCOMIENDA') {
  const subject = new EncomiendaSubject();
  subject.attach(new NotificationObserver(db, getNotificationStrategy));
  subject.attach(new AuditObserver(db));
  return subject.notify({ userId, turnoId, medio, encomienda, residente, accion });
}

function getActiveTurn(db, userId) {
  return db
    .prepare('SELECT id_turno FROM TURNO WHERE id_usuario = ? AND fecha_cierre IS NULL ORDER BY fecha_apertura DESC LIMIT 1')
    .get(userId);
}

const ESTADOS_VALIDOS = ['Pendiente', 'Rezagada', 'Entregada'];

// ── GET /api/encomiendas ──────────────────────────────────────────────────────
router.get('/encomiendas', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar esta vista' });
  }
  const db = getDb();
  const { departamento, estado, desde, hasta, q, limit, offset } = req.query;
  const plazo = getPlazoRezago(db);
  const paginationRequested = limit !== undefined || offset !== undefined;
  let pageLimit = null;
  let pageOffset = 0;

  if (paginationRequested) {
    pageLimit = limit === undefined ? 50 : parsePositiveInt(limit);
    pageOffset = offset === undefined ? 0 : (/^\d+$/.test(String(offset)) ? Number(offset) : null);
    if (!pageLimit || pageLimit > 100 || pageOffset === null) {
      return res.status(400).json({ error: 'limit debe estar entre 1 y 100 y offset debe ser un entero mayor o igual a 0.' });
    }
  }

  let sql = `
    SELECT e.*,
           d.numero AS numero_departamento,
           r.nombre AS nombre_residente,
           r.medio_preferido,
           u_rec.nombre AS conserje_recepcion,
           ent.nombre_retira,
           ent.es_tercero,
           ent.fecha_entrega,
           ent.observacion AS observacion_entrega,
           u_ent.nombre AS conserje_entrega
    FROM ENCOMIENDA e
    JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
    LEFT JOIN RESIDENTE r ON r.id_residente = e.id_residente
    LEFT JOIN USUARIO u_rec ON u_rec.id_usuario = e.id_usuario_recepcion
    LEFT JOIN ENTREGA ent ON ent.id_encomienda = e.id_encomienda
    LEFT JOIN USUARIO u_ent ON u_ent.id_usuario = ent.id_usuario
    WHERE 1=1
  `;
  const params = [];

  if (departamento !== undefined && departamento !== '') {
    const deptoNum = parsePositiveInt(departamento);
    if (!deptoNum) {
      return res.status(400).json({ error: 'El número de departamento debe ser un entero positivo válido.' });
    }
    sql += ' AND d.numero = ?';
    params.push(deptoNum);
  }

  if (desde !== undefined && desde !== '') {
    if (!validarFechaISO(desde)) {
      return res.status(400).json({ error: 'La fecha desde debe tener formato válido YYYY-MM-DD.' });
    }
    sql += ' AND e.fecha_recepcion >= ?';
    params.push(desde.trim());
  }

  if (hasta !== undefined && hasta !== '') {
    if (!validarFechaISO(hasta)) {
      return res.status(400).json({ error: 'La fecha hasta debe tener formato válido YYYY-MM-DD.' });
    }
    sql += ' AND e.fecha_recepcion <= ?';
    params.push(`${hasta.trim()}T23:59:59.999Z`);
  }

  if (desde && hasta && desde.trim() > hasta.trim()) {
    return res.status(400).json({ error: 'La fecha desde no puede ser posterior a hasta.' });
  }

  if (estado !== undefined && estado !== '' && !ESTADOS_VALIDOS.includes(estado)) {
    return res.status(400).json({ error: 'Estado de filtro inválido.' });
  }

  if (typeof q === 'string' && q.trim() !== '') {
    const pattern = `%${escapeLike(q.trim())}%`;
    sql += " AND (e.nombre_destinatario LIKE ? ESCAPE '\\' OR CAST(d.numero AS TEXT) LIKE ? ESCAPE '\\')";
    params.push(pattern, pattern);
  }

  sql += " ORDER BY CASE WHEN e.estado = 'Entregada' THEN 1 ELSE 0 END ASC, e.fecha_recepcion DESC";

  // Cuando no se filtra por estado calculado, la paginación se ejecuta en SQLite
  // para evitar cargar miles de filas en memoria.
  if (paginationRequested && !estado) {
    sql += ' LIMIT ? OFFSET ?';
    params.push(pageLimit, pageOffset);
  }

  let encomiendas = db.prepare(sql).all(...params).map((enc) => ({
    ...enc,
    estado: calcularEstadoReal(enc, plazo),
    dias_sin_retiro: calcularDiasSinRetiro(enc.fecha_recepcion),
  }));

  if (estado) {
    encomiendas = encomiendas.filter((e) => e.estado === estado);
  }

  if (paginationRequested && estado) {
    encomiendas = encomiendas.slice(pageOffset, pageOffset + pageLimit);
  }
  if (paginationRequested) {
    res.setHeader('X-Page-Limit', String(pageLimit));
    res.setHeader('X-Page-Offset', String(pageOffset));
    res.setHeader('X-Returned-Count', String(encomiendas.length));
  }

  return res.json(encomiendas);
});

// ── POST /api/encomiendas ─────────────────────────────────────────────────────
router.post('/encomiendas', (req, res) => {
  if (req.user.id_rol !== 1) {
    return res.status(403).json({ error: 'Solo un conserje puede registrar encomiendas' });
  }
  const db = getDb();
  const turno = getActiveTurn(db, req.user.id_usuario);
  if (!turno) {
    return res.status(409).json({ error: 'El conserje no tiene un turno activo' });
  }

  const { id_departamento, id_residente, nombre_destinatario, tipo, tamano, observacion } = req.body;
  const deptoId = parsePositiveInt(id_departamento);
  if (!deptoId) {
    return res.status(400).json({ error: 'El departamento seleccionado no es válido.' });
  }

  const deptoExiste = db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE id_departamento = ?').get(deptoId);
  if (!deptoExiste) {
    return res.status(400).json({ error: 'El departamento seleccionado no existe' });
  }

  const destTrim = typeof nombre_destinatario === 'string' ? nombre_destinatario.trim() : '';
  if (!validarNombrePersona(destTrim)) {
    return res.status(400).json({ error: 'El nombre del destinatario no es válido (solo letras latinas reales, 2..80 caracteres).' });
  }

  if (!TIPOS_ENCOMIENDA.includes(tipo)) {
    return res.status(400).json({ error: 'Tipo de encomienda inválido' });
  }
  if (!TAMANOS_ENCOMIENDA.includes(tamano)) {
    return res.status(400).json({ error: 'Tamaño de encomienda inválido' });
  }

  if (observacion !== undefined && observacion !== null && typeof observacion !== 'string') {
    return res.status(400).json({ error: 'La observación debe ser texto.' });
  }
  const obsTrim = typeof observacion === 'string' ? observacion.trim().slice(0, 200) : null;

  let resIdValid = null;
  if (id_residente !== undefined && id_residente !== null && id_residente !== '') {
    const resIdNum = parsePositiveInt(id_residente);
    if (!resIdNum) {
      return res.status(400).json({ error: 'El residente seleccionado no es válido.' });
    }
    const resExiste = db
      .prepare('SELECT id_residente FROM RESIDENTE WHERE id_residente = ? AND id_departamento = ? AND activo = 1')
      .get(resIdNum, deptoId);
    if (!resExiste) {
      return res.status(400).json({ error: 'El residente seleccionado no pertenece al departamento o está inactivo.' });
    }
    resIdValid = resIdNum;
  }

  const fechaRecepcion = new Date().toISOString();
  const userId = req.user.id_usuario;

  db.exec('BEGIN');
  try {
    const result = db
      .prepare(
        `INSERT INTO ENCOMIENDA
          (id_departamento, id_residente, nombre_destinatario, tipo, tamano, estado, fecha_recepcion, id_usuario_recepcion, id_turno_recepcion, observacion)
         VALUES (?, ?, ?, ?, ?, 'Pendiente', ?, ?, ?, ?)`
      )
      .run(deptoId, resIdValid, destTrim, tipo, tamano, fechaRecepcion, userId, turno.id_turno, obsTrim || null);

    const encomiendaId = Number(result.lastInsertRowid);
    const encomienda = db.prepare('SELECT * FROM ENCOMIENDA WHERE id_encomienda = ?').get(encomiendaId);

    let medio = 'interna';
    let residente = { nombre: destTrim, telefono: '', correo: '' };
    if (resIdValid) {
      const resData = db.prepare('SELECT * FROM RESIDENTE WHERE id_residente = ?').get(resIdValid);
      if (resData) {
        medio = resData.medio_preferido;
        residente = resData;
      }
    }

    notifyAndAudit(db, userId, turno.id_turno, medio, encomienda, residente);
    db.exec('COMMIT');
    return res.status(201).json(encomienda);
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo registrar la encomienda y su trazabilidad.' });
  }
});

// ── PATCH /api/encomiendas/:id (editar encomienda no entregada) ────────────────
router.patch('/encomiendas/:id', (req, res) => {
  if (req.user.id_rol !== 1) {
    return res.status(403).json({ error: 'Solo un conserje puede editar encomiendas' });
  }
  const db = getDb();
  const turno = getActiveTurn(db, req.user.id_usuario);
  if (!turno) {
    return res.status(409).json({ error: 'El conserje no tiene un turno activo' });
  }

  const encId = parsePositiveInt(req.params.id);
  if (!encId) {
    return res.status(400).json({ error: 'ID de encomienda inválido' });
  }

  const actual = db.prepare('SELECT * FROM ENCOMIENDA WHERE id_encomienda = ?').get(encId);
  if (!actual) {
    return res.status(404).json({ error: 'Encomienda no encontrada' });
  }
  if (actual.estado === 'Entregada') {
    return res.status(400).json({ error: 'No se puede modificar una encomienda que ya fue entregada' });
  }

  const b = req.body;
  let newDeptoId = actual.id_departamento;
  if (b.id_departamento !== undefined) {
    const parsedDepto = parsePositiveInt(b.id_departamento);
    if (!parsedDepto) {
      return res.status(400).json({ error: 'El departamento seleccionado no es válido.' });
    }
    const deptoExiste = db.prepare('SELECT id_departamento FROM DEPARTAMENTO WHERE id_departamento = ?').get(parsedDepto);
    if (!deptoExiste) {
      return res.status(400).json({ error: 'El departamento seleccionado no existe' });
    }
    newDeptoId = parsedDepto;
  }

  let newResId = newDeptoId === actual.id_departamento ? actual.id_residente : null;
  if (b.id_residente !== undefined) {
    if (b.id_residente === null || b.id_residente === '') {
      newResId = null;
    } else {
      const parsedRes = parsePositiveInt(b.id_residente);
      if (!parsedRes) {
        return res.status(400).json({ error: 'El residente seleccionado no es válido.' });
      }
      const resExiste = db
        .prepare('SELECT id_residente FROM RESIDENTE WHERE id_residente = ? AND id_departamento = ? AND activo = 1')
        .get(parsedRes, newDeptoId);
      if (!resExiste) {
        return res.status(400).json({ error: 'El residente seleccionado no pertenece al departamento o está inactivo.' });
      }
      newResId = parsedRes;
    }
  }

  let newDest = actual.nombre_destinatario;
  if (b.nombre_destinatario !== undefined) {
    const destTrim = typeof b.nombre_destinatario === 'string' ? b.nombre_destinatario.trim() : '';
    if (!validarNombrePersona(destTrim)) {
      return res.status(400).json({ error: 'El nombre del destinatario no es válido.' });
    }
    newDest = destTrim;
  }

  let newTipo = actual.tipo;
  if (b.tipo !== undefined) {
    if (!TIPOS_ENCOMIENDA.includes(b.tipo)) {
      return res.status(400).json({ error: 'Tipo de encomienda inválido' });
    }
    newTipo = b.tipo;
  }

  let newTamano = actual.tamano;
  if (b.tamano !== undefined) {
    if (!TAMANOS_ENCOMIENDA.includes(b.tamano)) {
      return res.status(400).json({ error: 'Tamaño de encomienda inválido' });
    }
    newTamano = b.tamano;
  }

  let newObs = actual.observacion;
  if (b.observacion !== undefined) {
    if (b.observacion === null) {
      newObs = null;
    } else if (typeof b.observacion !== 'string') {
      return res.status(400).json({ error: 'La observación debe ser texto.' });
    } else {
      newObs = b.observacion.trim().slice(0, 200) || null;
    }
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE ENCOMIENDA
       SET id_departamento = ?, id_residente = ?, nombre_destinatario = ?, tipo = ?, tamano = ?, observacion = ?
       WHERE id_encomienda = ?`
    ).run(newDeptoId, newResId, newDest, newTipo, newTamano, newObs, encId);

    db.prepare(
      'INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)'
    ).run(
      req.user.id_usuario,
      turno.id_turno,
      'EDITAR_ENCOMIENDA',
      JSON.stringify({
        id_encomienda: encId,
        antes: {
          id_departamento: actual.id_departamento,
          id_residente: actual.id_residente,
          nombre_destinatario: actual.nombre_destinatario,
          tipo: actual.tipo,
          tamano: actual.tamano,
          observacion: actual.observacion,
        },
        despues: {
          id_departamento: newDeptoId,
          id_residente: newResId,
          nombre_destinatario: newDest,
          tipo: newTipo,
          tamano: newTamano,
          observacion: newObs,
        },
      }),
      now
    );

    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo actualizar la encomienda.' });
  }

  const plazo = getPlazoRezago(db);
  const actualizada = db
    .prepare(
      `SELECT e.*, d.numero AS numero_departamento, r.nombre AS nombre_residente
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       LEFT JOIN RESIDENTE r ON r.id_residente = e.id_residente
       WHERE e.id_encomienda = ?`
    )
    .get(encId);

  return res.json({
    ...actualizada,
    estado: calcularEstadoReal(actualizada, plazo),
    dias_sin_retiro: calcularDiasSinRetiro(actualizada.fecha_recepcion),
  });
});

// ── GET /api/encomiendas/:id/notificaciones (CU10) ───────────────────────────
router.get('/encomiendas/:id/notificaciones', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar notificaciones de encomiendas' });
  }
  const encId = parsePositiveInt(req.params.id);
  if (!encId) {
    return res.status(400).json({ error: 'ID de encomienda inválido' });
  }

  const db = getDb();
  const enc = db.prepare('SELECT id_encomienda FROM ENCOMIENDA WHERE id_encomienda = ?').get(encId);
  if (!enc) {
    return res.status(404).json({ error: 'Encomienda no encontrada' });
  }

  const notificaciones = db
    .prepare(
      `SELECT n.id_notificacion, n.id_encomienda, n.id_residente, n.medio, n.resultado, n.contenido, n.fecha, n.leida, n.fecha_lectura,
              r.nombre AS nombre_residente
       FROM NOTIFICACION n
       LEFT JOIN RESIDENTE r ON r.id_residente = n.id_residente
       WHERE n.id_encomienda = ?
       ORDER BY n.fecha DESC`
    )
    .all(encId);

  return res.json(notificaciones);
});

// Reenvío explícito de un aviso interno, con auditoría.
router.post('/encomiendas/:id/notificaciones/reintentar', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para reenviar notificaciones' });
  }

  const encId = parsePositiveInt(req.params.id);
  if (!encId) {
    return res.status(400).json({ error: 'ID de encomienda inválido' });
  }

  const db = getDb();
  const encomienda = db
    .prepare(
      `SELECT e.*, d.numero AS numero_departamento
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       WHERE e.id_encomienda = ?`
    )
    .get(encId);
  if (!encomienda) {
    return res.status(404).json({ error: 'Encomienda no encontrada' });
  }
  if (!encomienda.id_residente) {
    return res.status(409).json({ error: 'La encomienda no tiene un residente asociado para notificar.' });
  }

  const residente = db.prepare('SELECT * FROM RESIDENTE WHERE id_residente = ? AND activo = 1').get(encomienda.id_residente);
  if (!residente) {
    return res.status(409).json({ error: 'El residente asociado no está activo.' });
  }

  const turno = req.user.id_rol === 1 ? getActiveTurn(db, req.user.id_usuario) : null;
  const ahora = new Date().toISOString();
  db.exec('BEGIN');
  try {
    notifyAndAudit(
      db,
      req.user.id_usuario,
      turno?.id_turno || null,
      'interna',
      encomienda,
      residente,
      'REENVIO_NOTIFICACION_INTERNA'
    );
    db.exec('COMMIT');
    return res.status(201).json({
      ok: true,
      medio: 'interna',
      resultado: 'Enviada',
      fecha: ahora,
      mensaje: 'Notificación interna reenviada correctamente y registrada en la auditoría.',
    });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo reenviar la notificación interna.' });
  }
});

// ── PATCH /api/encomiendas/:id/entregar ──────────────────────────────────────
router.patch('/encomiendas/:id/entregar', (req, res) => {
  if (req.user.id_rol !== 1) {
    return res.status(403).json({ error: 'Solo un conserje puede registrar entregas' });
  }
  const db = getDb();
  const turno = getActiveTurn(db, req.user.id_usuario);
  if (!turno) {
    return res.status(409).json({ error: 'El conserje no tiene un turno activo' });
  }

  const encId = parsePositiveInt(req.params.id);
  if (!encId) {
    return res.status(400).json({ error: 'ID de encomienda inválido' });
  }

  const { es_tercero, nombre_retira, observacion } = req.body;
  if (typeof es_tercero !== 'boolean') {
    return res.status(400).json({ error: 'Debe indicar si retira el residente o un tercero (es_tercero booleano).' });
  }

  const retiraTrim = typeof nombre_retira === 'string' ? nombre_retira.trim() : '';
  if (!validarNombrePersona(retiraTrim)) {
    return res.status(400).json({ error: 'El nombre de quien retira no es válido (solo letras latinas reales, 2..80 caracteres).' });
  }

  if (observacion !== undefined && observacion !== null && typeof observacion !== 'string') {
    return res.status(400).json({ error: 'La observación debe ser texto.' });
  }
  const obsTrim = typeof observacion === 'string' ? observacion.trim().slice(0, 200) : null;

  const encomienda = db.prepare('SELECT * FROM ENCOMIENDA WHERE id_encomienda = ?').get(encId);
  if (!encomienda) {
    return res.status(404).json({ error: 'Encomienda no encontrada' });
  }

  const state = new EncomiendaStateContext(encomienda.estado);
  const transition = state.entregar();
  if (!transition.ok) {
    const entregaPrevia = db
      .prepare(
        `SELECT ent.nombre_retira, ent.fecha_entrega, u.nombre AS conserje
         FROM ENTREGA ent
         LEFT JOIN USUARIO u ON u.id_usuario = ent.id_usuario
         WHERE ent.id_encomienda = ?`
      )
      .get(encId);

    if (entregaPrevia) {
      return res.status(400).json({
        error: `La encomienda ya fue entregada a ${entregaPrevia.nombre_retira} el ${entregaPrevia.fecha_entrega} (registrado por ${entregaPrevia.conserje || 'conserjería'}).`,
      });
    }
    return res.status(400).json({ error: transition.error });
  }

  const fechaEntrega = new Date().toISOString();
  const userId = req.user.id_usuario;
  const idResidenteEntrega = es_tercero ? null : (encomienda.id_residente || null);
  const esTerceroFlag = es_tercero ? 1 : 0;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO ENTREGA
        (id_encomienda, id_usuario, id_turno, id_residente, nombre_retira, es_tercero, observacion, fecha_entrega)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(encId, userId, turno.id_turno, idResidenteEntrega, retiraTrim, esTerceroFlag, obsTrim || null, fechaEntrega);

    db.prepare("UPDATE ENCOMIENDA SET estado = 'Entregada' WHERE id_encomienda = ?").run(encId);

    db.prepare(
      'INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)'
    ).run(
      userId,
      turno.id_turno,
      'ENTREGA_ENCOMIENDA',
      JSON.stringify({ id_encomienda: encId, nombre_retira: retiraTrim, es_tercero, observacion: obsTrim || null }),
      fechaEntrega
    );
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    if (String(error.message).includes('idx_entrega_encomienda_unica') || String(error.message).includes('UNIQUE constraint')) {
      return res.status(409).json({ error: 'La encomienda ya tiene una entrega registrada.' });
    }
    return res.status(500).json({ error: 'No se pudo registrar la entrega.' });
  }

  const encomiendaActualizada = db
    .prepare(
      `SELECT e.*, d.numero AS numero_departamento, r.nombre AS nombre_residente,
              ent.nombre_retira, ent.es_tercero, ent.fecha_entrega, ent.observacion AS observacion_entrega,
              u_ent.nombre AS conserje_entrega
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       LEFT JOIN RESIDENTE r ON r.id_residente = e.id_residente
       LEFT JOIN ENTREGA ent ON ent.id_encomienda = e.id_encomienda
       LEFT JOIN USUARIO u_ent ON u_ent.id_usuario = ent.id_usuario
       WHERE e.id_encomienda = ?`
    )
    .get(encId);

  return res.json(encomiendaActualizada);
});

// ── GET /api/rezagadas ────────────────────────────────────────────────────────
router.get('/rezagadas', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar rezagadas' });
  }
  const db = getDb();
  const plazo = getPlazoRezago(db);

  const pendientes = db
    .prepare(
      `SELECT e.*, d.numero AS numero_departamento, r.nombre AS nombre_residente,
              r.telefono AS telefono, r.correo AS correo
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       LEFT JOIN RESIDENTE r ON r.id_residente = e.id_residente
       WHERE e.estado = 'Pendiente'`
    )
    .all();

  const rezagadas = pendientes
    .map((enc) => ({
      ...enc,
      dias_sin_retiro: calcularDiasSinRetiro(enc.fecha_recepcion),
    }))
    .filter((enc) => enc.dias_sin_retiro > plazo)
    .sort((a, b) => b.dias_sin_retiro - a.dias_sin_retiro);

  return res.json(rezagadas);
});

module.exports = router;
