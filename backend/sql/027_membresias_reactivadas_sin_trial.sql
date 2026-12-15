-- ============================================================
--  Agisad – Membresías reactivadas que quedaron como prueba v27
--  La reactivación del admin no ponía es_trial = 0: la membresía
--  seguía midiéndose con fecha_fin_trial y, al terminar la prueba,
--  el usuario quedaba bloqueado aunque hubiera pagado.
--  También corrige fecha_fin, que quedaba un período más adelante
--  que pagado_hasta.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

-- Una membresía de prueba que pasó por una reactivación se reconoce por
-- cualquiera de estas dos marcas:
--   - pagado_hasta quedó después del fin de la prueba (al registrarse son
--     iguales, y la reactivación siempre lo corre hacia adelante), o
--   - tiene un pago aprobado (la reactivación sin monto no registra pago,
--     por eso no alcanza con esta sola).
UPDATE membresias
SET
  es_trial = 0,
  fecha_fin = COALESCE(pagado_hasta, fecha_fin)
WHERE es_trial = 1
  AND (
    (pagado_hasta IS NOT NULL AND fecha_fin_trial IS NOT NULL AND pagado_hasta > fecha_fin_trial)
    OR EXISTS (
      SELECT 1
      FROM pagos_membresia pm
      WHERE pm.id_membresia = membresias.id_membresia
        AND pm.estado = 'aprobado'
    )
  );
