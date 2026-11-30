export const TIPO_DOCUMENTO: Record<string, string> = {
  liquido_producto: "Líquido producto (LP)",
  factura: "Factura de venta (FC)",
  factura_compra: "Factura de compra (FC)",
  factura_comision: "Factura de comisión AGROVIA",
  remito: "Remito",
  orden_retiro: "Orden de retiro",
  carta_porte: "Carta de porte",
  comprobante: "Comprobante de pago",
  nota_credito: "Nota de crédito",
  nota_debito: "Nota de débito",
  certificado_retencion: "Certificado de retención",
  contrato: "Contrato / boleto",
  extracto: "Extracto",
  otro: "Otro",
};

export function tamano(bytes: number | null | undefined): string {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export const BUCKET = "documentos";

/** Desde cuándo se controla que cada operación tenga su documentación. */
export const CONTROL_DOCS_DESDE = "2027-01-01";

/** Qué documentos tiene que tener cada operación según su modalidad.
 *  Cada requisito se cumple con cualquiera de los tipos que lista. */
export const DOCS_REQUERIDOS: Record<string, { tipos: string[]; label: string }[]> = {
  facturado: [
    { tipos: ["liquido_producto", "factura"], label: "LP o FC del productor" },
    { tipos: ["factura_comision"], label: "Factura de comisión" },
  ],
  compraventa: [
    { tipos: ["liquido_producto", "factura_compra"], label: "LP o FC de compra" },
    { tipos: ["factura"], label: "Factura de venta" },
  ],
  menudeo: [],
};

export function docsFaltantes(modalidad: string, fechaCierre: string | null, tipos: Iterable<string>): string[] {
  if (!fechaCierre || fechaCierre < CONTROL_DOCS_DESDE) return [];
  const tiene = new Set(tipos);
  return (DOCS_REQUERIDOS[modalidad] ?? []).filter((r) => !r.tipos.some((t) => tiene.has(t))).map((r) => r.label);
}
