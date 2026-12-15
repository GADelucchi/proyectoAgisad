/**
 * El mailer decide su modo (simulado / roto / resend) al cargarse, según el
 * entorno. Cada caso lo carga en un registro aislado con el entorno que
 * necesita y un SDK de Resend falso.
 */
const mockSend = jest.fn()

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send: mockSend } })),
}))

function loadMailer(envOverrides = {}) {
  const previous = {}
  for (const [key, value] of Object.entries(envOverrides)) {
    previous[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }

  let mailer
  try {
    jest.isolateModules(() => {
      mailer = require('../../../src/utils/mailer')
    })
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  return mailer
}

const RESEND_OK = { NODE_ENV: 'production', RESEND_API_KEY: 're_test_123456', MAIL_FROM: 'Agisad <no-reply@agisad.test>' }

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockSend.mockReset()
  mockSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null })
})

describe('modo simulado (development)', () => {
  it('no llama a Resend e imprime el mail', async () => {
    const mailer = loadMailer({ NODE_ENV: 'development' })
    await mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '123456' })

    expect(mockSend).not.toHaveBeenCalled()
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('EMAIL SIMULADO'))
  })
})

describe('modo roto (falta configuración fuera de development)', () => {
  it.each([
    ['sin API key', { NODE_ENV: 'production', RESEND_API_KEY: undefined }, /falta RESEND_API_KEY/],
    ['API key que no es de Resend', { NODE_ENV: 'production', RESEND_API_KEY: 'SG.abc' }, /no parece de Resend/],
    ['sin MAIL_FROM', { ...RESEND_OK, MAIL_FROM: undefined }, /Falta MAIL_FROM/],
  ])('%s: falla ruidosamente en cada envío', async (_caso, env, motivo) => {
    const mailer = loadMailer(env)

    await expect(mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '1' })).rejects.toThrow(motivo)
    expect(mockSend).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('LOS MAILS NO SE VAN A ENVIAR'))
  })
})

describe('modo resend', () => {
  it('envía con el remitente y destinatario correctos', async () => {
    const mailer = loadMailer(RESEND_OK)
    await mailer.sendPasswordResetEmail({ to: 'a@x.com', token: 'abc' })

    expect(mockSend).toHaveBeenCalledWith({
      from: 'Agisad <no-reply@agisad.test>',
      to: ['a@x.com'],
      subject: '[Notificación] Recuperación de contraseña',
      text: expect.stringContaining('http://localhost:5173/nueva-password/abc'),
    })
  })

  it('propaga el error cuando Resend rechaza el envío', async () => {
    mockSend.mockResolvedValue({ data: null, error: { message: 'domain not verified' } })
    const mailer = loadMailer(RESEND_OK)
    await expect(mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '1' })).rejects.toThrow('Resend rechazó el envío: domain not verified')
  })

  it('propaga errores de red', async () => {
    mockSend.mockRejectedValue(new Error('ETIMEDOUT'))
    const mailer = loadMailer(RESEND_OK)
    await expect(mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '1' })).rejects.toThrow('ETIMEDOUT')
  })

  it('todos los mails salen de MAIL_FROM, aunque sigan cargadas las variables viejas', async () => {
    const mailer = loadMailer({ ...RESEND_OK, MAIL_FROM_RECETAS: 'recetas@agisad.test', MAIL_FROM_TURNOS: 'turnos@agisad.test' })
    const medico = { nombre: 'Juan', apellido: 'Gómez' }
    const paciente = { nombre: 'Ana', apellido: 'Paz' }

    await mailer.sendRecetaSolicitudEmail({ to: 'd@x.com', medico, paciente, tipo: 'urgente', items: [{ medicamento: 'Ibuprofeno', dosis: '400mg' }] })
    await mailer.sendTurnoNuevoEmail({ to: 'd@x.com', medico, paciente, fecha: '20/10/2026', hora: '10:00' })
    await mailer.sendSolicitudConsultorioEmail({ to: 'o@x.com', medico, consultorio: { nombre: 'Sala 1' } })

    expect(mockSend.mock.calls.map(([mail]) => mail.from)).toEqual([
      'Agisad <no-reply@agisad.test>',
      'Agisad <no-reply@agisad.test>',
      'Agisad <no-reply@agisad.test>',
    ])
  })

  it('una dirección sola en MAIL_FROM se envía con el nombre "Agisad"', async () => {
    const mailer = loadMailer({ ...RESEND_OK, MAIL_FROM: 'no-responder@agisad.ar' })
    await mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '1' })
    expect(mockSend.mock.calls[0][0].from).toBe('Agisad <no-responder@agisad.ar>')
  })

  it('manda replyTo solo si es un email válido', async () => {
    const mailer = loadMailer(RESEND_OK)
    const medico = { nombre: 'Juan', apellido: 'Gómez' }
    await mailer.sendPacienteMensajeEmail({ to: 'd@x.com', medico, paciente: { nombre: 'Ana', email: 'ana@x.com' }, asunto: 'A', mensaje: 'B' })
    expect(mockSend.mock.calls[0][0].replyTo).toBe('ana@x.com')

    await mailer.sendPacienteMensajeEmail({ to: 'd@x.com', medico, paciente: { nombre: 'Ana', email: 'no es un mail' }, asunto: 'A', mensaje: 'B' })
    expect(mockSend.mock.calls[1][0]).not.toHaveProperty('replyTo')
  })
})

