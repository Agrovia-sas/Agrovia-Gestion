import Link from "next/link";
import { fecha } from "@/lib/format";
import { TIPO_DOCUMENTO, tamano } from "@/lib/documentos";
import { borrarDocumento } from "@/app/(app)/documentos/actions";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui";

export type DocFila = {
  id: string;
  tipo: string;
  nombre: string;
  notas: string | null;
  tamano_bytes: number | null;
  mime: string | null;
  created_at: string;
  url: string | null;
  operacion?: { id: string; numero: string; detalle: string } | null;
};

export function ListaDocumentos({ docs, conOperacion = false, puedeBorrar }: { docs: DocFila[]; conOperacion?: boolean; puedeBorrar: boolean }) {
  if (docs.length === 0) return <p className="text-sm text-texto-2">Todavía no hay documentos.</p>;
  return (
    <ul className="divide-y divide-borde">
      {docs.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg" aria-hidden>{d.mime?.startsWith("image/") ? "🖼" : d.mime === "application/pdf" ? "📄" : "📎"}</span>
              {d.url ? (
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="truncate font-medium text-marca hover:underline">{d.nombre}</a>
              ) : (
                <span className="truncate font-medium">{d.nombre}</span>
              )}
              <Badge tone="neutral">{TIPO_DOCUMENTO[d.tipo] ?? d.tipo}</Badge>
            </div>
            <div className="mt-0.5 text-xs text-texto-2">
              {conOperacion && d.operacion && (
                <>
                  <Link href={`/operaciones/${d.operacion.id}`} className="font-medium text-texto hover:underline">{d.operacion.numero}</Link> · {d.operacion.detalle} ·{" "}
                </>
              )}
              Subido {fecha(d.created_at)} · {tamano(d.tamano_bytes)}
              {d.notas && <> · {d.notas}</>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {d.url && (
              <a href={d.url} download={d.nombre} className="rounded-lg border border-borde px-2.5 py-1 text-xs hover:bg-fondo">Descargar</a>
            )}
            {puedeBorrar && (
              <ActionForm
                action={borrarDocumento.bind(null, d.id, d.operacion?.id ?? null)}
                submit="Borrar"
                variant="secondary"
                confirm={`¿Borrar "${d.nombre}"? No se puede recuperar.`}
                className="space-y-1 text-xs"
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
