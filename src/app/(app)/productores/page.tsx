import Link from "next/link";
import { ButtonLink, Card, cx, inputCls, PageHeader, btn } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { cargarCatalogos } from "@/lib/catalogos";
import { $, bolsas, fecha, hoy } from "@/lib/format";
import { diasDesde } from "@/lib/comisiones";

export const dynamic = "force-dynamic";

/** Teléfono argentino → link de WhatsApp (549 + característica + número). */
function whatsapp(tel: string | null) {
  if (!tel) return null;
  let d = tel.replace(/\D/g, "");
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  d = d.replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2"); // saca el 15
  if (d.startsWith("9")) d = d.slice(1);
  return d.length >= 10 ? `https://wa.me/549${d}` : null;
}

type Orden = "recientes" | "volumen" | "nombre";

export default async function Productores({ searchParams }: { searchParams: Promise<{ q?: string; marca?: string; orden?: string }> }) {
  const f = await searchParams;
  const orden: Orden = f.orden === "volumen" || f.orden === "nombre" ? f.orden : "recientes";
  const anio = hoy().slice(0, 4);
  const supabase = await createClient();

  const [{ data: roles }, { data: ops }, c, { data: historial }] = await Promise.all([
    supabase.from("tercero_roles").select("tercero_id").in("rol", ["productor", "proveedor"]),
    supabase
      .from("operaciones")
      .select("id, numero, vendedor_id, fecha_cierre, bolsas_negociadas, bolsas_ajustes, precio_compra, marca_id, ingenio_id, deposito_id, bolsas_en_custodia")
      .eq("estado_comercial", "cerrada")
      .order("fecha_cierre", { ascending: false })
      .limit(5000),
    cargarCatalogos(supabase),
    supabase.from("historial_productores").select("tercero_id, anio, operaciones, bolsas, ultima_fecha, ultimo_precio, marcas").eq("lado", "vendio").order("anio", { ascending: false }),
  ]);
  const ids = [...new Set((roles ?? []).map((r) => r.tercero_id))];
  const { data: terceros } = ids.length
    ? await supabase.from("terceros").select("id, razon_social, nombre_comercial, contacto, telefono, email, provincia, observaciones, activo").in("id", ids).eq("activo", true)
    : { data: [] };

  const marcaNombre = new Map(c.marcas.map((m) => [m.id, m.nombre]));
  const lugarNombre = new Map(c.ubicaciones.map((u) => [u.value.split(":")[1], u.label]));

  type Ficha = {
    id: string; nombre: string; sub: string | null; contacto: string | null; telefono: string | null; email: string | null; notas: string | null;
    ultima: { id: string; numero: string; fecha: string; precio: number } | null;
    bolsasAnio: number; opsAnio: number; bolsasTotal: number; marcas: Map<string, number>; lugares: Set<string>;
    historia: { anio: number; operaciones: number; bolsas: number; fecha: string | null; precio: number | null }[];
    marcasHist: Set<string>;
    ultimaHist: { anio: number; fecha: string | null; precio: number | null } | null;
  };
  const fichas = new Map<string, Ficha>();
  (terceros ?? []).forEach((t) =>
    fichas.set(t.id, {
      id: t.id, nombre: t.razon_social, sub: t.nombre_comercial, contacto: t.contacto, telefono: t.telefono, email: t.email, notas: t.observaciones,
      ultima: null, bolsasAnio: 0, opsAnio: 0, bolsasTotal: 0, marcas: new Map(), lugares: new Set(),
      historia: [], marcasHist: new Set(), ultimaHist: null,
    }),
  );
  (historial ?? []).forEach((h) => {
    const x = fichas.get(h.tercero_id);
    if (!x) return;
    x.historia.push({ anio: h.anio, operaciones: h.operaciones, bolsas: h.bolsas, fecha: h.ultima_fecha, precio: h.ultimo_precio === null ? null : Number(h.ultimo_precio) });
    (h.marcas ?? []).forEach((m: string) => x.marcasHist.add(m));
    if (!x.ultimaHist || h.anio > x.ultimaHist.anio) x.ultimaHist = { anio: h.anio, fecha: h.ultima_fecha, precio: h.ultimo_precio === null ? null : Number(h.ultimo_precio) };
  });
  (ops ?? []).forEach((o) => {
    const x = fichas.get(o.vendedor_id);
    if (!x || o.bolsas_en_custodia) return; // las de custodia no son compras
    const b = o.bolsas_negociadas + o.bolsas_ajustes;
    if (!x.ultima) x.ultima = { id: o.id, numero: o.numero, fecha: o.fecha_cierre, precio: Number(o.precio_compra) };
    x.bolsasTotal += b;
    if (o.fecha_cierre.startsWith(anio)) {
      x.bolsasAnio += b;
      x.opsAnio += 1;
    }
    if (o.marca_id) x.marcas.set(o.marca_id, (x.marcas.get(o.marca_id) ?? 0) + b);
    const lugar = o.ingenio_id ?? o.deposito_id;
    if (lugar) x.lugares.add(lugar);
  });

  let lista = [...fichas.values()];
  if (f.q) {
    const q = f.q.toLowerCase();
    lista = lista.filter((x) => x.nombre.toLowerCase().includes(q) || (x.sub ?? "").toLowerCase().includes(q) || (x.contacto ?? "").toLowerCase().includes(q));
  }
  if (f.marca) {
    const nom = (marcaNombre.get(f.marca) ?? "").toLowerCase();
    lista = lista.filter((x) => x.marcas.has(f.marca!) || [...x.marcasHist].some((m) => m.toLowerCase() === nom));
  }
  // Fecha de la última compra conocida (sistema o planillas viejas)
  const ultimaConocida = (x: Ficha) => x.ultima?.fecha ?? x.ultimaHist?.fecha ?? (x.ultimaHist ? `${x.ultimaHist.anio}-01-01` : "");
  lista.sort((a, b) =>
    orden === "nombre" ? a.nombre.localeCompare(b.nombre)
    : orden === "volumen" ? b.bolsasAnio - a.bolsasAnio || b.bolsasTotal - a.bolsasTotal
    : ultimaConocida(b).localeCompare(ultimaConocida(a)),
  );

  const link = (cambios: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    Object.entries({ ...f, ...cambios }).forEach(([k, v]) => v && p.set(k, v));
    const s = p.toString();
    return `/productores${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Productores"
        subtitle={`¿A quién llamo para comprar? ${lista.length} productores${f.marca ? ` con ${marcaNombre.get(f.marca)}` : ""}.`}
        actions={<ButtonLink href="/terceros/nuevo?rol=productor&volver=/productores">+ Nuevo productor</ButtonLink>}
      />

      <form className="mb-3 flex flex-wrap gap-2">
        <input name="q" defaultValue={f.q} placeholder="Buscar por nombre o contacto" className={inputCls + " max-w-xs"} />
        <select name="marca" defaultValue={f.marca ?? ""} className={inputCls + " max-w-48"}>
          <option value="">Todas las marcas</option>
          {c.marcas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </select>
        <input type="hidden" name="orden" value={orden} />
        <button className={btn("secondary")}>Buscar</button>
      </form>
      <div className="mb-5 flex flex-wrap gap-1 text-sm">
        {([["recientes", "Últimos con los que operé"], ["volumen", `Los que más me vendieron en ${anio}`], ["nombre", "A-Z"]] as const).map(([v, l]) => (
          <Link key={v} href={link({ orden: v })} className={cx("rounded-lg px-3 py-1.5", orden === v ? "bg-marca text-white" : "border border-borde bg-white hover:bg-fondo")}>
            {l}
          </Link>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {lista.map((x) => {
          const wa = whatsapp(x.telefono);
          const marcas = [...new Set([...[...x.marcas.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => marcaNombre.get(id)).filter(Boolean), ...x.marcasHist])];
          const dias = x.ultima ? diasDesde(x.ultima.fecha) : null;
          return (
            <Card key={x.id} className="flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Link href={`/terceros/${x.id}`} className="text-lg font-semibold text-marca hover:underline">{x.nombre}</Link>
                  {(x.sub || x.contacto) && <p className="text-sm text-texto-2">{[x.sub, x.contacto].filter(Boolean).join(" · ")}</p>}
                </div>
                {x.bolsasAnio > 0 && (
                  <span className="shrink-0 rounded-full bg-ok/10 px-2 py-0.5 text-xs font-medium text-ok tabular-nums">{bolsas(x.bolsasAnio)} en {anio}</span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {x.telefono ? (
                  <>
                    <a href={`tel:${x.telefono.replace(/[^\d+]/g, "")}`} className={btn("secondary") + " px-3 py-1.5"}>📞 Llamar</a>
                    {wa && <a href={wa} target="_blank" rel="noreferrer" className={btn("secondary") + " px-3 py-1.5"}>💬 WhatsApp</a>}
                    <span className="self-center text-sm tabular-nums text-texto-2">{x.telefono}</span>
                  </>
                ) : (
                  <Link href={`/terceros/${x.id}`} className="text-sm text-texto-2 underline">Cargar teléfono</Link>
                )}
              </div>

              <dl className="mt-4 space-y-1.5 text-sm">
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 text-texto-2">Marcas</dt>
                  <dd>{marcas.length ? marcas.join(", ") : "—"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 text-texto-2">Dónde</dt>
                  <dd>{x.lugares.size ? [...x.lugares].map((l) => lugarNombre.get(l)?.replace(/^(Ingenio|Depósito) /, "")).filter(Boolean).join(", ") : "—"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 text-texto-2">Última compra</dt>
                  <dd>
                    {x.ultima ? (
                      <>
                        <Link href={`/operaciones/${x.ultima.id}`} className="text-marca hover:underline">{x.ultima.numero}</Link> · {fecha(x.ultima.fecha)}
                        <span className="text-texto-2"> (hace {dias} días)</span> · <strong className="tabular-nums">{$(x.ultima.precio)}</strong>
                      </>
                    ) : x.ultimaHist ? (
                      <>
                        {x.ultimaHist.fecha ? fecha(x.ultimaHist.fecha) : `en ${x.ultimaHist.anio}`}
                        {x.ultimaHist.precio ? <> · <strong className="tabular-nums">{$(x.ultimaHist.precio)}</strong></> : null}
                        <span className="text-texto-2"> (planilla {x.ultimaHist.anio})</span>
                      </>
                    ) : (
                      "Todavía no le compraste"
                    )}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 text-texto-2">En {anio}</dt>
                  <dd className="tabular-nums">{x.opsAnio ? `${x.opsAnio} operaciones · ${bolsas(x.bolsasAnio)} bolsas` : "—"}</dd>
                </div>
                {x.historia.length > 0 && (
                  <div className="flex gap-2">
                    <dt className="w-24 shrink-0 text-texto-2">Años anteriores</dt>
                    <dd className="tabular-nums">
                      {x.historia.map((h) => (
                        <span key={h.anio} className="block">
                          {h.anio}: {h.operaciones} op. · {bolsas(h.bolsas)} bolsas
                        </span>
                      ))}
                    </dd>
                  </div>
                )}
              </dl>

              {x.notas && <p className="mt-3 rounded-lg bg-pendiente/10 px-3 py-2 text-sm">📝 {x.notas}</p>}
              <div className="mt-auto flex gap-3 pt-4 text-sm">
                <Link href={`/operaciones/nueva?modalidad=menudeo&vendedor=${x.id}`} className="font-medium text-marca hover:underline">+ Comprarle</Link>
                <Link href={`/terceros/${x.id}`} className="text-texto-2 hover:underline">Ver resumen y datos</Link>
              </div>
            </Card>
          );
        })}
      </div>
      {lista.length === 0 && <p className="py-10 text-center text-texto-2">No hay productores con esos filtros.</p>}
    </>
  );
}
