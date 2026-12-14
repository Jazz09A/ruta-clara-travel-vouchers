import {
  addDecimals,
  multiplyDecimal,
  plural,
  subtractDecimals,
  toDecimalString,
} from "@/lib/format";
import { edadEn } from "@/lib/format";
import type { Categoria, CupoOpcion, LineaPrecio, Respuesta, UnidadPrecio } from "./types";

/**
 * Cálculo del precio (PRD §11).
 *
 * En producción lo calcula el servidor; en esta demo el "servidor" es este
 * módulo. Todas las sumas de dinero se hacen con las helpers de
 * `@/lib/format`: el dinero siempre viaja como string decimal.
 */

export interface ExtraCalculo {
  id: string;
  label: string;
  precio_usd: string;
  cantidad_max: number;
}

/** Categorías que se agrupan en parejas; el resto siempre va por persona. */
export const CATEGORIAS_PAREJABLES: ReadonlySet<Categoria> = new Set(["Adulto"]);

export interface TarifaCalculo {
  categoria: Categoria;
  /** Precio por unidad (persona, o pareja en categorías parejables). */
  precio_usd: string;
  /** Tarifa del pasajero sin pareja (sólo en tours `por_pareja`). */
  precio_individual_usd?: string | null;
}

export interface PasajeroCalculo {
  categoria: Categoria;
  respuestas?: Record<string, Respuesta>;
  /** Identidad opcional para el desglose nominal (ref = ref_cliente). */
  ref?: string | undefined;
  etiqueta?: string | undefined;
}

export interface EntradaCalculo {
  pasajeros: PasajeroCalculo[];
  tarifas: TarifaCalculo[];
  unidad_precio?: UnidadPrecio;
  camposExtra: ExtraCalculo[];
  respuestasGlobales: Record<string, Respuesta>;
  cuposOpcion?: CupoOpcion[];
  promocion?: { tipo: "porcentaje" | "monto"; valor: number };
  saldoPrevio?: string;
}

export interface ResultadoCalculo {
  lineas: LineaPrecio[];
  subtotal_usd: string;
  adicionales_usd: string;
  descuento_usd: string;
  total_usd: string;
  saldo_usd: string;
  advertencias: string[];
}

/** Un monto nunca baja de cero (PRD §11). */
function noNegativo(valor: string): string {
  const normalizado = toDecimalString(valor);
  return Number.parseFloat(normalizado) < 0 ? "0.00" : normalizado;
}

/** Convierte una respuesta en cantidad (los extras son enteros). */
function aCantidad(valor: Respuesta | undefined): number | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string" && valor.trim() !== "") {
    const n = Number.parseFloat(valor);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

/**
 * Cantidad contratada de un ítem con costo.
 * El valor global manda; si no hay valor global, se suman los de cada
 * pasajero (un extra `por_reserva` con `permite_por_pasajero` no se duplica).
 */
