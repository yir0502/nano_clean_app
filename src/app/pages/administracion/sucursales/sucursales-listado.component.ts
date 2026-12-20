import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

// Material Modules
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatListModule } from '@angular/material/list';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';

// Servicios y Modelos
import { ApiClientService } from '../../../core/api-client.service';
import { Sucursal } from '../../../core/models';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ConfirmDialogComponent, ConfirmDialogData } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
} from '../../../shared/components/ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';
import { coordenadasValidas } from '../../../core/ubicacion.helpers';

@Component({
    selector: 'app-sucursales-listado',
    standalone: true,
    imports: [
        CommonModule,
        MatToolbarModule, MatIconModule, MatButtonModule, MatListModule,
        MatDividerModule, MatProgressSpinnerModule, MatDialogModule
    ],
    template: `
    <div class="sticky-toolbar">
    <div class="title-toolbar">
        <button mat-icon-button (click)="goToAdmin()">
        <mat-icon>arrow_back</mat-icon>
        </button>
        <h2>Listado de Sucursales</h2>
    </div>
    <p>Gestionar las ubicaciones físicas del negocio.</p>
    </div>

    <div class="content-container">



    <div *ngIf="!loading() && sucursales().length === 0" class="empty-state">
        <mat-icon>store_mall_directory</mat-icon>
        <p>No se encontraron sucursales.</p>
    </div>

    <mat-nav-list *ngIf="!loading() && sucursales().length > 0">
    <div *ngFor="let sucursal of sucursales(); let last = last">
    
        <div mat-list-item class="sucursal-item">
          <mat-icon matListItemIcon color="primary">location_city</mat-icon>
          <div class="sucursal-meta">
            <div matListItemTitle>{{ sucursal.nombre }}</div>
            <small class="sucursal-addr" [class.is-gps]="tieneGps(sucursal)">
              {{ sucursal.direccion || (tieneGps(sucursal) ? 'GPS configurado' : 'Sin ubicación GPS') }}
            </small>
          </div>
          <div class="sucursal-actions">
            <button mat-icon-button
              type="button"
              color="primary"
              aria-label="Ubicación GPS de sucursal"
              (click)="configurarUbicacion($event, sucursal)">
              <mat-icon>{{ tieneGps(sucursal) ? 'location_on' : 'add_location_alt' }}</mat-icon>
            </button>
            <button mat-icon-button
              matListItemMeta
              color="warn"
              (click)="deleteSucursal($event, sucursal.id, sucursal.nombre)">
              <mat-icon>delete</mat-icon>
            </button>
          </div>
        </div>
        <mat-divider *ngIf="!last"></mat-divider>
    </div>
    </mat-nav-list>

    </div>
    `,
    styles: [`
    .title-toolbar { display: flex; align-items: center; }
    .title-toolbar h2 { margin: 0 0 0 8px; }
    .title-toolbar button mat-icon { color: black; }

    .sticky-toolbar p { margin: 0 12px; font-size: 13px;}
    .sticky-toolbar { position: sticky; top: 45px; z-index: 10; background: white; padding: 10px 0 10px 0; border-bottom: 1px solid #e0e0e0; }

    .content-container { padding: 12px 12px 16px; max-width: 800px; margin: 0 auto; margin-top: 0;}

    .empty-state {
    text-align: center;
    padding: 40px 0;
    color: rgba(0, 0, 0, 0.54);
    }

    .empty-state mat-icon { font-size: 48px; height: 48px; width: 48px; margin-bottom: 16px; }

    mat-nav-list .sucursal-item{ 
    border-radius: 4px; 
    display: grid; 
    grid-template-columns: auto 1fr auto;
    align-items: center;
    justify-content: start;
    gap: 12px;
    padding: 8px 0;
    margin: 4px 0;
    }
    .sucursal-meta { min-width: 0; display: grid; gap: 2px; }
    .sucursal-addr { font-size: 12px; color: #64748b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sucursal-addr.is-gps { color: #047857; font-weight: 600; }
    .sucursal-actions { display: inline-flex; align-items: center; }
    `]
})
export class SucursalesListadoComponent implements OnInit {
    private api = inject(ApiClientService);
    private router = inject(Router);
    private snackBar = inject(MatSnackBar);
    private dialog = inject(MatDialog);

