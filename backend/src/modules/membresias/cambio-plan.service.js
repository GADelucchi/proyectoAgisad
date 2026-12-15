const HttpError = require('../../utils/httpError')
const repo = require('./cambio-plan.repository')
const membresias = require('./membresias.service')
const medicosRepo = require('../medicos/medicos.repository')
const asistentesRepo = require('../asistentes/asistentes.repository')
const notificacionesRepo = require('../notificaciones/notificaciones.repository')
const notificaciones = require('../notificaciones/notificaciones.service')

/**
 * Cambio de plan del profesional:
 *  - durante la prueba gratis se aplica en el momento (y se avisa al admin),
 *  - con un plan pago queda pendiente hasta que el admin lo aprueba o rechaza.
 * Solo los planes del profesional independiente; Clínica y los planes que
 * asigna el admin (legacy, etc.) se cambian a mano.
 */
const PLANES_CAMBIABLES = ['inicial', 'medio', 'profesional']

const LINK_CONFIG = '/medico?tab=configuracion'

function numeroONull(v) {
  return v === null || v === undefined ? null : Number(v)
}

function mapPlan(p, codigoActual) {
  return {
    codigo: String(p.codigo).toLowerCase(),
    nombre: p.nombre,
    precio_mensual: numeroONull(p.precio_mensual),
    limite_turnos_mes: numeroONull(p.limite_turnos_mes),
    limite_consultorios: numeroONull(p.limite_consultorios),
    limite_asistentes: Number(p.permite_asistentes) ? numeroONull(p.limite_asistentes) : 0,
    permite_recordatorios: Boolean(Number(p.permite_recordatorios)),
    actual: String(p.codigo).toLowerCase() === codigoActual,
  }
}

function mapPendiente(c) {
  if (!c) return null
  return {
    id_cambio: c.id_cambio,
    plan_nuevo: c.plan_nuevo,
    plan_nuevo_nombre: c.plan_nuevo_nombre,
    creado_en: c.creado_en,
  }
}

function nombreMedico(c) {
  return [c?.tratamiento, c?.nombre, c?.apellido].filter(Boolean).join(' ') || c?.email || 'Profesional'
}

async function contexto(requesterIdUsuario, requesterRol) {
  if (requesterRol !== 'medico') {
    throw new HttpError(403, 'Solo los profesionales pueden cambiar su plan desde el panel')
  }
  const medico = await notificacionesRepo.findMedicoAvisoByUserId(requesterIdUsuario)
  if (!medico) throw new HttpError(404, 'Profesional no encontrado')

  const propia = await membresias.getCurrentMembershipByUserId(requesterIdUsuario)
  let cubierta = false
  if (!propia || !Number(propia.activa_vigente)) {
    cubierta = Boolean(await membresias.getGerenteCoveredMembershipByUserId(requesterIdUsuario))
  }
  return { medico, membresia: propia, cubierta }
}

function motivoNoPuede({ membresia, cubierta }) {
  if (cubierta) return 'Tu membresía la cubre tu clínica: el plan lo maneja tu gerente.'
  if (!membresia) return 'Tu cuenta no tiene una membresía. Escribinos para activarla.'
  const codigo = String(membresia.plan_codigo || '').toLowerCase()
  if (!PLANES_CAMBIABLES.includes(codigo)) return 'Tu plan lo gestiona el administrador. Escribinos para cambiarlo.'
  return null
}

/**
 * Si el plan nuevo tiene menos lugar que lo que el profesional usa hoy,
 * devuelve qué tiene que ajustar antes; si entra, null.
 */
async function excesoParaPlan(idMedico, plan) {
  const problemas = []
  const limiteConsultorios = numeroONull(plan.limite_consultorios)
  if (limiteConsultorios !== null) {
    const usados = await medicosRepo.countConsultoriosPropiosActivos(Number(idMedico))
    if (usados > limiteConsultorios) {
      problemas.push(`${plan.nombre} permite ${limiteConsultorios} consultorio${limiteConsultorios === 1 ? '' : 's'} y hoy tenés ${usados} activos`)
    }
  }
  const limiteAsistentes = Number(plan.permite_asistentes) ? numeroONull(plan.limite_asistentes) : 0
  if (limiteAsistentes !== null) {
    const usados = await asistentesRepo.countAsistentesActivosByMedico(Number(idMedico))
    if (usados > limiteAsistentes) {
      problemas.push(limiteAsistentes === 0
        ? `${plan.nombre} no incluye asistentes y hoy tenés ${usados} activo${usados === 1 ? '' : 's'}`
        : `${plan.nombre} permite ${limiteAsistentes} asistente${limiteAsistentes === 1 ? '' : 's'} y hoy tenés ${usados} activos`)
    }
  }
  return problemas.length ? problemas : null
}

