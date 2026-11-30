"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { BUCKET, TIPO_DOCUMENTO } from "@/lib/documentos";
import { btn, inputCls } from "@/components/ui";

type Op = { id: string; etiqueta: string };

function nombreSeguro(n: string) {
  return n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
}

/** Sube uno o varios archivos y los deja vinculados a una operación. */
export function SubirDocumento({ operacionId, operaciones }: { operacionId?: string; operaciones?: Op[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [op, setOp] = useState(operacionId ?? "");
  const [tipo, setTipo] = useState("liquido_producto");
  const [notas, setNotas] = useState("");
  const [estado, setEstado] = useState<{ ok?: string; error?: string; subiendo?: string }>({});

  async function subir(e: React.FormEvent) {
    e.preventDefault();
    const archivos = Array.from(fileRef.current?.files ?? []);
    if (!op) return setEstado({ error: "Elegí la operación." });
    if (archivos.length === 0) return setEstado({ error: "Elegí al menos un archivo." });
    const grande = archivos.find((f) => f.size > 25 * 1024 * 1024);
    if (grande) return setEstado({ error: `"${grande.name}" pesa más de 25 MB.` });

    const supabase = createBrowserSupabase();
    let n = 0;
    for (const f of archivos) {
      setEstado({ subiendo: `Subiendo ${f.name}…` });
      const path = `operaciones/${op}/${crypto.randomUUID()}-${nombreSeguro(f.name)}`;
      const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
      if (up.error) return setEstado({ error: `No se pudo subir "${f.name}": ${up.error.message}` });
      const { data: doc, error } = await supabase
        .from("documentos")
        .insert({ tipo, nombre: f.name, storage_path: path, mime: f.type || null, tamano_bytes: f.size, notas: notas.trim() || null })
        .select("id")
        .single();
      if (error || !doc) {
        await supabase.storage.from(BUCKET).remove([path]);
        return setEstado({ error: `No se pudo guardar "${f.name}": ${error?.message ?? ""}` });
      }
      const v = await supabase.from("documento_vinculos").insert({ documento_id: doc.id, operacion_id: op });
      if (v.error) return setEstado({ error: `No se pudo vincular "${f.name}": ${v.error.message}` });
      n++;
    }
    if (fileRef.current) fileRef.current.value = "";
    setNotas("");
    setEstado({ ok: n === 1 ? "Documento subido." : `${n} documentos subidos.` });
    router.refresh();
  }

  return (
    <form onSubmit={subir} className="space-y-3">
      {!operacionId && (
        <select value={op} onChange={(e) => setOp(e.target.value)} className={inputCls}>
          <option value="">Elegí la operación…</option>
          {(operaciones ?? []).map((o) => <option key={o.id} value={o.id}>{o.etiqueta}</option>)}
        </select>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={inputCls}>
          {Object.entries(TIPO_DOCUMENTO).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Nota (opcional)" className={inputCls} />
      </div>
      <input ref={fileRef} type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-fondo file:px-3 file:py-2 file:text-sm" />
      <p className="text-xs text-texto-2">PDF, fotos, Word o Excel. Podés elegir varios a la vez (hasta 25 MB cada uno). Desde el celular podés sacar la foto directo.</p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={!!estado.subiendo} className={btn("primary")}>{estado.subiendo ? "Subiendo…" : "Subir"}</button>
        {estado.subiendo && <span className="text-sm text-texto-2">{estado.subiendo}</span>}
        {estado.ok && <span className="text-sm text-ok">{estado.ok}</span>}
        {estado.error && <span className="text-sm text-vencido">{estado.error}</span>}
      </div>
    </form>
  );
}
