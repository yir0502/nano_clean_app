import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

import type {
  EtapaLimiteExtra,
  ServicioExtraCatalogo,
  ServicioExtraCreatePayload,
  TipoCobroExtra,
} from '../../../core/models';

export interface ServicioExtraFormDialogData {
  extra?: ServicioExtraCatalogo | null;
}

interface ExtraFormControls {
  nombre: FormControl<string>;
  descripcion: FormControl<string>;
  tipo_cobro: FormControl<TipoCobroExtra>;
  precio: FormControl<number | null>;
  icono: FormControl<string>;
  orden: FormControl<number | null>;
  activo: FormControl<boolean>;
  disponible_cliente: FormControl<boolean>;
  etapa_limite_cliente: FormControl<EtapaLimiteExtra>;
  requiere_direccion: FormControl<boolean>;
}

const EXTRA_ICONOS: readonly { value: string; label: string }[] = [
  { value: 'auto_awesome', label: 'Perlas / Aroma' },
  { value: 'local_shipping', label: 'Domicilio' },
  { value: 'two_wheeler', label: 'Reparto / Moto' },
  { value: 'spa', label: 'Suavizante' },
  { value: 'local_florist', label: 'Esencia' },
  { value: 'cleaning_services', label: 'Desmanchado' },
  { value: 'bolt', label: 'Prioridad' },
  { value: 'inventory_2', label: 'Empaque' },
];

function nonBlankValidator(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : '';
  return value.length > 0 ? null : { required: true };
}

function toFiniteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

