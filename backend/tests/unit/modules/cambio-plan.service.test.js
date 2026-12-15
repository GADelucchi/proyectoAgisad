jest.mock('../../../src/utils/mailer', () => require('../../mocks/mailer'))
jest.mock('../../../src/modules/membresias/cambio-plan.repository')
jest.mock('../../../src/modules/membresias/membresias.service')
jest.mock('../../../src/modules/medicos/medicos.repository')
jest.mock('../../../src/modules/asistentes/asistentes.repository')
jest.mock('../../../src/modules/notificaciones/notificaciones.repository')
jest.mock('../../../src/modules/notificaciones/notificaciones.service')

const repo = require('../../../src/modules/membresias/cambio-plan.repository')
const membresias = require('../../../src/modules/membresias/membresias.service')
const medicosRepo = require('../../../src/modules/medicos/medicos.repository')
const asistentesRepo = require('../../../src/modules/asistentes/asistentes.repository')
const notifRepo = require('../../../src/modules/notificaciones/notificaciones.repository')
const notificaciones = require('../../../src/modules/notificaciones/notificaciones.service')
const service = require('../../../src/modules/membresias/cambio-plan.service')

const medico = { requesterIdUsuario: 60, requesterRol: 'medico' }
const PLANES = {
  inicial: { id_plan: 1, codigo: 'inicial', nombre: 'Agenda Inicial', precio_mensual: '29999.00', permite_asistentes: 0, limite_asistentes: 0, limite_consultorios: 1, limite_turnos_mes: 100, permite_recordatorios: 0 },
  medio: { id_plan: 2, codigo: 'medio', nombre: 'Agenda', precio_mensual: '49999.00', permite_asistentes: 0, limite_asistentes: 0, limite_consultorios: 2, limite_turnos_mes: 350, permite_recordatorios: 1 },
  profesional: { id_plan: 3, codigo: 'profesional', nombre: 'Agenda + Equipo', precio_mensual: '74999.00', permite_asistentes: 1, limite_asistentes: 2, limite_consultorios: 5, limite_turnos_mes: null, permite_recordatorios: 1 },
}
const paga = { id_membresia: 9, plan_codigo: 'medio', plan_nombre: 'Agenda', es_trial: 0, activa_vigente: 1 }
const prueba = { ...paga, es_trial: 1 }

beforeEach(() => {
  notifRepo.findMedicoAvisoByUserId.mockResolvedValue({ id_medico: 5, id_usuario: 60, nombre: 'Ana', apellido: 'Paz', tratamiento: 'Dra.', email: 'ana@x.com' })
  membresias.getCurrentMembershipByUserId.mockResolvedValue(paga)
  membresias.getGerenteCoveredMembershipByUserId.mockResolvedValue(null)
  repo.listarPlanes.mockResolvedValue([PLANES.inicial, PLANES.medio, PLANES.profesional])
  repo.findPlanByCodigo.mockImplementation(async (c) => PLANES[c] || null)
  repo.findPendienteByUsuario.mockResolvedValue(null)
  repo.insertarCambio.mockResolvedValue(31)
  repo.aplicarCambio.mockResolvedValue(32)
  medicosRepo.countConsultoriosPropiosActivos.mockResolvedValue(1)
  asistentesRepo.countAsistentesActivosByMedico.mockResolvedValue(0)
})

describe('estado del plan', () => {
  it('lista los tres planes, marca el actual y dice si requiere aprobación', async () => {
    const r = await service.getEstado(medico)
    expect(r.plan_actual).toEqual({ codigo: 'medio', nombre: 'Agenda' })
    expect(r.puede_cambiar).toBe(true)
    expect(r.requiere_aprobacion).toBe(true)
    expect(r.en_prueba).toBe(false)
    expect(repo.listarPlanes).toHaveBeenCalledWith(['inicial', 'medio', 'profesional'])
    expect(r.planes.map((p) => [p.codigo, p.actual])).toEqual([['inicial', false], ['medio', true], ['profesional', false]])
    expect(r.planes[2]).toMatchObject({ precio_mensual: 74999, limite_turnos_mes: null, limite_asistentes: 2 })
    expect(r.planes[0]).toMatchObject({ limite_asistentes: 0, permite_recordatorios: false })
  })

  it('en la prueba gratis el cambio es inmediato', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue(prueba)
    const r = await service.getEstado(medico)
    expect(r).toMatchObject({ en_prueba: true, requiere_aprobacion: false })
  })

  it('muestra el pedido pendiente', async () => {
    repo.findPendienteByUsuario.mockResolvedValue({ id_cambio: 4, plan_nuevo: 'profesional', plan_nuevo_nombre: 'Agenda + Equipo', creado_en: 'x' })
    const r = await service.getEstado(medico)
    expect(r.pendiente).toEqual({ id_cambio: 4, plan_nuevo: 'profesional', plan_nuevo_nombre: 'Agenda + Equipo', creado_en: 'x' })
  })

  it('cubierto por un gerente o con un plan del admin no puede cambiar', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue(null)
    membresias.getGerenteCoveredMembershipByUserId.mockResolvedValue({ origen: 'gerente' })
    await expect(service.getEstado(medico)).resolves.toMatchObject({ puede_cambiar: false, motivo: expect.stringMatching(/gerente/) })

    membresias.getCurrentMembershipByUserId.mockResolvedValue({ ...paga, plan_codigo: 'legacy' })
    await expect(service.getEstado(medico)).resolves.toMatchObject({ puede_cambiar: false, motivo: expect.stringMatching(/administrador/) })
  })

  it('solo profesionales', async () => {
    await expect(service.getEstado({ requesterIdUsuario: 70, requesterRol: 'gerente' })).rejects.toMatchObject({ status: 403 })
  })
})

