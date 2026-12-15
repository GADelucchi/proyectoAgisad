import { useEffect, useMemo, useState } from 'react'
import Button from '../ui/Button'
import { reportesApi } from '../../services/reportes.api'
import {
  PRESETS,
  descargarCsv,
  etiquetaPeriodo,
  etiquetaPeriodoLarga,
  formatoFecha,
  horaTexto,
  porcentajeTexto,
  rangoPreset,
  validarRango,
  variacion,
} from '../../utils/reportes'
import './ReporteEstadisticas.css'

const AGRUPACION_LABEL = { dia: 'por día', semana: 'por semana', mes: 'por mes' }

function plural(n, uno, varios) {
  return `${n} ${Number(n) === 1 ? uno : varios}`
}

// ── Piezas ──────────────────────────────────────────────────────────────

function Variacion({ actual, anterior }) {
  const v = variacion(actual, anterior)
  if (v.diferencia === 0) return <span className="rep-kpi-delta">Igual que el período anterior</span>
  const signo = v.diferencia > 0 ? '+' : '−'
  const flecha = v.diferencia > 0 ? '▲' : '▼'
  const pct = v.porcentaje === null ? '' : ` (${signo}${Math.abs(v.porcentaje)}%)`
  return (
    <span className="rep-kpi-delta">
      <span aria-hidden="true">{flecha} </span>
      {`${signo}${Math.abs(v.diferencia)}${pct} vs. período anterior`}
    </span>
  )
}

function Kpi({ valor, label, detalle }) {
  return (
    <div className="rep-kpi">
      <span className="rep-kpi-valor">{valor}</span>
      <span className="rep-kpi-label">{label}</span>
      {detalle && <span className="rep-kpi-detalle">{detalle}</span>}
    </div>
  )
}

/** Escala del eje: un tope "redondo" para que las líneas guía caigan en números legibles. */
function topeEje(maximo) {
  if (maximo <= 4) return Math.max(maximo, 1)
  const paso = 10 ** Math.floor(Math.log10(maximo))
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * paso >= maximo) return m * paso
  }
  return maximo
}

function GraficoSerie({ serie, agrupacion }) {
  const [activo, setActivo] = useState(null)
  const maximo = Math.max(0, ...serie.map((s) => s.turnos))
  const tope = topeEje(maximo)
  const cadaCuanto = Math.max(1, Math.ceil(serie.length / 6))
  const punto = activo !== null ? serie[activo] : null

  return (
    <div className="rep-chart">
      <div className="rep-chart-plot" onMouseLeave={() => setActivo(null)}>
        <div className="rep-chart-guias" aria-hidden="true">
          <span style={{ bottom: '100%' }}>{tope}</span>
          <span style={{ bottom: '50%' }}>{Number.isInteger(tope / 2) ? tope / 2 : ''}</span>
          <span style={{ bottom: '0%' }}>0</span>
        </div>
        <div className="rep-chart-barras">
          {serie.map((s, i) => {
            const alto = tope > 0 ? (s.turnos / tope) * 100 : 0
            const etiqueta = `${etiquetaPeriodoLarga(s.periodo, agrupacion)}: ${plural(s.turnos, 'turno', 'turnos')}, ${plural(s.cancelados, 'cancelado', 'cancelados')}`
            return (
              <div
                key={s.periodo}
                className={`rep-chart-col ${activo === i ? 'activo' : ''}`}
                tabIndex={0}
                aria-label={etiqueta}
                onMouseEnter={() => setActivo(i)}
                onFocus={() => setActivo(i)}
                onBlur={() => setActivo(null)}
              >
                {s.turnos > 0 && <div className="rep-chart-barra" style={{ height: `${alto}%` }} />}
              </div>
            )
          })}
        </div>
        {punto && (
          <div
            className="rep-chart-tooltip"
            role="status"
            style={{ left: `${((activo + 0.5) / serie.length) * 100}%` }}
          >
            <strong>{etiquetaPeriodoLarga(punto.periodo, agrupacion)}</strong>
            <span>{plural(punto.turnos, 'turno', 'turnos')}</span>
            {punto.cancelados > 0 && <span>{plural(punto.cancelados, 'cancelado', 'cancelados')}</span>}
          </div>
        )}
      </div>
      <div className="rep-chart-eje" aria-hidden="true">
        {serie.map((s, i) => (
          <span key={s.periodo}>{i % cadaCuanto === 0 ? etiquetaPeriodo(s.periodo, agrupacion) : ''}</span>
        ))}
      </div>
    </div>
  )
}

