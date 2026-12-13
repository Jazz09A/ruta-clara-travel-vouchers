import type { CampoDef, MomentoComida, TipoTour } from "./types";

/**
 * Comidas por día de los tours con pernocta — espejo de
 * `backend/src/modules/catalogo/documento.ts` (`resolverDiasTour` +
 * `camposComidaPorDia`). El servidor sigue siendo la autoridad: aquí sólo se
 * replica para que el constructor de formularios ofrezca el mismo juego de
 * preguntas que genera el catálogo.
 */

const enteroPositivo = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : null;
};

const enteroNoNegativo = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/** Mayor «Día N» declarado en las inclusiones («Día 2 (retorno)…»). */
function maxDiaIncluye(incluye: string[]): number | null {
  let max = 0;
  for (const item of incluye) {
    const m = /^\s*D[ií]a\s+(\d+)/i.exec(item);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max > 0 ? max : null;
}

/** Duración embebida en la clave/nombre: «3d2n», «2n3d», «3 días». */
function inferirDuracionReferencia(
  ref: string | null | undefined,
): { dias?: number; noches?: number } | null {
  const texto = String(ref ?? "");
  if (!texto) return null;
  const dn = /(\d+)\s*d(?:ia)?s?\s*-?\s*(\d+)\s*n(?:oche)?s?/i.exec(texto);
  if (dn) return { dias: Number(dn[1]), noches: Number(dn[2]) };
  const nd = /(\d+)\s*n(?:oche)?s?\s*-?\s*(\d+)\s*d(?:ia)?s?/i.exec(texto);
  if (nd) return { noches: Number(nd[1]), dias: Number(nd[2]) };
  const soloDias = /(\d+)\s*d(?:ias?)?\b/i.exec(texto);
  if (soloDias) return { dias: Number(soloDias[1]) };
  return null;
}

/**
 * Días y noches efectivos de un tour con pernocta. `null` cuando no se puede
 * saber (full_day o duración irresoluble).
 */
export function resolverDiasTour(opts: {
  tipo?: TipoTour | string | null;
  duracion_dias?: number | null;
  duracion_noches?: number | null;
  incluye?: string[];
  referencia?: string | null;
}): { dias: number; noches: number } | null {
  const tipo = opts.tipo ?? "full_day";
  if (tipo === "full_day") return null;

  const inferido = inferirDuracionReferencia(opts.referencia);
  const dias =
    enteroPositivo(opts.duracion_dias) ??
    (enteroNoNegativo(opts.duracion_noches) !== null
      ? (enteroNoNegativo(opts.duracion_noches) as number) + 1
      : null) ??
    maxDiaIncluye(opts.incluye ?? []) ??
    inferido?.dias ??
    (tipo === "fin_de_semana" ? 2 : null);
  if (dias === null) return null;

  const noches = Math.min(
    enteroNoNegativo(opts.duracion_noches) ?? inferido?.noches ?? Math.max(0, dias - 1),
    dias,
  );
  return { dias, noches };
}

/** ¿Las inclusiones declaran una comida elegible (no snacks ni meriendas)? */
export function tieneComidasDeclaradas(incluye: string[]): boolean {
  return incluye.some((i) => /desayuno|almuerzo|cena/i.test(i));
}

function tieneDesayunoEmpanadas(incluye: string[]): boolean {
  return incluye.some((i) => /desayuno|empanada/i.test(i));
}

const OPCIONES_DESAYUNO = [
  { valor: "cazon", label: "Cazón" },
  { valor: "molida", label: "Molida" },
  { valor: "pollo", label: "Pollo" },
  { valor: "queso", label: "Queso" },
];

const OPCIONES_ALMUERZO = [
  { valor: "pescado", label: "Pescado frito" },
  { valor: "pollo", label: "Pollo frito" },
  { valor: "vegetariano", label: "Vegetariano" },
];

const OPCIONES_CENA = [
  { valor: "perros_calientes", label: "Perros calientes" },
  { valor: "hamburguesas", label: "Hamburguesas" },
  { valor: "vegetariano", label: "Vegetariano" },
];

export const ETIQUETA_MOMENTO_COMIDA: Record<MomentoComida, string> = {
  desayuno: "Desayuno",
  almuerzo: "Almuerzo",
  cena: "Cena",
};

const OPCIONES_POR_MOMENTO: Record<MomentoComida, typeof OPCIONES_DESAYUNO> = {
  desayuno: OPCIONES_DESAYUNO,
  almuerzo: OPCIONES_ALMUERZO,
  cena: OPCIONES_CENA,
};

function campoComidaDia(momento: MomentoComida, dia: number): CampoDef {
  return {
    id: `${momento}_dia_${dia}`,
    label: `${ETIQUETA_MOMENTO_COMIDA[momento]} · Día ${dia}`,
    ayuda:
      momento === "almuerzo"
        ? "El menú se sirve al mediodía, en el destino."
        : `Elige tu ${ETIQUETA_MOMENTO_COMIDA[momento].toLowerCase()} de este día.`,
    tipo: "select",
    alcance: "por_pasajero",
    obligatorio: true,
    aplica_a: ["Adulto", "Tercera Edad", "Niño"],
    grupo: "comida",
    comida: { momento, dia },
    opciones: OPCIONES_POR_MOMENTO[momento].map((o) => ({ ...o })),
  };
}

/**
 * Campos de comida por día: desayuno y almuerzo cada día, cena sólo en los
 * días con pernocta, en orden de viaje. Son los mismos ids estables que
 * genera el servidor (`desayuno_dia_N`…), así la fusión no los duplica.
 */
export function camposComidaPorDia(dias: number, noches: number): CampoDef[] {
  const campos: CampoDef[] = [];
  for (let dia = 1; dia <= dias; dia++) {
    campos.push(campoComidaDia("desayuno", dia));
    campos.push(campoComidaDia("almuerzo", dia));
    if (dia <= noches) campos.push(campoComidaDia("cena", dia));
  }
  return campos;
}

/**
 * Régimen de comidas del tour — espejo de `resolverRegimenComidas` del
 * servidor: `por_dia` con pernocta y comidas declaradas, `sencilla` para
 * los full days y `sin_comidas` cuando el plan no incluye comida
 * seleccionable (p. ej. el plan básico).
 */
export type RegimenComidas =
  | { tipo: "sin_comidas" }
  | { tipo: "sencilla"; desayuno: boolean; almuerzo: boolean }
  | { tipo: "por_dia"; dias: number; noches: number };

export function resolverRegimenComidas(opts: {
  tipo?: TipoTour | string | null;
  duracion_dias?: number | null;
  duracion_noches?: number | null;
  incluye?: string[];
  referencia?: string | null;
}): RegimenComidas {
  const porDia = resolverDiasTour(opts);
  if (porDia) {
    return tieneComidasDeclaradas(opts.incluye ?? [])
      ? { tipo: "por_dia", dias: porDia.dias, noches: porDia.noches }
      : { tipo: "sin_comidas" };
  }
  const incluye = opts.incluye ?? [];
  const desayuno = tieneDesayunoEmpanadas(incluye);
  const almuerzo = tieneComidasDeclaradas(incluye);
  if (!desayuno && !almuerzo) return { tipo: "sin_comidas" };
  return { tipo: "sencilla", desayuno, almuerzo };
}

function campoDesayuno(): CampoDef {
  return {
    id: "desayuno",
    label: "Desayuno",
    ayuda: "El desayuno incluye empanadas: elige un sabor para cada pasajero.",
    tipo: "select",
    alcance: "por_pasajero",
    obligatorio: true,
    aplica_a: ["Adulto", "Tercera Edad", "Niño"],
    grupo: "comida",
    opciones: OPCIONES_DESAYUNO.map((o) => ({ ...o })),
  };
}

function campoAlmuerzo(): CampoDef {
  return {
    id: "almuerzo",
    label: "Selección de almuerzo",
    ayuda: "El menú se sirve al mediodía, en el destino.",
    tipo: "select",
    alcance: "por_pasajero",
    obligatorio: true,
    aplica_a: ["Adulto", "Tercera Edad", "Niño"],
    grupo: "comida",
    opciones: OPCIONES_ALMUERZO.map((o) => ({ ...o })),
  };
}

/** Preguntas de comida del formulario según el régimen resuelto. */
export function camposComidas(regimen: RegimenComidas): CampoDef[] {
  if (regimen.tipo === "por_dia") return camposComidaPorDia(regimen.dias, regimen.noches);
  if (regimen.tipo === "sencilla") {
    const campos: CampoDef[] = [];
    if (regimen.desayuno) campos.push(campoDesayuno());
    if (regimen.almuerzo) campos.push(campoAlmuerzo());
    return campos;
  }
  return [];
}

export interface ComidasDeUnDia {
  dia: number;
  campos: CampoDef[];
}

const ORDEN_MOMENTO_COMIDA: Record<MomentoComida, number> = {
  desayuno: 0,
  almuerzo: 1,
  cena: 2,
};

/**
 * Parte los campos con tag `comida` (`{momento, dia}`) en bloques por día,
 * ordenados por día y dentro del día por momento (desayuno → almuerzo →
 * cena). Los campos sin tag no entran en el resultado: el consumidor los
 * sigue renderizando planos en su posición original.
 */
export function agruparComidasPorDia(campos: CampoDef[]): ComidasDeUnDia[] {
  const porDia = new Map<number, CampoDef[]>();
  for (const campo of campos) {
    const comida = campo.comida;
    if (!comida) continue;
    const lista = porDia.get(comida.dia) ?? [];
    lista.push(campo);
    porDia.set(comida.dia, lista);
  }
  return [...porDia.entries()]
    .sort(([a], [b]) => a - b)
    .map(([dia, lista]) => ({
      dia,
      campos: [...lista].sort(
        (a, b) =>
          ORDEN_MOMENTO_COMIDA[a.comida?.momento ?? "desayuno"] -
          ORDEN_MOMENTO_COMIDA[b.comida?.momento ?? "desayuno"],
      ),
    }));
}
