"use client";

import { useState, useTransition } from "react";
import { crearDepositoRapido } from "@/app/(app)/configuracion/actions";
import { inputCls } from "@/components/ui";

type Op = { value: string; label: string };

/** Select de "dónde está la mercadería" con opción para agregar un depósito nuevo a mano. */
export function SelectUbicacion({ name = "ubicacion", opciones, defaultValue = "", requerido }: { name?: string; opciones: Op[]; defaultValue?: string; requerido?: boolean }) {
  const [lista, setLista] = useState(opciones);
  const [valor, setValor] = useState(defaultValue);
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const agregando = valor === "__nuevo";

  function agregar() {
    setError(null);
    start(async () => {
      const r = await crearDepositoRapido(nuevo);
      if (r.error || !r.value) return setError(r.error ?? "No se pudo agregar.");
      setLista((l) => (l.some((x) => x.value === r.value) ? l : [...l, { value: r.value!, label: r.label! }]));
      setValor(r.value);
      setNuevo("");
    });
  }

  return (
    <div className="space-y-2">
      <select name={nombreSiNoAgrega(agregando, name)} required={requerido && !agregando} value={valor} onChange={(e) => setValor(e.target.value)} className={inputCls}>
        <option value="">—</option>
        {lista.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        <option value="__nuevo">+ Agregar depósito nuevo…</option>
      </select>
      {agregando && (
        <div className="flex gap-2">
          <input
            value={nuevo}
            onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                agregar();
              }
            }}
            placeholder="Nombre del depósito"
            className={inputCls}
            autoFocus
          />
          <button type="button" onClick={agregar} disabled={pendiente || !nuevo.trim()} className="rounded-lg bg-marca px-3 text-sm text-white disabled:opacity-50">
            {pendiente ? "…" : "Agregar"}
          </button>
        </div>
      )}
      {error && <p className="text-xs text-vencido">{error}</p>}
    </div>
  );
}

// Mientras se escribe un depósito nuevo, el select no se envía (así no llega "__nuevo" al servidor).
function nombreSiNoAgrega(agregando: boolean, name: string) {
  return agregando ? undefined : name;
}
