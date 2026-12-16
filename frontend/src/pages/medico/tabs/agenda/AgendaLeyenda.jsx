import { ESTADOS_AGENDA, ORDEN_ESTADOS } from './estados'

export default function AgendaLeyenda() {
  return (
    <ul className="agenda-leyenda" aria-label="Referencias de colores">
      {ORDEN_ESTADOS.map((k) => (
        <li key={k}>
          <span className={`agenda-leyenda-muestra agenda-estado--${k}`} aria-hidden="true" />
          {ESTADOS_AGENDA[k].label}
        </li>
      ))}
    </ul>
  )
}
