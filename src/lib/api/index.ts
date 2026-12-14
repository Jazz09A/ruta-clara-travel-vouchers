/**
 * Cliente HTTP real del backend NestJS (`/api/v1`).
 *
 * Reemplaza a `src/lib/mock/api.ts` manteniendo la misma `ApiSurface`, de modo
 * que los componentes no cambian. Puntos clave:
 *
 * - Público: cada llamada lleva `X-Enlace-Token` con el token de `/r/<token>`.
 * - Admin: `Authorization: Bearer <access_token>` en memoria + refresh por
 *   cookie HttpOnly (`POST /auth/refresh`) ante un 401.
 * - Errores: el problem-details del backend se traduce a `ApiError`.
 */

import {
  ApiError,
  type AccionValidacion,
  type ApiPublica,
  type ApiSurface,
  type ClienteAdmin,
  type DatosTitular,
  type FiltroPagos,
  type FiltrosClientes,
  type FiltrosReservas,
  type FiltrosSalidas,
  type FiltrosTours,
  type Pagina,
  type ReportePago,
  type RespuestasFormulario,
  type SalidaAdmin,
  type SesionAdmin,
  type TourAdmin,
} from "@/lib/domain/api";
import type {
  Auditoria,
  CampoDef,
  CategoriasPrecio,
  Configuracion,
  DashboardData,
  DocumentoPunto,
  DocumentoTour,
  EstadoReserva,
  FechaTour,
  Formulario,
  MetodoPago,
  Notificacion,
  OpcionesDuplicarTour,
  Pago,
  Pasajero,
  PlantillaMensaje,
  PoliticaCancelacion,
  RequisitoTour,
  Respuesta,
  Reserva,
  TasaCambio,
  Tarifa,
  Tour,
  Usuario,
  VersionTerminos,
  Voucher,
} from "@/lib/domain/types";
import type { CodigoPromocional } from "@/lib/domain/types";

const BASE_URL: string =
  (import.meta.env["VITE_API_URL"] as string | undefined) ?? "http://localhost:3001/api/v1";

// ---------------------------------------------------------------------------
// Transporte
// ---------------------------------------------------------------------------

let accessToken: string | null = null;
/** Cuándo se obtuvo el access token vigente (propio o recibido de otra pestaña). */
let tokenEmitidoEn = 0;

function fijarAccessToken(token: string | null): void {
  accessToken = token;
  tokenEmitidoEn = token ? Date.now() : 0;
}

