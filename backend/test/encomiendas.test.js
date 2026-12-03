// Pruebas de integración y Caja Negra para recepción, edición, notificaciones, entrega y rezago.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = 4100 + (process.pid % 200);
const dbPath = path.join(os.tmpdir(), `caso7-encomiendas-${process.pid}-${Date.now()}.db`);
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
  throw new Error('Servidor de pruebas de encomiendas no inició');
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

test('Caja Negra: rechaza departamentos, destinatarios, tipos y tamaños inválidos', async () => {
  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');

  for (const badDepto of ['', 0, -5, 'ABC', '1@1', 9999, null]) {
    const r = await request('/api/encomiendas', {
      method: 'POST',
      token: conserje.token,
      body: { id_departamento: badDepto, nombre_destinatario: 'Ana Soto', tipo: 'Paquete', tamano: 'Pequeño' },
    });
    assert.equal(r.status, 400, `Debió rechazar departamento ${String(badDepto)}`);
  }

  for (const badDest of ['', '   ', '12345', '@@##', 'Ggghhhkklñ jajajaj', 'Ggghhhkklñ jajajaj---', 'A B']) {
    const r = await request('/api/encomiendas', {
      method: 'POST',
      token: conserje.token,
      body: { id_departamento: 1, nombre_destinatario: badDest, tipo: 'Paquete', tamano: 'Pequeño' },
    });
    assert.equal(r.status, 400, `Debió rechazar destinatario "${badDest}"`);
  }

  for (const badTipo of ['', 'Camión', 7]) {
    const r = await request('/api/encomiendas', {
      method: 'POST',
      token: conserje.token,
      body: { id_departamento: 1, nombre_destinatario: 'Ana Soto', tipo: badTipo, tamano: 'Pequeño' },
    });
    assert.equal(r.status, 400, `Debió rechazar tipo ${String(badTipo)}`);
  }

  for (const badTamano of ['', 'Enorme', 'XL']) {
    const r = await request('/api/encomiendas', {
      method: 'POST',
      token: conserje.token,
      body: { id_departamento: 1, nombre_destinatario: 'Ana Soto', tipo: 'Carta', tamano: badTamano },
    });
    assert.equal(r.status, 400, `Debió rechazar tamaño ${String(badTamano)}`);
  }
});

