import Link from "next/link";
import { fecha } from "@/lib/format";
import type { OpSinDocs } from "@/lib/documentos-server";

export function ListaOpsSinDocs({ ops, max }: { ops: OpSinDocs[]; max?: number }) {
  const lista = max ? ops.slice(0, max) : ops;
  return (
    <ul className="space-y-2 text-sm">
      {lista.map((o) => (
        <li key={o.id} className="flex flex-wrap items-baseline justify-between gap-2">
          <span>
            <Link href={`/operaciones/${o.id}`} className="font-medium text-marca hover:underline">{o.numero}</Link>
            <span className="text-texto-2"> · {o.detalle} · {fecha(o.fecha)}</span>
          </span>
          <span className="text-xs font-medium text-vencido">Falta: {o.faltan.join(" y ")}</span>
        </li>
      ))}
      {max && ops.length > max && (
        <li><Link href="/documentos" className="text-xs text-marca hover:underline">y {ops.length - max} más…</Link></li>
      )}
    </ul>
  );
}
