-- Reducir bolsas deja el saldo neto (la nota de crédito se compensa sola)
-- y la utilidad cobrada se mide sobre la venta neta.
do $$
declare op uuid; m uuid; vta uuid; cmp uuid;
begin
  op := t.operacion('menudeo', 1800, 34000, 34500, 'DOG SRL', 'MILLENIUM ECOLOGICO');
  vta := (select id from obligaciones where operacion_id = op and sentido = 'cobrar' and tipo = 'venta_sin_factura');
  cmp := (select id from obligaciones where operacion_id = op and sentido = 'pagar' and tipo = 'compra_sin_factura');
  insert into operacion_ajustes (operacion_id, delta_bolsas, motivo) values (op, -600, 'Se vendieron menos');
  perform t.igual(obligacion_pendiente(cmp), 40800000.00, 'al productor se le debe el neto (1.200 × 34.000)');
  perform t.igual(obligacion_pendiente(vta), 41400000.00, 'el cliente debe el neto (1.200 × 34.500)');
  perform t.igual((select coalesce(sum(obligacion_pendiente(id)), 0) from obligaciones where operacion_id = op and tipo = 'nota_credito'), 0::numeric, 'notas de crédito sin saldo suelto');
  perform t.igual((t.comision(op)).importe_cobrado, 0.00, 'compensar no cuenta como cobro de utilidad');
  -- Cobra la mitad de la venta neta: la mitad de la utilidad (600.000)
  m := t.mov('Caja efectivo', 20700000, 'MILLENIUM ECOLOGICO');
  insert into aplicaciones (obligacion_id, origen, movimiento_id, importe) values (vta, 'movimiento', m, 20700000);
  perform t.igual((t.comision(op)).importe_cobrado, 300000.00, 'utilidad cobrada proporcional a la venta neta');
end $$;
