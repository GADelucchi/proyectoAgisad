const { Router } = require('express')

const healthRoutes = require('./health.routes')
const authRoutes = require('../modules/auth/auth.routes')
const medicosRoutes = require('../modules/medicos/medicos.routes')
const turnosRoutes = require('../modules/turnos/turnos.routes')
const pacientesRoutes = require('../modules/pacientes/pacientes.routes')
const asistentesRoutes = require('../modules/asistentes/asistentes.routes')
const adminRoutes = require('../modules/admin/admin.routes')
const gerentesRoutes = require('../modules/gerentes/gerentes.routes')
const consultoriosRoutes = require('../modules/consultorios/consultorios.routes')
const reportesRoutes = require('../modules/reportes/reportes.routes')
const notificacionesRoutes = require('../modules/notificaciones/notificaciones.routes')
const membresiasRoutes = require('../modules/membresias/membresias.routes')
const reservasRoutes = require('../modules/reservas/reservas.routes')

const router = Router()

// Ruta simple de ping
router.get('/ping', (_req, res) => {
  res.status(200).json({ message: 'pong' })
})

router.use('/health', healthRoutes)
router.use('/auth', authRoutes)
router.use('/medicos', medicosRoutes)
router.use('/turnos', turnosRoutes)
router.use('/pacientes', pacientesRoutes)
router.use('/asistentes', asistentesRoutes)
router.use('/admin', adminRoutes)
router.use('/gerentes', gerentesRoutes)
router.use('/consultorios', consultoriosRoutes)
router.use('/reportes', reportesRoutes)
router.use('/notificaciones', notificacionesRoutes)
router.use('/membresias', membresiasRoutes)
router.use('/reservas', reservasRoutes)

module.exports = router
