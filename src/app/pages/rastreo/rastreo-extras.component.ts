import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import type { PedidoExtraAplicado, RastreoExtraDisponible } from '../../core/models';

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
              <p>Personaliza el cuidado de tu ropa</p>
            </div>
          </div>
          <span class="rx-state" [class.is-open]="puedeEditar()" [class.is-locked]="!puedeEditar()">
            <mat-icon aria-hidden="true">{{ puedeEditar() ? 'lock_open' : 'lock' }}</mat-icon>
            <span>{{ puedeEditar() ? 'Disponible' : 'En proceso' }}</span>
          </span>
        </header>

        <div class="rx-banner" [class.is-locked]="!puedeEditar()">
          <mat-icon aria-hidden="true">{{ puedeEditar() ? 'schedule' : 'info' }}</mat-icon>
          <span>
            @if (puedeEditar()) {
              Puedes activar o quitar estos extras mientras tu pedido siga en <strong>Recibido</strong> (antes de empezar a lavarse).
            } @else {
              Tu pedido ya inició lavado o entrega, por lo que los servicios extra quedaron bloqueados.
            }
          </span>
        </div>

        @if (extrasDisponibles().length > 0) {
          <div class="rx-list">
            @for (extra of extrasDisponibles(); track extra.id) {
              <div class="rx-item" [class.is-active]="extra.aplicado">
                <div class="rx-item__info">
                  <span class="rx-item__ico">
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
                  </div>
                </div>

                <div class="rx-item__ctrl">
                  @if (puedeEditar()) {
                    <button
                      type="button"
                      class="rx-btn"
                      [class.is-added]="extra.aplicado"
                      [disabled]="togglingId() !== null || (!extra.aplicado && !extra.aplicable)"
                      (click)="onToggle(extra)">
                      @if (togglingId() === extra.id) {
                        <mat-spinner diameter="15"></mat-spinner>
                        <span>Guardando...</span>
                      } @else if (extra.aplicado) {
                        <mat-icon aria-hidden="true">check_circle</mat-icon>
                        <span>Agregado</span>
                      } @else {
                        <mat-icon aria-hidden="true">add_circle_outline</mat-icon>
                        <span>Agregar</span>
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
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 11px 12px; border-radius: 13px; border: 1.5px solid #e2e8f0; background: #f8fafc;
      transition: border-color .16s, background .16s;
      &.is-active { border-color: #8b5cf6; background: #faf5ff; }
    }
    .rx-item__info { display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 190px; }
    .rx-item__ico {
      width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
      background: #fff; border: 1px solid #ddd6fe; color: #7c3aed;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
    }
    .rx-item__txt { display: grid; gap: 2px; min-width: 0; }
    .rx-item__txt strong { font-size: 14px; font-weight: 700; color: #0f172a; }
    .rx-item__txt p { margin: 0; font-size: 12px; color: #475569; line-height: 1.35; }
    .rx-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px; margin-top: 2px; }
    .rx-amt { font-size: 13px; font-weight: 800; color: #6d28d9; }
    .rx-sub { font-size: 11.5px; color: #64748b; }
    .rx-item__ctrl { flex-shrink: 0; margin-left: auto; }
    .rx-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      height: 36px; padding: 0 13px; border-radius: 99px; border: 1.5px solid #7c3aed;
      background: #7c3aed; color: #fff; font-size: 12.5px; font-weight: 700; cursor: pointer;
      mat-icon { font-size: 16px; width: 16px; height: 16px; }
      &:disabled { opacity: .55; cursor: not-allowed; }
      &.is-added { background: #ecfdf5; border-color: #10b981; color: #047857; }
    }
    .rx-pill-on, .rx-pill-off {
      display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: 99px;
      font-size: 12px; font-weight: 700;
      mat-icon { font-size: 15px; width: 15px; height: 15px; }
    }
    .rx-pill-on { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .rx-pill-off { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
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

  readonly toggleExtra = output<{ extraId: string; habilitado: boolean }>();

  readonly extrasSoloSucursal = computed<PedidoExtraAplicado[]>(() => {
    const idsVisibles = new Set(this.extrasDisponibles().map((e) => e.id));
    return this.extrasAplicados().filter((e) => !idsVisibles.has(e.id));
  });

  readonly visible = computed<boolean>(
    () => this.extrasDisponibles().length > 0 || this.extrasSoloSucursal().length > 0
  );

  onToggle(extra: RastreoExtraDisponible): void {
    this.toggleExtra.emit({ extraId: extra.id, habilitado: !extra.aplicado });
  }
}
