-- Resumen por año de lo que se le compró a cada productor en años anteriores
-- (de las planillas 2023-2025). Sirve para el directorio de Productores sin
-- tener que importar las operaciones viejas.
create table historial_productores (
  id             uuid primary key default gen_random_uuid(),
  tercero_id     uuid not null references terceros(id) on delete cascade,
  anio           integer not null check (anio between 2000 and 2100),
  operaciones    integer not null default 0,
  bolsas         integer not null default 0,
  ultima_fecha   date,
  ultimo_precio  numeric(18,2),
  marcas         text[] not null default '{}',
  origen         text not null default 'planilla',
  unique (tercero_id, anio)
);
select auditar_tabla('historial_productores');
alter table historial_productores enable row level security;
create policy lectura on historial_productores for select to authenticated using (es_usuario_activo());
create policy escritura on historial_productores for all to authenticated
  using (tiene_rol('admin', 'operador')) with check (tiene_rol('admin', 'operador'));
grant select, insert, update, delete on historial_productores to authenticated;
revoke all on historial_productores from anon;
