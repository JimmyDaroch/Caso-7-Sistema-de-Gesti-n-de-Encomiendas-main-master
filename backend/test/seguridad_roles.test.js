// Pruebas de seguridad, RBAC, IDOR, bloqueo/desbloqueo y saneamiento de payloads.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = 4400 + (process.pid % 200);
const dbPath = path.join(os.tmpdir(), `caso7-seguridad-${process.pid}-${Date.now()}.db`);
let child;

const request = (url, options = {}) =>
  fetch(`http://127.0.0.1:${port}${url}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.rawBody !== undefined ? options.rawBody : options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

async function loginAs(usuario, password, perfil) {
  const res = await request('/api/login', {
    method: 'POST',
    body: { usuario, password, perfil },
  });
  return { status: res.status, data: await res.json() };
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
  throw new Error('Servidor de pruebas de seguridad no inició');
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

test('Bloqueo por 5 intentos fallidos y reseteo limpio tras expirar bloqueado_hasta', async () => {
  for (let i = 0; i < 4; i++) {
    const r = await loginAs('conserje2', 'incorrecta', 'Conserje');
    assert.equal(r.status, 401);
  }
  const quinto = await loginAs('conserje2', 'incorrecta', 'Conserje');
  assert.equal(quinto.status, 403);

  // Incluso con clave válida sigue bloqueado mientras no expire bloqueado_hasta
  const mientrasBloqueado = await loginAs('conserje2', 'pass123', 'Conserje');
  assert.equal(mientrasBloqueado.status, 403);

  // Simular expiración de bloqueado_hasta en la BD temporal
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE USUARIO SET bloqueado_hasta = '2020-01-01T00:00:00.000Z' WHERE usuario = 'conserje2'").run();
  db.close();

  // Tras expirar, el login correcto funciona y resetea intentos
  const ok = await loginAs('conserje2', 'pass123', 'Conserje');
  assert.equal(ok.status, 200);
});

test('GET /api/solicitudes-registro NO expone password_hash', async () => {
  const pwdLarga = await request('/api/registro-residente', {
    method: 'POST',
    body: {
      nombres: 'Camila',
      apellidos: 'Rojas',
      rut: '12345678-5',
      departamento: 1201,
      telefono: '+56911112222',
      correo: 'camila.sol@example.cl',
      tipo_residente: 'propietario',
      usuario: `camila${Date.now()}`,
      password: 'claveSegura123',
      confirmacion: 'claveSegura123',
      medio_preferido: 'WhatsApp',
    },
  });
  assert.equal(pwdLarga.status, 400);

  const regOk = await request('/api/registro-residente', {
    method: 'POST',
    body: {
      nombres: 'Camila',
      apellidos: 'Rojas',
      rut: '12345678-5',
      departamento: 1201,
      telefono: '+56911112222',
      correo: 'camila.sol@example.cl',
      tipo_residente: 'propietario',
      usuario: `camila${Date.now()}`,
      password: 'claveSegura1',
      confirmacion: 'claveSegura1',
      medio_preferido: 'WhatsApp',
    },
  });
  assert.equal(regOk.status, 201);

  const admin = await loginAs('admin', 'admin123', 'Administrador');
  assert.equal(admin.status, 200);
  const res = await request('/api/solicitudes-registro', { token: admin.data.token });
  assert.equal(res.status, 200);
  const list = await res.json();
  assert.ok(list.length >= 1);
  for (const s of list) {
    assert.equal('password_hash' in s, false);
  }
});

test('RBAC e IDOR: bloquea Admin en conversaciones, Residente en config y conversaciones ajenas', async () => {
  const admin = (await loginAs('admin', 'admin123', 'Administrador')).data;
  const res1 = (await loginAs('residente1', 'residente123', 'Residente')).data;
  const res2 = (await loginAs('residente2', 'residente123', 'Residente')).data;

  // Rol 2 (Admin) bloqueado (403) en /api/conversaciones
  assert.equal((await request('/api/conversaciones', { token: admin.token })).status, 403);

  // Rol 3 (Residente) bloqueado (403) en /api/configuracion/plazo_rezago
  assert.equal((await request('/api/configuracion/plazo_rezago', { token: res1.token })).status, 403);
  assert.equal(
    (await request('/api/configuracion/plazo_rezago', { method: 'PUT', token: res1.token, body: { valor: 7 } })).status,
    403
  );

  // Residente 1 crea conversación; Residente 2 no puede leerla ni responderla (IDOR)
  const convRes = await request('/api/conversaciones', {
    method: 'POST',
    token: res1.token,
    body: { contenido: 'Consulta privada de residente 1' },
  });
  assert.equal(convRes.status, 201);
  const { id_conversacion } = await convRes.json();

  assert.equal((await request(`/api/conversaciones/${id_conversacion}/mensajes`, { token: res2.token })).status, 404);
  assert.equal(
    (await request(`/api/conversaciones/${id_conversacion}/mensajes`, {
      method: 'POST',
      token: res2.token,
      body: { contenido: 'Intento ajeno' },
    })).status,
    404
  );

  // Residente 2 no puede asociar encomienda del Residente 1
  const encRes1 = await (await request('/api/residente/encomiendas', { token: res1.token })).json();
  assert.ok(encRes1.length >= 1);
  const idorEnc = await request('/api/conversaciones', {
    method: 'POST',
    token: res2.token,
    body: { id_encomienda: encRes1[0].id_encomienda, contenido: 'Intento IDOR encomienda' },
  });
  assert.equal(idorEnc.status, 400);
});

test('Desactivar residente revoca tokens activos de inmediato y evita enumeración en login', async () => {
  const admin = (await loginAs('admin', 'admin123', 'Administrador')).data;
  const res3 = (await loginAs('residente3', 'residente123', 'Residente')).data;

  assert.equal((await request('/api/residente/me', { token: res3.token })).status, 200);

  const desact = await request('/api/residentes/3/estado', {
    method: 'PATCH',
    token: admin.token,
    body: { estado: 'Inactiva' },
  });
  assert.equal(desact.status, 200);

  // Token previo revocado inmediatamente
  assert.equal((await request('/api/residente/me', { token: res3.token })).status, 401);

  // Contraseña errónea devuelve 401 (no filtra estado inactivo), correcta devuelve 403
  assert.equal((await loginAs('residente3', 'equivocada', 'Residente')).status, 401);
  const okCreds = await loginAs('residente3', 'residente123', 'Residente');
  assert.equal(okCreds.status, 403);
  assert.equal(okCreds.data.error, 'La cuenta de residente está inactiva.');
});

test('GET /api/residentes?departamento=101 NO devuelve residentes del depto 101 y oculta datos sensibles a Conserje', async () => {
  const conserje = (await loginAs('conserje1', 'pass123', 'Conserje')).data;
  const r = await request('/api/residentes?departamento=101', { token: conserje.token });
  assert.equal(r.status, 200);
  const list = await r.json();
  assert.ok(list.length >= 1);
  for (const row of list) {
    assert.equal(row.id_departamento, 101);
    assert.equal(row.numero_departamento, 1101);
    assert.equal('rut' in row, false);
    assert.equal('telefono' in row, false);
    assert.equal('correo' in row, false);
  }
});

test('Cuerpos malformados devuelven 400 y nunca 500', async () => {
  const nonStringPwd = await request('/api/login', { method: 'POST', body: { usuario: 'admin', password: 123 } });
  assert.equal(nonStringPwd.status, 400);

  const arrayBody = await request('/api/login', { method: 'POST', rawBody: '["no-es-objeto"]' });
  assert.equal(arrayBody.status, 400);

  const invalidJson = await request('/api/login', { method: 'POST', rawBody: '{malformado' });
  assert.equal(invalidJson.status, 400);
});

test('RUT estricto de 9 caracteres, rechazo clave > 12 chars, seed Módulo 11 válido y rechazo 409 en cruce con solicitudes pendientes', async () => {
  const admin = (await loginAs('admin', 'admin123', 'Administrador')).data;

  // RUT de 7 dígitos + DV ('1234567-K') debe rechazarse con 400
  const reg7 = await request('/api/registro-residente', {
    method: 'POST',
    body: {
      nombres: 'Pedro',
      apellidos: 'Sánchez',
      rut: '1234567-K',
      departamento: 1202,
      telefono: '+56912341234',
      correo: 'pedro7@example.cl',
      tipo_residente: 'propietario',
      usuario: `pedro7_${Date.now()}`,
      password: 'claveSegura1',
      confirmacion: 'claveSegura1',
      medio_preferido: 'mensaje',
    },
  });
  assert.equal(reg7.status, 400);

  const post7 = await request('/api/residentes', {
    method: 'POST',
    token: admin.token,
    body: { nombre: 'Pedro', apellidos: 'Sánchez', rut: '1234567-K', id_departamento: 112 },
  });
  assert.equal(post7.status, 400);

  // Contraseña > 12 caracteres (13 chars) en alta directa de residente debe rechazarse con 400
  const postPwd13 = await request('/api/residentes', {
    method: 'POST',
    token: admin.token,
    body: {
      nombre: 'Pedro',
      apellidos: 'Sánchez',
      rut: '12345678-5',
      id_departamento: 112,
      usuario_login: `pedro13_${Date.now()}`,
      password: 'claveSegura13',
    },
  });
  assert.equal(postPwd13.status, 400);

  // RUT '12345678-5' ya existe en SOLICITUD_REGISTRO (Pendiente) de la prueba anterior -> 409 en registro público, POST y PATCH residentes
  const regDup = await request('/api/registro-residente', {
    method: 'POST',
    body: {
      nombres: 'Copia',
      apellidos: 'Rut',
      rut: '12345678-5',
      departamento: 1202,
      telefono: '+56912341235',
      correo: 'copiarut@example.cl',
      tipo_residente: 'propietario',
      usuario: `copiarut_${Date.now()}`,
      password: 'claveSegura1',
      confirmacion: 'claveSegura1',
      medio_preferido: 'mensaje',
    },
  });
  assert.equal(regDup.status, 409);

  const postDup = await request('/api/residentes', {
    method: 'POST',
    token: admin.token,
    body: { nombre: 'Otro', apellidos: 'Residente', rut: '12345678-5', id_departamento: 112 },
  });
  assert.equal(postDup.status, 409);

  const patchDup = await request('/api/residentes/2', {
    method: 'PATCH',
    token: admin.token,
    body: { rut: '12345678-5' },
  });
  assert.equal(patchDup.status, 409);

  // Seed de residentes en BD tiene 110 residentes (pisos 1-11) con RUT válido de 9 caracteres
  const resList = await (await request('/api/residentes', { token: admin.token })).json();
  assert.equal(resList.length, 110);
  for (const r of resList) {
    assert.match(r.rut, /^\d{8}[0-9K]$/);
  }
});

test('Disponibilidad de departamentos: piso 12 libre, rechazo 409 al ocupar y liberación al desactivar', async () => {
  const admin = (await loginAs('admin', 'admin123', 'Administrador')).data;

  const pubDeptos = await (await request('/api/departamentos-publicos')).json();
  assert.equal(pubDeptos.length, 120);
  const p101 = pubDeptos.find((d) => d.numero === 101);
  const p1205 = pubDeptos.find((d) => d.numero === 1205);
  assert.equal(p101.disponible, false);
  assert.ok(['propietario', 'arrendatario'].includes(p101.ocupado_tipo));
  assert.equal(p1205.disponible, true);
  assert.equal(p1205.ocupado_tipo, null);

  // Rechaza registro público, alta directa y traslado a departamento ocupado (409)
  const regOcupado = await request('/api/registro-residente', {
    method: 'POST',
    body: {
      nombres: 'Laura',
      apellidos: 'Méndez',
      rut: '22222222-2',
      departamento: 101,
      telefono: '+56912349876',
      correo: 'laura@example.cl',
      tipo_residente: 'arrendatario',
      usuario: `laura${Date.now()}`,
      password: 'claveSegura1',
      confirmacion: 'claveSegura1',
      medio_preferido: 'mensaje',
    },
  });
  assert.equal(regOcupado.status, 409);

  const postOcupado = await request('/api/residentes', {
    method: 'POST',
    token: admin.token,
    body: { nombre: 'Laura', apellidos: 'Méndez', id_departamento: 1 },
  });
  assert.equal(postOcupado.status, 409);

  // Editar residente conservando su propio depto funciona (200), mover a depto ocupado falla (409)
  const lista = await (await request('/api/residentes', { token: admin.token })).json();
  const res2Obj = lista.find((r) => r.id_residente === 2);
  assert.equal(
    (await request('/api/residentes/2', { method: 'PATCH', token: admin.token, body: { id_departamento: res2Obj.id_departamento, nombre: 'Carlos' } })).status,
    200
  );
  assert.equal(
    (await request('/api/residentes/2', { method: 'PATCH', token: admin.token, body: { id_departamento: 1 } })).status,
    409
  );

  // Desactivar residente 1 libera el departamento 101
  assert.equal(
    (await request('/api/residentes/1/estado', { method: 'PATCH', token: admin.token, body: { estado: 'Inactiva' } })).status,
    200
  );
  const deptosTrasBaja = await (await request('/api/departamentos', { token: admin.token })).json();
  const d101 = deptosTrasBaja.find((d) => d.numero === 101);
  assert.equal(d101.disponible, true);
  assert.equal(d101.ocupado_tipo, null);

  // Ahora sí permite registrar un nuevo residente en el depto 101 liberado (201)
  const postLiberado = await request('/api/residentes', {
    method: 'POST',
    token: admin.token,
    body: { nombre: 'Nuevo', apellidos: 'Inquilino', id_departamento: 1, tipo_residente: 'arrendatario' },
  });
  assert.equal(postLiberado.status, 201);
});
