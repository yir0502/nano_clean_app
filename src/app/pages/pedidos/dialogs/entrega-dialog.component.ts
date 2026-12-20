import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatDialog, MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ApiClientService } from '../../../core/api-client.service';
import { Categoria, MetodoPago } from '../../../core/models';
import {
  construirUrlGoogleMapsPin,
  coordenadasValidas,
  obtenerUbicacionDispositivo,
  tieneUbicacion,
} from '../../../core/ubicacion.helpers';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
} from '../../../shared/components/ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';

export interface EntregaDialogData {
  nombreCliente: string;
  folio: string;
  saldoPendiente: number;
  montoTotal: number;
  clienteId?: string | null;
  direccionEntrega?: string | null;
  clienteLat?: number | null;
  clienteLng?: number | null;
  esDomicilio?: boolean;
}

export interface EntregaDialogResponse {
  accion: 'cobrar' | 'deuda' | 'entregar';
  metodoPago?: MetodoPago;
  categoriaIngresoId?: string | null;
  ubicacionGps?: { lat: number; lng: number };
}

@Component({
  selector: 'app-entrega-dialog',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule, MatDialogModule],
  template: `
    <div class="creative-modal-wrapper">
      <div class="modal-bubbles-container" aria-hidden="true">
        <div class="bubble"></div><div class="bubble"></div><div class="bubble"></div>
        <div class="bubble"></div><div class="bubble"></div><div class="bubble"></div><div class="bubble"></div>
      </div>

      <div class="modal-content-glass entrega-dialog">
        <header class="dialog-header">
          <div class="header-lead">
            <span class="header-icon">
              <mat-icon aria-hidden="true">payments</mat-icon>
            </span>
            <h2 class="dialog-title">Entregar pedido</h2>
          </div>
          <button
            type="button"
            class="btn-close"
            (click)="cerrar()"
            aria-label="Cerrar">
            <mat-icon aria-hidden="true">close</mat-icon>
          </button>
        </header>

        <div class="dialog-body">
          <p class="info-text">
            Pedido <strong class="folio-text">{{ data.folio }}</strong> de <strong>{{ data.nombreCliente }}</strong>.
          </p>

          <ng-container *ngIf="data.saldoPendiente > 0; else pagadoTpl">
            <div class="saldo-card">
              <span class="saldo-label">Saldo a liquidar</span>
              <span class="saldo-value">&#36;{{ data.saldoPendiente.toFixed(2) }}</span>
            </div>

            <p class="question">Método de cobro en un toque:</p>
            <div class="metodos-grid" role="group" aria-label="Método de cobro">
              <button
                type="button"
                *ngFor="let m of metodos"
                class="metodo-chip"
                [class.active]="metodoSeleccionado() === m.id"
                [attr.aria-pressed]="metodoSeleccionado() === m.id"
                (click)="metodoSeleccionado.set(m.id)">
                <mat-icon aria-hidden="true">{{ m.icon }}</mat-icon>
                <span>{{ m.label }}</span>
              </button>
            </div>

            <div class="categoria-inline-row" *ngIf="categoriasIngreso().length > 0">
              <button
                type="button"
                class="categoria-pill-btn"
                [attr.aria-expanded]="mostrarCategorias()"
                (click)="mostrarCategorias.set(!mostrarCategorias())">
                <mat-icon aria-hidden="true">sell</mat-icon>
                <span>Categoría: <strong>{{ categoriaSeleccionadaNombre() }}</strong></span>
                <span class="cambiar-link">{{ mostrarCategorias() ? 'Ocultar' : 'Cambiar' }}</span>
              </button>

              <div class="categoria-chips-panel" *ngIf="mostrarCategorias()">
                <button
                  type="button"
                  *ngFor="let c of categoriasIngreso()"
                  class="categoria-chip"
                  [class.active]="categoriaSeleccionada() === c.id"
                  [attr.aria-pressed]="categoriaSeleccionada() === c.id"
                  (click)="seleccionarCategoria(c.id)">
                  {{ c.nombre }}
                </button>
              </div>
            </div>
          </ng-container>

          <ng-template #pagadoTpl>
            <div class="paid-banner">
              <mat-icon aria-hidden="true">verified</mat-icon>
              <span>Pedido liquidado (&#36;0.00 pendiente)</span>
            </div>
          </ng-template>

          <div class="gps-box" *ngIf="mostrarBloqueGps()">
            <div class="gps-hd">
              <mat-icon aria-hidden="true">location_on</mat-icon>
              <span>Ubicación exacta del cliente (GPS)</span>
            </div>
            <p class="gps-dir" *ngIf="data.direccionEntrega">{{ data.direccionEntrega }}</p>

            <div class="gps-captured" *ngIf="gpsCapturado() as gps; else gpsBtnTpl">
              <span class="gps-captured-txt">
                <mat-icon aria-hidden="true">gps_fixed</mat-icon>
                <span>
                  GPS capturado{{ gps.precisionMetros !== null && gps.precisionMetros !== undefined ? (' (±' + gps.precisionMetros + ' m)') : '' }} — se guardará al entregar
                </span>
              </span>
              <div class="gps-mini-acts">
                <button type="button" class="gps-link-btn" (click)="verEnMapa()">Ver mapa</button>
                <button type="button" class="gps-link-btn gps-link-btn--rm" (click)="quitarGpsCapturado()">Quitar</button>
              </div>
            </div>

            <ng-template #gpsBtnTpl>
              <button
                type="button"
                class="gps-capture-btn"
                [disabled]="capturandoGps()"
                (click)="capturarGpsEntrega()">
                <mat-spinner *ngIf="capturandoGps()" diameter="15"></mat-spinner>
                <mat-icon *ngIf="!capturandoGps()" aria-hidden="true">my_location</mat-icon>
                <span>
                  {{
                    capturandoGps()
                      ? 'Obteniendo ubicación GPS...'
                      : tieneGpsPrevio()
                        ? 'Actualizar ubicación GPS'
                        : 'Usar ubicación de este dispositivo'
                  }}
                </span>
              </button>
            </ng-template>

            <span class="gps-err" *ngIf="gpsError()" role="alert">{{ gpsError() }}</span>

            <a
              *ngIf="urlMapsPrevio() as mapsUrl"
              class="gps-maps-link"
              [href]="mapsUrl"
              target="_blank"
              rel="noopener noreferrer">
              <mat-icon aria-hidden="true">open_in_new</mat-icon>
              <span>Abrir en Google Maps</span>
            </a>
          </div>
        </div>

        <div class="dialog-actions">
          <ng-container *ngIf="data.saldoPendiente > 0; else confirmarSoloTpl">
            <button type="button" class="btn-registrar" (click)="cobrarYEntregar()">
              <mat-icon aria-hidden="true">payments</mat-icon>
              <span>Cobrar &#36;{{ data.saldoPendiente.toFixed(2) }} y entregar</span>
            </button>
            <button type="button" class="btn-deuda" (click)="dejarEnDeudas()">
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <span>Entregar y dejar en deudas</span>
            </button>
          </ng-container>
          <ng-template #confirmarSoloTpl>
            <button type="button" class="btn-registrar" (click)="soloEntregar()">
              <mat-icon aria-hidden="true">check_circle</mat-icon>
              <span>Confirmar entrega</span>
            </button>
          </ng-template>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .creative-modal-wrapper {
      font-family: var(--font-ui);
      font-variant-numeric: tabular-nums;
    }

    .entrega-dialog {
      padding: 20px;
      max-width: 400px;
      text-align: left;
    }

    .dialog-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
    }

    .header-lead {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .header-icon {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      border-radius: 10px;
      flex-shrink: 0;
      background: rgba(25, 106, 255, 0.12);
      border: 1px solid rgba(25, 106, 255, 0.2);
      color: var(--brand-primary, #196aff);
    }

    .header-icon mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }

    .dialog-title {
      font-family: inherit;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }

    .btn-close {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      background: rgba(255, 255, 255, 0.78);
      color: #475569;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
    }

    .btn-close:hover {
      background: #ffffff;
      color: #0f172a;
      border-color: #94a3b8;
    }

    .btn-close mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }

    button:focus-visible {
      outline: 2px solid var(--brand-primary, #196aff);
      outline-offset: 2px;
    }

    .dialog-body {
      margin-bottom: 18px;
    }

    .info-text {
      font-family: inherit;
      font-size: 0.9rem;
      color: #475569;
      line-height: 1.45;
      margin: 0 0 14px;
    }

    .info-text strong {
      color: #0f172a;
      font-weight: 700;
    }

    .folio-text {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
    }

    .saldo-card {
      background: linear-gradient(135deg, rgba(255, 251, 235, 0.94), rgba(254, 243, 199, 0.9));
      border-radius: 12px;
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      margin-bottom: 14px;
      border: 1px solid #fcd34d;
      box-shadow: 0 4px 12px rgba(217, 119, 6, 0.12);
    }

    .saldo-label {
      font-size: 0.78rem;
      font-weight: 700;
      color: #b45309;
      letter-spacing: 0.02em;
    }

    .saldo-value {
      font-size: 1.75rem;
      font-weight: 800;
      color: #9a3412;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }

    .question {
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
      margin: 0 0 8px;
    }

    .metodos-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .metodo-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 40px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      background: rgba(255, 255, 255, 0.84);
      color: #334155;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }

    .metodo-chip:hover {
      background: #ffffff;
      border-color: #94a3b8;
    }

    .metodo-chip mat-icon {
      font-size: 17px;
      width: 17px;
      height: 17px;
      flex-shrink: 0;
    }

    .metodo-chip.active {
      background: var(--brand-primary, #196aff);
      color: #ffffff;
      border-color: var(--brand-primary, #196aff);
      box-shadow: 0 2px 8px rgba(25, 106, 255, 0.25);
    }

    .categoria-inline-row {
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .categoria-pill-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      align-self: flex-start;
      padding: 6px 11px;
      border-radius: 999px;
      border: 1px dashed #cbd5e1;
      background: rgba(255, 255, 255, 0.8);
      color: #475569;
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    .categoria-pill-btn mat-icon {
      font-size: 15px;
      width: 15px;
      height: 15px;
    }

    .categoria-pill-btn strong {
      color: #0f172a;
      font-weight: 600;
    }

    .categoria-pill-btn .cambiar-link {
      color: var(--brand-primary, #196aff);
      font-weight: 700;
      margin-left: 4px;
    }

    .categoria-chips-panel {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .categoria-chip {
      padding: 6px 11px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: rgba(255, 255, 255, 0.86);
      color: #334155;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .categoria-chip.active {
      background: var(--brand-primary, #196aff);
      color: #ffffff;
      border-color: var(--brand-primary, #196aff);
    }

    .dialog-actions {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }

    .btn-registrar,
    .btn-deuda {
      width: 100%;
      min-height: 42px;
      padding: 9px 14px;
      border-radius: 10px;
      font-family: inherit;
      font-variant-numeric: tabular-nums;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      transition: background 0.16s ease, transform 0.16s ease, border-color 0.16s ease;
    }

    .btn-registrar mat-icon,
    .btn-deuda mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }

    .btn-registrar {
      border: 0;
      background: linear-gradient(135deg, #10b981, #059669);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.9rem;
      box-shadow: 0 3px 10px rgba(5, 150, 105, 0.25);
    }

    .btn-registrar:hover {
      filter: brightness(1.04);
      transform: translateY(-1px);
    }

    .btn-deuda {
      min-height: 40px;
      background: rgba(255, 251, 235, 0.86);
      color: #b45309;
      border: 1px solid #f59e0b;
      font-weight: 600;
      font-size: 0.86rem;
    }

    .btn-deuda:hover {
      background: #fef3c7;
      border-color: #d97706;
    }

    .paid-banner {
      display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 11px;
      background: #ecfdf5; border: 1px solid #a7f3d0; color: #047857; font-size: 0.88rem; font-weight: 700;
      margin-bottom: 12px;
      mat-icon { font-size: 19px; width: 19px; height: 19px; flex-shrink: 0; }
    }

    .gps-box {
      margin-top: 12px; padding: 11px 12px; border-radius: 12px;
      background: #f0f9ff; border: 1px solid #bae6fd; display: grid; gap: 7px;
    }

    .gps-hd {
      display: flex; align-items: center; gap: 6px; font-size: 0.8rem; font-weight: 800; color: #0c4a6e;
      mat-icon { font-size: 16px; width: 16px; height: 16px; color: #0284c7; }
    }

    .gps-dir { margin: 0; font-size: 12px; color: #334155; font-weight: 600; line-height: 1.35; }

    .gps-capture-btn {
      width: 100%; min-height: 40px; padding: 0 12px; border-radius: 10px;
      border: 1px solid #7dd3fc; background: #ffffff; color: #0369a1;
      font-family: inherit; font-size: 12.5px; font-weight: 700;
      display: inline-flex; align-items: center; justify-content: center; gap: 7px; cursor: pointer;
      mat-icon { font-size: 17px; width: 17px; height: 17px; }
      &:disabled { opacity: .65; cursor: not-allowed; }
    }

    .gps-captured {
      padding: 8px 10px; border-radius: 10px; background: #ecfdf5; border: 1px solid #86efac;
      display: grid; gap: 5px;
    }

    .gps-captured-txt {
      display: flex; align-items: flex-start; gap: 6px; font-size: 12px; font-weight: 700; color: #047857;
      mat-icon { font-size: 16px; width: 16px; height: 16px; flex-shrink: 0; margin-top: 1px; }
    }

    .gps-mini-acts { display: flex; gap: 12px; }
    .gps-link-btn {
      border: 0; background: none; padding: 0; color: #0284c7; font-size: 12px; font-weight: 700; cursor: pointer;
      &--rm { color: #dc2626; }
    }

    .gps-err { font-size: 11.5px; font-weight: 600; color: #b91c1c; }

    .gps-maps-link {
      display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 700;
      color: #0284c7; text-decoration: none; justify-self: start;
      mat-icon { font-size: 14px; width: 14px; height: 14px; }
    }
  `],
})
export class EntregaDialogComponent implements OnInit {
  data = inject<EntregaDialogData>(MAT_DIALOG_DATA);
  private dialogRef = inject(MatDialogRef<EntregaDialogComponent, EntregaDialogResponse>);
  private dialog = inject(MatDialog);
  private api = inject(ApiClientService);

