import { beforeEach, describe, expect, it } from "vitest";

import { api } from "@/lib/mock/api";
import { obtenerDb, resetDb } from "@/lib/mock/db";
import type { Reserva } from "@/lib/domain/types";

/**
 * Tope de los abonos que registra la agencia (demo).
 *
 * El panel no puede abonar más que el saldo pendiente ni registrar un pago
 * cuando la reserva ya está liquidada; el comprobante de cada abono se puede
 * descargar.
 */

const FECHA_CON_CUPO = "fch_roq_05";

/** Crea una reserva con total $100 y un abono previo de $90 (saldo $10). */
async function reservaConSaldoDiez(): Promise<Reserva> {
  const creado = await api.admin.crearReserva({
    fecha_tour_id: FECHA_CON_CUPO,
    pago: { metodo_clave: "transferencia", monto: "90.00" },
  });
  const datos = obtenerDb().data;
  const reserva = datos.reservas.find((r) => r.id === creado.reserva.id);
  if (!reserva) throw new Error("falta la reserva de prueba");
  reserva.total_usd = "100.00";
  reserva.saldo_usd = "10.00";
  reserva.estado_pago = "parcial";
  return reserva;
}

describe("mock · tope de abonos", () => {
  beforeEach(() => {
    resetDb();
  });

  it("efectivo: rechaza un monto mayor al saldo sin registrar el pago", async () => {
    const reserva = await reservaConSaldoDiez();
    const antes = (await api.admin.pagos({})).items.length;

    await expect(
      api.admin.registrarPagoEfectivo(reserva.id, { monto: "10.50" }),
    ).rejects.toMatchObject({ status: 422, codigo: "MONTO_EXCEDE_SALDO" });

    expect((await api.admin.pagos({})).items.length).toBe(antes);
  });

  it("efectivo: acepta el saldo exacto, liquida la reserva y bloquea el siguiente abono", async () => {
    const reserva = await reservaConSaldoDiez();

    const resp = await api.admin.registrarPagoEfectivo(reserva.id, { monto: "10.00" });
    expect(resp.ok).toBe(true);
    expect(resp.pago_id).toBeTruthy();

    const liquidada = obtenerDb().data.reservas.find((r) => r.id === reserva.id);
    expect(liquidada?.saldo_usd).toBe("0.00");
    expect(liquidada?.estado_pago).toBe("pagado");

    await expect(
      api.admin.registrarPagoEfectivo(reserva.id, { monto: "1.00" }),
    ).rejects.toMatchObject({ status: 422, codigo: "RESERVA_LIQUIDADA" });
  });

  it("datos de pago: aplica el mismo tope y guarda el comprobante del abono", async () => {
    const reserva = await reservaConSaldoDiez();

    await expect(
      api.admin.registrarPagoReserva(reserva.id, { metodo_clave: "zelle", monto: "11.00" }),
    ).rejects.toMatchObject({ status: 422, codigo: "MONTO_EXCEDE_SALDO" });

    const { pago_id } = await api.admin.registrarPagoReserva(reserva.id, {
      metodo_clave: "zelle",
      monto: "10.00",
      referencia: "ZELLE-TOPE",
    });
    const pago = (await api.admin.pagos({})).items.find((p) => p.id === pago_id);
    expect(pago?.recibo_disponible).toBe(true);

    const recibo = await api.admin.reciboPago(pago_id);
    expect(recibo.url.length).toBeGreaterThan(0);
  });

  it("el cliente conserva su regla laxa (2×) y también tiene comprobante", async () => {
    const creado = await api.admin.crearReserva({
      fecha_tour_id: FECHA_CON_CUPO,
      pago: { metodo_clave: "transferencia", monto: "50.00" },
    });
    const datos = obtenerDb().data;
    const reserva = datos.reservas.find((r) => r.id === creado.reserva.id);
    if (!reserva) throw new Error("falta la reserva de prueba");
    reserva.total_usd = "100.00";
    await api.admin.guardarConfiguracion({ reporte_pago_cliente: true });

    const token = creado.enlace.split("/r/")[1] ?? "";
    await api.publica.iniciar(token, { acepta_aviso_privacidad: true }, `idem_${Math.random()}`);
    const { pago_id } = await api.publica.reportarPago(
      token,
      {
        metodo: "pago_movil",
        monto: "120.00",
        moneda: "USD",
        fecha_pago: new Date().toISOString().slice(0, 10),
        referencia: "PM-CLIENTE-1",
      },
      `idem_${Math.random()}`,
    );
    const pago = (await api.admin.pagos({})).items.find((p) => p.id === pago_id);
    expect(pago?.recibo_disponible).toBe(true);
  });
});
