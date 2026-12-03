/** Gestión de apertura, cierre y consulta de turnos. */
// routes/turnos.js.
// Propósito: cierra y consulta turnos de conserjería.
// Si se elimina: no habría trazabilidad correcta por turno.
const express = require('express');
const { getDb } = require('../db');

const router = express.Router();

router.post('/turnos/cerrar', (req, res) => {
  if (req.user.id_rol !== 1) {
    return res.status(403).json({ error: 'Solo un conserje puede cerrar su turno' });
  }
  const db = getDb();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    const turno = db
      .prepare('SELECT id_turno, tipo_turno FROM TURNO WHERE id_usuario = ? AND fecha_cierre IS NULL ORDER BY fecha_apertura DESC LIMIT 1')
      .get(req.user.id_usuario);

    if (!turno) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'No existe un turno activo' });
    }

    db.prepare('UPDATE TURNO SET fecha_cierre = ? WHERE id_turno = ?').run(now, turno.id_turno);
    db.prepare('INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.id_usuario, turno.id_turno, 'CIERRE_TURNO', JSON.stringify({ tipo_turno: turno.tipo_turno }), now);

    db.exec('COMMIT');
    return res.json({ ok: true, id_turno: turno.id_turno });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo cerrar el turno.' });
  }
});

router.get('/turnos', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede consultar turnos' });
  }
  res.json(
    getDb()
      .prepare('SELECT t.*, u.nombre AS nombre_usuario FROM TURNO t JOIN USUARIO u ON u.id_usuario = t.id_usuario ORDER BY t.fecha_apertura DESC')
      .all()
  );
});

module.exports = router;
