import { cargarDocumentos } from "@/lib/documentos-server";
import { docsFaltantes } from "@/lib/documentos";
import { ListaDocumentos } from "@/components/lista-documentos";
import { SubirDocumento } from "@/components/subir-documento";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { SelectTercero } from "@/components/select-tercero";
import { Badge, Card, Field, ProgressBar, Table, inputCls, td, th, tonoComision, tonoLogistico } from "@/components/ui";
import { createClient, getSesion } from "@/lib/supabase/server";
import { cargarCatalogos } from "@/lib/catalogos";
import { $, bolsas, fecha, fechaHora, hoy, ESTADO_COMISION, ESTADO_LOGISTICO, MODALIDADES, TIPO_COMISION } from "@/lib/format";
import {
  agregarParticipante,
  borrarCarga,
  editarCarga,
  cambiarComision,
  cancelarOperacion,
  editarOperacion,
  quitarParticipante,
  registrarAjuste,
  registrarCarga,
  registrarPagoDirecto,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function Operacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: o } = await supabase.from("v_operaciones").select("*").eq("id", id).maybeSingle();
  if (!o) notFound();
  const { data: extra } = await supabase.from("operaciones").select("bolsas_en_custodia").eq("id", id).maybeSingle();
  const enCustodia = !!extra?.bolsas_en_custodia;
  // Bolsas de esta operación que repusieron o se entregaron a un dueño de custodia
  const { data: vinculosCustodia } = await supabase
    .from("custodia_movimientos")
    .select("id, tipo, bolsas, dueno_id, dueno:terceros!custodia_movimientos_dueno_id_fkey(razon_social)")
    .eq("operacion_id", id)
    .in("tipo", ["reposicion", "entrega"])
    .is("carga_id", null);

  const [{ data: cargas }, { data: ajustes }, { data: participantes }, { data: pagos }, { data: historial }, { data: marca }, c, { data: cuentas }, docs, sesion] = await Promise.all([
    supabase.from("cargas").select("*, transportista:terceros(razon_social), ingenio:ingenios(nombre), deposito:depositos(nombre)").eq("operacion_id", id).order("fecha"),
    supabase.from("operacion_ajustes").select("*").eq("operacion_id", id).order("created_at"),
    supabase.from("comision_participantes").select("*, tercero:terceros(razon_social)").eq("comision_id", o.comision_id!),
    supabase.from("seguimiento_pagos_directos").select("*").eq("operacion_id", id).order("fecha"),
    supabase.from("auditoria").select("id, tabla, accion, fecha, valor_anterior, valor_nuevo").or(`registro_id.eq.${id},registro_id.eq.${o.comision_id}`).order("fecha", { ascending: false }).limit(30),
    o.marca_id ? supabase.from("marcas").select("nombre").eq("id", o.marca_id).maybeSingle() : Promise.resolve({ data: null }),
    cargarCatalogos(supabase),
    supabase.from("v_obligaciones").select("id, sentido, tipo, importe, aplicado, pendiente, tercero:terceros(razon_social)").eq("operacion_id", id).order("sentido"),
    cargarDocumentos(supabase, { operacionId: id }),
    getSesion(),
  ]);
  // Detalle de cómo se cobró y pagó cada parte de la operación
  const oblIds = (cuentas ?? []).map((b) => b.id!);
  const { data: apls } = oblIds.length
    ? await supabase
        .from("aplicaciones")
        .select("id, obligacion_id, origen, importe, iva_facturado, fecha, nota, factura_numero, retencion_tipo, movimiento:movimientos(fecha, medio, concepto, cuenta:cuentas_tesoreria(nombre)), cheque:cheques(numero, banco, tipo, fecha_pago)")
        .in("obligacion_id", oblIds)
        .eq("anulada", false)
        .order("fecha")
    : { data: [] };
  const aplsPor = new Map<string, NonNullable<typeof apls>>();
  (apls ?? []).forEach((a) => aplsPor.set(a.obligacion_id, [...(aplsPor.get(a.obligacion_id) ?? []), a]));
  const MEDIO: Record<string, string> = { efectivo: "Efectivo", transferencia: "Transferencia", cheque: "Cheque", echeq: "eCheq", debito_automatico: "Débito automático", tarjeta: "Tarjeta", otro: "Otro" };
  const comoSePago = (a: NonNullable<typeof apls>[number]) => {
    if (a.origen === "movimiento" && a.movimiento) {
      const m = a.movimiento;
      return `${MEDIO[m.medio] ?? m.medio} · ${m.cuenta?.nombre ?? ""}${m.concepto && !["Cobro", "Pago"].includes(m.concepto) ? ` · ${m.concepto}` : ""}`;
    }
    if (a.origen === "cheque" && a.cheque) return `${a.cheque.tipo === "echeq" ? "eCheq" : "Cheque"} N° ${a.cheque.numero}${a.cheque.banco ? ` (${a.cheque.banco})` : ""} · vence ${fecha(a.cheque.fecha_pago)}`;
    if (a.origen === "previo") return a.nota ?? "Por fuera del sistema";
    if (a.origen === "retencion") return `Retención ${a.retencion_tipo ?? ""}`;
    if (a.origen === "anticipo") return "Con un anticipo";
    if (a.origen === "compensacion") return "Compensado con otra deuda";
    return a.origen;
  };
  const puedeDocs = sesion.perfil?.rol === "admin" || sesion.perfil?.rol === "operador";
  const faltanDocs = o.estado_comercial === "cancelada" ? [] : docsFaltantes(o.modalidad!, o.fecha_cierre, docs.map((d) => d.tipo));

  const activa = o.estado_comercial === "cerrada";
  const esFacturado = o.modalidad === "facturado";
  const totalPagosDirectos = (pagos ?? []).reduce((s, p) => s + Number(p.importe), 0);
  // En Facturado, el comprador le paga directo al productor: lo seguimos sin tocar la tesorería
  const totalAPagarProductor = Number(o.precio_compra ?? 0) * (o.bolsas_totales ?? 0);
  const pagoProductor =
    totalPagosDirectos <= 0 ? { label: "Pago al productor: pendiente", tone: "pendiente" as const }
    : totalPagosDirectos >= totalAPagarProductor ? { label: "Pago al productor: completo", tone: "ok" as const }
    : { label: `Pago al productor: parcial (${Math.round((100 * totalPagosDirectos) / totalAPagarProductor)}%)`, tone: "proceso" as const };
  const ubicacionActual = o.ubicacion_tipo === "ingenio" ? `ingenio:${o.ingenio_id}` : o.ubicacion_tipo === "deposito" ? `deposito:${o.deposito_id}` : "";
  const costos = Number(o.costo_flete) + Number(o.costo_iibb) + Number(o.costo_dyc) + Number(o.costo_otros) + Number(o.costo_ganancias);

  return (
    <>
      {/* Encabezado */}
      <div className="mb-6 rounded-xl border border-borde bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-texto-2">
              <Link href="/operaciones" className="hover:underline">Operaciones</Link> / {MODALIDADES[o.modalidad!]}
            </p>
            <h1 className="mt-1 text-3xl font-semibold tabular-nums">{o.numero}</h1>
            <p className="mt-1">
              <Link href={`/terceros/${o.vendedor_id}`} className="hover:underline">{o.vendedor}</Link>
              <span className="text-texto-2"> → </span>
              {o.comprador_id ? <Link href={`/terceros/${o.comprador_id}`} className="hover:underline">{o.comprador}</Link> : <span className="text-texto-2">sin comprador</span>}
            </p>
            <p className="mt-1 text-sm text-texto-2">
              Cierre {fecha(o.fecha_cierre)}{marca?.nombre ? ` · ${marca.nombre}` : ""}{o.zafra ? ` · Zafra ${o.zafra}` : ""} · {Number(o.kg_por_bolsa)} kg/bolsa
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={activa ? "ok" : "neutral"}>{activa ? "Cerrada" : "Cancelada"}</Badge>
            <Badge tone={tonoLogistico(o.estado_logistico!)}>{ESTADO_LOGISTICO[o.estado_logistico!]}</Badge>
            {esFacturado ? <Badge tone={pagoProductor.tone}>{pagoProductor.label}</Badge> : <Badge tone="neutral">Cobros y pagos: próxima etapa</Badge>}
            <Badge tone={tonoComision(o.estado_comision!)}>Comisión: {ESTADO_COMISION[o.estado_comision!]}</Badge>
            {enCustodia && (
              <Link href={`/custodia/${o.vendedor_id}`}>
                <Badge tone="proceso">Bolsas en custodia de {o.vendedor}</Badge>
              </Link>
            )}
            {(vinculosCustodia ?? []).map((v) => (
              <Link key={v.id} href={`/custodia/${v.dueno_id}`}>
                <Badge tone={v.tipo === "reposicion" ? "ok" : "proceso"}>
                  {v.tipo === "reposicion" ? "Repone" : "Usa bolsas de"} {(v.dueno as { razon_social: string } | null)?.razon_social}: {bolsas(v.bolsas)}
                </Badge>
              </Link>
            ))}
            {o.cobro_anticipado && <Badge tone="pendiente">Cobro anticipado</Badge>}
            {o.cobro_parcial && <Badge tone="pendiente">Cobro parcial</Badge>}
          </div>
        </div>
        <div className="mt-5">
          <div className="mb-1 flex justify-between text-sm">
            <span className="font-medium tabular-nums">{bolsas(o.bolsas_cargadas)} / {bolsas(o.bolsas_totales)} bolsas ({o.avance_carga_pct ?? 0}%)</span>
            <span className="text-texto-2 tabular-nums">Pendientes: {bolsas(o.bolsas_pendientes)}</span>
          </div>
          <ProgressBar value={o.bolsas_cargadas ?? 0} max={o.bolsas_totales ?? 0} />
        </div>
        {!activa && <p className="mt-4 text-sm text-texto-2">Cancelada: {o.motivo_cancelacion}</p>}
      </div>

      {activa && (
        <details className="mb-6 rounded-xl border border-borde bg-white" open={false}>
          <summary className="cursor-pointer px-5 py-3 font-semibold text-marca">✎ Editar operación</summary>
          <div className="border-t border-borde p-5">
            <ActionForm action={editarOperacion.bind(null, id)} submit="Guardar cambios" resetOnSuccess={false}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Fecha de cierre"><input type="date" name="fecha_cierre" defaultValue={o.fecha_cierre ?? ""} className={inputCls} /></Field>
                <Field label="Vendedor *">
                  <SelectTercero name="vendedor_id" principales={c.productores} todos={c.terceros} etiqueta="Productores" defaultValue={o.vendedor_id} requerido />
                </Field>
                <Field label={esFacturado ? "Comprador *" : "Comprador"} hint={esFacturado ? undefined : "Vacío = todavía no se vendió"}>
                  <SelectTercero name="comprador_id" principales={c.compradores} todos={c.terceros} etiqueta="Clientes" defaultValue={o.comprador_id} requerido={esFacturado} />
                </Field>
                <Field label="Zafra"><input name="zafra" inputMode="numeric" defaultValue={o.zafra ?? ""} className={inputCls} /></Field>
                <Field label="Marca">
                  <select name="marca_id" defaultValue={o.marca_id ?? ""} className={inputCls}>
                    <option value="">—</option>
                    {c.marcas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                </Field>
                <Field label="Dónde está la mercadería">
                  <select name="ubicacion" defaultValue={ubicacionActual} className={inputCls}>
                    <option value="">—</option>
                    {c.ubicaciones.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                  </select>
                </Field>
                <Field label="Producto">
                  <select name="producto_id" defaultValue={o.producto_id ?? ""} className={inputCls}>
                    <option value="">—</option>
                    {c.productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </Field>
                <Field label="Kg por bolsa"><input name="kg_por_bolsa" inputMode="decimal" defaultValue={o.kg_por_bolsa ?? 50} className={inputCls} /></Field>
                <Field label="Precio compra por bolsa *"><input name="precio_compra" inputMode="decimal" required defaultValue={o.precio_compra ?? ""} className={inputCls} /></Field>
                <Field label={esFacturado ? "Precio venta por bolsa *" : "Precio venta por bolsa"}><input name="precio_venta" inputMode="decimal" required={esFacturado} defaultValue={o.precio_venta ?? ""} className={inputCls} /></Field>
                {o.modalidad === "compraventa" && (
                  <>
                    <Field label="Flete por bolsa"><input name="costo_flete" inputMode="decimal" defaultValue={Number(o.costo_flete) || ""} className={inputCls} /></Field>
                    <Field label="IIBB por bolsa"><input name="costo_iibb" inputMode="decimal" defaultValue={Number(o.costo_iibb) || ""} className={inputCls} /></Field>
                    <Field label="DyC por bolsa"><input name="costo_dyc" inputMode="decimal" defaultValue={Number(o.costo_dyc) || ""} className={inputCls} /></Field>
                    <Field label="Paletizado / otros por bolsa"><input name="costo_otros" inputMode="decimal" defaultValue={Number(o.costo_otros) || ""} className={inputCls} /></Field>
                  </>
                )}
                <Field label="Condiciones de pago" className="lg:col-span-2"><input name="condiciones_pago" defaultValue={o.condiciones_pago ?? ""} className={inputCls} /></Field>
                <Field label="Observaciones" className="lg:col-span-2"><input name="observaciones" defaultValue={o.observaciones ?? ""} className={inputCls} /></Field>
              </div>
              {o.modalidad === "compraventa" && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="precios_incluyen_iva" defaultChecked={!!o.precios_incluyen_iva} /> Los precios ya incluyen IVA
                </label>
              )}
              {!esFacturado && (o.bolsas_cargadas ?? 0) === 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="bolsas_en_custodia" defaultChecked={enCustodia} /> Las bolsas son del vendedor, en custodia
                </label>
              )}
              <p className="text-xs text-texto-2">
                La cantidad de bolsas se cambia con «Ampliar o reducir» (queda el motivo) y la comisión con «Cambiar el cálculo». Al guardar, el sistema acomoda solo
                lo que se le cobra al comprador, lo que se le debe al vendedor, la comisión y el stock. Si ya hay cobros o pagos aplicados, no deja cambiar ese comprador o vendedor.
              </p>
            </ActionForm>
          </div>
        </details>
      )}

      {activa && (
        <details className="-mt-3 mb-6 rounded-xl border border-vencido/30 bg-white">
          <summary className="cursor-pointer px-5 py-3 font-semibold text-vencido">✕ Cancelar operación</summary>
          <div className="border-t border-vencido/20 p-5">
            {(o.bolsas_cargadas ?? 0) > 0 ? (
              <p className="text-sm text-texto-2">
                No se puede cancelar porque ya tiene {bolsas(o.bolsas_cargadas)} bolsas cargadas. Si cargaron de más o por error, borrá esas cargas primero
                (en el cuadro Cargas) o reducí las bolsas con «Ampliar o reducir».
              </p>
            ) : (
              <ActionForm action={cancelarOperacion.bind(null, id)} submit="Cancelar operación" variant="danger" confirm="¿Cancelar la operación? No se puede deshacer y el número no se reutiliza.">
                <p className="text-sm text-texto-2">
                  La operación queda tachada, sin comisión y sin deudas. El número no se vuelve a usar. Si tiene cobros o pagos registrados, primero hay que revertirlos.
                </p>
                <Field label="Motivo *"><input name="motivo" required placeholder="Ej.: el comprador no compró" className={inputCls + " max-w-md"} /></Field>
              </ActionForm>
            )}
          </div>
        </details>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Cargas */}
          <Card title={`Cargas (${cargas?.length ?? 0})`}>
            <Table
              head={
                <tr>
                  <th className={th}>Fecha</th>
                  <th className={th + " num"}>Bolsas</th>
                  <th className={th}>Desde</th>
                  <th className={th}>Transporte / Chofer</th>
                  <th className={th}>Remito / Orden</th>
                  <th className={th}></th>
                </tr>
              }
              empty={!cargas?.length ? "Todavía no hay cargas." : undefined}
            >
              {(cargas ?? []).map((cg) => [
                <tr key={cg.id}>
                  <td className={td}>{fecha(cg.fecha)}{cg.es_apertura && <div><Badge>Apertura</Badge></div>}</td>
                  <td className={td + " num font-medium"}>{bolsas(cg.bolsas)}</td>
                  <td className={td + " text-texto-2"}>{cg.ingenio?.nombre ?? cg.deposito?.nombre ?? "—"}</td>
                  <td className={td + " text-texto-2"}>{[cg.transportista?.razon_social, cg.patente, cg.chofer].filter(Boolean).join(" · ") || "—"}</td>
                  <td className={td + " text-texto-2"}>{[cg.remito, cg.orden_retiro && `Orden ${cg.orden_retiro}`].filter(Boolean).join(" · ") || "—"}</td>
                  <td className={td}>
                    {activa && (
                      <ActionForm action={borrarCarga.bind(null, id, cg.id)} submit="Borrar" variant="danger" confirm={`¿Borrar la carga de ${cg.bolsas} bolsas? Queda registrado en el historial.`} className="space-y-1 text-xs" />
                    )}
                  </td>
                </tr>,
                activa && (
                  <tr key={`${cg.id}-editar`} className="border-t-0">
                    <td colSpan={6} className="px-3 pb-3 pt-0">
                      <details>
                        <summary className="cursor-pointer text-xs font-medium text-marca">✎ Editar esta carga</summary>
                        <ActionForm action={editarCarga.bind(null, id, cg.id)} submit="Guardar carga" resetOnSuccess={false} className="mt-3 space-y-3 rounded-lg border border-borde bg-fondo p-3">
                          <div className="grid gap-3 sm:grid-cols-4">
                            <Field label="Fecha"><input type="date" name="fecha" defaultValue={cg.fecha} className={inputCls} /></Field>
                            <Field label="Bolsas *"><input name="bolsas" inputMode="numeric" required defaultValue={cg.bolsas} className={inputCls} /></Field>
                            <Field label="Carga desde">
                              <select name="ubicacion" defaultValue={cg.ingenio_id ? `ingenio:${cg.ingenio_id}` : cg.deposito_id ? `deposito:${cg.deposito_id}` : ""} className={inputCls}>
                                <option value="">—</option>
                                {c.ubicaciones.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                              </select>
                            </Field>
                            <Field label="Transportista">
                              <SelectTercero name="transportista_id" principales={c.transportistas} todos={c.terceros} etiqueta="Transportistas" defaultValue={cg.transportista_id} />
                            </Field>
                            <Field label="Chofer"><input name="chofer" defaultValue={cg.chofer ?? ""} className={inputCls} /></Field>
                            <Field label="Patente"><input name="patente" defaultValue={cg.patente ?? ""} className={inputCls} /></Field>
                            <Field label="Remito"><input name="remito" defaultValue={cg.remito ?? ""} className={inputCls} /></Field>
                            <Field label="Orden de retiro"><input name="orden_retiro" defaultValue={cg.orden_retiro ?? ""} className={inputCls} /></Field>
                            <Field label="Observaciones" className="sm:col-span-4"><input name="observaciones" defaultValue={cg.observaciones ?? ""} className={inputCls} /></Field>
                          </div>
                          {cg.es_apertura && <input type="hidden" name="es_apertura" value="on" />}
                        </ActionForm>
                      </details>
                    </td>
                  </tr>
                ),
              ])}
            </Table>
            {activa && (o.bolsas_pendientes ?? 0) > 0 && (
              <details className="mt-4 rounded-lg border border-borde p-4" open={(cargas?.length ?? 0) === 0}>
                <summary className="cursor-pointer font-medium text-marca">+ Registrar carga</summary>
                <ActionForm action={registrarCarga} submit="Registrar carga" className="mt-4 space-y-4">
                  <input type="hidden" name="operacion_id" value={id} />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Fecha"><input type="date" name="fecha" defaultValue={hoy()} className={inputCls} /></Field>
                    <Field label="Bolsas *" hint={`Pendientes: ${bolsas(o.bolsas_pendientes)}`}>
                      <input name="bolsas" inputMode="numeric" required defaultValue={Math.min(o.bolsas_pendientes ?? 0, 600)} className={inputCls} />
                    </Field>
                    <Field label="Carga desde">
                      <select name="ubicacion" defaultValue={ubicacionActual} className={inputCls}>
                        <option value="">—</option>
                        {c.ubicaciones.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Transportista">
                      <SelectTercero name="transportista_id" principales={c.transportistas} todos={c.terceros} etiqueta="Transportistas" />
                    </Field>
                    <Field label="Chofer (nombre y apellido)"><input name="chofer" className={inputCls} /></Field>
                    <Field label="Patente"><input name="patente" className={inputCls} /></Field>
                    <Field label="Número de remito"><input name="remito" className={inputCls} /></Field>
                    <Field label="Orden de retiro"><input name="orden_retiro" className={inputCls} /></Field>
                    <Field label="Observaciones" className="sm:col-span-2"><input name="observaciones" className={inputCls} /></Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-texto-2">
                    <input type="checkbox" name="es_apertura" /> Carga de apertura (bolsas ya cargadas antes de usar el sistema; no mueve stock)
                  </label>
                </ActionForm>
              </details>
            )}
          </Card>

          {/* Ajustes */}
          <Card title="Ajustes autorizados de bolsas">
            {(ajustes ?? []).length > 0 ? (
              <ul className="mb-4 space-y-2 text-sm">
                {(ajustes ?? []).map((a) => (
                  <li key={a.id} className="flex justify-between gap-4 rounded-lg bg-fondo px-3 py-2">
                    <span><strong className="tabular-nums">{a.delta_bolsas > 0 ? "+" : ""}{bolsas(a.delta_bolsas)}</strong> bolsas · {a.motivo}</span>
                    <span className="text-texto-2">{fecha(a.fecha)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-texto-2">Sin ajustes. Negociadas: {bolsas(o.bolsas_negociadas)} bolsas.</p>
            )}
            {activa && (
              <details className="rounded-lg border border-borde p-4">
                <summary className="cursor-pointer font-medium text-marca">+ Ampliar o reducir</summary>
                <ActionForm action={registrarAjuste.bind(null, id)} submit="Registrar ajuste" className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Bolsas (+ amplía, − reduce)"><input name="delta_bolsas" inputMode="numeric" required placeholder="+100 o -50" className={inputCls} /></Field>
                    <Field label="Motivo *" className="sm:col-span-2"><input name="motivo" required className={inputCls} /></Field>
                  </div>
                </ActionForm>
              </details>
            )}
          </Card>

          {/* Pagos directos (Facturado) */}
          {esFacturado && (
            <Card title="Pagos del comprador al productor (seguimiento)">
              <p className="mb-3 text-sm text-texto-2">
                Esta plata no pasa por AGROVIA: se registra solo para seguir la operación. Total registrado: <strong>{$(totalPagosDirectos)}</strong>
                {o.precio_compra ? <> de {$(Number(o.precio_compra) * (o.bolsas_totales ?? 0))}</> : null}.
              </p>
              {(pagos ?? []).length > 0 && (
                <ul className="mb-4 space-y-1 text-sm">
                  {(pagos ?? []).map((p) => (
                    <li key={p.id} className="flex justify-between rounded bg-fondo px-3 py-1.5">
                      <span>{fecha(p.fecha)} · {p.medio ?? "—"} {p.referencia && `· ${p.referencia}`}</span>
                      <span className="tabular-nums">{$(p.importe)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {activa && (
                <details className="rounded-lg border border-borde p-4">
                  <summary className="cursor-pointer font-medium text-marca">+ Registrar pago</summary>
                  <ActionForm action={registrarPagoDirecto.bind(null, id)} submit="Registrar" className="mt-4 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-4">
                      <Field label="Fecha"><input type="date" name="fecha" defaultValue={hoy()} className={inputCls} /></Field>
                      <Field label="Importe *"><input name="importe" inputMode="decimal" required className={inputCls} /></Field>
                      <Field label="Medio"><input name="medio" placeholder="eCheq, transferencia…" className={inputCls} /></Field>
                      <Field label="Referencia"><input name="referencia" className={inputCls} /></Field>
                    </div>
                  </ActionForm>
                </details>
              )}
            </Card>
          )}

          {/* Documentación */}
          <Card title={`Documentación (${docs.length})`}>
            {faltanDocs.length > 0 && (
              <p className="mb-3 rounded-lg border border-vencido/30 bg-vencido/5 px-3 py-2 text-sm font-medium text-vencido">Falta: {faltanDocs.join(" y ")}</p>
            )}
            <ListaDocumentos docs={docs} puedeBorrar={puedeDocs} />
            {puedeDocs && (
              <details className="mt-4 rounded-lg border border-borde p-3" open={docs.length === 0}>
                <summary className="cursor-pointer text-sm font-medium text-marca">+ Adjuntar documentos</summary>
                <div className="mt-3"><SubirDocumento operacionId={id} /></div>
              </details>
            )}
          </Card>

          {/* Historial */}

          {(historial ?? []).length > 0 && (
            <Card title="Historial de cambios">
              <ul className="space-y-2 text-sm">
                {(historial ?? []).map((h) => {
                  const antes = (h.valor_anterior ?? {}) as Record<string, unknown>;
                  const despues = (h.valor_nuevo ?? {}) as Record<string, unknown>;
                  const campos = h.accion === "UPDATE"
                    ? Object.keys(despues).filter((k) => !["updated_at"].includes(k) && JSON.stringify(antes[k]) !== JSON.stringify(despues[k]))
                    : [];
                  return (
                    <li key={h.id} className="rounded bg-fondo px-3 py-2">
                      <span className="text-texto-2">{fechaHora(h.fecha)} · </span>
                      {h.accion === "INSERT" ? `Alta (${h.tabla})` : h.accion === "DELETE" ? `Baja (${h.tabla})` : `Cambio en ${h.tabla}: `}
                      {campos.map((k) => (
                        <span key={k} className="mr-2 inline-block">
                          <code className="text-xs">{k}</code> {String(antes[k] ?? "—")} → <strong>{String(despues[k] ?? "—")}</strong>
                        </span>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {(cuentas ?? []).length > 0 && (
            <Card title="Cobros y pagos de esta operación">
              <div className="space-y-4 text-sm">
                {(cuentas ?? []).map((b) => {
                  const lista = aplsPor.get(b.id!) ?? [];
                  const esCom = b.tipo === "comision";
                  return (
                    <dl key={b.id} className="space-y-1">
                      <p className="font-medium">
                        {esCom ? "Comisión que te debe" : b.sentido === "cobrar" ? "Te debe" : "Le debés a"} {b.tercero?.razon_social}
                      </p>
                      <div className="flex justify-between"><dt className="text-texto-2">Total</dt><dd className="tabular-nums">{$(b.importe)}</dd></div>
                      <div className="flex justify-between"><dt className="text-texto-2">{b.sentido === "cobrar" ? "Cobrado" : "Pagado"}</dt><dd className="tabular-nums">{$(b.aplicado)}</dd></div>
                      <div className="flex justify-between border-t border-borde pt-1"><dt>Saldo</dt><dd className={`font-semibold tabular-nums ${Number(b.pendiente) > 0 ? "text-pendiente" : "text-ok"}`}>{Number(b.pendiente) > 0 ? $(b.pendiente) : "Saldado"}</dd></div>
                      {lista.length > 0 && (
                        <details className="pt-1">
                          <summary className="cursor-pointer text-xs font-medium text-marca">
                            {b.sentido === "cobrar" ? "Ver cobros realizados" : "Ver pagos realizados"} ({lista.length})
                          </summary>
                          <ul className="mt-2 space-y-1.5">
                            {lista.map((a) => (
                              <li key={a.id} className="rounded bg-fondo px-2.5 py-1.5 text-xs">
                                <div className="flex justify-between gap-2">
                                  <span className="font-medium">{fecha(a.movimiento?.fecha ?? a.fecha)}</span>
                                  <span className="font-medium tabular-nums">{$(Number(a.importe) + Number(a.iva_facturado))}</span>
                                </div>
                                <div className="text-texto-2">
                                  {comoSePago(a)}
                                  {Number(a.iva_facturado) > 0 && <> · incluye IVA {$(a.iva_facturado)}</>}
                                  {a.factura_numero && <> · Factura {a.factura_numero}</>}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </dl>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Comisión */}
          <Card title={esFacturado ? "Comisión" : "Utilidad"}>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-texto-2">Precio compra</dt><dd className="tabular-nums">{$(o.precio_compra)}</dd></div>
              <div className="flex justify-between"><dt className="text-texto-2">Precio venta</dt><dd className="tabular-nums">{$(o.precio_venta)}</dd></div>
              {costos > 0 && <div className="flex justify-between"><dt className="text-texto-2">Costos por bolsa</dt><dd className="tabular-nums">− {$(costos)}</dd></div>}
              <div className="flex justify-between"><dt className="text-texto-2">Cálculo</dt><dd>{TIPO_COMISION[o.comision_tipo!]}{o.comision_valor ? ` (${Number(o.comision_valor)})` : ""}</dd></div>
              <div className="flex justify-between border-t border-borde pt-2"><dt>Bruta</dt><dd className="font-medium tabular-nums">{$(o.comision_bruta)}</dd></div>
              <div className="flex justify-between"><dt>Parte AGROVIA</dt><dd className="text-lg font-semibold tabular-nums text-marca">{$(o.comision_neta_agrovia)}</dd></div>
              <div className="flex justify-between"><dt className="text-texto-2">{esFacturado ? "Cobrado" : "Ganancia ya cobrada"}</dt><dd className="tabular-nums">{$(o.importe_cobrado)}</dd></div>
              {o.fecha_exigible && <div className="flex justify-between"><dt className="text-texto-2">Exigible desde</dt><dd>{fecha(o.fecha_exigible)}</dd></div>}
              {o.fecha_cobro && <div className="flex justify-between"><dt className="text-texto-2">Cobrada el</dt><dd>{fecha(o.fecha_cobro)}</dd></div>}
              {esFacturado && <p className="pt-2 text-xs text-texto-2">Si se factura, se cobra comisión neta + IVA 21% ({$(Number(o.comision_bruta) * 1.21)}).</p>}
              {o.comprador_id && (o.estado_comision === "pendiente_cobro" || o.estado_comision === "esperando_carga") && (
                <div className="flex gap-2 pt-3">
                  <Link href={`/tesoreria/caja?accion=cobro&tercero=${o.comprador_id}`} className="rounded-lg bg-marca px-3 py-1.5 text-sm text-white hover:bg-marca-medio">Cobrar en Caja</Link>
                  <Link href={`/tesoreria/galicia?accion=cobro&tercero=${o.comprador_id}`} className="rounded-lg border border-borde px-3 py-1.5 text-sm hover:bg-fondo">en Galicia</Link>
                </div>
              )}
            </dl>
            {activa && (
              <details className="mt-4 rounded-lg border border-borde p-3">
                <summary className="cursor-pointer text-sm font-medium text-marca">Cambiar el cálculo</summary>
                <ActionForm action={cambiarComision.bind(null, id)} submit="Recalcular" resetOnSuccess={false} className="mt-3 space-y-3">
                  <select name="comision_tipo" defaultValue={o.comision_tipo!} className={inputCls}>
                    {Object.entries(TIPO_COMISION).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <input name="comision_valor" inputMode="decimal" placeholder="Valor (no hace falta en diferencia)" defaultValue={o.comision_valor ?? ""} className={inputCls} />
                </ActionForm>
              </details>
            )}
            <div className="mt-4">
              <p className="mb-2 text-sm font-medium">Reparto con comisionistas</p>
              {(participantes ?? []).length === 0 && <p className="text-sm text-texto-2">No se reparte: es toda de AGROVIA.</p>}
              <ul className="space-y-2">
                {(participantes ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 rounded bg-fondo px-3 py-2 text-sm">
                    <span>{p.tercero?.razon_social} · {p.tipo === "porcentaje" ? `${Number(p.valor)}%` : $(p.valor)}</span>
                    {activa && <ActionForm action={quitarParticipante.bind(null, p.id, id)} submit="Quitar" variant="secondary" className="space-y-1 text-xs" />}
                  </li>
                ))}
              </ul>
              {activa && (
                <details className="mt-3 rounded-lg border border-borde p-3">
                  <summary className="cursor-pointer text-sm font-medium text-marca">+ Agregar reparto</summary>
                  <ActionForm action={agregarParticipante.bind(null, o.comision_id!, id)} submit="Agregar" className="mt-3 space-y-3">
                    <SelectTercero name="tercero_id" principales={c.comisionistas} todos={c.terceros} etiqueta="Comisionistas" requerido />
                    <div className="flex gap-2">
                      <select name="tipo" className={inputCls}><option value="porcentaje">%</option><option value="monto">Monto fijo</option></select>
                      <input name="valor" inputMode="decimal" required defaultValue="50" className={inputCls} />
                    </div>
                  </ActionForm>
                </details>
              )}
            </div>
          </Card>

        </div>
      </div>
    </>
  );
}
