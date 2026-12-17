import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { Analysis, AnalysisWithReviews } from '../models/analysis.model';
import { RawAnalysis, RawAnalysisWithReviews } from './api.dto';
import { toAnalysis, toAnalysisWithReviews } from './api.mappers';

@Injectable({ providedIn: 'root' })
export class AnalysisService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/analysis`;

  getAll(): Observable<Analysis[]> {
    return this.http.get<RawAnalysis[]>(this.baseUrl).pipe(map((raws) => raws.map(toAnalysis)));
  }

  getById(analysisId: number): Observable<Analysis> {
    return this.http.get<RawAnalysis>(`${this.baseUrl}/${analysisId}`).pipe(map(toAnalysis));
  }

  getBySuggestion(
    suggestionId: number,
    analysisId?: number,
  ): Observable<AnalysisWithReviews> {
    let params = new HttpParams().set('suggestionId', suggestionId);
    if (analysisId !== undefined) {
      params = params.set('analysisId', analysisId);
    }
    return this.http
      .get<RawAnalysisWithReviews>(`${this.baseUrl}/by-suggestion`, { params })
      .pipe(map(toAnalysisWithReviews));
  }

  getByDate(suggestionId: number, date: string): Observable<AnalysisWithReviews> {
    const params = new HttpParams().set('suggestionId', suggestionId).set('date', date);
    return this.http
      .get<RawAnalysisWithReviews>(`${this.baseUrl}/by-date`, { params })
      .pipe(map(toAnalysisWithReviews));
  }
}
