const HttpError = require('../../utils/httpError')
const repo = require('./reportes.repository')
const medicosRepo = require('../medicos/medicos.repository')
const gerentesRepo = require('../gerentes/gerentes.repository')
const turnosRepo = require('../turnos/turnos.repository')
const {
  assertMembershipNotExpiredByMedicoId,
  limiteDelPlan,
} = require('../membresias/membresias.service')

const MAX_DIAS = 366
const DIA_MS = 24 * 60 * 60 * 1000
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/
const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

const CANCELADOS = new Set(['cancelado', 'cancelado_paciente', 'cancelado_clinica'])
const ATENDIDOS = new Set(['completado', 'realizado'])

// ── Fechas ──────────────────────────────────────────────────────────────
// Las cuentas de días se hacen en UTC sobre fechas sin hora, así un cambio
// de horario nunca corre un día. "Hoy" sale del reloj local (TZ de Argentina).

const pad = (n) => String(n).padStart(2, '0')

function hoyIso(ahora = new Date()) {
  return `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`
}

function aUtc(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function deUtc(ms) {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function sumarDias(iso, dias) {
  return deUtc(aUtc(iso) + dias * DIA_MS)
}

function fechaValida(valor) {
  return typeof valor === 'string' && FECHA_RE.test(valor) && deUtc(aUtc(valor)) === valor
}

/**
 * Período del reporte. Sin fechas: el mes en curso completo (incluye los
 * turnos que faltan, que se muestran como "próximos").
 */
function resolverPeriodo({ desde, hasta, ahora = new Date() } = {}) {
  const hoy = hoyIso(ahora)
  const primeroDelMes = `${hoy.slice(0, 8)}01`
  const ultimoDelMes = sumarDias(deUtc(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 1)), -1)

  const d = desde || primeroDelMes
  const h = hasta || ultimoDelMes

  if (!fechaValida(d) || !fechaValida(h)) {
    throw new HttpError(400, 'Las fechas tienen que tener el formato AAAA-MM-DD')
  }
  if (d > h) {
    throw new HttpError(400, 'La fecha "desde" no puede ser posterior a "hasta"')
  }

  const dias = Math.round((aUtc(h) - aUtc(d)) / DIA_MS) + 1
  if (dias > MAX_DIAS) {
    throw new HttpError(400, 'El período puede tener como máximo un año')
  }

  return { desde: d, hasta: h, dias, agrupacion: agrupacionPara(dias) }
}

function agrupacionPara(dias) {
  if (dias <= 62) return 'dia'
  if (dias <= 186) return 'semana'
  return 'mes'
}

/** El período inmediatamente anterior, de la misma cantidad de días. */
function periodoAnterior({ desde, dias }) {
  const hasta = sumarDias(desde, -1)
  return { desde: sumarDias(hasta, -(dias - 1)), hasta }
}

function inicioDeBucket(iso, agrupacion) {
  if (agrupacion === 'mes') return `${iso.slice(0, 8)}01`
  if (agrupacion === 'semana') {
    const diaSemana = (new Date(aUtc(iso)).getUTCDay() + 6) % 7 // 0 = lunes
    return sumarDias(iso, -diaSemana)
  }
  return iso
}

function siguienteBucket(iso, agrupacion) {
  if (agrupacion === 'mes') {
    const y = Number(iso.slice(0, 4))
    const m = Number(iso.slice(5, 7))
    return deUtc(Date.UTC(y, m, 1))
  }
  return sumarDias(iso, agrupacion === 'semana' ? 7 : 1)
}

/** Serie continua: los días/semanas/meses sin turnos aparecen con 0. */
function completarSerie(filas, { desde, hasta, agrupacion }) {
  const porPeriodo = new Map(filas.map((f) => [String(f.periodo), f]))
  const serie = []
  for (let p = inicioDeBucket(desde, agrupacion); p <= hasta; p = siguienteBucket(p, agrupacion)) {
    const fila = porPeriodo.get(p)
    serie.push({
      periodo: p,
      turnos: Number(fila?.turnos || 0),
      cancelados: Number(fila?.cancelados || 0),
    })
  }
  return serie
}

// ── Totales ─────────────────────────────────────────────────────────────

function porcentaje(parte, total) {
  return total > 0 ? Math.round((parte / total) * 100) : null
}

/**
 * Totales del período a partir de las filas (estado, origen, pasado).
 * - turnos: los no cancelados (lo que ocupó la agenda).
 * - atendidos / ausentes: los que el profesional marcó.
 * - sin_marcar: ya pasaron y siguen pendientes, confirmados o en curso.
 * - proximos: no cancelados de hoy en adelante.
 * - asistencia: atendidos sobre los marcados (atendidos + ausentes).
 */
function resumir(filas) {
  const r = {
    total: 0,
    turnos: 0,
    atendidos: 0,
    ausentes: 0,
    sin_marcar: 0,
    proximos: 0,
    cancelados: 0,
    cancelados_paciente: 0,
    cancelados_clinica: 0,
    online: 0,
    agenda: 0,
    minutos: 0,
  }

  for (const f of filas) {
    const n = Number(f.turnos || 0)
    r.total += n
    if (CANCELADOS.has(f.estado)) {
      r.cancelados += n
      if (f.estado === 'cancelado_clinica') r.cancelados_clinica += n
      else r.cancelados_paciente += n
      continue
    }
    r.turnos += n
    r.minutos += Number(f.minutos || 0)
    if (f.origen === 'paciente') r.online += n
    else r.agenda += n

    if (ATENDIDOS.has(f.estado)) r.atendidos += n
    else if (f.estado === 'ausente') r.ausentes += n
    else if (Number(f.pasado)) r.sin_marcar += n
    else r.proximos += n
  }

  const { minutos, ...resto } = r
  return {
    ...resto,
    horas: Math.round((minutos / 60) * 10) / 10,
    tasa_asistencia: porcentaje(r.atendidos, r.atendidos + r.ausentes),
    tasa_cancelacion: porcentaje(r.cancelados, r.total),
    porcentaje_online: porcentaje(r.online, r.turnos),
  }
}

function numerosDe(filas, campos) {
  return filas.map((f) => {
    const out = { ...f }
    for (const c of campos) out[c] = Number(f[c] || 0)
    return out
  })
}

const CAMPOS_DESGLOSE = ['turnos', 'atendidos', 'ausentes', 'cancelados']

/** Las partes que comparten el reporte del médico y el del gerente. */
async function armarReporte(alcance, periodo) {
  const anterior = periodoAnterior(periodo)
  const args = { alcance, desde: periodo.desde, hasta: periodo.hasta }

  const [estados, estadosAnterior, serie, tipos, consultorios, dias, horas, pacientes] = await Promise.all([
    repo.resumenPorEstado(args),
    repo.resumenPorEstado({ alcance, ...anterior }),
    repo.serie({ ...args, agrupacion: periodo.agrupacion }),
    repo.porTipoTurno(args),
    repo.porConsultorio(args),
    repo.porDiaSemana(args),
    repo.porHora(args),
    repo.pacientes(args),
  ])

  const resumenAnterior = resumir(estadosAnterior)
  const turnosPorDia = new Map(dias.map((d) => [Number(d.dia), Number(d.turnos || 0)]))
  const unicos = Number(pacientes?.unicos || 0)
  const nuevos = Number(pacientes?.nuevos || 0)

  return {
    periodo,
    resumen: resumir(estados),
    anterior: {
      ...anterior,
      turnos: resumenAnterior.turnos,
      atendidos: resumenAnterior.atendidos,
      ausentes: resumenAnterior.ausentes,
      cancelados: resumenAnterior.cancelados,
      online: resumenAnterior.online,
    },
    pacientes: { unicos, nuevos, recurrentes: Math.max(unicos - nuevos, 0) },
    serie: completarSerie(serie, periodo),
    por_dia_semana: DIAS_SEMANA.map((nombre, dia) => ({ dia, nombre, turnos: turnosPorDia.get(dia) || 0 })),
    por_hora: horas.map((h) => ({ hora: Number(h.hora), turnos: Number(h.turnos || 0) })),
    por_tipo: numerosDe(tipos, CAMPOS_DESGLOSE),
    por_consultorio: numerosDe(consultorios, [...CAMPOS_DESGLOSE, 'horas']),
  }
}

function resumirSolicitudes(recetas, mensajes) {
  const r = { total: 0, urgentes: 0, pendientes: 0, resueltas: 0, rechazadas: 0 }
  for (const f of recetas) {
    const n = Number(f.total || 0)
    r.total += n
    if (f.tipo === 'urgente') r.urgentes += n
    if (f.estado === 'resuelta') r.resueltas += n
    else if (f.estado === 'rechazada') r.rechazadas += n
    else r.pendientes += n
  }

  const m = { total: 0, respondidos: 0, pendientes: 0 }
  for (const f of mensajes) {
    const n = Number(f.total || 0)
    m.total += n
    if (f.estado === 'respondida' || f.estado === 'cerrada') m.respondidos += n
    else m.pendientes += n
  }

  return { recetas: r, mensajes: m }
}

/**
 * Cómo viene el mes en curso contra el tope de turnos online del plan.
 * Si la membresía está vencida no hay plan que mostrar (null).
 */
async function usoDelPlan(idMedico, ahora) {
  let membership
  try {
    membership = await assertMembershipNotExpiredByMedicoId(idMedico, 'El reporte')
  } catch {
    return null
  }

  const limite = limiteDelPlan(membership, 'limite_turnos_mes')
  const usados = await turnosRepo.countTurnosPacienteDelMes({ idMedico, fecha: hoyIso(ahora) })
  return {
    nombre: membership.plan_nombre || membership.plan || null,
    cubierto_por_gerente: membership.origen === 'gerente',
    limite_turnos_mes: limite,
    turnos_online_mes: usados,
    porcentaje_usado: limite ? Math.min(100, Math.round((usados / limite) * 100)) : null,
  }
}

// ── Casos de uso ────────────────────────────────────────────────────────

async function reporteMedico({ requesterIdUsuario, requesterRol, desde, hasta, ahora = new Date() }) {
  if (requesterRol !== 'medico') {
    throw new HttpError(403, 'Solo los profesionales pueden ver este reporte')
  }
  const medico = await medicosRepo.findMedicoByUserId(requesterIdUsuario)
  if (!medico) {
    throw new HttpError(404, 'Profesional no encontrado')
  }

  const periodo = resolverPeriodo({ desde, hasta, ahora })
  const idMedico = medico.id_medico
  const [base, recetas, mensajes, plan] = await Promise.all([
    armarReporte({ tipo: 'medico', idMedico }, periodo),
    repo.recetasPorEstado({ idMedico, desde: periodo.desde, hasta: periodo.hasta }),
    repo.mensajesPorEstado({ idMedico, desde: periodo.desde, hasta: periodo.hasta }),
    usoDelPlan(idMedico, ahora),
  ])

  return {
    alcance: 'medico',
    ...base,
    solicitudes: resumirSolicitudes(recetas, mensajes),
    plan,
  }
}

function idOpcional(valor, campo) {
  if (valor === undefined || valor === null || valor === '') return null
  const n = Number(valor)
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, `${campo} inválido`)
  }
  return n
}

