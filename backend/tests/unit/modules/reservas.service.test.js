jest.mock('../../../src/utils/mailer', () => require('../../mocks/mailer'))
jest.mock('../../../src/modules/reservas/reservas.repository')
jest.mock('../../../src/modules/pacientes/pacientes.repository')
jest.mock('../../../src/modules/acceso/acceso.service')
jest.mock('../../../src/modules/medicos/medicos.service')
jest.mock('../../../src/modules/turnos/turnos.service')
jest.mock('../../../src/modules/auth/auth.service')

const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const repo = require('../../../src/modules/reservas/reservas.repository')
const pacientesRepo = require('../../../src/modules/pacientes/pacientes.repository')
const acceso = require('../../../src/modules/acceso/acceso.service')
const medicosService = require('../../../src/modules/medicos/medicos.service')
const turnosService = require('../../../src/modules/turnos/turnos.service')
const authService = require('../../../src/modules/auth/auth.service')
const mailer = require('../../../src/utils/mailer')
const { firmarGestion, leerGestion } = require('../../../src/modules/reservas/gestion-token')
const service = require('../../../src/modules/reservas/reservas.service')

const medico = {
  id_medico: 5, id_usuario: 60, slug: 'ana-paz', nombre: 'Ana', apellido: 'Paz', tratamiento: 'Dra.',
  especialidad: 'Nutrición', ciudad: 'Rosario', bio: null, foto_url: null, permite_turnos: 1, visible: 1,
}
const turno = { id_clinica: 8, fecha: '2026-12-20', hora: '10:00', id_disponibilidad: 3, id_tipo_turno: 2, duracion_minutos: 30 }
const paciente = { dni: '30111222', nombre: 'Juan', apellido: 'Gómez', email: 'Juan@Mail.com', telefono: '3415551234', acepta_tyc: true }

const hash = (token, codigo) => crypto.createHash('sha256').update(`${token}:${codigo}`).digest('hex')
const TOKEN = 'a'.repeat(32)

function filaCodigo(extra = {}) {
  return {
    id_reserva_codigo: 9,
    token: TOKEN,
    id_medico: 5,
    email: 'juan@mail.com',
    dni: '30111222',
    codigo_hash: hash(TOKEN, '123456'),
    payload: { turno: { ...turno, motivo_consulta: null }, paciente: { ...paciente, email: 'juan@mail.com' }, id_tyc: null },
    intentos: 0,
    usado_en: null,
    vencido: 0,
    ...extra,
  }
}

const turnoGestion = {
  id_turno: 900, id_medico: 5, estado: 'pendiente', fecha: '2026-12-20', hora: '10:00', hora_fin: '10:30', futuro: 1,
  tipo_turno: 'Control', clinica_nombre: 'Centro', clinica_direccion: 'Calle 1', clinica_link: null, clinica_ciudad: 'Rosario',
  medico_nombre: 'Ana', medico_apellido: 'Paz', medico_tratamiento: 'Dra.', medico_slug: 'ana-paz',
  paciente_id_usuario: 99, paciente_nombre: 'Juan', paciente_email: 'juan@mail.com', password_definida: 0,
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  repo.findMedicoBySlug.mockResolvedValue(medico)
  pacientesRepo.findActiveTycByMedico.mockResolvedValue(null)
  pacientesRepo.findPacienteByDni.mockResolvedValue(null)
  pacientesRepo.findPacienteByUserId.mockResolvedValue({ id_paciente: 70 })
  acceso.medicoAtiendeEnClinica.mockResolvedValue(true)
  medicosService.verificarHorarioDisponible.mockResolvedValue({ duracionMinutos: 30 })
  repo.findUsuarioByEmail.mockResolvedValue(null)
  repo.contarCodigosRecientes.mockResolvedValue({ porEmail: 0, porDni: 0 })
  repo.findCodigo.mockResolvedValue(filaCodigo())
  repo.tomarCodigo.mockResolvedValue(true)
  repo.findTurnoGestion.mockResolvedValue(turnoGestion)
  authService.registerPaciente.mockResolvedValue({ id_usuario: 99 })
  turnosService.crearTurno.mockResolvedValue({ id_turno: 900, estado: 'pendiente' })
})

