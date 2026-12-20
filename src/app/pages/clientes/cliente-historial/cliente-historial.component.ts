import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';

import { ApiClientService } from '../../../core/api-client.service';
import { coordenadasValidas } from '../../../core/ubicacion.helpers';
import {
  Cliente,
  ClienteHistorialPedido,
  ClienteHistorialResponse,
  ClienteHistorialResumen,
  PedidoEvidencia,
} from '../../../core/models';
import { ClienteDialogComponent } from '../dialogs/cliente-dialog.component';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
} from '../../../shared/components/ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';

export type HistorialClienteFiltro =
  | 'todos'
  | 'activos'
  | 'entregados'
  | 'con_canje'
  | 'con_adeudo'
  | 'con_fotos';

const ESTADOS_ACTIVOS = new Set(['recibido', 'lavando', 'secando', 'doblando', 'listo']);

const ESTADO_LABELS: Record<string, string> = {
  recibido: 'Recibido',
  lavando: 'Lavando',
  secando: 'Secando',
  doblando: 'Doblando',
  listo: 'Listo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

const METODO_PAGO_LABELS: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  mercado_pago: 'Mercado Pago',
  otro: 'Otro',
};

@Component({
  selector: 'app-cliente-historial',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatIconModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatDialogModule,
    MatSnackBarModule,
  ],
  templateUrl: './cliente-historial.component.html',
  styleUrls: ['./cliente-historial.component.scss'],
})
export class ClienteHistorialComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ApiClientService);
  private dialog = inject(MatDialog);
  private snackBar = inject(MatSnackBar);

  clienteId = signal<string>('');
  loading = signal<boolean>(true);
  error = signal<string | null>(null);
  data = signal<ClienteHistorialResponse | null>(null);

  q = signal<string>('');
  filtro = signal<HistorialClienteFiltro>('todos');

  // Control de expansión de cobros por pedido (si > 2 cobros)
  cobrosExpandidos = signal<Record<string, boolean>>({});

  // Lightbox de fotos
  lightboxFotos = signal<PedidoEvidencia[]>([]);
  lightboxIndex = signal<number>(-1);
  lightboxFolio = signal<string>('');

  cliente = computed<Cliente | null>(() => this.data()?.cliente ?? null);
  resumen = computed<ClienteHistorialResumen | null>(() => this.data()?.resumen ?? null);
  pedidos = computed<ClienteHistorialPedido[]>(() => this.data()?.pedidos ?? []);

  cicloPorcentaje = computed<number>(() => {
    const res = this.resumen();
    if (!res) return 0;
    return Math.min(100, Math.round((res.servicios_en_ciclo / 4) * 100));
  });

  conteos = computed(() => {
    const list = this.pedidos();
    return {
      todos: list.length,
      activos: list.filter((p) => ESTADOS_ACTIVOS.has(p.estado)).length,
      entregados: list.filter((p) => p.estado === 'entregado').length,
      con_canje: list.filter((p) => p.descuento_aplicado > 0).length,
      con_adeudo: list.filter((p) => p.estado !== 'cancelado' && p.saldo_pendiente > 0.005).length,
      con_fotos: list.filter((p) => p.evidencias.length > 0).length,
    };
  });

  pedidosFiltrados = computed<ClienteHistorialPedido[]>(() => {
    const list = this.pedidos();
    const f = this.filtro();
    const term = this.q().trim().toLowerCase();

    return list.filter((p) => {
      if (f === 'activos' && !ESTADOS_ACTIVOS.has(p.estado)) return false;
      if (f === 'entregados' && p.estado !== 'entregado') return false;
      if (f === 'con_canje' && !(p.descuento_aplicado > 0)) return false;
      if (f === 'con_adeudo' && !(p.estado !== 'cancelado' && p.saldo_pendiente > 0.005)) return false;
      if (f === 'con_fotos' && p.evidencias.length === 0) return false;

      if (!term) return true;
      return (
        (p.folio || '').toLowerCase().includes(term) ||
        (p.descripcion || '').toLowerCase().includes(term) ||
        (p.sucursal_nombre || '').toLowerCase().includes(term)
      );
    });
  });

  fotoActual = computed<PedidoEvidencia | null>(() => {
    const idx = this.lightboxIndex();
    const fotos = this.lightboxFotos();
    if (idx < 0 || idx >= fotos.length) return null;
    return fotos[idx];
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') || '';
    this.clienteId.set(id);
    if (!id) {
      this.error.set('Identificador de cliente inválido.');
      this.loading.set(false);
      return;
    }
    this.loadHistorial();
  }

  async loadHistorial(): Promise<void> {
    const id = this.clienteId();
    if (!id) return;

    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getClienteHistorial(id);
      this.data.set(res);
    } catch (e: any) {
      this.error.set(e?.message || 'No se pudo cargar el expediente del cliente.');
    } finally {
      this.loading.set(false);
    }
  }

  setFiltro(f: HistorialClienteFiltro): void {
    this.filtro.set(f);
  }

  estadoLabel(estado: string): string {
    return ESTADO_LABELS[estado] || estado;
  }

  metodoPagoLabel(metodo?: string | null): string {
    if (!metodo) return 'Efectivo';
    return METODO_PAGO_LABELS[metodo] || metodo;
  }

  /**
   * Convierte YYYY-MM-DD sin hora a Date local (evitando desfase UTC de DatePipe).
   */
  fechaLocalDate(valor?: string | null): Date | null {
    if (!valor) return null;
    const trimmed = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return new Date(trimmed + 'T00:00:00');
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  toggleCobros(pedidoId: string): void {
    this.cobrosExpandidos.update((curr) => ({
      ...curr,
      [pedidoId]: !curr[pedidoId],
    }));
  }

  isCobrosExpanded(pedidoId: string): boolean {
    return Boolean(this.cobrosExpandidos()[pedidoId]);
  }

  tieneGps = computed<boolean>(() => {
    const cli = this.cliente();
    return Boolean(cli && coordenadasValidas(cli.latitud, cli.longitud));
  });

  abrirMapaUbicacion(): void {
    const cli = this.cliente();
    if (!cli) return;
    this.dialog.open<UbicacionMapaDialogComponent, UbicacionMapaDialogData>(
      UbicacionMapaDialogComponent,
      {
        width: '420px',
        maxWidth: '94vw',
        maxHeight: '92dvh',
        panelClass: 'ubicacion-mapa-panel',
        data: {
          titulo: cli.nombre,
          subtitulo: cli.telefono || null,
          direccion: cli.direccion || null,
          lat: cli.latitud ?? null,
          lng: cli.longitud ?? null,
          ubicacionActualizadaAt: cli.ubicacion_actualizada_at ?? null,
          permitirActualizarGps: true,
          onGuardarGps: async (coords, dirFinal) => {
            const dirClean = (dirFinal || '').trim();
            const patch: Partial<Cliente> = {
              latitud: coords.lat,
              longitud: coords.lng,
              ...(dirClean ? { direccion: dirClean } : {}),
            };
            const updated = await this.api.updateCliente(cli.id, patch);
            this.data.update((curr) =>
              curr ? { ...curr, cliente: { ...curr.cliente, ...updated, ...patch } } : curr
            );
            this.snackBar.open('Ubicación GPS del cliente guardada', 'OK', { duration: 2500 });
          },
        },
      }
    );
  }

  abrirWhatsapp(): void {
    const cli = this.cliente();
    if (!cli?.telefono) {
      this.snackBar.open('El cliente no tiene teléfono registrado.', 'Cerrar', { duration: 3000 });
      return;
    }
    let tel = cli.telefono.replace(/\D/g, '');
    if (tel.length === 10) tel = '52' + tel;
    const saludo = `¡Hola ${cli.nombre.split(' ')[0]}! Te escribimos de Lavandería Nano Clean.`;
    window.open(`https://api.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(saludo)}`, '_blank');
  }

  async editarCliente(): Promise<void> {
    const cli = this.cliente();
    if (!cli) return;

    const dialogRef = this.dialog.open(ClienteDialogComponent, {
      width: '500px',
      maxWidth: '94vw',
      data: cli,
    });

    const result = await firstValueFrom(dialogRef.afterClosed());
    if (!result) return;

    try {
      await this.api.updateCliente(cli.id, result);
      this.snackBar.open('Cliente actualizado', 'OK', { duration: 2500 });
      await this.loadHistorial();
    } catch (e: any) {
      this.snackBar.open(e?.message || 'Error al actualizar cliente', 'Cerrar', { duration: 3000 });
    }
  }

  crearNuevoPedido(): void {
    this.router.navigate(['/pedidos/nuevo']);
  }

  openPhoto(evidencias: PedidoEvidencia[], index: number, folio: string): void {
    this.lightboxFotos.set(evidencias);
    this.lightboxIndex.set(index);
    this.lightboxFolio.set(folio);
  }

  closePhoto(): void {
    this.lightboxIndex.set(-1);
    this.lightboxFotos.set([]);
  }

  prevPhoto(event?: Event): void {
    event?.stopPropagation();
    const total = this.lightboxFotos().length;
    if (total <= 1) return;
    this.lightboxIndex.update((i) => (i - 1 + total) % total);
  }

  nextPhoto(event?: Event): void {
    event?.stopPropagation();
    const total = this.lightboxFotos().length;
    if (total <= 1) return;
    this.lightboxIndex.update((i) => (i + 1) % total);
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(ev: KeyboardEvent): void {
    if (this.lightboxIndex() < 0) return;
    if (ev.key === 'Escape') this.closePhoto();
    else if (ev.key === 'ArrowLeft') this.prevPhoto();
    else if (ev.key === 'ArrowRight') this.nextPhoto();
  }
}
