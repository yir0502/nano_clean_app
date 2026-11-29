import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef, type MatDialogConfig } from '@angular/material/dialog';
import { MatSnackBar, type MatSnackBarConfig } from '@angular/material/snack-bar';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { EMPTY, type Observable, of } from 'rxjs';
import { ApiClientService } from '../../../core/api-client.service';
import type {
  CategoriaServicio, SeedServiciosResponse, ServicioCatalogo,
  ServicioCreatePayload, ServicioUpdatePayload, TipoCobroServicio,
} from '../../../core/models';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import {
  VARIANTES_SUGERIDAS, agruparServiciosPorNombre, buildResumenDescripcionItems,
  calcularCobroPorKilo, formatServicioItemDescripcion, formatServicioNombreCompleto,
  sincronizarDescripcionConItems, type CobroKiloResult, type ServicioSeleccionadoItem,
} from '../../pedidos/servicios-catalogo.helpers';
import { ServicioFormDialogComponent, type ServicioFormDialogData } from './servicio-form-dialog.component';
import { ServiciosCatalogoComponent } from './servicios-catalogo.component';

@Component({ standalone: true, template: '' })
class DummyRouteComponent {}

interface ApiClientStub {
  listServicios: jasmine.Spy<
    (p?: { activo?: number | boolean; categoria?: CategoriaServicio; tipo_cobro?: TipoCobroServicio; q?: string },
     o?: { silentError?: boolean; forceRefresh?: boolean }) => Promise<ServicioCatalogo[]>
  >;
  createServicio: jasmine.Spy<(payload: ServicioCreatePayload) => Promise<ServicioCatalogo>>;
  updateServicio: jasmine.Spy<(id: string, payload: ServicioUpdatePayload) => Promise<ServicioCatalogo>>;
  deleteServicio: jasmine.Spy<(id: string, opts?: { soft?: boolean }) => Promise<{ ok: boolean }>>;
  seedServiciosBase: jasmine.Spy<() => Promise<SeedServiciosResponse>>;
}

interface SnackBarStub {
  open: jasmine.Spy<(msg: string, action?: string, cfg?: MatSnackBarConfig) => { onAction: () => Observable<void> }>;
}

interface DialogStub {
  open: jasmine.Spy<(cmp: unknown, cfg?: MatDialogConfig<unknown>) => { afterClosed: () => Observable<unknown> }>;
}

const dialogRefOf = <R>(res: R): { afterClosed: () => Observable<R> } => ({ afterClosed: () => of(res) });

