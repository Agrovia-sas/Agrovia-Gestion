"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { mensajeError, type Resultado } from "@/lib/acciones";
import { BUCKET } from "@/lib/documentos";

export async function borrarDocumento(id: string, operacionId: string | null): Promise<Resultado> {
  const supabase = await createClient();
  const { data: d, error } = await supabase.from("documentos").select("storage_path").eq("id", id).maybeSingle();
  if (error) return { error: mensajeError(error) };
  if (!d) return { error: "El documento ya no existe." };
  const { error: e2 } = await supabase.from("documentos").delete().eq("id", id);
  if (e2) return { error: mensajeError(e2) };
  await supabase.storage.from(BUCKET).remove([d.storage_path]);
  revalidatePath("/documentos");
  if (operacionId) revalidatePath(`/operaciones/${operacionId}`);
  return { ok: "Documento borrado." };
}
