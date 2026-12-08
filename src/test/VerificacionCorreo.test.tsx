import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { VerificacionCorreo } from "@/components/publica/ui/VerificacionCorreo";

const mocks = vi.hoisted(() => ({
  solicitarOtp: vi.fn(),
  verificarOtp: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: { publica: mocks },
}));

const PROPS = {
  token: "tok-1",
  email: "maria@example.com",
  name: "María Pérez",
  onVerified: vi.fn(),
};

describe("VerificacionCorreo", () => {
  beforeEach(() => {
    mocks.solicitarOtp.mockReset();
    mocks.verificarOtp.mockReset();
    PROPS.onVerified = vi.fn();
  });

  it("solicita el código y muestra el campo OTP con cuenta atrás", async () => {
    mocks.solicitarOtp.mockResolvedValue({
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      cooldownSeconds: 60,
      enviado: true,
    });
    const user = userEvent.setup();
    render(<VerificacionCorreo {...PROPS} />);

    await user.click(screen.getByRole("button", { name: "Enviar código" }));

    expect(mocks.solicitarOtp).toHaveBeenCalledWith("tok-1", {
      email: "maria@example.com",
      name: "María Pérez",
    });
    expect(await screen.findByLabelText("Código de verificación")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reenviar en \d+s/ })).toBeInTheDocument();
  });

  it("muestra el codigo_dev en modo desarrollo", async () => {
    mocks.solicitarOtp.mockResolvedValue({
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      cooldownSeconds: 60,
      enviado: false,
      codigo_dev: "123456",
    });
    const user = userEvent.setup();
    render(<VerificacionCorreo {...PROPS} />);

    await user.click(screen.getByRole("button", { name: "Enviar código" }));

    expect(await screen.findByText(/tu código es/)).toBeInTheDocument();
    expect(screen.getByText("123456")).toBeInTheDocument();
  });

  it("verifica el código y avisa al padre", async () => {
    mocks.solicitarOtp.mockResolvedValue({
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      cooldownSeconds: 60,
      enviado: true,
    });
    mocks.verificarOtp.mockResolvedValue({ verificado: true });
    const user = userEvent.setup();
    render(<VerificacionCorreo {...PROPS} />);

    await user.click(screen.getByRole("button", { name: "Enviar código" }));
    const input = await screen.findByLabelText("Código de verificación");
    await user.type(input, "123456");
    await user.click(screen.getByRole("button", { name: "Verificar correo" }));

    await waitFor(() =>
      expect(mocks.verificarOtp).toHaveBeenCalledWith("tok-1", {
        email: "maria@example.com",
        codigo: "123456",
      }),
    );
    await waitFor(() => expect(PROPS.onVerified).toHaveBeenCalled());
  });

  it("muestra el error del servidor con un código inválido", async () => {
    mocks.solicitarOtp.mockResolvedValue({
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      cooldownSeconds: 60,
      enviado: true,
    });
    mocks.verificarOtp.mockRejectedValue(new Error("El código no es correcto."));
    const user = userEvent.setup();
    render(<VerificacionCorreo {...PROPS} />);

    await user.click(screen.getByRole("button", { name: "Enviar código" }));
    const input = await screen.findByLabelText("Código de verificación");
    await user.type(input, "000000");
    await user.click(screen.getByRole("button", { name: "Verificar correo" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El código no es correcto.");
    expect(PROPS.onVerified).not.toHaveBeenCalled();
  });

  it("no deja verificar con menos de 6 dígitos", async () => {
    mocks.solicitarOtp.mockResolvedValue({
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      cooldownSeconds: 60,
      enviado: true,
    });
    const user = userEvent.setup();
    render(<VerificacionCorreo {...PROPS} />);

    await user.click(screen.getByRole("button", { name: "Enviar código" }));
    await screen.findByLabelText("Código de verificación");

    expect(screen.getByRole("button", { name: "Verificar correo" })).toBeDisabled();
    expect(mocks.verificarOtp).not.toHaveBeenCalled();
  });
});
