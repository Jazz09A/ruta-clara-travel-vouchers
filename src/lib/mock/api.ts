import {
  ApiError,
  type AccionValidacion,
  type ApiSurface,
  type DatosTitular,
  type FiltroPagos,
  type FiltrosReservas,
  type Pagina,
  type ReportePago,
  type ReservaAdmin,
  type RespuestasFormulario,
  type ResultadoConfirmar,
  type ResultadoFirma,
  type ResultadoIniciar,
  type ResultadoVoucher,
  type SesionAdmin,
} from "@/lib/domain/api";
import {
  asignarRolesCobro,
  calcularPrecioAdministrado,
  type AjusteAdminCalculo,
  type LineaAdminCalculo,
} from "@/lib/domain/pricing";
import { puedeTransicionar } from "@/lib/domain/state-machine";
import {
  validarCorreo,
  validarDocumentosUnicos,
  validarNombre,
  validarTelefono,
} from "@/lib/domain/validators";
import { addDecimals, edadEn, formatTime, multiplyDecimal, toDecimalString } from "@/lib/format";
import { esCampoComida } from "@/lib/domain/form-engine";
import type {
  AppLog,
  Auditoria,
  CampoDef,
  CodigoError,
  Categoria,
  CategoriasPrecio,
  Configuracion,
  CorreoLog,
  DetalleError,
  EstadoReserva,
  Exportacion,
  FechaTour,
  Formulario,
  LineaPrecio,
  MetodoPago,
  Notificacion,
  Pago,
  Pasajero,
  PoliticaCancelacion,
  Progreso,
  PuntoSalida,
  Reserva,
  ResumenReserva,
  Respuesta,
  Tarifa,
  TarifaPublica,
  TasaCambio,
  Tour,
  Usuario,
} from "@/lib/domain/types";
import { obtenerDb, resetDb } from "./db";
import type { SeedData } from "./seed";

/**
 * Backend simulado en memoria.
 *
 * Reproduce la autoridad del servidor described en el PRD v2.0 y el Spec
 * Frontend: el cliente NUNCA calcula precio, categoría, cupos ni estados; solo
 * los muestra. Aquí se resuelven las transiciones (T1-T11), el hold, los cupos,
 * el versionado optimista y la idempotencia.
 */

// ---------------------------------------------------------------------------
// Utilidades internas
// ---------------------------------------------------------------------------

/** Slug estable (misma clave que usa el catálogo). */
function slugify(texto: string): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Categoría del frontend → clave del catálogo ( → ). */
function categoriaABe(categoria: string): CategoriasPrecio {
  return (
    (
      {
        Adulto: "adulto",
        Niño: "nino",
        "Tercera Edad": "tercera_edad",
        Infante: "infante",
      } as Record<string, CategoriasPrecio>
    )[categoria] ?? "adulto"
  );
}

/** Clave del catálogo → categoría del frontend (`adulto` → `Adulto`). */
function categoriaAFe(clave: string): Categoria {
  return (
    (
      {
        adulto: "Adulto",
        nino: "Niño",
        tercera_edad: "Tercera Edad",
        infante: "Infante",
      } as Record<string, Categoria>
    )[clave] ?? "Adulto"
  );
}

/** Rangos de edad por categoría (los mismos del catálogo). */
const RANGOS_EDAD: Record<CategoriasPrecio, { min: number; max: number }> = {
  adulto: { min: 18, max: 120 },
  nino: { min: 5, max: 11 },
  tercera_edad: { min: 61, max: 120 },
  infante: { min: 0, max: 4 },
};

const IDEMPORALIDAD = new Map<string, unknown>();

let contadorRequest = 0;

function requestId(): string {
  contadorRequest += 1;
  return `req_${contadorRequest.toString(36).padStart(4, "0")}${Math.random().toString(36).slice(2, 6)}`;
}

function err(
  status: number,
  codigo: CodigoError,
  mensaje: string,
  extra?: { detalles?: DetalleError[]; data?: Record<string, unknown> },
): ApiError {
  return new ApiError(status, {
    codigo,
    mensaje,
    request_id: requestId(),
    ...(extra?.detalles ? { detalles: extra.detalles } : {}),
    ...(extra?.data ? { data: extra.data } : {}),
  });
}

function ahoraIso(): string {
  return new Date().toISOString();
}

function horasDesde(h: number): string {
  return new Date(Date.now() + h * 3_600_000).toISOString();
}

function db(): SeedData {
  return obtenerDb().data;
}

/** Idempotencia: misma clave + mismo resultado. Si el cuerpo cambia, conflicto. */
async function conIdempotencia<T>(clave: string, fn: () => T | Promise<T>): Promise<T> {
  if (!clave) return fn();
  const previo = IDEMPORALIDAD.get(clave);
  if (previo !== undefined) return previo as T;
  const resultado = await fn();
  IDEMPORALIDAD.set(clave, resultado);
  return resultado;
}

function buscarReservaPorToken(token: string): Reserva | undefined {
  const datos = db();
  const id = datos.enlaces[token];
  if (!id) return undefined;
  return datos.reservas.find((r) => r.id === id);
}

function guardarReserva(reserva: Reserva): void {
  const datos = db();
  const i = datos.reservas.findIndex((r) => r.id === reserva.id);
  if (i >= 0) datos.reservas[i] = reserva;
  else datos.reservas.push(reserva);
}

function buscarReserva(id: string): Reserva {
  const r = db().reservas.find((x) => x.id === id);
  if (!r) throw err(404, "NO_ENCONTRADO", "No encontramos esa reserva.");
  return r;
}

function auditoria(
  usuario: Usuario,
  entidad: string,
  entidad_id: string,
  accion: string,
  valor_anterior: string,
  valor_nuevo: string,
  motivo?: string,
): void {
  const datos = db();
  const entrada: Auditoria = {
    id: `aud_${(datos.auditoria.length + 1).toString(36)}`,
    usuario_id: usuario.id,
    usuario_nombre: usuario.nombre,
    entidad,
    entidad_id,
    accion,
    valor_anterior,
    valor_nuevo,
    fecha: ahoraIso(),
    ...(motivo ? { motivo } : {}),
    cadena: "ok",
  };
  datos.auditoria.unshift(entrada);
}

function notificar(
  tipo: Notificacion["tipo"],
  titulo: string,
  detalle: string,
  entidad_id?: string,
): void {
  const datos = db();
  const n: Notificacion = {
    id: `ntf_${(datos.notificaciones.length + 1).toString(36)}`,
    tipo,
    titulo,
    detalle,
    leida: false,
    fecha: ahoraIso(),
    ...(entidad_id ? { entidad_id } : {}),
  };
  datos.notificaciones.unshift(n);
}

// ---------------------------------------------------------------------------
// Progreso
// ---------------------------------------------------------------------------

const ORDEN_PASOS = ["titular", "acompanantes", "preguntas", "resumen", "firma"] as const;

const LABEL_PASO: Record<string, string> = {
  titular: "Titular",
  acompanantes: "Acompañantes",
  preguntas: "Preguntas",
  resumen: "Resumen",
  firma: "Firma",
};

/** Etiqueta del paso: la reserva ya no tiene paso de pago para el cliente. */
function labelDe(id: string): string {
  return LABEL_PASO[id] ?? id;
}

function computarProgreso(r: Reserva): Progreso {
  const indiceActual = ORDEN_PASOS.indexOf(r.paso_actual as (typeof ORDEN_PASOS)[number]);
  const cerrada = r.estado === "cancelada" || r.estado === "expirada" || r.estado === "completada";
  // Reservas legacy que quedaron en el viejo paso de pago: para el cliente la
  // reserva está en su etapa final (el flujo ya no tiene pago); el panel puede
  // confirmarlas con la acción existente.
  const legada = r.estado === "pendiente_pago" || r.estado === "pago_en_verificacion";

  const pasos = ORDEN_PASOS.map((id, i) => {
    let estado: Progreso["pasos"][number]["estado"];
    if (r.estado === "confirmada" || r.estado === "completada" || legada) {
      estado = "completo";
    } else if (cerrada) {
      estado = i <= Math.max(indiceActual, -1) ? "completo" : "bloqueado";
    } else if (indiceActual < 0) {
      estado = "pendiente";
    } else if (i < indiceActual) {
      estado = "completo";
    } else if (i === indiceActual) {
      estado = "actual";
    } else {
      estado = "bloqueado";
    }
    return { id, label: labelDe(id), estado };
  });

  const camposFaltantes: string[] = [];
  const titular = r.pasajeros.find((p) => p.es_titular);
  if (!titular?.nombre) camposFaltantes.push("titular.nombre");
  if (!titular?.documento) camposFaltantes.push("titular.documento");
  if (!titular?.fecha_nacimiento) camposFaltantes.push("titular.fecha_nacimiento");
  if (!titular?.telefono) camposFaltantes.push("titular.telefono");
  if (!titular?.correo) camposFaltantes.push("titular.correo");
  if (r.pasajeros.length < 1) camposFaltantes.push("pasajeros");
  if (!r.firma) camposFaltantes.push("firma");

  let mensajeReanudacion: string | undefined;
  if (r.estado === "en_registro" && indiceActual > 0) {
    mensajeReanudacion = `Continuamos donde te quedaste: ${LABEL_PASO[r.paso_actual] ?? r.paso_actual} del tour`;
  }

  return {
    paso_actual: r.paso_actual,
    pasos,
    campos_faltantes: camposFaltantes,
    ultima_actividad_en: r.ultima_actividad_en,
    cerrada,
    ...(r.motivo_cierre ? { motivo_cierre: r.motivo_cierre as Progreso["motivo_cierre"] } : {}),
    ...(mensajeReanudacion ? { mensaje_reanudacion: mensajeReanudacion } : {}),
  };
}

// ---------------------------------------------------------------------------
// Cálculo de resumen (el servidor es la autoridad)
// ---------------------------------------------------------------------------

function formularioDe(r: Reserva) {
  return db().formularios.find((f) => f.id === r.formulario_id);
}

/**
 * Ciudades sin puntos elegibles: sus puntos de referencia agrupan la
 * opción de ciudad (mismo criterio que el backend real).
 */
function ciudadesSinElegibles(): { ciudad: string; puntos: PuntoSalida[] }[] {
  const porCiudad = new Map<string, { ciudad: string; puntos: PuntoSalida[] }>();
  for (const p of db().puntos_salida) {
    if (!p.activo) continue;
    const ciudad = (p.ciudad ?? "").trim();
    if (!ciudad) continue;
    const clave = ciudad.toLowerCase();
    const grupo = porCiudad.get(clave) ?? { ciudad, puntos: [] };
    grupo.puntos.push(p);
    porCiudad.set(clave, grupo);
  }
  const resultado: { ciudad: string; puntos: PuntoSalida[] }[] = [];
  for (const grupo of porCiudad.values()) {
    const elegibles = grupo.puntos.filter((p) => p.seleccionable !== false);
    const referencia = grupo.puntos.filter((p) => p.seleccionable === false);
    if (elegibles.length === 0 && referencia.length > 0) {
      resultado.push({ ciudad: grupo.ciudad, puntos: referencia });
    }
  }
  return resultado;
}

