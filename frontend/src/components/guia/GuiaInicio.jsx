import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '../ui/Button'
import './GuiaInicio.css'

// Alto de la barra de arriba (sticky) más un margen, para no tapar lo resaltado.
const MARGEN_SUPERIOR = 88
const ANCHO_TARJETA = 360
const ESPACIO_TARJETA = 230
const BUSQUEDAS_MAX = 25

const sinAnimaciones = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function visible(rect) {
  return rect.top >= MARGEN_SUPERIOR - 20 && rect.bottom <= window.innerHeight - 24
}

/** Dónde va la tarjeta: debajo de lo resaltado, arriba, o abajo de la pantalla si no entra. */
function posicionTarjeta(rect) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (!rect) return { clase: 'centro', estilo: {} }
  if (vw < 640) return { clase: 'abajo', estilo: {} }

  const ancho = Math.min(ANCHO_TARJETA, vw - 24)
  const left = Math.min(Math.max(rect.left, 12), vw - ancho - 12)
  if (vh - rect.bottom >= ESPACIO_TARJETA) return { clase: 'flotante', estilo: { top: rect.bottom + 14, left, width: ancho } }
  if (rect.top >= ESPACIO_TARJETA) return { clase: 'flotante', estilo: { bottom: vh - rect.top + 14, left, width: ancho } }
  return { clase: 'flotante', estilo: { bottom: 16, right: 16, width: ancho } }
}

/**
 * Recorrido guiado: oscurece la pantalla, resalta un elemento por paso
 * (data-guia="...") y explica qué es. Si un elemento no aparece, el paso
 * se muestra igual, centrado.
 *
 * - pasos: [{ id, titulo, texto, target?, tab?, fijo? }]
 * - onCambiarTab(tab): abre la pestaña que necesita el paso.
 * - onCerrar({ completo }): al terminar o saltear.
 */
