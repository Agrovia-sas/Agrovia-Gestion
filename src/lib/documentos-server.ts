import type { createClient } from "@/lib/supabase/server";
import { BUCKET } from "@/lib/documentos";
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
