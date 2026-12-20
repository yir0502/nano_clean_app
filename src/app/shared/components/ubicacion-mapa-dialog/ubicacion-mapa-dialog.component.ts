import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import * as L from 'leaflet';
import { firstValueFrom } from 'rxjs';
import { ApiClientService } from '../../../core/api-client.service';
import type { DireccionSugerencia, DistanciaMotoInfo } from '../../../core/models';
import {
  type CoordenadasGps,
  aplicarNumeroADireccion,
  calcularDistanciaMotoLocal,
  construirUrlGoogleMapsPin,
  construirUrlGoogleMapsRuta,
  coordenadasValidas,
  extraerNumeroDomicilio,
  formatearCoordenadas,
  formatearDistancia,
  mismaCalleDireccion,
  normalizarCoordenada,
  obtenerUbicacionDispositivo,
  parsearCoordenadasDesdeTexto,
  reemplazarNumeroEnDireccion,
} from '../../../core/ubicacion.helpers';

export interface UbicacionMapaDialogData {
  titulo: string;
  subtitulo?: string | null;
  direccion?: string | null;
  lat?: number | null;
  lng?: number | null;
  origenLat?: number | null;
  origenLng?: number | null;
  origenNombre?: string | null;
  ubicacionActualizadaAt?: string | null;
  permitirActualizarGps?: boolean;
  abrirMapaDirecto?: boolean;
  onGuardarGps?: (coords: CoordenadasGps, direccionDetectada?: string | null) => Promise<void>;
}

export interface UbicacionMapaDialogResult {
  lat: number;
  lng: number;
  precisionMetros?: number | null;
  direccionDetectada?: string | null;
}

const MEXICO_CENTER: [number, number] = [23.6345, -102.5528];
const MEXICO_ZOOM = 5;
const ORG_BASE_ZOOM = 14;

