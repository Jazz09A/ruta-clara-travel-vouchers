import { useCallback, useEffect, useState } from "react";
import { CircleCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { api } from "@/lib/api";

export interface VerificacionCorreoProps {
  /** Token del enlace público (X-Enlace-Token). */
  token: string;
  /** Correo que se quiere verificar. */
  email: string;
  /** Nombre del titular para el saludo del correo. */
  name: string;
  /** Se invoca cuando el código se verifica correctamente. */
  onVerified: () => void;
}

/**
 * Verificación del correo del titular por OTP.
 *
 * Solicita un código de 6 dígitos al backend, permite reenviarlo tras el
 * cooldown de 60 s y notifica al padre cuando el correo queda verificado.
 * En desarrollo/staging con `OTP_DEV_ECHO=true` muestra el código para poder
 * probar el flujo sin correo real.
 */
export function VerificacionCorreo({ token, email, name, onVerified }: VerificacionCorreoProps) {
  const [codigo, setCodigo] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [verificando, setVerificando] = useState(false);
  const [error, setError] = useState("");
  const [codigoDev, setCodigoDev] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const solicitar = useCallback(async () => {
    if (enviando || cooldown > 0) return;
    setError("");
    setEnviando(true);
    try {
      const respuesta = await api.publica.solicitarOtp(token, { email, name });
      setEnviado(true);
      setCodigoDev(respuesta.codigo_dev ?? null);
      setCooldown(respuesta.cooldownSeconds ?? 60);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos enviar el código. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }, [cooldown, email, enviando, name, token]);

  const verificar = useCallback(async () => {
    if (verificando) return;
    if (!/^\d{6}$/.test(codigo.trim())) {
      setError("Escribe el código de 6 dígitos que enviamos a tu correo.");
      return;
    }
    setError("");
    setVerificando(true);
    try {
      await api.publica.verificarOtp(token, { email, codigo: codigo.trim() });
      onVerified();
    } catch (e) {
      setError(e instanceof Error ? e.message : "El código no es correcto. Intenta de nuevo.");
    } finally {
      setVerificando(false);
    }
  }, [codigo, email, onVerified, token, verificando]);

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-base font-bold text-foreground">Verifica tu correo electrónico</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Te enviaremos un código de 6 dígitos a <span className="font-semibold">{email}</span>. Debes
        confirmarlo para continuar.
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {codigoDev ? (
        <p className="mt-3 rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm text-foreground">
          Modo desarrollo: tu código es <strong>{codigoDev}</strong>
        </p>
      ) : null}

      {!enviado ? (
        <Button
          type="button"
          className="mt-3"
          onClick={() => void solicitar()}
          disabled={enviando || !email}
        >
          {enviando ? "Enviando…" : "Enviar código"}
        </Button>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <label htmlFor="otp-codigo" className="text-sm font-semibold text-foreground">
            Código de verificación
          </label>
          <InputOTP
            id="otp-codigo"
            maxLength={6}
            value={codigo}
            onChange={(valor) => {
              setCodigo(valor.replace(/\D/g, "").slice(0, 6));
              if (error) setError("");
            }}
            containerClassName="justify-between"
          >
            <InputOTPGroup className="w-full justify-between gap-2">
              {Array.from({ length: 6 }, (_, indice) => (
                <InputOTPSlot
                  key={indice}
                  index={indice}
                  className="h-11 w-full max-w-11 rounded-xl text-base font-bold"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => void verificar()}
              disabled={verificando || codigo.length !== 6}
            >
              {verificando ? "Verificando…" : "Verificar correo"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void solicitar()}
              disabled={enviando || cooldown > 0}
            >
              {cooldown > 0 ? `Reenviar en ${cooldown}s` : "Reenviar código"}
            </Button>
          </div>
        </div>
      )}

      {!enviado && cooldown > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Podrás pedir otro código en {cooldown}s.
        </p>
      ) : null}

      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />
        El código vence en 10 minutos.
      </p>
    </section>
  );
}
