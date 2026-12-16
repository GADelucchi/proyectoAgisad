import { useMemo } from 'react'
import {
  DIAS_LARGOS,
  DIAS_VISIBLES,
  fechaStr,
  inicioSemana,
  minutosAHora,
  pad,
  resumirDia,
  sumarDias,
} from '../../../../utils/agendaSlots'
import AgendaLeyenda from './AgendaLeyenda'
import { ESTADOS_AGENDA, describirConteo } from './estados'
import './AgendaVistas.css'

const PX_HORA = 40

function nombrePaciente(turno) {
  return `${turno?.paciente_apellido || ''} ${turno?.paciente_nombre || ''}`.trim()
}

/**
 * Vista semanal: franjas finas por estado, una columna por día, recortada a las
 * horas en que se atiende esa semana (de la primera hora a la última).
 * Con varios consultorios, cada uno ocupa su carril dentro del día.
 */
export default function AgendaSemana({
  fecha,
  consultorios,
  duracionEstandar,
  turnosPorFecha,
  bloqueosPorClinica,
  onAbrirDia,
}) {
  const ahora = new Date()
  const hoyIso = fechaStr(ahora)
  const minutoActual = ahora.getHours() * 60 + ahora.getMinutes()

  const semana = useMemo(() => {
    const lunes = inicioSemana(fecha)
    const dias = Array.from({ length: 7 }, (_, i) => {
      const dia = sumarDias(lunes, i)
      return { fecha: dia, indice: i, ...resumirDia({ fecha: dia, consultorios, duracionEstandar, turnosPorFecha, bloqueosPorClinica }) }
    })

    const franjas = dias.flatMap((d) => d.franjas)
    if (franjas.length === 0) return { dias, desde: null, hasta: null, carriles: [] }

    const desde = Math.floor(Math.min(...franjas.map((f) => f.inicio)) / 60) * 60
    const hasta = Math.ceil(Math.max(...franjas.map((f) => f.fin)) / 60) * 60
    // Solo los consultorios que tienen algo esta semana ocupan carril.
    const carriles = [...new Set(franjas.map((f) => f.carril))].sort((a, b) => a - b)
    return { dias, desde, hasta, carriles }
  }, [fecha, consultorios, duracionEstandar, turnosPorFecha, bloqueosPorClinica])

  if (consultorios.length === 0) {
    return <p className="agenda-no-trabaja">No hay consultorios cargados. Agregalos desde Configuracion para ver agenda.</p>
  }

  const { dias, desde, hasta, carriles } = semana
  const variosCarriles = carriles.length > 1
  const altura = desde === null ? 0 : ((hasta - desde) / 60) * PX_HORA
  const horas = desde === null ? 0 : (hasta - desde) / 60
  const paso = horas > 12 ? 2 : 1
  const marcas = []
  for (let h = 0; h < horas; h += paso) marcas.push(desde / 60 + h)

  const nombreConsultorio = (idClinica) => consultorios.find((c) => Number(c.id) === Number(idClinica))?.nombre || ''

  return (
    <div className="agenda-semana">
      <AgendaLeyenda />

      {desde === null ? (
        <p className="agenda-no-trabaja">No hay horarios ni turnos esta semana.</p>
      ) : (
        <div className="agenda-semana-scroll">
          <div className="agenda-semana-grilla">
            <span className="agenda-semana-esquina" aria-hidden="true" />
            {dias.map((dia) => {
              const turnos = dia.conteo.dado + dia.conteo.asistio + dia.conteo.ausente
              const resumen = dia.atiende
                ? `${turnos} turno${turnos === 1 ? '' : 's'} · ${dia.conteo.libre} libre${dia.conteo.libre === 1 ? '' : 's'}`
                : 'No atiende'
              return (
                <button
                  key={dia.fechaIso}
                  type="button"
                  className={`agenda-semana-cab${dia.fechaIso === hoyIso ? ' hoy' : ''}`}
                  onClick={() => onAbrirDia(dia.fecha)}
                  aria-label={`${DIAS_LARGOS[dia.indice]} ${dia.fecha.getDate()}: ${dia.atiende ? describirConteo(dia.conteo) || 'sin horarios' : 'no atiende'}. Abrir vista diaria`}
                >
                  <span className="agenda-semana-cab-dia">{DIAS_VISIBLES[dia.indice]}</span>
                  <span className="agenda-semana-cab-num">{dia.fecha.getDate()}</span>
                  <span className="agenda-semana-cab-resumen">{resumen}</span>
                </button>
              )
            })}

            <div className="agenda-semana-eje" style={{ height: altura }} aria-hidden="true">
              {marcas.map((h, i) => (
                <span key={h} className={i === 0 ? 'primera' : undefined} style={{ top: (h * 60 - desde) / 60 * PX_HORA }}>
                  {`${pad(h)}:00 h`}
                </span>
              ))}
            </div>

            {dias.map((dia) => {
              const esHoy = dia.fechaIso === hoyIso
              return (
                <div
                  key={dia.fechaIso}
                  className={`agenda-semana-col${esHoy ? ' hoy' : ''}`}
                  style={{ height: altura, backgroundSize: `100% ${PX_HORA}px` }}
                >
                  {dia.franjas.map((f) => {
                    const carril = carriles.indexOf(f.carril)
                    const ancho = 100 / carriles.length
                    const paciente = f.turno ? nombrePaciente(f.turno) : ''
                    const detalle = [
                      `${DIAS_VISIBLES[dia.indice]} ${pad(dia.fecha.getDate())}/${pad(dia.fecha.getMonth() + 1)}`,
                      `${minutosAHora(f.inicio)}–${minutosAHora(f.fin)}`,
                      ESTADOS_AGENDA[f.estado].label,
                      paciente,
                      variosCarriles ? nombreConsultorio(f.idClinica) : '',
                    ].filter(Boolean).join(' · ')
                    return (
                      <button
                        key={`${f.idClinica}-${f.inicio}-${f.turno?.id_turno ?? f.estado}`}
                        type="button"
                        tabIndex={-1}
                        className={`agenda-franja agenda-estado--${f.estado}`}
                        style={{
                          top: ((f.inicio - desde) / 60) * PX_HORA + 1,
                          height: Math.max(((f.fin - f.inicio) / 60) * PX_HORA - 2, 3),
                          left: `calc(${carril * ancho}% + 4px)`,
                          width: `calc(${ancho}% - 8px)`,
                        }}
                        title={detalle}
                        aria-label={detalle}
                        onClick={() => onAbrirDia(dia.fecha)}
                      />
                    )
                  })}
                  {esHoy && minutoActual >= desde && minutoActual <= hasta && (
                    <span
                      className="agenda-semana-ahora"
                      style={{ top: ((minutoActual - desde) / 60) * PX_HORA }}
                      aria-hidden="true"
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="agenda-vista-ayuda">
        Pasá el mouse por una franja para ver el horario, el estado y el paciente. Tocá una franja o el día para abrir su agenda.
        {variosCarriles && ' Cada consultorio tiene su carril dentro del día.'}
      </div>
    </div>
  )
}
