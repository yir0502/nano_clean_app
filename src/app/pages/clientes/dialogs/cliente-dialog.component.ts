import { Component, Inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatDialogRef, MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSelectModule } from '@angular/material/select';
import { Cliente } from '../../../core/models';
import { coordenadasValidas, parsearCoordenadasDesdeTexto } from '../../../core/ubicacion.helpers';
import {
  UbicacionControlsComponent,
  type UbicacionCoordsEvent,
} from '../../../shared/components/ubicacion-controls/ubicacion-controls.component';

@Component({
  selector: 'app-cliente-dialog',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, MatDialogModule, MatButtonModule,
    MatInputModule, MatFormFieldModule, MatSlideToggleModule, MatSelectModule,
    UbicacionControlsComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data ? 'Editar' : 'Nuevo' }} Cliente</h2>

    <form [formGroup]="form" (ngSubmit)="save()">
      <div mat-dialog-content class="dialog-content">

        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Nombre Completo</mat-label>
          <input matInput formControlName="nombre" placeholder="Ej: Juan Pérez">
          <mat-error *ngIf="form.get('nombre')?.hasError('required')">Requerido</mat-error>
        </mat-form-field>

        <div class="row">
          <mat-form-field appearance="outline" class="half-width">
            <mat-label>Teléfono (WhatsApp)</mat-label>
            <input matInput formControlName="telefono" type="tel" placeholder="52...">
            <mat-error *ngIf="form.get('telefono')?.hasError('required')">Requerido</mat-error>
          </mat-form-field>

          <mat-form-field appearance="outline" class="half-width">
            <mat-label>Email (Opcional)</mat-label>
            <input matInput formControlName="email">
            <mat-error *ngIf="form.get('email')?.hasError('email')">Email inválido</mat-error>
          </mat-form-field>
        </div>

        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Dirección</mat-label>
          <textarea matInput formControlName="direccion" rows="2" placeholder="Calle, número, colonia, referencias o enlace Maps" (input)="onDireccionInput()"></textarea>
        </mat-form-field>

        <app-ubicacion-controls
          class="ubicacion-block"
          [direccion]="form.get('direccion')?.value"
          [lat]="form.get('latitud')?.value"
          [lng]="form.get('longitud')?.value"
          [titulo]="form.get('nombre')?.value || 'Ubicación del cliente'"
          (coordsChange)="onCoordsChange($event)"
          (direccionDetectada)="onDireccionDetectada($event)">
        </app-ubicacion-controls>

        <hr class="divider">

        <div class="toggle-row">
          <span class="toggle-label">¿Inscrito en Programa de Lealtad (Monedero)?</span>
          <mat-slide-toggle formControlName="apto_promociones" color="primary">
            {{ form.get('apto_promociones')?.value ? 'Sí' : 'No' }}
          </mat-slide-toggle>
        </div>

        <div class="toggle-row">
          <span class="toggle-label">¿Permite notificaciones por WhatsApp?</span>
          <mat-slide-toggle formControlName="permite_whatsapp" color="primary">
            {{ form.get('permite_whatsapp')?.value ? 'Sí' : 'No' }}
          </mat-slide-toggle>
        </div>

        <mat-form-field appearance="outline" class="full-width" *ngIf="form.get('permite_whatsapp')?.value">
          <mat-label>Ciclo habitual de visita</mat-label>
          <mat-select formControlName="frecuencia_recordatorio">
            <mat-option [value]="0">Sin definir</mat-option>
            <mat-option [value]="7">Semanal (7 días)</mat-option>
            <mat-option [value]="15">Quincenal (15 días)</mat-option>
            <mat-option [value]="30">Mensual (30 días)</mat-option>
          </mat-select>
          <mat-hint>Frecuencia esperada de visita del cliente.</mat-hint>
        </mat-form-field>

      </div>

      <div mat-dialog-actions align="end">
        <button mat-button type="button" (click)="dialogRef.close()">Cancelar</button>
        <button mat-flat-button color="primary" type="submit" [disabled]="form.invalid">Guardar</button>
      </div>
    </form>
  `,
  styles: [`
    .dialog-content { display: flex; flex-direction: column; gap: 12px; padding-top: 10px; width: 100%; box-sizing: border-box; }
    .full-width { width: 100%; }
    .ubicacion-block { margin-top: -6px; margin-bottom: 4px; }
    .row { display: flex; gap: 12px; }
    .half-width { flex: 1; min-width: 0; }
    .divider { margin: 8px 0; border: 0; border-top: 1px solid #e2e8f0; }
    .toggle-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px; border-radius: 10px; }
    .toggle-label { font-size: 13.5px; font-weight: 600; color: #334155; }
    @media (max-width: 480px) {
      .row { flex-direction: column; gap: 0; }
    }
  `]
})
export class ClienteDialogComponent implements OnInit {
  form: FormGroup;

  constructor(
    private fb: FormBuilder,
    public dialogRef: MatDialogRef<ClienteDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: Cliente | null
  ) {
    this.form = this.fb.group({
      nombre: ['', Validators.required],
      telefono: ['', [Validators.required, Validators.minLength(10)]],
      email: ['', [Validators.email]],
      direccion: [''],
      latitud: [null as number | null],
      longitud: [null as number | null],
      apto_promociones: [false],
      permite_whatsapp: [true],
      frecuencia_recordatorio: [15],
      org_id: localStorage.getItem('sb_org_id') || ''
    });
  }

  ngOnInit(): void {
    if (this.data) {
      this.form.patchValue({
        ...this.data,
        latitud: coordenadasValidas(this.data.latitud, this.data.longitud) ? this.data.latitud : null,
        longitud: coordenadasValidas(this.data.latitud, this.data.longitud) ? this.data.longitud : null,
      });
    }
  }

  onDireccionInput(): void {
    const val = String(this.form.get('direccion')?.value || '');
    const parsed = parsearCoordenadasDesdeTexto(val);
    if (parsed) {
      this.form.patchValue({ latitud: parsed.lat, longitud: parsed.lng });
    }
  }

  onCoordsChange(ev: UbicacionCoordsEvent): void {
    this.form.patchValue({ latitud: ev.lat, longitud: ev.lng });
  }

  onDireccionDetectada(dir: string): void {
    const clean = (dir || '').trim();
    if (clean) {
      this.form.patchValue({ direccion: clean });
    }
  }

  save() {
    if (this.form.valid) {
      this.dialogRef.close(this.form.value);
    }
  }
}

