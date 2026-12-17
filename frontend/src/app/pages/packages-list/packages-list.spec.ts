import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { PackagesListComponent } from './packages-list';
import { environment } from '../../../environments/environment';
import { vi } from 'vitest';

describe('PackagesListComponent', () => {
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl;

  function createComponent(queryParams: Record<string, string> = {}) {
    TestBed.configureTestingModule({
      imports: [PackagesListComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParams } },
        },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PackagesListComponent);
    fixture.detectChanges();
    return fixture;
  }

  function pageRequest(pageNumber: number) {
    return httpMock.expectOne(
      (req) => req.url === `${base}/package` && req.params.get('pageNumber') === String(pageNumber),
    );
  }

  function flushPage(pageNumber: number, packages: unknown[], totalPages: number) {
    pageRequest(pageNumber).flush({ packages, totalPages });
  }

  afterEach(() => httpMock.verify());

  it('shows a loading state while packages are being fetched', () => {
    const fixture = createComponent();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Učitavanje');
    flushPage(1, [], 1);
  });

  it('shows packageId, title and description for each package', () => {
    const fixture = createComponent();
    flushPage(
      1,
      [
        {
          packageId: 'pkg-a',
          title: 'Naslov A',
          description: 'Opis A',
          url: 'https://example.com/a',
          publisher: 'Izdavač A',
        },
      ],
      1,
    );
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('pkg-a');
    expect(text).toContain('Naslov A');
    expect(text).toContain('Opis A');
    expect(text).toContain('Izdavač A');
  });

  it('shows an empty state when there are no packages', () => {
    const fixture = createComponent();
    flushPage(1, [], 1);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Nema dostupnih paketa');
  });

  it('shows an error state when the request fails', () => {
    const fixture = createComponent();
    pageRequest(1).flush('error', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Paketi se nisu mogli učitati');
  });

  function makePackages(from: number, count: number) {
    return Array.from({ length: count }, (_, i) => ({
      packageId: `pkg-${from + i}`,
      title: `Naslov ${from + i}`,
      description: `Opis ${from + i}`,
      url: 'https://example.com',
      publisher: null,
    }));
  }

  it('shows only the server page and no pagination controls when it fits on one page', () => {
    const fixture = createComponent();
    flushPage(1, makePackages(1, 5), 1);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 5');
    expect(text).not.toContain('Stranica');
  });

  function searchRequest(term: string, target: string | null, pageNumber: number) {
    return httpMock.expectOne(
      (req) =>
        req.url === `${base}/package/search` &&
        req.params.get('searchTerm') === term &&
        req.params.get('searchTarget') === target &&
        req.params.get('pageNumber') === String(pageNumber),
    );
  }

  it('restores search term, target and page from the URL', () => {
    const fixture = createComponent({ q: 'sport', target: 'title', page: '2' });
    searchRequest('sport', 'title', 2).flush(
      {
        packages: [
          {
            packageId: 'pkg-s',
            title: 'Sport u školi',
            description: 'Opis',
            url: 'https://example.com/s',
            publisher: null,
          },
        ],
        totalPages: 2,
      },
    );
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect((el.querySelector('input[type="search"]') as HTMLInputElement).value).toBe('sport');
    expect((el.querySelector('select') as HTMLSelectElement).value).toBe('title');
    expect(el.textContent).toContain('Sport u školi');
    expect(el.textContent).toContain('Stranica 2 od 2');
  });

  it('searches after typing and navigates back to page 1 browse when the input is emptied', () => {
    vi.useFakeTimers();
    try {
      const fixture = createComponent();
      const router = TestBed.inject(Router);
      const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      flushPage(1, makePackages(1, 3), 1);
      fixture.detectChanges();

      const input = (fixture.nativeElement as HTMLElement).querySelector(
        'input[type="search"]',
      ) as HTMLInputElement;
      input.value = 'nogomet';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);

      expect(navigateSpy).toHaveBeenCalledWith(
        ['/packages'],
        expect.objectContaining({
          replaceUrl: true,
          queryParams: { q: 'nogomet', target: null, page: null },
        }),
      );
      searchRequest('nogomet', null, 1).flush({ packages: makePackages(1, 2), totalPages: 1 });
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Naslov 2');

      input.value = '';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      flushPage(1, makePackages(1, 3), 1);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Naslov 3');
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends the selected search target and shows a search-specific empty state', () => {
    vi.useFakeTimers();
    try {
      const fixture = createComponent();
      flushPage(1, makePackages(1, 3), 1);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const input = el.querySelector('input[type="search"]') as HTMLInputElement;
      input.value = 'sport';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      searchRequest('sport', null, 1).flush({ packages: makePackages(1, 1), totalPages: 1 });
      fixture.detectChanges();

      const select = el.querySelector('select') as HTMLSelectElement;
      select.value = 'publisher';
      select.dispatchEvent(new Event('change'));
      searchRequest('sport', 'publisher', 1).flush({ packages: [], totalPages: 1 });
      fixture.detectChanges();

      expect(el.textContent).toContain('Nema paketa koji odgovaraju pretrazi');
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads the page from the URL and paginates via the backend', () => {
    const fixture = createComponent({ page: '2' });
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    flushPage(2, makePackages(11, 10), 3);
    fixture.detectChanges();

    let text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 11');
    expect(text).toContain('Stranica 2 od 3');

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    const next = Array.from(buttons).find(
      (b) => b.getAttribute('aria-label') === 'Sljedeća stranica',
    ) as HTMLButtonElement;
    expect(next.disabled).toBe(false);

    next.click();
    expect(navigateSpy).toHaveBeenCalledWith(
      ['/packages'],
      expect.objectContaining({
        replaceUrl: true,
        queryParams: { q: null, target: null, page: 3 },
      }),
    );

    flushPage(3, makePackages(21, 4), 3);
    fixture.detectChanges();

    text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 21');
    expect(text).not.toContain('Naslov 11');
    expect(text).toContain('Stranica 3 od 3');
  });
});
