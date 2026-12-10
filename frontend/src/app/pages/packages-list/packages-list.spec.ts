import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PackagesListComponent } from './packages-list';
import { environment } from '../../../environments/environment';

describe('PackagesListComponent', () => {
  let httpMock: HttpTestingController;
  const base = environment.apiBaseUrl;

  function createComponent() {
    TestBed.configureTestingModule({
      imports: [PackagesListComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PackagesListComponent);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => httpMock.verify());

  it('shows a loading state while packages are being fetched', () => {
    const fixture = createComponent();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Učitavanje');
    httpMock.expectOne(`${base}/package`).flush([]);
  });

  it('shows packageId, title and description for each package', () => {
    const fixture = createComponent();
    httpMock.expectOne(`${base}/package`).flush([
      { packageId: 'pkg-a', title: 'Naslov A', description: 'Opis A', url: 'https://example.com/a' },
    ]);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('pkg-a');
    expect(text).toContain('Naslov A');
    expect(text).toContain('Opis A');
  });

  it('shows an empty state when there are no packages', () => {
    const fixture = createComponent();
    httpMock.expectOne(`${base}/package`).flush([]);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Nema dostupnih paketa');
  });

  it('shows an error state when the request fails', () => {
    const fixture = createComponent();
    httpMock.expectOne(`${base}/package`).flush('error', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Paketi se nisu mogli učitati');
  });

  function makePackages(count: number) {
    return Array.from({ length: count }, (_, i) => ({
      packageId: `pkg-${i + 1}`,
      title: `Naslov ${i + 1}`,
      description: `Opis ${i + 1}`,
      url: 'https://example.com',
    }));
  }

  it('shows only the first page of packages and no pagination controls when they all fit on one page', () => {
    const fixture = createComponent();
    httpMock.expectOne(`${base}/package`).flush(makePackages(5));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 5');
    expect(text).not.toContain('Stranica');
  });

  it('paginates packages and navigates between pages', () => {
    const fixture = createComponent();
    httpMock.expectOne(`${base}/package`).flush(makePackages(20));
    fixture.detectChanges();

    let text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 1');
    expect(text).toContain('Naslov 9');
    expect(text).not.toContain('Naslov 10');
    expect(text).toContain('Stranica 1 od 3');

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button[aria-label]');
    const prev = Array.from(buttons).find((b) => b.getAttribute('aria-label') === 'Prethodna stranica') as HTMLButtonElement;
    const next = Array.from(buttons).find((b) => b.getAttribute('aria-label') === 'Sljedeća stranica') as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    next.click();
    fixture.detectChanges();

    text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naslov 10');
    expect(text).toContain('Naslov 18');
    expect(text).not.toContain('Naslov 9');
    expect(text).toContain('Stranica 2 od 3');
  });
});