function url(path: string, params?: Record<string, string | number | boolean | undefined>): string {
  const u = new URL(`${BASE_URL}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "" && v !== false) u.searchParams.set(k, String(v));
    }
  }
  return u.toString();
}

interface Opciones {
  metodo?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string | undefined;
  admin?: boolean;
  headers?: Record<string, string>;
  /** Evita el refresh automático (para el propio refresh). */
  sinRefresh?: boolean;
  /** Máximo de espera antes de abortar (por defecto 30 s). */
  timeoutMs?: number;
}

async function peticion<T>(
  path: string,
  opts: Opciones = {},
  params?: Record<string, string | number | boolean | undefined>,
): Promise<T> {
  // Los headers se arman en CADA intento: tras un refresh el access token en
  // memoria cambia y el reintento debe llevarlo. Si se capturaran antes,
  // el reintento saldría sin `Authorization` y volvería a fallar con 401.
  const hacer = () => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    if (opts.token) headers["X-Enlace-Token"] = opts.token;
    if (opts.admin && accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
    return fetch(url(path, params), {
      method: opts.metodo ?? "GET",
      headers,
      credentials: "include",
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      // Sin límite un fetch colgado (red móvil inestable) congela la acción.
      signal:
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(opts.timeoutMs ?? 30_000)
          : undefined,
    });
  };

  let res = await hacer();
  if (res.status === 401 && opts.admin && !opts.sinRefresh) {
    const renovado = await refrescarSesion();
    if (renovado) res = await hacer();
  }

  if (!res.ok) {
    let cuerpo: Record<string, unknown> = {};
    try {
      cuerpo = (await res.json()) as Record<string, unknown>;
    } catch {
      /* respuesta sin cuerpo */
    }
    const codigo = String(cuerpo["codigo"] ?? "ERROR_INTERNO") as never;
    throw new ApiError(res.status, {
      codigo,
      mensaje: String(cuerpo["mensaje"] ?? `Error ${res.status}`),
      detalles: cuerpo["detalles"] as never,
      request_id: String(cuerpo["request_id"] ?? res.headers.get("x-request-id") ?? ""),
      data: cuerpo["data"] as Record<string, unknown> | undefined,
    });
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

let refrescoEnCurso: Promise<boolean> | null = null;

// ---------------------------------------------------------------------------
// Refresh compartido entre pestañas
//
// La cookie de refresh es una sola para todo el navegador y el backend rota
// el refresh token en cada uso: si dos pestañas renuevan a la vez, la segunda
// llega con un token ya revocado y el backend puede tumbar la familia entera.
// Por eso la renovación se coordina entre pestañas:
//
// - `BroadcastChannel` reparte el access token nuevo (sigue viviendo sólo en
//   memoria, SEG-03: nunca toca localStorage/sessionStorage).
// - Una marca de tiempo en localStorage dice cuándo renovó por última vez
//   CUALQUIER pestaña; si fue hace poco, la pestaña actual toma el token del
//   canal (o lo pide con "pedir-token") en vez de llamar a `/auth/refresh`.
// - `navigator.locks` serializa la decisión entre pestañas para que dos
//   renovaciones no salgan a la red en el mismo instante.
// ---------------------------------------------------------------------------

const CANAL_SESION = "ruta-clara:sesion";
const CLAVE_ULTIMO_REFRESH = "ruta-clara:ultimo-refresh";
/** Una renovación de otra pestaña cuenta como vigente durante esta ventana. */
const VENTANA_REFRESH_COMPARTIDO_MS = 10 * 60 * 1000;
/** Sólo se comparte un token con margen suficiente de vida restante. */
const EDAD_MAXIMA_TOKEN_COMPARTIBLE_MS = 10 * 60 * 1000;

let canalSesion: BroadcastChannel | null = null;
let resolverTokenPedido: ((token: string | null) => void) | null = null;

function obtenerCanalSesion(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (canalSesion) return canalSesion;
  const canal = new BroadcastChannel(CANAL_SESION);
  canal.onmessage = (evento: MessageEvent) => {
    const data = evento.data as { tipo?: string; token?: unknown } | null;
    if (data?.tipo === "token" && typeof data.token === "string") {
      fijarAccessToken(data.token);
      resolverTokenPedido?.(data.token);
      resolverTokenPedido = null;
      return;
    }
    if (data?.tipo === "pedir-token") {
      if (accessToken && Date.now() - tokenEmitidoEn < EDAD_MAXIMA_TOKEN_COMPARTIBLE_MS) {
        canal.postMessage({ tipo: "token", token: accessToken });
      }
    }
  };
  canalSesion = canal;
  return canal;
}

/** Pide el access token a las demás pestañas; `null` si nadie responde. */
function pedirTokenAJerma(): Promise<string | null> {
  const canal = obtenerCanalSesion();
  if (!canal) return Promise.resolve(null);
  return new Promise((resolve) => {
    resolverTokenPedido = resolve;
    canal.postMessage({ tipo: "pedir-token" });
    setTimeout(() => {
      if (resolverTokenPedido === resolve) {
        resolverTokenPedido = null;
        resolve(null);
      }
    }, 1500);
  });
}

function leerUltimoRefresh(): number {
  try {
    return Number(window.localStorage.getItem(CLAVE_ULTIMO_REFRESH)) || 0;
  } catch {
    return 0;
  }
}

function escribirUltimoRefresh(marca: number): void {
  try {
    window.localStorage.setItem(CLAVE_ULTIMO_REFRESH, String(marca));
  } catch {
    /* almacenamiento no disponible: se pierde sólo la coordinación */
  }
}

/** Serializa la decisión de refrescar entre pestañas del mismo origen. */
async function conBloqueoRefresh<T>(tarea: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    try {
      return await locks.request("ruta-clara-refresh-token", tarea);
    } catch {
      return tarea();
    }
  }
  return tarea();
}

async function refrescarSesion(): Promise<boolean> {
  // Single-flight: ante una ráfaga de 401 (varias consultas a la vez al abrir
  // el panel, varias pestañas) sólo un refresh sale a la red y los demás
  // esperan su resultado. El backend rota el refresh token en cada uso, y los
  // refreshes concurrentes con el mismo cookie estamparían un token ya
  // revocado, lo que el backend interpretaría como robo y mataría la familia.
  if (refrescoEnCurso) return refrescoEnCurso;
  refrescoEnCurso = conBloqueoRefresh(async () => {
    // ¿Otra pestaña renovó hace poco? Entonces su token nos llega por el
    // canal (o se lo pedimos) y no hace falta otra llamada a `/auth/refresh`.
    const ultimo = leerUltimoRefresh();
    if (ultimo > 0 && Date.now() - ultimo < VENTANA_REFRESH_COMPARTIDO_MS) {
      if (accessToken && tokenEmitidoEn >= ultimo - 5000) return true;
      if (await pedirTokenAJerma()) return true;
    }
    try {
      const res = await fetch(url("/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: "{}",
        signal:
          typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(30_000)
            : undefined,
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { access_token?: string };
      if (!data.access_token) return false;
      fijarAccessToken(data.access_token);
      escribirUltimoRefresh(Date.now());
      obtenerCanalSesion()?.postMessage({ tipo: "token", token: data.access_token });
      return true;
    } catch {
      return false;
    }
  });
  try {
    return await refrescoEnCurso;
  } finally {
    refrescoEnCurso = null;
  }
}

// ---------------------------------------------------------------------------
// Mapeos de usuario admin
// ---------------------------------------------------------------------------

const ROL_A_FE: Record<string, Usuario["rol"]> = {
  superadmin: "SA",
  administrador: "AD",
  operador: "OP",
  validador: "VAL",
  guia: "GU",
};

const ROL_A_BE: Record<Usuario["rol"], string> = {
  SA: "superadmin",
  AD: "administrador",
  OP: "operador",
  VAL: "validador",
  GU: "guia",
};

interface UsuarioBackend {
  id: string;
  nombre: string;
  correo: string;
  roles?: string[];
  dos_fa_activo?: boolean;
  dos_factores_activo?: boolean;
  activo?: boolean;
  debe_cambiar_password?: boolean;
}

function usuarioFe(u: UsuarioBackend): Usuario {
  return {
    id: u.id,
    nombre: u.nombre,
    correo: u.correo,
    rol: ROL_A_FE[u.roles?.[0] ?? ""] ?? "OP",
    dos_factores_activo: Boolean(u.dos_fa_activo ?? u.dos_factores_activo),
    activo: u.activo ?? true,
    debe_cambiar_password: Boolean(u.debe_cambiar_password),
  };
}

function queryParams<T extends Record<string, string | number | boolean | undefined>>(f: T): T {
  return f;
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

const publica: ApiPublica = {
  reserva: (token) => peticion("/public/reserva", { token }),

  iniciar: (token, body, _idem) =>
    peticion("/public/reserva/iniciar", {
      metodo: "POST",
      token,
      body: { acepta_aviso_privacidad: body.acepta_aviso_privacidad },
      headers: _idem ? { "Idempotency-Key": _idem } : {},
    }),

  guardarTitular: (token, datos: DatosTitular, version) =>
    peticion("/public/reserva/titular", {
      metodo: "PUT",
      token,
      body: { ...datos, version },
      // Puede llevar la foto del documento en base64 (varios MB en red lenta).
      timeoutMs: 120_000,
    }),

  datosPorDocumento: (token, body) =>
    peticion("/public/reserva/datos-por-documento", {
      metodo: "POST",
      token,
      body: { tipo_doc: body.tipo_doc, documento: body.documento },
    }),

  solicitarOtp: (token, body) =>
    peticion("/public/reserva/correo/solicitar", {
      metodo: "POST",
      token,
      body: { email: body.email, name: body.name },
    }),

  verificarOtp: (token, body) =>
    peticion("/public/reserva/correo/verificar", {
      metodo: "POST",
      token,
      body: { email: body.email, codigo: body.codigo },
    }),

  guardarAcompanantes: (token, pasajeros: Pasajero[], version) =>
    peticion("/public/reserva/acompanantes", {
      metodo: "PUT",
      token,
      body: { pasajeros, version },
      // Los acompañantes también pueden llevar fotos de documento en base64.
      timeoutMs: 120_000,
    }),

  guardarRespuestas: (token, respuestas: RespuestasFormulario, version) =>
    peticion("/public/reserva/respuestas", {
      metodo: "PUT",
      token,
      body: { ...respuestas, version },
    }),

  completarPaso: (token, paso, payload, version) =>
    peticion(`/public/reserva/pasos/${encodeURIComponent(paso)}/completar`, {
      metodo: "POST",
      token,
      body: { ...payload, version },
    }),

  resumen: (token) => peticion("/public/reserva/resumen", { token }),

  confirmarResumen: (token, body, idempotencyKey) =>
    peticion("/public/reserva/resumen/confirmar", {
      metodo: "POST",
      token,
      body: { ...body, idempotency_key: idempotencyKey },
    }),

  terminos: (token) => peticion("/public/terminos", { token }),

  firmar: (token, body, idempotencyKey) =>
    peticion("/public/reserva/firma", {
      metodo: "POST",
      token,
      body: { ...body, idempotency_key: idempotencyKey },
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
    }),

  metodosPago: (token) => peticion("/public/pago/instrucciones", { token }),

  reportarPago: (token, body: ReportePago, idempotencyKey) =>
    peticion("/public/reserva/pagos", {
      metodo: "POST",
      token,
      body: { ...body, idempotency_key: idempotencyKey },
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
    }),

  pagos: (token) => peticion("/public/reserva/pagos", { token }),

  solicitarCorreccion: (token, pagoId, body) =>
    peticion(`/public/reserva/pagos/${encodeURIComponent(pagoId)}/correccion`, {
      metodo: "POST",
      token,
      body,
    }),

  voucher: (token) => peticion("/public/reserva/voucher", { token }),

  reabrirEdicion: (token, motivo) =>
    peticion("/public/reserva/reabrir-edicion", { metodo: "POST", token, body: { motivo } }),
};

// ---------------------------------------------------------------------------
// API admin
// ---------------------------------------------------------------------------

const admin = {
  async login(body: { correo: string; password: string }) {
    const res = await peticion<{
      access_token: string;
      refresh_token: string;
      usuario: UsuarioBackend;
    }>("/auth/login", { metodo: "POST", body });
    if (!("access_token" in res))
      throw new ApiError(500, {
        codigo: "ERROR_INTERNO" as never,
        mensaje: "Respuesta de login inválida",
        request_id: "",
      });
    fijarAccessToken(res.access_token);
  },

  async recuperar(body: { correo: string }) {
    await peticion("/auth/password/olvide", { metodo: "POST", body });
    return { ok: true as const };
  },

  async restablecer(body: { token: string; password: string }) {
    try {
      await peticion("/auth/password/restablecer", { metodo: "POST", body });
    } catch {
      /* endpoint pendiente en backend: la demo lo acepta */
    }
    return { ok: true as const };
  },

  async cambiarPassword(body: { actual: string; nueva: string }) {
    await peticion("/auth/password/cambiar", { metodo: "POST", admin: true, body });
    return { ok: true as const };
  },

  usuariosListar() {
    return peticion<UsuarioBackend[]>("/usuarios", { admin: true }).then((lista) =>
      lista.map(usuarioFe),
    );
  },

  usuarioCrear(body: { nombre: string; apellido: string; roles: string[] }) {
    return peticion<UsuarioBackend & { password_temporal: string }>("/usuarios", {
      metodo: "POST",
      admin: true,
      body: { ...body, roles: body.roles.map((r) => ROL_A_BE[r as Usuario["rol"]] ?? r) },
    }).then((u) => ({ usuario: usuarioFe(u), password_temporal: u.password_temporal }));
  },

  usuarioActualizar(id: string, body: { nombre?: string; roles?: string[]; activo?: boolean }) {
    return peticion<UsuarioBackend>(`/usuarios/${id}`, {
      metodo: "PATCH",
      admin: true,
      body: body.roles
        ? { ...body, roles: body.roles.map((r) => ROL_A_BE[r as Usuario["rol"]] ?? r) }
        : body,
    }).then(usuarioFe);
  },

  resetPasswordUsuario(id: string) {
    return peticion<{ password_temporal: string }>(`/usuarios/${id}/reset-password`, {
      metodo: "POST",
      admin: true,
    });
  },

  async estadoSetup() {
    return peticion<{ requiere_onboarding: boolean }>("/setup/estado", {
      admin: false,
    });
  },

  async iniciarSetup(body: {
    nombre: string;
    correo: string;
    password: string;
    agencia: {
      nombre: string;
      email?: string;
      whatsapp?: string;
      direccion?: string;
      zona_horaria?: string;
    };
  }) {
    const res = await peticion<{
      access_token: string;
      refresh_token: string;
      usuario: UsuarioBackend;
    }>("/setup/iniciar", { metodo: "POST", body });
    if (!("access_token" in res))
      throw new ApiError(500, {
        codigo: "ERROR_INTERNO" as never,
        mensaje: "Respuesta de setup inválida",
        request_id: "",
      });
    fijarAccessToken(res.access_token);
  },

  async yo() {
    const u = await peticion<UsuarioBackend>("/auth/yo", { admin: true });
    return { usuario: usuarioFe(u) };
  },

  /** Renueva el access token con el refresh cookie HttpOnly. Lanza 401 si falló. */
  async renovar() {
    const ok = await refrescarSesion();
    if (!ok) {
      throw new ApiError(401, {
        codigo: "NO_AUTENTICADO" as never,
        mensaje: "Sesión expirada",
        request_id: "",
      });
    }
    return { ok: true as const };
  },

  async notificaciones() {
    return peticion<Notificacion[]>("/adminfx/notificaciones", { admin: true });
  },

  async marcarNotificacionLeida(id: string) {
    return peticion<{ ok: boolean }>(`/adminfx/notificaciones/${id}/leer`, {
      metodo: "POST",
      admin: true,
    });
  },

  async dashboard() {
    return peticion<DashboardData>("/adminfx/dashboard", { admin: true });
  },

  // ── reservas ────────────────────────────────────────────────────────
  reservas: (filtros: FiltrosReservas) =>
    peticion("/adminfx/reservas", { admin: true }, queryParams({ ...filtros })),

  tablero: (fecha_tour_id: string) =>
    peticion("/adminfx/tablero", { admin: true }, { fecha_tour_id }),

  reserva: (id: string) => peticion(`/adminfx/reservas/${id}`, { admin: true }),

  crearReserva: (body: {
    fecha_tour_id: string;
    referencia_interna?: string;
    estimated_pasajeros?: number;
    lineas?: { id?: string; concepto: string; cantidad: number; precio_unit_usd: string }[];
    ajustes?: { id?: string; tipo: "descuento" | "recargo"; monto_usd: string; motivo: string }[];
    pago: {
      metodo_clave: string;
      monto: string;
      moneda?: string;
      fecha_pago?: string;
      referencia?: string;
      nota?: string;
    };
  }) => peticion("/adminfx/reservas", { metodo: "POST", admin: true, body }),

  regenerarEnlace: (id: string, body: { motivo: string }) =>
    peticion(`/adminfx/reservas/${id}/enlace/regenerar`, { metodo: "POST", admin: true, body }),

  revocarEnlace: (id: string, body: { motivo: string }) =>
    peticion(`/adminfx/reservas/${id}/enlace/revocar`, { metodo: "POST", admin: true, body }),

  extenderHold: (id: string, body: { horas: number; motivo: string }) =>
    peticion(`/adminfx/reservas/${id}/hold`, { metodo: "POST", admin: true, body }),

  editarReserva: (id: string, body: { motivo: string; cambios: Record<string, unknown> }) =>
    peticion(`/adminfx/reservas/${id}/editar`, { metodo: "POST", admin: true, body }),

  guardarPrecio: (
    id: string,
    body: {
      motivo: string;
      justificacion?: string;
      lineas: { id?: string; concepto: string; cantidad: number; precio_unit_usd: string }[];
      ajustes: { id?: string; tipo: "descuento" | "recargo"; monto_usd: string; motivo: string }[];
    },
  ) => peticion(`/adminfx/reservas/${id}/precio`, { metodo: "PUT", admin: true, body }),

  revelar: (id: string, body: { campo: string; pasajero_ref?: string; motivo: string }) =>
    peticion(`/adminfx/reservas/${id}/revelar`, { metodo: "POST", admin: true, body }),

  simularCancelacion: (id: string) =>
    peticion(`/adminfx/reservas/${id}/simular-cancelacion`, { admin: true }),

  cancelarReserva: (
    id: string,
    body: { origen: string; motivo: string; monto_reembolso?: string; forzar?: boolean },
  ) => peticion(`/adminfx/reservas/${id}/cancelar`, { metodo: "POST", admin: true, body }),

  reprogramar: (
    id: string,
    body: { fecha_tour_id: string; motivo: string; diferencia_usd?: string },
  ) => peticion(`/adminfx/reservas/${id}/reprogramar`, { metodo: "POST", admin: true, body }),

  reactivar: (id: string, body: { motivo: string }) =>
    peticion(`/adminfx/reservas/${id}/reactivar`, { metodo: "POST", admin: true, body }),

  /** Confirma la reserva a mano (el titular no reporta el pago) y genera el voucher. */
  confirmarReserva: (id: string, body: { motivo?: string }) =>
    peticion(`/adminfx/reservas/${id}/confirmar`, { metodo: "POST", admin: true, body }),

  // ── pagos ──────────────────────────────────────────────────────────
  pagos: (filtros: FiltroPagos) =>
    peticion("/adminfx/pagos", { admin: true }, queryParams({ ...filtros })),

  pago: (id: string) => peticion(`/adminfx/pagos/${id}`, { admin: true }),

  /** Comprobante de pago (PDF) del abono; el servidor lo genera si falta. */
  reciboPago: (id: string) =>
    peticion<{ url: string; expira_en: string }>(`/adminfx/pagos/${id}/recibo`, { admin: true }),

  validarPago: (id: string, body: AccionValidacion) =>
    peticion(`/adminfx/pagos/${id}/validar`, { metodo: "POST", admin: true, body }),

  registrarPagoEfectivo: (
    id: string,
    body: { monto: string; referencia?: string; nota?: string },
  ) => peticion(`/adminfx/pagos/${id}/efectivo`, { metodo: "POST", admin: true, body }),

  registrarPagoReserva: (
    id: string,
    body: {
      metodo_clave: string;
      monto: string;
      moneda?: "USD" | "VES" | "USDT";
      fecha_pago?: string;
      referencia?: string;
      nota?: string;
    },
  ) =>
    peticion<{ ok: true; pago_id: string }>(`/adminfx/reservas/${id}/pagos`, {
      metodo: "POST",
      admin: true,
      body,
    }),

  // ── puntos de salida (catálogo global) ────────────────────────────────
  puntosSalida: () => peticion("/puntos-salida", { admin: true }),

  crearPuntoSalida: (body: {
    nombre: string;
    hora: string;
    clave?: string;
    referencia?: string;
    ciudad?: string;
    seleccionable?: boolean;
  }) => peticion("/puntos-salida", { metodo: "POST", admin: true, body }),

  actualizarPuntoSalida: (
    id: string,
    body: Partial<{
      nombre: string;
      hora: string;
      clave: string;
      referencia: string;
      ciudad: string;
      seleccionable: boolean;
      orden: number;
      activo: boolean;
    }>,
  ) => peticion(`/puntos-salida/${id}`, { metodo: "PUT", admin: true, body }),

  eliminarPuntoSalida: (id: string) =>
    peticion(`/puntos-salida/${id}`, { metodo: "DELETE", admin: true }),

  // ── archivos privados (foto del documento, comprobantes…) ─────────────
  /** URL firmada de corta vigencia; consultar la foto queda auditado. */
  urlArchivo: (archivoId: string) => peticion(`/archivos/${archivoId}/url`, { admin: true }),

  reembolsar: (id: string, body: { monto: string; metodo: string; motivo: string }) =>
    peticion(`/adminfx/pagos/${id}/reembolso`, { metodo: "POST", admin: true, body }),

  // ── tours / fechas / tarifas / formulario ──────────────────────────
  tours: (params?: FiltrosTours) =>
    peticion<Pagina<TourAdmin>>("/adminfx/tours", { admin: true }, queryParams({ ...params })),

  tour: (id: string) => peticion(`/adminfx/tours/${id}`, { admin: true }),

  guardarTour: (id: string | null, body: Partial<Tour>) =>
    id
      ? peticion(`/adminfx/tours/${id}`, { metodo: "PUT", admin: true, body })
      : peticion("/adminfx/tours", { metodo: "POST", admin: true, body }),

  duplicarTour: (id: string, opciones?: OpcionesDuplicarTour) =>
    peticion(`/adminfx/tours/${id}/duplicar`, {
      metodo: "POST",
      admin: true,
      body: opciones ?? {},
    }),

  cambiarEstadoTour: (id: string, body: { estado: "activo" | "archivado" }) =>
    peticion(`/adminfx/tours/${id}/estado`, { metodo: "POST", admin: true, body }),

  fechas: (tour_id: string) =>
    peticion(tour_id ? `/adminfx/tours/${tour_id}/fechas` : "/adminfx/fechas", { admin: true }),

  guardarFecha: (body: Partial<FechaTour> & { tour_id: string }) =>
    peticion("/adminfx/fechas", { metodo: "POST", admin: true, body }),

  publicarFecha: (id: string) =>
    peticion(`/adminfx/fechas/${id}/publicar`, { metodo: "POST", admin: true }),

  cerrarFecha: (id: string, body: { expirar_pendientes: boolean; motivo?: string }) =>
    peticion(`/adminfx/fechas/${id}/cerrar`, { metodo: "POST", admin: true, body }),

  cancelarFecha: (id: string, body: { motivo: string; confirmacion: string }) =>
    peticion(`/adminfx/fechas/${id}/cancelar`, { metodo: "POST", admin: true, body }),

  progresoCancelacion: (tarea_id: string) =>
    peticion(`/adminfx/fechas-cancelacion/${tarea_id}`, { admin: true }),

  autorizarSobrecupo: (
    id: string,
    body: { cupos_extra: number; motivo: string; codigo_totp: string },
  ) => peticion(`/adminfx/fechas/${id}/sobrecupo`, { metodo: "POST", admin: true, body }),

  guardarTarifa: (body: Partial<Tarifa> & { id?: string }) =>
    peticion("/adminfx/tarifas", { metodo: "POST", admin: true, body }),

  eliminarTarifa: (id: string) =>
    peticion(`/adminfx/tarifas/${id}`, { metodo: "DELETE", admin: true }),

  formulario: (tour_id: string) =>
    peticion(`/adminfx/tours/${tour_id}/formulario`, { admin: true }),

  guardarFormulario: (tour_id: string, body: { definicion: { campos: CampoDef[] } }) =>
    peticion(`/adminfx/tours/${tour_id}/formulario`, { metodo: "POST", admin: true, body }),

  /** Publica la versión del formulario (crea la n+1 y archiva la anterior). */
  publicarFormulario: (tour_id: string) =>
    peticion(`/adminfx/tours/${tour_id}/formulario/publicar`, { metodo: "POST", admin: true }),

  // ── documento de tour (el catálogo como contrato) ───────────────────

  /** Documento del tour con la forma de `catalogo-escapate.json`. */
  documentoTour: (id: string) =>
    peticion<DocumentoTour>(`/adminfx/tours/${id}/documento`, { admin: true }),

  /** Crea un tour a partir de su documento. */
  crearDesdeDocumento: (body: Partial<DocumentoTour>) =>
    peticion("/adminfx/tours/documento", { metodo: "POST", admin: true, body }),

  /** Guarda el documento de un tour existente. */
  guardarDocumento: (id: string, body: Partial<DocumentoTour>) =>
    peticion(`/adminfx/tours/${id}/documento`, { metodo: "PUT", admin: true, body }),

  /** Crea varias salidas con sus tarifas (fechas explícitas o recurrentes). */
  fechasMasivo: (
    id: string,
    body: {
      fechas?: string[];
      recurrencia?: { dia_semana?: number; desde?: string; hasta?: string } | null;
      precios?: Partial<Record<CategoriasPrecio, number>> | null;
      cupos_total?: number | null;
      hora_salida?: string | null;
      corte_venta_horas?: number | null;
      estado?: "borrador" | "publicada";
      actualizar_precios?: boolean;
    },
  ) => peticion(`/adminfx/tours/${id}/fechas-masivo`, { metodo: "POST", admin: true, body }),

  /** Publica el formulario base del tour (punto de salida, almuerzo, alergias). */
  formularioPlantilla: (id: string) =>
    peticion(`/adminfx/tours/${id}/formulario/plantilla`, { metodo: "POST", admin: true }),

  /** Horarios de recogida de los puntos de este tour. */
  guardarPuntos: (id: string, puntos: DocumentoPunto[]) =>
    peticion(`/adminfx/tours/${id}/puntos-abordaje`, {
      metodo: "PUT",
      admin: true,
      body: { puntos },
    }),

  /** Requisitos de activación: los calcula el servidor. */
  requisitosTour: (id: string) =>
    peticion<{ ok: boolean; requisitos: RequisitoTour[] }>(`/adminfx/tours/${id}/requisitos`, {
      admin: true,
    }),

  /** Exporta todo el catálogo con la forma del JSON de referencia. */
  exportarCatalogo: () => peticion("/adminfx/catalogo/documento", { admin: true }),

  // ── salidas ────────────────────────────────────────────────────────
  salidas: (params?: FiltrosSalidas) =>
    peticion<Pagina<SalidaAdmin>>("/adminfx/salidas", { admin: true }, queryParams({ ...params })),

  salida: (id: string) => peticion(`/adminfx/salidas/${id}`, { admin: true }),

  // ── clientes ───────────────────────────────────────────────────────
  clientes: (params: FiltrosClientes) =>
    peticion<Pagina<ClienteAdmin>>(
      "/adminfx/clientes",
      { admin: true },
      queryParams({ ...params }),
    ),

  cliente: (id: string) => peticion(`/adminfx/clientes/${encodeURIComponent(id)}`, { admin: true }),

  guardarNotaCliente: (id: string, body: { notas: string }) =>
    peticion(`/adminfx/clientes/${encodeURIComponent(id)}/nota`, {
      metodo: "POST",
      admin: true,
      body,
    }),

  // ── reportes ───────────────────────────────────────────────────────
  reportes: (params: { desde: string; hasta: string }) =>
    peticion("/adminfx/reportes", { admin: true }, { desde: params.desde, hasta: params.hasta }),

  // ── exportaciones ──────────────────────────────────────────────────
  exportaciones: () => peticion("/exportaciones", { admin: true }),

  crearExportacion: (tipo: string, filtros?: Record<string, unknown>) =>
    peticion("/exportaciones", { metodo: "POST", admin: true, body: { tipo, filtros } }),

  exportacion: (id: string) => peticion(`/exportaciones/${id}`, { admin: true }),

  descargarExportacion: (id: string) => peticion(`/exportaciones/${id}/descarga`, { admin: true }),

  // ── configuración ──────────────────────────────────────────────────
  configuracion: () => peticion("/adminfx/configuracion", { admin: true }),

  guardarConfiguracion: (body: Partial<Configuracion>) =>
    peticion("/adminfx/configuracion", { metodo: "PUT", admin: true, body }),

  registrarTasa: (body: { valor: string }) =>
    peticion("/adminfx/tasas", { metodo: "POST", admin: true, body }),

  guardarMetodoPago: (body: Omit<Partial<MetodoPago>, "id"> & { id?: string }) =>
    peticion("/adminfx/metodos-pago", { metodo: "POST", admin: true, body }),

  publicarTerminos: (body: { titulo: string; cuerpo: string }) =>
    peticion("/adminfx/terminos", { metodo: "POST", admin: true, body }),

  guardarPlantilla: (body: Partial<PlantillaMensaje> & { id?: string }) =>
    peticion("/adminfx/plantillas", { metodo: "POST", admin: true, body }),

  guardarPolitica: (body: Partial<PoliticaCancelacion> & { id?: string }) =>
    peticion("/adminfx/politicas", { metodo: "POST", admin: true, body }),

  guardarPromo: (body: Partial<CodigoPromocional> & { id?: string }) =>
    peticion("/adminfx/promos", { metodo: "POST", admin: true, body }),

  guardarUsuario: (body: Partial<Usuario> & { id?: string; password?: string }) =>
    peticion("/adminfx/usuarios", { metodo: "POST", admin: true, body }),

  subirFirmaEmpresa: (body: { nombre: string; tamano: number; imagen_base64?: string }) =>
    peticion("/adminfx/firma-empresa", { metodo: "POST", admin: true, body }),

  auditoria: (params?: { entidad?: string; usuario_id?: string; accion?: string }) =>
    peticion("/adminfx/auditoria", { admin: true }, queryParams({ ...params })),

  correos: (params?: {
    estado?: string;
    plantilla?: string;
    destinatario?: string;
    reserva_id?: string;
  }) => peticion("/auditoria/correos", { admin: true }, queryParams({ ...params })),

  logs: (params?: {
    nivel?: string;
    codigo?: string;
    request_id?: string;
    desde?: string;
    hasta?: string;
    q?: string;
  }) => peticion("/auditoria/logs", { admin: true }, queryParams({ ...params })),

  // ── vouchers (admin) ───────────────────────────────────────────────
  vouchers: async (reservaId: string) => {
    const rows = await peticion<Record<string, unknown>[]>(`/reservas/${reservaId}/vouchers`, {
      admin: true,
    });
    return rows.map((v) => {
      const estado = String(v["estado"] ?? "generando");
      return {
        id: String(v["id"]),
        version: Number(v["version"] ?? 0),
        estado: (estado === "listo" || estado === "error" ? estado : "generando") as
          "generando" | "listo" | "error",
        vigente: Boolean(v["vigente"]),
        generado_en: String(v["generado_en"] ?? v["creado_en"] ?? new Date().toISOString()),
        verif_token: "",
      };
    });
  },

  regenerarVoucher: (reservaId: string, body: { motivo: string }) =>
    peticion(`/reservas/${reservaId}/vouchers/regenerar`, {
      metodo: "POST",
      admin: true,
      body,
    }),

  voucherDescarga: (voucherId: string) =>
    peticion(`/vouchers/${voucherId}/descarga`, { admin: true }),
};

export const api: ApiSurface = { publica, admin: admin as ApiSurface["admin"] };

const API_ORIGIN = BASE_URL.replace(/\/api\/v\d+\/?$/, "");

/** URL del WebSocket de notificaciones (`ws(s)://host/ws`). */
export const WS_URL = `${API_ORIGIN.replace(/^http/, "ws")}/ws`;

/**
 * URL del WebSocket del voucher público (`ws(s)://host/api/v1/ws/vouchers`):
 * el backend avisa `voucher.listo` cuando el PDF termina de generarse.
 */
export const WS_VOUCHER_URL = `${BASE_URL.replace(/^http/, "ws")}/ws/vouchers`;

/** Access token vigente para autenticar el handshake del WebSocket. */
export async function tokenAcceso(forzarRefresh = false): Promise<string | null> {
  if (forzarRefresh || !accessToken) await refrescarSesion();
  return accessToken;
}

/** Convierte una ruta relativa del backend (`/api/v1/...`) en URL absoluta. */
export function apiAbsUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${API_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Verificación pública del QR del voucher (sin auth). */
export function verificarQR(token: string) {
  return peticion<{
    codigo: string;
    titular_parcial: string;
    tour: string;
    fecha: string;
    hora: string;
    pasajeros: number;
    estado: string;
    verif_token: string;
  }>(`/public/verificar/${encodeURIComponent(token)}`);
}

/** Solo para pruebas internas del cliente. */
export function __setAccessToken(token: string | null) {
  fijarAccessToken(token);
}

/** Access token vigente en memoria (sólo lectura; SEG-03: nunca almacenamiento). */
export function tokenAccesoActual(): string | null {
  return accessToken;
}

/** Limpia el access token en memoria al cerrar la sesión (SEG-06). */
export function limpiarAccessToken(): void {
  fijarAccessToken(null);
}
