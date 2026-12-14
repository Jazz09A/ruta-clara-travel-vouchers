import type {
  ApiErrorBody,
  AppLog,
  Auditoria,
  CampoDef,
  Categoria,
  CategoriasPrecio,
  CodigoError,
  Configuracion,
  CorreoLog,
  DashboardData,
  DetalleError,
  DocumentoPunto,
  DocumentoTour,
  EstadoReserva,
  Exportacion,
  FechaTour,
  FotoDocumento,
  Formulario,
  MetodoPago,
  MotivoCierre,
  Notificacion,
  OpcionesDuplicarTour,
  Pago,
  Pasajero,
  PoliticaCancelacion,
  Progreso,
  PuntoSalida,
  RequisitoTour,
  Reserva,
  ResumenReserva,
  Respuesta,
  Rol,
  Tarifa,
  TarifaPublica,
  TasaCambio,
  Tour,
  TipoExportacion,
  Usuario,
  VersionTerminos,
  Voucher,
  CodigoPromocional,
  PlantillaMensaje,
} from "./types";

/**
 * Contrato de la API simulada.
 *
 * En producción esto lo implementa el cliente HTTP generado desde el OpenAPI.
 * En la demo local lo implementa `src/lib/mock/api.ts` como un backend en
 * memoria con las mismas reglas (autoridad del servidor, §4.2 del Spec).
 */

// ---------------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  readonly codigo: CodigoError;
  readonly status: number;
  readonly detalles: DetalleError[] | undefined;
  readonly requestId: string;
  readonly data: Record<string, unknown> | undefined;

  constructor(status: number, body: ApiErrorBody) {
    super(body.mensaje);
    this.name = "ApiError";
    this.status = status;
    this.codigo = body.codigo;
    this.detalles = body.detalles;
    this.requestId = body.request_id;
    this.data = body.data;
  }

  /** Errores de validación por campo (422). */
  get esValidacion(): boolean {
    return this.codigo === "VALIDACION";
  }

  /** El mensaje del servidor ya viene en español apto para mostrar (Spec §11). */
  get mensajeMostrable(): string {
    return this.message;
  }
}

export function esApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export interface DatosTitular {
  nombre: string;
  tipo_doc: "V" | "E" | "P" | "OTRO";
  documento: string;
  fecha_nacimiento: string;
  telefono: string;
  correo: string;
  contacto_emergencia_nombre: string;
  contacto_emergencia_telefono: string;
  /** Foto del documento: sólo se envía cuando el cliente la acaba de elegir. */
  documento_imagen?: FotoDocumento | null;
}

export interface RespuestasFormulario {
  por_pasajero: Record<string, Record<string, Respuesta>>;
  globales: Record<string, Respuesta>;
}

export interface ResultadoIniciar {
  reserva_id: string;
  ya_iniciada: boolean;
}

export interface ResultadoFirma {
  ok: true;
  hash_imagen: string;
  firmada_en: string;
  /** Versión de la reserva tras firmar (fuente de verdad del servidor). */
  version: number;
}

export interface ResultadoConfirmar {
  total_usd: string;
  expira_en: string | null;
  /** Versión de la reserva tras confirmar (fuente de verdad del servidor). */
  version: number;
}

export interface ReportePago {
  metodo: string;
  monto: string;
  moneda: "USD" | "VES";
  fecha_pago: string;
  referencia: string;
  comprobante_nombre?: string | undefined;
  comprobante_tipo?: string | undefined;
  comprobante_tamano?: number | undefined;
  comprobante_preview?: string | undefined;
  campos_extra?: Record<string, string> | undefined;
  tasa_id_vista?: string | undefined;
}

export interface ResultadoVoucher {
  estado: "generando" | "listo" | "error";
  url_descarga?: string | undefined;
  version?: number | undefined;
}

export interface VerificacionQR {
  codigo: string;
  titular_parcial: string;
  tour: string;
  fecha: string;
  hora: string;
  pasajeros: number;
  estado: EstadoReserva;
  verif_token: string;
}

// ---------------------------------------------------------------------------
// API pública (cliente sin cuenta)
// ---------------------------------------------------------------------------

