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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, forkJoin, map, of } from 'rxjs';
import { StatusLabelComponent } from '../../components/status-label/status-label';
import { Analysis } from '../../models/analysis.model';
import { Issue } from '../../models/issue.model';
import { Package } from '../../models/package.model';
import { ReviewStatus } from '../../models/review.model';
import { Suggestion } from '../../models/suggestion.model';
import { AnalysisService } from '../../services/analysis.service';
import { IssueService } from '../../services/issue.service';
import { PackageService } from '../../services/package.service';
import { ReviewService } from '../../services/review.service';
import { SuggestionService } from '../../services/suggestion.service';

type NavDirection = 'prev' | 'next';

@Component({
  selector: 'app-suggestion-detail',
  imports: [RouterLink, StatusLabelComponent],
  templateUrl: './suggestion-detail.html',
  styleUrl: './suggestion-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuggestionDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly suggestionService = inject(SuggestionService);
  private readonly packageService = inject(PackageService);
  private readonly issueService = inject(IssueService);
  private readonly analysisService = inject(AnalysisService);
  private readonly reviewService = inject(ReviewService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly suggestion = signal<Suggestion | null>(null);
  protected readonly pkg = signal<Package | null>(null);
  protected readonly issues = signal<Issue[]>([]);
  protected readonly noAnalyses = signal(false);

  private readonly relevantAnalyses = signal<Analysis[]>([]);
  private readonly reviewsByAnalysisId = signal<Map<number, Map<number, ReviewStatus>>>(new Map());
  private readonly currentIndex = signal<number>(-1);

  protected readonly currentAnalysis = computed<Analysis | null>(() => {
    const index = this.currentIndex();
    const analyses = this.relevantAnalyses();
    return index >= 0 && index < analyses.length ? analyses[index] : null;
  });
  protected readonly currentAnalysisOrder = computed(() => {
    const index = this.currentIndex();
    return index >= 0 ? index + 1 : null;
  });
  protected readonly hasPrev = computed(() => this.currentIndex() > 0);
  protected readonly hasNext = computed(
    () => this.currentIndex() >= 0 && this.currentIndex() < this.relevantAnalyses().length - 1,
  );
  protected readonly reviewsByIssueId = computed(() => {
    const analysis = this.currentAnalysis();
    if (analysis === null) {
      return new Map<number, ReviewStatus>();
    }
    return this.reviewsByAnalysisId().get(analysis.analysisId) ?? new Map();
  });

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);

  private suggestionLoadToken = 0;

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => Number(params.get('suggestionId'))),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((suggestionId) => this.loadSuggestion(suggestionId));
  }

  private loadSuggestion(suggestionId: number): void {
    const token = ++this.suggestionLoadToken;
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);
    this.currentIndex.set(-1);
    this.noAnalyses.set(false);
    this.relevantAnalyses.set([]);
    this.reviewsByAnalysisId.set(new Map());

    this.suggestionService
      .getById(suggestionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (suggestion) => {
          if (token !== this.suggestionLoadToken) {
            return;
          }
          this.suggestion.set(suggestion);
          this.loadRelatedData(suggestion, token);
        },
        error: (err: HttpErrorResponse) => {
          if (token !== this.suggestionLoadToken) {
            return;
          }
          this.loading.set(false);
          if (err.status === 404) {
            this.notFound.set(true);
          } else {
            this.error.set('Prijedlog se nije mogao učitati. Pokušajte ponovno kasnije.');
          }
        },
      });
  }

  private loadRelatedData(suggestion: Suggestion, token: number): void {
    forkJoin({
      pkg: this.packageService.getById(suggestion.packageId).pipe(catchError(() => of(null))),
      issues: this.issueService
        .getBySuggestionId(suggestion.suggestionId)
        .pipe(catchError(() => of([] as Issue[]))),
      analyses: this.analysisService.getAll().pipe(catchError(() => of([] as Analysis[]))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ pkg, issues, analyses }) => {
        if (token !== this.suggestionLoadToken) {
          return;
        }
        this.pkg.set(pkg);
        this.issues.set(issues);

        if (analyses.length === 0) {
          this.noAnalyses.set(true);
          this.loading.set(false);
          return;
        }

        this.loadRelevantAnalyses(
          analyses,
          issues.map((i) => i.issueId),
          token,
        );
      });
  }

  private loadRelevantAnalyses(analyses: Analysis[], issueIds: number[], token: number): void {
    const checks = analyses.map((analysis) =>
      this.reviewService.getForIssuesAndAnalysis(issueIds, analysis.analysisId).pipe(
        catchError(() => of([])),
        map((reviews) => ({ analysis, reviews })),
      ),
    );

    forkJoin(checks)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((results) => {
        if (token !== this.suggestionLoadToken) {
          return;
        }

        const relevant = results
          .filter(({ reviews }) => reviews.length > 0)
          .sort(
            (a, b) =>
              new Date(a.analysis.datetime).getTime() - new Date(b.analysis.datetime).getTime(),
          );

        this.relevantAnalyses.set(relevant.map((r) => r.analysis));
        this.reviewsByAnalysisId.set(
          new Map(
            relevant.map((r) => [
              r.analysis.analysisId,
              new Map(r.reviews.map((review) => [review.issueId, review.status])),
            ]),
          ),
        );

        if (relevant.length === 0) {
          this.noAnalyses.set(true);
          this.currentIndex.set(-1);
        } else {
          this.currentIndex.set(relevant.length - 1);
        }
        this.loading.set(false);
      });
  }

  protected navigate(direction: NavDirection): void {
    if (direction === 'prev' && this.hasPrev()) {
      this.currentIndex.update((index) => index - 1);
    } else if (direction === 'next' && this.hasNext()) {
      this.currentIndex.update((index) => index + 1);
    }
  }

  protected reviewStatusFor(issueId: number): ReviewStatus | null {
    return this.reviewsByIssueId().get(issueId) ?? null;
  }
}
