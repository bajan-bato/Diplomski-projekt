import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { Review } from '../models/review.model';
import { RawReview } from './api.dto';
import { toReview } from './api.mappers';

@Injectable({ providedIn: 'root' })
export class ReviewService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/review`;

  getForIssuesAndAnalysis(issueIds: number[], analysisId: number): Observable<Review[]> {
    if (issueIds.length === 0) {
      return of([]);
    }
    const requests = issueIds.map((issueId) => this.getForIssueAndAnalysis(issueId, analysisId));
    return forkJoin(requests).pipe(map((results) => results.flat()));
  }

  private getForIssueAndAnalysis(issueId: number, analysisId: number): Observable<Review[]> {
    const params = new HttpParams().set('issueId', issueId).set('analysisId', analysisId);
    return this.http
      .get<RawReview[]>(this.baseUrl, { params })
      .pipe(map((raws) => raws.map(toReview)));
  }
}
