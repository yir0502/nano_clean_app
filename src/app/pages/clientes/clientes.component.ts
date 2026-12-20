import {
  Component,
  OnInit,
  inject,
  signal,
  ViewChild,
  ElementRef,
  AfterViewInit,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialogModule, MatDialog } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';

import { ApiClientService } from '../../core/api-client.service';
import { Cliente } from '../../core/models';
import { coordenadasValidas } from '../../core/ubicacion.helpers';
import { ClienteDialogComponent } from './dialogs/cliente-dialog.component';
import { CampaignSettingsDialogComponent } from './dialogs/campaign-settings-dialog.component';
import {
  ConfirmDialogComponent,
  ConfirmDialogData,
} from '../../shared/components/confirm-dialog/confirm-dialog.component';
import {
  UbicacionMapaDialogComponent,
  type UbicacionMapaDialogData,
} from '../../shared/components/ubicacion-mapa-dialog/ubicacion-mapa-dialog.component';

import { NgChartsModule } from 'ng2-charts';
import type { ChartConfiguration, ChartData } from 'chart.js';
import { Chart as ChartJS, registerables } from 'chart.js';
ChartJS.register(...registerables);

export type ClientesFiltro = 'todos' | '0-15' | '16-45' | '45plus' | 'falta_promo';

@Component({
  selector: 'app-clientes',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatDialogModule,
    MatTooltipModule,
    NgChartsModule,
  ],
  templateUrl: './clientes.component.html',
  styleUrl: './clientes.component.scss',
})
export class ClientesComponent implements OnInit, AfterViewInit, OnDestroy {
  private api = inject(ApiClientService);
  private dialog = inject(MatDialog);
  private snackBar = inject(MatSnackBar);
  private router = inject(Router);

  @ViewChild('infiniteAnchor') infiniteAnchor!: ElementRef;
  private observer?: IntersectionObserver;
  private searchTimeout: ReturnType<typeof setTimeout> | null = null;

  items = signal<Cliente[]>([]);
  loading = signal<boolean>(false);
  q = signal<string>('');
  totalCount = signal<number>(0);

  page = 1;
  pageSize = 20;
  hasMore = signal<boolean>(true);
  loadingMore = signal<boolean>(false);
  chartsOpen = signal<boolean>(false);

