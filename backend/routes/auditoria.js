// routes/auditoria.js — GET /api/auditoria.
// Propósito: entrega al administrador el historial de operaciones.
// Si se elimina: se pierde la consulta de trazabilidad desde el panel administrativo.
const express = require('express');
const { getDb } = require('../db');
const { createDatabaseBackup } = require('../utils/backup');

const router = express.Router();

router.get('/auditoria', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede consultar la auditoría' });
  }
  const db = getDb();
  const registros = db.prepare(`
    SELECT a.*, u.nombre AS nombre_usuario, u.usuario
    FROM AUDITORIA a
    LEFT JOIN USUARIO u ON u.id_usuario = a.id_usuario
    ORDER BY a.fecha DESC
  `).all();
  return res.json(registros);
});

router.post('/backups', (req, res) => {
  if (req.user.id_rol !== 2) {
    return res.status(403).json({ error: 'Solo el Administrador puede crear respaldos' });
  }
  try {
    const backup = createDatabaseBackup(getDb());
    return res.status(201).json({
      ok: true,
      archivo: backup.filename,
      mensaje: 'Respaldo consistente creado correctamente.',
    });
  } catch (error) {
    return res.status(500).json({ error: 'No se pudo crear el respaldo de la base de datos.' });
  }
});

module.exports = router;