describe('pedir un cambio', () => {
  it('con plan pago queda pendiente y avisa al admin', async () => {
    await expect(service.solicitar({ ...medico, plan: 'Profesional' })).resolves.toEqual({
      estado: 'pendiente', id_cambio: 31, plan: { codigo: 'profesional', nombre: 'Agenda + Equipo' },
    })
    expect(repo.insertarCambio).toHaveBeenCalledWith({ idUsuario: 60, idMembresia: 9, planActual: 'medio', planNuevo: 'profesional', idPlanNuevo: 3 })
    expect(repo.aplicarCambio).not.toHaveBeenCalled()
    expect(notificaciones.avisarAdmins).toHaveBeenCalledWith(expect.objectContaining({
      tipo: 'cambio_plan',
      titulo: 'Pedido de cambio de plan: Dra. Ana Paz',
      cuerpo: 'Agenda → Agenda + Equipo · pendiente de aprobación',
    }))
  })

  it('en la prueba gratis se aplica en el momento', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue(prueba)
    await expect(service.solicitar({ ...medico, plan: 'profesional' })).resolves.toMatchObject({ estado: 'aplicado', id_cambio: 32 })
    expect(repo.aplicarCambio).toHaveBeenCalledWith({
      idUsuario: 60, plan: PLANES.profesional, planActual: 'medio', estadoFinal: 'aplicado', resueltoPor: 60,
    })
    expect(repo.insertarCambio).not.toHaveBeenCalled()
    expect(notificaciones.avisarAdmins).toHaveBeenCalledWith(expect.objectContaining({
      titulo: 'Cambio de plan: Dra. Ana Paz',
      cuerpo: 'Agenda → Agenda + Equipo · aplicado (prueba gratis)',
    }))
  })

  it('una prueba vencida ya no cambia sola: queda pendiente', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue({ ...prueba, activa_vigente: 0 })
    await expect(service.solicitar({ ...medico, plan: 'profesional' })).resolves.toMatchObject({ estado: 'pendiente' })
  })

  it('valida el plan pedido', async () => {
    await expect(service.solicitar({ ...medico, plan: 'empresarial' })).rejects.toMatchObject({ status: 400 })
    await expect(service.solicitar({ ...medico, plan: 'legacy' })).rejects.toMatchObject({ status: 400 })
    await expect(service.solicitar({ ...medico, plan: 'medio' })).rejects.toMatchObject({ status: 400, message: 'Ya estás en ese plan' })
  })

  it('no permite dos pedidos pendientes', async () => {
    repo.findPendienteByUsuario.mockResolvedValue({ id_cambio: 4 })
    await expect(service.solicitar({ ...medico, plan: 'profesional' })).rejects.toMatchObject({ status: 409 })

    repo.findPendienteByUsuario.mockResolvedValue(null)
    repo.insertarCambio.mockRejectedValue(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }))
    await expect(service.solicitar({ ...medico, plan: 'profesional' })).rejects.toMatchObject({ status: 409 })
  })

  it('para bajar de plan primero tiene que entrar en los límites', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue({ ...paga, plan_codigo: 'profesional', plan_nombre: 'Agenda + Equipo' })
    medicosRepo.countConsultoriosPropiosActivos.mockResolvedValue(3)
    asistentesRepo.countAsistentesActivosByMedico.mockResolvedValue(1)
    await expect(service.solicitar({ ...medico, plan: 'inicial' })).rejects.toMatchObject({
      status: 409,
      message: 'Antes de cambiar: Agenda Inicial permite 1 consultorio y hoy tenés 3 activos; Agenda Inicial no incluye asistentes y hoy tenés 1 activo. Desactivá lo que sobra y volvé a intentar.',
    })
    expect(repo.insertarCambio).not.toHaveBeenCalled()
  })

  it('cubierto por un gerente: 409', async () => {
    membresias.getCurrentMembershipByUserId.mockResolvedValue(null)
    membresias.getGerenteCoveredMembershipByUserId.mockResolvedValue({ origen: 'gerente' })
    await expect(service.solicitar({ ...medico, plan: 'profesional' })).rejects.toMatchObject({ status: 409 })
  })

  it('cancelar el pedido pendiente', async () => {
    repo.cancelarPendiente.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(service.cancelar(medico)).resolves.toEqual({ ok: true })
    await expect(service.cancelar(medico)).rejects.toMatchObject({ status: 404 })
  })
})