function slugCiudad(ciudad: string): string {
  return ciudad
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Opciones del catálogo global de puntos de salida (sólo activos y seleccionables). */
function opcionesPuntos(): { valor: string; label: string }[] {
  const conOrden: { opcion: { valor: string; label: string }; orden: number }[] = db()
    .puntos_salida.filter((p) => p.activo && p.seleccionable !== false)
    .map((p) => ({
      opcion: { valor: p.clave, label: `${p.nombre}, ${formatTime(p.hora)}` },
      orden: p.orden,
    }));
  // Ciudades sin puntos elegibles: un solo punto de referencia usa su clave
  // real; con varios, pseudo-opción «punto por confirmar» (Caracas).
  for (const { ciudad, puntos } of ciudadesSinElegibles()) {
    const orden = Math.min(...puntos.map((p) => p.orden));
    const unico = puntos.length === 1 ? puntos[0] : undefined;
    if (unico) {
      conOrden.push({
        opcion: { valor: unico.clave, label: `${ciudad} — ${unico.nombre}` },
        orden,
      });
    } else {
      conOrden.push({
        opcion: { valor: slugCiudad(ciudad), label: `${ciudad} — punto por confirmar` },
        orden,
      });
    }
  }
  return conOrden.sort((a, b) => a.orden - b.orden).map((e) => e.opcion);
}

/**
 * Puntos activos que el cliente NO puede elegir, agrupados por ciudad
 * (los de Caracas se confirman después por WhatsApp). Se envían en el
 * campo `puntos_referencia` para el bloque informativo del formulario.
 * El punto único que respalda una pseudo-opción de ciudad no se repite aquí.
 */
function puntosReferencia(): NonNullable<CampoDef["puntos_referencia"]> {
  const respaldados = new Set(
    ciudadesSinElegibles()
      .filter((g) => g.puntos.length === 1)
      .map((g) => g.puntos[0]?.clave)
      .filter((c): c is string => Boolean(c)),
  );
  const grupos = new Map<
    string,
    { clave: string; nombre: string; hora: string; referencia: string | null }[]
  >();
  for (const p of db().puntos_salida) {
    if (!p.activo || p.seleccionable !== false || respaldados.has(p.clave)) continue;
    const ciudad = (p.ciudad ?? "").trim() || "Otros puntos";
    const lista = grupos.get(ciudad) ?? [];
    lista.push({
      clave: p.clave,
      nombre: p.nombre,
      hora: formatTime(p.hora),
      referencia: p.referencia ?? null,
    });
    grupos.set(ciudad, lista);
  }
  return [...grupos.entries()].map(([ciudad, puntos]) => ({ ciudad, puntos }));
}

/**
 * Campos que ve el cliente: sin `extra`, sin la selección de comida cuando
 * el flag global la apaga y con las opciones del punto de salida tomadas del
 * catálogo (mismo criterio que el backend real).
 */
function camposPublicosDe(r: Reserva): CampoDef[] {
  const formulario = formularioDe(r);
  if (!formulario) return [];
  let campos = formulario.definicion.campos.filter((c) => c.tipo !== "extra");
  if (db().config.comidas_deshabilitadas !== false) {
    campos = campos.filter((c) => !esCampoComida(c));
  }
  return campos.map((c) =>
    c.fuente === "puntos_salida" || c.id === "punto_abordaje"
      ? { ...c, opciones: opcionesPuntos(), puntos_referencia: puntosReferencia() }
      : c,
  );
}

/**
 * Rechaza respuestas cuyo punto de salida no esté en la lista de opciones
 * (los puntos de referencia, p. ej. los específicos de Caracas, no son
 * elegibles; sí lo son las opciones de ciudad: la pseudo-opción `caracas`
 * o el punto único que la respalda, como el kiosco de Guatire).
 */
function validarPuntosSeleccionables(
  r: Reserva,
  globales: Record<string, Respuesta>,
  porPasajero: Record<string, Record<string, Respuesta>>,
): void {
  const campo = camposPublicosDe(r).find(
    (c) => c.fuente === "puntos_salida" || c.id === "punto_abordaje",
  );
  if (!campo) return;
  const validas = new Set((campo.opciones ?? []).map((o) => o.valor));
  const revisar = (valor: unknown) => {
    if (typeof valor !== "string" || !valor || validas.has(valor)) return;
    throw err(422, "PUNTO_NO_SELECCIONABLE", "Elige un punto de salida de la lista.", {
      detalles: [
        {
          campo: "punto_abordaje",
          mensaje: "Elige un punto de salida de la lista.",
        },
      ],
    });
  };
  revisar(globales["punto_abordaje"]);
  for (const respuestas of Object.values(porPasajero)) revisar(respuestas?.["punto_abordaje"]);
}

// ── Foto del documento de identidad (política de la agencia) ────────────

/** Fotos "subidas" en la demo: id del archivo → imagen. */
const fotosDocumento = new Map<string, { data: string; tipo: string; nombre: string }>();
let contadorFotosDocumento = 0;

const MIME_FOTO_DOC = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_FOTO_DOC_BYTES = 5 * 1024 * 1024;

/**
 * Valida y guarda la foto del documento (espejo del backend). Devuelve
 * `undefined` cuando no viene en el payload (no toca el valor guardado),
 * `null` cuando el cliente la quitó, o el id del archivo nuevo.
 */
function guardarFotoDocumento(entrada: unknown): string | null | undefined {
  if (entrada === undefined) return undefined;
  if (entrada === null) return null;
  const foto = entrada as { data?: unknown; tipo?: unknown; nombre?: unknown };
  const data = typeof foto.data === "string" ? foto.data : "";
  const tipo = String(foto.tipo ?? "").toLowerCase();
  const mensaje = "Formato no permitido: usa una foto JPG, PNG o WebP, o un PDF.";
  if (!data || !MIME_FOTO_DOC.has(tipo)) {
    throw err(415, "ARCHIVO_TIPO_INVALIDO", mensaje, {
      detalles: [{ campo: "documento_imagen", mensaje }],
    });
  }
  const base64 = data.includes(",") ? (data.split(",")[1] ?? "") : data;
  const bytes = Math.floor((base64.length * 3) / 4);
  if (bytes > MAX_FOTO_DOC_BYTES) {
    const mensajeGrande = "La foto del documento supera el máximo de 5 MB.";
    throw err(413, "ARCHIVO_GRANDE", mensajeGrande, {
      detalles: [{ campo: "documento_imagen", mensaje: mensajeGrande }],
    });
  }
  contadorFotosDocumento += 1;
  const id = `docimg_${contadorFotosDocumento}`;
  fotosDocumento.set(id, { data, tipo, nombre: String(foto.nombre ?? "documento") });
  return id;
}

/** Reporte de pago del cliente: desactivable con `reporte_pago_cliente`. */
function validarReportePagoCliente(): void {
  if (db().config.reporte_pago_cliente !== true) {
    throw err(
      403,
      "PAGO_CLIENTE_DESACTIVADO",
      "El reporte de pago por el formulario está desactivado. La agencia se pondrá en contacto contigo para coordinar el pago.",
    );
  }
}

function camposExtraDe(r: Reserva) {
  const formulario = formularioDe(r);
  if (!formulario) return [];
  return formulario.definicion.campos
    .filter((c: CampoDef) => c.tipo === "extra")
    .map((c: CampoDef) => ({
      id: c.id,
      label: c.label,
      precio_usd: c.precio_usd ?? "0.00",
      cantidad_max: c.cantidad_max ?? 1,
    }));
}

function tarifaDe(fechaId: string, categoria: string) {
  return db().tarifas.find((t) => t.fecha_tour_id === fechaId && t.categoria === categoria);
}

function aCantidad(valor: Respuesta | undefined): number | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string" && valor.trim() !== "") {
    const n = Number.parseFloat(valor);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

/** Cantidad contratada de un extra legado (valor global o suma por pasajero). */
function cantidadRespuestas(id: string, r: Reserva): number {
  const global = aCantidad(r.respuestas_globales[id]);
  if (global !== null) return global;
  let total = 0;
  for (const pasajero of r.pasajeros) {
    const valor = aCantidad(pasajero.respuestas[id]);
    if (valor !== null) total += valor;
  }
  return total;
}

/**
 * Precio administrado del mock: tarifas por categoría real + líneas extra que
 * captura el admin (`precio_lineas`) + extras legados que queden en las
 * respuestas + ajustes manuales (`precio_ajustes`) + promo como descuento.
 */
function calculoAdministrado(r: Reserva) {
  const datos = db();
  const tarifas = datos.tarifas
    .filter((t) => t.fecha_tour_id === r.fecha_tour_id)
    .map((t) => ({
      categoria: t.categoria,
      precio_usd: t.precio_usd,
      precio_individual_usd: t.precio_individual_usd ?? null,
    }));
  const unidad_precio = datos.fechas.find((f) => f.id === r.fecha_tour_id)?.unidad_precio;
  const pasajeros = r.pasajeros.map((p) => ({
    categoria: p.categoria,
    ref: p.ref_cliente,
    etiqueta: p.nombre,
  }));

  const lineas: LineaAdminCalculo[] = [
    ...camposExtraDe(r).flatMap((campo) => {
      const cantidad = cantidadRespuestas(campo.id, r);
      return cantidad > 0
        ? [{ concepto: campo.label, cantidad, precio_unit_usd: campo.precio_usd }]
        : [];
    }),
    ...(r.precio_lineas ?? []).map((l) => ({
      concepto: l.concepto,
      cantidad: l.cantidad,
      precio_unit_usd: l.precio_unit_usd,
    })),
  ];

  const ajustes: AjusteAdminCalculo[] = (r.precio_ajustes ?? []).map((a) => ({
    tipo: a.tipo,
    monto_usd: a.monto_usd,
    motivo: a.motivo,
  }));

  const saldoPrevio = totalPagado(r);
  let calculo = calcularPrecioAdministrado({
    pasajeros,
    tarifas,
    unidad_precio,
    lineas,
    ajustes,
    saldoPrevio,
  });

  // La promo se resuelve a monto fijo sobre la base (subtotal + adicionales).
  if (r.promocion) {
    const base = addDecimals(calculo.subtotal_usd, calculo.adicionales_usd);
    let monto =
      r.promocion.tipo === "porcentaje"
        ? multiplyDecimal(base, r.promocion.valor / 100)
        : toDecimalString(r.promocion.valor);
    if (Number.parseFloat(monto) > Number.parseFloat(base)) monto = base;
    calculo = calcularPrecioAdministrado({
      pasajeros,
      tarifas,
      unidad_precio,
      lineas,
      ajustes: [
        ...ajustes,
        { tipo: "descuento", monto_usd: monto, motivo: `Código ${r.promocion.codigo}` },
      ],
      saldoPrevio,
    });
  }

  return calculo;
}

function construirResumen(r: Reserva): ResumenReserva {
  const calculo = calculoAdministrado(r);
  const tasaVigente = db().tasa.find((t) => t.vigente)?.valor ?? null;
  const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
  const cuposRestantes = fecha
    ? Math.max(0, fecha.cupos_total - fecha.cupos_vendidos - fecha.cupos_retenidos)
    : 0;
  const porPareja = fecha?.unidad_precio === "por_pareja";

  // Roles de cobro por orden, igual que el servidor (se persisten en el mock).
  const roles = asignarRolesCobro(
    r.pasajeros.map((p) => ({ categoria: p.categoria })),
    fecha?.unidad_precio,
  );
  r.pasajeros.forEach((p, i) => {
    p.rol_cobro = roles[i]?.rol_cobro ?? null;
    p.pareja_grupo = roles[i]?.pareja_grupo ?? null;
  });

  return {
    pasajeros: r.pasajeros.map((p) => ({
      ...p,
      documento_enmascarado: `${p.tipo_doc}-****${p.documento.slice(-4)}`,
    })),
    respuestas_globales: r.respuestas_globales,
    ...(porPareja ? { lineas: calculo.lineas.filter((l) => l.pasajeros?.length) } : {}),
    total_usd: calculo.total_usd,
    total_bs_estimado: tasaVigente
      ? multiplyDecimal(calculo.total_usd, Number.parseFloat(tasaVigente))
      : null,
    tasa_vigente: tasaVigente,
    saldo_usd: calculo.saldo_usd,
    unidad_precio: fecha?.unidad_precio,
    estado_pago: r.estado_pago,
    ...(r.requiere_accion ? { requiere_accion: r.requiere_accion } : {}),
    cupos_restantes: cuposRestantes,
  };
}

function totalPagado(r: Reserva): string {
  const pagos = db().pagos.filter((p) => p.reserva_id === r.id && p.estado === "aprobado");
  const cents = pagos.reduce((acc, p) => acc + Math.round(Number.parseFloat(p.monto) * 100), 0);
  return (cents / 100).toFixed(2);
}

/** Saldo pendiente en USD según los pagos aprobados (demo). */
function saldoPendienteUsd(r: Reserva): number {
  const total = Number.parseFloat(r.total_usd || "0");
  return Math.max(0, total - Number.parseFloat(totalPagado(r)));
}

/**
 * Tope de los abonos que registra la agencia: ni más que el saldo pendiente
 * ni un abono cuando la reserva ya está liquidada (Spec P-08, lado admin).
 */
function validarTopeAbonoDemo(r: Reserva, montoUsd: number): void {
  const total = Number.parseFloat(r.total_usd || "0");
  if (total <= 0) return;
  const saldo = saldoPendienteUsd(r);
  if (saldo <= 0.005) {
    throw err(
      422,
      "RESERVA_LIQUIDADA",
      "La reserva ya está liquidada: no se pueden registrar más pagos.",
    );
  }
  if (montoUsd > saldo + 0.005) {
    throw err(
      422,
      "MONTO_EXCEDE_SALDO",
      `El monto supera el saldo pendiente (USD ${saldo.toFixed(2)}).`,
      {
        detalles: [{ campo: "monto", mensaje: `Máximo USD ${saldo.toFixed(2)}.` }],
      },
    );
  }
}

/**
 * URL de descarga del comprobante en la demo: un HTML imprimible como blob
 * (no hay Chromium para generar el PDF). En el backend real es un PDF firmado.
 */
function urlReciboDemo(html: string): string {
  const tipo = "text/html;charset=utf-8";
  try {
    if (
      typeof Blob !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      return URL.createObjectURL(new Blob([html], { type: tipo }));
    }
  } catch {
    // Entorno sin Blob (pruebas): cae al data URL.
  }
  return `data:${tipo},${encodeURIComponent(html)}`;
}

/** Comprobante imprimible de la demo, con los datos del abono. */
function htmlReciboDemo(pago: Pago, reserva: Reserva | undefined): string {
  const escapar = (valor: unknown) =>
    String(valor ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const saldo = reserva ? saldoPendienteUsd(reserva) : 0;
  const total = reserva ? Number.parseFloat(reserva.total_usd || "0") : 0;
  const pagado = total - saldo;
  const abonos = db().pagos.filter(
    (p) => p.reserva_id === pago.reserva_id && p.estado !== "anulado",
  );
  const numero = abonos.findIndex((p) => p.id === pago.id) + 1;
  const titular = reserva?.pasajeros.find((p) => p.es_titular)?.nombre ?? "";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Comprobante ${escapar(reserva?.codigo ?? "")}</title>
<style>
  body{font-family:Helvetica,Arial,sans-serif;color:#1f2937;margin:32px;font-size:13px}
  h1{font-size:20px;color:#1e3a8a;margin:0 0 4px}
  .muted{color:#6b7280;font-size:12px}
  .caja{border:1px solid #dbeafe;background:#f8fbff;border-radius:10px;padding:16px;margin:20px 0}
  .monto{font-size:26px;font-weight:800;color:#1e3a8a}
  table{width:100%;border-collapse:collapse;margin-top:12px}
  td{padding:6px 0;border-bottom:1px solid #f3f4f6}
  td:last-child{text-align:right;font-weight:600}
  .pie{margin-top:28px;color:#9ca3af;font-size:11px;text-align:center}
</style></head><body>
  <h1>Comprobante de pago</h1>
  <div class="muted">REC-${escapar(reserva?.codigo ?? reserva?.ref_corta ?? "")}-${String(numero).padStart(2, "0")}</div>
  <div class="caja">
    <div class="muted">Monto recibido</div>
    <div class="monto">${escapar(pago.moneda)} ${escapar(pago.monto)}</div>
  </div>
  <table>
    <tr><td>Reserva</td><td>${escapar(reserva?.codigo ?? reserva?.ref_corta ?? "")}</td></tr>
    <tr><td>Titular</td><td>${escapar(titular)}</td></tr>
    <tr><td>Método</td><td>${escapar(pago.metodo)}</td></tr>
    <tr><td>Referencia</td><td>${escapar(pago.referencia || "—")}</td></tr>
    <tr><td>Fecha del pago</td><td>${escapar(pago.fecha_pago)}</td></tr>
    <tr><td>Abono</td><td>N.º ${numero}</td></tr>
    <tr><td>Total</td><td>USD ${escapar(total.toFixed(2))}</td></tr>
    <tr><td>Pagado</td><td>USD ${escapar(pagado.toFixed(2))}</td></tr>
    <tr><td>Saldo pendiente</td><td>USD ${escapar(saldo.toFixed(2))}</td></tr>
  </table>
  <p class="pie">Comprobante de demostración generado por la agencia.<br>Conserve este comprobante como constancia del pago.</p>
</body></html>`;
}

/**
 * Convierte el hold de la reserva en venta: los cupos retenidos pasan a
 * vendidos (como hace el backend al confirmar). Llamar sólo en la transición
 * a `confirmada` para no vender dos veces.
 */
function venderCupos(r: Reserva): void {
  const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
  if (!fecha) return;
  const n = r.pasajeros.length;
  fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - n);
  fecha.cupos_vendidos += n;
}

function opcionesAgotadas(r: Reserva): Record<string, boolean> {
  const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
  const resultado: Record<string, boolean> = {};
  if (!fecha) return resultado;
  for (const op of fecha.opciones_cupo) {
    if (op.agotados >= op.cupo) resultado[`${op.campo_id}:${op.opcion}`] = true;
  }
  return resultado;
}

/**
 * Contexto de la salida que acompaña a la reserva pública: el tour, la fecha,
 * las tarifas y el snapshot del formulario (RF-3.7). El cliente lo muestra tal
 * cual; nunca lo calcula.
 */
function contextoDeSalida(r: Reserva): {
  tour?: Tour;
  fecha?: FechaTour;
  tarifas?: TarifaPublica[];
  politica_cancelacion?: PoliticaCancelacion;
  config?: Configuracion;
  formulario?: Formulario;
  opciones_agotadas?: Record<string, boolean>;
} {
  const datos = db();
  const fecha = datos.fechas.find((f) => f.id === r.fecha_tour_id);
  const tour = fecha ? datos.tours.find((t) => t.id === fecha.tour_id) : undefined;
  const formulario = datos.formularios.find((f) => f.id === r.formulario_id);
  const politica = tour
    ? datos.politicas.find((p) => p.id === tour.politica_cancelacion_id)
    : undefined;

  // El cliente nunca ve precios unitarios ni campos `extra` (toldos): el
  // precio lo fija la agencia y el cliente solo ve el total.
  const tarifas = datos.tarifas
    .filter((t) => t.fecha_tour_id === r.fecha_tour_id)
    .map(({ precio_usd: _precio, ...t }) => t);
  const formularioPublico = formulario
    ? {
        ...formulario,
        definicion: {
          ...formulario.definicion,
          campos: camposPublicosDe(r).map((c) => {
            const { precio_usd: _p, ...resto } = c;
            return {
              ...resto,
              ...(c.opciones
                ? {
                    opciones: c.opciones.map((o) => {
                      const { extra_usd: _eo, ...opcion } = o;
                      return opcion;
                    }),
                  }
                : {}),
            };
          }),
        },
      }
    : undefined;

  return {
    ...(tour ? { tour } : {}),
    ...(fecha ? { fecha } : {}),
    tarifas,
    ...(politica ? { politica_cancelacion: politica } : {}),
    config: datos.config,
    ...(formularioPublico ? { formulario: formularioPublico } : {}),
    opciones_agotadas: opcionesAgotadas(r),
  };
}

// ---------------------------------------------------------------------------
// Validaciones del servidor
// ---------------------------------------------------------------------------

function validarVersion(r: Reserva, version: number): void {
  if (typeof version === "number" && version !== r.version) {
    throw err(
      409,
      "VERSION_DESACTUALIZADA",
      "Se actualizó en otro dispositivo. Revisamos tus datos.",
    );
  }
}

function validarReservaAbierta(r: Reserva): void {
  if (r.estado === "cancelada" || r.estado === "expirada" || r.estado === "completada") {
    throw err(409, "RESERVA_CERRADA", "Esta reserva ya está cerrada.");
  }
}

function validarHold(r: Reserva): void {
  if (!r.expira_en) return;
  // Ya no se congela el hold: un pago reportado (acuse) no detiene el
  // vencimiento de la reserva.
  if (new Date(r.expira_en).getTime() < Date.now() && r.estado !== "confirmada") {
    // Liberar cupos retenidos al expirar
    const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
    if (fecha && r.pasajeros.length > 0) {
      fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - r.pasajeros.length);
    }

    r.estado = "expirada";
    r.paso_actual = "cerrada";
    r.motivo_cierre = "expiracion";
    guardarReserva(r);
    throw err(
      410,
      "RESERVA_EXPIRADA",
      "El tiempo para completar esta reserva terminó. Escríbenos por WhatsApp.",
    );
  }
}

function tocar(r: Reserva): void {
  r.version += 1;
  r.ultima_actividad_en = ahoraIso();
  guardarReserva(r);
}

function titularDe(r: Reserva): Pasajero {
  const t = r.pasajeros.find((p) => p.es_titular);
  if (!t) throw err(422, "VALIDACION", "No encontramos al titular de la reserva.");
  return t;
}

function fechaSalidaDe(r: Reserva): string {
  return db().fechas.find((f) => f.id === r.fecha_tour_id)?.fecha_salida ?? ahoraIso().slice(0, 10);
}

/**
 * Datos mínimos de cada pasajero para avanzar (espejo del backend
 * `validarPasajerosCompletos`): corre en todas las compuertas, no sólo al
 * completar el paso de acompañantes.
 */
function pasajerosIncompletos(r: Reserva): DetalleError[] {
  const detalles: DetalleError[] = [];
  const politica = db().config.documento_menores ?? "opcional";
  for (const p of r.pasajeros) {
    if (!p.nombre) {
      detalles.push({
        campo: "nombre",
        pasajero_ref: p.ref_cliente,
        mensaje: "Escribe el nombre del pasajero.",
      });
    }
    // Política: cada pasajero viaja con su documento fotografiado.
    if (!p.documento_imagen_id) {
      detalles.push({
        campo: "documento_imagen",
        pasajero_ref: p.ref_cliente,
        mensaje: "Sube la foto del documento de identidad.",
      });
    }
    const esMenor = (edadEn(p.fecha_nacimiento, fechaSalidaDe(r)) ?? 99) < 18;
    if (!p.fecha_nacimiento) {
      detalles.push({
        campo: "fecha_nacimiento",
        pasajero_ref: p.ref_cliente,
        mensaje: "Escribe la fecha de nacimiento.",
      });
    } else if (!esMenor || politica === "obligatorio") {
      if (!p.documento) {
        detalles.push({
          campo: "documento",
          pasajero_ref: p.ref_cliente,
          mensaje: "Escribe el número de documento.",
        });
      }
    }
  }
  return detalles;
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

const publica: ApiSurface["publica"] = {
  async reserva(token: string) {
    const datos = db();
    let id = datos.enlaces[token];

    // Si no está en la base de datos mock, buscar en localStorage (para demo desde admin)
    if (!id && token.startsWith("demo-")) {
      try {
        const clave = `mock_token_${token}`;
        const sessionData = localStorage.getItem(clave);
        if (sessionData) {
          // Para la demo, usamos un ID fijo
          id = "demo-reserva-id";
        }
      } catch {
        // Si localStorage falla, continuamos
      }
    }

    if (!id) {
      throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    }

    // Si es un token demo, crear una reserva mock al vuelo
    let r = datos.reservas.find((x) => x.id === id);
    if (!r && token.startsWith("demo-")) {
      try {
        const clave = `mock_token_${token}`;
        const sessionData = localStorage.getItem(clave);
        if (sessionData) {
          const data = JSON.parse(sessionData);
          // Usar el token como parte del ID para que cada demo tenga su propia reserva
          const uniqueId = `demo-reserva-${token}`;
          // El formulario sale del tour de la fecha elegida, igual que en
          // `crearReserva`; sin esto las preguntas del tour nunca cargan.
          const fechaDemo = datos.fechas.find((f) => f.id === data.fecha_id);
          const tourDemo = datos.tours.find((t) => t.id === (fechaDemo?.tour_id ?? data.tour_id));
          // Crear pasajero titular inicial para la demo
          const titularDemo: Pasajero = {
            ref_cliente: crypto.randomUUID(),
            es_titular: true,
            nombre: "",
            tipo_doc: "V",
            documento: "",
            fecha_nacimiento: "",
            categoria: "Adulto",
            respuestas: {},
          };
          r = {
            id: uniqueId,
            codigo: `VJ-2026-${(datos.reservas.length + 1).toString().padStart(5, "0")}`,
            ref_corta: "DEMO123",
            tour_id: data.tour_id,
            fecha_tour_id: data.fecha_id,
            formulario_id: tourDemo?.formulario_id ?? "",
            estado: "enlace_creado",
            paso_actual: "paso_registro",
            expira_en: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            pasajeros: [titularDemo],
            respuestas_globales: {},
            total_usd: "0",
            saldo_usd: "0",
            tasa_aplicada: null,
            version: 1,
            estado_pago: "sin_pago",
            creado_en: data.creado_en || new Date().toISOString(),
            ultima_actividad_en: data.creado_en || new Date().toISOString(),
            titular: null,
            acompanantes: [],
            respuestas: {},
            created_at: data.creado_en || new Date().toISOString(),
            updated_at: data.creado_en || new Date().toISOString(),
          };
          datos.reservas.push(r);
          datos.enlaces[token] = uniqueId;
        }
      } catch {
        // Si falla, continuamos
      }
    }

    if (!r) {
      throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    }

    // El ENLACE caduca si el cliente nunca inició el registro (RF-4.4):
    // eso es un 410 y lleva a la pantalla P-10 «Tu enlace venció».
    const enlaceVencido =
      r.estado === "enlace_creado" &&
      r.expira_en !== null &&
      new Date(r.expira_en).getTime() < Date.now();
    if (enlaceVencido) {
      throw err(410, "ENLACE_VENCIDO", "Tu enlace venció.");
    }

    // La RESERVA expirada por el hold sí devuelve 200 con `cerrada`: el
    // cliente ve la pantalla P-12 con el motivo del cierre (Spec §4.2).
    if (r.estado === "expirada" && !r.motivo_cierre) {
      r.motivo_cierre = "expiracion";
      guardarReserva(r);
    }

    if (
      r.expira_en &&
      r.estado !== "confirmada" &&
      ["en_registro", "pendiente_firma", "pendiente_pago"].includes(r.estado) &&
      new Date(r.expira_en).getTime() < Date.now()
    ) {
      // Liberar cupos retenidos al expirar
      const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
      if (fecha && r.pasajeros.length > 0) {
        fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - r.pasajeros.length);
      }

      r.estado = "expirada";
      r.paso_actual = "cerrada";
      r.motivo_cierre = "expiracion";
      guardarReserva(r);
    }

    return { reserva: r, progreso: computarProgreso(r), ...contextoDeSalida(r) };
  },

  async iniciar(token, body) {
    return conIdempotencia("", async () => {
      const r = buscarReservaPorToken(token);
      if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
      if (r.estado !== "enlace_creado") {
        return { reserva_id: r.id, ya_iniciada: true };
      }
      if (!body.acepta_aviso_privacidad) {
        throw err(
          422,
          "VALIDACION",
          "Necesitamos que aceptes el aviso de privacidad para continuar.",
          {
            detalles: [
              { campo: "acepta_aviso_privacidad", mensaje: "Marca la casilla para continuar." },
            ],
          },
        );
      }

      // Crear pasajero titular inicial si no existe
      if (!r.pasajeros.find((p) => p.es_titular)) {
        const titularInicial: Pasajero = {
          ref_cliente: crypto.randomUUID(),
          es_titular: true,
          nombre: "",
          tipo_doc: "V",
          documento: "",
          fecha_nacimiento: "",
          categoria: "Adulto",
          respuestas: {},
        };
        r.pasajeros.push(titularInicial);
      }

      r.estado = "en_registro";
      r.paso_actual = "titular";
      tocar(r);
      return { reserva_id: r.id, ya_iniciada: false };
    });
  },

  async guardarTitular(token, datos: DatosTitular, version) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReservaAbierta(r);
    validarHold(r);
    validarVersion(r, version);

    const detalles: DetalleError[] = [];
    const nombre = validarNombre(datos.nombre);
    if (!nombre.ok)
      detalles.push({ campo: "nombre", mensaje: nombre.mensaje ?? "Revisa el nombre." });
    const documento = datos.documento.replace(/\D/g, "");
    if (documento.length < 5) {
      detalles.push({ campo: "documento", mensaje: "Escribe un número de documento válido." });
    }
    const correo = validarCorreo(datos.correo);
    if (!correo.ok)
      detalles.push({ campo: "correo", mensaje: correo.mensaje ?? "Revisa el correo." });
    const telefono = validarTelefono(datos.telefono);
    if (!telefono.ok) {
      detalles.push({ campo: "telefono", mensaje: telefono.mensaje ?? "Revisa el teléfono." });
    }
    if (!datos.fecha_nacimiento) {
      detalles.push({ campo: "fecha_nacimiento", mensaje: "Escribe la fecha de nacimiento." });
    }

    const edad = edadEn(datos.fecha_nacimiento, fechaSalidaDe(r));
    if (edad !== null && edad < 18) {
      throw err(
        422,
        "TITULAR_MENOR_DE_EDAD",
        "El titular debe ser mayor de 18 años. Pide a un adulto responsable que haga la reserva.",
        {
          detalles: [
            {
              campo: "fecha_nacimiento",
              mensaje:
                "El titular debe ser mayor de 18 años. Pide a un adulto responsable que haga la reserva.",
            },
          ],
        },
      );
    }

    const otros = r.pasajeros
      .filter((p) => !p.es_titular)
      .map((p) => ({ tipo_doc: p.tipo_doc, documento: p.documento }));
    const duplicado = validarDocumentosUnicos([{ tipo_doc: datos.tipo_doc, documento }, ...otros]);
    if (!duplicado.ok) {
      throw err(422, "DOCUMENTO_DUPLICADO", "Este documento ya está en la reserva.", {
        detalles: [{ campo: "documento", mensaje: "Este documento ya está en la reserva." }],
      });
    }

    if (detalles.length > 0) {
      throw err(422, "VALIDACION", "Revisa los datos marcados antes de continuar.", { detalles });
    }

    // Crear titular si no existe (para compatibilidad con reservas ya iniciadas)
    let titular = r.pasajeros.find((p) => p.es_titular);
    if (!titular) {
      titular = {
        ref_cliente: crypto.randomUUID(),
        es_titular: true,
        nombre: "",
        tipo_doc: "V",
        documento: "",
        fecha_nacimiento: "",
        categoria: "Adulto",
        respuestas: {},
      };
      r.pasajeros.push(titular);
    }

    titular.nombre = datos.nombre.trim();
    titular.tipo_doc = datos.tipo_doc;
    titular.documento = documento;
    titular.fecha_nacimiento = datos.fecha_nacimiento;
    titular.categoria = categoriaDe(titular, r);
    titular.respuestas = titular.respuestas ?? {};
    (titular as Pasajero & { telefono?: string; correo?: string }).telefono = datos.telefono;
    (titular as Pasajero & { telefono?: string; correo?: string }).correo = datos.correo;
    (
      titular as Pasajero & {
        contacto_emergencia_nombre?: string;
        contacto_emergencia_telefono?: string;
      }
    ).contacto_emergencia_nombre = datos.contacto_emergencia_nombre;
    (
      titular as Pasajero & {
        contacto_emergencia_nombre?: string;
        contacto_emergencia_telefono?: string;
      }
    ).contacto_emergencia_telefono = datos.contacto_emergencia_telefono;
    // Foto del documento: sólo se procesa si viene en esta llamada.
    const fotoTitular = guardarFotoDocumento(datos.documento_imagen);
    if (fotoTitular !== undefined) titular.documento_imagen_id = fotoTitular;

    // Si el correo cambia respecto al verificado, la verificación se pierde
    // — salvo que ese correo ya se haya verificado antes con el mismo
    // documento en otra reserva (misma regla que el backend).
    const correoTitular = datos.correo.trim().toLowerCase();
    if (db().config.correo_habilitado !== false) {
      if ((r.correo_verificado ?? "").trim().toLowerCase() !== correoTitular) {
        r.correo_verificado = null;
        const heredada = db().reservas.some(
          (otra) =>
            otra.id !== r.id &&
            (otra.correo_verificado ?? "").trim().toLowerCase() === correoTitular &&
            otra.pasajeros.some(
              (p) =>
                p.es_titular &&
                p.tipo_doc === datos.tipo_doc &&
                p.documento === documento &&
                ((p as Pasajero & { correo?: string }).correo ?? "").trim().toLowerCase() ===
                  correoTitular,
            ),
        );
        if (correoTitular && heredada) r.correo_verificado = correoTitular;
      }
    }

    tocar(r);
    return {
      version: r.version,
      documento_imagen_id: titular.documento_imagen_id ?? null,
      correo_verificado: r.correo_verificado ?? null,
    };
  },

  async datosPorDocumento(token, body) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    const documento = String(body.documento ?? "").replace(/\D/g, "");
    if (documento.length < 5) {
      throw err(422, "VALIDACION", "Escribe un número de documento válido.", {
        detalles: [{ campo: "documento", mensaje: "Escribe un número de documento válido." }],
      });
    }
    // Cualquier pasajero previo (de cualquier reserva, excluyendo la actual),
    // el más reciente primero.
    const previo = db()
      .reservas.flatMap((reserva) =>
        reserva.pasajeros.map((p) => ({
          reserva,
          pasajero: p as Pasajero & Record<string, unknown>,
        })),
      )
      .filter(
        (x) =>
          x.reserva.id !== r.id &&
          x.pasajero.tipo_doc === body.tipo_doc &&
          x.pasajero.documento === documento,
      )
      .sort((a, b) =>
        b.reserva.ultima_actividad_en.localeCompare(a.reserva.ultima_actividad_en),
      )[0];
    if (!previo) return { encontrado: false };
    const p = previo.pasajero;
    return {
      encontrado: true,
      datos: {
        nombre: p.nombre || null,
        fecha_nacimiento: (p.fecha_nacimiento as string) || null,
        telefono: (p.telefono as string) ?? null,
        correo: (p.correo as string) ?? null,
        contacto_emergencia_nombre: (p.contacto_emergencia_nombre as string) ?? null,
        contacto_emergencia_telefono: (p.contacto_emergencia_telefono as string) ?? null,
      },
    };
  },

  async solicitarOtp(_token, body) {
    const email = String(body.email ?? "")
      .trim()
      .toLowerCase();
    if (!email) {
      throw err(422, "VALIDACION", "Escribe tu correo electrónico.", {
        detalles: [{ campo: "correo", mensaje: "Escribe tu correo electrónico." }],
      });
    }
    if (db().config.correo_habilitado === false) {
      throw err(409, "CORREO_DESHABILITADO", "Las funciones de correo están deshabilitadas.");
    }
    return {
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      cooldownSeconds: 60,
      enviado: false,
      codigo_dev: "123456",
    };
  },

  async verificarOtp(token, body) {
    const email = String(body.email ?? "")
      .trim()
      .toLowerCase();
    const codigo = String(body.codigo ?? "").trim();
    if (!email || !/^\d{6}$/.test(codigo)) {
      throw err(422, "VALIDACION", "Escribe el código de 6 dígitos.", {
        detalles: [{ campo: "correo", mensaje: "Escribe el código de 6 dígitos." }],
      });
    }
    if (db().config.correo_habilitado === false) {
      throw err(409, "CORREO_DESHABILITADO", "Las funciones de correo están deshabilitadas.");
    }
    if (codigo !== "123456") {
      throw err(422, "OTP_INVALIDO", "El código no es correcto.", {
        detalles: [{ campo: "correo", mensaje: "El código no es correcto." }],
      });
    }
    // Como el backend: el correo queda verificado en la reserva.
    const r = buscarReservaPorToken(token);
    if (r) {
      r.correo_verificado = email;
      guardarReserva(r);
    }
    return { verificado: true };
  },

  async guardarAcompanantes(token, pasajeros, version) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReservaAbierta(r);
    validarVersion(r, version);

    const max = db().config.max_pasajeros_reserva ?? 10;
    if (pasajeros.length > max) {
      throw err(422, "VALIDACION", `Esta reserva admite hasta ${max} pasajeros.`, {
        detalles: [{ campo: "pasajeros", mensaje: `Máximo ${max} pasajeros por reserva.` }],
      });
    }

    const documentos = pasajeros.map((p) => ({ tipo_doc: p.tipo_doc, documento: p.documento }));
    const duplicado = validarDocumentosUnicos(documentos);
    if (!duplicado.ok) {
      throw err(422, "DOCUMENTO_DUPLICADO", "Este documento ya está en la reserva.", {
        detalles: [{ campo: "pasajeros", mensaje: "Este documento ya está en la reserva." }],
      });
    }

    const titulares = r.pasajeros.filter((p) => p.es_titular);
    const titular = titulares[0];
    if (!titular) {
      throw err(422, "VALIDACION", "No encontramos al titular de la reserva.");
    }
    const pasajerosAnteriores = r.pasajeros.length;
    // El cliente envía el reemplazo completo. El titular es el pasajero 1 y
    // lo identifica el servidor: nunca se duplica ni se elimina desde aquí.
    const entranteTitular = pasajeros.find((p) => p.es_titular);
    if (entranteTitular) {
      if (entranteTitular.ref_cliente && entranteTitular.ref_cliente !== titular.ref_cliente) {
        // El cliente generó su propio identificador: lo adoptamos y migramos
        // las respuestas que ya tuvieran esa clave.
        const refViejo = titular.ref_cliente;
        titular.ref_cliente = entranteTitular.ref_cliente;
        const respuestasTitular = r.pasajeros.find((p) => p.ref_cliente === refViejo)?.respuestas;
        if (respuestasTitular) titular.respuestas = { ...respuestasTitular, ...titular.respuestas };
        if (r.respuestas_globales[refViejo] !== undefined) {
          r.respuestas_globales[titular.ref_cliente] = r.respuestas_globales[refViejo];
          delete r.respuestas_globales[refViejo];
        }
      }
      titular.nombre = entranteTitular.nombre || titular.nombre;
      titular.tipo_doc = entranteTitular.tipo_doc;
      titular.documento = entranteTitular.documento || titular.documento;
      titular.fecha_nacimiento = entranteTitular.fecha_nacimiento || titular.fecha_nacimiento;
      const fotoTitular = guardarFotoDocumento(entranteTitular.documento_imagen);
      if (fotoTitular !== undefined) titular.documento_imagen_id = fotoTitular;
    }

    const companions = pasajeros
      .filter((p) => !p.es_titular && p.ref_cliente !== titular.ref_cliente)
      .map((p) => {
        // La foto se procesa aparte: en el pasajero guardado sólo queda el
        // id del archivo (nunca el base64).
        const foto = guardarFotoDocumento(p.documento_imagen);
        const { documento_imagen: _fotoEnviada, ...sinFoto } = p;
        const previo = r.pasajeros.find((x) => x.ref_cliente === p.ref_cliente);
        return {
          ...sinFoto,
          es_titular: false,
          categoria: categoriaDe(p, r),
          documento_imagen_id:
            foto !== undefined
              ? foto
              : (previo?.documento_imagen_id ?? p.documento_imagen_id ?? null),
        };
      });

    r.pasajeros = [titular, ...companions];

    // Reajusta los cupos retenidos si cambió el tamaño del grupo, solo si ya hay hold activo
    const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
    if (
      fecha &&
      fecha.estado === "publicada" &&
      r.expira_en &&
      ["pendiente_firma", "pendiente_pago"].includes(r.estado)
    ) {
      const diferencia = r.pasajeros.length - pasajerosAnteriores;
      if (diferencia !== 0) {
        fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos + diferencia);
      }
    }

    tocar(r);
    return { version: r.version, pasajeros: r.pasajeros };
  },

  async guardarRespuestas(token, respuestas: RespuestasFormulario, version) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReservaAbierta(r);
    validarVersion(r, version);
    // Los puntos de referencia (p. ej. los específicos de Caracas) no se
    // guardan como respuesta; la pseudo-opción `caracas` sí.
    validarPuntosSeleccionables(r, respuestas.globales ?? {}, respuestas.por_pasajero ?? {});

    const refsConocidos = new Set(r.pasajeros.map((p) => p.ref_cliente));
    for (const ref of Object.keys(respuestas.por_pasajero)) {
      if (!refsConocidos.has(ref)) {
        throw err(422, "VALIDACION", "Hay respuestas que no corresponden a la reserva.", {
          detalles: [{ campo: "por_pasajero", mensaje: `Pasajero desconocido: ${ref}` }],
        });
      }
    }

    r.respuestas_globales = { ...r.respuestas_globales, ...respuestas.globales };
    for (const pasajero of r.pasajeros) {
      const nuevas = respuestas.por_pasajero[pasajero.ref_cliente];
      if (nuevas) pasajero.respuestas = { ...pasajero.respuestas, ...nuevas };
    }
    tocar(r);
    return { version: r.version };
  },

  async completarPaso(token, paso, payload, version) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReservaAbierta(r);
    validarHold(r);
    validarVersion(r, version);

    const detalles: DetalleError[] = [];

    if (paso === "titular") {
      const t = titularDe(r);
      if (!t.nombre) detalles.push({ campo: "nombre", mensaje: "Escribe el nombre completo." });
      if (!t.documento)
        detalles.push({ campo: "documento", mensaje: "Escribe el número de documento." });
      if (!t.fecha_nacimiento)
        detalles.push({ campo: "fecha_nacimiento", mensaje: "Escribe la fecha de nacimiento." });
      if (!t.documento_imagen_id) {
        detalles.push({
          campo: "documento_imagen",
          mensaje: "Sube la foto del documento de identidad.",
        });
      }
      // El correo del titular debe estar verificado por OTP (como el backend).
      if (db().config.correo_habilitado !== false) {
        const correoTitular = (t.correo ?? "").trim().toLowerCase();
        if (!correoTitular || (r.correo_verificado ?? "").trim().toLowerCase() !== correoTitular) {
          detalles.push({
            campo: "correo",
            mensaje: "Verifica tu correo electrónico para continuar.",
          });
        }
      }
    }

    if (paso === "acompanantes") {
      detalles.push(...pasajerosIncompletos(r));
    }

    if (paso === "preguntas" || paso === "resumen") {
      // Un pasajero agregado después de completar "Tu grupo" también debe
      // tener sus datos: el paso completado no vuelve a validarlo.
      detalles.push(...pasajerosIncompletos(r));
    }

    if (paso === "preguntas") {
      const formulario = formularioDe(r);
      if (formulario) {
        const { validarFormulario } = await import("@/lib/domain/form-engine");
        const ctx = {
          campos: camposPublicosDe(r),
          globales: r.respuestas_globales,
          porPasajero: Object.fromEntries(r.pasajeros.map((p) => [p.ref_cliente, p.respuestas])),
          categorias: Object.fromEntries(r.pasajeros.map((p) => [p.ref_cliente, p.categoria])),
          agotadas: opcionesAgotadas(r),
        };
        const validacion = validarFormulario(ctx);
        for (const e of validacion.errores) {
          detalles.push({ campo: e.campo, pasajero_ref: e.pasajero_ref, mensaje: e.mensaje });
        }
      }
    }

    if (paso === "terminos") {
      if (!payload["scroll_completo"]) {
        detalles.push({
          campo: "scroll_completo",
          mensaje: "Desplázate hasta el final de los términos.",
        });
      }
      if (!payload["versionTerminosId"]) {
        detalles.push({
          campo: "versionTerminosId",
          mensaje: "No se identificó la versión de términos.",
        });
      }
    }

    if (detalles.length > 0) {
      throw err(422, "VALIDACION", "Revisa los datos marcados antes de continuar.", { detalles });
    }

    const siguiente: Record<string, string> = {
      titular: "acompanantes",
      acompanantes: "preguntas",
      preguntas: "resumen",
    };
    if (siguiente[paso]) {
      r.paso_actual = siguiente[paso] as Reserva["paso_actual"];
      if (r.estado === "enlace_creado") r.estado = "en_registro";
    }
    if (paso === "resumen") {
      r.paso_actual = "terminos";
      r.estado = "pendiente_firma";
      if (!r.expira_en) r.expira_en = horasDesde(db().config.hold_horas ?? 24);
    }
    if (paso === "terminos") {
      r.paso_actual = "firma";
      r.estado = "pendiente_firma";
      if (!r.expira_en) r.expira_en = horasDesde(db().config.hold_horas ?? 24);
      if (payload["versionTerminosId"]) {
        r.terminos_version_id = payload["versionTerminosId"] as string;
      }
    }
    // `paso === "firma"`: la firma se registra en `firmar`, que confirma la
    // reserva y genera el voucher (el flujo ya no tiene paso de pago).

    tocar(r);
    return { version: r.version, paso_actual: r.paso_actual, progreso: computarProgreso(r) };
  },

  async resumen(token) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    return construirResumen(r);
  },

  async confirmarResumen(token, body, idempotencyKey) {
    return conIdempotencia(idempotencyKey, async () => {
      const r = buscarReservaPorToken(token);
      if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
      validarReservaAbierta(r);
      validarHold(r);
      validarVersion(r, body.version);
      const incompletosResumen = pasajerosIncompletos(r);
      if (incompletosResumen.length > 0) {
        throw err(422, "VALIDACION", "Revisa los datos marcados antes de continuar.", {
          detalles: incompletosResumen,
        });
      }
      if (!body.acepta_politica) {
        throw err(422, "VALIDACION", "Necesitamos que aceptes la política de cancelación.", {
          detalles: [{ campo: "acepta_politica", mensaje: "Marca la casilla para continuar." }],
        });
      }

      const resumen = construirResumen(r);
      const totalVisto = toDecimalString(body.total_visto_usd);
      if (totalVisto !== resumen.total_usd) {
        throw err(409, "PRECIO_CAMBIO", "El precio cambió. Revisa el total antes de confirmar.", {
          data: { total_usd: resumen.total_usd },
        });
      }

      const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
      if (fecha) {
        const disponibles = fecha.cupos_total - fecha.cupos_vendidos - fecha.cupos_retenidos;
        if (disponibles < r.pasajeros.length) {
          throw err(409, "SIN_CUPO", "Ya no hay cupos suficientes para tu grupo.");
        }
        if (fecha.estado !== "publicada") {
          throw err(409, "FECHA_CERRADA", "Esta salida ya no está disponible.");
        }
      }

      r.estado = "pendiente_firma";
      r.paso_actual = "firma";
      r.expira_en = r.expira_en ?? horasDesde(db().config.hold_horas ?? 24);
      r.total_usd = resumen.total_usd;
      r.saldo_usd = resumen.saldo_usd;
      const calculo = calculoAdministrado(r);
      r.subtotal_usd = calculo.subtotal_usd;
      r.adicionales_usd = calculo.adicionales_usd;
      r.descuentos_usd = calculo.descuento_usd;
      r.desglose = { origen: "administrado", ...calculo };

      // Retener cupos al confirmar el resumen (hold)
      if (fecha && r.pasajeros.length > 0) {
        fecha.cupos_retenidos += r.pasajeros.length;
      }

      tocar(r);

      const resultado: ResultadoConfirmar = {
        total_usd: resumen.total_usd,
        expira_en: r.expira_en,
        version: r.version,
      };
      return resultado;
    });
  },

  async terminos(token) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    const terminos = db().terminos.find((t) => t.activa);
    if (!terminos) throw err(404, "NO_ENCONTRADO", "No encontramos los términos publicados.");
    return terminos;
  },

  async firmar(token, body, idempotencyKey) {
    return conIdempotencia(idempotencyKey, async () => {
      const r = buscarReservaPorToken(token);
      if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
      validarReservaAbierta(r);
      validarHold(r);
      const incompletosFirma = pasajerosIncompletos(r);
      if (incompletosFirma.length > 0) {
        throw err(422, "VALIDACION", "Revisa los datos marcados antes de continuar.", {
          detalles: incompletosFirma,
        });
      }
      if (!body.scroll_completo) {
        throw err(
          422,
          "VALIDACION",
          "Desplázate hasta el final de los términos para poder firmar.",
        );
      }
      if (body.n_trazos < 1 || body.longitud_px < 150 || body.duracion_ms < 300) {
        throw err(
          422,
          "FIRMA_INVALIDA",
          "La firma es muy pequeña o muy corta. Firma ocupando más espacio.",
        );
      }
      const terminos = db().terminos.find((t) => t.activa);
      r.firma = {
        id: `firma_${r.id}`,
        hash_imagen: hashSimple(body.firma_png_base64),
        hash_documento: terminos?.hash ?? "",
        version_terminos_id: body.version_terminos_id || (terminos?.id ?? ""),
        firmada_en: ahoraIso(),
        ip: "192.0.2.10",
        user_agent: "demo/navegador",
        n_trazos: body.n_trazos,
        longitud_px: body.longitud_px,
        duracion_ms: body.duracion_ms,
        integridad: "ok",
        preview: body.firma_png_base64.slice(0, 200),
      };
      r.estado = "confirmada";
      r.paso_actual = "confirmada";
      r.expira_en = null;
      r.terminos_version_id = body.version_terminos_id;
      // La firma cierra el registro: cupo vendido + voucher (sin paso de pago).
      venderCupos(r);
      if (!r.voucher) {
        r.voucher = {
          id: `vou_${r.id}`,
          version: 1,
          estado: "generando",
          vigente: true,
          generado_en: ahoraIso(),
          verif_token: `qr_${r.id}`,
        };
        db().verificaciones[`qr_${r.id}`] = r.id;
      }
      tocar(r);
      console.log("Firma guardada, reserva actualizada a:", r.estado, r.paso_actual);
      notificar("reserva", "Reserva confirmada", `${r.codigo} firmó los términos.`, r.id);
      const resultado: ResultadoFirma = {
        ok: true,
        hash_imagen: r.firma.hash_imagen,
        firmada_en: r.firma.firmada_en,
        version: r.version,
      };
      return resultado;
    });
  },

  async metodosPago(token) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    const metodos = db()
      .metodos_pago.filter((m) => m.activo && m.id !== "efectivo")
      .sort((a, b) => a.orden - b.orden);
    const tasa = db().tasa.find((t) => t.vigente) ?? null;
    return { metodos, tasa_vigente: tasa };
  },

  async reportarPago(token, body: ReportePago, idempotencyKey) {
    return conIdempotencia(idempotencyKey, async () => {
      const r = buscarReservaPorToken(token);
      if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
      validarReservaAbierta(r);
      validarReportePagoCliente();

      const monto = toDecimalString(body.monto);
      const total = Number.parseFloat(r.total_usd || "0");
      const montoNum = Number.parseFloat(monto);
      // El control de sobrepago solo aplica cuando el total ya se conoce y
      // los montos están en la misma moneda (Spec P-08).
      const tasa = db().tasa.find((t) => t.vigente)?.valor ?? null;
      const montoEnUsd =
        body.moneda === "VES" && tasa ? montoNum / Number.parseFloat(tasa) : montoNum;
      if (total > 0 && body.moneda === "USD" && montoEnUsd > total * 2) {
        throw err(422, "VALIDACION", "Revisa el monto; parece demasiado alto.", {
          detalles: [{ campo: "monto", mensaje: "El monto reportado supera el doble del total." }],
        });
      }

      const pago: Pago = {
        id: `pgo_${(db().pagos.length + 1).toString(36)}`,
        reserva_id: r.id,
        metodo: body.metodo as Pago["metodo"],
        monto,
        moneda: body.moneda,
        tasa: tasa ?? null,
        fecha_pago: body.fecha_pago,
        referencia: body.referencia,
        estado: "reportado",
        alertas: [],
        recibo_disponible: true,
        creado_en: ahoraIso(),
        ...(body.comprobante_nombre
          ? {
              comprobante: {
                nombre: body.comprobante_nombre,
                tipo: body.comprobante_tipo ?? "image/png",
                tamano: body.comprobante_tamano ?? 0,
                ...(body.comprobante_preview ? { preview: body.comprobante_preview } : {}),
              },
            }
          : {}),
      };

      // Anti-duplicado: método + referencia (D-05). El cliente no ve nada, el validador sí.
      const duplicado = db().pagos.find(
        (p) =>
          p.metodo === pago.metodo && p.referencia === pago.referencia && p.estado !== "anulado",
      );
      if (duplicado) {
        pago.duplicado_de_pago_id = duplicado.id;
        pago.alertas = [
          { codigo: "duplicado_referencia", mensaje: "Esta referencia ya se usó en otra reserva." },
        ];
      }

      db().pagos.unshift(pago);
      // Acuse del cliente: queda `reportado` sin cambiar el estado de la
      // reserva ni congelar el hold (ya no hay cola de validación).
      r.estado_pago = "reportado";
      if (!r.tasa_aplicada) r.tasa_aplicada = tasa ?? null;
      tocar(r);

      notificar("pago", "Pago reportado", `${r.codigo} reportó un pago por ${monto}.`, pago.id);
      return { pago_id: pago.id };
    });
  },

  async pagos(token) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    return db().pagos.filter((p) => p.reserva_id === r.id);
  },

  async solicitarCorreccion(token, pagoId, body) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReportePagoCliente();
    const pago = db().pagos.find((p) => p.id === pagoId && p.reserva_id === r.id);
    if (!pago) throw err(404, "NO_ENCONTRADO", "No encontramos ese pago.");
    if (body.referencia) pago.referencia = body.referencia;
    if (body.monto) pago.monto = toDecimalString(body.monto);
    if (body.comprobante) {
      pago.comprobante = {
        nombre: body.comprobante.nombre,
        tipo: body.comprobante.tipo,
        tamano: body.comprobante.tamano,
        ...(body.comprobante.preview ? { preview: body.comprobante.preview } : {}),
      };
    }
    pago.estado = "reportado";
    // Acuse corregido: no cambia el estado de la reserva (sin cola).
    r.estado_pago = "reportado";
    tocar(r);
    return { ok: true };
  },

  async voucher(token) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    if (r.estado === "cancelada" || r.estado === "expirada") {
      throw err(409, "RESERVA_CERRADA", "Esta reserva está cerrada.");
    }
    if (!r.voucher) {
      r.voucher = {
        id: `vou_${r.id}`,
        version: 1,
        estado: "generando",
        vigente: true,
        generado_en: ahoraIso(),
        verif_token: db().verificaciones
          ? (Object.keys(db().verificaciones).find((k) => db().verificaciones[k] === r.id) ??
            `qr_${r.id}`)
          : `qr_${r.id}`,
      };
      guardarReserva(r);
      return { estado: "generando" } satisfies ResultadoVoucher;
    }
    if (r.voucher.estado === "generando") {
      r.voucher.estado = "listo";
      r.voucher.url_descarga = `/descarga/voucher?t=${r.voucher.verif_token}`;
      guardarReserva(r);
    }
    return {
      estado: r.voucher.estado,
      ...(r.voucher.url_descarga ? { url_descarga: r.voucher.url_descarga } : {}),
      version: r.voucher.version,
    } satisfies ResultadoVoucher;
  },

  async reabrirEdicion(token, motivo) {
    const r = buscarReservaPorToken(token);
    if (!r) throw err(404, "ENLACE_INVALIDO", "Este enlace no es válido.");
    validarReservaAbierta(r);
    if (!["pendiente_firma", "pendiente_pago", "pago_en_verificacion"].includes(r.estado)) {
      throw err(409, "TRANSICION_INVALIDA", "Ahora mismo no puedes editar esta reserva.");
    }
    r.estado = "en_registro";
    r.paso_actual = "titular";
    delete r.firma;
    r.expira_en = horasDesde(db().config.hold_horas ?? 24);
    tocar(r);
    return { version: r.version };
  },
};

function categoriaDe(pasajero: Pasajero, r: Reserva): Categoria {
  const fechaSalida = fechaSalidaDe(r);
  const edad = edadEn(pasajero.fecha_nacimiento, fechaSalida);
  if (edad === null) return "Adulto";
  const tarifas = db().tarifas.filter((t) => t.fecha_tour_id === r.fecha_tour_id);
  const encontrada = tarifas.find((t) => edad >= t.edad_min && edad <= t.edad_max);
  return encontrada?.categoria ?? "Adulto";
}

function hashSimple(texto: string): string {
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = (h * 33) ^ texto.charCodeAt(i);
  return Math.abs(h).toString(16).padStart(8, "0").repeat(8).slice(0, 64);
}

/** Referencia corta legible para el cliente (8 caracteres, ej. "K7M2QX9A"). */
const CARACTERES_REF = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function refCorta(): string {
  let salida = "";
  for (let i = 0; i < 8; i++) {
    salida += CARACTERES_REF[Math.floor(Math.random() * CARACTERES_REF.length)];
  }
  return salida;
}

// ---------------------------------------------------------------------------
// Sesión admin
// ---------------------------------------------------------------------------

const sesiones = new Map<string, Usuario>();
/** Notas internas de clientes (la ficha se arma a partir de las reservas). */
const notasCliente = new Map<string, string>();
/** Exportaciones XLSX simuladas (en producción las genera el worker del backend). */
const exportacionesMock = new Map<string, Exportacion>();

function usuarioActual(token?: string): Usuario {
  if (!token) throw err(401, "NO_AUTENTICADO", "Tu sesión expiró. Vuelve a entrar.");
  const u = sesiones.get(token);
  if (!u) throw err(401, "NO_AUTENTICADO", "Tu sesión expiró. Vuelve a entrar.");
  return u;
}

// ---------------------------------------------------------------------------
// API admin
// ---------------------------------------------------------------------------

const admin: ApiSurface["admin"] = {
  async login(body) {
    const datos = db();
    const credencial = CREDENCIALES.find(
      (c) => c.correo.toLowerCase() === body.correo.trim().toLowerCase(),
    );
    if (!credencial || credencial.password !== body.password) {
      throw err(401, "NO_AUTENTICADO", "Correo o contraseña incorrectos.");
    }
    const usuario = datos.usuarios.find((u) => u.correo === credencial.correo);
    if (!usuario || !usuario.activo) {
      throw err(401, "NO_AUTENTICADO", "Correo o contraseña incorrectos.");
    }
    const token = `tok_${Math.random().toString(36).slice(2)}`;
    sesiones.set(token, usuario);
  },

  async recuperar() {
    return { ok: true };
  },

  async restablecer() {
    return { ok: true };
  },

  async renovar() {
    // La API simulada no usa refresh cookies: siempre hay "sesión" activa.
    return { ok: true };
  },

  async estadoSetup() {
    // La demo siempre tiene usuarios precreados: no necesita onboarding.
    return { requiere_onboarding: false };
  },

  async iniciarSetup(_body: {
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
    // Sin onboarding en la demo: el alta real la hace el backend.
  },

  async yo() {
    return { usuario: db().usuarios[0] as Usuario };
  },

  async notificaciones() {
    return db().notificaciones;
  },

  async marcarNotificacionLeida(id: string) {
    const n = db().notificaciones.find((x) => x.id === id);
    if (n) n.leida = true;
    return { ok: true };
  },

  async dashboard() {
    const datos = db();
    const porEstado = new Map<EstadoReserva, number>();
    for (const r of datos.reservas) porEstado.set(r.estado, (porEstado.get(r.estado) ?? 0) + 1);

    const ocupacion = datos.fechas
      .filter((f) => f.estado === "publicada")
      .sort((a, b) => a.fecha_salida.localeCompare(b.fecha_salida))
      .slice(0, 6)
      .map((f) => ({
        fecha_tour_id: f.id,
        tour: datos.tours.find((t) => t.id === f.tour_id)?.nombre ?? "Tour",
        fecha: f.fecha_salida,
        hora: f.hora_salida,
        vendidos: f.cupos_vendidos,
        retenidos: f.cupos_retenidos,
        total: f.cupos_total,
      }));

    // Reservas firmadas que la agencia todavía no confirma (ya no hay cola de
    // pagos por validar).
    const porConfirmar = datos.reservas.filter((r) => r.estado === "pendiente_pago");
    const masAntiguo = porConfirmar.length
      ? Math.max(
          ...porConfirmar.map((r) =>
            Math.max(
              0,
              Math.round((Date.now() - new Date(r.ultima_actividad_en).getTime()) / 60000),
            ),
          ),
        )
      : 0;

    const ingresos = datos.pagos
      .filter((p) => p.estado === "aprobado")
      .reduce((acc, p) => acc + Math.round(Number.parseFloat(p.monto) * 100), 0);

    const requiereAtencion: {
      id: string;
      tipo: string;
      titulo: string;
      detalle: string;
      entidad_id: string;
      severidad: "alta" | "media" | "baja";
    }[] = [];

    for (const p of datos.pagos.filter((x) => x.estado === "reportado")) {
      if (p.duplicado_de_pago_id) {
        requiereAtencion.push({
          id: `dup_${p.id}`,
          tipo: "pago_duplicado",
          titulo: "Pago con referencia duplicada",
          detalle: `${p.referencia} ya se usó en otra reserva`,
          entidad_id: p.id,
          severidad: "alta",
        });
      }
    }
    for (const r of datos.reservas) {
      if (r.expira_en && ["en_registro", "pendiente_firma", "pendiente_pago"].includes(r.estado)) {
        const ms = new Date(r.expira_en).getTime() - Date.now();
        if (ms > 0 && ms < 2 * 3_600_000) {
          requiereAtencion.push({
            id: `exp_${r.id}`,
            tipo: "reserva_por_expirar",
            titulo: "Reserva por expirar",
            detalle: `${r.codigo} vence en menos de 2 horas`,
            entidad_id: r.id,
            severidad: "alta",
          });
        }
      }
      if (r.requiere_accion) {
        requiereAtencion.push({
          id: `acc_${r.id}`,
          tipo: "requiere_accion",
          titulo: "Reserva requiere acción",
          detalle: `${r.codigo}: ${r.requiere_accion}`,
          entidad_id: r.id,
          severidad: "media",
        });
      }
    }
    for (const f of datos.fechas.filter((x) => x.estado === "publicada")) {
      const libres = f.cupos_total - f.cupos_vendidos - f.cupos_retenidos;
      if (libres > 0 && libres <= 3) {
        requiereAtencion.push({
          id: `llena_${f.id}`,
          tipo: "fecha_casi_llena",
          titulo: "Fecha casi llena",
          detalle: `${datos.tours.find((t) => t.id === f.tour_id)?.nombre ?? "Tour"} · ${f.fecha_salida} · quedan ${libres}`,
          entidad_id: f.id,
          severidad: "baja",
        });
      }
    }

    return {
      reservas_por_estado: [...porEstado.entries()].map(([estado, total]) => ({ estado, total })),
      ocupacion_proximas: ocupacion,
      por_confirmar: [{ total: porConfirmar.length, mas_antiguo_min: masAntiguo }],
      ingresos_mes_usd: (ingresos / 100).toFixed(2),
      requiere_atencion: requiereAtencion,
      ventas_por_mes: ventasPorMes(datos),
    };
  },

  async reservas(filtros: FiltrosReservas) {
    const datos = db();
    let items = [...datos.reservas];

    if (filtros.tour_id) {
      const fechas = new Set(
        datos.fechas.filter((f) => f.tour_id === filtros.tour_id).map((f) => f.id),
      );
      items = items.filter((r) => fechas.has(r.fecha_tour_id));
    }
    if (filtros.fecha_tour_id)
      items = items.filter((r) => r.fecha_tour_id === filtros.fecha_tour_id);
    if (filtros.estado) items = items.filter((r) => r.estado === filtros.estado);
    if (filtros.estado_pago) items = items.filter((r) => r.estado_pago === filtros.estado_pago);
    if (filtros.requiere_accion) items = items.filter((r) => Boolean(r.requiere_accion));
    if (filtros.por_expirar) {
      items = items.filter(
        (r) =>
          r.expira_en !== null &&
          new Date(r.expira_en).getTime() - Date.now() < 2 * 3_600_000 &&
          new Date(r.expira_en).getTime() > Date.now(),
      );
    }
    if (filtros.busqueda) {
      const q = filtros.busqueda.toLowerCase().trim();
      items = items.filter((r) => {
        const titular = r.pasajeros.find((p) => p.es_titular);
        return (
          r.codigo.toLowerCase().includes(q) ||
          r.ref_corta.toLowerCase().includes(q) ||
          (r.referencia_interna ?? "").toLowerCase().includes(q) ||
          (titular?.nombre ?? "").toLowerCase().includes(q) ||
          (titular?.documento ?? "").includes(q)
        );
      });
    }

    items.sort(
      (a, b) =>
        new Date(b.ultima_actividad_en).getTime() - new Date(a.ultima_actividad_en).getTime(),
    );

    const limite = filtros.limite ?? 20;
    const cursor = filtros.cursor ? Number.parseInt(filtros.cursor, 10) : 0;
    const pagina = items.slice(cursor, cursor + limite);
    const siguiente = cursor + limite < items.length ? String(cursor + limite) : null;

    return { items: pagina, next_cursor: siguiente, total: items.length } satisfies Pagina<Reserva>;
  },

  async tablero(fecha_tour_id) {
    const datos = db();
    const estados: EstadoReserva[] = [
      "enlace_creado",
      "en_registro",
      "pendiente_firma",
      "pendiente_pago",
      "pago_en_verificacion",
      "confirmada",
      "cancelada",
      "expirada",
    ];
    const reservas = datos.reservas.filter((r) => r.fecha_tour_id === fecha_tour_id);
    return {
      columnas: estados.map((estado) => {
        const lista = reservas.filter((r) => r.estado === estado);
        return { estado, total: lista.length, reservas: lista };
      }),
    };
  },

  async reserva(id) {
    const datos = db();
    const r = buscarReserva(id);
    const fecha = datos.fechas.find((f) => f.id === r.fecha_tour_id);
    const tour = datos.tours.find((t) => t.id === fecha?.tour_id);
    const pagos = datos.pagos.filter((p) => p.reserva_id === r.id);
    const terminos = datos.terminos.find((t) => t.id === r.terminos_version_id) ?? null;
    const auditoriaDe = datos.auditoria.filter((a) => a.entidad_id === r.id);
    // La promo sembrada se expone como ajuste origen "promo" (igual que el
    // backend, que la deriva de reserva_ajuste).
    const precioAjustes = [...(r.precio_ajustes ?? [])];
    if (r.promocion && !precioAjustes.some((a) => a.origen === "promo")) {
      precioAjustes.push({
        tipo: "descuento",
        monto_usd: r.promocion.descuento_usd,
        motivo: `Código ${r.promocion.codigo}`,
        origen: "promo",
      });
    }
    return {
      ...r,
      precio_ajustes: precioAjustes,
      tour: (tour ?? {}) as Tour,
      fecha: (fecha ?? {}) as FechaTour,
      pagos,
      terminos,
      auditoria: auditoriaDe,
    } satisfies ReservaAdmin;
  },

  async crearReserva(body) {
    const datos = db();
    // El pago es obligatorio para generar el enlace (la reserva nace pagada).
    if (!body.pago) {
      throw err(422, "VALIDACION", "Registra el pago para generar el enlace.", {
        detalles: [{ campo: "pago", mensaje: "El pago de la reserva es obligatorio." }],
      });
    }
    const metodo = datos.metodos_pago.find((m) => m.id === body.pago.metodo_clave && m.activo);
    if (!metodo) {
      throw err(422, "VALIDACION", "Elige un método de pago activo.", {
        detalles: [{ campo: "pago.metodo_clave", mensaje: "Método de pago no disponible." }],
      });
    }
    const montoPago = Number(String(body.pago.monto).replace(",", "."));
    if (!Number.isFinite(montoPago) || montoPago <= 0) {
      throw err(422, "VALIDACION", "Escribe un monto válido.", {
        detalles: [{ campo: "pago.monto", mensaje: "Monto inválido." }],
      });
    }

    const fecha = datos.fechas.find((f) => f.id === body.fecha_tour_id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    if (fecha.estado !== "publicada") {
      throw err(409, "FECHA_CERRADA", "Esa salida no está disponible para nuevas reservas.");
    }
    const libres = fecha.cupos_total - fecha.cupos_vendidos - fecha.cupos_retenidos;
    if (libres <= 0) {
      throw err(409, "SIN_CUPO", "Esa salida no tiene cupos disponibles.");
    }

    const advertencias: { codigo: string; mensaje: string }[] = [];
    const referencia = body.referencia_interna?.trim() ?? "";
    if (referencia) {
      const duplicada = datos.reservas.find(
        (r) =>
          r.fecha_tour_id === body.fecha_tour_id &&
          (r.referencia_interna ?? "").toLowerCase() === referencia.toLowerCase() &&
          !["cancelada", "expirada", "completada"].includes(r.estado),
      );
      if (duplicada) {
        advertencias.push({
          codigo: "posible_duplicado",
          mensaje: `Ya existe la reserva ${duplicada.codigo} con la misma referencia en esta fecha.`,
        });
      }
    }
    const tasa = datos.tasa.find((t) => t.vigente);
    if (tasa && Date.now() - new Date(tasa.registrada_en).getTime() > 24 * 3_600_000) {
      advertencias.push({
        codigo: "tasa_desactualizada",
        mensaje: "La tasa de cambio lleva más de un día sin actualizarse.",
      });
    }

    const id = `res_${(datos.reservas.length + 1).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const token = `lnk_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    const tour = datos.tours.find((t) => t.id === fecha.tour_id);
    const titular: Pasajero = {
      ref_cliente: `ref_${Math.random().toString(36).slice(2)}`,
      es_titular: true,
      nombre: referencia,
      tipo_doc: "V",
      documento: "",
      fecha_nacimiento: "",
      categoria: "Adulto",
      respuestas: {},
    };

    const reserva: Reserva = {
      id,
      codigo: `VJ-2026-${(datos.reservas.length + 1).toString().padStart(5, "0")}`,
      ref_corta: refCorta(),
      tour_id: fecha.tour_id,
      fecha_tour_id: fecha.id,
      formulario_id: tour?.formulario_id ?? "",
      estado: "enlace_creado",
      estado_pago: "sin_pago",
      pasajeros: [titular],
      respuestas_globales: {},
      total_usd: "0.00",
      saldo_usd: "0.00",
      tasa_aplicada: null,
      expira_en: horasDesde(datos.config.enlace_vigencia_horas ?? 72),
      version: 1,
      paso_actual: "paso_registro",
      ...(referencia ? { referencia_interna: referencia } : {}),
      creado_en: ahoraIso(),
      ultima_actividad_en: ahoraIso(),
      link_token: token,
    };

    datos.reservas.unshift(reserva);
    datos.enlaces[token] = id;

    // Pago al crear el enlace: queda aprobado (la reserva nace pagada).
    const pagoAlta: Pago = {
      id: `pgo_${(datos.pagos.length + 1).toString(36)}`,
      reserva_id: reserva.id,
      metodo: metodo.id,
      monto: toDecimalString(montoPago),
      moneda: "USD",
      tasa: null,
      fecha_pago: body.pago.fecha_pago || ahoraIso().slice(0, 10),
      referencia: body.pago.referencia?.trim() || "",
      estado: "aprobado",
      alertas: [],
      registrado_por: "Operador",
      validado_por: "Operador",
      validado_en: ahoraIso(),
      creado_en: ahoraIso(),
    };
    datos.pagos.unshift(pagoAlta);
    const pagadoAlta = Number.parseFloat(totalPagado(reserva));
    const totalAlta = Number.parseFloat(reserva.total_usd || "0");
    reserva.saldo_usd = Math.max(0, totalAlta - pagadoAlta).toFixed(2);
    reserva.estado_pago = totalAlta > 0 && pagadoAlta < totalAlta ? "parcial" : "pagado";

    const operador = datos.usuarios.find((u) => u.rol === "OP") ?? datos.usuarios[0];
    if (operador) {
      auditoria(operador, "reserva", id, "enlace.creado", "—", reserva.codigo);
    }

    // Precio administrado en el alta: mismos conceptos que el endpoint real.
    const lineasAlta = body.lineas ?? [];
    const ajustesAlta = body.ajustes ?? [];
    if (lineasAlta.length || ajustesAlta.length) {
      reserva.precio_lineas = lineasAlta.map((l) => {
        const cantidad = Math.floor(l.cantidad);
        const precio = toDecimalString(l.precio_unit_usd);
        return {
          concepto: l.concepto.trim(),
          cantidad,
          precio_unit_usd: precio,
          subtotal_usd: multiplyDecimal(precio, cantidad),
        };
      });
      reserva.precio_ajustes = ajustesAlta.map((a) => ({
        tipo: a.tipo,
        monto_usd: toDecimalString(a.monto_usd),
        motivo: a.motivo.trim(),
        origen: "manual" as const,
      }));
      const calculo = calculoAdministrado(reserva);
      reserva.subtotal_usd = calculo.subtotal_usd;
      reserva.adicionales_usd = calculo.adicionales_usd;
      reserva.descuentos_usd = calculo.descuento_usd;
      reserva.total_usd = calculo.total_usd;
      reserva.saldo_usd = calculo.saldo_usd;
      reserva.desglose = { origen: "administrado", ...calculo };
      if (operador) {
        auditoria(
          operador,
          "reserva",
          id,
          "reserva.precio_editado",
          "0.00",
          reserva.total_usd,
          "Alta de reserva con cargos iniciales",
        );
      }
    }

    return {
      reserva,
      enlace: `${window.location.origin}/r/${token}`,
      advertencias,
    };
  },

  async regenerarEnlace(id, body) {
    const datos = db();
    const r = buscarReserva(id);
    for (const [token, resId] of Object.entries(datos.enlaces)) {
      if (resId === id) delete datos.enlaces[token];
    }
    const token = `lnk_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    datos.enlaces[token] = id;
    r.link_token = token;
    const usuario = db().usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "enlace.regenerado", "—", token, body.motivo);
    return { enlace: `${window.location.origin}/r/${token}` };
  },

  async revocarEnlace(id, body) {
    const datos = db();
    for (const [token, resId] of Object.entries(datos.enlaces)) {
      if (resId === id) delete datos.enlaces[token];
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "enlace.revocado", "activo", "revocado", body.motivo);
    return { ok: true };
  },

  async extenderHold(id, body) {
    const r = buscarReserva(id);
    const horas = Math.min(body.horas, 72);
    r.expira_en = new Date(Date.now() + horas * 3_600_000).toISOString();
    const usuario = db().usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "hold.extendido", "—", `${horas} h`, body.motivo);
    return { expira_en: r.expira_en };
  },

  async editarReserva(id, body) {
    const r = buscarReserva(id);
    const usuario = db().usuarios[0] as Usuario;
    const cambios = body.cambios as {
      pasajeros?: Pasajero[];
      respuestas_globales?: Record<string, Respuesta>;
    };
    if (cambios.pasajeros) r.pasajeros = cambios.pasajeros;
    if (cambios.respuestas_globales) r.respuestas_globales = cambios.respuestas_globales;
    auditoria(usuario, "reserva", id, "reserva.editada", "—", "datos actualizados", body.motivo);
    return { ok: true };
  },

  async guardarPrecio(id, body) {
    const r = buscarReserva(id);
    if (["cancelada", "expirada", "completada"].includes(r.estado)) {
      throw err(409, "TRANSICION_INVALIDA", "No se puede editar el precio de una reserva cerrada.");
    }
    const motivo = body.motivo?.trim() ?? "";
    if (!motivo) {
      throw err(422, "VALIDACION", "El motivo del cambio de precio es obligatorio.", {
        detalles: [{ campo: "motivo", mensaje: "Escribe el motivo del ajuste." }],
      });
    }

    const lineasIn = body.lineas ?? [];
    const ajustesIn = body.ajustes ?? [];
    for (const [i, l] of lineasIn.entries()) {
      if (!l.concepto?.trim()) {
        throw err(422, "VALIDACION", `La línea ${i + 1} necesita un concepto.`, {
          detalles: [{ campo: `lineas.${i}.concepto`, mensaje: "Escribe el concepto." }],
        });
      }
      if (!Number.isFinite(l.cantidad) || Math.floor(l.cantidad) <= 0) {
        throw err(422, "VALIDACION", `La línea ${i + 1} necesita una cantidad válida.`, {
          detalles: [{ campo: `lineas.${i}.cantidad`, mensaje: "Cantidad inválida." }],
        });
      }
      if (!Number.isFinite(Number(l.precio_unit_usd)) || Number(l.precio_unit_usd) < 0) {
        throw err(422, "VALIDACION", `La línea ${i + 1} necesita un precio válido.`, {
          detalles: [{ campo: `lineas.${i}.precio_unit_usd`, mensaje: "Precio inválido." }],
        });
      }
    }
    for (const [i, a] of ajustesIn.entries()) {
      if (a.tipo !== "descuento" && a.tipo !== "recargo") {
        throw err(422, "VALIDACION", `El ajuste ${i + 1} tiene un tipo inválido.`, {
          detalles: [{ campo: `ajustes.${i}.tipo`, mensaje: "Tipo inválido." }],
        });
      }
      if (!Number.isFinite(Number(a.monto_usd)) || Number(a.monto_usd) <= 0) {
        throw err(422, "VALIDACION", `El ajuste ${i + 1} necesita un monto válido.`, {
          detalles: [{ campo: `ajustes.${i}.monto_usd`, mensaje: "Monto inválido." }],
        });
      }
      if (!a.motivo?.trim()) {
        throw err(422, "VALIDACION", `El ajuste ${i + 1} necesita un motivo.`, {
          detalles: [{ campo: `ajustes.${i}.motivo`, mensaje: "Escribe el motivo." }],
        });
      }
    }

    const anterior = r.total_usd;
    const nuevasLineas = lineasIn.map((l) => {
      const cantidad = Math.floor(l.cantidad);
      const precio = toDecimalString(l.precio_unit_usd);
      return {
        concepto: l.concepto.trim(),
        cantidad,
        precio_unit_usd: precio,
        subtotal_usd: multiplyDecimal(precio, cantidad),
      };
    });
    const nuevosAjustes = ajustesIn.map((a) => ({
      tipo: a.tipo,
      monto_usd: toDecimalString(a.monto_usd),
      motivo: a.motivo.trim(),
      origen: "manual" as const,
    }));

    const calculo = calculoAdministrado({
      ...r,
      precio_lineas: nuevasLineas,
      precio_ajustes: nuevosAjustes,
    });
    // Con pagos registrados el total no cambia en frío: hace falta una
    // justificación explícita (igual que en el backend real).
    const pagosVigentes = db().pagos.filter(
      (p) => p.reserva_id === id && p.estado !== "anulado" && p.estado !== "rechazado",
    );
    if (pagosVigentes.length) {
      const cambiaTotal = Math.abs(Number(calculo.total_usd) - Number(anterior || "0")) > 0.005;
      const justificacion = body.justificacion?.trim() ?? "";
      if (cambiaTotal && justificacion.length < 10) {
        throw err(
          422,
          "VALIDACION",
          "La reserva tiene pagos registrados: para modificar el precio hay que escribir una justificación.",
          {
            detalles: [
              {
                campo: "justificacion",
                mensaje: "Escribe una justificación (mínimo 10 caracteres).",
              },
            ],
          },
        );
      }
    }
    r.precio_lineas = nuevasLineas;
    r.precio_ajustes = nuevosAjustes;
    r.subtotal_usd = calculo.subtotal_usd;
    r.adicionales_usd = calculo.adicionales_usd;
    r.descuentos_usd = calculo.descuento_usd;
    r.total_usd = calculo.total_usd;
    r.saldo_usd = calculo.saldo_usd;
    r.desglose = { origen: "administrado", ...calculo };

    const usuario = db().usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "reserva.precio_editado", anterior, r.total_usd, motivo);
    tocar(r);

    const neto = Number.parseFloat(totalPagado(r));
    return {
      ok: true as const,
      total_usd: r.total_usd,
      saldo_usd: r.saldo_usd,
      advertencias: calculo.advertencias,
      ...(neto > 0
        ? {
            advertencia:
              "La reserva ya tiene pagos aprobados; el nuevo total puede dejar saldo a favor o pendiente.",
          }
        : {}),
    };
  },

  async revelar(id, body) {
    const r = buscarReserva(id);
    const pasajero = body.pasajero_ref
      ? r.pasajeros.find((p) => p.ref_cliente === body.pasajero_ref)
      : r.pasajeros.find((p) => p.es_titular);
    if (!pasajero) throw err(404, "NO_ENCONTRADO", "No encontramos esos datos.");
    const usuario = db().usuarios[0] as Usuario;
    const valor =
      body.campo === "fecha_nacimiento" ? pasajero.fecha_nacimiento : pasajero.documento;
    auditoria(usuario, "reserva", id, "datos.revelados", "enmascarado", "revelado", body.motivo);
    return { valor };
  },

  async simularCancelacion(id) {
    const r = buscarReserva(id);
    const fecha = db().fechas.find((f) => f.id === r.fecha_tour_id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos la salida.");
    const dias = Math.max(
      0,
      Math.ceil((new Date(`${fecha.fecha_salida}T12:00:00Z`).getTime() - Date.now()) / 86_400_000),
    );
    const politica =
      db().politicas.find(
        (p) =>
          p.id === (db().tours.find((t) => t.id === fecha.tour_id)?.politica_cancelacion_id ?? ""),
      ) ?? db().politicas[0];
    const tramo =
      [...(politica?.tramos ?? [])]
        .sort((a, b) => b.dias_desde_salida - a.dias_desde_salida)
        .find((t) => dias >= t.dias_desde_salida) ?? politica?.tramos[0];
    const porcentaje = tramo?.porcentaje_reembolso ?? 0;
    const pagado = Number.parseFloat(totalPagado(r));
    return {
      dias_para_salida: dias,
      tramo: { porcentaje, descripcion: tramo?.descripcion ?? "Sin reembolso" },
      monto_sugerido: ((pagado * porcentaje) / 100).toFixed(2),
    };
  },

  async cancelarReserva(id, body) {
    const datos = db();
    const r = buscarReserva(id);
    if (!puedeTransicionar(r.estado, "cancelada")) {
      throw err(
        409,
        "TRANSICION_INVALIDA",
        "Esta reserva no se puede cancelar desde su estado actual.",
      );
    }
    const pagosReportados = datos.pagos.filter(
      (p) => p.reserva_id === id && p.estado === "reportado",
    );
    if (pagosReportados.length > 0 && !body.forzar) {
      throw err(
        409,
        "TRANSICION_INVALIDA",
        "Hay un pago sin validar. Confirma si quieres forzar la cancelación.",
      );
    }
    r.estado = "cancelada";
    r.paso_actual = "cerrada";
    r.motivo_cierre = body.origen;
    r.expira_en = null;
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "reserva.cancelada", r.estado, "cancelada", body.motivo);
    // Libera el cupo retenido.
    const fecha = datos.fechas.find((f) => f.id === r.fecha_tour_id);
    if (fecha) fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - r.pasajeros.length);
    return { ok: true };
  },

  async reprogramar(id, body) {
    const datos = db();
    const r = buscarReserva(id);
    const destino = datos.fechas.find((f) => f.id === body.fecha_tour_id);
    if (!destino) throw err(404, "NO_ENCONTRADO", "No encontramos la salida destino.");
    const libres = destino.cupos_total - destino.cupos_vendidos - destino.cupos_retenidos;
    if (libres < r.pasajeros.length) {
      throw err(409, "SIN_CUPO", "La salida destino no tiene cupos suficientes.", {
        data: { fecha_tour_id: destino.id },
      });
    }
    const anterior = r.fecha_tour_id;
    r.fecha_tour_id = destino.id;
    if (r.voucher) {
      r.voucher.version += 1;
      r.voucher.estado = "generando";
      delete r.voucher.url_descarga;
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "reserva", id, "reserva.reprogramada", anterior, destino.id, body.motivo);
    return { ok: true, diferencia_usd: body.diferencia_usd ?? "0.00" };
  },

  async reactivar(id, body) {
    const r = buscarReserva(id);
    if (r.estado !== "expirada") {
      throw err(409, "TRANSICION_INVALIDA", "Solo puedes reactivar una reserva expirada.");
    }
    r.estado = "enlace_creado";
    r.paso_actual = "paso_registro";
    r.expira_en = horasDesde(db().config.enlace_vigencia_horas ?? 72);
    const usuario = db().usuarios[0] as Usuario;
    auditoria(
      usuario,
      "reserva",
      id,
      "reserva.reactivada",
      "expirada",
      "enlace_creado",
      body.motivo,
    );
    return { ok: true };
  },

  async pagos(filtros: FiltroPagos) {
    const datos = db();
    let items = datos.pagos.map((p) => ({
      ...p,
      reserva: datos.reservas.find((r) => r.id === p.reserva_id)!,
    }));
    if (filtros.estado) items = items.filter((p) => p.estado === filtros.estado);
    if (filtros.reserva_id) items = items.filter((p) => p.reserva_id === filtros.reserva_id);
    if (filtros.busqueda) {
      const q = filtros.busqueda.toLowerCase().trim();
      items = items.filter(
        (p) =>
          p.referencia.toLowerCase().includes(q) ||
          p.reserva.codigo.toLowerCase().includes(q) ||
          p.reserva.ref_corta.toLowerCase().includes(q),
      );
    }
    items.sort((a, b) => new Date(a.creado_en).getTime() - new Date(b.creado_en).getTime());
    const limite = filtros.limite ?? 20;
    const cursor = filtros.cursor ? Number.parseInt(filtros.cursor, 10) : 0;
    const pagina = items.slice(cursor, cursor + limite);
    return {
      items: pagina,
      next_cursor: cursor + limite < items.length ? String(cursor + limite) : null,
      total: items.length,
    } satisfies Pagina<Pago & { reserva: Reserva }>;
  },

  async pago(id) {
    const datos = db();
    const p = datos.pagos.find((x) => x.id === id);
    if (!p) throw err(404, "NO_ENCONTRADO", "No encontramos ese pago.");
    const reserva = datos.reservas.find((r) => r.id === p.reserva_id);
    if (!reserva) throw err(404, "NO_ENCONTRADO", "No encontramos la reserva del pago.");
    return { ...p, reserva, comprobante_url: `/api/mock/comprobante/${p.id}` };
  },

  async urlArchivo(archivoId) {
    // En la demo la "URL firmada" es el propio data URL de la foto.
    const foto = fotosDocumento.get(archivoId);
    if (!foto) throw err(404, "NO_ENCONTRADO", "No encontramos ese archivo.");
    return { url: foto.data };
  },

  async validarPago(id, body: AccionValidacion) {
    return conIdempotencia(body.idempotencyKey, async () => {
      const datos = db();
      const pago = datos.pagos.find((p) => p.id === id);
      if (!pago) throw err(404, "NO_ENCONTRADO", "No encontramos ese pago.");
      if (body.accion !== "anular") {
        throw err(
          422,
          "VALIDACION",
          "Los pagos ya no se aprueban ni se rechazan: se registran aprobados. Sólo queda anularlos.",
        );
      }
      const reserva = datos.reservas.find((r) => r.id === pago.reserva_id);
      if (!reserva) throw err(404, "NO_ENCONTRADO", "No encontramos la reserva.");
      const usuario = datos.usuarios[0] as Usuario;
      pago.estado = "anulado";
      pago.validado_por = usuario.nombre;
      pago.validado_en = ahoraIso();
      auditoria(usuario, "pago", id, "pago.anulado", pago.estado, "anulado", body.motivo);
      return { ok: true, saldo_usd: reserva.saldo_usd };
    });
  },

  async confirmarReserva(id, body) {
    const datos = db();
    const r = datos.reservas.find((x) => x.id === id);
    if (!r) throw err(404, "NO_ENCONTRADO", "No encontramos esa reserva.");
    if (r.estado !== "pendiente_pago") {
      throw err(
        409,
        "TRANSICION_INVALIDA",
        `No se puede confirmar una reserva en estado ${r.estado}.`,
      );
    }
    // El pago ya no es prerrequisito: se registra después, naciendo aprobado.
    const saldo = Math.max(0, Number.parseFloat(r.total_usd || "0") - Number(totalPagado(r)));
    r.estado = "confirmada";
    r.paso_actual = "confirmada";
    // El hold se convierte en venta (cupos retenidos → vendidos).
    venderCupos(r);
    if (!r.voucher) {
      r.voucher = {
        id: `vou_${r.id}`,
        version: 1,
        estado: "listo",
        vigente: true,
        generado_en: ahoraIso(),
        url_descarga: `/descarga/voucher?t=${r.ref_corta}`,
        verif_token: `qr_${r.id}`,
      };
      datos.verificaciones[`qr_${r.id}`] = r.id;
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(
      usuario,
      "reserva",
      id,
      "reserva.confirmada_manualmente",
      "pendiente_pago",
      "confirmada",
      body.motivo,
    );
    return {
      ok: true as const,
      estado: r.estado,
      codigo: r.codigo || r.ref_corta,
      saldo_usd: saldo.toFixed(2),
      total_usd: r.total_usd || "0.00",
    };
  },

  async registrarPagoEfectivo(id, body) {
    const datos = db();
    const r = buscarReserva(id);
    const montoNum = Number.parseFloat(String(body.monto).replace(",", "."));
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      throw err(422, "VALIDACION", "Monto inválido");
    }
    validarTopeAbonoDemo(r, montoNum);
    const pago: Pago = {
      id: `pgo_${(datos.pagos.length + 1).toString(36)}`,
      reserva_id: r.id,
      metodo: "efectivo",
      monto: toDecimalString(body.monto),
      moneda: "USD",
      tasa: null,
      fecha_pago: ahoraIso().slice(0, 10),
      referencia: body.referencia ?? "EFECTIVO",
      estado: "aprobado",
      alertas: [],
      recibo_disponible: true,
      registrado_por: "Operador",
      validado_por: "Operador",
      validado_en: ahoraIso(),
      creado_en: ahoraIso(),
    };
    datos.pagos.unshift(pago);
    const pagado = Number.parseFloat(totalPagado(r));
    const total = Number.parseFloat(r.total_usd || "0");
    const saldo = Math.max(0, total - pagado);
    r.saldo_usd = saldo.toFixed(2);
    r.estado_pago = saldo <= 0 ? "pagado" : "parcial";
    if (saldo <= 0) {
      const recienConfirmada = r.estado !== "confirmada";
      r.estado = "confirmada";
      r.paso_actual = "confirmada";
      if (recienConfirmada) venderCupos(r);
      if (!r.voucher) {
        r.voucher = {
          id: `vou_${r.id}`,
          version: 1,
          estado: "listo",
          vigente: true,
          generado_en: ahoraIso(),
          url_descarga: `/descarga/voucher?t=${r.ref_corta}`,
          verif_token: `qr_${r.id}`,
        };
        datos.verificaciones[`qr_${r.id}`] = r.id;
      }
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "pago", pago.id, "pago.efectivo", "—", pago.monto, body.nota);
    return { ok: true, pago_id: pago.id };
  },

  async registrarPagoReserva(id, body) {
    const datos = db();
    const r = datos.reservas.find((x) => x.id === id);
    if (!r) throw err(404, "NO_ENCONTRADO", "No encontramos esa reserva.");

    const metodo = datos.metodos_pago.find((m) => m.id === body.metodo_clave && m.activo);
    if (!metodo) {
      throw err(422, "VALIDACION", "Elige un método de pago activo.", {
        detalles: [{ campo: "metodo_clave", mensaje: "Método de pago no disponible." }],
      });
    }
    const montoNum = Number.parseFloat(String(body.monto).replace(",", "."));
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      throw err(422, "VALIDACION", "Escribe un monto válido.", {
        detalles: [{ campo: "monto", mensaje: "Monto inválido." }],
      });
    }

    const tasaVigente = db().tasa.find((t) => t.vigente)?.valor ?? null;
    const moneda = body.moneda === "VES" ? "VES" : "USD";
    const montoEnUsd =
      moneda === "VES" && tasaVigente ? montoNum / Number.parseFloat(tasaVigente) : montoNum;
    validarTopeAbonoDemo(r, montoEnUsd);

    const pago: Pago = {
      id: `pgo_${(datos.pagos.length + 1).toString(36)}`,
      reserva_id: r.id,
      metodo: metodo.id as Pago["metodo"],
      monto: toDecimalString(montoNum),
      moneda,
      tasa: moneda === "VES" ? tasaVigente : null,
      fecha_pago: body.fecha_pago ?? ahoraIso().slice(0, 10),
      referencia: body.referencia ?? "",
      estado: "aprobado",
      alertas: [],
      recibo_disponible: true,
      registrado_por: "Agencia",
      validado_por: "Agencia",
      validado_en: ahoraIso(),
      creado_en: ahoraIso(),
    };

    // Anti-duplicado: método + referencia (D-05).
    const duplicado = datos.pagos.find(
      (p) =>
        p.metodo === pago.metodo &&
        p.referencia === pago.referencia &&
        p.referencia !== "" &&
        p.estado !== "anulado" &&
        p.reserva_id !== r.id,
    );
    if (duplicado) {
      pago.duplicado_de_pago_id = duplicado.id;
      pago.alertas = [
        { codigo: "duplicado_referencia", mensaje: "Esta referencia ya se usó en otra reserva." },
      ];
    }

    datos.pagos.unshift(pago);
    // El pago nace aprobado: suma al pagado y, si cubre el saldo, la reserva
    // pendiente se confirma sola (código + voucher).
    const pagado = Number.parseFloat(totalPagado(r));
    const total = Number.parseFloat(r.total_usd || "0");
    const saldo = Math.max(0, total - pagado);
    r.saldo_usd = saldo.toFixed(2);
    r.estado_pago = saldo <= 0 ? "pagado" : "parcial";
    if (!r.tasa_aplicada) r.tasa_aplicada = tasaVigente;
    if (saldo <= 0.005 && r.estado === "pendiente_pago") {
      r.estado = "confirmada";
      r.paso_actual = "confirmada";
      r.expira_en = null;
      venderCupos(r);
      if (!r.voucher) {
        r.voucher = {
          id: `vou_${r.id}`,
          version: 1,
          estado: "listo",
          vigente: true,
          generado_en: ahoraIso(),
          url_descarga: `/descarga/voucher?t=${r.ref_corta}`,
          verif_token: `qr_${r.id}`,
        };
        datos.verificaciones[`qr_${r.id}`] = r.id;
      }
    }
    tocar(r);

    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "pago", pago.id, "pago.registrado", "—", pago.monto, body.nota);
    notificar(
      "pago",
      "Pago anotado por la agencia",
      `${r.codigo}: pago por ${pago.monto} anotado en la reserva.`,
      r.id,
    );
    return { ok: true, pago_id: pago.id };
  },

  async reembolsar(id, body) {
    const datos = db();
    const pago = datos.pagos.find((p) => p.id === id);
    if (!pago) throw err(404, "NO_ENCONTRADO", "No encontramos ese pago.");
    const reserva = datos.reservas.find((r) => r.id === pago.reserva_id);
    if (reserva) {
      reserva.estado_pago = "reembolsado";
      reserva.estado = "cancelada";
      reserva.paso_actual = "cerrada";
      reserva.motivo_cierre = "agencia";
      const fecha = datos.fechas.find((f) => f.id === reserva.fecha_tour_id);
      if (fecha)
        fecha.cupos_vendidos = Math.max(0, fecha.cupos_vendidos - reserva.pasajeros.length);
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "pago", id, "pago.reembolsado", "aprobado", body.monto, body.motivo);
    return { ok: true };
  },

  async tours(params) {
    const datos = db();
    const hoy = new Date().toISOString().slice(0, 10);
    let items = [...datos.tours];
    if (params?.estado) items = items.filter((t) => t.estado === params.estado);
    if (params?.tipo) items = items.filter((t) => t.tipo === params.tipo);
    if (params?.busqueda) {
      const q = params.busqueda.toLowerCase().trim();
      items = items.filter(
        (t) =>
          t.nombre.toLowerCase().includes(q) || (t.descripcion ?? "").toLowerCase().includes(q),
      );
    }
    const conStats = items.map((t) => {
      const fechas = datos.fechas.filter((f) => f.tour_id === t.id);
      const futuras = fechas.filter((f) => f.fecha_salida >= hoy && f.estado === "publicada");
      return {
        ...t,
        salidas_total: fechas.length,
        salidas_futuras: futuras.length,
        proxima_salida: futuras.map((f) => f.fecha_salida).sort()[0] ?? null,
      };
    });
    const limite = params?.limite ?? 20;
    const cursor = params?.cursor ? Number.parseInt(params.cursor, 10) : 0;
    const pagina = conStats.slice(cursor, cursor + limite);
    const siguiente = cursor + limite < conStats.length ? String(cursor + limite) : null;
    return { items: pagina, next_cursor: siguiente, total: conStats.length };
  },

  async tour(id) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    return {
      tour,
      fechas: datos.fechas.filter((f) => f.tour_id === id),
      tarifas: datos.tarifas.filter((t) =>
        datos.fechas.some((f) => f.id === t.fecha_tour_id && f.tour_id === id),
      ),
    };
  },

  async guardarTour(id, body) {
    const datos = db();
    const tipoEfectivo =
      body.tipo ?? (id ? datos.tours.find((t) => t.id === id)?.tipo : undefined) ?? "full_day";
    const cenasEfectivas =
      body.cenas ?? (id ? datos.tours.find((t) => t.id === id)?.cenas : undefined) ?? [];
    if (cenasEfectivas.length > 0 && tipoEfectivo === "full_day") {
      throw err(422, "VALIDACION", "Las cenas sólo aplican a fines de semana y multi día");
    }
    if (id) {
      const i = datos.tours.findIndex((t) => t.id === id);
      if (i >= 0) datos.tours[i] = { ...datos.tours[i], ...body } as Tour;
      return datos.tours[i] as Tour;
    }
    const nuevo: Tour = {
      id: `tour_${Math.random().toString(36).slice(2, 8)}`,
      nombre: body.nombre ?? "Tour sin nombre",
      tipo: body.tipo ?? "full_day",
      descripcion: body.descripcion ?? "",
      itinerario: body.itinerario ?? [],
      cenas: body.cenas ?? [],
      incluye: body.incluye ?? [],
      no_incluye: body.no_incluye ?? [],
      imagenes: body.imagenes ?? [],
      puntos_abordaje: body.puntos_abordaje ?? [],
      estado: "borrador",
      politica_cancelacion_id: body.politica_cancelacion_id ?? "",
      terminos_version_id: body.terminos_version_id ?? "",
      formulario_id: "",
      fecha_creacion: ahoraIso(),
    };
    datos.tours.unshift(nuevo);
    return nuevo;
  },

  async duplicarTour(id, opciones) {
    const datos = db();
    const original = datos.tours.find((t) => t.id === id);
    if (!original) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const nuevo: Tour = {
      ...original,
      id: `tour_${Math.random().toString(36).slice(2, 8)}`,
      nombre: opciones?.nombre?.trim() || `${original.nombre} (copia)`,
      estado: opciones?.activar ? "activo" : "borrador",
      fecha_creacion: ahoraIso(),
    };
    datos.tours.unshift(nuevo);
    return nuevo;
  },

  async cambiarEstadoTour(id, body) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const bloqueos: string[] = [];
    if (body.estado === "activo") {
      if (!tour.politica_cancelacion_id)
        bloqueos.push("Falta asociar una política de cancelación.");
      if (!tour.terminos_version_id) bloqueos.push("Falta publicar los términos y condiciones.");
    }
    if (body.estado === "archivado") {
      const futuras = datos.fechas.filter(
        (f) =>
          f.tour_id === id && f.estado === "publicada" && f.fecha_salida >= ahoraIso().slice(0, 10),
      );
      if (futuras.length > 0) {
        bloqueos.push(
          `Tiene ${futuras.length} fechas futuras publicadas. Ciérralas antes de archivar.`,
        );
      }
    }
    if (bloqueos.length === 0) tour.estado = body.estado;
    return { ok: bloqueos.length === 0, bloqueos };
  },

  // ── documento de tour (el catálogo como contrato) ───────────────────

  async documentoTour(id) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const fechas = datos.fechas
      .filter((f) => f.tour_id === id)
      .sort((a, b) => a.fecha_salida.localeCompare(b.fecha_salida));
    const politica = datos.politicas.find((p) => p.id === tour.politica_cancelacion_id);
    const terminos = datos.terminos.find((t) => t.id === tour.terminos_version_id);
    const primera = fechas[0];
    const tarifas = primera ? datos.tarifas.filter((t) => t.fecha_tour_id === primera.id) : [];
    const precios: Partial<Record<CategoriasPrecio, number>> = {};
    for (const t of tarifas) precios[categoriaABe(t.categoria)] = Number(t.precio_usd);
    return {
      clave: tour.clave ?? slugify(tour.nombre),
      nombre: tour.nombre,
      tipo: tour.tipo,
      duracion: { dias: tour.duracion_dias ?? null, noches: tour.duracion_noches ?? null },
      familia: tour.familia ?? null,
      politica: politica?.clave ?? null,
      terminos: terminos?.clave ?? null,
      hora_salida: tour.hora_salida ?? null,
      reserva_usd: tour.reserva_usd ?? null,
      cupos: tour.cupos ?? null,
      descripcion: tour.descripcion ?? null,
      puntos: tour.puntos_abordaje.map((p) => ({
        clave: p.clave ?? p.id,
        hora: p.hora,
        confirmar_hora: p.confirmar_hora === true,
      })),
      precios,
      fechas: fechas.map((f) => f.fecha_salida),
      incluye: tour.incluye,
      no_incluye: tour.no_incluye,
      itinerario: tour.itinerario,
      cenas: tour.cenas ?? [],
      notas: tour.notas ?? [],
    };
  },

  async crearDesdeDocumento(body) {
    const datos = db();
    const nuevo = await api.admin.guardarTour(null, {
      nombre: body.nombre ?? "Tour sin nombre",
      tipo: body.tipo ?? "full_day",
      descripcion: body.descripcion ?? "",
      itinerario: (body.itinerario ?? []).map((b) => ({
        hora: b.hora ?? "",
        titulo: b.titulo,
        detalle: b.detalle,
      })),
      cenas: (body.cenas ?? []).map((b) => ({
        hora: b.hora ?? "",
        titulo: b.titulo,
        detalle: b.detalle,
      })),
      incluye: body.incluye ?? [],
      no_incluye: body.no_incluye ?? [],
      notas: body.notas ?? [],
    });
    await api.admin.guardarDocumento(nuevo.id, body);
    return { tour: nuevo, documento: await api.admin.documentoTour(nuevo.id) };
  },

  async guardarDocumento(id, body) {
    const datos = db();
    const i = datos.tours.findIndex((t) => t.id === id);
    if (i < 0) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const tour = datos.tours[i];
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    tour.nombre = body.nombre ?? tour.nombre;
    tour.tipo = body.tipo ?? tour.tipo;
    tour.clave = body.clave ?? slugify(tour.nombre);
    tour.familia = body.familia ?? undefined;
    tour.duracion_dias = body.duracion?.dias ?? null;
    tour.duracion_noches = body.duracion?.noches ?? null;
    tour.hora_salida = body.hora_salida ?? undefined;
    tour.cupos = body.cupos ?? null;
    tour.reserva_usd = body.reserva_usd ?? null;
    tour.descripcion = body.descripcion ?? "";
    tour.itinerario = (body.itinerario ?? []).map((b) => ({
      hora: b.hora ?? "",
      titulo: b.titulo,
      detalle: b.detalle,
    }));
    tour.cenas = (body.cenas ?? []).map((b) => ({
      hora: b.hora ?? "",
      titulo: b.titulo,
      detalle: b.detalle,
    }));
    tour.incluye = body.incluye ?? [];
    tour.no_incluye = body.no_incluye ?? [];
    tour.notas = body.notas ?? [];
    if (body.puntos) {
      tour.puntos_abordaje = body.puntos.map((p) => {
        const ref = datos.puntos_salida.find((x) => x.clave === p.clave);
        const esCaracas = (ref?.ciudad ?? "").toLowerCase().includes("caracas");
        return {
          id: p.clave,
          clave: p.clave,
          nombre: ref?.nombre ?? p.clave,
          hora: p.hora,
          referencia_ubicacion: ref?.referencia ?? "",
          confirmar_hora: p.confirmar_hora === true || esCaracas,
        };
      });
    }
    if (body.politica) {
      const pol = datos.politicas.find((p) => p.clave === body.politica);
      if (pol) tour.politica_cancelacion_id = pol.id;
    }
    if (body.terminos) {
      const term = datos.terminos.find((t) => t.clave === body.terminos);
      if (term) tour.terminos_version_id = term.id;
    }
    return { tour, documento: await api.admin.documentoTour(id) };
  },

  async fechasMasivo(id, body) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");

    const lista = new Set<string>();
    for (const f of body.fechas ?? []) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(f)) lista.add(f);
    }
    const rec = body.recurrencia;
    if (rec?.desde && rec?.hasta) {
      const dia = rec.dia_semana ?? 5;
      const desde = new Date(`${rec.desde}T00:00:00Z`);
      const hasta = new Date(`${rec.hasta}T00:00:00Z`);
      if (!Number.isNaN(desde.getTime()) && !Number.isNaN(hasta.getTime()) && hasta >= desde) {
        const cursor = new Date(desde);
        while (cursor.getUTCDay() !== dia) cursor.setUTCDate(cursor.getUTCDate() - 1);
        while (cursor <= hasta) {
          lista.add(cursor.toISOString().slice(0, 10));
          cursor.setUTCDate(cursor.getUTCDate() + 7);
        }
      }
    }

    const precios = body.precios ?? {};
    const hora = body.hora_salida ?? tour.hora_salida ?? "08:00";
    const cupos = body.cupos_total ?? tour.cupos ?? 20;
    const corte = body.corte_venta_horas ?? 12;
    const estado = body.estado ?? "publicada";
    let creadas = 0;
    let actualizadas = 0;
    let tarifasCreadas = 0;

    for (const fecha of [...lista].sort()) {
      let existente = datos.fechas.find((f) => f.tour_id === id && f.fecha_salida === fecha);
      if (!existente) {
        existente = {
          id: `fec_${Math.random().toString(36).slice(2, 8)}`,
          tour_id: id,
          fecha_salida: fecha,
          hora_salida: hora,
          cupos_total: cupos,
          cupos_retenidos: 0,
          cupos_vendidos: 0,
          estado,
          corte_venta_horas: corte,
          opciones_cupo: [],
        };
        datos.fechas.push(existente);
        creadas += 1;
      } else {
        existente.hora_salida = hora;
        existente.cupos_total = cupos;
        existente.corte_venta_horas = corte;
        existente.estado = estado;
        actualizadas += 1;
      }
      for (const [categoria, valor] of Object.entries(precios)) {
        if (valor === undefined || valor === null) continue;
        const precio = categoria === "infante" ? "0.00" : Number(valor).toFixed(2);
        const tarifa = datos.tarifas.find(
          (t) => t.fecha_tour_id === existente!.id && t.categoria === categoriaAFe(categoria),
        );
        if (!tarifa) {
          const rango = RANGOS_EDAD[categoria as CategoriasPrecio] ?? { min: 0, max: 120 };
          datos.tarifas.push({
            id: `tar_${existente.id}_${categoria}`,
            fecha_tour_id: existente.id,
            categoria: categoriaAFe(categoria),
            edad_min: rango.min,
            edad_max: rango.max,
            precio_usd: precio,
          });
          tarifasCreadas += 1;
        } else if (body.actualizar_precios) {
          tarifa.precio_usd = precio;
        }
      }
    }

    return {
      fechas: datos.fechas.filter((f) => f.tour_id === id),
      creadas,
      actualizadas,
      tarifas_creadas: tarifasCreadas,
    };
  },

  async formularioPlantilla(id) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const existente = datos.formularios.find((f) => f.tour_id === id);
    if (existente) return { ya_publicada: true, version: 1 };
    const opciones = datos.puntos_salida
      .filter((p) => p.activo && p.seleccionable !== false)
      .map((p) => ({ valor: p.clave, label: p.nombre }));
    const campos: CampoDef[] = [
      {
        id: "punto_abordaje",
        label: "Punto de salida",
        ayuda: "Elige dónde subes al bus.",
        tipo: "select",
        alcance: "por_reserva",
        permite_por_pasajero: true,
        obligatorio: true,
        opciones,
      },
    ];
    datos.formularios.push({
      id: `form_${id}`,
      tour_id: id,
      definicion: { campos },
      actualizado_en: ahoraIso(),
    });
    return { ya_publicada: false, version: 1 };
  },

  async guardarPuntos(id, puntos) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    tour.puntos_abordaje = puntos.map((p) => {
      const ref = datos.puntos_salida.find((x) => x.clave === p.clave);
      const esCaracas = (ref?.ciudad ?? "").toLowerCase().includes("caracas");
      return {
        id: p.clave,
        clave: p.clave,
        nombre: ref?.nombre ?? p.clave,
        hora: p.hora,
        referencia_ubicacion: ref?.referencia ?? "",
        confirmar_hora: p.confirmar_hora === true || esCaracas,
      };
    });
    return tour;
  },

  async requisitosTour(id) {
    const datos = db();
    const tour = datos.tours.find((t) => t.id === id);
    if (!tour) throw err(404, "NO_ENCONTRADO", "No encontramos ese tour.");
    const fechas = datos.fechas.filter((f) => f.tour_id === id);
    const publicadas = fechas.filter((f) => f.estado === "publicada");
    const incompletas = publicadas.filter(
      (f) => datos.tarifas.filter((t) => t.fecha_tour_id === f.id).length < 4,
    );
    const formulario = datos.formularios.find((f) => f.tour_id === id);
    const requisitos = [
      {
        clave: "politica",
        titulo: "Política de cancelación",
        ok: Boolean(tour.politica_cancelacion_id),
        detalle: tour.politica_cancelacion_id
          ? "El tour ya tiene una política asociada."
          : "Falta asociar una política de cancelación al tour.",
      },
      {
        clave: "terminos",
        titulo: "Términos y condiciones",
        ok: Boolean(tour.terminos_version_id),
        detalle: tour.terminos_version_id
          ? "Los términos están publicados y se mostrarán al cliente."
          : "Falta publicar los términos y condiciones.",
      },
      {
        clave: "formulario",
        titulo: "Formulario del tour",
        ok: Boolean(formulario),
        detalle: formulario
          ? "El formulario está publicado: el cliente puede responderlo."
          : "Falta publicar el formulario del tour (punto de salida, almuerzo, alergias…).",
      },
      {
        clave: "puntos",
        titulo: "Puntos de abordaje",
        ok: tour.puntos_abordaje.length > 0,
        detalle:
          tour.puntos_abordaje.length > 0
            ? `${tour.puntos_abordaje.length} punto(s) con su horario de recogida.`
            : "Falta asignar al menos un punto de salida con su hora.",
      },
      {
        clave: "salidas",
        titulo: "Salidas publicadas",
        ok: publicadas.length > 0,
        detalle:
          publicadas.length > 0
            ? `${publicadas.length} salida(s) publicada(s).`
            : "Falta publicar al menos una salida: sin salidas el cliente no puede reservar.",
      },
      {
        clave: "tarifas",
        titulo: "Tarifas de cada salida",
        ok: incompletas.length === 0,
        detalle:
          incompletas.length === 0
            ? "Todas las salidas publicadas tienen las cuatro categorías de precio."
            : `${incompletas.length} salida(s) publicada(s) no tienen las cuatro tarifas.`,
      },
    ];
    return { ok: requisitos.every((r) => r.ok), requisitos };
  },

  async exportarCatalogo() {
    const datos = db();
    const tours = [];
    for (const tour of datos.tours) {
      tours.push(await api.admin.documentoTour(tour.id));
    }
    return {
      version: 2,
      origen: "Panel de reservas · catálogo exportado",
      politicas: datos.politicas.map((p) => ({ clave: p.clave ?? p.nombre, nombre: p.nombre })),
      terminos: datos.terminos.map((t) => ({ clave: t.clave ?? t.titulo, nombre: t.titulo })),
      puntos_salida: datos.puntos_salida.map((p) => ({
        clave: p.clave,
        ciudad: p.ciudad ?? undefined,
        nombre: p.nombre,
        seleccionable: p.seleccionable,
      })),
      tours,
    };
  },

  async fechas(tour_id) {
    if (!tour_id) return db().fechas;
    return db().fechas.filter((f) => f.tour_id === tour_id);
  },

  async guardarFecha(body) {
    const datos = db();
    if (body.id) {
      const i = datos.fechas.findIndex((f) => f.id === body.id);
      if (i >= 0) datos.fechas[i] = { ...datos.fechas[i], ...body } as FechaTour;
      return datos.fechas[i] as FechaTour;
    }
    const nueva: FechaTour = {
      id: `fec_${Math.random().toString(36).slice(2, 8)}`,
      tour_id: body.tour_id,
      fecha_salida: body.fecha_salida ?? ahoraIso().slice(0, 10),
      hora_salida: body.hora_salida ?? "05:30",
      cupos_total: body.cupos_total ?? 40,
      cupos_retenidos: 0,
      cupos_vendidos: 0,
      estado: body.estado ?? "borrador",
      corte_venta_horas: body.corte_venta_horas ?? 12,
      opciones_cupo: body.opciones_cupo ?? [],
    };
    datos.fechas.push(nueva);
    // Tarifas por defecto.
    const precios: Record<string, [number, number, string]> = {
      Adulto: [18, 120, "55.00"],
      Niño: [3, 11, "35.00"],
      "Tercera Edad": [61, 120, "50.00"],
      Infante: [0, 2, "0.00"],
    };
    for (const [categoria, [min, max, precio]] of Object.entries(precios)) {
      datos.tarifas.push({
        id: `tar_${nueva.id}_${categoria}`,
        fecha_tour_id: nueva.id,
        categoria: categoria as Categoria,
        edad_min: min,
        edad_max: max,
        precio_usd: precio,
      });
    }
    return nueva;
  },

  async publicarFecha(id) {
    const fecha = db().fechas.find((f) => f.id === id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    if (fecha.estado !== "borrador") {
      throw err(409, "TRANSICION_INVALIDA", `No se puede publicar desde ${fecha.estado}.`);
    }
    fecha.estado = "publicada";
    return { ok: true as const };
  },

  async cerrarFecha(id, body) {
    const datos = db();
    const fecha = datos.fechas.find((f) => f.id === id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    fecha.estado = "cerrada";
    fecha.motivo_cierre = body.motivo ?? "Cierre manual";
    if (body.expirar_pendientes) {
      for (const r of datos.reservas.filter(
        (x) =>
          x.fecha_tour_id === id &&
          ["en_registro", "pendiente_firma", "pendiente_pago"].includes(x.estado),
      )) {
        // Liberar cupos retenidos
        if (r.pasajeros.length > 0) {
          fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - r.pasajeros.length);
        }
        r.estado = "expirada";
        r.paso_actual = "cerrada";
        r.motivo_cierre = "expiracion";
      }
    }
    return { ok: true };
  },

  async cancelarFecha(id, body) {
    const datos = db();
    const fecha = datos.fechas.find((f) => f.id === id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    fecha.estado = "cancelada";
    fecha.motivo_cierre = body.motivo;
    for (const r of datos.reservas.filter((x) => x.fecha_tour_id === id)) {
      if (["en_registro", "pendiente_firma", "pendiente_pago"].includes(r.estado)) {
        // Liberar cupos retenidos
        if (r.pasajeros.length > 0) {
          fecha.cupos_retenidos = Math.max(0, fecha.cupos_retenidos - r.pasajeros.length);
        }
        r.estado = "expirada";
        r.paso_actual = "cerrada";
        r.motivo_cierre = "fecha_cancelada";
      } else if (r.estado === "confirmada") {
        r.requiere_accion = "La salida fue cancelada. Elige reprogramar o reembolso.";
      }
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "salida", id, "salida.cancelada", fecha.estado, "cancelada", body.motivo);
    return { tarea_id: `tarea_${id}` };
  },

  async progresoCancelacion(tarea_id) {
    return { estado: "completada", porcentaje: 100 };
  },

  async autorizarSobrecupo(id, body) {
    const datos = db();
    const fecha = datos.fechas.find((f) => f.id === id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    if (body.codigo_totp.trim() !== "123456") {
      throw err(401, "NO_AUTENTICADO", "El código de confirmación no es válido.");
    }
    fecha.cupos_total += body.cupos_extra;
    fecha.sobrecupo_autorizado = true;
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "salida", id, "salida.sobrecupo", "—", `+${body.cupos_extra}`, body.motivo);
    return { ok: true };
  },

  async guardarTarifa(body) {
    const datos = db();
    if (body.id) {
      const i = datos.tarifas.findIndex((t) => t.id === body.id);
      if (i >= 0) {
        datos.tarifas[i] = { ...datos.tarifas[i], ...body } as Tarifa;
        return datos.tarifas[i] as Tarifa;
      }
      throw err(404, "NO_ENCONTRADO", "No encontramos esa tarifa.");
    }
    if (!body.fecha_tour_id) {
      throw err(422, "VALIDACION", "La tarifa debe estar asociada a una fecha de salida.");
    }
    const fecha = datos.fechas.find((f) => f.id === body.fecha_tour_id);
    if (!fecha) {
      throw err(404, "NO_ENCONTRADO", "No encontramos esa fecha de salida.");
    }
    const nueva: Tarifa = {
      id: `tar_${Math.random().toString(36).slice(2, 8)}`,
      fecha_tour_id: body.fecha_tour_id,
      categoria: body.categoria ?? "Adulto",
      edad_min: body.edad_min ?? 18,
      edad_max: body.edad_max ?? 120,
      precio_usd: body.precio_usd ?? "0.00",
    };
    datos.tarifas.push(nueva);
    return nueva;
  },

  async eliminarTarifa(id) {
    const datos = db();
    const i = datos.tarifas.findIndex((t) => t.id === id);
    if (i < 0) throw err(404, "NO_ENCONTRADO", "No encontramos esa tarifa.");
    datos.tarifas.splice(i, 1);
    return { ok: true };
  },

  async formulario(tour_id) {
    const datos = db();
    const formulario = datos.formularios.find((f) => f.tour_id === tour_id);
    // Permitir abrir el constructor incluso si no existe formulario
    if (!formulario) {
      return { formulario: null };
    }
    return { formulario };
  },

  async publicarFormulario(tour_id) {
    const datos = db();
    const formulario = datos.formularios.find((f) => f.tour_id === tour_id);
    if (!formulario) throw err(404, "NO_ENCONTRADO", "Este tour no tiene formulario.");
    return { version: 1, estado: "publicada" };
  },

  async guardarFormulario(tour_id, body) {
    const datos = db();
    let formulario = datos.formularios.find((f) => f.tour_id === tour_id);
    const errores: { campo: string; mensaje: string; nivel: "bloqueante" | "advertencia" }[] = [];

    const ids = new Set<string>();
    for (const campo of body.definicion.campos) {
      if (!campo.id) {
        errores.push({
          campo: "(sin id)",
          mensaje: "Todos los campos necesitan un identificador.",
          nivel: "bloqueante",
        });
        continue;
      }
      if (ids.has(campo.id)) {
        errores.push({
          campo: campo.id,
          mensaje: "Hay dos campos con el mismo identificador.",
          nivel: "bloqueante",
        });
      }
      ids.add(campo.id);
      if (!campo.label?.trim()) {
        errores.push({
          campo: campo.id,
          mensaje: "El campo necesita una etiqueta.",
          nivel: "bloqueante",
        });
      }
      if (campo.tipo === "select" || campo.tipo === "multiselect") {
        if (!campo.opciones || campo.opciones.length === 0) {
          errores.push({
            campo: campo.id,
            mensaje: "Agrega al menos una opción.",
            nivel: "bloqueante",
          });
        }
      }
      if (campo.visible_si) {
        const dep = body.definicion.campos.find((c: CampoDef) => c.id === campo.visible_si?.campo);
        if (!dep) {
          errores.push({
            campo: campo.id,
            mensaje: "La condición apunta a un campo inexistente.",
            nivel: "bloqueante",
          });
        } else if (dep.alcance !== campo.alcance && !dep.permite_por_pasajero) {
          errores.push({
            campo: campo.id,
            mensaje: `No puedes condicionar un campo "${campo.alcance}" a uno "${dep.alcance}".`,
            nivel: "advertencia",
          });
        }
      }
    }

    if (!formulario) {
      formulario = {
        id: `form_${tour_id}`,
        tour_id,
        definicion: body.definicion,
        actualizado_en: ahoraIso(),
      };
      datos.formularios.push(formulario);
      const tour = datos.tours.find((t) => t.id === tour_id);
      if (tour) tour.formulario_id = formulario.id;
    } else {
      formulario.definicion = body.definicion;
      formulario.actualizado_en = ahoraIso();
    }

    return { errores };
  },

  async salidas(params) {
    const datos = db();
    let filas = datos.fechas
      .filter((f) => (params?.tour_id ? f.tour_id === params.tour_id : true))
      .filter((f) => (params?.mes ? f.fecha_salida.startsWith(params.mes) : true))
      .filter((f) => (params?.estado ? f.estado === params.estado : true))
      .filter((f) => (params?.desde ? f.fecha_salida >= params.desde : true))
      .filter((f) => (params?.hasta ? f.fecha_salida <= params.hasta : true))
      .map((f) => {
        const alertas: string[] = [];
        const libres = f.cupos_total - f.cupos_vendidos - f.cupos_retenidos;
        if (f.estado === "publicada" && libres === 0) alertas.push("Agotada");
        else if (f.estado === "publicada" && libres > 0 && libres <= 3) alertas.push("Casi llena");
        if (f.estado === "cerrada") alertas.push("Cerrada");
        if (f.estado === "cancelada") alertas.push("Cancelada");
        return {
          fecha_tour_id: f.id,
          tour: datos.tours.find((t) => t.id === f.tour_id)?.nombre ?? "Tour",
          tour_id: f.tour_id,
          fecha: f.fecha_salida,
          hora: f.hora_salida,
          estado: f.estado,
          vendidos: f.cupos_vendidos,
          retenidos: f.cupos_retenidos,
          total: f.cupos_total,
          alertas,
        };
      });
    if (params?.busqueda) {
      const q = params.busqueda.toLowerCase().trim();
      filas = filas.filter((f) => f.tour.toLowerCase().includes(q));
    }
    filas.sort((a, b) =>
      params?.orden === "desc"
        ? b.fecha.localeCompare(a.fecha) || b.fecha_tour_id.localeCompare(a.fecha_tour_id)
        : a.fecha.localeCompare(b.fecha) || a.fecha_tour_id.localeCompare(b.fecha_tour_id),
    );
    const limite = params?.limite ?? 25;
    const cursor = params?.cursor ? Number.parseInt(params.cursor, 10) : 0;
    const pagina = filas.slice(cursor, cursor + limite);
    const siguiente = cursor + limite < filas.length ? String(cursor + limite) : null;
    return { items: pagina, next_cursor: siguiente, total: filas.length };
  },

  async salida(id) {
    const datos = db();
    const fecha = datos.fechas.find((f) => f.id === id);
    if (!fecha) throw err(404, "NO_ENCONTRADO", "No encontramos esa salida.");
    const tour = datos.tours.find((t) => t.id === fecha.tour_id);
    const manifest = datos.reservas.filter((r) => r.fecha_tour_id === id);
    const porEstado = new Map<EstadoReserva, number>();
    for (const r of manifest) porEstado.set(r.estado, (porEstado.get(r.estado) ?? 0) + 1);

    const opciones = fecha.opciones_cupo.map((o) => {
      const campo = datos.formularios
        .find((f) => f.id === tour?.formulario_id)
        ?.definicion.campos.find((c) => c.id === o.campo_id);
      const etiqueta = campo?.opciones?.find((op) => op.valor === o.opcion)?.label ?? o.opcion;
      const cantidad = manifest.reduce((acc, r) => {
        const v = r.respuestas_globales[o.campo_id];
        if (v === o.opcion) return acc + 1;
        return acc + r.pasajeros.filter((p) => p.respuestas[o.campo_id] === o.opcion).length;
      }, 0);
      return {
        opcion: etiqueta,
        campo_id: o.campo_id,
        cantidad,
        agotados: o.agotados,
        cupo: o.cupo,
      };
    });

    return {
      fecha,
      tour: (tour ?? {}) as Tour,
      tarifas: datos.tarifas.filter((t) => t.fecha_tour_id === id),
      reservas_por_estado: [...porEstado.entries()].map(([estado, total]) => ({ estado, total })),
      opciones,
      manifest,
    };
  },

  async clientes(params) {
    const datos = db();
    const porDocumento = new Map<
      string,
      { nombre: string; tipo_doc: string; documento: string; telefono: string; reservas: Reserva[] }
    >();
    for (const r of datos.reservas) {
      const t = r.pasajeros.find((p) => p.es_titular);
      if (!t || !t.documento) continue;
      const item = porDocumento.get(t.documento) ?? {
        nombre: t.nombre,
        tipo_doc: t.tipo_doc,
        documento: t.documento,
        telefono: "",
        reservas: [],
      };
      item.reservas.push(r);
      porDocumento.set(t.documento, item);
    }
    let items = [...porDocumento.values()].map((c) => ({
      id: c.documento,
      nombre: c.nombre,
      documento_enmascarado: `${c.tipo_doc}-****${c.documento.slice(-4)}`,
      telefono: c.telefono,
      reservas: c.reservas.length,
    }));
    if (params.busqueda) {
      const q = params.busqueda.toLowerCase().trim();
      items = items.filter(
        (c) =>
          c.nombre.toLowerCase().includes(q) ||
          c.documento_enmascarado.includes(q) ||
          c.telefono.includes(q),
      );
    }
    const limite = params.limite ?? 20;
    const cursor = params.cursor ? Number.parseInt(params.cursor, 10) : 0;
    const pagina = items.slice(cursor, cursor + limite);
    const siguiente = cursor + limite < items.length ? String(cursor + limite) : null;
    return { items: pagina, next_cursor: siguiente, total: items.length };
  },

  async cliente(id) {
    const datos = db();
    const reservas = datos.reservas.filter((r) =>
      r.pasajeros.some((p) => p.es_titular && p.documento === id),
    );
    const t = reservas[0]?.pasajeros.find((p) => p.es_titular);
    if (!t) throw err(404, "NO_ENCONTRADO", "No encontramos ese cliente.");

    const porTour = new Map<string, { tour_id: string; tour: string; veces: number }>();
    const fechasSalida: string[] = [];
    for (const r of reservas) {
      const f = datos.fechas.find((x) => x.id === r.fecha_tour_id);
      const tour = datos.tours.find((x) => x.id === f?.tour_id);
      const key = tour?.id ?? "sin_tour";
      const actual = porTour.get(key) ?? {
        tour_id: tour?.id ?? "",
        tour: tour?.nombre ?? "Sin tour",
        veces: 0,
      };
      actual.veces += 1;
      porTour.set(key, actual);
      if (f?.fecha_salida) fechasSalida.push(f.fecha_salida);
    }
    fechasSalida.sort();

    return {
      id,
      nombre: t.nombre,
      tipo_doc: t.tipo_doc,
      documento_enmascarado: `${t.tipo_doc}-****${t.documento.slice(-4)}`,
      telefono: "",
      correo: "",
      notas: notasCliente.get(id) ?? "",
      reservas,
      viajes: {
        total: reservas.length,
        confirmadas: reservas.filter((r) => r.estado === "confirmada").length,
        canceladas: reservas.filter((r) => r.estado === "cancelada").length,
        tours: [...porTour.values()],
        primera_fecha: fechasSalida[0] ?? null,
        ultima_fecha: fechasSalida[fechasSalida.length - 1] ?? null,
      },
    };
  },

  async guardarNotaCliente(id, body) {
    notasCliente.set(id, body.notas);
    const usuario = db().usuarios[0] as Usuario;
    auditoria(usuario, "cliente", id, "cliente.nota", "—", body.notas.slice(0, 60));
    return { ok: true };
  },

  async vouchers(reservaId) {
    const r = db().reservas.find((x) => x.id === reservaId);
    if (!r) throw err(404, "NO_ENCONTRADO", "No encontramos esa reserva.");
    if (!r.voucher) {
      r.voucher = {
        id: `vou_${r.id}`,
        version: 1,
        estado: "listo",
        vigente: true,
        generado_en: ahoraIso(),
        url_descarga: `/descarga/voucher?t=${r.ref_corta}`,
        verif_token: `qr_${r.id}`,
      };
      guardarReserva(r);
    }
    return [r.voucher];
  },

  async regenerarVoucher(reservaId, body) {
    const r = db().reservas.find((x) => x.id === reservaId);
    if (!r) throw err(404, "NO_ENCONTRADO", "No encontramos esa reserva.");
    const version = (r.voucher?.version ?? 0) + 1;
    r.voucher = {
      id: `vou_${r.id}_v${version}`,
      version,
      estado: "listo",
      vigente: true,
      generado_en: ahoraIso(),
      url_descarga: `/descarga/voucher?t=${r.ref_corta}`,
      verif_token: `qr_${r.id}`,
    };
    guardarReserva(r);
    const usuario = db().usuarios[0] as Usuario;
    auditoria(
      usuario,
      "reserva",
      r.id,
      "voucher.regenerar",
      `v${version - 1}`,
      body.motivo.slice(0, 60),
    );
    return r.voucher;
  },

  async reciboPago(id) {
    const datos = db();
    const pago = datos.pagos.find((p) => p.id === id);
    if (!pago) throw err(404, "NO_ENCONTRADO", "No encontramos ese pago.");
    if (pago.estado === "anulado") {
      throw err(422, "VALIDACION", "El pago está anulado: no tiene comprobante.");
    }
    const reserva = datos.reservas.find((r) => r.id === pago.reserva_id);
    return {
      url: urlReciboDemo(htmlReciboDemo(pago, reserva)),
      expira_en: new Date(Date.now() + 5 * 60_000).toISOString(),
    };
  },

  async voucherDescarga(voucherId) {
    const r = db().reservas.find((x) => x.voucher?.id === voucherId);
    if (!r?.voucher) throw err(404, "NO_ENCONTRADO", "No encontramos ese voucher.");
    return {
      url: `https://api.demo.local${r.voucher.url_descarga ?? `/descarga/voucher?t=${r.ref_corta}`}`,
      expira_en: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
  },

  async reportes(params) {
    const datos = db();
    const desde = params.desde;
    const hasta = params.hasta;
    const pagos = datos.pagos.filter((p) => {
      const f = p.fecha_pago;
      return f >= desde && f <= hasta;
    });

    const porTour = new Map<string, { total: number; reservas: number }>();
    const porMetodo = new Map<string, { total: number; pagos: number }>();
    for (const p of pagos) {
      const reserva = datos.reservas.find((r) => r.id === p.reserva_id);
      const tour = datos.tours.find(
        (t) => t.id === datos.fechas.find((f) => f.id === reserva?.fecha_tour_id)?.tour_id,
      );
      const key = tour?.nombre ?? "Sin tour";
      const actual = porTour.get(key) ?? { total: 0, reservas: 0 };
      actual.total += Math.round(Number.parseFloat(p.monto) * 100);
      actual.reservas += 1;
      porTour.set(key, actual);

      const m = porMetodo.get(p.metodo) ?? { total: 0, pagos: 0 };
      m.total += Math.round(Number.parseFloat(p.monto) * 100);
      m.pagos += 1;
      porMetodo.set(p.metodo, m);
    }

    const pendientes = datos.pagos.filter((p) => p.estado === "reportado");
    const reembolsos = datos.pagos.filter((p) => p.estado === "anulado");

    return {
      ventas_por_tour: [...porTour.entries()].map(([tour, v]) => ({
        tour,
        total_usd: (v.total / 100).toFixed(2),
        reservas: v.reservas,
      })),
      ventas_por_metodo: [...porMetodo.entries()].map(([metodo, v]) => ({
        metodo,
        total_usd: (v.total / 100).toFixed(2),
        pagos: v.pagos,
      })),
      pagos_pendientes: {
        total_usd: (
          pendientes.reduce((a, p) => a + Math.round(Number.parseFloat(p.monto) * 100), 0) / 100
        ).toFixed(2),
        pagos: pendientes.length,
      },
      reembolsos: {
        total_usd: (
          reembolsos.reduce((a, p) => a + Math.round(Number.parseFloat(p.monto) * 100), 0) / 100
        ).toFixed(2),
        count: reembolsos.length,
      },
      ocupacion: datos.fechas
        .filter((f) => f.fecha_salida >= desde && f.fecha_salida <= hasta)
        .map((f) => ({
          fecha: f.fecha_salida,
          tour: datos.tours.find((t) => t.id === f.tour_id)?.nombre ?? "Tour",
          vendidos: f.cupos_vendidos,
          total: f.cupos_total,
          pct: f.cupos_total > 0 ? Math.round((f.cupos_vendidos / f.cupos_total) * 100) : 0,
        })),
    };
  },

  // ── exportaciones (mock: genera "al instante" para demo) ────────────
  async exportaciones() {
    return [...exportacionesMock.values()];
  },

  async crearExportacion(tipo, filtros) {
    const exp: Exportacion = {
      id: `exp_${Date.now().toString(36)}`,
      tipo,
      filtros: filtros ?? {},
      estado: "lista",
      nombre_archivo: `${tipo}-${ahoraIso().slice(0, 10)}.xlsx`,
      solicitada_por: "admin",
      intentos: 1,
      creado_en: ahoraIso(),
      actualizado_en: ahoraIso(),
    };
    exportacionesMock.set(exp.id, exp);
    return exp;
  },

  async exportacion(id) {
    const exp = exportacionesMock.get(id);
    if (!exp) throw new Error("Exportación no encontrada");
    return exp;
  },

  async descargarExportacion(id) {
    const exp = exportacionesMock.get(id);
    if (!exp) throw new Error("Exportación no encontrada");
    return { url: `/mock/exports/${exp.nombre_archivo}`, expira_en: ahoraIso() };
  },

  async configuracion() {
    const datos = db();
    return {
      config: datos.config,
      tasa: datos.tasa,
      metodos: datos.metodos_pago,
      terminos: datos.terminos,
      politicas: datos.politicas,
      plantillas: datos.plantillas,
      promos: datos.promos,
      usuarios: datos.usuarios,
    };
  },

  async guardarConfiguracion(body) {
    const datos = db();
    const prospecto = { ...datos.config, ...body };

    const tocaTiempos =
      body.minutos_inactividad !== undefined ||
      body.hold_horas !== undefined ||
      body.enlace_vigencia_horas !== undefined;

    if (tocaTiempos) {
      const minutos = Number(prospecto.minutos_inactividad);
      const hold = Number(prospecto.hold_horas);
      const enlace = Number(prospecto.enlace_vigencia_horas);
      const invalido = (campo: string, mensaje: string) =>
        err(422, "VALIDACION", mensaje, { detalles: [{ campo, mensaje }] });

      if (!Number.isInteger(minutos) || minutos < 5 || minutos > 1440) {
        throw invalido("minutos_inactividad", "Usa un número entero entre 5 y 1440 minutos.");
      }
      if (!Number.isInteger(hold) || hold < 1 || hold > 72) {
        throw invalido("hold_horas", "Usa un número entero entre 1 y 72 horas.");
      }
      if (!Number.isInteger(enlace) || enlace < 2 || enlace > 720) {
        throw invalido("enlace_vigencia_horas", "Usa un número entero entre 2 y 720 horas.");
      }
      if (enlace <= hold) {
        throw invalido(
          "enlace_vigencia_horas",
          "La vigencia del enlace debe ser mayor que el hold de la reserva.",
        );
      }
      if (enlace * 60 <= minutos) {
        throw invalido(
          "enlace_vigencia_horas",
          "La vigencia del enlace debe ser mayor que el tiempo para completar el formulario.",
        );
      }
    }

    datos.config = prospecto;
    return datos.config;
  },

  // ── puntos de salida (catálogo global) ────────────────────────────────

  async puntosSalida() {
    return [...db().puntos_salida].sort((a, b) => a.orden - b.orden);
  },

  async crearPuntoSalida(body) {
    const datos = db();
    const nombre = body.nombre.trim();
    if (!nombre)
      throw err(422, "VALIDACION", "El punto necesita un nombre.", {
        detalles: [{ campo: "nombre", mensaje: "Escribe el nombre del punto." }],
      });
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.hora)) {
      throw err(422, "VALIDACION", "La hora debe tener formato HH:MM, por ejemplo 06:30.", {
        detalles: [{ campo: "hora", mensaje: "Hora inválida." }],
      });
    }
    const clave =
      (body.clave ?? nombre)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40) || "punto";
    if (datos.puntos_salida.some((p) => p.clave === clave)) {
      throw err(422, "VALIDACION", `Ya existe un punto con la clave «${clave}».`, {
        detalles: [{ campo: "clave", mensaje: "Clave duplicada." }],
      });
    }
    const punto: PuntoSalida = {
      id: `pto_${(datos.puntos_salida.length + 1).toString(36)}_${Date.now().toString(36)}`,
      clave,
      nombre,
      hora: body.hora,
      referencia: body.referencia?.trim() || null,
      ciudad: body.ciudad?.trim() || null,
      seleccionable: body.seleccionable !== false,
      orden: datos.puntos_salida.length,
      activo: true,
    };
    datos.puntos_salida.push(punto);
    return punto;
  },

  async actualizarPuntoSalida(id, body) {
    const datos = db();
    const punto = datos.puntos_salida.find((p) => p.id === id);
    if (!punto) throw err(404, "NO_ENCONTRADO", "No encontramos ese punto de salida.");
    if (body.nombre !== undefined) punto.nombre = body.nombre.trim() || punto.nombre;
    if (body.hora !== undefined) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.hora)) {
        throw err(422, "VALIDACION", "La hora debe tener formato HH:MM, por ejemplo 06:30.", {
          detalles: [{ campo: "hora", mensaje: "Hora inválida." }],
        });
      }
      punto.hora = body.hora;
    }
    if (body.referencia !== undefined) punto.referencia = body.referencia?.trim() || null;
    if (body.ciudad !== undefined) punto.ciudad = body.ciudad?.trim() || null;
    if (body.seleccionable !== undefined) punto.seleccionable = body.seleccionable;
    if (body.orden !== undefined) punto.orden = body.orden;
    if (body.activo !== undefined) punto.activo = body.activo;
    return punto;
  },

  async eliminarPuntoSalida(id) {
    const datos = db();
    const indice = datos.puntos_salida.findIndex((p) => p.id === id);
    if (indice < 0) throw err(404, "NO_ENCONTRADO", "No encontramos ese punto de salida.");
    const punto = datos.puntos_salida[indice] as PuntoSalida;

    // ¿Ya se usó en respuestas de reservas? → se desactiva en vez de borrar.
    const enUso =
      datos.reservas.some((r) => r.respuestas_globales["punto_abordaje"] === punto.clave) ||
      datos.reservas.some((r) =>
        r.pasajeros.some((p) => p.respuestas["punto_abordaje"] === punto.clave),
      );

    if (enUso) {
      punto.activo = false;
      return { ...punto, eliminado: false };
    }
    datos.puntos_salida.splice(indice, 1);
    return { ...punto, activo: false, eliminado: true };
  },

  async registrarTasa(body) {
    const datos = db();
    for (const t of datos.tasa) t.vigente = false;
    const nueva: TasaCambio = {
      id: `tasa_${(datos.tasa.length + 1).toString(36)}`,
      valor: body.valor,
      registrada_por: "Administrador",
      registrada_en: ahoraIso(),
      vigente: true,
    };
    datos.tasa.push(nueva);
    return nueva;
  },

  async guardarMetodoPago(body) {
    const datos = db();
    if (body.id) {
      const i = datos.metodos_pago.findIndex((m) => m.id === body.id);
      if (i >= 0) {
        const actual = datos.metodos_pago[i] as MetodoPago;
        datos.metodos_pago[i] = {
          ...actual,
          ...body,
          id: actual.id,
          nombre: body.nombre ?? actual.nombre,
          moneda: body.moneda ?? actual.moneda,
          activo: body.activo ?? actual.activo,
          orden: body.orden ?? actual.orden,
          datos: body.datos ?? actual.datos,
          campos_requeridos: body.campos_requeridos ?? actual.campos_requeridos,
          requiere_comprobante: body.requiere_comprobante ?? actual.requiere_comprobante,
        };
      }
      return datos.metodos_pago[i] as MetodoPago;
    }
    const nuevo: MetodoPago = {
      id: (body.id ?? "efectivo") as MetodoPago["id"],
      nombre: body.nombre ?? "Método",
      moneda: body.moneda ?? "USD",
      activo: body.activo ?? true,
      orden: body.orden ?? datos.metodos_pago.length,
      datos: body.datos ?? [],
      campos_requeridos: body.campos_requeridos ?? [],
      requiere_comprobante: body.requiere_comprobante ?? true,
    };
    datos.metodos_pago.push(nuevo);
    return nuevo;
  },

  async publicarTerminos(body) {
    const datos = db();
    for (const t of datos.terminos) t.activa = false;
    const nueva = {
      id: `ter_${(datos.terminos.length + 1).toString(36)}`,
      version: (datos.terminos.at(-1)?.version ?? 0) + 1,
      titulo: body.titulo,
      cuerpo: body.cuerpo,
      publicada_en: ahoraIso(),
      activa: true,
      hash: hashSimple(body.cuerpo),
    };
    datos.terminos.push(nueva);
    return nueva;
  },

  async guardarPlantilla(body) {
    const datos = db();
    if (body.id) {
      const i = datos.plantillas.findIndex((p) => p.id === body.id);
      if (i >= 0) {
        const actual = datos.plantillas[i]!;
        datos.plantillas[i] = {
          ...actual,
          ...body,
          id: actual.id,
          clave: body.clave ?? actual.clave,
          nombre: body.nombre ?? actual.nombre,
          variables: body.variables ?? actual.variables,
          cuerpo: body.cuerpo ?? actual.cuerpo,
        };
      }
      return datos.plantillas[i]!;
    }
    const nueva = {
      id: `plt_${(datos.plantillas.length + 1).toString(36)}`,
      clave: body.clave ?? "nueva",
      nombre: body.nombre ?? "Plantilla",
      variables: body.variables ?? [],
      cuerpo: body.cuerpo ?? "",
    };
    datos.plantillas.push(nueva);
    return nueva;
  },

  async guardarPolitica(body) {
    const datos = db();
    if (body.id) {
      const i = datos.politicas.findIndex((p) => p.id === body.id);
      if (i >= 0) {
        const actual = datos.politicas[i]!;
        datos.politicas[i] = {
          ...actual,
          ...body,
          id: actual.id,
          nombre: body.nombre ?? actual.nombre,
          tramos: body.tramos ?? actual.tramos,
        };
      }
      return datos.politicas[i]!;
    }
    const nueva = {
      id: `pol_${(datos.politicas.length + 1).toString(36)}`,
      nombre: body.nombre ?? "Política",
      tramos: body.tramos ?? [],
    };
    datos.politicas.push(nueva);
    return nueva;
  },

  async guardarPromo(body) {
    const datos = db();
    if (body.id) {
      const i = datos.promos.findIndex((p) => p.id === body.id);
      if (i >= 0) {
        const actual = datos.promos[i]!;
        datos.promos[i] = {
          ...actual,
          ...body,
          id: actual.id,
          codigo: body.codigo ?? actual.codigo,
          tipo: body.tipo ?? actual.tipo,
          valor: body.valor ?? actual.valor,
          vigente_desde: body.vigente_desde ?? actual.vigente_desde,
          vigente_hasta: body.vigente_hasta ?? actual.vigente_hasta,
          usos_max: body.usos_max ?? actual.usos_max,
          usos: actual.usos,
          activo: body.activo ?? actual.activo,
        };
      }
      return datos.promos[i]!;
    }
    const nuevo = {
      id: `prm_${(datos.promos.length + 1).toString(36)}`,
      codigo: body.codigo ?? "NUEVO",
      tipo: body.tipo ?? "porcentaje",
      valor: body.valor ?? 0,
      vigente_desde: body.vigente_desde ?? ahoraIso(),
      vigente_hasta: body.vigente_hasta ?? "",
      usos_max: body.usos_max ?? 100,
      usos: 0,
      activo: body.activo ?? true,
    };
    datos.promos.push(nuevo);
    return nuevo;
  },

  async guardarUsuario(body) {
    const datos = db();
    if (body.id) {
      const i = datos.usuarios.findIndex((u) => u.id === body.id);
      if (i >= 0) {
        const actual = datos.usuarios[i]!;
        datos.usuarios[i] = {
          ...actual,
          ...body,
          id: actual.id,
          nombre: body.nombre ?? actual.nombre,
          correo: body.correo ?? actual.correo,
          rol: body.rol ?? actual.rol,
          dos_factores_activo: body.dos_factores_activo ?? actual.dos_factores_activo,
          activo: body.activo ?? actual.activo,
        };
      }
      return datos.usuarios[i]!;
    }
    const nuevo: Usuario = {
      id: `usr_${Math.random().toString(36).slice(2, 8)}`,
      nombre: body.nombre ?? "Nuevo usuario",
      correo: body.correo ?? "",
      rol: body.rol ?? "OP",
      dos_factores_activo: body.dos_factores_activo ?? false,
      activo: body.activo ?? true,
    };
    datos.usuarios.push(nuevo);
    return nuevo;
  },

  async usuariosListar() {
    return db().usuarios;
  },

  async usuarioCrear(body) {
    const datos = db();
    const base = `${body.nombre} ${body.apellido ?? ""}`.toLowerCase().replace(/[^a-z0-9.]+/g, "");
    const correo = `${base}@escapatetour.app`;
    const nuevo: Usuario = {
      id: `usr_${Math.random().toString(36).slice(2, 8)}`,
      nombre: `${body.nombre} ${body.apellido ?? ""}`.trim(),
      correo,
      rol: (body.roles?.[0] ?? "OP") as Usuario["rol"],
      dos_factores_activo: false,
      activo: true,
      debe_cambiar_password: true,
    };
    datos.usuarios.push(nuevo);
    return { usuario: nuevo, password_temporal: "esc-demo-demo" };
  },

  async usuarioActualizar(id, body) {
    const datos = db();
    const i = datos.usuarios.findIndex((u) => u.id === id);
    if (i < 0) throw new Error("Usuario no encontrado");
    const actual = datos.usuarios[i]!;
    datos.usuarios[i] = {
      ...actual,
      ...body,
      rol: body.roles?.[0] ? (body.roles[0] as Usuario["rol"]) : actual.rol,
    };
    return datos.usuarios[i]!;
  },

  async resetPasswordUsuario(id) {
    const datos = db();
    const u = datos.usuarios.find((x) => x.id === id);
    if (u) u.debe_cambiar_password = true;
    return { password_temporal: "esc-demo-demo" };
  },

  async cambiarPassword() {
    return { ok: true as const };
  },

  async subirFirmaEmpresa(body) {
    const datos = db();
    datos.config.firma_empresa_fecha = ahoraIso();
    if (body.imagen_base64) {
      // Preview en modo demo: la data URL se guarda tal cual.
      datos.config.firma_empresa_url = String(body.imagen_base64);
    }
    const usuario = datos.usuarios[0] as Usuario;
    auditoria(usuario, "configuracion", "firma_empresa", "firma.subida", "—", body.nombre);
    return { ok: true, fecha: datos.config.firma_empresa_fecha };
  },

  async auditoria(params) {
    const datos = db();
    let items = datos.auditoria;
    if (params?.entidad) items = items.filter((a) => a.entidad === params.entidad);
    if (params?.usuario_id) items = items.filter((a) => a.usuario_id === params.usuario_id);
    if (params?.accion) items = items.filter((a) => a.accion.includes(params.accion as string));
    return items;
  },

  async correos(params) {
    // Logs de ejemplo derivados de las reservas: cada una "envió" su OTP y su
    // voucher, igual que hace el backend real sobre `email_log`.
    const datos = db();
    const items: CorreoLog[] = [];
    datos.reservas.slice(0, 25).forEach((reserva, indice) => {
      const titular = reserva.pasajeros.find((p) => p.es_titular);
      const correo = (titular?.correo ?? "titular@example.com").toLowerCase();
      const base = Date.now() - indice * 3_600_000;
      const estados: CorreoLog["estado"][] = ["enviado", "enviado", "en_cola", "fallido"];
      const estado = estados[indice % estados.length] ?? "enviado";
      items.push(
        {
          id: `correo_otp_${indice}`,
          fecha: new Date(base - 60_000).toISOString(),
          reserva_id: reserva.id,
          plantilla: "otp",
          destinatario: correo,
          asunto: "482913 es tu código de verificación",
          estado: "enviado",
          proveedor_msg_id: `msg_demo_${indice}`,
          error: null,
        },
        {
          id: `correo_vou_${indice}`,
          fecha: new Date(base).toISOString(),
          reserva_id: reserva.id,
          plantilla: "voucher",
          destinatario: correo,
          asunto: `Tu voucher ${reserva.codigo} - ${reserva.tour_nombre ?? "Tour"}`,
          estado,
          proveedor_msg_id: estado === "enviado" ? `msg_demo_v${indice}` : null,
          error: estado === "fallido" ? "Resend 500 (demo)" : null,
        },
      );
    });
    items.sort((a, b) => b.fecha.localeCompare(a.fecha));
    let filtrados = items;
    if (params?.estado) filtrados = filtrados.filter((c) => c.estado === params.estado);
    if (params?.plantilla) filtrados = filtrados.filter((c) => c.plantilla === params.plantilla);
    if (params?.destinatario) {
      const q = params.destinatario.toLowerCase();
      filtrados = filtrados.filter(
        (c) =>
          c.destinatario.toLowerCase().includes(q) || (c.asunto ?? "").toLowerCase().includes(q),
      );
    }
    if (params?.reserva_id) filtrados = filtrados.filter((c) => c.reserva_id === params.reserva_id);
    return filtrados.slice(0, 200);
  },

  async logs(params) {
    // Logs de ejemplo: errores y warnings ficticios para la demo del panel.
    const items: AppLog[] = [
      {
        id: "1",
        fecha: new Date(Date.now() - 45 * 60_000).toISOString(),
        nivel: "error",
        status_code: 500,
        codigo: "ERROR_INTERNO",
        mensaje: "duplicate key value violates unique constraint (demo)",
        stack:
          "Error: duplicate key value violates unique constraint\n    at Object.<anonymous> (/app/dist/modules/reservas/reservas.service.js:120:15)",
        request_id: "req_demo_001",
        metodo: "POST",
        ruta: "/api/v1/reservas",
        usuario_id: null,
        ip: "186.10.20.30",
      },
      {
        id: "2",
        fecha: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        nivel: "warn",
        status_code: 429,
        codigo: "DEMASIADAS_SOLICITUDES",
        mensaje: "Demasiados intentos. Espera un momento antes de volver a intentarlo.",
        stack: null,
        request_id: "req_demo_002",
        metodo: "POST",
        ruta: "/api/v1/auth/login",
        usuario_id: null,
        ip: "186.10.20.31",
      },
      {
        id: "3",
        fecha: new Date(Date.now() - 26 * 3_600_000).toISOString(),
        nivel: "warn",
        status_code: null,
        codigo: "OUTBOX_FALLO",
        mensaje: "Outbox #42 (voucher.generar) falló: Resend 500 (demo)",
        stack: null,
        request_id: null,
        metodo: "JOB",
        ruta: "jobs/outbox",
        usuario_id: null,
        ip: null,
      },
    ];
    let filtrados = items;
    if (params?.nivel === "error" || params?.nivel === "warn") {
      filtrados = filtrados.filter((l) => l.nivel === params.nivel);
    }
    if (params?.codigo) filtrados = filtrados.filter((l) => l.codigo === params.codigo);
    if (params?.request_id) {
      filtrados = filtrados.filter((l) => l.request_id === params.request_id);
    }
    if (params?.q) {
      const q = params.q.toLowerCase();
      filtrados = filtrados.filter(
        (l) => l.mensaje.toLowerCase().includes(q) || (l.ruta ?? "").toLowerCase().includes(q),
      );
    }
    return filtrados;
  },
};

