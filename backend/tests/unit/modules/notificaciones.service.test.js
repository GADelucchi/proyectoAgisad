jest.mock('../../../src/utils/mailer', () => require('../../mocks/mailer'))
jest.mock('../../../src/modules/notificaciones/notificaciones.repository')

const env = require('../../../src/config/env')
const repo = require('../../../src/modules/notificaciones/notificaciones.repository')
const mailer = require('../../../src/utils/mailer')
const service = require('../../../src/modules/notificaciones/notificaciones.service')

const medicoUser = { requesterIdUsuario: 60, requesterRol: 'medico' }
const medicoFila = { id_medico: 5, id_usuario: 60, email: 'doc@x.com', notif_turno_nuevo: 1, notif_cancelacion: 0, enviar_recetas_mail: 1 }

beforeEach(() => {
  repo.findPreferencia.mockResolvedValue(null)
  repo.insertar.mockResolvedValue(true)
  repo.listarAdmins.mockResolvedValue([{ id_usuario: 1 }, { id_usuario: 2 }])
  repo.listarAsistentesDeAgenda.mockResolvedValue([{ id_usuario: 61 }])
  repo.findMedicoAvisoByUserId.mockResolvedValue(medicoFila)
  repo.listarPreferencias.mockResolvedValue([])
  jest.spyOn(console, 'error').mockImplementation(() => {})
  env.ADMIN_NOTIF_EMAIL = 'admin@agisad.test'
})

afterEach(() => {
  delete env.ADMIN_NOTIF_EMAIL
})

describe('notificar (campanita)', () => {
  it('guarda el aviso recortado si el usuario tiene la campanita activa', async () => {
    await expect(service.notificar({ idUsuario: 60, tipo: 'receta', titulo: 'x'.repeat(200), cuerpo: ' hola \n mundo ', link: '/medico' })).resolves.toBe(true)
    expect(repo.insertar).toHaveBeenCalledWith({
      idUsuario: 60, tipo: 'receta', titulo: `${'x'.repeat(159)}…`, cuerpo: 'hola mundo', link: '/medico', clave: null,
    })
  })

  it('no guarda si el usuario apagó la campanita de ese tipo', async () => {
    repo.findPreferencia.mockResolvedValue({ campanita: 0, mail: 1 })
    await expect(service.notificar({ idUsuario: 60, tipo: 'receta', titulo: 'x' })).resolves.toBe(false)
    expect(repo.insertar).not.toHaveBeenCalled()
  })

  it('un error de la base no corta la acción que dispara el aviso', async () => {
    repo.insertar.mockRejectedValue(new Error('db caída'))
    await expect(service.notificar({ idUsuario: 60, tipo: 'receta', titulo: 'x' })).resolves.toBe(false)
  })

  it('sin usuario o sin título no hace nada', async () => {
    await expect(service.notificar({ tipo: 'receta', titulo: 'x' })).resolves.toBe(false)
    await expect(service.notificar({ idUsuario: 1, tipo: 'receta' })).resolves.toBe(false)
    expect(repo.insertar).not.toHaveBeenCalled()
  })
})

describe('avisarProfesional (campanita y mail según preferencia)', () => {
  const aviso = { idUsuario: 60, email: 'doc@x.com', tipo: 'membresia', titulo: 'Vence', cuerpo: 'Renová', link: '/medico', clave: 'membresia_vence:2026-12-20' }

  it('por defecto llega a los dos canales', async () => {
    await service.avisarProfesional(aviso)
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'membresia', clave: 'membresia_vence:2026-12-20' }))
    expect(mailer.sendAvisoEmail).toHaveBeenCalledWith({ to: 'doc@x.com', titulo: 'Vence', lineas: ['Renová'], link: '/medico' })
  })

  it('si el aviso ya existía (misma clave) no repite el mail', async () => {
    repo.insertar.mockResolvedValue(false)
    await service.avisarProfesional(aviso)
    expect(mailer.sendAvisoEmail).not.toHaveBeenCalled()
  })

  it('solo mail: guarda una marca oculta para no repetirlo', async () => {
    repo.findPreferencia.mockResolvedValue({ campanita: 0, mail: 1 })
    await service.avisarProfesional(aviso)
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ oculta: true, clave: 'membresia_vence:2026-12-20' }))
    expect(mailer.sendAvisoEmail).toHaveBeenCalled()
  })

  it('solo campanita: no manda mail', async () => {
    repo.findPreferencia.mockResolvedValue({ campanita: 1, mail: 0 })
    await service.avisarProfesional(aviso)
    expect(repo.insertar).toHaveBeenCalled()
    expect(mailer.sendAvisoEmail).not.toHaveBeenCalled()
  })

  it('con los dos apagados no hace nada', async () => {
    repo.findPreferencia.mockResolvedValue({ campanita: 0, mail: 0 })
    await service.avisarProfesional(aviso)
    expect(repo.insertar).not.toHaveBeenCalled()
    expect(mailer.sendAvisoEmail).not.toHaveBeenCalled()
  })

  it('un mail que falla no rompe nada', async () => {
    mailer.sendAvisoEmail.mockRejectedValueOnce(new Error('resend'))
    await expect(service.avisarProfesional(aviso)).resolves.toBeUndefined()
  })
})

