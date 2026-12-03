// Pruebas de autenticación, autorización, revocación y bloqueo temporal.
// Si se elimina: se perdería la comprobación automática del acceso y las sesiones.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const port = 3600 + (process.pid % 200); const dbPath = path.join(__dirname, `auth-${process.pid}.db`); let child;
const request = (url, options = {}) => fetch(`http://127.0.0.1:${port}${url}`, { ...options, headers: { 'Content-Type': 'application/json', ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) }, body: options.body && JSON.stringify(options.body) });
test.before(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), DB_PATH: dbPath }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/departamentos-publicos`)).ok) return; } catch {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('Servidor de autenticación no inició');
});
test.after(async () => { if (child && !child.killed) await new Promise(resolve => { child.once('exit', resolve); child.kill(); }); for (const suffix of ['', '-shm', '-wal']) { try { fs.unlinkSync(dbPath + suffix); } catch {} } });

test('rechaza acceso sin token y token inválido', async () => {
  assert.equal((await request('/api/dashboard')).status, 401);
  assert.equal((await request('/api/dashboard', { token: 'token-inexistente' })).status, 401);
});

test('login admin, ruta protegida por rol y logout revoca token', async () => {
  const login = await request('/api/login', { method: 'POST', body: { usuario: 'admin', password: 'admin123', perfil: 'Administrador' } });
  assert.equal(login.status, 200); const data = await login.json(); assert.equal(data.rol, 'Administrador');
  assert.equal((await request('/api/residente/me', { token: data.token })).status, 403);
  assert.equal((await request('/api/logout', { method: 'POST', token: data.token })).status, 204);
  assert.equal((await request('/api/dashboard', { token: data.token })).status, 401);
});

test('login con contraseña incorrecta es rechazado', async () => {
  assert.equal((await request('/api/login', { method: 'POST', body: { usuario: 'admin', password: 'incorrecta', perfil: 'Administrador' } })).status, 401);
});
