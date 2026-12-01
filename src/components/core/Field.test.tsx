import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { Field } from "./Field";

describe("Field", () => {
  it("should render with label", () => {
    render(<Field label="Nombre" htmlFor="nombre" />);
    expect(screen.getByText("Nombre")).toBeInTheDocument();
  });

  it("should render with help text", () => {
    render(<Field label="Email" htmlFor="email" ayuda="Te enviaremos la confirmación" />);
    expect(screen.getByText("Te enviaremos la confirmación")).toBeInTheDocument();
  });

  it("should show error message", () => {
    render(<Field label="Email" htmlFor="email" error="Escribe un email válido" />);
    expect(screen.getByText("Escribe un email válido")).toBeInTheDocument();
  });

  it("should show error with correct styling", () => {
    render(<Field label="Email" htmlFor="email" error="Escribe un email válido" />);
    const errorText = screen.getByText("Escribe un email válido").closest("p");
    expect(errorText).toHaveClass("text-red-700");
  });

  it("should set aria-invalid when error is present", () => {
    render(<Field label="Email" htmlFor="email" error="Error" />);
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("should not set aria-invalid when no error", () => {
    render(<Field label="Email" htmlFor="email" />);
    const input = screen.getByLabelText("Email");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("should show (opcional) when obligatorio=false", () => {
    render(<Field label="Email" htmlFor="email" obligatorio={false} />);
    expect(screen.getByText("(opcional)")).toBeInTheDocument();
  });

  it("should not show (opcional) when obligatorio=true", () => {
    render(<Field label="Email" htmlFor="email" obligatorio={true} />);
    expect(screen.queryByText("(opcional)")).not.toBeInTheDocument();
  });

  it("should show counter when provided", () => {
    render(<Field label="Nombre" htmlFor="nombre" contador={{ actual: 10, max: 50 }} />);
    expect(screen.getByText("10 / 50")).toBeInTheDocument();
  });

  it("should have aria-describedby when error and help are present", () => {
    render(<Field label="Email" htmlFor="email" ayuda="Ayuda" error="Error" />);
    const input = screen.getByLabelText("Email");
    const describedBy = input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
  });

  it("should have aria-live on error message", () => {
    render(<Field label="Email" htmlFor="email" error="Error" />);
    const errorText = screen.getByText("Error").closest("p");
    expect(errorText).toHaveAttribute("aria-live", "polite");
  });

  it("should apply custom className", () => {
    render(<Field label="Email" htmlFor="email" className="custom-class" />);
    const container = screen.getByLabelText("Email").parentElement;
    expect(container).toHaveClass("custom-class");
  });

  it("should highlight the input in red when there is an error", () => {
    render(<Field label="Email" htmlFor="email" error="Error" />);
    const input = screen.getByLabelText("Email");
    expect(input).toHaveClass("border-red-500");
  });
});
