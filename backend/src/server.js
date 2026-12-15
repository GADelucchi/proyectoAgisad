const env = require('./config/env')
process.env.TZ = env.APP_TIMEZONE
const app = require('./app')
const { iniciarRecordatorios } = require('./jobs/recordatorios')
const { iniciarAvisos } = require('./jobs/avisos')
const { asignarSlugsFaltantes } = require('./modules/reservas/slug')

const PORT = env.PORT

app.listen(PORT, () => {
  console.log(`Agisad API listening on port ${PORT}`)
  if (env.NODE_ENV !== 'test') {
    iniciarRecordatorios()
    iniciarAvisos()
    // Link de reservas para los profesionales que todavía no lo tienen.
    asignarSlugsFaltantes()
  }
})
