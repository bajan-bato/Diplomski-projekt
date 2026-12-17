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
import { catchError, forkJoin, map, of } from 'rxjs';
import { Package } from '../../models/package.model';
import { PackageService } from '../../services/package.service';
import { SuggestionService } from '../../services/suggestion.service';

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
  private readonly suggestionService = inject(SuggestionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly packages = signal<Package[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly fetching = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly searchTerm = signal('');
  protected readonly searchTarget = signal<SearchTarget>('');
  protected readonly suggestionCounts = signal<Map<string, number>>(new Map());
  protected readonly currentPage = signal(1);
  protected readonly totalPages = signal(1);
  protected readonly hasSearch = computed(() => this.appliedState().q.length > 0);
  protected readonly hasPrevPage = computed(() => this.currentPage() > 1);
  protected readonly hasNextPage = computed(() => this.currentPage() < this.totalPages());

  private readonly appliedState = signal<PackagesState>({ q: '', target: '', page: 1 });
  private loadToken = 0;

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

    this.loadState(initial);
  }

  protected onSearchInput(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  protected onSearchTargetPill(target: SearchTarget): void {
    this.searchTarget.set(target);
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.applyState({ q: this.searchTerm().trim(), target: this.searchTarget(), page: 1 });
  }

  protected suggestionCountLabel(count: number): string {
    const singular = count % 10 === 1 && count % 100 !== 11;
    return `${count} ${singular ? 'prijedlog' : 'prijedloga'}`;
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
        this.loadSuggestionCounts(result.packages, token);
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

  private loadSuggestionCounts(packages: Package[], token: number): void {
    this.suggestionCounts.set(new Map());
    if (packages.length === 0) {
      return;
    }
    forkJoin(
      packages.map((pkg) =>
        this.suggestionService.getByPackageId(pkg.packageId).pipe(
          map((suggestions) => [pkg.packageId, suggestions.length] as const),
          catchError(() => of([pkg.packageId, null] as const)),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((entries) => {
        if (token !== this.loadToken) {
          return;
        }
        this.suggestionCounts.set(
          new Map(
            entries.filter((entry) => entry[1] !== null) as [string, number][],
          ),
        );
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
