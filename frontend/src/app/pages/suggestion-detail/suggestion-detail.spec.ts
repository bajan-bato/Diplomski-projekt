import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { SuggestionDetailComponent } from './suggestion-detail';
import { environment } from '../../../environments/environment';

describe('SuggestionDetailComponent', () => {
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl;

  function createComponent() {
    TestBed.configureTestingModule({
      imports: [SuggestionDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ suggestionId: '10' })) },
        },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SuggestionDetailComponent);
    fixture.detectChanges();
    return fixture;
  }

  function flushReview(issueId: number, analysisId: number, body: unknown[]) {
    httpMock
      .expectOne(
        (req) =>
          req.url === `${base}/review` &&
          req.params.get('issueId') === String(issueId) &&
          req.params.get('analysisId') === String(analysisId),
      )
      .flush(body);
  }

  function flushInitialLoad() {
    httpMock.expectOne(`${base}/suggestion/10`).flush({
      suggestionId: 10,
      text: 'Tekst prijedloga',
      title: 'Naslov prijedloga',
      datetime: '2024-01-01T00:00:00',
      packageId: 'pkg-a',
    });

    httpMock
      .expectOne((req) => req.url === `${base}/package/pkg-a`)
      .flush({
        packageId: 'pkg-a',
        title: 'Paket A',
        description: 'Opis',
        url: 'https://example.com',
      });

    httpMock
      .expectOne((req) => req.url === `${base}/issue` && req.params.get('suggestionId') === '10')
      .flush([
        { issueId: 1, text: 'Issue A', suggestionId: 10 },
        { issueId: 2, text: 'Issue B', suggestionId: 10 },
      ]);

    httpMock.expectOne(`${base}/analysis`).flush([
      { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 300 },
      { analysisId: 300, datetime: '2024-03-01T00:00:00', idPrev: 100, idNext: null },
    ]);

    flushReview(1, 100, [{ status: 0, issueId: 1, analysisId: 100 }]);
    flushReview(2, 100, [{ status: 2, issueId: 2, analysisId: 100 }]);
    flushReview(1, 300, [{ status: 1, issueId: 1, analysisId: 300 }]);
    flushReview(2, 300, []);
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

  it('selects the most recent analysis by datetime as the initial selection', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Analiza #2');
  });

  it('shows the correct status for the selected analysis and the fallback for a missing review', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component['reviewStatusFor'](1)).toBe(1);
    expect(component['reviewStatusFor'](2)).toBeNull();
  });

  it('disables the next arrow and enables prev when idNext is null', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    const prev = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Prethodna analiza',
    )!;
    const next = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Sljedeća analiza',
    )!;

    expect((prev as HTMLButtonElement).disabled).toBe(false);
    expect((next as HTMLButtonElement).disabled).toBe(true);
  });

  it('navigates to the previous analysis locally, without any extra HTTP requests', () => {
    const fixture = createComponent();
    flushInitialLoad();
    fixture.detectChanges();

    const prevButton = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]'),
    ).find((b) => b.getAttribute('aria-label') === 'Prethodna analiza') as HTMLButtonElement;

    prevButton.click();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #1');
    expect(text).toContain('nije popravljeno');
    expect(text).toContain('nije moguće odrediti');

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    const prev = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Prethodna analiza',
    )!;
    const next = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Sljedeća analiza',
    )!;
    expect((prev as HTMLButtonElement).disabled).toBe(true);
    expect((next as HTMLButtonElement).disabled).toBe(false);
  });

  it("excludes an analysis that has no review for any of this suggestion's issues", () => {
    const fixture = createComponent();

    httpMock.expectOne(`${base}/suggestion/10`).flush({
      suggestionId: 10,
      text: 'Tekst prijedloga',
      title: 'Naslov prijedloga',
      datetime: '2024-01-01T00:00:00',
      packageId: 'pkg-a',
    });
    httpMock
      .expectOne((req) => req.url === `${base}/package/pkg-a`)
      .flush({
        packageId: 'pkg-a',
        title: 'Paket A',
        description: 'Opis',
        url: 'https://example.com',
      });
    httpMock
      .expectOne((req) => req.url === `${base}/issue` && req.params.get('suggestionId') === '10')
      .flush([{ issueId: 1, text: 'Issue A', suggestionId: 10 }]);
    httpMock.expectOne(`${base}/analysis`).flush([
      { analysisId: 100, datetime: '2024-01-01T00:00:00', idPrev: null, idNext: 200 },
      { analysisId: 200, datetime: '2024-02-01T00:00:00', idPrev: 100, idNext: null },
    ]);

    flushReview(1, 100, [{ status: 1, issueId: 1, analysisId: 100 }]);
    flushReview(1, 200, []);

    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Analiza #1');
    expect(text).not.toContain('Analiza #2');

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    const prev = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Prethodna analiza',
    )!;
    const next = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Sljedeća analiza',
    )!;
    expect((prev as HTMLButtonElement).disabled).toBe(true);
    expect((next as HTMLButtonElement).disabled).toBe(true);
  });

  it('handles there being no analyses at all', () => {
    const fixture = createComponent();

    httpMock.expectOne(`${base}/suggestion/10`).flush({
      suggestionId: 10,
      text: 'Tekst prijedloga',
      title: 'Naslov prijedloga',
      datetime: '2024-01-01T00:00:00',
      packageId: 'pkg-a',
    });
    httpMock
      .expectOne((req) => req.url === `${base}/package/pkg-a`)
      .flush({
        packageId: 'pkg-a',
        title: 'Paket A',
        description: 'Opis',
        url: 'https://example.com',
      });
    httpMock
      .expectOne((req) => req.url === `${base}/issue` && req.params.get('suggestionId') === '10')
      .flush([{ issueId: 1, text: 'Issue A', suggestionId: 10 }]);
    httpMock.expectOne(`${base}/analysis`).flush([]);

    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Nema dostupnih analiza');
    expect(text).toContain('status nije dostupan');
  });
});
