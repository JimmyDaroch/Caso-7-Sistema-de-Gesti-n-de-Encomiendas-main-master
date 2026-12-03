// ============================================================
// admin.js — Vista del Administrador.
// Propósito: controla dashboard, rezagadas, residentes, turnos, configuración, auditoría y levantamiento.
// Si se elimina: admin.html conservaría la estructura visual, pero no cargaría ni modificaría datos.
// ============================================================

let session = null;
let _deptosMap = {}; // id -> numero
let _deptosList = [];
let _dashData = null;

/* ── Init ─────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  session = requireSession('Administrador');
  if (!session) return;

  el('hdr-name').textContent = session.nombre;

  await loadDepartamentosAdmin();
  showSection('dashboard');

  el('form-residente').addEventListener('submit', agregarResidente);
  el('form-editar-residente').addEventListener('submit', guardarEdicionResidente);
});

/* ── Section navigation ───────────────────────────────────── */
const SECTIONS = ['dashboard', 'rezagadas', 'residentes', 'turnos', 'configuracion', 'auditoria', 'levantamiento'];

function showSection(name) {
  SECTIONS.forEach(s => {
    el(`section-${s}`).style.display = s === name ? '' : 'none';
    el(`nav-${s}`)?.classList.toggle('active', s === name);
  });
  closeSidebarOnMobile();
  switch (name) {
    case 'dashboard':     loadDashboard();     break;
    case 'rezagadas':     loadRezagadas();     break;
    case 'residentes':    loadResidentes();    break;
    case 'turnos':        loadTurnos();        break;
    case 'configuracion': loadConfiguracion(); break;
    case 'auditoria':     loadAuditoria();     break;
    case 'levantamiento': loadLevantamiento(); break;
  }
}

