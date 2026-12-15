const service = require('./notificaciones.service')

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
  listar: handler((req) => service.listarMias({ ...who(req), limite: req.query.limite })),
  contar: handler((req) => service.contarMias(who(req))),
  marcarLeida: handler((req) => service.marcarLeida({ ...who(req), idNotificacion: req.params.id })),
  marcarTodas: handler((req) => service.marcarTodas(who(req))),
  getPreferencias: handler((req) => service.getPreferencias(who(req))),
  guardarPreferencias: handler((req) => service.guardarPreferencias({ ...who(req), preferencias: req.body?.preferencias })),
}
