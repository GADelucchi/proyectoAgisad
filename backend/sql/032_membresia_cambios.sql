-- ============================================================
--  Agisad – Cambio de plan desde el panel v32
--  El profesional pide cambiar de plan:
--   - en la prueba gratis el cambio se aplica en el momento ('aplicado'),
--   - con un plan pago queda 'pendiente' hasta que el admin lo aprueba
--     ('aprobado') o lo rechaza ('rechazado'). El profesional puede
--     retirar su pedido ('cancelado').
--  Un solo pedido pendiente por usuario (columna generada + índice único).
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

CREATE TABLE IF NOT EXISTS membresia_cambios (
  id_cambio       INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  id_usuario      INT UNSIGNED      NOT NULL,
  id_membresia    INT UNSIGNED      NULL,
  plan_actual     VARCHAR(40)       NULL,
  plan_nuevo      VARCHAR(40)       NOT NULL,
  id_plan_nuevo   SMALLINT UNSIGNED NOT NULL,
  estado          ENUM('pendiente', 'aprobado', 'rechazado', 'cancelado', 'aplicado') NOT NULL DEFAULT 'pendiente',
  motivo_rechazo  VARCHAR(300)      NULL,
  creado_en       DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resuelto_en     DATETIME          NULL,
  resuelto_por    INT UNSIGNED      NULL,
  pendiente_de    INT UNSIGNED AS (IF(estado = 'pendiente', id_usuario, NULL)) STORED,
  PRIMARY KEY (id_cambio),
  UNIQUE KEY uq_cambio_pendiente (pendiente_de),
  INDEX idx_cambio_estado (estado, creado_en),
  INDEX idx_cambio_usuario (id_usuario, creado_en),
  -- Sin ON DELETE CASCADE: MySQL no lo permite en la columna base de una
  -- columna generada (pendiente_de). Los usuarios se desactivan, no se borran.
  CONSTRAINT fk_cambio_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario),
  CONSTRAINT fk_cambio_plan
    FOREIGN KEY (id_plan_nuevo) REFERENCES membresia_planes (id_plan)
) ENGINE = InnoDB;