describe('perfil público', () => {
  it('muestra el profesional y sus términos', async () => {
    pacientesRepo.findActiveTycByMedico.mockResolvedValue({ id_tyc: 3, texto: 'Mis términos' })
    await expect(service.getPerfil({ slug: 'Ana-Paz' })).resolves.toMatchObject({
      id_medico: 5, nombre_completo: 'Dra. Ana Paz', especialidad: 'Nutrición', tyc: { id_tyc: 3, texto: 'Mis términos' },
    })
    expect(repo.findMedicoBySlug).toHaveBeenCalledWith('ana-paz')
  })

  it('no visible, sin turnos o slug inválido: 404 genérico', async () => {
    for (const fila of [null, { ...medico, visible: 0 }, { ...medico, permite_turnos: 0 }]) {
      repo.findMedicoBySlug.mockResolvedValueOnce(fila)
      await expect(service.getPerfil({ slug: 'ana-paz' })).rejects.toMatchObject({ status: 404, message: 'Este profesional no está tomando turnos online' })
    }
    await expect(service.getPerfil({ slug: '../x' })).rejects.toMatchObject({ status: 404 })
  })
})

describe('pedir código', () => {
  const pedir = (extra = {}) => service.pedirCodigo({ slug: 'ana-paz', turno, paciente, ip: '1.2.3.4', ...extra })

  it('DNI nuevo: valida el horario, guarda el pedido y manda el código al email escrito', async () => {
    const r = await pedir()
    expect(r).toMatchObject({ email_destino: 'j***n@mail.com', email_registrado: false, vence_en_minutos: 10 })
    expect(r.token).toMatch(/^[a-f0-9]{32}$/)
    expect(medicosService.verificarHorarioDisponible).toHaveBeenCalledWith(expect.objectContaining({
      idMedico: 5, idClinica: 8, fecha: '2026-12-20', hora: '10:00', permitirPasado: false,
    }))
    const guardado = repo.insertarCodigo.mock.calls[0][0]
    expect(guardado).toMatchObject({ token: r.token, idMedico: 5, email: 'juan@mail.com', dni: '30111222', ip: '1.2.3.4', minutosVigencia: 10 })
    expect(guardado.payload.paciente).toMatchObject({ nombre: 'Juan', email: 'juan@mail.com', telefono: '+5493415551234' })

    const mail = mailer.sendCodigoReservaEmail.mock.calls[0][0]
    expect(mail).toMatchObject({ to: 'juan@mail.com', fecha: '20/12/2026', hora: '10:00' })
    expect(mail.codigo).toMatch(/^\d{6}$/)
    expect(guardado.codigoHash).toBe(hash(r.token, mail.codigo))
  })

  it('DNI con cuenta: el código va al email de la cuenta y no se revela ningún dato', async () => {
    pacientesRepo.findPacienteByDni.mockResolvedValue({ id_paciente: 70, id_usuario: 99, nombre: 'Juan', apellido: 'Gómez' })
    repo.findUsuarioPaciente.mockResolvedValue({ id_usuario: 99, email: 'jgomez@otro.com', activo: 1 })
    const r = await pedir()
    expect(r).toEqual(expect.objectContaining({ email_destino: 'j***z@otro.com', email_registrado: true }))
    expect(JSON.stringify(r)).not.toMatch(/Gómez|jgomez/)
    expect(mailer.sendCodigoReservaEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'jgomez@otro.com' }))
  })

  it('DNI cargado a mano sin email: usa el email escrito', async () => {
    pacientesRepo.findPacienteByDni.mockResolvedValue({ id_paciente: 70, id_usuario: 99 })
    repo.findUsuarioPaciente.mockResolvedValue({ id_usuario: 99, email: 'paciente.30111222@sin-email.local', activo: 1 })
    await expect(pedir()).resolves.toMatchObject({ email_destino: 'j***n@mail.com', email_registrado: false })
  })

  it('un email de otra cuenta se rechaza', async () => {
    repo.findUsuarioByEmail.mockResolvedValue({ id_usuario: 50, dni: '1' })
    await expect(pedir()).rejects.toMatchObject({ status: 409, message: 'Ese email ya está registrado con otro DNI. Iniciá sesión o usá otro email.' })
    expect(mailer.sendCodigoReservaEmail).not.toHaveBeenCalled()
  })

  it('exige aceptar los términos de Agisad y los del profesional', async () => {
    await expect(pedir({ paciente: { ...paciente, acepta_tyc: false } })).rejects.toMatchObject({ status: 400 })
    pacientesRepo.findActiveTycByMedico.mockResolvedValue({ id_tyc: 3 })
    await expect(pedir()).rejects.toMatchObject({ status: 400, message: 'Tenés que aceptar los términos de Dra. Ana Paz' })
    await expect(pedir({ id_tyc: 3 })).resolves.toBeTruthy()
    expect(repo.insertarCodigo.mock.calls[0][0].payload.id_tyc).toBe(3)
  })

  it('valida datos y turno', async () => {
    await expect(pedir({ paciente: { ...paciente, telefono: '' } })).rejects.toMatchObject({ status: 400 })
    await expect(pedir({ paciente: { ...paciente, email: 'x' } })).rejects.toMatchObject({ status: 400 })
    await expect(pedir({ turno: { ...turno, hora: 'mañana' } })).rejects.toMatchObject({ status: 400 })
    acceso.medicoAtiendeEnClinica.mockResolvedValueOnce(false)
    await expect(pedir()).rejects.toMatchObject({ status: 400 })
  })

  it('si el horario ya no está libre no manda código', async () => {
    const HttpError = require('../../../src/utils/httpError')
    medicosService.verificarHorarioDisponible.mockRejectedValue(new HttpError(409, 'Ese horario ya no está disponible'))
    await expect(pedir()).rejects.toMatchObject({ status: 409 })
    expect(repo.insertarCodigo).not.toHaveBeenCalled()
  })

  it('limita los códigos seguidos', async () => {
    repo.contarCodigosRecientes.mockResolvedValue({ porEmail: 3, porDni: 0 })
    await expect(pedir()).rejects.toMatchObject({ status: 429 })
    repo.contarCodigosRecientes.mockResolvedValue({ porEmail: 0, porDni: 5 })
    await expect(pedir()).rejects.toMatchObject({ status: 429 })
  })

  it('si no sale el mail avisa', async () => {
    mailer.sendCodigoReservaEmail.mockRejectedValueOnce(new Error('resend'))
    await expect(pedir()).rejects.toMatchObject({ status: 502 })
  })
})