describe('avisarAgenda', () => {
  it('avisa al médico y a sus asistentes con acceso a la agenda', async () => {
    await service.avisarAgenda({ idMedico: 5, idUsuarioMedico: 60, tipo: 'turno_nuevo', titulo: 'Turno nuevo: Ana' })
    expect(repo.listarAsistentesDeAgenda).toHaveBeenCalledWith(5)
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ idUsuario: 60, link: '/medico?tab=agenda' }))
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ idUsuario: 61, link: '/asistente' }))
  })

  it('si el médico apagó la campanita, a él no le llega pero al asistente sí', async () => {
    repo.findPreferencia.mockImplementation(async ({ idUsuario }) => (idUsuario === 60 ? { campanita: 0, mail: 1 } : null))
    await service.avisarAgenda({ idMedico: 5, idUsuarioMedico: 60, tipo: 'turno_nuevo', titulo: 'x' })
    expect(repo.insertar).toHaveBeenCalledTimes(1)
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ idUsuario: 61 }))
  })
})

describe('avisos al administrador', () => {
  it('campanita a cada admin y mail a ADMIN_NOTIF_EMAIL', async () => {
    await service.avisarAdmins({ tipo: 'cambio_plan', titulo: 'Pedido', cuerpo: 'Ana: Agenda → Agenda + Equipo' })
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ idUsuario: 1, tipo: 'cambio_plan', link: '/admin' }))
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({ idUsuario: 2 }))
    expect(mailer.sendAvisoEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'admin@agisad.test', titulo: 'Pedido' }))
  })

  it('sin ADMIN_NOTIF_EMAIL queda solo en la campanita', async () => {
    delete env.ADMIN_NOTIF_EMAIL
    await service.avisarAdmins({ tipo: 'x', titulo: 'y' })
    expect(repo.insertar).toHaveBeenCalled()
    expect(mailer.sendAvisoEmail).not.toHaveBeenCalled()
  })

  it('la campanita del admin no depende de preferencias', async () => {
    repo.findPreferencia.mockResolvedValue({ campanita: 0, mail: 0 })
    await service.avisarAdmins({ tipo: 'x', titulo: 'y' })
    expect(repo.insertar).toHaveBeenCalledTimes(2)
  })

  it('cuenta nueva: arma el resumen con el nombre del plan', async () => {
    await service.avisarCuentaNueva({
      rol: 'medico', nombre: 'Ana', apellido: 'Paz', email: 'ana@x.com', plan: 'medio',
      especialidad: 'Nutrición', ciudad: 'Rosario', provincia: 'Santa Fe',
    })
    expect(repo.insertar).toHaveBeenCalledWith(expect.objectContaining({
      tipo: 'cuenta_nueva',
      titulo: 'Nueva cuenta: Ana Paz (profesional)',
      cuerpo: 'Nutrición · Agenda · Rosario, Santa Fe',
    }))
    const { lineas } = mailer.sendAvisoEmail.mock.calls[0][0]
    expect(lineas).toEqual(expect.arrayContaining(['Plan elegido: Agenda', 'Mail: ana@x.com', 'Empieza con 30 días de prueba gratis.']))
  })
})