describe('admin', () => {
  const pendiente = {
    id_cambio: 4, id_usuario: 60, id_medico: 5, email: 'ana@x.com', nombre: 'Ana', apellido: 'Paz', tratamiento: null,
    estado: 'pendiente', plan_actual: 'medio', plan_actual_nombre: 'Agenda', plan_nuevo: 'profesional', plan_nuevo_nombre: 'Agenda + Equipo', plan_nuevo_precio: '74999.00',
  }

  beforeEach(() => {
    repo.findCambioById.mockResolvedValue(pendiente)
    repo.rechazarCambio.mockResolvedValue(true)
  })

  it('lista los pedidos', async () => {
    repo.listarCambios.mockResolvedValue([pendiente])
    const r = await service.listarParaAdmin({ estado: 'raro' })
    expect(repo.listarCambios).toHaveBeenCalledWith({ estado: 'pendiente' })
    expect(r[0]).toMatchObject({ id_cambio: 4, profesional: 'Ana Paz', plan_nuevo_nombre: 'Agenda + Equipo', plan_nuevo_precio: 74999 })
  })

  it('aprobar aplica el plan y avisa al profesional', async () => {
    await expect(service.aprobar({ idCambio: '4', requesterIdUsuario: 1 })).resolves.toEqual({ ok: true, estado: 'aprobado' })
    expect(repo.aplicarCambio).toHaveBeenCalledWith({ idCambio: 4, idUsuario: 60, plan: PLANES.profesional, estadoFinal: 'aprobado', resueltoPor: 1 })
    expect(notificaciones.avisarProfesional).toHaveBeenCalledWith(expect.objectContaining({
      idUsuario: 60, email: 'ana@x.com', tipo: 'plan', titulo: 'Tu plan ahora es Agenda + Equipo', clave: 'plan_cambio:4',
    }))
  })

  it('no aprueba si el profesional ya no entra en el plan', async () => {
    repo.findCambioById.mockResolvedValue({ ...pendiente, plan_nuevo: 'inicial', plan_nuevo_nombre: 'Agenda Inicial' })
    medicosRepo.countConsultoriosPropiosActivos.mockResolvedValue(2)
    await expect(service.aprobar({ idCambio: 4, requesterIdUsuario: 1 })).rejects.toMatchObject({ status: 409 })
    expect(repo.aplicarCambio).not.toHaveBeenCalled()
  })

  it('rechazar guarda el motivo y avisa', async () => {
    await expect(service.rechazar({ idCambio: 4, motivo: '  Falta   el pago ', requesterIdUsuario: 1 })).resolves.toEqual({ ok: true, estado: 'rechazado' })
    expect(repo.rechazarCambio).toHaveBeenCalledWith({ idCambio: 4, motivo: 'Falta el pago', resueltoPor: 1 })
    expect(notificaciones.avisarProfesional).toHaveBeenCalledWith(expect.objectContaining({
      titulo: 'Tu pedido de cambio a Agenda + Equipo no fue aprobado', cuerpo: 'Falta el pago',
    }))
  })

  it('un pedido ya resuelto, inexistente o inválido no se toca', async () => {
    repo.findCambioById.mockResolvedValueOnce({ ...pendiente, estado: 'aprobado' })
    await expect(service.aprobar({ idCambio: 4 })).rejects.toMatchObject({ status: 409 })
    repo.findCambioById.mockResolvedValueOnce(null)
    await expect(service.rechazar({ idCambio: 4 })).rejects.toMatchObject({ status: 404 })
    await expect(service.aprobar({ idCambio: 'x' })).rejects.toMatchObject({ status: 400 })
    repo.aplicarCambio.mockResolvedValueOnce(null)
    await expect(service.aprobar({ idCambio: 4 })).rejects.toMatchObject({ status: 409 })
  })
})