@Component({
  selector: 'app-servicio-extra-form-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ext-dialog">
      <header class="dlg-head">
        <div class="dlg-lead">
          <span class="dlg-icon">
            <mat-icon aria-hidden="true">{{ selectedIcono() }}</mat-icon>
          </span>
          <div class="dlg-titles">
            <span class="dlg-kicker">Servicios extra y adicionales</span>
            <h2 class="dlg-title">{{ esEdicion ? 'Editar servicio extra' : 'Nuevo servicio extra' }}</h2>
          </div>
        </div>
        <button type="button" class="btn-close" (click)="cerrar()" aria-label="Cerrar">
          <mat-icon aria-hidden="true">close</mat-icon>
        </button>
      </header>

      <form class="dlg-form" [formGroup]="form" (ngSubmit)="guardar()" novalidate>
        <div class="dlg-body">
          <label class="field-block">
            <span class="field-label">Nombre del servicio extra *</span>
            <input
              type="text"
              class="txt-input"
              formControlName="nombre"
              maxlength="80"
              placeholder="Ej. Perlas aromatizantes, Suavizante premium"
              autocomplete="off" />
            <span
              class="field-err"
              role="alert"
              *ngIf="form.controls.nombre.touched && form.controls.nombre.hasError('required')">
              El nombre es obligatorio.
            </span>
          </label>

          <label class="field-block">
            <span class="field-label">Descripción breve (visible al cliente)</span>
            <input
              type="text"
              class="txt-input"
              formControlName="descripcion"
              maxlength="160"
              placeholder="Ej. Aroma fresco y duradero para toda tu carga"
              autocomplete="off" />
          </label>

          <div class="field-block">
            <span class="field-label">Modalidad de cobro</span>
            <div class="seg-group" role="group" aria-label="Tipo de cobro del extra">
              <button
                type="button"
                class="seg-btn"
                [class.active]="selectedTipoCobro() === 'fijo'"
                [attr.aria-pressed]="selectedTipoCobro() === 'fijo'"
                (click)="selectTipoCobro('fijo')">
                Fijo por pedido
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="selectedTipoCobro() === 'kg'"
                [attr.aria-pressed]="selectedTipoCobro() === 'kg'"
                (click)="selectTipoCobro('kg')">
                Por kilogramo
              </button>
            </div>
            <span class="field-hint">
              {{
                selectedTipoCobro() === 'kg'
                  ? 'Se multiplica automáticamente por los kilogramos del pedido.'
                  : 'Se suma un monto fijo único al total del pedido.'
              }}
            </span>
          </div>

          <div class="two-col">
            <label class="field-block">
              <span class="field-label">Costo ($ MXN) *</span>
              <div class="num-wrap">
                <span class="num-prefix">$</span>
                <input
                  type="number"
                  class="num-input"
                  formControlName="precio"
                  min="0"
                  step="0.5"
                  inputmode="decimal"
                  placeholder="20.00" />
                <span class="num-suffix">{{ precioSuffix() }}</span>
              </div>
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.precio.touched && form.controls.precio.invalid">
                Ingresa un costo mayor o igual a 0.
              </span>
            </label>

            <label class="field-block">
              <span class="field-label">Orden</span>
              <input
                type="number"
                class="txt-input"
                formControlName="orden"
                min="0"
                step="1"
                inputmode="numeric" />
            </label>
          </div>

          <div class="field-block">
            <span class="field-label">Ícono</span>
            <div class="icon-grid" role="group" aria-label="Seleccionar ícono del extra">
              <button
                *ngFor="let item of iconos"
                type="button"
                class="icon-opt"
                [class.active]="selectedIcono() === item.value"
                [attr.aria-pressed]="selectedIcono() === item.value"
                (click)="selectIcono(item.value)">
                <mat-icon aria-hidden="true">{{ item.value }}</mat-icon>
                <span>{{ item.label }}</span>
              </button>
            </div>
          </div>

          <label class="check-card check-card--client">
            <input type="checkbox" formControlName="disponible_cliente" />
            <span class="check-texts">
              <strong>Habilitar para clientes en Rastreo</strong>
              <small>Permite que el cliente lo active o desactive desde su enlace público.</small>
            </span>
          </label>

          <div class="field-block" *ngIf="form.controls.disponible_cliente.value">
            <span class="field-label">¿Hasta qué etapa puede modificarlo el cliente?</span>
            <div class="seg-group" role="group" aria-label="Etapa límite para cliente">
              <button
                type="button"
                class="seg-btn"
                [class.active]="selectedEtapaLimite() === 'recibido'"
                [attr.aria-pressed]="selectedEtapaLimite() === 'recibido'"
                (click)="selectEtapaLimite('recibido')">
                Solo en Recibido
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="selectedEtapaLimite() === 'listo'"
                [attr.aria-pressed]="selectedEtapaLimite() === 'listo'"
                (click)="selectEtapaLimite('listo')">
                Hasta Listo
              </button>
            </div>
            <span class="field-hint">
              {{
                selectedEtapaLimite() === 'listo'
                  ? 'Ideal para Servicio a domicilio: el cliente puede pedirlo incluso cuando su ropa ya está lista.'
                  : 'Ideal para Perlas o insumos de lavado: se bloquea al pasar a Lavando.'
              }}
            </span>
          </div>

          <label class="check-card check-card--dir">
            <input type="checkbox" formControlName="requiere_direccion" />
            <span class="check-texts">
              <strong>Solicitar dirección de entrega / recolección</strong>
              <small>Precarga la dirección del cliente y la muestra destacada en el panel de Pedidos.</small>
            </span>
          </label>

          <label class="check-card">
            <input type="checkbox" formControlName="activo" />
            <span class="check-texts">
              <strong>Extra activo</strong>
              <small>Disponible para seleccionarlo en pedidos nuevos y en rastreo si está habilitado.</small>
            </span>
          </label>
        </div>

        <footer class="dlg-actions">
          <button type="button" class="btn-cancel" (click)="cerrar()">Cancelar</button>
          <button type="submit" class="btn-save">
            <mat-icon aria-hidden="true">check</mat-icon>
            <span>{{ esEdicion ? 'Guardar cambios' : 'Guardar extra' }}</span>
          </button>
        </footer>
      </form>
    </div>
  `,
  styles: [`
    :host { --p: #196aff; --b: #94a3b8; --b2: #cbd5e1; display: block; }
    * { box-sizing: border-box; }
    .ext-dialog { width: 100%; max-width: 480px; background: #fff; font-family: var(--font-ui); font-variant-numeric: tabular-nums; color: #0f172a; }
    mat-icon { font-size: var(--iz, 18px); width: var(--iz, 18px); height: var(--iz, 18px); line-height: var(--iz, 18px); flex-shrink: 0; }
    .dlg-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; background: #f5f3ff; border-bottom: 1.5px solid #ddd6fe; }
    .dlg-lead { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .dlg-icon { --iz: 20px; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 10px; background: #ede9fe; border: 1px solid #c4b5fd; color: #6d28d9; flex-shrink: 0; }
    .dlg-kicker { display: block; font-size: 11px; font-weight: 700; color: #6d28d9; }
    .dlg-title { margin: 0; font-size: 1.05rem; font-weight: 800; color: #0f172a; }
    .btn-close { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border-radius: 10px; border: 1px solid var(--b2); background: #fff; color: #475569; cursor: pointer; }
    .dlg-body { display: grid; gap: 12px; padding: 14px 16px; max-height: min(72vh, 560px); overflow-y: auto; }
    .field-block { display: grid; gap: 5px; min-width: 0; }
    .field-label { font-size: 12px; font-weight: 700; color: #334155; }
    .field-hint { font-size: 11px; color: #64748b; }
    .field-err { font-size: 11.5px; font-weight: 600; color: #dc2626; }
    .txt-input, .num-wrap { height: 40px; border-radius: 10px; border: 1.5px solid var(--b); background: #fff; color: #0f172a; font-size: 13.5px; }
    .txt-input { width: 100%; padding: 0 11px; font-weight: 600; }
    .txt-input:focus, .num-wrap:focus-within { border-color: var(--p); box-shadow: 0 0 0 3px #196aff22; outline: 0; }
    .num-wrap { display: flex; align-items: center; padding: 0 10px; gap: 5px; }
    .num-prefix, .num-suffix { font-size: 12px; font-weight: 700; color: #64748b; flex-shrink: 0; }
    .num-input { flex: 1 1 0%; width: 0; min-width: 0; border: 0; outline: 0; background: transparent; color: #0f172a; font-size: 14px; font-weight: 700; }
    .seg-group { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; border-radius: 10px; background: var(--b2); }
    .seg-btn { height: 34px; border: 0; border-radius: 8px; background: transparent; color: #475569; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .seg-btn.active { background: #fff; color: var(--p); font-weight: 700; box-shadow: 0 1px 3px #0f172a1c; }
    .two-col { display: grid; grid-template-columns: 1fr 104px; gap: 10px; }
    .icon-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
    .icon-opt { --iz: 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 46px; padding: 4px; border-radius: 9px; border: 1px solid var(--b2); background: #f8fafc; color: #475569; font-size: 10px; font-weight: 600; cursor: pointer; }
    .icon-opt span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .icon-opt.active { border-color: #7c3aed; background: #f5f3ff; color: #6d28d9; font-weight: 700; }
    .check-card { display: flex; align-items: flex-start; gap: 9px; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--b2); background: #f8fafc; cursor: pointer; }
    .check-card--client { border-color: #c4b5fd; background: #f5f3ff; }
    .check-card--dir { border-color: #bae6fd; background: #f0f9ff; }
    .check-card input { width: 17px; height: 17px; margin-top: 2px; accent-color: #6d28d9; flex-shrink: 0; }
    .check-texts { display: grid; gap: 2px; line-height: 1.25; }
    .check-texts strong { font-size: 12.5px; font-weight: 700; color: #0f172a; }
    .check-texts small { font-size: 11px; color: #475569; }
    .dlg-actions { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; background: #f8fafc; border-top: 1.5px solid var(--b2); }
    .btn-cancel, .btn-save { --iz: 17px; height: 40px; padding: 0 15px; border-radius: 10px; font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
    .btn-cancel { border: 1.5px solid var(--b); background: #fff; color: #334155; }
    .btn-save { border: 0; background: #6d28d9; color: #fff; }
  `],
})
export class ServicioExtraFormDialogComponent {
  private readonly dialogRef = inject(
    MatDialogRef<ServicioExtraFormDialogComponent, ServicioExtraCreatePayload | undefined>
  );
  private readonly data = inject<ServicioExtraFormDialogData | null>(MAT_DIALOG_DATA, {
    optional: true,
  });

  readonly iconos = EXTRA_ICONOS;
  readonly extraInicial: ServicioExtraCatalogo | null = this.data?.extra ?? null;
  readonly esEdicion = this.extraInicial !== null;

  readonly selectedTipoCobro = signal<TipoCobroExtra>(this.extraInicial?.tipo_cobro ?? 'fijo');
  readonly selectedEtapaLimite = signal<EtapaLimiteExtra>(
    this.extraInicial?.etapa_limite_cliente ?? 'recibido'
  );
  readonly selectedIcono = signal<string>(this.extraInicial?.icono?.trim() || 'auto_awesome');
  readonly precioSuffix = computed(() => (this.selectedTipoCobro() === 'kg' ? '/kg' : '/pedido'));

  readonly form = new FormGroup<ExtraFormControls>({
    nombre: new FormControl<string>(this.extraInicial?.nombre ?? '', {
      nonNullable: true,
      validators: [nonBlankValidator, Validators.maxLength(80)],
    }),
    descripcion: new FormControl<string>(this.extraInicial?.descripcion ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(160)],
    }),
    tipo_cobro: new FormControl<TipoCobroExtra>(this.extraInicial?.tipo_cobro ?? 'fijo', {
      nonNullable: true,
    }),
    precio: new FormControl<number | null>(
      this.extraInicial !== null ? toFiniteOrNull(this.extraInicial.precio) : null,
      { validators: [Validators.required, Validators.min(0)] }
    ),
    icono: new FormControl<string>(this.extraInicial?.icono?.trim() || 'auto_awesome', {
      nonNullable: true,
    }),
    orden: new FormControl<number | null>(
      this.extraInicial !== null ? (toFiniteOrNull(this.extraInicial.orden) ?? 0) : 0,
      { validators: [Validators.min(0)] }
    ),
    activo: new FormControl<boolean>(this.extraInicial?.activo ?? true, { nonNullable: true }),
    disponible_cliente: new FormControl<boolean>(
      this.extraInicial?.disponible_cliente ?? true,
      { nonNullable: true }
    ),
    etapa_limite_cliente: new FormControl<EtapaLimiteExtra>(
      this.extraInicial?.etapa_limite_cliente ?? 'recibido',
      { nonNullable: true }
    ),
    requiere_direccion: new FormControl<boolean>(
      this.extraInicial?.requiere_direccion ?? false,
      { nonNullable: true }
    ),
  });

  selectTipoCobro(tipo: TipoCobroExtra): void {
    this.form.controls.tipo_cobro.setValue(tipo);
    this.selectedTipoCobro.set(tipo);
  }

  selectEtapaLimite(etapa: EtapaLimiteExtra): void {
    this.form.controls.etapa_limite_cliente.setValue(etapa);
    this.selectedEtapaLimite.set(etapa);
  }

  selectIcono(icono: string): void {
    this.form.controls.icono.setValue(icono);
    this.selectedIcono.set(icono);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const precioNum = toFiniteOrNull(raw.precio);
    if (precioNum === null || precioNum < 0) {
      this.form.controls.precio.markAsTouched();
      return;
    }
    const ordenNum = toFiniteOrNull(raw.orden);
    const payload: ServicioExtraCreatePayload = {
      nombre: raw.nombre.trim(),
      descripcion: raw.descripcion.trim() || null,
      tipo_cobro: raw.tipo_cobro,
      precio: Math.round(precioNum * 100) / 100,
      icono: raw.icono.trim() || 'auto_awesome',
      orden: ordenNum !== null && ordenNum >= 0 ? Math.trunc(ordenNum) : 0,
      activo: raw.activo,
      disponible_cliente: raw.disponible_cliente,
      etapa_limite_cliente: raw.etapa_limite_cliente,
      requiere_direccion: raw.requiere_direccion,
    };
    this.dialogRef.close(payload);
  }

  cerrar(): void {
    this.dialogRef.close(undefined);
  }
}
