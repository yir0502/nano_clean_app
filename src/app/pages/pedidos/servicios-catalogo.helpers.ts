import type {
  CategoriaServicio,
  PedidoExtraAplicado,
  ServicioCatalogo,
  ServicioExtraCatalogo,
  TipoCobroServicio,
} from '../../core/models';

export { formatCurrencyMXN } from '../resumen/resumen.helpers';
export type { FormatCurrencyOptions } from '../resumen/resumen.helpers';

export interface ServicioCategoriaMeta {
  key: CategoriaServicio;
  label: string;
  shortLabel: string;
  icon: string;
  defaultTipoCobro: TipoCobroServicio;
  accentClass: string;
}

export const SERVICIO_CATEGORIAS: readonly ServicioCategoriaMeta[] = [
  {
    key: 'por_kilo',
    label: 'Lavado por kilo',
    shortLabel: 'Por kilo',
    icon: 'local_laundry_service',
    defaultTipoCobro: 'kg',
    accentClass: 'cat--kilo',
  },
  {
    key: 'cobijas',
    label: 'Cobijas y edredones',
    shortLabel: 'Cobijas',
    icon: 'bed',
    defaultTipoCobro: 'pieza',
    accentClass: 'cat--cobijas',
  },
  {
    key: 'calzado',
    label: 'Calzado y tenis',
    shortLabel: 'Calzado',
    icon: 'hiking',
    defaultTipoCobro: 'par',
    accentClass: 'cat--calzado',
  },
  {
    key: 'otros',
    label: 'Planchado y otros',
    shortLabel: 'Otros',
    icon: 'checkroom',
    defaultTipoCobro: 'pieza',
    accentClass: 'cat--otros',
  },
];

const SERVICIO_CATEGORIA_MAP = new Map<string, ServicioCategoriaMeta>(
  SERVICIO_CATEGORIAS.map((item) => [item.key, item])
);
const FALLBACK_CATEGORIA_META: ServicioCategoriaMeta = SERVICIO_CATEGORIAS[3];

export function getServicioCategoriaMeta(
  cat: string | null | undefined
): ServicioCategoriaMeta {
  if (!cat || typeof cat !== 'string') {
    return FALLBACK_CATEGORIA_META;
  }
  const normalized = cat.trim().toLowerCase();
  return SERVICIO_CATEGORIA_MAP.get(normalized) ?? FALLBACK_CATEGORIA_META;
}

export const TIPO_COBRO_OPTIONS: readonly {
  value: TipoCobroServicio;
  label: string;
  unitSuffix: string;
}[] = [
  { value: 'kg', label: 'Por kilo', unitSuffix: '/kg' },
  { value: 'pieza', label: 'Por pieza', unitSuffix: '/pza' },
  { value: 'par', label: 'Por par', unitSuffix: '/par' },
];

export function getTipoCobroUnitSuffix(tipo: TipoCobroServicio): string {
  switch (tipo) {
    case 'kg':
      return '/kg';
    case 'par':
      return '/par';
    case 'pieza':
    default:
      return '/pza';
  }
}

export const SERVICIO_ICONOS: readonly { value: string; label: string }[] = [
  { value: 'local_laundry_service', label: 'Lavadora' },
  { value: 'bolt', label: 'Express' },
  { value: 'air', label: 'Secado' },
  { value: 'bed', label: 'Cobija' },
  { value: 'king_bed', label: 'Edredón' },
  { value: 'hiking', label: 'Calzado' },
  { value: 'iron', label: 'Planchado' },
  { value: 'checkroom', label: 'Prenda' },
  { value: 'dry_cleaning', label: 'Tintorería' },
  { value: 'cleaning_services', label: 'Limpieza' },
];

export const VARIANTES_SUGERIDAS: Readonly<Record<CategoriaServicio, readonly string[]>> = {
  por_kilo: ['Normal', 'Express', 'Delicada'],
  cobijas: ['Individual', 'Matrimonial', 'Queen', 'King'],
  calzado: ['Niño', 'Adulto', 'Especial / Gamuza'],
  otros: ['Prenda normal', 'Camisa / Pantalón', 'Juego', 'Pieza'],
};

export interface CobroKiloResult {
  kilosCapturados: number;
  kilosFacturados: number;
  aplicoMinimo: boolean;
  minimoKg: number | null;
  subtotal: number;
}

