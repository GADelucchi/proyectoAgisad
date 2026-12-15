import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import CrearCuentaForm from '../../components/reservas/CrearCuentaForm'
import { reservasApi } from '../../services/reservas.api'
import { fechaIsoLarga } from '../../utils/dateFormat'
import '../paciente/turno/WizardTurnoPage.css'
import './AuthPages.css'
import './ReservarPage.css'

const ESTADOS = {
  pendiente: 'Reservado',
  confirmado: 'Confirmado',
  en_curso: 'En curso',
  completado: 'Atendido',
  realizado: 'Atendido',
  ausente: 'Ausente',
  cancelado: 'Cancelado',
  cancelado_paciente: 'Cancelado por vos',
  cancelado_clinica: 'Cancelado por el profesional',
}

/** "Tu turno": el link firmado del mail. Ver y cancelar sin iniciar sesión. */
export default function TurnoGestionPage() {
  const { token } = useParams()
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [cancelando, setCancelando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [mensaje, setMensaje] = useState('')

  useEffect(() => {
    let vivo = true
    reservasApi.getTurno(token)
      .then((r) => { if (vivo) setDatos(r) })
      .catch((err) => { if (vivo) setError(err?.message || 'El link no es válido o venció.') })
    return () => { vivo = false }
  }, [token])

  async function cancelar() {
    setEnviando(true)
    setMensaje('')
    try {
      const r = await reservasApi.cancelarTurno(token, motivo.trim() || null)
      setDatos(r)
      setCancelando(false)
      setMensaje('Cancelaste el turno. Le avisamos al profesional.')
    } catch (err) {
      setMensaje(err?.message || 'No se pudo cancelar el turno.')
    } finally {
      setEnviando(false)
    }
  }

  if (error) {
    return (
      <div className="reserva-page">
        <div className="surface-raised reserva-card">
          <h1>{error}</h1>
          <p>Si tenés cuenta, iniciá sesión para ver tus turnos.</p>
          <Link to="/login" className="reserva-link">Iniciar sesión</Link>
        </div>
      </div>
    )
  }

  if (!datos) return <div className="reserva-page"><p className="reserva-cargando">Cargando tu turno…</p></div>

  const { turno, cuenta } = datos
  const cancelado = String(turno.estado).startsWith('cancelado')

  return (
    <div className="reserva-page">
      <div className="surface-raised reserva-card">
        <span className="reserva-kicker">Hola {turno.paciente_nombre}</span>
        <h1>Tu turno</h1>
        <div className="wizard-resumen">
          <div className="wizard-resumen-row"><span>Profesional</span><strong>{turno.profesional}</strong></div>
          <div className="wizard-resumen-row"><span>Fecha</span><strong>{fechaIsoLarga(turno.fecha)}</strong></div>
          <div className="wizard-resumen-row"><span>Horario</span><strong>{turno.hora_fin ? `${turno.hora} a ${turno.hora_fin} h` : `${turno.hora} h`}</strong></div>
          {turno.tipo_turno && <div className="wizard-resumen-row"><span>Tipo</span><strong>{turno.tipo_turno}</strong></div>}
          {turno.consultorio?.nombre && <div className="wizard-resumen-row"><span>Consultorio</span><strong>{turno.consultorio.nombre}</strong></div>}
          {turno.consultorio?.direccion && (
            <div className="wizard-resumen-row">
              <span>Dirección</span>
              <strong>{turno.consultorio.direccion}{turno.consultorio.ciudad ? `, ${turno.consultorio.ciudad}` : ''}</strong>
            </div>
          )}
          {turno.consultorio?.link && (
            <div className="wizard-resumen-row"><span>Link</span><strong><a href={turno.consultorio.link} target="_blank" rel="noopener noreferrer">Entrar a la consulta</a></strong></div>
          )}
          <div className="wizard-resumen-row">
            <span>Estado</span>
            <strong><span className={`badge ${cancelado ? 'badge-warning' : 'badge-primary'}`}>{ESTADOS[turno.estado] || turno.estado}</span></strong>
          </div>
        </div>

        {mensaje && <p className="reserva-nota" role="status">{mensaje}</p>}

        {turno.puede_cancelar && !cancelando && (
          <div className="reserva-acciones">
            <Button variant="secondary" onClick={() => setCancelando(true)}>Cancelar turno</Button>
          </div>
        )}
        {cancelando && (
          <div className="reserva-cancelar">
            <label className="form-label" htmlFor="motivoCancelar">Motivo (opcional)</label>
            <input id="motivoCancelar" className="form-input" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <div className="reserva-acciones">
              <Button variant="danger" onClick={cancelar} disabled={enviando}>Sí, cancelar el turno</Button>
              <Button variant="ghost" onClick={() => setCancelando(false)}>Volver</Button>
            </div>
          </div>
        )}
        {cancelado && turno.link_reservas && (
          <div className="reserva-acciones">
            <Link to={turno.link_reservas} className="reserva-link">Reservar otro turno</Link>
          </div>
        )}
      </div>

      <div className="surface-raised reserva-card">
        {cuenta?.tiene_password ? (
          <p className="reserva-nota" style={{ margin: 0 }}>
            <Link to="/login">Iniciá sesión</Link> para ver todos tus turnos, pedir recetas y escribirle al profesional.
          </p>
        ) : (
          <CrearCuentaForm token={token} email={cuenta?.email} />
        )}
      </div>
    </div>
  )
}
