-- Menudeo: la ganancia se considera cobrada recién cuando
-- lo cobrado al cliente supera lo pagado al productor (plata que queda en mano).
-- Ganancia cobrada = mínimo(ganancia, cobrado al cliente − pagado al productor).
-- Las compensaciones con notas de crédito (reducciones, descuentos) no cuentan como plata.
-- Compra-venta (con IVA) y Menudeo sin deuda en pesos con el productor (custodia)
-- siguen siendo proporcionales a lo cobrado de la venta.
create or replace function comision_cobros(p_comision_id uuid, p_importe numeric,
  out cobrado numeric, out primera_fecha date, out ultima_fecha date)
language plpgsql stable set search_path = public as $$
declare
  v_modalidad modalidad_operacion;
  v_op uuid;
  v_comprador uuid;
  v_vendedor uuid;
  v_total numeric;
  v_nc numeric;
  v_cli numeric;
  v_prod numeric;
  v_hay_prod boolean;
  v_f1 date; v_f2 date; v_p1 date; v_p2 date;
begin
  select o.modalidad, o.id, o.comprador_id, o.vendedor_id into v_modalidad, v_op, v_comprador, v_vendedor
    from comisiones c join operaciones o on o.id = c.operacion_id where c.id = p_comision_id;

  if v_modalidad = 'facturado' then
    select coalesce(sum(a.importe), 0), min(a.fecha), max(a.fecha)
      into cobrado, primera_fecha, ultima_fecha
      from aplicaciones a join obligaciones ob on ob.id = a.obligacion_id
     where ob.comision_id = p_comision_id and not a.anulada;
    return;
  end if;

  -- Cobrado al cliente (sin compensaciones con notas de crédito)
  select coalesce(sum(a.importe), 0), min(a.fecha), max(a.fecha) into v_cli, v_f1, v_f2
    from aplicaciones a join obligaciones ob on ob.id = a.obligacion_id
   where ob.operacion_id = v_op and ob.sentido = 'cobrar' and not ob.anulada and not a.anulada
     and ob.tipo in ('factura', 'venta_sin_factura', 'nota_debito')
     and not (a.origen = 'compensacion' and exists (
       select 1 from obligaciones nc where nc.id = a.obligacion_compensada_id and nc.tipo = 'nota_credito'));

  select exists (select 1 from obligaciones ob where ob.operacion_id = v_op and ob.sentido = 'pagar'
                   and ob.tercero_id = v_vendedor and ob.tipo <> 'nota_credito' and not ob.anulada)
    into v_hay_prod;

  if v_modalidad = 'menudeo' and v_hay_prod then
    -- Pagado al productor (sin compensaciones con notas de crédito)
    select coalesce(sum(a.importe), 0), min(a.fecha), max(a.fecha) into v_prod, v_p1, v_p2
      from aplicaciones a join obligaciones ob on ob.id = a.obligacion_id
     where ob.operacion_id = v_op and ob.sentido = 'pagar' and ob.tercero_id = v_vendedor
       and ob.tipo <> 'nota_credito' and not ob.anulada and not a.anulada
       and not (a.origen = 'compensacion' and exists (
         select 1 from obligaciones nc where nc.id = a.obligacion_compensada_id and nc.tipo = 'nota_credito'));
    cobrado := round(least(p_importe, greatest(0, v_cli - v_prod)), 2);
    primera_fecha := v_f1;
    ultima_fecha := greatest(v_f2, v_p2);
    return;
  end if;

  -- Sin deuda en pesos con el productor: proporcional a la venta neta cobrada
  select coalesce(sum(ob.importe), 0) into v_total
    from obligaciones ob
   where ob.operacion_id = v_op and ob.sentido = 'cobrar' and not ob.anulada
     and ob.tipo in ('factura', 'venta_sin_factura', 'nota_debito');
  select coalesce(sum(ob.importe), 0) into v_nc
    from obligaciones ob
   where ob.operacion_id = v_op and ob.sentido = 'pagar' and ob.tipo = 'nota_credito'
     and ob.tercero_id = v_comprador and not ob.anulada;
  v_total := v_total - v_nc;
  cobrado := case when v_total > 0 then round(p_importe * least(v_cli / v_total, 1), 2) else 0 end;
  primera_fecha := v_f1;
  ultima_fecha := v_f2;
end;
$$;

-- Un pago al productor también recalcula la ganancia cobrada
-- (fn_aplicaciones_after ya recalcula la comisión de la operación de cualquier aplicación).

-- Recalcular todas las comisiones de Menudeo / Compra-venta
select recalcular_comision(o.id) from operaciones o where o.modalidad <> 'facturado';
