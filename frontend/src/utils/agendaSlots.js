/**
 * Cálculo de horarios de la agenda, compartido por las vistas Día, Semana y Mes
 * para que las tres cuenten exactamente igual.
 */

export const DIAS_CORTOS = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab', 'Dom']
export const DIAS_VISIBLES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
export const DIAS_LARGOS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function pad(n) { return String(n).padStart(2, '0') }
export function fechaStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function sumarDias(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n)
}

/** 0 = lunes … 6 = domingo. */
export function getDayIndex(date) {
  const day = date.getDay()
  return day === 0 ? 6 : day - 1
}

export function inicioSemana(date) {
  return sumarDias(startOfDay(date), -getDayIndex(date))
}

/** Lunes de la primera semana y domingo de la última de la grilla del mes. */
export function rangoGrillaMes(date) {
  const primero = new Date(date.getFullYear(), date.getMonth(), 1)
  const ultimo = new Date(date.getFullYear(), date.getMonth() + 1, 0)
  return { desde: inicioSemana(primero), hasta: sumarDias(inicioSemana(ultimo), 6) }
}

export function sortSlots(slots) {
  return [...(Array.isArray(slots) ? slots : [])].sort((a, b) => String(a.hora).localeCompare(String(b.hora)))
}

export function toMinutes(value) {
  const [hours, minutes] = String(value || '').slice(0, 5).split(':').map(Number)
  return (hours * 60) + minutes
}

export function toTime(minutes) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0')
  const mins = String(minutes % 60).padStart(2, '0')
  return `${hours}:${mins}:00`
}

export function horaKey(value) {
  return String(value || '').slice(0, 5)
}

export function minutosAHora(minutos) {
  return `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`
}

export function sumarMinutos(hora, minutos = 30) {
  return toTime(toMinutes(hora) + minutos).slice(0, 5)
}

/** Rangos del día unidos cuando se pisan o son contiguos (9-11 y 11-13 es atención continua). */
export function unirRangos(ranges) {
  const intervalos = ranges
    .map((r) => ({ inicio: toMinutes(r.inicio || r.desde), fin: toMinutes(r.fin || r.hasta) }))
    .filter((i) => Number.isFinite(i.inicio) && Number.isFinite(i.fin) && i.fin > i.inicio)
    .sort((a, b) => a.inicio - b.inicio)

  const unidos = []
  for (const intervalo of intervalos) {
    const ultimo = unidos[unidos.length - 1]
    if (ultimo && intervalo.inicio <= ultimo.fin) ultimo.fin = Math.max(ultimo.fin, intervalo.fin)
    else unidos.push({ ...intervalo })
  }
  return unidos
}

export function buildSlotsForDate(consultorio, date, duracionEstandar = 30) {
  const iso = fechaStr(date)
  const slots = []
  const dayLabel = DIAS_CORTOS[getDayIndex(date)]

  const weeklyRanges = Array.isArray(consultorio?.rangos)
    ? consultorio.rangos.filter((rango) => {
        if (rango?.frecuencia !== 'semanal') return false
        if (Array.isArray(rango?.dias) && rango.dias.length > 0) return rango.dias.includes(dayLabel)
        return rango?.dia === dayLabel
      })
    : []

  const uniqueRanges = Array.isArray(consultorio?.rangos_unicos)
    ? consultorio.rangos_unicos.filter((rango) => String(rango?.fecha || '').slice(0, 10) === iso)
    : []

  const ranges = [...weeklyRanges, ...uniqueRanges]
  const atencion = unirRangos(ranges)

  for (const rango of ranges) {
    const start = toMinutes(rango.inicio || rango.desde)
    const end = toMinutes(rango.fin || rango.hasta)
    const duration = Number(rango.duracion) > 0 ? Number(rango.duracion) : duracionEstandar
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue

    for (let minute = start; minute + duration <= end; minute += duration) {
      slots.push({
        hora: toTime(minute),
        duracion: duration,
        // Hasta cuándo atiende sin cortes desde este slot: un tipo de turno más
        // largo que eso no se puede agendar acá (el backend también lo rechaza).
        finAtencion: atencion.find((i) => minute >= i.inicio && minute < i.fin)?.fin ?? end,
      })
    }
  }

  return sortSlots(slots)
}

// La duración real del turno vive en hora_fin; 30 min es el fallback histórico.
export function rangoTurno(turno) {
  const inicio = toMinutes(turno.hora)
  const fin = turno.hora_fin ? toMinutes(turno.hora_fin) : inicio + 30
  return { inicio, fin: fin > inicio ? fin : inicio + 30 }
}

export function seSuperpone(a, b) {
  return a.inicio < b.fin && b.inicio < a.fin
}

export function ocupaSlot(estado) {
  return estado !== 'cancelado_clinica' && estado !== 'cancelado_paciente'
}

