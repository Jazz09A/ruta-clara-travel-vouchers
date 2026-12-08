import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { Titular } from "@/components/publica/screens/Titular";
import type { ContextoReserva } from "@/components/publica/use-reserva";

const TOKEN = "tok-test";

/**
 * Verificación del correo del titular con herencia entre reservas: si el
 * servidor marca `correo_verificado` al guardar (mismo documento+correo ya
 * verificado antes), la UI no pide el OTP y el paso puede completarse.
 */

function hacerReserva(
  correoVerificado: string | null,
  correoHabilitado?: boolean,
): ContextoReserva {
  return {
    pasajeros: [
      {
        ref_cliente: "ref-1",
        es_titular: true,
        nombre: "Juan Pérez",
        tipo_doc: "V",
        documento: "12345678",
        fecha_nacimiento: "1990-05-14",
        telefono: "+584121234567",
        correo: "juan@example.com",
        contacto_emergencia_nombre: "María Pérez",
        contacto_emergencia_telefono: "+584141234567",
        categoria: "Adulto",
        respuestas: {},
        documento_imagen_id: "archivo-1",
      },
    ],
    correo_verificado: correoVerificado,
    config: correoHabilitado === undefined ? undefined : { correo_habilitado: correoHabilitado },
  } as unknown as ContextoReserva;
}

interface Harness {
  continuar: () => void;
  onContinuar: ReturnType<typeof vi.fn>;
  onGuardar: ReturnType<typeof vi.fn>;
  queryClient: QueryClient;
  renderResult: ReturnType<typeof render>;
}

function montar(opts: {
  correoVerificado?: string | null;
  correoHabilitado?: boolean;
  alGuardar?: (queryClient: QueryClient) => void;
}): Harness {
  const queryClient = new QueryClient();
  const reserva = hacerReserva(opts.correoVerificado ?? null, opts.correoHabilitado);
  queryClient.setQueryData(["reserva", TOKEN], { reserva });

  const onContinuar = vi.fn();
  const onGuardar = vi.fn(() => {
    // Simula lo que hace use-reserva cuando el servidor responde: reflejar el
    // resultado del guardado en la caché de la reserva.
    opts.alGuardar?.(queryClient);
    return Promise.resolve();
  });

  let continuarCapturado: (() => void) | null = null;
  const renderResult = render(
    <QueryClientProvider client={queryClient}>
      <Titular
        reserva={reserva}
        token={TOKEN}
        fechaSalida="2027-01-15"
        onGuardar={onGuardar}
        onContinuar={onContinuar}
        registrarContinuar={(accion) => {
          continuarCapturado = accion;
        }}
      />
    </QueryClientProvider>,
  );

  return {
    continuar: () => continuarCapturado?.(),
    onContinuar,
    onGuardar,
    queryClient,
    renderResult,
  };
}

describe("Titular — verificación de correo heredada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom no implementa scrollIntoView (lo usa el desplazamiento a errores).
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("muestra «Correo verificado» sin OTP cuando el servidor ya lo trae verificado", () => {
    montar({ correoVerificado: "juan@example.com" });

    expect(screen.getByText("Correo verificado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar código" })).not.toBeInTheDocument();
  });

  it("pide el OTP cuando el correo no está verificado", () => {
    montar({ correoVerificado: null });

    expect(screen.getByRole("button", { name: "Enviar código" })).toBeInTheDocument();
    expect(screen.queryByText("Correo verificado")).not.toBeInTheDocument();
  });

  it("adopta la verificación cuando el guardado la hereda (sin repetir OTP)", async () => {
    const harness = montar({
      correoVerificado: null,
      alGuardar: (queryClient) => {
        queryClient.setQueryData(["reserva", TOKEN], (prev: unknown) => {
          const anterior = prev as { reserva: ContextoReserva };
          return {
            reserva: { ...anterior.reserva, correo_verificado: "juan@example.com" },
          };
        });
      },
    });

    harness.continuar();

    await waitFor(() => expect(harness.onContinuar).toHaveBeenCalled());
    expect(
      screen.queryByText(/Verifica tu correo electrónico para continuar/),
    ).not.toBeInTheDocument();
  });

  it("bloquea el avance con el aviso de verificación si el correo nunca se verificó", async () => {
    const harness = montar({ correoVerificado: null });

    harness.continuar();

    await waitFor(() =>
      expect(
        screen.getAllByText(/Verifica tu correo electrónico para continuar/).length,
      ).toBeGreaterThan(0),
    );
    expect(harness.onContinuar).not.toHaveBeenCalled();
  });

  it("con correo deshabilitado no pide OTP ni bloquea el avance", async () => {
    const harness = montar({ correoVerificado: null, correoHabilitado: false });

    expect(screen.queryByRole("button", { name: "Enviar código" })).not.toBeInTheDocument();
    expect(screen.queryByText("Correo verificado")).not.toBeInTheDocument();

    harness.continuar();

    await waitFor(() => expect(harness.onContinuar).toHaveBeenCalled());
    expect(
      screen.queryByText(/Verifica tu correo electrónico para continuar/),
    ).not.toBeInTheDocument();
  });
});
