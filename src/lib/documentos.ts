export const TIPO_DOCUMENTO: Record<string, string> = {
  factura: "Factura",
  liquido_producto: "Líquido producto",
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

/** Qué documentos tiene que tener cada operación según su modalidad. */
export const DOCS_REQUERIDOS: Record<string, { tipo: string; label: string }[]> = {
  facturado: [{ tipo: "factura", label: "Factura de comisión" }],
  compraventa: [
    { tipo: "liquido_producto", label: "LP / factura de compra" },
    { tipo: "factura", label: "Factura de venta" },
  ],
  menudeo: [],
};

export function docsFaltantes(modalidad: string, fechaCierre: string | null, tipos: Iterable<string>): string[] {
  if (!fechaCierre || fechaCierre < CONTROL_DOCS_DESDE) return [];
  const tiene = new Set(tipos);
  return (DOCS_REQUERIDOS[modalidad] ?? []).filter((r) => !tiene.has(r.tipo)).map((r) => r.label);
}
