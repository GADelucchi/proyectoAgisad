const { Router } = require('express')
const controller = require('./notificaciones.controller')
const { requireAuth, requireRoles } = require('../../middlewares/auth.middleware')

const router = Router()

// Campanita: cada usuario ve y marca solo sus propios avisos.
router.get('/', requireAuth, controller.listar)
router.get('/no-leidas', requireAuth, controller.contar)
router.patch('/leidas', requireAuth, controller.marcarTodas)
router.patch('/:id/leida', requireAuth, controller.marcarLeida)

// Por qué canal le llega cada aviso al profesional.
router.get('/preferencias', requireAuth, requireRoles('medico'), controller.getPreferencias)
router.put('/preferencias', requireAuth, requireRoles('medico'), controller.guardarPreferencias)

module.exports = router
