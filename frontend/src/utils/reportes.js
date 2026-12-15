// Utilidades del módulo de reportes: rangos de fechas, etiquetas y CSV.
// Las fechas viajan como AAAA-MM-DD en hora local (Argentina).

const pad = (n) => String(n).padStart(2, '0')

export function isoLocal(fecha) {
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`
}

function dia(y, m, d) {
  return isoLocal(new Date(y, m, d))
}

export const PRESETS = [
  { id: 'mes', label: 'Este mes' },
  { id: 'mes_pasado', label: 'Mes pasado' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: '90d', label: 'Últimos 3 meses' },
  { id: 'anio', label: 'Este año' },
  { id: 'personalizado', label: 'Personalizado' },
]

/** Rango de un preset. "Este mes" incluye los días que faltan (turnos próximos). */
export function rangoPreset(id, hoy = new Date()) {
  const y = hoy.getFullYear()
  const m = hoy.getMonth()
  const d = hoy.getDate()
  switch (id) {
    case 'mes_pasado':
      return { desde: dia(y, m - 1, 1), hasta: dia(y, m, 0) }
    case '30d':
      return { desde: dia(y, m, d - 29), hasta: dia(y, m, d) }
    case '90d':
      return { desde: dia(y, m, d - 89), hasta: dia(y, m, d) }
    case 'anio':
      return { desde: dia(y, 0, 1), hasta: dia(y, 11, 31) }
    case 'mes':
    default:
      return { desde: dia(y, m, 1), hasta: dia(y, m + 1, 0) }
  }
}

/** Mismo límite que el backend: hasta un año. Devuelve el error o ''. */
export function validarRango({ desde, hasta }) {
  if (!desde || !hasta) return 'Elegí las dos fechas.'
  if (desde > hasta) return 'La fecha "desde" no puede ser posterior a "hasta".'
  const dias = Math.round((new Date(`${hasta}T12:00:00`) - new Date(`${desde}T12:00:00`)) / 864e5) + 1
  if (dias > 366) return 'El período puede tener como máximo un año.'
  return ''
}

export function formatoFecha(iso) {
  if (!iso) return ''
  const [y, m, d] = String(iso).split('-')
  return `${d}/${m}/${y}`
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Etiqueta corta del eje: 15/12 (día), 14/12 (semana que arranca ese lunes), dic 26 (mes). */
export function etiquetaPeriodo(iso, agrupacion) {
  const [y, m, d] = String(iso).split('-')
  if (agrupacion === 'mes') return `${MESES[Number(m) - 1]} ${y.slice(2)}`
  return `${d}/${m}`
}

/** Etiqueta larga, para el tooltip y la tabla. */
export function etiquetaPeriodoLarga(iso, agrupacion) {
  const [y, m] = String(iso).split('-')
  if (agrupacion === 'mes') return `${MESES[Number(m) - 1]} ${y}`
  if (agrupacion === 'semana') return `Semana del ${formatoFecha(iso)}`
  return formatoFecha(iso)
}

/** Diferencia contra el período anterior. null si antes no hubo nada para comparar. */
export function variacion(actual, anterior) {
  const a = Number(actual) || 0
  const b = Number(anterior) || 0
  const diferencia = a - b
  if (b === 0) return a === 0 ? { diferencia: 0, porcentaje: null } : { diferencia, porcentaje: null }
  return { diferencia, porcentaje: Math.round((diferencia / b) * 100) }
}

export function porcentajeTexto(valor) {
  return valor === null || valor === undefined ? '—' : `${valor}%`
}

export function horaTexto(hora) {
  return `${pad(hora)}:00`
}

// ── CSV ─────────────────────────────────────────────────────────────────
// Separador ";" y BOM para que Excel en español lo abra con columnas y acentos.

const BOM = '\uFEFF'

function celda(valor) {
  const s = valor === null || valor === undefined ? '' : String(valor)
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function filas(lista) {
  return lista.map((fila) => fila.map(celda).join(';'))
}

export function reporteACsv(reporte) {
  const r = reporte.resumen
  const { desde, hasta, agrupacion } = reporte.periodo
  const lineas = [
    ...filas([
      ['Reporte Agisad', formatoFecha(desde), formatoFecha(hasta)],
      [],
      ['Resumen', 'Valor'],
      ['Turnos (sin cancelados)', r.turnos],
      ['Atendidos', r.atendidos],
      ['Ausentes', r.ausentes],
      ['Pasados sin marcar', r.sin_marcar],
      ['Próximos', r.proximos],
      ['Cancelados', r.cancelados],
      ['Cancelados por el paciente', r.cancelados_paciente],
      ['Cancelados por el consultorio', r.cancelados_clinica],
      ['Reservados online', r.online],
      ['Cargados desde la agenda', r.agenda],
      ['Horas agendadas', r.horas],
      ['Asistencia (%)', r.tasa_asistencia ?? ''],
      ['Cancelación (%)', r.tasa_cancelacion ?? ''],
      ['Pacientes', reporte.pacientes.unicos],
      ['Pacientes nuevos', reporte.pacientes.nuevos],
      [],
      ['Período', 'Turnos', 'Cancelados'],
      ...reporte.serie.map((s) => [etiquetaPeriodoLarga(s.periodo, agrupacion), s.turnos, s.cancelados]),
      [],
      ['Tipo de turno', 'Turnos', 'Atendidos', 'Ausentes', 'Cancelados'],
      ...reporte.por_tipo.map((t) => [t.nombre, t.turnos, t.atendidos, t.ausentes, t.cancelados]),
      [],
      ['Consultorio', 'Turnos', 'Atendidos', 'Ausentes', 'Cancelados', 'Horas'],
      ...reporte.por_consultorio.map((c) => [c.nombre, c.turnos, c.atendidos, c.ausentes, c.cancelados, c.horas]),
    ]),
  ]

  if (Array.isArray(reporte.por_medico)) {
    lineas.push(...filas([
      [],
      ['Profesional', 'Turnos', 'Atendidos', 'Ausentes', 'Cancelados', 'Horas', 'Pacientes'],
      ...reporte.por_medico.map((m) => [`${m.nombre} ${m.apellido}`, m.turnos, m.atendidos, m.ausentes, m.cancelados, m.horas, m.pacientes]),
    ]))
  }

  lineas.push(...filas([
    [],
    ['Día de la semana', 'Turnos'],
    ...reporte.por_dia_semana.map((d) => [d.nombre, d.turnos]),
    [],
    ['Horario', 'Turnos'],
    ...reporte.por_hora.map((h) => [horaTexto(h.hora), h.turnos]),
  ]))

  if (reporte.solicitudes) {
    const { recetas, mensajes } = reporte.solicitudes
    lineas.push(...filas([
      [],
      ['Recetas', 'Total', 'Urgentes', 'Pendientes', 'Resueltas', 'Rechazadas'],
      ['', recetas.total, recetas.urgentes, recetas.pendientes, recetas.resueltas, recetas.rechazadas],
      [],
      ['Mensajes', 'Total', 'Respondidos', 'Pendientes'],
      ['', mensajes.total, mensajes.respondidos, mensajes.pendientes],
    ]))
  }

  return `${BOM}${lineas.join('\r\n')}\r\n`
}

export function descargarCsv(reporte, nombreArchivo) {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false
  const blob = new Blob([reporteACsv(reporte)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return true
}
