import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader, Table, td, th, tonoComision, tonoLogistico } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { $, bolsas, fecha, ESTADO_COMISION, ESTADO_LOGISTICO, MODALIDADES } from "@/lib/format";
import { CamposTercero } from "../form";
import { editarTercero } from "../actions";

export const dynamic = "force-dynamic";

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export default async function Tercero({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ anio?: string }> }) {
  const { id } = await params;
  const { anio: anioParam } = await searchParams;
  const supabase = await createClient();
  const [{ data: t }, { data: roles }, { data: ops }, { data: hist }, { data: marcasCat }, { data: deudas }] = await Promise.all([
    supabase.from("terceros").select("*").eq("id", id).maybeSingle(),
    supabase.from("tercero_roles").select("rol").eq("tercero_id", id),
    supabase
      .from("v_operaciones")
      .select("id, numero, modalidad, fecha_cierre, vendedor, comprador, vendedor_id, comprador_id, bolsas_totales, bolsas_cargadas, estado_logistico, estado_comision, estado_comercial, comision_neta_agrovia, precio_compra, precio_venta, marca_id")
      .or(`vendedor_id.eq.${id},comprador_id.eq.${id},comisionista_id.eq.${id}`)
      .order("fecha_cierre", { ascending: false }),
    supabase.from("historial_productores").select("anio, lado, operaciones, bolsas, monto, ultimo_precio, marcas").eq("tercero_id", id).order("anio", { ascending: false }),
    supabase.from("marcas").select("id, nombre"),
    supabase
      .from("v_obligaciones")
      .select("id, sentido, tipo, concepto, pendiente, exigible, operacion_id, operacion:operaciones(numero)")
      .eq("tercero_id", id)
      .gt("pendiente", 0)
      .order("fecha"),
  ]);
  if (!t) notFound();
  const teDebe = (deudas ?? []).filter((d) => d.sentido === "cobrar");
  const leDebes = (deudas ?? []).filter((d) => d.sentido === "pagar");
  const suma = (l: typeof teDebe) => l.reduce((s, d) => s + Number(d.pendiente ?? 0), 0);

  // ---- Resumen por año: cuánto le compramos / cuánto nos compró ----
  const activas = (ops ?? []).filter((o) => o.estado_comercial !== "cancelada" && o.fecha_cierre);
  const marcaNombre = new Map((marcasCat ?? []).map((m) => [m.id, m.nombre]));
  const anios = [...new Set([...activas.map((o) => Number(o.fecha_cierre!.slice(0, 4))), ...(hist ?? []).map((h) => h.anio)])].sort((a, b) => b - a);
  const anioActual = Number(new Date().toISOString().slice(0, 4));
  const anio = anioParam && anios.includes(Number(anioParam)) ? Number(anioParam) : anios.includes(anioActual) ? anioActual : (anios[0] ?? anioActual);

  type Lado = { ops: number; bolsas: number; monto: number; ganancia: number; porMes: number[]; marcas: Map<string, number> };
  const nuevo = (): Lado => ({ ops: 0, bolsas: 0, monto: 0, ganancia: 0, porMes: Array(12).fill(0), marcas: new Map() });
  const resumen = (a: number) => {
    const vende = nuevo(), compra = nuevo();
    activas.filter((o) => Number(o.fecha_cierre!.slice(0, 4)) === a).forEach((o) => {
      const lado = o.vendedor_id === id ? vende : o.comprador_id === id ? compra : null;
      if (!lado) return;
      const b = Number(o.bolsas_totales ?? 0);
      const precio = Number((lado === vende ? o.precio_compra : o.precio_venta) ?? 0);
      lado.ops++;
      lado.bolsas += b;
      lado.monto += b * precio;
      lado.ganancia += Number(o.comision_neta_agrovia ?? 0);
      lado.porMes[Number(o.fecha_cierre!.slice(5, 7)) - 1] += b;
      const m = o.marca_id ? marcaNombre.get(o.marca_id) : null;
      if (m) lado.marcas.set(m, (lado.marcas.get(m) ?? 0) + b);
    });
    return { vende, compra };
  };
  const r = resumen(anio);
  // Años anteriores al sistema: salen del resumen de las planillas
  (hist ?? []).filter((x) => x.anio === anio).forEach((h) => {
    const lado = h.lado === "compro" ? r.compra : r.vende;
    if (lado.ops > 0) return;
    lado.ops = h.operaciones;
    lado.bolsas = h.bolsas;
    lado.monto = Number(h.monto ?? 0);
    (h.marcas ?? []).forEach((m: string) => lado.marcas.set(m, 0));
  });
  const porAnio = anios.map((a) => {
    const x = resumen(a);
    const hv = (hist ?? []).find((y) => y.anio === a && y.lado !== "compro");
    const hc = (hist ?? []).find((y) => y.anio === a && y.lado === "compro");
    return { anio: a, vendio: x.vende.bolsas || hv?.bolsas || 0, compro: x.compra.bolsas || hc?.bolsas || 0 };
  });
  const lados = [
    { titulo: `Te vendió (como productor)`, d: r.vende, precioLabel: "Precio promedio de compra" },
    { titulo: `Te compró (como cliente)`, d: r.compra, precioLabel: "Precio promedio de venta" },
  ].filter((x) => x.d.ops > 0);

  const pendiente = (ops ?? [])
    .filter((o) => o.estado_comision === "pendiente_cobro" || o.estado_comision === "esperando_carga")
    .reduce((s, o) => s + Number(o.comision_neta_agrovia ?? 0), 0);

  return (
    <>
      <PageHeader
        title={t.razon_social}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {(roles ?? []).map((r) => <Badge key={r.rol}>{r.rol}</Badge>)}
            {t.cuit && <span className="tabular-nums">CUIT {t.cuit}</span>}
          </span>
        }
      />
      {(teDebe.length > 0 || leDebes.length > 0) && (
        <Card title="Cuenta corriente" className="mb-6" actions={<Link href="/cuentas" className="text-sm text-marca hover:underline">Ver todas</Link>}>
          <div className="grid gap-6 sm:grid-cols-2">
            {[
              { titulo: "Te debe", lista: teDebe, color: "text-marca", accion: "cobro", boton: "Cobrar" },
              { titulo: "Le debés", lista: leDebes, color: "text-[#9a7210]", accion: "pago", boton: "Pagar" },
            ]
              .filter((x) => x.lista.length > 0)
              .map((x) => (
                <div key={x.titulo}>
                  <div className="flex items-baseline justify-between">
                    <p className="font-medium">{x.titulo}</p>
                    <p className={`text-xl font-semibold tabular-nums ${x.color}`}>{$(suma(x.lista))}</p>
                  </div>
                  <ul className="mt-2 space-y-1 text-sm">
                    {x.lista.map((d) => (
                      <li key={d.id} className="flex justify-between gap-2">
                        <span className="text-texto-2">
                          {d.operacion_id ? <Link href={`/operaciones/${d.operacion_id}`} className="font-medium text-texto hover:underline">{d.operacion?.numero}</Link> : null}{" "}
                          · {d.tipo === "comision" ? "Comisión" : d.concepto}
                          {!d.exigible && " (falta cargar)"}
                        </span>
                        <span className="tabular-nums">{$(d.pendiente)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex gap-2 text-xs">
                    <Link href={`/tesoreria/caja?accion=${x.accion}&tercero=${id}`} className="rounded-lg bg-marca px-2.5 py-1 text-white hover:bg-marca-medio">{x.boton} en Caja</Link>
                    <Link href={`/tesoreria/galicia?accion=${x.accion}&tercero=${id}`} className="rounded-lg border border-borde px-2.5 py-1 hover:bg-fondo">en Galicia</Link>
                  </div>
                </div>
              ))}
          </div>
        </Card>
      )}
      <Card
        title={`Resumen ${anio}`}
        className="mb-6"
        actions={
          anios.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {anios.map((a) => (
                <Link key={a} href={`/terceros/${id}?anio=${a}`} className={`rounded-lg px-2.5 py-1 text-xs ${a === anio ? "bg-marca text-white" : "border border-borde hover:bg-fondo"}`}>{a}</Link>
              ))}
            </div>
          ) : null
        }
      >
        {lados.length === 0 ? (
          <p className="text-sm text-texto-2">Sin operaciones en {anio}.</p>
        ) : (
          <div className="space-y-6">
            {lados.map(({ titulo, d, precioLabel }) => (
              <div key={titulo}>
                <p className="mb-2 font-medium">{titulo}</p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-lg bg-fondo p-3"><div className="text-xs text-texto-2">Bolsas</div><div className="text-xl font-semibold tabular-nums">{bolsas(d.bolsas)}</div><div className="text-xs text-texto-2">{d.ops} operaciones</div></div>
                  <div className="rounded-lg bg-fondo p-3"><div className="text-xs text-texto-2">Monto</div><div className="text-xl font-semibold tabular-nums">{d.monto ? $(d.monto) : "—"}</div></div>
                  <div className="rounded-lg bg-fondo p-3"><div className="text-xs text-texto-2">{precioLabel}</div><div className="text-xl font-semibold tabular-nums">{d.bolsas && d.monto ? $(Math.round(d.monto / d.bolsas)) : "—"}</div></div>
                  <div className="rounded-lg bg-fondo p-3"><div className="text-xs text-texto-2">Ganancia AGROVIA</div><div className="text-xl font-semibold tabular-nums text-marca">{d.ganancia ? $(d.ganancia) : "—"}</div></div>
                </div>
                {d.porMes.some((x) => x > 0) && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs tabular-nums">
                      <thead><tr className="text-texto-2">{MESES.map((m) => <th key={m} className="px-1 py-1 text-right font-normal">{m}</th>)}</tr></thead>
                      <tbody><tr>{d.porMes.map((x, i) => <td key={i} className={`px-1 py-1 text-right ${x ? "font-medium" : "text-texto-2"}`}>{x ? bolsas(x) : "·"}</td>)}</tr></tbody>
                    </table>
                  </div>
                )}
                {d.marcas.size > 0 && (
                  <p className="mt-2 text-xs text-texto-2">
                    Marcas: {[...d.marcas.entries()].sort((a, b) => b[1] - a[1]).map(([m, b]) => (b ? `${m} (${bolsas(b)})` : m)).join(" · ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
        {porAnio.length > 1 && (
          <div className="mt-6 border-t border-borde pt-4">
            <p className="mb-2 text-sm font-medium">Año por año</p>
            <table className="w-full max-w-md text-sm tabular-nums">
              <thead><tr className="text-left text-xs text-texto-2"><th className="py-1 font-normal">Año</th><th className="py-1 text-right font-normal">Te vendió</th><th className="py-1 text-right font-normal">Te compró</th></tr></thead>
              <tbody>
                {porAnio.map((x) => (
                  <tr key={x.anio} className="border-t border-borde">
                    <td className="py-1">{x.anio}</td>
                    <td className="py-1 text-right">{x.vendio ? bolsas(x.vendio) : "—"}</td>
                    <td className="py-1 text-right">{x.compro ? bolsas(x.compro) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-texto-2">Los años anteriores a 2026 salen de las planillas.</p>
          </div>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-5">
        <Card title={`Operaciones (${ops?.length ?? 0})`} className="lg:col-span-3" actions={<span className="text-sm text-texto-2">Comisiones abiertas: {$(pendiente)}</span>}>
          <Table
            head={
              <tr>
                <th className={th}>Op.</th>
                <th className={th}>Rol</th>
                <th className={th + " num"}>Bolsas</th>
                <th className={th}>Estados</th>
              </tr>
            }
            empty={!ops?.length ? "Sin operaciones todavía." : undefined}
          >
            {(ops ?? []).map((o) => (
              <tr key={o.id} className="hover:bg-fondo">
                <td className={td}>
                  <Link href={`/operaciones/${o.id}`} className="font-medium text-marca hover:underline">{o.numero}</Link>
                  <div className="text-xs text-texto-2">{MODALIDADES[o.modalidad!]} · {fecha(o.fecha_cierre)}</div>
                </td>
                <td className={td + " text-texto-2"}>{o.vendedor_id === id ? `Vende a ${o.comprador ?? "—"}` : `Compra a ${o.vendedor}`}</td>
                <td className={td + " num"}>{bolsas(o.bolsas_cargadas)} / {bolsas(o.bolsas_totales)}</td>
                <td className={td}>
                  <div className="flex flex-wrap gap-1">
                    <Badge tone={tonoLogistico(o.estado_logistico!)}>{ESTADO_LOGISTICO[o.estado_logistico!]}</Badge>
                    <Badge tone={tonoComision(o.estado_comision!)}>{ESTADO_COMISION[o.estado_comision!]}</Badge>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
          <p className="mt-4 text-xs text-texto-2">Lo que te debe o le debés está en <Link href="/cuentas" className="text-marca hover:underline">Cuentas corrientes</Link>.</p>
        </Card>
        <Card title="Datos" className="lg:col-span-2">
          <ActionForm action={editarTercero.bind(null, id)} resetOnSuccess={false}>
            <CamposTercero t={t} roles={(roles ?? []).map((r) => r.rol)} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
