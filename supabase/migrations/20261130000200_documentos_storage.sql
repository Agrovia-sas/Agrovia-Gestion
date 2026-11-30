-- Documentación de operaciones: archivos en Supabase Storage (bucket privado)
-- y más tipos de documento.
alter table documentos drop constraint if exists documentos_tipo_check;
alter table documentos add constraint documentos_tipo_check check (tipo in (
  'liquido_producto', 'factura', 'remito', 'comprobante', 'orden_retiro', 'carta_porte',
  'nota_credito', 'nota_debito', 'certificado_retencion', 'extracto', 'contrato', 'otro'));
alter table documentos add column if not exists notas text;
create index if not exists documento_vinculos_op_idx on documento_vinculos (operacion_id);
create index if not exists documento_vinculos_doc_idx on documento_vinculos (documento_id);

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('documentos', 'documentos', false, 26214400)
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

    execute $p$create policy "documentos_leer" on storage.objects for select to authenticated
      using (bucket_id = 'documentos' and public.es_usuario_activo())$p$;
    execute $p$create policy "documentos_subir" on storage.objects for insert to authenticated
      with check (bucket_id = 'documentos' and public.tiene_rol('admin', 'operador'))$p$;
    execute $p$create policy "documentos_borrar" on storage.objects for delete to authenticated
      using (bucket_id = 'documentos' and public.tiene_rol('admin', 'operador'))$p$;
  end if;
end;
$$;
