// Pruebas de turnos, auditoría, dashboard y resumen público agregado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = 4700 + (process.pid % 200);
const dbPath = path.join(os.tmpdir(), `caso7-turnos-${process.pid}-${Date.now()}.db`);
let child;

const request = (url, options = {}) =>
  fetch(`http://127.0.0.1:${port}${url}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

async function loginAs(usuario, password, perfil, tipo_turno = 'Mañana') {
  const res = await request('/api/login', {
    method: 'POST',
    body: { usuario, password, perfil, tipo_turno },
  });
  assert.equal(res.status, 200);
  return res.json();
}

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath },
    stdio: 'ignore',
  });
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/departamentos-publicos`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Servidor de pruebas de turnos/dashboard no inició');
});

test.after(async () => {
  if (child && !child.killed) {
    await new Promise((resolve) => {
      child.once('exit', resolve);
      child.kill();
    });
  }
  for (const suffix of ['', '-shm', '-wal']) {
    try { fs.unlinkSync(dbPath + suffix); } catch {}
  }
});

test('POST /api/turnos/cerrar cierra el turno y registra id_turno en AUDITORIA', async () => {
  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');
  assert.ok(conserje.id_turno > 0);

  // Reingreso con el mismo tipo_turno mantiene el turno abierto
  const reingreso = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');
  assert.equal(reingreso.id_turno, conserje.id_turno);

  const cierre = await request('/api/turnos/cerrar', { method: 'POST', token: reingreso.token });
  assert.equal(cierre.status, 200);
  const cierreData = await cierre.json();
  assert.equal(cierreData.id_turno, conserje.id_turno);

  // Segundo cierre sin turno activo devuelve 409
  const segundoCierre = await request('/api/turnos/cerrar', { method: 'POST', token: reingreso.token });
  assert.equal(segundoCierre.status, 409);

  const admin = await loginAs('admin', 'admin123', 'Administrador');
  const audRes = await request('/api/auditoria', { token: admin.token });
  assert.equal(audRes.status, 200);
  const auditoria = await audRes.json();
  const registroCierre = auditoria.find((a) => a.accion === 'CIERRE_TURNO' && a.id_turno === conserje.id_turno);
  assert.ok(registroCierre, 'AUDITORIA debe registrar el id_turno cerrado');

  const turnosRes = await request('/api/turnos', { token: admin.token });
  assert.equal(turnosRes.status, 200);
  const turnos = await turnosRes.json();
  assert.ok(turnos.some((t) => t.id_turno === conserje.id_turno && t.fecha_cierre));
});

test('GET /api/dashboard rechaza desde > hasta con 400 y retorna entregadas_hoy', async () => {
  const admin = await loginAs('admin', 'admin123', 'Administrador');
  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Noche');

  const badRange = await request('/api/dashboard?desde=2026-12-15&hasta=2026-12-01', { token: admin.token });
  assert.equal(badRange.status, 400);

  const badDate = await request('/api/dashboard?desde=2026-02-30', { token: admin.token });
  assert.equal(badDate.status, 400);

  const dashAntes = await (await request('/api/dashboard', { token: admin.token })).json();
  assert.equal(typeof dashAntes.entregadas_hoy, 'number');
  assert.equal(typeof dashAntes.total_entregadas, 'number');

  // Registrar y entregar una encomienda hoy
  const nueva = await (
    await request('/api/encomiendas', {
      method: 'POST',
      token: conserje.token,
      body: { id_departamento: 2, nombre_destinatario: 'Sofía Hernández', tipo: 'Paquete', tamano: 'Pequeño' },
    })
  ).json();

  const ent = await request(`/api/encomiendas/${nueva.id_encomienda}/entregar`, {
    method: 'PATCH',
    token: conserje.token,
    body: { es_tercero: false, nombre_retira: 'Sofía Hernández' },
  });
  assert.equal(ent.status, 200);

  const dashDespues = await (await request('/api/dashboard', { token: admin.token })).json();
  assert.equal(dashDespues.entregadas_hoy, dashAntes.entregadas_hoy + 1);
});

test('GET /api/resumen-publico devuelve 120 departamentos y cero datos personales', async () => {
  const res = await request('/api/resumen-publico');
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.total_departamentos, 120);
  assert.equal(data.departamentos.length, 120);
  assert.equal(typeof data.pendientes, 'number');
  assert.equal(typeof data.rezagadas, 'number');
  assert.equal(typeof data.sin_novedad, 'number');

  for (const d of data.departamentos) {
    assert.equal('nombre' in d, false);
    assert.equal('telefono' in d, false);
    assert.equal('correo' in d, false);
    assert.equal('rut' in d, false);
  }
});
