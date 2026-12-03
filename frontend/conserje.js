// ============================================================
// conserje.js — Vista del Conserje.
// Propósito: registra recepciones, consulta/edita encomiendas, confirma entregas y responde mensajes.
// Si se elimina: el conserje no podría operar las encomiendas desde la interfaz.
// ============================================================

let session = null;
let _entregaId = null;
let _deptosCache = [];
let _deptoResidentes = [];
let _editResidentes = [];
let _encomiendasCache = new Map();
let _detalleEncId = null;

function _findMatchingResident(residentes, nombre) {
  const destNorm = String(nombre || '').trim().toLowerCase();
  if (!destNorm) return null;
  return (residentes || []).find(r => {
    const n1 = String(r.nombre || '').trim().toLowerCase();
    const n2 = `${r.nombre || ''} ${r.apellidos || ''}`.trim().toLowerCase();
    return destNorm === n1 || destNorm === n2;
  }) || null;
}

/* ── Init ─────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  session = requireSession('Conserje');
  if (!session) return;

  el('hdr-name').textContent = session.nombre;
  el('hdr-turno').textContent = session.id_turno ? `Turno: ${session.tipo_turno || 'Activo'}` : 'Sin turno activo';
  if (!session.id_turno) el('btn-cerrar-turno').disabled = true;

  await loadDepartamentos();
  await loadCounters();

  el('search-q').addEventListener('keydown', e => {
    if (e.key === 'Enter') buscarEncomiendas();
  });

  el('form-recepcion').addEventListener('submit', registrarEncomienda);
  el('sel-depto').addEventListener('change', onDeptoChange);
  el('sel-residente').addEventListener('change', onResidenteChange);

  el('rad-residente').addEventListener('change', onTipoRetiraChange);
  el('rad-tercero').addEventListener('change', onTipoRetiraChange);

  el('edit-enc-depto').addEventListener('change', () => cargarResidentesEdicion(el('edit-enc-depto').value, null));
  el('edit-enc-residente').addEventListener('change', () => {
    const opt = el('edit-enc-residente').options[el('edit-enc-residente').selectedIndex];
    if (opt && opt.dataset.nombre) el('edit-enc-destinatario').value = opt.dataset.nombre;
  });
  el('form-editar-encomienda').addEventListener('submit', guardarEdicionEncomienda);

  showSection('recepcion');
});

/* ── Section navigation ───────────────────────────────────── */
function showSection(name) {
  ['recepcion', 'buscar', 'mensajes'].forEach(s => {
    el(`section-${s}`).style.display = s === name ? '' : 'none';
    el(`nav-${s}`)?.classList.toggle('active', s === name);
  });
  closeSidebarOnMobile();
  if (name === 'buscar') buscarEncomiendas();
  if (name === 'mensajes') loadConserjeConversations();
}

/* ── Cerrar turno ─────────────────────────────────────────── */
async function cerrarTurno() {
  if (!confirm('¿Desea cerrar su turno de conserjería actual?')) return;
  const btn = el('btn-cerrar-turno');
  btn.disabled = true;
  try {
    await fetchAPI('POST', '/api/turnos/cerrar');
    session.id_turno = null;
    saveSession(session);
    el('hdr-turno').textContent = 'Turno: Cerrado';
    showSuccess('main-success', '✅ Turno cerrado correctamente.');
  } catch (err) {
    btn.disabled = false;
    showError('main-alert', err.message || 'No se pudo cerrar el turno.');
  }
}