// ── Profesional ─────────────────────────────────────────────────────────

async function getEstado({ requesterIdUsuario, requesterRol }) {
  const ctx = await contexto(requesterIdUsuario, requesterRol)
  const codigoActual = String(ctx.membresia?.plan_codigo || '').toLowerCase()
  const [planes, pendiente] = await Promise.all([
    repo.listarPlanes(PLANES_CAMBIABLES),
    repo.findPendienteByUsuario(requesterIdUsuario),
  ])
  const motivo = motivoNoPuede(ctx)
  const enPrueba = Boolean(Number(ctx.membresia?.es_trial)) && Boolean(Number(ctx.membresia?.activa_vigente))

  return {
    plan_actual: ctx.membresia
      ? { codigo: codigoActual, nombre: ctx.membresia.plan_nombre }
      : null,
    en_prueba: enPrueba,
    puede_cambiar: !motivo,
    motivo,
    // En la prueba el cambio es inmediato; con plan pago lo aprueba el admin.
    requiere_aprobacion: !enPrueba,
    planes: planes.map((p) => mapPlan(p, codigoActual)),
    pendiente: mapPendiente(pendiente),
  }
}

async function solicitar({ requesterIdUsuario, requesterRol, plan: rawPlan }) {
  const codigo = String(rawPlan || '').trim().toLowerCase()
  if (!PLANES_CAMBIABLES.includes(codigo)) {
    throw new HttpError(400, 'Elegí uno de los planes disponibles')
  }

  const ctx = await contexto(requesterIdUsuario, requesterRol)
  const motivo = motivoNoPuede(ctx)
  if (motivo) throw new HttpError(409, motivo)

  const codigoActual = String(ctx.membresia.plan_codigo || '').toLowerCase()
  if (codigo === codigoActual) {
    throw new HttpError(400, 'Ya estás en ese plan')
  }

  const plan = await repo.findPlanByCodigo(codigo)
  if (!plan) throw new HttpError(400, 'Elegí uno de los planes disponibles')

  if (await repo.findPendienteByUsuario(requesterIdUsuario)) {
    throw new HttpError(409, 'Ya tenés un pedido de cambio pendiente. Cancelalo para pedir otro.')
  }

  const exceso = await excesoParaPlan(ctx.medico.id_medico, plan)
  if (exceso) {
    throw new HttpError(409, `Antes de cambiar: ${exceso.join('; ')}. Desactivá lo que sobra y volvé a intentar.`, {
      code: 'PLAN_EXCEDIDO',
    })
  }

  const quien = nombreMedico(ctx.medico)
  const desde = ctx.membresia.plan_nombre || codigoActual
  const enPrueba = Boolean(Number(ctx.membresia.es_trial)) && Boolean(Number(ctx.membresia.activa_vigente))

  if (enPrueba) {
    const idCambio = await repo.aplicarCambio({
      idUsuario: requesterIdUsuario,
      plan,
      planActual: codigoActual,
      estadoFinal: 'aplicado',
      resueltoPor: requesterIdUsuario,
    })
    if (!idCambio) throw new HttpError(409, 'No se encontró tu membresía')

    await notificaciones.avisarAdmins({
      tipo: 'cambio_plan',
      titulo: `Cambio de plan: ${quien}`,
      cuerpo: `${desde} → ${plan.nombre} · aplicado (prueba gratis)`,
      lineasMail: [
        `${quien} cambió de plan durante la prueba gratis.`,
        `Plan anterior: ${desde}`,
        `Plan nuevo: ${plan.nombre}`,
        `Mail: ${ctx.medico.email}`,
        'No hace falta hacer nada: el cambio ya está aplicado.',
      ],
    })
    return { estado: 'aplicado', id_cambio: idCambio, plan: { codigo, nombre: plan.nombre } }
  }

  let idCambio
  try {
    idCambio = await repo.insertarCambio({
      idUsuario: requesterIdUsuario,
      idMembresia: ctx.membresia.id_membresia,
      planActual: codigoActual,
      planNuevo: codigo,
      idPlanNuevo: plan.id_plan,
    })
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      throw new HttpError(409, 'Ya tenés un pedido de cambio pendiente. Cancelalo para pedir otro.')
    }
    throw err
  }

  await notificaciones.avisarAdmins({
    tipo: 'cambio_plan',
    titulo: `Pedido de cambio de plan: ${quien}`,
    cuerpo: `${desde} → ${plan.nombre} · pendiente de aprobación`,
    lineasMail: [
      `${quien} pidió cambiar de plan.`,
      `Plan actual: ${desde}`,
      `Plan pedido: ${plan.nombre}`,
      `Mail: ${ctx.medico.email}`,
      'Aprobalo o rechazalo desde el panel de administración, en "Solicitudes de cambio de plan".',
    ],
  })

  return { estado: 'pendiente', id_cambio: idCambio, plan: { codigo, nombre: plan.nombre } }
}

