// ============================================================
// app.js — lógica compartida.
// Propósito: centraliza sesión, peticiones HTTP, escape de texto, validadores cliente y utilidades.
// Si se elimina: las vistas no podrían autenticar, llamar a la API ni mostrar estados comunes.
// ============================================================

/* ── Session ──────────────────────────────────────────────── */
function getSession() {
  try { return JSON.parse(localStorage.getItem('session') || 'null'); }
  catch { return null; }
}

function saveSession(data) {
  localStorage.setItem('session', JSON.stringify(data));
}

function clearSession() {
  localStorage.removeItem('session');
}

function requireSession(requiredRole) {
  const s = getSession();
  if (!s || !s.token) {
    window.location.href = 'index.html';
    return null;
  }
  if (requiredRole && s.rol !== requiredRole) {
    window.location.href = 'index.html';
    return null;
  }
  return s;
}

function logout() {
  fetchAPI('POST', '/api/logout').catch(() => {});
  clearSession();
  window.location.href = 'index.html';
}

/* ── Fetch helper ─────────────────────────────────────────── */
async function fetchAPI(method, path, body) {
  const s = getSession();
  const headers = { 'Content-Type': 'application/json' };
  if (s && s.token) headers['Authorization'] = 'Bearer ' + s.token;

  const opts = { method, headers };
  if (body !== undefined && method !== 'GET') opts.body = JSON.stringify(body);

  const res = await fetch(path, opts);

  let data;
  try { data = await res.json(); } catch { data = {}; }

  if (res.status === 401 && path !== '/api/login') {
    clearSession();
    window.location.href = 'index.html';
    throw new Error(data.error || 'Sesión expirada. Inicie sesión nuevamente.');
  }

  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

/* ── Date utils ───────────────────────────────────────────── */
function diasDesde(fechaStr) {
  if (!fechaStr) return 0;
  const diff = Date.now() - new Date(fechaStr).getTime();
  return Math.floor(diff / 86400000);
}

function formatDate(fechaStr) {
  if (!fechaStr) return '—';
  const d = new Date(fechaStr);
  return d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(fechaStr) {
  if (!fechaStr) return '—';
  return new Date(fechaStr).toLocaleDateString('es-CL');
}

/* ── DOM & UI helpers ─────────────────────────────────────── */
function el(id) { return document.getElementById(id); }

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function showError(containerId, msg) {
  const c = el(containerId);
  if (!c) return;
  c.textContent = msg;
  c.classList.add('show');
  setTimeout(() => c.classList.remove('show'), 5000);
}

function showSuccess(containerId, msg) {
  const c = el(containerId);
  if (!c) return;
  c.textContent = msg;
  c.className = 'alert alert-success show';
  setTimeout(() => { c.classList.remove('show'); c.className = 'alert alert-success'; }, 4000);
}

function statusBadge(estado) {
  const cls = estado === 'Entregada' ? 'badge-entregada' :
              estado === 'Rezagada'  ? 'badge-rezagada'  : 'badge-pendiente';
  return `<span class="badge-status ${cls}">${escapeHtml(estado)}</span>`;
}

function toggleSidebar() {
  const sidebar = document.querySelector('.app-sidebar');
  if (sidebar) sidebar.classList.toggle('open');
}

function closeSidebarOnMobile() {
  if (window.innerWidth <= 768) {
    document.querySelector('.app-sidebar')?.classList.remove('open');
  }
}

/* ── Validación cliente (Caja Negra) ──────────────────────── */
function validarNombrePersonaCliente(valor) {
  if (typeof valor !== 'string') return false;
  const texto = valor.trim();
  if (texto.length < 2 || texto.length > 80) return false;
  if (!/^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s'-]+$/.test(texto)) return false;

  const soloLetras = texto.match(/[A-Za-zÁÉÍÓÚáéíóúÑñÜü]/g) || [];
  if (soloLetras.length < 2) return false;
  if (/--|\'\'/.test(texto)) return false;

  const palabras = texto.split(/\s+/).filter(Boolean);
  let tienePalabraReal = false;
  for (const palabra of palabras) {
    if (/^[-']|[-']$/.test(palabra)) return false;
    const letrasPalabra = palabra.replace(/[-']/g, '');
    if (!letrasPalabra) return false;
    if (letrasPalabra.length >= 2) tienePalabraReal = true;
    if (/([A-Za-zÁÉÍÓÚáéíóúÑñÜü])\1{2,}/i.test(letrasPalabra)) return false;
    if (/([A-Za-zÁÉÍÓÚáéíóúÑñÜü]{2})\1{2,}/i.test(letrasPalabra)) return false;
    if (letrasPalabra.length >= 4 && !/[aáeéiíoóuúüy]/i.test(letrasPalabra)) return false;
    if (/[bcdfghjklmnpqrstvwxzñ]{5,}/i.test(letrasPalabra)) return false;
  }
  return tienePalabraReal;
}

function rutValidoCliente(rut) {
  const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
  if (!/^\d{8}[0-9K]$/.test(limpio)) return false;
  const cuerpo = limpio.slice(0, -1);
  let factor = 2;
  let suma = 0;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const esperado = 11 - (suma % 11);
  const dv = esperado === 11 ? '0' : esperado === 10 ? 'K' : String(esperado);
  return dv === limpio.slice(-1);
}

function renderDeptoSelect(sel, deptos, { valueField = 'id_departamento', allowValue = null, placeholder = '— Seleccione —' } = {}) {
  if (!sel) return;
  sel.innerHTML = `<option value="">${placeholder}</option>`;
  deptos.forEach(d => {
    const o = document.createElement('option');
    const val = d[valueField];
    const piso = d.piso ?? Math.floor(Number(d.numero) / 100);
    o.value = val;
    o.dataset.piso = piso;
    const esPropio = allowValue !== null && String(val) === String(allowValue);
    if (d.disponible || esPropio) {
      o.textContent = `Depto ${d.numero} (Piso ${piso}) — ${d.disponible ? 'Disponible' : 'Actual'}`;
    } else {
      o.textContent = `Depto ${d.numero} (Piso ${piso}) — No disponible (${d.ocupado_tipo || 'ocupado'})`;
      o.disabled = true;
    }
    sel.appendChild(o);
  });
}
