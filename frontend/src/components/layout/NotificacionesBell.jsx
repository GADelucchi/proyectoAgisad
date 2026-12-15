import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck } from "lucide-react";
import { notificacionesApi } from "../../services/notificaciones.api";
import { haceCuanto } from "../../utils/dateFormat";

const INTERVALO_MS = 60 * 1000;

/** Campanita de la barra superior: contador de no leídas y lista desplegable. */
export default function NotificacionesBell() {
  const navigate = useNavigate();
  const [noLeidas, setNoLeidas] = useState(0);
  const [abierta, setAbierta] = useState(false);
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const contenedor = useRef(null);

  const contar = useCallback(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    notificacionesApi
      .noLeidas()
      .then((r) => setNoLeidas(Number(r?.no_leidas) || 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    contar();
    const id = setInterval(contar, INTERVALO_MS);
    window.addEventListener("focus", contar);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", contar);
    };
  }, [contar]);

  useEffect(() => {
    if (!abierta) return undefined;
    function alClickAfuera(e) {
      if (contenedor.current && !contenedor.current.contains(e.target)) setAbierta(false);
    }
    function alEscape(e) {
      if (e.key === "Escape") setAbierta(false);
    }
    document.addEventListener("mousedown", alClickAfuera);
    document.addEventListener("keydown", alEscape);
    return () => {
      document.removeEventListener("mousedown", alClickAfuera);
      document.removeEventListener("keydown", alEscape);
    };
  }, [abierta]);

  async function cargarLista() {
    setError("");
    try {
      const r = await notificacionesApi.listar({ limite: 20 });
      setItems(Array.isArray(r?.items) ? r.items : []);
      setNoLeidas(Number(r?.no_leidas) || 0);
    } catch {
      setItems((prev) => prev || []);
      setError("No se pudieron cargar las notificaciones.");
    }
  }

  function alternar() {
    const abrir = !abierta;
    setAbierta(abrir);
    if (abrir) cargarLista();
  }

  async function abrirAviso(n) {
    if (!n.leida_en) {
      setItems((prev) => prev?.map((x) => (x.id_notificacion === n.id_notificacion ? { ...x, leida_en: new Date().toISOString() } : x)));
      setNoLeidas((c) => Math.max(0, c - 1));
      notificacionesApi.marcarLeida(n.id_notificacion).catch(() => {});
    }
    if (n.link) {
      setAbierta(false);
      navigate(n.link);
    }
  }

  async function marcarTodas() {
    try {
      await notificacionesApi.marcarTodas();
      const ahora = new Date().toISOString();
      setItems((prev) => prev?.map((x) => ({ ...x, leida_en: x.leida_en || ahora })));
      setNoLeidas(0);
    } catch {
      setError("No se pudieron marcar como leídas.");
    }
  }

  const etiqueta = noLeidas > 0 ? `Notificaciones (${noLeidas} sin leer)` : "Notificaciones";

  return (
    <div className="notif" ref={contenedor}>
      <button
        type="button"
        className="navbar-icon-btn notif-btn"
        data-guia="campanita"
        title="Notificaciones"
        aria-label={etiqueta}
        aria-haspopup="true"
        aria-expanded={abierta}
        onClick={alternar}
      >
        <Bell size={18} />
        {noLeidas > 0 && <span className="notif-badge" aria-hidden="true">{noLeidas > 9 ? "9+" : noLeidas}</span>}
      </button>

      {abierta && (
        <div className="notif-panel" role="dialog" aria-label="Notificaciones">
          <div className="notif-head">
            <strong>Notificaciones</strong>
            {noLeidas > 0 && (
              <button type="button" className="notif-todas" onClick={marcarTodas}>
                <CheckCheck size={14} /> Marcar todas como leídas
              </button>
            )}
          </div>

          {error && <p className="notif-error" role="alert">{error}</p>}

          {items === null ? (
            <p className="notif-vacio">Cargando…</p>
          ) : items.length === 0 ? (
            <p className="notif-vacio">No tenés notificaciones.</p>
          ) : (
            <ul className="notif-lista">
              {items.map((n) => (
                <li key={n.id_notificacion}>
                  <button
                    type="button"
                    className={`notif-item ${n.leida_en ? "" : "no-leida"}`}
                    onClick={() => abrirAviso(n)}
                  >
                    {!n.leida_en && <span className="notif-punto" aria-label="Sin leer" />}
                    <span className="notif-texto">
                      <span className="notif-titulo">{n.titulo}</span>
                      {n.cuerpo && <span className="notif-cuerpo">{n.cuerpo}</span>}
                      <span className="notif-cuando">{haceCuanto(n.creado_en)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
