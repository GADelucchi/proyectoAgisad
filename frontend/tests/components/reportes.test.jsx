import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/services/reportes.api', () => ({
  reportesApi: { medico: vi.fn(), gerente: vi.fn() },
}))

import { reportesApi } from '../../src/services/reportes.api'
import ReporteEstadisticas from '../../src/components/reportes/ReporteEstadisticas'
import {
  etiquetaPeriodo,
  etiquetaPeriodoLarga,
  rangoPreset,
  reporteACsv,
  validarRango,
  variacion,
} from '../../src/utils/reportes'

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

function reporteBase(extra = {}) {
  return {
    alcance: 'medico',
    periodo: { desde: '2026-12-01', hasta: '2026-12-03', dias: 3, agrupacion: 'dia' },
    anterior: { desde: '2026-11-28', hasta: '2026-11-30', turnos: 4, atendidos: 3, ausentes: 1, cancelados: 0, online: 2 },
    resumen: {
      total: 7, turnos: 5, atendidos: 3, ausentes: 1, sin_marcar: 1, proximos: 0,
      cancelados: 2, cancelados_paciente: 1, cancelados_clinica: 1, online: 4, agenda: 1,
      horas: 2.5, tasa_asistencia: 75, tasa_cancelacion: 29, porcentaje_online: 80,
    },
    pacientes: { unicos: 4, nuevos: 1, recurrentes: 3 },
    serie: [
      { periodo: '2026-12-01', turnos: 2, cancelados: 1 },
      { periodo: '2026-12-02', turnos: 0, cancelados: 0 },
      { periodo: '2026-12-03', turnos: 3, cancelados: 1 },
    ],
    por_dia_semana: DIAS.map((nombre, dia) => ({ dia, nombre, turnos: dia === 1 ? 2 : dia === 3 ? 3 : 0 })),
    por_hora: [{ hora: 9, turnos: 3 }, { hora: 14, turnos: 2 }],
    por_tipo: [{ id_tipo_turno: 1, nombre: 'Primera consulta', turnos: 5, atendidos: 3, ausentes: 1, cancelados: 2 }],
    por_consultorio: [{ id_clinica: 11, nombre: 'Consultorio "Centro"; PB', turnos: 5, atendidos: 3, ausentes: 1, cancelados: 2, horas: 2.5 }],
    solicitudes: {
      recetas: { total: 3, urgentes: 1, pendientes: 1, resueltas: 2, rechazadas: 0 },
      mensajes: { total: 2, respondidos: 1, pendientes: 1 },
    },
    plan: { nombre: 'Agenda', cubierto_por_gerente: false, limite_turnos_mes: 350, turnos_online_mes: 300, porcentaje_usado: 86 },
    ...extra,
  }
}

function reporteGerente() {
  const base = reporteBase()
  delete base.solicitudes
  delete base.plan
  return {
    ...base,
    alcance: 'gerente',
    por_medico: [{ id_medico: 3, nombre: 'Ana', apellido: 'Paz', turnos: 5, atendidos: 3, ausentes: 1, cancelados: 2, horas: 2.5, pacientes: 4 }],
    filtros: {
      id_clinica: null,
      id_medico: null,
      clinicas: [{ id_clinica: 11, nombre: 'Clínica Sur' }],
      medicos: [{ id_medico: 3, nombre: 'Ana', apellido: 'Paz' }],
    },
  }
}

