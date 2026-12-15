const { Router } = require('express')
const controller = require('./reservas.controller')
const { reservasRateLimiter } = require('../../middlewares/rateLimit.middleware')

// Públicas: link de reservas (/reservar/:slug) y "Tu turno" (link firmado del mail).
const router = Router()

router.get('/turno/:token', controller.getTurno)
router.post('/turno/:token/cancelar', reservasRateLimiter, controller.cancelarTurno)
router.post('/turno/:token/crear-cuenta', reservasRateLimiter, controller.crearCuenta)

router.get('/:slug', controller.getPerfil)
router.post('/:slug/codigo', reservasRateLimiter, controller.pedirCodigo)
router.post('/:slug/confirmar', reservasRateLimiter, controller.confirmar)

module.exports = router
