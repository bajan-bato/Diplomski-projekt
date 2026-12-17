export interface RawPackage {
  packageId: string;
  title: string;
  description: string;
  url: string;
  publisher?: string | null;
}

export interface RawPagedResult<T> {
  packages: T[];
  totalPages: number;
}

export interface RawAnalysisWithReviews {
  analysis: RawAnalysis;
  analysisNumber: number;
  reviews: RawReview[];
}

export interface RawSuggestion {
  suggestionId: number;
  text: string;
  title: string;
  datetime: string;
  packageId: string;
  url?: string;
  doneCount?: number;
  notDoneCount?: number;
  undeterminedCount?: number;
}

export interface RawIssue {
  issueId: number;
  text: string;
  suggestionId: number;
}

export interface RawAnalysis {
  analysisId: number;
  datetime: string;
  idPrev: number | null;
  idNext: number | null;
}

export interface RawReview {
  status: number;
  issueId: number;
  analysisId: number;
  explanation?: string;
}
