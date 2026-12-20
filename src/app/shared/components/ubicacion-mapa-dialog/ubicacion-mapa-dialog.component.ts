import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  type CoordenadasGps,
  construirUrlGoogleMapsPin,
  construirUrlGoogleMapsRuta,
  construirUrlMapaEmbedGoogle,
  construirUrlMapaEmbedOsm,
  coordenadasValidas,
  formatearCoordenadas,
  obtenerUbicacionDispositivo,
} from '../../../core/ubicacion.helpers';

export interface UbicacionMapaDialogData {
  titulo: string;
  subtitulo?: string | null;
  direccion?: string | null;
  lat?: number | null;
  lng?: number | null;
  ubicacionActualizadaAt?: string | null;
  permitirActualizarGps?: boolean;
  onGuardarGps?: (coords: CoordenadasGps) => Promise<void>;
}

export interface UbicacionMapaDialogResult {
  lat: number;
  lng: number;
  precisionMetros?: number | null;
}

@Component({
  selector: 'app-ubicacion-mapa-dialog',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="umd-wrap">
      <header class="umd-hd">
        <div class="umd-lead">
          <span class="umd-ico">
            <mat-icon aria-hidden="true">location_on</mat-icon>
          </span>
          <div class="umd-titles">
            <h2>{{ data.titulo }}</h2>
            <p *ngIf="data.subtitulo">{{ data.subtitulo }}</p>
          </div>
        </div>
        <button type="button" class="umd-close" (click)="cerrar()" aria-label="Cerrar mapa">
          <mat-icon aria-hidden="true">close</mat-icon>
        </button>
      </header>

      <div class="umd-body">
        <div class="umd-info">
          <div class="umd-addr-row">
            <span class="umd-badge" [class.is-gps]="tieneCoords()">
              <mat-icon aria-hidden="true">{{ tieneCoords() ? 'gps_fixed' : 'edit_location_alt' }}</mat-icon>
              <span>{{ tieneCoords() ? 'GPS exacto' : 'Solo dirección escrita' }}</span>
            </span>
            <span class="umd-coords" *ngIf="tieneCoords()">{{ coordsTexto() }}</span>
          </div>
          <p class="umd-dir" *ngIf="direccionClean(); else sinDirTpl">{{ direccionClean() }}</p>
          <ng-template #sinDirTpl>
            <p class="umd-dir umd-dir--muted">
              {{ tieneCoords() ? 'Ubicación fijada por coordenadas GPS.' : 'Aún no hay dirección ni coordenadas registradas.' }}
            </p>
          </ng-template>
          <small class="umd-date" *ngIf="actualizadaAt()">
            Actualizada: {{ actualizadaAt() | date:'dd/MM/yyyy HH:mm' }}
          </small>
        </div>

        <div class="umd-tabs" *ngIf="tieneCoords()" role="tablist" aria-label="Proveedor de mapa">
          <button
            type="button"
            class="umd-tab"
            role="tab"
            [class.active]="proveedor() === 'google'"
            [attr.aria-selected]="proveedor() === 'google'"
            (click)="proveedor.set('google')">
            Google Maps
          </button>
          <button
            type="button"
            class="umd-tab"
            role="tab"
            [class.active]="proveedor() === 'osm'"
            [attr.aria-selected]="proveedor() === 'osm'"
            (click)="proveedor.set('osm')">
            OpenStreetMap
          </button>
        </div>

        <div class="umd-map-box" *ngIf="iframeUrl() as safeUrl; else noMapTpl">
          <iframe
            [src]="safeUrl"
            title="Mapa de ubicación del cliente"
            loading="lazy"
            referrerpolicy="no-referrer-when-downgrade"
            allowfullscreen>
          </iframe>
        </div>
        <ng-template #noMapTpl>
          <div class="umd-empty">
            <mat-icon aria-hidden="true">wrong_location</mat-icon>
            <p>Captura la ubicación con el GPS del dispositivo para visualizar el mapa exacto.</p>
          </div>
        </ng-template>

        <div class="umd-status umd-status--ok" *ngIf="mensajeOk()" role="status">
          <mat-icon aria-hidden="true">check_circle</mat-icon>
          <span>{{ mensajeOk() }}</span>
        </div>

        <div class="umd-status umd-status--err" *ngIf="mensajeErr()" role="alert">
          <mat-icon aria-hidden="true">error_outline</mat-icon>
          <span>{{ mensajeErr() }}</span>
        </div>

        <div class="umd-actions">
          <a
            *ngIf="urlRuta() as ruta"
            class="umd-btn umd-btn--primary"
            [href]="ruta"
            target="_blank"
            rel="noopener noreferrer">
            <mat-icon aria-hidden="true">directions</mat-icon>
            <span>Cómo llegar (Google Maps)</span>
          </a>

          <div class="umd-row-2" *ngIf="urlPin() as pin">
            <a
              class="umd-btn umd-btn--sec"
              [href]="pin"
              target="_blank"
              rel="noopener noreferrer">
              <mat-icon aria-hidden="true">open_in_new</mat-icon>
              <span>Abrir en Maps</span>
            </a>

            <button type="button" class="umd-btn umd-btn--sec" (click)="copiarUbicacion()">
              <mat-icon aria-hidden="true">{{ copiado() ? 'check' : 'content_copy' }}</mat-icon>
              <span>{{ copiado() ? 'Copiado' : 'Copiar ubicación' }}</span>
            </button>
          </div>

          <button
            *ngIf="data.permitirActualizarGps"
            type="button"
            class="umd-btn umd-btn--gps"
            [disabled]="capturando() || guardando()"
            (click)="capturarYGuardarGps()">
            <mat-spinner *ngIf="capturando() || guardando()" diameter="16"></mat-spinner>
            <mat-icon *ngIf="!capturando() && !guardando()" aria-hidden="true">my_location</mat-icon>
            <span>
              {{
                capturando()
                  ? 'Obteniendo señal GPS...'
                  : guardando()
                    ? 'Guardando ubicación...'
                    : tieneCoords()
                      ? 'Actualizar ubicación actual (GPS)'
                      : 'Capturar ubicación actual (GPS)'
              }}
            </span>
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; font-family: var(--font-ui); }
    * { box-sizing: border-box; }
    .umd-wrap { padding: 16px; background: #fff; border-radius: 16px; display: grid; gap: 12px; max-width: 100%; }
    .umd-hd { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .umd-lead { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .umd-ico {
      width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
      background: #e0f2fe; color: #0284c7;
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
    }
    .umd-titles { min-width: 0; }
    .umd-titles h2 { margin: 0; font-size: 1rem; font-weight: 800; color: #0f172a; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .umd-titles p { margin: 2px 0 0; font-size: 12px; color: #64748b; }
    .umd-close {
      width: 34px; height: 34px; border-radius: 10px; border: 1px solid #cbd5e1; background: #f8fafc;
      color: #475569; display: grid; place-items: center; cursor: pointer; flex-shrink: 0;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
    }
    .umd-body { display: grid; gap: 10px; }
    .umd-info {
      padding: 10px 12px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; display: grid; gap: 4px;
    }
    .umd-addr-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .umd-badge {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 99px;
      font-size: 11px; font-weight: 700; background: #f1f5f9; color: #475569;
      mat-icon { font-size: 13px; width: 13px; height: 13px; }
      &.is-gps { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    }
    .umd-coords { font-family: var(--font-mono); font-size: 11px; color: #64748b; }
    .umd-dir { margin: 0; font-size: 13px; font-weight: 600; color: #0f172a; line-height: 1.35; }
    .umd-dir--muted { font-weight: 500; color: #64748b; }
    .umd-date { font-size: 11px; color: #64748b; }
    .umd-tabs {
      display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: 10px; background: #f1f5f9;
    }
    .umd-tab {
      height: 32px; border: 0; border-radius: 8px; background: transparent; color: #475569;
      font-size: 12px; font-weight: 700; cursor: pointer;
      &.active { background: #fff; color: #0284c7; box-shadow: 0 1px 4px rgba(15, 23, 42, .08); }
    }
    .umd-map-box {
      width: 100%; height: 240px; border-radius: 12px; overflow: hidden; border: 1px solid #cbd5e1; background: #e2e8f0;
      iframe { width: 100%; height: 100%; border: 0; display: block; }
    }
    .umd-empty {
      height: 140px; border-radius: 12px; border: 1.5px dashed #cbd5e1; background: #f8fafc;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      padding: 16px; text-align: center; color: #64748b; font-size: 12.5px;
      mat-icon { font-size: 28px; width: 28px; height: 28px; color: #94a3b8; }
      p { margin: 0; }
    }
    .umd-status {
      display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-radius: 10px; font-size: 12px; font-weight: 600;
      mat-icon { font-size: 16px; width: 16px; height: 16px; flex-shrink: 0; }
      &--ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
      &--err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    }
    .umd-actions { display: grid; gap: 8px; }
    .umd-row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .umd-btn {
      min-height: 44px; padding: 0 12px; border-radius: 11px; text-decoration: none;
      display: inline-flex; align-items: center; justify-content: center; gap: 7px;
      font-size: 13px; font-weight: 700; cursor: pointer; border: 1px solid transparent;
      mat-icon { font-size: 18px; width: 18px; height: 18px; flex-shrink: 0; }
      &:disabled { opacity: .6; cursor: not-allowed; }
      &--primary { background: #196aff; color: #fff; }
      &--sec { background: #f8fafc; border-color: #cbd5e1; color: #334155; }
      &--gps { background: #ecfdf5; border-color: #10b981; color: #047857; }
    }
    @media (min-width: 600px) {
      .umd-map-box { height: 280px; }
    }
  `],
})
export class UbicacionMapaDialogComponent {
  readonly data = inject<UbicacionMapaDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(
    MatDialogRef<UbicacionMapaDialogComponent, UbicacionMapaDialogResult | undefined>
  );
  private readonly sanitizer = inject(DomSanitizer);

  readonly lat = signal<number | null>(this.data.lat ?? null);
  readonly lng = signal<number | null>(this.data.lng ?? null);
  readonly actualizadaAt = signal<string | null>(this.data.ubicacionActualizadaAt ?? null);
  readonly proveedor = signal<'google' | 'osm'>('google');
  readonly capturando = signal(false);
  readonly guardando = signal(false);
  readonly copiado = signal(false);
  readonly mensajeOk = signal<string | null>(null);
  readonly mensajeErr = signal<string | null>(null);

  private coordsActualizadas: UbicacionMapaDialogResult | undefined;

  readonly direccionClean = computed(() => (this.data.direccion || '').trim());
  readonly tieneCoords = computed(() => coordenadasValidas(this.lat(), this.lng()));
  readonly coordsTexto = computed(() =>
    this.tieneCoords() ? formatearCoordenadas(this.lat()!, this.lng()!) : ''
  );

  readonly urlPin = computed(() =>
    construirUrlGoogleMapsPin({
      direccion: this.direccionClean(),
      lat: this.lat(),
      lng: this.lng(),
    })
  );

  readonly urlRuta = computed(() =>
    construirUrlGoogleMapsRuta({
      direccion: this.direccionClean(),
      lat: this.lat(),
      lng: this.lng(),
    })
  );

  readonly iframeUrl = computed<SafeResourceUrl | null>(() => {
    const prov = this.proveedor();
    const raw =
      prov === 'osm' && this.tieneCoords()
        ? construirUrlMapaEmbedOsm(this.lat()!, this.lng()!)
        : construirUrlMapaEmbedGoogle({
            direccion: this.direccionClean(),
            lat: this.lat(),
            lng: this.lng(),
          });
    if (!raw) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(raw);
  });

  async copiarUbicacion(): Promise<void> {
    const partes = [this.direccionClean(), this.urlPin()].filter(Boolean);
    if (partes.length === 0) return;
    try {
      await navigator.clipboard.writeText(partes.join('\n'));
      this.copiado.set(true);
      this.mensajeErr.set(null);
      setTimeout(() => this.copiado.set(false), 2000);
    } catch {
      this.mensajeErr.set('No se pudo copiar automáticamente al portapapeles.');
    }
  }

  async capturarYGuardarGps(): Promise<void> {
    if (this.capturando() || this.guardando()) return;
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);
    this.capturando.set(true);
    try {
      const coords = await obtenerUbicacionDispositivo();
      this.lat.set(coords.lat);
      this.lng.set(coords.lng);
      this.actualizadaAt.set(new Date().toISOString());
      this.coordsActualizadas = {
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: coords.precisionMetros,
      };
      this.capturando.set(false);

      if (this.data.onGuardarGps) {
        this.guardando.set(true);
        await this.data.onGuardarGps(coords);
        this.mensajeOk.set(
          `Ubicación GPS guardada${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
        );
      } else {
        this.mensajeOk.set(
          `GPS capturado${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo obtener ni guardar la ubicación.';
      this.mensajeErr.set(msg);
    } finally {
      this.capturando.set(false);
      this.guardando.set(false);
    }
  }

  cerrar(): void {
    this.dialogRef.close(this.coordsActualizadas);
  }
}
