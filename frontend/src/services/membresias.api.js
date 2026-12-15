import { api } from './apiClient'

export const membresiasApi = {
  getCambio: () => api.get('/membresias/cambio'),
  solicitarCambio: (plan) => api.post('/membresias/cambio', { plan }),
  cancelarCambio: () => api.delete('/membresias/cambio'),
}