test('Flujo completo: recepción (201), notificaciones, edición, entrega a tercero, bloqueo doble entrega y rezagadas', async () => {
  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');

  // Recepción válida con tildes y eñe (201)
  const createRes = await request('/api/encomiendas', {
    method: 'POST',
    token: conserje.token,
    body: {
      id_departamento: 1,
      id_residente: 1,
      nombre_destinatario: 'Luis Ñuñez Pérez',
      tipo: 'Documento',
      tamano: 'Mediano',
      observacion: 'Entrega en recepción',
    },
  });
  assert.equal(createRes.status, 201);
  const enc = await createRes.json();
  assert.equal(enc.estado, 'Pendiente');

  // Historial de notificaciones (CU10)
  const notifRes = await request(`/api/encomiendas/${enc.id_encomienda}/notificaciones`, { token: conserje.token });
  assert.equal(notifRes.status, 200);
  const notifs = await notifRes.json();
  assert.ok(notifs.length >= 1);
  assert.equal(notifs[0].resultado, 'Enviada');

  // Reenvío explícito de notificación interna (201) y trazabilidad
  const retryRes = await request(`/api/encomiendas/${enc.id_encomienda}/notificaciones/reintentar`, {
    method: 'POST',
    token: conserje.token,
  });
  assert.equal(retryRes.status, 201);
  const retryData = await retryRes.json();
  assert.equal(retryData.medio, 'interna');
  assert.equal(retryData.resultado, 'Enviada');
  const notifAfterRetry = await (await request(`/api/encomiendas/${enc.id_encomienda}/notificaciones`, { token: conserje.token })).json();
  assert.ok(notifAfterRetry.length >= 2);

  // Edición de pendiente (200)
  const editRes = await request(`/api/encomiendas/${enc.id_encomienda}`, {
    method: 'PATCH',
    token: conserje.token,
    body: { tamano: 'Grande', observacion: 'Caja corregida' },
  });
  assert.equal(editRes.status, 200);
  const edited = await editRes.json();
  assert.equal(edited.tamano, 'Grande');

  // Entrega inválida sin es_tercero booleano o con nombre inválido
  const sinOpcion = await request(`/api/encomiendas/${enc.id_encomienda}/entregar`, {
    method: 'PATCH',
    token: conserje.token,
    body: { nombre_retira: 'Carlos Soto' },
  });
  assert.equal(sinOpcion.status, 400);

  for (const badRetira of ['', '   ', '1234', 'Ggghhhkklñ jajajaj---', '@@##']) {
    const r = await request(`/api/encomiendas/${enc.id_encomienda}/entregar`, {
      method: 'PATCH',
      token: conserje.token,
      body: { es_tercero: true, nombre_retira: badRetira },
    });
    assert.equal(r.status, 400, `Debió rechazar retirante "${badRetira}"`);
  }

  // Entrega válida a tercero (es_tercero = 1, id_residente = NULL en ENTREGA)
  const entregaRes = await request(`/api/encomiendas/${enc.id_encomienda}/entregar`, {
    method: 'PATCH',
    token: conserje.token,
    body: { es_tercero: true, nombre_retira: 'Carlos Soto', observacion: 'Familiar autorizado' },
  });
  assert.equal(entregaRes.status, 200);
  const entregada = await entregaRes.json();
  assert.equal(entregada.estado, 'Entregada');
  assert.equal(entregada.es_tercero, 1);
  assert.equal(entregada.nombre_retira, 'Carlos Soto');

  const dbCheck = new DatabaseSync(dbPath, { readOnly: true });
  const filaEntrega = dbCheck.prepare('SELECT id_residente, es_tercero FROM ENTREGA WHERE id_encomienda = ?').get(enc.id_encomienda);
  dbCheck.close();
  assert.equal(filaEntrega.id_residente, null);
  assert.equal(filaEntrega.es_tercero, 1);

  // Bloqueo de doble entrega (400 con detalle de entrega previa)
  const dobleRes = await request(`/api/encomiendas/${enc.id_encomienda}/entregar`, {
    method: 'PATCH',
    token: conserje.token,
    body: { es_tercero: false, nombre_retira: 'María Pérez' },
  });
  assert.equal(dobleRes.status, 400);
  const dobleData = await dobleRes.json();
  assert.ok(dobleData.error.includes('Carlos Soto'));

  // Rechazo de edición tras entregada (400)
  const editPost = await request(`/api/encomiendas/${enc.id_encomienda}`, {
    method: 'PATCH',
    token: conserje.token,
    body: { tamano: 'Pequeño' },
  });
  assert.equal(editPost.status, 400);

  // Rezagadas incluye teléfono
  const rezRes = await request('/api/rezagadas', { token: conserje.token });
  assert.equal(rezRes.status, 200);
  const rezList = await rezRes.json();
  assert.ok(rezList.length >= 1);
  assert.equal(typeof rezList[0].telefono, 'string');
});

test('CU05: GET /api/encomiendas prioriza Pendiente/Rezagada antes que Entregada aunque haya una entrega reciente', async () => {
  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');

  // Crear encomienda nueva y entregarla inmediatamente (quedará con fecha_recepcion más reciente que las pendientes semilla)
  const nuevaRes = await request('/api/encomiendas', {
    method: 'POST',
    token: conserje.token,
    body: {
      id_departamento: 2,
      nombre_destinatario: 'Sofía Hernández',
      tipo: 'Carta',
      tamano: 'Pequeño',
    },
  });
  assert.equal(nuevaRes.status, 201);
  const nueva = await nuevaRes.json();

  const entRes = await request(`/api/encomiendas/${nueva.id_encomienda}/entregar`, {
    method: 'PATCH',
    token: conserje.token,
    body: { es_tercero: false, nombre_retira: 'Sofía Hernández' },
  });
  assert.equal(entRes.status, 200);

  const listRes = await request('/api/encomiendas', { token: conserje.token });
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.ok(list.length >= 2);

  const firstEntregadaIdx = list.findIndex((e) => e.estado === 'Entregada');
  const lastActivaIdx = list.findLastIndex((e) => e.estado !== 'Entregada');
  assert.ok(firstEntregadaIdx > 0, 'Debe haber encomiendas activas antes de la primera entregada');
  assert.ok(lastActivaIdx < firstEntregadaIdx, 'Ninguna encomienda activa debe aparecer después de una entregada');
});