function distanciaRectaMetros(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function crearPinIcon(exacto: boolean): L.DivIcon {
  const color = exacto ? '#059669' : '#0284c7';
  const ring = exacto ? 'rgba(5,150,105,0.32)' : 'rgba(2,132,199,0.32)';
  return L.divIcon({
    className: 'nc-leaflet-pin',
    html: `<div style="position:relative;width:32px;height:42px;display:flex;align-items:flex-start;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.42));">
      <svg width="32" height="42" viewBox="0 0 32 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        <ellipse cx="16" cy="38" rx="7.5" ry="3.2" fill="${ring}"/>
        <path d="M16 2C8.8203 2 3 7.8203 3 15C3 24.1 16 37 16 37C16 37 29 24.1 29 15C29 7.8203 23.1797 2 16 2Z" fill="${color}" stroke="#FFFFFF" stroke-width="2.6"/>
        <circle cx="16" cy="15" r="5.2" fill="#FFFFFF"/>
      </svg>
    </div>`,
    iconSize: [32, 42],
    iconAnchor: [16, 38],
  });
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
            <span class="umd-badge" [class.is-gps]="esExacto()" [class.is-approx]="esAproximado()">
              <mat-icon aria-hidden="true">{{ badgeIcon() }}</mat-icon>
              <span>{{ badgeLabel() }}</span>
            </span>
            <span class="umd-coords" *ngIf="tieneCoords()">{{ coordsTexto() }}</span>
            <button
              *ngIf="data.permitirActualizarGps && tieneCoords()"
              type="button"
              class="umd-detect-btn"
              [disabled]="detectandoPin()"
              (click)="detectarDireccionDelPin()">
              <mat-spinner *ngIf="detectandoPin()" diameter="12"></mat-spinner>
              <mat-icon *ngIf="!detectandoPin()" aria-hidden="true">refresh</mat-icon>
              <span>{{ detectandoPin() ? 'Detectando...' : 'Detectar dirección del pin' }}</span>
            </button>
          </div>

          <ng-container *ngIf="data.permitirActualizarGps; else soloLecturaDirTpl">
            <div class="umd-search-wrap">
              <div class="umd-search-row">
                <input
                  type="text"
                  class="umd-search-inp"
                  maxlength="240"
                  autocomplete="off"
                  [value]="direccionMostrada()"
                  (input)="onDireccionInput($event)"
                  (keydown.enter)="$event.preventDefault(); buscarDireccionEnMapa()"
                  placeholder="Escribir calle, colonia, ciudad o pegar link..."
                  aria-label="Dirección o enlace de mapa" />
                <button
                  type="button"
                  class="umd-search-btn"
                  [disabled]="buscandoDireccion()"
                  (click)="buscarDireccionEnMapa()"
                  aria-label="Buscar dirección en el mapa">
                  <mat-spinner *ngIf="buscandoDireccion() || buscandoSugerencias()" diameter="14"></mat-spinner>
                  <mat-icon *ngIf="!buscandoDireccion() && !buscandoSugerencias()" aria-hidden="true">search</mat-icon>
                </button>
              </div>

              <div class="umd-ac-list" *ngIf="sugerencias().length > 0" role="listbox" aria-label="Sugerencias de dirección">
                <button
                  *ngFor="let sug of sugerencias()"
                  type="button"
                  class="umd-ac-item"
                  role="option"
                  (click)="seleccionarSugerencia(sug)">
                  <mat-icon aria-hidden="true">location_on</mat-icon>
                  <span class="umd-ac-txt">
                    <strong>{{ sug.titulo }}</strong>
                    <small *ngIf="sug.subtitulo">{{ sug.subtitulo }}</small>
                  </span>
                </button>
              </div>
            </div>

            <div class="umd-num-row" [class.is-missing]="faltaNumeroDomicilio()">
              <span class="umd-num-hash" aria-hidden="true">#</span>
              <input
                type="text"
                class="umd-num-inp"
                maxlength="40"
                autocomplete="off"
                [value]="numeroDomicilio()"
                (input)="onNumeroInput($event)"
                placeholder="Núm. exterior / interior (ej. 603, #45-B, S/N)"
                aria-label="Número exterior o interior" />
            </div>
          </ng-container>

          <ng-template #soloLecturaDirTpl>
            <p class="umd-dir" *ngIf="direccionMostrada(); else sinDirTpl">{{ direccionMostrada() }}</p>
            <ng-template #sinDirTpl>
              <p class="umd-dir umd-dir--muted">
                {{ tieneCoords() ? 'Ubicación fijada por coordenadas.' : 'Sin dirección escrita todavía.' }}
              </p>
            </ng-template>
          </ng-template>
          <div class="umd-moto-pill" *ngIf="distanciaMotoMostrada() as dm">
            <mat-icon aria-hidden="true">two_wheeler</mat-icon>
            <span>
              {{ formatearDist(dm.distancia_metros) }} · ~{{ dm.tiempo_moto_min }} min en moto
              {{ data.origenNombre ? 'desde ' + data.origenNombre : '' }}
            </span>
          </div>
          <small class="umd-date" *ngIf="actualizadaAt()">
            Act.: {{ actualizadaAt() | date:'dd/MM/yyyy HH:mm' }}
          </small>
        </div>

        <div class="umd-map-shell">
          <div
            #mapHost
            class="umd-map-box"
            [class.is-hidden]="!mostrarMapa()"
            aria-label="Mapa interactivo de ubicación del cliente">
          </div>

          <button
            *ngIf="mostrarMapa() && tieneCoords()"
            type="button"
            class="umd-center-fab"
            (click)="centrarEnPin()"
            aria-label="Centrar mapa en el pin">
            <mat-icon aria-hidden="true">center_focus_strong</mat-icon>
            <span>Centrar</span>
          </button>

          <div
            *ngIf="mostrarMapa() && data.permitirActualizarGps"
            class="umd-map-pill"
            aria-hidden="true">
            Toca el mapa o arrastra el pin
          </div>

          <div class="umd-overlay" *ngIf="buscandoDireccion()">
            <mat-spinner diameter="24"></mat-spinner>
            <span>Buscando dirección en el mapa...</span>
          </div>

          <div class="umd-empty" *ngIf="!buscandoDireccion() && !mostrarMapa()">
            <mat-icon aria-hidden="true">wrong_location</mat-icon>
            <p *ngIf="direccionMostrada(); else sinNadaTpl">
              No se pudo ubicar "{{ direccionMostrada() }}" automáticamente. Agrega colonia o ciudad.
            </p>
            <ng-template #sinNadaTpl>
              <p>Aún no hay coordenadas GPS para mostrar el mapa.</p>
            </ng-template>
            <button
              *ngIf="data.permitirActualizarGps"
              type="button"
              class="umd-manual-btn"
              (click)="abrirMapaManual()">
              <mat-icon aria-hidden="true">add_location_alt</mat-icon>
              <span>Fijar punto manualmente</span>
            </button>
          </div>
        </div>

        <div class="umd-status umd-status--ok" *ngIf="mensajeOk()" role="status">
          <mat-icon aria-hidden="true">check_circle</mat-icon>
          <span>{{ mensajeOk() }}</span>
        </div>

        <div class="umd-status umd-status--err" *ngIf="mensajeErr()" role="alert">
          <mat-icon aria-hidden="true">error_outline</mat-icon>
          <span>{{ mensajeErr() }}</span>
        </div>

        <div class="umd-actions">
          <button
            *ngIf="data.permitirActualizarGps && cambiosPendientes()"
            type="button"
            class="umd-btn umd-btn--save"
            [disabled]="guardando() || capturando()"
            (click)="guardarPinActual()">
            <mat-spinner *ngIf="guardando()" diameter="15"></mat-spinner>
            <mat-icon *ngIf="!guardando()" aria-hidden="true">save</mat-icon>
            <span>{{ guardando() ? 'Guardando...' : 'Guardar ubicación' }}</span>
          </button>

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
              class="umd-btn umd-btn--sec umd-btn--sm"
              [href]="pin"
              target="_blank"
              rel="noopener noreferrer">
              <mat-icon aria-hidden="true">open_in_new</mat-icon>
              <span>Abrir Maps</span>
            </a>

            <button type="button" class="umd-btn umd-btn--sec umd-btn--sm" (click)="copiarUbicacion()">
              <mat-icon aria-hidden="true">{{ copiado() ? 'check' : 'content_copy' }}</mat-icon>
              <span>{{ copiado() ? 'Copiado' : 'Copiar' }}</span>
            </button>
          </div>

          <button
            *ngIf="data.permitirActualizarGps"
            type="button"
            class="umd-btn umd-btn--gps"
            [disabled]="capturando() || guardando()"
            (click)="capturarYGuardarGps()">
            <mat-spinner *ngIf="capturando() || guardando()" diameter="15"></mat-spinner>
            <mat-icon *ngIf="!capturando() && !guardando()" aria-hidden="true">my_location</mat-icon>
            <span>
              {{
                capturando()
                  ? 'Obteniendo GPS...'
                  : guardando()
                    ? 'Guardando...'
                    : esExacto()
                      ? 'Actualizar mi GPS'
                      : 'Usar mi GPS actual'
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
    .umd-wrap {
      padding: 12px; background: #fff; border-radius: 16px; display: grid; gap: 8px;
      max-width: 100%; max-height: 92dvh; overflow-y: auto; -webkit-overflow-scrolling: touch;
    }
    .umd-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .umd-lead { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .umd-ico {
      width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; flex-shrink: 0;
      background: #e0f2fe; color: #0284c7;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
    }
    .umd-titles { min-width: 0; }
    .umd-titles h2 { margin: 0; font-size: 0.95rem; font-weight: 800; color: #0f172a; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .umd-titles p { margin: 1px 0 0; font-size: 11.5px; color: #64748b; }
    .umd-close {
      width: 32px; height: 32px; border-radius: 9px; border: 1px solid #cbd5e1; background: #f8fafc;
      color: #475569; display: grid; place-items: center; cursor: pointer; flex-shrink: 0;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
    }
    .umd-body { display: grid; gap: 8px; }
    .umd-info {
      padding: 8px 10px; border-radius: 11px; background: #f8fafc; border: 1px solid #e2e8f0; display: grid; gap: 4px;
    }
    .umd-addr-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; }
    .umd-badge {
      display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border-radius: 99px;
      font-size: 10.5px; font-weight: 700; background: #f1f5f9; color: #475569; white-space: nowrap;
      mat-icon { font-size: 13px; width: 13px; height: 13px; }
      &.is-gps { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
      &.is-approx { background: #e0f2fe; color: #0369a1; border: 1px solid #7dd3fc; }
    }
    .umd-coords { font-family: var(--font-mono); font-size: 10.5px; color: #64748b; }
    .umd-detect-btn {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 99px;
      border: 1px solid #bae6fd; background: #f0f9ff; color: #0369a1;
      font-size: 10.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
      mat-icon { font-size: 13px; width: 13px; height: 13px; }
      &:disabled { opacity: .6; cursor: not-allowed; }
    }
    .umd-search-wrap { position: relative; display: grid; gap: 4px; margin-top: 2px; }
    .umd-search-row { display: flex; gap: 5px; align-items: center; }
    .umd-search-inp {
      flex: 1; min-width: 0; height: 36px; padding: 0 9px; border-radius: 9px;
      border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-size: 12.5px; font-weight: 600; outline: 0;
      &:focus { border-color: #0284c7; box-shadow: 0 0 0 2px rgba(2, 132, 199, .15); }
    }
    .umd-search-btn {
      width: 36px; height: 36px; flex-shrink: 0; border-radius: 9px; border: 1px solid #0284c7;
      background: #0284c7; color: #fff; display: grid; place-items: center; cursor: pointer;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
      &:disabled { opacity: .6; cursor: not-allowed; }
    }
    .umd-ac-list {
      max-height: 168px; overflow-y: auto; border: 1px solid #cbd5e1; border-radius: 9px;
      background: #fff; box-shadow: 0 6px 18px rgba(15, 23, 42, .12); display: grid;
    }
    .umd-ac-item {
      display: flex; align-items: flex-start; gap: 7px; width: 100%; padding: 8px 9px;
      border: 0; border-bottom: 1px solid #f1f5f9; background: #fff; text-align: left; cursor: pointer;
      &:last-child { border-bottom: 0; }
      &:hover { background: #f0f9ff; }
      mat-icon { font-size: 16px; width: 16px; height: 16px; color: #0284c7; margin-top: 1px; flex-shrink: 0; }
    }
    .umd-ac-txt {
      display: grid; gap: 1px; min-width: 0;
      strong { font-size: 12px; font-weight: 700; color: #0f172a; line-height: 1.25; }
      small { font-size: 10.5px; color: #64748b; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .umd-num-row {
      display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 8px;
      border-radius: 8px; border: 1px solid #cbd5e1; background: #fff;
      &.is-missing { border-color: #f59e0b; background: #fffbeb; }
    }
    .umd-num-hash { font-family: var(--font-mono); font-size: 13px; font-weight: 800; color: #64748b; }
    .umd-num-inp {
      flex: 1; min-width: 0; border: 0; background: transparent; outline: 0;
      font-size: 12px; font-weight: 600; color: #0f172a;
      &::placeholder { color: #94a3b8; font-weight: 500; }
    }
    .umd-dir {
      margin: 0; font-size: 12.5px; font-weight: 600; color: #0f172a; line-height: 1.3;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .umd-dir--muted { font-weight: 500; color: #64748b; }
    .umd-moto-pill {
      display: inline-flex; align-items: center; gap: 5px; width: fit-content; max-width: 100%;
      padding: 3px 8px; border-radius: 99px; background: #e0f2fe; border: 1px solid #7dd3fc;
      color: #0369a1; font-size: 11px; font-weight: 700;
      mat-icon { font-size: 14px; width: 14px; height: 14px; flex-shrink: 0; }
      span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .umd-date { font-size: 10.5px; color: #64748b; }
    .umd-map-shell { position: relative; width: 100%; border-radius: 12px; overflow: hidden; }
    .umd-map-box {
      width: 100%; height: clamp(185px, 33dvh, 270px); border-radius: 12px; overflow: hidden;
      border: 1px solid #cbd5e1; background: #e2e8f0; z-index: 1;
      &.is-hidden { display: none; }
    }
    .umd-center-fab {
      position: absolute; top: 10px; right: 10px; z-index: 400;
      display: inline-flex; align-items: center; gap: 4px; height: 32px; padding: 0 9px;
      border-radius: 8px; border: 1px solid #cbd5e1; background: rgba(255,255,255,0.94);
      color: #0f172a; font-size: 11.5px; font-weight: 700; cursor: pointer;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
      mat-icon { font-size: 15px; width: 15px; height: 15px; color: #0284c7; }
    }
    .umd-map-pill {
      position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 400;
      pointer-events: none; padding: 3px 9px; border-radius: 99px;
      background: rgba(15, 23, 42, 0.78); color: #fff; font-size: 10.5px; font-weight: 600;
      white-space: nowrap; max-width: calc(100% - 20px); overflow: hidden; text-overflow: ellipsis;
    }
    .umd-overlay {
      height: clamp(185px, 33dvh, 270px); border-radius: 12px; border: 1px solid #cbd5e1; background: #f8fafc;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      font-size: 12px; font-weight: 600; color: #475569;
    }
    .umd-empty {
      min-height: 156px; border-radius: 12px; border: 1.5px dashed #cbd5e1; background: #f8fafc;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px;
      padding: 14px; text-align: center; color: #475569; font-size: 12px;
      mat-icon { font-size: 26px; width: 26px; height: 26px; color: #94a3b8; }
      p { margin: 0; line-height: 1.35; }
    }
    .umd-manual-btn {
      margin-top: 2px; min-height: 36px; padding: 0 11px; border-radius: 9px;
      border: 1px solid #7dd3fc; background: #e0f2fe; color: #0369a1;
      font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
      mat-icon { font-size: 16px; width: 16px; height: 16px; }
    }
    .umd-status {
      display: flex; align-items: center; gap: 6px; padding: 7px 9px; border-radius: 9px; font-size: 11.5px; font-weight: 600;
      mat-icon { font-size: 15px; width: 15px; height: 15px; flex-shrink: 0; }
      &--ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
      &--err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    }
    .umd-actions { display: grid; gap: 7px; }
    .umd-row-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .umd-btn {
      min-height: 40px; padding: 0 10px; border-radius: 10px; text-decoration: none;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      font-size: 12.5px; font-weight: 700; cursor: pointer; border: 1px solid transparent;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
      mat-icon { font-size: 17px; width: 17px; height: 17px; flex-shrink: 0; }
      &:disabled { opacity: .6; cursor: not-allowed; }
      &--sm { min-height: 38px; padding: 0 8px; font-size: 12px; gap: 5px; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
      &--primary { background: #196aff; color: #fff; }
      &--save { background: #0284c7; color: #fff; }
      &--sec { background: #f8fafc; border-color: #cbd5e1; color: #334155; }
      &--gps { min-height: 38px; background: #ecfdf5; border-color: #10b981; color: #047857; }
    }
  `],
})
export class UbicacionMapaDialogComponent implements AfterViewInit, OnDestroy {
  readonly data = inject<UbicacionMapaDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(
    MatDialogRef<UbicacionMapaDialogComponent, UbicacionMapaDialogResult | undefined>
  );
  private readonly api = inject(ApiClientService);

  @ViewChild('mapHost') private mapHost?: ElementRef<HTMLDivElement>;

  private map: L.Map | null = null;
  private marker: L.Marker | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private viewDestroyed = false;
  private coordsActualizadas: UbicacionMapaDialogResult | undefined;
  private sugerenciasTimer: ReturnType<typeof setTimeout> | null = null;
  private reverseTimer: ReturnType<typeof setTimeout> | null = null;
  private sugerenciasSeq = 0;
  private reverseSeq = 0;
  private ultimoNumeroSincronizado = extraerNumeroDomicilio(this.data.direccion)?.numero ?? '';
  private usuarioEditoDireccion = false;
  private coordsDeDireccionEscrita: { lat: number; lng: number } | null = null;

  readonly lat = signal<number | null>(
    coordenadasValidas(this.data.lat, this.data.lng) ? normalizarCoordenada(this.data.lat) : null
  );
  readonly lng = signal<number | null>(
    coordenadasValidas(this.data.lat, this.data.lng) ? normalizarCoordenada(this.data.lng) : null
  );
  readonly direccionMostrada = signal<string>((this.data.direccion || '').trim());
  readonly numeroDomicilio = signal<string>(this.ultimoNumeroSincronizado);
  readonly esExacto = signal<boolean>(coordenadasValidas(this.data.lat, this.data.lng));
  readonly esAproximado = signal<boolean>(false);
  readonly modoManual = signal<boolean>(false);
  readonly pinAjustadoManual = signal<boolean>(false);
  readonly cambiosPendientes = signal<boolean>(false);
  readonly buscandoDireccion = signal<boolean>(false);
  readonly buscandoSugerencias = signal<boolean>(false);
  readonly detectandoPin = signal<boolean>(false);
  readonly sugerencias = signal<DireccionSugerencia[]>([]);
  readonly distanciaApi = signal<DistanciaMotoInfo | null>(null);

  readonly actualizadaAt = signal<string | null>(this.data.ubicacionActualizadaAt ?? null);
  readonly capturando = signal(false);
  readonly guardando = signal(false);
  readonly copiado = signal(false);
  readonly mensajeOk = signal<string | null>(null);
  readonly mensajeErr = signal<string | null>(null);

  readonly faltaNumeroDomicilio = computed(() => {
    const dir = this.direccionMostrada().trim();
    if (!dir || parsearCoordenadasDesdeTexto(dir)) return false;
    return !this.numeroDomicilio().trim();
  });

  readonly tieneCoords = computed(() => coordenadasValidas(this.lat(), this.lng()));
  readonly tieneOrigenCoords = computed(() =>
    coordenadasValidas(this.data.origenLat, this.data.origenLng)
  );
  readonly mostrarMapa = computed(() => !this.buscandoDireccion() && (this.tieneCoords() || this.modoManual()));
  readonly coordsTexto = computed(() =>
    this.tieneCoords() ? formatearCoordenadas(this.lat()!, this.lng()!) : ''
  );

  readonly distanciaMotoMostrada = computed<DistanciaMotoInfo | null>(() => {
    if (!this.tieneCoords() || !this.tieneOrigenCoords()) return null;
    const apiVal = this.distanciaApi();
    if (apiVal) return apiVal;
    return calcularDistanciaMotoLocal(
      this.data.origenLat!,
      this.data.origenLng!,
      this.lat()!,
      this.lng()!
    );
  });

  readonly badgeLabel = computed(() => {
    if (this.esExacto()) return 'GPS exacto';
    if (this.esAproximado()) return 'Ubicación aprox.';
    if (this.pinAjustadoManual()) return 'Punto fijado';
    return 'Solo dirección escrita';
  });

  readonly badgeIcon = computed(() => {
    if (this.esExacto()) return 'gps_fixed';
    if (this.esAproximado()) return 'travel_explore';
    if (this.pinAjustadoManual()) return 'push_pin';
    return 'edit_location_alt';
  });

  readonly urlPin = computed(() =>
    construirUrlGoogleMapsPin({
      direccion: this.direccionMostrada(),
      lat: this.lat(),
      lng: this.lng(),
    })
  );

  readonly urlRuta = computed(() =>
    construirUrlGoogleMapsRuta({
      direccion: this.direccionMostrada(),
      lat: this.lat(),
      lng: this.lng(),
    })
  );

  constructor() {
    effect(() => {
      const dLat = this.lat();
      const dLng = this.lng();
      if (!coordenadasValidas(dLat, dLng) || !this.tieneOrigenCoords()) {
        this.distanciaApi.set(null);
        return;
      }
      if (typeof this.api.calcularDistanciaMoto !== 'function') return;
      void this.api
        .calcularDistanciaMoto({
          origenLat: this.data.origenLat!,
          origenLng: this.data.origenLng!,
          destinoLat: dLat!,
          destinoLng: dLng!,
        })
        .then((res) => {
          if (!this.viewDestroyed && res && this.lat() === dLat && this.lng() === dLng) {
            this.distanciaApi.set(res);
          }
        });
    });
  }

  formatearDist(metros: number): string {
    return formatearDistancia(metros);
  }

  ngAfterViewInit(): void {
    void this.inicializarFlujoMapa();
  }

  ngOnDestroy(): void {
    this.viewDestroyed = true;
    if (this.sugerenciasTimer) {
      clearTimeout(this.sugerenciasTimer);
      this.sugerenciasTimer = null;
    }
    if (this.reverseTimer) {
      clearTimeout(this.reverseTimer);
      this.reverseTimer = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.marker = null;
  }

  private async inicializarFlujoMapa(): Promise<void> {
    await firstValueFrom(this.dialogRef.afterOpened()).catch(() => undefined);
    if (this.viewDestroyed) return;

    if (this.tieneCoords()) {
      this.renderizarMapa(this.lat()!, this.lng()!, 17, this.esExacto());
      return;
    }

    const dir = this.direccionMostrada();
    if (dir) {
      const coordsTexto = parsearCoordenadasDesdeTexto(dir);
      if (coordsTexto) {
        this.lat.set(coordsTexto.lat);
        this.lng.set(coordsTexto.lng);
        this.esAproximado.set(false);
        this.esExacto.set(true);
        this.renderizarMapa(coordsTexto.lat, coordsTexto.lng, 17, true);
        return;
      }

      this.buscandoDireccion.set(true);
      try {
        const geo = await this.api.geocodificarDireccion(dir);
        if (this.viewDestroyed) return;
        if (geo.encontrado && coordenadasValidas(geo.lat, geo.lng)) {
          const gLat = normalizarCoordenada(geo.lat)!;
          const gLng = normalizarCoordenada(geo.lng)!;
          this.lat.set(gLat);
          this.lng.set(gLng);
          this.esExacto.set(geo.aproximado === false);
          this.esAproximado.set(geo.aproximado !== false);
          this.buscandoDireccion.set(false);
          this.renderizarMapa(gLat, gLng, 16, geo.aproximado === false);
          return;
        }
      } finally {
        if (!this.viewDestroyed) {
          this.buscandoDireccion.set(false);
        }
      }
    }

    if (this.data.abrirMapaDirecto && this.data.permitirActualizarGps) {
      await this.abrirMapaManual();
    }
  }

  private ensureMapInstance(center: [number, number], zoom: number): boolean {
    const el = this.mapHost?.nativeElement;
    if (!el) return false;

    if (!this.map) {
      this.map = L.map(el, {
        zoomControl: true,
        attributionControl: true,
      }).setView(center, zoom);

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(this.map);

      if (this.data.permitirActualizarGps) {
        this.map.on('click', (ev: L.LeafletMouseEvent) => {
          this.moverPinManual(ev.latlng.lat, ev.latlng.lng);
        });
      }

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          this.map?.invalidateSize({ animate: false });
        });
        this.resizeObserver.observe(el);
      }
    } else {
      this.map.setView(center, zoom);
    }
    return true;
  }

  private renderizarMapa(lat: number, lng: number, zoom: number, exacto: boolean): void {
    setTimeout(() => {
      if (this.viewDestroyed) return;
      if (!this.ensureMapInstance([lat, lng], zoom)) return;
      this.actualizarMarcador(lat, lng, exacto);
      setTimeout(() => {
        if (!this.viewDestroyed) {
          this.map?.invalidateSize({ animate: false });
        }
      }, 150);
    }, 0);
  }

  private actualizarMarcador(lat: number, lng: number, exacto: boolean): void {
    if (!this.map) return;
    const icon = crearPinIcon(exacto);
    if (!this.marker) {
      this.marker = L.marker([lat, lng], {
        draggable: Boolean(this.data.permitirActualizarGps),
        icon,
        zIndexOffset: 500,
      }).addTo(this.map);

      if (this.data.permitirActualizarGps) {
        this.marker.on('dragend', () => {
          const pos = this.marker?.getLatLng();
          if (pos) {
            this.moverPinManual(pos.lat, pos.lng);
          }
        });
      }
    } else {
      this.marker.setLatLng([lat, lng]);
      this.marker.setIcon(icon);
    }
  }

  private moverPinManual(rawLat: number, rawLng: number): void {
    const nLat = normalizarCoordenada(rawLat);
    const nLng = normalizarCoordenada(rawLng);
    if (nLat === null || nLng === null || !coordenadasValidas(nLat, nLng)) return;
    this.lat.set(nLat);
    this.lng.set(nLng);
    this.esExacto.set(false);
    this.esAproximado.set(false);
    this.pinAjustadoManual.set(true);
    this.cambiosPendientes.set(true);
    this.mensajeOk.set(null);
    this.mensajeErr.set(null);
    this.actualizarMarcador(nLat, nLng, false);
    this.map?.panTo([nLat, nLng], { animate: true });

    if (typeof this.api.obtenerDireccionPorCoordenadas !== 'function') return;
    if (this.reverseTimer) {
      clearTimeout(this.reverseTimer);
      this.reverseTimer = null;
    }
    const seq = ++this.reverseSeq;
    this.reverseTimer = setTimeout(async () => {
      const distEscrita = this.coordsDeDireccionEscrita
        ? distanciaRectaMetros(this.coordsDeDireccionEscrita, { lat: nLat, lng: nLng })
        : Infinity;
      if (this.usuarioEditoDireccion && this.coordsDeDireccionEscrita && distEscrita <= 300) {
        return;
      }
      const dirDet = await this.api.obtenerDireccionPorCoordenadas(nLat, nLng);
      if (this.viewDestroyed || seq !== this.reverseSeq || !dirDet) return;
      const prevDir = this.direccionMostrada().trim();
      const prevNum = this.numeroDomicilio().trim();
      if (mismaCalleDireccion(prevDir, dirDet) && prevNum) {
        const combinada = aplicarNumeroADireccion(dirDet, prevNum);
        this.direccionMostrada.set(combinada);
      } else {
        this.direccionMostrada.set(dirDet);
        const detNum = extraerNumeroDomicilio(dirDet)?.numero ?? '';
        this.numeroDomicilio.set(detNum);
        this.ultimoNumeroSincronizado = detNum;
        this.usuarioEditoDireccion = false;
        this.coordsDeDireccionEscrita = null;
      }
    }, 450);
  }

  onDireccionInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const raw = target.value;
    this.direccionMostrada.set(raw);
    this.usuarioEditoDireccion = true;
    this.cambiosPendientes.set(true);
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);

    const detNum = extraerNumeroDomicilio(raw)?.numero ?? '';
    this.numeroDomicilio.set(detNum);
    this.ultimoNumeroSincronizado = detNum;

    if (this.sugerenciasTimer) {
      clearTimeout(this.sugerenciasTimer);
      this.sugerenciasTimer = null;
    }

    const clean = raw.trim();
    const parsed = parsearCoordenadasDesdeTexto(clean);
    if (parsed) {
      this.sugerencias.set([]);
      this.buscandoSugerencias.set(false);
      this.lat.set(parsed.lat);
      this.lng.set(parsed.lng);
      this.esExacto.set(true);
      this.esAproximado.set(false);
      this.pinAjustadoManual.set(false);
      this.coordsDeDireccionEscrita = parsed;
      this.renderizarMapa(parsed.lat, parsed.lng, 17, true);
      return;
    }

    if (clean.length < 3 || typeof this.api.sugerirDirecciones !== 'function') {
      this.sugerencias.set([]);
      this.buscandoSugerencias.set(false);
      return;
    }

    const seq = ++this.sugerenciasSeq;
    this.sugerenciasTimer = setTimeout(async () => {
      this.buscandoSugerencias.set(true);
      try {
        const bias = this.tieneCoords()
          ? { lat: this.lat()!, lng: this.lng()! }
          : this.tieneOrigenCoords()
            ? { lat: this.data.origenLat!, lng: this.data.origenLng! }
            : undefined;
        const lista = await this.api.sugerirDirecciones(clean, bias);
        if (!this.viewDestroyed && seq === this.sugerenciasSeq) {
          this.sugerencias.set(Array.isArray(lista) ? lista : []);
        }
      } finally {
        if (!this.viewDestroyed && seq === this.sugerenciasSeq) {
          this.buscandoSugerencias.set(false);
        }
      }
    }, 380);
  }

  seleccionarSugerencia(sug: DireccionSugerencia): void {
    if (this.sugerenciasTimer) {
      clearTimeout(this.sugerenciasTimer);
      this.sugerenciasTimer = null;
    }
    this.sugerenciasSeq += 1;
    this.sugerencias.set([]);
    this.buscandoSugerencias.set(false);

    const numPrev =
      this.numeroDomicilio().trim() ||
      extraerNumeroDomicilio(this.direccionMostrada(), sug.titulo, sug.subtitulo)?.numero ||
      '';
    const baseDir = (sug.direccion_completa || sug.titulo || '').trim();
    const dirFinal = numPrev ? aplicarNumeroADireccion(baseDir, numPrev) : baseDir;
    const numFinal = extraerNumeroDomicilio(dirFinal)?.numero ?? numPrev;

    this.direccionMostrada.set(dirFinal);
    this.numeroDomicilio.set(numFinal);
    this.ultimoNumeroSincronizado = numFinal;
    this.usuarioEditoDireccion = true;
    this.coordsDeDireccionEscrita = { lat: sug.lat, lng: sug.lng };

    this.lat.set(sug.lat);
    this.lng.set(sug.lng);
    this.esExacto.set(false);
    this.esAproximado.set(true);
    this.pinAjustadoManual.set(true);
    this.cambiosPendientes.set(true);
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);
    this.renderizarMapa(sug.lat, sug.lng, 17, false);
  }

  async buscarDireccionEnMapa(): Promise<void> {
    if (this.sugerenciasTimer) {
      clearTimeout(this.sugerenciasTimer);
      this.sugerenciasTimer = null;
    }
    this.sugerenciasSeq += 1;
    this.sugerencias.set([]);
    this.buscandoSugerencias.set(false);
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);

    const dir = this.direccionMostrada().trim();
    if (!dir) {
      this.mensajeErr.set('Escribe una dirección o pega un enlace de Google Maps.');
      return;
    }

    const parsed = parsearCoordenadasDesdeTexto(dir);
    if (parsed) {
      this.lat.set(parsed.lat);
      this.lng.set(parsed.lng);
      this.esExacto.set(true);
      this.esAproximado.set(false);
      this.pinAjustadoManual.set(false);
      this.cambiosPendientes.set(true);
      this.coordsDeDireccionEscrita = parsed;
      this.renderizarMapa(parsed.lat, parsed.lng, 17, true);
      this.mensajeOk.set('Coordenadas detectadas. Pulsa "Guardar ubicación" para confirmar.');
      return;
    }

    this.buscandoDireccion.set(true);
    try {
      const geo = await this.api.geocodificarDireccion(dir);
      if (this.viewDestroyed) return;
      if (geo.encontrado && coordenadasValidas(geo.lat, geo.lng)) {
        const gLat = normalizarCoordenada(geo.lat)!;
        const gLng = normalizarCoordenada(geo.lng)!;
        const dirFinal = aplicarNumeroADireccion(dir, this.numeroDomicilio().trim());
        this.direccionMostrada.set(dirFinal);
        this.lat.set(gLat);
        this.lng.set(gLng);
        this.esExacto.set(geo.aproximado === false);
        this.esAproximado.set(geo.aproximado !== false);
        this.pinAjustadoManual.set(true);
        this.cambiosPendientes.set(true);
        this.usuarioEditoDireccion = true;
        this.coordsDeDireccionEscrita = { lat: gLat, lng: gLng };
        this.buscandoDireccion.set(false);
        this.renderizarMapa(gLat, gLng, 17, geo.aproximado === false);
        this.mensajeOk.set('Dirección ubicada. Ajusta el pin si hace falta y guarda.');
      } else {
        this.mensajeErr.set('No se encontró esa dirección. Agrega colonia o ciudad, o mueve el pin manualmente.');
      }
    } finally {
      if (!this.viewDestroyed) {
        this.buscandoDireccion.set(false);
      }
    }
  }

  onNumeroInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const nuevo = target.value;
    const actualDir = this.direccionMostrada();
    if (actualDir.trim()) {
      const actualizada = reemplazarNumeroEnDireccion(actualDir, this.ultimoNumeroSincronizado, nuevo);
      this.direccionMostrada.set(actualizada);
    }
    this.numeroDomicilio.set(nuevo);
    this.ultimoNumeroSincronizado = nuevo;
    this.usuarioEditoDireccion = true;
    this.cambiosPendientes.set(true);
    this.mensajeOk.set(null);
  }

  async detectarDireccionDelPin(): Promise<void> {
    if (!this.tieneCoords() || this.detectandoPin()) return;
    if (typeof this.api.obtenerDireccionPorCoordenadas !== 'function') return;
    this.detectandoPin.set(true);
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);
    try {
      const dirDet = await this.api.obtenerDireccionPorCoordenadas(this.lat()!, this.lng()!);
      if (this.viewDestroyed) return;
      if (!dirDet) {
        this.mensajeErr.set('No se pudo detectar la dirección de este punto.');
        return;
      }
      const prevDir = this.direccionMostrada().trim();
      const prevNum = this.numeroDomicilio().trim();
      if (mismaCalleDireccion(prevDir, dirDet) && prevNum) {
        this.direccionMostrada.set(aplicarNumeroADireccion(dirDet, prevNum));
      } else {
        this.direccionMostrada.set(dirDet);
        const detNum = extraerNumeroDomicilio(dirDet)?.numero ?? '';
        this.numeroDomicilio.set(detNum);
        this.ultimoNumeroSincronizado = detNum;
      }
      this.usuarioEditoDireccion = false;
      this.coordsDeDireccionEscrita = null;
      this.cambiosPendientes.set(true);
      this.mensajeOk.set('Dirección actualizada según el pin.');
    } finally {
      if (!this.viewDestroyed) {
        this.detectandoPin.set(false);
      }
    }
  }

  centrarEnPin(): void {
    if (!this.map || !this.tieneCoords()) return;
    const zoomActual = this.map.getZoom();
    this.map.setView([this.lat()!, this.lng()!], Math.max(zoomActual, 16), { animate: true });
  }

  async abrirMapaManual(): Promise<void> {
    this.modoManual.set(true);
    this.mensajeErr.set(null);

    const base =
      this.tieneOrigenCoords()
        ? { lat: this.data.origenLat!, lng: this.data.origenLng! }
        : await this.api.getUbicacionBaseOrg().catch(() => null);
    if (this.viewDestroyed) return;
    const center: [number, number] = base ? [base.lat, base.lng] : MEXICO_CENTER;
    const zoom = base ? ORG_BASE_ZOOM : MEXICO_ZOOM;

    setTimeout(() => {
      if (this.viewDestroyed) return;
      if (!this.ensureMapInstance(center, zoom)) return;
      setTimeout(() => {
        if (!this.viewDestroyed) {
          this.map?.invalidateSize({ animate: false });
        }
      }, 150);
    }, 0);
  }

  async guardarPinActual(): Promise<void> {
    if (this.guardando()) return;
    this.mensajeErr.set(null);
    this.mensajeOk.set(null);
    this.sugerencias.set([]);

    if (!this.tieneCoords()) {
      const dirTxt = this.direccionMostrada().trim();
      if (dirTxt) {
        const parsed = parsearCoordenadasDesdeTexto(dirTxt);
        if (parsed) {
          this.lat.set(parsed.lat);
          this.lng.set(parsed.lng);
        } else {
          this.buscandoDireccion.set(true);
          try {
            const geo = await this.api.geocodificarDireccion(dirTxt);
            if (geo.encontrado && coordenadasValidas(geo.lat, geo.lng)) {
              this.lat.set(normalizarCoordenada(geo.lat)!);
              this.lng.set(normalizarCoordenada(geo.lng)!);
            }
          } finally {
            if (!this.viewDestroyed) this.buscandoDireccion.set(false);
          }
        }
      }
    }

    if (!this.tieneCoords()) {
      this.mensajeErr.set('Primero busca una dirección válida o toca el mapa para fijar el pin.');
      return;
    }

    const coords: CoordenadasGps = {
      lat: this.lat()!,
      lng: this.lng()!,
      precisionMetros: null,
    };
    this.guardando.set(true);
    try {
      let dirFinal = aplicarNumeroADireccion(
        this.direccionMostrada().trim(),
        this.numeroDomicilio().trim()
      );
      if (!dirFinal && typeof this.api.obtenerDireccionPorCoordenadas === 'function') {
        const dirDetectada = await this.api.obtenerDireccionPorCoordenadas(coords.lat, coords.lng);
        if (dirDetectada) {
          dirFinal = dirDetectada;
        }
      }
      this.direccionMostrada.set(dirFinal);
      const detNum = extraerNumeroDomicilio(dirFinal)?.numero ?? this.numeroDomicilio().trim();
      this.numeroDomicilio.set(detNum);
      this.ultimoNumeroSincronizado = detNum;

      this.coordsActualizadas = {
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: null,
        ...(dirFinal ? { direccionDetectada: dirFinal } : {}),
      };

      if (this.data.onGuardarGps) {
        await this.data.onGuardarGps(coords, dirFinal || null);
        this.actualizadaAt.set(new Date().toISOString());
        this.esExacto.set(true);
        this.esAproximado.set(false);
        this.pinAjustadoManual.set(false);
        this.cambiosPendientes.set(false);
        this.usuarioEditoDireccion = false;
        this.coordsDeDireccionEscrita = null;
        this.actualizarMarcador(coords.lat, coords.lng, true);
        this.mensajeOk.set('Ubicación guardada correctamente.');
      } else {
        this.dialogRef.close(this.coordsActualizadas);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar la ubicación.';
      this.mensajeErr.set(msg);
    } finally {
      this.guardando.set(false);
    }
  }

  async copiarUbicacion(): Promise<void> {
    const partes = [this.direccionMostrada(), this.urlPin()].filter(Boolean);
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
      this.esExacto.set(true);
      this.esAproximado.set(false);
      this.pinAjustadoManual.set(false);
      this.actualizadaAt.set(new Date().toISOString());
      this.renderizarMapa(coords.lat, coords.lng, 17, true);

      let dirFinal = '';
      if (typeof this.api.obtenerDireccionPorCoordenadas === 'function') {
        const dirDetectada = await this.api.obtenerDireccionPorCoordenadas(coords.lat, coords.lng);
        if (dirDetectada) {
          const prevDir = this.direccionMostrada().trim();
          const prevNum = this.numeroDomicilio().trim();
          if (mismaCalleDireccion(prevDir, dirDetectada) && prevNum) {
            dirFinal = aplicarNumeroADireccion(dirDetectada, prevNum);
          } else {
            dirFinal = dirDetectada;
            const detNum = extraerNumeroDomicilio(dirFinal)?.numero ?? '';
            this.numeroDomicilio.set(detNum);
            this.ultimoNumeroSincronizado = detNum;
          }
          this.direccionMostrada.set(dirFinal);
          this.usuarioEditoDireccion = false;
          this.coordsDeDireccionEscrita = null;
        }
      }

      this.coordsActualizadas = {
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: coords.precisionMetros,
        ...(dirFinal ? { direccionDetectada: dirFinal } : {}),
      };
      this.capturando.set(false);

      if (this.data.onGuardarGps) {
        this.guardando.set(true);
        await this.data.onGuardarGps(coords, dirFinal || null);
        this.cambiosPendientes.set(false);
        this.mensajeOk.set(
          `Ubicación GPS guardada${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
        );
      } else {
        this.cambiosPendientes.set(false);
        this.mensajeOk.set(
          dirFinal
            ? `GPS y dirección detectados${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
            : `GPS capturado${coords.precisionMetros != null ? ` (±${coords.precisionMetros} m)` : ''}.`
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
