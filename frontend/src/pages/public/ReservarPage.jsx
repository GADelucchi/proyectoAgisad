import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import CrearCuentaForm from '../../components/reservas/CrearCuentaForm'
import WizardTurno from '../paciente/turno/WizardTurno'
import { reservasApi } from '../../services/reservas.api'
import { fechaIsoLarga, formatDateDdMmYyyy, formatTime24h } from '../../utils/dateFormat'
import '../paciente/turno/WizardTurnoPage.css'
import './AuthPages.css'
import './ReservarPage.css'

const DATOS_VACIOS = { dni: '', nombre: '', apellido: '', email: '', telefono: '' }

/**
 * Link de reservas propio del profesional: agisad.ar/reservar/<slug>.
 * Pasos: Elegí tu turno → Tus datos → Confirmá tu email → ¡Turno reservado!
 * No hace falta cuenta: al final se ofrece crearla con los datos guardados.
 */
export default function ReservarPage() {
  const { slug } = useParams()
  const [perfil, setPerfil] = useState(null)
  const [noDisponible, setNoDisponible] = useState('')
  const [etapa, setEtapa] = useState('turno')
  const [datos, setDatos] = useState(DATOS_VACIOS)
  const [aceptaAgisad, setAceptaAgisad] = useState(false)
  const [aceptaProfesional, setAceptaProfesional] = useState(false)
  const [pedido, setPedido] = useState(null)
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [reserva, setReserva] = useState(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vivo = true
    reservasApi.getPerfil(slug)
      .then((p) => { if (vivo) setPerfil(p) })
      .catch((err) => { if (vivo) setNoDisponible(err?.status === 404 ? err.message : 'No pudimos cargar la agenda. Probá de nuevo en un rato.') })
    return () => { vivo = false }
  }, [slug])

  const datosCompletos = Object.values(datos).every((v) => String(v).trim()) &&
    aceptaAgisad && (!perfil?.tyc || aceptaProfesional)

  function cambiarDato(e) {
    setDatos((prev) => ({ ...prev, [e.target.name]: e.target.value }))
  }

  async function enviarCodigo(seleccion) {
    const r = await reservasApi.pedirCodigo(slug, {
      turno: seleccion.turno,
      paciente: { ...datos, acepta_tyc: aceptaAgisad },
      id_tyc: perfil?.tyc && aceptaProfesional ? perfil.tyc.id_tyc : null,
    })
    setPedido({ ...r, seleccion })
    setCodigo('')
    setError('')
    setEtapa('codigo')
  }

  async function reenviar() {
    setAviso('')
    setError('')
    try {
      await enviarCodigo(pedido.seleccion)
      setAviso('Te mandamos un código nuevo.')
    } catch (err) {
      setError(err?.message || 'No pudimos reenviar el código.')
    }
  }

  async function confirmar(e) {
    e.preventDefault()
    setEnviando(true)
    setError('')
    try {
      const r = await reservasApi.confirmar(slug, { token: pedido.token, codigo })
      setReserva(r)
      setEtapa('listo')
    } catch (err) {
      setError(err?.message || 'No pudimos confirmar el turno.')
    } finally {
      setEnviando(false)
    }
  }

  function reservarOtro() {
    setReserva(null)
    setPedido(null)
    setEtapa('turno')
    setIntento((n) => n + 1)
  }

  if (noDisponible) {
    return (
      <div className="reserva-page">
        <div className="surface-raised reserva-card">
          <h1>{noDisponible}</h1>
          <p>Si tenés un turno, buscá el mail de confirmación: ahí está el link para verlo o cancelarlo.</p>
          <Link to="/" className="reserva-link">Ir a Agisad</Link>
        </div>
      </div>
    )
  }

  if (!perfil) {
    return <div className="reserva-page"><p className="reserva-cargando">Cargando agenda…</p></div>
  }

  const renderDatos = (sel) => (
    <div className="reserva-datos">
      <div className="surface-raised wizard-resumen">
        <div className="wizard-resumen-row"><span>Profesional</span><strong>{perfil.nombre_completo}</strong></div>
        <div className="wizard-resumen-row"><span>Consultorio</span><strong>{sel.consultorio?.nombre}</strong></div>
        <div className="wizard-resumen-row"><span>Tipo</span><strong>{sel.tipo?.label}</strong></div>
        <div className="wizard-resumen-row"><span>Fecha</span><strong>{sel.fecha ? formatDateDdMmYyyy(sel.fecha) : '-'}</strong></div>
        <div className="wizard-resumen-row"><span>Horario</span><strong>{sel.horario ? formatTime24h(sel.horario) : '-'}</strong></div>
      </div>

      <p className="reserva-ayuda">No hace falta crear una cuenta. Te mandamos un código al email para confirmar el turno.</p>
      <div className="reserva-grid-2">
        <div className="form-group">
          <label className="form-label" htmlFor="reservaDni">DNI</label>
          <input id="reservaDni" name="dni" className="form-input" inputMode="numeric" placeholder="Sin puntos" value={datos.dni} onChange={cambiarDato} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="reservaTelefono">Teléfono</label>
          <input id="reservaTelefono" name="telefono" type="tel" className="form-input" inputMode="numeric" placeholder="Ej: 3415551234" value={datos.telefono} onChange={cambiarDato} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="reservaNombre">Nombre</label>
          <input id="reservaNombre" name="nombre" className="form-input" autoComplete="given-name" value={datos.nombre} onChange={cambiarDato} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="reservaApellido">Apellido</label>
          <input id="reservaApellido" name="apellido" className="form-input" autoComplete="family-name" value={datos.apellido} onChange={cambiarDato} />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="reservaEmail">Email</label>
        <input id="reservaEmail" name="email" type="email" className="form-input" autoComplete="email" placeholder="tu@email.com" value={datos.email} onChange={cambiarDato} />
      </div>

      <label className="auth-checkbox-row">
        <input type="checkbox" checked={aceptaAgisad} onChange={(e) => setAceptaAgisad(e.target.checked)} />
        <span>
          Acepto los <Link to="/terminos" target="_blank" rel="noopener noreferrer">términos y condiciones</Link> y la{' '}
          <Link to="/privacidad" target="_blank" rel="noopener noreferrer">política de privacidad</Link> de Agisad.
        </span>
      </label>
      {perfil.tyc && (
        <>
          <label className="auth-checkbox-row">
            <input type="checkbox" checked={aceptaProfesional} onChange={(e) => setAceptaProfesional(e.target.checked)} />
            <span>Acepto los términos de atención de {perfil.nombre_completo}.</span>
          </label>
          <details className="reserva-tyc">
            <summary>Ver términos de {perfil.nombre_completo}</summary>
            <p>{perfil.tyc.texto}</p>
          </details>
        </>
      )}
    </div>
  )

  return (
    <div className="reserva-page">
      <header className="reserva-header surface-raised">
        {perfil.foto_url && <img src={perfil.foto_url} alt="" className="reserva-foto" />}
        <div>
          <span className="reserva-kicker">Reservá tu turno con</span>
          <h1>{perfil.nombre_completo}</h1>
          <p>{[perfil.especialidad, perfil.ciudad].filter(Boolean).join(' · ')}</p>
        </div>
      </header>

      <div hidden={etapa !== 'turno'}>
        <WizardTurno
          key={intento}
          medicoId={perfil.id_medico}
          ultimoPaso={{ label: 'Tus datos', render: renderDatos }}
          textoConfirmar="Enviarme el código"
          puedeConfirmar={datosCompletos}
          onConfirmar={enviarCodigo}
        />
      </div>

      {etapa === 'codigo' && pedido && (
        <form className="surface-raised reserva-card" onSubmit={confirmar}>
          <h2>Confirmá tu email</h2>
          <p>
            Te mandamos un código de 6 números a <strong>{pedido.email_destino}</strong>. Vence en {pedido.vence_en_minutos} minutos.
          </p>
          {pedido.email_registrado && (
            <p className="reserva-nota">Tu DNI ya tiene una cuenta en Agisad: el código fue al email de esa cuenta.</p>
          )}
          <div className="form-group reserva-codigo">
            <label className="form-label" htmlFor="reservaCodigo">Código</label>
            <input
              id="reservaCodigo"
              className="form-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
            />
          </div>
          {error && <p className="auth-error">{error}</p>}
          {aviso && <p className="reserva-nota" role="status">{aviso}</p>}
          <div className="reserva-acciones">
            <Button type="submit" disabled={codigo.length !== 6 || enviando}>{enviando ? 'Confirmando…' : 'Confirmar turno'}</Button>
            <Button type="button" variant="ghost" onClick={reenviar}>Reenviar código</Button>
            <Button type="button" variant="ghost" onClick={() => { setEtapa('turno'); setError('') }}>Cambiar datos</Button>
          </div>
        </form>
      )}

      {etapa === 'listo' && reserva && (
        <div className="surface-raised reserva-card">
          <h2>¡Turno reservado!</h2>
          <div className="wizard-resumen">
            <div className="wizard-resumen-row"><span>Profesional</span><strong>{reserva.turno.profesional}</strong></div>
            <div className="wizard-resumen-row"><span>Fecha</span><strong>{fechaIsoLarga(reserva.turno.fecha)}</strong></div>
            <div className="wizard-resumen-row"><span>Horario</span><strong>{reserva.turno.hora} h</strong></div>
            {reserva.turno.consultorio?.nombre && (
              <div className="wizard-resumen-row"><span>Consultorio</span><strong>{reserva.turno.consultorio.nombre}</strong></div>
            )}
            {reserva.turno.consultorio?.direccion && (
              <div className="wizard-resumen-row"><span>Dirección</span><strong>{reserva.turno.consultorio.direccion}</strong></div>
            )}
          </div>
          <p className="reserva-ayuda">
            Te mandamos el comprobante por mail, con un link para ver o cancelar el turno sin iniciar sesión.
          </p>

          {reserva.cuenta?.tiene_password ? (
            <p className="reserva-nota">
              Ya tenés cuenta en Agisad. <Link to="/login">Iniciá sesión</Link> para ver todos tus turnos.
            </p>
          ) : (
            <CrearCuentaForm token={reserva.gestion_token} email={reserva.cuenta?.email} />
          )}

          <div className="reserva-acciones">
            <Button variant="secondary" onClick={reservarOtro}>Reservar otro turno</Button>
          </div>
        </div>
      )}
    </div>
  )
}
