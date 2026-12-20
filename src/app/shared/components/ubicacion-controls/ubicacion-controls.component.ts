import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import {
  construirUrlGoogleMapsPin,
  coordenadasValidas,
  obtenerUbicacionDispositivo,
  parsearCoordenadasDesdeTexto,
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

      <div class="uc-btns">
        <button
          type="button"
          class="uc-btn uc-btn--gps"
          [disabled]="capturando()"
          (click)="capturarGps()">
          <mat-spinner *ngIf="capturando()" diameter="14"></mat-spinner>
          <mat-icon *ngIf="!capturando()" aria-hidden="true">my_location</mat-icon>
          <span>{{ capturando() ? 'Ubicando...' : 'Mi GPS' }}</span>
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
    .uc-msg { font-size: 11.5px; font-weight: 600; }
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

  readonly direccion = input<string | null | undefined>('');
  readonly lat = input<number | null | undefined>(null);
  readonly lng = input<number | null | undefined>(null);
  readonly titulo = input<string>('Ubicación del cliente');
  readonly compacto = input<boolean>(false);
  readonly permitirPegarEnlace = input<boolean>(true);

  readonly coordsChange = output<UbicacionCoordsEvent>();

  readonly capturando = signal(false);
  readonly mostrarInputEnlace = signal(false);
  readonly enlaceDraft = signal('');
  readonly ultimaPrecision = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly okMsg = signal<string | null>(null);

  readonly tieneCoords = computed(() => coordenadasValidas(this.lat(), this.lng()));
  readonly coordsCortas = computed(() =>
    this.tieneCoords() ? `${this.lat()!.toFixed(4)}, ${this.lng()!.toFixed(4)}` : ''
  );
  readonly hayUbicacion = computed(() =>
    tieneUbicacion({ direccion: this.direccion(), lat: this.lat(), lng: this.lng() })
  );
  readonly urlGoogleMaps = computed(() =>
    construirUrlGoogleMapsPin({ direccion: this.direccion(), lat: this.lat(), lng: this.lng() })
  );

  async capturarGps(): Promise<void> {
    if (this.capturando()) return;
    this.error.set(null);
    this.okMsg.set(null);
    this.capturando.set(true);
    try {
      const coords = await obtenerUbicacionDispositivo();
      this.ultimaPrecision.set(coords.precisionMetros ?? null);
      this.coordsChange.emit({
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: coords.precisionMetros,
      });
      this.okMsg.set(
        `Ubicación GPS lista${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
      );
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'No se pudo obtener la ubicación GPS.');
    } finally {
      this.capturando.set(false);
    }
  }

  limpiarCoords(): void {
    this.ultimaPrecision.set(null);
    this.okMsg.set(null);
    this.error.set(null);
    this.coordsChange.emit({ lat: null, lng: null });
  }

  toggleInputEnlace(): void {
    this.mostrarInputEnlace.update((v) => !v);
    this.error.set(null);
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
    }
  }
}
