// server.js — Express principal.
// Propósito: inicia el servidor, sirve el frontend, autentica sesiones y monta la API.
// Si se elimina: la aplicación no tendría punto de entrada ni servidor HTTP.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { getDb, closeDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Cabeceras de seguridad básicas sin dependencias externas
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Parsea cuerpos JSON con límite de 100 KB y garantiza req.body como objeto plano
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    req.body = {};
  }
  next();
});

// Sirve HTML, JavaScript y CSS desde frontend/
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Middleware de autenticación
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || typeof authHeader !== 'string') {
    return res.status(401).json({ error: 'Se requiere autenticación' });
  }
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
  if (!token) {
    return res.status(401).json({ error: 'Token inválido' });
  }
  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const user = db.prepare(`SELECT u.id_usuario, u.nombre, u.id_rol, u.id_residente, r.nombre AS rol,
    resident.activo AS residente_activo
    FROM SESION s JOIN USUARIO u ON u.id_usuario = s.id_usuario JOIN ROL r ON r.id_rol = u.id_rol
    LEFT JOIN RESIDENTE resident ON resident.id_residente = u.id_residente
    WHERE s.token_hash = ? AND s.revocada = 0 AND s.fecha_expiracion > ?`).get(tokenHash, new Date().toISOString());
  if (!user) {
    return res.status(401).json({ error: 'Sesión inválida o expirada' });
  }
  if (user.id_rol === 3 && user.residente_activo !== 1) {
    return res.status(403).json({ error: 'La cuenta de residente está inactiva.' });
  }
  req.user = user;
  next();
}

// Rutas públicas y protegidas
app.use('/api', require('./routes/auth'));
app.use('/api', requireAuth, require('./routes/encomiendas'));
app.use('/api', requireAuth, require('./routes/dashboard'));
app.use('/api', requireAuth, require('./routes/residentes'));
app.use('/api', requireAuth, require('./routes/configuracion'));
app.use('/api', requireAuth, require('./routes/auditoria'));
app.use('/api', requireAuth, require('./routes/turnos'));
app.use('/api', requireAuth, require('./routes/levantamiento'));
app.use('/api', requireAuth, require('./routes/residente'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta API no encontrada.' }));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El cuerpo de la solicitud supera el límite permitido.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'El cuerpo JSON no es válido.' });
  }
  console.error('[server] Error no controlado:', err.message);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

getDb();
const server = app.listen(PORT, () => {
  console.log(`[server] Caso7 escuchando en http://localhost:${PORT}`);
});

function shutdown(signal) {
  console.log(`[server] Recibida señal ${signal}; cerrando servidor de forma segura.`);
  server.close(() => {
    try { closeDb(); } finally { process.exit(0); }
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
