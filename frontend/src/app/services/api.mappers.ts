import { Package, PagedPackages } from '../models/package.model';
import { Suggestion } from '../models/suggestion.model';
import { Issue } from '../models/issue.model';
import { Analysis, AnalysisWithReviews } from '../models/analysis.model';
import { Review, ReviewStatus } from '../models/review.model';
import {
  RawAnalysis,
  RawAnalysisWithReviews,
  RawIssue,
  RawPackage,
  RawPagedResult,
  RawReview,
  RawSuggestion,
} from './api.dto';

export function toPackage(raw: RawPackage): Package {
  return {
    packageId: raw.packageId,
    title: raw.title,
    description: raw.description,
    url: raw.url,
    publisher: raw.publisher ?? null,
  };
}

export function toPagedPackages(raw: RawPagedResult<RawPackage>): PagedPackages {
  return {
    packages: raw.packages.map(toPackage),
    totalPages: raw.totalPages,
  };
}

export function toSuggestion(raw: RawSuggestion): Suggestion {
  return {
    suggestionId: raw.suggestionId,
    text: raw.text,
    title: raw.title,
    datetime: raw.datetime,
    packageId: raw.packageId,
    url: raw.url ?? '',
    doneCount: raw.doneCount ?? 0,
    notDoneCount: raw.notDoneCount ?? 0,
    undeterminedCount: raw.undeterminedCount ?? 0,
  };
}

export function toIssue(raw: RawIssue): Issue {
  return {
    issueId: raw.issueId,
    text: raw.text,
    suggestionId: raw.suggestionId,
  };
}

export function toAnalysis(raw: RawAnalysis): Analysis {
  return {
    analysisId: raw.analysisId,
    datetime: raw.datetime,
    idPrev: raw.idPrev,
    idNext: raw.idNext,
  };
}

export function toAnalysisWithReviews(raw: RawAnalysisWithReviews): AnalysisWithReviews {
  return {
    analysis: toAnalysis(raw.analysis),
    analysisNumber: raw.analysisNumber,
    reviews: raw.reviews.map(toReview),
  };
}

export function toReview(raw: RawReview): Review {
  return {
    status: raw.status as ReviewStatus,
    issueId: raw.issueId,
    analysisId: raw.analysisId,
    explanation: raw.explanation ?? '',
  };
}
