const service = require('./reservas.service')

function handler(fn, status = 200) {
  return async (req, res, next) => {
    try {
      res.status(status).json(await fn(req))
    } catch (err) {
      next(err)
    }
  }
}

const who = (req) => ({ requesterIdUsuario: req.user.idUsuario, requesterRol: req.user.rol })

module.exports = {
  getPerfil: handler((req) => service.getPerfil({ slug: req.params.slug })),
  pedirCodigo: handler((req) => service.pedirCodigo({
    slug: req.params.slug,
    turno: req.body?.turno,
    paciente: req.body?.paciente,
    id_tyc: req.body?.id_tyc,
    ip: req.ip,
  })),
  confirmar: handler((req) => service.confirmar({
    slug: req.params.slug,
    token: req.body?.token,
    codigo: req.body?.codigo,
    ip: req.ip,
  }), 201),
  getTurno: handler((req) => service.getTurno({ token: req.params.token })),
  cancelarTurno: handler((req) => service.cancelarTurno({ token: req.params.token, motivo: req.body?.motivo })),
  crearCuenta: handler((req) => service.crearCuenta({ token: req.params.token, password: req.body?.password })),
  getMiLink: handler((req) => service.getMiLink(who(req))),
  guardarMiLink: handler((req) => service.guardarMiLink({ ...who(req), slug: req.body?.slug })),
}