export interface ContextoReservaPublica {
  reserva: Reserva;
  progreso: Progreso;
  /** Tour de la salida, para las pantallas de bienvenida y resumen. */
  tour?: Tour;
  fecha?: FechaTour;
  /** Tarifas por categoría sin precio: el cliente solo ve rangos de edad. */
  tarifas?: TarifaPublica[];
  politica_cancelacion?: PoliticaCancelacion;
  config?: Configuracion;
  /** Snapshot del formulario fijado a esta reserva, sin campos `extra`. */
  formulario?: Formulario;
  /** Opciones agotadas: `"campoId:valor" -> true`. */
  opciones_agotadas?: Record<string, boolean>;
}

export interface ApiPublica {
  /** Arranque: resuelve el estado y decide la pantalla. */
  reserva(token: string): Promise<ContextoReservaPublica>;
  iniciar(
    token: string,
    body: { acepta_aviso_privacidad: boolean },
    idempotencyKey: string,
  ): Promise<ResultadoIniciar>;
  guardarTitular(
    token: string,
    datos: DatosTitular,
    version: number,
  ): Promise<{
    version: number;
    documento_imagen_id?: string | null;
    correo_verificado?: string | null;
  }>;
  /**
   * Autocompletado del titular por documento: busca pasajeros de cualquier
   * reserva anterior y devuelve los datos que el formulario puede rellenar
   * en campos vacíos (nunca sobrescribe lo ya escrito).
   */
  datosPorDocumento(
    token: string,
    body: { tipo_doc: string; documento: string },
  ): Promise<{
    encontrado: boolean;
    datos?: {
      nombre: string | null;
      fecha_nacimiento: string | null;
      telefono: string | null;
      correo: string | null;
      contacto_emergencia_nombre: string | null;
      contacto_emergencia_telefono: string | null;
    };
  }>;
  /**
   * Solicita un código OTP de 6 dígitos para verificar el correo del titular.
   * En entornos con `OTP_DEV_ECHO=true` la respuesta incluye `codigo_dev`.
   */
  solicitarOtp(
    token: string,
    body: { email: string; name: string },
  ): Promise<{
    expiresAt: string;
    cooldownSeconds: number;
    enviado: boolean;
    codigo_dev?: string;
  }>;
  /** Verifica el código OTP y marca el correo como verificado en la reserva. */
  verificarOtp(
    token: string,
    body: { email: string; codigo: string },
  ): Promise<{ verificado: boolean }>;
  guardarAcompanantes(
    token: string,
    pasajeros: Pasajero[],
    version: number,
  ): Promise<{ version: number; pasajeros: Pasajero[] }>;
  guardarRespuestas(
    token: string,
    respuestas: RespuestasFormulario,
    version: number,
  ): Promise<{ version: number }>;
  completarPaso(
    token: string,
    paso: string,
    payload: Record<string, unknown>,
    version: number,
  ): Promise<{ version: number; paso_actual: string; progreso: Progreso }>;
  resumen(token: string): Promise<ResumenReserva>;
  confirmarResumen(
    token: string,
    body: { total_visto_usd: string; version: number; acepta_politica: boolean },
    idempotencyKey: string,
  ): Promise<ResultadoConfirmar>;
  terminos(token: string): Promise<VersionTerminos>;
  firmar(
    token: string,
    body: {
      firma_png_base64: string;
      n_trazos: number;
      longitud_px: number;
      duracion_ms: number;
      scroll_completo: boolean;
      version_terminos_id: string;
    },
    idempotencyKey: string,
  ): Promise<ResultadoFirma>;
  metodosPago(token: string): Promise<{ metodos: MetodoPago[]; tasa_vigente: TasaCambio | null }>;
  reportarPago(
    token: string,
    body: ReportePago,
    idempotencyKey: string,
  ): Promise<{ pago_id: string }>;
  pagos(token: string): Promise<Pago[]>;
  solicitarCorreccion(
    token: string,
    pagoId: string,
    body: {
      referencia?: string;
      monto?: string;
      comprobante?: { nombre: string; tipo: string; tamano: number; preview?: string };
    },
  ): Promise<{ ok: true }>;
  voucher(token: string): Promise<ResultadoVoucher>;
  reabrirEdicion(token: string, motivo: string): Promise<{ version: number }>;
}

// ---------------------------------------------------------------------------
// API admin
// ---------------------------------------------------------------------------

export interface SesionAdmin {
  token: string;
  usuario: Usuario;
}

