"use client";

import { useState, useTransition } from "react";
import { crearTerceroRapido } from "@/app/(app)/terceros/actions";
import { inputCls } from "@/components/ui";

type T = { id: string; razon_social: string };
type Rol = "comprador" | "productor" | "proveedor" | "transportista" | "comisionista" | "otro";

const NUEVO = "__nuevo";
const TEXTO_ROL: Record<Rol, string> = {
  productor: "productor",
  comprador: "cliente",
  proveedor: "proveedor",
  transportista: "transportista",
  comisionista: "comisionista",
  otro: "tercero",
};

/** Select de terceros: primero los que tienen el rol, después el resto, y "+ Agregar nuevo…" para darlo de alta ahí mismo. */
export function SelectTercero({
  name,
  principales,
  todos,
  etiqueta,
  requerido,
  defaultValue,
  vacio = "—",
  rol,
  value,
  onChange,
}: {
  name: string;
  principales: T[];
  todos: T[];
  etiqueta: string;
  requerido?: boolean;
  defaultValue?: string | null;
  vacio?: string;
  /** Rol que se le asigna si se agrega uno nuevo desde acá. */
  rol?: Rol;
  value?: string;
  onChange?: (id: string) => void;
}) {
  const [nuevos, setNuevos] = useState<T[]>([]);
  const [interno, setInterno] = useState(defaultValue ?? "");
  const [agregando, setAgregando] = useState(false);
  const valor = value ?? interno;
  const elegir = (v: string) => {
    if (v === NUEVO) return setAgregando(true);
    setAgregando(false);
    if (value === undefined) setInterno(v);
    onChange?.(v);
  };
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();

  const prin = [...principales, ...nuevos.filter((n) => !principales.some((p) => p.id === n.id))];
  const ids = new Set(prin.map((p) => p.id));
  const otros = todos.filter((t) => !ids.has(t.id));

  function agregar() {
    setError(null);
    start(async () => {
      const r = await crearTerceroRapido(nombre, rol ?? null);
      if (r.error || !r.id) return setError(r.error ?? "No se pudo agregar.");
      setNuevos((l) => [...l, { id: r.id!, razon_social: r.razon_social! }]);
      setNombre("");
      elegir(r.id!);
    });
  }

  return (
    <div className="space-y-2">
      <select
        name={agregando ? undefined : name}
        required={requerido && !agregando}
        value={agregando ? NUEVO : valor}
        onChange={(e) => elegir(e.target.value)}
        className={inputCls}
      >
        <option value="">{vacio}</option>
        {prin.length > 0 && (
          <optgroup label={etiqueta}>
            {prin.map((t) => <option key={t.id} value={t.id}>{t.razon_social}</option>)}
          </optgroup>
        )}
        {otros.length > 0 && (
          <optgroup label="Otros terceros">
            {otros.map((t) => <option key={t.id} value={t.id}>{t.razon_social}</option>)}
          </optgroup>
        )}
        <option value={NUEVO}>+ Agregar {rol ? TEXTO_ROL[rol] : "tercero"} nuevo…</option>
      </select>
      {agregando && (
        <div className="flex gap-2">
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                agregar();
              }
            }}
            placeholder="Nombre o razón social"
            className={inputCls}
            autoFocus
          />
          <button type="button" onClick={agregar} disabled={pendiente || nombre.trim().length < 2} className="rounded-lg bg-marca px-3 text-sm text-white disabled:opacity-50">
            {pendiente ? "…" : "Agregar"}
          </button>
          <button type="button" onClick={() => setAgregando(false)} className="rounded-lg border border-borde px-2 text-sm">✕</button>
        </div>
      )}
      {error && <p className="text-xs text-vencido">{error}</p>}
    </div>
  );
}
