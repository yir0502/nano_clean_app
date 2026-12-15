import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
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
  CategoriaServicio,
  ExpressModoServicio,
  ExpressReglaCategoria,
  ServicioCatalogo,
  ServicioCreatePayload,
  TipoCobroServicio,
} from '../../../core/models';
import {
  SERVICIO_CATEGORIAS,
  SERVICIO_ICONOS,
  TIPO_COBRO_OPTIONS,
  VARIANTES_SUGERIDAS,
  getServicioCategoriaMeta,
  getTipoCobroUnitSuffix,
} from '../../pedidos/servicios-catalogo.helpers';

export interface ServicioFormDialogData {
  servicio?: ServicioCatalogo | null;
  defaultCategoria?: CategoriaServicio;
  expressReglas?: readonly ExpressReglaCategoria[];
}

interface ServicioFormControls {
  categoria: FormControl<CategoriaServicio>;
  nombre: FormControl<string>;
  variante: FormControl<string>;
  tipo_cobro: FormControl<TipoCobroServicio>;
  precio: FormControl<number | null>;
  minimo_kg: FormControl<number | null>;
  icono: FormControl<string>;
  orden: FormControl<number | null>;
  activo: FormControl<boolean>;
  express_modo: FormControl<ExpressModoServicio>;
  express_cargo: FormControl<number | null>;
}

function nonBlankValidator(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : '';
  return value.length > 0 ? null : { required: true };
}

function toFiniteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

