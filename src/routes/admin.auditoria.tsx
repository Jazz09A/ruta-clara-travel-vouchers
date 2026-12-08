import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import {
  Search,
  Filter,
  User,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Mail,
  XCircle,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { EmptyState } from "@/components/admin/EmptyState";
import { SheetBottom } from "@/components/admin/SheetBottom";
import { Campo } from "@/components/admin/Campo";
import { BadgeEstado, type TonoEstado } from "@/components/admin/BadgeEstado";
import { usePermiso } from "@/components/admin/sesion";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { formatDateTime, formatRelative } from "@/lib/format";
import type { AppLog, Auditoria, CorreoLog } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/auditoria")({
  head: () => ({
    meta: [
      { title: "Auditoría · Panel" },
      { name: "description", content: "Historial de cambios y acciones del sistema." },
    ],
  }),
  component: AuditoriaPage,
});

const ENTIDADES_FILTRO = [
  { id: "", label: "Todas las entidades" },
  { id: "reserva", label: "Reserva" },
  { id: "pago", label: "Pago" },
  { id: "cliente", label: "Cliente" },
  { id: "tour", label: "Tour" },
  { id: "fecha_tour", label: "Fecha de salida" },
  { id: "usuario", label: "Usuario" },
  { id: "configuracion", label: "Configuración" },
  { id: "tasa_cambio", label: "Tasa de cambio" },
];

const ESTADOS_CORREO = [
  { id: "", label: "Todos los estados" },
  { id: "en_cola", label: "En cola" },
  { id: "enviado", label: "Enviado" },
  { id: "rebotado", label: "Rebotado" },
  { id: "fallido", label: "Fallido" },
];

const PLANTILLAS_CORREO = [
  { id: "", label: "Todas las plantillas" },
  { id: "otp", label: "Verificación (OTP)" },
  { id: "voucher", label: "Voucher" },
];

const NIVELES_LOG = [
  { id: "", label: "Todos los niveles" },
  { id: "error", label: "Errores" },
  { id: "warn", label: "Warnings" },
];

