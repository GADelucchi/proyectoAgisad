import { Fragment, useMemo } from 'react'
import { ArrowRight } from 'lucide-react'
import {
  DIAS_LARGOS,
  DIAS_VISIBLES,
  MESES,
  fechaStr,
  rangoGrillaMes,
  resumirDia,
  sumarDias,
} from '../../../../utils/agendaSlots'
import AgendaLeyenda from './AgendaLeyenda'
import { ORDEN_ESTADOS, describirConteo, etiquetaConteo } from './estados'
import './AgendaVistas.css'

/** Número de semana ISO (la semana 1 es la que tiene el primer jueves del año). */
function numeroSemana(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7))
  const primerJueves = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  return 1 + Math.round(((d - primerJueves) / 86400000 - 3 + ((primerJueves.getUTCDay() + 6) % 7)) / 7)
}

function Conteo({ estado, n, conEtiqueta = true }) {
  return (
    <span className="agenda-mes-conteo">
      <span className={`agenda-leyenda-muestra chica agenda-estado--${estado}`} aria-hidden="true" />
      <strong>{n}</strong>
      {conEtiqueta && <>{' '}<span className="agenda-mes-conteo-label">{etiquetaConteo(estado, n)}</span></>}
    </span>
  )
}

/**
 * Vista mensual: por día, cuántos horarios libres, turnos dados, asistidos,
 * ausentes y bloqueados. Un día abre la vista diaria; la columna "Sem", la semanal.
 */
export default function AgendaMes({
  fecha,
  consultorios,
  duracionEstandar,
  turnosPorFecha,
  bloqueosPorClinica,
  onAbrirDia,
  onAbrirSemana,
}) {
  const hoyIso = fechaStr(new Date())
  const mes = fecha.getMonth()

  const { semanas, totales } = useMemo(() => {
    const { desde, hasta } = rangoGrillaMes(fecha)
    const acumulado = { libre: 0, dado: 0, asistio: 0, ausente: 0, bloqueado: 0 }
    const filas = []

    for (let lunes = desde; lunes <= hasta; lunes = sumarDias(lunes, 7)) {
      const dias = []
      for (let i = 0; i < 7; i += 1) {
        const dia = sumarDias(lunes, i)
        const enMes = dia.getMonth() === fecha.getMonth()
        const resumen = resumirDia({ fecha: dia, consultorios, duracionEstandar, turnosPorFecha, bloqueosPorClinica })
        if (enMes) ORDEN_ESTADOS.forEach((k) => { acumulado[k] += resumen.conteo[k] })
        dias.push({ fecha: dia, indice: i, enMes, ...resumen })
      }
      filas.push({ lunes, dias })
    }

    return { semanas: filas, totales: acumulado }
  }, [fecha, consultorios, duracionEstandar, turnosPorFecha, bloqueosPorClinica])

  if (consultorios.length === 0) {
    return <p className="agenda-no-trabaja">No hay consultorios cargados. Agregalos desde Configuracion para ver agenda.</p>
  }

  const hayTotales = ORDEN_ESTADOS.some((k) => totales[k] > 0)

  return (
    <div className="agenda-mes">
      <div className="agenda-mes-totales">
        <span className="agenda-mes-totales-titulo">{`En ${MESES[mes]}:`}</span>
        {hayTotales
          ? ORDEN_ESTADOS.filter((k) => totales[k] > 0).map((k) => (
              <span key={k} className="agenda-chip"><Conteo estado={k} n={totales[k]} /></span>
            ))
          : <span className="agenda-vista-ayuda">sin horarios ni turnos.</span>}
      </div>

      <AgendaLeyenda />

      <div className="agenda-mes-grilla">
        <span aria-hidden="true" />
        {DIAS_VISIBLES.map((nombre) => (
          <span key={nombre} className="agenda-mes-dianombre" aria-hidden="true">{nombre}</span>
        ))}

        {semanas.map(({ lunes, dias }) => {
          const domingo = sumarDias(lunes, 6)
          return (
            <Fragment key={fechaStr(lunes)}>
              <button
                type="button"
                className="agenda-mes-semana"
                onClick={() => onAbrirSemana(lunes)}
                aria-label={`Ver la semana del ${lunes.getDate()} de ${MESES[lunes.getMonth()]} al ${domingo.getDate()} de ${MESES[domingo.getMonth()]}`}
              >
                <span className="agenda-mes-semana-num">{`Sem ${numeroSemana(lunes)}`}</span>
                <span>{`${lunes.getDate()}–${domingo.getDate()}`}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>

              {dias.map((dia) => {
                const detalle = dia.atiende ? describirConteo(dia.conteo) || 'sin horarios' : 'no atiende'
                const clases = ['agenda-mes-dia']
                if (!dia.enMes) clases.push('fuera')
                if (dia.fechaIso === hoyIso) clases.push('hoy')
                return (
                  <button
                    key={dia.fechaIso}
                    type="button"
                    className={clases.join(' ')}
                    onClick={() => onAbrirDia(dia.fecha)}
                    aria-label={`${DIAS_LARGOS[dia.indice]} ${dia.fecha.getDate()} de ${MESES[dia.fecha.getMonth()]}: ${detalle}. Abrir vista diaria`}
                  >
                    <span className="agenda-mes-dia-num">{dia.fecha.getDate()}</span>
                    {dia.enMes && !dia.atiende && <span className="agenda-mes-no-atiende">No atiende</span>}
                    {dia.enMes && ORDEN_ESTADOS.filter((k) => dia.conteo[k] > 0).map((k) => (
                      <Conteo key={k} estado={k} n={dia.conteo[k]} />
                    ))}
                  </button>
                )
              })}
            </Fragment>
          )
        })}
      </div>

      <div className="agenda-vista-ayuda">Tocá un día para ver su agenda, o la columna “Sem” para ver esa semana.</div>
    </div>
  )
}
