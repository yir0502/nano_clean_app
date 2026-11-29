import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CommonModule, NgFor, NgIf } from '@angular/common';

import { MatCardModule } from '@angular/material/card';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatDividerModule } from '@angular/material/divider';
import { MatButtonModule } from '@angular/material/button';

interface AdminOption {
  label: string;
  icon: string;
  description: string;
  path: string;
}

@Component({
  selector: 'app-administracion',
  standalone: true,
  imports: [
    CommonModule,
    NgFor,
    NgIf,
    RouterLink,
    MatCardModule,
    MatToolbarModule,
    MatIconModule,
    MatListModule,
    MatDividerModule,
    MatButtonModule,
  ],
  templateUrl: './administracion.component.html',
  styleUrl: './administracion.component.scss',
})
export class AdministracionComponent {
  adminOptions: AdminOption[] = [
    {
      label: 'Categorías',
      icon: 'category',
      description: 'Gestiona categorías de Ingresos y Egresos.',
      path: 'categorias/listado',
    },
    {
      label: 'Sucursales',
      icon: 'store',
      description: 'Define las sucursales y puntos de venta.',
      path: 'sucursales/listado',
    },
    {
      label: 'Catálogo de Servicios',
      icon: 'local_laundry_service',
      description: 'Gestiona servicios por kilo, cobijas, calzado, tamaños y precios.',
      path: 'servicios',
    },
  ];
}