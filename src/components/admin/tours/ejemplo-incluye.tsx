export const EJEMPLO_INCLUYE = [
  "Transporte ida y vuelta",
  "Desayuno (empanadas + café)",
  "Almuerzo en el destino",
  "Día 1: Traslado y check-in",
  "Día 2: Paseo en lancha",
].join("\n");

export function EjemploIncluye() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-muted/40 px-3 py-2">
      <p className="text-xs font-semibold text-foreground">Ejemplo de formato</p>
      <pre className="mt-1 whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
        {EJEMPLO_INCLUYE}
      </pre>
    </div>
  );
}