export function calcularCobroPorKilo(
  kilos: number,
  precioKg: number,
  minimoKg?: number | null
): CobroKiloResult {
  const safeMinimo =
    typeof minimoKg === 'number' && Number.isFinite(minimoKg) && minimoKg > 0
      ? minimoKg
      : null;

  if (
    !Number.isFinite(kilos) ||
    !Number.isFinite(precioKg) ||
    kilos <= 0 ||
    precioKg < 0
  ) {
    return {
      kilosCapturados: 0,
      kilosFacturados: 0,
      aplicoMinimo: false,
      minimoKg: safeMinimo,
      subtotal: 0,
    };
  }

  if (safeMinimo !== null && kilos < safeMinimo) {
    const subtotal = Math.round(safeMinimo * precioKg * 100) / 100;
    return {
      kilosCapturados: kilos,
      kilosFacturados: safeMinimo,
      aplicoMinimo: true,
      minimoKg: safeMinimo,
      subtotal,
    };
  }

  const subtotal = Math.round(kilos * precioKg * 100) / 100;
  return {
    kilosCapturados: kilos,
    kilosFacturados: kilos,
    aplicoMinimo: false,
    minimoKg: safeMinimo,
    subtotal,
  };
}

export interface ServicioGrupo {
  key: string;
  nombre: string;
  categoria: CategoriaServicio;
  icono: string;
  tipoCobro: TipoCobroServicio;
  minPrecio: number;
  maxPrecio: number;
  tieneVariantes: boolean;
  servicios: ServicioCatalogo[];
}

export function agruparServiciosPorNombre(
  servicios: readonly ServicioCatalogo[]
): ServicioGrupo[] {
  const ordenados = [...servicios].sort((a, b) => {
    const ordenA = Number.isFinite(a.orden) ? a.orden : 0;
    const ordenB = Number.isFinite(b.orden) ? b.orden : 0;
    if (ordenA !== ordenB) {
      return ordenA - ordenB;
    }
    return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es', { sensitivity: 'base' });
  });

  const gruposMap = new Map<string, ServicioGrupo>();

  for (const servicio of ordenados) {
    const nombreLimpio = (servicio.nombre ?? '').trim();
    const key = nombreLimpio ? nombreLimpio.toLowerCase() : servicio.id;
    const precio = Number.isFinite(Number(servicio.precio)) ? Number(servicio.precio) : 0;
    const existente = gruposMap.get(key);

    if (!existente) {
      const icono = (servicio.icono ?? '').trim() || getServicioCategoriaMeta(servicio.categoria).icon;
      const tieneVariante = Boolean((servicio.variante ?? '').trim());
      gruposMap.set(key, {
        key,
        nombre: nombreLimpio,
        categoria: servicio.categoria,
        icono,
        tipoCobro: servicio.tipo_cobro,
        minPrecio: precio,
        maxPrecio: precio,
        tieneVariantes: tieneVariante,
        servicios: [servicio],
      });
      continue;
    }

    existente.servicios.push(servicio);
    existente.minPrecio = Math.min(existente.minPrecio, precio);
    existente.maxPrecio = Math.max(existente.maxPrecio, precio);
    existente.tieneVariantes = true;
  }

  return Array.from(gruposMap.values());
}

export function formatServicioNombreCompleto(
  servicio: Pick<ServicioCatalogo, 'nombre' | 'variante'>
): string {
  const nombre = (servicio.nombre ?? '').trim();
  const variante = (servicio.variante ?? '').trim();
  if (!variante) {
    return nombre;
  }
  return nombre ? `${nombre} (${variante})` : variante;
}

export interface ServicioSeleccionadoItem {
  key: string;
  servicioId: string;
  nombre: string;
  variante: string | null;
  tipoCobro: TipoCobroServicio;
  precioUnitario: number;
  minimoKg: number | null;
  cantidad: number;
  subtotal: number;
  aplicoMinimo: boolean;
  esExpress?: boolean;
  cargoExpress?: number;
  precioBase?: number;
  permiteExpress?: boolean;
  expressExtraDisponible?: number;
}

function formatCantidadNumero(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return String(Math.round(value * 100) / 100);
}

export function formatServicioItemDescripcion(item: ServicioSeleccionadoItem): string {
  const nombreCompleto = formatServicioNombreCompleto(item);
  const sufijoExpress = item.esExpress ? ' + Express' : '';
  const qty = formatCantidadNumero(item.cantidad);

  switch (item.tipoCobro) {
    case 'kg': {
      const base = `${qty} kg ${nombreCompleto}${sufijoExpress}`.trim();
      if (item.aplicoMinimo && item.minimoKg !== null && item.minimoKg > 0) {
        return `${base} (mín. ${formatCantidadNumero(item.minimoKg)} kg)`;
      }
      return base;
    }
    case 'par':
      return item.cantidad === 1
        ? `1 par ${nombreCompleto}${sufijoExpress}`.trim()
        : `${qty} pares ${nombreCompleto}${sufijoExpress}`.trim();
    case 'pieza':
    default:
      return item.cantidad === 1
        ? `${nombreCompleto}${sufijoExpress}`.trim()
        : `${qty}x ${nombreCompleto}${sufijoExpress}`.trim();
  }
}

