import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../ui/Button'
import PasswordInput from '../ui/PasswordInput'
import { useAuth } from '../../context/AuthContext'
import { reservasApi } from '../../services/reservas.api'
import { PASSWORD_HINT, validarPassword } from '../../utils/password'
import '../../pages/public/AuthPages.css'

/**
 * "Crear mi cuenta" después de reservar sin cuenta: los datos ya quedaron
 * guardados, solo falta elegir la contraseña. `token` es el link firmado del turno.
 */
export default function CrearCuentaForm({ token, email }) {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [creada, setCreada] = useState(false)

  async function crear(e) {
    e.preventDefault()
    const invalida = validarPassword(password)
    if (invalida) return setError(invalida)
    if (password !== confirmar) return setError('Las contraseñas no coinciden.')
    setError('')
    setEnviando(true)
    try {
      const r = await reservasApi.crearCuenta(token, password)
      setCreada(true)
      try {
        await login(r.email, password)
      } catch {
        // Si no entra solo, igual tiene la cuenta: puede iniciar sesión a mano.
      }
    } catch (err) {
      setError(err?.message || 'No se pudo crear la cuenta.')
    } finally {
      setEnviando(false)
    }
  }

  if (creada) {
    return (
      <div className="reserva-cuenta">
        <h3>¡Listo, ya tenés tu cuenta!</h3>
        <p>Desde tu panel ves tus turnos, pedís recetas y le escribís al profesional.</p>
        <Button onClick={() => navigate('/paciente/panel')}>Ir a mis turnos</Button>
      </div>
    )
  }

  return (
    <form className="reserva-cuenta" onSubmit={crear}>
      <h3>Creá tu cuenta</h3>
      <p>
        Ya guardamos tus datos. Elegí una contraseña para ver tus turnos, pedir recetas y escribirle al profesional.
        {email && <> Vas a entrar con <strong>{email}</strong>.</>}
      </p>
      <div className="reserva-grid-2">
        <div className="form-group">
          <label className="form-label" htmlFor="cuentaPassword">Contraseña</label>
          <PasswordInput id="cuentaPassword" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={PASSWORD_HINT} autoComplete="new-password" />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="cuentaConfirmar">Repetí la contraseña</label>
          <PasswordInput id="cuentaConfirmar" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} autoComplete="new-password" />
        </div>
      </div>
      {error && <p className="auth-error">{error}</p>}
      <div className="reserva-acciones">
        <Button type="submit" disabled={enviando}>{enviando ? 'Creando…' : 'Crear mi cuenta'}</Button>
        <Link to="/login" className="reserva-link">Ya tengo cuenta</Link>
      </div>
    </form>
  )
}
