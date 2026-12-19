import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { ApiClientService } from '../../../core/api-client.service';
import type {
  CategoriaServicio,
  ExpressReglaCategoria,
  ExpressReglaPayload,
  ServicioCatalogo,
  ServicioCreatePayload,
  ServicioExtraCatalogo,
  ServicioExtraCreatePayload,
} from '../../../core/models';
import {
  ConfirmDialogComponent,
  type ConfirmDialogData,
} from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import {
  SERVICIO_CATEGORIAS,
  type ServicioCategoriaMeta,
  formatCurrencyMXN,
  formatServicioNombreCompleto,
  getServicioCategoriaMeta,
  getTipoCobroUnitSuffix,
} from '../../pedidos/servicios-catalogo.helpers';
import {
  ServicioFormDialogComponent,
  type ServicioFormDialogData,
} from './servicio-form-dialog.component';
import {
  ServicioExtraFormDialogComponent,
  type ServicioExtraFormDialogData,
} from './servicio-extra-form-dialog.component';

export type CategoriaFiltro = 'todas' | CategoriaServicio;
export type CatalogoVistaTab = 'servicios' | 'extras';

export interface CategoriaTabVm {
  key: CategoriaFiltro;
  label: string;
  icon: string;
  count: number;
}

export interface ExpressReglaDraft {
  categoria: CategoriaServicio;
  label: string;
  icon: string;
  unitSuffix: string;
  activo: boolean;
  cargo_extra: number;
}

export interface ServicioCardVm {
  servicio: ServicioCatalogo;
  categoriaMeta: ServicioCategoriaMeta;
  nombreCompleto: string;
  varianteTexto: string;
  formattedPrecio: string;
  unitSuffix: string;
  minimoKgLabel: string | null;
  expressBadgeLabel: string | null;
  expressBadgeTone: 'active' | 'custom' | 'off' | null;
  icono: string;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .trim()
    .toLowerCase();
}

function formatMinimoKg(minimo: number | null | undefined): string | null {
  if (minimo === null || minimo === undefined) {
    return null;
  }
  const num = Number(minimo);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  const clean = Math.round(num * 100) / 100;
  return `Mín. ${clean} kg`;
}

function sortServicios(list: readonly ServicioCatalogo[]): ServicioCatalogo[] {
  return [...list].sort((a, b) => {
    const ordenA = Number.isFinite(Number(a.orden)) ? Number(a.orden) : 0;
    const ordenB = Number.isFinite(Number(b.orden)) ? Number(b.orden) : 0;
    if (ordenA !== ordenB) {
      return ordenA - ordenB;
    }
    const nameDiff = (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es', {
      sensitivity: 'base',
    });
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return (a.variante ?? '').localeCompare(b.variante ?? '', 'es', {
      sensitivity: 'base',
    });
  });
}

function sortExtras(list: readonly ServicioExtraCatalogo[]): ServicioExtraCatalogo[] {
  return [...list].sort((a, b) => {
    if (a.orden !== b.orden) return a.orden - b.orden;
    return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es', { sensitivity: 'base' });
  });
}

