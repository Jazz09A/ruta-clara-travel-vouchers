import { useRouterState } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { ENCABEZADO_VACIO, useRegistrarEncabezado } from "@/components/admin/encabezado-pagina";

/**
 * Shell del panel administrativo (Spec §9.1).
 *
 * Desde la Fase 2 de rendimiento el chrome (sesión, sidebar, cabecera, barra
 * inferior) vive en el layout persistente `/admin` (`AdminChrome`); este
 * componente conserva su API pública pero solo registra el encabezado de la
 * pantalla en el contexto compartido y renderiza el contenido.
 *
 * API pública:
 * ```tsx
 * <AdminShell titulo="Reservas" acciones={<BotonCargar>Nueva</BotonCargar>}>
 *   ...contenido...
 * </AdminShell>
 * ```
 */

export interface AdminShellProps {
  /** Título de la pantalla. Se muestra como `<h1>` y es el foco al entrar. */
  titulo: string;
  /** Acción principal contextual (botón, enlace, etc.). */
  acciones?: ReactNode;
  /** Contenido de la pantalla. */
  children: ReactNode;
  /** Ruta de migas mostrada sobre el título. */
  breadcrumb?: { label: string; to?: string }[];
}

export function AdminShell({ titulo, acciones, children, breadcrumb }: AdminShellProps) {
  const registrar = useRegistrarEncabezado();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // Sin deps a propósito: `acciones` es un ReactNode inestable por naturaleza.
  useEffect(() => {
    registrar({ titulo, acciones, breadcrumb, clave: pathname });
    return () => registrar(ENCABEZADO_VACIO);
  });

  return <>{children}</>;
}
