import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Package } from '../../models/package.model';
import { PackageService } from '../../services/package.service';

const PAGE_SIZE = 9;

@Component({
  selector: 'app-packages-list',
  imports: [RouterLink],
  templateUrl: './packages-list.html',
  styleUrl: './packages-list.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PackagesListComponent {
  private readonly packageService = inject(PackageService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly packages = signal<Package[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly currentPage = signal(1);
  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil((this.packages()?.length ?? 0) / PAGE_SIZE)),
  );
  protected readonly pagedPackages = computed(() => {
    const all = this.packages() ?? [];
    const start = (this.currentPage() - 1) * PAGE_SIZE;
    return all.slice(start, start + PAGE_SIZE);
  });
  protected readonly hasPrevPage = computed(() => this.currentPage() > 1);
  protected readonly hasNextPage = computed(() => this.currentPage() < this.totalPages());

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.currentPage.set(1);
    this.packageService
      .getAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (packages) => {
          this.packages.set(packages);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Paketi se nisu mogli učitati. Pokušajte ponovno kasnije.');
          this.loading.set(false);
        },
      });
  }

  protected retry(): void {
    this.load();
  }

  protected goToPrevPage(): void {
    if (this.hasPrevPage()) {
      this.currentPage.update((page) => page - 1);
    }
  }

  protected goToNextPage(): void {
    if (this.hasNextPage()) {
      this.currentPage.update((page) => page + 1);
    }
  }
}
