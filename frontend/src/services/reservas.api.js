import { api } from './apiClient'

const seg = (v) => encodeURIComponent(String(v ?? ''))

/** Link de reservas propio (sin cuenta) y "Tu turno" (link firmado del mail). */
export const reservasApi = {
  getPerfil: (slug) => api.get(`/reservas/${seg(slug)}`),
  pedirCodigo: (slug, { turno, paciente, id_tyc }) => api.post(`/reservas/${seg(slug)}/codigo`, { turno, paciente, id_tyc }),
  confirmar: (slug, { token, codigo }) => api.post(`/reservas/${seg(slug)}/confirmar`, { token, codigo }),
  getTurno: (token) => api.get(`/reservas/turno/${seg(token)}`),
  cancelarTurno: (token, motivo) => api.post(`/reservas/turno/${seg(token)}/cancelar`, { motivo }),
  crearCuenta: (token, password) => api.post(`/reservas/turno/${seg(token)}/crear-cuenta`, { password }),
}
