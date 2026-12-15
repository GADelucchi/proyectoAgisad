// Recordatorio por mail al paciente, el día anterior al turno.
//
// Corre cada 10 minutos entre las 9 y las 21 (hora del servidor, que arranca
// con TZ=APP_TIMEZONE). Cada turno se reserva con un UPDATE atómico antes de
// mandar el mail, así que aunque haya dos instancias del backend o una corrida
// se pise con la siguiente, el recordatorio sale una sola vez. Si el envío
// falla se libera y se reintenta en la próxima corrida, hasta 3 veces.
//
// Solo para profesionales cuyo plan incluye recordatorios (permite_recordatorios),
// propio o el del gerente que los cubre.

const turnosRepo = require('../modules/turnos/turnos.repository')
const { assertMembershipNotExpiredByMedicoId } = require('../modules/membresias/membresias.service')
const { sendTurnoRecordatorioEmail } = require('../utils/mailer')
const { linkGestion } = require('../modules/reservas/gestion-token')

const INTERVALO_MS = 10 * 60 * 1000
const HORA_DESDE = 9
const HORA_HASTA = 21

function enHorarioDeEnvio(ahora = new Date()) {
  const hora = ahora.getHours()
  return hora >= HORA_DESDE && hora < HORA_HASTA
}

async function planPermiteRecordatorios(idMedico) {
  try {
    const membership = await assertMembershipNotExpiredByMedicoId(idMedico, 'Recordatorios')
    return Boolean(Number(membership?.permite_recordatorios))
  } catch {
    // Membresía vencida o médico inexistente: no se recuerda.
    return false
  }
}

async function enviarUno(idTurno) {
  const resumen = await turnosRepo.findTurnoResumenById(idTurno)
  if (!resumen?.paciente_email || String(resumen.paciente_email).endsWith('@sin-email.local')) return false
  const medico = await turnosRepo.findMedicoNotifInfoById(Number(resumen.id_medico))

  await sendTurnoRecordatorioEmail({
    to: resumen.paciente_email,
    medico,
    paciente: { nombre: resumen.paciente_nombre, apellido: resumen.paciente_apellido },
    fecha: resumen.fecha,
    hora: resumen.hora,
    horaFin: resumen.hora_fin,
    clinica: {
      nombre: resumen.clinica_nombre,
      direccion: resumen.clinica_direccion,
      link: resumen.clinica_link,
      ciudad: resumen.clinica_ciudad,
    },
    linkGestion: linkGestion(idTurno),
  })
  return true
}

/**
 * Una corrida. Devuelve cuántos mandó, cuántos fallaron y cuántos se saltearon
 * por el plan (sirve para el log y para los tests).
 */
async function enviarRecordatorios({ ahora = new Date() } = {}) {
  const resultado = { enviados: 0, fallidos: 0, sinPlan: 0 }
  if (!enHorarioDeEnvio(ahora)) return resultado

  const candidatos = await turnosRepo.findTurnosParaRecordatorio()
  if (candidatos.length === 0) return resultado

  const permisoPorMedico = new Map()

  for (const { id_turno: idTurno, id_medico: idMedico } of candidatos) {
    if (!permisoPorMedico.has(idMedico)) {
      permisoPorMedico.set(idMedico, await planPermiteRecordatorios(idMedico))
    }
    if (!permisoPorMedico.get(idMedico)) {
      resultado.sinPlan += 1
      continue
    }

    if (!(await turnosRepo.reservarRecordatorio(idTurno))) continue

    try {
      await enviarUno(idTurno)
      resultado.enviados += 1
    } catch (err) {
      resultado.fallidos += 1
      console.error(`[recordatorios] falló el turno ${idTurno}: ${err.message}`)
      try {
        await turnosRepo.liberarRecordatorio(idTurno)
      } catch (errLiberar) {
        console.error(`[recordatorios] no se pudo liberar el turno ${idTurno}: ${errLiberar.message}`)
      }
    }
  }

  if (resultado.enviados || resultado.fallidos) {
    console.log(
      `[recordatorios] enviados: ${resultado.enviados}, fallidos: ${resultado.fallidos}, sin plan: ${resultado.sinPlan}`
    )
  }
  return resultado
}

let timer = null
let corriendo = false

async function tick() {
  if (corriendo) return
  corriendo = true
  try {
    await enviarRecordatorios()
  } catch (err) {
    console.error('[recordatorios] error en la corrida:', err.message)
  } finally {
    corriendo = false
  }
}

function iniciarRecordatorios() {
  if (timer) return timer
  timer = setInterval(tick, INTERVALO_MS)
  // No mantiene vivo el proceso por sí solo.
  if (typeof timer.unref === 'function') timer.unref()
  console.log(`[recordatorios] activo: cada ${INTERVALO_MS / 60000} min, de ${HORA_DESDE} a ${HORA_HASTA} h`)
  // Primera corrida al minuto del arranque, para no competir con el boot.
  setTimeout(tick, 60 * 1000).unref?.()
  return timer
}

function detenerRecordatorios() {
  if (timer) clearInterval(timer)
  timer = null
}

module.exports = {
  enviarRecordatorios,
  enHorarioDeEnvio,
  iniciarRecordatorios,
  detenerRecordatorios,
}