/* ── Mensajes / Conversaciones ────────────────────────────── */
async function loadConserjeConversations() {
  const container = el('conserje-conversaciones');
  container.innerHTML = '<div class="empty-state">Cargando conversaciones…</div>';
  try {
    const list = await fetchAPI('GET', '/api/conversaciones');
    if (!list.length) {
      container.innerHTML = '<div class="empty-state">No hay mensajes pendientes.</div>';
      return;
    }
    const blocks = [];
    for (const c of list) {
      const convId = Number(c.id_conversacion);
      const messages = await fetchAPI('GET', `/api/conversaciones/${convId}/mensajes`);
      await fetchAPI('PATCH', `/api/conversaciones/${convId}/leer`).catch(() => {});

      const mensajesHtml = messages.map(m => `
        <p style="margin-bottom:.5rem">
          <strong>${escapeHtml(m.nombre_remitente)}:</strong> ${escapeHtml(m.contenido)}<br>
          <small class="text-muted">${escapeHtml(formatDate(m.fecha))}</small>
        </p>`).join('');

      blocks.push(`
        <div class="card">
          <div class="card-header">
            <strong>Depto ${escapeHtml(c.numero_departamento)} — ${escapeHtml(c.nombre_residente)}</strong>
          </div>
          ${mensajesHtml}
          <form onsubmit="responderConversacion(event, ${convId})" novalidate>
            <div class="d-flex gap-1">
              <input class="form-control" name="contenido" maxlength="1000" required placeholder="Responder al residente…" />
              <button class="btn btn-primary btn-sm" type="submit">Responder</button>
            </div>
          </form>
        </div>`);
    }
    container.innerHTML = blocks.join('');
  } catch (err) {
    container.innerHTML = `<div class="empty-state text-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function responderConversacion(event, id) {
  event.preventDefault();
  const form = event.target;
  const input = form.querySelector('input[name="contenido"]');
  const btn = form.querySelector('button[type="submit"]');
  const contenido = (input?.value || '').trim();
  if (!contenido) {
    showError('main-alert', 'Escriba una respuesta antes de enviar.');
    return;
  }

  btn.disabled = true;
  try {
    await fetchAPI('POST', `/api/conversaciones/${Number(id)}/mensajes`, { contenido });
    form.reset();
    showSuccess('main-success', '✅ Respuesta enviada.');
    await loadConserjeConversations();
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo enviar la respuesta.');
  } finally {
    btn.disabled = false;
  }
}

/* ── Counters ─────────────────────────────────────────────── */
async function loadCounters() {
  try {
    const data = await fetchAPI('GET', '/api/dashboard');
    el('cnt-recibidas').textContent  = data.total_recibidas  ?? 0;
    el('cnt-pendientes').textContent = data.total_pendientes ?? 0;
    el('cnt-entregadas').textContent = data.entregadas_hoy ?? 0;
    el('cnt-rezagadas').textContent  = data.total_rezagadas ?? 0;
  } catch (e) {
    console.warn('Counter load failed:', e.message);
  }
}

/* ── Departamentos ────────────────────────────────────────── */
async function loadDepartamentos() {
  try {
    _deptosCache = await fetchAPI('GET', '/api/departamentos');
    ['sel-depto', 'edit-enc-depto'].forEach(selectId => {
      const sel = el(selectId);
      if (!sel) return;
      sel.innerHTML = selectId === 'sel-depto'
        ? '<option value="">— Seleccione departamento —</option>'
        : '<option value="">— Seleccione —</option>';
      _deptosCache.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.id_departamento;
        opt.textContent = d.numero;
        opt.dataset.numero = d.numero;
        sel.appendChild(opt);
      });
    });
  } catch (e) {
    showError('main-alert', 'No se pudieron cargar los departamentos.');
  }
}

/* ── On depto change → load residentes ───────────────────── */
async function onDeptoChange() {
  const deptoId = el('sel-depto').value;
  const selRes = el('sel-residente');
  selRes.innerHTML = '<option value="">— Cargando… —</option>';
  el('inp-destinatario').value = '';
  _deptoResidentes = [];

  if (!deptoId) {
    selRes.innerHTML = '<option value="">— Seleccione residente —</option>';
    return;
  }

  try {
    const allResidentes = await fetchAPI('GET', `/api/residentes?id_departamento=${encodeURIComponent(deptoId)}`);
    _deptoResidentes = allResidentes.filter(r => Number(r.id_departamento) === Number(deptoId) && r.activo === 1);

    if (_deptoResidentes.length === 0) {
      selRes.innerHTML = '<option value="">— Sin residente registrado (ingrese nombre abajo) —</option>';
      return;
    }

    selRes.innerHTML = '<option value="">— Seleccione residente —</option>';
    _deptoResidentes.forEach(r => {
      const nombreCompleto = `${r.nombre || ''} ${r.apellidos || ''}`.trim();
      const opt = document.createElement('option');
      opt.value = r.id_residente;
      opt.textContent = `${nombreCompleto} (${r.medio_preferido})`;
      opt.dataset.nombre = nombreCompleto;
      selRes.appendChild(opt);
    });

    if (_deptoResidentes.length === 1) {
      selRes.value = _deptoResidentes[0].id_residente;
      el('inp-destinatario').value = `${_deptoResidentes[0].nombre || ''} ${_deptoResidentes[0].apellidos || ''}`.trim();
    }
  } catch (e) {
    selRes.innerHTML = '<option value="">— Error al cargar —</option>';
  }
}

/* ── On residente change → prefill or clear name ─────────── */
function onResidenteChange() {
  const sel = el('sel-residente');
  const opt = sel.options[sel.selectedIndex];
  if (sel.value && opt && opt.dataset.nombre) {
    el('inp-destinatario').value = opt.dataset.nombre;
  } else {
    el('inp-destinatario').value = '';
  }
}

/* ── Registrar encomienda ─────────────────────────────────── */
async function registrarEncomienda(e) {
  e.preventDefault();
  const btn = el('btn-registrar');

  const id_departamento = el('sel-depto').value;
  let id_residente = el('sel-residente').value || null;
  const nombre_destinatario = el('inp-destinatario').value.trim();
  const tipo = el('sel-tipo').value;
  const tamano = el('sel-tamano').value;
  const observacion = el('inp-obs').value.trim();

  if (!id_departamento || !nombre_destinatario || !tipo || !tamano) {
    showError('main-alert', 'Complete los campos obligatorios (*).');
    return;
  }
  if (!validarNombrePersonaCliente(nombre_destinatario)) {
    showError('main-alert', 'El nombre del destinatario no es válido (solo letras latinas reales, 2..80 caracteres).');
    return;
  }

  const coincideResidente = Boolean(_findMatchingResident(_deptoResidentes, nombre_destinatario));

  if (!coincideResidente) {
    const continuar = confirm(
      `El destinatario "${nombre_destinatario}" no figura entre los residentes registrados del departamento seleccionado. ¿Desea registrar la encomienda de todas formas?`
    );
    if (!continuar) return;
    id_residente = null;
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Registrando…';

  try {
    await fetchAPI('POST', '/api/encomiendas', {
      id_departamento: parseInt(id_departamento, 10),
      id_residente: id_residente ? parseInt(id_residente, 10) : null,
      nombre_destinatario,
      tipo,
      tamano,
      observacion: observacion || null
    });
    showSuccess('main-success', '✅ Encomienda registrada exitosamente.');
    el('form-recepcion').reset();
    _deptoResidentes = [];
    el('sel-residente').innerHTML = '<option value="">— Seleccione residente —</option>';
    await loadCounters();
  } catch (err) {
    showError('main-alert', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '📥 Registrar Encomienda';
  }
}

/* ── Buscar encomiendas ───────────────────────────────────── */
function limpiarFiltrosBusqueda() {
  el('search-q').value = '';
  el('search-estado').value = '';
  el('search-desde').value = '';
  el('search-hasta').value = '';
  buscarEncomiendas();
}

async function buscarEncomiendas() {
  const q = el('search-q').value.trim();
  const estado = el('search-estado').value;
  const desde = el('search-desde').value;
  const hasta = el('search-hasta').value;

  if (desde && hasta && desde > hasta) {
    showError('main-alert', 'La fecha "Desde" no puede ser posterior a "Hasta".');
    return;
  }

  const tbody = el('tbody-encomiendas');
  tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Buscando…</td></tr>';

  try {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (estado) qs.set('estado', estado);
    if (desde) qs.set('desde', desde);
    if (hasta) qs.set('hasta', hasta);
    qs.set('limit', '50');
    qs.set('offset', '0');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const encomiendas = await fetchAPI('GET', `/api/encomiendas${suffix}`);
    renderTabla(encomiendas);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state text-danger">Error: ${escapeHtml(err.message)}</td></tr>`;
  }
}

