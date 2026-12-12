import { describe, expect, it } from "vitest";

import { agruparComidasPorDia, camposComidaPorDia } from "@/lib/domain/comidas";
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