export interface FiltrosReservas {
  tour_id?: string | undefined;
  fecha_tour_id?: string | undefined;
  estado?: EstadoReserva | undefined;
  estado_pago?: string | undefined;
  requiere_accion?: boolean | undefined;
  por_expirar?: boolean | undefined;
  busqueda?: string | undefined;
  cursor?: string | undefined;
  limite?: number | undefined;
}

export interface Pagina<T> {
  items: T[];
  next_cursor: string | null;
  total: number;
}

export interface FiltrosTours {
  estado?: string | undefined;
  tipo?: string | undefined;
  busqueda?: string | undefined;
  cursor?: string | undefined;
  limite?: number | undefined;
}

export interface FiltrosSalidas {
  mes?: string | undefined;
  tour_id?: string | undefined;
  estado?: string | undefined;
  busqueda?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  orden?: "asc" | "desc" | undefined;
  cursor?: string | undefined;
  limite?: number | undefined;
}

export interface FiltrosClientes {
  busqueda?: string | undefined;
  cursor?: string | undefined;
  limite?: number | undefined;
}

export interface SalidaAdmin {
  fecha_tour_id: string;
  tour: string;
  tour_id?: string;
  fecha: string;
  hora: string;
  estado: string;
  vendidos: number;
  retenidos: number;
  total: number;
  alertas: string[];
}

export type TourAdmin = Tour & {
  salidas_total: number;
  salidas_futuras: number;
  proxima_salida: string | null;
};

export interface ClienteAdmin {
  id: string;
  nombre: string;
  documento_enmascarado: string;
  telefono: string;
  correo?: string;
  reservas: number;
  ultima_reserva?: string | null;
  notas?: string;
}

export interface FiltroPagos {
  estado?: string | undefined;
  busqueda?: string | undefined;
  /** Limita a los pagos de una reserva (A-09: historial de la reserva). */
  reserva_id?: string | undefined;
  cursor?: string | undefined;
  limite?: number | undefined;
}

export interface AccionValidacion {
  /** Única acción correctiva que queda: anular un pago mal anotado. */
  accion: "anular";
  motivo?: string | undefined;
  idempotencyKey: string;
}

export interface ReservaAdmin extends Reserva {
  tour: Tour;
  fecha: FechaTour;
  pagos: Pago[];
  terminos: VersionTerminos | null;
  auditoria: Auditoria[];
}

export interface ApiAdmin {
  login(body: { correo: string; password: string }): Promise<void>;

  cambiarPassword(body: { actual: string; nueva: string }): Promise<{ ok: true }>;
  /** Renueva el access token con el refresh cookie; lanza 401 si la sesión ya no existe. */
  renovar(): Promise<{ ok: true }>;
  recuperar(body: { correo: string }): Promise<{ ok: true }>;
  restablecer(body: { token: string; password: string }): Promise<{ ok: true }>;
  yo(): Promise<{ usuario: Usuario }>;
  notificaciones(): Promise<Notificacion[]>;
  marcarNotificacionLeida(id: string): Promise<{ ok: boolean }>;
  estadoSetup(): Promise<{ requiere_onboarding: boolean }>;
  iniciarSetup(body: {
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
  }): Promise<void>;

  dashboard(): Promise<DashboardData>;

