import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import {
  Categoria,
  CategoriaServicio,
  Cliente,
  ClienteHistorialResponse,
  ClientStatsResponse,
  DireccionSugerencia,
  DistanciaMotoInfo,
  ExpressReglaCategoria,
  ExpressReglaPayload,
  Movimiento,
  MovimientosQueryParams,
  PaginatedResponse,
  Pedido,
  PedidoCreatePayload,
  PedidoEvidencia,
  PedidosPaginadosQueryParams,
  PedidosPaginadosResponse,
  PedidoUpdatePayload,
  SeedExtrasResponse,
  SeedServiciosResponse,
  ServicioCatalogo,
  ServicioCreatePayload,
  ServicioExtraCatalogo,
  ServicioExtraCreatePayload,
  ServicioExtraUpdatePayload,
  ServicioUpdatePayload,
  Sucursal,
  SucursalRepartoConfig,
  SucursalRepartoPayload,
  TipoCobroServicio,
} from './models';
import { AuthService } from './auth.service';
import { ENV } from './env';

export interface ClientesQueryParams {
  q?: string;
  limit?: number;
  offset?: number;
  filter?: string;
  org_id?: string;
}

export interface CategoriaCreatePayload {
  nombre: string;
  tipo: 'ingreso' | 'egreso';
  activo?: boolean;
  org_id?: string | null;
}

