jest.mock('../../../src/modules/turnos/turnos.repository')
jest.mock('../../../src/modules/membresias/membresias.service')
jest.mock('../../../src/utils/mailer', () => require('../../mocks/mailer'))

const turnosRepo = require('../../../src/modules/turnos/turnos.repository')
const membresias = require('../../../src/modules/membresias/membresias.service')
const mailer = require('../../../src/utils/mailer')
const HttpError = require('../../../src/utils/httpError')
const { enviarRecordatorios, enHorarioDeEnvio } = require('../../../src/jobs/recordatorios')

const A_LAS = (h, m = 0) => new Date(2026, 9, 19, h, m)

const resumen = {
  id_medico: 3,
  paciente_nombre: 'Ana',
  paciente_apellido: 'Paz',
  paciente_email: 'ana@x.com',
  fecha: '20/10/2026',
  hora: '10:00',
  hora_fin: '10:30',
  clinica_nombre: 'Sala 1',
  clinica_direccion: 'Calle 1',
  clinica_link: null,
  clinica_ciudad: 'Rosario',
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  turnosRepo.findTurnosParaRecordatorio.mockResolvedValue([{ id_turno: 900, id_medico: 3 }])
  turnosRepo.reservarRecordatorio.mockResolvedValue(true)
  turnosRepo.liberarRecordatorio.mockResolvedValue()
  turnosRepo.findTurnoResumenById.mockResolvedValue(resumen)
  turnosRepo.findMedicoNotifInfoById.mockResolvedValue({ id_medico: 3, nombre: 'Juan', apellido: 'Gómez', email: 'doc@x.com' })
  membresias.assertMembershipNotExpiredByMedicoId.mockResolvedValue({ permite_recordatorios: 1 })
  mailer.sendTurnoRecordatorioEmail.mockResolvedValue()
})

describe('horario de envío', () => {
  it.each([[8, 59, false], [9, 0, true], [20, 59, true], [21, 0, false]])('%i:%i → %p', (h, m, esperado) => {
    expect(enHorarioDeEnvio(A_LAS(h, m))).toBe(esperado)
  })

  it('fuera de horario no consulta la base', async () => {
    await expect(enviarRecordatorios({ ahora: A_LAS(23) })).resolves.toEqual({ enviados: 0, fallidos: 0, sinPlan: 0 })
    expect(turnosRepo.findTurnosParaRecordatorio).not.toHaveBeenCalled()
  })
})

describe('enviarRecordatorios', () => {
  it('reserva el turno y manda el mail al paciente con lugar y horario', async () => {
    await expect(enviarRecordatorios({ ahora: A_LAS(10) })).resolves.toEqual({ enviados: 1, fallidos: 0, sinPlan: 0 })
    expect(turnosRepo.reservarRecordatorio).toHaveBeenCalledWith(900)
    expect(mailer.sendTurnoRecordatorioEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'ana@x.com',
      horaFin: '10:30',
      clinica: { nombre: 'Sala 1', direccion: 'Calle 1', link: null, ciudad: 'Rosario' },
      medico: expect.objectContaining({ email: 'doc@x.com' }),
    }))
  })

  it('si otra instancia ya lo reservó, no lo manda', async () => {
    turnosRepo.reservarRecordatorio.mockResolvedValue(false)
    await expect(enviarRecordatorios({ ahora: A_LAS(10) })).resolves.toEqual({ enviados: 0, fallidos: 0, sinPlan: 0 })
    expect(mailer.sendTurnoRecordatorioEmail).not.toHaveBeenCalled()
  })

  it('si el envío falla libera la reserva para reintentar', async () => {
    mailer.sendTurnoRecordatorioEmail.mockRejectedValueOnce(new Error('Resend caído'))
    await expect(enviarRecordatorios({ ahora: A_LAS(10) })).resolves.toEqual({ enviados: 0, fallidos: 1, sinPlan: 0 })
    expect(turnosRepo.liberarRecordatorio).toHaveBeenCalledWith(900)
  })

  it('no manda si el plan no incluye recordatorios (Agenda Inicial)', async () => {
    membresias.assertMembershipNotExpiredByMedicoId.mockResolvedValue({ permite_recordatorios: 0 })
    await expect(enviarRecordatorios({ ahora: A_LAS(10) })).resolves.toEqual({ enviados: 0, fallidos: 0, sinPlan: 1 })
    expect(turnosRepo.reservarRecordatorio).not.toHaveBeenCalled()
  })

  it('no manda si la membresía está vencida', async () => {
    membresias.assertMembershipNotExpiredByMedicoId.mockRejectedValue(new HttpError(402, 'vencida'))
    await expect(enviarRecordatorios({ ahora: A_LAS(10) })).resolves.toMatchObject({ enviados: 0, sinPlan: 1 })
  })

  it('consulta el plan una vez por profesional', async () => {
    turnosRepo.findTurnosParaRecordatorio.mockResolvedValue([
      { id_turno: 1, id_medico: 3 },
      { id_turno: 2, id_medico: 3 },
      { id_turno: 3, id_medico: 4 },
    ])
    await enviarRecordatorios({ ahora: A_LAS(10) })
    expect(membresias.assertMembershipNotExpiredByMedicoId).toHaveBeenCalledTimes(2)
    expect(mailer.sendTurnoRecordatorioEmail).toHaveBeenCalledTimes(3)
  })
})
