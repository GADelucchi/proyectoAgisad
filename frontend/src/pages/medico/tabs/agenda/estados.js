/** Estados que pintan las vistas Semana y Mes, en el orden en que se listan. */
export const ORDEN_ESTADOS = ['libre', 'dado', 'asistio', 'ausente', 'bloqueado']

export const ESTADOS_AGENDA = {
  libre: { label: 'Libre', uno: 'libre', varios: 'libres' },
  dado: { label: 'Turno dado', uno: 'dado', varios: 'dados' },
  asistio: { label: 'Asistió', uno: 'asistió', varios: 'asistieron' },
  ausente: { label: 'No asistió', uno: 'no asistió', varios: 'no asistieron' },
  bloqueado: { label: 'Bloqueado', uno: 'bloqueado', varios: 'bloqueados' },
}

export function etiquetaConteo(estado, n) {
  return n === 1 ? ESTADOS_AGENDA[estado].uno : ESTADOS_AGENDA[estado].varios
}

/** "3 libres, 2 dados": los estados con al menos uno, para lectores de pantalla. */
export function describirConteo(conteo) {
  return ORDEN_ESTADOS
    .filter((k) => conteo[k] > 0)
    .map((k) => `${conteo[k]} ${etiquetaConteo(k, conteo[k])}`)
    .join(', ')
}
