export interface CoordenadasGps {
  lat: number;
  lng: number;
  precisionMetros?: number | null;
}

export interface UbicacionDestino {
  direccion?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export function normalizarCoordenada(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const r = Math.round(num * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

export function coordenadasValidas(lat: unknown, lng: unknown): boolean {
  const nLat = normalizarCoordenada(lat);
  const nLng = normalizarCoordenada(lng);
  if (nLat === null || nLng === null) return false;
  return nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
}

export function tieneUbicacion(dest: UbicacionDestino | null | undefined): boolean {
  if (!dest) return false;
  if (coordenadasValidas(dest.lat, dest.lng)) return true;
  return typeof dest.direccion === 'string' && dest.direccion.trim().length > 0;
}

export function formatearCoordenadas(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export interface DistanciaMotoLocal {
  distancia_km: number;
  distancia_metros: number;
  tiempo_moto_min: number;
  tipo: 'estimada';
}

export function formatearDistancia(metros: number): string {
  if (!Number.isFinite(metros) || metros < 0) return '0 m';
  if (metros < 1000) return `${Math.round(metros)} m`;
  return `${(metros / 1000).toFixed(1)} km`;
}

export function calcularDistanciaMotoLocal(
  oLat: number,
  oLng: number,
  dLat: number,
  dLng: number
): DistanciaMotoLocal {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLatR = toRad(dLat - oLat);
  const dLngR = toRad(dLng - oLng);
  const a =
    Math.sin(dLatR / 2) ** 2 +
    Math.cos(toRad(oLat)) * Math.cos(toRad(dLat)) * Math.sin(dLngR / 2) ** 2;
  const rectaKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanciaKm = Math.round(rectaKm * 1.32 * 100) / 100;
  const distanciaMetros = Math.round(distanciaKm * 1000);
  const tiempoMotoMin =
    distanciaMetros < 80 ? 1 : Math.max(2, Math.round((distanciaKm / 26) * 60));
  return {
    distancia_km: distanciaKm,
    distancia_metros: distanciaMetros,
    tiempo_moto_min: tiempoMotoMin,
    tipo: 'estimada',
  };
}

function aParValido(latStr: string, lngStr: string): { lat: number; lng: number } | null {
  const lat = normalizarCoordenada(latStr);
  const lng = normalizarCoordenada(lngStr);
  if (lat === null || lng === null || !coordenadasValidas(lat, lng)) return null;
  return { lat, lng };
}

/**
 * Extrae latitud/longitud desde texto plano ("lat, lng"), URIs "geo:lat,lng"
 * o enlaces de Google Maps (@lat,lng, ?q=lat,lng, !3dlat!4dlng, ll=lat,lng, destination=lat,lng).
 */
export function parsearCoordenadasDesdeTexto(texto: string | null | undefined): { lat: number; lng: number } | null {
  if (!texto) return null;
  let limpio = texto.trim();
  if (!limpio) return null;

  try {
    limpio = decodeURIComponent(limpio);
  } catch {
    // Mantener cadena original si contiene '%' mal formado
  }

  // !3dlat!4dlng (Google Maps Place pin exacto)
  const pin3d4d = limpio.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (pin3d4d) {
    const p = aParValido(pin3d4d[1], pin3d4d[2]);
    if (p) return p;
  }

  // ?q=lat,lng | &query=lat,lng | &ll=lat,lng | &destination=lat,lng
  const queryParam = limpio.match(/[?&](?:q|query|ll|destination)=(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (queryParam) {
    const p = aParValido(queryParam[1], queryParam[2]);
    if (p) return p;
  }

  // @lat,lng
  const atMatch = limpio.match(/@(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (atMatch) {
    const p = aParValido(atMatch[1], atMatch[2]);
    if (p) return p;
  }

  // geo:lat,lng
  const geoMatch = limpio.match(/^geo:(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (geoMatch) {
    const p = aParValido(geoMatch[1], geoMatch[2]);
    if (p) return p;
  }

  // "lat, lng" plano
  const plainMatch = limpio.match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (plainMatch) {
    const p = aParValido(plainMatch[1], plainMatch[2]);
    if (p) return p;
  }

  return null;
}

const STREET_TYPE_WORDS = new Set([
  'calle',
  'av',
  'avenida',
  'priv',
  'privada',
  'blvd',
  'boulevard',
  'cerrada',
  'andador',
  'callejon',
  'prol',
  'prolongacion',
  'manzana',
  'mz',
  'lote',
  'lt',
  'km',
  'cp',
  'no',
  'num',
]);

const NON_LOCATION_WORDS = new Set([
  'norte',
  'sur',
  'este',
  'oeste',
  'oriente',
  'poniente',
  'ote',
  'pte',
  'de',
  'del',
  'la',
  'las',
  'los',
  'el',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]);

function normalizarTextoGeo(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function limpiarPrefijoNumero(numeroRaw: string | null | undefined): string {
  const limpio = String(numeroRaw ?? '').trim();
  if (!limpio) return '';
  if (/^(?:s\s*\/\s*n|sin\s+n[uú]mero)$/i.test(limpio)) return 'S/N';
  return limpio.replace(/^(?:#|no\.?|n[uú]m\.?|n°)\s*/i, '').trim();
}

function parecePrefijoSoloVia(prefijo: string): boolean {
  const tokens = normalizarTextoGeo(prefijo).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  if (tokens.length === 1 && STREET_TYPE_WORDS.has(tokens[0])) return true;
  const ultimo = tokens[tokens.length - 1];
  if (ultimo === 'cp' || ultimo === 'km') return true;
  return false;
}

function numeroYaEnReferencia(
  numero: string,
  calleParte: string,
  calleReferencia?: string | null
): boolean {
  if (!calleReferencia) return false;
  const digitosBase = (numero.match(/^\d+/) || [''])[0];
  if (!digitosBase) return false;
  const refNorm = normalizarTextoGeo(calleReferencia);
  const reRef = new RegExp(`(?<!\\d)${digitosBase}(?!\\d)`);
  if (!reRef.test(refNorm)) return false;
  const reParte = new RegExp(`(?<!\\d)${digitosBase}(?!\\d)`, 'g');
  const ocurrencias = (calleParte.match(reParte) || []).length;
  return ocurrencias <= 1;
}

export function extraerNumeroDomicilio(
  texto: string | null | undefined,
  calleReferencia?: string | null,
  subtitulo?: string | null
): { numero: string; sinNumero: string } | null {
  const raw = String(texto ?? '').trim();
  if (!raw || parsearCoordenadasDesdeTexto(raw)) return null;

  const comaIdx = raw.indexOf(',');
  const calleParte = (comaIdx >= 0 ? raw.slice(0, comaIdx) : raw).trim();
  const restoComas = comaIdx >= 0 ? raw.slice(comaIdx) : '';
  if (!calleParte) return null;

  // Regla 1: marcador explícito (#, No., Núm., Num., N°)
  const reExplicito =
    /(?:^|\s)((?:#|no\.?|n[uú]m\.?|n°)\s*(\d{1,5}[a-z]?(?:-[\da-z]+)?(?:\s+(?:bis|(?:int\.?|interior|depto\.?|dpto\.?|local|loc\.?|piso|lt\.?|lote)\s*[\da-z-]+))?))(?=$|\s|,)/i;
  const mExp = calleParte.match(reExplicito);
  if (mExp && mExp.index !== undefined) {
    const antes = calleParte.slice(0, mExp.index).trim();
    const antesNorm = normalizarTextoGeo(antes);
    if (!/\b(?:cp|km)$/.test(antesNorm)) {
      const numero = limpiarPrefijoNumero(mExp[2]);
      if (numero && !numeroYaEnReferencia(numero, calleParte, calleReferencia)) {
        const despues = calleParte.slice(mExp.index + mExp[0].length).trim();
        const sinCalle = [antes, despues].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        return { numero, sinNumero: `${sinCalle}${restoComas}`.trim() };
      }
      return null;
    }
  }

  // Regla 2: S/N o sin número
  const reSN = /(?:^|\s)(s\s*\/\s*n|sin\s+n[uú]mero)(?=$|\s|,)/i;
  const mSn = calleParte.match(reSN);
  if (mSn && mSn.index !== undefined) {
    const antes = calleParte.slice(0, mSn.index).trim();
    const despues = calleParte.slice(mSn.index + mSn[0].length).trim();
    const sinCalle = [antes, despues].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    return { numero: 'S/N', sinNumero: `${sinCalle}${restoComas}`.trim() };
  }

  // Regla 3: número al final de calleParte o antes de col./barrio/fracc./cp/subtítulo
  const reFinal =
    /^(.+?)\s+(\d{1,5}[a-z]?(?:-[\da-z]+)?(?:\s+(?:bis|(?:int\.?|interior|depto\.?|dpto\.?|local|loc\.?|piso|lt\.?|lote)\s*[\da-z-]+))?)$/i;
  const mFinal = calleParte.match(reFinal);
  if (mFinal) {
    const antes = mFinal[1].trim();
    const numero = limpiarPrefijoNumero(mFinal[2]);
    if (!parecePrefijoSoloVia(antes) && !numeroYaEnReferencia(numero, calleParte, calleReferencia)) {
      return { numero, sinNumero: `${antes}${restoComas}`.trim() };
    }
  }

  const reIntermedio =
    /^(.+?)\s+(\d{1,5}[a-z]?(?:-[\da-z]+)?(?:\s+(?:bis|(?:int\.?|interior|depto\.?|dpto\.?|local|loc\.?|piso|lt\.?|lote)\s*[\da-z-]+))?)\s+(.+)$/i;
  const mInter = calleParte.match(reIntermedio);
  if (mInter) {
    const antes = mInter[1].trim();
    const numero = limpiarPrefijoNumero(mInter[2]);
    const despues = mInter[3].trim();
    const primeraDespues = normalizarTextoGeo(despues.split(/\s+/)[0] || '');
    const esColoniaOCp = /^(?:col|colonia|barrio|fracc|fraccionamiento|cp)$/.test(primeraDespues);
    let esDeSubtitulo = false;
    if (!esColoniaOCp && subtitulo && primeraDespues.length >= 3 && !NON_LOCATION_WORDS.has(primeraDespues)) {
      const subTokens = new Set(normalizarTextoGeo(subtitulo).split(/[\s,]+/).filter(Boolean));
      esDeSubtitulo = subTokens.has(primeraDespues);
    }
    if (
      (esColoniaOCp || esDeSubtitulo) &&
      !parecePrefijoSoloVia(antes) &&
      !numeroYaEnReferencia(numero, calleParte, calleReferencia)
    ) {
      return { numero, sinNumero: `${antes} ${despues}${restoComas}`.trim() };
    }
  }

  return null;
}

export function aplicarNumeroADireccion(
  direccion: string,
  numeroRaw: string | null | undefined
): string {
  const dir = String(direccion ?? '').trim();
  const num = limpiarPrefijoNumero(numeroRaw);
  if (!dir || !num) return dir.slice(0, 240);

  const comaIdx = dir.indexOf(',');
  const calleParte = (comaIdx >= 0 ? dir.slice(0, comaIdx) : dir).trim();
  const restoComas = comaIdx >= 0 ? dir.slice(comaIdx) : '';
  if (!calleParte) return dir.slice(0, 240);

  const calleNorm = normalizarTextoGeo(calleParte).replace(/#\s*/g, '').replace(/\bno\s+/g, '');
  const numNorm = normalizarTextoGeo(num).replace(/#\s*/g, '').replace(/\bno\s+/g, '');
  const esc = numNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reExiste = new RegExp(`(?:^|\\s)${esc}(?:$|\\s)`);
  if (reExiste.test(calleNorm)) {
    return dir.slice(0, 240);
  }
  return `${calleParte} ${num}${restoComas}`.trim().slice(0, 240);
}

export function reemplazarNumeroEnDireccion(
  direccion: string,
  numeroAnterior: string | null | undefined,
  numeroNuevo: string | null | undefined
): string {
  const dir = String(direccion ?? '').trim();
  if (!dir) return '';
  const comaIdx = dir.indexOf(',');
  let calleParte = (comaIdx >= 0 ? dir.slice(0, comaIdx) : dir).trim();
  const restoComas = comaIdx >= 0 ? dir.slice(comaIdx) : '';

  const prevClean = limpiarPrefijoNumero(numeroAnterior);
  const nextClean = limpiarPrefijoNumero(numeroNuevo);

  if (prevClean) {
    if (prevClean === 'S/N') {
      calleParte = calleParte.replace(/\s+(?:s\s*\/\s*n|sin\s+n[uú]mero)$/i, '').trim();
    } else {
      const esc = prevClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rePrev = new RegExp(`\\s+(?:(?:#|no\\.?|n[uú]m\\.?|n°)\\s*)?${esc}$`, 'i');
      if (rePrev.test(calleParte)) {
        calleParte = calleParte.replace(rePrev, '').trim();
      } else {
        const rePrevMid = new RegExp(
          `(?:^|\\s)(?:(?:#|no\\.?|n[uú]m\\.?|n°)\\s*)?${esc}(?=\\s|$)`,
          'i'
        );
        if (rePrevMid.test(calleParte)) {
          calleParte = calleParte.replace(rePrevMid, ' ').replace(/\s+/g, ' ').trim();
        }
      }
    }
  }

  const base = `${calleParte}${restoComas}`.trim();
  return (nextClean ? aplicarNumeroADireccion(base, nextClean) : base).trim().slice(0, 240);
}

function normalizarNombreCalle(dir: string | null | undefined): string {
  const raw = String(dir ?? '').trim();
  if (!raw) return '';
  const comaIdx = raw.indexOf(',');
  const calleParte = (comaIdx >= 0 ? raw.slice(0, comaIdx) : raw).trim();
  const det = extraerNumeroDomicilio(calleParte);
  const sinNum = (det ? det.sinNumero : calleParte).trim();
  const norm = normalizarTextoGeo(sinNum)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return norm
    .replace(
      /^(?:(?:calle|av|avenida|prolongacion|prol|blvd|boulevard|privada|priv|cerrada|callejon|andador)\s+)+/,
      ''
    )
    .trim();
}

export function mismaCalleDireccion(
  dirA: string | null | undefined,
  dirB: string | null | undefined
): boolean {
  const a = normalizarNombreCalle(dirA);
  const b = normalizarNombreCalle(dirB);
  if (!a || !b) return false;
  return a === b;
}

function resolverQueryDestino(dest: UbicacionDestino): { query: string; conCoords: boolean } | null {
  if (coordenadasValidas(dest.lat, dest.lng)) {
    const lat = normalizarCoordenada(dest.lat)!;
    const lng = normalizarCoordenada(dest.lng)!;
    return { query: `${lat},${lng}`, conCoords: true };
  }
  const dir = (dest.direccion || '').trim();
  if (dir) {
    const parsed = parsearCoordenadasDesdeTexto(dir);
    if (parsed) {
      return { query: `${parsed.lat},${parsed.lng}`, conCoords: true };
    }
    return { query: dir, conCoords: false };
  }
  return null;
}

export function construirUrlGoogleMapsPin(dest: UbicacionDestino): string | null {
  const q = resolverQueryDestino(dest);
  if (!q) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.query)}`;
}

export function construirUrlGoogleMapsRuta(dest: UbicacionDestino): string | null {
  const q = resolverQueryDestino(dest);
  if (!q) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q.query)}&travelmode=driving`;
}

export function construirUrlMapaEmbedGoogle(dest: UbicacionDestino): string | null {
  const q = resolverQueryDestino(dest);
  if (!q) return null;
  const zoom = q.conCoords ? 17 : 16;
  return `https://maps.google.com/maps?q=${encodeURIComponent(q.query)}&hl=es&z=${zoom}&output=embed`;
}

export function construirUrlMapaEmbedOsm(lat: number, lng: number): string | null {
  if (!coordenadasValidas(lat, lng)) return null;
  const nLat = normalizarCoordenada(lat)!;
  const nLng = normalizarCoordenada(lng)!;
  const delta = 0.0025;
  const minLng = Math.max(-180, nLng - delta).toFixed(6);
  const minLat = Math.max(-90, nLat - delta).toFixed(6);
  const maxLng = Math.min(180, nLng + delta).toFixed(6);
  const maxLat = Math.min(90, nLat + delta).toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng}%2C${minLat}%2C${maxLng}%2C${maxLat}&layer=mapnik&marker=${nLat}%2C${nLng}`;
}

export function obtenerUbicacionDispositivo(timeoutMs = 15000): Promise<CoordenadasGps> {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      reject(new Error('El GPS del dispositivo requiere conexión segura (HTTPS).'));
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Este navegador o dispositivo no soporta geolocalización GPS.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = normalizarCoordenada(pos.coords.latitude);
        const lng = normalizarCoordenada(pos.coords.longitude);
        if (lat === null || lng === null || !coordenadasValidas(lat, lng)) {
          reject(new Error('No se obtuvieron coordenadas válidas del dispositivo.'));
          return;
        }
        const acc = Number(pos.coords.accuracy);
        resolve({
          lat,
          lng,
          precisionMetros: Number.isFinite(acc) && acc >= 0 ? Math.round(acc) : null,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Permiso de ubicación denegado. Actívalo en los ajustes del navegador.'));
          return;
        }
        if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error('No se pudo detectar tu ubicación. Verifica que el GPS esté encendido.'));
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(new Error('La búsqueda de GPS tardó demasiado. Intenta al aire libre o de nuevo.'));
          return;
        }
        reject(new Error('Error al obtener la ubicación del dispositivo.'));
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      }
    );
  });
}
