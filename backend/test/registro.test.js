// Pruebas técnicas automatizadas de Etapa 2.
// Ejecutan el servidor contra una SQLite temporal para comprobar el flujo
// público de registro, aprobación administrativa y acceso del residente.
// Si se elimina: se perdería la prueba integrada del registro de residentes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const dbPath = path.join(__dirname, `caso7-test-${process.pid}.db`);
const port = 3100 + (process.pid % 500);
let child;
const api = (p, options = {}) => fetch(`http://127.0.0.1:${port}${p}`, { headers: { 'Content-Type': 'application/json', ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) }, ...options, body: options.body && JSON.stringify(options.body) });

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), DB_PATH: dbPath }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/departamentos-publicos`)).ok) return; } catch {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('El servidor de pruebas no inició');
});
test.after(async () => { if (child && !child.killed) await new Promise(resolve => { child.once('exit', resolve); child.kill(); }); for (const suffix of ['', '-shm', '-wal']) { try { fs.unlinkSync(dbPath + suffix); } catch {} } });

test('rechaza datos inválidos de correo, teléfono, contraseña (>12), RUT 7 dígitos y departamento', async () => {
  const response = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Caso', apellidos: 'Inválido', rut: '98765432-1', departamento: '9999', telefono: '123', correo: 'correo-invalido', tipo_residente: 'propietario', usuario: `invalid${Date.now()}`, password: 'corta', confirmacion: 'distinta', medio_preferido: 'mensaje' } });
  assert.equal(response.status, 400);

  const pwdLarga = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Laura', apellidos: 'Castro', rut: '12345678-5', departamento: '1202', telefono: '+56987654321', correo: 'laura13@example.cl', tipo_residente: 'propietario', usuario: `pwd13_${Date.now()}`, password: 'ClaveSegura13', confirmacion: 'ClaveSegura13', medio_preferido: 'mensaje' } });
  assert.equal(pwdLarga.status, 400);

  const rut7 = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Laura', apellidos: 'Castro', rut: '1234567-K', departamento: '1202', telefono: '+56987654321', correo: 'laurarut7@example.cl', tipo_residente: 'propietario', usuario: `rut7_${Date.now()}`, password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  assert.equal(rut7.status, 400);
});

test('permite dos solicitudes para departamento disponible, rechaza depto ocupado (409) y RUT duplicado (409)', async () => {
  const user = `second${Date.now()}`;
  const response = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Segundo', apellidos: 'Residente', rut: '22222222-2', departamento: '1201', telefono: '+56987654322', correo: `${user}@example.cl`, tipo_residente: 'arrendatario', usuario: user, password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  assert.equal(response.status, 201);

  const dupRut = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Tercero', apellidos: 'Residente', rut: '22222222-2', departamento: '1202', telefono: '+56987654323', correo: `dup_${user}@example.cl`, tipo_residente: 'propietario', usuario: `dup_${user}`, password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  assert.equal(dupRut.status, 409);

  const ocupado = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Cuarto', apellidos: 'Residente', rut: '11111111-1', departamento: '101', telefono: '+56987654324', correo: `ocu_${user}@example.cl`, tipo_residente: 'propietario', usuario: `ocu_${user}`, password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  assert.equal(ocupado.status, 409);
});

test('rechaza RUT inválido y crea una solicitud pendiente', async () => {
  const invalid = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Prueba', apellidos: 'Inválida', rut: '12345678-4', departamento: '1201', telefono: '+56987654321', correo: 'prueba@example.cl', tipo_residente: 'propietario', usuario: 'invalidorut', password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  assert.equal(invalid.status, 400);
  const user = `test${Date.now()}`;
  const created = await api('/api/registro-residente', { method: 'POST', body: { nombres: 'Prueba', apellidos: 'Automatizada', rut: '12345678-5', departamento: '1201', telefono: '+56987654321', correo: `${user}@example.cl`, tipo_residente: 'propietario', usuario: user, password: 'clave1234', confirmacion: 'clave1234', medio_preferido: 'mensaje' } });
  if (created.status !== 201) console.log('registro error', created.status, await created.clone().text());
  assert.equal(created.status, 201);
  assert.equal((await created.json()).estado, 'Pendiente');
});

test('administrador aprueba en depto 1201, bloquea segunda aprobación en 1201 (409) y residente inicia sesión', async () => {
  const login = await api('/api/login', { method: 'POST', body: { usuario: 'admin', password: 'admin123', perfil: 'Administrador' } });
  const admin = await login.json(); assert.equal(admin.rol, 'Administrador');
  const list = await (await api('/api/solicitudes-registro', { token: admin.token })).json();
  const pendientes = list.filter(s => s.estado === 'Pendiente'); assert.ok(pendientes.length >= 2);
  const approved = await api(`/api/solicitudes-registro/${pendientes[0].id_solicitud}/aprobar`, { method: 'PATCH', token: admin.token });
  assert.equal(approved.status, 200);
  const blockedSecond = await api(`/api/solicitudes-registro/${pendientes[1].id_solicitud}/aprobar`, { method: 'PATCH', token: admin.token });
  assert.equal(blockedSecond.status, 409);
  const residentLogin = await api('/api/login', { method: 'POST', body: { usuario: pendientes[0].usuario_login, password: 'clave1234', perfil: 'Residente' } });
  assert.equal((await residentLogin.json()).rol, 'Residente');
});
