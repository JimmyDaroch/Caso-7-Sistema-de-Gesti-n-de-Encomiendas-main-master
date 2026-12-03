// routes/dashboard.js — GET /api/dashboard.
// Propósito: calcula las métricas y el resumen por departamento.
// Si se elimina: el panel administrativo no mostraría estadísticas.
const express = require('express');
const { getDb } = require('../db');
const { validarFechaISO, getPlazoRezago, calcularDiasSinRetiro } = require('../utils/validators');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  if (![1, 2].includes(req.user.id_rol)) {
    return res.status(403).json({ error: 'No tiene permiso para consultar métricas' });
  }
  const db = getDb();
  const { desde, hasta } = req.query;
  const plazo = getPlazoRezago(db);

  if (desde !== undefined && desde !== '' && !validarFechaISO(desde)) {
    return res.status(400).json({ error: 'La fecha desde debe tener formato válido YYYY-MM-DD.' });
  }
  if (hasta !== undefined && hasta !== '' && !validarFechaISO(hasta)) {
    return res.status(400).json({ error: 'La fecha hasta debe tener formato válido YYYY-MM-DD.' });
  }

  const desdeTrim = typeof desde === 'string' && desde.trim() ? desde.trim() : null;
  const hastaTrim = typeof hasta === 'string' && hasta.trim() ? hasta.trim() : null;
  if (desdeTrim && hastaTrim && desdeTrim > hastaTrim) {
    return res.status(400).json({ error: 'La fecha desde no puede ser posterior a hasta.' });
  }

  let filtroFecha = '';
  const params = [];
  if (desdeTrim) {
    filtroFecha += ' AND e.fecha_recepcion >= ?';
    params.push(desdeTrim);
  }
  if (hastaTrim) {
    filtroFecha += ' AND e.fecha_recepcion <= ?';
    params.push(`${hastaTrim}T23:59:59.999Z`);
  }

  const total_recibidas = db
    .prepare(`SELECT COUNT(*) AS c FROM ENCOMIENDA e WHERE 1=1 ${filtroFecha}`)
    .get(...params).c;

  const total_entregadas = db
    .prepare(`SELECT COUNT(*) AS c FROM ENCOMIENDA e WHERE e.estado = 'Entregada' ${filtroFecha}`)
    .get(...params).c;

  const hoy = new Date().toISOString().slice(0, 10);
  const entregadas_hoy = db
    .prepare('SELECT COUNT(*) AS c FROM ENTREGA WHERE fecha_entrega >= ? AND fecha_entrega <= ?')
    .get(`${hoy}T00:00:00.000Z`, `${hoy}T23:59:59.999Z`).c;

  const pendientesRaw = db
    .prepare(`SELECT e.id_encomienda, e.fecha_recepcion FROM ENCOMIENDA e WHERE e.estado = 'Pendiente' ${filtroFecha}`)
    .all(...params);

  let total_pendientes = 0;
  let total_rezagadas = 0;
  for (const enc of pendientesRaw) {
    const dias = calcularDiasSinRetiro(enc.fecha_recepcion);
    if (dias > plazo) {
      total_rezagadas++;
    } else {
      total_pendientes++;
    }
  }

  const deptos = db
    .prepare(
      `SELECT d.numero AS numero_depto,
              GROUP_CONCAT(e.fecha_recepcion) AS fechas
       FROM ENCOMIENDA e
       JOIN DEPARTAMENTO d ON d.id_departamento = e.id_departamento
       WHERE e.estado = 'Pendiente' ${filtroFecha}
       GROUP BY d.id_departamento, d.numero
       ORDER BY d.numero`
    )
    .all(...params);

  const por_departamento = deptos
    .map((row) => {
      let pendientes = 0;
      let rezagadas = 0;
      if (row.fechas) {
        for (const f of row.fechas.split(',')) {
          const dias = calcularDiasSinRetiro(f);
          if (dias > plazo) rezagadas++;
          else pendientes++;
        }
      }
      return { numero_depto: row.numero_depto, pendientes, rezagadas };
    })
    .filter((r) => r.pendientes > 0 || r.rezagadas > 0);

  return res.json({
    total_recibidas,
    total_entregadas,
    entregadas_hoy,
    total_pendientes,
    total_rezagadas,
    por_departamento,
  });
});

module.exports = router;
