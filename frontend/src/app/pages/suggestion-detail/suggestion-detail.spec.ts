import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { SuggestionDetailComponent } from './suggestion-detail';
import { environment } from '../../../environments/environment';

describe('SuggestionDetailComponent', () => {
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl;

  function createComponent(queryParams: Record<string, string> = {}) {
    TestBed.configureTestingModule({
      imports: [SuggestionDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ suggestionId: '10' })),
            snapshot: { queryParams },
          },
        },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SuggestionDetailComponent);
    fixture.detectChanges();
    return fixture;
  }

  function flushSuggestion() {
    httpMock.expectOne(`${base}/suggestion/10`).flush({
      suggestionId: 10,
      text: 'Tekst prijedloga',
      title: 'Naslov prijedloga',
      datetime: '2024-01-15T10:30:00',
      packageId: 'pkg-a',
      url: 'https://example.com/prijedlog',
      doneCount: 0,
      notDoneCount: 0,
      undeterminedCount: 0,
    });
  }

  function flushPackageAndIssues() {
    httpMock
      .expectOne((req) => req.url === `${base}/package/pkg-a`)
      .flush({
        packageId: 'pkg-a',
        title: 'Paket A',
        description: 'Opis',
        url: 'https://example.com',
        publisher: 'Izdavač A',
      });
    httpMock
      .expectOne((req) => req.url === `${base}/issue` && req.params.get('suggestionId') === '10')
      .flush([
        { issueId: 1, text: 'Issue A', suggestionId: 10 },
        { issueId: 2, text: 'Issue B', suggestionId: 10 },
      ]);
  }

  function bySuggestionRequest(analysisId: number | null) {
    return httpMock.expectOne(
      (req) =>
        req.url === `${base}/analysis/by-suggestion` &&
        req.params.get('suggestionId') === '10' &&
        req.params.get('analysisId') === (analysisId === null ? null : String(analysisId)),
    );
  }

  function flushLatestAnalysis() {
    bySuggestionRequest(null).flush({
      analysis: { analysisId: 300, datetime: '2024-03-01T00:00:00', idPrev: 100, idNext: null },
      analysisNumber: 4,
      reviews: [
        {
          status: 1,
          issueId: 1,
          analysisId: 300,
          explanation: '[verified] Issue A is fixed. (model: gpt-x) | Dokaz: file.ts line 3',
        },
      ],
    });
  }

  function flushInitialLoad() {
    flushSuggestion();
    flushPackageAndIssues();
    flushLatestAnalysis();
  }

  function byDateRequest(date: string) {
    return httpMock.expectOne(
      (req) =>
        req.url === `${base}/analysis/by-date` &&
        req.params.get('suggestionId') === '10' &&
        req.params.get('date') === date,
    );
  }

  function dateInput(fixture: { nativeElement: unknown }): HTMLInputElement {
    return (fixture.nativeElement as HTMLElement).querySelector(
      'input[type="date"]',
    ) as HTMLInputElement;
  }

  function pickDate(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('change'));
  }

  function arrowButton(fixture: { nativeElement: unknown }, label: string): HTMLButtonElement {
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    return Array.from(buttons).find((b) => b.getAttribute('aria-label') === label) as HTMLButtonElement;
  }

  afterEach(() => httpMock.verify());

  it('loads the suggestion text and all its issues', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Tekst prijedloga');
    expect(text).toContain('Issue A');
    expect(text).toContain('Issue B');
  });

  it('shows the package publisher and the suggestion date', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Izdavač A');
    expect(text).toContain('15.01.2024. 10:30');
  });

  it('shows the backend-provided analysis number for the latest analysis', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Analiza #4');
  });

  it('shows the correct status for the selected analysis and the fallback for a missing review', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component['reviewStatusFor'](1)).toBe(1);
    expect(component['reviewStatusFor'](2)).toBeNull();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('popravljeno');
    expect(text).toContain('status nije dostupan');
  });

  it('disables the next arrow and enables prev when idNext is null', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    expect(arrowButton(fixture, 'Prethodna analiza').disabled).toBe(false);
    expect(arrowButton(fixture, 'Sljedeća analiza').disabled).toBe(true);
  });

  it('loads the previous analysis via idPrev using by-suggestion', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    arrowButton(fixture, 'Prethodna analiza').click();
    bySuggestionRequest(100).flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [
        { status: 0, issueId: 1, analysisId: 100, explanation: null },
        { status: 2, issueId: 2, analysisId: 100, explanation: null },
      ],
    });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #1');
    expect(text).toContain('nije popravljeno');
    expect(text).toContain('nije moguće odrediti');
    expect(arrowButton(fixture, 'Prethodna analiza').disabled).toBe(true);
    expect(arrowButton(fixture, 'Sljedeća analiza').disabled).toBe(false);
  });

  it('disables the arrow and keeps the current analysis when the neighbour analysis is not relevant (404)', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    arrowButton(fixture, 'Prethodna analiza').click();
    bySuggestionRequest(100).flush('not found', { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #4');
    expect(text).toContain('popravljeno');
    expect(arrowButton(fixture, 'Prethodna analiza').disabled).toBe(true);
  });

  it('handles there being no analyses for this suggestion (initial 404)', () => {
    const fixture = createComponent();
    flushSuggestion();
    flushPackageAndIssues();
    bySuggestionRequest(null).flush('not found', { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Nema dostupnih analiza');
    expect(text).toContain('Issue A');
    expect(text).toContain('status nije dostupan');
  });

  it('loads the analysis for the ?date= URL param via by-date on refresh', () => {
    const fixture = createComponent({ date: '2024-02-15' });
    flushSuggestion();
    flushPackageAndIssues();
    byDateRequest('2024-02-15').flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [{ status: 0, issueId: 1, analysisId: 100, explanation: null }],
    });
    flushLatestAnalysis();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Analiza #1');
    expect(dateInput(fixture).value).toBe('2024-02-15');
  });

  it('loads by-date immediately when a date is picked and syncs ?date=', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    pickDate(dateInput(fixture), '2024-01-20');
    expect(navigateSpy).toHaveBeenCalledWith(['/suggestions', 10], {
      queryParams: { date: '2024-01-20' },
      replaceUrl: true,
    });
    byDateRequest('2024-01-20').flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [
        { status: 0, issueId: 1, analysisId: 100, explanation: null },
        { status: 2, issueId: 2, analysisId: 100, explanation: null },
      ],
    });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #1');
    expect(text).toContain('nije popravljeno');
    expect(dateInput(fixture).value).toBe('2024-01-20');
  });

  it('keeps the current analysis when by-date returns 404', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    pickDate(dateInput(fixture), '2023-01-01');
    byDateRequest('2023-01-01').flush('not found', { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #4');
    expect(arrowButton(fixture, 'Prethodna analiza').disabled).toBe(false);
  });

  it('removes ?date= and clears the calendar when navigating with arrows', () => {
    const fixture = createComponent({ date: '2024-02-15' });
    flushSuggestion();
    flushPackageAndIssues();
    byDateRequest('2024-02-15').flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [{ status: 0, issueId: 1, analysisId: 100, explanation: null }],
    });
    flushLatestAnalysis();
    fixture.detectChanges();

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    arrowButton(fixture, 'Sljedeća analiza').click();
    expect(navigateSpy).toHaveBeenCalledWith(['/suggestions', 10], {
      queryParams: { date: null },
      replaceUrl: true,
    });
    bySuggestionRequest(300).flush({
      analysis: { analysisId: 300, datetime: '2024-03-01T00:00:00', idPrev: 100, idNext: null },
      analysisNumber: 4,
      reviews: [{ status: 1, issueId: 1, analysisId: 300, explanation: null }],
    });
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Analiza #4');
    expect(dateInput(fixture).value).toBe('');
  });

  it('reloads the latest analysis when the picked date is cleared', () => {
    const fixture = createComponent({ date: '2024-02-15' });
    flushSuggestion();
    flushPackageAndIssues();
    byDateRequest('2024-02-15').flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [{ status: 0, issueId: 1, analysisId: 100, explanation: null }],
    });
    flushLatestAnalysis();
    fixture.detectChanges();

    pickDate(dateInput(fixture), '');
    flushLatestAnalysis();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Analiza #4');
  });

  function explanationToggles(fixture: { nativeElement: unknown }): HTMLButtonElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        'button[aria-label*="obrazloženje" i]',
      ),
    ) as HTMLButtonElement[];
  }

  it('shows the source link, analysis datetime, legend and latest-check date', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const source = Array.from(el.querySelectorAll('a')).find((a) =>
      a.textContent?.includes('Izvorni prijedlog na portalu'),
    ) as HTMLAnchorElement;
    expect(source.href).toBe('https://example.com/prijedlog');
    expect(el.textContent).toContain('01.03.2024. 00:00');
    expect(el.textContent).toContain('Zadnja provjera:');
    expect(el.textContent).toContain('01.03.2024. 00:00');
    expect(el.textContent).toContain('nije popravljeno');
    expect(el.textContent).toContain('nije moguće odrediti');
  });

  it('keeps Zadnja provjera at the latest analysis after picking an older date', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    pickDate(dateInput(fixture), '2024-01-20');
    byDateRequest('2024-01-20').flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T12:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [{ status: 0, issueId: 1, analysisId: 100, explanation: null }],
    });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #1');
    expect(text).toContain('01.01.2024. 12:00');
    expect(text).toContain('Zadnja provjera:');
    expect(text).toContain('01.03.2024. 00:00');
  });

  it('expands a parsed explanation dropdown and has no toggle for a missing review', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const toggles = explanationToggles(fixture);
    expect(toggles.length).toBe(1);
    expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
    expect(el.textContent).not.toContain('Dokaz iz podataka');

    toggles[0].click();
    fixture.detectChanges();

    const text = el.textContent ?? '';
    expect(toggles[0].getAttribute('aria-expanded')).toBe('true');
    expect(text).toContain('Obrazloženje');
    expect(text).toContain('Issue A is fixed.');
    expect(text).not.toContain('[verified]');
    expect(text).toContain('Dokaz iz podataka');
    expect(text).toContain('file.ts line 3');
    expect(text).toContain('Provjerio model: gpt-x');
  });

  it('shows the raw explanation as fallback and no toggle for an empty explanation', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    arrowButton(fixture, 'Prethodna analiza').click();
    bySuggestionRequest(100).flush({
      analysis: { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      analysisNumber: 1,
      reviews: [
        { status: 0, issueId: 1, analysisId: 100, explanation: 'Samo tekst bez uzorka.' },
        { status: 2, issueId: 2, analysisId: 100, explanation: '' },
      ],
    });
    fixture.detectChanges();

    const toggles = explanationToggles(fixture);
    expect(toggles.length).toBe(1);
    toggles[0].click();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Samo tekst bez uzorka.');
    expect(text).not.toContain('Dokaz iz podataka');
  });

  it('filters issues by status with counts for the current analysis', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const filterButton = (label: string) =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;

    expect(filterButton('Sve').textContent).toContain('(2)');
    expect(filterButton('Popravljeno').textContent).toContain('(1)');
    expect(filterButton('Nije popravljeno').textContent).toContain('(0)');
    expect(filterButton('Nije moguće odrediti').textContent).toContain('(0)');

    filterButton('Popravljeno').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Issue A');
    expect(el.textContent).not.toContain('Issue B');

    filterButton('Sve').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Issue B');
  });
});
