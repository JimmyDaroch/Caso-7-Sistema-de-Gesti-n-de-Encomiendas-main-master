// routes/configuracion.js — GET/PUT /api/configuracion/plazo_rezago.
// Propósito: consulta y actualiza el umbral de días para marcar rezagos.
// Si se elimina: el plazo dejaría de ser configurable desde Administración.
const express = require('express');
const { getDb } = require('../db');
const { parsePositiveInt } = require('../utils/validators');

const router = express.Router();

// GET /api/configuracion/plazo_rezago (solo Conserje y Administrador)
router.get('/configuracion/plazo_rezago', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar la configuración' });
  }
  const db = getDb();
  const cfg = db.prepare("SELECT valor FROM CONFIGURACION WHERE clave = 'plazo_rezago_dias'").get();
  if (!cfg) {
    return res.status(404).json({ error: 'Configuración no encontrada' });
  }
  return res.json({ clave: 'plazo_rezago_dias', valor: parseInt(cfg.valor, 10) });
});

// PUT /api/configuracion/plazo_rezago (solo Administrador)
router.put('/configuracion/plazo_rezago', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede modificar la configuración' });
  }
  const db = getDb();
  const { valor } = req.body;

  const valorNum = parsePositiveInt(valor);
  if (!valorNum || valorNum < 1 || valorNum > 90) {
    return res.status(400).json({ error: 'valor debe ser un número entero entre 1 y 90 días' });
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO CONFIGURACION (clave, valor) VALUES ('plazo_rezago_dias', ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
    ).run(String(valorNum));

    db.prepare(
      'INSERT INTO AUDITORIA (id_usuario, id_turno, accion, detalle, fecha) VALUES (?, ?, ?, ?, ?)'
    ).run(req.user.id_usuario, null, 'CAMBIO_CONFIGURACION_PLAZO', JSON.stringify({ valor: valorNum }), now);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ error: 'No se pudo actualizar la configuración.' });
  }

  return res.json({ clave: 'plazo_rezago_dias', valor: valorNum });
});

module.exports = router;
