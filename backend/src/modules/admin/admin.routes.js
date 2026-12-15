const { Router } = require('express')
const adminController = require('./admin.controller')
const cambioPlan = require('../membresias/cambio-plan.controller')
const { requireAuth, requireRoles } = require('../../middlewares/auth.middleware')

const router = Router()

router.get('/usuarios', requireAuth, requireRoles('admin'), adminController.listUsuarios)
router.get('/usuarios/:id_usuario', requireAuth, requireRoles('admin'), adminController.getUsuarioDetalle)
router.get('/finanzas', requireAuth, requireRoles('admin'), adminController.getFinanzas)
router.post('/membresias/reactivar', requireAuth, requireRoles('admin'), adminController.reactivateMembership)

// Solicitudes de cambio de plan de los profesionales.
router.get('/cambios-plan', requireAuth, requireRoles('admin'), cambioPlan.listarParaAdmin)
router.post('/cambios-plan/:id/aprobar', requireAuth, requireRoles('admin'), cambioPlan.aprobar)
router.post('/cambios-plan/:id/rechazar', requireAuth, requireRoles('admin'), cambioPlan.rechazar)

module.exports = router