function AuditoriaPage() {
  // Auditoría, correos y logs son monitoreo sensible: solo superadmin.
  const puedeVerMonitoreo = usePermiso("auditoria.ver");

  return (
    <AdminShell
      titulo="Auditoría"
      breadcrumb={[{ label: "Panel", to: "/admin" }, { label: "Auditoría" }]}
    >
      <Tabs defaultValue="auditoria" className="flex flex-col gap-5">
        <TabsList className="w-fit">
          <TabsTrigger value="auditoria" className="min-h-11">
            Auditoría
          </TabsTrigger>
          {puedeVerMonitoreo ? (
            <TabsTrigger value="correos" className="min-h-11">
              Correos
            </TabsTrigger>
          ) : null}
          {puedeVerMonitoreo ? (
            <TabsTrigger value="logs" className="min-h-11">
              Logs
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="auditoria">
          <PanelAuditoria />
        </TabsContent>

        {puedeVerMonitoreo ? (
          <TabsContent value="correos">
            <PanelCorreos />
          </TabsContent>
        ) : null}

        {puedeVerMonitoreo ? (
          <TabsContent value="logs">
            <PanelLogs />
          </TabsContent>
        ) : null}
      </Tabs>
    </AdminShell>
  );
}

// ---------------------------------------------------------------------------
// Pestaña: auditoría (historial de cambios)
// ---------------------------------------------------------------------------

function PanelAuditoria() {
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [entidadSeleccionada, setEntidadSeleccionada] = useState("");
  const [accionSeleccionada, setAccionSeleccionada] = useState("");

  const busquedaDebounced = useDeferredValue(busqueda);

  const { data, isPending, isError } = useQuery({
    queryKey: ["admin", "auditoria", entidadSeleccionada, accionSeleccionada],
    queryFn: () =>
      api.admin.auditoria({
        entidad: entidadSeleccionada || undefined,
        accion: accionSeleccionada || undefined,
      }),
  });

  const registros = (data ?? []).filter((r) => {
    if (!busquedaDebounced) return true;
    const q = busquedaDebounced.toLowerCase();
    return [r.usuario_nombre, r.accion, r.entidad, r.entidad_id]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">Historial de cambios y acciones del sistema</p>

      {/* Barra de búsqueda y filtros */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por usuario, acción o entidad..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <button
          onClick={() => setFiltrosAbiertos(true)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-input bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          <Filter className="h-4 w-4" aria-hidden="true" />
          Filtros
        </button>
      </div>

      {/* Tabla de auditoría */}
      <div className="rounded-2xl border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Fecha</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Usuario</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Acción</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Entidad</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Cambio</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Motivo</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Integridad</th>
              </tr>
            </thead>
            <tbody>
              {isPending && <FilasSkeleton columnas={7} />}
              {isError && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No pudimos cargar la auditoría.
                  </td>
                </tr>
              )}
              {!isPending && !isError && registros.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No hay registros con los filtros actuales.
                  </td>
                </tr>
              )}
              {registros.map((registro) => (
                <FilaAuditoria key={registro.id} registro={registro} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Panel de filtros */}
      <SheetBottom
        titulo="Filtros"
        abierto={filtrosAbiertos}
        onAbiertoCambia={(abiertoHojita) => {
          if (!abiertoHojita) setFiltrosAbiertos(false);
        }}
      >
        <div className="space-y-4 p-4">
          <Campo
            label="Entidad"
            type="select"
            value={entidadSeleccionada}
            onChange={(e) => setEntidadSeleccionada(e.target.value)}
          >
            {ENTIDADES_FILTRO.map((en) => (
              <option key={en.id} value={en.id}>
                {en.label}
              </option>
            ))}
          </Campo>
          <Campo
            label="Acción (texto)"
            type="text"
            value={accionSeleccionada}
            onChange={(e) => setAccionSeleccionada(e.target.value)}
            placeholder="Ej. reserva.cancelada"
          />
          <button
            onClick={() => setFiltrosAbiertos(false)}
            className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Aplicar filtros
          </button>
        </div>
      </SheetBottom>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pestaña: correos (monitoreo de envíos, solo superadmin)
// ---------------------------------------------------------------------------

function PanelCorreos() {
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [estadoSeleccionado, setEstadoSeleccionado] = useState("");
  const [plantillaSeleccionada, setPlantillaSeleccionada] = useState("");

  const busquedaDebounced = useDeferredValue(busqueda);

  const { data, isPending, isError } = useQuery({
    queryKey: ["admin", "correos", estadoSeleccionado, plantillaSeleccionada],
    queryFn: () =>
      api.admin.correos({
        estado: estadoSeleccionado || undefined,
        plantilla: plantillaSeleccionada || undefined,
      }),
  });

  const correos = (data ?? []).filter((c) => {
    if (!busquedaDebounced) return true;
    const q = busquedaDebounced.toLowerCase();
    return [c.destinatario, c.asunto, c.plantilla]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filtrosActivos = [estadoSeleccionado, plantillaSeleccionada].filter((v) => v !== "").length;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Envíos de correos del sistema: códigos de verificación y vouchers. Los más recientes
        primero.
      </p>

      {/* Barra de búsqueda y filtros */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por destinatario, asunto o plantilla..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <button
          onClick={() => setFiltrosAbiertos(true)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-input bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          <Filter className="h-4 w-4" aria-hidden="true" />
          Filtros{filtrosActivos > 0 ? ` (${filtrosActivos})` : ""}
        </button>
      </div>

      {/* Tabla de correos */}
      <div className="rounded-2xl border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Fecha</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Destinatario</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Plantilla</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Asunto</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Estado</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Detalle</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Reserva</th>
              </tr>
            </thead>
            <tbody>
              {isPending && <FilasSkeleton columnas={7} />}
              {isError && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No pudimos cargar los correos.
                  </td>
                </tr>
              )}
              {!isPending && !isError && correos.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No hay envíos con los filtros actuales.
                  </td>
                </tr>
              )}
              {correos.map((correo) => (
                <FilaCorreo key={correo.id} correo={correo} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Panel de filtros */}
      <SheetBottom
        titulo="Filtros"
        abierto={filtrosAbiertos}
        onAbiertoCambia={(abiertoHojita) => {
          if (!abiertoHojita) setFiltrosAbiertos(false);
        }}
      >
        <div className="space-y-4 p-4">
          <Campo
            label="Estado"
            type="select"
            value={estadoSeleccionado}
            onChange={(e) => setEstadoSeleccionado(e.target.value)}
          >
            {ESTADOS_CORREO.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Campo>
          <Campo
            label="Plantilla"
            type="select"
            value={plantillaSeleccionada}
            onChange={(e) => setPlantillaSeleccionada(e.target.value)}
          >
            {PLANTILLAS_CORREO.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Campo>
          <button
            onClick={() => setFiltrosAbiertos(false)}
            className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Aplicar filtros
          </button>
        </div>
      </SheetBottom>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pestaña: logs (errores y warnings internos, solo superadmin)
// ---------------------------------------------------------------------------

function PanelLogs() {
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [nivelSeleccionado, setNivelSeleccionado] = useState("");

  const busquedaDebounced = useDeferredValue(busqueda);

  const { data, isPending, isError } = useQuery({
    queryKey: ["admin", "logs", nivelSeleccionado],
    queryFn: () => api.admin.logs({ nivel: nivelSeleccionado || undefined }),
  });

  const logs = (data ?? []).filter((l) => {
    if (!busquedaDebounced) return true;
    const q = busquedaDebounced.toLowerCase();
    return [l.mensaje, l.ruta, l.codigo, l.request_id, l.metodo]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filtrosActivos = nivelSeleccionado !== "" ? 1 : 0;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Errores y advertencias internos de la API y los trabajos en segundo plano. Los más recientes
        primero.
      </p>

      {/* Barra de búsqueda y filtros */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por mensaje, ruta, código o request id..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <button
          onClick={() => setFiltrosAbiertos(true)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-input bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          <Filter className="h-4 w-4" aria-hidden="true" />
          Filtros{filtrosActivos > 0 ? ` (${filtrosActivos})` : ""}
        </button>
      </div>

      {/* Tabla de logs */}
      <div className="rounded-2xl border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Fecha</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Nivel</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">HTTP</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Código</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Endpoint</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Mensaje</th>
                <th className="px-4 py-3 text-left font-semibold text-foreground">Request</th>
              </tr>
            </thead>
            <tbody>
              {isPending && <FilasSkeleton columnas={7} />}
              {isError && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No pudimos cargar los logs.
                  </td>
                </tr>
              )}
              {!isPending && !isError && logs.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    No hay registros con los filtros actuales.
                  </td>
                </tr>
              )}
              {logs.map((log) => (
                <FilaLog key={log.id} log={log} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Panel de filtros */}
      <SheetBottom
        titulo="Filtros"
        abierto={filtrosAbiertos}
        onAbiertoCambia={(abiertoHojita) => {
          if (!abiertoHojita) setFiltrosAbiertos(false);
        }}
      >
        <div className="space-y-4 p-4">
          <Campo
            label="Nivel"
            type="select"
            value={nivelSeleccionado}
            onChange={(e) => setNivelSeleccionado(e.target.value)}
          >
            {NIVELES_LOG.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </Campo>
          <button
            onClick={() => setFiltrosAbiertos(false)}
            className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Aplicar filtros
          </button>
        </div>
      </SheetBottom>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Piezas compartidas
// ---------------------------------------------------------------------------

/** Filas esqueleto para las tablas mientras cargan los datos. */
function FilasSkeleton({ columnas }: { columnas: number }) {
  return (
    <>
      {Array.from({ length: 6 }, (_, fila) => (
        <tr key={fila} className="border-b border-border" aria-hidden="true">
          {Array.from({ length: columnas }, (_, col) => (
            <td key={col} className="px-4 py-3">
              <Skeleton
                className={cn("h-4", col === 0 ? "w-16" : col === columnas - 1 ? "w-12" : "w-24")}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

const ETIQUETA_ENTIDAD: Record<string, string> = {
  reserva: "Reserva",
  pago: "Pago",
  cliente: "Cliente",
  tour: "Tour",
  fecha_tour: "Salida",
  usuario: "Usuario",
  configuracion: "Configuración",
  tasa_cambio: "Tasa",
};

function FilaAuditoria({ registro }: { registro: Auditoria }) {
  const entidadLabel = ETIQUETA_ENTIDAD[registro.entidad] ?? registro.entidad;
  const valorAnterior =
    registro.valor_anterior && registro.valor_anterior !== "—" ? registro.valor_anterior : null;
  const valorNuevo =
    registro.valor_nuevo && registro.valor_nuevo !== "—" ? registro.valor_nuevo : null;

  return (
    <tr className="border-b border-border hover:bg-muted/30">
      <td className="px-4 py-3 text-muted-foreground" title={formatDateTime(registro.fecha)}>
        {formatRelative(registro.fecha)}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium text-foreground">
            {registro.usuario_nombre || "Sistema"}
          </span>
        </div>
      </td>
      <td className="px-4 py-3 font-medium text-foreground">{registro.accion}</td>
      <td className="px-4 py-3">
        {registro.entidad === "reserva" && registro.entidad_id ? (
          <Link
            to="/admin/reservas/$id"
            params={{ id: registro.entidad_id }}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            {entidadLabel}
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : registro.entidad === "pago" && registro.entidad_id ? (
          <Link
            to="/admin/pagos/$id"
            params={{ id: registro.entidad_id }}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            {entidadLabel}
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : (
          <span className="text-muted-foreground">{entidadLabel}</span>
        )}
      </td>
      <td className="px-4 py-3">
        <div className="space-y-1">
          {valorAnterior && (
            <div className="text-xs text-muted-foreground">
              Antes: <span className="font-mono">{valorAnterior}</span>
            </div>
          )}
          {valorNuevo && (
            <div className="text-xs text-foreground">
              Después: <span className="font-mono">{valorNuevo}</span>
            </div>
          )}
          {!valorAnterior && !valorNuevo && (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </div>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{registro.motivo || "—"}</td>
      <td className="px-4 py-3">
        {registro.cadena === "rota" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Alerta
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            OK
          </span>
        )}
      </td>
    </tr>
  );
}

const ETIQUETA_PLANTILLA: Record<string, string> = {
  otp: "Verificación",
  voucher: "Voucher",
};

const ESTADO_CORREO: Record<string, { etiqueta: string; tono: TonoEstado; icono: LucideIcon }> = {
  en_cola: { etiqueta: "En cola", tono: "aviso", icono: Clock },
  enviado: { etiqueta: "Enviado", tono: "exito", icono: CheckCircle2 },
  rebotado: { etiqueta: "Rebotado", tono: "peligro", icono: AlertTriangle },
  fallido: { etiqueta: "Fallido", tono: "peligro", icono: XCircle },
};

function FilaCorreo({ correo }: { correo: CorreoLog }) {
  const estado = ESTADO_CORREO[correo.estado] ?? ESTADO_CORREO["en_cola"]!;
  const plantillaLabel = ETIQUETA_PLANTILLA[correo.plantilla] ?? correo.plantilla;

  return (
    <tr className="border-b border-border hover:bg-muted/30">
      <td className="px-4 py-3 text-muted-foreground" title={formatDateTime(correo.fecha)}>
        {formatRelative(correo.fecha)}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium text-foreground">{correo.destinatario}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{plantillaLabel}</td>
      <td className="px-4 py-3 text-foreground">{correo.asunto || "—"}</td>
      <td className="px-4 py-3">
        <BadgeEstado
          estado={correo.estado}
          etiqueta={estado.etiqueta}
          tono={estado.tono}
          icono={estado.icono}
        />
      </td>
      <td className="px-4 py-3 text-xs text-muted-foreground">
        {correo.error ? (
          <span className="text-destructive">{correo.error}</span>
        ) : correo.proveedor_msg_id ? (
          <span className="font-mono">{correo.proveedor_msg_id}</span>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3">
        {correo.reserva_id ? (
          <Link
            to="/admin/reservas/$id"
            params={{ id: correo.reserva_id }}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            Ver
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  );
}

const NIVEL_LOG: Record<string, { etiqueta: string; tono: TonoEstado; icono: LucideIcon }> = {
  error: { etiqueta: "Error", tono: "peligro", icono: XCircle },
  warn: { etiqueta: "Warning", tono: "aviso", icono: AlertTriangle },
};

function FilaLog({ log }: { log: AppLog }) {
  const nivel = NIVEL_LOG[log.nivel] ?? NIVEL_LOG["warn"]!;

  return (
    <tr className="border-b border-border hover:bg-muted/30">
      <td className="px-4 py-3 text-muted-foreground" title={formatDateTime(log.fecha)}>
        {formatRelative(log.fecha)}
      </td>
      <td className="px-4 py-3">
        <BadgeEstado
          estado={log.nivel}
          etiqueta={nivel.etiqueta}
          tono={nivel.tono}
          icono={nivel.icono}
        />
      </td>
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
        {log.status_code ?? "—"}
      </td>
      <td className="px-4 py-3 font-mono text-xs text-foreground">{log.codigo ?? "—"}</td>
      <td className="px-4 py-3">
        <span className="font-mono text-xs text-muted-foreground">
          {log.metodo ? `${log.metodo} ` : ""}
          {log.ruta ?? "—"}
        </span>
      </td>
      <td className="max-w-md px-4 py-3">
        <p className="truncate text-foreground" title={log.mensaje}>
          {log.mensaje}
        </p>
        {log.stack ? (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
              stack
            </summary>
            <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-4 text-muted-foreground">
              {log.stack}
            </pre>
          </details>
        ) : null}
      </td>
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{log.request_id ?? "—"}</td>
    </tr>
  );
}
