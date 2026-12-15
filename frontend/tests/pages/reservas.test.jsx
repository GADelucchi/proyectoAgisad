import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/services/medicos.api', () => ({
  medicosApi: {
    getById: vi.fn(),
    listClinicasByMedico: vi.fn(),
    getTurnosConfigByMedico: vi.fn(),
    getDisponibilidad: vi.fn(),
    getResumenDisponibilidad: vi.fn(),
  },
}))
vi.mock('../../src/services/reservas.api', () => ({
  reservasApi: {
    getPerfil: vi.fn(),
    pedirCodigo: vi.fn(),
    confirmar: vi.fn(),
    getTurno: vi.fn(),
    cancelarTurno: vi.fn(),
    crearCuenta: vi.fn(),
  },
}))
vi.mock('../../src/services/auth.api', () => ({
  authApi: { login: vi.fn(), me: vi.fn() },
}))

import { medicosApi } from '../../src/services/medicos.api'
import { reservasApi } from '../../src/services/reservas.api'
import { authApi } from '../../src/services/auth.api'
import { ApiError } from '../../src/services/apiClient'
import ReservarPage from '../../src/pages/public/ReservarPage'
import TurnoGestionPage from '../../src/pages/public/TurnoGestionPage'
import { renderWithProviders } from '../helpers/render'

