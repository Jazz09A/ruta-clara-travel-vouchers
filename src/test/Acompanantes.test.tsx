import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import { Acompanantes } from "@/components/publica/screens/Acompanantes";
import type { ContextoReserva } from "@/components/publica/use-reserva";
import type { Pasajero } from "@/lib/domain/types";

/**
 * Errores 422 del servidor (`campo@ref`) en la pantalla de acompañantes: se
 * mapean al pasajero correspondiente, se expande el primero con error y el
 * mensaje se pinta junto al campo (antes el prop `erroresServidor` se declaraba
 * pero nunca se leía: un pasajero incompleto rechazado en preguntas/resumen no
 * mostraba nada al volver).
 */

function reservaCon(pasajeros: Pasajero[]): ContextoReserva {
  return { pasajeros } as unknown as ContextoReserva;
}

const TITULAR: Pasajero = {
  ref_cliente: "ref-titular",
  es_titular: true,
  nombre: "Juan Pérez",
  tipo_doc: "V",
  documento: "12345678",
  fecha_nacimiento: "1990-05-14",
  categoria: "Adulto",
  respuestas: {},
  documento_imagen_id: "arc-1",
} as Pasajero;

const ACOMPANANTE_VACIO: Pasajero = {
  ref_cliente: "ref-nuevo",
  es_titular: false,
  nombre: "",
  tipo_doc: "V",
  categoria: "Adulto",
  respuestas: {},
} as Pasajero;

const ACOMPANANTE_COMPLETO: Pasajero = {
  ...ACOMPANANTE_VACIO,
  nombre: "Ana Gómez",
  documento: "87654321",
  fecha_nacimiento: "1992-03-10",
  documento_imagen_id: "arc-2",
} as Pasajero;

function montar(erroresServidor?: Record<string, string>, acompanante = ACOMPANANTE_VACIO) {
  const reserva = reservaCon([TITULAR, acompanante]);
  return render(
    <Acompanantes
      reserva={reserva}
      fechaSalida="2027-01-15"
      categorias={[{ categoria: "Adulto", edad_min: 18, edad_max: 120 }]}
      maxPasajeros={6}
      documentoMenores="opcional"
      requiereAutorizacionMenores={false}
      onGuardar={vi.fn()}
      onContinuar={vi.fn()}
      registrarContinuar={vi.fn()}
      erroresServidor={erroresServidor}
    />,
  );
}

describe("Acompanantes — erroresServidor (campo@ref)", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("expande el pasajero del ref y pinta el mensaje en su campo", () => {
    montar({
      "nombre@ref-nuevo": "Escribe el nombre del pasajero.",
      "documento_imagen@ref-nuevo": "Sube la foto del documento de identidad.",
    });

    const tarjeta = screen.getByRole("button", { name: /Pasajero 2/ });
    expect(tarjeta).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Escribe el nombre del pasajero.")).toBeInTheDocument();
    expect(screen.getByText("Sube la foto del documento de identidad.")).toBeInTheDocument();
  });

  it("con el grupo completo no hay expansión forzada por errores", () => {
    montar(undefined, ACOMPANANTE_COMPLETO);

    const tarjeta = screen.getByRole("button", { name: /Ana Gómez/ });
    expect(tarjeta).toHaveAttribute("aria-expanded", "false");
  });

  it("ignora claves sin ref o campos ajenos a la pantalla", () => {
    montar(
      {
        acepta_politica: "Marca la casilla para continuar.",
        "scroll_completo@ref-nuevo": "Desplázate hasta el final de los términos.",
      },
      ACOMPANANTE_COMPLETO,
    );

    const tarjeta = screen.getByRole("button", { name: /Ana Gómez/ });
    expect(tarjeta).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Marca la casilla para continuar.")).not.toBeInTheDocument();
  });
});
