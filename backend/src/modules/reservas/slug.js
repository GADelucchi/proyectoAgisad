const repo = require('./reservas.repository')

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const SLUG_MIN = 3
const SLUG_MAX = 60

/** "María José Pérez Núñez" → "maria-jose-perez-nunez". */
function slugify(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '')
}

function slugValido(slug) {
  return typeof slug === 'string' && slug.length >= SLUG_MIN && slug.length <= SLUG_MAX && SLUG_RE.test(slug)
}

/** nombre-apellido; si ya existe, nombre-apellido-2, -3... */
async function slugLibre(nombre, apellido) {
  let base = slugify(`${nombre || ''} ${apellido || ''}`)
  if (base.length < SLUG_MIN) base = `profesional${base ? `-${base}` : ''}`
  base = base.slice(0, SLUG_MAX - 4).replace(/-+$/g, '')
  const usados = new Set(await repo.listSlugsParecidos(base))
  if (!usados.has(base)) return base
  for (let n = 2; n < 1000; n += 1) {
    const candidato = `${base}-${n}`
    if (!usados.has(candidato)) return candidato
  }
  return `${base}-${Date.now().toString(36)}`
}

/**
 * Le asigna el link a un profesional. Reintenta si otro alta tomó el mismo
 * slug entre la consulta y el UPDATE. Devuelve el slug o null.
 */
async function asignarSlug({ idMedico, nombre, apellido }) {
  for (let intento = 0; intento < 3; intento += 1) {
    const slug = await slugLibre(nombre, apellido)
    try {
      await repo.updateSlug({ idMedico, slug })
      return slug
    } catch (err) {
      if (err?.code !== 'ER_DUP_ENTRY') throw err
    }
  }
  return null
}

/** Al arrancar: completa los profesionales que todavía no tienen link. */
async function asignarSlugsFaltantes() {
  let asignados = 0
  try {
    const faltan = await repo.listMedicosSinSlug(5000)
    for (const m of faltan) {
      if (await asignarSlug({ idMedico: m.id_medico, nombre: m.nombre, apellido: m.apellido })) asignados += 1
    }
    if (asignados) console.log(`[reservas] links de reserva asignados: ${asignados}`)
  } catch (err) {
    console.error('[reservas] no se pudieron asignar los links de reserva:', err.message)
  }
  return asignados
}

module.exports = { slugify, slugValido, slugLibre, asignarSlug, asignarSlugsFaltantes, SLUG_MIN, SLUG_MAX }