describe('confirmar', () => {
  const confirmar = (codigo = '123456', extra = {}) => service.confirmar({ slug: 'ana-paz', token: TOKEN, codigo, ip: '1.2.3.4', ...extra })

  it('DNI nuevo: crea el paciente sin contraseña elegida y reserva como paciente', async () => {
    const r = await confirmar(' 123 456 ')
    expect(authService.registerPaciente).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'juan@mail.com', dni: '30111222', nombre: 'Juan', apellido: 'Gómez', acepta_tyc: true }),
      { requireAceptaTyc: true, autoVerificarEmail: true },
    )
    expect(repo.marcarPasswordPendiente).toHaveBeenCalledWith(99)
    expect(turnosService.crearTurno).toHaveBeenCalledWith(
      expect.objectContaining({ id_medico: 5, id_clinica: 8, fecha: '2026-12-20', hora: '10:00' }),
      { rol: 'paciente', idUsuario: 99 },
    )
    expect(r).toMatchObject({ id_turno: 900, turno: { profesional: 'Dra. Ana Paz', puede_cancelar: true }, cuenta: { tiene_password: false, email: 'j***n@mail.com' } })
    expect(leerGestion(r.gestion_token)).toBe(900)
  })

  it('DNI existente: no crea otro paciente ni toca sus datos', async () => {
    pacientesRepo.findPacienteByDni.mockResolvedValue({ id_paciente: 70, id_usuario: 99 })
    repo.findUsuarioPaciente.mockResolvedValue({ id_usuario: 99, email: 'juan@mail.com', activo: 1 })
    await confirmar()
    expect(authService.registerPaciente).not.toHaveBeenCalled()
    expect(repo.actualizarEmailDeRelleno).not.toHaveBeenCalled()
    expect(turnosService.crearTurno).toHaveBeenCalledWith(expect.anything(), { rol: 'paciente', idUsuario: 99 })
  })

  it('DNI sin email: guarda el email confirmado', async () => {
    pacientesRepo.findPacienteByDni.mockResolvedValue({ id_paciente: 70, id_usuario: 99 })
    repo.findUsuarioPaciente.mockResolvedValue({ id_usuario: 99, email: 'paciente.30111222@sin-email.local', activo: 1 })
    await confirmar()
    expect(repo.actualizarEmailDeRelleno).toHaveBeenCalledWith({ idUsuario: 99, email: 'juan@mail.com' })
  })

  it('registra la aceptación de los términos del profesional', async () => {
    repo.findCodigo.mockResolvedValue(filaCodigo({ payload: { ...filaCodigo().payload, id_tyc: 3 } }))
    await confirmar()
    expect(pacientesRepo.insertPacienteTycAceptacion).toHaveBeenCalledWith({ idPaciente: 70, idMedico: 5, idTyc: 3, ip: '1.2.3.4' })
  })

  it('código incorrecto suma un intento', async () => {
    await expect(confirmar('654321')).rejects.toMatchObject({ status: 400, message: 'El código no es correcto.' })
    expect(repo.sumarIntento).toHaveBeenCalledWith(9)
    expect(repo.tomarCodigo).not.toHaveBeenCalled()
  })

  it('vencido, usado, de otro profesional o con demasiados intentos', async () => {
    repo.findCodigo.mockResolvedValueOnce(filaCodigo({ vencido: 1 }))
    await expect(confirmar()).rejects.toMatchObject({ status: 400 })
    repo.findCodigo.mockResolvedValueOnce(filaCodigo({ usado_en: '2026-12-15' }))
    await expect(confirmar()).rejects.toMatchObject({ status: 409 })
    repo.findCodigo.mockResolvedValueOnce(filaCodigo({ id_medico: 6 }))
    await expect(confirmar()).rejects.toMatchObject({ status: 400 })
    repo.findCodigo.mockResolvedValueOnce(filaCodigo({ intentos: 5 }))
    await expect(confirmar()).rejects.toMatchObject({ status: 429 })
    repo.findCodigo.mockResolvedValueOnce(null)
    await expect(confirmar()).rejects.toMatchObject({ status: 400 })
    await expect(confirmar('12')).rejects.toMatchObject({ status: 400 })
    await expect(confirmar('123456', { token: 'corto' })).rejects.toMatchObject({ status: 400 })
    expect(turnosService.crearTurno).not.toHaveBeenCalled()
  })

  it('dos confirmaciones a la vez: solo una reserva', async () => {
    repo.tomarCodigo.mockResolvedValue(false)
    await expect(confirmar()).rejects.toMatchObject({ status: 409 })
    expect(turnosService.crearTurno).not.toHaveBeenCalled()
  })

  it('si el turno ya no se puede reservar, libera el código', async () => {
    const HttpError = require('../../../src/utils/httpError')
    turnosService.crearTurno.mockRejectedValue(new HttpError(409, 'Ese horario ya fue tomado por otro turno'))
    await expect(confirmar()).rejects.toMatchObject({ status: 409, message: 'Ese horario ya fue tomado por otro turno' })
    expect(repo.liberarCodigo).toHaveBeenCalledWith(9)
  })
})