@Component({
  selector: 'app-servicio-form-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="svc-dialog">
      <header class="dlg-head">
        <div class="dlg-lead">
          <span class="dlg-icon">
            <mat-icon aria-hidden="true">{{ selectedIcono() }}</mat-icon>
          </span>
          <div class="dlg-titles">
            <span class="dlg-kicker">{{ esEdicion ? 'Catálogo de servicios' : 'Nuevo registro' }}</span>
            <h2 class="dlg-title">{{ esEdicion ? 'Editar servicio' : 'Nuevo servicio' }}</h2>
          </div>
        </div>
        <button type="button" class="btn-close" (click)="cerrar()" aria-label="Cerrar">
          <mat-icon aria-hidden="true">close</mat-icon>
        </button>
      </header>

      <form class="dlg-form" [formGroup]="form" (ngSubmit)="guardar()" novalidate>
        <div class="dlg-body">
          <div class="field-block">
            <span class="field-label">Categoría</span>
            <div class="cat-grid" role="group" aria-label="Categoría del servicio">
              <button
                *ngFor="let cat of categorias"
                type="button"
                class="cat-btn"
                [class.active]="selectedCategoria() === cat.key"
                [attr.aria-pressed]="selectedCategoria() === cat.key"
                (click)="selectCategoria(cat.key)">
                <mat-icon aria-hidden="true">{{ cat.icon }}</mat-icon>
                <span>{{ cat.shortLabel }}</span>
              </button>
            </div>
          </div>

          <label class="field-block">
            <span class="field-label">Nombre del servicio *</span>
            <input
              type="text"
              class="txt-input"
              formControlName="nombre"
              maxlength="80"
              placeholder="Ej. Cobija gruesa, Lavado express, Tenis"
              autocomplete="off"
            />
            <span
              class="field-err"
              role="alert"
              *ngIf="form.controls.nombre.touched && form.controls.nombre.hasError('required')">
              El nombre del servicio es obligatorio.
            </span>
            <span
              class="field-err"
              role="alert"
              *ngIf="form.controls.nombre.touched && form.controls.nombre.hasError('maxlength')">
              Máximo 80 caracteres.
            </span>
          </label>

          <div class="field-block">
            <label class="field-label" for="svc-variante-input">Variante / Tamaño (opcional)</label>
            <input
              id="svc-variante-input"
              type="text"
              class="txt-input"
              formControlName="variante"
              maxlength="60"
              placeholder="Ej. Matrimonial, King, Niño"
              autocomplete="off"
            />
            <div class="chips-row" role="group" aria-label="Variantes sugeridas">
              <button
                *ngFor="let chip of variantesSugeridas()"
                type="button"
                class="var-chip"
                [class.active]="isVarianteActiva(chip)"
                (click)="applyVarianteSugerida(chip)">
                {{ chip }}
              </button>
            </div>
            <span
              class="field-err"
              role="alert"
              *ngIf="form.controls.variante.touched && form.controls.variante.hasError('maxlength')">
              Máximo 60 caracteres.
            </span>
          </div>

          <div class="field-block">
            <span class="field-label">Tipo de cobro</span>
            <div class="seg-group" role="group" aria-label="Tipo de cobro">
              <button
                *ngFor="let opt of tipoCobroOptions"
                type="button"
                class="seg-btn"
                [class.active]="selectedTipoCobro() === opt.value"
                [attr.aria-pressed]="selectedTipoCobro() === opt.value"
                (click)="selectTipoCobro(opt.value)">
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="two-col" [class.two-col--single]="selectedTipoCobro() !== 'kg'">
            <label class="field-block">
              <span class="field-label">Precio ($ MXN) *</span>
              <div class="num-wrap">
                <span class="num-prefix">$</span>
                <input
                  type="number"
                  class="num-input"
                  formControlName="precio"
                  min="0"
                  step="0.5"
                  inputmode="decimal"
                  placeholder="0.00"
                />
                <span class="num-suffix">{{ precioUnitSuffix() }}</span>
              </div>
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.precio.touched && form.controls.precio.hasError('required')">
                Ingresa un precio válido.
              </span>
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.precio.touched && form.controls.precio.hasError('min')">
                El precio no puede ser negativo.
              </span>
            </label>

            <label class="field-block" *ngIf="selectedTipoCobro() === 'kg'">
              <span class="field-label">Mínimo de kilos (opcional)</span>
              <div class="num-wrap">
                <input
                  type="number"
                  class="num-input"
                  formControlName="minimo_kg"
                  min="0"
                  step="0.5"
                  inputmode="decimal"
                  placeholder="Sin mínimo"
                />
                <span class="num-suffix">kg</span>
              </div>
              <span class="field-hint">Vacío cobra exacto; ej. 3 cobra mínimo 3 kg.</span>
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.minimo_kg.touched && form.controls.minimo_kg.hasError('min')">
                Debe ser mayor o igual a 0.
              </span>
            </label>
          </div>

          <div class="field-block express-block">
            <span class="field-label">Servicio Express (excepción por servicio)</span>
            <div class="exp-seg-group" role="group" aria-label="Configuración Express">
              <button
                type="button"
                class="exp-seg-btn"
                [class.active]="selectedExpressModo() === 'heredar'"
                [attr.aria-pressed]="selectedExpressModo() === 'heredar'"
                (click)="selectExpressModo('heredar')">
                Regla categoría
              </button>
              <button
                type="button"
                class="exp-seg-btn"
                [class.active]="selectedExpressModo() === 'personalizado'"
                [attr.aria-pressed]="selectedExpressModo() === 'personalizado'"
                (click)="selectExpressModo('personalizado')">
                Monto propio
              </button>
              <button
                type="button"
                class="exp-seg-btn"
                [class.active]="selectedExpressModo() === 'no_aplica'"
                [attr.aria-pressed]="selectedExpressModo() === 'no_aplica'"
                (click)="selectExpressModo('no_aplica')">
                Sin Express
              </button>
            </div>

            <span class="field-hint" *ngIf="selectedExpressModo() === 'heredar'">
              {{ reglaCategoriaHint() }}
            </span>
            <span class="field-hint" *ngIf="selectedExpressModo() === 'no_aplica'">
              Este servicio no ofrecerá recargo Express en 1 toque aunque su categoría lo tenga activo.
            </span>

            <label class="field-block" *ngIf="selectedExpressModo() === 'personalizado'">
              <span class="field-label">Recargo Express propio ($ MXN)</span>
              <div class="num-wrap">
                <span class="num-prefix">+$</span>
                <input
                  type="number"
                  class="num-input"
                  formControlName="express_cargo"
                  min="0"
                  step="0.5"
                  inputmode="decimal"
                  placeholder="30.00" />
                <span class="num-suffix">{{ precioUnitSuffix() }}</span>
              </div>
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.express_cargo.touched && form.controls.express_cargo.hasError('min')">
                El recargo Express no puede ser negativo.
              </span>
            </label>
          </div>

          <div class="field-block">
            <span class="field-label">Ícono</span>
            <div class="icon-grid" role="group" aria-label="Seleccionar ícono">
              <button
                *ngFor="let item of iconos"
                type="button"
                class="icon-opt"
                [class.active]="selectedIcono() === item.value"
                [attr.aria-pressed]="selectedIcono() === item.value"
                [attr.aria-label]="item.label"
                [attr.title]="item.label"
                (click)="selectIcono(item.value)">
                <mat-icon aria-hidden="true">{{ item.value }}</mat-icon>
                <span>{{ item.label }}</span>
              </button>
            </div>
          </div>

          <div class="meta-row">
            <label class="field-block orden-field">
              <span class="field-label">Orden</span>
              <input
                type="number"
                class="txt-input num-only"
                formControlName="orden"
                min="0"
                step="1"
                inputmode="numeric"
              />
              <span
                class="field-err"
                role="alert"
                *ngIf="form.controls.orden.touched && form.controls.orden.hasError('min')">
                Mínimo 0.
              </span>
            </label>

            <label class="activo-row">
              <input type="checkbox" formControlName="activo" />
              <span class="activo-texts">
                <strong>Servicio activo</strong>
                <small>Disponible al crear pedidos</small>
              </span>
            </label>
          </div>
        </div>

        <footer class="dlg-actions">
          <button type="button" class="btn-cancel" (click)="cerrar()">Cancelar</button>
          <button type="submit" class="btn-save">
            <mat-icon aria-hidden="true">check</mat-icon>
            <span>{{ esEdicion ? 'Guardar cambios' : 'Guardar servicio' }}</span>
          </button>
        </footer>
      </form>
    </div>
  `,
  styles: [`
    :host { --p: #196aff; --b: #94a3b8; --b2: #cbd5e1; display: block; }
    * { box-sizing: border-box; }
    .svc-dialog { width: 100%; max-width: 500px; background: #fff; font-family: var(--font-ui); font-variant-numeric: tabular-nums; color: #0f172a; }
    mat-icon { font-size: var(--iz, 18px); width: var(--iz, 18px); height: var(--iz, 18px); line-height: var(--iz, 18px); flex-shrink: 0; }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--p); outline-offset: 2px; }

    .dlg-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; background: #f8fafc; border-bottom: 1.5px solid var(--b2); }
    .dlg-lead { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .dlg-icon { --iz: 20px; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 10px; background: #eff6ff; border: 1px solid #bfdbfe; color: var(--p); flex-shrink: 0; }
    .dlg-titles { min-width: 0; }
    .dlg-kicker { display: block; font-size: 11px; font-weight: 700; color: #64748b; line-height: 1.2; }
    .dlg-title { margin: 0; font-size: 1.06rem; font-weight: 800; color: #0f172a; letter-spacing: -.02em; line-height: 1.25; }
    .btn-close { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border-radius: 10px; border: 1px solid var(--b2); background: #fff; color: #475569; cursor: pointer; flex-shrink: 0; }
    .btn-close:hover { background: #f1f5f9; border-color: var(--b); color: #0f172a; }

    .dlg-form { display: flex; flex-direction: column; }
    .dlg-body { display: grid; gap: 12px; padding: 14px 16px; max-height: min(72vh, 560px); overflow-y: auto; }
    .field-block { display: grid; gap: 5px; min-width: 0; }
    .field-label { font-size: 12px; font-weight: 700; color: #334155; }
    .field-hint { font-size: 11px; color: #64748b; line-height: 1.3; }
    .field-err { font-size: 11.5px; font-weight: 600; color: #dc2626; }

    .cat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .cat-btn { --iz: 19px; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 42px; padding: 6px 8px; border-radius: 10px; border: 1.5px solid var(--b2); background: #f8fafc; color: #334155; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: .15s; }
    .cat-btn:hover { border-color: var(--b); background: #f1f5f9; }
    .cat-btn.active { border-color: var(--p); background: #eff6ff; color: #1d4ed8; box-shadow: 0 0 0 2px #196aff22; }

    .txt-input, .num-wrap { height: 40px; border-radius: 10px; border: 1.5px solid var(--b); background: #fff; color: #0f172a; font-size: 13.5px; transition: .15s; }
    .txt-input { width: 100%; padding: 0 11px; font-weight: 600; }
    .txt-input::placeholder, .num-input::placeholder { color: #94a3b8; font-weight: 500; }
    .txt-input:focus, .num-wrap:focus-within { border-color: var(--p); box-shadow: 0 0 0 3px #196aff22; outline: 0; }
    .num-wrap { display: flex; align-items: center; padding: 0 10px; gap: 5px; }
    .num-prefix, .num-suffix { font-size: 12.5px; font-weight: 700; color: #64748b; flex-shrink: 0; }
    .num-input { flex: 1 1 0%; width: 0; min-width: 0; border: 0; outline: 0; background: transparent; color: #0f172a; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .num-only { font-variant-numeric: tabular-nums; }

    .chips-row { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 2px; }
    .var-chip { height: 28px; padding: 0 10px; border-radius: 99px; border: 1px solid var(--b2); background: #f8fafc; color: #334155; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: .15s; }
    .var-chip:hover { border-color: var(--b); background: #f1f5f9; }
    .var-chip.active { border-color: var(--p); background: #eff6ff; color: #1d4ed8; font-weight: 700; }

    .seg-group { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; padding: 3px; border-radius: 10px; background: var(--b2); }
    .seg-btn { height: 34px; padding: 0 6px; border: 0; border-radius: 8px; background: transparent; color: #475569; font-size: 12.5px; font-weight: 600; cursor: pointer; transition: .15s; }
    .seg-btn.active { background: #fff; color: var(--p); font-weight: 700; box-shadow: 0 1px 3px #0f172a1c; }

    .express-block { padding: 10px; border-radius: 11px; border: 1px solid #fde68a; background: #fffbeb; }
    .exp-seg-group { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; padding: 3px; border-radius: 9px; background: #fef3c7; }
    .exp-seg-btn { height: 32px; padding: 0 6px; border: 0; border-radius: 7px; background: transparent; color: #92400e; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: .15s; }
    .exp-seg-btn.active { background: #fff; color: #b45309; font-weight: 700; box-shadow: 0 1px 3px #92400e26; }

    .two-col { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
    .icon-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
    .icon-opt { --iz: 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 48px; padding: 4px 2px; border-radius: 9px; border: 1px solid var(--b2); background: #f8fafc; color: #475569; font-size: 10px; font-weight: 600; cursor: pointer; overflow: hidden; transition: .15s; }
    .icon-opt span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .icon-opt:hover { border-color: var(--b); color: #0f172a; }
    .icon-opt.active { border-color: var(--p); background: #eff6ff; color: #1d4ed8; font-weight: 700; }

    .meta-row { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px; align-items: end; }
    .activo-row { display: flex; align-items: center; gap: 9px; min-width: 0; min-height: 40px; padding: 6px 10px; border-radius: 10px; border: 1px solid var(--b2); background: #f8fafc; cursor: pointer; }
    .activo-row input { width: 17px; height: 17px; accent-color: var(--p); cursor: pointer; flex-shrink: 0; }
    .activo-texts { display: grid; min-width: 0; line-height: 1.2; }
    .activo-texts strong { font-size: 12.5px; font-weight: 700; color: #0f172a; }
    .activo-texts small { font-size: 11px; color: #64748b; }

    .dlg-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 12px 16px; background: #f8fafc; border-top: 1.5px solid var(--b2); }
    .btn-cancel, .btn-save { --iz: 17px; height: 40px; padding: 0 15px; border-radius: 10px; font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; transition: .15s; }
    .btn-cancel { border: 1.5px solid var(--b); background: #fff; color: #334155; }
    .btn-cancel:hover { background: #f1f5f9; color: #0f172a; }
    .btn-save { border: 0; background: var(--p); color: #fff; box-shadow: 0 2px 6px #196aff33; }
    .btn-save:hover { filter: brightness(1.06); }

    @media (min-width: 480px) {
      .cat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .two-col:not(.two-col--single) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  `],
})
export class ServicioFormDialogComponent {
  private readonly dialogRef = inject(
    MatDialogRef<ServicioFormDialogComponent, ServicioCreatePayload | undefined>
  );
  private readonly data = inject<ServicioFormDialogData | null>(MAT_DIALOG_DATA, {
    optional: true,
  });

  readonly categorias = SERVICIO_CATEGORIAS;
  readonly tipoCobroOptions = TIPO_COBRO_OPTIONS;
  readonly iconos = SERVICIO_ICONOS;

  readonly servicioInicial: ServicioCatalogo | null = this.data?.servicio ?? null;
  readonly esEdicion: boolean = this.servicioInicial !== null;

  private readonly initialCategoria: CategoriaServicio =
    this.servicioInicial?.categoria ?? this.data?.defaultCategoria ?? 'por_kilo';
  private readonly initialMeta = getServicioCategoriaMeta(this.initialCategoria);
  private readonly initialTipoCobro: TipoCobroServicio =
    this.servicioInicial?.tipo_cobro ?? this.initialMeta.defaultTipoCobro;
  private readonly initialIcono: string =
    (this.servicioInicial?.icono ?? '').trim() || this.initialMeta.icon;

  readonly selectedCategoria = signal<CategoriaServicio>(this.initialCategoria);
  readonly selectedTipoCobro = signal<TipoCobroServicio>(this.initialTipoCobro);
  readonly selectedIcono = signal<string>(this.initialIcono);
  readonly selectedExpressModo = signal<ExpressModoServicio>(
    this.servicioInicial?.express_modo ?? 'heredar'
  );

  readonly variantesSugeridas = computed<readonly string[]>(
    () => VARIANTES_SUGERIDAS[this.selectedCategoria()]
  );

  readonly precioUnitSuffix = computed<string>(() =>
    getTipoCobroUnitSuffix(this.selectedTipoCobro())
  );

  readonly reglaCategoriaHint = computed<string>(() => {
    const reglas = this.data?.expressReglas ?? [];
    const regla = reglas.find((r) => r.categoria === this.selectedCategoria());
    if (!regla || !regla.activo) {
      return 'La regla de esta categoría está desactivada (sin recargo Express por defecto).';
    }
    return `Hereda la regla de categoría: +$${regla.cargo_extra}${this.precioUnitSuffix()}.`;
  });

  readonly form = new FormGroup<ServicioFormControls>({
    categoria: new FormControl<CategoriaServicio>(this.initialCategoria, {
      nonNullable: true,
    }),
    nombre: new FormControl<string>(this.servicioInicial?.nombre ?? '', {
      nonNullable: true,
      validators: [nonBlankValidator, Validators.maxLength(80)],
    }),
    variante: new FormControl<string>(this.servicioInicial?.variante ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(60)],
    }),
    tipo_cobro: new FormControl<TipoCobroServicio>(this.initialTipoCobro, {
      nonNullable: true,
    }),
    precio: new FormControl<number | null>(
      this.servicioInicial !== null ? toFiniteOrNull(this.servicioInicial.precio) : null,
      {
        validators: [Validators.required, Validators.min(0)],
      }
    ),
    minimo_kg: new FormControl<number | null>(
      this.servicioInicial !== null ? toFiniteOrNull(this.servicioInicial.minimo_kg) : null,
      {
        validators: [Validators.min(0)],
      }
    ),
    icono: new FormControl<string>(this.initialIcono, {
      nonNullable: true,
    }),
    orden: new FormControl<number | null>(
      this.servicioInicial !== null ? toFiniteOrNull(this.servicioInicial.orden) ?? 0 : 0,
      {
        validators: [Validators.min(0)],
      }
    ),
    activo: new FormControl<boolean>(this.servicioInicial?.activo ?? true, {
      nonNullable: true,
    }),
    express_modo: new FormControl<ExpressModoServicio>(
      this.servicioInicial?.express_modo ?? 'heredar',
      { nonNullable: true }
    ),
    express_cargo: new FormControl<number | null>(
      this.servicioInicial?.express_modo === 'personalizado'
        ? toFiniteOrNull(this.servicioInicial.express_cargo)
        : null,
      { validators: [Validators.min(0)] }
    ),
  });

  selectCategoria(cat: CategoriaServicio): void {
    this.form.controls.categoria.setValue(cat);
    this.selectedCategoria.set(cat);

    if (!this.esEdicion) {
      const meta = getServicioCategoriaMeta(cat);
      this.form.controls.tipo_cobro.setValue(meta.defaultTipoCobro);
      this.selectedTipoCobro.set(meta.defaultTipoCobro);
      this.form.controls.icono.setValue(meta.icon);
      this.selectedIcono.set(meta.icon);
      if (meta.defaultTipoCobro !== 'kg') {
        this.form.controls.minimo_kg.setValue(null);
      }
    }
  }

  selectTipoCobro(tipo: TipoCobroServicio): void {
    this.form.controls.tipo_cobro.setValue(tipo);
    this.selectedTipoCobro.set(tipo);
    if (tipo !== 'kg') {
      this.form.controls.minimo_kg.setValue(null);
    }
  }

  selectIcono(iconValue: string): void {
    this.form.controls.icono.setValue(iconValue);
    this.selectedIcono.set(iconValue);
  }

  selectExpressModo(modo: ExpressModoServicio): void {
    this.form.controls.express_modo.setValue(modo);
    this.selectedExpressModo.set(modo);
    if (modo !== 'personalizado') {
      this.form.controls.express_cargo.setValue(null);
    }
  }

  applyVarianteSugerida(variante: string): void {
    this.form.controls.variante.setValue(variante);
    this.form.controls.variante.markAsDirty();
  }

  isVarianteActiva(chip: string): boolean {
    return this.form.controls.variante.value.trim().toLowerCase() === chip.trim().toLowerCase();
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

    const minKgNum = toFiniteOrNull(raw.minimo_kg);
    const ordenNum = toFiniteOrNull(raw.orden);
    const varianteLimpia = raw.variante.trim();
    const iconoLimpio = raw.icono.trim() || getServicioCategoriaMeta(raw.categoria).icon;

    const expressModo = raw.express_modo;
    const expressCargoNum = toFiniteOrNull(raw.express_cargo);
    const expressChanged =
      expressModo !== 'heredar' ||
      (this.servicioInicial?.express_modo !== undefined &&
        this.servicioInicial.express_modo !== 'heredar');

    const payload: ServicioCreatePayload = {
      nombre: raw.nombre.trim(),
      variante: varianteLimpia || null,
      categoria: raw.categoria,
      tipo_cobro: raw.tipo_cobro,
      precio: Math.round(precioNum * 100) / 100,
      minimo_kg:
        raw.tipo_cobro === 'kg' && minKgNum !== null && minKgNum > 0
          ? Math.round(minKgNum * 100) / 100
          : null,
      icono: iconoLimpio,
      orden: ordenNum !== null && ordenNum >= 0 ? Math.trunc(ordenNum) : 0,
      activo: raw.activo,
      ...(expressChanged
        ? {
            express_modo: expressModo,
            express_cargo:
              expressModo === 'personalizado'
                ? Math.round(Math.max(0, expressCargoNum ?? 0) * 100) / 100
                : null,
          }
        : {}),
    };

    this.dialogRef.close(payload);
  }

  cerrar(): void {
    this.dialogRef.close(undefined);
  }
}
