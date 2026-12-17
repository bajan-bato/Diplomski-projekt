import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { Package, PagedPackages } from '../models/package.model';
import { RawPackage, RawPagedResult } from './api.dto';
import { toPackage, toPagedPackages } from './api.mappers';

@Injectable({ providedIn: 'root' })
export class PackageService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/package`;

  getAll(): Observable<Package[]> {
    return this.http.get<RawPackage[]>(this.baseUrl).pipe(map((raws) => raws.map(toPackage)));
  }

  getPage(pageNumber: number): Observable<PagedPackages> {
    const params = new HttpParams().set('pageNumber', pageNumber);
    return this.http
      .get<RawPagedResult<RawPackage>>(this.baseUrl, { params })
      .pipe(map(toPagedPackages));
  }

  search(
    searchTerm: string,
    pageNumber: number,
    searchTarget?: string,
  ): Observable<PagedPackages> {
    let params = new HttpParams().set('searchTerm', searchTerm).set('pageNumber', pageNumber);
    if (searchTarget) {
      params = params.set('searchTarget', searchTarget);
    }
    return this.http
      .get<RawPagedResult<RawPackage>>(`${this.baseUrl}/search`, { params })
      .pipe(map(toPagedPackages));
  }

  getById(packageId: string): Observable<Package> {
    return this.http
      .get<RawPackage>(`${this.baseUrl}/${encodeURIComponent(packageId)}`)
      .pipe(map(toPackage));
  }
}