  metodoSeleccionado = signal<MetodoPago>('efectivo');
  categoriasIngreso = signal<Categoria[]>([]);
  categoriaSeleccionada = signal<string | null>(null);
  mostrarCategorias = signal<boolean>(false);
  capturandoGps = signal<boolean>(false);
  gpsCapturado = signal<{ lat: number; lng: number; precisionMetros?: number | null } | null>(null);
  gpsError = signal<string | null>(null);

  readonly mostrarBloqueGps = computed(() => Boolean(this.data.clienteId || this.data.esDomicilio));
  readonly tieneGpsPrevio = computed(() => coordenadasValidas(this.data.clienteLat, this.data.clienteLng));
  readonly urlMapsPrevio = computed(() => {
    const gps = this.gpsCapturado();
    const lat = gps?.lat ?? this.data.clienteLat ?? null;
    const lng = gps?.lng ?? this.data.clienteLng ?? null;
    if (!tieneUbicacion({ direccion: this.data.direccionEntrega, lat, lng })) return null;
    return construirUrlGoogleMapsPin({ direccion: this.data.direccionEntrega, lat, lng });
  });

  categoriaSeleccionadaNombre = computed(
    () => this.categoriasIngreso().find((c) => c.id === this.categoriaSeleccionada())?.nombre || 'Automática'
  );