export function extraerKilosDeTexto(descripcion: string | null | undefined): number {
  if (typeof descripcion !== 'string' || !descripcion.trim()) {
    return 0;
  }
  const segmentos = descripcion
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('+'));

  let total = 0;
  for (const seg of segmentos) {
    const limpio = seg.replace(/\(\s*m[ií]n\.?[^)]*\)/gi, '');
    const re = /(\d+(?:\.\d+)?)\s*k(?:g|ilos?|gs)\b/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(limpio)) !== null) {
      const val = Number(match[1]);
      if (Number.isFinite(val) && val > 0) {
        total += val;
      }
    }
  }
  return Math.round(total * 100) / 100;
}

export function calcularExtraPedido(
  extra: Pick<ServicioExtraCatalogo, 'tipo_cobro' | 'precio'>,
  kilosBase: number
): { aplicable: boolean; monto: number; cantidadKg: number | null } {
  const precio = Math.max(0, Number(extra.precio) || 0);
  if (extra.tipo_cobro === 'kg') {
    const safeKg = Number.isFinite(kilosBase) && kilosBase > 0 ? Math.round(kilosBase * 100) / 100 : 0;
    if (safeKg <= 0) {
      return { aplicable: false, monto: 0, cantidadKg: null };
    }
    return {
      aplicable: true,
      monto: Math.round(precio * safeKg * 100) / 100,
      cantidadKg: safeKg,
    };
  }
  return {
    aplicable: true,
    monto: Math.round(precio * 100) / 100,
    cantidadKg: null,
  };
}

export function formatExtraEtiqueta(
  extra: Pick<PedidoExtraAplicado, 'nombre' | 'tipo_cobro' | 'cantidad_kg'>
): string {
  const nombre = (extra.nombre ?? '').trim();
  if (extra.tipo_cobro === 'kg' && extra.cantidad_kg && extra.cantidad_kg > 0) {
    return `+ ${nombre} (${formatCantidadNumero(extra.cantidad_kg)} kg)`;
  }
  return `+ ${nombre}`;
}

export function reconciliarDescripcionConExtras(
  descripcionActual: string | null | undefined,
  extrasActuales: readonly PedidoExtraAplicado[],
  extrasNuevos: readonly PedidoExtraAplicado[]
): string {
  const texto = typeof descripcionActual === 'string' ? descripcionActual.trim() : '';
  const nombresARemover = new Set<string>(
    [...extrasActuales, ...extrasNuevos]
      .map((e) => (e.nombre ?? '').trim().toLowerCase())
      .filter(Boolean)
  );

  const esExtraSegmento = (segmento: string): boolean => {
    const limpio = segmento.trim();
    if (!limpio.startsWith('+')) return false;
    const sinMas = limpio.replace(/^\+\s*/, '');
    const base = sinMas.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
    return nombresARemover.has(base);
  };

  if (texto.includes('\n')) {
    const lineas = texto
      .split(/\r?\n/)
      .map((linea) =>
        linea
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p.length > 0 && !esExtraSegmento(p))
          .join(', ')
      )
      .filter((linea) => linea.length > 0);
    for (const extra of extrasNuevos) {
      lineas.push(formatExtraEtiqueta(extra));
    }
    return lineas.join('\n');
  }

  const partes = texto
    ? texto
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p.length > 0 && !esExtraSegmento(p))
    : [];

  for (const extra of extrasNuevos) {
    partes.push(formatExtraEtiqueta(extra));
  }

  return partes.join(', ');
}

export function buildResumenDescripcionItems(
  items: readonly ServicioSeleccionadoItem[]
): string {
  return items
    .map((item) => formatServicioItemDescripcion(item).trim())
    .filter((segment) => segment.length > 0)
    .join(', ');
}

export function sincronizarDescripcionConItems(
  descripcionActual: string,
  resumenAnterior: string,
  resumenNuevo: string
): string {
  const actual = (descripcionActual ?? '').trim();
  const anterior = (resumenAnterior ?? '').trim();
  const nuevo = (resumenNuevo ?? '').trim();

  if (!actual) {
    return nuevo;
  }

  if (anterior && actual.includes(anterior)) {
    const index = actual.indexOf(anterior);
    const beforeRaw = actual.slice(0, index);
    const afterRaw = actual.slice(index + anterior.length);

    if (nuevo) {
      return `${beforeRaw}${nuevo}${afterRaw}`.trim();
    }

    const hadComma = /,\s*$/.test(beforeRaw) || /^\s*,/.test(afterRaw);
    const beforeClean = beforeRaw.replace(/[\s,]+$/, '');
    const afterClean = afterRaw.replace(/^[\s,]+/, '');

    if (beforeClean && afterClean) {
      return hadComma ? `${beforeClean}, ${afterClean}` : `${beforeClean} ${afterClean}`;
    }
    return beforeClean || afterClean;
  }

  if (!nuevo) {
    return actual;
  }

  const base = actual.replace(/[\s,]+$/, '');
  if (!base) {
    return nuevo;
  }
  return `${base}, ${nuevo}`;
}