function fechasEntre(desde, hasta) {
  const fechas = []
  const cursor = new Date(`${desde}T00:00:00`)
  while (cursor <= new Date(`${hasta}T00:00:00`)) {
    fechas.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`)
    cursor.setDate(cursor.getDate() + 1)
  }
  return fechas
}

const perfil = {
  id_medico: 3, slug: 'juan-perez', nombre_completo: 'Dr. Juan Pérez', especialidad: 'Clínica', ciudad: 'Rosario',
  foto_url: null, tyc: { id_tyc: 11, texto: 'Llegar 10 minutos antes.' },
}

const reservaOk = {
  id_turno: 500,
  gestion_token: 'tok.firmado',
  turno: { profesional: 'Dr. Juan Pérez', fecha: '2026-11-02', hora: '10:00', consultorio: { nombre: 'Centro', direccion: 'Calle 1' } },
  cuenta: { tiene_password: false, email: 'ana@x.com' },
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  reservasApi.getPerfil.mockResolvedValue(perfil)
  medicosApi.getById.mockResolvedValue({ id: 3, nombre: 'Juan' })
  medicosApi.listClinicasByMedico.mockResolvedValue([{ id: 8, nombre: 'Centro', ciudad: 'Rosario', direccion: 'Calle 1' }])
  medicosApi.getTurnosConfigByMedico.mockResolvedValue({ tipos_turno: [{ id_tipo_turno: 1, nombre: 'Control', duracion_minutos: 30 }] })
  medicosApi.getResumenDisponibilidad.mockImplementation(async ({ desde, hasta }) => ({
    dias: fechasEntre(desde, hasta).map((fecha) => ({ fecha, estado: 'disponible' })),
  }))
  medicosApi.getDisponibilidad.mockResolvedValue({
    slots: [{ hora: '10:00:00', id_disponibilidad: 5, libre: true, bloqueado: false }],
  })
})

describe('ReservarPage', () => {
  const renderReservar = () => renderWithProviders(<ReservarPage />, { route: '/reservar/juan-perez', path: '/reservar/:slug' })
  const continuar = () => screen.getByRole('button', { name: /Continuar/ })

  async function elegirTurno() {
    await userEvent.click(await screen.findByText('Centro'))
    await userEvent.click(continuar())
    await userEvent.click(screen.getByText('Control'))
    await userEvent.click(continuar())
    const dias = await waitFor(() => {
      const habilitados = document.querySelectorAll('.wizard-cal-dia.disponible:not([disabled])')
      expect(habilitados.length).toBeGreaterThan(0)
      return habilitados
    })
    await userEvent.click(dias[0])
    await userEvent.click(await screen.findByRole('button', { name: '10:00' }))
    await userEvent.click(continuar())
  }

  async function completarDatos({ tycProfesional = true } = {}) {
    await userEvent.type(screen.getByLabelText('DNI'), '30111222')
    await userEvent.type(screen.getByLabelText('Teléfono'), '3415551234')
    await userEvent.type(screen.getByLabelText('Nombre'), 'Ana')
    await userEvent.type(screen.getByLabelText('Apellido'), 'Paz')
    await userEvent.type(screen.getByLabelText('Email'), 'ana@x.com')
    await userEvent.click(screen.getByRole('checkbox', { name: /Acepto los términos y condiciones/ }))
    if (tycProfesional) await userEvent.click(screen.getByRole('checkbox', { name: /términos de atención de Dr. Juan Pérez/ }))
  }

  it('reserva sin cuenta: datos, código por mail y turno reservado', async () => {
    reservasApi.pedirCodigo.mockResolvedValue({ token: 'a'.repeat(32), email_destino: 'a***@x.com', email_registrado: false, vence_en_minutos: 10 })
    reservasApi.confirmar.mockResolvedValue(reservaOk)
    renderReservar()

    expect(await screen.findByRole('heading', { name: 'Dr. Juan Pérez' })).toBeInTheDocument()
    expect(screen.getByText('Clínica · Rosario')).toBeInTheDocument()
    await elegirTurno()

    expect(screen.getByRole('heading', { name: /Tus datos/ })).toBeInTheDocument()
    const enviar = screen.getByRole('button', { name: /Enviarme el código/ })
    expect(enviar).toBeDisabled()
    await completarDatos({ tycProfesional: false })
    // Falta aceptar los términos del profesional.
    expect(enviar).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: /términos de atención de Dr. Juan Pérez/ }))
    await userEvent.click(enviar)

    expect(reservasApi.pedirCodigo).toHaveBeenCalledWith('juan-perez', {
      turno: expect.objectContaining({ id_clinica: 8, id_disponibilidad: 5, hora: '10:00:00', id_tipo_turno: 1, duracion_minutos: 30 }),
      paciente: { dni: '30111222', nombre: 'Ana', apellido: 'Paz', email: 'ana@x.com', telefono: '3415551234', acepta_tyc: true },
      id_tyc: 11,
    })
    expect(await screen.findByRole('heading', { name: 'Confirmá tu email' })).toBeInTheDocument()
    expect(screen.getByText('a***@x.com')).toBeInTheDocument()
    expect(screen.queryByText(/Tu DNI ya tiene una cuenta/)).not.toBeInTheDocument()

    const confirmar = screen.getByRole('button', { name: 'Confirmar turno' })
    await userEvent.type(screen.getByLabelText('Código'), '12a3456')
    expect(screen.getByLabelText('Código')).toHaveValue('123456')
    await userEvent.click(confirmar)

    expect(reservasApi.confirmar).toHaveBeenCalledWith('juan-perez', { token: 'a'.repeat(32), codigo: '123456' })
    expect(await screen.findByRole('heading', { name: '¡Turno reservado!' })).toBeInTheDocument()
    expect(screen.getByText('02/11/2026')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Creá tu cuenta' })).toBeInTheDocument()
    expect(screen.getByText('ana@x.com')).toBeInTheDocument()
  })

  it('si el DNI ya tiene cuenta avisa adónde fue el código y no ofrece crearla', async () => {
    reservasApi.pedirCodigo.mockResolvedValue({ token: 'b'.repeat(32), email_destino: 'm***@y.com', email_registrado: true, vence_en_minutos: 10 })
    reservasApi.confirmar.mockResolvedValue({ ...reservaOk, cuenta: { tiene_password: true, email: 'm***@y.com' } })
    renderReservar()
    await elegirTurno()
    await completarDatos()
    await userEvent.click(screen.getByRole('button', { name: /Enviarme el código/ }))

    expect(await screen.findByText(/Tu DNI ya tiene una cuenta en Agisad/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Código'), '654321')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar turno' }))

    expect(await screen.findByText(/Ya tenés cuenta en Agisad/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Iniciá sesión' })).toHaveAttribute('href', '/login')
    expect(screen.queryByRole('heading', { name: 'Creá tu cuenta' })).not.toBeInTheDocument()
  })

  it('muestra el error del código, reenvía y deja volver a los datos', async () => {
    reservasApi.pedirCodigo.mockResolvedValue({ token: 'c'.repeat(32), email_destino: 'a***@x.com', email_registrado: false, vence_en_minutos: 10 })
    reservasApi.confirmar.mockRejectedValue(new ApiError(400, 'El código no es correcto o venció.'))
    renderReservar()
    await elegirTurno()
    await completarDatos()
    await userEvent.click(screen.getByRole('button', { name: /Enviarme el código/ }))

    await userEvent.type(await screen.findByLabelText('Código'), '000000')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar turno' }))
    expect(await screen.findByText('El código no es correcto o venció.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Reenviar código' }))
    expect(await screen.findByText('Te mandamos un código nuevo.')).toBeInTheDocument()
    expect(reservasApi.pedirCodigo).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByRole('button', { name: 'Cambiar datos' }))
    expect(screen.getByLabelText('DNI')).toHaveValue('30111222')
  })

  it('muestra el error del backend al pedir el código', async () => {
    reservasApi.pedirCodigo.mockRejectedValue(new ApiError(409, 'Ese horario ya no está disponible. Elegí otro.'))
    renderReservar()
    await elegirTurno()
    await completarDatos()
    await userEvent.click(screen.getByRole('button', { name: /Enviarme el código/ }))
    expect(await screen.findByText('Ese horario ya no está disponible. Elegí otro.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Confirmá tu email' })).not.toBeInTheDocument()
  })

  it('si el profesional no toma turnos online lo dice', async () => {
    reservasApi.getPerfil.mockRejectedValue(new ApiError(404, 'Este profesional no está tomando turnos online'))
    renderReservar()
    expect(await screen.findByRole('heading', { name: 'Este profesional no está tomando turnos online' })).toBeInTheDocument()
    expect(medicosApi.listClinicasByMedico).not.toHaveBeenCalled()
  })

  it('crea la cuenta después de reservar y entra solo', async () => {
    reservasApi.pedirCodigo.mockResolvedValue({ token: 'd'.repeat(32), email_destino: 'a***@x.com', email_registrado: false, vence_en_minutos: 10 })
    reservasApi.confirmar.mockResolvedValue(reservaOk)
    reservasApi.crearCuenta.mockResolvedValue({ email: 'ana@x.com' })
    authApi.login.mockResolvedValue({ token: 'jwt', user: { idUsuario: 50, rol: 'paciente', nombre: 'Ana', email: 'ana@x.com' } })
    renderReservar()
    await elegirTurno()
    await completarDatos()
    await userEvent.click(screen.getByRole('button', { name: /Enviarme el código/ }))
    await userEvent.type(await screen.findByLabelText('Código'), '123456')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar turno' }))
    await screen.findByRole('heading', { name: 'Creá tu cuenta' })

    await userEvent.type(screen.getByLabelText('Contraseña'), 'Clave1234')
    await userEvent.type(screen.getByLabelText('Repetí la contraseña'), 'Otra1234')
    await userEvent.click(screen.getByRole('button', { name: 'Crear mi cuenta' }))
    expect(await screen.findByText('Las contraseñas no coinciden.')).toBeInTheDocument()
    expect(reservasApi.crearCuenta).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText('Repetí la contraseña'))
    await userEvent.type(screen.getByLabelText('Repetí la contraseña'), 'Clave1234')
    await userEvent.click(screen.getByRole('button', { name: 'Crear mi cuenta' }))

    expect(reservasApi.crearCuenta).toHaveBeenCalledWith('tok.firmado', 'Clave1234')
    expect(await screen.findByRole('heading', { name: '¡Listo, ya tenés tu cuenta!' })).toBeInTheDocument()
    expect(authApi.login).toHaveBeenCalledWith('ana@x.com', 'Clave1234')
    await userEvent.click(screen.getByRole('button', { name: 'Ir a mis turnos' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/paciente/panel')
  })
})

describe('TurnoGestionPage', () => {
  const renderGestion = () => renderWithProviders(<TurnoGestionPage />, { route: '/turno/tok.firmado', path: '/turno/:token' })
  const datos = (turno = {}, cuenta = { tiene_password: false, email: 'ana@x.com' }) => ({
    turno: {
      paciente_nombre: 'Ana', profesional: 'Dr. Juan Pérez', fecha: '2026-11-02', hora: '10:00', hora_fin: '10:30',
      tipo_turno: 'Control', consultorio: { nombre: 'Centro', direccion: 'Calle 1', ciudad: 'Rosario' },
      estado: 'pendiente', puede_cancelar: true, link_reservas: '/reservar/juan-perez', ...turno,
    },
    cuenta,
  })

  it('muestra el turno y lo cancela con motivo', async () => {
    reservasApi.getTurno.mockResolvedValue(datos())
    reservasApi.cancelarTurno.mockResolvedValue(datos({ estado: 'cancelado_paciente', puede_cancelar: false }))
    renderGestion()

    expect(await screen.findByRole('heading', { name: 'Tu turno' })).toBeInTheDocument()
    expect(reservasApi.getTurno).toHaveBeenCalledWith('tok.firmado')
    expect(screen.getByText('10:00 a 10:30 h')).toBeInTheDocument()
    expect(screen.getByText('Calle 1, Rosario')).toBeInTheDocument()
    expect(screen.getByText('Reservado')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar turno' }))
    await userEvent.type(screen.getByLabelText('Motivo (opcional)'), 'Viaje')
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cancelar el turno' }))

    expect(reservasApi.cancelarTurno).toHaveBeenCalledWith('tok.firmado', 'Viaje')
    expect(await screen.findByText('Cancelaste el turno. Le avisamos al profesional.')).toBeInTheDocument()
    expect(screen.getByText('Cancelado por vos')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar turno' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Reservar otro turno' })).toHaveAttribute('href', '/reservar/juan-perez')
  })

  it('"Volver" no cancela y un turno pasado no se puede cancelar', async () => {
    reservasApi.getTurno.mockResolvedValue(datos())
    const { unmount } = renderGestion()
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar turno' }))
    await userEvent.click(screen.getByRole('button', { name: 'Volver' }))
    expect(reservasApi.cancelarTurno).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancelar turno' })).toBeInTheDocument()
    unmount()

    reservasApi.getTurno.mockResolvedValue(datos({ estado: 'completado', puede_cancelar: false }, { tiene_password: true, email: 'a***@x.com' }))
    renderGestion()
    expect(await screen.findByText('Atendido')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar turno' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Iniciá sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Creá tu cuenta' })).not.toBeInTheDocument()
  })

  it('un link inválido o vencido lo avisa', async () => {
    reservasApi.getTurno.mockRejectedValue(new ApiError(401, 'El link no es válido o venció.'))
    renderGestion()
    expect(await screen.findByRole('heading', { name: 'El link no es válido o venció.' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login')
  })
})