function queryReq<T extends Element>(root: ParentNode, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Elemento no encontrado: ${sel}`);
  return el;
}

function findBtn(root: ParentNode, sel: string, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll<HTMLButtonElement>(sel)).find((b) => (b.textContent ?? '').includes(text));
  if (!btn) throw new Error(`Boton "${text}" no encontrado en ${sel}`);
  return btn;
}

const setInputVal = (input: HTMLInputElement, value: string): void => { input.value = value; input.dispatchEvent(new Event('input')); };
const setCtrlVal = (root: ParentNode, name: string, value: string): void => setInputVal(queryReq<HTMLInputElement>(root, `input[formControlName="${name}"]`), value);
const setCheckboxVal = (input: HTMLInputElement, checked: boolean): void => { input.checked = checked; input.dispatchEvent(new Event('change')); };

const makeServicio = (overrides: Partial<ServicioCatalogo> = {}): ServicioCatalogo => ({
  id: 'svc-1', org_id: 'org-1', nombre: 'Lavado diario', variante: null, categoria: 'por_kilo',
  tipo_cobro: 'kg', precio: 28, minimo_kg: 3, icono: 'local_laundry_service', orden: 1, activo: true, ...overrides,
});

const makeItem = (overrides: Partial<ServicioSeleccionadoItem> = {}): ServicioSeleccionadoItem => ({
  key: 'svc-1', servicioId: 'svc-1', nombre: 'Lavado diario', variante: null, tipoCobro: 'kg',
  precioUnitario: 28, minimoKg: 3, cantidad: 4, subtotal: 112, aplicoMinimo: false, ...overrides,
});

const mergeServicioPatch = (base: ServicioCatalogo, patch: ServicioUpdatePayload): ServicioCatalogo => ({
  ...base, nombre: patch.nombre ?? base.nombre, categoria: patch.categoria ?? base.categoria,
  variante: patch.variante !== undefined ? patch.variante : base.variante,
  tipo_cobro: patch.tipo_cobro ?? base.tipo_cobro, precio: patch.precio ?? base.precio,
  minimo_kg: patch.minimo_kg !== undefined ? patch.minimo_kg : base.minimo_kg,
  icono: patch.icono ?? base.icono, orden: patch.orden ?? base.orden, activo: patch.activo ?? base.activo,
});

describe('servicios-catalogo.helpers', () => {
  it('calcularCobroPorKilo maneja kilos invalidos, minimoKg, cobro exacto y redondeo a 2 decimales', () => {
    const cases: ReadonlyArray<[number, number, number | null, CobroKiloResult]> = [
      [0, 25, 3, { kilosCapturados: 0, kilosFacturados: 0, aplicoMinimo: false, minimoKg: 3, subtotal: 0 }],
      [-2.5, 25, 3, { kilosCapturados: 0, kilosFacturados: 0, aplicoMinimo: false, minimoKg: 3, subtotal: 0 }],
      [Number.NaN, 25, 3, { kilosCapturados: 0, kilosFacturados: 0, aplicoMinimo: false, minimoKg: 3, subtotal: 0 }],
      [1.5, 25, 3, { kilosCapturados: 1.5, kilosFacturados: 3, aplicoMinimo: true, minimoKg: 3, subtotal: 75 }],
      [1.2, 23.123, 3, { kilosCapturados: 1.2, kilosFacturados: 3, aplicoMinimo: true, minimoKg: 3, subtotal: 69.37 }],
      [3, 25, 3, { kilosCapturados: 3, kilosFacturados: 3, aplicoMinimo: false, minimoKg: 3, subtotal: 75 }],
      [4.2, 25, 3, { kilosCapturados: 4.2, kilosFacturados: 4.2, aplicoMinimo: false, minimoKg: 3, subtotal: 105 }],
      [2.34, 25.33, null, { kilosCapturados: 2.34, kilosFacturados: 2.34, aplicoMinimo: false, minimoKg: null, subtotal: 59.27 }],
      [2.36, 25.33, 0, { kilosCapturados: 2.36, kilosFacturados: 2.36, aplicoMinimo: false, minimoKg: null, subtotal: 59.78 }],
    ];
    for (const [kilos, precio, minKg, expected] of cases) expect(calcularCobroPorKilo(kilos, precio, minKg)).toEqual(expected);
  });

  it('agruparServiciosPorNombre y formatServicioNombreCompleto preservan orden, precios y variantes', () => {
    const grupos = agruparServiciosPorNombre([
      makeServicio({ id: 'c-2', nombre: ' cobija ', variante: 'King', categoria: 'cobijas', tipo_cobro: 'pieza', precio: 140, orden: 3 }),
      makeServicio({ id: 'p-1', nombre: 'Planchado', variante: 'Camisa', categoria: 'otros', tipo_cobro: 'pieza', precio: 35, icono: '', orden: 4 }),
      makeServicio({ id: 'l-1', nombre: 'Lavado diario', variante: null, categoria: 'por_kilo', tipo_cobro: 'kg', precio: 28, orden: 1 }),
      makeServicio({ id: 'c-1', nombre: 'Cobija', variante: 'Individual', categoria: 'cobijas', tipo_cobro: 'pieza', precio: 90, orden: 2 }),
    ]);
    expect(grupos.map((g) => g.nombre)).toEqual(['Lavado diario', 'Cobija', 'Planchado']);
    expect([grupos[0].tieneVariantes, grupos[0].minPrecio, grupos[0].maxPrecio]).toEqual([false, 28, 28]);
    expect([grupos[1].tieneVariantes, grupos[1].minPrecio, grupos[1].maxPrecio, grupos[1].servicios.map((s) => s.id)]).toEqual([
      true, 90, 140, ['c-1', 'c-2'],
    ]);
    expect([grupos[2].tieneVariantes, grupos[2].icono]).toEqual([true, 'checkroom']);
    expect([
      formatServicioNombreCompleto({ nombre: 'Lavado diario', variante: null }),
      formatServicioNombreCompleto({ nombre: '  Cobija  ', variante: '  King  ' }),
      formatServicioNombreCompleto({ nombre: 'Planchado', variante: '   ' }),
      formatServicioNombreCompleto({ nombre: '', variante: 'Express' }),
    ]).toEqual(['Lavado diario', 'Cobija (King)', 'Planchado', 'Express']);
  });

  it('formatServicioItemDescripcion, buildResumenDescripcionItems y sincronizarDescripcionConItems preservan texto manual limpio', () => {
    const kgSinMin = makeItem({ nombre: 'Lavado diario', tipoCobro: 'kg', cantidad: 4.5, aplicoMinimo: false });
    const kgConMin = makeItem({ nombre: 'Lavado', variante: 'Express', tipoCobro: 'kg', cantidad: 1.5, minimoKg: 3, aplicoMinimo: true });
    const parUno = makeItem({ nombre: 'Tenis', variante: 'Adulto', tipoCobro: 'par', cantidad: 1 });
    const parDos = makeItem({ nombre: 'Tenis', variante: 'Adulto', tipoCobro: 'par', cantidad: 2 });
    const pzaUna = makeItem({ nombre: 'Cobija', variante: 'King', tipoCobro: 'pieza', cantidad: 1 });
    const pzaTres = makeItem({ nombre: 'Cobija', variante: 'King', tipoCobro: 'pieza', cantidad: 3 });

    expect([kgSinMin, kgConMin, parUno, parDos, pzaUna, pzaTres].map(formatServicioItemDescripcion)).toEqual([
      '4.5 kg Lavado diario', '1.5 kg Lavado (Express) (mín. 3 kg)', '1 par Tenis (Adulto)',
      '2 pares Tenis (Adulto)', 'Cobija (King)', '3x Cobija (King)',
    ]);
    expect(buildResumenDescripcionItems([kgConMin, parUno, pzaTres])).toBe(
      '1.5 kg Lavado (Express) (mín. 3 kg), 1 par Tenis (Adulto), 3x Cobija (King)'
    );
    const syncCases: ReadonlyArray<[string, string, string, string]> = [
      ['', '', '3 kg Lavado', '3 kg Lavado'],
      ['Sin suavizante,  ', '', '3 kg Lavado', 'Sin suavizante, 3 kg Lavado'],
      ['Urgente, 3 kg Lavado, entregar hoy', '3 kg Lavado', '4 kg Lavado, 1 par Tenis', 'Urgente, 4 kg Lavado, 1 par Tenis, entregar hoy'],
      ['Urgente, 3 kg Lavado, entregar hoy', '3 kg Lavado', '', 'Urgente, entregar hoy'],
      ['Sin suavizante, 3 kg Lavado', '3 kg Lavado', '', 'Sin suavizante'],
      ['3 kg Lavado, entregar hoy', '3 kg Lavado', '', 'entregar hoy'],
      ['3 kg Lavado', '3 kg Lavado', '', ''],
    ];
    for (const [actual, prev, next, expected] of syncCases) expect(sincronizarDescripcionConItems(actual, prev, next)).toBe(expected);
  });
});

describe('ServicioFormDialogComponent', () => {
  let fixture: ComponentFixture<ServicioFormDialogComponent> | null = null;
  let component: ServicioFormDialogComponent;
  let dialogRefStub: { close: jasmine.Spy<(result?: ServicioCreatePayload) => void> };

  afterEach(() => {
    fixture?.destroy();
    fixture = null;
    TestBed.resetTestingModule();
  });

  const getHost = (): HTMLElement => {
    if (!fixture) throw new Error('Fixture no inicializado');
    return fixture.nativeElement as HTMLElement;
  };

  async function setupDialog(data: ServicioFormDialogData | null = null): Promise<void> {
    dialogRefStub = { close: jasmine.createSpy('close') };
    await TestBed.configureTestingModule({
      imports: [ServicioFormDialogComponent],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: dialogRefStub },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ServicioFormDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('en creacion cambia tipo_cobro e icono segun categoria, aplica chips sugeridos y muestra minimo_kg solo con kg', async () => {
    await setupDialog({ defaultCategoria: 'por_kilo' });
    const host = getHost();
    expect([component.selectedTipoCobro(), component.selectedIcono()]).toEqual(['kg', 'local_laundry_service']);
    expect(host.querySelector('input[formControlName="minimo_kg"]')).not.toBeNull();
    expect(Array.from(host.querySelectorAll('.var-chip')).map((el) => el.textContent?.trim())).toEqual([...VARIANTES_SUGERIDAS.por_kilo]);

    findBtn(host, 'button.var-chip', 'Express').click();
    fixture?.detectChanges();
    expect([component.form.controls.variante.value, findBtn(host, 'button.var-chip', 'Express').classList.contains('active')]).toEqual(['Express', true]);

    findBtn(host, 'button.cat-btn', 'Calzado').click();
    fixture?.detectChanges();
    expect([component.selectedTipoCobro(), component.selectedIcono(), component.precioUnitSuffix()]).toEqual(['par', 'hiking', '/par']);
    expect(host.querySelector('input[formControlName="minimo_kg"]')).toBeNull();
    expect(Array.from(host.querySelectorAll('.var-chip')).map((el) => el.textContent?.trim())).toEqual([...VARIANTES_SUGERIDAS.calzado]);

    findBtn(host, 'button.cat-btn', 'Cobijas').click();
    fixture?.detectChanges();
    expect([component.selectedTipoCobro(), component.selectedIcono(), component.precioUnitSuffix()]).toEqual(['pieza', 'bed', '/pza']);
    expect(host.querySelector('input[formControlName="minimo_kg"]')).toBeNull();

    findBtn(host, 'button.cat-btn', 'Por kilo').click();
    fixture?.detectChanges();
    setCtrlVal(host, 'nombre', 'Lavado express');
    setCtrlVal(host, 'precio', '35');
    setCtrlVal(host, 'minimo_kg', '3');
    fixture?.detectChanges();
    queryReq<HTMLButtonElement>(host, 'button.btn-save').click();
    expect(dialogRefStub.close).toHaveBeenCalledOnceWith({
      nombre: 'Lavado express', variante: 'Express', categoria: 'por_kilo', tipo_cobro: 'kg',
      precio: 35, minimo_kg: 3, icono: 'local_laundry_service', orden: 0, activo: true,
    });
  });

  it('en edicion precarga valores sin sobreescribir tipo_cobro, valida nombre/precio y cierra con undefined al pulsar X', async () => {
    await setupDialog({
      servicio: makeServicio({
        id: 'svc-edit', nombre: 'Edredón térmico', variante: 'King', categoria: 'cobijas',
        tipo_cobro: 'kg', precio: 95, minimo_kg: 2.5, icono: 'king_bed', orden: 4, activo: false,
      }),
    });
    const host = getHost();
    expect(queryReq(host, '.dlg-title').textContent?.trim()).toBe('Editar servicio');
    expect([
      component.form.controls.nombre.value, component.form.controls.variante.value, component.selectedTipoCobro(),
      component.form.controls.minimo_kg.value, component.selectedIcono(), component.form.controls.activo.value,
    ]).toEqual(['Edredón térmico', 'King', 'kg', 2.5, 'king_bed', false]);

    findBtn(host, 'button.cat-btn', 'Calzado').click();
    fixture?.detectChanges();
    expect([component.selectedCategoria(), component.selectedTipoCobro(), component.selectedIcono()]).toEqual(['calzado', 'kg', 'king_bed']);

    setCtrlVal(host, 'nombre', '');
    expect(component.form.controls.nombre.hasError('required')).toBeTrue();
    setCtrlVal(host, 'nombre', '   ');
    setCtrlVal(host, 'precio', '-10');
    queryReq<HTMLButtonElement>(host, 'button.btn-save').click();
    fixture?.detectChanges();
    expect(dialogRefStub.close).not.toHaveBeenCalled();
    const errs = Array.from(host.querySelectorAll('.field-err')).map((el) => el.textContent?.trim());
    expect(errs).toContain('El nombre del servicio es obligatorio.');
    expect(errs).toContain('El precio no puede ser negativo.');

    queryReq<HTMLButtonElement>(host, 'button.btn-close').click();
    expect(dialogRefStub.close).toHaveBeenCalledOnceWith(undefined);
  });

  it('al guardar normaliza variante vacia a null y limpia minimo_kg a null si tipo_cobro no es kg', async () => {
    await setupDialog({ defaultCategoria: 'por_kilo' });
    const host = getHost();
    setCtrlVal(host, 'nombre', '  Lavado especial  ');
    setCtrlVal(host, 'variante', '   ');
    setCtrlVal(host, 'precio', '45.556');
    setCtrlVal(host, 'minimo_kg', '3.5');
    setCtrlVal(host, 'orden', '2');
    fixture?.detectChanges();

    findBtn(host, 'button.seg-btn', 'Por pieza').click();
    fixture?.detectChanges();
    expect([component.form.controls.minimo_kg.value, host.querySelector('input[formControlName="minimo_kg"]')]).toEqual([null, null]);

    component.form.controls.minimo_kg.setValue(4);
    queryReq<HTMLButtonElement>(host, 'button.btn-save').click();
    expect(dialogRefStub.close).toHaveBeenCalledOnceWith({
      nombre: 'Lavado especial', variante: null, categoria: 'por_kilo', tipo_cobro: 'pieza',
      precio: 45.56, minimo_kg: null, icono: 'local_laundry_service', orden: 2, activo: true,
    });
  });
});

describe('ServiciosCatalogoComponent', () => {
  let fixture: ComponentFixture<ServiciosCatalogoComponent> | null = null;
  let component: ServiciosCatalogoComponent;
  let apiStub: ApiClientStub;
  let snackStub: SnackBarStub;
  let dialogStub: DialogStub;

  afterEach(() => { fixture?.destroy(); fixture = null; TestBed.resetTestingModule(); });

  const getHost = (): HTMLElement => {
    if (!fixture) throw new Error('Fixture no inicializado');
    return fixture.nativeElement as HTMLElement;
  };

  async function flush(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    if (fixture) { await fixture.whenStable(); fixture.detectChanges(); }
  }

  const clickAndFlush = async (el: HTMLElement): Promise<void> => { el.click(); await flush(); };

  const buildCatalogoBase = (): ServicioCatalogo[] => [
    makeServicio({ id: 'svc-3', nombre: 'Tenis', variante: 'Niño', categoria: 'calzado', tipo_cobro: 'par', precio: 90, minimo_kg: null, icono: 'hiking', orden: 3 }),
    makeServicio({ id: 'svc-1', nombre: 'Lavado diario', variante: null, categoria: 'por_kilo', tipo_cobro: 'kg', precio: 28, minimo_kg: 3, orden: 1 }),
    makeServicio({ id: 'svc-2', nombre: 'Edredón térmico', variante: 'King', categoria: 'cobijas', tipo_cobro: 'pieza', precio: 120, minimo_kg: 5, icono: 'bed', orden: 2 }),
    makeServicio({ id: 'svc-4', nombre: 'Planchado express', variante: 'Camisa', categoria: 'otros', tipo_cobro: 'pieza', precio: 40, minimo_kg: null, icono: 'iron', orden: 4, activo: false }),
  ];

  async function setup(opts?: { servicios?: ServicioCatalogo[]; listError?: Error }): Promise<void> {
    const initial = opts?.servicios ?? buildCatalogoBase();
    apiStub = {
      listServicios: jasmine.createSpy('listServicios').and.callFake(() => (opts?.listError ? Promise.reject(opts.listError) : Promise.resolve(initial))),
      createServicio: jasmine.createSpy('createServicio').and.callFake((p: ServicioCreatePayload) => Promise.resolve(mergeServicioPatch(makeServicio({ id: 'svc-new', orden: 0 }), p))),
      updateServicio: jasmine.createSpy('updateServicio').and.callFake((id: string, p: ServicioUpdatePayload) =>
        Promise.resolve(mergeServicioPatch(component.servicios().find((s) => s.id === id) ?? makeServicio({ id }), p))
      ),
      deleteServicio: jasmine.createSpy('deleteServicio').and.resolveTo({ ok: true }),
      seedServiciosBase: jasmine.createSpy('seedServiciosBase').and.resolveTo({ inserted: 6, skipped: 2, servicios: [] }),
    };
    snackStub = { open: jasmine.createSpy('open').and.callFake(() => ({ onAction: () => EMPTY })) };
    dialogStub = { open: jasmine.createSpy('open').and.callFake(() => dialogRefOf(undefined)) };

    await TestBed.configureTestingModule({
      imports: [ServiciosCatalogoComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([{ path: 'administracion', component: DummyRouteComponent }]),
        { provide: ApiClientService, useValue: apiStub },
        { provide: MatSnackBar, useValue: snackStub },
        { provide: MatDialog, useValue: dialogStub },
      ],
    })
      .overrideProvider(MatSnackBar, { useValue: snackStub })
      .overrideProvider(MatDialog, { useValue: dialogStub })
      .compileComponents();

    fixture = TestBed.createComponent(ServiciosCatalogoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flush();
  }

  it('carga catalogo inicial y renderiza tarjetas con precio, unidad, pill de minimo_kg y conteos vivos por categoria', async () => {
    await setup();
    const host = getHost();
    expect(apiStub.listServicios).toHaveBeenCalledOnceWith(undefined, { silentError: true, forceRefresh: false });
    expect(Array.from(host.querySelectorAll('.cat-tab .tab-cnt')).map((el) => el.textContent?.trim())).toEqual(['3', '1', '1', '1', '0']);
    expect(queryReq(host, '.toggle-inactivos .inact-cnt').textContent?.trim()).toBe('1');
    const cards = Array.from(host.querySelectorAll<HTMLElement>('article.svc-card'));
    expect(cards.length).toBe(3);
    expect([
      queryReq(cards[0], '.svc-name').textContent?.trim(), queryReq(cards[0], '.svc-price').textContent?.trim(),
      queryReq(cards[0], '.svc-unit').textContent?.trim(), queryReq(cards[0], '.min-pill span').textContent?.trim(),
    ]).toEqual(['Lavado diario', '$28', '/kg', 'Mín. 3 kg']);
    expect([
      queryReq(cards[1], '.svc-price').textContent?.trim(), queryReq(cards[1], '.svc-unit').textContent?.trim(),
      queryReq(cards[1], '.var-pill').textContent?.trim(), cards[1].querySelector('.min-pill'),
    ]).toEqual(['$120', '/pza', 'King', null]);
    expect([queryReq(cards[2], '.svc-price').textContent?.trim(), queryReq(cards[2], '.svc-unit').textContent?.trim()]).toEqual(['$90', '/par']);
  });

  it('muestra estado de error con Reintentar y estado vacio con accesos directos Nuevo servicio y Cargar catalogo base', async () => {
    await setup({ listError: new Error('Error de red al consultar') });
    const host = getHost();
    const errCard = queryReq<HTMLElement>(host, '.state-card--error');
    expect(errCard.textContent).toContain('Error de red al consultar');

    apiStub.listServicios.and.resolveTo([]);
    await clickAndFlush(findBtn(errCard, 'button.btn-secondary', 'Reintentar'));
    expect(apiStub.listServicios).toHaveBeenCalledWith(undefined, { silentError: true, forceRefresh: true });
    expect(host.querySelector('.state-card--error')).toBeNull();

    const emptyCard = queryReq<HTMLElement>(host, '.state-card');
    expect(emptyCard.textContent).toContain('Tu catálogo de servicios está vacío');
    expect(queryReq(host, '.header-actions button.btn-secondary').classList.contains('btn-secondary--hl')).toBeTrue();
    await clickAndFlush(findBtn(emptyCard, 'button.btn-primary', 'Nuevo servicio'));
    expect(dialogStub.open).toHaveBeenCalledWith(ServicioFormDialogComponent, jasmine.objectContaining({ data: { defaultCategoria: 'por_kilo' } }));

    dialogStub.open.calls.reset();
    await clickAndFlush(findBtn(emptyCard, 'button.btn-secondary', 'Cargar catálogo base'));
    expect(dialogStub.open).toHaveBeenCalledWith(
      ConfirmDialogComponent,
      jasmine.objectContaining({ data: jasmine.objectContaining({ title: 'Cargar catálogo base' }) })
    );
  });

  it('combina pestana de categoria, busqueda sin acentos, toggle Mostrar inactivos y Limpiar filtros', async () => {
    await setup();
    const host = getHost();
    const searchInput = queryReq<HTMLInputElement>(host, 'input.search-input');
    const inactivosCheck = queryReq<HTMLInputElement>(host, '.toggle-inactivos input[type="checkbox"]');
    const cobijasTab = findBtn(host, 'button.cat-tab', 'Cobijas');

    cobijasTab.click();
    fixture?.detectChanges();
    expect([cobijasTab.getAttribute('aria-selected'), component.servicioCards().map((c) => c.servicio.id)]).toEqual(['true', ['svc-2']]);

    findBtn(host, 'button.cat-tab', 'Todas').click();
    setInputVal(searchInput, 'edredon');
    fixture?.detectChanges();
    expect(component.servicioCards().map((c) => c.servicio.id)).toEqual(['svc-2']);
    expect(Array.from(host.querySelectorAll('.cat-tab .tab-cnt')).map((el) => el.textContent?.trim())).toEqual(['1', '0', '1', '0', '0']);

    setInputVal(searchInput, 'nino');
    fixture?.detectChanges();
    expect(component.servicioCards().map((c) => c.servicio.id)).toEqual(['svc-3']);

    queryReq<HTMLButtonElement>(host, 'button.search-clear').click();
    setCheckboxVal(inactivosCheck, true);
    fixture?.detectChanges();
    expect([host.querySelectorAll('article.svc-card').length, host.querySelectorAll('article.svc-card--inactive').length]).toEqual([4, 1]);

    cobijasTab.click();
    setInputVal(searchInput, 'inexistente');
    fixture?.detectChanges();
    expect(host.textContent).toContain('Sin servicios con estos filtros');
    findBtn(host, '.state-card button.btn-secondary', 'Limpiar filtros').click();
    fixture?.detectChanges();
    expect([component.categoriaFiltro(), component.searchQuery(), host.querySelectorAll('article.svc-card').length]).toEqual(['todas', '', 4]);
  });

  it('alta de servicio abre ServicioFormDialogComponent con categoria activa y llama createServicio', async () => {
    await setup();
    const host = getHost();
    findBtn(host, 'button.cat-tab', 'Calzado').click();
    fixture?.detectChanges();

    dialogStub.open.and.returnValue(dialogRefOf(undefined));
    await clickAndFlush(findBtn(host, '.header-actions button.btn-primary', 'Nuevo servicio'));
    expect(apiStub.createServicio).not.toHaveBeenCalled();

    const payload: ServicioCreatePayload = {
      nombre: 'Botas de gamuza', variante: 'Adulto', categoria: 'calzado', tipo_cobro: 'par',
      precio: 160, minimo_kg: null, icono: 'hiking', orden: 5, activo: true,
    };
    dialogStub.open.and.returnValue(dialogRefOf(payload));
    await clickAndFlush(findBtn(host, '.header-actions button.btn-primary', 'Nuevo servicio'));
    expect(dialogStub.open).toHaveBeenCalledWith(ServicioFormDialogComponent, jasmine.objectContaining({ data: { defaultCategoria: 'calzado' } }));
    expect(apiStub.createServicio).toHaveBeenCalledOnceWith(payload);
    expect(component.servicioCards().map((c) => c.servicio.nombre)).toContain('Botas de gamuza');
    expect(snackStub.open).toHaveBeenCalledWith('Servicio "Botas de gamuza" agregado al catálogo.', 'OK', { duration: 3000 });
  });

  it('edicion abre ServicioFormDialogComponent con servicio existente y llama updateServicio', async () => {
    await setup();
    const host = getHost();
    const target = component.servicioCards()[0].servicio;
    const editBtn = queryReq<HTMLButtonElement>(host, 'article.svc-card .act-btn--edit');

    dialogStub.open.and.returnValue(dialogRefOf(undefined));
    await clickAndFlush(editBtn);
    expect(apiStub.updateServicio).not.toHaveBeenCalled();

    const patch: ServicioCreatePayload = {
      nombre: 'Lavado diario plus', variante: 'Normal', categoria: 'por_kilo', tipo_cobro: 'kg',
      precio: 32, minimo_kg: 4, icono: 'local_laundry_service', orden: 1, activo: true,
    };
    dialogStub.open.and.returnValue(dialogRefOf(patch));
    await clickAndFlush(editBtn);
    expect(dialogStub.open).toHaveBeenCalledWith(ServicioFormDialogComponent, jasmine.objectContaining({ data: { servicio: target } }));
    expect(apiStub.updateServicio).toHaveBeenCalledOnceWith(target.id, patch);
    expect(queryReq(host, 'article.svc-card .svc-name').textContent?.trim()).toBe('Lavado diario plus');
    expect(snackStub.open).toHaveBeenCalledWith('Servicio "Lavado diario plus" actualizado.', 'OK', { duration: 2800 });
  });

  it('toggle rapido Pausar y Activar llama updateServicio y actualiza estado de la tarjeta', async () => {
    await setup();
    const host = getHost();
    setCheckboxVal(queryReq<HTMLInputElement>(host, '.toggle-inactivos input[type="checkbox"]'), true);
    fixture?.detectChanges();
    const firstCard = queryReq<HTMLElement>(host, 'article.svc-card');
    const toggleBtn = queryReq<HTMLButtonElement>(firstCard, '.act-btn--toggle');

    await clickAndFlush(toggleBtn);
    expect(apiStub.updateServicio).toHaveBeenCalledWith('svc-1', { activo: false });
    expect([firstCard.classList.contains('svc-card--inactive'), toggleBtn.textContent?.includes('Activar')]).toEqual([true, true]);
    expect(snackStub.open).toHaveBeenCalledWith('Servicio "Lavado diario" pausado.', 'OK', { duration: 2600 });

    apiStub.updateServicio.calls.reset();
    await clickAndFlush(toggleBtn);
    expect(apiStub.updateServicio).toHaveBeenCalledOnceWith('svc-1', { activo: true });
    expect(firstCard.classList.contains('svc-card--inactive')).toBeFalse();
    expect(snackStub.open).toHaveBeenCalledWith('Servicio "Lavado diario" activado.', 'OK', { duration: 2600 });
  });

  it('eliminacion respeta ConfirmDialogComponent: cancelar no llama API y confirmar llama deleteServicio', async () => {
    await setup();
    const host = getHost();
    const cards = Array.from(host.querySelectorAll<HTMLElement>('article.svc-card'));
    const delBtn = queryReq<HTMLButtonElement>(cards[1], '.act-btn--del');

    dialogStub.open.and.returnValue(dialogRefOf(false));
    await clickAndFlush(delBtn);
    expect(dialogStub.open).toHaveBeenCalledOnceWith(
      ConfirmDialogComponent,
      jasmine.objectContaining({
        width: '360px', panelClass: 'custom-modal-panel',
        data: jasmine.objectContaining({ title: 'Eliminar servicio', color: 'warn' }),
      })
    );
    expect([apiStub.deleteServicio.calls.count(), component.servicios().length]).toEqual([0, 4]);

    dialogStub.open.and.returnValue(dialogRefOf(true));
    await clickAndFlush(delBtn);
    expect(apiStub.deleteServicio).toHaveBeenCalledOnceWith('svc-2');
    expect(component.servicios().some((s) => s.id === 'svc-2')).toBeFalse();
    expect(snackStub.open).toHaveBeenCalledWith('Servicio "Edredón térmico (King)" eliminado.', 'OK', { duration: 2800 });
  });

  it('cargarCatalogoBase pide confirmacion, ejecuta seedServiciosBase y recarga el catalogo', async () => {
    await setup({ servicios: [] });
    const host = getHost();
    const seedBtn = findBtn(host, '.header-actions button.btn-secondary', 'Catálogo base');

    dialogStub.open.and.returnValue(dialogRefOf(false));
    await clickAndFlush(seedBtn);
    expect(apiStub.seedServiciosBase).not.toHaveBeenCalled();

    apiStub.listServicios.calls.reset();
    apiStub.listServicios.and.resolveTo([makeServicio({ id: 'svc-seed', nombre: 'Lavado y doblado' })]);
    dialogStub.open.and.returnValue(dialogRefOf(true));
    await clickAndFlush(seedBtn);
    expect(apiStub.seedServiciosBase).toHaveBeenCalledTimes(1);
    expect(apiStub.listServicios).toHaveBeenCalledOnceWith(undefined, { silentError: true, forceRefresh: true });
    expect(snackStub.open).toHaveBeenCalledWith('Se agregaron 6 servicios nuevos (2 ya existían).', 'OK', { duration: 3500 });
    expect(host.querySelectorAll('article.svc-card').length).toBe(1);
  });
});
