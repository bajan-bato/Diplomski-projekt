import { DatePipe } from '@angular/common';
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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, catchError, distinctUntilChanged, forkJoin, map, of } from 'rxjs';
import { StatusLabelComponent } from '../../components/status-label/status-label';
import { Analysis, AnalysisWithReviews } from '../../models/analysis.model';
import { Issue } from '../../models/issue.model';
import { Package } from '../../models/package.model';
import { Review, ReviewStatus } from '../../models/review.model';
import { Suggestion } from '../../models/suggestion.model';
import { AnalysisService } from '../../services/analysis.service';
import { IssueService } from '../../services/issue.service';
import { PackageService } from '../../services/package.service';
import { SuggestionService } from '../../services/suggestion.service';

type NavDirection = 'prev' | 'next';
type IssueFilter = 'all' | ReviewStatus;

interface ParsedExplanation {
  text: string;
  evidence?: string;
  model?: string;
}

@Component({
  selector: 'app-suggestion-detail',
  imports: [RouterLink, StatusLabelComponent, DatePipe],
  templateUrl: './suggestion-detail.html',
  styleUrl: './suggestion-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuggestionDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly suggestionService = inject(SuggestionService);
  private readonly packageService = inject(PackageService);
  private readonly issueService = inject(IssueService);
  private readonly analysisService = inject(AnalysisService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly suggestion = signal<Suggestion | null>(null);
  protected readonly pkg = signal<Package | null>(null);
  protected readonly issues = signal<Issue[]>([]);

  protected readonly currentAnalysis = signal<Analysis | null>(null);
  protected readonly analysisNumber = signal<number | null>(null);
  protected readonly reviewsByIssueId = signal<Map<number, Review>>(new Map());
  protected readonly latestAnalysisDatetime = signal<string | null>(null);
  protected readonly expandedIssueIds = signal<ReadonlySet<number>>(new Set());
  protected readonly issueFilter = signal<IssueFilter>('all');

  protected readonly issueFilterOptions: ReadonlyArray<{ value: IssueFilter; label: string }> = [
    { value: 'all', label: 'Sve' },
    { value: ReviewStatus.Popravljeno, label: 'Popravljeno' },
    { value: ReviewStatus.NijePopravljeno, label: 'Nije popravljeno' },
    { value: ReviewStatus.NijeMoguceOdrediti, label: 'Nije moguće odrediti' },
  ];

  protected readonly filteredIssues = computed(() => {
    const filter = this.issueFilter();
    if (filter === 'all') {
      return this.issues();
    }
    return this.issues().filter(
      (issue) => this.reviewsByIssueId().get(issue.issueId)?.status === filter,
    );
  });
  protected readonly noAnalyses = signal(false);
  protected readonly selectedDate = signal('');
  protected readonly analysisLoading = signal(false);
  protected readonly analysisError = signal<string | null>(null);
  private readonly prevUnavailable = signal(false);
  private readonly nextUnavailable = signal(false);

  protected readonly hasPrev = computed(
    () => this.currentAnalysis()?.idPrev != null && !this.prevUnavailable(),
  );
  protected readonly hasNext = computed(
    () => this.currentAnalysis()?.idNext != null && !this.nextUnavailable(),
  );

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);

  private suggestionLoadToken = 0;
  private analysisLoadToken = 0;
  private currentSuggestionId: number | null = null;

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
    this.analysisLoadToken++;
    this.currentSuggestionId = suggestionId;
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);
    this.suggestion.set(null);
    this.pkg.set(null);
    this.issues.set([]);
    this.currentAnalysis.set(null);
    this.analysisNumber.set(null);
    this.reviewsByIssueId.set(new Map());
    this.latestAnalysisDatetime.set(null);
    this.expandedIssueIds.set(new Set());
    this.issueFilter.set('all');
    this.noAnalyses.set(false);
    this.selectedDate.set(this.snapshotDate());
    this.analysisLoading.set(false);
    this.analysisError.set(null);
    this.prevUnavailable.set(false);
    this.nextUnavailable.set(false);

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
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ pkg, issues }) => {
        if (token !== this.suggestionLoadToken) {
          return;
        }
        this.pkg.set(pkg);
        this.issues.set(issues);
        this.loadInitialAnalysis(suggestion.suggestionId, token);
      });
  }

  private loadInitialAnalysis(suggestionId: number, suggestionToken: number): void {
    const date = this.selectedDate();
    const request = date
      ? this.analysisService.getByDate(suggestionId, date)
      : this.analysisService.getBySuggestion(suggestionId);
    this.requestAnalysis(request, {
      suggestionToken,
      finishInitial: true,
      trackLatest: !date,
      on404: () => this.noAnalyses.set(true),
    });
    if (date) {
      this.loadLatestDatetime(suggestionId, suggestionToken);
    }
  }

  private loadLatestDatetime(suggestionId: number, suggestionToken: number): void {
    this.analysisService
      .getBySuggestion(suggestionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          if (suggestionToken === this.suggestionLoadToken) {
            this.latestAnalysisDatetime.set(data.analysis.datetime);
          }
        },
        error: () => undefined,
      });
  }

  private requestAnalysis(
    request: Observable<AnalysisWithReviews>,
    options: {
      suggestionToken: number | null;
      finishInitial: boolean;
      trackLatest?: boolean;
      on404: () => void;
    },
  ): void {
    const token = ++this.analysisLoadToken;
    this.analysisLoading.set(true);
    this.analysisError.set(null);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => {
        if (
          token !== this.analysisLoadToken ||
          (options.suggestionToken !== null && options.suggestionToken !== this.suggestionLoadToken)
        ) {
          return;
        }
        this.applyAnalysis(data);
        if (options.trackLatest) {
          this.latestAnalysisDatetime.set(data.analysis.datetime);
        }
        if (options.finishInitial) {
          this.loading.set(false);
        }
      },
      error: (err: HttpErrorResponse) => {
        if (
          token !== this.analysisLoadToken ||
          (options.suggestionToken !== null && options.suggestionToken !== this.suggestionLoadToken)
        ) {
          return;
        }
        this.analysisLoading.set(false);
        if (options.finishInitial) {
          this.loading.set(false);
        }
        if (err.status === 404) {
          options.on404();
        } else {
          this.analysisError.set('Analiza se nije mogla učitati. Pokušajte ponovno kasnije.');
        }
      },
    });
  }

  private applyAnalysis(data: AnalysisWithReviews): void {
    this.currentAnalysis.set(data.analysis);
    this.analysisNumber.set(data.analysisNumber);
    this.reviewsByIssueId.set(
      new Map(data.reviews.map((review) => [review.issueId, review])),
    );
    this.expandedIssueIds.set(new Set());
    this.noAnalyses.set(false);
    this.prevUnavailable.set(false);
    this.nextUnavailable.set(false);
    this.analysisError.set(null);
    this.analysisLoading.set(false);
  }

  protected navigate(direction: NavDirection): void {
    const suggestionId = this.currentSuggestionId;
    const analysis = this.currentAnalysis();
    if (suggestionId === null || analysis === null || this.analysisLoading()) {
      return;
    }
    const targetId = direction === 'prev' ? analysis.idPrev : analysis.idNext;
    if (
      targetId === null ||
      (direction === 'prev' && this.prevUnavailable()) ||
      (direction === 'next' && this.nextUnavailable())
    ) {
      return;
    }

    this.selectedDate.set('');
    this.syncDateUrl(null);
    this.requestAnalysis(this.analysisService.getBySuggestion(suggestionId, targetId), {
      suggestionToken: null,
      finishInitial: false,
      on404: () => {
        if (direction === 'prev') {
          this.prevUnavailable.set(true);
        } else {
          this.nextUnavailable.set(true);
        }
      },
    });
  }

  protected onDateChange(event: Event): void {
    const suggestionId = this.currentSuggestionId;
    if (suggestionId === null || this.analysisLoading()) {
      return;
    }

    const value = (event.target as HTMLInputElement).value;
    if (value === this.selectedDate()) {
      return;
    }

    this.selectedDate.set(value);
    this.syncDateUrl(value || null);
    const request = value
      ? this.analysisService.getByDate(suggestionId, value)
      : this.analysisService.getBySuggestion(suggestionId);
    this.requestAnalysis(request, {
      suggestionToken: null,
      finishInitial: false,
      trackLatest: !value,
      on404: () => {
        if (!value) {
          this.noAnalyses.set(true);
        }
      },
    });
  }

  private snapshotDate(): string {
    const value = this.route.snapshot.queryParams['date'];
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  }

  private syncDateUrl(date: string | null): void {
    if (this.currentSuggestionId === null) {
      return;
    }
    void this.router
      .navigate(['/suggestions', this.currentSuggestionId], {
        queryParams: { date },
        replaceUrl: true,
      })
      .catch(() => undefined);
  }

  protected reviewStatusFor(issueId: number): ReviewStatus | null {
    return this.reviewsByIssueId().get(issueId)?.status ?? null;
  }

  protected explanationFor(issueId: number): string | null {
    const explanation = this.reviewsByIssueId().get(issueId)?.explanation.trim();
    return explanation ? explanation : null;
  }

  protected isExpanded(issueId: number): boolean {
    return this.expandedIssueIds().has(issueId);
  }

  protected toggleIssue(issueId: number): void {
    const next = new Set(this.expandedIssueIds());
    if (next.has(issueId)) {
      next.delete(issueId);
    } else {
      next.add(issueId);
    }
    this.expandedIssueIds.set(next);
  }

  protected setIssueFilter(filter: IssueFilter): void {
    this.issueFilter.set(filter);
  }

  protected countForFilter(filter: IssueFilter): number {
    if (filter === 'all') {
      return this.issues().length;
    }
    return this.issues().filter(
      (issue) => this.reviewsByIssueId().get(issue.issueId)?.status === filter,
    ).length;
  }

  protected parseExplanation(explanation: string): ParsedExplanation {
    const withoutTag = explanation.replace(/^\[[^\]]*\]\s*/, '');
    const match = withoutTag.match(
      /^([\s\S]*?)\s*\(model:\s*([^)]*)\)\s*(?:\|\s*Dokaz:\s*([\s\S]*))?$/,
    );
    if (match) {
      return {
        text: match[1].trim(),
        model: match[2].trim() || undefined,
        evidence: match[3]?.trim() || undefined,
      };
    }
    const [text, evidence] = withoutTag.split(/\|\s*Dokaz:\s*/, 2);
    return { text: text.trim(), evidence: evidence?.trim() || undefined };
  }
}