async function cancelar({ requesterIdUsuario, requesterRol }) {
  if (requesterRol !== 'medico') {
    throw new HttpError(403, 'Solo los profesionales pueden cambiar su plan desde el panel')
  }
  const ok = await repo.cancelarPendiente(requesterIdUsuario)
  if (!ok) throw new HttpError(404, 'No tenés un pedido de cambio pendiente')
  return { ok: true }
}

// ── Admin ───────────────────────────────────────────────────────────────

const ESTADOS_LISTA = new Set(['pendiente', 'aprobado', 'rechazado', 'cancelado', 'aplicado', 'todos'])

async function listarParaAdmin({ estado } = {}) {
  const e = ESTADOS_LISTA.has(estado) ? estado : 'pendiente'
  const filas = await repo.listarCambios({ estado: e })
  return filas.map((c) => ({
    id_cambio: c.id_cambio,
    id_usuario: c.id_usuario,
    profesional: nombreMedico(c),
    email: c.email,
    plan_actual: c.plan_actual,
    plan_actual_nombre: c.plan_actual_nombre || c.plan_actual,
    plan_nuevo: c.plan_nuevo,
    plan_nuevo_nombre: c.plan_nuevo_nombre,
    plan_nuevo_precio: numeroONull(c.plan_nuevo_precio),
    estado: c.estado,
    motivo_rechazo: c.motivo_rechazo,
    creado_en: c.creado_en,
    resuelto_en: c.resuelto_en,
  }))
}

async function cambioPendiente(idCambioRaw) {
  const idCambio = Number(idCambioRaw)
  if (!Number.isInteger(idCambio) || idCambio <= 0) throw new HttpError(400, 'Pedido inválido')
  const cambio = await repo.findCambioById(idCambio)
  if (!cambio) throw new HttpError(404, 'Pedido no encontrado')
  if (cambio.estado !== 'pendiente') throw new HttpError(409, 'Ese pedido ya fue resuelto')
  return cambio
}

async function aprobar({ idCambio: raw, requesterIdUsuario }) {
  const cambio = await cambioPendiente(raw)
  const plan = await repo.findPlanByCodigo(cambio.plan_nuevo)
  if (!plan) throw new HttpError(409, 'El plan pedido ya no existe')

  if (cambio.id_medico) {
    const exceso = await excesoParaPlan(cambio.id_medico, plan)
    if (exceso) {
      throw new HttpError(409, `No entra en el plan pedido: ${exceso.join('; ')}. Rechazalo o pedile que ajuste primero.`, {
        code: 'PLAN_EXCEDIDO',
      })
    }
  }

  const id = await repo.aplicarCambio({
    idCambio: cambio.id_cambio,
    idUsuario: cambio.id_usuario,
    plan,
    estadoFinal: 'aprobado',
    resueltoPor: requesterIdUsuario,
  })
  if (!id) throw new HttpError(409, 'Ese pedido ya fue resuelto')

  await notificaciones.avisarProfesional({
    idUsuario: cambio.id_usuario,
    email: cambio.email,
    tipo: 'plan',
    titulo: `Tu plan ahora es ${plan.nombre}`,
    cuerpo: 'Aprobamos tu cambio de plan. Ya podés usar todo lo que incluye.',
    link: LINK_CONFIG,
    clave: `plan_cambio:${cambio.id_cambio}`,
  })
  return { ok: true, estado: 'aprobado' }
}

async function rechazar({ idCambio: raw, motivo: rawMotivo, requesterIdUsuario }) {
  const cambio = await cambioPendiente(raw)
  const motivo = String(rawMotivo || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null

  const ok = await repo.rechazarCambio({ idCambio: cambio.id_cambio, motivo, resueltoPor: requesterIdUsuario })
  if (!ok) throw new HttpError(409, 'Ese pedido ya fue resuelto')

  await notificaciones.avisarProfesional({
    idUsuario: cambio.id_usuario,
    email: cambio.email,
    tipo: 'plan',
    titulo: `Tu pedido de cambio a ${cambio.plan_nuevo_nombre} no fue aprobado`,
    cuerpo: motivo || 'Seguís con tu plan actual. Escribinos si querés más información.',
    link: LINK_CONFIG,
    clave: `plan_cambio:${cambio.id_cambio}`,
  })
  return { ok: true, estado: 'rechazado' }
}

module.exports = {
  PLANES_CAMBIABLES,
  getEstado,
  solicitar,
  cancelar,
  listarParaAdmin,
  aprobar,
  rechazar,
}
