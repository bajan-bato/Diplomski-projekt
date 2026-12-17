import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { Package } from '../../models/package.model';
import { Suggestion } from '../../models/suggestion.model';
import { PackageService } from '../../services/package.service';
import { SuggestionService } from '../../services/suggestion.service';

function isProcessed(suggestion: Suggestion): boolean {
  return suggestion.doneCount + suggestion.notDoneCount + suggestion.undeterminedCount > 0;
}

interface LoadResult {
  pkg: Package | null;
  suggestions: Suggestion[];
  notFound: boolean;
}

@Component({
  selector: 'app-suggestions-list',
  imports: [RouterLink, DatePipe],
  templateUrl: './suggestions-list.html',
  styleUrl: './suggestions-list.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuggestionsListComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly packageService = inject(PackageService);
  private readonly suggestionService = inject(SuggestionService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly pkg = signal<Package | null>(null);
  protected readonly suggestions = signal<Suggestion[]>([]);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly showProcessedOnly = signal(false);
  protected readonly sortDirection = signal<'newest' | 'oldest'>('newest');
  protected readonly visibleSuggestions = computed(() => {
    const filtered = this.showProcessedOnly()
      ? this.suggestions().filter((s) => isProcessed(s))
      : [...this.suggestions()];
    const direction = this.sortDirection() === 'newest' ? -1 : 1;
    return filtered.sort(
      (a, b) => direction * (new Date(a.datetime).getTime() - new Date(b.datetime).getTime()),
    );
  });

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('packageId')!),
        distinctUntilChanged(),
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
          this.notFound.set(false);
        }),
        switchMap((packageId) => this.loadForPackage(packageId)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        this.loading.set(false);
        this.notFound.set(result.notFound);
        this.pkg.set(result.pkg);
        this.suggestions.set(result.suggestions);
      });
  }

  protected onProcessedChange(event: Event): void {
    this.showProcessedOnly.set((event.target as HTMLInputElement).checked);
  }

  protected onSortChange(event: Event): void {
    this.sortDirection.set((event.target as HTMLSelectElement).value as 'newest' | 'oldest');
  }

  private loadForPackage(packageId: string) {
    return this.packageService.getById(packageId).pipe(
      switchMap((pkg) =>
        this.suggestionService
          .getByPackageId(packageId)
          .pipe(map((suggestions) => ({ pkg, suggestions, notFound: false }))),
      ),
      catchError((err: HttpErrorResponse) => {
        if (err.status === 404) {
          return of<LoadResult>({ pkg: null, suggestions: [], notFound: true });
        }
        this.error.set('Prijedlozi se nisu mogli učitati. Pokušajte ponovno kasnije.');
        return of<LoadResult>({ pkg: null, suggestions: [], notFound: false });
      }),
    );
  }
}
