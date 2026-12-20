import {
  calcularDistanciaMotoLocal,
  construirUrlGoogleMapsPin,
  construirUrlGoogleMapsRuta,
  construirUrlMapaEmbedGoogle,
  construirUrlMapaEmbedOsm,
  coordenadasValidas,
  formatearCoordenadas,
  formatearDistancia,
  normalizarCoordenada,
  parsearCoordenadasDesdeTexto,
  tieneUbicacion,
} from './ubicacion.helpers';

describe('ubicacion.helpers', () => {
  it('normaliza y valida rangos de coordenadas GPS', () => {
    expect(normalizarCoordenada(17.55123456)).toBe(17.551235);
    expect(normalizarCoordenada(-0)).toBe(0);
    expect(normalizarCoordenada('')).toBeNull();
    expect(normalizarCoordenada(null)).toBeNull();
    expect(normalizarCoordenada(false)).toBeNull();

    expect(coordenadasValidas(17.55, -99.5)).toBeTrue();
    expect(coordenadasValidas(91, -99.5)).toBeFalse();
    expect(coordenadasValidas(17.55, -181)).toBeFalse();
    expect(coordenadasValidas(null, -99.5)).toBeFalse();
    expect(formatearCoordenadas(17.5512, -99.5)).toBe('17.551200, -99.500000');
  });

  it('detecta coordenadas desde texto plano, geo URI y enlaces de Google Maps', () => {
    expect(parsearCoordenadasDesdeTexto('17.551234, -99.501234')).toEqual({ lat: 17.551234, lng: -99.501234 });
    expect(parsearCoordenadasDesdeTexto('geo:19.432608,-99.133209?z=17')).toEqual({ lat: 19.432608, lng: -99.133209 });
    expect(
      parsearCoordenadasDesdeTexto('https://www.google.com/maps/place/Nano/@17.5512,-99.5012,17z/data=!3m1!4b1!3d17.552345!4d-99.503456')
    ).toEqual({ lat: 17.552345, lng: -99.503456 });
    expect(parsearCoordenadasDesdeTexto('https://maps.google.com/?q=17.55,-99.50')).toEqual({ lat: 17.55, lng: -99.5 });
    expect(parsearCoordenadasDesdeTexto('https://www.google.com/maps/@17.56,-99.51,16z')).toEqual({ lat: 17.56, lng: -99.51 });
    expect(parsearCoordenadasDesdeTexto('https://www.google.com/maps/dir/?api=1&destination=17.57,-99.52')).toEqual({
      lat: 17.57,
      lng: -99.52,
    });
    expect(parsearCoordenadasDesdeTexto('https://maps.google.com/?ll=17.58,-99.53')).toEqual({ lat: 17.58, lng: -99.53 });
    expect(parsearCoordenadasDesdeTexto('Av. Reforma 123, Col. Centro')).toBeNull();
    expect(parsearCoordenadasDesdeTexto('200, -99.5')).toBeNull();
  });

  it('construye enlaces gratuitos de Google Maps y OpenStreetMap embed', () => {
    expect(tieneUbicacion({ direccion: '   ', lat: null, lng: null })).toBeFalse();
    expect(tieneUbicacion({ direccion: 'Calle 1' })).toBeTrue();
    expect(tieneUbicacion({ lat: 17.55, lng: -99.5 })).toBeTrue();

    expect(construirUrlGoogleMapsPin({ lat: 17.55, lng: -99.5 })).toBe(
      'https://www.google.com/maps/search/?api=1&query=17.55%2C-99.5'
    );
    expect(construirUrlGoogleMapsRuta({ direccion: 'Calle 1 #23, Centro' })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Calle%201%20%2323%2C%20Centro&travelmode=driving'
    );
    expect(construirUrlMapaEmbedGoogle({ lat: 17.55, lng: -99.5 })).toBe(
      'https://maps.google.com/maps?q=17.55%2C-99.5&hl=es&z=17&output=embed'
    );
    expect(construirUrlMapaEmbedGoogle({ direccion: 'Av. Juárez 10' })).toBe(
      'https://maps.google.com/maps?q=Av.%20Ju%C3%A1rez%2010&hl=es&z=16&output=embed'
    );

    const osmUrl = construirUrlMapaEmbedOsm(17.55, -99.5);
    expect(osmUrl).toContain('openstreetmap.org/export/embed.html?');
    expect(osmUrl).toContain('marker=17.55%2C-99.5');
    expect(construirUrlMapaEmbedOsm(95, -99.5)).toBeNull();
  });

  it('calcula distancia estimada en moto y formatea metros/kilometros', () => {
    expect(formatearDistancia(650)).toBe('650 m');
    expect(formatearDistancia(2450)).toBe('2.5 km');
    const local = calcularDistanciaMotoLocal(17.595, -99.175, 17.61, -99.19);
    expect(local.tipo).toBe('estimada');
    expect(local.distancia_km).toBeGreaterThan(2);
    expect(local.tiempo_moto_min).toBeGreaterThanOrEqual(4);
  });
});
