import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { iniciarAnimaciones } from "./lib/animaciones";

// Ajuste "Animaciones" (Configuración → Apariencia): vale para esta ventana y para las de la
// pantalla externa, antes de dibujar nada.
iniciarAnimaciones();

const raiz = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

// Pantalla externa (desde 3.3.0): las ventanas de los monitores extra cargan solo su vista, sin la
// app ni la base de datos (solo escuchan a la ventana del cajero).
if (window.location.hash.startsWith("#/pantalla/")) {
  void import("./pantalla/PantallaExternaApp").then(({ PantallaExternaApp }) => {
    raiz.render(<PantallaExternaApp />);
  });
} else {
  void Promise.all([import("./App"), import("./lib/dinero"), import("./lib/barras")]).then(([{ default: App }, { probarDinero }, { probarBarras }]) => {
    // En desarrollo, verifica los helpers de plata con casos fijos (ver la consola).
    if (import.meta.env.DEV) { probarDinero(); probarBarras(); }
    raiz.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  });
}
