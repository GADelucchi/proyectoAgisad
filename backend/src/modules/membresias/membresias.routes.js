const { Router } = require('express')
const cambioPlan = require('./cambio-plan.controller')
const { requireAuth, requireRoles } = require('../../middlewares/auth.middleware')

const router = Router()

// Cambio de plan del profesional (Configuración → Membresía).
router.get('/cambio', requireAuth, requireRoles('medico'), cambioPlan.getEstado)
router.post('/cambio', requireAuth, requireRoles('medico'), cambioPlan.solicitar)
router.delete('/cambio', requireAuth, requireRoles('medico'), cambioPlan.cancelar)

module.exports = router
