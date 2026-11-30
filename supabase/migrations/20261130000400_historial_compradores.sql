-- El historial de planillas ahora guarda las dos puntas: lo que cada uno
-- le vendió a AGROVIA (vendio) y lo que le compró (compro), con el monto.
alter table historial_productores add column if not exists lado text not null default 'vendio' check (lado in ('vendio', 'compro'));
alter table historial_productores add column if not exists monto numeric(18,2);
alter table historial_productores drop constraint if exists historial_productores_tercero_id_anio_key;
alter table historial_productores add constraint historial_productores_tercero_anio_lado_key unique (tercero_id, anio, lado);
