// backend/utils/validators.js
// Propósito: centraliza validaciones de entrada (Caja Negra), catálogos y cálculo de estado/rezago.
// Si se elimina: las rutas quedarían sin validación estricta ni regla unificada de rezago.

const TIPOS_ENCOMIENDA = ['Carta', 'Documento', 'Paquete', 'Encomienda'];
const TAMANOS_ENCOMIENDA = ['Pequeño', 'Mediano', 'Grande'];
const MEDIOS_VALIDOS = ['mensaje', 'llamada', 'correo', 'WhatsApp'];
const TIPOS_RESIDENTE = ['propietario', 'arrendatario'];
const TIPOS_TURNO = ['Mañana', 'Tarde', 'Noche'];

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }
  return null;
}

function normalizarRut(rut) {
  return String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
}

function calcularDvRut(cuerpo) {
  const digits = String(cuerpo || '');
  let factor = 2;
  let suma = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    suma += Number(digits[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const esperado = 11 - (suma % 11);
  return esperado === 11 ? '0' : esperado === 10 ? 'K' : String(esperado);
}

function rutValido(rut) {
  const limpio = normalizarRut(rut);
  if (!/^\d{8}[0-9K]$/.test(limpio)) return false;
  return calcularDvRut(limpio.slice(0, -1)) === limpio.slice(-1);
}

function validarNombrePersona(valor) {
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

function validarTelefonoChileno(tel) {
  if (typeof tel !== 'string') return false;
  const compacto = tel.trim().replace(/[\s-]/g, '');
  return /^\+?569\d{8}$/.test(compacto);
}

function validarCorreo(correo) {
  if (typeof correo !== 'string') return false;
  const limpio = correo.trim();
  if (limpio.length === 0 || limpio.length > 120) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(limpio);
}

function validarFechaISO(str) {
  if (typeof str !== 'string') return false;
  const limpio = str.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limpio)) return false;
  const [y, m, d] = limpio.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function escapeLike(str) {
  return String(str ?? '').replace(/[\\%_]/g, '\\$&');
}

function getPlazoRezago(db) {
  const cfg = db.prepare("SELECT valor FROM CONFIGURACION WHERE clave = 'plazo_rezago_dias'").get();
  const num = cfg ? parsePositiveInt(cfg.valor) : null;
  return num || 5;
}

function calcularDiasSinRetiro(fechaRecepcion) {
  const ms = Date.now() - new Date(fechaRecepcion).getTime();
  if (Number.isNaN(ms) || ms < 0) return 0;
  return Math.floor(ms / (1000 * 3600 * 24));
}

function calcularEstadoReal(encomienda, plazo) {
  if (encomienda.estado !== 'Pendiente') return encomienda.estado;
  const diasSinRetiro = calcularDiasSinRetiro(encomienda.fecha_recepcion);
  return diasSinRetiro > plazo ? 'Rezagada' : 'Pendiente';
}

function getDepartamentosDisponibilidad(db) {
  return db
    .prepare(
      `SELECT d.id_departamento,
              d.numero,
              CAST(d.numero / 100 AS INTEGER) AS piso,
              r.tipo_residente AS ocupado_tipo
       FROM DEPARTAMENTO d
       LEFT JOIN RESIDENTE r
         ON r.id_departamento = d.id_departamento
        AND r.activo = 1
        AND r.id_residente = (
          SELECT r2.id_residente
          FROM RESIDENTE r2
          WHERE r2.id_departamento = d.id_departamento AND r2.activo = 1
          ORDER BY r2.id_residente ASC
          LIMIT 1
        )
       ORDER BY d.numero`
    )
    .all()
    .map((d) => ({
      id_departamento: d.id_departamento,
      numero: d.numero,
      piso: d.piso,
      disponible: !d.ocupado_tipo,
      ocupado_tipo: d.ocupado_tipo || null,
    }));
}

function getOcupanteActivoDepto(db, idDepartamento, excludeResidenteId = null) {
  if (excludeResidenteId) {
    return db
      .prepare('SELECT id_residente, tipo_residente FROM RESIDENTE WHERE id_departamento = ? AND activo = 1 AND id_residente <> ? LIMIT 1')
      .get(idDepartamento, excludeResidenteId);
  }
  return db
    .prepare('SELECT id_residente, tipo_residente FROM RESIDENTE WHERE id_departamento = ? AND activo = 1 LIMIT 1')
    .get(idDepartamento);
}

module.exports = {
  TIPOS_ENCOMIENDA,
  TAMANOS_ENCOMIENDA,
  MEDIOS_VALIDOS,
  TIPOS_RESIDENTE,
  TIPOS_TURNO,
  parsePositiveInt,
  normalizarRut,
  calcularDvRut,
  rutValido,
  validarNombrePersona,
  validarTelefonoChileno,
  validarCorreo,
  validarFechaISO,
  escapeLike,
  getPlazoRezago,
  calcularDiasSinRetiro,
  calcularEstadoReal,
  getDepartamentosDisponibilidad,
  getOcupanteActivoDepto,
};