jest.mock('../../../src/db/query', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }))
jest.mock('../../../src/modules/reportes/reportes.repository')
jest.mock('../../../src/modules/medicos/medicos.repository')
jest.mock('../../../src/modules/gerentes/gerentes.repository')
jest.mock('../../../src/modules/turnos/turnos.repository')
jest.mock('../../../src/modules/membresias/membresias.service', () => ({
  ...jest.requireActual('../../../src/modules/membresias/membresias.service'),
  assertMembershipNotExpiredByMedicoId: jest.fn(),
}))

const repo = require('../../../src/modules/reportes/reportes.repository')
const medicosRepo = require('../../../src/modules/medicos/medicos.repository')
const gerentesRepo = require('../../../src/modules/gerentes/gerentes.repository')
const turnosRepo = require('../../../src/modules/turnos/turnos.repository')
const membresias = require('../../../src/modules/membresias/membresias.service')
const service = require('../../../src/modules/reportes/reportes.service')

const {
  resolverPeriodo,
  periodoAnterior,
  agrupacionPara,
  completarSerie,
  resumir,
  resumirSolicitudes,
} = service._internals

const AHORA = new Date('2026-12-15T10:00:00')
const medico = { requesterIdUsuario: 10, requesterRol: 'medico', ahora: AHORA }
const gerente = { requesterIdUsuario: 70, requesterRol: 'gerente', ahora: AHORA }

beforeEach(() => {
  medicosRepo.findMedicoByUserId.mockResolvedValue({ id_medico: 5 })
  gerentesRepo.findGerenteByUserId.mockResolvedValue({ id_gerente: 2 })
  gerentesRepo.findClinicaOwnedByGerente.mockResolvedValue({ id_clinica: 11 })
  gerentesRepo.listClinicasByGerente.mockResolvedValue([{ id_clinica: 11, nombre: 'Sur', direccion: 'x' }])
  repo.resumenPorEstado.mockResolvedValue([])
  repo.serie.mockResolvedValue([])
  repo.porTipoTurno.mockResolvedValue([])
  repo.porConsultorio.mockResolvedValue([])
  repo.porDiaSemana.mockResolvedValue([])
  repo.porHora.mockResolvedValue([])
  repo.pacientes.mockResolvedValue({ unicos: 0, nuevos: 0 })
  repo.porMedico.mockResolvedValue([])
  repo.listMedicosDeGerente.mockResolvedValue([])
  repo.recetasPorEstado.mockResolvedValue([])
  repo.mensajesPorEstado.mockResolvedValue([])
  membresias.assertMembershipNotExpiredByMedicoId.mockResolvedValue({ plan_nombre: 'Agenda', limite_turnos_mes: 350 })
  turnosRepo.countTurnosPacienteDelMes.mockResolvedValue(70)
})

describe('período', () => {
  it('sin fechas toma el mes en curso completo', () => {
    expect(resolverPeriodo({ ahora: AHORA })).toEqual({ desde: '2026-12-01', hasta: '2026-12-31', dias: 31, agrupacion: 'dia' })
    expect(resolverPeriodo({ ahora: new Date('2028-02-10T12:00:00') })).toMatchObject({ desde: '2028-02-01', hasta: '2028-02-29', dias: 29 })
  })

  it('valida formato, orden y largo máximo', () => {
    expect(() => resolverPeriodo({ desde: '2026-13-01', hasta: '2026-12-31' })).toThrow(/formato/)
    expect(() => resolverPeriodo({ desde: '2026-02-30', hasta: '2026-03-01' })).toThrow(/formato/)
    expect(() => resolverPeriodo({ desde: '15/12/2026', hasta: '2026-12-31' })).toThrow(/formato/)
    expect(() => resolverPeriodo({ desde: '2026-12-31', hasta: '2026-12-01' })).toThrow(/posterior/)
    expect(() => resolverPeriodo({ desde: '2025-01-01', hasta: '2026-01-02' })).toThrow(/un año/)
    expect(resolverPeriodo({ desde: '2025-01-01', hasta: '2025-12-31' })).toMatchObject({ dias: 365, agrupacion: 'mes' })
  })

  it('agrupa por día, semana o mes según el largo', () => {
    expect(agrupacionPara(62)).toBe('dia')
    expect(agrupacionPara(63)).toBe('semana')
    expect(agrupacionPara(186)).toBe('semana')
    expect(agrupacionPara(187)).toBe('mes')
  })

  it('el período anterior tiene los mismos días y termina el día antes', () => {
    expect(periodoAnterior({ desde: '2026-12-01', dias: 31 })).toEqual({ desde: '2026-10-31', hasta: '2026-11-30' })
    expect(periodoAnterior({ desde: '2026-03-01', dias: 1 })).toEqual({ desde: '2026-02-28', hasta: '2026-02-28' })
  })
})