describe('Tu turno (link del mail)', () => {
  const token = () => firmarGestion(900)

  it('muestra el turno', async () => {
    const r = await service.getTurno({ token: token() })
    expect(repo.findTurnoGestion).toHaveBeenCalledWith(900)
    expect(r.turno).toMatchObject({ fecha: '2026-12-20', hora: '10:00', profesional: 'Dra. Ana Paz', link_reservas: '/reservar/ana-paz', puede_cancelar: true })
    expect(r.cuenta).toEqual({ tiene_password: false, email: 'j***n@mail.com' })
  })

  it('link inválido: 404', async () => {
    await expect(service.getTurno({ token: 'x' })).rejects.toMatchObject({ status: 404 })
    repo.findTurnoGestion.mockResolvedValueOnce(null)
    await expect(service.getTurno({ token: token() })).rejects.toMatchObject({ status: 404 })
  })

  it('cancela como el paciente del turno', async () => {
    await service.cancelarTurno({ token: token(), motivo: 'Viaje' })
    expect(turnosService.cancelarPorPaciente).toHaveBeenCalledWith({ idTurno: 900, motivo: 'Viaje', requesterIdUsuario: 99, requesterRol: 'paciente' })
  })

  it('no cancela un turno pasado o ya cancelado', async () => {
    repo.findTurnoGestion.mockResolvedValueOnce({ ...turnoGestion, futuro: 0 })
    await expect(service.cancelarTurno({ token: token() })).rejects.toMatchObject({ status: 409 })
    repo.findTurnoGestion.mockResolvedValueOnce({ ...turnoGestion, estado: 'cancelado_paciente' })
    await expect(service.cancelarTurno({ token: token() })).rejects.toMatchObject({ status: 409 })
    expect(turnosService.cancelarPorPaciente).not.toHaveBeenCalled()
  })

  it('crear mi cuenta: guarda la contraseña y devuelve el email para entrar', async () => {
    repo.definirPassword.mockResolvedValue(true)
    await expect(service.crearCuenta({ token: token(), password: 'Clave1234' })).resolves.toEqual({ ok: true, email: 'juan@mail.com' })
    const { idUsuario, passwordHash } = repo.definirPassword.mock.calls[0][0]
    expect(idUsuario).toBe(99)
    await expect(bcrypt.compare('Clave1234', passwordHash)).resolves.toBe(true)
  })

  it('crear mi cuenta: si ya tiene contraseña o es débil, no', async () => {
    repo.findTurnoGestion.mockResolvedValueOnce({ ...turnoGestion, password_definida: 1 })
    await expect(service.crearCuenta({ token: token(), password: 'Clave1234' })).rejects.toMatchObject({ status: 409 })
    await expect(service.crearCuenta({ token: token(), password: '123' })).rejects.toMatchObject({ status: 400 })
    repo.definirPassword.mockResolvedValue(false)
    await expect(service.crearCuenta({ token: token(), password: 'Clave1234' })).rejects.toMatchObject({ status: 409 })
  })
})

