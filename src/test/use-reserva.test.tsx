import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { api } from "@/lib/api";
import { useReserva } from "@/components/publica/use-reserva";

const TOKEN = "tok-cola";

vi.mock("@/lib/api", () => ({
  api: {
    publica: {
      reserva: vi.fn(),
      guardarTitular: vi.fn(),
      guardarAcompanantes: vi.fn(),
      guardarRespuestas: vi.fn(),
      completarPaso: vi.fn(),
      iniciar: vi.fn(),
    },
  },
}));

const reservaMock = () =>
  vi.mocked(api.publica.reserva).mockResolvedValue({
    reserva: { version: 1, pasajeros: [], respuestas_globales: {} },
  } as never);

/**
 * Regresión: tras drenar la cola vacía (`sincronizar`/`ejecutarCola` en un
 * completar o un evento `online`), `esperaColaRef` quedaba con una promesa
 * resuelta marcada "en curso" y la cola moría: los saves siguientes nunca
 * salían al servidor.
 */
describe("useReserva — cola de guardado", () => {
  const montar = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    return renderHook(() => useReserva(TOKEN), { wrapper });
  };

  it("sigue enviando después de un drenaje con la cola vacía", async () => {
    reservaMock();
    vi.mocked(api.publica.guardarRespuestas).mockResolvedValue({ version: 2 });

    const { result } = montar();
    await act(async () => {
      await result.current.sincronizar();
    });

    await act(async () => {
      void result.current.guardarRespuestas({ globales: { a: "x" }, por_pasajero: {} });
      await result.current.sincronizar();
    });

    expect(api.publica.guardarRespuestas).toHaveBeenCalledTimes(1);

    // Segundo drenaje vacío: tampoco debe matar la cola.
    await act(async () => {
      await result.current.sincronizar();
    });
    await act(async () => {
      void result.current.guardarRespuestas({ globales: { b: "y" }, por_pasajero: {} });
      await result.current.sincronizar();
    });
    expect(api.publica.guardarRespuestas).toHaveBeenCalledTimes(2);
  });
});