/** Cómo se pinta un turno en Semana y Mes: asistió, no asistió o dado (todo lo demás). */
export function estadoVisualTurno(estado) {
  if (estado === 'completado') return 'asistio'
  if (estado === 'ausente') return 'ausente'
  return 'dado'
}

/** Turnos que ocupan horario (no cancelados), agrupados por fecha YYYY-MM-DD. */
export function agruparTurnosPorFecha(turnos) {
  const map = {}
  for (const t of Array.isArray(turnos) ? turnos : []) {
    const fechaKey = t.fecha_iso || t.fecha
    if (!fechaKey || !ocupaSlot(t.estado)) continue
    const byDate = map[fechaKey] || []
    byDate.push(t)
    map[fechaKey] = byDate
  }
  return map
}

/** Bloqueos agrupados por consultorio y fecha. */
export function agruparBloqueos(bloqueos) {
  const map = {}
  for (const b of Array.isArray(bloqueos) ? bloqueos : []) {
    const fechaKey = String(b.fecha || '').slice(0, 10)
    if (!fechaKey || !b.id_clinica) continue
    const byClinica = map[b.id_clinica] || {}
    const byDate = byClinica[fechaKey] || []
    byDate.push(b)
    byClinica[fechaKey] = byDate
    map[b.id_clinica] = byClinica
  }
  return map
}

/**
 * Un slot se ocupa si su rango pisa el de un turno, aunque el turno arranque en otro slot
 * o esté agendado en otra clínica (el médico no puede estar en dos lugares a la vez).
 */
export function resolverSlot({ slot, idClinica, fechaIso, turnosPorFecha, bloqueosPorClinica }) {
  const rango = { inicio: toMinutes(slot.hora), fin: toMinutes(slot.hora) + (slot.duracion || 30) }

  const superpuestos = (turnosPorFecha[fechaIso] || []).filter((t) => seSuperpone(rango, rangoTurno(t)))
  const propio = superpuestos.find((t) => Number(t.id_clinica) === Number(idClinica))

  if (propio) {
    const arrancaAca = horaKey(propio.hora) === horaKey(slot.hora)
    return { tipo: arrancaAca ? 'turno' : 'continuacion', turno: propio }
  }

  if (superpuestos.length > 0) {
    return { tipo: 'otra-clinica', turno: superpuestos[0] }
  }

  const bloqueado = (bloqueosPorClinica[idClinica]?.[fechaIso] || []).some((b) => {
    const desde = String(b.hora_inicio || '').slice(0, 5)
    const hasta = String(b.hora_fin || '').slice(0, 5)
    if (!desde || !hasta) return true
    return seSuperpone(rango, { inicio: toMinutes(desde), fin: toMinutes(hasta) })
  })

  return { tipo: bloqueado ? 'bloqueado' : 'libre' }
}

/**
 * Todo lo que pasa en un día, sumando los consultorios:
 * - franjas: los slots libres o bloqueados y los turnos (con su duración real),
 *   cada uno con el carril (consultorio) donde se dibuja en la vista semanal.
 * - conteo: libres y bloqueados cuentan slots; dados, asistió y no asistió cuentan turnos.
 */
export function resumirDia({ fecha, consultorios, duracionEstandar = 30, turnosPorFecha, bloqueosPorClinica }) {
  const fechaIso = fechaStr(fecha)
  const conteo = { libre: 0, dado: 0, asistio: 0, ausente: 0, bloqueado: 0 }
  const franjas = []
  let cantidadSlots = 0
  const carrilDe = new Map((consultorios || []).map((c, i) => [Number(c.id), i]))

  for (const consultorio of consultorios || []) {
    const slots = buildSlotsForDate(consultorio, fecha, duracionEstandar)
    cantidadSlots += slots.length
    for (const slot of slots) {
      const { tipo } = resolverSlot({ slot, idClinica: consultorio.id, fechaIso, turnosPorFecha, bloqueosPorClinica })
      if (tipo !== 'libre' && tipo !== 'bloqueado') continue
      conteo[tipo] += 1
      const inicio = toMinutes(slot.hora)
      franjas.push({ inicio, fin: inicio + (slot.duracion || 30), estado: tipo, idClinica: consultorio.id, carril: carrilDe.get(Number(consultorio.id)) ?? 0 })
    }
  }

  for (const turno of turnosPorFecha[fechaIso] || []) {
    const estado = estadoVisualTurno(turno.estado)
    conteo[estado] += 1
    const { inicio, fin } = rangoTurno(turno)
    franjas.push({ inicio, fin, estado, turno, idClinica: turno.id_clinica, carril: carrilDe.get(Number(turno.id_clinica)) ?? 0 })
  }

  franjas.sort((a, b) => a.inicio - b.inicio)
  return { fechaIso, conteo, franjas, atiende: cantidadSlots > 0 || franjas.length > 0 }
}
