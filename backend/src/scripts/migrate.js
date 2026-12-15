'use strict'

/**
 * Aplica las migraciones SQL pendientes en orden.
 * Ejecutar: npm run migrate
 *
 * Estrategia simple: tabla migration_log que registra cuáles ya se aplicaron.
 */

require('dotenv').config()
const fs = require('fs')
const path = require('path')
const pool = require('../db/pool')

const SQL_DIR = path.resolve(__dirname, '../../sql')

const MIGRATIONS = [
  '001_schema_base.sql',
  '002_mejoras.sql',
  '003_relaciones_negocio.sql',
  '004_admin_finanzas.sql',
  '005_schema_alignment_y_recetas.sql',
  '006_add_ultimo_login.sql',
  '007_hotfix_tyc_tables.sql',
  '008_add_mensaje_solicitudes.sql',
  '009_hotfix_medico_disponibilidad_excepciones.sql',
  '011_hotfix_clinicas_virtual_link.sql',
  '012_medico_turnos_config.sql',
  '013_membresia_planes_catalog.sql',
  '014_membresia_planes_vigencia_y_permisos.sql',
  '015_medico_recetas_mail_config.sql',
  '016_trial_period.sql',
  '017_add_dni_to_medicos.sql',
  '018_turnos_estados_alineacion.sql',
  '019_turnos_hora_fin_fix.sql',
  '020_obras_sociales_sin_cobertura.sql',
  '021_turnos_historial_estados.sql',
  '022_gerente_invitaciones.sql',
  '023_email_verificacion.sql',
  '024_turnos_notificaciones.sql',
  '025_consultorios_alquiler.sql',
  '026_adicional_consultorios.sql',
  '027_membresias_reactivadas_sin_trial.sql',
  '028_planes_limites_y_nombres.sql',
  '029_turnos_origen_y_recordatorios.sql',
  '030_medicos_tratamiento.sql',
  '031_notificaciones.sql',
  '032_membresia_cambios.sql',
  '033_link_reservas.sql',
  '034_guia_inicio.sql',
]

async function ensureLogTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS migration_log (
      id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
      archivo     VARCHAR(120) NOT NULL,
      aplicado_en DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_ml_archivo (archivo)
    ) ENGINE = InnoDB
  `)
}

async function appliedMigrations(conn) {
  try {
    const [rows] = await conn.query('SELECT archivo FROM migration_log')
    return new Set(rows.map((r) => r.archivo))
  } catch {
    return new Set()
  }
}

function splitStatements(sql) {
  // Separa statements por `;` pero respeta bloques DELIMITER $$ … DELIMITER ;
  // El driver mysql2 no soporta DELIMITER, así que lo manejamos manualmente.
  // Caso especial: líneas como "END$$" (sin espacio) terminan el bloque.
  const statements = []
  let current = ''
  let inDelimiterBlock = false

  for (const line of sql.split('\n')) {
    const trimmed = line.trim()

    // Ignorar líneas de comentario puras fuera de bloques
    if (!inDelimiterBlock && trimmed.startsWith('--')) continue

    if (/^DELIMITER\s+\$\$/i.test(trimmed)) {
      inDelimiterBlock = true
      continue
    }

    if (/^DELIMITER\s+;/i.test(trimmed)) {
      inDelimiterBlock = false
      if (current.trim()) {
        statements.push(current.trim())
        current = ''
      }
      continue
    }

    if (inDelimiterBlock) {
      // La línea puede terminar con $$ directamente (p.ej. "END$$")
      if (trimmed === '$$' || trimmed.endsWith('$$')) {
        // Agregar la parte antes del $$ (si existe) y cerrar el statement
        const withoutDelim = line.replace(/\$\$\s*$/, '')
        if (withoutDelim.trim()) current += withoutDelim + '\n'
        if (current.trim()) {
          statements.push(current.trim())
          current = ''
        }
      } else {
        current += line + '\n'
      }
    } else {
      current += line + '\n'
      if (trimmed.endsWith(';')) {
        const stmt = current.trim().replace(/;\s*$/, '').trim()
        if (stmt.length > 0) statements.push(stmt)
        current = ''
      }
    }
  }

  if (current.trim()) statements.push(current.trim())
  return statements.filter((s) => s.length > 0 && !/^--/.test(s))
}

async function run() {
  const conn = await pool.getConnection()

  try {
    await ensureLogTable(conn)
    const applied = await appliedMigrations(conn)

    let ran = 0

    for (const archivo of MIGRATIONS) {
      if (applied.has(archivo)) {
        console.log(`  ✓ ya aplicada: ${archivo}`)
        continue
      }

      const filePath = path.join(SQL_DIR, archivo)
      if (!fs.existsSync(filePath)) {
        console.warn(`  ⚠ no encontrada: ${archivo} — saltando`)
        continue
      }

      console.log(`  → aplicando: ${archivo}`)
      const sql = fs.readFileSync(filePath, 'utf8')
      const statements = splitStatements(sql)

      for (const stmt of statements) {
        try {
          await conn.query(stmt)
        } catch (err) {
          // Ignorar errores de "ya existe" / "ya insertado" que son idempotentes
          const ignorable = [
            'ER_TABLE_EXISTS_ERROR',
            'ER_DUP_ENTRY',
            'ER_DUP_KEYNAME',
            'ER_DUP_FIELDNAME',
            'ER_CANT_DROP_FIELD_OR_KEY',
            'ER_TRG_ALREADY_EXISTS',
          ]
          if (ignorable.includes(err.code)) continue
          throw new Error(`Error en ${archivo}:\n${stmt}\n\n${err.message}`)
        }
      }

      await conn.query('INSERT IGNORE INTO migration_log (archivo) VALUES (?)', [archivo])
      console.log(`  ✅ aplicada: ${archivo}`)
      ran++
    }

    if (ran === 0) {
      console.log('✅ Base de datos al día, sin migraciones pendientes.')
    } else {
      console.log(`\n✅ ${ran} migración(es) aplicada(s) correctamente.`)
    }
  } catch (err) {
    console.error('\n❌ Falló la migración:', err.message)
    process.exitCode = 1
  } finally {
    conn.release()
    await pool.end()
  }
}

if (require.main === module) {
  run()
}

module.exports = { MIGRATIONS, SQL_DIR, splitStatements }
