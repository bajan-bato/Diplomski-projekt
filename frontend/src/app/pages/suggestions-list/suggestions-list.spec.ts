import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { SuggestionsListComponent } from './suggestions-list';
import { environment } from '../../../environments/environment';

describe('SuggestionsListComponent', () => {
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl;

  function createComponent() {
    TestBed.configureTestingModule({
      imports: [SuggestionsListComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ packageId: 'pkg-a' })) },
        },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SuggestionsListComponent);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => httpMock.verify());

  it('shows only suggestions belonging to the selected package with suggestionId, title and datetime', () => {
    const fixture = createComponent();

    httpMock.expectOne(`${base}/package/pkg-a`).flush({
      packageId: 'pkg-a',
      title: 'Paket A',
      description: 'Opis',
      url: 'https://example.com/pkg-a',
      publisher: 'Izdavač A',
    });

    httpMock.expectOne(`${base}/suggestion/package/pkg-a`).flush([
      {
        suggestionId: 1,
        text: 't1',
        title: 'Prvi prijedlog',
        datetime: '2024-01-01T10:00:00',
        packageId: 'pkg-a',
        url: 'https://example.com/s1',
        doneCount: 2,
        notDoneCount: 1,
        undeterminedCount: 3,
      },
    ]);

    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('Prvi prijedlog');
    expect(text).toContain('#1');
    expect(text).toContain('Izdavač A');
    expect(text).toContain('✓ 2');
    expect(text).toContain('✗ 1');
    expect(text).toContain('? 3');
    const portalLink = Array.from(el.querySelectorAll('a')).find((a) =>
      a.textContent?.includes('Otvori paket na portalu'),
    );
    expect(portalLink?.getAttribute('href')).toBe('https://example.com/pkg-a');
    expect(text).not.toContain('Drugi prijedlog');
  });

  function flushSuggestions(suggestions: unknown[]) {
    httpMock
      .expectOne(`${base}/package/pkg-a`)
      .flush({
        packageId: 'pkg-a',
        title: 'Paket A',
        description: 'Opis',
        url: 'https://example.com/pkg-a',
        publisher: null,
      });
    httpMock.expectOne(`${base}/suggestion/package/pkg-a`).flush(suggestions);
  }

  function suggestion(id: number, title: string, datetime: string, done: number, notDone: number, undet: number) {
    return {
      suggestionId: id,
      text: 't',
      title,
      datetime,
      packageId: 'pkg-a',
      url: '',
      doneCount: done,
      notDoneCount: notDone,
      undeterminedCount: undet,
    };
  }

  it('filters to processed suggestions and sorts by datetime', () => {
    const fixture = createComponent();
    flushSuggestions([
      suggestion(1, 'Stariji neobrađen', '2024-01-03T10:00:00', 0, 0, 0),
      suggestion(2, 'Noviji obrađen', '2024-01-05T10:00:00', 1, 0, 0),
      suggestion(3, 'Srednji obrađen', '2024-01-04T10:00:00', 0, 1, 0),
    ]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    let text = el.textContent ?? '';
    expect(text.indexOf('Noviji obrađen')).toBeLessThan(text.indexOf('Srednji obrađen'));
    expect(text.indexOf('Srednji obrađen')).toBeLessThan(text.indexOf('Stariji neobrađen'));

    const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    text = el.textContent ?? '';
    expect(text).toContain('Noviji obrađen');
    expect(text).toContain('Srednji obrađen');
    expect(text).not.toContain('Stariji neobrađen');

    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = 'oldest';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    text = el.textContent ?? '';
    expect(text.indexOf('Srednji obrađen')).toBeLessThan(text.indexOf('Noviji obrađen'));
  });

  it('shows a filtered-empty state when no suggestion is processed', () => {
    const fixture = createComponent();
    flushSuggestions([suggestion(1, 'Neobrađen', '2024-01-03T10:00:00', 0, 0, 0)]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(el.textContent).toContain('Nema prijedloga koji odgovaraju odabranom filtru');
  });

  it('shows a not-found state when the package does not exist', () => {
    const fixture = createComponent();

    httpMock.expectOne(`${base}/package/pkg-a`).flush('missing', { status: 404, statusText: 'Not Found' });

    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Paket nije pronađen');
  });
});
