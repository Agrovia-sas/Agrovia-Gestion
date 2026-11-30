-- Distinguir factura de comisión y factura de compra (para el control de documentación)
alter table documentos drop constraint if exists documentos_tipo_check;
alter table documentos add constraint documentos_tipo_check check (tipo in (
  'liquido_producto', 'factura', 'factura_compra', 'factura_comision', 'remito', 'comprobante', 'orden_retiro',
  'carta_porte', 'nota_credito', 'nota_debito', 'certificado_retencion', 'extracto', 'contrato', 'otro'));