  // Stats
  statsData: any = null;
  doughnutData: ChartData<'doughnut'> = { labels: [], datasets: [] };
  doughnutOptions: ChartConfiguration<'doughnut'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'bottom' } },
  };
  barData: ChartData<'bar'> = { labels: [], datasets: [] };
  barOptions: ChartConfiguration<'bar'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (ctx) => ` ${ctx.raw} clientes` } },
    },
    scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    datasets: { bar: { maxBarThickness: 32, borderRadius: 6 } },
  };

  whatsappData: ChartData<'pie'> = { labels: [], datasets: [] };
  whatsappOptions: ChartConfiguration<'pie'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'bottom' } },
  };

  frecuenciaData: ChartData<'bar'> = { labels: [], datasets: [] };
  frecuenciaOptions: ChartConfiguration<'bar'>['options'] = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { x: { beginAtZero: true, ticks: { precision: 0 } } },
    datasets: { bar: { maxBarThickness: 24, borderRadius: 4 } },
  };

  // CRM
  currentFilter = signal<ClientesFiltro>('todos');
  promoMessage = signal<string>(
    localStorage.getItem('nc_promo_msg') ||
      '¡Hola [Nombre]! 🌟 Aprovecha nuestra promo este mes en Nano Clean. 🫧'
  );
  promoLink = signal<string>(localStorage.getItem('nc_promo_link') || '');
  reminderMessage = signal<string>(
    localStorage.getItem('nc_rem_msg') ||
      '¡Hola [Nombre] 👋! Notamos que hace unos días no nos visitas. ¿Tienes prendas listas? ¡Te esperamos en Nano Clean! 💙'
  );

  ngOnInit(): void {
    this.loadStats();
    this.loadClientes(true);
  }

  toggleCharts(): void {
    this.chartsOpen.update((v) => !v);
  }

  async loadStats() {
    try {
      const stats = await this.api.getClientStats();
      this.statsData = stats;

      this.doughnutData = {
        labels: ['0-15 Días (Activos)', '16-45 Días (En Riesgo)', '+45 Días (Perdidos)'],
        datasets: [
          {
            data: [
              stats.segmentos.active_0_15,
              stats.segmentos.risk_16_45,
              stats.segmentos.lost_45plus,
            ],
            backgroundColor: ['#10b981', '#f59e0b', '#ef4444'],
            hoverOffset: 4,
          },
        ],
      };

      this.barData = {
        labels: ['Promo Vigente', 'Falta Promo'],
        datasets: [
          {
            data: [stats.total - stats.faltan_promo, stats.faltan_promo],
            backgroundColor: ['#196aff', '#94a3b8'],
            borderWidth: 0,
          },
        ],
      };

      this.whatsappData = {
        labels: ['WA Activo', 'Sin WA'],
        datasets: [
          {
            data: [stats.con_whatsapp, stats.total - stats.con_whatsapp],
            backgroundColor: ['#22c55e', '#cbd5e1'],
          },
        ],
      };

      this.frecuenciaData = {
        labels: ['Cada 7 días', 'Cada 15 días', 'Cada 30 días', 'Otros'],
        datasets: [
          {
            label: 'Clientes',
            data: [
              stats.frecuencias['7'],
              stats.frecuencias['15'],
              stats.frecuencias['30'],
              stats.frecuencias['otros'],
            ],
            backgroundColor: '#4f46e5',
          },
        ],
      };
    } catch (e) {
      console.error('Error cargando stats', e);
    }
  }

  ngAfterViewInit(): void {
    this.setupInfiniteScroll();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
      this.searchTimeout = null;
    }
  }

  private setupInfiniteScroll() {
    this.observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && this.hasMore() && !this.loading() && !this.loadingMore()) {
          this.loadClientes();
        }
      },
      { threshold: 0.1 }
    );

    if (this.infiniteAnchor) {
      this.observer.observe(this.infiniteAnchor.nativeElement);
    }
  }

  async loadClientes(reset: boolean = false) {
    if (!reset && (this.loading() || this.loadingMore())) return;

    if (reset) {
      this.page = 1;
      this.hasMore.set(true);
      this.loading.set(true);
    } else {
      this.loadingMore.set(true);
    }

    try {
      const offset = (this.page - 1) * this.pageSize;
      const filterParam = this.currentFilter() !== 'todos' ? this.currentFilter() : undefined;
      const res = await this.api.listClientes({
        q: this.q().trim(),
        limit: this.pageSize,
        offset,
        filter: filterParam,
      });
      const data = res.data;
      const count = res.count;

      this.totalCount.set(count);

      if (reset) this.items.set(data);
      else this.items.update((curr) => [...curr, ...data]);

      if (this.items().length >= count || data.length < this.pageSize) {
        this.hasMore.set(false);
      } else {
        this.page++;
      }
    } catch {
      this.snackBar.open('Error cargando clientes', 'Cerrar', { duration: 3000 });
    } finally {
      this.loading.set(false);
      this.loadingMore.set(false);
    }
  }

  onQInput(term: string): void {
    this.q.set(term);
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
      this.searchTimeout = null;
    }
    if (!term.trim()) {
      this.loadClientes(true);
      return;
    }
    this.searchTimeout = setTimeout(() => {
      this.searchTimeout = null;
      this.loadClientes(true);
    }, 250);
  }

  setFilter(f: ClientesFiltro): void {
    this.currentFilter.set(f);
    this.loadClientes(true);
  }

  clearFilters(): void {
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
      this.searchTimeout = null;
    }
    this.q.set('');
    this.currentFilter.set('todos');
    this.loadClientes(true);
  }

  getFilterCount(f: ClientesFiltro): number | null {
    if (!this.statsData) return null;
    switch (f) {
      case 'todos':
        return this.statsData.total ?? null;
      case '0-15':
        return this.statsData.segmentos?.active_0_15 ?? null;
      case '16-45':
        return this.statsData.segmentos?.risk_16_45 ?? null;
      case '45plus':
        return this.statsData.segmentos?.lost_45plus ?? null;
      case 'falta_promo':
        return this.statsData.faltan_promo ?? null;
    }
  }

  // --- CRUD ---
  openClienteDialog(cliente?: Cliente, event?: MouseEvent) {
    event?.stopPropagation();

    const dialogRef = this.dialog.open(ClienteDialogComponent, {
      width: '500px',
      maxWidth: '94vw',
      data: cliente || null,
    });

    dialogRef.afterClosed().subscribe(async (result) => {
      if (!result) return;

      this.loading.set(true);
      try {
        if (cliente) {
          const updated = await this.api.updateCliente(cliente.id, result);
          this.items.update((list) =>
            list.map((c) => (c.id === cliente.id ? { ...c, ...updated } : c))
          );
          this.snackBar.open('Cliente actualizado', 'OK', { duration: 2500 });
        } else {
          const nuevo = await this.api.createCliente(result);
          this.items.update((list) => [nuevo, ...list]);
          this.totalCount.update((c) => c + 1);
          this.snackBar.open('Cliente registrado', 'OK', { duration: 2500 });
        }
        this.loadStats();
      } catch (e: any) {
        this.snackBar.open(e.message || 'Error al guardar', 'Cerrar', { duration: 3000 });
      } finally {
        this.loading.set(false);
      }
    });
  }

  async onDelete(cliente: Cliente, event: MouseEvent) {
    event.stopPropagation();

    const dialogData: ConfirmDialogData = {
      title: 'Eliminar cliente',
      message: `¿Estás seguro de eliminar a ${cliente.nombre}? Esta acción no se puede deshacer.`,
      icon: 'delete_forever',
      color: 'warn',
    };

    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: dialogData,
      width: '360px',
      panelClass: 'custom-modal-panel',
    });

    const confirmacion = await dialogRef.afterClosed().toPromise();
    if (!confirmacion) return;

    try {
      await this.api.deleteCliente(cliente.id);
      this.items.update((list) => list.filter((c) => c.id !== cliente.id));
      this.totalCount.update((c) => Math.max(0, c - 1));
      this.loadStats();
      this.snackBar.open('Cliente eliminado', 'OK', { duration: 2500 });
    } catch {
      this.snackBar.open('No se pudo eliminar', 'Cerrar', { duration: 3000 });
    }
  }

  hasCoords(c: Cliente): boolean {
    return coordenadasValidas(c.latitud, c.longitud);
  }

  abrirMapaCliente(cliente: Cliente, event: MouseEvent): void {
    event.stopPropagation();
    this.dialog.open<UbicacionMapaDialogComponent, UbicacionMapaDialogData>(
      UbicacionMapaDialogComponent,
      {
        width: '420px',
        maxWidth: '94vw',
        maxHeight: '92dvh',
        panelClass: 'ubicacion-mapa-panel',
        data: {
          titulo: cliente.nombre,
          subtitulo: cliente.telefono || null,
          direccion: cliente.direccion || null,
          lat: cliente.latitud ?? null,
          lng: cliente.longitud ?? null,
          ubicacionActualizadaAt: cliente.ubicacion_actualizada_at ?? null,
          permitirActualizarGps: true,
          onGuardarGps: async (coords, dirFinal) => {
            const dirClean = (dirFinal || '').trim();
            const patch: Partial<Cliente> = {
              latitud: coords.lat,
              longitud: coords.lng,
              ...(dirClean ? { direccion: dirClean } : {}),
            };
            const updated = await this.api.updateCliente(cliente.id, patch);
            this.items.update((list) =>
              list.map((c) => (c.id === cliente.id ? { ...c, ...updated, ...patch } : c))
            );
          },
        },
      }
    );
  }

  // --- Helpers Visuales ---
  getActivityStatus(fechaUltimaVisita?: string): {
    label: string;
    tone: 'active' | 'risk' | 'lost' | 'none';
  } {
    if (!fechaUltimaVisita) return { label: 'Sin visitas', tone: 'none' };
    const diff = Date.now() - new Date(fechaUltimaVisita).getTime();
    const dias = diff / (1000 * 3600 * 24);
    if (dias <= 15) return { label: 'Activo', tone: 'active' };
    if (dias <= 45) return { label: 'En riesgo', tone: 'risk' };
    return { label: 'Inactivo +45d', tone: 'lost' };
  }

  getRelativeVisit(fechaUltimaVisita?: string): string {
    if (!fechaUltimaVisita) return 'Sin visitas registradas';
    const diff = Math.max(0, Date.now() - new Date(fechaUltimaVisita).getTime());
    const dias = Math.floor(diff / (1000 * 3600 * 24));
    if (dias === 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    if (dias < 30) return `Hace ${dias} días`;
    const meses = Math.floor(dias / 30);
    return meses === 1 ? 'Hace 1 mes' : `Hace ${meses} meses`;
  }

  hasPromoThisMonth(c: Cliente): boolean {
    if (!c.fecha_ultima_promo) return false;
    const date = new Date(c.fecha_ultima_promo);
    const now = new Date();
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  }

  getCicloActual(c: Cliente): number {
    const monedero = Math.max(0, Number(c.monedero) || 0);
    const contador = Math.max(0, Number(c.contador_servicios) || 0);
    if (monedero >= 50) return 4;
    const mod = contador % 4;
    if (mod === 0 && monedero > 0) {
      return Math.min(3, Math.floor(monedero / 10));
    }
    return mod;
  }

  // --- CRM Acciones ---
  openCampaignSettings() {
    const dialogRef = this.dialog.open(CampaignSettingsDialogComponent, {
      width: '500px',
      maxWidth: '94vw',
      data: {
        promoMsg: this.promoMessage(),
        promoLink: this.promoLink(),
        remMsg: this.reminderMessage(),
      },
    });

    dialogRef.afterClosed().subscribe((res) => {
      if (!res) return;
      this.promoMessage.set(res.promoMsg);
      this.promoLink.set(res.promoLink);
      this.reminderMessage.set(res.remMsg);

      localStorage.setItem('nc_promo_msg', res.promoMsg);
      localStorage.setItem('nc_promo_link', res.promoLink || '');
      localStorage.setItem('nc_rem_msg', res.remMsg);
      this.snackBar.open('Plantillas guardadas', 'OK', { duration: 2000 });
    });
  }

  async sendPromo(cliente: Cliente, event: MouseEvent) {
    event.stopPropagation();
    if (!cliente.telefono || !cliente.permite_whatsapp || this.hasPromoThisMonth(cliente)) {
      if (!cliente.telefono) {
        this.snackBar.open('El cliente no tiene teléfono.', 'Cerrar', { duration: 3000 });
      }
      return;
    }

    const saldoMonedero = `$${Math.min(50, Number(cliente.monedero || 0)).toFixed(2)}`;
    let rawMsg = this.promoMessage()
      .replace(/\[Nombre\]/g, cliente.nombre.split(' ')[0])
      .replace(/\[Monedero\]/g, saldoMonedero);
    if (this.promoLink()) {
      rawMsg += `\n\nVer Promo: ${this.promoLink()}`;
    }

    let tel = cliente.telefono.replace(/\D/g, '');
    if (tel.length === 10) tel = '52' + tel;
    window.open(`https://api.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(rawMsg)}`, '_blank');

    if (!this.hasPromoThisMonth(cliente)) {
      try {
        const today = new Date().toISOString();
        const newCount = (cliente.invitaciones_enviadas || 0) + 1;
        await this.api.updateCliente(cliente.id, {
          fecha_ultima_promo: today,
          invitaciones_enviadas: newCount,
        });
        this.items.update((list) =>
          list.map((c) =>
            c.id === cliente.id ? { ...c, fecha_ultima_promo: today, invitaciones_enviadas: newCount } : c
          )
        );
        if (this.currentFilter() === 'falta_promo') {
          this.items.update((list) => list.filter((c) => c.id !== cliente.id));
        }
        this.loadStats();
      } catch (e) {
        console.error('No se pudo guardar la fecha promocional', e);
      }
    }
  }

  sendReminder(cliente: Cliente, event: MouseEvent) {
    event.stopPropagation();
    if (!cliente.telefono || !cliente.permite_whatsapp) {
      if (!cliente.telefono) {
        this.snackBar.open('El cliente no tiene teléfono.', 'Cerrar', { duration: 3000 });
      }
      return;
    }

    const saldoMonedero = `$${Math.min(50, Number(cliente.monedero || 0)).toFixed(2)}`;
    const rawMsg = this.reminderMessage()
      .replace(/\[Nombre\]/g, cliente.nombre.split(' ')[0])
      .replace(/\[Monedero\]/g, saldoMonedero);
    let tel = cliente.telefono.replace(/\D/g, '');
    if (tel.length === 10) tel = '52' + tel;
    window.open(`https://api.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(rawMsg)}`, '_blank');

    const newCount = (cliente.invitaciones_enviadas || 0) + 1;
    const today = new Date().toISOString();
    this.api
      .updateCliente(cliente.id, { invitaciones_enviadas: newCount, ultimo_recordatorio_at: today })
      .then(() => {
        this.items.update((list) =>
          list.map((c) =>
            c.id === cliente.id
              ? { ...c, invitaciones_enviadas: newCount, ultimo_recordatorio_at: today }
              : c
          )
        );
      })
      .catch((err) => console.error('Error al actualizar contador de invitaciones', err));
  }

  onViewOrders(cliente: Cliente, event: MouseEvent) {
    event.stopPropagation();
    this.router.navigate(['/clientes', cliente.id, 'historial']);
  }
}
