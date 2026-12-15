import { useCallback, useEffect, useState } from 'react'
import Button from '../../../components/ui/Button'
import { useAuth } from '../../../context/AuthContext'
import { membresiasApi } from '../../../services/membresias.api'

function precio(valor) {
  if (valor === null || valor === undefined) return 'Consultar'
  return `${new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(valor)} por mes`
}

function incluye(plan) {
  const turnos = plan.limite_turnos_mes === null ? 'Turnos online ilimitados' : `Hasta ${plan.limite_turnos_mes} turnos online por mes`
  const consultorios = plan.limite_consultorios === null
    ? 'Consultorios ilimitados'
    : plan.limite_consultorios === 1 ? '1 consultorio' : `Hasta ${plan.limite_consultorios} consultorios`
  const asistentes = plan.limite_asistentes === 0
    ? 'Sin asistentes'
    : plan.limite_asistentes === null ? 'Asistentes ilimitados' : `Hasta ${plan.limite_asistentes} asistentes`
  const recordatorios = plan.permite_recordatorios ? 'Recordatorio por mail a tus pacientes' : 'Sin recordatorios por mail'
  return [turnos, consultorios, asistentes, recordatorios]
}

/**
 * "Membresía" en Configuración: plan actual y cambio de plan. En la prueba
 * gratis el cambio es inmediato; con plan pago queda pendiente de aprobación.
 */
export default function MembresiaSeccion({ planNombre, abierto, onAbrir }) {
  const { refrescarSesion } = useAuth()
  const [estado, setEstado] = useState(null)
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(() => (
    membresiasApi.getCambio()
      .then((r) => setEstado(r || null))
      .catch(() => setEstado(null))
  ), [])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function cambiar(plan) {
    if (!window.confirm(`¿Cambiar al plan ${plan.nombre}?`)) return
    setOcupado(true)
    setMensaje('')
    try {
      const r = await membresiasApi.solicitarCambio(plan.codigo)
      if (r?.estado === 'aplicado') {
        setMensaje(`Listo: tu plan ahora es ${plan.nombre}.`)
        await refrescarSesion().catch(() => {})
      } else {
        setMensaje('Pedido enviado. Te avisamos por la campanita y por mail cuando lo revisemos.')
      }
      onAbrir(false)
      await cargar()
    } catch (err) {
      setMensaje(err?.message || 'No se pudo cambiar el plan.')
    } finally {
      setOcupado(false)
    }
  }

  async function cancelarSolicitud() {
    setOcupado(true)
    setMensaje('')
    try {
      await membresiasApi.cancelarCambio()
      setMensaje('Cancelaste el pedido de cambio de plan.')
      await cargar()
    } catch (err) {
      setMensaje(err?.message || 'No se pudo cancelar el pedido.')
    } finally {
      setOcupado(false)
    }
  }

  const nombreActual = estado?.plan_actual?.nombre || planNombre
  const pendiente = estado?.pendiente
  const puedeCambiar = Boolean(estado?.puede_cambiar) && !pendiente

  return (
    <section className="config-section surface-raised" id="config-membresia" data-guia="membresia">
      <h3>Membresía</h3>
      <p className="config-section-sub">Plan seleccionado actualmente para tu cuenta.</p>
      <div className="config-asistente-row" style={{ marginBottom: 0 }}>
        <div>
          <strong>{nombreActual}</strong>
          {estado?.en_prueba && <span className="badge badge-primary" style={{ marginLeft: 8 }}>Prueba gratis</span>}
        </div>
        {puedeCambiar && (
          <Button size="sm" variant="secondary" onClick={() => onAbrir(!abierto)} aria-expanded={abierto}>
            {abierto ? 'Cerrar' : 'Cambiar plan'}
          </Button>
        )}
      </div>

      {pendiente && (
        <div className="plan-pendiente" role="status">
          <span>
            <strong>Cambio pendiente: {pendiente.plan_nuevo_nombre}.</strong> Te avisamos cuando lo revisemos.
          </span>
          <Button size="sm" variant="ghost" onClick={cancelarSolicitud} disabled={ocupado}>Cancelar solicitud</Button>
        </div>
      )}

      {estado && !estado.puede_cambiar && estado.motivo && (
        <p className="config-section-sub" style={{ marginTop: '0.6rem' }}>{estado.motivo}</p>
      )}

      {abierto && puedeCambiar && (
        <div className="plan-opciones">
          <p className="config-section-sub" style={{ margin: 0 }}>
            {estado.en_prueba
              ? 'Estás en la prueba gratis: el cambio se aplica en el momento y la prueba sigue hasta la misma fecha.'
              : 'El cambio queda pendiente hasta que lo apruebe la administración. Te avisamos por la campanita y por mail.'}
          </p>
          <div className="plan-cards">
            {estado.planes.map((p) => (
              <article key={p.codigo} className={`plan-card ${p.actual ? 'actual' : ''}`}>
                <h4>{p.nombre}</h4>
                <p className="plan-precio">{precio(p.precio_mensual)}</p>
                <ul>
                  {incluye(p).map((linea) => <li key={linea}>{linea}</li>)}
                </ul>
                {p.actual ? (
                  <Button size="sm" variant="ghost" disabled>Tu plan actual</Button>
                ) : (
                  <Button size="sm" onClick={() => cambiar(p)} disabled={ocupado}>Cambiar a este plan</Button>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {mensaje && <p className="config-terms-msg">{mensaje}</p>}
    </section>
  )
}
