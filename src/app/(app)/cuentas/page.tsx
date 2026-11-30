import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { $, fecha } from "@/lib/format";
import { Badge, Card, PageHeader, Stat } from "@/components/ui";
import { BotonImprimir } from "@/components/boton-imprimir";

export const dynamic = "force-dynamic";

type Fila = {
  id: string;
  sentido: "cobrar" | "pagar";
  tipo: string;
  concepto: string;
  fecha: string;
  importe: number;
  aplicado: number;
  pendiente: number;
  exigible: boolean;
  tercero_id: string;
  operacion_id: string | null;
  numero: string | null;
};

type Grupo = { terceroId: string; nombre: string; total: number; noExigible: number; filas: Fila[] };

function agrupar(filas: Fila[], nombres: Map<string, string>): Grupo[] {
  const g = new Map<string, Grupo>();
  filas.forEach((f) => {
    const x = g.get(f.tercero_id) ?? { terceroId: f.tercero_id, nombre: nombres.get(f.tercero_id) ?? "—", total: 0, noExigible: 0, filas: [] };
    x.total += f.pendiente;
    if (!f.exigible) x.noExigible += f.pendiente;
    x.filas.push(f);
    g.set(f.tercero_id, x);
  });
  return [...g.values()].sort((a, b) => b.total - a.total);
}

const TIPO: Record<string, string> = {
  comision: "Comisión",
  venta_sin_factura: "Venta",
  venta_con_factura: "Venta",
  compra_sin_factura: "Compra",
  compra_con_factura: "Compra",
  liquido_producto: "Líquido producto",
};

export default async function Cuentas() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("v_obligaciones")
    .select("id, sentido, tipo, concepto, fecha, importe, aplicado, pendiente, exigible, tercero_id, operacion_id, tercero:terceros(razon_social), operacion:operaciones(numero)")
    .gt("pendiente", 0)
    .order("fecha");

  const nombres = new Map<string, string>();
  const filas: Fila[] = (data ?? []).map((r) => {
    nombres.set(r.tercero_id!, r.tercero?.razon_social ?? "—");
    return {
      id: r.id!,
      sentido: r.sentido as "cobrar" | "pagar",
      tipo: r.tipo as string,
      concepto: r.concepto!,
      fecha: r.fecha!,
      importe: Number(r.importe),
      aplicado: Number(r.aplicado),
      pendiente: Number(r.pendiente),
      exigible: !!r.exigible,
      tercero_id: r.tercero_id!,
      operacion_id: r.operacion_id,
      numero: r.operacion?.numero ?? null,
    };
  });

  const cobrar = agrupar(filas.filter((f) => f.sentido === "cobrar"), nombres);
  const pagar = agrupar(filas.filter((f) => f.sentido === "pagar"), nombres);
  const totCobrar = cobrar.reduce((s, g) => s + g.total, 0);
  const totCobrarYa = cobrar.reduce((s, g) => s + g.total - g.noExigible, 0);
  const totPagar = pagar.reduce((s, g) => s + g.total, 0);

  const columna = (titulo: string, grupos: Grupo[], sentido: "cobrar" | "pagar") => (
    <Card title={titulo}>
      {grupos.length === 0 && <p className="text-sm text-texto-2">{sentido === "cobrar" ? "Nadie te debe nada." : "No le debés nada a nadie."}</p>}
      <div className="space-y-4">
        {grupos.map((g) => (
          <div key={g.terceroId} className="rounded-lg border border-borde p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/terceros/${g.terceroId}`} className="font-medium hover:underline">{g.nombre}</Link>
              <div className="flex items-center gap-3">
                <span className={`text-lg font-semibold tabular-nums ${sentido === "cobrar" ? "text-marca" : "text-[#9a7210]"}`}>{$(g.total)}</span>
                <span className="flex gap-1 print:hidden">
                  <Link href={`/tesoreria/caja?accion=${sentido === "cobrar" ? "cobro" : "pago"}&tercero=${g.terceroId}`} className="rounded-lg bg-marca px-2.5 py-1 text-xs text-white hover:bg-marca-medio">
                    {sentido === "cobrar" ? "Cobrar" : "Pagar"} en Caja
                  </Link>
                  <Link href={`/tesoreria/galicia?accion=${sentido === "cobrar" ? "cobro" : "pago"}&tercero=${g.terceroId}`} className="rounded-lg border border-borde px-2.5 py-1 text-xs hover:bg-fondo">
                    en Galicia
                  </Link>
                </span>
              </div>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {g.filas.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-texto-2">
                    {f.operacion_id ? (
                      <Link href={`/operaciones/${f.operacion_id}`} className="font-medium text-texto hover:underline">{f.numero}</Link>
                    ) : null}{" "}
                    · {TIPO[f.tipo] ?? f.concepto} · {fecha(f.fecha)}
                    {f.aplicado > 0 && <> · total {$(f.importe)}, ya {sentido === "cobrar" ? "cobrado" : "pagado"} {$(f.aplicado)}</>}
                    {!f.exigible && <> <Badge tone="proceso">falta cargar</Badge></>}
                  </span>
                  <span className="tabular-nums">{$(f.pendiente)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Cuentas corrientes" subtitle="Lo que te deben y lo que debés, por cliente y productor." actions={<BotonImprimir />} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Te deben" value={$(totCobrar)} tone="ok" hint={totCobrar !== totCobrarYa ? `${$(totCobrarYa)} ya se puede cobrar; el resto espera la carga` : undefined} />
        <Stat label="Debés" value={$(totPagar)} tone="pendiente" />
        <Stat label="Diferencia" value={$(totCobrar - totPagar)} tone={totCobrar - totPagar >= 0 ? "ok" : "vencido"} hint="Te deben − debés" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {columna("Te deben (por cobrar)", cobrar, "cobrar")}
        {columna("Debés (por pagar)", pagar, "pagar")}
      </div>
    </div>
  );
}