export interface SucursalCreatePayload {
  nombre: string;
  direccion?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  activo?: boolean;
  org_id?: string | null;
}

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private snack = inject(MatSnackBar);

  private base = ENV.API_URL || 'http://localhost:3001';

  private cacheCategorias = new Map<string, Categoria[]>();
  private cacheSucursales = new Map<string, Sucursal[]>();
  private cacheServicios = new Map<string, ServicioCatalogo[]>();
  private cacheServiciosExtras = new Map<string, ServicioExtraCatalogo[]>();
  private cacheUbicacionBase = new Map<string, { lat: number; lng: number } | null>();

  private toHttpParams(params?: Record<string, unknown>): HttpParams {
    let httpParams = new HttpParams();
    if (!params) return httpParams;

    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' && (v.trim() === '' || v === 'undefined' || v === 'null')) continue;
      httpParams = httpParams.set(k, String(v));
    }
    return httpParams;
  }

  private extractErrorMessage(error: unknown): string {
    if (error && typeof error === 'object') {
      if ('error' in error && error.error && typeof error.error === 'object' && 'error' in error.error) {
        const serverMsg = error.error.error;
        if (typeof serverMsg === 'string' && serverMsg) {
          return serverMsg;
        }
      }
      if ('message' in error && typeof error.message === 'string' && error.message) {
        return error.message;
      }
    }
    return 'Error del servidor';
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options?: { body?: unknown; params?: Record<string, unknown>; silentError?: boolean }
  ): Promise<T> {
    const url = path.startsWith('/') ? `${this.base}${path}` : `${this.base}/${path}`;

    const params: Record<string, unknown> = { ...(options?.params ?? {}) };
    if (!params['org_id'] && this.auth.orgId) {
      params['org_id'] = this.auth.orgId;
    }

    const obs$ = this.http.request<T>(method, url, {
      body: options?.body,
      params: this.toHttpParams(params),
    });

    try {
      return await firstValueFrom(obs$);
    } catch (error: unknown) {
      const msg = this.extractErrorMessage(error);
      if (!options?.silentError) {
        this.snack.open(msg, 'Cerrar', {
          duration: 4000,
          horizontalPosition: 'right',
          verticalPosition: 'bottom',
        });
      }
      throw new Error(msg);
    }
  }

  get<T>(
    path: string,
    params?: Record<string, unknown>,
    options?: { silentError?: boolean }
  ): Promise<T> {
    return this.request<T>('GET', path, { params, silentError: options?.silentError });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', path, { body });
  }

  put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', path, { body });
  }

  deleteGeneric<T>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }

  listMovimientos(params?: MovimientosQueryParams): Promise<Movimiento[]> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId, ...params };
    return this.get<Movimiento[]>('/movimientos', p);
  }

  getMovimiento(id: string): Promise<Movimiento> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    return this.get<Movimiento>(`/movimientos/${id}`, p);
  }

  createMovimiento(payload: Partial<Movimiento>): Promise<Movimiento> {
    return this.post<Movimiento>('/movimientos', payload);
  }

  updateMovimiento(id: string, patch: Partial<Movimiento>): Promise<Movimiento> {
    return this.put<Movimiento>(`/movimientos/${id}`, patch);
  }

  deleteMovimiento(id: string): Promise<{ ok: boolean }> {
    return this.deleteGeneric<{ ok: boolean }>(`/movimientos/${id}`);
  }

  async listCategorias(tipo?: 'ingreso' | 'egreso'): Promise<Categoria[]> {
    const cacheKey = tipo || 'todas';
    if (this.cacheCategorias.has(cacheKey)) return this.cacheCategorias.get(cacheKey)!;

    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    if (tipo) p['tipo'] = tipo;
    const res = await this.get<Categoria[]>('/categorias', p);

    this.cacheCategorias.set(cacheKey, res);
    return res;
  }

  createCategoria(payload: CategoriaCreatePayload): Promise<Categoria> {
    this.cacheCategorias.clear();
    return this.post<Categoria>('/categorias', payload);
  }

  deleteCategoria(id: string): Promise<{ ok: boolean }> {
    this.cacheCategorias.clear();
    return this.deleteGeneric<{ ok: boolean }>(`/categorias/${id}`);
  }

  async listSucursales(params?: { activo?: number }): Promise<Sucursal[]> {
    const cacheKey = JSON.stringify(params || {});
    if (this.cacheSucursales.has(cacheKey)) return this.cacheSucursales.get(cacheKey)!;

    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    if (params?.activo !== undefined) p['activo'] = params.activo;
    const res = await this.get<Sucursal[]>('/sucursales', p);

    this.cacheSucursales.set(cacheKey, res);
    return res;
  }

  createSucursal(payload: SucursalCreatePayload): Promise<Sucursal> {
    this.cacheSucursales.clear();
    this.cacheUbicacionBase.clear();
    return this.post<Sucursal>('/sucursales', payload);
  }

  updateSucursal(id: string, payload: Partial<Sucursal>): Promise<Sucursal> {
    this.cacheSucursales.clear();
    this.cacheUbicacionBase.clear();
    return this.put<Sucursal>(`/sucursales/${encodeURIComponent(id)}`, payload);
  }

  deleteSucursal(id: string): Promise<{ ok: boolean }> {
    this.cacheSucursales.clear();
    this.cacheUbicacionBase.clear();
    return this.deleteGeneric<{ ok: boolean }>(`/sucursales/${id}`);
  }

  getSucursalReparto(sucursalId: string): Promise<SucursalRepartoConfig> {
    return this.get<SucursalRepartoConfig>(`/sucursales/${encodeURIComponent(sucursalId)}/reparto`);
  }

  saveSucursalReparto(
    sucursalId: string,
    payload: SucursalRepartoPayload
  ): Promise<SucursalRepartoConfig> {
    return this.put<SucursalRepartoConfig>(
      `/sucursales/${encodeURIComponent(sucursalId)}/reparto`,
      payload
    );
  }

  async listServicios(
    params?: {
      activo?: number | boolean;
      categoria?: CategoriaServicio;
      tipo_cobro?: TipoCobroServicio;
      q?: string;
    },
    options?: { silentError?: boolean; forceRefresh?: boolean }
  ): Promise<ServicioCatalogo[]> {
    const orgId = this.auth.orgId ?? '';
    const query: Record<string, unknown> = { org_id: orgId };

    if (params?.activo !== undefined) {
      query['activo'] =
        typeof params.activo === 'boolean' ? (params.activo ? '1' : '0') : String(params.activo);
    }

    if (params?.categoria) {
      query['categoria'] = params.categoria;
    }

    if (params?.tipo_cobro) {
      query['tipo_cobro'] = params.tipo_cobro;
    }

    const q = params?.q?.trim();
    if (q) {
      query['q'] = q;
    }

    const cacheKey = JSON.stringify({
      orgId,
      activo: query['activo'] ?? null,
      categoria: query['categoria'] ?? null,
      tipo_cobro: query['tipo_cobro'] ?? null,
      q: query['q'] ?? null,
    });

    if (!options?.forceRefresh) {
      const cached = this.cacheServicios.get(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const res = await this.get<ServicioCatalogo[]>('/servicios', query, {
      silentError: options?.silentError,
    });
    this.cacheServicios.set(cacheKey, res);
    return res;
  }

  async createServicio(payload: ServicioCreatePayload): Promise<ServicioCatalogo> {
    const res = await this.post<ServicioCatalogo>('/servicios', payload);
    this.cacheServicios.clear();
    return res;
  }

  async updateServicio(id: string, payload: ServicioUpdatePayload): Promise<ServicioCatalogo> {
    const res = await this.put<ServicioCatalogo>(`/servicios/${encodeURIComponent(id)}`, payload);
    this.cacheServicios.clear();
    return res;
  }

  async deleteServicio(id: string, opts?: { soft?: boolean }): Promise<{ ok: boolean }> {
    const params: Record<string, unknown> | undefined = opts?.soft ? { soft: '1' } : undefined;
    const res = await this.request<{ ok: boolean }>(
      'DELETE',
      `/servicios/${encodeURIComponent(id)}`,
      { params }
    );
    this.cacheServicios.clear();
    return res;
  }

  async seedServiciosBase(): Promise<SeedServiciosResponse> {
    const res = await this.post<SeedServiciosResponse>('/servicios/seed', {});
    this.cacheServicios.clear();
    return res;
  }

  listExpressReglas(options?: { silentError?: boolean }): Promise<ExpressReglaCategoria[]> {
    return this.get<ExpressReglaCategoria[]>(
      '/servicios/express-reglas',
      { org_id: this.auth.orgId },
      { silentError: options?.silentError }
    );
  }

  async saveExpressReglas(reglas: ExpressReglaPayload[]): Promise<ExpressReglaCategoria[]> {
    const res = await this.put<ExpressReglaCategoria[]>('/servicios/express-reglas', { reglas });
    this.cacheServicios.clear();
    return res;
  }

  async listServiciosExtras(
    params?: { activo?: number | boolean; disponible_cliente?: number | boolean },
    options?: { silentError?: boolean; forceRefresh?: boolean }
  ): Promise<ServicioExtraCatalogo[]> {
    const orgId = this.auth.orgId ?? '';
    const query: Record<string, unknown> = { org_id: orgId };
    if (params?.activo !== undefined) {
      query['activo'] =
        typeof params.activo === 'boolean' ? (params.activo ? '1' : '0') : String(params.activo);
    }
    if (params?.disponible_cliente !== undefined) {
      query['disponible_cliente'] =
        typeof params.disponible_cliente === 'boolean'
          ? params.disponible_cliente
            ? '1'
            : '0'
          : String(params.disponible_cliente);
    }
    const cacheKey = JSON.stringify({
      orgId,
      activo: query['activo'] ?? null,
      disponible_cliente: query['disponible_cliente'] ?? null,
    });
    if (!options?.forceRefresh) {
      const cached = this.cacheServiciosExtras.get(cacheKey);
      if (cached) return cached;
    }
    const res = await this.get<ServicioExtraCatalogo[]>('/servicios/extras', query, {
      silentError: options?.silentError,
    });
    this.cacheServiciosExtras.set(cacheKey, res);
    return res;
  }

  async createServicioExtra(payload: ServicioExtraCreatePayload): Promise<ServicioExtraCatalogo> {
    const res = await this.post<ServicioExtraCatalogo>('/servicios/extras', payload);
    this.cacheServiciosExtras.clear();
    return res;
  }

  async updateServicioExtra(
    id: string,
    payload: ServicioExtraUpdatePayload
  ): Promise<ServicioExtraCatalogo> {
    const res = await this.put<ServicioExtraCatalogo>(
      `/servicios/extras/${encodeURIComponent(id)}`,
      payload
    );
    this.cacheServiciosExtras.clear();
    return res;
  }

  async deleteServicioExtra(id: string): Promise<{ ok: boolean }> {
    const res = await this.deleteGeneric<{ ok: boolean }>(
      `/servicios/extras/${encodeURIComponent(id)}`
    );
    this.cacheServiciosExtras.clear();
    return res;
  }

  async seedServiciosExtras(): Promise<SeedExtrasResponse> {
    const res = await this.post<SeedExtrasResponse>('/servicios/extras/seed', {});
    this.cacheServiciosExtras.clear();
    return res;
  }

  listClientes(params?: ClientesQueryParams): Promise<PaginatedResponse<Cliente>> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId, ...params };
    return this.get<PaginatedResponse<Cliente>>('/clientes', p);
  }

  getCliente(id: string): Promise<Cliente> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    return this.get<Cliente>(`/clientes/${id}`, p);
  }

  getClienteHistorial(id: string): Promise<ClienteHistorialResponse> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    return this.get<ClienteHistorialResponse>(`/clientes/${id}/historial`, p);
  }

  getClientStats(): Promise<ClientStatsResponse> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    return this.get<ClientStatsResponse>('/clientes/stats', p);
  }

  deleteCliente(id: string): Promise<{ ok: boolean }> {
    return this.deleteGeneric<{ ok: boolean }>(`/clientes/${id}`);
  }

  createCliente(payload: Partial<Cliente>): Promise<Cliente> {
    return this.post<Cliente>('/clientes', payload);
  }

  updateCliente(id: string, payload: Partial<Cliente>): Promise<Cliente> {
    return this.put<Cliente>(`/clientes/${id}`, payload);
  }

  listPedidos(params?: {
    activo?: boolean;
    q?: string;
    limit?: number;
    offset?: number;
    org_id?: string;
    deuda?: boolean;
  }): Promise<Pedido[]> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId, ...params };
    return this.get<Pedido[]>('/pedidos', p);
  }

  listPedidosPaginados(params?: PedidosPaginadosQueryParams): Promise<PedidosPaginadosResponse> {
    const query: Record<string, unknown> = {
      org_id: this.auth.orgId,
      paginated: '1',
    };

    if (typeof params?.activo === 'boolean') {
      query['activo'] = params.activo ? 'true' : 'false';
    }

    if (params?.solo_por_cobrar === true) {
      query['solo_por_cobrar'] = 'true';
    }

    const q = params?.q?.trim();
    if (q) {
      query['q'] = q;
    }

    const sucursalId = params?.sucursal_id?.trim();
    if (sucursalId) {
      query['sucursal_id'] = sucursalId;
    }

    const estado = params?.estado?.trim();
    if (estado) {
      query['estado'] = estado;
    }

    const desde = params?.desde?.trim();
    if (desde) {
      query['desde'] = desde;
    }

    const hasta = params?.hasta?.trim();
    if (hasta) {
      query['hasta'] = hasta;
    }

    if (typeof params?.limit === 'number' && Number.isFinite(params.limit)) {
      query['limit'] = String(params.limit);
    }

    if (typeof params?.offset === 'number' && Number.isFinite(params.offset)) {
      query['offset'] = String(params.offset);
    }

    return this.get<PedidosPaginadosResponse>('/pedidos', query);
  }

  getPedido(id: string): Promise<Pedido> {
    const p: Record<string, unknown> = { org_id: this.auth.orgId };
    return this.get<Pedido>(`/pedidos/${id}`, p);
  }

  createPedido(payload: PedidoCreatePayload): Promise<Pedido> {
    return this.post<Pedido>('/pedidos', payload);
  }

  updatePedido(id: string, patch: PedidoUpdatePayload): Promise<Pedido> {
    return this.put<Pedido>(`/pedidos/${id}`, patch);
  }

  notificarPedidoWhatsapp(id: string): Promise<{ ok: boolean; proveedor: string; motivo?: string }> {
    return this.post<{ ok: boolean; proveedor: string; motivo?: string }>(`/pedidos/${id}/notificar`, {});
  }

  getIntegracionesEstado(): Promise<{ whatsapp_automatico: boolean }> {
    return this.get<{ whatsapp_automatico: boolean }>('/pedidos/integraciones/estado');
  }

  uploadEvidencia(pedidoId: string, file: File, tipo: 'ingreso' | 'resultado', nota?: string): Promise<PedidoEvidencia> {
    const formData = new FormData();
    formData.append('foto', file);
    formData.append('tipo', tipo);
    if (nota) formData.append('nota', nota);
    return this.request<PedidoEvidencia>('POST', `/pedidos/${pedidoId}/evidencia`, { body: formData });
  }

  deletePedido(id: string): Promise<{ ok: boolean }> {
    return this.deleteGeneric<{ ok: boolean }>(`/pedidos/${id}`);
  }

  listEvidencias(pedidoId: string): Promise<PedidoEvidencia[]> {
    return this.get<PedidoEvidencia[]>(`/pedidos/${pedidoId}/evidencia`);
  }

  deleteEvidencia(pedidoId: string, evidenciaId: string): Promise<{ ok: boolean }> {
    return this.deleteGeneric<{ ok: boolean }>(`/pedidos/${pedidoId}/evidencia/${evidenciaId}`);
  }

  getPedidoPublico(orgId: string | null | undefined, folio: string): Promise<Pedido> {
    const cleanOrg = (orgId || '').trim();
    const cleanFolio = (folio || '').trim();
    const path = cleanOrg ? `/rastreo/${cleanOrg}/${cleanFolio}` : `/rastreo/${cleanFolio}`;
    return fetch(`${this.base}${path}`)
      .then(async (r) => {
        const data = (await r.json()) as Pedido & { error?: string };
        if (!r.ok) throw new Error(data.error || 'Pedido no encontrado');
        return data;
      });
  }

  canjearPromo(
    orgId: string | null | undefined,
    folio: string
  ): Promise<{ ok: boolean; descuento_aplicado: number; saldo_pendiente: number; monedero_restante: number; mensaje: string }> {
    const cleanOrg = (orgId || '').trim();
    const cleanFolio = (folio || '').trim();
    const path = cleanOrg ? `/rastreo/${cleanOrg}/${cleanFolio}/canjear` : `/rastreo/${cleanFolio}/canjear`;
    return fetch(`${this.base}${path}`, { method: 'POST' })
      .then(async (r) => {
        const data = (await r.json()) as {
          ok: boolean;
          descuento_aplicado: number;
          saldo_pendiente: number;
          monedero_restante: number;
          mensaje: string;
          error?: string;
        };
        if (!r.ok) throw new Error(data.error || 'Error al canjear');
        return data;
      });
  }

  async getUbicacionBaseOrg(): Promise<{ lat: number; lng: number } | null> {
    const orgId = this.auth.orgId ?? '';
    if (orgId && this.cacheUbicacionBase.has(orgId)) {
      return this.cacheUbicacionBase.get(orgId) ?? null;
    }
    try {
      const res = await this.get<{ encontrado: boolean; lat?: number; lng?: number }>(
        '/clientes/ubicacion-base',
        undefined,
        { silentError: true }
      );
      if (res?.encontrado && typeof res.lat === 'number' && typeof res.lng === 'number') {
        const coords = { lat: res.lat, lng: res.lng };
        if (orgId) this.cacheUbicacionBase.set(orgId, coords);
        return coords;
      }
      return null;
    } catch {
      return null;
    }
  }

  async sugerirDirecciones(
    q: string,
    bias?: { lat?: number | null; lng?: number | null }
  ): Promise<DireccionSugerencia[]> {
    const clean = (q || '').trim();
    if (clean.length < 3) return [];
    const params: Record<string, unknown> = { q: clean };
    if (typeof bias?.lat === 'number' && typeof bias?.lng === 'number') {
      params['lat'] = bias.lat;
      params['lng'] = bias.lng;
    }
    try {
      const res = await this.get<{ sugerencias?: DireccionSugerencia[] }>(
        '/clientes/sugerir-direcciones',
        params,
        { silentError: true }
      );
      return Array.isArray(res?.sugerencias) ? res.sugerencias : [];
    } catch {
      return [];
    }
  }

  async obtenerDireccionPorCoordenadas(lat: number, lng: number): Promise<string | null> {
    try {
      const res = await this.get<{ encontrado?: boolean; direccion?: string }>(
        '/clientes/direccion-por-gps',
        { lat, lng },
        { silentError: true }
      );
      return res?.encontrado && res.direccion ? res.direccion : null;
    } catch {
      return null;
    }
  }

  async calcularDistanciaMoto(params: {
    origenLat: number;
    origenLng: number;
    destinoLat: number;
    destinoLng: number;
  }): Promise<DistanciaMotoInfo | null> {
    try {
      return await this.get<DistanciaMotoInfo>(
        '/clientes/distancia-moto',
        {
          origen_lat: params.origenLat,
          origen_lng: params.origenLng,
          destino_lat: params.destinoLat,
          destino_lng: params.destinoLng,
        },
        { silentError: true }
      );
    } catch {
      return null;
    }
  }

  async geocodificarDireccion(q: string): Promise<{
    encontrado: boolean;
    lat?: number;
    lng?: number;
    etiqueta?: string;
    aproximado?: boolean;
  }> {
    const clean = (q || '').trim();
    if (clean.length < 3) return { encontrado: false };
    try {
      return await this.get<{
        encontrado: boolean;
        lat?: number;
        lng?: number;
        etiqueta?: string;
        aproximado?: boolean;
      }>('/clientes/geocodificar', { q: clean }, { silentError: true });
    } catch {
      return { encontrado: false };
    }
  }

  toggleExtraPedidoPublico<T = unknown>(
    orgId: string | null | undefined,
    folio: string,
    extraId: string,
    habilitado: boolean,
    direccionEntrega?: string | null,
    ubicacion?: { entrega_lat?: number | null; entrega_lng?: number | null }
  ): Promise<{ ok: boolean; mensaje: string; detalle: T }> {
    const cleanOrg = (orgId || '').trim();
    const cleanFolio = (folio || '').trim();
    const path = cleanOrg ? `/rastreo/${cleanOrg}/${cleanFolio}/extras` : `/rastreo/${cleanFolio}/extras`;
    return fetch(`${this.base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extra_id: extraId,
        habilitado,
        ...(direccionEntrega !== undefined ? { direccion_entrega: direccionEntrega } : {}),
        ...(ubicacion && ubicacion.entrega_lat !== undefined ? { entrega_lat: ubicacion.entrega_lat } : {}),
        ...(ubicacion && ubicacion.entrega_lng !== undefined ? { entrega_lng: ubicacion.entrega_lng } : {}),
      }),
    }).then(async (r) => {
      const data = (await r.json()) as {
        ok: boolean;
        mensaje: string;
        detalle: T;
        error?: string;
      };
      if (!r.ok) throw new Error(data.error || 'No se pudo actualizar el servicio extra');
      return data;
    });
  }
}