function BarrasHorizontales({ filas }) {
  const maximo = Math.max(1, ...filas.map((f) => f.valor))
  return (
    <ul className="rep-hbars">
      {filas.map((f) => (
        <li key={f.label} className="rep-hbar" title={`${f.label}: ${plural(f.valor, 'turno', 'turnos')}`}>
          <span className="rep-hbar-label">{f.label}</span>
          <span className="rep-hbar-track">
            {f.valor > 0 && <span className="rep-hbar-fill" style={{ width: `${(f.valor / maximo) * 100}%` }} />}
          </span>
          <span className="rep-hbar-valor">{f.valor}</span>
        </li>
      ))}
    </ul>
  )
}

function Tabla({ titulo, columnas, filas, vacio }) {
  return (
    <section className="rep-card">
      <h4>{titulo}</h4>
      {filas.length === 0 ? (
        <p className="rep-vacio">{vacio}</p>
      ) : (
        <div className="rep-tabla-wrap">
          <table className="rep-tabla">
            <thead>
              <tr>{columnas.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <tr key={f.key ?? i}>
                  {columnas.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{f[c.key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const COLUMNAS_DESGLOSE = [
  { key: 'turnos', label: 'Turnos', num: true },
  { key: 'atendidos', label: 'Atendidos', num: true },
  { key: 'ausentes', label: 'Ausentes', num: true },
  { key: 'cancelados', label: 'Cancelados', num: true },
]

function UsoDelPlan({ plan }) {
  if (!plan) return null
  const sinTope = plan.limite_turnos_mes === null
  const cerca = !sinTope && plan.porcentaje_usado >= 80
  return (
    <section className="rep-card rep-plan">
      <h4>Tu plan este mes{plan.nombre ? ` · ${plan.nombre}` : ''}</h4>
      {sinTope ? (
        <p>{plural(plan.turnos_online_mes, 'turno online reservado', 'turnos online reservados')} este mes. Tu plan no tiene tope.</p>
      ) : (
        <>
          <p>
            <strong>{plan.turnos_online_mes}</strong> de {plan.limite_turnos_mes} turnos online usados este mes
            {' '}({plan.porcentaje_usado}%).
          </p>
          <div
            className="rep-meter"
            role="meter"
            aria-label="Turnos online usados este mes"
            aria-valuemin={0}
            aria-valuemax={plan.limite_turnos_mes}
            aria-valuenow={plan.turnos_online_mes}
          >
            <span style={{ width: `${plan.porcentaje_usado}%` }} />
          </div>
          {cerca && (
            <p className="rep-aviso">
              <span aria-hidden="true">⚠ </span>
              Estás cerca del tope. Al llegar, los pacientes no pueden reservar online hasta el mes que viene
              (vos sí podés seguir cargando turnos desde la agenda).
            </p>
          )}
        </>
      )}
      {plan.cubierto_por_gerente && <p className="rep-nota">El plan lo cubre la clínica que te sumó.</p>}
    </section>
  )
}

function Solicitudes({ solicitudes }) {
  if (!solicitudes) return null
  const { recetas, mensajes } = solicitudes
  return (
    <section className="rep-card">
      <h4>Recetas y mensajes</h4>
      <div className="rep-mini-grid">
        <Kpi valor={recetas.total} label="Recetas pedidas" detalle={`${recetas.urgentes} urgentes · ${recetas.pendientes} pendientes`} />
        <Kpi valor={recetas.resueltas} label="Recetas resueltas" detalle={`${recetas.rechazadas} rechazadas`} />
        <Kpi valor={mensajes.total} label="Mensajes recibidos" detalle={`${mensajes.pendientes} sin responder`} />
      </div>
    </section>
  )
}

// ── Componente principal ────────────────────────────────────────────────

/**
 * Reporte de la propia cuenta. modo "medico": sus turnos, recetas y uso del
 * plan. modo "gerente": los turnos de sus clínicas, con desglose por
 * profesional y filtros por clínica y profesional.
 */
export default function ReporteEstadisticas({ modo = 'medico' }) {
  const esGerente = modo === 'gerente'
  const [preset, setPreset] = useState('mes')
  const [rango, setRango] = useState(() => rangoPreset('mes'))
  const [idClinica, setIdClinica] = useState('')
  const [idMedico, setIdMedico] = useState('')
  const [resultado, setResultado] = useState({ clave: null, data: null, error: '' })

  const errorRango = validarRango(rango)
  const filtros = useMemo(
    () => (esGerente
      ? { desde: rango.desde, hasta: rango.hasta, id_clinica: idClinica, id_medico: idMedico }
      : { desde: rango.desde, hasta: rango.hasta }),
    [esGerente, rango.desde, rango.hasta, idClinica, idMedico]
  )
  const clave = JSON.stringify(filtros)
  const cargando = !errorRango && resultado.clave !== clave

  useEffect(() => {
    if (errorRango) return undefined
    let cancelado = false
    const pedido = esGerente ? reportesApi.gerente(filtros) : reportesApi.medico(filtros)
    pedido
      .then((data) => {
        if (!cancelado) setResultado({ clave, data, error: '' })
      })
      .catch((err) => {
        if (!cancelado) setResultado({ clave, data: null, error: err?.message || 'No se pudo generar el reporte.' })
      })
    return () => { cancelado = true }
  }, [clave, filtros, esGerente, errorRango])

  function elegirPreset(id) {
    setPreset(id)
    if (id !== 'personalizado') setRango(rangoPreset(id))
  }

  function cambiarFecha(campo, valor) {
    setPreset('personalizado')
    setRango((prev) => ({ ...prev, [campo]: valor }))
  }

  const data = resultado.data
  const r = data?.resumen

  return (
    <div className="rep">
      <section className="rep-card rep-filtros" aria-label="Filtros del reporte">
        <div className="rep-filtros-campos">
          <div className="form-group">
            <label className="form-label" htmlFor="rep-preset">Período</label>
            <select id="rep-preset" className="form-select" value={preset} onChange={(e) => elegirPreset(e.target.value)}>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rep-desde">Desde</label>
            <input id="rep-desde" type="date" className="form-input" value={rango.desde} onChange={(e) => cambiarFecha('desde', e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rep-hasta">Hasta</label>
            <input id="rep-hasta" type="date" className="form-input" value={rango.hasta} onChange={(e) => cambiarFecha('hasta', e.target.value)} />
          </div>
          {esGerente && (
            <>
              <div className="form-group">
                <label className="form-label" htmlFor="rep-clinica">Clínica</label>
                <select id="rep-clinica" className="form-select" value={idClinica} onChange={(e) => setIdClinica(e.target.value)}>
                  <option value="">Todas</option>
                  {(data?.filtros?.clinicas || []).map((c) => <option key={c.id_clinica} value={c.id_clinica}>{c.nombre}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="rep-medico">Profesional</label>
                <select id="rep-medico" className="form-select" value={idMedico} onChange={(e) => setIdMedico(e.target.value)}>
                  <option value="">Todos</option>
                  {(data?.filtros?.medicos || []).map((m) => <option key={m.id_medico} value={m.id_medico}>{m.nombre} {m.apellido}</option>)}
                </select>
              </div>
            </>
          )}
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!data || cargando}
          onClick={() => descargarCsv(data, `reporte-agisad-${data.periodo.desde}-a-${data.periodo.hasta}.csv`)}
        >
          Descargar CSV
        </Button>
      </section>

      {errorRango && <p className="rep-error" role="alert">{errorRango}</p>}
      {!errorRango && resultado.error && resultado.clave === clave && <p className="rep-error" role="alert">{resultado.error}</p>}
      {cargando && <p className="rep-cargando" role="status">{data ? 'Actualizando…' : 'Cargando reporte…'}</p>}

      {data && r && (
        <div className={`rep-contenido ${cargando ? 'rep-viejo' : ''}`}>
          <p className="rep-periodo">
            Del {formatoFecha(data.periodo.desde)} al {formatoFecha(data.periodo.hasta)}.
            Se compara con el {formatoFecha(data.anterior.desde)} al {formatoFecha(data.anterior.hasta)}.
          </p>

          <div className="rep-kpis">
            <div className="rep-kpi">
              <span className="rep-kpi-valor">{r.turnos}</span>
              <span className="rep-kpi-label">Turnos</span>
              <Variacion actual={r.turnos} anterior={data.anterior.turnos} />
            </div>
            <Kpi
              valor={porcentajeTexto(r.tasa_asistencia)}
              label="Asistencia"
              detalle={`${r.atendidos} atendidos · ${r.ausentes} ausentes`}
            />
            <Kpi
              valor={porcentajeTexto(r.tasa_cancelacion)}
              label="Cancelaciones"
              detalle={`${r.cancelados_paciente} del paciente · ${r.cancelados_clinica} del consultorio`}
            />
            <Kpi
              valor={data.pacientes.unicos}
              label="Pacientes"
              detalle={`${data.pacientes.nuevos} nuevos · ${data.pacientes.recurrentes} que vuelven`}
            />
            <Kpi valor={`${r.horas} h`} label="Horas agendadas" detalle={`${r.proximos} turnos próximos`} />
            <Kpi
              valor={porcentajeTexto(r.porcentaje_online)}
              label="Reservados online"
              detalle={`${r.online} online · ${r.agenda} desde la agenda`}
            />
          </div>

          {r.sin_marcar > 0 && (
            <p className="rep-aviso rep-card">
              <span aria-hidden="true">⚠ </span>
              {plural(r.sin_marcar, 'turno pasado sigue', 'turnos pasados siguen')} sin marcar si el paciente vino.
              Marcalos en la agenda para que la asistencia sea exacta.
            </p>
          )}

          {!esGerente && <UsoDelPlan plan={data.plan} />}

          {r.total === 0 ? (
            <section className="rep-card">
              <p className="rep-vacio">No hay turnos en este período.</p>
            </section>
          ) : (
            <>
              <section className="rep-card">
                <h4>Turnos {AGRUPACION_LABEL[data.periodo.agrupacion]}</h4>
                <p className="rep-nota">Sin contar los cancelados. Pasá el mouse por una barra para ver el detalle.</p>
                <GraficoSerie serie={data.serie} agrupacion={data.periodo.agrupacion} />
                <details className="rep-detalle">
                  <summary>Ver como tabla</summary>
                  <div className="rep-tabla-wrap">
                    <table className="rep-tabla">
                      <thead><tr><th>Período</th><th className="num">Turnos</th><th className="num">Cancelados</th></tr></thead>
                      <tbody>
                        {data.serie.map((s) => (
                          <tr key={s.periodo}>
                            <td>{etiquetaPeriodoLarga(s.periodo, data.periodo.agrupacion)}</td>
                            <td className="num">{s.turnos}</td>
                            <td className="num">{s.cancelados}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>

              <div className="rep-dos">
                <section className="rep-card">
                  <h4>Por día de la semana</h4>
                  <BarrasHorizontales filas={data.por_dia_semana.map((d) => ({ label: d.nombre, valor: d.turnos }))} />
                </section>
                <section className="rep-card">
                  <h4>Por horario</h4>
                  {data.por_hora.length === 0 ? (
                    <p className="rep-vacio">Sin turnos.</p>
                  ) : (
                    <BarrasHorizontales filas={data.por_hora.map((h) => ({ label: horaTexto(h.hora), valor: h.turnos }))} />
                  )}
                </section>
              </div>

              {esGerente && (
                <Tabla
                  titulo="Por profesional"
                  vacio="Sin turnos."
                  columnas={[
                    { key: 'profesional', label: 'Profesional' },
                    ...COLUMNAS_DESGLOSE,
                    { key: 'horas', label: 'Horas', num: true },
                    { key: 'pacientes', label: 'Pacientes', num: true },
                  ]}
                  filas={(data.por_medico || []).map((m) => ({ ...m, key: m.id_medico, profesional: `${m.nombre} ${m.apellido}` }))}
                />
              )}

              <Tabla
                titulo="Por tipo de turno"
                vacio="Sin turnos."
                columnas={[{ key: 'nombre', label: 'Tipo' }, ...COLUMNAS_DESGLOSE]}
                filas={data.por_tipo.map((t) => ({ ...t, key: t.id_tipo_turno ?? 'sin-tipo' }))}
              />

              <Tabla
                titulo="Por consultorio"
                vacio="Sin turnos."
                columnas={[{ key: 'nombre', label: 'Consultorio' }, ...COLUMNAS_DESGLOSE, { key: 'horas', label: 'Horas', num: true }]}
                filas={data.por_consultorio.map((c) => ({ ...c, key: c.id_clinica }))}
              />
            </>
          )}

          {!esGerente && <Solicitudes solicitudes={data.solicitudes} />}
        </div>
      )}
    </div>
  )
}
