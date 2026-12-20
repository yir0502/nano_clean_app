import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, from, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';

import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';

import { ApiClientService } from '../../../core/api-client.service';
import {
  Categoria,
  CategoriaServicio,
  Cliente,
  DireccionSugerencia,
  MetodoPago,
  Pedido,
  PedidoCreatePayload,
  PedidoExtraAplicado,
  PedidoUpdatePayload,
  ServicioCatalogo,
  ServicioExtraCatalogo,
  Sucursal,
} from '../../../core/models';
import { PedidoActionsService } from '../../../core/pedido-actions.service';
import { TicketPrintService } from '../../../core/ticket-print.service';
import {
  aplicarNumeroADireccion,
  coordenadasValidas,
  extraerNumeroDomicilio,
  parsearCoordenadasDesdeTexto,
} from '../../../core/ubicacion.helpers';
import {
  ConfirmDialogComponent,
  ConfirmDialogData,
} from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import {
  UbicacionControlsComponent,
  type UbicacionCoordsEvent,
} from '../../../shared/components/ubicacion-controls/ubicacion-controls.component';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
} from '../../../shared/components/ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';
import {
  AccionPedidoDialogComponent,
  AccionPedidoDialogData,
} from '../dialogs/accion-pedido-dialog.component';
import {
  EntregaDialogComponent,
  EntregaDialogData,
  EntregaDialogResponse,
} from '../dialogs/entrega-dialog.component';
import { TicketDialogComponent, TicketDialogData } from '../dialogs/ticket-dialog.component';
import {
  PedidoStageMeta,
  formatCurrencyMXN,
  formatLocalDateFromInput,
  getPedidoStageMeta,
  parseLocalDateInput,
} from '../pedidos.helpers';
import {
  CobroKiloResult,
  SERVICIO_CATEGORIAS,
  ServicioCategoriaMeta,
  ServicioGrupo,
  ServicioSeleccionadoItem,
  agruparServiciosPorNombre,
  buildResumenDescripcionItems,
  calcularCobroPorKilo,
  calcularExtraPedido,
  extraerKilosDeTexto,
  formatServicioItemDescripcion,
  formatServicioNombreCompleto,
  getTipoCobroUnitSuffix,
  reconciliarDescripcionConExtras,
  sincronizarDescripcionConItems,
} from '../servicios-catalogo.helpers';

export interface FotoPreview {
  file?: File;
  url: string;
  id?: string;
}

export interface MetodoPagoOption {
  id: MetodoPago;
  label: string;
  icon: string;
}

export interface FechaPresetOption {
  dias: number;
  label: string;
}

export interface CategoriaServicioTab extends ServicioCategoriaMeta {
  count: number;
}

const STORAGE_TARIFA_KG = 'nc_tarifa_kg';
const STORAGE_LAST_SUCURSAL = 'nc_last_sucursal_id';
const MAX_IMAGE_DIM = 1280;
const LOYALTY_CYCLE_SIZE = 4;
const LOYALTY_WALLET_CAP = 50;
const DEFAULT_KILOS_CATALOGO = 3;

function round2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function validateLocalDateControl(control: AbstractControl): ValidationErrors | null {
  const raw: unknown = control.value;
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  return parseLocalDateInput(raw) ? null : { invalidDate: true };
}

function isClienteRecord(value: unknown): value is Cliente {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return 'id' in value && 'nombre' in value && 'telefono' in value;
}