describe('API de la campanita', () => {
  it('lista los avisos con el total sin leer', async () => {
    repo.listar.mockResolvedValue([{ id_notificacion: 3 }])
    repo.contarNoLeidas.mockResolvedValue(4)
    await expect(service.listarMias({ requesterIdUsuario: 60, limite: '10' })).resolves.toEqual({ no_leidas: 4, items: [{ id_notificacion: 3 }] })
    expect(repo.listar).toHaveBeenCalledWith(60, '10')
  })

  it('marca un aviso propio; uno ajeno da 404', async () => {
    repo.marcarLeida.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(service.marcarLeida({ requesterIdUsuario: 60, idNotificacion: '9' })).resolves.toEqual({ ok: true })
    expect(repo.marcarLeida).toHaveBeenCalledWith({ idUsuario: 60, idNotificacion: 9 })
    await expect(service.marcarLeida({ requesterIdUsuario: 60, idNotificacion: '10' })).rejects.toMatchObject({ status: 404 })
    await expect(service.marcarLeida({ requesterIdUsuario: 60, idNotificacion: 'x' })).rejects.toMatchObject({ status: 400 })
  })

  it('marca todas', async () => {
    repo.marcarTodas.mockResolvedValue(3)
    await expect(service.marcarTodas({ requesterIdUsuario: 60 })).resolves.toEqual({ marcadas: 3 })
  })
})

describe('preferencias del profesional', () => {
  it('solo médicos', async () => {
    await expect(service.getPreferencias({ requesterIdUsuario: 1, requesterRol: 'admin' })).rejects.toMatchObject({ status: 403 })
    repo.findMedicoAvisoByUserId.mockResolvedValueOnce(null)
    await expect(service.getPreferencias(medicoUser)).rejects.toMatchObject({ status: 404 })
  })

  it('combina lo guardado con las columnas de mail de medicos y los valores por defecto', async () => {
    repo.listarPreferencias.mockResolvedValue([
      { tipo: 'turno_nuevo', campanita: 0, mail: 1 },
      { tipo: 'mensaje', campanita: 1, mail: 0 },
    ])
    const prefs = await service.getPreferencias(medicoUser)
    expect(prefs.map((p) => p.tipo)).toEqual(['turno_nuevo', 'cancelacion', 'receta', 'mensaje', 'plan', 'membresia', 'tope_turnos'])
    const por = Object.fromEntries(prefs.map((p) => [p.tipo, p]))
    expect(por.turno_nuevo).toMatchObject({ campanita: false, mail: true })
    expect(por.cancelacion).toMatchObject({ campanita: true, mail: false })
    expect(por.mensaje).toMatchObject({ campanita: true, mail: false })
    expect(por.plan).toMatchObject({ campanita: true, mail: true })
    expect(por.receta.label).toBe('Pedido de receta')
  })

  it('guarda: campanita en la tabla, mail de turnos y recetas en medicos', async () => {
    await service.guardarPreferencias({
      ...medicoUser,
      preferencias: [
        { tipo: 'turno_nuevo', campanita: false, mail: false },
        { tipo: 'mensaje', campanita: true, mail: false },
      ],
    })
    expect(repo.guardarPreferencia).toHaveBeenCalledWith({ idUsuario: 60, tipo: 'turno_nuevo', campanita: false, mail: true })
    expect(repo.guardarPreferencia).toHaveBeenCalledWith({ idUsuario: 60, tipo: 'mensaje', campanita: true, mail: false })
    expect(repo.guardarPreferencia).toHaveBeenCalledTimes(service.TIPOS_PROFESIONAL.length)
    expect(repo.actualizarMailMedico).toHaveBeenCalledWith({ idMedico: 5, notifTurnoNuevo: false, notifCancelacion: false, enviarRecetasMail: true })
  })

  it('rechaza tipos desconocidos o un cuerpo inválido', async () => {
    await expect(service.guardarPreferencias({ ...medicoUser, preferencias: [{ tipo: 'spam', mail: true }] })).rejects.toMatchObject({ status: 400 })
    await expect(service.guardarPreferencias({ ...medicoUser, preferencias: 'x' })).rejects.toMatchObject({ status: 400 })
    expect(repo.guardarPreferencia).not.toHaveBeenCalled()
  })
})