/* ── Render tabla ─────────────────────────────────────────── */
function renderTabla(list) {
  const tbody = el('tbody-encomiendas');
  _encomiendasCache = new Map();

  if (!list || list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state"><div class="icon">📭</div>Sin resultados</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(e => {
    const encId = Number(e.id_encomienda);
    _encomiendasCache.set(encId, e);
    const dias = e.dias_sin_retiro ?? diasDesde(e.fecha_recepcion);
    const rez = e.estado === 'Rezagada';
    const pend = e.estado === 'Pendiente' || rez;
    const rowCls = rez ? 'rezagada-row' : '';

    const btnDetalle = `<button class="btn btn-sm btn-outline" type="button" onclick="abrirDetalleModal(${encId})">📋 ${pend ? 'Detalle / Editar' : 'Detalle'}</button>`;
    const btnEntregar = pend
      ? `<button class="btn btn-sm btn-primary" type="button" onclick="abrirModalEntrega(${encId})">📤 Entregar</button>`
      : '';

    return `<tr class="${rowCls}">
      <td><strong>${escapeHtml(e.numero_departamento || e.id_departamento)}</strong></td>
      <td>${escapeHtml(e.nombre_destinatario)}</td>
      <td>${escapeHtml(e.tipo)}</td>
      <td>${escapeHtml(e.tamano)}</td>
      <td>${statusBadge(e.estado)}</td>
      <td>${pend ? `<span style="font-weight:600">${Number(dias)} día${dias !== 1 ? 's' : ''}</span>` : escapeHtml(formatDateShort(e.fecha_recepcion))}</td>
      <td><div class="d-flex gap-1" style="flex-wrap:wrap">${btnDetalle}${btnEntregar}</div></td>
    </tr>`;
  }).join('');
}