  readonly metodos: { id: MetodoPago; label: string; icon: string }[] = [
    { id: 'efectivo', label: 'Efectivo', icon: 'attach_money' },
    { id: 'transferencia', label: 'Transferencia', icon: 'sync_alt' },
    { id: 'tarjeta', label: 'Tarjeta', icon: 'credit_card' },
    { id: 'mercado_pago', label: 'Mercado Pago', icon: 'qr_code_scanner' },
  ];

  ngOnInit(): void {
    if (this.data.saldoPendiente > 0) {
      void this.cargarCategorias();
    }
  }

  private async cargarCategorias(): Promise<void> {
    try {
      const cats = await this.api.listCategorias('ingreso');
      const activas = cats.filter((c) => c.activo !== false);
      const lista = activas.length > 0 ? activas : cats;
      this.categoriasIngreso.set(lista);
      if (!this.categoriaSeleccionada() && lista.length > 0) {
        this.categoriaSeleccionada.set(lista.length > 1 ? lista[1].id : lista[0].id);
      }
    } catch {
      // El backend asigna la categoria por defecto si falla la consulta
    }
  }

  seleccionarCategoria(id: string): void {
    this.categoriaSeleccionada.set(id);
    this.mostrarCategorias.set(false);
  }

  async capturarGpsEntrega(): Promise<void> {
    if (this.capturandoGps()) return;
    this.gpsError.set(null);
    this.capturandoGps.set(true);
    try {
      const coords = await obtenerUbicacionDispositivo();
      this.gpsCapturado.set({
        lat: coords.lat,
        lng: coords.lng,
        precisionMetros: coords.precisionMetros,
      });
    } catch (err: unknown) {
      this.gpsError.set(err instanceof Error ? err.message : 'No se pudo obtener la ubicación GPS.');
    } finally {
      this.capturandoGps.set(false);
    }
  }

