/**
 * "Hoy" en Argentina, calculado por MySQL sin depender de la zona horaria
 * del servidor de la base.
 *
 * CURDATE() usa la zona del servidor MySQL. En una base administrada eso suele
 * ser UTC, y entre las 21:00 y las 23:59 de Argentina CURDATE() ya devuelve el
 * día siguiente: una membresía que vence hoy se cortaba tres horas antes.
 *
 * UTC_TIMESTAMP() no depende de ninguna configuración, y CONVERT_TZ con
 * offsets numéricos no necesita las tablas de zonas horarias de MySQL.
 * Argentina no usa horario de verano, así que el offset es fijo (el mismo que
 * usa el pool de mysql2 en db/pool.js).
 */
const OFFSET_ARGENTINA = '-03:00'

const AHORA_SQL = `CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '${OFFSET_ARGENTINA}')`

const HOY_SQL = `DATE(${AHORA_SQL})`

module.exports = { OFFSET_ARGENTINA, AHORA_SQL, HOY_SQL }
