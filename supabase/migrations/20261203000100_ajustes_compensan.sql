-- Cuando se reducen bolsas, la nota de crédito se compensa sola contra la
-- deuda principal de la operación (así el productor y el cliente muestran
-- el saldo neto, sin una "deuda a favor" suelta). La utilidad cobrada de
-- Menudeo/Compra-venta se calcula sobre la venta neta de esas notas.

create or replace function compensar_nota_credito(p_nc uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  nc obligaciones;
  v_principal uuid;
  v_monto numeric;
begin
  select * into nc from obligaciones where id = p_nc;
  if nc.id is null or nc.anulada or nc.tipo <> 'nota_credito' or nc.operacion_id is null then
    return;
  end if;
  select id into v_principal from obligaciones
   where operacion_id = nc.operacion_id and tercero_id = nc.tercero_id and sentido <> nc.sentido
     and not anulada and ajuste_id is null and tipo <> 'comision'
   order by created_at limit 1;
  if v_principal is null then
    return;
  end if;
  v_monto := least(obligacion_pendiente(nc.id), obligacion_pendiente(v_principal));
  if v_monto > 0 then
    insert into aplicaciones (obligacion_id, obligacion_compensada_id, origen, importe, fecha, nota)
    values (v_principal, nc.id, 'compensacion', v_monto, nc.fecha, 'Reducción de bolsas: se descuenta de la deuda de la operación');
  end if;
end;
$$;
revoke execute on function compensar_nota_credito(uuid) from public, anon, authenticated;

create or replace function fn_obligaciones_nc_compensar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform compensar_nota_credito(new.id);
  return new;
end;
$$;
revoke execute on function fn_obligaciones_nc_compensar() from public, anon, authenticated;

create trigger trg_obligaciones_nc_compensar
  after insert on obligaciones
  for each row when (new.tipo = 'nota_credito' and new.ajuste_id is not null)
  execute function fn_obligaciones_nc_compensar();

-- Utilidad cobrada (Menudeo / Compra-venta): proporción de la venta NETA cobrada en plata
create or replace function comision_cobros(p_comision_id uuid, p_importe numeric,
  out cobrado numeric, out primera_fecha date, out ultima_fecha date)
language plpgsql stable set search_path = public as $$
declare
  v_modalidad modalidad_operacion;
  v_op uuid;
  v_comprador uuid;
  v_total numeric;
  v_nc numeric;
  v_aplicado numeric;
begin
  select o.modalidad, o.id, o.comprador_id into v_modalidad, v_op, v_comprador
    from comisiones c join operaciones o on o.id = c.operacion_id where c.id = p_comision_id;

  if v_modalidad = 'facturado' then
    select coalesce(sum(a.importe), 0), min(a.fecha), max(a.fecha)
      into cobrado, primera_fecha, ultima_fecha
      from aplicaciones a join obligaciones ob on ob.id = a.obligacion_id
     where ob.comision_id = p_comision_id and not a.anulada;
    return;
  end if;

  select coalesce(sum(ob.importe), 0) into v_total
    from obligaciones ob
   where ob.operacion_id = v_op and ob.sentido = 'cobrar' and not ob.anulada
     and ob.tipo in ('factura', 'venta_sin_factura', 'nota_debito');
  -- Notas de crédito al cliente (reducciones de bolsas) achican la venta
  select coalesce(sum(ob.importe), 0) into v_nc
    from obligaciones ob
   where ob.operacion_id = v_op and ob.sentido = 'pagar' and ob.tipo = 'nota_credito'
     and ob.tercero_id = v_comprador and not ob.anulada;
  v_total := v_total - v_nc;
  -- Lo cobrado: aplicaciones a la venta, sin contar las compensaciones con esas notas
  select coalesce(sum(a.importe), 0), min(a.fecha), max(a.fecha)
    into v_aplicado, primera_fecha, ultima_fecha
    from aplicaciones a join obligaciones ob on ob.id = a.obligacion_id
   where ob.operacion_id = v_op and ob.sentido = 'cobrar' and not ob.anulada and not a.anulada
     and ob.tipo in ('factura', 'venta_sin_factura', 'nota_debito')
     and not (a.origen = 'compensacion' and exists (
       select 1 from obligaciones nc where nc.id = a.obligacion_compensada_id
          and nc.tipo = 'nota_credito' and nc.operacion_id = v_op));
  cobrado := case when v_total > 0 then round(p_importe * least(v_aplicado / v_total, 1), 2) else 0 end;
end;
$$;

-- Las notas de crédito de ajustes que ya existen se compensan ahora
select compensar_nota_credito(id) from obligaciones
 where tipo = 'nota_credito' and ajuste_id is not null and not anulada and obligacion_pendiente(id) > 0;
