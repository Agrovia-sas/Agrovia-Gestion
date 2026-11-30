import type { createClient } from "@/lib/supabase/server";
import { BUCKET, CONTROL_DOCS_DESDE, DOCS_REQUERIDOS, docsFaltantes } from "@/lib/documentos";
import type { DocFila } from "@/components/lista-documentos";

type Cliente = Awaited<ReturnType<typeof createClient>>;

/** Trae documentos vinculados a operaciones, con un enlace temporal (1 hora) para abrirlos. */
export async function cargarDocumentos(supabase: Cliente, f: { operacionId?: string; tipo?: string; q?: string } = {}): Promise<DocFila[]> {
  let query = supabase
    .from("documento_vinculos")
    .select("operacion_id, documento:documentos!inner(id, tipo, nombre, notas, tamano_bytes, mime, created_at, storage_path)")
    .not("operacion_id", "is", null)
    .order("created_at", { referencedTable: "documentos", ascending: false })
    .limit(500);
  if (f.operacionId) query = query.eq("operacion_id", f.operacionId);
  if (f.tipo) query = query.eq("documento.tipo", f.tipo);
  const { data } = await query;
  const filas = (data ?? []).filter((v) => v.documento);

  const opIds = [...new Set(filas.map((v) => v.operacion_id!))];
  const ops = new Map<string, { id: string; numero: string; detalle: string }>();
  if (opIds.length) {
    const { data: o } = await supabase.from("v_operaciones").select("id, numero, vendedor, comprador").in("id", opIds);
    (o ?? []).forEach((x) => ops.set(x.id!, { id: x.id!, numero: x.numero!, detalle: [x.vendedor, x.comprador].filter(Boolean).join(" → ") }));
  }

  const paths = filas.map((v) => v.documento!.storage_path);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: s } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    (s ?? []).forEach((x) => x.path && x.signedUrl && urls.set(x.path, x.signedUrl));
  }

  let docs: DocFila[] = filas.map((v) => ({
    id: v.documento!.id,
    tipo: v.documento!.tipo,
    nombre: v.documento!.nombre,
    notas: v.documento!.notas,
    tamano_bytes: v.documento!.tamano_bytes,
    mime: v.documento!.mime,
    created_at: v.documento!.created_at,
    url: urls.get(v.documento!.storage_path) ?? null,
    operacion: ops.get(v.operacion_id!) ?? null,
  }));
  docs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (f.q) {
    const t = f.q.toLowerCase();
    docs = docs.filter((d) => [d.nombre, d.notas, d.operacion?.numero, d.operacion?.detalle].some((s) => s?.toLowerCase().includes(t)));
  }
  return docs;
}

export type OpSinDocs = { id: string; numero: string; detalle: string; fecha: string; faltan: string[] };

/** Operaciones (desde CONTROL_DOCS_DESDE) a las que les falta factura o LP. */
export async function operacionesSinDocs(supabase: Cliente): Promise<OpSinDocs[]> {
  const { data: ops } = await supabase
    .from("v_operaciones")
    .select("id, numero, numero_seq, modalidad, fecha_cierre, vendedor, comprador")
    .gte("fecha_cierre", CONTROL_DOCS_DESDE)
    .neq("estado_comercial", "cancelada")
    .in("modalidad", Object.keys(DOCS_REQUERIDOS).filter((m) => DOCS_REQUERIDOS[m].length > 0) as ("facturado" | "compraventa")[])
    .order("fecha_cierre");
  if (!ops?.length) return [];
  const { data: v } = await supabase
    .from("documento_vinculos")
    .select("operacion_id, documento:documentos!inner(tipo)")
    .in("operacion_id", ops.map((o) => o.id!));
  const tipos = new Map<string, string[]>();
  (v ?? []).forEach((x) => tipos.set(x.operacion_id!, [...(tipos.get(x.operacion_id!) ?? []), x.documento!.tipo]));
  return ops
    .map((o) => ({
      id: o.id!,
      numero: o.numero!,
      detalle: [o.vendedor, o.comprador].filter(Boolean).join(" → "),
      fecha: o.fecha_cierre!,
      faltan: docsFaltantes(o.modalidad!, o.fecha_cierre, tipos.get(o.id!) ?? []),
    }))
    .filter((o) => o.faltan.length > 0);
}
