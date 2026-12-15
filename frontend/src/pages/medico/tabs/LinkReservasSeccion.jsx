import { useEffect, useState } from 'react'
import Button from '../../../components/ui/Button'
import { medicosApi } from '../../../services/medicos.api'

/**
 * "Tu link de reservas" en Configuración: el link propio para que los pacientes
 * saquen turno sin crearse una cuenta. Se puede copiar, abrir y personalizar.
 */
export default function LinkReservasSeccion() {
  const [link, setLink] = useState(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(false)
  const [borrador, setBorrador] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [estado, setEstado] = useState('')

  useEffect(() => {
    let vivo = true
    medicosApi.getMyLinkReservas()
      .then((r) => { if (vivo) setLink(r || null) })
      .catch((err) => { if (vivo) setError(err?.message || 'No se pudo cargar tu link de reservas.') })
    return () => { vivo = false }
  }, [])

  const prefijo = link?.url && link?.slug ? link.url.slice(0, link.url.length - link.slug.length) : ''

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link.url)
      setEstado('Link copiado.')
    } catch {
      setEstado('No se pudo copiar. Seleccioná el link y copialo a mano.')
    }
  }

  function abrirEdicion() {
    setBorrador(link.slug)
    setEditando(true)
    setEstado('')
  }

  async function guardar(e) {
    e.preventDefault()
    setGuardando(true)
    setEstado('')
    try {
      const r = await medicosApi.saveMyLinkReservas(borrador.trim().toLowerCase())
      setLink(r)
      setEditando(false)
      setEstado('Link guardado. El anterior deja de funcionar.')
    } catch (err) {
      setEstado(err?.message || 'No se pudo guardar el link.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="config-section surface-raised" id="config-link-reservas" data-guia="link-reservas">
      <h3>Tu link de reservas</h3>
      <p className="config-section-sub">
        Compartilo con tus pacientes (WhatsApp, Instagram, tu web): eligen el turno, confirman con un código
        que les llega por mail y listo, sin crearse una cuenta.
      </p>

      {error && <p className="config-terms-msg">{error}</p>}
      {!link && !error && <p className="config-bloqueos-vacio">Cargando…</p>}

      {link && !editando && (
        <>
          <div className="link-reservas-url">
            <a href={link.url} target="_blank" rel="noreferrer">{link.url}</a>
          </div>
          <div className="link-reservas-acciones">
            <Button size="sm" onClick={copiar}>Copiar link</Button>
            <Button size="sm" variant="secondary" onClick={() => window.open(link.url, '_blank', 'noopener')}>Abrir</Button>
            <Button size="sm" variant="ghost" onClick={abrirEdicion}>Editar link</Button>
          </div>
        </>
      )}

      {link && editando && (
        <form className="link-reservas-form" onSubmit={guardar}>
          <label htmlFor="link-reservas-slug">Personalizá el final del link</label>
          <div className="link-reservas-input">
            <span>{prefijo}</span>
            <input
              id="link-reservas-slug"
              value={borrador}
              onChange={(e) => setBorrador(e.target.value)}
              maxLength={60}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <p className="link-reservas-ayuda">Letras sin acentos, números y guiones. Ej: juan-perez o dra-gomez-pediatria.</p>
          <div className="link-reservas-acciones">
            <Button size="sm" type="submit" disabled={guardando || borrador.trim().length < 3}>
              {guardando ? 'Guardando…' : 'Guardar link'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setEditando(false); setEstado('') }}>Cancelar</Button>
          </div>
        </form>
      )}

      {link && !link.activo && (
        <p className="link-reservas-aviso" role="status">
          Tu link todavía no muestra turnos: tu email tiene que estar verificado y tu membresía al día.
          Mientras tanto, quien lo abra verá que no estás tomando turnos online.
        </p>
      )}
      {estado && <p className="config-terms-msg">{estado}</p>}
    </section>
  )
}
