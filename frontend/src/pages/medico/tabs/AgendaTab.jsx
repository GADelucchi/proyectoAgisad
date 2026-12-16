import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, UserPlus } from 'lucide-react'
import { useAuth } from '../../../context/AuthContext'
import { medicosApi } from '../../../services/medicos.api'
import { pacientesApi } from '../../../services/pacientes.api'
import SmartDateInput from '../../../components/ui/SmartDateInput'
import { turnosApi } from '../../../services/turnos.api'
import { formatDateDdMmYyyy, formatTime24h } from '../../../utils/dateFormat'
import {
  agruparBloqueos,
  agruparTurnosPorFecha,
  buildSlotsForDate,
  fechaStr,
  horaKey,
  inicioSemana,
  MESES,
  rangoGrillaMes,
  resolverSlot as resolverSlotCompartido,
  startOfDay,
  sumarDias,
  sumarMinutos,
  toMinutes,
} from '../../../utils/agendaSlots'
import AgendaMes from './agenda/AgendaMes'
import AgendaSemana from './agenda/AgendaSemana'
import './AgendaTab.css'

const VISTAS = [
  { id: 'dia', label: 'Día' },
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mes' },
]

const PERIODO = { dia: 'Día', semana: 'Semana', mes: 'Mes' }

function mesCorto(date) {
  return MESES[date.getMonth()].slice(0, 3)
}

function estadoLabel(estado) {
  if (estado === 'completado') return 'Asistio'
  if (estado === 'ausente') return 'No asistio'
  if (estado === 'cancelado_clinica' || estado === 'cancelado_paciente') return 'Cancelado'
  if (estado === 'en_curso') return 'En curso'
  if (estado === 'confirmado') return 'Confirmado'
  return 'Pendiente'
}

// Asistio y no asistio se comunican con el color del slot, así que no repiten badge.
function claseEstadoTurno(estado) {
  if (estado === 'completado') return 'asistio'
  if (estado === 'ausente') return 'ausente'
  return ''
}

const FORM_ALTA_VACIO = {
  dni: '',
  nombre: '',
  apellido: '',
  email: '',
  telefono: '',
  fecha_nac: '',
}

function nombrePaciente(p) {
  return `${p?.apellido || ''} ${p?.nombre || ''}`.trim() || 'Paciente'
}