function cantidadExtra(id: string, entrada: EntradaCalculo): number {
  const global = aCantidad(entrada.respuestasGlobales[id]);
  if (global !== null) return global;

  let total = 0;
  for (const pasajero of entrada.pasajeros) {
    const valor = aCantidad(pasajero.respuestas?.[id]);
    if (valor !== null) total += valor;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Subtotal de tarifas por unidad de cobro (Strategy: una función por unidad)
// ---------------------------------------------------------------------------

interface SubtotalTarifas {
  lineas: LineaPrecio[];
  subtotal: string;
  advertencias: string[];
}

type EstrategiaSubtotal = (
  porCategoria: Map<Categoria, number>,
  tarifas: TarifaCalculo[],
  pasajeros?: { categoria: Categoria; ref?: string | undefined; etiqueta?: string | undefined }[],
) => SubtotalTarifas;

const sinTarifa = (categoria: Categoria): string =>
  `No tenemos tarifa para la categoría ${categoria}. Contacta a la agencia para regularizar el pago.`;

function contarPorCategoria(pasajeros: { categoria: Categoria }[]): Map<Categoria, number> {
  const porCategoria = new Map<Categoria, number>();
  for (const pasajero of pasajeros) {
    porCategoria.set(pasajero.categoria, (porCategoria.get(pasajero.categoria) ?? 0) + 1);
  }
  return porCategoria;
}

function lineaPorPersona(categoria: Categoria, cantidad: number, precioUnit: string): LineaPrecio {
  const unitario = toDecimalString(precioUnit);
  return {
    concepto: categoria,
    detalle: `${plural(cantidad, "pasajero", "pasajeros")} x $${unitario}`,
    cantidad,
    precio_usd: unitario,
    total_usd: multiplyDecimal(unitario, cantidad),
  };
}

const subtotalPorPersona: EstrategiaSubtotal = (porCategoria, tarifas) => {
  const resultado: SubtotalTarifas = { lineas: [], subtotal: "0.00", advertencias: [] };
  for (const [categoria, cantidad] of porCategoria) {
    const tarifa = tarifas.find((t) => t.categoria === categoria);
    if (!tarifa) {
      resultado.advertencias.push(sinTarifa(categoria));
      continue;
    }
    const linea = lineaPorPersona(categoria, cantidad, tarifa.precio_usd);
    resultado.lineas.push(linea);
    resultado.subtotal = addDecimals(resultado.subtotal, linea.total_usd);
  }
  return resultado;
};

const subtotalPorPareja: EstrategiaSubtotal = (porCategoria, tarifas, pasajeros) => {
  const resultado: SubtotalTarifas = { lineas: [], subtotal: "0.00", advertencias: [] };
  const sumar = (linea: LineaPrecio) => {
    resultado.lineas.push(linea);
    resultado.subtotal = addDecimals(resultado.subtotal, linea.total_usd);
  };
  for (const [categoria, cantidad] of porCategoria) {
    const tarifa = tarifas.find((t) => t.categoria === categoria);
    if (!tarifa) {
      resultado.advertencias.push(sinTarifa(categoria));
      continue;
    }
    if (!CATEGORIAS_PAREJABLES.has(categoria)) {
      sumar(lineaPorPersona(categoria, cantidad, tarifa.precio_usd));
      continue;
    }
    const identidades = pasajeros?.filter(
      (p) => p.categoria === categoria && (p.ref || p.etiqueta),
    );
    const nominal = identidades?.length === cantidad ? identidades : undefined;
    const parejas = Math.floor(cantidad / 2);
    const sueltos = cantidad - parejas * 2;
    if (parejas > 0) {
      const unitario = toDecimalString(tarifa.precio_usd);
      if (nominal) {
        for (let g = 0; g < parejas; g++) {
          const miembros = nominal
            .slice(g * 2, g * 2 + 2)
            .map((p) => ({ ref: p.ref, etiqueta: p.etiqueta }));
          sumar({
            concepto: categoria,
            detalle: `Pareja ${g + 1}: ${miembros.map((m) => m.etiqueta ?? "").join(" + ")} x $${unitario}`,
            cantidad: 1,
            precio_usd: unitario,
            total_usd: unitario,
            pasajeros: miembros,
          });
        }
      } else {
        sumar({
          concepto: categoria,
          detalle: `${plural(parejas, "pareja", "parejas")} x $${unitario}`,
          cantidad: parejas,
          precio_usd: unitario,
          total_usd: multiplyDecimal(unitario, parejas),
        });
      }
    }
    if (sueltos > 0) {
      const individual = toDecimalString(tarifa.precio_individual_usd ?? tarifa.precio_usd);
      if (nominal) {
        for (const miembro of nominal.slice(parejas * 2)) {
          sumar({
            concepto: categoria,
            detalle: `${miembro.etiqueta ?? "Pasajero"} (individual) x $${individual}`,
            cantidad: 1,
            precio_usd: individual,
            total_usd: individual,
            pasajeros: [{ ref: miembro.ref, etiqueta: miembro.etiqueta }],
          });
        }
      } else {
        sumar({
          concepto: categoria,
          detalle: `${plural(sueltos, "pasajero individual", "pasajeros individuales")} x $${individual}`,
          cantidad: sueltos,
          precio_usd: individual,
          total_usd: multiplyDecimal(individual, sueltos),
        });
      }
    }
  }
  return resultado;
};

/**
 * Asignación automática de parejas por orden: las categorías parejables
 * se agrupan de a dos por categoría (grupo numerado globalmente en orden
 * de aparición) y el último impar queda `individual`. Devuelve el rol por
 * índice del arreglo o `null` si el pasajero no aplica.
 */
export function asignarRolesCobro(
  pasajeros: { categoria: Categoria }[],
  unidad: UnidadPrecio | undefined,
): ({ rol_cobro: "pareja" | "individual"; pareja_grupo: number | null } | null)[] {
  const roles: ({ rol_cobro: "pareja" | "individual"; pareja_grupo: number | null } | null)[] =
    pasajeros.map(() => null);
  if (unidad !== "por_pareja") return roles;
  let siguienteGrupo = 1;
  for (const categoria of CATEGORIAS_PAREJABLES) {
    const indices = pasajeros
      .map((p, i) => (p.categoria === categoria ? i : -1))
      .filter((i) => i >= 0);
    for (let k = 0; k < indices.length; k += 2) {
      const a = indices[k];
      const b = indices[k + 1];
      if (a !== undefined && b !== undefined) {
        roles[a] = { rol_cobro: "pareja", pareja_grupo: siguienteGrupo };
        roles[b] = { rol_cobro: "pareja", pareja_grupo: siguienteGrupo };
        siguienteGrupo += 1;
      } else if (a !== undefined) {
        roles[a] = { rol_cobro: "individual", pareja_grupo: null };
      }
    }
  }
  return roles;
}

/** Estrategias de subtotal por unidad de cobro (extensible: una por unidad). */
export const ESTRATEGIAS_UNIDAD: Record<UnidadPrecio, EstrategiaSubtotal> = {
  por_persona: subtotalPorPersona,
  por_pareja: subtotalPorPareja,
};

/**
 * Calcula el desglose de la reserva.
 * Subtotal (tarifas por categoría) + adicionales (ítems con costo) −
 * descuentos, con saldo pendiente sobre lo ya pagado (PRD §11).
 */
export function calcularPrecio(entrada: EntradaCalculo): ResultadoCalculo {
  // 1. Líneas por categoría según la unidad de cobro.
  const tarifasBase = ESTRATEGIAS_UNIDAD[entrada.unidad_precio ?? "por_persona"](
    contarPorCategoria(entrada.pasajeros),
    entrada.tarifas,
    entrada.pasajeros,
  );
  const advertencias: string[] = [...tarifasBase.advertencias];
  const lineas: LineaPrecio[] = [...tarifasBase.lineas];
  const subtotal = tarifasBase.subtotal;

  // 2. Adicionales: ítems con costo por cantidad (precio del snapshot).
  let adicionales = "0.00";
  for (const extra of entrada.camposExtra) {
    const cantidad = cantidadExtra(extra.id, entrada);
    if (cantidad <= 0) continue;

    if (extra.cantidad_max > 0 && cantidad > extra.cantidad_max) {
      advertencias.push(
        `La cantidad de «${extra.label}» (${cantidad}) supera el máximo permitido (${extra.cantidad_max}).`,
      );
    }

    const unitario = toDecimalString(extra.precio_usd);
    const total = multiplyDecimal(unitario, cantidad);
    lineas.push({
      concepto: extra.label,
      detalle: `${plural(cantidad, "unidad", "unidades")} x $${unitario}`,
      cantidad,
      precio_usd: unitario,
      total_usd: total,
    });
    adicionales = addDecimals(adicionales, total);
  }

  // 3. Descuento por promoción.
  const base = addDecimals(subtotal, adicionales);
  let descuento = "0.00";
  if (entrada.promocion) {
    if (entrada.promocion.tipo === "porcentaje") {
      descuento = multiplyDecimal(base, entrada.promocion.valor / 100);
    } else {
      descuento = toDecimalString(entrada.promocion.valor);
    }
    if (Number.parseFloat(descuento) > Number.parseFloat(base)) {
      descuento = base;
    }
  }

  // 4. Total y saldo.
  const total = noNegativo(subtractDecimals(base, descuento));
  const saldo = noNegativo(subtractDecimals(total, entrada.saldoPrevio ?? "0.00"));

  return {
    lineas,
    subtotal_usd: subtotal,
    adicionales_usd: adicionales,
    descuento_usd: toDecimalString(descuento),
    total_usd: total,
    saldo_usd: saldo,
    advertencias,
  };
}

// ---------------------------------------------------------------------------
// Pricing administrado (precio gestionado por la agencia)
// ---------------------------------------------------------------------------

export interface LineaAdminCalculo {
  concepto: string;
  cantidad: number;
  precio_unit_usd: string;
}

export interface AjusteAdminCalculo {
  tipo: "descuento" | "recargo";
  monto_usd: string;
  motivo?: string | undefined;
}

export interface EntradaCalculoAdministrado {
  pasajeros: { categoria: Categoria; ref?: string | undefined; etiqueta?: string | undefined }[];
  tarifas: TarifaCalculo[];
  unidad_precio?: UnidadPrecio | undefined;
  /** Cargos extra gestionados por el admin (toldos y demás). */
  lineas?: LineaAdminCalculo[] | undefined;
  /** Ajustes manuales del admin (descuentos/recargos con motivo). */
  ajustes?: AjusteAdminCalculo[] | undefined;
  saldoPrevio?: string | undefined;
}

/**
 * Espejo de `calcularPrecioAdministrado` del backend: la base de tarifas se
 * calcula con los pasajeros reales y el admin solo gestiona deltas (líneas
 * extra y ajustes). El cliente nunca ve este desglose.
 */
export function calcularPrecioAdministrado(entrada: EntradaCalculoAdministrado): ResultadoCalculo {
  const tarifasBase = ESTRATEGIAS_UNIDAD[entrada.unidad_precio ?? "por_persona"](
    contarPorCategoria(entrada.pasajeros),
    entrada.tarifas,
    entrada.pasajeros,
  );
  const advertencias: string[] = [...tarifasBase.advertencias];
  const lineas: LineaPrecio[] = [...tarifasBase.lineas];
  const subtotal = tarifasBase.subtotal;

  let adicionales = "0.00";
  for (const linea of entrada.lineas ?? []) {
    const cantidad = Math.max(0, Math.floor(linea.cantidad));
    if (cantidad <= 0) continue;
    const unitario = toDecimalString(linea.precio_unit_usd);
    const total = multiplyDecimal(unitario, cantidad);
    lineas.push({
      concepto: linea.concepto,
      detalle: `${plural(cantidad, "unidad", "unidades")} x $${unitario}`,
      cantidad,
      precio_usd: unitario,
      total_usd: total,
    });
    adicionales = addDecimals(adicionales, total);
  }

  let descuentos = "0.00";
  for (const ajuste of entrada.ajustes ?? []) {
    const monto = toDecimalString(ajuste.monto_usd);
    const concepto =
      ajuste.motivo?.trim() || (ajuste.tipo === "descuento" ? "Descuento" : "Recargo");
    if (ajuste.tipo === "descuento") {
      descuentos = addDecimals(descuentos, monto);
      lineas.push({
        concepto,
        detalle: "Descuento administrativo",
        cantidad: 1,
        precio_usd: `-${monto}`,
        total_usd: `-${monto}`,
      });
    } else {
      lineas.push({
        concepto,
        detalle: "Recargo administrativo",
        cantidad: 1,
        precio_usd: monto,
        total_usd: monto,
      });
      adicionales = addDecimals(adicionales, monto);
    }
  }

  const base = addDecimals(subtotal, adicionales);
  const total = noNegativo(subtractDecimals(base, descuentos));
  const saldo = noNegativo(subtractDecimals(total, entrada.saldoPrevio ?? "0.00"));

  return {
    lineas,
    subtotal_usd: subtotal,
    adicionales_usd: adicionales,
    descuento_usd: toDecimalString(descuentos),
    total_usd: total,
    saldo_usd: saldo,
    advertencias,
  };
}

/**
 * Categoría que corresponde a una edad en la fecha de salida.
 * Devuelve `null` si ninguna tarifa cubre esa edad.
 */
export function calcularCategorias(
  tarifas: {
    categoria: Categoria;
    edad_min: number;
    edad_max: number;
    precio_usd?: string | undefined;
  }[],
  fechaSalida: string,
  fechaNacimiento: string,
): Categoria | null {
  const edad = edadEn(fechaNacimiento, fechaSalida);
  if (edad === null) return null;
  const tarifa = tarifas.find((t) => edad >= t.edad_min && edad <= t.edad_max);
  return tarifa ? tarifa.categoria : null;
}

/**
 * Equivalente en bolívares. Sin tasa vigente no se puede calcular (PRD §11).
 */
export function totalBs(totalUsd: string, tasa: string | null): string | null {
  if (!tasa) return null;
  const valor = Number.parseFloat(toDecimalString(tasa));
  if (!Number.isFinite(valor) || valor <= 0) return null;
  return multiplyDecimal(totalUsd, valor);
}

/**
 * Detecta las opciones agotadas a partir de los cupos por opción (RF-3.5).
 * La clave es `"<campo_id>:<opcion>"`, igual que la que consume el motor.
 * Las opciones ya elegidas por el cliente que se agotaron también quedan
 * marcadas para bloquear "Continuar" (Spec §6.3, punto 6).
 */
export function detectarOpcionesAgotadas(
  cuposOpcion: CupoOpcion[],
  respuestas: Record<string, Respuesta>,
): Record<string, boolean> {
  const agotadas: Record<string, boolean> = {};
  const estadoPorOpcion = new Map<string, boolean>();

  for (const cupo of cuposOpcion) {
    const clave = `${cupo.campo_id}:${cupo.opcion}`;
    const agotado = cupo.cupo <= cupo.agotados;
    estadoPorOpcion.set(clave, agotado);
    if (agotado) agotadas[clave] = true;
  }

  for (const [campoId, valor] of Object.entries(respuestas)) {
    const valores = Array.isArray(valor) ? valor : [valor];
    for (const v of valores) {
      if (typeof v !== "string") continue;
      const clave = `${campoId}:${v}`;
      if (estadoPorOpcion.get(clave) === true) agotadas[clave] = true;
    }
  }

  return agotadas;
}
