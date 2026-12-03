/**
 * State de una encomienda.
 * Propósito: permite o bloquea transiciones según Pendiente, Rezagada o Entregada.
 * Si se elimina: sería posible entregar dos veces o cambiar estados inválidos.
 */

class EstadoPendiente {
  constructor(context) { this.context = context; }
  entregar() { return this.context.changeState(new EstadoEntregada(this.context)); }
  marcarRezagada() { return this.context.changeState(new EstadoRezagada(this.context)); }
}

class EstadoRezagada {
  constructor(context) { this.context = context; }
  entregar() { return this.context.changeState(new EstadoEntregada(this.context)); }
  marcarRezagada() { return { ok: true, estado: 'Rezagada' }; }
}

class EstadoEntregada {
  constructor(context) { this.context = context; }
  entregar() { return { ok: false, error: 'La encomienda ya fue entregada y no puede entregarse nuevamente' }; }
  marcarRezagada() { return { ok: false, error: 'Una encomienda entregada no puede quedar rezagada' }; }
}

class EncomiendaStateContext {
  constructor(estado) {
    this.estado = estado;
    this.state = this.createState(estado);
  }

  createState(estado) {
    if (estado === 'Pendiente') return new EstadoPendiente(this);
    if (estado === 'Rezagada') return new EstadoRezagada(this);
    if (estado === 'Entregada') return new EstadoEntregada(this);
    throw new Error(`Estado de encomienda inválido: ${estado}`);
  }

  changeState(state) {
    this.state = state;
    this.estado = state.constructor.name.replace('Estado', '');
    return { ok: true, estado: this.estado };
  }

  entregar() { return this.state.entregar(); }
  marcarRezagada() { return this.state.marcarRezagada(); }
}

module.exports = { EncomiendaStateContext, EstadoPendiente, EstadoRezagada, EstadoEntregada };