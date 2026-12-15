jest.mock('../../../src/modules/notificaciones/notificaciones.repository')
jest.mock('../../../src/modules/notificaciones/notificaciones.service')
jest.mock('../../../src/modules/reservas/reservas.repository')

const repo = require('../../../src/modules/notificaciones/notificaciones.repository')
const notificaciones = require('../../../src/modules/notificaciones/notificaciones.service')
const reservasRepo = require('../../../src/modules/reservas/reservas.repository')
const { correrAvisos, enHorario } = require('../../../src/jobs/avisos')

const A_LAS = (h) => new Date(2026, 11, 15, h, 0)

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  repo.membresiasPorVencer.mockResolvedValue([
    { id_usuario: 60, email: 'doc@x.com', rol: 'medico', es_trial: 1, vence: '2026-12-19' },
    { id_usuario: 70, email: 'ger@x.com', rol: 'gerente', es_trial: 0, vence: '2026-12-20' },
  ])
  repo.borrarLeidasViejas.mockResolvedValue(4)
  reservasRepo.borrarCodigosViejos.mockResolvedValue(2)
})

describe('avisos periódicos', () => {
  it('solo corre de 9 a 21', async () => {
    expect(enHorario(A_LAS(8))).toBe(false)
    expect(enHorario(A_LAS(9))).toBe(true)
    expect(enHorario(A_LAS(20))).toBe(true)
    expect(enHorario(A_LAS(21))).toBe(false)
    await expect(correrAvisos({ ahora: A_LAS(23) })).resolves.toEqual({ omitido: true })
    expect(repo.membresiasPorVencer).not.toHaveBeenCalled()
  })

  it('avisa las membresías y pruebas que vencen en 5 días, una vez por fecha', async () => {
    await expect(correrAvisos({ ahora: A_LAS(10) })).resolves.toEqual({ membresias: 2, borradas: 4, codigos: 2 })
    expect(repo.membresiasPorVencer).toHaveBeenCalledWith(5)
    expect(notificaciones.avisarProfesional).toHaveBeenCalledWith(expect.objectContaining({
      idUsuario: 60,
      email: 'doc@x.com',
      tipo: 'membresia',
      titulo: 'Tu prueba gratis termina el 19/12/2026',
      link: '/medico?tab=configuracion',
      clave: 'membresia_vence:2026-12-19',
    }))
    expect(notificaciones.avisarProfesional).toHaveBeenCalledWith(expect.objectContaining({
      idUsuario: 70,
      titulo: 'Tu membresía vence el 20/12/2026',
      link: '/gerente',
      clave: 'membresia_vence:2026-12-20',
    }))
    expect(repo.borrarLeidasViejas).toHaveBeenCalledWith(90)
  })

  it('si falla la consulta de membresías igual limpia los avisos viejos', async () => {
    repo.membresiasPorVencer.mockRejectedValue(new Error('db'))
    await expect(correrAvisos({ ahora: A_LAS(10) })).resolves.toEqual({ membresias: 0, borradas: 4, codigos: 2 })
  })
})