export default function AgendaTab({ doctorId, readOnly = false, onResumenDia }) {
  const { usuario } = useAuth()
  const isSelfMedico = !doctorId && usuario?.rol === 'medico'
  const ownerDoctorId = doctorId || null
  const [consultorios, setConsultorios] = useState([])
  const [fecha, setFecha] = useState(new Date())
  const [vista, setVista] = useState('dia')
  const [turnos, setTurnos] = useState([])
  const [bloqueos, setBloqueos] = useState([])
  const [mensajeAccion, setMensajeAccion] = useState('')
  const [slotAgendando, setSlotAgendando] = useState(null)
  const [pacientes, setPacientes] = useState([])
  const [formTurno, setFormTurno] = useState({ id_paciente: '', motivo: '', id_tipo_turno: '' })
  const [busquedaPaciente, setBusquedaPaciente] = useState('')
  const [tiposTurno, setTiposTurno] = useState([])
  const [guardandoTurno, setGuardandoTurno] = useState(false)
  const [recargarTurnos, setRecargarTurnos] = useState(0)
  const [duracionEstandar, setDuracionEstandar] = useState(30)
  const [editandoFecha, setEditandoFecha] = useState(false)
  const [altaPaciente, setAltaPaciente] = useState(null)
  const [formAlta, setFormAlta] = useState(FORM_ALTA_VACIO)
  const [guardandoAlta, setGuardandoAlta] = useState(false)
  const [mensajeAlta, setMensajeAlta] = useState('')

  useEffect(() => {
    if (!ownerDoctorId && !isSelfMedico) return

    let cancelled = false
    const request = ownerDoctorId
      ? medicosApi.listClinicasByMedico(ownerDoctorId)
      : medicosApi.listMyClinicas()

    request
      .then((rows) => {
        if (!cancelled) setConsultorios(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!cancelled) setConsultorios([])
      })

    return () => {
      cancelled = true
    }
  }, [ownerDoctorId, isSelfMedico])

  // Día pide un día; Semana, de lunes a domingo; Mes, la grilla entera (semanas completas).
  const { desde, hasta } = useMemo(() => {
    if (vista === 'semana') {
      const lunes = inicioSemana(fecha)
      return { desde: fechaStr(lunes), hasta: fechaStr(sumarDias(lunes, 6)) }
    }
    if (vista === 'mes') {
      const grilla = rangoGrillaMes(fecha)
      return { desde: fechaStr(grilla.desde), hasta: fechaStr(grilla.hasta) }
    }
    const dia = fechaStr(fecha)
    return { desde: dia, hasta: dia }
  }, [vista, fecha])

  useEffect(() => {
    if (!ownerDoctorId && !isSelfMedico) return

    let cancelled = false

    const turnosReq = ownerDoctorId
      ? turnosApi.listarPorMedico({ idMedico: ownerDoctorId, desde, hasta })
      : turnosApi.listarPorMedico({ desde, hasta })

    turnosReq
      .then((rows) => {
        if (!cancelled) setTurnos(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!cancelled) setTurnos([])
      })

    return () => {
      cancelled = true
    }
  }, [ownerDoctorId, isSelfMedico, desde, hasta, recargarTurnos])

  useEffect(() => {
    // El médico lee los suyos; asistentes y gerentes, los del médico que ven,
    // para que un horario bloqueado no les aparezca como libre.
    const request = isSelfMedico && !readOnly
      ? medicosApi.listMyBloqueos()
      : ownerDoctorId
        ? turnosApi.listarBloqueos({ idMedico: ownerDoctorId })
        : null
    if (!request) return

    let cancelled = false
    request
      .then((rows) => {
        if (!cancelled) setBloqueos(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!cancelled) setBloqueos([])
      })

    return () => {
      cancelled = true
    }
  }, [isSelfMedico, readOnly, ownerDoctorId])

  useEffect(() => {
    if (!ownerDoctorId && !isSelfMedico) return

    let cancelled = false
    const request = ownerDoctorId
      ? medicosApi.getTurnosConfigByMedico(ownerDoctorId)
      : medicosApi.getMyTurnosConfig()

    request
      .then((config) => {
        if (cancelled) return
        const valor = Number(config?.duracion_turno_estandar)
        if (Number.isFinite(valor) && valor > 0) setDuracionEstandar(valor)
        setTiposTurno(Array.isArray(config?.tipos_turno) ? config.tipos_turno : [])
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [ownerDoctorId, isSelfMedico])

  /** Las flechas avanzan un día, una semana o un mes según la vista. */
  function mover(n) {
    if (vista === 'semana') setFecha(sumarDias(fecha, 7 * n))
    else if (vista === 'mes') setFecha(new Date(fecha.getFullYear(), fecha.getMonth() + n, 1))
    else setFecha(sumarDias(fecha, n))
    setSlotAgendando(null)
  }

  function abrirVista(nuevaVista, nuevaFecha = fecha) {
    setVista(nuevaVista)
    setFecha(nuevaFecha)
    setSlotAgendando(null)
    setEditandoFecha(false)
  }

  /** Salta a una fecha concreta (YYYY-MM-DD) escrita a mano o elegida del calendario. */
  function irAFecha(iso) {
    if (!iso) return
    const [y, m, d] = iso.split('-').map(Number)
    if (!y || !m || !d) return
    const destino = new Date(y, m - 1, d)
    if (Number.isNaN(destino.getTime())) return
    setFecha(destino)
    setSlotAgendando(null)
  }

  const pacienteSeleccionado = useMemo(
    () => pacientes.find((p) => String(p.id_paciente) === String(formTurno.id_paciente)) || null,
    [pacientes, formTurno.id_paciente]
  )

  const pacientesFiltrados = useMemo(() => {
    const q = busquedaPaciente.trim().toLowerCase()
    if (!q) return []
    return pacientes
      .filter((p) => `${p.nombre || ''} ${p.apellido || ''} ${p.dni || ''}`.toLowerCase().includes(q))
      .slice(0, 8)
  }, [pacientes, busquedaPaciente])

  const fechaLabel = useMemo(() => {
    if (vista === 'semana') {
      const lunes = inicioSemana(fecha)
      const domingo = sumarDias(lunes, 6)
      return `${lunes.getDate()} ${mesCorto(lunes)} – ${domingo.getDate()} ${mesCorto(domingo)} ${domingo.getFullYear()}`
    }
    if (vista === 'mes') {
      const mes = MESES[fecha.getMonth()]
      return `${mes[0].toUpperCase()}${mes.slice(1)} ${fecha.getFullYear()}`
    }
    return formatDateDdMmYyyy(fecha)
  }, [vista, fecha])
  const slotsByClinica = useMemo(() => {
    const map = {}
    for (const consultorio of consultorios) {
      map[consultorio.id] = buildSlotsForDate(consultorio, startOfDay(fecha), duracionEstandar)
    }
    return map
  }, [consultorios, fecha, duracionEstandar])

  const turnosDelDia = useMemo(() => agruparTurnosPorFecha(turnos), [turnos])
  const bloqueosByClinicaAndDate = useMemo(() => agruparBloqueos(bloqueos), [bloqueos])

  const resolverSlot = useCallback(
    ({ slot, idClinica, fechaIso }) => resolverSlotCompartido({
      slot,
      idClinica,
      fechaIso,
      turnosPorFecha: turnosDelDia,
      bloqueosPorClinica: bloqueosByClinicaAndDate,
    }),
    [turnosDelDia, bloqueosByClinicaAndDate]
  )

  const resumenDia = useMemo(() => {
    const fechaIso = fechaStr(fecha)
    let libres = 0

    for (const consultorio of consultorios) {
      for (const slot of (slotsByClinica[consultorio.id] || [])) {
        if (resolverSlot({ slot, idClinica: consultorio.id, fechaIso }).tipo === 'libre') libres += 1
      }
    }

    return {
      fechaIso,
      fechaLabel: formatDateDdMmYyyy(fecha),
      turnos: (turnosDelDia[fechaIso] || []).length,
      libres,
    }
  }, [fecha, consultorios, slotsByClinica, turnosDelDia, resolverSlot])

  useEffect(() => {
    onResumenDia?.(resumenDia)
  }, [onResumenDia, resumenDia])

  async function marcarEstado(idTurno, estado) {
    try {
      await turnosApi.cambiarEstado(idTurno, estado)
      setTurnos((prev) => prev.map((t) => (t.id_turno === idTurno ? { ...t, estado } : t)))
      setMensajeAccion('Estado actualizado.')
    } catch (err) {
      setMensajeAccion(err?.message || 'No se pudo actualizar el turno.')
    }
  }

  async function abrirAgendar({ idClinica, fechaIso, hora, duracion, finAtencion }) {
    setMensajeAccion('')
    setFormTurno({ id_paciente: '', motivo: '', id_tipo_turno: '' })
    setBusquedaPaciente('')
    setSlotAgendando({ idClinica, fechaIso, hora: horaKey(hora), duracion: duracion || 30, finAtencion: finAtencion ?? Infinity })

    if (pacientes.length > 0) return

    try {
      const rows = await pacientesApi.list(ownerDoctorId ? { idMedico: ownerDoctorId } : {})
      setPacientes(Array.isArray(rows) ? rows : [])
    } catch {
      setPacientes([])
      setMensajeAccion('No se pudo cargar el listado de pacientes.')
    }
  }

  async function agendarTurno(event) {
    event.preventDefault()
    if (!slotAgendando || !formTurno.id_paciente) return

    setGuardandoTurno(true)
    setMensajeAccion('')
    try {
      // Si se eligió un tipo de turno, su duración manda sobre la del slot:
      // una "Primera vez" de 60 min ocupa dos slots de 30.
      const tipo = tiposTurno.find((t) => String(t.id_tipo_turno) === String(formTurno.id_tipo_turno))
      const duracion = Number(tipo?.duracion_minutos) > 0
        ? Number(tipo.duracion_minutos)
        : slotAgendando.duracion

      await turnosApi.crear({
        id_medico: ownerDoctorId || undefined,
        id_paciente: Number(formTurno.id_paciente),
        id_clinica: Number(slotAgendando.idClinica),
        fecha: slotAgendando.fechaIso,
        hora: `${slotAgendando.hora}:00`,
        duracion_minutos: duracion,
        id_tipo_turno: formTurno.id_tipo_turno ? Number(formTurno.id_tipo_turno) : null,
        motivo_consulta: formTurno.motivo || tipo?.nombre || null,
      })
      setSlotAgendando(null)
      setRecargarTurnos((n) => n + 1)
      setMensajeAccion('Turno agendado.')
    } catch (err) {
      setMensajeAccion(err?.message || 'No se pudo agendar el turno.')
    } finally {
      setGuardandoTurno(false)
    }
  }

  function abrirAltaPaciente() {
    setMensajeAlta('')
    setFormAlta({ ...FORM_ALTA_VACIO, nombre: '', apellido: '' })
    setAltaPaciente(slotAgendando)
  }

  /**
   * Alta rápida desde la agenda: crea el paciente y lo deja ya seleccionado
   * en el turno que se estaba agendando, sin pasar por la pestaña Pacientes.
   */
  async function guardarPacienteNuevo(event) {
    event.preventDefault()
    if (!formAlta.dni.trim() || !formAlta.nombre.trim() || !formAlta.apellido.trim()) {
      setMensajeAlta('DNI, nombre y apellido son obligatorios.')
      return
    }

    setGuardandoAlta(true)
    setMensajeAlta('')
    try {
      const creado = await pacientesApi.crear({
        dni: formAlta.dni.trim(),
        nombre: formAlta.nombre.trim(),
        apellido: formAlta.apellido.trim(),
        email: formAlta.email.trim() || null,
        telefono: formAlta.telefono.trim() || null,
        fecha_nac: formAlta.fecha_nac || null,
      })

      setPacientes((prev) => {
        const sinDuplicado = prev.filter((p) => Number(p.id_paciente) !== Number(creado.id_paciente))
        return [...sinDuplicado, creado]
      })
      setFormTurno((prev) => ({ ...prev, id_paciente: String(creado.id_paciente) }))
      setBusquedaPaciente('')
      setAltaPaciente(null)
      setFormAlta(FORM_ALTA_VACIO)
      setMensajeAccion(
        creado?.ya_existia
          ? `${nombrePaciente(creado)} ya estaba registrado y quedó seleccionado.`
          : `${nombrePaciente(creado)} se creó y quedó seleccionado.`
      )
    } catch (err) {
      setMensajeAlta(err?.message || 'No se pudo crear el paciente.')
    } finally {
      setGuardandoAlta(false)
    }
  }

  async function bloquearHorario({ idClinica, fechaIso, hora, duracion }) {
    const horaInicio = String(hora || '').slice(0, 5)
    const horaFin = sumarMinutos(horaInicio, duracion || 30)
    if (!horaInicio) return

    try {
      await medicosApi.createMyBloqueo({
        id_clinica: Number(idClinica),
        fecha_desde: fechaIso,
        fecha_hasta: fechaIso,
        hora_inicio: horaInicio,
        hora_fin: horaFin,
        motivo: 'Bloqueado desde Agenda',
      })

      setBloqueos((prev) => [
        ...prev,
        {
          id_excepcion: `tmp-${idClinica}-${fechaIso}-${horaInicio}`,
          id_clinica: Number(idClinica),
          fecha: fechaIso,
          hora_inicio: horaInicio,
          hora_fin: horaFin,
          tipo: 'bloqueo',
          motivo: 'Bloqueado desde Agenda',
        },
      ])
      setMensajeAccion('Horario bloqueado.')
    } catch (err) {
      setMensajeAccion(err?.message || 'No se pudo bloquear el horario.')
    }
  }

  return (
    <div className="agenda-tab">
      {/* Controles */}
      <div className="agenda-controls">
        <div className="agenda-nav">
          <button className="agenda-nav-btn" onClick={() => mover(-1)} aria-label={`${PERIODO[vista]} anterior`}><ChevronLeft size={16} /></button>

          {editandoFecha ? (
            <div className="agenda-fecha-editor">
              <SmartDateInput
                id="agenda-fecha"
                name="agenda-fecha"
                className="form-input agenda-fecha-input"
                value={fechaStr(fecha)}
                onChange={(e) => irAFecha(e.target.value)}
              />
              {/* input nativo invisible: aporta el almanaque del sistema */}
              <label className="agenda-nav-btn agenda-fecha-calendario" title="Abrir calendario">
                <CalendarDays size={16} />
                <input
                  type="date"
                  value={fechaStr(fecha)}
                  onChange={(e) => irAFecha(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="agenda-fecha-hoy"
                onClick={() => { setFecha(new Date()); setSlotAgendando(null); setEditandoFecha(false) }}
              >
                Hoy
              </button>
              <button type="button" className="agenda-fecha-hoy" onClick={() => setEditandoFecha(false)}>
                Listo
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="agenda-fecha-label"
              onClick={() => setEditandoFecha(true)}
              title="Clickeá para escribir la fecha o abrir el calendario"
            >
              {fechaLabel}
            </button>
          )}

          <button className="agenda-nav-btn" onClick={() => mover(1)} aria-label={`${PERIODO[vista]} siguiente`}><ChevronRight size={16} /></button>
        </div>
        <div className="agenda-vistas" role="group" aria-label="Vista de la agenda">
          {VISTAS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`agenda-vista-btn${vista === v.id ? ' activa' : ''}`}
              aria-pressed={vista === v.id}
              onClick={() => abrirVista(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {vista === 'semana' && (
        <AgendaSemana
          fecha={fecha}
          consultorios={consultorios}
          duracionEstandar={duracionEstandar}
          turnosPorFecha={turnosDelDia}
          bloqueosPorClinica={bloqueosByClinicaAndDate}
          onAbrirDia={(d) => abrirVista('dia', d)}
        />
      )}

      {vista === 'mes' && (
        <AgendaMes
          fecha={fecha}
          consultorios={consultorios}
          duracionEstandar={duracionEstandar}
          turnosPorFecha={turnosDelDia}
          bloqueosPorClinica={bloqueosByClinicaAndDate}
          onAbrirDia={(d) => abrirVista('dia', d)}
          onAbrirSemana={(d) => abrirVista('semana', d)}
        />
      )}

      {vista === 'dia' && (
        <div className="agenda-columnas">
          {consultorios.map((c) => {
            const key = fechaStr(fecha)
            const slotsDia = slotsByClinica[c.id] || []
            const estadoPorSlot = slotsDia.map((slot) => resolverSlot({ slot, idClinica: c.id, fechaIso: key }))
            const libres = estadoPorSlot.filter((s) => s.tipo === 'libre').length

            return (
              <div key={c.id} className="agenda-columna surface-raised">
                <div className="agenda-col-header">
                  <span>{c.nombre}</span>
                  <span className="agenda-col-sub">{`${libres} libres`}</span>
                </div>

                {slotsDia.length === 0 && <p className="agenda-no-trabaja">Sin horarios configurados para este día.</p>}

                {slotsDia.map((slot, index) => {
                  const { tipo, turno } = estadoPorSlot[index]
                  const claseSlot = tipo === 'libre'
                    ? 'libre'
                    : tipo === 'bloqueado'
                      ? 'bloqueado'
                      : tipo === 'otra-clinica'
                        ? 'ocupado externo'
                        : `ocupado ${claseEstadoTurno(turno?.estado)}`.trim()
                  const marcado = claseEstadoTurno(turno?.estado)

                  return (
                    <div key={`${c.id}-${key}-${slot.hora}`} className={`agenda-slot ${claseSlot}`}>
                      <span className="agenda-slot-hora">{formatTime24h(slot.hora)}</span>
                      <div className="agenda-slot-turno">
                        {tipo === 'turno' ? (
                          <>
                            <div>
                              <span className="badge badge-primary" style={{ marginRight: 6 }}>
                                {turno.tipo_turno_nombre || turno.motivo || 'Consulta'}
                              </span>
                              {!marcado && (
                                <span className="badge badge-warning" style={{ marginRight: 6 }}>{estadoLabel(turno.estado)}</span>
                              )}
                              <span className="agenda-paciente">{`${turno.paciente_nombre} ${turno.paciente_apellido}`}</span>
                            </div>
                            {turno.hora_fin && (
                              <span className="agenda-slot-detalle">{`Hasta ${formatTime24h(turno.hora_fin)}`}</span>
                            )}
                            {!readOnly && (
                              <div className="agenda-slot-acciones">
                                <button
                                  className={`agenda-accion-btn asistio ${marcado === 'asistio' ? 'marcado' : ''}`}
                                  disabled={marcado === 'asistio'}
                                  onClick={() => marcarEstado(turno.id_turno, 'completado')}
                                >
                                  Asistio
                                </button>
                                <button
                                  className={`agenda-accion-btn no-asistio ${marcado === 'ausente' ? 'marcado' : ''}`}
                                  disabled={marcado === 'ausente'}
                                  onClick={() => marcarEstado(turno.id_turno, 'ausente')}
                                >
                                  No asistio
                                </button>
                                <button className="agenda-accion-btn cancelar" onClick={() => marcarEstado(turno.id_turno, 'cancelado_clinica')}>Cancelar</button>
                              </div>
                            )}
                          </>
                        ) : tipo === 'continuacion' ? (
                          <div className="agenda-slot-libre">
                            <span className="agenda-slot-libre-texto">
                              {`Continúa: ${turno.paciente_nombre} ${turno.paciente_apellido}`}
                            </span>
                            <span className="badge badge-muted">{`Desde ${formatTime24h(turno.hora)}`}</span>
                          </div>
                        ) : tipo === 'otra-clinica' ? (
                          <div className="agenda-slot-libre">
                            <span className="agenda-slot-libre-texto">
                              {`Ocupado en ${turno.clinica_nombre || 'otro consultorio'}`}
                            </span>
                            <span className="badge badge-warning">No disponible</span>
                          </div>
                        ) : tipo === 'bloqueado' ? (
                          <div className="agenda-slot-libre">
                            <span className="agenda-slot-libre-texto">Bloqueado</span>
                            <span className="badge badge-warning">No disponible</span>
                          </div>
                        ) : (
                          <>
                            <div className="agenda-slot-libre">
                              <span className="agenda-slot-libre-texto">Libre</span>
                              <div className="agenda-slot-acciones">
                                {!readOnly && isSelfMedico ? (
                                  <>
                                    <button
                                      className="agenda-accion-btn agendar"
                                      onClick={() => abrirAgendar({ idClinica: c.id, fechaIso: key, hora: slot.hora, duracion: slot.duracion, finAtencion: slot.finAtencion })}
                                    >
                                      + Agendar
                                    </button>
                                    <button
                                      className="agenda-accion-btn bloquear"
                                      onClick={() => bloquearHorario({ idClinica: c.id, fechaIso: key, hora: slot.hora, duracion: slot.duracion })}
                                    >
                                      Bloquear
                                    </button>
                                  </>
                                ) : (
                                  <span className="badge badge-muted">Vacio</span>
                                )}
                              </div>
                            </div>

                            {slotAgendando
                              && slotAgendando.idClinica === c.id
                              && slotAgendando.fechaIso === key
                              && slotAgendando.hora === horaKey(slot.hora) && (
                              <form className="agenda-agendar-form" onSubmit={agendarTurno}>
                                {pacienteSeleccionado ? (
                                  <div className="agenda-paciente-elegido">
                                    <span>
                                      <strong>{nombrePaciente(pacienteSeleccionado)}</strong>
                                      {pacienteSeleccionado.dni ? ` · DNI ${pacienteSeleccionado.dni}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      className="agenda-fecha-hoy"
                                      onClick={() => {
                                        setFormTurno({ ...formTurno, id_paciente: '' })
                                        setBusquedaPaciente('')
                                      }}
                                    >
                                      Cambiar
                                    </button>
                                  </div>
                                ) : (
                                  <div className="agenda-buscar-paciente">
                                    <div className="agenda-buscar-fila">
                                      <input
                                        className="form-input"
                                        placeholder="Buscar por nombre, apellido o DNI..."
                                        value={busquedaPaciente}
                                        onChange={(e) => setBusquedaPaciente(e.target.value)}
                                        autoComplete="off"
                                      />
                                      <button type="button" className="agenda-nuevo-paciente-btn" onClick={abrirAltaPaciente}>
                                        <UserPlus size={13} /> Nuevo paciente
                                      </button>
                                    </div>

                                    {busquedaPaciente.trim().length > 0 && (
                                      <ul className="agenda-resultados">
                                        {pacientesFiltrados.length === 0 && (
                                          <li className="agenda-resultado-vacio">
                                            Sin resultados. Podés crearlo con “Nuevo paciente”.
                                          </li>
                                        )}
                                        {pacientesFiltrados.map((p) => (
                                          <li key={p.id_paciente}>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setFormTurno({ ...formTurno, id_paciente: String(p.id_paciente) })
                                                setBusquedaPaciente('')
                                              }}
                                            >
                                              {nombrePaciente(p)}
                                              <span className="agenda-resultado-dni">DNI {p.dni || '-'}</span>
                                            </button>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}

                                {tiposTurno.length > 0 && (
                                  <select
                                    className="form-select"
                                    value={formTurno.id_tipo_turno}
                                    onChange={(e) => setFormTurno({ ...formTurno, id_tipo_turno: e.target.value })}
                                  >
                                    <option value="">Tipo de turno (opcional)</option>
                                    {tiposTurno.map((t) => {
                                      const noEntra = toMinutes(slotAgendando.hora) + Number(t.duracion_minutos) > slotAgendando.finAtencion
                                      return (
                                        <option key={t.id_tipo_turno} value={String(t.id_tipo_turno)} disabled={noEntra}>
                                          {`${t.nombre} · ${t.duracion_minutos} min${noEntra ? ' (no entra antes del cierre)' : ''}`}
                                        </option>
                                      )
                                    })}
                                  </select>
                                )}

                                <input
                                  className="form-input"
                                  placeholder="Motivo (opcional)"
                                  value={formTurno.motivo}
                                  onChange={(e) => setFormTurno({ ...formTurno, motivo: e.target.value })}
                                />
                                <div className="agenda-slot-acciones">
                                  <button
                                    className="agenda-accion-btn asistio"
                                    type="submit"
                                    disabled={guardandoTurno || !formTurno.id_paciente}
                                  >
                                    {guardandoTurno ? 'Agendando...' : 'Confirmar'}
                                  </button>
                                  <button className="agenda-accion-btn cancelar" type="button" onClick={() => setSlotAgendando(null)}>
                                    Cancelar
                                  </button>
                                </div>
                              </form>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })}
          {consultorios.length === 0 && (
            <div className="agenda-columna surface-raised">
              <p className="agenda-no-trabaja">No hay consultorios cargados. Agregalos desde Configuracion para ver agenda.</p>
            </div>
          )}
        </div>
      )}
      {mensajeAccion && <p className="agenda-mensaje-accion">{mensajeAccion}</p>}

      {altaPaciente && (
        <div className="config-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setAltaPaciente(null) }}>
          <form className="config-modal surface-raised agenda-alta-modal" onSubmit={guardarPacienteNuevo}>
            <div className="config-modal-header">
              <h3>Nuevo paciente</h3>
              <p className="config-section-sub" style={{ margin: 0 }}>
                Se crea y queda seleccionado para el turno de las {altaPaciente.hora}.
              </p>
            </div>

            <div className="auth-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="ag-dni">DNI</label>
                <input
                  id="ag-dni"
                  className="form-input"
                  inputMode="numeric"
                  placeholder="Sin puntos"
                  value={formAlta.dni}
                  onChange={(e) => setFormAlta({ ...formAlta, dni: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="ag-nacimiento">Fecha de nacimiento</label>
                <SmartDateInput
                  id="ag-nacimiento"
                  name="fecha_nac"
                  value={formAlta.fecha_nac}
                  onChange={(e) => setFormAlta({ ...formAlta, fecha_nac: e.target.value })}
                />
              </div>
            </div>

            <div className="auth-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="ag-nombre">Nombre</label>
                <input
                  id="ag-nombre"
                  className="form-input"
                  value={formAlta.nombre}
                  onChange={(e) => setFormAlta({ ...formAlta, nombre: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="ag-apellido">Apellido</label>
                <input
                  id="ag-apellido"
                  className="form-input"
                  value={formAlta.apellido}
                  onChange={(e) => setFormAlta({ ...formAlta, apellido: e.target.value })}
                />
              </div>
            </div>

            <div className="auth-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="ag-telefono">Teléfono (opcional)</label>
                <input
                  id="ag-telefono"
                  className="form-input"
                  value={formAlta.telefono}
                  onChange={(e) => setFormAlta({ ...formAlta, telefono: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="ag-email">Email (opcional)</label>
                <input
                  id="ag-email"
                  type="email"
                  className="form-input"
                  value={formAlta.email}
                  onChange={(e) => setFormAlta({ ...formAlta, email: e.target.value })}
                />
              </div>
            </div>

            {mensajeAlta && <p className="config-terms-msg">{mensajeAlta}</p>}

            <div className="config-modal-actions">
              <button type="button" className="agenda-accion-btn cancelar" onClick={() => setAltaPaciente(null)}>
                Cancelar
              </button>
              <button type="submit" className="agenda-accion-btn asistio" disabled={guardandoAlta}>
                {guardandoAlta ? 'Creando...' : 'Crear y agregar al turno'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