describe('contenido de cada mail', () => {
  let mailer
  const medico = { nombre: 'Juan', apellido: 'Gómez' }
  const paciente = { nombre: 'Ana', apellido: 'Paz', dni: '30111222', email: 'ana@x.com' }
  const lastMail = () => mockSend.mock.calls.at(-1)[0]

  beforeEach(() => {
    mailer = loadMailer(RESEND_OK)
  })

  it('receta: tipo, ítems y datos del paciente', async () => {
    await mailer.sendRecetaSolicitudEmail({
      to: 'd@x.com', medico, paciente, tipo: 'estandar',
      items: [{ medicamento: 'Ibuprofeno', dosis: '400mg' }, { medicamento: 'Paracetamol' }],
    })
    const { subject, text } = lastMail()
    expect(subject).toBe('[Receta] Solicitud estándar — Ana Paz')
    expect(text).toContain('Estándar (7 días)')
    expect(text).toContain('1. Ibuprofeno — 400mg\n2. Paracetamol')
    expect(text).toContain('Obra social: Particular / Sin cobertura')
    expect(text).toContain('DNI paciente: 30111222')
  })

  it('mensaje del paciente', async () => {
    await mailer.sendPacienteMensajeEmail({ to: 'd@x.com', medico, paciente: { nombre: 'Ana', apellido: 'Paz' }, asunto: 'Dolor', mensaje: 'Hola' })
    expect(lastMail().subject).toBe('[Mensaje] Dolor — Ana Paz')
    expect(lastMail().text).toContain('DNI paciente: N/D')
  })

  it('turno: con link firmado el paciente cancela sin iniciar sesión', async () => {
    const datos = { to: 'ana@x.com', medico: { ...medico, id_medico: 3 }, paciente, fecha: '20/10/2026', hora: '10:00', horaFin: '10:30' }
    await mailer.sendTurnoConfirmadoPacienteEmail({ ...datos, linkGestion: 'https://agisad.test/turno/abc' })
    expect(lastMail().text).toContain('Para ver o cancelar tu turno (no hace falta iniciar sesión):\nhttps://agisad.test/turno/abc')
    expect(lastMail().text).not.toContain('/paciente/cancelar/')

    await mailer.sendTurnoRecordatorioEmail({ ...datos, linkGestion: 'https://agisad.test/turno/abc' })
    expect(lastMail().text).toContain('https://agisad.test/turno/abc')
  })

  it('código para reservar sin cuenta', async () => {
    await mailer.sendCodigoReservaEmail({ to: 'ana@x.com', codigo: '042317', medico: { ...medico, tratamiento: 'Dr.' }, fecha: '20/12/2026', hora: '10:00' })
    expect(lastMail().subject).toBe('[Turno] Tu código para reservar: 042317')
    expect(lastMail().text).toContain('Tu código para confirmar el turno con Dr. Juan Gómez es:')
    expect(lastMail().text).toContain('Turno: 20/12/2026 a las 10:00 h')
    expect(lastMail().text).toContain('vence en 10 minutos')
  })

  it('código de verificación', async () => {
    await mailer.sendVerificacionEmailCodigo({ to: 'a@x.com', codigo: '654321' })
    expect(lastMail().subject).toBe('[Notificación] Verificá tu email')
    expect(lastMail().text).toContain('654321')
  })

  it('invitación de gerente', async () => {
    await mailer.sendInvitacionMedicoEmail({ to: 'd@x.com', gerente: { nombre: 'Laura', apellido: 'Ríos' }, clinica: { nombre: 'Sur' }, link: 'http://x/inv' })
    expect(lastMail().subject).toBe('[Notificación] Laura Ríos te invitó a sumarte a Agisad')
    expect(lastMail().text).toContain('http://x/inv')
  })

  it('turno nuevo con y sin tipo', async () => {
    await mailer.sendTurnoNuevoEmail({ to: 'd@x.com', medico, paciente, fecha: '20/10/2026', hora: '10:00', tipoNombre: 'Control' })
    expect(lastMail().subject).toBe('[Turno] Nuevo turno 20/10/2026 10:00 h — Ana Paz')
    expect(lastMail().text).toContain('Tipo de turno: Control')
    expect(lastMail().replyTo).toBe('ana@x.com')

    await mailer.sendTurnoNuevoEmail({ to: 'd@x.com', medico, paciente: null, fecha: '20/10/2026', hora: '10:00' })
    expect(lastMail().subject).toBe('[Turno] Nuevo turno 20/10/2026 10:00 h')
    expect(lastMail().text).not.toContain('Tipo de turno')
    expect(lastMail().text).not.toContain('Paciente:')
  })

  it('turno cancelado', async () => {
    await mailer.sendTurnoCanceladoEmail({ to: 'd@x.com', medico, paciente, fecha: '20/10/2026', hora: '10:00', canceladoPor: 'el paciente' })
    expect(lastMail().subject).toBe('[Turno] Turno cancelado 20/10/2026 10:00 h — Ana Paz')
    expect(lastMail().text).toContain('Cancelado por: el paciente')
  })

  it('el profesional se nombra con su tratamiento, o sin título si no lo cargó', async () => {
    await mailer.sendTurnoNuevoEmail({ to: 'd@x.com', medico: { ...medico, tratamiento: 'Lic.' }, paciente, fecha: '20/10/2026', hora: '10:00' })
    expect(lastMail().text).toContain('con Lic. Juan Gómez.')

    await mailer.sendTurnoNuevoEmail({ to: 'd@x.com', medico, paciente, fecha: '20/10/2026', hora: '10:00' })
    expect(lastMail().text).toContain('con Juan Gómez.')
    expect(lastMail().text).not.toContain('Dr./Dra.')
  })

  it('comprobante del turno al paciente: lugar, horario, link para cancelar y respuesta al profesional', async () => {
    await mailer.sendTurnoConfirmadoPacienteEmail({
      to: 'ana@x.com',
      medico: { id_medico: 7, nombre: 'Juan', apellido: 'Gómez', tratamiento: 'Dr.', email: 'juan@x.com' },
      paciente,
      fecha: '20/10/2026',
      hora: '10:00',
      horaFin: '10:30',
      clinica: { nombre: 'Sala 1', direccion: 'Av. Siempreviva 742', ciudad: 'Rosario' },
    })
    const mail = lastMail()
    expect(mail.subject).toBe('[Turno] Turno reservado con Dr. Juan Gómez, 20/10/2026 10:00 h')
    expect(mail.replyTo).toBe('juan@x.com')
    expect(mail.text).toContain('Horario: 10:00 a 10:30 h')
    expect(mail.text).toContain('Dirección: Av. Siempreviva 742, Rosario')
    expect(mail.text).toContain('http://localhost:5173/paciente/cancelar/7')
  })

  it('comprobante de un turno virtual: link de la consulta', async () => {
    await mailer.sendTurnoConfirmadoPacienteEmail({
      to: 'ana@x.com', medico: { id_medico: 7, nombre: 'Juan', apellido: 'Gómez' }, paciente,
      fecha: '20/10/2026', hora: '10:00', clinica: { nombre: 'Online', link: 'https://meet.x/abc' },
    })
    expect(lastMail().text).toContain('Link de la consulta: https://meet.x/abc')
    expect(lastMail().text).not.toContain('Dirección:')
  })

  it('cancelación al paciente: distingue quién canceló', async () => {
    const base = { to: 'ana@x.com', medico: { nombre: 'Juan', apellido: 'Gómez', tratamiento: 'Dr.' }, paciente, fecha: '20/10/2026', hora: '10:00' }
    await mailer.sendTurnoCanceladoPacienteEmail({ ...base, canceladoPorPaciente: true })
    expect(lastMail().subject).toBe('[Turno] Cancelaste tu turno del 20/10/2026 10:00 h')

    await mailer.sendTurnoCanceladoPacienteEmail({ ...base, canceladoPorPaciente: false })
    expect(lastMail().subject).toBe('[Turno] Tu turno del 20/10/2026 10:00 h fue cancelado')
    expect(lastMail().text).toContain('Dr. Juan Gómez canceló tu turno')
  })

  it('recordatorio del día anterior', async () => {
    await mailer.sendTurnoRecordatorioEmail({
      to: 'ana@x.com', medico: { id_medico: 7, nombre: 'Juan', apellido: 'Gómez', tratamiento: 'Dra.' }, paciente,
      fecha: '20/10/2026', hora: '10:00', clinica: { nombre: 'Sala 1' },
    })
    expect(lastMail().subject).toBe('[Turno] Recordatorio: mañana 10:00 h con Dra. Juan Gómez')
    expect(lastMail().text).toContain('/paciente/cancelar/7')
  })

  it('un salto de línea en el asunto no rompe el encabezado', async () => {
    await mailer.sendPacienteMensajeEmail({ to: 'd@x.com', medico, paciente, asunto: 'Hola\nBcc: x@y.com', mensaje: 'B' })
    expect(lastMail().subject).not.toMatch(/[\r\n]/)
  })

  it('solicitud de consultorio con y sin mensaje', async () => {
    await mailer.sendSolicitudConsultorioEmail({ to: 'o@x.com', medico, consultorio: { nombre: 'Sala 1' }, mensaje: 'Hola' })
    expect(lastMail().subject).toBe('[Notificación] Solicitud para usar "Sala 1"')
    expect(lastMail().text).toContain('Mensaje: Hola')

    await mailer.sendSolicitudConsultorioEmail({ to: 'o@x.com', medico, consultorio: { nombre: 'Sala 1' } })
    expect(lastMail().text).not.toContain('Mensaje:')
  })

  it('solicitud resuelta: aprobada y rechazada', async () => {
    await mailer.sendSolicitudResueltaEmail({ to: 'd@x.com', consultorio: { nombre: 'Sala 1' }, aprobada: true })
    expect(lastMail().subject).toBe('[Notificación] Solicitud aprobada: Sala 1')

    await mailer.sendSolicitudResueltaEmail({ to: 'd@x.com', consultorio: { nombre: 'Sala 1' }, aprobada: false, motivo: 'Sin lugar' })
    expect(lastMail().subject).toBe('[Notificación] Solicitud rechazada: Sala 1')
    expect(lastMail().text).toContain('Motivo: Sin lugar')
  })
})