async function reporteGerente({ requesterIdUsuario, requesterRol, desde, hasta, idClinica, idMedico, ahora = new Date() }) {
  if (requesterRol !== 'gerente') {
    throw new HttpError(403, 'Solo los gerentes pueden ver este reporte')
  }
  const gerente = await gerentesRepo.findGerenteByUserId(requesterIdUsuario)
  if (!gerente) {
    throw new HttpError(404, 'Gerente no encontrado')
  }

  const periodo = resolverPeriodo({ desde, hasta, ahora })
  const clinica = idOpcional(idClinica, 'Clínica')
  const medico = idOpcional(idMedico, 'Médico')

  if (clinica && !(await gerentesRepo.findClinicaOwnedByGerente({ idGerente: gerente.id_gerente, idClinica: clinica }))) {
    throw new HttpError(404, 'Clínica no encontrada')
  }

  // El filtro por médico no abre nada: el alcance sigue siendo las clínicas
  // del gerente, así que un id ajeno devuelve un reporte vacío.
  const alcance = { tipo: 'gerente', idGerente: gerente.id_gerente, idClinica: clinica, idMedico: medico }

  const [base, medicos, clinicas, equipo] = await Promise.all([
    armarReporte(alcance, periodo),
    repo.porMedico({ alcance, desde: periodo.desde, hasta: periodo.hasta }),
    gerentesRepo.listClinicasByGerente(gerente.id_gerente),
    repo.listMedicosDeGerente(gerente.id_gerente),
  ])

  return {
    alcance: 'gerente',
    ...base,
    por_medico: numerosDe(medicos, [...CAMPOS_DESGLOSE, 'horas', 'pacientes']),
    filtros: {
      id_clinica: clinica,
      id_medico: medico,
      clinicas: clinicas.map((c) => ({ id_clinica: c.id_clinica, nombre: c.nombre })),
      medicos: equipo,
    },
  }
}

module.exports = {
  reporteMedico,
  reporteGerente,
  _internals: {
    resolverPeriodo,
    periodoAnterior,
    agrupacionPara,
    completarSerie,
    resumir,
    resumirSolicitudes,
    hoyIso,
  },
}