describe('mi link de reservas', () => {
  const yo = { requesterIdUsuario: 60, requesterRol: 'medico' }

  it('devuelve el link y si está activo', async () => {
    repo.findSlugByUserId.mockResolvedValue({ id_medico: 5, slug: 'ana-paz', nombre: 'Ana', apellido: 'Paz' })
    await expect(service.getMiLink(yo)).resolves.toEqual({ slug: 'ana-paz', url: expect.stringMatching(/\/reservar\/ana-paz$/), activo: true })
    repo.findMedicoBySlug.mockResolvedValueOnce({ ...medico, visible: 0 })
    await expect(service.getMiLink(yo)).resolves.toMatchObject({ activo: false })
  })

  it('si no tenía link se lo genera', async () => {
    repo.findSlugByUserId.mockResolvedValue({ id_medico: 5, slug: null, nombre: 'Ana', apellido: 'Paz' })
    repo.listSlugsParecidos.mockResolvedValue([])
    repo.updateSlug.mockResolvedValue(true)
    await expect(service.getMiLink(yo)).resolves.toMatchObject({ slug: 'ana-paz' })
    expect(repo.updateSlug).toHaveBeenCalledWith({ idMedico: 5, slug: 'ana-paz' })
  })

  it('cambiar el link: valida formato y que no esté tomado', async () => {
    repo.findSlugByUserId.mockResolvedValue({ id_medico: 5, slug: 'ana-paz' })
    repo.updateSlug.mockResolvedValue(true)
    await service.guardarMiLink({ ...yo, slug: ' Dra-Ana ' })
    expect(repo.updateSlug).toHaveBeenCalledWith({ idMedico: 5, slug: 'dra-ana' })

    await expect(service.guardarMiLink({ ...yo, slug: 'dra ana' })).rejects.toMatchObject({ status: 400 })
    repo.updateSlug.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }))
    await expect(service.guardarMiLink({ ...yo, slug: 'juan-gomez' })).rejects.toMatchObject({ status: 409 })
  })

  it('solo profesionales', async () => {
    await expect(service.getMiLink({ requesterIdUsuario: 1, requesterRol: 'gerente' })).rejects.toMatchObject({ status: 403 })
  })
})

describe('enmascarar email', () => {
  it('deja ver solo la primera y la última letra', () => {
    expect(service.enmascararEmail('ana.paz@gmail.com')).toBe('a***z@gmail.com')
    expect(service.enmascararEmail('ab@x.com')).toBe('a***@x.com')
    expect(service.enmascararEmail('a@x.com')).toBe('a***@x.com')
    expect(service.enmascararEmail('raro')).toBe('')
  })
})