/* ── Modal Entrega (CU07, CU08, CU09) ─────────────────────── */
function abrirModalEntrega(id) {
  const enc = _encomiendasCache.get(Number(id));
  if (!enc) return;

  _entregaId = Number(id);
  el('rad-residente').checked = false;
  el('rad-tercero').checked = false;
  el('inp-retira').readOnly = false;
  el('inp-retira').value = '';
  el('chk-mismo-depto').checked = false;
  el('inp-obs-entrega').value = '';
  el('tercero-extra').style.display = 'none';
  el('modal-alert').classList.remove('show');

  el('entrega-resumen').textContent = `Depto ${enc.numero_departamento || enc.id_departamento} · ${enc.tipo} (${enc.tamano}) · Destinatario: ${enc.nombre_destinatario}`;
  el('modal-entrega').classList.add('open');
}

function onTipoRetiraChange() {
  const enc = _encomiendasCache.get(Number(_entregaId));
  const tipo = document.querySelector('input[name="tipo_retira"]:checked')?.value;
  const inpRetira = el('inp-retira');
  if (tipo === 'residente') {
    el('tercero-extra').style.display = 'none';
    el('chk-mismo-depto').checked = false;
    el('inp-obs-entrega').value = '';
    const nombreRes = enc ? (enc.nombre_residente || enc.nombre_destinatario || '') : '';
    inpRetira.value = nombreRes;
    inpRetira.readOnly = Boolean(nombreRes);
  } else if (tipo === 'tercero') {
    el('tercero-extra').style.display = '';
    inpRetira.readOnly = false;
    inpRetira.value = '';
    inpRetira.focus();
  }
}

function closeModal() {
  el('modal-entrega').classList.remove('open');
  _entregaId = null;
}

