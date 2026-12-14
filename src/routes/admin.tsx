import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";

import { ProveedorSesion } from "@/components/admin/auth/sesion";
import { AdminChrome } from "@/components/admin/AdminChrome";
import { ProveedorEncabezado } from "@/components/admin/encabezado-pagina";

/**
 * Layout persistente de `/admin` (Fase 2 rendimiento): el chrome del panel —
 * sesión, WebSocket de notificaciones, navegación lateral, cabecera y barra
 * inferior — se monta una sola vez y sobrevive a la navegación entre secciones.
 *
 * Las pantallas de auth no llevan chrome ni gate: se listan explícitamente.
 */
const RUTAS_DESNUDAS = new Set([
  "/admin/login",
  "/admin/recuperar",
  "/admin/restablecer",
  "/admin/setup",
  "/admin/cambiar-password",
]);

export const Route = createFileRoute("/admin")({
  component: LayoutAdmin,
});

function LayoutAdmin() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (RUTAS_DESNUDAS.has(pathname)) return <Outlet />;

  return (
    <ProveedorSesion>
      <ProveedorEncabezado>
        <AdminChrome>
          <Outlet />
        </AdminChrome>
      </ProveedorEncabezado>
    </ProveedorSesion>
  );
}
