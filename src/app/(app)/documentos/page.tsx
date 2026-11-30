import { getSesion } from "@/lib/supabase/server";
import { CONTROL_DOCS_DESDE, TIPO_DOCUMENTO } from "@/lib/documentos";
import { fecha } from "@/lib/format";
import { cargarDocumentos, operacionesSinDocs } from "@/lib/documentos-server";
import { ListaOpsSinDocs } from "@/components/ops-sin-docs";
import { ListaDocumentos } from "@/components/lista-documentos";
import { SubirDocumento } from "@/components/subir-documento";
import { Card, PageHeader, btn, inputCls } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Documentos({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string }> }) {
  const f = await searchParams;
  const { supabase, perfil } = await getSesion();
  const puedeEditar = perfil?.rol === "admin" || perfil?.rol === "operador";

  const [docs, { data: ops }, sinDocs] = await Promise.all([
    cargarDocumentos(supabase, { q: f.q, tipo: f.tipo }),
    supabase
      .from("v_operaciones")
      .select("id, numero, vendedor, comprador, fecha_cierre")
      .neq("estado_comercial", "cancelada")
      .order("fecha_cierre", { ascending: false })
      .order("numero_seq", { ascending: false })
      .limit(400),
    operacionesSinDocs(supabase),
  ]);
  const operaciones = (ops ?? []).map((o) => ({ id: o.id!, etiqueta: `${o.numero} · ${[o.vendedor, o.comprador].filter(Boolean).join(" → ")}` }));

  return (
    <div className="space-y-6">
      <PageHeader title="Documentación" subtitle="Facturas, líquidos, remitos, órdenes de retiro y comprobantes de cada operación." />
      <Card title={`Operaciones sin factura o LP (${sinDocs.length})`}>
        {sinDocs.length === 0 ? (
          <p className="text-sm text-texto-2">
            Todo en orden. Se controlan las operaciones Facturado (LP o FC del productor + factura de comisión) y Compra-venta (LP o FC de compra + factura de venta) cerradas desde el {fecha(CONTROL_DOCS_DESDE)}.
          </p>
        ) : (
          <ListaOpsSinDocs ops={sinDocs} />
        )}
      </Card>
      {puedeEditar && (
        <Card title="Subir documentos">
          <SubirDocumento operaciones={operaciones} />
        </Card>
      )}
      <Card title={`Documentos (${docs.length})`}>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" defaultValue={f.q ?? ""} placeholder="Buscar por operación, nombre o archivo…" className={inputCls + " max-w-xs"} />
          <select name="tipo" defaultValue={f.tipo ?? ""} className={inputCls + " max-w-[220px]"}>
            <option value="">Todos los tipos</option>
            {Object.entries(TIPO_DOCUMENTO).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className={btn("secondary")}>Filtrar</button>
        </form>
        <ListaDocumentos docs={docs} conOperacion puedeBorrar={puedeEditar} />
      </Card>
    </div>
  );
}
