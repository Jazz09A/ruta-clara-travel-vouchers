import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import { Calendar, Users, AlertTriangle, Filter, Search, ChevronDown } from "lucide-react";
import { BadgeEstado } from "@/components/admin/BadgeEstado";
import { AdminShell } from "@/components/admin/AdminShell";
import { EmptyState } from "@/components/admin/EmptyState";
import { SheetBottom } from "@/components/admin/SheetBottom";
import { Campo } from "@/components/admin/Campo";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatDate, formatTime } from "@/lib/format";
import { MARCA } from "@/lib/brand";
import type { SalidaAdmin } from "@/lib/domain/api";

export const Route = createFileRoute("/admin/salidas/")({
  head: () => ({
    meta: [
      { title: "Salidas · Panel" },
      { name: "description", content: "Calendario de fechas de salida de los tours." },
    ],
  }),
  component: Salidas,
});

type Salida = SalidaAdmin;

const MESES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const ESTADOS_SALIDA = ["borrador", "publicada", "cerrada", "cancelada"];

function Salidas() {
  const [vista, setVista] = useState<"lista" | "calendario">("lista");
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [tourSeleccionado, setTourSeleccionado] = useState("");
  const [estadoSeleccionado, setEstadoSeleccionado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [pasadasAbiertas, setPasadasAbiertas] = useState(false);

  const busquedaDebounced = useDeferredValue(busqueda);
  const hoy = new Date().toISOString().slice(0, 10);
  const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const { data: tours } = useQuery({
    queryKey: ["admin", "tours", "catalogo"],
    queryFn: () => api.admin.tours({ limite: 200 }),
    staleTime: 60_000,
  });
  const listaTours = tours?.items ?? [];

  const filtrosBase = {
    tour_id: tourSeleccionado || undefined,
    estado: estadoSeleccionado || undefined,
    busqueda: busquedaDebounced.trim() || undefined,
  };

  const {
    data: activasData,
    isPending,
    isError,
    hasNextPage: hayMasActivas,
    fetchNextPage: cargarMasActivas,
    isFetchingNextPage: cargandoMasActivas,
  } = useInfiniteQuery({
    queryKey: ["admin", "salidas", "activas", filtrosBase],
    queryFn: ({ pageParam }) =>
      api.admin.salidas({ ...filtrosBase, desde: hoy, orden: "asc", cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (ultimaPagina) => ultimaPagina.next_cursor ?? undefined,
  });

  const {
    data: pasadasData,
    hasNextPage: hayMasPasadas,
    fetchNextPage: cargarMasPasadas,
    isFetchingNextPage: cargandoMasPasadas,
  } = useInfiniteQuery({
    queryKey: ["admin", "salidas", "pasadas", filtrosBase],
    queryFn: ({ pageParam }) =>
      api.admin.salidas({
        ...filtrosBase,
        hasta: ayer,
        orden: "desc",
        limite: 10,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (ultimaPagina) => ultimaPagina.next_cursor ?? undefined,
  });

  const activas = useMemo(() => (activasData?.pages ?? []).flatMap((p) => p.items), [activasData]);
  const pasadas = useMemo(() => (pasadasData?.pages ?? []).flatMap((p) => p.items), [pasadasData]);
  const totalPasadas = pasadasData?.pages[0]?.total ?? 0;

  // Agrupar por mes para vista lista
  const porMes = activas.reduce(
    (acc, salida) => {
      const mesIdx = Number(salida.fecha.slice(5, 7)) - 1;
      const mes = MESES[mesIdx] ?? salida.fecha.slice(0, 7);
      if (!acc[mes]) acc[mes] = [];
      acc[mes].push(salida);
      return acc;
    },
    {} as Record<string, Salida[]>,
  );

  const estados = ESTADOS_SALIDA;

  const porMesPasadas = pasadas.reduce(
    (acc, salida) => {
      const mesIdx = Number(salida.fecha.slice(5, 7)) - 1;
      const mes = MESES[mesIdx] ?? salida.fecha.slice(0, 7);
      if (!acc[mes]) acc[mes] = [];
      acc[mes].push(salida);
      return acc;
    },
    {} as Record<string, Salida[]>,
  );

  return (
    <AdminShell
      titulo="Salidas"
      breadcrumb={[{ label: "Panel", to: "/admin" }, { label: "Salidas" }]}
      acciones={
        <button
          onClick={() => setFiltrosAbiertos(true)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-input bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          <Filter className="h-4 w-4" aria-hidden="true" />
          Filtros
        </button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Toggle de vista */}
        <div className="flex items-center gap-1 rounded-xl border border-input bg-card p-1 w-fit">
          <button
            onClick={() => setVista("lista")}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              vista === "lista" ? "bg-secondary text-secondary-foreground" : "text-muted-foreground"
            }`}
          >
            Lista
          </button>
          <button
            onClick={() => setVista("calendario")}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              vista === "calendario"
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground"
            }`}
          >
            Calendario
          </button>
        </div>

        {/* Barra de búsqueda */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por nombre de tour..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {isPending ? (
          <div className="space-y-6" aria-hidden="true">
            {["Enero", "Febrero"].map((mes) => (
              <div key={mes}>
                <Skeleton className="mb-3 h-6 w-20" />
                <div className="space-y-3">
                  {Array.from({ length: 2 }, (_, i) => (
                    <div key={i} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 space-y-2">
                          <Skeleton className="h-4 w-28" />
                          <Skeleton className="h-4 w-44" />
                          <Skeleton className="h-3 w-32" />
                        </div>
                        <Skeleton className="h-6 w-16 rounded-full" />
                      </div>
                      <Skeleton className="mt-3 h-2 w-full rounded-full" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            titulo="No pudimos cargar las salidas"
            descripcion="Revisa tu conexión e inténtalo de nuevo."
          />
        ) : vista === "lista" ? (
          <ListaSalidas porMes={porMes} />
        ) : (
          <CalendarioSalidas salidas={activas} />
        )}

        {!isPending && !isError && hayMasActivas && (
          <div className="flex justify-center">
            <button
              onClick={() => cargarMasActivas()}
              disabled={cargandoMasActivas}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-input bg-background px-6 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            >
              {cargandoMasActivas ? "Cargando..." : "Cargar más salidas"}
            </button>
          </div>
        )}

        {/* Salidas ya pasadas: apartadas para consulta histórica */}
        {!isPending && !isError && totalPasadas > 0 && (
          <div className="rounded-2xl border border-border bg-card">
            <button
              onClick={() => setPasadasAbiertas((v) => !v)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              aria-expanded={pasadasAbiertas}
            >
              <span className="text-sm font-semibold text-foreground">
                Salidas pasadas ({totalPasadas})
              </span>
              <ChevronDown
                className={`h-4 w-4 text-muted-foreground transition-transform ${pasadasAbiertas ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
            {pasadasAbiertas && (
              <div className="border-t border-border px-4 py-4">
                {vista === "lista" ? (
                  <ListaSalidas porMes={porMesPasadas} />
                ) : (
                  <CalendarioSalidas salidas={pasadas} />
                )}
                {hayMasPasadas && (
                  <div className="mt-4 flex justify-center">
                    <button
                      onClick={() => cargarMasPasadas()}
                      disabled={cargandoMasPasadas}
                      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-input bg-background px-6 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                    >
                      {cargandoMasPasadas ? "Cargando..." : "Cargar más"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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
              label="Tour"
              type="select"
              value={tourSeleccionado}
              onChange={(e) => setTourSeleccionado(e.target.value)}
            >
              <option value="">Todos los tours</option>
              {listaTours.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </Campo>
            <Campo
              label="Estado"
              type="select"
              value={estadoSeleccionado}
              onChange={(e) => setEstadoSeleccionado(e.target.value)}
            >
              <option value="">Todos los estados</option>
              {estados.map((e) => (
                <option key={e} value={e}>
                  {e}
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
    </AdminShell>
  );
}

function ListaSalidas({ porMes }: { porMes: Record<string, Salida[]> }) {
  if (Object.keys(porMes).length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center">
        <p className="text-sm text-muted-foreground">No hay salidas con los filtros actuales.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {Object.entries(porMes).map(([mes, salidas]) => (
        <div key={mes}>
          <h2 className="mb-3 text-lg font-bold text-foreground">{mes}</h2>
          <div className="space-y-3">
            {salidas.map((salida) => (
              <TarjetaSalida key={salida.fecha_tour_id} salida={salida} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TarjetaSalida({ salida }: { salida: Salida }) {
  const ocupacion = salida.vendidos + salida.retenidos;
  const porcentaje = salida.total > 0 ? (ocupacion / salida.total) * 100 : 0;
  const alerta = salida.alertas[0];

  return (
    <Link
      to="/admin/salidas/$id"
      params={{ id: salida.fecha_tour_id }}
      className="block rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-accent/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-foreground">{formatDate(salida.fecha)}</span>
            {alerta && (
              <span className="flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {alerta}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-semibold text-foreground">{salida.tour}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{formatTime(salida.hora)}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <BadgeEstado estado={salida.estado} />
          <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Users className="h-4 w-4" aria-hidden="true" />
            {ocupacion}/{salida.total}
          </div>
        </div>
      </div>

      {/* Barra de ocupación */}
      <div className="mt-3 h-2 rounded-full bg-muted">
        <div
          className={`h-full rounded-full ${
            porcentaje >= 100 ? "bg-destructive" : porcentaje >= 80 ? "bg-warning" : "bg-success"
          }`}
          style={{ width: `${Math.min(porcentaje, 100)}%` }}
        />
      </div>
    </Link>
  );
}

function CalendarioSalidas({ salidas }: { salidas: Salida[] }) {
  // Vista simplificada de calendario (grid de días)
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {salidas.map((salida) => (
        <TarjetaSalida key={salida.fecha_tour_id} salida={salida} />
      ))}
    </div>
  );
}