describe('serie continua', () => {
  it('completa los días sin turnos con 0', () => {
    const serie = completarSerie(
      [{ periodo: '2026-12-02', turnos: '3', cancelados: '1' }],
      { desde: '2026-12-01', hasta: '2026-12-03', agrupacion: 'dia' }
    )
    expect(serie).toEqual([
      { periodo: '2026-12-01', turnos: 0, cancelados: 0 },
      { periodo: '2026-12-02', turnos: 3, cancelados: 1 },
      { periodo: '2026-12-03', turnos: 0, cancelados: 0 },
    ])
  })

  it('las semanas arrancan el lunes y los meses el día 1', () => {
    const semanas = completarSerie([], { desde: '2026-12-03', hasta: '2026-12-20', agrupacion: 'semana' })
    expect(semanas.map((s) => s.periodo)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14'])
    const meses = completarSerie([], { desde: '2026-11-15', hasta: '2027-02-01', agrupacion: 'mes' })
    expect(meses.map((s) => s.periodo)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'])
  })
})

describe('resumen', () => {
  it('separa atendidos, ausentes, sin marcar, próximos y cancelados', () => {
    const r = resumir([
      { estado: 'completado', origen: 'paciente', pasado: 1, turnos: '6', minutos: '180' },
      { estado: 'realizado', origen: 'agenda', pasado: 1, turnos: 2, minutos: 60 },
      { estado: 'ausente', origen: 'paciente', pasado: 1, turnos: 2, minutos: 60 },
      { estado: 'confirmado', origen: 'agenda', pasado: 1, turnos: 1, minutos: 30 },
      { estado: 'pendiente', origen: 'paciente', pasado: 0, turnos: 4, minutos: 120 },
      { estado: 'cancelado_paciente', origen: 'paciente', pasado: 1, turnos: 3, minutos: 90 },
      { estado: 'cancelado_clinica', origen: 'agenda', pasado: 0, turnos: 1, minutos: 30 },
      { estado: 'cancelado', origen: 'agenda', pasado: 1, turnos: 1, minutos: 30 },
    ])
    expect(r).toEqual({
      total: 20,
      turnos: 15,
      atendidos: 8,
      ausentes: 2,
      sin_marcar: 1,
      proximos: 4,
      cancelados: 5,
      cancelados_paciente: 4,
      cancelados_clinica: 1,
      online: 12,
      agenda: 3,
      horas: 7.5,
      tasa_asistencia: 80,
      tasa_cancelacion: 25,
      porcentaje_online: 80,
    })
  })

  it('sin datos las tasas quedan en null, no en 0', () => {
    expect(resumir([])).toMatchObject({ total: 0, horas: 0, tasa_asistencia: null, tasa_cancelacion: null, porcentaje_online: null })
  })

  it('cuenta recetas y mensajes por estado', () => {
    expect(resumirSolicitudes(
      [
        { tipo: 'urgente', estado: 'enviada', total: 2 },
        { tipo: 'estandar', estado: 'leida', total: 1 },
        { tipo: 'estandar', estado: 'resuelta', total: 5 },
        { tipo: 'urgente', estado: 'rechazada', total: 1 },
      ],
      [
        { estado: 'enviada', total: 2 },
        { estado: 'respondida', total: 3 },
        { estado: 'cerrada', total: 1 },
      ]
    )).toEqual({
      recetas: { total: 9, urgentes: 3, pendientes: 3, resueltas: 5, rechazadas: 1 },
      mensajes: { total: 6, respondidos: 4, pendientes: 2 },
    })
  })
})

describe('reporteMedico', () => {
  it('solo para médicos con perfil', async () => {
    await expect(service.reporteMedico({ ...medico, requesterRol: 'gerente' })).rejects.toMatchObject({ status: 403 })
    medicosRepo.findMedicoByUserId.mockResolvedValueOnce(null)
    await expect(service.reporteMedico(medico)).rejects.toMatchObject({ status: 404 })
  })

  it('rechaza un período inválido antes de consultar', async () => {
    await expect(service.reporteMedico({ ...medico, desde: '2026-12-31', hasta: '2026-12-01' })).rejects.toMatchObject({ status: 400 })
    expect(repo.resumenPorEstado).not.toHaveBeenCalled()
  })

  it('consulta solo los turnos del médico y compara con el período anterior', async () => {
    repo.resumenPorEstado
      .mockResolvedValueOnce([{ estado: 'completado', origen: 'paciente', pasado: 1, turnos: 4, minutos: 120 }])
      .mockResolvedValueOnce([{ estado: 'completado', origen: 'agenda', pasado: 1, turnos: 2, minutos: 60 }])
    repo.pacientes.mockResolvedValue({ unicos: '5', nuevos: '2' })
    repo.porDiaSemana.mockResolvedValue([{ dia: 0, turnos: '3' }, { dia: 4, turnos: 1 }])
    repo.porHora.mockResolvedValue([{ hora: 9, turnos: '2' }])
    repo.porTipoTurno.mockResolvedValue([{ id_tipo_turno: null, nombre: 'Sin tipo', turnos: '4', atendidos: '4', ausentes: '0', cancelados: '0' }])

    const r = await service.reporteMedico({ ...medico, desde: '2026-12-01', hasta: '2026-12-07' })

    const alcance = { tipo: 'medico', idMedico: 5 }
    expect(repo.resumenPorEstado).toHaveBeenNthCalledWith(1, { alcance, desde: '2026-12-01', hasta: '2026-12-07' })
    expect(repo.resumenPorEstado).toHaveBeenNthCalledWith(2, { alcance, desde: '2026-11-24', hasta: '2026-11-30' })
    expect(repo.serie).toHaveBeenCalledWith({ alcance, desde: '2026-12-01', hasta: '2026-12-07', agrupacion: 'dia' })
    expect(repo.recetasPorEstado).toHaveBeenCalledWith({ idMedico: 5, desde: '2026-12-01', hasta: '2026-12-07' })

    expect(r.alcance).toBe('medico')
    expect(r.resumen).toMatchObject({ turnos: 4, atendidos: 4, online: 4 })
    expect(r.anterior).toMatchObject({ desde: '2026-11-24', hasta: '2026-11-30', turnos: 2, online: 0 })
    expect(r.pacientes).toEqual({ unicos: 5, nuevos: 2, recurrentes: 3 })
    expect(r.serie).toHaveLength(7)
    expect(r.por_dia_semana).toHaveLength(7)
    expect(r.por_dia_semana[0]).toEqual({ dia: 0, nombre: 'Lunes', turnos: 3 })
    expect(r.por_dia_semana[6]).toEqual({ dia: 6, nombre: 'Domingo', turnos: 0 })
    expect(r.por_hora).toEqual([{ hora: 9, turnos: 2 }])
    expect(r.por_tipo[0]).toMatchObject({ nombre: 'Sin tipo', turnos: 4, atendidos: 4 })
  })

  it('muestra cuánto del tope de turnos online del mes se usó', async () => {
    const r = await service.reporteMedico(medico)
    expect(turnosRepo.countTurnosPacienteDelMes).toHaveBeenCalledWith({ idMedico: 5, fecha: '2026-12-15' })
    expect(r.plan).toEqual({
      nombre: 'Agenda',
      cubierto_por_gerente: false,
      limite_turnos_mes: 350,
      turnos_online_mes: 70,
      porcentaje_usado: 20,
    })
  })

  it('sin tope el porcentaje es null; con membresía vencida no hay plan', async () => {
    membresias.assertMembershipNotExpiredByMedicoId.mockResolvedValueOnce({ plan_nombre: 'Clínica', limite_turnos_mes: null, origen: 'gerente' })
    const sinTope = await service.reporteMedico(medico)
    expect(sinTope.plan).toMatchObject({ limite_turnos_mes: null, porcentaje_usado: null, cubierto_por_gerente: true })

    membresias.assertMembershipNotExpiredByMedicoId.mockRejectedValueOnce(Object.assign(new Error('vencida'), { status: 402 }))
    const vencida = await service.reporteMedico(medico)
    expect(vencida.plan).toBeNull()
    expect(vencida.resumen).toBeDefined()
  })
})

describe('reporteGerente', () => {
  it('solo para gerentes con perfil', async () => {
    await expect(service.reporteGerente({ ...gerente, requesterRol: 'medico' })).rejects.toMatchObject({ status: 403 })
    gerentesRepo.findGerenteByUserId.mockResolvedValueOnce(null)
    await expect(service.reporteGerente(gerente)).rejects.toMatchObject({ status: 404 })
  })

  it('valida los filtros y que la clínica sea suya', async () => {
    await expect(service.reporteGerente({ ...gerente, idClinica: 'abc' })).rejects.toMatchObject({ status: 400 })
    await expect(service.reporteGerente({ ...gerente, idMedico: '-3' })).rejects.toMatchObject({ status: 400 })
    gerentesRepo.findClinicaOwnedByGerente.mockResolvedValueOnce(null)
    await expect(service.reporteGerente({ ...gerente, idClinica: '99' })).rejects.toMatchObject({ status: 404 })
    expect(gerentesRepo.findClinicaOwnedByGerente).toHaveBeenCalledWith({ idGerente: 2, idClinica: 99 })
  })

  it('el alcance es el de sus clínicas, con los filtros elegidos', async () => {
    repo.porMedico.mockResolvedValue([{ id_medico: 3, nombre: 'Ana', apellido: 'Paz', turnos: '8', atendidos: '6', ausentes: '1', cancelados: '2', horas: '4.0', pacientes: '7' }])
    repo.listMedicosDeGerente.mockResolvedValue([{ id_medico: 3, nombre: 'Ana', apellido: 'Paz' }])

    const r = await service.reporteGerente({ ...gerente, idClinica: '11', idMedico: '3' })

    const alcance = { tipo: 'gerente', idGerente: 2, idClinica: 11, idMedico: 3 }
    expect(repo.resumenPorEstado).toHaveBeenCalledWith(expect.objectContaining({ alcance }))
    expect(repo.porMedico).toHaveBeenCalledWith(expect.objectContaining({ alcance }))
    expect(r.alcance).toBe('gerente')
    expect(r.por_medico[0]).toMatchObject({ turnos: 8, horas: 4, pacientes: 7 })
    expect(r.filtros).toEqual({
      id_clinica: 11,
      id_medico: 3,
      clinicas: [{ id_clinica: 11, nombre: 'Sur' }],
      medicos: [{ id_medico: 3, nombre: 'Ana', apellido: 'Paz' }],
    })
    expect(r.solicitudes).toBeUndefined()
    expect(r.plan).toBeUndefined()
  })

  it('sin filtros no chequea clínica y usa todas las suyas', async () => {
    await service.reporteGerente(gerente)
    expect(gerentesRepo.findClinicaOwnedByGerente).not.toHaveBeenCalled()
    expect(repo.serie).toHaveBeenCalledWith(expect.objectContaining({
      alcance: { tipo: 'gerente', idGerente: 2, idClinica: null, idMedico: null },
    }))
  })
})

describe('alcance SQL del repositorio', () => {
  const realRepo = jest.requireActual('../../../src/modules/reportes/reportes.repository')

  it('médico: solo sus turnos', () => {
    expect(realRepo.alcanceSql({ tipo: 'medico', idMedico: 5 })).toEqual({ sql: 't.id_medico = :idMedico', params: { idMedico: 5 } })
  })

  it('gerente: sus clínicas activas y los filtros opcionales', () => {
    const base = realRepo.alcanceSql({ tipo: 'gerente', idGerente: 2, idClinica: null, idMedico: null })
    expect(base.sql).toMatch(/gc\.id_gerente = :idGerente AND gc\.activo = 1/)
    expect(base.sql).not.toMatch(/:idClinica|:idMedico/)
    expect(base.params).toEqual({ idGerente: 2 })

    const filtrado = realRepo.alcanceSql({ tipo: 'gerente', idGerente: 2, idClinica: 11, idMedico: 3 })
    expect(filtrado.sql).toMatch(/t\.id_clinica = :idClinica AND t\.id_medico = :idMedico/)
    expect(filtrado.params).toEqual({ idGerente: 2, idClinica: 11, idMedico: 3 })
  })

  it('sin alcance válido no arma consulta', () => {
    expect(() => realRepo.alcanceSql({ tipo: 'paciente' })).toThrow()
    expect(() => realRepo.alcanceSql(null)).toThrow()
  })
})
