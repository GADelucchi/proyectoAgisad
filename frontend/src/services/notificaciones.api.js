import { api } from './apiClient'

export const notificacionesApi = {
  listar: ({ limite = 20 } = {}) => api.get(`/notificaciones?limite=${encodeURIComponent(limite)}`),
  noLeidas: () => api.get('/notificaciones/no-leidas'),
  marcarLeida: (id) => api.patch(`/notificaciones/${encodeURIComponent(id)}/leida`),
  marcarTodas: () => api.patch('/notificaciones/leidas'),
  getPreferencias: () => api.get('/notificaciones/preferencias'),
  guardarPreferencias: (preferencias) => api.put('/notificaciones/preferencias', { preferencias }),
}
