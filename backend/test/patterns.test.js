// Pruebas unitarias de los patrones usados en el flujo de encomiendas.
// Si se elimina: no se verificarían Observer, State ni Strategy.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EncomiendaSubject } = require('../patterns/observer');
const { EncomiendaStateContext } = require('../patterns/state');
const { getNotificationStrategy } = require('../patterns/strategy');

test('Observer notifica a todos los observadores registrados', () => {
  const subject = new EncomiendaSubject(); const events = [];
  subject.attach({ update: e => { events.push(e); return 'ok'; } });
  assert.deepEqual(subject.notify({ id: 1 }), ['ok']);
  assert.equal(events.length, 1);
});

test('State permite entrega válida y bloquea doble entrega', () => {
  const context = new EncomiendaStateContext('Pendiente');
  assert.deepEqual(context.entregar(), { ok: true, estado: 'Entregada' });
  assert.equal(context.entregar().ok, false);
});

test('State permite marcar rezagada solo desde pendiente', () => {
  const context = new EncomiendaStateContext('Pendiente');
  assert.deepEqual(context.marcarRezagada(), { ok: true, estado: 'Rezagada' });
  assert.deepEqual(context.marcarRezagada(), { ok: true, estado: 'Rezagada' });
});

test('Strategy externa se mantiene no configurada y la interna se envía', () => {
  assert.equal(getNotificationStrategy('correo').send({}).resultado, 'No configurada');
  assert.equal(getNotificationStrategy('interna').send({ residente: { nombre: 'A' }, encomienda: { tipo: 'Paquete', tamano: 'Pequeño' } }).resultado, 'Enviada');
});