  reservas(filtros: FiltrosReservas): Promise<Pagina<Reserva>>;
  tablero(
    fecha_tour_id: string,
  ): Promise<{ columnas: { estado: EstadoReserva; total: number; reservas: Reserva[] }[] }>;
  reserva(id: string): Promise<ReservaAdmin>;
  crearReserva(body: {
    fecha_tour_id: string;
    referencia_interna?: string | undefined;
    estimated_pasajeros?: number | undefined;
    /** Cargos extra iniciales (toldos, servicios…) al crear el enlace. */
    lineas?:
      { id?: string; concepto: string; cantidad: number; precio_unit_usd: string }[] | undefined;
    /** Descuentos/recargos iniciales con motivo, al crear el enlace. */
    ajustes?:
      | { id?: string; tipo: "descuento" | "recargo"; monto_usd: string; motivo: string }[]
      | undefined;
    /** Pago registrado al crear el enlace: la reserva nace pagada. Obligatorio. */
    pago: {
      metodo_clave: string;
      monto: string;
      moneda?: string | undefined;
      fecha_pago?: string | undefined;
      referencia?: string | undefined;
      nota?: string | undefined;
    };
  }): Promise<{
    reserva: Reserva;
    enlace: string;
    advertencias: { codigo: string; mensaje: string }[];
  }>;
  regenerarEnlace(id: string, body: { motivo: string }): Promise<{ enlace: string }>;
  revocarEnlace(id: string, body: { motivo: string }): Promise<{ ok: true }>;
  extenderHold(id: string, body: { horas: number; motivo: string }): Promise<{ expira_en: string }>;
  editarReserva(
    id: string,
    body: { motivo: string; cambios: Partial<Record<string, unknown>> },
  ): Promise<{ ok: true; requiere_ajuste?: boolean }>;
  /** Precio administrado: líneas extra (toldos) y ajustes manuales con motivo. */
  guardarPrecio(
    id: string,
    body: {
      motivo: string;
      justificacion?: string | undefined;
      lineas: { id?: string; concepto: string; cantidad: number; precio_unit_usd: string }[];
      ajustes: { id?: string; tipo: "descuento" | "recargo"; monto_usd: string; motivo: string }[];
    },
  ): Promise<{
    ok: true;
    total_usd: string;
    saldo_usd: string;
    advertencia?: string | undefined;
    advertencias?: string[] | undefined;
  }>;
  revelar(
    id: string,
    body: { campo: string; pasajero_ref?: string; motivo: string },
  ): Promise<{ valor: string }>;
  simularCancelacion(id: string): Promise<{
    dias_para_salida: number;
    tramo: { porcentaje: number; descripcion: string };
    monto_sugerido: string;
  }>;
  cancelarReserva(
    id: string,
    body: { origen: MotivoCierre; motivo: string; monto_reembolso?: string; forzar?: boolean },
  ): Promise<{ ok: true }>;
  reprogramar(
    id: string,
    body: { fecha_tour_id: string; motivo: string; diferencia_usd?: string },
  ): Promise<{ ok: true; diferencia_usd?: string }>;
  reactivar(id: string, body: { motivo: string }): Promise<{ ok: true }>;
  /**
   * Confirma la reserva a mano: el titular no reporta el pago (la agencia lo
   * cobra por adelantado o en el punto de encuentro), así que la reserva queda
   * en `pendiente_pago`. Genera el código y el voucher.
   */
  confirmarReserva(
    id: string,
    body: { motivo?: string | undefined },
  ): Promise<{
    ok: true;
    estado: string;
    codigo: string;
    saldo_usd: string;
    total_usd: string;
  }>;

  pagos(filtros: FiltroPagos): Promise<Pagina<Pago & { reserva: Reserva }>>;
  pago(id: string): Promise<Pago & { reserva: Reserva; comprobante_url?: string }>;
  /**
   * Comprobante de pago (PDF) del abono. El servidor lo genera si aún no
   * existe y devuelve una URL firmada de corta vigencia.
   */
  reciboPago(id: string): Promise<{ url: string; expira_en: string }>;
  /**
   * URL firmada de corta vigencia para un archivo privado (p. ej. la foto
   * del documento de identidad de un pasajero). La consulta de la foto
   * queda registrada en la auditoría del servidor.
   */
  urlArchivo(archivoId: string): Promise<{ url: string }>;
  /**
   * Acción correctiva sobre un pago: anularlo (con motivo). Los pagos ya no
   * se aprueban ni se rechazan — nacen aprobados al registrarse.
   */
  validarPago(id: string, body: AccionValidacion): Promise<{ ok: true; saldo_usd: string }>;
  registrarPagoEfectivo(
    id: string,
    body: { monto: string; referencia?: string; nota?: string },
  ): Promise<{ ok: true; pago_id: string }>;
  /**
   * Anota los datos de un pago desde la reserva (el cliente no reporta nada):
   * el pago **nace aprobado** — no hay cola ni validación — y, si cubre el
   * saldo, la reserva pendiente se confirma sola.
   */
  registrarPagoReserva(
    id: string,
    body: {
      metodo_clave: string;
      monto: string;
      moneda?: "USD" | "VES" | "USDT";
      fecha_pago?: string;
      referencia?: string;
      nota?: string;
    },
  ): Promise<{ ok: true; pago_id: string }>;
  reembolsar(
    id: string,
    body: { monto: string; metodo: string; motivo: string },
  ): Promise<{ ok: true }>;

