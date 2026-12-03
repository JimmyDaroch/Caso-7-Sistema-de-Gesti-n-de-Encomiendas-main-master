// routes/levantamiento.js — GET /api/levantamiento (datos estáticos).
// Propósito: entrega preguntas y resultados del levantamiento para el panel admin.
// Si se elimina: la sección de levantamiento quedaría vacía.
const express = require('express');

const router = express.Router();

const LEVANTAMIENTO = {
  titulo: "Levantamiento de Requerimientos — Sistema de Gestión de Encomiendas",
  edificio: "Edificio Residencial INACAP",
  fecha_levantamiento: "2026-10-15",
  metodologia: ["Entrevistas a conserjes", "Entrevistas a administración", "Encuesta a residentes", "Observación directa"],

  entrevistas_conserjes: {
    descripcion: "Entrevistas realizadas a 3 conserjes del edificio sobre el proceso actual de recepción y entrega de encomiendas.",
    preguntas_respuestas: [
      {
        pregunta: "¿Cómo registran actualmente las encomiendas que llegan?",
        respuesta: "Usamos un cuaderno donde anotamos la fecha, el número de departamento y una descripción del paquete. A veces también tomamos una foto con el celular, pero no hay un sistema formal."
      },
      {
        pregunta: "¿Cuántos paquetes reciben aproximadamente por turno?",
        respuesta: "En temporada normal recibimos entre 8 y 12 paquetes por turno. En época de fiestas o cyber pueden ser hasta 15 o más. El problema es cuando se acumulan porque los residentes no vienen a buscarlos."
      },
      {
        pregunta: "¿Cómo avisan a los residentes que tienen una encomienda?",
        respuesta: "Principalmente por llamada telefónica. Si no contestan, les dejamos un mensaje de WhatsApp. Algunos residentes prefieren que les enviemos correo, pero eso depende de cada conserje y no siempre se hace igual."
      },
      {
        pregunta: "¿Qué problemas tienen con el sistema actual?",
        respuesta: "El mayor problema es cuando hay varios paquetes acumulados y no podemos encontrarlos rápido. También pasan problemas cuando los residentes dicen que nunca les avisamos, pero nosotros sí llamamos. No hay forma de demostrar que se notificó."
      },
      {
        pregunta: "¿Qué pasa con las encomiendas que nadie viene a buscar?",
        respuesta: "Se quedan en la bodega o en el mesón. Hemos tenido paquetes de más de dos semanas. No tenemos un proceso claro para esto; a veces el jefe de turno decide llamar de nuevo o mandar una nota."
      },
      {
        pregunta: "¿Cómo se maneja el traspaso de información entre turnos?",
        respuesta: "Verbalmente y con el cuaderno. El conserje que entra revisa el cuaderno y el que sale le explica qué hay pendiente. A veces se pierden detalles, especialmente si hubo mucho movimiento."
      },
      {
        pregunta: "¿Alguien más puede retirar una encomienda que no sea el residente?",
        respuesta: "Sí, muchas veces viene un familiar o alguien autorizado. Les pedimos nombre y les pedimos que firmen en el cuaderno. Pero no siempre se hace, depende del conserje de turno."
      },
      {
        pregunta: "¿Qué información les sería más útil tener de forma digital?",
        respuesta: "Saber qué paquetes están pendientes, de qué departamento son, y poder registrar rápido cuando llegan o se entregan. También sería útil ver si ya se notificó y cuándo."
      }
    ]
  },

  entrevistas_administracion: {
    descripcion: "Entrevistas a la administración del edificio sobre gestión y control de encomiendas.",
    preguntas_respuestas: [
      {
        pregunta: "¿Tienen algún sistema de control para las encomiendas rezagadas?",
        respuesta: "Actualmente no. El jefe de administración revisa el cuaderno de forma manual una vez por semana. Estamos pensando en implementar algún tipo de semáforo por departamento: verde para todo en orden, amarillo si hay encomienda de más de 3 días, rojo si supera los 7 días."
      },
      {
        pregunta: "¿Han recibido reclamos formales de residentes por encomiendas?",
        respuesta: "Sí, en el último trimestre tuvimos 3 reclamos formales: dos por encomiendas no notificadas y uno por un paquete que según el residente nunca llegó pero el conserje dice que sí llegó y se entregó. No había registro formal de la entrega."
      },
      {
        pregunta: "¿Qué reportes necesitarían para la gestión?",
        respuesta: "Un resumen diario de paquetes recibidos vs entregados, una lista de los rezagados con días acumulados, y un historial por departamento. También sería útil saber qué conserje registró cada evento."
      },
      {
        pregunta: "¿Qué tan importante es la trazabilidad del proceso?",
        respuesta: "Fundamental. Si hay un reclamo, necesitamos saber quién recibió el paquete, cuándo, si se notificó, y quién lo entregó. Con el sistema de cuaderno actual eso es casi imposible de demostrar."
      },
      {
        pregunta: "¿Tienen restricciones tecnológicas para implementar una solución?",
        respuesta: "Tenemos una PC de escritorio en la conserjería conectada a la red del edificio. Los conserjes no son muy técnicos, así que necesitamos algo simple, con pantalla grande y pocos clics. No queremos aplicación de celular para los conserjes, solo para los residentes eventualmente."
      }
    ]
  },

  encuesta_residentes: {
    descripcion: "Encuesta aplicada a residentes del edificio (n=12) sobre satisfacción y preferencias de notificación.",
    n: 12,
    resultados: {
      medio_preferido_notificacion: {
        WhatsApp: { porcentaje: 67, n: 8 },
        llamada: { porcentaje: 25, n: 3 },
        correo: { porcentaje: 8, n: 1 }
      },
      problemas_por_falta_de_aviso: {
        si: { porcentaje: 58, n: 7 },
        no: { porcentaje: 42, n: 5 }
      },
      quiere_ver_estado_online: {
        si: { porcentaje: 83, n: 10 },
        no: { porcentaje: 17, n: 2 }
      },
      satisfaccion_actual: {
        satisfecho: { porcentaje: 33, n: 4 },
        neutral: { porcentaje: 25, n: 3 },
        insatisfecho: { porcentaje: 42, n: 5 }
      }
    },
    comentarios_destacados: [
      "A veces me entero de que tengo un paquete porque me lo dice un vecino, no la conserjería.",
      "Me gustaría poder ver en mi teléfono si llegó algo y cuándo, sin tener que bajar a preguntar.",
      "Una vez perdí un paquete importante porque nadie me avisó y estuvo 10 días en conserjería.",
      "El sistema actual depende mucho de qué conserje esté de turno, no es consistente."
    ]
  },

  observacion_directa: {
    descripcion: "Observación cronometrada del proceso de recepción y entrega de encomiendas durante 2 jornadas (mañana y tarde).",
    tiempos_promedio_minutos: {
      recepcion_paquete: 4.5,
      busqueda_paquete_entrega: 3.2,
      aviso_residente: 2.1,
      entrega_residente: 2.8,
      consulta_estado_paquete: 5.0
    },
    observaciones: [
      "El tiempo de búsqueda aumenta significativamente cuando hay más de 10 paquetes acumulados (hasta 7 minutos).",
      "Los conserjes interrumpen el proceso de recepción para buscar el cuaderno, perdiendo tiempo.",
      "El aviso por llamada falla en promedio 1 de cada 3 intentos; no siempre se reintenta.",
      "No existe proceso estandarizado: cada conserje tiene su propio orden de pasos.",
      "La firma de retiro en el cuaderno es ilegible en aproximadamente el 40% de los casos observados."
    ]
  },

  analisis_requerimientos: {
    descripcion: "Conexión entre hallazgos del levantamiento, requerimientos funcionales y patrones de diseño.",
    requerimientos: [
      {
        id: "RF01",
        nombre: "Registro de encomiendas",
        hallazgo: "Uso de cuaderno manual, proceso lento (4.5 min), datos incompletos.",
        descripcion: "El sistema debe permitir registrar encomiendas con tipo, tamaño, departamento, destinatario y observaciones.",
        patron: null
      },
      {
        id: "RF02",
        nombre: "Notificación automática al residente",
        hallazgo: "67% prefiere WhatsApp; 58% tuvo problemas por falta de aviso; aviso falla 1/3 veces.",
        descripcion: "El sistema debe notificar automáticamente al residente según su medio preferido (WhatsApp, llamada, correo, SMS).",
        patron: "Strategy — NOTIFICATION_STRATEGIES selecciona la estrategia según medio_preferido del residente"
      },
      {
        id: "RF03",
        nombre: "Seguimiento de estado de encomienda",
        hallazgo: "83% quiere ver estado online; residentes no saben si su paquete llegó.",
        descripcion: "El sistema debe mantener y mostrar el estado de cada encomienda (Pendiente / Rezagada / Entregada).",
        patron: "State — validateTransition() previene cambios inválidos de estado"
      },
      {
        id: "RF04",
        nombre: "Gestión de encomiendas rezagadas",
        hallazgo: "Sin proceso claro para paquetes sin retirar; semáforo solicitado por administración.",
        descripcion: "El sistema debe identificar encomiendas con más de N días sin retiro y presentarlas como Rezagadas.",
        patron: null
      },
      {
        id: "RF05",
        nombre: "Registro de entrega",
        hallazgo: "3 reclamos formales; firma ilegible 40%; falta trazabilidad.",
        descripcion: "El sistema debe registrar quién retira la encomienda, en qué turno y cuándo.",
        patron: "Observer — notifyAndAudit() registra notificación y auditoría como eventos del sistema"
      },
      {
        id: "RF06",
        nombre: "Dashboard y reportes",
        hallazgo: "Administración necesita resumen diario, rezagados con días, historial por departamento.",
        descripcion: "El sistema debe ofrecer un panel con totales (recibidas, entregadas, pendientes, rezagadas) y detalle por departamento.",
        patron: null
      },
      {
        id: "RF07",
        nombre: "Gestión de turnos",
        hallazgo: "Traspaso verbal entre turnos; información se pierde.",
        descripcion: "El sistema debe registrar apertura y cierre de turno por conserje, asociando encomiendas al turno correspondiente.",
        patron: null
      },
      {
        id: "RF08",
        nombre: "Autenticación y control de acceso",
        hallazgo: "Administración requiere saber qué conserje registró cada evento.",
        descripcion: "El sistema debe autenticar a conserjes y administradores con roles diferenciados.",
        patron: null
      },
      {
        id: "RF09",
        nombre: "Auditoría de acciones",
        hallazgo: "Sin trazabilidad: imposible demostrar notificaciones o entregas ante reclamos.",
        descripcion: "El sistema debe registrar en AUDITORIA cada acción relevante (login, registro, entrega, cambios de configuración).",
        patron: "Observer — cada acción dispara registro de auditoría como evento secundario"
      }
    ]
  }
};

router.get('/levantamiento', (req, res) => {
  if (req.user.id_rol !== 2) return res.status(403).json({ error: 'Solo el Administrador puede consultar el levantamiento' });
  return res.json(LEVANTAMIENTO);
});

module.exports = router;
