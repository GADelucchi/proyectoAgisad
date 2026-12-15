import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Button from '../../../components/ui/Button'
import { turnosApi } from '../../../services/turnos.api'
import { formatDateDdMmYyyy, formatTime24h } from '../../../utils/dateFormat'
import WizardTurno from './WizardTurno'
import './WizardTurnoPage.css'

/** Pedir turno con sesión de paciente. */
export default function WizardTurnoPage() {
  const { medicoId } = useParams()
  const navigate = useNavigate()
  const [reservado, setReservado] = useState(null)
  const volver = () => navigate(`/paciente/medico/${medicoId}`)

  async function crear({ turno, consultorio, fecha, horario }) {
    await turnosApi.crear({ id_medico: Number(medicoId), ...turno })
    setReservado({ consultorio, fecha, horario })
  }

  if (reservado) {
    return (
      <div className="wizard-page">
        <div className="receta-confirmacion surface-raised">
          <h2>Turno solicitado</h2>
          <p>
            Tu turno en <strong>{reservado.consultorio?.nombre}</strong> para el{' '}
            <strong>{reservado.fecha ? formatDateDdMmYyyy(reservado.fecha) : '-'}</strong> a las{' '}
            <strong>{reservado.horario ? formatTime24h(reservado.horario) : '-'}</strong> fue enviado al medico.
          </p>
          <Button onClick={volver}>Volver al menu</Button>
        </div>
      </div>
    )
  }

  return <WizardTurno medicoId={medicoId} onConfirmar={crear} onVolver={volver} />
}
