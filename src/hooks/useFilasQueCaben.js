import { useEffect, useState } from "react";

// Cuántas filas de alto fijo caben en un contenedor. Lo usan los tableros
// que se ajustan a la altura de la pantalla (desde md) para mostrar solo
// las filas completas que caben, en lugar de una lista con scroll interno
// o una fila cortada a la mitad. En móvil la página crece con su contenido,
// así que no hay límite (Infinity). Devuelve un ref de callback para que
// la medición empiece cuando el contenedor se monta (p. ej. tras cargar).
// Misma condición que la variante pantalla-alta de index.css.
export const PANTALLA_ALTA = "(min-width: 1024px) and (min-height: 800px)";

export function useFilasQueCaben(altoFila, desde = "(min-width: 768px)") {
  const [el, setEl] = useState(null);
  const [filas, setFilas] = useState(Infinity);

  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(desde);
    const medir = () => {
      // +1: la última fila no lleva borde inferior.
      setFilas(mq.matches ? Math.max(1, Math.floor((el.clientHeight + 1) / altoFila)) : Infinity);
    };
    const ro = new ResizeObserver(medir); // también mide al empezar a observar
    ro.observe(el);
    mq.addEventListener("change", medir);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", medir);
    };
  }, [el, altoFila, desde]);

  return [setEl, filas];
}
