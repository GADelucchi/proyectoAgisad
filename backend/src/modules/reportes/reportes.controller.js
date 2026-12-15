const service = require('./reportes.service')

async function reporteMedico(req, res, next) {
  try {
    const data = await service.reporteMedico({
      requesterIdUsuario: req.user.idUsuario,
      requesterRol: req.user.rol,
      desde: req.query.desde,
      hasta: req.query.hasta,
    })
    res.json(data)
  } catch (err) {
    next(err)
  }
}

async function reporteGerente(req, res, next) {
  try {
    const data = await service.reporteGerente({
      requesterIdUsuario: req.user.idUsuario,
      requesterRol: req.user.rol,
      desde: req.query.desde,
      hasta: req.query.hasta,
      idClinica: req.query.id_clinica,
      idMedico: req.query.id_medico,
    })
    res.json(data)
  } catch (err) {
    next(err)
  }
}

module.exports = { reporteMedico, reporteGerente }
