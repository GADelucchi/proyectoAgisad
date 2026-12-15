// Avisos periódicos de la campanita (y mail, según la preferencia de cada uno):
//  - membresía o prueba gratis por vencer, 5 días antes (una vez por fecha de vencimiento),
//  - limpieza de los avisos leídos de más de 90 días y de los códigos de
//    reserva vencidos.
//
// Corre cada hora, de 9 a 21. La deduplicación la hace la clave única de
// notificaciones, así que correrlo de más no repite avisos.

const repo = require('../modules/notificaciones/notificaciones.repository')
const notificaciones = require('../modules/notificaciones/notificaciones.service')
const reservasRepo = require('../modules/reservas/reservas.repository')

const INTERVALO_MS = 60 * 60 * 1000
const DIAS_ANTES = 5
const HORA_DESDE = 9
const HORA_HASTA = 21

let timer = null

function enHorario(ahora = new Date()) {
  const hora = ahora.getHours()
  return hora >= HORA_DESDE && hora < HORA_HASTA
}

function fechaLarga(iso) {
  const [y, m, d] = String(iso).split('-')
  return `${d}/${m}/${y}`
}

function linkPanel(rol) {
  if (rol === 'gerente') return '/gerente'
  if (rol === 'propietario') return '/propietario'
  return '/medico?tab=configuracion'
}

async function avisarMembresiasPorVencer() {
  const filas = await repo.membresiasPorVencer(DIAS_ANTES)
  let avisados = 0
  for (const f of filas) {
    const prueba = Number(f.es_trial) === 1
    const titulo = prueba
      ? `Tu prueba gratis termina el ${fechaLarga(f.vence)}`
      : `Tu membresía vence el ${fechaLarga(f.vence)}`
    const cuerpo = prueba
      ? 'Para seguir usando Agisad sin cortes, contactanos para activar tu plan.'
      : 'Renovala antes de esa fecha para que tus pacientes puedan seguir reservando.'
    await notificaciones.avisarProfesional({
      idUsuario: f.id_usuario,
      email: f.email,
      tipo: 'membresia',
      titulo,
      cuerpo,
      link: linkPanel(f.rol),
      clave: `membresia_vence:${f.vence}`,
    })
    avisados += 1
  }
  return avisados
}

async function correrAvisos({ ahora = new Date() } = {}) {
  if (!enHorario(ahora)) return { omitido: true }
  const resultado = { membresias: 0, borradas: 0, codigos: 0 }
  try {
    resultado.membresias = await avisarMembresiasPorVencer()
  } catch (err) {
    console.error('[avisos] no se pudieron revisar las membresías por vencer:', err.message)
  }
  try {
    resultado.borradas = await repo.borrarLeidasViejas(90)
  } catch (err) {
    console.error('[avisos] no se pudieron limpiar los avisos viejos:', err.message)
  }
  try {
    resultado.codigos = await reservasRepo.borrarCodigosViejos()
  } catch (err) {
    console.error('[avisos] no se pudieron limpiar los códigos de reserva:', err.message)
  }
  return resultado
}

function tick() {
  correrAvisos().catch((err) => console.error('[avisos] error:', err.message))
}

function iniciarAvisos() {
  if (timer) return timer
  timer = setInterval(tick, INTERVALO_MS)
  if (typeof timer.unref === 'function') timer.unref()
  console.log(`[avisos] activo: cada hora, de ${HORA_DESDE} a ${HORA_HASTA} h`)
  setTimeout(tick, 2 * 60 * 1000).unref?.()
  return timer
}

function detenerAvisos() {
  if (timer) clearInterval(timer)
  timer = null
}

module.exports = { correrAvisos, avisarMembresiasPorVencer, enHorario, iniciarAvisos, detenerAvisos }
