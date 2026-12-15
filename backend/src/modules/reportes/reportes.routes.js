const { Router } = require('express')
const controller = require('./reportes.controller')
const { requireAuth, requireRoles } = require('../../middlewares/auth.middleware')

const router = Router()

// Estadísticas de la propia cuenta: el médico ve las suyas y el gerente las
// de sus clínicas. Filtros por query: desde, hasta (AAAA-MM-DD) y, para el
// gerente, id_clinica e id_medico.
router.get('/medico', requireAuth, requireRoles('medico'), controller.reporteMedico)
router.get('/gerente', requireAuth, requireRoles('gerente'), controller.reporteGerente)

module.exports = router
