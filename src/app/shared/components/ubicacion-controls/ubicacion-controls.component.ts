import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import { ApiClientService } from '../../../core/api-client.service';
import type { DistanciaMotoInfo } from '../../../core/models';
import {
  aplicarNumeroADireccion,
  calcularDistanciaMotoLocal,
  construirUrlGoogleMapsPin,
  coordenadasValidas,
  extraerNumeroDomicilio,
  formatearDistancia,
  mismaCalleDireccion,
  obtenerUbicacionDispositivo,
  parsearCoordenadasDesdeTexto,
  reemplazarNumeroEnDireccion,
  tieneUbicacion,
} from '../../../core/ubicacion.helpers';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
  type UbicacionMapaDialogResult,
} from '../ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';

export interface UbicacionCoordsEvent {
  lat: number | null;
  lng: number | null;
  precisionMetros?: number | null;
}

@Component({
  selector: 'app-ubicacion-controls',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule, MatDialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="uc-wrap" [class.is-compact]="compacto()">
      <div class="uc-chip-row" *ngIf="tieneCoords()">
        <span class="uc-gps-chip">
          <mat-icon aria-hidden="true">gps_fixed</mat-icon>
          <span class="uc-chip-txt">
            GPS · {{ coordsCortas() }}
            <small *ngIf="ultimaPrecision() !== null">(±{{ ultimaPrecision() }} m)</small>
          </span>
          <button type="button" class="uc-chip-rm" (click)="limpiarCoords()" aria-label="Quitar coordenadas GPS">×</button>
        </span>
      </div>

      <div class="uc-num-row" *ngIf="mostrarCampoNumero()" [class.is-missing]="!numeroDraft().trim()">
        <span class="uc-num-hash" aria-hidden="true">#</span>
        <input
          type="text"
          class="uc-num-inp"
          maxlength="40"
          autocomplete="off"
          [value]="numeroDraft()"
          (input)="onNumeroInput($event)"
          placeholder="Núm. exterior / interior (ej. 603, #45-B)"
          aria-label="Número exterior o interior del domicilio" />
      </div>

      <div class="uc-btns">
        <button
          type="button"
          class="uc-btn uc-btn--gps"
          [disabled]="capturando()"
          (click)="capturarGps()">
          <mat-spinner *ngIf="capturando()" diameter="14"></mat-spinner>
          <mat-icon *ngIf="!capturando()" aria-hidden="true">my_location</mat-icon>
          <span>{{ textoBtnGps() }}</span>
        </button>

        <button
          type="button"
          class="uc-btn uc-btn--map"
          (click)="abrirMapa()">
          <mat-icon aria-hidden="true">{{ hayUbicacion() ? 'map' : 'add_location_alt' }}</mat-icon>
          <span>{{ hayUbicacion() ? 'Ver mapa' : 'Fijar en mapa' }}</span>
        </button>

        <button
          *ngIf="permitirPegarEnlace()"
          type="button"
          class="uc-btn"
          [class.active]="mostrarInputEnlace()"
          (click)="toggleInputEnlace()">
          <mat-icon aria-hidden="true">add_link</mat-icon>
          <span>Pegar link</span>
        </button>

        <a
          *ngIf="urlGoogleMaps() as url"
          class="uc-btn uc-btn--link"
          [href]="url"
          target="_blank"
          rel="noopener noreferrer">
          <mat-icon aria-hidden="true">directions</mat-icon>
          <span>Google Maps</span>
        </a>
      </div>

      <div class="uc-paste-row" *ngIf="mostrarInputEnlace()">
        <input
          type="text"
          class="uc-paste-inp"
          [value]="enlaceDraft()"
          (input)="onEnlaceInput($event)"
          (keydown.enter)="$event.preventDefault(); aplicarEnlace()"
          placeholder="Pega enlace de Google Maps o lat, lng" />
        <button type="button" class="uc-paste-ok" (click)="aplicarEnlace()">Detectar</button>
      </div>

      <div class="uc-moto-card" *ngIf="distanciaMotoMostrada() as dm">
        <span class="uc-moto-ico">
          <mat-icon aria-hidden="true">two_wheeler</mat-icon>
        </span>
        <div class="uc-moto-info">
          <strong>{{ formatearDist(dm.distancia_metros) }} · ~{{ dm.tiempo_moto_min }} min en moto</strong>
          <small>
            {{ origenNombre() ? 'Desde ' + origenNombre() : 'Desde tu sucursal' }}
            · {{ dm.tipo === 'ruta' ? 'Ruta por calle' : 'Estimado' }}
          </small>
        </div>
      </div>

      <div
        class="uc-origin-banner"
        *ngIf="tieneCoords() && !tieneOrigenCoords() && permitirConfigurarOrigen()">
        <span class="uc-origin-txt">
          <mat-icon aria-hidden="true">store</mat-icon>
          <span>Fija la ubicación de {{ origenNombre() || 'tu sucursal' }} para ver distancia y tiempo en moto.</span>
        </span>
        <button type="button" class="uc-origin-btn" (click)="configurarOrigen.emit()">
          Fijar sucursal
        </button>
      </div>

      <ng-container *ngIf="puedeGuardarDirecto() && hayUbicacion()">
        <div class="uc-saved-pill" *ngIf="ubicacionGuardada(); else guardarBtnTpl" role="status">
          <mat-icon aria-hidden="true">check_circle</mat-icon>
          <span>Ubicación guardada en {{ clienteNombreCorto() }}</span>
        </div>
        <ng-template #guardarBtnTpl>
          <button
            type="button"
            class="uc-save-btn"
            [disabled]="guardandoUbicacion()"
            (click)="guardarUbicacion.emit()">
            <mat-spinner *ngIf="guardandoUbicacion()" diameter="15"></mat-spinner>
            <mat-icon *ngIf="!guardandoUbicacion()" aria-hidden="true">bookmark_added</mat-icon>
            <span>
              {{
                guardandoUbicacion()
                  ? 'Guardando ubicación...'
                  : 'Guardar ubicación en ' + clienteNombreCorto()
              }}
            </span>
          </button>
        </ng-template>
      </ng-container>

      <span
        class="uc-msg uc-msg--info"
        *ngIf="!puedeGuardarDirecto() && mostrarAvisoNuevoCliente() && hayUbicacion()">
        Se asignará automáticamente al guardar este pedido.
      </span>

      <span class="uc-msg uc-msg--err" *ngIf="error()" role="alert">{{ error() }}</span>
      <span class="uc-msg uc-msg--ok" *ngIf="okMsg()" role="status">{{ okMsg() }}</span>
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; }
    * { box-sizing: border-box; }
    .uc-wrap { display: grid; gap: 6px; margin-top: 2px; }
    .uc-chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .uc-gps-chip {
      display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
      padding: 4px 8px; border-radius: 99px;
      background: #ecfdf5; border: 1px solid #a7f3d0; color: #047857;
      font-size: 11px; font-weight: 700; font-family: var(--font-mono);
      mat-icon { font-size: 14px; width: 14px; height: 14px; flex-shrink: 0; }
      small { font-family: var(--font-ui); font-weight: 600; opacity: .85; }
    }
    .uc-chip-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .uc-chip-rm {
      border: 0; background: none; color: #047857; font-size: 15px; line-height: 1;
      padding: 0 2px; cursor: pointer; font-weight: 800; flex-shrink: 0;
    }
    .uc-num-row {
      display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 9px;
      border-radius: 9px; border: 1px solid #cbd5e1; background: #fff;
      &.is-missing { border-color: #f59e0b; background: #fffbeb; }
    }
    .uc-num-hash { font-family: var(--font-mono); font-size: 13px; font-weight: 800; color: #64748b; }
    .uc-num-inp {
      flex: 1; min-width: 0; border: 0; background: transparent; outline: 0;
      font-size: 12px; font-weight: 600; color: #0f172a;
      &::placeholder { color: #94a3b8; font-weight: 500; }
    }
    .uc-btns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .uc-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      min-height: 36px; min-width: 0; padding: 0 9px;
      border-radius: 9px; border: 1px solid #cbd5e1; background: #f8fafc; color: #334155;
      font-size: 12px; font-weight: 700; text-decoration: none; cursor: pointer;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      mat-icon { font-size: 16px; width: 16px; height: 16px; flex-shrink: 0; }
      &:hover { background: #fff; border-color: #94a3b8; }
      &:disabled { opacity: .6; cursor: not-allowed; }
      &.active { border-color: #0284c7; background: #f0f9ff; color: #0284c7; }
      &--gps { border-color: #86efac; background: #f0fdf4; color: #047857; }
      &--map { border-color: #bae6fd; background: #f0f9ff; color: #0369a1; }
      &--link { border-color: #bfdbfe; background: #eff6ff; color: #1d4ed8; }
    }
    .uc-paste-row { display: flex; gap: 6px; flex-wrap: wrap; }
    .uc-paste-inp {
      flex: 1; min-width: 150px; height: 36px; padding: 0 10px; border-radius: 9px;
      border: 1px solid #94a3b8; font-size: 12px; color: #0f172a; outline: 0;
      &:focus { border-color: #0284c7; box-shadow: 0 0 0 2px rgba(2, 132, 199, .15); }
    }
    .uc-paste-ok {
      height: 36px; padding: 0 12px; border-radius: 9px; border: 0;
      background: #0284c7; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
    }
    .uc-moto-card {
      display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 10px;
      background: #f0f9ff; border: 1px solid #7dd3fc; color: #0c4a6e;
    }
    .uc-moto-ico {
      width: 30px; height: 30px; border-radius: 8px; background: #0284c7; color: #fff;
      display: grid; place-items: center; flex-shrink: 0;
      mat-icon { font-size: 17px; width: 17px; height: 17px; }
    }
    .uc-moto-info {
      display: grid; gap: 1px; min-width: 0;
      strong { font-size: 12.5px; font-weight: 800; color: #0f172a; line-height: 1.2; }
      small { font-size: 11px; color: #0369a1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .uc-origin-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 7px 10px; border-radius: 10px; background: #fffbeb; border: 1px solid #fde68a; color: #92400e;
      font-size: 11.5px; font-weight: 600;
    }
    .uc-origin-txt {
      display: flex; align-items: center; gap: 5px; flex: 1; min-width: 170px; line-height: 1.3;
      mat-icon { font-size: 16px; width: 16px; height: 16px; flex-shrink: 0; color: #d97706; }
    }
    .uc-origin-btn {
      height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid #f59e0b;
      background: #fff; color: #b45309; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
    }
    .uc-save-btn {
      width: 100%; min-height: 38px; padding: 0 12px; border-radius: 10px; border: 0;
      background: #0284c7; color: #fff; font-size: 12.5px; font-weight: 700;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer;
      mat-icon { font-size: 17px; width: 17px; height: 17px; flex-shrink: 0; }
      &:disabled { opacity: .65; cursor: not-allowed; }
    }
    .uc-saved-pill {
      display: flex; align-items: center; justify-content: center; gap: 6px;
      padding: 7px 10px; border-radius: 10px;
      background: #ecfdf5; border: 1px solid #86efac; color: #047857;
      font-size: 12px; font-weight: 700;
      mat-icon { font-size: 16px; width: 16px; height: 16px; flex-shrink: 0; }
    }
    .uc-msg { font-size: 11.5px; font-weight: 600; }
    .uc-msg--info { color: #64748b; }
    .uc-msg--err { color: #b91c1c; }
    .uc-msg--ok { color: #047857; }
    @media (min-width: 480px) {
      .uc-btns { display: flex; flex-wrap: wrap; }
      .uc-btn { justify-content: flex-start; }
    }
  `],
})
export class UbicacionControlsComponent {
  private readonly dialog = inject(MatDialog);
  private readonly api = inject(ApiClientService, { optional: true });

  readonly direccion = input<string | null | undefined>('');
  readonly lat = input<number | null | undefined>(null);
  readonly lng = input<number | null | undefined>(null);
  readonly titulo = input<string>('Ubicación del cliente');
  readonly compacto = input<boolean>(false);
  readonly permitirPegarEnlace = input<boolean>(true);

  readonly clienteNombre = input<string | null>(null);
  readonly puedeGuardarDirecto = input<boolean>(false);
  readonly ubicacionGuardada = input<boolean>(false);
  readonly guardandoUbicacion = input<boolean>(false);
  readonly mostrarAvisoNuevoCliente = input<boolean>(false);

  readonly origenLat = input<number | null | undefined>(null);
  readonly origenLng = input<number | null | undefined>(null);
  readonly origenNombre = input<string | null | undefined>(null);
  readonly permitirConfigurarOrigen = input<boolean>(false);

  readonly coordsChange = output<UbicacionCoordsEvent>();
  readonly direccionDetectada = output<string>();
  readonly guardarUbicacion = output<void>();
  readonly configurarOrigen = output<void>();

  readonly capturando = signal(false);
  readonly resolviendoDireccion = signal(false);
  readonly mostrarInputEnlace = signal(false);
  readonly enlaceDraft = signal('');
  readonly numeroDraft = signal('');
  readonly ultimaPrecision = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly okMsg = signal<string | null>(null);

  private ultimoNumeroAplicado = '';
  private ultimoDirEmitida: string | null = null;
  private readonly distanciaCache = new Map<string, DistanciaMotoInfo>();
  readonly distanciaApi = signal<DistanciaMotoInfo | null>(null);

  readonly mostrarCampoNumero = computed(() => {
    const dir = (this.direccion() || '').trim();
    if (!dir) return false;
    return !parsearCoordenadasDesdeTexto(dir);
  });

  readonly tieneCoords = computed(() => coordenadasValidas(this.lat(), this.lng()));
  readonly tieneOrigenCoords = computed(() => coordenadasValidas(this.origenLat(), this.origenLng()));
  readonly coordsCortas = computed(() =>
    this.tieneCoords() ? `${this.lat()!.toFixed(4)}, ${this.lng()!.toFixed(4)}` : ''
  );
  readonly hayUbicacion = computed(() =>
    tieneUbicacion({ direccion: this.direccion(), lat: this.lat(), lng: this.lng() })
  );
  readonly urlGoogleMaps = computed(() =>
    construirUrlGoogleMapsPin({ direccion: this.direccion(), lat: this.lat(), lng: this.lng() })
  );
  readonly clienteNombreCorto = computed(() => {
    const raw = (this.clienteNombre() || '').trim();
    if (!raw) return 'el cliente';
    return raw.length > 26 ? `${raw.slice(0, 24)}…` : raw;
  });
  readonly textoBtnGps = computed(() => {
    if (this.capturando()) return this.resolviendoDireccion() ? 'Buscando dir...' : 'Ubicando...';
    return 'Mi GPS';
  });

  readonly distanciaMotoMostrada = computed<DistanciaMotoInfo | null>(() => {
    if (!this.tieneCoords() || !this.tieneOrigenCoords()) return null;
    const apiVal = this.distanciaApi();
    if (apiVal) return apiVal;
    return calcularDistanciaMotoLocal(
      this.origenLat()!,
      this.origenLng()!,
      this.lat()!,
      this.lng()!
    );
  });

  constructor() {
    effect(() => {
      const dirActual = (this.direccion() || '').trim();
      if (this.ultimoDirEmitida !== null && dirActual === this.ultimoDirEmitida) {
        return;
      }
      this.ultimoDirEmitida = null;
      const numDet = extraerNumeroDomicilio(dirActual)?.numero ?? '';
      this.numeroDraft.set(numDet);
      this.ultimoNumeroAplicado = numDet;
    });

    effect(() => {
      const dLat = this.lat();
      const dLng = this.lng();
      const oLat = this.origenLat();
      const oLng = this.origenLng();
      if (!coordenadasValidas(dLat, dLng) || !coordenadasValidas(oLat, oLng)) {
        this.distanciaApi.set(null);
        return;
      }
      const key = `${oLat!.toFixed(4)},${oLng!.toFixed(4)}->${dLat!.toFixed(4)},${dLng!.toFixed(4)}`;
      const cached = this.distanciaCache.get(key);
      if (cached) {
        this.distanciaApi.set(cached);
        return;
      }
      this.distanciaApi.set(null);
      if (typeof this.api?.calcularDistanciaMoto !== 'function') return;

      void this.api
        .calcularDistanciaMoto({
          origenLat: oLat!,
          origenLng: oLng!,
          destinoLat: dLat!,
          destinoLng: dLng!,
        })
        .then((res) => {
          if (!res) return;
          this.distanciaCache.set(key, res);
          if (
            this.lat() === dLat &&
            this.lng() === dLng &&
            this.origenLat() === oLat &&
            this.origenLng() === oLng
          ) {
            this.distanciaApi.set(res);
          }
        });
    });
  }

  formatearDist(metros: number): string {
    return formatearDistancia(metros);
  }

  async capturarGps(): Promise<void> {
    if (this.capturando()) return;
    this.error.set(null);
    this.okMsg.set(null);
    this.capturando.set(true);
    this.resolviendoDireccion.set(false);
    try {
      const coords = await obtenerUbicacionDispositivo();
      this.ultimaPrecision.set(coords.precisionMetros ?? null);
      this.coordsChange.emit({
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: coords.precisionMetros,
      });

      let dirResuelta: string | null = null;
      if (typeof this.api?.obtenerDireccionPorCoordenadas === 'function') {
        this.resolviendoDireccion.set(true);
        const rawDir = await this.api.obtenerDireccionPorCoordenadas(coords.lat, coords.lng);
        if (rawDir) {
          const prevDir = (this.direccion() || '').trim();
          const prevNum = this.numeroDraft().trim();
          dirResuelta =
            mismaCalleDireccion(prevDir, rawDir) && prevNum
              ? aplicarNumeroADireccion(rawDir, prevNum)
              : rawDir;
          this.ultimoDirEmitida = dirResuelta;
          const numFinal = extraerNumeroDomicilio(dirResuelta)?.numero ?? '';
          this.numeroDraft.set(numFinal);
          this.ultimoNumeroAplicado = numFinal;
          this.direccionDetectada.emit(dirResuelta);
        }
      }

      const accTxt = coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : '';
      this.okMsg.set(
        dirResuelta
          ? `GPS y dirección detectados${accTxt}.`
          : `Ubicación GPS lista${accTxt}.`
      );
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'No se pudo obtener la ubicación GPS.');
    } finally {
      this.capturando.set(false);
      this.resolviendoDireccion.set(false);
    }
  }

  limpiarCoords(): void {
    this.ultimaPrecision.set(null);
    this.okMsg.set(null);
    this.error.set(null);
    this.distanciaApi.set(null);
    this.coordsChange.emit({ lat: null, lng: null });
  }

  toggleInputEnlace(): void {
    this.mostrarInputEnlace.update((v) => !v);
    this.error.set(null);
  }

  onNumeroInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const nuevoVal = target.value;
    const dirActual = (this.direccion() || '').trim();
    if (!dirActual) return;
    const nuevaDir = reemplazarNumeroEnDireccion(dirActual, this.ultimoNumeroAplicado, nuevoVal);
    this.numeroDraft.set(nuevoVal);
    this.ultimoNumeroAplicado = nuevoVal;
    this.ultimoDirEmitida = nuevaDir;
    this.direccionDetectada.emit(nuevaDir);
  }

  onEnlaceInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.enlaceDraft.set(target.value);
    if (this.error()) this.error.set(null);
  }

  aplicarEnlace(): void {
    const parsed = parsearCoordenadasDesdeTexto(this.enlaceDraft());
    if (!parsed) {
      this.error.set('No se encontraron coordenadas. Copia el enlace completo de Google Maps o escribe "lat, lng".');
      return;
    }
    this.ultimaPrecision.set(null);
    this.error.set(null);
    this.okMsg.set('Coordenadas detectadas correctamente.');
    this.enlaceDraft.set('');
    this.mostrarInputEnlace.set(false);
    this.coordsChange.emit({ lat: parsed.lat, lng: parsed.lng });
  }

  async abrirMapa(): Promise<void> {
    const ref = this.dialog.open<
      UbicacionMapaDialogComponent,
      UbicacionMapaDialogData,
      UbicacionMapaDialogResult | undefined
    >(UbicacionMapaDialogComponent, {
      width: '420px',
      maxWidth: '94vw',
      maxHeight: '92dvh',
      panelClass: 'ubicacion-mapa-panel',
      data: {
        titulo: this.titulo(),
        direccion: this.direccion(),
        lat: this.lat(),
        lng: this.lng(),
        origenLat: this.origenLat(),
        origenLng: this.origenLng(),
        origenNombre: this.origenNombre(),
        permitirActualizarGps: true,
        abrirMapaDirecto: true,
      },
    });
    const res = await firstValueFrom(ref.afterClosed());
    if (res) {
      this.ultimaPrecision.set(res.precisionMetros ?? null);
      this.coordsChange.emit({
        lat: res.lat,
        lng: res.lng,
        precisionMetros: res.precisionMetros,
      });
      if (res.direccionDetectada && res.direccionDetectada.trim()) {
        const dirClean = res.direccionDetectada.trim();
        this.ultimoDirEmitida = null;
        this.direccionDetectada.emit(dirClean);
      } else if (
        !(this.direccion() || '').trim() &&
        typeof this.api?.obtenerDireccionPorCoordenadas === 'function'
      ) {
        const dir = await this.api.obtenerDireccionPorCoordenadas(res.lat, res.lng);
        if (dir) {
          this.ultimoDirEmitida = null;
          this.direccionDetectada.emit(dir);
        }
      }
    }
  }
}
