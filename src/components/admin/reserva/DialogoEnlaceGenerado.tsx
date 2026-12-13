import { CheckCircle2 } from "lucide-react";

import { BotonCopiar } from "@/components/admin/BotonCopiar";
import { BotonWhatsApp } from "@/components/admin/BotonWhatsApp";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Resultado de «Regenerar enlace» (A-07): el enlace nuevo se muestra una
 * sola vez, con URL completa lista para copiar o enviar por WhatsApp.
 */
export interface DialogoEnlaceGeneradoProps {
  /** Estado de apertura (controlado). */
  abierto: boolean;
  /** Se llama al abrir o cerrar. */
  onAbiertoChange: (abierto: boolean) => void;
  /** URL completa del enlace nuevo. */
  enlace: string;
  /** URL `wa.me` ya armada; si falta, no se muestra el botón. */
  whatsappUrl?: string | undefined;
}

export function DialogoEnlaceGenerado({
  abierto,
  onAbiertoChange,
  enlace,
  whatsappUrl,
}: DialogoEnlaceGeneradoProps) {
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />
            Enlace nuevo generado
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            El enlace anterior ya no funciona. Este se muestra una sola vez: cópialo ahora.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="enlace-generado-url" className="text-sm font-semibold text-foreground">
            Enlace de la reserva
          </Label>
          <div className="flex gap-2">
            <Input
              id="enlace-generado-url"
              readOnly
              value={enlace}
              onFocus={(evento) => evento.currentTarget.select()}
              className="h-11 font-mono text-xs"
            />
            <BotonCopiar valor={enlace} variant="outline" mensaje="Enlace copiado" />
          </div>
        </div>

        {whatsappUrl ? <BotonWhatsApp url={whatsappUrl} className="w-full" /> : null}

        <DialogFooter>
          <Button type="button" className="min-h-11" onClick={() => onAbiertoChange(false)}>
            Listo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