@Component({
  selector: 'app-pedido-form',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatIconModule,
    MatAutocompleteModule,
    MatSnackBarModule,
    MatDialogModule,
    UbicacionControlsComponent,
  ],
  templateUrl: './pedido-form.html',
  styleUrls: ['./pedido-form.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PedidoFormComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiClientService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly ticketService = inject(TicketPrintService);
  private readonly pedidoActions = inject(PedidoActionsService);
  private readonly destroyRef = inject(DestroyRef);
  public readonly location = inject(Location);

  readonly ESTADOS: readonly Pedido['estado'][] = [
    'recibido',
    'lavando',
    'secando',
    'doblando',
    'listo',
    'entregado',
    'cancelado',
  ];

  readonly statusSteps: readonly PedidoStageMeta[] = this.ESTADOS.map((estado) =>
    getPedidoStageMeta(estado)
  );

  readonly prendasRapidas: readonly string[] = [
    'Lavado y secado',
    'Edredón Mat.',
    'Edredón King',
    'Cobertor',
    'Sábanas',
    'Tenis',
    'Planchado',
  ];

  readonly metodosPago: readonly MetodoPagoOption[] = [
    { id: 'efectivo', label: 'Efectivo', icon: 'attach_money' },
    { id: 'transferencia', label: 'Transferencia', icon: 'sync_alt' },
    { id: 'tarjeta', label: 'Tarjeta', icon: 'credit_card' },
    { id: 'mercado_pago', label: 'Mercado Pago', icon: 'qr_code_scanner' },
  ];

  readonly fechaPresets: readonly FechaPresetOption[] = [
    { dias: 0, label: 'Hoy' },
    { dias: 1, label: 'Mañana' },
    { dias: 2, label: 'En 2 días' },
    { dias: 3, label: 'En 3 días' },
  ];

  readonly cicloSlots: readonly number[] = [0, 1, 2, 3];

  loading = signal<boolean>(false);
  saving = signal<boolean>(false);
  isEdit = signal<boolean>(false);
  pedidoId = signal<string | null>(null);
  pedidoCargado = signal<Pedido | null>(null);

  sucursales = signal<Sucursal[]>([]);
  categoriasIngreso = signal<Categoria[]>([]);
  categoriaIngresoId = signal<string | null>(null);
  mostrarSelectorCategoria = signal<boolean>(false);
  clientesFiltrados = signal<Cliente[]>([]);
  fotos = signal<FotoPreview[]>([]);
  deletingFotoIndex = signal<number | null>(null);
  selectedCliente = signal<Cliente | null>(null);
  currentFolio = signal<string>('');
  togglingPromo = signal<boolean>(false);

  montoPagadoInicial = signal<number>(0);
  descuentoInicial = signal<number>(0);
  estadoOriginal = signal<Pedido['estado']>('recibido');

  metodoPago = signal<MetodoPago>('efectivo');
  kilosCaptura = signal<number | null>(null);
  tarifaKg = signal<number>(this.readStoredTarifaKg());
  posExpanded = signal<boolean>(false);

  serviciosCatalogo = signal<ServicioCatalogo[]>([]);
  serviciosExtras = signal<ServicioExtraCatalogo[]>([]);
  extrasAplicados = signal<PedidoExtraAplicado[]>([]);
  kilosBaseInicial = signal<number>(0);
  kilosManualesAgregados = signal<number>(0);
  descripcionSignal = signal<string>('');
  direccionEntregaSignal = signal<string>('');
  entregaLat = signal<number | null>(null);
  entregaLng = signal<number | null>(null);
  direccionesSugeridas = signal<DireccionSugerencia[]>([]);
  guardandoUbicacionCliente = signal<boolean>(false);
  expressKiloActivo = signal<boolean>(false);
  expressUnidadActivo = signal<boolean>(false);
  categoriaActiva = signal<CategoriaServicio>('por_kilo');
  grupoSeleccionadoKey = signal<string | null>(null);
  servicioKiloSeleccionadoId = signal<string | null>(null);
  kilosCatalogo = signal<number>(DEFAULT_KILOS_CATALOGO);
  itemsSeleccionados = signal<ServicioSeleccionadoItem[]>([]);
  private ultimoResumenCatalogo = '';
  private kiloItemSeq = 0;
  private teniaExtrasIniciales = false;
  private teniaDireccionInicial = false;
  private teniaCoordsIniciales = false;
  private clientePrevioId: string | null = null;
  private ultimaDireccionSeleccionada = '';
  private ultimoTextoDireccionEscrito = '';

  estadoActual = signal<Pedido['estado']>('recibido');
  sucursalSeleccionada = signal<string>('');
  montoTotal = signal<number>(0);
  saldoPendiente = signal<number>(0);
  fechaEntrega = signal<string>(formatLocalDateFromInput(new Date()));
  formInvalid = signal<boolean>(true);
  submitAttempted = signal<boolean>(false);

  lightboxIndex = signal<number | null>(null);

  titulo = computed(() => (this.isEdit() ? 'Editar pedido' : 'Nuevo pedido'));
  usaSegmentadoSucursal = computed(
    () => this.sucursales().length > 0 && this.sucursales().length <= 4
  );
  categoriaIngresoNombre = computed(
    () =>
      this.categoriasIngreso().find((c) => c.id === this.categoriaIngresoId())?.nombre ||
      'Automática'
  );
  saldoMaximoPendiente = computed(() => Math.max(0, this.montoTotal() - this.descuentoInicial()));
  anticipoCalculado = computed(() =>
    Math.max(0, this.montoTotal() - this.descuentoInicial() - this.saldoPendiente())
  );
  subtotalKilosPreview = computed(() => {
    const kg = this.kilosCaptura() ?? 0;
    const tarifa = this.tarifaKg();
    return kg > 0 && tarifa > 0 ? round2(kg * tarifa) : 0;
  });

  hasCatalogoServicios = computed<boolean>(() => this.serviciosCatalogo().length > 0);
  categoriasDisponibles = computed<CategoriaServicioTab[]>(() => {
    const lista = this.serviciosCatalogo();
    return SERVICIO_CATEGORIAS.map((meta) => ({
      ...meta,
      count: lista.filter((s) => s.categoria === meta.key).length,
    })).filter((cat) => cat.count > 0);
  });
  serviciosDeCategoriaActiva = computed<ServicioCatalogo[]>(() => {
    const cat = this.categoriaActiva();
    return this.serviciosCatalogo()
      .filter((s) => s.categoria === cat)
      .sort((a, b) => {
        const ordenA = Number.isFinite(a.orden) ? a.orden : 0;
        const ordenB = Number.isFinite(b.orden) ? b.orden : 0;
        if (ordenA !== ordenB) {
          return ordenA - ordenB;
        }
        return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es', { sensitivity: 'base' });
      });
  });
  gruposDeCategoriaActiva = computed<ServicioGrupo[]>(() =>
    agruparServiciosPorNombre(this.serviciosDeCategoriaActiva())
  );
  grupoSeleccionado = computed<ServicioGrupo | null>(() => {
    const grupos = this.gruposDeCategoriaActiva();
    if (grupos.length === 0) {
      return null;
    }
    const key = this.grupoSeleccionadoKey();
    if (key) {
      const found = grupos.find((g) => g.key === key);
      if (found) {
        return found;
      }
    }
    return grupos.length === 1 && grupos[0].tieneVariantes ? grupos[0] : null;
  });
  serviciosPorKilo = computed<ServicioCatalogo[]>(() =>
    this.serviciosCatalogo()
      .filter((s) => s.categoria === 'por_kilo' && s.tipo_cobro === 'kg')
      .sort((a, b) => {
        const ordenA = Number.isFinite(a.orden) ? a.orden : 0;
        const ordenB = Number.isFinite(b.orden) ? b.orden : 0;
        if (ordenA !== ordenB) {
          return ordenA - ordenB;
        }
        return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es', { sensitivity: 'base' });
      })
  );
  servicioKiloSeleccionado = computed<ServicioCatalogo | null>(() => {
    const lista = this.serviciosPorKilo();
    if (lista.length === 0) {
      return null;
    }
    const selectedId = this.servicioKiloSeleccionadoId();
    return (selectedId ? lista.find((s) => s.id === selectedId) : null) ?? lista[0];
  });
  cobroKiloActual = computed<CobroKiloResult>(() => {
    const servicio = this.servicioKiloSeleccionado();
    if (!servicio) {
      return calcularCobroPorKilo(0, 0, null);
    }
    const basePrecio = Number(servicio.precio) || 0;
    const extraExpress =
      this.expressKiloActivo() && Boolean(servicio.express_habilitado)
        ? Math.max(0, Number(servicio.express_extra) || 0)
        : 0;
    return calcularCobroPorKilo(
      this.kilosCatalogo(),
      round2(basePrecio + extraExpress),
      servicio.minimo_kg
    );
  });
  categoriaActivaTieneExpress = computed<boolean>(() =>
    this.serviciosDeCategoriaActiva().some((s) => Boolean(s.express_habilitado))
  );
  kilosEfectivosPedido = computed<number>(() => {
    const kgItems = this.itemsSeleccionados()
      .filter((i) => i.tipoCobro === 'kg')
      .reduce((acc, i) => acc + i.cantidad, 0);
    const acum = round2(this.kilosBaseInicial() + kgItems + this.kilosManualesAgregados());
    if (acum > 0) {
      return acum;
    }
    return extraerKilosDeTexto(this.descripcionSignal());
  });
  subtotalExtrasAplicados = computed<number>(() =>
    round2(this.extrasAplicados().reduce((acc, e) => acc + (Number(e.monto) || 0), 0))
  );
  tieneExtraDomicilio = computed<boolean>(() => {
    const catMap = new Map(this.serviciosExtras().map((e) => [e.id, e]));
    return this.extrasAplicados().some((ex) => {
      if (ex.requiere_direccion) return true;
      if (catMap.get(ex.id)?.requiere_direccion) return true;
      return /domicilio|recolecci/i.test(ex.nombre || '');
    });
  });
  mostrarDireccionEntrega = computed<boolean>(
    () => this.tieneExtraDomicilio() || this.direccionEntregaSignal().trim().length > 0
  );
  sucursalActual = computed<Sucursal | null>(() => {
    const id = this.sucursalSeleccionada();
    const list = this.sucursales();
    return list.find((s) => s.id === id) ?? list.find((s) => coordenadasValidas(s.latitud, s.longitud)) ?? list[0] ?? null;
  });
  sucursalOrigenCoords = computed<{ lat: number; lng: number } | null>(() => {
    const s = this.sucursalActual();
    if (s && coordenadasValidas(s.latitud, s.longitud)) {
      return { lat: s.latitud!, lng: s.longitud! };
    }
    return null;
  });
  puedeConfigurarOrigen = computed<boolean>(() => Boolean(this.sucursalActual()));
  puedeGuardarUbicacionDirecto = computed<boolean>(() => Boolean(this.selectedCliente()?.id));
  mostrarAvisoNuevoClienteUbicacion = computed<boolean>(() => !this.selectedCliente());
  ubicacionGuardadaEnCliente = computed<boolean>(() => {
    const cli = this.selectedCliente();
    if (!cli?.id) return false;
    const dirForm = this.direccionEntregaSignal().trim();
    const latForm = this.entregaLat();
    const lngForm = this.entregaLng();
    const hasForm = dirForm.length > 0 || coordenadasValidas(latForm, lngForm);
    if (!hasForm) return false;

    const dirCli = (cli.direccion || '').trim();
    const latCli = coordenadasValidas(cli.latitud, cli.longitud) ? cli.latitud! : null;
    const lngCli = coordenadasValidas(cli.latitud, cli.longitud) ? cli.longitud! : null;
    const latNorm = coordenadasValidas(latForm, lngForm) ? latForm! : null;
    const lngNorm = coordenadasValidas(latForm, lngForm) ? lngForm! : null;

    return dirForm === dirCli && latNorm === latCli && lngNorm === lngCli;
  });
  totalItemsSeleccionados = computed<number>(() =>
    this.itemsSeleccionados().reduce(
      (acc, item) => acc + (item.tipoCobro === 'kg' ? 1 : item.cantidad),
      0
    )
  );
  subtotalItemsSeleccionados = computed<number>(() =>
    round2(this.itemsSeleccionados().reduce((acc, item) => acc + item.subtotal, 0))
  );

  serviciosEnCiclo = computed(() => {
    const cli = this.selectedCliente();
    const monedero = Math.max(0, Number(cli?.monedero) || 0);
    const contador = Math.max(0, Number(cli?.contador_servicios) || 0);
    if (monedero >= LOYALTY_WALLET_CAP) {
      return LOYALTY_CYCLE_SIZE;
    }
    const mod = contador % LOYALTY_CYCLE_SIZE;
    if (mod === 0 && monedero > 0) {
      return Math.min(LOYALTY_CYCLE_SIZE - 1, Math.floor(monedero / 10));
    }
    return mod;
  });
  proximaGanancia = computed(() => {
    const monedero = this.selectedCliente()?.monedero ?? 0;
    if (monedero >= LOYALTY_WALLET_CAP) {
      return 0;
    }
    return this.serviciosEnCiclo() === 3 ? 20 : 10;
  });
  promoProgressPercent = computed(() => Math.min(100, (this.serviciosEnCiclo() / LOYALTY_CYCLE_SIZE) * 100));
  loyaltyMessage = computed(() => {
    const monedero = this.selectedCliente()?.monedero ?? 0;
    if (monedero >= LOYALTY_WALLET_CAP) {
      return 'Límite de monedero ($50.00 MXN) alcanzado. Sugiere al cliente canjear su saldo.';
    }
    const count = this.serviciosEnCiclo();
    const faltan = LOYALTY_CYCLE_SIZE - count;
    if (count === 3) {
      return 'El próximo servicio otorgará un bono especial de $20.00 MXN al cliente.';
    }
    return `Falta(n) ${faltan} servicio(s) para el bono especial de $20.00 MXN.`;
  });

  lightboxFoto = computed<FotoPreview | null>(() => {
    const idx = this.lightboxIndex();
    const list = this.fotos();
    if (idx === null || idx < 0 || idx >= list.length) {
      return null;
    }
    return list[idx];
  });
  lightboxCounter = computed<string>(() => {
    const idx = this.lightboxIndex();
    const total = this.fotos().length;
    if (idx === null || total === 0) {
      return '';
    }
    return `${idx + 1} / ${total}`;
  });
  canNavigateLightbox = computed<boolean>(() => this.fotos().length > 1);
  canSave = computed<boolean>(() => !this.formInvalid() && !this.saving() && !this.loading());

  form = this.fb.nonNullable.group({
    cliente_nombre: ['', Validators.required],
    cliente_telefono: ['', [Validators.required, Validators.minLength(10)]],
    cliente_id: [''],
    sucursal_id: ['', Validators.required],
    descripcion: [''],
    monto_total: [0, Validators.min(0)],
    saldo_pendiente: [0, Validators.min(0)],
    fecha_entrega_estimada: [
      formatLocalDateFromInput(new Date()),
      [Validators.required, validateLocalDateControl],
    ],
    estado: this.fb.nonNullable.control<Pedido['estado']>('recibido'),
    evidencia_nota: [''],
    direccion_entrega: [''],
  });

  constructor() {
    this.form.controls.cliente_nombre.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((rawVal: unknown) => {
          if (this.selectedCliente() || typeof rawVal !== 'string' || !rawVal.trim()) {
            return of<{ data: Cliente[]; count: number }>({ data: [], count: 0 });
          }
          return from(this.api.listClientes({ q: rawVal.trim(), limit: 5 })).pipe(
            catchError(() => of<{ data: Cliente[]; count: number }>({ data: [], count: 0 }))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => this.clientesFiltrados.set(res.data));

    this.form.controls.cliente_telefono.valueChanges
      .pipe(
        debounceTime(450),
        distinctUntilChanged(),
        switchMap((val) => {
          const clean = typeof val === 'string' ? val.trim() : '';
          if (this.selectedCliente() || clean.length < 10) {
            return of<{ data: Cliente[]; count: number }>({ data: [], count: 0 });
          }
          return from(this.api.listClientes({ q: clean, limit: 1 })).pipe(
            catchError(() => of<{ data: Cliente[]; count: number }>({ data: [], count: 0 }))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (res.data.length > 0 && !this.selectedCliente()) {
          this.selectCliente(res.data[0]);
          this.snack.open('Cliente vinculado automáticamente', 'OK', { duration: 2500 });
        }
      });

    this.form.controls.monto_total.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        const total = Number(val) || 0;
        this.montoTotal.set(total);
        if (!this.isEdit()) {
          this.form.controls.saldo_pendiente.setValue(total, { emitEvent: false });
          this.saldoPendiente.set(total);
        } else {
          const pagado = this.montoPagadoInicial();
          const desc = this.descuentoInicial();
          const nuevoPendiente = Math.max(0, total - desc - pagado);
          this.form.controls.saldo_pendiente.setValue(nuevoPendiente, { emitEvent: false });
          this.saldoPendiente.set(nuevoPendiente);
        }
      });

    this.form.controls.saldo_pendiente.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => this.saldoPendiente.set(Number(val) || 0));

    this.form.controls.fecha_entrega_estimada.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => this.fechaEntrega.set(formatLocalDateFromInput(val)));

    this.form.controls.estado.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => this.estadoActual.set(val));

    this.form.controls.descripcion.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => this.descripcionSignal.set(val || ''));

    this.form.controls.direccion_entrega.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        const clean = typeof val === 'string' ? val : '';
        if (typeof val === 'string') {
          this.ultimoTextoDireccionEscrito = val;
        }
        this.direccionEntregaSignal.set(clean);
        const parsed = parsearCoordenadasDesdeTexto(clean);
        if (parsed && (this.entregaLat() !== parsed.lat || this.entregaLng() !== parsed.lng)) {
          this.entregaLat.set(parsed.lat);
          this.entregaLng.set(parsed.lng);
          this.snack.open('Coordenadas detectadas desde enlace', 'OK', { duration: 2500 });
        }
      });

    this.form.controls.direccion_entrega.valueChanges
      .pipe(
        debounceTime(400),
        distinctUntilChanged(),
        switchMap((val) => {
          if (typeof val !== 'string') return of([] as DireccionSugerencia[]);
          const clean = val.trim();
          if (
            clean.length < 3 ||
            clean === this.ultimaDireccionSeleccionada ||
            Boolean(parsearCoordenadasDesdeTexto(clean)) ||
            typeof this.api.sugerirDirecciones !== 'function'
          ) {
            return of([] as DireccionSugerencia[]);
          }
          const suc = this.sucursalActual();
          const bias =
            suc && coordenadasValidas(suc.latitud, suc.longitud)
              ? { lat: suc.latitud!, lng: suc.longitud! }
              : undefined;
          return from(this.api.sugerirDirecciones(clean, bias)).pipe(
            catchError(() => of([] as DireccionSugerencia[]))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((sugerencias) => {
        this.direccionesSugeridas.set(Array.isArray(sugerencias) ? sugerencias : []);
      });

    this.form.controls.sucursal_id.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        const clean = val || '';
        this.sucursalSeleccionada.set(clean);
        if (clean) {
          this.writeStorage(STORAGE_LAST_SUCURSAL, clean);
        }
      });

    this.form.statusChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formInvalid.set(this.form.invalid));
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    if (this.lightboxIndex() === null) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeLightbox();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.prevLightbox();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.nextLightbox();
    }
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.loadSucursales(),
      this.loadCategoriasIngreso(),
      this.loadServiciosCatalogo(),
      this.loadServiciosExtras(),
    ]);

    const id = this.route.snapshot.paramMap.get('id');
    if (id && id !== 'nuevo') {
      this.isEdit.set(true);
      this.pedidoId.set(id);
      await this.loadPedido(id);
      return;
    }

    const lastSucursal = this.readStorage(STORAGE_LAST_SUCURSAL);
    const matched = this.sucursales().find((s) => s.id === lastSucursal);
    const defaultSucursalId = matched
      ? matched.id
      : this.sucursales().length > 0
        ? this.sucursales()[0].id
        : '';
    if (defaultSucursalId) {
      this.form.patchValue({ sucursal_id: defaultSucursalId });
    }
    this.setFechaOffset(1);
    this.formInvalid.set(this.form.invalid);
  }

  ngOnDestroy(): void {
    for (const foto of this.fotos()) {
      if (foto.url.startsWith('blob:')) {
        URL.revokeObjectURL(foto.url);
      }
    }
  }

  formatMxn(valor: number): string {
    return formatCurrencyMXN(valor, { decimals: 2 });
  }

  getLoyaltyMessage(): string {
    return this.loyaltyMessage();
  }

  async toggleAptitudPromo(nuevoValor: boolean): Promise<void> {
    const cliente = this.selectedCliente();
    if (!cliente?.id || this.togglingPromo()) {
      return;
    }
    this.togglingPromo.set(true);
    try {
      const updated = await this.api.updateCliente(cliente.id, { apto_promociones: nuevoValor });
      this.selectedCliente.set({ ...cliente, ...updated });
      this.snack.open(
        nuevoValor
          ? 'Cliente inscrito en el programa de lealtad'
          : 'Cliente excluido del programa de lealtad',
        'OK',
        { duration: 3000 }
      );
    } catch {
      this.snack.open('Error al actualizar el estado de lealtad', 'Cerrar');
    } finally {
      this.togglingPromo.set(false);
    }
  }

  selectSucursal(sucursalId: string): void {
    this.form.patchValue({ sucursal_id: sucursalId });
    this.form.controls.sucursal_id.markAsTouched();
  }

  agregarPrendaRapida(prenda: string): void {
    const actual = (this.form.controls.descripcion.value || '').trim();
    const nuevoTexto = actual ? `${actual}, ${prenda}` : prenda;
    this.form.patchValue({ descripcion: nuevoTexto });
  }

  onKilosInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.validity.badInput) {
      return;
    }
    const raw = target.value.trim();
    if (!raw) {
      this.kilosCaptura.set(null);
      return;
    }
    const parsed = Number(raw);
    this.kilosCaptura.set(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
  }

  onTarifaInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.validity.badInput) {
      return;
    }
    this.actualizarTarifaKg(target.value);
  }

  actualizarTarifaKg(valor: string | number): void {
    const num = Math.max(0, Number(valor) || 0);
    this.tarifaKg.set(num);
    if (num > 0) {
      this.writeStorage(STORAGE_TARIFA_KG, String(num));
    }
  }

  aplicarCalculoKilos(): void {
    const kg = Number(this.kilosCaptura()) || 0;
    if (kg <= 0) {
      return;
    }

    const tarifa = this.tarifaKg();
    const etiquetaKg = `${kg} kg lavado y secado`;
    const descActual = (this.form.controls.descripcion.value || '').trim();
    const nuevaDesc = descActual ? `${descActual}, ${etiquetaKg}` : etiquetaKg;
    this.form.patchValue({ descripcion: nuevaDesc });

    if (tarifa > 0) {
      const subtotalKg = Math.round(kg * tarifa * 100) / 100;
      const totalActual = Number(this.form.controls.monto_total.value) || 0;
      this.form.patchValue({ monto_total: Math.round((totalActual + subtotalKg) * 100) / 100 });
    }

    this.kilosManualesAgregados.update((prev) => round2(prev + kg));
    this.recalcularExtrasPorKg();
    this.kilosCaptura.set(null);
  }

  onFechaEntregaChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const raw = target.value.trim();
    if (!raw) {
      this.form.patchValue({ fecha_entrega_estimada: '' });
      return;
    }
    const normalized = formatLocalDateFromInput(raw);
    if (normalized && normalized !== this.form.controls.fecha_entrega_estimada.value) {
      this.form.patchValue({ fecha_entrega_estimada: normalized });
    }
  }

  togglePosExpanded(): void {
    this.posExpanded.update((prev) => !prev);
  }

  irAConfigurarCatalogo(): void {
    void this.router.navigateByUrl('/administracion/servicios');
  }

  seleccionarCategoria(categoria: CategoriaServicio): void {
    this.categoriaActiva.set(categoria);
    this.expressUnidadActivo.set(false);
    const grupos = this.gruposDeCategoriaActiva();
    this.grupoSeleccionadoKey.set(
      grupos.length === 1 && grupos[0].tieneVariantes ? grupos[0].key : null
    );
  }

  seleccionarServicioKilo(servicio: ServicioCatalogo): void {
    this.servicioKiloSeleccionadoId.set(servicio.id);
    if (!servicio.express_habilitado) {
      this.expressKiloActivo.set(false);
    }
    if (this.kilosCatalogo() <= 0) {
      const minimo =
        typeof servicio.minimo_kg === 'number' && servicio.minimo_kg > 0
          ? servicio.minimo_kg
          : DEFAULT_KILOS_CATALOGO;
      this.kilosCatalogo.set(minimo);
    }
  }

  toggleExpressKilo(): void {
    const srv = this.servicioKiloSeleccionado();
    if (!srv?.express_habilitado) {
      this.expressKiloActivo.set(false);
      return;
    }
    this.expressKiloActivo.update((v) => !v);
  }

  toggleExpressUnidad(): void {
    if (!this.categoriaActivaTieneExpress()) {
      this.expressUnidadActivo.set(false);
      return;
    }
    this.expressUnidadActivo.update((v) => !v);
  }

  ajustarKilosCatalogo(delta: number): void {
    const siguiente = Math.max(1, Math.round(this.kilosCatalogo() + delta));
    this.kilosCatalogo.set(siguiente);
  }

  onKilosCatalogoInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.validity.badInput) {
      return;
    }
    const raw = target.value.trim();
    if (!raw) {
      this.kilosCatalogo.set(0);
      return;
    }
    const parsed = Number(raw);
    this.kilosCatalogo.set(Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0);
  }

  agregarServicioKilo(): void {
    const servicio = this.servicioKiloSeleccionado();
    if (!servicio) {
      return;
    }
    const cobro = this.cobroKiloActual();
    if (cobro.kilosCapturados <= 0) {
      return;
    }

    this.kiloItemSeq += 1;
    const permiteExpress = Boolean(servicio.express_habilitado);
    const expressExtraDisp = Math.max(0, Number(servicio.express_extra) || 0);
    const esExpress = this.expressKiloActivo() && permiteExpress;
    const precioBase = Number(servicio.precio) || 0;
    const cargoExpress = esExpress ? expressExtraDisp : 0;

    const nuevoItem: ServicioSeleccionadoItem = {
      key: `kg-${servicio.id}-${this.kiloItemSeq}`,
      servicioId: servicio.id,
      nombre: servicio.nombre,
      variante: servicio.variante,
      tipoCobro: 'kg',
      precioUnitario: round2(precioBase + cargoExpress),
      minimoKg: cobro.minimoKg,
      cantidad: cobro.kilosCapturados,
      subtotal: cobro.subtotal,
      aplicoMinimo: cobro.aplicoMinimo,
      esExpress,
      cargoExpress,
      precioBase,
      permiteExpress,
      expressExtraDisponible: expressExtraDisp,
    };

    this.aplicarCambioItems([...this.itemsSeleccionados(), nuevoItem]);
  }

  seleccionarGrupo(grupo: ServicioGrupo): void {
    if (!grupo.tieneVariantes && grupo.servicios.length === 1) {
      this.incrementarServicioUnidad(grupo.servicios[0]);
      return;
    }
    this.grupoSeleccionadoKey.set(grupo.key);
  }

  incrementarServicioUnidad(servicio: ServicioCatalogo): void {
    const items = this.itemsSeleccionados();
    const permiteExpress = Boolean(servicio.express_habilitado);
    const expressExtraDisp = Math.max(0, Number(servicio.express_extra) || 0);
    const esExpress = this.expressUnidadActivo() && permiteExpress;
    const precioBase = Number(servicio.precio) || 0;
    const cargoExpress = esExpress ? expressExtraDisp : 0;
    const precio = round2(precioBase + cargoExpress);
    const targetKey = esExpress ? `${servicio.id}::express` : servicio.id;
    const existenteIdx = items.findIndex(
      (item) => item.key === targetKey && item.tipoCobro !== 'kg'
    );

    if (existenteIdx >= 0) {
      const actual = items[existenteIdx];
      const nuevaCantidad = actual.cantidad + 1;
      const actualizado: ServicioSeleccionadoItem = {
        ...actual,
        cantidad: nuevaCantidad,
        subtotal: round2(nuevaCantidad * actual.precioUnitario),
      };
      this.aplicarCambioItems(items.map((item, idx) => (idx === existenteIdx ? actualizado : item)));
      return;
    }

    const nuevoItem: ServicioSeleccionadoItem = {
      key: targetKey,
      servicioId: servicio.id,
      nombre: servicio.nombre,
      variante: servicio.variante,
      tipoCobro: servicio.tipo_cobro,
      precioUnitario: precio,
      minimoKg: null,
      cantidad: 1,
      subtotal: round2(precio),
      aplicoMinimo: false,
      esExpress,
      cargoExpress,
      precioBase,
      permiteExpress,
      expressExtraDisponible: expressExtraDisp,
    };
    this.aplicarCambioItems([...items, nuevoItem]);
  }

  toggleExpressItem(key: string): void {
    const items = this.itemsSeleccionados();
    const idx = items.findIndex((item) => item.key === key);
    if (idx < 0) return;

    const actual = items[idx];
    if (!actual.permiteExpress) return;

    const nextExpress = !actual.esExpress;
    const base = actual.precioBase ?? Math.max(0, actual.precioUnitario - (actual.cargoExpress ?? 0));
    const cargo = nextExpress ? (actual.expressExtraDisponible ?? 0) : 0;
    const nextUnit = round2(base + cargo);

    if (actual.tipoCobro === 'kg') {
      const cobro = calcularCobroPorKilo(actual.cantidad, nextUnit, actual.minimoKg);
      const actualizado: ServicioSeleccionadoItem = {
        ...actual,
        esExpress: nextExpress,
        cargoExpress: cargo,
        precioBase: base,
        precioUnitario: nextUnit,
        subtotal: cobro.subtotal,
        aplicoMinimo: cobro.aplicoMinimo,
      };
      this.aplicarCambioItems(items.map((it, i) => (i === idx ? actualizado : it)));
      return;
    }

    const targetKey = nextExpress ? `${actual.servicioId}::express` : actual.servicioId;
    const mergeIdx = items.findIndex((it, i) => i !== idx && it.key === targetKey);
    if (mergeIdx >= 0) {
      const target = items[mergeIdx];
      const nuevaCant = target.cantidad + actual.cantidad;
      const merged: ServicioSeleccionadoItem = {
        ...target,
        cantidad: nuevaCant,
        subtotal: round2(nuevaCant * target.precioUnitario),
      };
      this.aplicarCambioItems(
        items
          .map((it, i) => (i === mergeIdx ? merged : it))
          .filter((_, i) => i !== idx)
      );
      return;
    }

    const actualizado: ServicioSeleccionadoItem = {
      ...actual,
      key: targetKey,
      esExpress: nextExpress,
      cargoExpress: cargo,
      precioBase: base,
      precioUnitario: nextUnit,
      subtotal: round2(actual.cantidad * nextUnit),
    };
    this.aplicarCambioItems(items.map((it, i) => (i === idx ? actualizado : it)));
  }

  incrementarItemSeleccionado(key: string): void {
    const items = this.itemsSeleccionados();
    const idx = items.findIndex((item) => item.key === key && item.tipoCobro !== 'kg');
    if (idx < 0) {
      return;
    }
    const actual = items[idx];
    const nuevaCantidad = actual.cantidad + 1;
    const actualizado: ServicioSeleccionadoItem = {
      ...actual,
      cantidad: nuevaCantidad,
      subtotal: round2(nuevaCantidad * actual.precioUnitario),
    };
    this.aplicarCambioItems(items.map((item, i) => (i === idx ? actualizado : item)));
  }

  decrementarItemSeleccionado(key: string): void {
    const items = this.itemsSeleccionados();
    const idx = items.findIndex((item) => item.key === key && item.tipoCobro !== 'kg');
    if (idx < 0) {
      return;
    }
    const actual = items[idx];
    if (actual.cantidad <= 1) {
      this.aplicarCambioItems(items.filter((_, i) => i !== idx));
      return;
    }
    const nuevaCantidad = actual.cantidad - 1;
    const actualizado: ServicioSeleccionadoItem = {
      ...actual,
      cantidad: nuevaCantidad,
      subtotal: round2(nuevaCantidad * actual.precioUnitario),
    };
    this.aplicarCambioItems(items.map((item, i) => (i === idx ? actualizado : item)));
  }

  decrementarServicioUnidad(servicioId: string): void {
    const items = this.itemsSeleccionados();
    const preferKey = this.expressUnidadActivo() ? `${servicioId}::express` : servicioId;
    let existenteIdx = items.findIndex(
      (item) => item.key === preferKey && item.tipoCobro !== 'kg'
    );
    if (existenteIdx < 0) {
      existenteIdx = items.findIndex(
        (item) => item.servicioId === servicioId && item.tipoCobro !== 'kg'
      );
    }
    if (existenteIdx < 0) {
      return;
    }
    this.decrementarItemSeleccionado(items[existenteIdx].key);
  }

  quitarItemSeleccionado(key: string): void {
    const items = this.itemsSeleccionados();
    if (!items.some((item) => item.key === key)) {
      return;
    }
    this.aplicarCambioItems(items.filter((item) => item.key !== key));
  }

  getCantidadServicio(servicioId: string): number {
    return this.itemsSeleccionados()
      .filter((item) => item.servicioId === servicioId && item.tipoCobro !== 'kg')
      .reduce((acc, item) => acc + item.cantidad, 0);
  }

  getCantidadGrupo(grupo: ServicioGrupo): number {
    let total = 0;
    for (const srv of grupo.servicios) {
      total += this.getCantidadServicio(srv.id);
    }
    return total;
  }

  formatPrecioCorto(valor: number): string {
    const safe = Number.isFinite(valor) ? valor : 0;
    const tieneDecimales = Math.abs(safe - Math.round(safe)) > 0.001;
    return formatCurrencyMXN(safe, { decimals: tieneDecimales ? 2 : 0 });
  }

  formatGrupoPrecio(grupo: ServicioGrupo): string {
    const sufijo = getTipoCobroUnitSuffix(grupo.tipoCobro);
    if (grupo.minPrecio === grupo.maxPrecio) {
      return `${this.formatPrecioCorto(grupo.minPrecio)}${sufijo}`;
    }
    return `${this.formatPrecioCorto(grupo.minPrecio)}–${this.formatPrecioCorto(grupo.maxPrecio)}`;
  }

  formatServicioUnidadPrecio(servicio: ServicioCatalogo): string {
    return `${this.formatPrecioCorto(Number(servicio.precio) || 0)}${getTipoCobroUnitSuffix(servicio.tipo_cobro)}`;
  }

  formatItemLabel(item: ServicioSeleccionadoItem): string {
    return formatServicioItemDescripcion(item);
  }

  formatItemTitulo(item: ServicioSeleccionadoItem): string {
    return formatServicioNombreCompleto({ nombre: item.nombre, variante: item.variante });
  }

  formatServicioTitulo(servicio: ServicioCatalogo): string {
    return formatServicioNombreCompleto(servicio);
  }

  setFechaOffset(dias: number): void {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dias);
    const localIso = formatLocalDateFromInput(target);
    this.form.patchValue({ fecha_entrega_estimada: localIso });
    this.fechaEntrega.set(localIso);
  }

  isFechaOffsetActivo(dias: number): boolean {
    const current = parseLocalDateInput(this.fechaEntrega());
    if (!current) {
      return false;
    }
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dias);
    return (
      current.getFullYear() === target.getFullYear() &&
      current.getMonth() === target.getMonth() &&
      current.getDate() === target.getDate()
    );
  }

  aplicarPresetAnticipo(tipo: 'cero' | 'total' | 'mitad'): void {
    const maxPendiente = this.saldoMaximoPendiente();
    if (tipo === 'cero') {
      this.form.patchValue({ saldo_pendiente: 0 });
    } else if (tipo === 'total') {
      this.form.patchValue({ saldo_pendiente: maxPendiente });
    } else {
      this.form.patchValue({ saldo_pendiente: Math.round(maxPendiente / 2) });
    }
  }

  displayCliente(cliente: Cliente | string | null): string {
    if (typeof cliente === 'string') {
      return cliente;
    }
    return cliente && cliente.nombre ? cliente.nombre : '';
  }

  onClienteOptionSelected(event: MatAutocompleteSelectedEvent): void {
    const value: unknown = event.option.value;
    if (isClienteRecord(value)) {
      this.selectCliente(value);
    }
  }

  selectCliente(cliente: Cliente): void {
    const cambioCliente = this.clientePrevioId !== null && this.clientePrevioId !== cliente.id;
    this.clientePrevioId = cliente.id;
    this.selectedCliente.set(cliente);
    this.form.patchValue({
      cliente_nombre: cliente.nombre,
      cliente_telefono: cliente.telefono,
      cliente_id: cliente.id,
    });
    this.form.controls.cliente_nombre.disable();
    this.form.controls.cliente_telefono.disable();

    const dirCliente = (cliente.direccion || '').trim();
    if (!this.form.controls.direccion_entrega.value.trim() || cambioCliente) {
      this.ultimoTextoDireccionEscrito = dirCliente;
      this.form.patchValue({ direccion_entrega: dirCliente });
    }
    if (
      !coordenadasValidas(this.entregaLat(), this.entregaLng()) ||
      cambioCliente
    ) {
      if (coordenadasValidas(cliente.latitud, cliente.longitud)) {
        this.entregaLat.set(cliente.latitud!);
        this.entregaLng.set(cliente.longitud!);
      } else if (cambioCliente) {
        this.entregaLat.set(null);
        this.entregaLng.set(null);
      }
    }
    this.formInvalid.set(this.form.invalid);
  }

  clearCliente(): void {
    this.selectedCliente.set(null);
    this.clientePrevioId = null;
    this.clientesFiltrados.set([]);
    this.form.patchValue({ cliente_nombre: '', cliente_telefono: '', cliente_id: '' });
    if (!this.isEdit()) {
      this.ultimoTextoDireccionEscrito = '';
      this.ultimaDireccionSeleccionada = '';
      this.form.patchValue({ direccion_entrega: '' });
      this.entregaLat.set(null);
      this.entregaLng.set(null);
    }
    this.form.controls.cliente_nombre.enable();
    this.form.controls.cliente_telefono.enable();
    this.formInvalid.set(this.form.invalid);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files || input.files.length === 0) {
      return;
    }

    const listaArchivos = Array.from(input.files);
    input.value = '';

    for (const rawFile of listaArchivos) {
      const comprimido = await this.comprimirImagenCliente(rawFile);
      const previewUrl = URL.createObjectURL(comprimido);
      this.fotos.update((prev) => [...prev, { file: comprimido, url: previewUrl }]);
    }
  }

  async removeFoto(index: number): Promise<void> {
    const foto = this.fotos()[index];
    if (!foto) {
      return;
    }

    const currentPedidoId = this.pedidoId();
    if (foto.id && currentPedidoId) {
      const dialogData: ConfirmDialogData = {
        title: 'Eliminar evidencia',
        message: '¿Estás seguro de eliminar esta evidencia permanentemente?',
        icon: 'delete_forever',
        color: 'warn',
      };

      const dialogRef = this.dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean | undefined>(
        ConfirmDialogComponent,
        {
          data: dialogData,
          width: '360px',
          panelClass: 'custom-modal-panel',
        }
      );

      const confirmacion = await firstValueFrom(dialogRef.afterClosed());
      if (!confirmacion) {
        return;
      }

      this.deletingFotoIndex.set(index);
      try {
        await this.api.deleteEvidencia(currentPedidoId, foto.id);
        this.snack.open('Evidencia eliminada', 'OK', { duration: 2000 });
        this.fotos.update((prev) => prev.filter((_, i) => i !== index));
        this.reconcileLightboxAfterRemoval(index);
      } catch {
        this.snack.open('Error al eliminar evidencia', 'Cerrar');
      } finally {
        this.deletingFotoIndex.set(null);
      }
      return;
    }

    if (foto.url.startsWith('blob:')) {
      URL.revokeObjectURL(foto.url);
    }
    this.fotos.update((prev) => prev.filter((_, i) => i !== index));
    this.reconcileLightboxAfterRemoval(index);
  }

  openLightbox(index: number): void {
    if (index < 0 || index >= this.fotos().length) {
      return;
    }
    this.lightboxIndex.set(index);
  }

  closeLightbox(): void {
    this.lightboxIndex.set(null);
  }

  prevLightbox(): void {
    const total = this.fotos().length;
    if (this.lightboxIndex() === null || total <= 1) {
      return;
    }
    this.lightboxIndex.update((i) => (i === null ? null : (i - 1 + total) % total));
  }

  nextLightbox(): void {
    const total = this.fotos().length;
    if (this.lightboxIndex() === null || total <= 1) {
      return;
    }
    this.lightboxIndex.update((i) => (i === null ? null : (i + 1) % total));
  }

  onLightboxBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeLightbox();
    }
  }

  async loadSucursales(): Promise<void> {
    try {
      this.sucursales.set(await this.api.listSucursales({ activo: 1 }));
    } catch {
      // Manejado globalmente por ApiClientService
    }
  }

  async loadCategoriasIngreso(): Promise<void> {
    try {
      const cats = await this.api.listCategorias('ingreso');
      const activas = cats.filter((c) => c.activo !== false);
      const lista = activas.length > 0 ? activas : cats;
      this.categoriasIngreso.set(lista);

      if (!this.categoriaIngresoId() && lista.length > 0) {
        this.categoriaIngresoId.set(lista.length > 1 ? lista[1].id : lista[0].id);
      }
    } catch {
      // El backend aplica categoria por defecto si falla la precarga
    }
  }

  async loadServiciosCatalogo(): Promise<void> {
    try {
      const lista = await this.api.listServicios({ activo: 1 }, { silentError: true });
      const activos = Array.isArray(lista) ? lista.filter((s) => s.activo !== false) : [];
      this.serviciosCatalogo.set(activos);
      this.inicializarSeleccionCatalogo(activos);
    } catch {
      this.serviciosCatalogo.set([]);
    }
  }

  async loadServiciosExtras(): Promise<void> {
    if (typeof this.api.listServiciosExtras !== 'function') {
      return;
    }
    try {
      const lista = await this.api.listServiciosExtras({ activo: 1 }, { silentError: true });
      const activos = Array.isArray(lista) ? lista.filter((e) => e.activo !== false) : [];
      this.serviciosExtras.set(activos);
    } catch {
      this.serviciosExtras.set([]);
    }
  }

  isExtraAplicado(extraId: string): boolean {
    return this.extrasAplicados().some((e) => e.id === extraId);
  }

  getExtraAplicado(extraId: string): PedidoExtraAplicado | null {
    return this.extrasAplicados().find((e) => e.id === extraId) ?? null;
  }

  getExtraPreviewMonto(extra: ServicioExtraCatalogo): { aplicable: boolean; monto: number; cantidadKg: number | null } {
    const aplicado = this.getExtraAplicado(extra.id);
    if (aplicado) {
      return {
        aplicable: true,
        monto: aplicado.monto,
        cantidadKg: aplicado.cantidad_kg ?? null,
      };
    }
    return calcularExtraPedido(extra, this.kilosEfectivosPedido());
  }

  toggleExtraPedido(extra: ServicioExtraCatalogo): void {
    const actuales = this.extrasAplicados();
    const existente = actuales.find((e) => e.id === extra.id);

    if (existente) {
      const nuevos = actuales.filter((e) => e.id !== extra.id);
      this.aplicarCambioExtras(actuales, nuevos);
      return;
    }

    const calc = calcularExtraPedido(extra, this.kilosEfectivosPedido());
    if (!calc.aplicable) {
      this.snack.open(
        `Agrega primero los kilos del pedido para calcular "${extra.nombre}" por kilogramo.`,
        'OK',
        { duration: 3000 }
      );
      return;
    }

    const nuevo: PedidoExtraAplicado = {
      id: extra.id,
      nombre: extra.nombre,
      tipo_cobro: extra.tipo_cobro,
      precio_unitario: Number(extra.precio) || 0,
      cantidad_kg: calc.cantidadKg,
      monto: calc.monto,
      ...(extra.requiere_direccion ? { requiere_direccion: true } : {}),
      origen: 'admin',
      agregado_at: new Date().toISOString(),
    };
    this.aplicarCambioExtras(actuales, [...actuales, nuevo]);
    if (
      extra.requiere_direccion &&
      !this.form.controls.direccion_entrega.value.trim() &&
      this.selectedCliente()?.direccion?.trim()
    ) {
      this.form.patchValue({ direccion_entrega: this.selectedCliente()!.direccion!.trim() });
    }
    if (
      extra.requiere_direccion &&
      !coordenadasValidas(this.entregaLat(), this.entregaLng()) &&
      coordenadasValidas(this.selectedCliente()?.latitud, this.selectedCliente()?.longitud)
    ) {
      this.entregaLat.set(this.selectedCliente()!.latitud!);
      this.entregaLng.set(this.selectedCliente()!.longitud!);
    }
  }

  onUbicacionCoordsChange(ev: UbicacionCoordsEvent): void {
    this.entregaLat.set(ev.lat);
    this.entregaLng.set(ev.lng);
  }

  displayDireccion = (valor: string | DireccionSugerencia | null | undefined): string => {
    if (!valor) return '';
    return typeof valor === 'string' ? valor : valor.direccion_completa;
  };

  onDireccionSugeridaSelected(event: MatAutocompleteSelectedEvent): void {
    const sug = event.option.value as DireccionSugerencia | null | undefined;
    if (!sug || typeof sug !== 'object') return;
    const baseDir = (sug.direccion_completa || sug.titulo || '').trim();
    const numEscrito = extraerNumeroDomicilio(
      this.ultimoTextoDireccionEscrito,
      sug.titulo,
      sug.subtitulo
    );
    const dir = numEscrito ? aplicarNumeroADireccion(baseDir, numEscrito.numero) : baseDir;
    this.ultimaDireccionSeleccionada = dir;
    this.ultimoTextoDireccionEscrito = dir;
    this.form.controls.direccion_entrega.setValue(dir, { emitEvent: false });
    this.direccionEntregaSignal.set(dir);
    if (coordenadasValidas(sug.lat, sug.lng)) {
      this.entregaLat.set(sug.lat);
      this.entregaLng.set(sug.lng);
    }
    this.direccionesSugeridas.set([]);
  }

  onDireccionDetectadaPorGps(dir: string): void {
    const clean = (dir || '').trim();
    if (!clean) return;
    this.ultimaDireccionSeleccionada = clean;
    this.ultimoTextoDireccionEscrito = clean;
    this.form.controls.direccion_entrega.setValue(clean, { emitEvent: false });
    this.direccionEntregaSignal.set(clean);
    this.direccionesSugeridas.set([]);
  }

  async guardarUbicacionEnCliente(): Promise<void> {
    const cli = this.selectedCliente();
    if (!cli?.id || this.guardandoUbicacionCliente()) return;
    const dir = this.direccionEntregaSignal().trim();
    const lat = this.entregaLat();
    const lng = this.entregaLng();
    const hasCoords = coordenadasValidas(lat, lng);
    if (!dir && !hasCoords) return;

    this.guardandoUbicacionCliente.set(true);
    try {
      const patch: Partial<Cliente> = {
        ...(dir ? { direccion: dir } : {}),
        latitud: hasCoords ? lat : null,
        longitud: hasCoords ? lng : null,
      };
      const updated = await this.api.updateCliente(cli.id, patch);
      this.selectedCliente.set({ ...cli, ...updated, ...patch });
      this.snack.open(`Ubicación guardada en ${cli.nombre}`, 'OK', { duration: 2500 });
    } catch {
      this.snack.open('No se pudo guardar la ubicación del cliente', 'Cerrar', { duration: 3000 });
    } finally {
      this.guardandoUbicacionCliente.set(false);
    }
  }

  configurarUbicacionSucursalActual(): void {
    const suc = this.sucursalActual();
    if (!suc) return;
    this.dialog.open<UbicacionMapaDialogComponent, UbicacionMapaDialogData>(
      UbicacionMapaDialogComponent,
      {
        width: '420px',
        maxWidth: '94vw',
        maxHeight: '92dvh',
        panelClass: 'ubicacion-mapa-panel',
        data: {
          titulo: suc.nombre,
          subtitulo: 'Ubicación de la sucursal (origen para ruta en moto)',
          direccion: suc.direccion || null,
          lat: suc.latitud ?? null,
          lng: suc.longitud ?? null,
          permitirActualizarGps: true,
          abrirMapaDirecto: true,
          onGuardarGps: async (coords, dirFinal) => {
            const dirClean = (dirFinal || '').trim();
            const patch: Partial<Sucursal> = {
              latitud: coords.lat,
              longitud: coords.lng,
              ...(dirClean ? { direccion: dirClean } : {}),
            };
            const updated = await this.api.updateSucursal(suc.id, patch);
            this.sucursales.update((list) =>
              list.map((s) => (s.id === suc.id ? { ...s, ...updated, ...patch } : s))
            );
            this.snack.open(`Ubicación de ${suc.nombre} guardada`, 'OK', { duration: 2500 });
          },
        },
      }
    );
  }

  quitarExtraAplicadoPorId(extraId: string): void {
    const actuales = this.extrasAplicados();
    const existente = actuales.find((e) => e.id === extraId);
    if (!existente) return;
    this.aplicarCambioExtras(
      actuales,
      actuales.filter((e) => e.id !== extraId)
    );
  }

  seleccionarCategoriaIngreso(id: string): void {
    this.categoriaIngresoId.set(id);
    this.mostrarSelectorCategoria.set(false);
  }

  async loadPedido(id: string): Promise<void> {
    this.loading.set(true);
    try {
      const pedido = await this.api.getPedido(id);
      if (!pedido) {
        throw new Error('Pedido no encontrado');
      }

      this.pedidoCargado.set(pedido);
      this.currentFolio.set(pedido.folio || '');
      this.estadoOriginal.set(pedido.estado);

      const totalVal = Number(pedido.monto_total) || 0;
      const pendienteVal = Number(pedido.saldo_pendiente) || 0;
      const descuentoVal = Number(pedido.descuento_aplicado) || 0;
      this.montoPagadoInicial.set(Math.max(0, totalVal - descuentoVal - pendienteVal));
      this.descuentoInicial.set(descuentoVal);

      const kilosInicial = Number(pedido.kilos_base) || 0;
      const extrasInicial = Array.isArray(pedido.extras_aplicados) ? pedido.extras_aplicados : [];
      const dirInicial = (pedido.direccion_entrega || pedido.cliente_direccion || '').trim();
      const latInicial =
        pedido.entrega_lat != null ? pedido.entrega_lat : (pedido.cliente_lat ?? null);
      const lngInicial =
        pedido.entrega_lng != null ? pedido.entrega_lng : (pedido.cliente_lng ?? null);
      this.kilosBaseInicial.set(kilosInicial);
      this.extrasAplicados.set(extrasInicial);
      this.entregaLat.set(latInicial);
      this.entregaLng.set(lngInicial);
      this.teniaExtrasIniciales = extrasInicial.length > 0;
      this.teniaDireccionInicial = (pedido.direccion_entrega || '').trim().length > 0;
      this.teniaCoordsIniciales = coordenadasValidas(pedido.entrega_lat, pedido.entrega_lng);
      this.ultimoTextoDireccionEscrito = dirInicial;
      this.ultimaDireccionSeleccionada = dirInicial;

      const evidencias = await this.api.listEvidencias(id);
      const fechaLocal =
        formatLocalDateFromInput(pedido.fecha_entrega_estimada) ||
        formatLocalDateFromInput(new Date());

      this.form.patchValue(
        {
          cliente_nombre: pedido.cliente_nombre || '',
          cliente_telefono: pedido.cliente_telefono || '',
          cliente_id: pedido.cliente_id || '',
          sucursal_id: pedido.sucursal_id || '',
          descripcion: pedido.descripcion || '',
          monto_total: totalVal,
          saldo_pendiente: pendienteVal,
          fecha_entrega_estimada: fechaLocal,
          estado: pedido.estado,
          direccion_entrega: dirInicial,
        },
        { emitEvent: false }
      );

      if (pedido.cliente_id) {
        const fallbackCliente: Cliente = {
          id: pedido.cliente_id,
          nombre: pedido.cliente_nombre || '',
          telefono: pedido.cliente_telefono || '',
          permite_whatsapp: true,
          frecuencia_recordatorio: 0,
          monedero: 0,
        };
        try {
          const clienteReal = await this.api.getCliente(pedido.cliente_id);
          const resolved = clienteReal ?? fallbackCliente;
          this.selectedCliente.set(resolved);
          this.clientePrevioId = resolved.id;
          if (!this.form.controls.direccion_entrega.value.trim() && resolved.direccion?.trim()) {
            this.form.patchValue({ direccion_entrega: resolved.direccion.trim() }, { emitEvent: false });
          }
          if (
            !coordenadasValidas(this.entregaLat(), this.entregaLng()) &&
            coordenadasValidas(resolved.latitud, resolved.longitud)
          ) {
            this.entregaLat.set(resolved.latitud!);
            this.entregaLng.set(resolved.longitud!);
          }
        } catch {
          this.selectedCliente.set(fallbackCliente);
          this.clientePrevioId = fallbackCliente.id;
        }

        this.form.controls.cliente_nombre.disable({ emitEvent: false });
        this.form.controls.cliente_telefono.disable({ emitEvent: false });
      }

      this.syncFormSignals();
      this.fotos.set(
        evidencias.map((ev) => ({
          url: ev.url,
          id: ev.id,
        }))
      );
    } catch {
      this.snack.open('Error al cargar pedido', 'Cerrar');
      this.location.back();
    } finally {
      this.loading.set(false);
    }
  }

  abrirModalTicketActual(): void {
    const base = this.pedidoCargado();
    if (!base) {
      return;
    }
    const v = this.form.getRawValue();
    const sucursalNombre =
      this.sucursales().find((s) => s.id === v.sucursal_id)?.nombre || base.sucursal_nombre;
    const pedidoVista: Pedido = {
      ...base,
      cliente_nombre: v.cliente_nombre || base.cliente_nombre,
      cliente_telefono: v.cliente_telefono || base.cliente_telefono,
      descripcion: v.descripcion || base.descripcion,
      monto_total: Number(v.monto_total || 0),
      saldo_pendiente: Number(v.saldo_pendiente || 0),
      fecha_entrega_estimada:
        formatLocalDateFromInput(v.fecha_entrega_estimada) || base.fecha_entrega_estimada,
      sucursal_nombre: sucursalNombre,
    };

    this.dialog.open<TicketDialogComponent, TicketDialogData>(TicketDialogComponent, {
      data: { pedido: pedidoVista, esCreacion: false },
      width: '390px',
    });
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formInvalid.set(true);
      this.submitAttempted.set(true);
      return;
    }
    if (this.saving()) {
      return;
    }

    const v = this.form.getRawValue();
    const esEntregado = v.estado === 'entregado';
    const esListo = v.estado === 'listo';
    const montoTotal = Number(v.monto_total) || 0;
    const saldoPend = Number(v.saldo_pendiente) || 0;
    const anticipo = Math.max(0, montoTotal - this.descuentoInicial() - saldoPend);
    const nombreCliente = v.cliente_nombre || 'Cliente';
    const telefonoCliente = v.cliente_telefono || '';

    let montoCobradoEntrega = 0;
    let metodoCobroEntrega: MetodoPago | undefined;
    let categoriaCobroEntrega: string | null | undefined;
    let guardarGpsEntrega: { lat: number; lng: number } | undefined;

    if (
      this.isEdit() &&
      esEntregado &&
      this.estadoOriginal() !== 'entregado' &&
      (saldoPend > 0 || this.tieneExtraDomicilio())
    ) {
      const esDom = this.tieneExtraDomicilio();
      const dialogRef = this.dialog.open<
        EntregaDialogComponent,
        EntregaDialogData,
        EntregaDialogResponse | undefined
      >(EntregaDialogComponent, {
        data: {
          nombreCliente,
          folio: this.currentFolio(),
          saldoPendiente: saldoPend,
          montoTotal,
          ...(esDom
            ? {
                clienteId: v.cliente_id || null,
                direccionEntrega: (v.direccion_entrega || '').trim() || this.selectedCliente()?.direccion || null,
                clienteLat: this.entregaLat() ?? this.selectedCliente()?.latitud ?? null,
                clienteLng: this.entregaLng() ?? this.selectedCliente()?.longitud ?? null,
                esDomicilio: true,
              }
            : {}),
        },
        disableClose: true,
        width: '400px',
        panelClass: 'custom-modal-panel',
      });

      const decision = await firstValueFrom(dialogRef.afterClosed());
      if (!decision) {
        return;
      }

      if (decision.accion === 'cobrar' && saldoPend > 0) {
        montoCobradoEntrega = saldoPend;
        metodoCobroEntrega = decision.metodoPago || 'efectivo';
        categoriaCobroEntrega = decision.categoriaIngresoId;
      }
      if (decision.ubicacionGps) {
        guardarGpsEntrega = decision.ubicacionGps;
        this.entregaLat.set(decision.ubicacionGps.lat);
        this.entregaLng.set(decision.ubicacionGps.lng);
      }
    }

    this.saving.set(true);

    try {
      let clientId = v.cliente_id;
      const direccionClean = (v.direccion_entrega || '').trim();
      const latGuardar = this.entregaLat();
      const lngGuardar = this.entregaLng();
      const tieneCoordsGuardar = coordenadasValidas(latGuardar, lngGuardar);

      if (!clientId) {
        const nuevoCliente = await this.api.createCliente({
          nombre: v.cliente_nombre || '',
          telefono: v.cliente_telefono || '',
          permite_whatsapp: true,
          apto_promociones: false,
          ...(direccionClean.length > 0 ? { direccion: direccionClean } : {}),
          ...(tieneCoordsGuardar ? { latitud: latGuardar, longitud: lngGuardar } : {}),
        });
        clientId = nuevoCliente.id;
      } else {
        const cliActual = this.selectedCliente();
        const dirCambio =
          direccionClean.length > 0 && direccionClean !== (cliActual?.direccion || '').trim();
        const coordsCambiaron =
          tieneCoordsGuardar &&
          (latGuardar !== (cliActual?.latitud ?? null) || lngGuardar !== (cliActual?.longitud ?? null));
        if (dirCambio || coordsCambiaron) {
          const cliPatch: Partial<Cliente> = {};
          if (dirCambio) cliPatch.direccion = direccionClean;
          if (coordsCambiaron) {
            cliPatch.latitud = latGuardar;
            cliPatch.longitud = lngGuardar;
          }
          try {
            await this.api.updateCliente(clientId, cliPatch);
          } catch {
            // No bloquear guardado del pedido si falla sincronizacion opcional de ubicacion del cliente
          }
        }
      }

      // Envia fecha local YYYY-MM-DD sin pasar por toISOString para evitar desfase UTC
      const fechaEntregaIso = formatLocalDateFromInput(v.fecha_entrega_estimada) || undefined;
      const sucursalNombre =
        this.sucursales().find((s) => s.id === v.sucursal_id)?.nombre || 'Mostrador';
      let resultadoPedido: Pedido;

      const currentPedidoId = this.pedidoId();
      const kilosGuardar = this.kilosEfectivosPedido();
      const extrasGuardar = this.extrasAplicados();

      if (this.isEdit() && currentPedidoId) {
        const updatePayload: PedidoUpdatePayload = {
          descripcion: v.descripcion || '',
          sucursal_id: v.sucursal_id,
          monto_total: montoTotal,
          saldo_pendiente: saldoPend,
          fecha_entrega_estimada: fechaEntregaIso,
          estado: v.estado || 'recibido',
          ...(kilosGuardar > 0 ? { kilos_base: kilosGuardar } : {}),
          ...(extrasGuardar.length > 0 || this.teniaExtrasIniciales
            ? { extras_aplicados: extrasGuardar }
            : {}),
          ...(direccionClean.length > 0 || this.teniaDireccionInicial
            ? { direccion_entrega: direccionClean || null }
            : {}),
          ...(tieneCoordsGuardar
            ? { entrega_lat: latGuardar, entrega_lng: lngGuardar }
            : this.teniaCoordsIniciales
              ? { entrega_lat: null, entrega_lng: null }
              : {}),
          ...(guardarGpsEntrega ? { guardar_ubicacion_cliente: true } : {}),
        };
        if (montoCobradoEntrega > 0) {
          updatePayload.monto_cobrado = montoCobradoEntrega;
          updatePayload.metodo_pago = metodoCobroEntrega;
          if (categoriaCobroEntrega) {
            updatePayload.categoria_ingreso_id = categoriaCobroEntrega;
          }
        }
        resultadoPedido = await this.api.updatePedido(currentPedidoId, updatePayload);
      } else {
        const createPayload: PedidoCreatePayload = {
          cliente_id: clientId,
          sucursal_id: v.sucursal_id,
          descripcion: v.descripcion || '',
          monto_total: montoTotal,
          saldo_pendiente: saldoPend,
          fecha_entrega_estimada: fechaEntregaIso,
          registrar_pago: anticipo > 0,
          metodo_pago: anticipo > 0 ? this.metodoPago() : null,
          ...(anticipo > 0 && this.categoriaIngresoId()
            ? { categoria_ingreso_id: this.categoriaIngresoId() }
            : {}),
          ...(kilosGuardar > 0 ? { kilos_base: kilosGuardar } : {}),
          ...(extrasGuardar.length > 0 ? { extras_aplicados: extrasGuardar } : {}),
          ...(direccionClean.length > 0 ? { direccion_entrega: direccionClean } : {}),
          ...(tieneCoordsGuardar ? { entrega_lat: latGuardar, entrega_lng: lngGuardar } : {}),
        };
        resultadoPedido = await this.api.createPedido(createPayload);
      }

      const pedidoIdFinal = resultadoPedido.id;
      const nuevasFotos = this.fotos().filter(
        (foto): foto is FotoPreview & { file: File } => Boolean(foto.file)
      );
      if (pedidoIdFinal && nuevasFotos.length > 0) {
        const uploads = nuevasFotos.map((foto) =>
          this.api.uploadEvidencia(pedidoIdFinal, foto.file, 'ingreso', v.evidencia_nota || '')
        );
        await Promise.all(uploads);
      }

      const pedidoEnriquecido: Pedido = {
        ...resultadoPedido,
        cliente_nombre: nombreCliente,
        cliente_telefono: telefonoCliente,
        sucursal_nombre: sucursalNombre,
        descripcion: v.descripcion || resultadoPedido.descripcion,
      };

      if (!this.isEdit()) {
        const etiquetaMetodo =
          anticipo > 0 ? this.metodosPago.find((m) => m.id === this.metodoPago())?.label : undefined;

        if (this.ticketService.autoPrintEnabled) {
          await this.ticketService.imprimirTicket({
            ...pedidoEnriquecido,
            metodo_pago_texto: etiquetaMetodo,
          });
        }

        const ticketRef = this.dialog.open<TicketDialogComponent, TicketDialogData>(
          TicketDialogComponent,
          {
            data: {
              pedido: pedidoEnriquecido,
              esCreacion: true,
              metodoPagoTexto: etiquetaMetodo,
            },
            width: '390px',
          }
        );

        await firstValueFrom(ticketRef.afterClosed());
        await this.router.navigateByUrl('/pedidos');
        return;
      }

      if (esEntregado && this.estadoOriginal() !== 'entregado') {
        const msjEntrega =
          montoCobradoEntrega > 0
            ? `Pedido entregado y cobro de $${montoCobradoEntrega.toFixed(2)} registrado en caja`
            : saldoPend > 0
              ? 'Pedido entregado. Saldo registrado en Deudas'
              : 'Pedido entregado';
        this.snack.open(msjEntrega, 'OK', { duration: 3500 });
        await this.router.navigateByUrl('/pedidos');
        return;
      }

      if (esListo && this.estadoOriginal() !== 'listo') {
        if (resultadoPedido.whatsapp_disparado) {
          this.snack.open(
            `Pedido ${resultadoPedido.folio} LISTO y cliente notificado por WhatsApp`,
            'OK',
            { duration: 3500 }
          );
          await this.router.navigateByUrl('/pedidos');
          return;
        }

        if (telefonoCliente) {
          const dialogRef = this.dialog.open<
            AccionPedidoDialogComponent,
            AccionPedidoDialogData,
            string | undefined
          >(AccionPedidoDialogComponent, {
            data: {
              titulo: 'Pedido listo',
              mensaje: `El pedido ${resultadoPedido.folio} para ${nombreCliente} está listo. ¿Deseas avisarle por WhatsApp?`,
              acciones: [
                {
                  texto: 'Avisar por WhatsApp',
                  icono: 'chat',
                  valor: 'whatsapp',
                  color: 'whatsapp',
                },
              ],
            },
            disableClose: true,
            width: '400px',
            panelClass: 'custom-modal-panel',
          });

          const accion = await firstValueFrom(dialogRef.afterClosed());
          if (accion === 'whatsapp') {
            this.pedidoActions.sendWhatsapp({ ...pedidoEnriquecido, estado: 'listo' });
          }
        }
        await this.router.navigateByUrl('/pedidos');
        return;
      }

      this.snack.open('Pedido actualizado', 'OK', { duration: 2500 });
      await this.router.navigateByUrl('/pedidos');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Ocurrió un problema';
      this.snack.open('Error: ' + msg, 'Cerrar');
    } finally {
      this.saving.set(false);
    }
  }

  setStatus(estado: Pedido['estado']): void {
    this.form.patchValue({ estado });
  }

  cancelar(): void {
    this.location.back();
  }

  private syncFormSignals(): void {
    const v = this.form.getRawValue();
    this.montoTotal.set(Number(v.monto_total) || 0);
    this.saldoPendiente.set(Number(v.saldo_pendiente) || 0);
    this.fechaEntrega.set(formatLocalDateFromInput(v.fecha_entrega_estimada));
    this.estadoActual.set(v.estado || 'recibido');
    this.sucursalSeleccionada.set(v.sucursal_id || '');
    this.descripcionSignal.set(v.descripcion || '');
    this.direccionEntregaSignal.set(v.direccion_entrega || '');
    this.formInvalid.set(this.form.invalid);
  }

  private inicializarSeleccionCatalogo(servicios: readonly ServicioCatalogo[]): void {
    if (servicios.length === 0) {
      this.servicioKiloSeleccionadoId.set(null);
      this.grupoSeleccionadoKey.set(null);
      return;
    }

    const catActual = this.categoriaActiva();
    if (!servicios.some((s) => s.categoria === catActual)) {
      const primeraDisponible = SERVICIO_CATEGORIAS.find((meta) =>
        servicios.some((s) => s.categoria === meta.key)
      );
      if (primeraDisponible) {
        this.categoriaActiva.set(primeraDisponible.key);
      }
    }

    const serviciosKilo = this.serviciosPorKilo();
    if (serviciosKilo.length > 0) {
      const primeroKilo = serviciosKilo[0];
      this.servicioKiloSeleccionadoId.set(primeroKilo.id);
      const minimo =
        typeof primeroKilo.minimo_kg === 'number' && primeroKilo.minimo_kg > 0
          ? primeroKilo.minimo_kg
          : DEFAULT_KILOS_CATALOGO;
      this.kilosCatalogo.set(minimo);
    } else {
      this.servicioKiloSeleccionadoId.set(null);
    }

    const grupos = this.gruposDeCategoriaActiva();
    this.grupoSeleccionadoKey.set(
      grupos.length === 1 && grupos[0].tieneVariantes ? grupos[0].key : null
    );
  }

  private aplicarCambioItems(nuevosItems: ServicioSeleccionadoItem[]): void {
    const anteriorSubtotal = round2(
      this.itemsSeleccionados().reduce((acc, item) => acc + item.subtotal, 0)
    );
    const nuevoSubtotal = round2(nuevosItems.reduce((acc, item) => acc + item.subtotal, 0));
    const deltaMonto = round2(nuevoSubtotal - anteriorSubtotal);

    this.itemsSeleccionados.set(nuevosItems);

    const nuevoResumen = buildResumenDescripcionItems(nuevosItems);
    const descActual = this.form.controls.descripcion.value || '';
    const nuevaDesc = sincronizarDescripcionConItems(
      descActual,
      this.ultimoResumenCatalogo,
      nuevoResumen
    );
    this.ultimoResumenCatalogo = nuevoResumen;

    if (deltaMonto !== 0) {
      const montoActual = Number(this.form.controls.monto_total.value) || 0;
      const nuevoMontoTotal = Math.max(0, round2(montoActual + deltaMonto));
      this.form.patchValue({
        descripcion: nuevaDesc,
        monto_total: nuevoMontoTotal,
      });
    } else {
      this.form.patchValue({ descripcion: nuevaDesc });
    }

    this.recalcularExtrasPorKg();
  }

  private aplicarCambioExtras(
    actuales: readonly PedidoExtraAplicado[],
    nuevos: PedidoExtraAplicado[]
  ): void {
    const subtotalPrev = round2(actuales.reduce((acc, e) => acc + (Number(e.monto) || 0), 0));
    const subtotalNext = round2(nuevos.reduce((acc, e) => acc + (Number(e.monto) || 0), 0));
    const delta = round2(subtotalNext - subtotalPrev);

    this.extrasAplicados.set(nuevos);
    const nuevaDesc = reconciliarDescripcionConExtras(
      this.form.controls.descripcion.value || '',
      actuales,
      nuevos
    );

    if (delta !== 0) {
      const montoActual = Number(this.form.controls.monto_total.value) || 0;
      const nuevoMonto = Math.max(0, round2(montoActual + delta));
      this.form.patchValue({ descripcion: nuevaDesc, monto_total: nuevoMonto });
    } else {
      this.form.patchValue({ descripcion: nuevaDesc });
    }
  }

  private recalcularExtrasPorKg(): void {
    const actuales = this.extrasAplicados();
    if (!actuales.some((e) => e.tipo_cobro === 'kg')) {
      return;
    }
    const kg = this.kilosEfectivosPedido();
    if (kg <= 0) {
      return;
    }
    let cambio = false;
    const recalculados = actuales.map((extra) => {
      if (extra.tipo_cobro !== 'kg') return extra;
      if (extra.cantidad_kg === kg) return extra;
      cambio = true;
      return {
        ...extra,
        cantidad_kg: kg,
        monto: round2(extra.precio_unitario * kg),
      };
    });
    if (cambio) {
      this.aplicarCambioExtras(actuales, recalculados);
    }
  }

  private reconcileLightboxAfterRemoval(removedIndex: number): void {
    const current = this.lightboxIndex();
    if (current === null) {
      return;
    }
    const remaining = this.fotos().length;
    if (remaining === 0) {
      this.lightboxIndex.set(null);
    } else if (current >= remaining) {
      this.lightboxIndex.set(remaining - 1);
    } else if (removedIndex < current) {
      this.lightboxIndex.set(current - 1);
    }
  }

  private readStorage(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignora restricciones de almacenamiento privado del navegador
    }
  }

  private readStoredTarifaKg(): number {
    const parsed = Number(this.readStorage(STORAGE_TARIFA_KG) || 0);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private comprimirImagenCliente(file: File): Promise<File> {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        resolve(file);
        return;
      }

      const img = new Image();
      const objUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        let width = img.naturalWidth;
        let height = img.naturalHeight;

        if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
          if (width >= height) {
            height = Math.round((height * MAX_IMAGE_DIM) / width);
            width = MAX_IMAGE_DIM;
          } else {
            width = Math.round((width * MAX_IMAGE_DIM) / height);
            height = MAX_IMAGE_DIM;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const cleanName = file.name.replace(/\.[^.]+$/, '') + '.webp';
            resolve(new File([blob], cleanName, { type: 'image/webp' }));
          },
          'image/webp',
          0.8
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(file);
      };

      img.src = objUrl;
    });
  }
}
