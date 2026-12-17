import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { Package } from '../../models/package.model';
import { PackageService } from '../../services/package.service';

type SearchTarget = '' | 'title' | 'publisher';

interface PackagesState {
  q: string;
  target: SearchTarget;
  page: number;
}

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
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly packages = signal<Package[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly fetching = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly searchTerm = signal('');
  protected readonly searchTarget = signal<SearchTarget>('');
  protected readonly currentPage = signal(1);
  protected readonly totalPages = signal(1);
  protected readonly hasSearch = computed(() => this.appliedState().q.length > 0);
  protected readonly hasPrevPage = computed(() => this.currentPage() > 1);
  protected readonly hasNextPage = computed(() => this.currentPage() < this.totalPages());

  private readonly appliedState = signal<PackagesState>({ q: '', target: '', page: 1 });
  private loadToken = 0;
  private readonly searchInput$ = new Subject<string>();

  constructor() {
    const params = this.route.snapshot.queryParams;
    const urlPage = Number(params['page']);
    const initial: PackagesState = {
      q: (params['q'] ?? '').trim(),
      target: params['target'] === 'title' || params['target'] === 'publisher' ? params['target'] : '',
      page: Number.isInteger(urlPage) && urlPage >= 1 ? urlPage : 1,
    };
    this.searchTerm.set(initial.q);
    this.searchTarget.set(initial.target);
    this.currentPage.set(initial.page);
    this.appliedState.set(initial);

    this.searchInput$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => {
        this.applyState({ q: term.trim(), target: this.searchTarget(), page: 1 });
      });

    this.loadState(initial);
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchTerm.set(value);
    this.searchInput$.next(value);
  }

  protected onSearchTargetChange(event: Event): void {
    const target = (event.target as HTMLSelectElement).value as SearchTarget;
    this.searchTarget.set(target);
    this.applyState({ q: this.appliedState().q || this.searchTerm().trim(), target, page: 1 });
  }

  private applyState(next: PackagesState): void {
    const current = this.appliedState();
    if (next.q === current.q && next.target === current.target && next.page === current.page) {
      return;
    }
    this.appliedState.set(next);
    this.currentPage.set(next.page);
    void this.router
      .navigate(['/packages'], {
        queryParams: {
          q: next.q || null,
          target: next.target || null,
          page: next.page > 1 ? next.page : null,
        },
        replaceUrl: true,
      })
      .catch(() => undefined);
    this.loadState(next);
  }

  private loadState(state: PackagesState): void {
    const token = ++this.loadToken;
    this.error.set(null);
    if (this.packages() === null) {
      this.loading.set(true);
    } else {
      this.fetching.set(true);
    }

    const request = state.q
      ? this.packageService.search(state.q, state.page, state.target || undefined)
      : this.packageService.getPage(state.page);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (token !== this.loadToken) {
          return;
        }
        this.packages.set(result.packages);
        this.totalPages.set(Math.max(1, result.totalPages));
        this.loading.set(false);
        this.fetching.set(false);
      },
      error: () => {
        if (token !== this.loadToken) {
          return;
        }
        this.error.set('Paketi se nisu mogli učitati. Pokušajte ponovno kasnije.');
        this.loading.set(false);
        this.fetching.set(false);
      },
    });
  }

  protected retry(): void {
    this.loadState(this.appliedState());
  }

  protected goToPrevPage(): void {
    if (this.hasPrevPage() && !this.fetching()) {
      this.applyState({ ...this.appliedState(), page: this.currentPage() - 1 });
    }
  }

  protected goToNextPage(): void {
    if (this.hasNextPage() && !this.fetching()) {
      this.applyState({ ...this.appliedState(), page: this.currentPage() + 1 });
    }
  }
}
