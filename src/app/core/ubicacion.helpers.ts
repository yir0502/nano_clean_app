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
