/**
 * Strategy de notificaciones.
 * Propósito: selecciona el canal de aviso sin acoplarlo al registro de encomiendas.
 * Si se elimina: el sistema no podría variar entre notificación interna, mensaje, llamada o correo.
 */

class InternalNotificationStrategy {
  send({ residente, encomienda }) {
    return {
      medio: 'interna',
      resultado: 'Enviada',
      contenido: `Hola ${residente.nombre}, tienes una encomienda (${encomienda.tipo} - ${encomienda.tamano}) disponible en conserjería.`,
    };
  }
}

class ExternalNotificationStrategy {
  constructor(medio) {
    this.medio = medio;
  }

  send() {
    return {
      medio: this.medio,
      resultado: 'No configurada',
      contenido: `El canal ${this.medio} no está configurado en esta instalación.`,
    };
  }
}

const strategies = {
  interna: new InternalNotificationStrategy(),
  mensaje: new ExternalNotificationStrategy('mensaje'),
  WhatsApp: new ExternalNotificationStrategy('WhatsApp'),
  llamada: new ExternalNotificationStrategy('llamada'),
  correo: new ExternalNotificationStrategy('correo'),
};

function getNotificationStrategy(medio) {
  return strategies[medio] || strategies.interna;
}

module.exports = { InternalNotificationStrategy, ExternalNotificationStrategy, getNotificationStrategy };
