import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import type { Migaja } from "@/components/admin/layout/CabeceraAdmin";

export interface EncabezadoPagina {
  titulo: string;
  acciones?: ReactNode;
  breadcrumb?: Migaja[];
  /** Identificador de navegación (pathname) para enfocar el h1 por cambio de ruta (Spec 3.9). */
  clave: string;
}

export const ENCABEZADO_VACIO: EncabezadoPagina = { titulo: "", clave: "" };

// Dos contextos separados: `AdminShell` solo consume el registrador (estable),
// así el setState del registro no re-renderiza a las propias páginas en bucle.
const ContextoDatosEncabezado = createContext<EncabezadoPagina>(ENCABEZADO_VACIO);
const ContextoRegistrarEncabezado = createContext<(datos: EncabezadoPagina) => void>(() => {});

export function ProveedorEncabezado({ children }: { children: ReactNode }) {
  const [datos, setDatos] = useState<EncabezadoPagina>(ENCABEZADO_VACIO);
  const registrar = useCallback((nuevos: EncabezadoPagina) => setDatos(nuevos), []);
  return (
    <ContextoRegistrarEncabezado.Provider value={registrar}>
      <ContextoDatosEncabezado.Provider value={datos}>{children}</ContextoDatosEncabezado.Provider>
    </ContextoRegistrarEncabezado.Provider>
  );
}

export function useRegistrarEncabezado(): (datos: EncabezadoPagina) => void {
  return useContext(ContextoRegistrarEncabezado);
}

export function useDatosEncabezado(): EncabezadoPagina {
  return useContext(ContextoDatosEncabezado);
}