describe('utilidades de reportes', () => {
  const hoy = new Date(2026, 11, 15, 10)

  it('calcula los rangos de cada preset', () => {
    expect(rangoPreset('mes', hoy)).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' })
    expect(rangoPreset('mes_pasado', hoy)).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' })
    expect(rangoPreset('30d', hoy)).toEqual({ desde: '2026-11-16', hasta: '2026-12-15' })
    expect(rangoPreset('90d', hoy)).toEqual({ desde: '2026-09-17', hasta: '2026-12-15' })
    expect(rangoPreset('anio', hoy)).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' })
    expect(rangoPreset('mes_pasado', new Date(2027, 0, 10))).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' })
  })

  it('valida el rango como el backend', () => {
    expect(validarRango({ desde: '2026-12-01', hasta: '2026-12-31' })).toBe('')
    expect(validarRango({ desde: '', hasta: '2026-12-31' })).toMatch(/dos fechas/)
    expect(validarRango({ desde: '2026-12-31', hasta: '2026-12-01' })).toMatch(/posterior/)
    expect(validarRango({ desde: '2025-01-01', hasta: '2026-01-02' })).toMatch(/un año/)
  })

  it('calcula la variación contra el período anterior', () => {
    expect(variacion(12, 10)).toEqual({ diferencia: 2, porcentaje: 20 })
    expect(variacion(5, 10)).toEqual({ diferencia: -5, porcentaje: -50 })
    expect(variacion(3, 0)).toEqual({ diferencia: 3, porcentaje: null })
    expect(variacion(0, 0)).toEqual({ diferencia: 0, porcentaje: null })
  })

  it('etiqueta días, semanas y meses', () => {
    expect(etiquetaPeriodo('2026-12-07', 'dia')).toBe('07/12')
    expect(etiquetaPeriodo('2026-12-01', 'mes')).toBe('dic 26')
    expect(etiquetaPeriodoLarga('2026-12-07', 'semana')).toBe('Semana del 07/12/2026')
    expect(etiquetaPeriodoLarga('2026-12-01', 'mes')).toBe('dic 2026')
  })

  it('arma un CSV para Excel en español, escapando lo necesario', () => {
    const csv = reporteACsv(reporteBase())
    expect(csv.startsWith('\uFEFFReporte Agisad;01/12/2026;03/12/2026')).toBe(true)
    expect(csv).toContain('Turnos (sin cancelados);5')
    expect(csv).toContain('Asistencia (%);75')
    expect(csv).toContain('"Consultorio ""Centro""; PB";5;3;1;2;2.5')
    expect(csv).toContain('01/12/2026;2;1')
    expect(csv).toContain('09:00;3')
    expect(csv).toContain('Recetas;Total;Urgentes;Pendientes;Resueltas;Rechazadas')
    expect(csv).not.toContain('Profesional;')

    const csvGerente = reporteACsv(reporteGerente())
    expect(csvGerente).toContain('Ana Paz;5;3;1;2;2.5;4')
    expect(csvGerente).not.toContain('Recetas;')
  })

  it('deja vacías las tasas sin datos', () => {
    const csv = reporteACsv(reporteBase({ resumen: { ...reporteBase().resumen, tasa_asistencia: null } }))
    expect(csv).toContain('Asistencia (%);\r\n')
  })
})