  quitarGpsCapturado(): void {
    this.gpsCapturado.set(null);
    this.gpsError.set(null);
  }

  verEnMapa(): void {
    const gps = this.gpsCapturado();
    if (!gps) return;
    this.dialog.open<UbicacionMapaDialogComponent, UbicacionMapaDialogData>(UbicacionMapaDialogComponent, {
      width: '420px',
      maxWidth: '94vw',
      maxHeight: '92dvh',
      panelClass: 'ubicacion-mapa-panel',
      data: {
        titulo: this.data.nombreCliente,
        subtitulo: this.data.folio,
        direccion: this.data.direccionEntrega,
        lat: gps.lat,
        lng: gps.lng,
      },
    });
  }

  private buildGpsPayload(): { ubicacionGps?: { lat: number; lng: number } } {
    const gps = this.gpsCapturado();
    return gps ? { ubicacionGps: { lat: gps.lat, lng: gps.lng } } : {};
  }

  cobrarYEntregar(): void {
    this.dialogRef.close({
      accion: 'cobrar',
      metodoPago: this.metodoSeleccionado(),
      categoriaIngresoId: this.categoriaSeleccionada() || undefined,
      ...this.buildGpsPayload(),
    });
  }

  dejarEnDeudas(): void {
    this.dialogRef.close({
      accion: 'deuda',
      ...this.buildGpsPayload(),
    });
  }

  soloEntregar(): void {
    this.dialogRef.close({
      accion: 'entregar',
      ...this.buildGpsPayload(),
    });
  }

  cerrar(): void {
    this.dialogRef.close();
  }
}
