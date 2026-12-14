import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useNavegarAdmin, useSesion } from "@/components/admin/auth/sesion";
import { useDatosEncabezado } from "@/components/admin/encabezado-pagina";
import { PantallaCarga } from "@/components/core/PantallaCarga";
import { BarraInferior } from "@/components/admin/layout/BarraInferior";
import { CabeceraAdmin } from "@/components/admin/layout/CabeceraAdmin";
import { NavegacionLateral } from "@/components/admin/layout/NavegacionLateral";
import { cn } from "@/lib/utils";

/**
 * Chrome persistente del panel: sesión, gate de auth, navegación lateral,
 * cabecera y barra inferior se montan una sola vez por sesión de navegación.
 * El encabezado lo registran las páginas vía `AdminShell` (contexto).
 */
export function AdminChrome({ children }: { children: ReactNode }) {
  const { cargando, autenticado, usuario, setRutaPendiente } = useSesion();
  const navegar = useNavegarAdmin();
  const ubicacion = useRouterState({ select: (s) => s.location });
  const [colapsada, setColapsada] = useState(false);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const encabezado = useDatosEncabezado();

  const rutaActual = `${ubicacion.pathname}${ubicacion.searchStr}`;

  // Sin sesión válida: se guarda la ruta y se vuelve al login (UX-67).
  useEffect(() => {
    if (cargando || autenticado) return;
    setRutaPendiente(rutaActual);
    navegar("/admin/login", { reemplazar: true });
  }, [cargando, autenticado, rutaActual, setRutaPendiente, navegar]);

  // Contraseña temporal sin cambiar: el panel queda bloqueado hasta definir una.
  useEffect(() => {
    if (cargando || !autenticado || !usuario?.debe_cambiar_password) return;
    if (rutaActual === "/admin/cambiar-password") return;
    navegar("/admin/cambiar-password", { reemplazar: true });
  }, [cargando, autenticado, usuario?.debe_cambiar_password, rutaActual, navegar]);

  // El foco va al título al cambiar de pantalla (Spec §3.9).
  useEffect(() => {
    if (!encabezado.clave) return;
    tituloRef.current?.focus({ preventScroll: true });
  }, [encabezado.clave]);

  if (cargando) return <PantallaCarga />;
  if (!autenticado) return <PantallaCarga />;

  return (
    <div className="min-h-dvh overflow-x-clip bg-background">
      <NavegacionLateral
        colapsada={colapsada}
        onColapsadaCambia={setColapsada}
        rutaActual={rutaActual}
      />

      <div
        className={cn("transition-[padding] duration-200", colapsada ? "lg:pl-[76px]" : "lg:pl-64")}
      >
        <CabeceraAdmin
          titulo={encabezado.titulo}
          acciones={encabezado.acciones}
          breadcrumb={encabezado.breadcrumb}
          tituloRef={tituloRef}
        />

        <main
          id="contenido-principal"
          className="min-w-0 px-3 pb-32 pt-3 sm:px-4 lg:px-8 lg:pb-12 lg:pt-6"
        >
          {children}
        </main>
      </div>

      <BarraInferior rutaActual={rutaActual} />
    </div>
  );
}