describe('ReporteEstadisticas (médico)', () => {
  beforeEach(() => {
    reportesApi.medico.mockResolvedValue(reporteBase())
  })

  it('pide el mes en curso y muestra los indicadores', async () => {
    render(<ReporteEstadisticas modo="medico" />)

    const turnos = await screen.findByText('Turnos', { selector: '.rep-kpi-label' })
    expect(reportesApi.medico).toHaveBeenCalledWith(rangoPreset('mes'))
    expect(turnos.previousSibling).toHaveTextContent('5')
    expect(screen.getByText('+1 (+25%) vs. período anterior')).toBeInTheDocument()
    expect(screen.getByText('Asistencia').previousSibling).toHaveTextContent('75%')
    expect(screen.getByText('3 atendidos · 1 ausentes')).toBeInTheDocument()
    expect(screen.getByText('Pacientes').previousSibling).toHaveTextContent('4')
    expect(screen.getByText('1 nuevos · 3 que vuelven')).toBeInTheDocument()
    expect(screen.getByText(/1 turno pasado sigue sin marcar/)).toBeInTheDocument()
  })

  it('muestra el uso del plan y avisa cerca del tope', async () => {
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByText('Tu plan este mes · Agenda')).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: 'Turnos online usados este mes' })).toHaveAttribute('aria-valuenow', '300')
    expect(screen.getByText(/Estás cerca del tope/)).toBeInTheDocument()
  })

  it('sin tope de plan no muestra la barra', async () => {
    reportesApi.medico.mockResolvedValue(reporteBase({ plan: { nombre: 'Clínica', limite_turnos_mes: null, turnos_online_mes: 40, porcentaje_usado: null } }))
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByText(/40 turnos online reservados este mes. Tu plan no tiene tope./)).toBeInTheDocument()
    expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  })

  it('el gráfico describe cada barra y tiene vista de tabla', async () => {
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByLabelText('01/12/2026: 2 turnos, 1 cancelado')).toBeInTheDocument()
    expect(screen.getByLabelText('02/12/2026: 0 turnos, 0 cancelados')).toBeInTheDocument()

    await userEvent.hover(screen.getByLabelText('03/12/2026: 3 turnos, 1 cancelado'))
    const tooltip = screen.getByRole('status')
    expect(tooltip).toHaveTextContent('03/12/2026')
    expect(tooltip).toHaveTextContent('3 turnos')

    const filasTabla = within(screen.getByText('Ver como tabla').closest('details')).getAllByRole('row')
    expect(filasTabla).toHaveLength(4)
  })

  it('muestra desgloses, recetas y mensajes', async () => {
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByText('Primera consulta')).toBeInTheDocument()
    expect(screen.getByText('Consultorio "Centro"; PB')).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('Recetas pedidas').previousSibling).toHaveTextContent('3')
    expect(screen.getByText('1 sin responder')).toBeInTheDocument()
    expect(screen.queryByText('Por profesional')).not.toBeInTheDocument()
  })

  it('al cambiar el período vuelve a pedir el reporte', async () => {
    render(<ReporteEstadisticas modo="medico" />)
    await screen.findByText('Primera consulta')

    await userEvent.selectOptions(screen.getByLabelText('Período'), 'mes_pasado')
    await waitFor(() => expect(reportesApi.medico).toHaveBeenLastCalledWith(rangoPreset('mes_pasado')))
    expect(screen.getByLabelText('Desde')).toHaveValue(rangoPreset('mes_pasado').desde)
  })

  it('un rango inválido avisa y no consulta', async () => {
    render(<ReporteEstadisticas modo="medico" />)
    await screen.findByText('Primera consulta')
    const llamadas = reportesApi.medico.mock.calls.length

    const desde = screen.getByLabelText('Desde')
    await userEvent.clear(desde)
    await userEvent.type(desde, '2099-01-01')

    expect(await screen.findByRole('alert')).toHaveTextContent(/posterior/)
    expect(screen.getByLabelText('Período')).toHaveValue('personalizado')
    expect(reportesApi.medico.mock.calls.length).toBe(llamadas)
  })

  it('si la API falla muestra el error', async () => {
    reportesApi.medico.mockRejectedValue(new Error('Profesional no encontrado'))
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Profesional no encontrado')
    expect(screen.getByRole('button', { name: 'Descargar CSV' })).toBeDisabled()
  })

  it('sin turnos lo dice, pero sigue mostrando recetas', async () => {
    reportesApi.medico.mockResolvedValue(reporteBase({
      resumen: { ...reporteBase().resumen, total: 0, turnos: 0, sin_marcar: 0 },
    }))
    render(<ReporteEstadisticas modo="medico" />)
    expect(await screen.findByText('No hay turnos en este período.')).toBeInTheDocument()
    expect(screen.getByText('Recetas y mensajes')).toBeInTheDocument()
    expect(screen.queryByText(/sin marcar/)).not.toBeInTheDocument()
  })

  it('descarga el CSV', async () => {
    const createObjectURL = vi.fn(() => 'blob:x')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    render(<ReporteEstadisticas modo="medico" />)
    await screen.findByText('Primera consulta')
    await userEvent.click(screen.getByRole('button', { name: 'Descargar CSV' }))

    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
    expect(click).toHaveBeenCalled()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x')
    vi.unstubAllGlobals()
  })
})

describe('ReporteEstadisticas (gerente)', () => {
  beforeEach(() => {
    reportesApi.gerente.mockResolvedValue(reporteGerente())
  })

  it('muestra el desglose por profesional y no las secciones del médico', async () => {
    render(<ReporteEstadisticas modo="gerente" />)
    expect(await screen.findByText('Por profesional')).toBeInTheDocument()
    expect(screen.getAllByText('Ana Paz').length).toBeGreaterThan(0)
    expect(screen.queryByText('Recetas y mensajes')).not.toBeInTheDocument()
    expect(screen.queryByText(/Tu plan este mes/)).not.toBeInTheDocument()
    expect(reportesApi.medico).not.toHaveBeenCalled()
  })

  it('filtra por clínica y por profesional', async () => {
    render(<ReporteEstadisticas modo="gerente" />)
    await screen.findByText('Por profesional')
    const { desde, hasta } = rangoPreset('mes')
    expect(reportesApi.gerente).toHaveBeenCalledWith({ desde, hasta, id_clinica: '', id_medico: '' })

    await userEvent.selectOptions(screen.getByLabelText('Clínica'), '11')
    await waitFor(() => expect(reportesApi.gerente).toHaveBeenLastCalledWith({ desde, hasta, id_clinica: '11', id_medico: '' }))

    await userEvent.selectOptions(screen.getByLabelText('Profesional'), '3')
    await waitFor(() => expect(reportesApi.gerente).toHaveBeenLastCalledWith({ desde, hasta, id_clinica: '11', id_medico: '3' }))
  })
})
