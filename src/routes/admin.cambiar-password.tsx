import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";

import { LogoEscapate } from "@/components/brand/LogoEscapate";
import { Banner } from "@/components/admin/Banner";
import { BotonCargar } from "@/components/admin/BotonCargar";
import { Field } from "@/components/admin/Field";
import {
  ProveedorSesion,
  refrescarUsuario,
  useNavegarAdmin,
  useSesion,
} from "@/components/admin/auth/sesion";
import { Input } from "@/components/ui/input";
import { MARCA } from "@/lib/brand";
import { api } from "@/lib/api";

/**
 * Cambio de contraseña del equipo.
 *
 * Obligatorio tras el alta (contraseña temporal) y disponible luego desde el
 * menú de usuario. Mientras `debe_cambiar_password` esté activo, AdminShell
 * redirige aquí cualquier otra pantalla del panel.
 */

export const Route = createFileRoute("/admin/cambiar-password")({
  head: () => ({
    meta: [
      { title: `Cambiar contraseña · ${MARCA.nombre}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PantallaCambiarPassword,
});

function PantallaCambiarPassword() {
  return (
    <ProveedorSesion>
      <FormularioCambiarPassword />
    </ProveedorSesion>
  );
}

function FormularioCambiarPassword() {
  const { usuario, cargando, autenticado } = useSesion();
  const navegar = useNavegarAdmin();

  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [verPassword, setVerPassword] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const obligatorio = Boolean(usuario?.debe_cambiar_password);

  useEffect(() => {
    if (!cargando && !autenticado) navegar("/admin/login", { reemplazar: true });
  }, [cargando, autenticado, navegar]);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (cambiando) return;
    setError(null);

    if (nueva.length < 10) {
      setError("La contraseña nueva debe tener al menos 10 caracteres.");
      return;
    }
    if (nueva !== confirmacion) {
      setError("La confirmación no coincide con la contraseña nueva.");
      return;
    }

    setCambiando(true);
    try {
      await api.admin.cambiarPassword({ actual, nueva });
      await refrescarUsuario();
      navegar("/admin", { reemplazar: true });
    } catch (fallo) {
      setError(
        fallo instanceof Error
          ? fallo.message
          : "No pudimos cambiar la contraseña. Intenta de nuevo.",
      );
    } finally {
      setCambiando(false);
    }
  }

  if (cargando || !autenticado) {
    return <main className="min-h-dvh bg-background" aria-busy="true" />;
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-8 sm:py-10">
      <div className="w-full max-w-md space-y-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <LogoEscapate tamano={56} />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">Cambiar contraseña</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {obligatorio
                ? "Tu contraseña temporal debe cambiarse antes de continuar."
                : "Define una contraseña nueva para tu cuenta."}
            </p>
          </div>
        </header>

        {obligatorio ? (
          <Banner tono="aviso" titulo="Cambio obligatorio">
            Por seguridad, elige una contraseña propia para seguir usando el panel.
          </Banner>
        ) : null}

        <form onSubmit={enviar} className="space-y-4" noValidate>
          <Field
            id="actual"
            etiqueta={obligatorio ? "Contraseña temporal" : "Contraseña actual"}
            obligatorio
          >
            <Input
              type={verPassword ? "text" : "password"}
              autoComplete="current-password"
              value={actual}
              onChange={(evento) => setActual(evento.target.value)}
              className="h-11"
            />
          </Field>

          <Field id="nueva" etiqueta="Contraseña nueva" ayuda="Mínimo 10 caracteres." obligatorio>
            <Input
              type={verPassword ? "text" : "password"}
              autoComplete="new-password"
              value={nueva}
              onChange={(evento) => setNueva(evento.target.value)}
              className="h-11"
            />
          </Field>

          <Field id="confirmacion" etiqueta="Confirmar contraseña" obligatorio>
            <Input
              type={verPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmacion}
              onChange={(evento) => setConfirmacion(evento.target.value)}
              className="h-11"
            />
          </Field>

          <label className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={verPassword}
              onChange={(evento) => setVerPassword(evento.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            Mostrar contraseñas
          </label>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-600/30 bg-red-500/10 px-4 py-3"
            >
              <p className="text-sm font-semibold text-red-800 dark:text-red-200">{error}</p>
            </div>
          ) : null}

          <BotonCargar
            type="submit"
            cargando={cambiando}
            textoCargando="Guardando…"
            className="h-11 w-full"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Guardar contraseña
          </BotonCargar>
        </form>
      </div>
    </main>
  );
}