@Component({
  selector: 'app-servicios-catalogo',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatIconModule,
    MatDialogModule,
    MatSnackBarModule,
  ],
  templateUrl: './servicios-catalogo.component.html',
  styleUrl: './servicios-catalogo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServiciosCatalogoComponent implements OnInit {
  private readonly api = inject(ApiClientService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  private fetchSeq = 0;

  readonly skeletonItems: readonly number[] = [1, 2, 3, 4];

  readonly vistaActiva = signal<CatalogoVistaTab>('servicios');

  readonly servicios = signal<ServicioCatalogo[]>([]);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);

  readonly expressReglas = signal<ExpressReglaCategoria[]>([]);
  readonly expressPanelOpen = signal<boolean>(false);
  readonly expressDrafts = signal<ExpressReglaDraft[]>(
    SERVICIO_CATEGORIAS.map((c) => ({
      categoria: c.key,
      label: c.shortLabel,
      icon: c.icon,
      unitSuffix: getTipoCobroUnitSuffix(c.defaultTipoCobro),
      activo: false,
      cargo_extra: 0,
    }))
  );
  readonly savingExpress = signal<boolean>(false);

  readonly extras = signal<ServicioExtraCatalogo[]>([]);
  readonly loadingExtras = signal<boolean>(false);
  readonly seedingExtras = signal<boolean>(false);
  readonly processingExtraId = signal<string | null>(null);

  readonly categoriaFiltro = signal<CategoriaFiltro>('todas');
  readonly searchQuery = signal<string>('');
  readonly mostrarInactivos = signal<boolean>(false);

  readonly processingId = signal<string | null>(null);
  readonly seeding = signal<boolean>(false);
  readonly saving = signal<boolean>(false);

  readonly inactivosCount = computed<number>(() =>
    this.servicios().filter((s) => !s.activo).length
  );

  readonly isCatalogoVacio = computed<boolean>(() => this.servicios().length === 0);

  readonly expressActivasCount = computed<number>(() =>
    this.expressReglas().filter((r) => r.activo).length
  );

  readonly extrasOrdenados = computed<ServicioExtraCatalogo[]>(() => sortExtras(this.extras()));

  private readonly serviciosPorEstadoYBusqueda = computed<ServicioCatalogo[]>(() => {
    const includeInactive = this.mostrarInactivos();
    const qNorm = normalizeSearchText(this.searchQuery());

    return this.servicios().filter((servicio) => {
      if (!includeInactive && !servicio.activo) {
        return false;
      }
      if (!qNorm) {
        return true;
      }
      const haystack = normalizeSearchText(
        `${servicio.nombre ?? ''} ${servicio.variante ?? ''}`
      );
      return haystack.includes(qNorm);
    });
  });

  readonly conteosPorCategoria = computed<Record<CategoriaFiltro, number>>(() => {
    const counts: Record<CategoriaFiltro, number> = {
      todas: 0,
      por_kilo: 0,
      cobijas: 0,
      calzado: 0,
      otros: 0,
    };

    for (const servicio of this.serviciosPorEstadoYBusqueda()) {
      counts.todas += 1;
      if (servicio.categoria in counts) {
        counts[servicio.categoria] += 1;
      } else {
        counts.otros += 1;
      }
    }

    return counts;
  });

  readonly categoriaTabs = computed<CategoriaTabVm[]>(() => {
    const counts = this.conteosPorCategoria();
    return [
      { key: 'todas', label: 'Todas', icon: 'apps', count: counts.todas },
      ...SERVICIO_CATEGORIAS.map((cat) => ({
        key: cat.key,
        label: cat.shortLabel,
        icon: cat.icon,
        count: counts[cat.key],
      })),
    ];
  });

  readonly serviciosFiltrados = computed<ServicioCatalogo[]>(() => {
    const cat = this.categoriaFiltro();
    const base = this.serviciosPorEstadoYBusqueda();
    const filtered = cat === 'todas' ? base : base.filter((s) => s.categoria === cat);
    return sortServicios(filtered);
  });

  readonly servicioCards = computed<ServicioCardVm[]>(() => {
    const reglasMap = new Map(this.expressReglas().map((r) => [r.categoria, r]));
    return this.serviciosFiltrados().map((servicio) => {
      const categoriaMeta = getServicioCategoriaMeta(servicio.categoria);
      const precioNum = Number.isFinite(Number(servicio.precio)) ? Number(servicio.precio) : 0;
      const unitSuffix = getTipoCobroUnitSuffix(servicio.tipo_cobro);

      const modo = servicio.express_modo ?? 'heredar';
      let expressBadgeLabel: string | null = null;
      let expressBadgeTone: 'active' | 'custom' | 'off' | null = null;

      if (modo === 'no_aplica') {
        expressBadgeLabel = 'Sin Express';
        expressBadgeTone = 'off';
      } else if (modo === 'personalizado') {
        const extra = Number(servicio.express_cargo ?? servicio.express_extra ?? 0);
        expressBadgeLabel = `Express +${formatCurrencyMXN(extra, { decimals: Number.isInteger(extra) ? 0 : 2 })}${unitSuffix} (Propio)`;
        expressBadgeTone = 'custom';
      } else {
        const regla = reglasMap.get(servicio.categoria);
        const activo = servicio.express_habilitado ?? Boolean(regla?.activo);
        const extra = servicio.express_extra ?? (regla?.activo ? Number(regla.cargo_extra) || 0 : 0);
        if (activo) {
          expressBadgeLabel = `Express +${formatCurrencyMXN(extra, { decimals: Number.isInteger(extra) ? 0 : 2 })}${unitSuffix}`;
          expressBadgeTone = 'active';
        }
      }

      return {
        servicio,
        categoriaMeta,
        nombreCompleto: formatServicioNombreCompleto(servicio),
        varianteTexto: (servicio.variante ?? '').trim(),
        formattedPrecio: formatCurrencyMXN(precioNum, {
          decimals: Number.isInteger(precioNum) ? 0 : 2,
        }),
        unitSuffix,
        minimoKgLabel:
          servicio.tipo_cobro === 'kg' ? formatMinimoKg(servicio.minimo_kg) : null,
        expressBadgeLabel,
        expressBadgeTone,
        icono: (servicio.icono ?? '').trim() || categoriaMeta.icon,
      };
    });
  });

  readonly hasActiveFilters = computed<boolean>(
    () =>
      this.categoriaFiltro() !== 'todas' ||
      this.searchQuery().trim().length > 0 ||
      (!this.mostrarInactivos() && this.inactivosCount() > 0 && this.serviciosFiltrados().length === 0)
  );

  ngOnInit(): void {
    void this.cargarServicios();
    void this.cargarExpressReglas();
    void this.cargarExtras();
  }

  setVista(vista: CatalogoVistaTab): void {
    this.vistaActiva.set(vista);
  }

  toggleExpressPanel(): void {
    this.expressPanelOpen.update((v) => !v);
  }

  async cargarServicios(forceRefresh = false): Promise<void> {
    const seq = ++this.fetchSeq;
    this.loading.set(true);
    this.error.set(null);

    try {
      const data = await this.api.listServicios(undefined, {
        silentError: true,
        forceRefresh,
      });
      if (seq !== this.fetchSeq) {
        return;
      }
      this.servicios.set(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      if (seq !== this.fetchSeq) {
        return;
      }
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo cargar el catálogo de servicios.';
      this.error.set(msg);
    } finally {
      if (seq === this.fetchSeq) {
        this.loading.set(false);
      }
    }
  }

  async cargarExpressReglas(): Promise<void> {
    if (typeof this.api.listExpressReglas !== 'function') {
      return;
    }
    try {
      const reglas = await this.api.listExpressReglas({ silentError: true });
      const list = Array.isArray(reglas) ? reglas : [];
      this.expressReglas.set(list);
      const map = new Map(list.map((r) => [r.categoria, r]));
      this.expressDrafts.set(
        SERVICIO_CATEGORIAS.map((cat) => {
          const existing = map.get(cat.key);
          return {
            categoria: cat.key,
            label: cat.shortLabel,
            icon: cat.icon,
            unitSuffix: getTipoCobroUnitSuffix(cat.defaultTipoCobro),
            activo: Boolean(existing?.activo),
            cargo_extra: Number(existing?.cargo_extra ?? 0),
          };
        })
      );
    } catch {
      // Silencioso para no bloquear carga del catalogo si la migracion aun no se aplica
    }
  }

  onExpressDraftToggle(categoria: CategoriaServicio, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const checked = target.checked;
    this.expressDrafts.update((list) =>
      list.map((d) => (d.categoria === categoria ? { ...d, activo: checked } : d))
    );
  }

  onExpressDraftPrecio(categoria: CategoriaServicio, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const num = Math.max(0, Number(target.value) || 0);
    this.expressDrafts.update((list) =>
      list.map((d) => (d.categoria === categoria ? { ...d, cargo_extra: num } : d))
    );
  }

  async guardarReglasExpress(): Promise<void> {
    if (this.savingExpress() || typeof this.api.saveExpressReglas !== 'function') {
      return;
    }
    this.savingExpress.set(true);
    try {
      const payload: ExpressReglaPayload[] = this.expressDrafts().map((d) => ({
        categoria: d.categoria,
        activo: d.activo,
        cargo_extra: Math.round(Math.max(0, d.cargo_extra) * 100) / 100,
      }));
      const saved = await this.api.saveExpressReglas(payload);
      this.expressReglas.set(Array.isArray(saved) ? saved : []);
      this.snack.open('Reglas de Servicio Express guardadas.', 'OK', { duration: 2800 });
      await this.cargarServicios(true);
    } catch {
      // ApiClientService muestra la notificación
    } finally {
      this.savingExpress.set(false);
    }
  }

  async cargarExtras(forceRefresh = false): Promise<void> {
    if (typeof this.api.listServiciosExtras !== 'function') {
      return;
    }
    this.loadingExtras.set(true);
    try {
      const list = await this.api.listServiciosExtras(undefined, {
        silentError: true,
        forceRefresh,
      });
      this.extras.set(Array.isArray(list) ? list : []);
    } catch {
      this.extras.set([]);
    } finally {
      this.loadingExtras.set(false);
    }
  }

  async abrirNuevoExtra(): Promise<void> {
    if (this.saving() || typeof this.api.createServicioExtra !== 'function') return;
    const dialogRef = this.dialog.open<
      ServicioExtraFormDialogComponent,
      ServicioExtraFormDialogData,
      ServicioExtraCreatePayload | undefined
    >(ServicioExtraFormDialogComponent, {
      data: {},
      width: '480px',
      maxWidth: '94vw',
      autoFocus: 'first-tabbable',
    });
    const payload = await firstValueFrom(dialogRef.afterClosed());
    if (!payload) return;

    this.saving.set(true);
    try {
      const created = await this.api.createServicioExtra(payload);
      this.extras.update((list) => [...list, created]);
      this.snack.open(`Servicio extra "${created.nombre}" agregado.`, 'OK', { duration: 2800 });
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.saving.set(false);
    }
  }

  async abrirEditarExtra(extra: ServicioExtraCatalogo): Promise<void> {
    if (this.processingExtraId() === extra.id || typeof this.api.updateServicioExtra !== 'function') {
      return;
    }
    const dialogRef = this.dialog.open<
      ServicioExtraFormDialogComponent,
      ServicioExtraFormDialogData,
      ServicioExtraCreatePayload | undefined
    >(ServicioExtraFormDialogComponent, {
      data: { extra },
      width: '480px',
      maxWidth: '94vw',
      autoFocus: 'first-tabbable',
    });
    const payload = await firstValueFrom(dialogRef.afterClosed());
    if (!payload) return;

    this.processingExtraId.set(extra.id);
    try {
      const updated = await this.api.updateServicioExtra(extra.id, payload);
      this.extras.update((list) => list.map((item) => (item.id === extra.id ? updated : item)));
      this.snack.open(`Servicio extra "${updated.nombre}" actualizado.`, 'OK', { duration: 2600 });
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.processingExtraId.set(null);
    }
  }

  async toggleExtraActivo(extra: ServicioExtraCatalogo): Promise<void> {
    if (this.processingExtraId() === extra.id || typeof this.api.updateServicioExtra !== 'function') {
      return;
    }
    this.processingExtraId.set(extra.id);
    try {
      const updated = await this.api.updateServicioExtra(extra.id, { activo: !extra.activo });
      this.extras.update((list) => list.map((item) => (item.id === extra.id ? updated : item)));
      this.snack.open(
        updated.activo ? `"${updated.nombre}" activado.` : `"${updated.nombre}" pausado.`,
        'OK',
        { duration: 2400 }
      );
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.processingExtraId.set(null);
    }
  }

  async toggleExtraDisponibleCliente(extra: ServicioExtraCatalogo): Promise<void> {
    if (this.processingExtraId() === extra.id || typeof this.api.updateServicioExtra !== 'function') {
      return;
    }
    this.processingExtraId.set(extra.id);
    try {
      const next = !extra.disponible_cliente;
      const updated = await this.api.updateServicioExtra(extra.id, { disponible_cliente: next });
      this.extras.update((list) => list.map((item) => (item.id === extra.id ? updated : item)));
      this.snack.open(
        next
          ? `"${updated.nombre}" ahora es visible para clientes en Rastreo.`
          : `"${updated.nombre}" ya solo está disponible para mostrador.`,
        'OK',
        { duration: 2800 }
      );
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.processingExtraId.set(null);
    }
  }

  async eliminarExtra(extra: ServicioExtraCatalogo): Promise<void> {
    if (this.processingExtraId() === extra.id || typeof this.api.deleteServicioExtra !== 'function') {
      return;
    }
    const dialogRef = this.dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean | undefined>(
      ConfirmDialogComponent,
      {
        data: {
          title: 'Eliminar servicio extra',
          message: `¿Seguro que deseas eliminar "${extra.nombre}"? Esta acción no se puede deshacer.`,
          confirmText: 'Eliminar',
          cancelText: 'Cancelar',
          icon: 'delete_forever',
          color: 'warn',
        },
        width: '360px',
        maxWidth: '94vw',
        panelClass: 'custom-modal-panel',
      }
    );
    const confirmed = await firstValueFrom(dialogRef.afterClosed());
    if (!confirmed) return;

    this.processingExtraId.set(extra.id);
    try {
      await this.api.deleteServicioExtra(extra.id);
      this.extras.update((list) => list.filter((item) => item.id !== extra.id));
      this.snack.open(`Servicio extra "${extra.nombre}" eliminado.`, 'OK', { duration: 2600 });
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.processingExtraId.set(null);
    }
  }

  async cargarExtrasSugeridos(): Promise<void> {
    if (this.seedingExtras() || typeof this.api.seedServiciosExtras !== 'function') return;
    this.seedingExtras.set(true);
    try {
      const res = await this.api.seedServiciosExtras();
      this.extras.set(Array.isArray(res.extras) ? res.extras : []);
      this.snack.open(
        res.inserted > 0
          ? `Se agregaron ${res.inserted} servicio(s) extra sugerido(s) (Perlas / Domicilio).`
          : 'Todos los servicios extra sugeridos ya estaban registrados.',
        'OK',
        { duration: 3000 }
      );
    } catch {
      // Manejado por ApiClientService
    } finally {
      this.seedingExtras.set(false);
    }
  }

  formatExtraPrecio(extra: ServicioExtraCatalogo): string {
    const num = Number(extra.precio) || 0;
    return formatCurrencyMXN(num, { decimals: Number.isInteger(num) ? 0 : 2 });
  }

  reload(): void {
    void this.cargarServicios(true);
    void this.cargarExpressReglas();
  }

  setCategoriaFiltro(cat: CategoriaFiltro): void {
    if (cat === this.categoriaFiltro()) {
      return;
    }
    this.categoriaFiltro.set(cat);
  }

  onSearchInput(value: string): void {
    this.searchQuery.set(value);
  }

  onSearchInputEvent(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.onSearchInput(target.value);
  }

  limpiarBusqueda(): void {
    this.searchQuery.set('');
  }

  toggleMostrarInactivos(next?: boolean): void {
    if (typeof next === 'boolean') {
      this.mostrarInactivos.set(next);
      return;
    }
    this.mostrarInactivos.update((prev) => !prev);
  }

  onMostrarInactivosChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.mostrarInactivos.set(target.checked);
  }

  limpiarFiltros(): void {
    this.categoriaFiltro.set('todas');
    this.searchQuery.set('');
    if (this.servicios().length > 0 && this.inactivosCount() === this.servicios().length) {
      this.mostrarInactivos.set(true);
    }
  }

  async abrirNuevoServicio(): Promise<void> {
    if (this.saving()) {
      return;
    }

    const currentCat = this.categoriaFiltro();
    const defaultCategoria: CategoriaServicio = currentCat === 'todas' ? 'por_kilo' : currentCat;
    const reglas = this.expressReglas();
    const dialogData: ServicioFormDialogData =
      reglas.length > 0 ? { defaultCategoria, expressReglas: reglas } : { defaultCategoria };

    const dialogRef = this.dialog.open<
      ServicioFormDialogComponent,
      ServicioFormDialogData,
      ServicioCreatePayload | undefined
    >(ServicioFormDialogComponent, {
      data: dialogData,
      width: '500px',
      maxWidth: '94vw',
      autoFocus: 'first-tabbable',
    });

    const payload = await firstValueFrom(dialogRef.afterClosed());
    if (!payload) {
      return;
    }

    this.saving.set(true);
    try {
      const created = await this.api.createServicio(payload);
      this.servicios.update((list) => [...list, created]);
      this.snack.open(`Servicio "${created.nombre}" agregado al catálogo.`, 'OK', {
        duration: 3000,
      });
    } catch {
      // ApiClientService ya muestra la notificacion de error de red/validacion
    } finally {
      this.saving.set(false);
    }
  }

  async abrirEditarServicio(servicio: ServicioCatalogo): Promise<void> {
    if (this.processingId() === servicio.id) {
      return;
    }

    const reglas = this.expressReglas();
    const dialogData: ServicioFormDialogData =
      reglas.length > 0 ? { servicio, expressReglas: reglas } : { servicio };

    const dialogRef = this.dialog.open<
      ServicioFormDialogComponent,
      ServicioFormDialogData,
      ServicioCreatePayload | undefined
    >(ServicioFormDialogComponent, {
      data: dialogData,
      width: '500px',
      maxWidth: '94vw',
      autoFocus: 'first-tabbable',
    });

    const payload = await firstValueFrom(dialogRef.afterClosed());
    if (!payload) {
      return;
    }

    this.processingId.set(servicio.id);
    try {
      const updated = await this.api.updateServicio(servicio.id, payload);
      this.servicios.update((list) =>
        list.map((item) => (item.id === servicio.id ? updated : item))
      );
      this.snack.open(`Servicio "${updated.nombre}" actualizado.`, 'OK', {
        duration: 2800,
      });
    } catch {
      // ApiClientService ya notifica el error al usuario
    } finally {
      this.processingId.set(null);
    }
  }

  async toggleActivo(servicio: ServicioCatalogo): Promise<void> {
    if (this.processingId() === servicio.id) {
      return;
    }

    const nextActivo = !servicio.activo;
    this.processingId.set(servicio.id);

    try {
      const updated = await this.api.updateServicio(servicio.id, { activo: nextActivo });
      this.servicios.update((list) =>
        list.map((item) => (item.id === servicio.id ? updated : item))
      );
      this.snack.open(
        nextActivo
          ? `Servicio "${updated.nombre}" activado.`
          : `Servicio "${updated.nombre}" pausado.`,
        'OK',
        { duration: 2600 }
      );
    } catch {
      // ApiClientService ya notifica el error al usuario
    } finally {
      this.processingId.set(null);
    }
  }

  async eliminarServicio(servicio: ServicioCatalogo): Promise<void> {
    if (this.processingId() === servicio.id) {
      return;
    }

    const nombreCompleto = formatServicioNombreCompleto(servicio);
    const dialogData: ConfirmDialogData = {
      title: 'Eliminar servicio',
      message: `¿Seguro que deseas eliminar "${nombreCompleto}" del catálogo? Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      icon: 'delete_forever',
      color: 'warn',
    };

    const dialogRef = this.dialog.open<
      ConfirmDialogComponent,
      ConfirmDialogData,
      boolean | undefined
    >(ConfirmDialogComponent, {
      data: dialogData,
      width: '360px',
      maxWidth: '94vw',
      panelClass: 'custom-modal-panel',
    });

    const confirmed = await firstValueFrom(dialogRef.afterClosed());
    if (!confirmed) {
      return;
    }

    this.processingId.set(servicio.id);
    try {
      await this.api.deleteServicio(servicio.id);
      this.servicios.update((list) => list.filter((item) => item.id !== servicio.id));
      this.snack.open(`Servicio "${nombreCompleto}" eliminado.`, 'OK', {
        duration: 2800,
      });
    } catch {
      // ApiClientService ya notifica el error al usuario
    } finally {
      this.processingId.set(null);
    }
  }

  async cargarCatalogoBase(): Promise<void> {
    if (this.seeding()) {
      return;
    }

    const dialogData: ConfirmDialogData = {
      title: 'Cargar catálogo base',
      message:
        'Se agregarán servicios sugeridos de lavandería (por kilo, cobijas, calzado y planchado). Los servicios que ya existen no se duplicarán.',
      confirmText: 'Cargar servicios',
      cancelText: 'Cancelar',
      icon: 'playlist_add',
      color: 'primary',
    };

    const dialogRef = this.dialog.open<
      ConfirmDialogComponent,
      ConfirmDialogData,
      boolean | undefined
    >(ConfirmDialogComponent, {
      data: dialogData,
      width: '380px',
      maxWidth: '94vw',
      panelClass: 'custom-modal-panel',
    });

    const confirmed = await firstValueFrom(dialogRef.afterClosed());
    if (!confirmed) {
      return;
    }

    this.seeding.set(true);
    try {
      const res = await this.api.seedServiciosBase();
      const inserted = Number(res.inserted ?? 0);
      const skipped = Number(res.skipped ?? 0);

      if (inserted > 0 && skipped > 0) {
        this.snack.open(
          `Se agregaron ${inserted} servicios nuevos (${skipped} ya existían).`,
          'OK',
          { duration: 3500 }
        );
      } else if (inserted > 0) {
        this.snack.open(`Se agregaron ${inserted} servicios al catálogo.`, 'OK', {
          duration: 3200,
        });
      } else {
        this.snack.open('Todos los servicios base ya estaban registrados.', 'OK', {
          duration: 3000,
        });
      }

      await this.cargarServicios(true);
    } catch {
      // ApiClientService ya notifica el error al usuario
    } finally {
      this.seeding.set(false);
    }
  }

  trackByServicioCard(_index: number, item: ServicioCardVm): string {
    return item.servicio.id;
  }

  trackByCategoriaTab(_index: number, tab: CategoriaTabVm): string {
    return tab.key;
  }

  trackByExtra(_index: number, item: ServicioExtraCatalogo): string {
    return item.id;
  }

  trackByExpressDraft(_index: number, item: ExpressReglaDraft): string {
    return item.categoria;
  }

  trackByIndex(index: number): number {
    return index;
  }
}
