import { describe, expect, it } from "vitest";

import {
  agruparComidasPorDia,
  camposComidaPorDia,
  camposComidas,
  resolverRegimenComidas,
} from "@/lib/domain/comidas";
import type { CampoDef } from "@/lib/domain/types";

const campo = (parcial: Partial<CampoDef> & { id: string }): CampoDef => ({
  label: parcial.id,
  tipo: "select",
  alcance: "por_pasajero",
  obligatorio: false,
  ...parcial,
});

describe("agruparComidasPorDia", () => {
  it("agrupa los campos con tag comida por día, ordenados por momento", () => {
    const grupos = agruparComidasPorDia([
      campo({ id: "cena_dia_1", comida: { momento: "cena", dia: 1 } }),
      campo({ id: "desayuno_dia_2", comida: { momento: "desayuno", dia: 2 } }),
      campo({ id: "almuerzo_dia_1", comida: { momento: "almuerzo", dia: 1 } }),
      campo({ id: "desayuno_dia_1", comida: { momento: "desayuno", dia: 1 } }),
      campo({ id: "comentarios", tipo: "textarea" }),
    ]);

    expect(grupos.map((g) => g.dia)).toEqual([1, 2]);
    expect(grupos[0]?.campos.map((c) => c.id)).toEqual([
      "desayuno_dia_1",
      "almuerzo_dia_1",
      "cena_dia_1",
    ]);
    expect(grupos[1]?.campos.map((c) => c.id)).toEqual(["desayuno_dia_2"]);
  });

  it("ignora los campos sin tag comida (se renderizan planos)", () => {
    const grupos = agruparComidasPorDia([
      campo({ id: "desayuno", grupo: "comida" }),
      campo({ id: "almuerzo", grupo: "comida" }),
      campo({ id: "tiene_alergias", tipo: "checkbox" }),
    ]);
    expect(grupos).toEqual([]);
  });

  it("un día sin cena queda con desayuno y almuerzo", () => {
    const campos = camposComidaPorDia(2, 1);
    const grupos = agruparComidasPorDia(campos);
    expect(grupos.map((g) => g.dia)).toEqual([1, 2]);
    expect(grupos[1]?.campos.map((c) => c.id)).toEqual(["desayuno_dia_2", "almuerzo_dia_2"]);
  });
});

describe("resolverRegimenComidas", () => {
  it("un multi_día con comidas declaradas es por_dia", () => {
    const regimen = resolverRegimenComidas({
      tipo: "multi_dia",
      duracion_dias: 3,
      duracion_noches: 2,
      incluye: ["Día 1: desayuno y cena"],
    });
    expect(regimen).toEqual({ tipo: "por_dia", dias: 3, noches: 2 });
  });

  it("un multi_día sin comidas es sin_comidas (plan básico)", () => {
    const regimen = resolverRegimenComidas({
      tipo: "multi_dia",
      incluye: ["Snacks y meriendas", "Refrigerio"],
      referencia: "merida-2n3d-basico Tour Mérida 2 noches / 3 días",
    });
    expect(regimen).toEqual({ tipo: "sin_comidas" });
    expect(camposComidas(regimen)).toEqual([]);
  });

  it("un full_day con comidas es sencilla y pide desayuno y almuerzo", () => {
    const regimen = resolverRegimenComidas({
      tipo: "full_day",
      incluye: ["Desayuno + bebida", "Almuerzo playero"],
    });
    expect(regimen).toEqual({ tipo: "sencilla", desayuno: true, almuerzo: true });
    expect(camposComidas(regimen).map((c) => c.id)).toEqual(["desayuno", "almuerzo"]);
  });

  it("un full_day con sólo meriendas es sin_comidas", () => {
    const regimen = resolverRegimenComidas({
      tipo: "full_day",
      incluye: ["Snacks y meriendas"],
    });
    expect(regimen).toEqual({ tipo: "sin_comidas" });
  });

  it("un full_day que sólo declara almuerzo no pide el sabor del desayuno", () => {
    const regimen = resolverRegimenComidas({
      tipo: "full_day",
      incluye: ["Almuerzo playero + bebida"],
    });
    expect(regimen).toEqual({ tipo: "sencilla", desayuno: false, almuerzo: true });
    expect(camposComidas(regimen).map((c) => c.id)).toEqual(["almuerzo"]);
  });
});
