/**
 * Lógica del portal de residente: datos propios, notificaciones y mensajería.
 * Si se elimina: el residente solo vería el HTML, sin cargar información ni enviar mensajes.
 */
let residentSession = null;

document.addEventListener('DOMContentLoaded', async () => {
  residentSession = requireSession('Residente');
  if (!residentSession) return;
  el('hdr-name').textContent = residentSession.nombre;
  await Promise.all([loadEncomiendas(), loadPerfil(), loadNotificaciones(), loadConversaciones({ marcarLeidos: false })]);
  el('form-mensaje').addEventListener('submit', sendMessage);
});

function showSection(name) {
  ['resumen', 'notificaciones', 'mensajes', 'perfil'].forEach(section => {
    el(`section-${section}`).style.display = section === name ? '' : 'none';
    el(`nav-${section}`)?.classList.toggle('active', section === name);
  });
  closeSidebarOnMobile();
  if (name === 'notificaciones') loadNotificaciones();
  if (name === 'mensajes') loadConversaciones({ marcarLeidos: true });
}

async function loadEncomiendas() {
  const tbody = el('tbody-encomiendas');
  try {
    const list = await fetchAPI('GET', '/api/residente/encomiendas');
    const select = el('msg-encomienda');
    select.innerHTML = '<option value="">Consulta general</option>';
    list.forEach(e => {
      const option = document.createElement('option');
      option.value = e.id_encomienda;
      option.textContent = `#${e.id_encomienda} — ${e.tipo} — ${e.estado}`;
      select.appendChild(option);
    });
    tbody.innerHTML = list.length
      ? list.map(e => `
          <tr>
            <td>${escapeHtml(formatDate(e.fecha_recepcion))}</td>
            <td>${escapeHtml(e.tipo)} (${escapeHtml(e.tamano)})</td>
            <td>${escapeHtml(e.departamento)}</td>
            <td>${statusBadge(e.estado)}</td>
            <td>${escapeHtml(e.nombre_conserje || '—')}</td>
            <td>${escapeHtml(e.observacion || '—')}</td>
          </tr>`).join('')
      : '<tr><td colspan="6" class="empty-state">No tienes encomiendas registradas</td></tr>';
  } catch (err) {
    showError('main-alert', err.message || 'No se pudieron cargar tus encomiendas.');
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state text-danger">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function loadPerfil() {
  const box = el('perfil-data');
  try {
    const p = await fetchAPI('GET', '/api/residente/me');
    box.innerHTML = `
      <p><strong>Nombre:</strong> ${escapeHtml(p.nombre)} ${escapeHtml(p.apellidos || '')}</p>
      <p><strong>Departamento:</strong> ${escapeHtml(p.departamento)} (piso ${escapeHtml(p.piso)})</p>
      <p><strong>Tipo de residente:</strong> ${escapeHtml(p.tipo_residente || 'propietario')}</p>
      <p><strong>RUT:</strong> ${escapeHtml(p.rut || '—')}</p>
      <p><strong>Teléfono:</strong> ${escapeHtml(p.telefono || '—')}</p>
      <p><strong>Correo:</strong> ${escapeHtml(p.correo || '—')}</p>
      <p><strong>Medio preferido:</strong> ${escapeHtml(p.medio_preferido)}</p>`;
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo cargar tu perfil.');
    box.innerHTML = `<div class="text-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function loadNotificaciones() {
  const box = el('notificaciones-list');
  try {
    const list = await fetchAPI('GET', '/api/residente/notificaciones');
    box.innerHTML = list.length
      ? list.map(n => `
          <div class="card">
            <div class="card-header">
              <strong>${n.leida ? 'Leída' : 'Nueva'} — ${escapeHtml(formatDate(n.fecha))}</strong>
              ${n.leida ? '' : `<button class="btn btn-admin btn-sm" type="button" onclick="markRead(${Number(n.id_notificacion)})">Marcar como leída</button>`}
            </div>
            <p>${escapeHtml(n.contenido || 'Notificación de encomienda')}</p>
            <small>Resultado: ${escapeHtml(n.resultado)} | Medio: ${escapeHtml(n.medio)}</small>
          </div>`).join('')
      : '<div class="empty-state">No tienes notificaciones</div>';
  } catch (err) {
    showError('main-alert', err.message || 'No se pudieron cargar las notificaciones.');
    box.innerHTML = `<div class="empty-state text-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function markRead(id) {
  try {
    await fetchAPI('PATCH', `/api/residente/notificaciones/${Number(id)}/leer`);
    await loadNotificaciones();
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo marcar la notificación como leída.');
  }
}

async function loadConversaciones({ marcarLeidos = false } = {}) {
  const container = el('conversaciones-list');
  try {
    const list = await fetchAPI('GET', '/api/conversaciones');
    if (!list.length) {
      container.innerHTML = '<div class="empty-state">Aún no hay conversaciones</div>';
      return;
    }
    const blocks = [];
    for (const c of list) {
      const convId = Number(c.id_conversacion);
      const messages = await fetchAPI('GET', `/api/conversaciones/${convId}/mensajes`);
      if (marcarLeidos === true) {
        await fetchAPI('PATCH', `/api/conversaciones/${convId}/leer`).catch(() => {});
      }

      blocks.push(`
        <div class="card">
          <div class="card-header"><strong>Conversación #${convId}</strong></div>
          ${messages.map(m => `
            <p style="margin-bottom:.5rem">
              <strong>${escapeHtml(m.nombre_remitente)}:</strong> ${escapeHtml(m.contenido)}<br>
              <small class="text-muted">${escapeHtml(formatDate(m.fecha))}</small>
            </p>`).join('')}
          <form onsubmit="replyMessage(event, ${convId})" novalidate>
            <div class="d-flex gap-1">
              <input class="form-control" name="contenido" maxlength="1000" required placeholder="Responder…" />
              <button class="btn btn-admin btn-sm" type="submit">Enviar</button>
            </div>
          </form>
        </div>`);
    }
    container.innerHTML = blocks.join('');
  } catch (err) {
    showError('main-alert', err.message || 'No se pudieron cargar las conversaciones.');
    container.innerHTML = `<div class="empty-state text-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function sendMessage(event) {
  event.preventDefault();
  const contenido = el('msg-contenido').value.trim();
  if (!contenido) {
    showError('main-alert', 'Escriba un mensaje antes de enviar.');
    return;
  }
  const id_encomienda = el('msg-encomienda').value || null;
  const btn = el('btn-enviar-mensaje');
  btn.disabled = true;

  try {
    await fetchAPI('POST', '/api/conversaciones', {
      contenido,
      id_encomienda: id_encomienda ? Number(id_encomienda) : null
    });
    event.target.reset();
    showSuccess('main-success', 'Mensaje enviado a conserjería.');
    await loadConversaciones({ marcarLeidos: true });
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo enviar el mensaje.');
  } finally {
    btn.disabled = false;
  }
}

async function replyMessage(event, id) {
  event.preventDefault();
  const form = event.target;
  const input = form.querySelector('input[name="contenido"]');
  const btn = form.querySelector('button[type="submit"]');
  const contenido = (input?.value || '').trim();
  if (!contenido) {
    showError('main-alert', 'Escriba un mensaje antes de responder.');
    return;
  }

  btn.disabled = true;
  try {
    await fetchAPI('POST', `/api/conversaciones/${Number(id)}/mensajes`, { contenido });
    form.reset();
    await loadConversaciones({ marcarLeidos: true });
  } catch (err) {
    showError('main-alert', err.message || 'No se pudo enviar la respuesta.');
  } finally {
    btn.disabled = false;
  }
}
