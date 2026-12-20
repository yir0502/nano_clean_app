export interface Categoria {
  id: string;
  org_id: string;
  nombre: string;
  tipo: 'ingreso' | 'egreso';
  activo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Movimiento {
  id: string;
  org_id: string;
  tipo: 'ingreso' | 'egreso';
  monto: number;                     
  categoria_id?: string | null;
  pedido_id?: string | null;
  fecha: string;                     
  nota?: string | null;
  metodo_pago?: string | null;
  created_at?: string;
  updated_at?: string;
  categoria_nombre?: string;         
  sucursal_id?: string | null;
  sucursal_nombre?: string;
  user_id?: string;
  user_nombre?: string;
}

export interface Sucursal {
  id: string;
  org_id: string;
  nombre: string;
  activo: boolean;
  direccion?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface DireccionSugerencia {
  titulo: string;
  subtitulo: string;
  direccion_completa: string;
  lat: number;
  lng: number;
  fuente?: string;
}

export interface DistanciaMotoInfo {
  distancia_km: number;
  distancia_metros: number;
  tiempo_moto_min: number;
  tipo: 'ruta' | 'estimada';
  origen_nombre?: string | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  count: number;
}

export interface Cliente {
  id: string;
  org_id?: string;
  nombre: string;
  telefono: string;
  direccion?: string;
  latitud?: number | null;
  longitud?: number | null;
  ubicacion_actualizada_at?: string | null;
  email?: string;
  permite_whatsapp: boolean;
  frecuencia_recordatorio: number;
  ultima_visita?: string;
  fecha_ultima_promo?: string;
  ultimo_recordatorio_at?: string;
  total_gastado?: number;
  invitaciones_enviadas?: number;
  monedero?: number;
  contador_servicios?: number;
  apto_promociones?: boolean;
}

export type MetodoPago = 'efectivo' | 'transferencia' | 'tarjeta' | 'mercado_pago' | 'otro';

export interface Pedido {
  id: string;
  org_id: string;
  folio: string;
  cliente_id: string | null;
  sucursal_id?: string | null;
  descripcion?: string;
  estado: 'recibido' | 'lavando' | 'secando' | 'doblando' | 'listo' | 'entregado' | 'cancelado';
  monto_total: number;
  saldo_pendiente: number;
  fecha_entrega_estimada?: string;
  fecha_entregado?: string;
  created_at?: string;
  updated_at?: string;
  cliente_nombre?: string;
  cliente_telefono?: string;
  sucursal_nombre?: string;
  descuento_aplicado?: number;
  puntos_generados?: boolean;
  movimiento_registrado?: boolean;
  whatsapp_automatico?: boolean;
  whatsapp_disparado?: boolean;
  kilos_base?: number | null;
  extras_aplicados?: PedidoExtraAplicado[];
  direccion_entrega?: string | null;
  entrega_lat?: number | null;
  entrega_lng?: number | null;
  cliente_direccion?: string | null;
  cliente_lat?: number | null;
  cliente_lng?: number | null;
}

export interface PedidoCreatePayload extends Partial<Pedido> {
  registrar_pago?: boolean;
  metodo_pago?: MetodoPago | null;
  categoria_ingreso_id?: string | null;
  omitir_whatsapp?: boolean;
  kilos_base?: number | null;
  extras_aplicados?: PedidoExtraAplicado[];
  direccion_entrega?: string | null;
  entrega_lat?: number | null;
  entrega_lng?: number | null;
}

export interface PedidoUpdatePayload extends Partial<Pedido> {
  monto_cobrado?: number;
  metodo_pago?: MetodoPago | null;
  categoria_ingreso_id?: string | null;
  omitir_whatsapp?: boolean;
  kilos_base?: number | null;
  extras_aplicados?: PedidoExtraAplicado[];
  direccion_entrega?: string | null;
  entrega_lat?: number | null;
  entrega_lng?: number | null;
  guardar_ubicacion_cliente?: boolean;
}

export interface PedidoEvidencia {
  id: string;
  pedido_id: string;
  url: string;
  tipo: 'ingreso' | 'resultado';
  nota?: string;
  created_at?: string;
}

export type PedidoEstadoFilter =
  | 'recibido'
  | 'lavando'
  | 'secando'
  | 'doblando'
  | 'listo'
  | 'entregado'
  | 'cancelado';

export interface PedidosPorEstadoCount {
  recibido: number;
  lavando: number;
  secando: number;
  doblando: number;
  listo: number;
  entregado: number;
  cancelado: number;
}

export interface PedidosResumen {
  total: number;
  en_proceso: number;
  listos: number;
  por_cobrar_count: number;
  por_cobrar_monto: number;
  por_estado: PedidosPorEstadoCount;
}

export interface PedidosPaginadosResponse {
  data: Pedido[];
  count: number;
  resumen: PedidosResumen;
}

export interface PedidosPaginadosQueryParams {
  activo?: boolean;
  q?: string;
  sucursal_id?: string;
  estado?: PedidoEstadoFilter;
  solo_por_cobrar?: boolean;
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
}

export interface MovimientosTotales {
  ingresos: number;
  egresos: number;
  balance: number;
  total_movimientos?: number;
  ingresos_count?: number;
  egresos_count?: number;
}

export interface MovimientosPaginadosResponse {
  data: Movimiento[];
  count: number;
  totales: MovimientosTotales;
}

export interface MovimientosQueryParams {
  desde?: string;
  hasta?: string;
  tipo?: 'ingreso' | 'egreso';
  categoria_id?: string;
  sucursal_id?: string;
  metodo_pago?: string;
  q?: string;
  limit?: number;
  offset?: number;
  pedido_id?: string;
  org_id?: string;
}

export interface ClientStatsSegmentos {
  active_0_15: number;
  risk_16_45: number;
  lost_45plus: number;
}

export interface ClientStatsFrecuencias {
  '7': number;
  '15': number;
  '30': number;
  otros: number;
}

export interface ClientStatsResponse {
  total: number;
  faltan_promo: number;
  con_whatsapp: number;
  frecuencias: ClientStatsFrecuencias;
  segmentos: ClientStatsSegmentos;
}

export interface RepartoSocioConfig {
  id: string;
  nombre: string;
  pct: number;
}

export interface SucursalRepartoConfig {
  sucursal_id: string;
  capital_pct: number;
  socios: RepartoSocioConfig[];
  updated_at: string | null;
  configurado: boolean;
}

export interface SucursalRepartoPayload {
  capital_pct: number;
  socios: RepartoSocioConfig[];
}

export type CategoriaServicio = 'por_kilo' | 'cobijas' | 'calzado' | 'otros';
export type TipoCobroServicio = 'kg' | 'pieza' | 'par';
export type ExpressModoServicio = 'heredar' | 'personalizado' | 'no_aplica';
export type TipoCobroExtra = 'fijo' | 'kg';
export type EtapaLimiteExtra = 'recibido' | 'listo';

export interface ServicioCatalogo {
  id: string;
  org_id: string;
  nombre: string;
  variante: string | null;
  categoria: CategoriaServicio;
  tipo_cobro: TipoCobroServicio;
  precio: number;
  minimo_kg: number | null;
  icono: string;
  orden: number;
  activo: boolean;
  express_modo?: ExpressModoServicio;
  express_cargo?: number | null;
  express_habilitado?: boolean;
  express_extra?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ServicioCreatePayload {
  nombre: string;
  variante?: string | null;
  categoria: CategoriaServicio;
  tipo_cobro: TipoCobroServicio;
  precio: number;
  minimo_kg?: number | null;
  icono?: string;
  orden?: number;
  activo?: boolean;
  express_modo?: ExpressModoServicio;
  express_cargo?: number | null;
}

export type ServicioUpdatePayload = Partial<ServicioCreatePayload>;

export interface SeedServiciosResponse {
  inserted: number;
  skipped: number;
  servicios: ServicioCatalogo[];
}

export interface ExpressReglaCategoria {
  id?: string;
  org_id?: string;
  categoria: CategoriaServicio;
  activo: boolean;
  cargo_extra: number;
  created_at?: string;
  updated_at?: string;
}

export interface ExpressReglaPayload {
  categoria: CategoriaServicio;
  activo: boolean;
  cargo_extra: number;
}

export interface ServicioExtraCatalogo {
  id: string;
  org_id: string;
  nombre: string;
  descripcion: string | null;
  tipo_cobro: TipoCobroExtra;
  precio: number;
  icono: string;
  orden: number;
  activo: boolean;
  disponible_cliente: boolean;
  etapa_limite_cliente?: EtapaLimiteExtra;
  requiere_direccion?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ServicioExtraCreatePayload {
  nombre: string;
  descripcion?: string | null;
  tipo_cobro: TipoCobroExtra;
  precio: number;
  icono?: string;
  orden?: number;
  activo?: boolean;
  disponible_cliente?: boolean;
  etapa_limite_cliente?: EtapaLimiteExtra;
  requiere_direccion?: boolean;
}

export type ServicioExtraUpdatePayload = Partial<ServicioExtraCreatePayload>;

export interface SeedExtrasResponse {
  inserted: number;
  skipped: number;
  extras: ServicioExtraCatalogo[];
}

export interface PedidoExtraAplicado {
  id: string;
  nombre: string;
  tipo_cobro: TipoCobroExtra;
  precio_unitario: number;
  cantidad_kg?: number | null;
  monto: number;
  requiere_direccion?: boolean;
  origen?: 'admin' | 'cliente';
  agregado_at?: string | null;
}

export interface RastreoExtraDisponible {
  id: string;
  nombre: string;
  descripcion: string | null;
  tipo_cobro: TipoCobroExtra;
  precio: number;
  icono: string;
  etapa_limite_cliente?: EtapaLimiteExtra;
  requiere_direccion?: boolean;
  puede_editar?: boolean;
  aplicado: boolean;
  aplicable: boolean;
  monto_calculado: number;
  cantidad_kg: number | null;
  origen: 'admin' | 'cliente' | null;
}

export interface ClienteHistorialMovimiento {
  id: string;
  pedido_id: string;
  tipo: 'ingreso' | 'egreso';
  monto: number;
  fecha: string;
  metodo_pago?: string | null;
  nota?: string | null;
  created_at?: string | null;
  categoria_nombre: string;
}

export interface ClienteHistorialPedido {
  id: string;
  folio: string;
  descripcion: string;
  estado: Pedido['estado'];
  monto_total: number;
  saldo_pendiente: number;
  descuento_aplicado: number;
  promo_canjeada: boolean;
  puntos_generados: boolean;
  monedero_ganado: number;
  monedero_ganado_exacto: boolean;
  fecha_promo_canjeada: string | null;
  fecha_promo_exacta: boolean;
  tope_alcanzado: boolean;
  fecha_entrega_estimada: string | null;
  fecha_entregado: string | null;
  created_at: string;
  updated_at?: string | null;
  sucursal_id?: string | null;
  sucursal_nombre: string;
  total_cobrado: number;
  evidencias: PedidoEvidencia[];
  movimientos: ClienteHistorialMovimiento[];
}

export interface ClienteHistorialResumen {
  total_pedidos: number;
  pedidos_activos: number;
  pedidos_entregados: number;
  pedidos_cancelados: number;
  total_facturado: number;
  total_cobrado: number;
  saldo_pendiente_total: number;
  total_descuentos_gastados: number;
  canjes_realizados: number;
  total_monedero_acumulado: number;
  total_fotos: number;
  monedero_actual: number;
  monedero_max: number;
  contador_servicios: number;
  servicios_en_ciclo: number;
}

export interface ClienteHistorialResponse {
  cliente: Cliente;
  resumen: ClienteHistorialResumen;
  pedidos: ClienteHistorialPedido[];
}

