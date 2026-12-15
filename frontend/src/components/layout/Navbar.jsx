import { Link, useNavigate } from "react-router-dom";
import ThemeToggle from "../ui/ThemeToggle";
import { useAuth } from "../../context/AuthContext";
import { LogOut } from "lucide-react";
import NotificacionesBell from "./NotificacionesBell";
import "./Navbar.css";

export default function Navbar({ titulo, subtitulo, tituloTo, acciones }) {
  const { usuario, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/");
  }

  const contenidoTitulo = (
    <>
      <span className="navbar-title-text">{titulo}</span>
      {subtitulo && <span className="navbar-subtitle">{subtitulo}</span>}
    </>
  );

  return (
    <header className="navbar">
      <div className="navbar-left">
        <Link to="/" className="navbar-brand">
          <span className="navbar-brand-wordmark">Agisad</span>
        </Link>
        {titulo &&
          (tituloTo ? (
            <Link to={tituloTo} className="navbar-title navbar-title-link" title="Ir a mi panel">
              {contenidoTitulo}
            </Link>
          ) : (
            <div className="navbar-title">{contenidoTitulo}</div>
          ))}
      </div>

      <div className="navbar-right">
        {acciones}
        <ThemeToggle />
        {usuario && (
          <>
            {/* Los pacientes no reciben avisos en la campanita: les llegan por mail. */}
            {usuario.rol !== "paciente" && <NotificacionesBell />}
            <button
              className="navbar-icon-btn"
              title="Cerrar sesión"
              onClick={handleLogout}
            >
              <LogOut size={18} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