    sucursales = signal<Sucursal[]>([]);
    loading = signal(true);

    ngOnInit() {
        this.loadSucursales();
    }

    /**
     * Carga la lista de sucursales desde la API.
     */
    async loadSucursales() {
        this.loading.set(true);
        try {
            const data = await this.api.listSucursales();
            this.sucursales.set(data);
        } catch (e) {
            this.snackBar.open('Error al cargar sucursales', 'Cerrar', { duration: 3000 });
        } finally {
            this.loading.set(false);
        }
    }

    /**
     * Gestiona la eliminación de una sucursal, manteniendo la vista si se cancela o falla.
     */
    async deleteSucursal(event: MouseEvent, id: string, nombre: string) {
        event.stopPropagation();

        const dialogData: ConfirmDialogData = {
          title: 'Eliminar sucursal',
          message: `¿Estás seguro de que deseas eliminar la sucursal "${nombre}"? Esta acción no se puede deshacer.`,
          icon: 'delete_forever',
          color: 'warn'
        };
        
        const dialogRef = this.dialog.open(ConfirmDialogComponent, {
          data: dialogData,
          width: '360px',
          panelClass: 'custom-modal-panel'
        });

        const confirmacion = await dialogRef.afterClosed().toPromise();

        if (confirmacion) {
            this.loading.set(true);

            try {
                await this.api.deleteSucursal(id); // **Asume que este método existe en el API service**

                this.snackBar.open(`Sucursal "${nombre}" eliminada con éxito.`, 'Cerrar', { duration: 3000 });
                this.loadSucursales(); // Recarga la lista, que manejará el loading.set(false) al final.

            } catch (e: any) {
                // Manejo de error: muestra mensaje y permanece en la vista.
                console.error("Error al eliminar sucursal:", e);
                this.snackBar.open(e?.message || 'Error al intentar eliminar la sucursal.', 'Cerrar', { duration: 5000 });
                this.loading.set(false); // Desactiva el spinner en caso de fallo.
            }
        }
        // Si el usuario cancela, no se activa 'loading' y permanece en la vista.
    }

    tieneGps(sucursal: Sucursal): boolean {
        return coordenadasValidas(sucursal.latitud, sucursal.longitud);
    }

    configurarUbicacion(event: MouseEvent, sucursal: Sucursal): void {
        event.stopPropagation();
        this.dialog.open<UbicacionMapaDialogComponent, UbicacionMapaDialogData>(
            UbicacionMapaDialogComponent,
            {
                width: '420px',
                maxWidth: '94vw',
                maxHeight: '92dvh',
                panelClass: 'ubicacion-mapa-panel',
                data: {
                    titulo: sucursal.nombre,
                    subtitulo: 'Ubicación de la sucursal (origen para ruta en moto)',
                    direccion: sucursal.direccion || null,
                    lat: sucursal.latitud ?? null,
                    lng: sucursal.longitud ?? null,
                    permitirActualizarGps: true,
                    abrirMapaDirecto: true,
                    onGuardarGps: async (coords, dirFinal) => {
                        const dirClean = (dirFinal || '').trim();
                        const patch: Partial<Sucursal> = {
                            latitud: coords.lat,
                            longitud: coords.lng,
                            ...(dirClean ? { direccion: dirClean } : {}),
                        };
                        const updated = await this.api.updateSucursal(sucursal.id, patch);
                        this.sucursales.update((list) =>
                            list.map((s) => (s.id === sucursal.id ? { ...s, ...updated, ...patch } : s))
                        );
                        this.snackBar.open(`Ubicación de ${sucursal.nombre} guardada`, 'OK', { duration: 2500 });
                    },
                },
            }
        );
    }

    goToAdmin() {
        this.router.navigate(['/administracion']);
    }
}