async function confirmarEntrega() {
  const tipoRetira = document.querySelector('input[name="tipo_retira"]:checked')?.value;
  if (!tipoRetira) {
    showError('modal-alert', 'Seleccione quién retira la encomienda (el residente o un tercero).');
    return;
  }

  const es_tercero = tipoRetira === 'tercero';
  const nombre_retira = el('inp-retira').value.trim();
  if (!validarNombrePersonaCliente(nombre_retira)) {
    showError('modal-alert', 'El nombre de quien retira no es válido (solo letras latinas reales, 2..80 caracteres).');
    return;
  }

  if (es_tercero && !el('chk-mismo-depto').checked) {
    showError('modal-alert', 'Debe confirmar que la persona pertenece al mismo departamento; si no pertenece, cancele el retiro.');
    return;
  }

  const observacion = es_tercero ? (el('inp-obs-entrega').value.trim() || null) : null;
  const btn = el('btn-confirmar-entrega');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>';

  try {
    await fetchAPI('PATCH', `/api/encomiendas/${_entregaId}/entregar`, {
      nombre_retira,
      es_tercero,
      observacion
    });
    closeModal();
    showSuccess('main-success', '✅ Entrega registrada correctamente.');
    await loadCounters();
    await buscarEncomiendas();
  } catch (err) {
    showError('modal-alert', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '✅ Confirmar Entrega';
  }
}

/* ── Modal Detalle / Editar / Notificaciones ──────────────── */
async function cargarResidentesEdicion(deptoId, selectedResId) {
  const sel = el('edit-enc-residente');
  sel.innerHTML = '<option value="">— Sin residente específico —</option>';
  _editResidentes = [];
  if (!deptoId) return;
  try {
    const list = await fetchAPI('GET', `/api/residentes?id_departamento=${encodeURIComponent(deptoId)}`);
    _editResidentes = list.filter(r => Number(r.id_departamento) === Number(deptoId) && r.activo === 1);
    _editResidentes.forEach(r => {
      const opt = document.createElement('option');
      const fullName = `${r.nombre || ''} ${r.apellidos || ''}`.trim();
      opt.value = r.id_residente;
      opt.textContent = `${fullName} (${r.medio_preferido})`;
      opt.dataset.nombre = fullName;
      sel.appendChild(opt);
    });
    if (selectedResId) sel.value = String(selectedResId);
  } catch (err) {
    console.warn('Error cargando residentes edición:', err.message);
  }
}

async function abrirDetalleModal(id) {
  const enc = _encomiendasCache.get(Number(id));
  if (!enc) return;

  _detalleEncId = Number(enc.id_encomienda);

  el('detalle-alert').classList.remove('show');
  el('modal-detalle-title').textContent = `📋 Encomienda #${Number(enc.id_encomienda)}`;

  const entregaInfo = enc.estado === 'Entregada'
    ? `<p><strong>Retirado por:</strong> ${escapeHtml(enc.nombre_retira || '—')} (${enc.es_tercero ? 'Tercero del depto' : 'Residente'})</p>
       <p><strong>Entregada por:</strong> ${escapeHtml(enc.conserje_entrega || '—')} el ${escapeHtml(formatDate(enc.fecha_entrega))}</p>
       ${enc.observacion_entrega ? `<p><strong>Obs. entrega:</strong> ${escapeHtml(enc.observacion_entrega)}</p>` : ''}`
    : '';

  el('detalle-meta').innerHTML = `
    <p><strong>Departamento:</strong> ${escapeHtml(enc.numero_departamento || enc.id_departamento)} · <strong>Estado:</strong> ${statusBadge(enc.estado)}</p>
    <p><strong>Recibida por:</strong> ${escapeHtml(enc.conserje_recepcion || '—')} el ${escapeHtml(formatDate(enc.fecha_recepcion))}</p>
    ${entregaInfo}
  `;

  const formEditar = el('form-editar-encomienda');
  if (enc.estado !== 'Entregada') {
    formEditar.style.display = '';
    el('edit-enc-id').value = enc.id_encomienda;
    el('edit-enc-depto').value = String(enc.id_departamento);
    el('edit-enc-destinatario').value = enc.nombre_destinatario || '';
    el('edit-enc-tipo').value = enc.tipo || 'Paquete';
    el('edit-enc-tamano').value = enc.tamano || 'Pequeño';
    el('edit-enc-obs').value = enc.observacion || '';
    await cargarResidentesEdicion(enc.id_departamento, enc.id_residente);
  } else {
    formEditar.style.display = 'none';
  }

  const notifBox = el('detalle-notificaciones');
  const retryButton = el('btn-reintentar-notificacion');
  if (retryButton) {
    retryButton.style.display = enc.id_residente ? '' : 'none';
    retryButton.disabled = false;
  }
  notifBox.innerHTML = '<div class="text-muted">Cargando historial de notificaciones…</div>';
  el('modal-detalle').classList.add('open');

  try {
    const notifs = await fetchAPI('GET', `/api/encomiendas/${Number(enc.id_encomienda)}/notificaciones`);
    if (!notifs.length) {
      notifBox.innerHTML = '<div class="text-muted">Sin notificaciones registradas.</div>';
    } else {
      notifBox.innerHTML = notifs.map(n => `
        <div style="border:1px solid var(--color-gray-border);border-radius:8px;padding:.6rem .8rem;margin-bottom:.5rem;font-size:.84rem">
          <div><strong>${escapeHtml(n.medio)}</strong> · ${escapeHtml(n.resultado)} · <small class="text-muted">${escapeHtml(formatDate(n.fecha))}</small></div>
          <div>${escapeHtml(n.contenido || '—')}</div>
        </div>`).join('');
    }
  } catch (err) {
    notifBox.innerHTML = `<div class="text-danger">${escapeHtml(err.message)}</div>`;
  }
}

function closeDetalleModal() {
  el('modal-detalle').classList.remove('open');
}

async function reintentarNotificacion() {
  if (!_detalleEncId) return;
  const button = el('btn-reintentar-notificacion');
  button.disabled = true;
  try {
    const data = await fetchAPI('POST', `/api/encomiendas/${_detalleEncId}/notificaciones/reintentar`);
    showSuccess('main-success', `✅ ${data.mensaje}`);
    await abrirDetalleModal(_detalleEncId);
  } catch (err) {
    showError('detalle-alert', err.message || 'No se pudo reenviar la notificación interna.');
    button.disabled = false;
  }
}

async function guardarEdicionEncomienda(e) {
  e.preventDefault();
  const id = el('edit-enc-id').value;
  const id_departamento = parseInt(el('edit-enc-depto').value, 10);
  const idResRaw = el('edit-enc-residente').value;
  let id_residente = idResRaw ? parseInt(idResRaw, 10) : null;
  const nombre_destinatario = el('edit-enc-destinatario').value.trim();
  const tipo = el('edit-enc-tipo').value;
  const tamano = el('edit-enc-tamano').value;
  const observacion = el('edit-enc-obs').value.trim();

  if (!id_departamento || !validarNombrePersonaCliente(nombre_destinatario) || !tipo || !tamano) {
    showError('detalle-alert', 'Verifique departamento, nombre válido del destinatario, tipo y tamaño.');
    return;
  }

  const resMatch = _findMatchingResident(_editResidentes, nombre_destinatario);
  if (!resMatch) {
    const continuar = confirm(
      `El destinatario "${nombre_destinatario}" no figura entre los residentes registrados del departamento seleccionado. ¿Desea guardar los cambios de todas formas?`
    );
    if (!continuar) return;
    id_residente = null;
  } else if (id_residente) {
    const seleccionado = _editResidentes.find(r => Number(r.id_residente) === id_residente);
    const coincideSeleccionado = seleccionado && _findMatchingResident([seleccionado], nombre_destinatario);
    if (!coincideSeleccionado) {
      id_residente = Number(resMatch.id_residente);
    }
  }

  const btn = el('btn-guardar-edicion');
  btn.disabled = true;
  try {
    await fetchAPI('PATCH', `/api/encomiendas/${Number(id)}`, {
      id_departamento,
      id_residente,
      nombre_destinatario,
      tipo,
      tamano,
      observacion: observacion || null
    });
    closeDetalleModal();
    showSuccess('main-success', '✅ Encomienda actualizada correctamente.');
    await loadCounters();
    await buscarEncomiendas();
  } catch (err) {
    showError('detalle-alert', err.message || 'No se pudo actualizar la encomienda.');
  } finally {
    btn.disabled = false;
  }
}

document.addEventListener('click', e => {
  if (e.target.id === 'modal-entrega') closeModal();
  if (e.target.id === 'modal-detalle') closeDetalleModal();
});
