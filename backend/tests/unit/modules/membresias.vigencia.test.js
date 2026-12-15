/**
 * La regla de "membresía vigente" vive en un solo lugar (vigencia.sql.js).
 * Estos tests fijan la regla y verifican que cada consulta que decide acceso
 * la use, en vez de una copia propia que se pueda desalinear.
 *
 * El SQL en sí no se ejecuta acá (eso requiere una base real).
 */
jest.mock('../../../src/db/query', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }))

const fs = require('fs')
const path = require('path')
const { query } = require('../../../src/db/query')
const { vigenteSql, vigenteCaseSql } = require('../../../src/modules/membresias/vigencia.sql')
const { SQL_DIR } = require('../../../src/scripts/migrate')
const { HOY_SQL } = require('../../../src/db/fechas.sql')

const oneLine = (sql) => sql.replace(/\s+/g, ' ').trim()

function lastSql() {
  const calls = query.mock.calls
  return oneLine(calls[calls.length - 1][0])
}

beforeEach(() => {
  query.mockReset()
  query.mockResolvedValue([])
})

describe('vigenteSql', () => {
  it('exige estado activa y mide la prueba o el pago según es_trial', () => {
    const sql = oneLine(vigenteSql('ms'))
    expect(sql).toContain("ms.estado = 'activa'")
    expect(sql).toContain(`ms.es_trial = 1 AND (ms.fecha_fin_trial IS NULL OR ms.fecha_fin_trial >= ${HOY_SQL})`)
    expect(sql).toContain(`ms.es_trial = 0 AND (ms.pagado_hasta IS NULL OR ms.pagado_hasta >= ${HOY_SQL})`)
  })

  it('"hoy" es la fecha de Argentina calculada desde UTC, no CURDATE()', () => {
    expect(HOY_SQL).toBe("DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '-03:00'))")
    expect(vigenteSql('m')).not.toContain('CURDATE()')
  })

  it('vigenteCaseSql la envuelve como 1/0', () => {
    expect(oneLine(vigenteCaseSql('m'))).toBe(`CASE WHEN ${oneLine(vigenteSql('m'))} THEN 1 ELSE 0 END`)
  })

  it.each(['', 'm.x', 'm; DROP TABLE x', '1abc', null])('rechaza el alias %p', (alias) => {
    expect(() => vigenteSql(alias)).toThrow('Alias SQL inválido')
  })
})

describe('todas las consultas usan la misma regla', () => {
  it('membresias.getCurrentMembershipByUserId', async () => {
    const { getCurrentMembershipByUserId } = require('../../../src/modules/membresias/membresias.service')
    await getCurrentMembershipByUserId(1)
    expect(lastSql()).toContain(`${oneLine(vigenteCaseSql('m'))} AS activa_vigente`)
  })

  it.each(['findUserByEmail', 'findUserById'])('auth.%s', async (fn) => {
    const authRepo = require('../../../src/modules/auth/auth.repository')
    await authRepo[fn](fn === 'findUserByEmail' ? 'a@x.com' : 1)
    expect(lastSql()).toContain(`${oneLine(vigenteCaseSql('ms'))} AS membresia_activa_vigente`)
  })

  it('consultorios.isConsultorioOperativo', async () => {
    const consultoriosRepo = require('../../../src/modules/consultorios/consultorios.repository')
    await consultoriosRepo.isConsultorioOperativo(1)
    expect(lastSql()).toContain(oneLine(vigenteSql('ms')))
  })

  it('admin.listUsuariosAdmin y findUsuarioBaseById', async () => {
    const adminRepo = require('../../../src/modules/admin/admin.repository')
    await adminRepo.listUsuariosAdmin({})
    expect(lastSql()).toContain(`${oneLine(vigenteCaseSql('ms'))} AS suscripcion_vigente`)
    await adminRepo.findUsuarioBaseById(1)
    expect(lastSql()).toContain(`${oneLine(vigenteCaseSql('mb'))} AS membresia_vigente`)
    expect(lastSql()).toContain('mb.es_trial AS membresia_es_trial')
  })

  it('no quedan copias de la regla fuera de vigencia.sql.js', () => {
    const srcDir = path.resolve(__dirname, '../../../src')
    const archivos = []
    const recorrer = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) recorrer(full)
        else if (entry.name.endsWith('.js') && entry.name !== 'vigencia.sql.js') archivos.push(full)
      }
    }
    recorrer(srcDir)

    const copias = archivos.filter((f) => /fecha_fin_trial\s*>=/.test(fs.readFileSync(f, 'utf8')))
    expect(copias).toEqual([])
  })

  it('ninguna consulta usa CURDATE() (depende de la zona del servidor de la base)', () => {
    const srcDir = path.resolve(__dirname, '../../../src')
    const conCurdate = []
    const recorrer = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) recorrer(full)
        else if (entry.name.endsWith('.js')) {
          // Se ignoran los comentarios que lo mencionan.
          const codigo = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
          if (codigo.includes('CURDATE()')) conCurdate.push(path.relative(srcDir, full))
        }
      }
    }
    recorrer(srcDir)
    expect(conCurdate).toEqual([])
  })
})

describe('migración 027', () => {
  const sql = oneLine(fs.readFileSync(path.join(SQL_DIR, '027_membresias_reactivadas_sin_trial.sql'), 'utf8'))

  it('solo toca membresías de prueba que pasaron por una reactivación', () => {
    expect(sql).toContain('UPDATE membresias SET es_trial = 0, fecha_fin = COALESCE(pagado_hasta, fecha_fin) WHERE es_trial = 1')
    expect(sql).toContain('pagado_hasta > fecha_fin_trial')
    expect(sql).toContain("pm.estado = 'aprobado'")
  })
})