// ---------------------------------------------------------------------------
// Credenciales de la demo
// ---------------------------------------------------------------------------

interface Credencial {
  correo: string;
  password: string;
}

const CREDENCIALES: (Credencial & { rol: string })[] = [
  { correo: "admin@escapetour.app", password: "demo1234", rol: "SA" },
  { correo: "operador@escapetour.app", password: "demo1234", rol: "OP" },
  { correo: "validador@escapetour.app", password: "demo1234", rol: "VAL" },
  { correo: "guia@escapetour.app", password: "demo1234", rol: "GU" },
];

// ---------------------------------------------------------------------------
// Superficie pública
// ---------------------------------------------------------------------------

export const api: ApiSurface = { publica, admin };

/** Ventas aprobadas agrupadas por mes (últimos 12 meses). */
function ventasPorMes(datos: ReturnType<typeof db>) {
  const meses = new Map<string, { total: number; reservas: number }>();
  for (const p of datos.pagos) {
    if (p.estado !== "aprobado" || !p.fecha_pago) continue;
    const mes = p.fecha_pago.slice(0, 7);
    const actual = meses.get(mes) ?? { total: 0, reservas: 0 };
    actual.total += Math.round(Number.parseFloat(p.monto) * 100);
    actual.reservas += 1;
    meses.set(mes, actual);
  }
  const ahora = new Date();
  const resultado: { mes: string; total_usd: string; reservas: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(ahora.getFullYear(), ahora.getMonth() - i, 1);
    const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const v = meses.get(mes) ?? { total: 0, reservas: 0 };
    resultado.push({ mes, total_usd: (v.total / 100).toFixed(2), reservas: v.reservas });
  }
  return resultado;
}

/** Reinicia la base en memoria (útil para la demo y para pruebas). */
export function reiniciarDemo(): void {
  resetDb();
  IDEMPORALIDAD.clear();
  sesiones.clear();
  notasCliente.clear();
  exportacionesMock.clear();
}

export type { LineaPrecio, Progreso, Respuesta };