/* ── Departamentos (admin) ────────────────────────────────── */
async function loadDepartamentosAdmin() {
  try {
    const deptos = await fetchAPI('GET', '/api/departamentos');
    _deptosList = deptos;
    _deptosMap = {};
    deptos.forEach(d => { _deptosMap[d.id_departamento] = d.numero; });

    renderDeptoSelect(el('res-depto'), deptos, { valueField: 'id_departamento', placeholder: '— Seleccione —' });
    renderDeptoSelect(el('edit-res-depto'), deptos, { valueField: 'id_departamento', placeholder: '— Seleccione —' });
  } catch (e) {
    console.warn('deptos load fail', e);
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 1 — DASHBOARD
══════════════════════════════════════════════════════════ */
async function loadDashboard() {
  const desde = el('dash-desde').value;
  const hasta = el('dash-hasta').value;
  if (desde && hasta && desde > hasta) {
    showError('main-alert', 'La fecha "Desde" no puede ser posterior a "Hasta".');
    return;
  }

  const qs = new URLSearchParams();
  if (desde) qs.set('desde', desde);
  if (hasta) qs.set('hasta', hasta);
  const url = qs.toString() ? `/api/dashboard?${qs.toString()}` : '/api/dashboard';

  try {
    _dashData = await fetchAPI('GET', url);
    el('d-recibidas').textContent  = _dashData.total_recibidas  ?? 0;
    el('d-pendientes').textContent = _dashData.total_pendientes ?? 0;
    el('d-entregadas').textContent = _dashData.total_entregadas ?? 0;
    el('d-rezagadas').textContent  = _dashData.total_rezagadas  ?? 0;

    renderDeptoGrid(_dashData.por_departamento || []);
  } catch (err) {
    showError('main-alert', 'Error al cargar dashboard: ' + (err.message || 'Error inesperado'));
  }
}

/* ── Depto Grid ───────────────────────────────────────────── */
function renderDeptoGrid(porDepto) {
  const grid      = el('depto-grid');
  const colLabels = el('col-labels');
  const rowLabels = el('row-labels');

  if (!grid) return;

  const lookup = {};
  porDepto.forEach(d => { lookup[d.numero_depto] = d; });

  colLabels.innerHTML = Array.from({ length: 10 }, (_, i) => `<span style="text-align:center;flex:1">${String(i + 1).padStart(2, '0')}</span>`).join('');
  rowLabels.innerHTML = Array.from({ length: 12 }, (_, i) => i + 1).map(p => `<span style="flex:1;display:flex;align-items:center">P${p}</span>`).join('');

  grid.innerHTML = '';

  for (let piso = 12; piso >= 1; piso--) {
    for (let col = 1; col <= 10; col++) {
      const numero = piso * 100 + col;
      const info   = lookup[numero];
      let cls      = 'depto-normal';
      if (info) {
        if (info.rezagadas > 0) cls = 'depto-rezagado';
        else if (info.pendientes > 0) cls = 'depto-pendiente';
      }
      const cell = document.createElement('div');
      cell.className = `depto-cell ${cls}`;
      cell.textContent = numero;
      cell.title = info
        ? `Depto ${numero} — Pendientes: ${info.pendientes}, Rezagadas: ${info.rezagadas}`
        : `Depto ${numero} — Sin encomiendas`;
      cell.addEventListener('click', () => openDeptoModal(numero));
      grid.appendChild(cell);
    }
  }
}

/* ── Depto modal ──────────────────────────────────────────── */
async function openDeptoModal(numero) {
  el('modal-depto-title').textContent = `Departamento ${numero}`;
  el('modal-depto-body').innerHTML = '<tr><td colspan="4" class="empty-state">Cargando…</td></tr>';
  el('modal-depto').classList.add('open');

  try {
    const list = await fetchAPI('GET', `/api/encomiendas?departamento=${encodeURIComponent(numero)}`);
    if (!list || list.length === 0) {
      el('modal-depto-body').innerHTML = '<tr><td colspan="4" class="empty-state">Sin encomiendas</td></tr>';
      return;
    }
    el('modal-depto-body').innerHTML = list.map(e => `
      <tr class="${e.estado === 'Rezagada' ? 'rezagada-row' : ''}">
        <td>${escapeHtml(e.nombre_destinatario)}</td>
        <td>${escapeHtml(e.tipo)}</td>
        <td>${statusBadge(e.estado)}</td>
        <td>${escapeHtml(formatDateShort(e.fecha_recepcion))}</td>
      </tr>`).join('');
  } catch (err) {
    el('modal-depto-body').innerHTML = `<tr><td colspan="4" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

function closeDeptoModal() {
  el('modal-depto').classList.remove('open');
}
document.addEventListener('click', e => {
  if (e.target.id === 'modal-depto') closeDeptoModal();
});

/* ══════════════════════════════════════════════════════════
   SECCIÓN 2 — REZAGADAS
══════════════════════════════════════════════════════════ */
async function loadRezagadas() {
  const tbody = el('tbody-rezagadas');
  tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Cargando…</td></tr>';

  try {
    const list = await fetchAPI('GET', '/api/rezagadas');
    el('rez-count').textContent = `${list.length} total`;

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state"><div class="icon">✅</div>No hay encomiendas rezagadas</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(e => `
      <tr class="rezagada-row">
        <td><strong>${escapeHtml(e.numero_departamento || e.id_departamento)}</strong></td>
        <td>${escapeHtml(e.nombre_destinatario)}</td>
        <td style="font-weight:700">${Number(e.dias_sin_retiro ?? diasDesde(e.fecha_recepcion))}</td>
        <td>${escapeHtml(formatDateShort(e.fecha_recepcion))}</td>
        <td>${escapeHtml(e.nombre_residente || '—')}</td>
        <td>${escapeHtml(e.telefono || '—')}</td>
        <td>${escapeHtml(e.observacion || '—')}</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 3 — RESIDENTES Y SOLICITUDES
══════════════════════════════════════════════════════════ */
function limpiarFiltrosResidentes() {
  el('filtro-res-nombre').value = '';
  el('filtro-res-rut').value = '';
  el('filtro-res-piso').value = '';
  el('filtro-res-estado').value = '';
  loadResidentes();
}

async function loadResidentes() {
  const tbody = el('tbody-residentes');
  tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Cargando…</td></tr>';

  const qs = new URLSearchParams();
  const nombre = el('filtro-res-nombre')?.value.trim();
  const rut = el('filtro-res-rut')?.value.trim();
  const piso = el('filtro-res-piso')?.value.trim();
  const estado = el('filtro-res-estado')?.value;
  if (nombre) qs.set('nombre', nombre);
  if (rut) qs.set('rut', rut);
  if (piso) qs.set('piso', piso);
  if (estado) qs.set('estado', estado);
  const url = qs.toString() ? `/api/residentes?${qs.toString()}` : '/api/residentes';

  try {
    const list = await fetchAPI('GET', url);
    window._residentes = list;
    await loadSolicitudes();
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Sin residentes para los filtros aplicados</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(r => {
      const resId = Number(r.id_residente);
      const activa = r.estado_cuenta === 'Activa';
      const nextEstado = activa ? 'Inactiva' : 'Activa';
      return `
        <tr>
          <td>${escapeHtml(`${r.nombre || ''} ${r.apellidos || ''}`.trim())}</td>
          <td>${escapeHtml(_deptosMap[r.id_departamento] || r.numero_departamento || r.id_departamento)}</td>
          <td>${escapeHtml(r.tipo_residente || 'propietario')}</td>
          <td>${escapeHtml(r.telefono || '—')}</td>
          <td>${escapeHtml(r.correo || '—')}</td>
          <td><span class="badge-status badge-pendiente">${escapeHtml(r.medio_preferido || '—')}</span></td>
          <td><span class="badge-status ${activa ? 'badge-entregada' : 'badge-rezagada'}">${escapeHtml(r.estado_cuenta || 'Inactiva')}</span></td>
          <td>
            <button class="btn btn-outline btn-sm" type="button" onclick="editarResidente(${resId})">Editar</button>
            <button class="btn ${activa ? 'btn-danger' : 'btn-admin'} btn-sm" type="button" onclick="alternarEstadoResidente(${resId}, '${nextEstado}')">${activa ? 'Desactivar' : 'Activar'}</button>
          </td>
        </tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

function _validarDatosResidente({ nombre, apellidos, id_departamento, rut, telefono, correo, usuario, password, exigirCredencialesPar = false }) {
  if (!validarNombrePersonaCliente(nombre)) {
    return 'El nombre del residente no es válido (solo letras latinas reales, 2..80 caracteres).';
  }
  if (apellidos && !validarNombrePersonaCliente(apellidos)) {
    return 'Los apellidos ingresados no son válidos (solo letras latinas reales, 2..80 caracteres).';
  }
  if (!Number.isInteger(id_departamento) || id_departamento < 1) {
    return 'Debe seleccionar un departamento válido.';
  }
  if (rut && !rutValidoCliente(rut)) {
    return 'El RUT chileno ingresado no es válido.';
  }
  if (telefono && !/^\+?569\d{8}$/.test(telefono.replace(/[\s-]/g, ''))) {
    return 'El teléfono debe tener formato chileno (+569XXXXXXXX).';
  }
  if (correo && (correo.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo))) {
    return 'El correo electrónico ingresado no es válido.';
  }
  if (exigirCredencialesPar) {
    const pwdTrim = String(password || '').trim();
    if ((usuario && !pwdTrim) || (!usuario && pwdTrim)) {
      return 'Debe ingresar usuario y contraseña juntos para crear cuenta de acceso.';
    }
    if (usuario && !/^[A-Za-z0-9._-]{3,40}$/.test(usuario)) {
      return 'El usuario debe tener entre 3 y 40 caracteres alfanuméricos, ".", "_" o "-".';
    }
    if (pwdTrim && (pwdTrim.length < 8 || pwdTrim.length > 12)) {
      return 'La contraseña debe tener entre 8 y 12 caracteres.';
    }
  }
  return null;
}

function editarResidente(id) {
  const residente = (window._residentes || []).find(r => Number(r.id_residente) === Number(id));
  if (!residente) return showError('main-alert', 'No se encontró el residente seleccionado.');
  el('edit-res-alert')?.classList.remove('show');
  el('edit-residente-id').value = residente.id_residente;
  el('edit-res-nombre').value = residente.nombre || '';
  el('edit-res-apellidos').value = residente.apellidos || '';
  el('edit-res-rut').value = residente.rut || '';
  renderDeptoSelect(el('edit-res-depto'), _deptosList, {
    valueField: 'id_departamento',
    allowValue: residente.id_departamento,
    placeholder: '— Seleccione —'
  });
  el('edit-res-depto').value = residente.id_departamento || '';
  el('edit-res-tipo').value = residente.tipo_residente || 'propietario';
  el('edit-res-tel').value = residente.telefono || '';
  el('edit-res-correo').value = residente.correo || '';
  el('edit-res-medio').value = residente.medio_preferido || 'mensaje';
  el('modal-residente').classList.add('open');
}

function closeResidenteModal() {
  el('modal-residente').classList.remove('open');
}

async function guardarEdicionResidente(e) {
  e.preventDefault();
  el('edit-res-alert')?.classList.remove('show');
  const id = el('edit-residente-id').value;
  const body = {
    nombre: el('edit-res-nombre').value.trim(),
    apellidos: el('edit-res-apellidos').value.trim(),
    rut: el('edit-res-rut').value.trim(),
    id_departamento: parseInt(el('edit-res-depto').value, 10),
    tipo_residente: el('edit-res-tipo').value,
    telefono: el('edit-res-tel').value.trim(),
    correo: el('edit-res-correo').value.trim(),
    medio_preferido: el('edit-res-medio').value
  };

  const errMsg = _validarDatosResidente(body);
  if (errMsg) return showError('edit-res-alert', errMsg);

  const btn = el('btn-guardar-residente') || e.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await fetchAPI('PATCH', `/api/residentes/${Number(id)}`, body);
    closeResidenteModal();
    showSuccess('main-success', '✅ Datos del residente actualizados.');
    await Promise.all([loadDepartamentosAdmin(), loadResidentes()]);
  } catch (err) {
    showError('edit-res-alert', err.message || 'No se pudieron actualizar los datos del residente.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function alternarEstadoResidente(id, estado) {
  const accion = estado === 'Activa' ? 'activar' : 'desactivar';
  if (!confirm(`¿Desea ${accion} la cuenta de este residente?`)) return;
  try {
    await fetchAPI('PATCH', `/api/residentes/${Number(id)}/estado`, { estado });
    showSuccess('main-success', `✅ Cuenta ${estado === 'Activa' ? 'activada' : 'desactivada'}.`);
    await Promise.all([loadDepartamentosAdmin(), loadResidentes()]);
  } catch (err) {
    showError('main-alert', err.message);
  }
}

document.addEventListener('click', e => {
  if (e.target.id === 'modal-residente') closeResidenteModal();
});

async function agregarResidente(e) {
  e.preventDefault();
  const nombre = el('res-nombre').value.trim();
  const id_departamento = parseInt(el('res-depto').value, 10);
  const tipo_residente = el('res-tipo').value;
  const telefono = el('res-tel').value.trim();
  const correo = el('res-correo').value.trim();
  const medio_preferido = el('res-medio').value;
  const apellidos = el('res-apellidos').value.trim();
  const rut = el('res-rut').value.trim();
  const usuario = el('res-usuario').value.trim();
  const password = el('res-password').value;

  const errMsg = _validarDatosResidente({
    nombre,
    apellidos,
    id_departamento,
    rut,
    telefono,
    correo,
    usuario,
    password,
    exigirCredencialesPar: true
  });
  if (errMsg) {
    showError('main-alert', errMsg);
    return;
  }

  const btn = e.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await fetchAPI('POST', '/api/residentes', {
      nombre,
      apellidos,
      rut,
      usuario,
      password: password.trim(),
      id_departamento,
      tipo_residente,
      telefono,
      correo,
      medio_preferido
    });
    const conCuenta = Boolean(usuario && password.trim());
    showSuccess(
      'main-success',
      conCuenta
        ? '✅ Residente creado con cuenta de acceso en estado Inactiva. Actívelo desde la tabla para permitir su ingreso.'
        : '✅ Residente agregado correctamente.'
    );
    el('form-residente').reset();
    el('res-depto').value = '';
    await Promise.all([loadDepartamentosAdmin(), loadResidentes()]);
  } catch (err) {
    showError('main-alert', err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function loadSolicitudes() {
  const tbody = el('tbody-solicitudes');
  if (!tbody) return;
  try {
    const list = await fetchAPI('GET', '/api/solicitudes-registro');
    const pendientes = list.filter(s => s.estado === 'Pendiente');
    tbody.innerHTML = pendientes.length
      ? pendientes.map(s => {
          const solId = Number(s.id_solicitud);
          return `
            <tr>
              <td>${escapeHtml(formatDate(s.fecha_registro))}</td>
              <td>${escapeHtml(`${s.nombres || ''} ${s.apellidos || ''}`.trim())}</td>
              <td>${escapeHtml(s.rut)}</td>
              <td>${escapeHtml(s.numero_departamento)}</td>
              <td>${escapeHtml(s.usuario_login)}</td>
              <td>
                <button class="btn btn-admin btn-sm" type="button" onclick="aprobarSolicitud(${solId})">Aprobar</button>
                <button class="btn btn-outline btn-sm" type="button" onclick="rechazarSolicitud(${solId})">Rechazar</button>
              </td>
            </tr>`;
        }).join('')
      : '<tr><td colspan="6" class="empty-state">No hay solicitudes pendientes</td></tr>';
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function aprobarSolicitud(id) {
  try {
    await fetchAPI('PATCH', `/api/solicitudes-registro/${Number(id)}/aprobar`);
    showSuccess('main-success', 'Solicitud aprobada y cuenta activada.');
    await Promise.all([loadDepartamentosAdmin(), loadResidentes()]);
  } catch (e) {
    showError('main-alert', e.message);
  }
}

async function rechazarSolicitud(id) {
  const motivo = prompt('Motivo del rechazo (opcional):');
  if (motivo === null) return;
  try {
    await fetchAPI('PATCH', `/api/solicitudes-registro/${Number(id)}/rechazar`, {
      motivo: motivo.trim() || 'No indicado'
    });
    showSuccess('main-success', 'Solicitud rechazada.');
    await loadSolicitudes();
  } catch (e) {
    showError('main-alert', e.message);
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 4 — TURNOS
══════════════════════════════════════════════════════════ */
async function loadTurnos() {
  const tbody = el('tbody-turnos');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Cargando…</td></tr>';
  try {
    const list = await fetchAPI('GET', '/api/turnos');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Sin turnos registrados</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(t => `
      <tr>
        <td>${escapeHtml(t.nombre_usuario || `Usuario #${t.id_usuario}`)}</td>
        <td><span class="badge-status badge-pendiente">${escapeHtml(t.tipo_turno)}</span></td>
        <td>${escapeHtml(formatDate(t.fecha_apertura))}</td>
        <td>${t.fecha_cierre ? escapeHtml(formatDate(t.fecha_cierre)) : '<span class="badge-status badge-entregada">En curso</span>'}</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 5 — CONFIGURACIÓN
══════════════════════════════════════════════════════════ */
async function loadConfiguracion() {
  try {
    const data = await fetchAPI('GET', '/api/configuracion/plazo_rezago');
    el('inp-plazo').value = data.valor ?? data.plazo_rezago_dias ?? 5;
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo cargar la configuración.');
  }
}

async function guardarPlazo() {
  const raw = el('inp-plazo').value;
  const valor = Number(raw);
  if (!Number.isInteger(valor) || valor < 1 || valor > 90) {
    showError('main-alert', 'Ingrese un plazo entero válido entre 1 y 90 días.');
    return;
  }
  try {
    await fetchAPI('PUT', '/api/configuracion/plazo_rezago', { valor });
    const s = el('cfg-success');
    s.textContent = '✅ Configuración guardada.';
    s.className   = 'alert alert-success show';
    setTimeout(() => s.classList.remove('show'), 3000);
  } catch (err) {
    showError('main-alert', err.message);
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 6 — AUDITORÍA
══════════════════════════════════════════════════════════ */
async function loadAuditoria() {
  const tbody = el('tbody-auditoria');
  tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Cargando…</td></tr>';
  try {
    const list = await fetchAPI('GET', '/api/auditoria');
    const slice = list.slice(0, 50);
    if (!slice.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Sin registros de auditoría</td></tr>';
      return;
    }
    tbody.innerHTML = slice.map(a => `
      <tr>
        <td>${escapeHtml(formatDate(a.fecha))}</td>
        <td>${escapeHtml(a.nombre_usuario || a.id_usuario || '—')}</td>
        <td><code style="background:#f1f5f9;padding:.1rem .3rem;border-radius:4px">${escapeHtml(a.accion)}</code></td>
        <td>${escapeHtml(a.id_turno ?? '—')}</td>
        <td><small>${escapeHtml(a.detalle || '—')}</small></td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

/* ══════════════════════════════════════════════════════════
   SECCIÓN 7 — LEVANTAMIENTO
══════════════════════════════════════════════════════════ */
async function loadLevantamiento() {
  try {
    const data = await fetchAPI('GET', '/api/levantamiento');

    _renderQA('tbl-lev-conserjes', data.entrevistas_conserjes?.preguntas_respuestas || data.entrevista_conserjes || []);
    _renderQA('tbl-lev-admin', data.entrevistas_administracion?.preguntas_respuestas || data.entrevista_administracion || []);
    _renderEncuesta(data.encuesta_residentes || {});
    _renderObservacion(data.observacion_directa || {});
    _renderAnalisis(data.analisis_requerimientos?.requerimientos || data.analisis_requerimientos || []);
  } catch (err) {
    showError('main-alert', 'Error al cargar levantamiento: ' + (err.message || 'Error inesperado'));
  }
}

function _renderQA(tableId, rows) {
  const tbody = document.querySelector(`#${tableId} tbody`);
  if (!tbody) return;
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="2" class="empty-state">Sin datos</td></tr>'; return; }
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td style="font-weight:600;width:40%">${escapeHtml(r.pregunta)}</td>
      <td>${escapeHtml(r.respuesta)}</td>
    </tr>`).join('');
}

function _renderEncuesta(encuesta) {
  const c = el('encuesta-container');
  if (!c) return;

  let preguntas = [];
  if (Array.isArray(encuesta)) {
    preguntas = encuesta;
  } else if (encuesta && encuesta.resultados) {
    const labels = {
      medio_preferido_notificacion: '¿Por qué medio prefiere recibir el aviso de una encomienda?',
      problemas_por_falta_de_aviso: '¿Ha tenido problemas por falta de aviso de una encomienda?',
      quiere_ver_estado_online: '¿Le gustaría consultar el estado de su encomienda en línea?',
      satisfaccion_actual: '¿Cómo califica el servicio actual de gestión de encomiendas?'
    };
    preguntas = Object.entries(encuesta.resultados).map(([key, optsObj]) => ({
      pregunta: labels[key] || key.replace(/_/g, ' '),
      opciones: Object.entries(optsObj).map(([opt, val]) => ({
        opcion: `${opt} (${val.n ?? 0} resp.)`,
        porcentaje: Number(val.porcentaje ?? 0)
      }))
    }));
  }

  if (!preguntas.length) { c.innerHTML = '<p class="empty-state">Sin datos</p>'; return; }

  const headerHtml = encuesta.descripcion
    ? `<p class="text-muted mb-2">${escapeHtml(encuesta.descripcion)}</p>`
    : '';

  const cardsHtml = preguntas.map(p => {
    const opts = p.opciones || [];
    const bars = opts.map(o => {
      const pct = Math.max(0, Math.min(100, Number(o.porcentaje) || 0));
      return `
        <div class="progress-item">
          <label>${escapeHtml(o.opcion)}</label>
          <div class="progress-bar-wrap">
            <div class="progress-bar-bg">
              <div class="progress-bar" style="width:${pct}%"></div>
            </div>
            <span class="progress-pct">${pct}%</span>
          </div>
        </div>`;
    }).join('');
    return `<div class="card mb-2">
      <div class="card-title mb-2" style="font-weight:700">${escapeHtml(p.pregunta)}</div>
      ${bars}
    </div>`;
  }).join('');

  const comentarios = encuesta.comentarios_destacados?.length
    ? `<div class="card mb-2">
        <div class="card-title mb-2" style="font-weight:700">Comentarios destacados (n=${Number(encuesta.n || 12)})</div>
        <ul style="list-style:disc;padding-left:1.25rem;display:grid;gap:.4rem">
          ${encuesta.comentarios_destacados.map(cm => `<li>${escapeHtml(cm)}</li>`).join('')}
        </ul>
      </div>`
    : '';

  c.innerHTML = headerHtml + cardsHtml + comentarios;
}

function _renderObservacion(obs) {
  const tbody = document.querySelector('#tbl-lev-obs tbody');
  if (!tbody) return;

  let rows = [];
  if (Array.isArray(obs)) {
    rows = obs;
  } else if (obs && obs.tiempos_promedio_minutos) {
    const actLabels = {
      recepcion_paquete: 'Recepción de paquete y registro en cuaderno',
      busqueda_paquete_entrega: 'Búsqueda de paquete para entrega',
      aviso_residente: 'Aviso al residente (llamada / mensaje)',
      entrega_residente: 'Entrega y registro de retiro',
      consulta_estado_paquete: 'Consulta de estado de paquete'
    };
    const obsList = obs.observaciones || [];
    rows = Object.entries(obs.tiempos_promedio_minutos).map(([k, min], idx) => ({
      actividad: actLabels[k] || k.replace(/_/g, ' '),
      tiempo_promedio: `${min} min`,
      observacion: obsList[idx] || 'Cronometrado en conserjería'
    }));
  }

  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="3" class="empty-state">Sin datos</td></tr>'; return; }
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td style="font-weight:600">${escapeHtml(r.actividad)}</td>
      <td>${escapeHtml(r.tiempo_promedio)}</td>
      <td>${escapeHtml(r.observacion)}</td>
    </tr>`).join('');
}

function _renderAnalisis(rows) {
  const tbody = document.querySelector('#tbl-lev-analisis tbody');
  if (!tbody) return;
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="3" class="empty-state">Sin datos</td></tr>'; return; }
  tbody.innerHTML = rows.map(r => {
    const reqText = r.requerimiento || `${r.id}: ${r.nombre}`;
    const conText = r.conexion
      ? escapeHtml(r.conexion)
      : `${escapeHtml(r.descripcion)}${r.patron ? `<br><small class="text-muted"><strong>Patrón:</strong> ${escapeHtml(r.patron)}</small>` : ''}`;
    return `
      <tr>
        <td>${escapeHtml(r.hallazgo)}</td>
        <td style="font-weight:600">${escapeHtml(reqText)}</td>
        <td>${conText}</td>
      </tr>`;
  }).join('');
}

/* ── Tab switcher ─────────────────────────────────────────── */
function switchTab(name, btn) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  el(`tab-${name}`)?.classList.add('active');
  btn.classList.add('active');
}
