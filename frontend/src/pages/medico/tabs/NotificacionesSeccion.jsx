import { useEffect, useState } from 'react'
import Button from '../../../components/ui/Button'
import { notificacionesApi } from '../../../services/notificaciones.api'

/**
 * "Notificaciones" en Configuración: por cada aviso, el profesional elige si le
 * llega a la campanita, al mail, a los dos o a ninguno.
 */
export default function NotificacionesSeccion() {
  const [prefs, setPrefs] = useState(null)
  const [estado, setEstado] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vivo = true
    notificacionesApi.getPreferencias()
      .then((r) => { if (vivo) setPrefs(Array.isArray(r) ? r : []) })
      .catch(() => {
        if (!vivo) return
        setPrefs([])
        setEstado('No se pudieron cargar tus preferencias de notificaciones.')
      })
    return () => { vivo = false }
  }, [])

  function cambiar(tipo, canal, valor) {
    setPrefs((prev) => prev.map((p) => (p.tipo === tipo ? { ...p, [canal]: valor } : p)))
    setEstado('')
  }

  async function guardar() {
    setGuardando(true)
    try {
      const r = await notificacionesApi.guardarPreferencias(
        prefs.map(({ tipo, campanita, mail }) => ({ tipo, campanita: Boolean(campanita), mail: Boolean(mail) })),
      )
      if (Array.isArray(r)) setPrefs(r)
      setEstado('Notificaciones guardadas.')
    } catch (err) {
      setEstado(err?.message || 'No se pudieron guardar las notificaciones.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="config-section surface-raised" data-guia="notificaciones">
      <h3>Notificaciones</h3>
      <p className="config-section-sub">
        Elegí cómo te llega cada aviso: en la campanita de arriba a la derecha, por mail, o de las dos formas.
      </p>

      {prefs === null ? (
        <p className="config-bloqueos-vacio">Cargando…</p>
      ) : prefs.length > 0 && (
        <table className="notif-prefs">
          <thead>
            <tr>
              <th scope="col">Aviso</th>
              <th scope="col">Campanita</th>
              <th scope="col">Mail</th>
            </tr>
          </thead>
          <tbody>
            {prefs.map((p) => (
              <tr key={p.tipo}>
                <th scope="row">
                  <strong>{p.label}</strong>
                  {p.descripcion && <span>{p.descripcion}</span>}
                </th>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Campanita: ${p.label}`}
                    checked={Boolean(p.campanita)}
                    onChange={(e) => cambiar(p.tipo, 'campanita', e.target.checked)}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Mail: ${p.label}`}
                    checked={Boolean(p.mail)}
                    onChange={(e) => cambiar(p.tipo, 'mail', e.target.checked)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p style={{ margin: '0.6rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        Para avisos por tipo de turno específico (ej: "Primera vez"), configuralos en
        cada tipo dentro de "Configuracion general de turnos" más abajo.
      </p>
      <div style={{ marginTop: '0.7rem' }}>
        <Button size="sm" onClick={guardar} disabled={!prefs?.length || guardando}>
          {guardando ? 'Guardando…' : 'Guardar notificaciones'}
        </Button>
      </div>
      {estado && <p className="config-terms-msg">{estado}</p>}
    </section>
  )
}
