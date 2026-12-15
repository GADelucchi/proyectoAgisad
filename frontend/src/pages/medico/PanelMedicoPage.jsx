import { useCallback, useEffect, useMemo, useState } from 'react'
import { Compass } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { medicosApi } from '../../services/medicos.api'
import { authApi } from '../../services/auth.api'
import GuiaInicio from '../../components/guia/GuiaInicio'
import { pasosParaMedico } from '../../components/guia/pasosMedico'
import Button from '../../components/ui/Button'
import { formatDateDdMmYyyy } from '../../utils/dateFormat'
import AgendaTab       from './tabs/AgendaTab'
import ConfiguracionTab from './tabs/ConfiguracionTab'
import PacientesTab    from './tabs/PacientesTab'
import HistorialTab    from './tabs/HistorialTab'
import RecetasTab      from './tabs/RecetasTab'
import ReporteEstadisticas from '../../components/reportes/ReporteEstadisticas'
import './PanelMedicoPage.css'

const TABS = [
  { id: 'agenda',         label: 'Agenda' },
  { id: 'recetas',        label: 'Recetas' },
  { id: 'configuracion',  label: 'Configuración' },
  { id: 'pacientes',      label: 'Pacientes' },
  { id: 'historial',      label: 'Historial' },
  { id: 'reportes',       label: 'Reportes' },
]

export default function PanelMedicoPage() {
  const { usuario, actualizarUsuario } = useAuth()
  // La pestaña vive en la URL (?tab=...) para que los avisos de la campanita
  // puedan llevar directo a Agenda, Recetas, Configuración, etc.
  const [searchParams, setSearchParams] = useSearchParams()
  const hoy = formatDateDdMmYyyy(new Date())
  const [kpis, setKpis] = useState({ turnos: 0, tiposConfigurados: 0, libres: 0, fechaLabel: hoy })
  const isMedico = usuario?.rol === 'medico'
  const permiteTurnos = Boolean(usuario?.membresia?.permite_turnos)
  const pedida = searchParams.get('tab')
  const tabValida = TABS.some((t) => t.id === pedida) ? pedida : 'agenda'
  const tab = !permiteTurnos && ['agenda', 'historial'].includes(tabValida) ? 'pacientes' : tabValida
  // Recorrido de primera vez: se abre solo para el profesional recién registrado.
  const [guiaAbierta, setGuiaAbierta] = useState(() => isMedico && Boolean(usuario?.guia_pendiente))
  const pasosGuia = useMemo(() => pasosParaMedico({ permiteTurnos }), [permiteTurnos])

  const setTab = useCallback((id) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', id)
      return next
    }, { replace: true })
  }, [setSearchParams])

  const cargarTiposTurno = useCallback(async () => {
    if (!isMedico || !usuario?.idUsuario || !permiteTurnos) return

    try {
      const turnosConfig = await medicosApi.getMyTurnosConfig()
      const tipos = Array.isArray(turnosConfig?.tipos_turno) ? turnosConfig.tipos_turno.length : 0
      setKpis((prev) => ({ ...prev, tiposConfigurados: tipos }))
    } catch {
      setKpis((prev) => ({ ...prev, tiposConfigurados: 0 }))
    }
  }, [isMedico, usuario?.idUsuario, permiteTurnos])

  // La agenda es la fuente de verdad de la grilla, así que los KPIs siguen al día que muestra.
  const recibirResumenAgenda = useCallback(({ turnos, libres, fechaLabel }) => {
    setKpis((prev) => ({ ...prev, turnos, libres, fechaLabel }))
  }, [])

  useEffect(() => {
    cargarTiposTurno()
  }, [cargarTiposTurno])

  const cerrarGuia = useCallback(() => {
    setGuiaAbierta(false)
    if (usuario?.guia_pendiente) {
      actualizarUsuario({ guia_pendiente: false })
      // Si falla, se vuelve a ofrecer en el próximo ingreso: no hace falta avisar.
      authApi.marcarGuiaVista().catch(() => {})
    }
  }, [usuario?.guia_pendiente, actualizarUsuario])

  return (
    <div className="panel-medico">
      {/* Header */}
      <div className="panel-medico-header">
        <div>
          <h1>Panel — {usuario?.nombre}</h1>
          <p style={{ margin: 0, textTransform: 'capitalize' }}>Hoy, {hoy}</p>
        </div>
        {isMedico && (
          <Button size="sm" variant="ghost" data-guia="ver-recorrido" onClick={() => setGuiaAbierta(true)}>
            <Compass size={15} aria-hidden="true" /> Ver recorrido
          </Button>
        )}
      </div>

      {/* KPIs */}
      <div className="panel-kpis">
        <div className="kpi-card surface-raised">
          <span className="kpi-valor">{kpis.turnos}</span>
          <span className="kpi-label">{`Turnos ${kpis.fechaLabel}`}</span>
        </div>
        <div className="kpi-card surface-raised">
          <span className="kpi-valor">{kpis.tiposConfigurados}</span>
          <span className="kpi-label">Tipos configurados</span>
        </div>
        <div className="kpi-card surface-raised">
          <span className="kpi-valor kpi-accent">{kpis.libres}</span>
          <span className="kpi-label">{`Libres ${kpis.fechaLabel}`}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="panel-tabs" data-guia="pestanas">
        {TABS.map(t => (
          (t.id !== 'agenda' && t.id !== 'historial') || permiteTurnos ? (
          <button
            key={t.id}
            className={`panel-tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
          ) : null
        ))}
      </div>

      {/* Contenido */}
      <div className="panel-tab-content" data-guia="contenido">
        {tab === 'agenda'        && permiteTurnos && <AgendaTab onResumenDia={recibirResumenAgenda} />}
        {tab === 'recetas'       && <RecetasTab />}
        {tab === 'configuracion' && <ConfiguracionTab permiteTurnos={permiteTurnos} onConfigChange={cargarTiposTurno} />}
        {tab === 'pacientes'     && <PacientesTab />}
        {tab === 'historial'     && permiteTurnos && <HistorialTab />}
        {tab === 'reportes'      && <ReporteEstadisticas modo="medico" />}
      </div>

      {guiaAbierta && <GuiaInicio pasos={pasosGuia} onCambiarTab={setTab} onCerrar={cerrarGuia} />}
    </div>
  )
}