  // ── puntos de salida (catálogo global) ────────────────────────────────
  puntosSalida(): Promise<PuntoSalida[]>;
  crearPuntoSalida(body: {
    nombre: string;
    hora: string;
    clave?: string;
    referencia?: string;
    ciudad?: string;
    /** `false` = el punto sólo se muestra como referencia (no lo elige el cliente). */
    seleccionable?: boolean;
  }): Promise<PuntoSalida>;
  actualizarPuntoSalida(
    id: string,
    body: Partial<
      Pick<
        PuntoSalida,
        "nombre" | "hora" | "clave" | "referencia" | "ciudad" | "seleccionable" | "orden" | "activo"
      >
    >,
  ): Promise<PuntoSalida>;
  eliminarPuntoSalida(id: string): Promise<PuntoSalida & { eliminado: boolean }>;

  tours(params?: FiltrosTours): Promise<Pagina<TourAdmin>>;
  tour(id: string): Promise<{
    tour: Tour;
    fechas: FechaTour[];
    tarifas: Tarifa[];
    formulario?: Formulario | null;
    form_versiones?: Formulario[];
  }>;
  guardarTour(id: string | null, body: Partial<Tour>): Promise<Tour>;
  duplicarTour(id: string, opciones?: OpcionesDuplicarTour): Promise<Tour>;
  cambiarEstadoTour(
    id: string,
    body: { estado: "activo" | "archivado" },
  ): Promise<{
    ok: boolean;
    bloqueos: string[];
  }>;

  fechas(tour_id: string): Promise<FechaTour[]>;
  guardarFecha(body: Partial<FechaTour> & { tour_id: string }): Promise<FechaTour>;
  publicarFecha(id: string): Promise<{ ok: true }>;
  cerrarFecha(
    id: string,
    body: { expirar_pendientes: boolean; motivo?: string },
  ): Promise<{ ok: true }>;
  cancelarFecha(
    id: string,
    body: { motivo: string; confirmacion: string },
  ): Promise<{ tarea_id: string }>;
  progresoCancelacion(tarea_id: string): Promise<{ estado: string; porcentaje: number }>;
  autorizarSobrecupo(
    id: string,
    body: { cupos_extra: number; motivo: string; codigo_totp: string },
  ): Promise<{ ok: true }>;
  guardarTarifa(body: Partial<Tarifa> & { id?: string }): Promise<Tarifa>;
  eliminarTarifa(id: string): Promise<{ ok: true }>;

  formulario(tour_id: string): Promise<{ formulario: Formulario | null; versiones?: Formulario[] }>;
  guardarFormulario(
    tour_id: string,
    body: { definicion: { campos: CampoDef[] } },
  ): Promise<{
    errores: { campo: string; mensaje: string; nivel: "bloqueante" | "advertencia" }[];
  }>;
  publicarFormulario(tour_id: string): Promise<{ version: number; estado: string }>;

  // ── documento de tour (el catálogo como contrato) ───────────────────

  documentoTour(id: string): Promise<DocumentoTour>;
  crearDesdeDocumento(
    body: Partial<DocumentoTour>,
  ): Promise<{ tour: Tour; documento: DocumentoTour }>;
  guardarDocumento(
    id: string,
    body: Partial<DocumentoTour>,
  ): Promise<{ tour: Tour; documento: DocumentoTour }>;
  fechasMasivo(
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
  ): Promise<{
    fechas: FechaTour[];
    creadas: number;
    actualizadas: number;
    tarifas_creadas: number;
  }>;
  formularioPlantilla(id: string): Promise<{ ya_publicada: boolean; version: number }>;
  guardarPuntos(id: string, puntos: DocumentoPunto[]): Promise<Tour>;
  requisitosTour(id: string): Promise<{ ok: boolean; requisitos: RequisitoTour[] }>;
  exportarCatalogo(): Promise<unknown>;

  salidas(params?: FiltrosSalidas): Promise<Pagina<SalidaAdmin>>;
  salida(id: string): Promise<{
    fecha: FechaTour;
    tour: Tour;
    tarifas: Tarifa[];
    reservas_por_estado: { estado: EstadoReserva; total: number }[];
    opciones: {
      opcion: string;
      campo_id: string;
      cantidad: number;
      agotados: number;
      cupo: number;
    }[];
    manifest: Reserva[];
  }>;