test('Paginación y rendimiento: responde cinco consultas concurrentes con 10.000 registros', async () => {
  const db = new DatabaseSync(dbPath);
  db.exec('BEGIN');
  const insert = db.prepare(`
    INSERT INTO ENCOMIENDA
      (id_departamento, id_residente, nombre_destinatario, tipo, tamano, estado, fecha_recepcion, id_usuario_recepcion, id_turno_recepcion)
    VALUES (1, 1, ?, 'Paquete', 'Mediano', 'Pendiente', ?, 1, 1)
  `);
  const fecha = new Date().toISOString();
  for (let i = 0; i < 10000; i++) insert.run('Carga', fecha);
  db.exec('COMMIT');
  db.close();

  const conserje = await loginAs('conserje1', 'pass123', 'Conserje', 'Tarde');
  const inicio = performance.now();
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => request('/api/encomiendas?limit=50&offset=0', { token: conserje.token }))
  );
  const elapsed = performance.now() - inicio;

  for (const response of responses) {
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.ok(rows.length <= 50);
  }
  assert.ok(elapsed < 2000, `Las cinco consultas tardaron ${elapsed.toFixed(0)} ms`);
});

test('Blindaje SQLite: triggers bloquean DELETE/FK con foreign_keys = OFF, índice bloquea doble residente activo y CHECK rechazan datos inválidos', () => {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA foreign_keys = OFF;');

    const enc = db.prepare('SELECT id_encomienda FROM ENCOMIENDA LIMIT 1').get();
    assert.ok(enc);
    assert.throws(
      () => db.prepare('DELETE FROM ENCOMIENDA WHERE id_encomienda = ?').run(enc.id_encomienda),
      /Operación prohibida/
    );

    const aud = db.prepare('SELECT id_auditoria FROM AUDITORIA LIMIT 1').get();
    assert.ok(aud);
    assert.throws(
      () => db.prepare('DELETE FROM AUDITORIA WHERE id_auditoria = ?').run(aud.id_auditoria),
      /Operación prohibida/
    );
    assert.throws(
      () => db.prepare("UPDATE AUDITORIA SET accion = 'ALTERADA' WHERE id_auditoria = ?").run(aud.id_auditoria),
      /Operación prohibida/
    );

    assert.throws(
      () => db.prepare('DELETE FROM DEPARTAMENTO WHERE id_departamento = 1').run(),
      /Operación prohibida/
    );
    assert.throws(
      () => db.prepare('DELETE FROM RESIDENTE WHERE id_residente = 1').run(),
      /Operación prohibida/
    );

    assert.throws(
      () => db.prepare("INSERT INTO RESIDENTE (nombre, id_departamento) VALUES ('Ana Torres', 9999)").run(),
      /Departamento inexistente/
    );
    assert.throws(
      () => db.prepare('UPDATE RESIDENTE SET id_departamento = 9999 WHERE id_residente = 1').run(),
      /Departamento inexistente/
    );
    assert.throws(
      () => db.prepare("INSERT INTO ENCOMIENDA (id_departamento, nombre_destinatario, tipo, tamano, estado, fecha_recepcion) VALUES (9999, 'Ana Torres', 'Carta', 'Pequeño', 'Pendiente', '2026-01-01')").run(),
      /Departamento inexistente/
    );
    assert.throws(
      () => db.prepare('UPDATE ENCOMIENDA SET id_departamento = 9999 WHERE id_encomienda = ?').run(enc.id_encomienda),
      /Departamento inexistente/
    );

    assert.throws(() => db.prepare('INSERT INTO DEPARTAMENTO (numero) VALUES (?)').run(9999));
    assert.throws(() => db.prepare("INSERT INTO RESIDENTE (nombre, id_departamento) VALUES ('A', 120)").run());
    assert.throws(() => db.prepare("INSERT INTO RESIDENTE (nombre, id_departamento) VALUES ('12345', 120)").run());
    assert.throws(() => db.prepare("INSERT INTO RESIDENTE (nombre, id_departamento, rut) VALUES ('Pedro Soto', 120, 'malo')").run());
    assert.throws(() => db.prepare("INSERT INTO RESIDENTE (nombre, id_departamento, activo) VALUES ('Doble Ocupante', 1, 1)").run());
    assert.throws(() => db.prepare("INSERT INTO ENCOMIENDA (id_departamento, nombre_destinatario, tipo, tamano, estado, fecha_recepcion) VALUES (1, '12345', 'Carta', 'Pequeño', 'Pendiente', '2026-01-01')").run());
    assert.throws(() => db.prepare("INSERT OR REPLACE INTO CONFIGURACION (clave, valor) VALUES ('plazo_rezago_dias', '91')").run());
  } finally {
    db.close();
  }
});
