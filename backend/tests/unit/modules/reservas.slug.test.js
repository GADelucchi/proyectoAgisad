jest.mock('../../../src/modules/reservas/reservas.repository')

const repo = require('../../../src/modules/reservas/reservas.repository')
const { slugify, slugValido, slugLibre, asignarSlug, asignarSlugsFaltantes } = require('../../../src/modules/reservas/slug')
const { firmarGestion, leerGestion, linkGestion } = require('../../../src/modules/reservas/gestion-token')

beforeEach(() => {
  repo.listSlugsParecidos.mockResolvedValue([])
  repo.updateSlug.mockResolvedValue(true)
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('slug del link de reservas', () => {
  it('nombre-apellido sin acentos ni símbolos', () => {
    expect(slugify('María José  Pérez Núñez')).toBe('maria-jose-perez-nunez')
    expect(slugify("  O'Connor, Ñandú!! ")).toBe('o-connor-nandu')
    expect(slugify('')).toBe('')
  })

  it('valida el formato que puede elegir el profesional', () => {
    expect(slugValido('dra-ana-paz')).toBe(true)
    expect(slugValido('ana2')).toBe(true)
    for (const malo of ['ab', 'Ana-Paz', 'ana paz', '-ana', 'ana-', 'ana--paz', 'añá', 'a'.repeat(61), null]) {
      expect(slugValido(malo)).toBe(false)
    }
  })

  it('si está tomado agrega -2, -3...', async () => {
    await expect(slugLibre('Ana', 'Paz')).resolves.toBe('ana-paz')
    repo.listSlugsParecidos.mockResolvedValue(['ana-paz', 'ana-paz-2'])
    await expect(slugLibre('Ana', 'Paz')).resolves.toBe('ana-paz-3')
    expect(repo.listSlugsParecidos).toHaveBeenCalledWith('ana-paz')
  })

  it('nombres muy cortos o vacíos igual tienen link', async () => {
    await expect(slugLibre('', '')).resolves.toBe('profesional')
    await expect(slugLibre('Li', '')).resolves.toBe('profesional-li')
  })

  it('reintenta si otro alta tomó el mismo link al mismo tiempo', async () => {
    repo.updateSlug
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }))
      .mockResolvedValueOnce(true)
    repo.listSlugsParecidos.mockResolvedValueOnce([]).mockResolvedValueOnce(['ana-paz'])
    await expect(asignarSlug({ idMedico: 5, nombre: 'Ana', apellido: 'Paz' })).resolves.toBe('ana-paz-2')
    expect(repo.updateSlug).toHaveBeenLastCalledWith({ idMedico: 5, slug: 'ana-paz-2' })
  })

  it('al arrancar completa los que faltan y no rompe si falla', async () => {
    repo.listMedicosSinSlug.mockResolvedValue([{ id_medico: 1, nombre: 'Ana', apellido: 'Paz' }, { id_medico: 2, nombre: 'Juan', apellido: 'Gómez' }])
    await expect(asignarSlugsFaltantes()).resolves.toBe(2)
    expect(repo.updateSlug).toHaveBeenCalledWith({ idMedico: 2, slug: 'juan-gomez' })

    repo.listMedicosSinSlug.mockRejectedValue(new Error('db'))
    await expect(asignarSlugsFaltantes()).resolves.toBe(0)
  })
})

describe('link firmado del turno', () => {
  it('ida y vuelta', () => {
    expect(leerGestion(firmarGestion(900))).toBe(900)
    expect(linkGestion(900)).toMatch(/\/turno\/[\w-]+\.[\w-]+\.[\w-]+$/)
  })

  it('rechaza tokens de sesión, adulterados o basura', () => {
    const jwt = require('jsonwebtoken')
    expect(leerGestion(jwt.sign({ idUsuario: 1, rol: 'paciente' }, process.env.JWT_SECRET))).toBeNull()
    expect(leerGestion(jwt.sign({ p: 'turno', t: 900 }, 'otro-secret'))).toBeNull()
    expect(leerGestion(jwt.sign({ p: 'turno', t: 'x' }, process.env.JWT_SECRET))).toBeNull()
    expect(leerGestion(`${firmarGestion(900)}x`)).toBeNull()
    expect(leerGestion('')).toBeNull()
    expect(leerGestion(undefined)).toBeNull()
  })
})
