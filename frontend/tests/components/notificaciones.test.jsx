import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/services/notificaciones.api', () => ({
  notificacionesApi: {
    listar: vi.fn(),
    noLeidas: vi.fn(),
    marcarLeida: vi.fn(),
    marcarTodas: vi.fn(),
    getPreferencias: vi.fn(),
    guardarPreferencias: vi.fn(),
  },
}))

import { notificacionesApi } from '../../src/services/notificaciones.api'
import Navbar from '../../src/components/layout/Navbar'
import { haceCuanto } from '../../src/utils/dateFormat'
import { renderWithProviders, usuarios } from '../helpers/render'

const AHORA = new Date('2026-12-15T15:00:00Z')
const aviso = (id, extra = {}) => ({
  id_notificacion: id,
  titulo: `Aviso ${id}`,
  cuerpo: null,
  link: null,
  leida_en: null,
  creado_en: '2026-12-15T14:50:00Z',
  ...extra,
})

beforeEach(() => {
  notificacionesApi.noLeidas.mockResolvedValue({ no_leidas: 2 })
  notificacionesApi.listar.mockResolvedValue({
    no_leidas: 2,
    items: [
      aviso(1, { titulo: 'Turno nuevo: Ana Paz', cuerpo: '16/12 10:00 h · Centro', link: '/medico?tab=agenda' }),
      aviso(2),
      aviso(3, { leida_en: '2026-12-15T14:55:00Z' }),
    ],
  })
  notificacionesApi.marcarLeida.mockResolvedValue({ ok: true })
  notificacionesApi.marcarTodas.mockResolvedValue({ marcadas: 2 })
})

describe('Campanita', () => {
  it('muestra cuántas hay sin leer', async () => {
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.medico, route: '/medico' })
    expect(await screen.findByText('2')).toHaveClass('notif-badge')
    expect(screen.getByRole('button', { name: 'Notificaciones (2 sin leer)' })).toBeInTheDocument()
  })

  it('los pacientes no tienen campanita', () => {
    renderWithProviders(<Navbar titulo="Hola" />, { usuario: usuarios.paciente })
    expect(screen.queryByTitle('Notificaciones')).not.toBeInTheDocument()
    expect(notificacionesApi.noLeidas).not.toHaveBeenCalled()
  })

  it('abre la lista; al tocar un aviso lo marca leído y lleva a su pantalla', async () => {
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.medico, route: '/medico' })
    await userEvent.click(screen.getByTitle('Notificaciones'))

    expect(await screen.findByText('Turno nuevo: Ana Paz')).toBeInTheDocument()
    expect(screen.getByText('16/12 10:00 h · Centro')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Sin leer')).toHaveLength(2)

    await userEvent.click(screen.getByText('Turno nuevo: Ana Paz'))
    expect(notificacionesApi.marcarLeida).toHaveBeenCalledWith(1)
    expect(screen.getByTestId('location')).toHaveTextContent('/medico?tab=agenda')
    expect(screen.queryByRole('dialog', { name: 'Notificaciones' })).not.toBeInTheDocument()
  })

  it('un aviso ya leído no se vuelve a marcar', async () => {
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.admin, route: '/admin' })
    await userEvent.click(screen.getByTitle('Notificaciones'))
    await userEvent.click(await screen.findByText('Aviso 3'))
    expect(notificacionesApi.marcarLeida).not.toHaveBeenCalled()
  })

  it('marca todas como leídas', async () => {
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.gerente, route: '/gerente' })
    await userEvent.click(screen.getByTitle('Notificaciones'))
    await userEvent.click(await screen.findByRole('button', { name: /Marcar todas como leídas/ }))
    expect(notificacionesApi.marcarTodas).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryAllByLabelText('Sin leer')).toHaveLength(0))
    expect(screen.queryByText('2', { selector: '.notif-badge' })).not.toBeInTheDocument()
  })

  it('sin avisos lo dice; Escape la cierra', async () => {
    notificacionesApi.listar.mockResolvedValue({ no_leidas: 0, items: [] })
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.asistente, route: '/asistente' })
    await userEvent.click(screen.getByTitle('Notificaciones'))
    expect(await screen.findByText('No tenés notificaciones.')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByText('No tenés notificaciones.')).not.toBeInTheDocument()
  })

  it('si falla la red no rompe la barra', async () => {
    notificacionesApi.noLeidas.mockRejectedValue(new Error('red'))
    notificacionesApi.listar.mockRejectedValue(new Error('red'))
    renderWithProviders(<Navbar titulo="Panel" />, { usuario: usuarios.medico, route: '/medico' })
    await userEvent.click(screen.getByTitle('Notificaciones'))
    expect(await screen.findByText('No se pudieron cargar las notificaciones.')).toBeInTheDocument()
    expect(screen.getByTitle('Cerrar sesión')).toBeInTheDocument()
  })
})

describe('haceCuanto', () => {
  it('formatea en relativo', () => {
    expect(haceCuanto('2026-12-15T14:59:40Z', AHORA)).toBe('recién')
    expect(haceCuanto('2026-12-15T14:50:00Z', AHORA)).toBe('hace 10 min')
    expect(haceCuanto('2026-12-15T12:00:00Z', AHORA)).toBe('hace 3 h')
    expect(haceCuanto('2026-12-14T12:00:00Z', AHORA)).toBe('ayer')
    expect(haceCuanto('2026-12-11T12:00:00Z', AHORA)).toBe('hace 4 días')
    expect(haceCuanto('2026-11-02T12:00:00Z', AHORA)).toBe('02/11')
    expect(haceCuanto('basura', AHORA)).toBe('')
  })
})
