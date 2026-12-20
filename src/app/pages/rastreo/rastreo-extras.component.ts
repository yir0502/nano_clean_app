import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import type { PedidoExtraAplicado, RastreoExtraDisponible } from '../../core/models';
import {
  construirUrlGoogleMapsPin,
  coordenadasValidas,
  obtenerUbicacionDispositivo,
  parsearCoordenadasDesdeTexto,
} from '../../core/ubicacion.helpers';

export interface RastreoExtraToggleEvent {
  extraId: string;
  habilitado: boolean;
  direccionEntrega?: string | null;
  entregaLat?: number | null;
  entregaLng?: number | null;
}

@Component({
  selector: 'app-rastreo-extras',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <section class="rx-card" aria-label="Servicios extra disponibles">
        <header class="rx-head">
          <div class="rx-lead">
            <span class="rx-ico">
              <mat-icon aria-hidden="true">auto_awesome</mat-icon>
            </span>
            <div>
              <h2>Servicios Extra</h2>
              <p>Aroma especial, entrega a domicilio y más</p>
            </div>
          </div>
          <span class="rx-state" [class.is-open]="algunoEditable()" [class.is-locked]="!algunoEditable()">
            <mat-icon aria-hidden="true">{{ algunoEditable() ? 'lock_open' : 'lock' }}</mat-icon>
            <span>{{ algunoEditable() ? 'Disponible' : 'Cerrado' }}</span>
          </span>
        </header>

        <div class="rx-banner" [class.is-locked]="!algunoEditable()">
          <mat-icon aria-hidden="true">{{ algunoEditable() ? 'schedule' : 'info' }}</mat-icon>
          <span>
            @if (algunoEditable()) {
              Activa o quita servicios adicionales para tu pedido. Los insumos de lavado aplican en <strong>Recibido</strong> y el <strong>Servicio a domicilio</strong> hasta que esté <strong>Listo</strong>.
            } @else {
              Tu pedido ya fue finalizado o se encuentra en una etapa donde no es posible modificar servicios adicionales.
            }
          </span>
        </div>

        @if (extrasDisponibles().length > 0) {
          <div class="rx-list">
            @for (extra of extrasDisponibles(); track extra.id) {
              @let editable = isExtraEditable(extra);
              @let editandoDir = editingDirExtraId() === extra.id;
              <div class="rx-item" [class.is-active]="extra.aplicado" [class.is-delivery]="extra.requiere_direccion">
                <div class="rx-item__row">
                  <div class="rx-item__info">
                    <span class="rx-item__ico" [class.is-delivery]="extra.requiere_direccion">
                      <mat-icon aria-hidden="true">{{ extra.icono || 'auto_awesome' }}</mat-icon>
                    </span>
                    <div class="rx-item__txt">
                      <strong>{{ extra.nombre }}</strong>
                      @if (extra.descripcion) {
                        <p>{{ extra.descripcion }}</p>
                      }
                      <div class="rx-price">
                        @if (extra.tipo_cobro === 'kg') {
                          @if (extra.aplicable && extra.cantidad_kg) {
                            <span class="rx-amt">+{{ extra.monto_calculado | currency:'MXN' }}</span>
                            <span class="rx-sub">({{ extra.precio | currency:'MXN' }}/kg × {{ extra.cantidad_kg }} kg)</span>
                          } @else {
                            <span class="rx-sub">{{ extra.precio | currency:'MXN' }}/kg · Requiere kilos registrados</span>
                          }
                        } @else {
                          <span class="rx-amt">+{{ extra.monto_calculado | currency:'MXN' }}</span>
                          <span class="rx-sub">por pedido</span>
                        }
                      </div>
                      <span class="rx-win" [class.is-locked]="!editable">
                        @if (editable) {
                          {{ extra.etapa_limite_cliente === 'listo' ? 'Disponible hasta Listo' : 'Disponible antes de lavar' }}
                        } @else {
                          {{ extra.etapa_limite_cliente === 'listo' ? 'No modificable' : 'Bloqueado al iniciar lavado' }}
                        }
                      </span>
                    </div>
                  </div>

                  <div class="rx-item__ctrl">
                    @if (editable) {
                      <button
                        type="button"
                        class="rx-btn"
                        [class.is-added]="extra.aplicado"
                        [class.is-delivery]="extra.requiere_direccion && !extra.aplicado"
                        [disabled]="togglingId() !== null || (!extra.aplicado && !extra.aplicable)"
                        (click)="onPrimaryAction(extra)">
                        @if (togglingId() === extra.id) {
                          <mat-spinner diameter="15"></mat-spinner>
                          <span>Guardando...</span>
                        } @else if (extra.aplicado) {
                          <mat-icon aria-hidden="true">check_circle</mat-icon>
                          <span>Agregado</span>
                        } @else {
                          <mat-icon aria-hidden="true">{{ extra.requiere_direccion ? 'local_shipping' : 'add_circle_outline' }}</mat-icon>
                          <span>{{ extra.requiere_direccion ? 'Solicitar' : 'Agregar' }}</span>
                        }
                      </button>
                    } @else if (extra.aplicado) {
                      <span class="rx-pill-on">
                        <mat-icon aria-hidden="true">check_circle</mat-icon>
                        <span>Incluido</span>
                      </span>
                    } @else {
                      <span class="rx-pill-off">No incluido</span>
                    }
                  </div>
                </div>

                @if (extra.requiere_direccion && extra.aplicado && !editandoDir) {
                  <div class="rx-addr-view">
                    <span class="rx-addr-view__txt">
                      <mat-icon aria-hidden="true">{{ tieneCoordsActuales() ? 'gps_fixed' : 'location_on' }}</mat-icon>
                      <span>{{ direccionMostrada() || 'Dirección por confirmar en sucursal' }}</span>
                    </span>
                    <div class="rx-addr-view__acts">
                      @if (urlMapsActual(); as mapsUrl) {
                        <a class="rx-addr-edit" [href]="mapsUrl" target="_blank" rel="noopener noreferrer">
                          Ver en Maps
                        </a>
                      }
                      @if (editable) {
                        <button
                          type="button"
                          class="rx-addr-edit"
                          [disabled]="togglingId() !== null"
                          (click)="abrirEditorDireccion(extra)">
                          Editar
                        </button>
                      }
                    </div>
                  </div>
                }

                @if (editandoDir) {
                  <div class="rx-addr-form">
                    <label class="rx-addr-lbl" [for]="'rx-dir-' + extra.id">
                      Dirección de entrega y referencias (o comparte tu GPS)
                    </label>
                    <input
                      [id]="'rx-dir-' + extra.id"
                      type="text"
                      class="rx-addr-inp"
                      maxlength="240"
                      [value]="direccionDraft()"
                      (input)="onDireccionInput($event)"
                      placeholder="Ej. Av. Principal #45, portón blanco o enlace Maps" />
                    <div class="rx-gps-row">
                      <button
                        type="button"
                        class="rx-gps-btn"
                        [disabled]="capturandoGps() || togglingId() !== null"
                        (click)="capturarGpsCliente()">
                        @if (capturandoGps()) {
                          <mat-spinner diameter="14"></mat-spinner>
                          <span>Obteniendo GPS...</span>
                        } @else {
                          <mat-icon aria-hidden="true">my_location</mat-icon>
                          <span>{{ tieneDraftCoords() ? 'Actualizar mi GPS' : 'Usar mi ubicación actual (GPS)' }}</span>
                        }
                      </button>
                      @if (tieneDraftCoords()) {
                        <span class="rx-gps-ok">
                          <mat-icon aria-hidden="true">check_circle</mat-icon>
                          <span>GPS listo{{ precisionDraft() !== null ? ' (±' + precisionDraft() + ' m)' : '' }}</span>
                        </span>
                      }
                    </div>
                    @if (direccionError()) {
                      <span class="rx-addr-err" role="alert">{{ direccionError() }}</span>
                    }
                    <div class="rx-addr-acts">
                      <button
                        type="button"
                        class="rx-btn-sec"
                        [disabled]="togglingId() !== null"
                        (click)="cancelarDireccion()">
                        Cancelar
                      </button>
                      <button
                        type="button"
                        class="rx-btn is-delivery"
                        [disabled]="togglingId() !== null"
                        (click)="confirmarConDireccion(extra)">
                        <mat-icon aria-hidden="true">check</mat-icon>
                        <span>
                          {{
                            extra.aplicado
                              ? 'Guardar dirección'
                              : 'Confirmar (+' + (extra.monto_calculado | currency:'MXN') + ')'
                          }}
                        </span>
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </div>
        }

        @if (extrasSoloSucursal().length > 0) {
          <div class="rx-other">
            <span class="rx-other__lbl">Otros extras incluidos en sucursal:</span>
            <div class="rx-other__chips">
              @for (ex of extrasSoloSucursal(); track ex.id) {
                <span class="rx-other__chip">
                  {{ ex.nombre }} · {{ ex.monto | currency:'MXN' }}
                </span>
              }
            </div>
            @if (direccionEntrega() && !algunoVisibleConDireccion()) {
              <div class="rx-addr-view">
                <span class="rx-addr-view__txt">
                  <mat-icon aria-hidden="true">location_on</mat-icon>
                  <span>{{ direccionEntrega() }}</span>
                </span>
              </div>
            }
          </div>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; margin-bottom: 18px; }
    * { box-sizing: border-box; }
    .rx-card {
      background: #fff; border-radius: 18px; padding: 16px;
      border: 1.5px solid #ddd6fe;
      box-shadow: 0 8px 24px rgba(109, 40, 217, 0.1);
      display: grid; gap: 12px; text-align: left;
    }
    .rx-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .rx-lead { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .rx-lead h2 { margin: 0; font-size: 1rem; font-weight: 800; color: #0f172a; line-height: 1.2; }
    .rx-lead p { margin: 2px 0 0; font-size: 12px; color: #64748b; }
    .rx-ico {
      width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; flex-shrink: 0;
      background: linear-gradient(135deg, #ede9fe, #dbeafe); color: #6d28d9;
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
    }
    .rx-state {
      display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 99px;
      font-size: 11px; font-weight: 700; white-space: nowrap;
      mat-icon { font-size: 14px; width: 14px; height: 14px; }
      &.is-open { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
      &.is-locked { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    }
    .rx-banner {
      display: flex; align-items: flex-start; gap: 8px; padding: 9px 11px; border-radius: 11px;
      background: #f5f3ff; border: 1px solid #ddd6fe; color: #4c1d95; font-size: 12px; line-height: 1.4;
      mat-icon { font-size: 17px; width: 17px; height: 17px; flex-shrink: 0; margin-top: 1px; color: #7c3aed; }
      &.is-locked { background: #f8fafc; border-color: #e2e8f0; color: #475569; mat-icon { color: #64748b; } }
    }
    .rx-list { display: grid; gap: 9px; }
    .rx-item {
      display: grid; gap: 9px; padding: 11px 12px; border-radius: 13px; border: 1.5px solid #e2e8f0; background: #f8fafc;
      transition: border-color .16s, background .16s;
      &.is-active { border-color: #8b5cf6; background: #faf5ff; }
      &.is-delivery.is-active { border-color: #0284c7; background: #f0f9ff; }
    }
    .rx-item__row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .rx-item__info { display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 190px; }
    .rx-item__ico {
      width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
      background: #fff; border: 1px solid #ddd6fe; color: #7c3aed;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
      &.is-delivery { border-color: #bae6fd; color: #0284c7; }
    }
    .rx-item__txt { display: grid; gap: 2px; min-width: 0; }
    .rx-item__txt strong { font-size: 14px; font-weight: 700; color: #0f172a; }
    .rx-item__txt p { margin: 0; font-size: 12px; color: #475569; line-height: 1.35; }
    .rx-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px; margin-top: 2px; }
    .rx-amt { font-size: 13px; font-weight: 800; color: #6d28d9; }
    .rx-sub { font-size: 11.5px; color: #64748b; }
    .rx-win { font-size: 10.5px; font-weight: 700; color: #0369a1; &.is-locked { color: #64748b; } }
    .rx-item__ctrl { flex-shrink: 0; margin-left: auto; }
    .rx-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      height: 36px; padding: 0 13px; border-radius: 99px; border: 1.5px solid #7c3aed;
      background: #7c3aed; color: #fff; font-size: 12.5px; font-weight: 700; cursor: pointer;
      mat-icon { font-size: 16px; width: 16px; height: 16px; }
      &:disabled { opacity: .55; cursor: not-allowed; }
      &.is-delivery { border-color: #0284c7; background: #0284c7; }
      &.is-added { background: #ecfdf5; border-color: #10b981; color: #047857; }
    }
    .rx-btn-sec {
      height: 36px; padding: 0 12px; border-radius: 99px; border: 1px solid #cbd5e1;
      background: #fff; color: #475569; font-size: 12px; font-weight: 700; cursor: pointer;
    }
    .rx-pill-on, .rx-pill-off {
      display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: 99px;
      font-size: 12px; font-weight: 700;
      mat-icon { font-size: 15px; width: 15px; height: 15px; }
    }
    .rx-pill-on { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .rx-pill-off { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
    .rx-addr-view {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 8px 10px; border-radius: 10px; background: #fff; border: 1px solid #bae6fd;
    }
    .rx-addr-view__txt {
      display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: #0c4a6e;
      mat-icon { font-size: 16px; width: 16px; height: 16px; color: #0284c7; flex-shrink: 0; }
    }
    .rx-addr-edit {
      border: 0; background: none; color: #0284c7; font-size: 12px; font-weight: 700; cursor: pointer; padding: 2px 4px; text-decoration: none;
      &:hover { text-decoration: underline; }
    }
    .rx-addr-view__acts { display: inline-flex; align-items: center; gap: 10px; }
    .rx-gps-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .rx-gps-btn {
      display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 11px; border-radius: 9px;
      border: 1px solid #7dd3fc; background: #f0f9ff; color: #0369a1; font-size: 12px; font-weight: 700; cursor: pointer;
      mat-icon { font-size: 16px; width: 16px; height: 16px; }
      &:disabled { opacity: .6; cursor: not-allowed; }
    }
    .rx-gps-ok {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 99px;
      background: #ecfdf5; border: 1px solid #a7f3d0; color: #047857; font-size: 11.5px; font-weight: 700;
      mat-icon { font-size: 14px; width: 14px; height: 14px; }
    }
    .rx-addr-form {
      display: grid; gap: 7px; padding: 10px; border-radius: 11px; background: #fff; border: 1.5px solid #7dd3fc;
    }
    .rx-addr-lbl { font-size: 12px; font-weight: 700; color: #0f172a; }
    .rx-addr-inp {
      width: 100%; height: 38px; padding: 0 11px; border-radius: 9px; border: 1.5px solid #94a3b8;
      font-size: 13px; font-weight: 600; color: #0f172a; outline: 0;
      &:focus { border-color: #0284c7; box-shadow: 0 0 0 3px rgba(2, 132, 199, .15); }
    }
    .rx-addr-err { font-size: 11.5px; font-weight: 600; color: #dc2626; }
    .rx-addr-acts { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
    .rx-other { display: grid; gap: 6px; padding-top: 8px; border-top: 1px dashed #e2e8f0; }
    .rx-other__lbl { font-size: 11.5px; font-weight: 700; color: #64748b; }
    .rx-other__chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .rx-other__chip { padding: 3px 9px; border-radius: 99px; background: #f1f5f9; color: #334155; font-size: 12px; font-weight: 600; }
  `],
})
export class RastreoExtrasComponent {
  readonly extrasDisponibles = input<readonly RastreoExtraDisponible[]>([]);
  readonly extrasAplicados = input<readonly PedidoExtraAplicado[]>([]);
  readonly puedeEditar = input<boolean>(false);
  readonly togglingId = input<string | null>(null);
  readonly direccionEntrega = input<string | null>(null);
  readonly direccionCliente = input<string | null>(null);
  readonly entregaLat = input<number | null>(null);
  readonly entregaLng = input<number | null>(null);
  readonly clienteLat = input<number | null>(null);
  readonly clienteLng = input<number | null>(null);

  readonly toggleExtra = output<RastreoExtraToggleEvent>();

  readonly editingDirExtraId = signal<string | null>(null);
  readonly direccionDraft = signal<string>('');
  readonly latDraft = signal<number | null>(null);
  readonly lngDraft = signal<number | null>(null);
  readonly precisionDraft = signal<number | null>(null);
  readonly capturandoGps = signal<boolean>(false);
  readonly direccionError = signal<string | null>(null);

  readonly extrasSoloSucursal = computed<PedidoExtraAplicado[]>(() => {
    const idsVisibles = new Set(this.extrasDisponibles().map((e) => e.id));
    return this.extrasAplicados().filter((e) => !idsVisibles.has(e.id));
  });

  readonly algunoEditable = computed<boolean>(() => {
    const disp = this.extrasDisponibles();
    if (disp.length === 0) return this.puedeEditar();
    return disp.some((e) => this.isExtraEditable(e));
  });

  readonly algunoVisibleConDireccion = computed<boolean>(() =>
    this.extrasDisponibles().some((e) => e.aplicado && Boolean(e.requiere_direccion))
  );

  readonly direccionMostrada = computed<string>(() =>
    (this.direccionEntrega() || this.direccionCliente() || '').trim()
  );

  readonly tieneCoordsActuales = computed<boolean>(() => {
    const lat = this.entregaLat() ?? this.clienteLat();
    const lng = this.entregaLng() ?? this.clienteLng();
    return coordenadasValidas(lat, lng);
  });

  readonly tieneDraftCoords = computed<boolean>(() =>
    coordenadasValidas(this.latDraft(), this.lngDraft())
  );

  readonly urlMapsActual = computed<string | null>(() => {
    const lat = this.entregaLat() ?? this.clienteLat();
    const lng = this.entregaLng() ?? this.clienteLng();
    return construirUrlGoogleMapsPin({
      direccion: this.direccionMostrada(),
      lat,
      lng,
    });
  });

  readonly visible = computed<boolean>(
    () => this.extrasDisponibles().length > 0 || this.extrasSoloSucursal().length > 0
  );

  isExtraEditable(extra: RastreoExtraDisponible): boolean {
    return extra.puede_editar !== undefined ? extra.puede_editar : this.puedeEditar();
  }

  onPrimaryAction(extra: RastreoExtraDisponible): void {
    if (extra.aplicado) {
      this.editingDirExtraId.set(null);
      this.direccionError.set(null);
      this.toggleExtra.emit({ extraId: extra.id, habilitado: false });
      return;
    }

    if (extra.requiere_direccion) {
      this.abrirEditorDireccion(extra);
      return;
    }

    this.toggleExtra.emit({ extraId: extra.id, habilitado: true });
  }

  abrirEditorDireccion(extra: RastreoExtraDisponible): void {
    this.editingDirExtraId.set(extra.id);
    this.direccionDraft.set(this.direccionMostrada());
    const latInit = this.entregaLat() ?? this.clienteLat() ?? null;
    const lngInit = this.entregaLng() ?? this.clienteLng() ?? null;
    this.latDraft.set(coordenadasValidas(latInit, lngInit) ? latInit : null);
    this.lngDraft.set(coordenadasValidas(latInit, lngInit) ? lngInit : null);
    this.precisionDraft.set(null);
    this.direccionError.set(null);
  }

  cancelarDireccion(): void {
    this.editingDirExtraId.set(null);
    this.direccionError.set(null);
    this.precisionDraft.set(null);
  }

  onDireccionInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.direccionDraft.set(target.value);
    const parsed = parsearCoordenadasDesdeTexto(target.value);
    if (parsed) {
      this.latDraft.set(parsed.lat);
      this.lngDraft.set(parsed.lng);
      this.precisionDraft.set(null);
    }
    if (this.direccionError()) {
      this.direccionError.set(null);
    }
  }

  async capturarGpsCliente(): Promise<void> {
    if (this.capturandoGps()) return;
    this.direccionError.set(null);
    this.capturandoGps.set(true);
    try {
      const coords = await obtenerUbicacionDispositivo();
      this.latDraft.set(coords.lat);
      this.lngDraft.set(coords.lng);
      this.precisionDraft.set(coords.precisionMetros ?? null);
    } catch (err: unknown) {
      this.direccionError.set(
        err instanceof Error ? err.message : 'No se pudo obtener tu ubicación GPS.'
      );
    } finally {
      this.capturandoGps.set(false);
    }
  }

  confirmarConDireccion(extra: RastreoExtraDisponible): void {
    const dir = this.direccionDraft().trim();
    const tieneGps = this.tieneDraftCoords();
    if (!dir && !tieneGps) {
      this.direccionError.set('Ingresa tu calle, referencias o comparte tu ubicación GPS para la entrega.');
      return;
    }
    const lat = tieneGps ? this.latDraft() : null;
    const lng = tieneGps ? this.lngDraft() : null;
    this.editingDirExtraId.set(null);
    this.direccionError.set(null);
    this.toggleExtra.emit({
      extraId: extra.id,
      habilitado: true,
      direccionEntrega: dir || 'Ubicación GPS compartida',
      ...(tieneGps ? { entregaLat: lat, entregaLng: lng } : {}),
    });
  }
}
