/**
 * Regla única de "membresía vigente", para todas las consultas que la
 * necesitan (sesión, chequeos de membresía, consultorios operativos, admin).
 *
 * Una membresía está vigente si está 'activa' y:
 *   - es de prueba (es_trial = 1) y la prueba no terminó, o
 *   - es paga (es_trial = 0) y está pagada hasta hoy o más adelante.
 *
 * Antes esta condición estaba copiada en cuatro archivos. Si cambia, cambia
 * acá y en ningún otro lado.
 *
 * "Hoy" es la fecha de Argentina (db/fechas.sql.js), no CURDATE(): no depende
 * de la zona horaria del servidor MySQL.
 *
 * `alias` es el alias SQL de la tabla membresias en la consulta que la usa.
 * Si no hay fila de membresía (LEFT JOIN sin match) la condición da NULL, que
 * en un WHERE descarta la fila y en vigenteCaseSql cae en el ELSE 0.
 */

const { HOY_SQL } = require('../../db/fechas.sql')

function assertAlias(alias) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(String(alias || ''))) {
    throw new Error(`Alias SQL inválido para la vigencia de membresía: ${alias}`)
  }
}

/** Condición booleana, para usar en un WHERE o dentro de otra expresión. */
function vigenteSql(alias) {
  assertAlias(alias)
  return `(${alias}.estado = 'activa' AND (
    (${alias}.es_trial = 1 AND (${alias}.fecha_fin_trial IS NULL OR ${alias}.fecha_fin_trial >= ${HOY_SQL}))
    OR (${alias}.es_trial = 0 AND (${alias}.pagado_hasta IS NULL OR ${alias}.pagado_hasta >= ${HOY_SQL}))
  ))`
}

/** La misma condición como columna 1/0, para un SELECT. */
function vigenteCaseSql(alias) {
  return `CASE WHEN ${vigenteSql(alias)} THEN 1 ELSE 0 END`
}

module.exports = { vigenteSql, vigenteCaseSql }