export default function GuiaInicio({ pasos, onCambiarTab, onCerrar }) {
  const [indice, setIndice] = useState(0)
  const [medida, setMedida] = useState(null)
  const tarjetaRef = useRef(null)
  const paso = pasos[indice]
  const ultimo = indice === pasos.length - 1

  // La medida solo vale para el paso en el que se tomó: al cambiar de paso no hace falta limpiarla.
  const rect = medida?.indice === indice ? medida.rect : null
  const buscando = Boolean(paso?.target) && medida?.indice !== indice

  // Busca el elemento del paso (puede tardar: la pestaña carga datos), lo trae a la vista y lo mide.
  useEffect(() => {
    if (!paso?.target) return undefined
    let cancelado = false
    let timer
    let intentos = 0

    const medir = (el) => {
      if (!cancelado) setMedida({ indice, el, rect: el ? el.getBoundingClientRect() : null })
    }
    const buscar = () => {
      if (cancelado) return
      const el = document.querySelector(`[data-guia="${paso.target}"]`)
      if (!el && intentos++ < BUSQUEDAS_MAX) {
        timer = setTimeout(buscar, 100)
        return
      }
      if (!el) return medir(null)
      const r = el.getBoundingClientRect()
      if (paso.fijo) {
        if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: sinAnimaciones() ? 'instant' : 'smooth' })
      } else if (!visible(r)) {
        window.scrollTo({ top: Math.max(0, r.top + window.scrollY - MARGEN_SUPERIOR), behavior: sinAnimaciones() ? 'instant' : 'smooth' })
      }
      timer = setTimeout(() => medir(el), sinAnimaciones() ? 0 : 380)
    }
    timer = setTimeout(buscar, 0)
    return () => {
      cancelado = true
      clearTimeout(timer)
    }
  }, [indice, paso?.target, paso?.fijo])

  // Mantiene el resaltado en su lugar si la persona scrollea o cambia el tamaño de la ventana.
  useEffect(() => {
    if (!medida?.el) return undefined
    const actualizar = () => setMedida((prev) => (prev?.el ? { ...prev, rect: prev.el.getBoundingClientRect() } : prev))
    window.addEventListener('resize', actualizar)
    window.addEventListener('scroll', actualizar, true)
    return () => {
      window.removeEventListener('resize', actualizar)
      window.removeEventListener('scroll', actualizar, true)
    }
  }, [medida?.el])

  // El foco va a la tarjeta en cada paso y vuelve a donde estaba al cerrar.
  useEffect(() => {
    if (!buscando) tarjetaRef.current?.focus({ preventScroll: true })
  }, [indice, buscando])
  useEffect(() => {
    const previo = document.activeElement
    return () => previo?.focus?.({ preventScroll: true })
  }, [])

  const irA = useCallback((nuevo) => {
    const destino = pasos[nuevo]
    if (!destino) return
    if (destino.tab) onCambiarTab?.(destino.tab)
    setIndice(nuevo)
  }, [pasos, onCambiarTab])

  const cerrar = useCallback((completo) => onCerrar?.({ completo }), [onCerrar])

  useEffect(() => {
    function teclas(e) {
      if (e.key === 'Escape') cerrar(false)
      else if (e.key === 'ArrowRight' && !ultimo) irA(indice + 1)
      else if (e.key === 'ArrowLeft' && indice > 0) irA(indice - 1)
    }
    document.addEventListener('keydown', teclas)
    return () => document.removeEventListener('keydown', teclas)
  }, [indice, ultimo, irA, cerrar])

  // Tab y Shift+Tab no salen de la tarjeta mientras el recorrido está abierto.
  function atraparFoco(e) {
    if (e.key !== 'Tab') return
    const enfocables = tarjetaRef.current?.querySelectorAll('button:not([disabled])')
    if (!enfocables?.length) return
    const primero = enfocables[0]
    const final = enfocables[enfocables.length - 1]
    if (e.shiftKey && (document.activeElement === primero || document.activeElement === tarjetaRef.current)) {
      e.preventDefault()
      final.focus()
    } else if (!e.shiftKey && document.activeElement === final) {
      e.preventDefault()
      primero.focus()
    }
  }

  if (!paso) return null

  const foco = rect && {
    top: Math.max(rect.top - 8, 6),
    left: rect.left - 8,
    width: rect.width + 16,
    height: Math.min(rect.bottom + 8, window.innerHeight - 6) - Math.max(rect.top - 8, 6),
  }
  const { clase, estilo } = posicionTarjeta(rect)

  return (
    <div className={`guia ${foco ? 'con-foco' : ''}`}>
      <div className="guia-capa" aria-hidden="true" />
      {foco && <div className="guia-foco" style={foco} aria-hidden="true" />}

      {!buscando && (
        <div
          ref={tarjetaRef}
          className={`guia-tarjeta surface-raised ${clase}`}
          style={estilo}
          role="dialog"
          aria-modal="true"
          aria-labelledby="guia-titulo"
          aria-describedby="guia-texto"
          tabIndex={-1}
          onKeyDown={atraparFoco}
        >
          <div className="guia-progreso">
            <span>{indice + 1} de {pasos.length}</span>
            <div className="guia-puntos" aria-hidden="true">
              {pasos.map((p, i) => <span key={p.id} className={i === indice ? 'activo' : i < indice ? 'hecho' : ''} />)}
            </div>
          </div>
          <h2 id="guia-titulo">{paso.titulo}</h2>
          <p id="guia-texto">{paso.texto}</p>

          <div className="guia-acciones">
            {!ultimo && (
              <button type="button" className="guia-saltar" onClick={() => cerrar(false)}>
                {indice === 0 ? 'Ahora no' : 'Saltar recorrido'}
              </button>
            )}
            <div className="guia-nav">
              {indice > 0 && <Button size="sm" variant="secondary" onClick={() => irA(indice - 1)}>Anterior</Button>}
              {ultimo
                ? <Button size="sm" onClick={() => cerrar(true)}>Terminar</Button>
                : <Button size="sm" onClick={() => irA(indice + 1)}>{indice === 0 ? 'Empezar' : 'Siguiente'}</Button>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
