const service = require('./cambio-plan.service')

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
  getEstado: handler((req) => service.getEstado(who(req))),
  solicitar: handler((req) => service.solicitar({ ...who(req), plan: req.body?.plan }), 201),
  cancelar: handler((req) => service.cancelar(who(req))),
  listarParaAdmin: handler((req) => service.listarParaAdmin({ estado: req.query.estado })),
  aprobar: handler((req) => service.aprobar({ ...who(req), idCambio: req.params.id })),
  rechazar: handler((req) => service.rechazar({ ...who(req), idCambio: req.params.id, motivo: req.body?.motivo })),
}
