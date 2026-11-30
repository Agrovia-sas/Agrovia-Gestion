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
