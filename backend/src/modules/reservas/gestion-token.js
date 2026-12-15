const jwt = require('jsonwebtoken')
const env = require('../../config/env')

/**
 * Link firmado para ver o cancelar un turno sin iniciar sesión. Va en los
 * mails del paciente (comprobante y recordatorio). El propósito ('turno')
 * evita que sirva como token de sesión y viceversa: el middleware de auth
 * no acepta tokens sin rol, y acá no se acepta uno sin `p: 'turno'`.
 */
const PROPOSITO = 'turno'
const VIGENCIA = '180d'

function firmarGestion(idTurno) {
  return jwt.sign({ p: PROPOSITO, t: Number(idTurno) }, env.JWT_SECRET, { expiresIn: VIGENCIA })
}

/** Devuelve el id del turno, o null si el token no es válido o venció. */
function leerGestion(token) {
  try {
    const payload = jwt.verify(String(token || ''), env.JWT_SECRET)
    if (payload?.p !== PROPOSITO) return null
    const id = Number(payload.t)
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

function linkGestion(idTurno) {
  return `${env.FRONTEND_URL}/turno/${firmarGestion(idTurno)}`
}

module.exports = { firmarGestion, leerGestion, linkGestion }