  clientes(params: FiltrosClientes): Promise<Pagina<ClienteAdmin>>;
  cliente(id: string): Promise<{
    id: string;
    nombre: string;
    tipo_doc: string;
    documento_enmascarado: string;
    telefono: string;
    correo: string;
    notas: string;
    reservas: Reserva[];
    viajes: {
      total: number;
      confirmadas: number;
      canceladas: number;
      tours: { tour_id: string; tour: string; veces: number }[];
      primera_fecha: string | null;
      ultima_fecha: string | null;
    };
  }>;
  guardarNotaCliente(id: string, body: { notas: string }): Promise<{ ok: true }>;

  vouchers(reservaId: string): Promise<Voucher[]>;
  regenerarVoucher(reservaId: string, body: { motivo: string }): Promise<Voucher>;
  voucherDescarga(voucherId: string): Promise<{ url: string; expira_en: string }>;

  reportes(params: { desde: string; hasta: string }): Promise<{
    ventas_por_tour: { tour: string; total_usd: string; reservas: number }[];
    ventas_por_metodo: { metodo: string; total_usd: string; pagos: number }[];
    pagos_pendientes: { total_usd: string; pagos: number };
    reembolsos: { total_usd: string; count: number };
    ocupacion: { fecha: string; tour: string; vendidos: number; total: number; pct: number }[];
  }>;

  exportaciones(): Promise<Exportacion[]>;
  crearExportacion(tipo: TipoExportacion, filtros?: Record<string, unknown>): Promise<Exportacion>;
  exportacion(id: string): Promise<Exportacion>;
  descargarExportacion(id: string): Promise<{ url: string; expira_en: string }>;

  configuracion(): Promise<{
    config: Configuracion;
    tasa: TasaCambio[];
    metodos: MetodoPago[];
    terminos: VersionTerminos[];
    politicas: PoliticaCancelacion[];
    plantillas: PlantillaMensaje[];
    promos: CodigoPromocional[];
    usuarios: Usuario[];
  }>;
  guardarConfiguracion(body: Partial<Configuracion>): Promise<Configuracion>;
  registrarTasa(body: { valor: string }): Promise<TasaCambio>;
  guardarMetodoPago(body: Omit<Partial<MetodoPago>, "id"> & { id?: string }): Promise<MetodoPago>;
  publicarTerminos(body: { titulo: string; cuerpo: string }): Promise<VersionTerminos>;
  guardarPlantilla(body: Partial<PlantillaMensaje> & { id?: string }): Promise<PlantillaMensaje>;
  guardarPolitica(
    body: Partial<PoliticaCancelacion> & { id?: string },
  ): Promise<PoliticaCancelacion>;
  guardarPromo(body: Partial<CodigoPromocional> & { id?: string }): Promise<CodigoPromocional>;
  guardarUsuario(body: Partial<Usuario> & { id?: string }): Promise<Usuario>;
  usuariosListar(): Promise<Usuario[]>;
  usuarioCrear(body: { nombre: string; apellido: string; roles: string[] }): Promise<{
    usuario: Usuario;
    password_temporal: string;
  }>;
  usuarioActualizar(
    id: string,
    body: { nombre?: string; roles?: string[]; activo?: boolean },
  ): Promise<Usuario>;
  resetPasswordUsuario(id: string): Promise<{ password_temporal: string }>;
  subirFirmaEmpresa(body: {
    nombre: string;
    tamano: number;
    /** PNG en base64 (con o sin prefijo `data:`); de la subida de archivo o del lienzo. */
    imagen_base64?: string;
  }): Promise<{ ok: true; fecha: string; archivo_id?: string | null }>;

  auditoria(params?: {
    entidad?: string;
    usuario_id?: string;
    accion?: string;
  }): Promise<Auditoria[]>;

  /** Logs de envíos de correo (OTP y vouchers) para monitoreo (solo SA). */
  correos(params?: {
    estado?: string;
    plantilla?: string;
    destinatario?: string;
    reserva_id?: string;
  }): Promise<CorreoLog[]>;

  /** Logs internos de errores/warnings de la API y jobs (solo SA). */
  logs(params?: {
    nivel?: string;
    codigo?: string;
    request_id?: string;
    desde?: string;
    hasta?: string;
    q?: string;
  }): Promise<AppLog[]>;
}

// ---------------------------------------------------------------------------
// Superficie completa
// ---------------------------------------------------------------------------

export interface ApiSurface {
  publica: ApiPublica;
  admin: ApiAdmin;
}

export type { Categoria, Rol };
