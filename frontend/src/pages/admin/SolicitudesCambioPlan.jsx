import { useCallback, useEffect, useState } from 'react'
import Button from '../../components/ui/Button'
import { adminApi } from '../../services/admin.api'
import { formatDateDdMmYyyy } from '../../utils/dateFormat'

function formatMoney(value) {
  if (value === null || value === undefined) return '—'
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(value))
}

/**
 * Pedidos de cambio de plan de los profesionales con plan pago. Solo aparece
 * si hay alguno pendiente. Al aprobar, el plan cambia en el momento; el cobro
 * de la diferencia se gestiona aparte (Usuarios → Reactivar membresía).
 */
export default function SolicitudesCambioPlan({ onResuelto }) {
  const [items, setItems] = useState([])
  const [rechazando, setRechazando] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(null)
  const [mensaje, setMensaje] = useState('')

  const cargar = useCallback(() => (
    adminApi.listCambiosPlan('pendiente')
      .then((r) => setItems(Array.isArray(r) ? r : []))
      .catch(() => setItems([]))
  ), [])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function resolver(id, accion) {
    setOcupado(id)
    setMensaje('')
    try {
      if (accion === 'aprobar') {
        await adminApi.aprobarCambioPlan(id)
        setMensaje('Cambio aprobado. El profesional ya tiene el plan nuevo.')
      } else {
        await adminApi.rechazarCambioPlan(id, motivo.trim() || null)
        setMensaje('Pedido rechazado. Le avisamos al profesional.')
      }
      setRechazando(null)
      setMotivo('')
      await cargar()
      onResuelto?.()
    } catch (err) {
      setMensaje(err?.message || 'No se pudo resolver el pedido.')
    } finally {
      setOcupado(null)
    }
  }

  if (items.length === 0 && !mensaje) return null

  return (
    <section className="surface-raised admin-card admin-cambios">
      <h2>Solicitudes de cambio de plan</h2>
      {mensaje && <p className="admin-cambios-msg" role="status">{mensaje}</p>}
      {items.length > 0 && (
        <ul className="admin-cambios-lista">
          {items.map((c) => (
            <li key={c.id_cambio} className="admin-cambio">
              <div className="admin-cambio-info">
                <strong>{c.profesional}</strong>
                <span>{c.email}</span>
                <span>
                  {c.plan_actual_nombre || '—'} → <strong>{c.plan_nuevo_nombre}</strong>
                  {' '}({formatMoney(c.plan_nuevo_precio)} por mes)
                </span>
                <span className="admin-cambio-fecha">Pedido el {formatDateDdMmYyyy(c.creado_en)}</span>
              </div>
              {rechazando === c.id_cambio ? (
                <div className="admin-cambio-rechazo">
                  <input
                    className="form-input"
                    placeholder="Motivo (opcional, se lo mandamos al profesional)"
                    aria-label="Motivo del rechazo"
                    maxLength={300}
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  />
                  <div className="admin-cambio-acciones">
                    <Button size="sm" variant="danger" disabled={ocupado === c.id_cambio} onClick={() => resolver(c.id_cambio, 'rechazar')}>
                      Confirmar rechazo
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setRechazando(null); setMotivo('') }}>Volver</Button>
                  </div>
                </div>
              ) : (
                <div className="admin-cambio-acciones">
                  <Button size="sm" disabled={ocupado === c.id_cambio} onClick={() => resolver(c.id_cambio, 'aprobar')}>Aprobar</Button>
                  <Button size="sm" variant="secondary" onClick={() => { setRechazando(c.id_cambio); setMotivo('') }}>Rechazar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
