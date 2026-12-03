const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = 4700 + (process.pid % 100);
const base = path.join(os.tmpdir(), `caso7-operacion-${process.pid}-${Date.now()}`);
const dbPath = `${base}.db`;
const backupDir = `${base}-backups`;
let child;

const request = (url, options = {}) => fetch(`http://127.0.0.1:${port}${url}`, {
  method: options.method || 'GET',
  headers: {
    'Content-Type': 'application/json',
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
  },
  body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
});

function startServer() {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, BACKUP_DIR: backupDir },
    stdio: 'ignore',
  });
}

async function waitForHealth() {
  for (let i = 0; i < 200; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('El servidor de operación no inició');
}

async function stopServer() {
  if (child && !child.killed) {
    await new Promise((resolve) => {
      child.once('exit', resolve);
      child.kill();
    });
  }
  child = null;
}

test.before(async () => {
  startServer();
  await waitForHealth();
});

test.after(async () => {
  await stopServer();
  for (const suffix of ['', '-shm', '-wal']) {
    try { fs.unlinkSync(dbPath + suffix); } catch {}
  }
  try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch {}
});

test('GET /api/health informa estado de la base de datos sin autenticación', async () => {
  const response = await request('/api/health');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.status, 'ok');
  assert.equal(data.database, 'ok');
});

test('POST /api/backups crea un respaldo SQLite consistente solo para Administrador', async () => {
  const login = await request('/api/login', {
    method: 'POST',
    body: { usuario: 'admin', password: 'admin123', perfil: 'Administrador' },
  });
  assert.equal(login.status, 200);
  const session = await login.json();

  const response = await request('/api/backups', { method: 'POST', token: session.token });
  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.match(data.archivo, /^encomiendas-.*\.sqlite$/);
  assert.equal(fs.existsSync(path.join(backupDir, data.archivo)), true);
});

test('La aplicación recupera automáticamente la base si el archivo local se corrompe', async () => {
  await stopServer();
  fs.writeFileSync(dbPath, 'archivo SQLite corrupto');
  startServer();
  await waitForHealth();

  const response = await request('/api/departamentos-publicos');
  assert.equal(response.status, 200);
  const departamentos = await response.json();
  assert.equal(departamentos.length, 120);
});
