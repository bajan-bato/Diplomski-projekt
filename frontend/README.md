# Frontend

## Setup

```bash
cd frontend
npm install
```

## Configuring the backend base URL

- `src/environments/environment.development.ts` — used by `ng serve`
  (defaults to `https://localhost:7275/api`). Use the https URL: calling
  the http URL makes the backend redirect to https, and browsers block
  that cross-origin redirect under CORS. Run the backend with the
  `https` launch profile so it listens on `https://localhost:7275`.

- `src/environments/environment.ts` — production build (`ng
build`)

## Running

```bash
npm start        # ng serve, http://localhost:4200
npm run build    # production build into dist/frontend
```

Run the backend separately, it listens
on `http://localhost:5201` (or `https://localhost:7275`)

## Endpoints and what they return

The frontend uses these backend endpoints:

GET /api/package?pageNumber={n}

returns `{ packages: Package[], totalPages: number }` (10 packages per page)
Package:
packageId
title
description
url
publisher (nullable)

GET /api/package/search?searchTerm={term}&searchTarget={title|publisher}&pageNumber={n}

Fuzzy search over package title/publisher; `searchTarget` is optional
(omitted = best match of title and publisher). Same paged result as above.

GET /api/package/{packageId}

returns Package
same fields as above

GET /api/suggestion/{id}

returns Suggestion
Suggestion:
suggestionId
text
title
datetime
packageId
url
doneCount
notDoneCount
undeterminedCount

GET /api/suggestion/package/{packageId}

returns Suggestion[] for one package

GET /api/issue?suggestionId={id}

returns Issue[]
Issue:
issueId
text
suggestionId

GET /api/analysis/by-suggestion?suggestionId={id}

returns the latest analysis relevant to the suggestion (one that has a
review for one of its issues) as `{ analysis, analysisNumber, reviews }`,
or 404 when none exists.

GET /api/analysis/by-suggestion?suggestionId={id}&analysisId={id}

returns that specific analysis if it is relevant to the suggestion,
otherwise 404.

GET /api/analysis/by-date?suggestionId={id}&date={YYYY-MM-DD}

returns the latest relevant analysis on or before the given day,
in the same `{ analysis, analysisNumber, reviews }` shape, or 404.

Analysis:
analysisId
datetime
idPrev
idNext

Review (inside `reviews`):
status
issueId
analysisId
explanation

## URL state

- Packages page: `?q={searchTerm}&target={title|publisher}&page={n}`
  (params omitted when empty / page 1). Refresh restores the search.
  Searching runs on the "Traži" button / Enter (target pills only select
  the target); submitting an empty term returns to the plain paged list.
  Package cards show the publisher (packageId if none) and a suggestion
  count chip loaded via `GET /api/Suggestion/package/{packageId}`.
- Suggestion detail: `?date={YYYY-MM-DD}`. On refresh the analysis for
  that date is loaded via `by-date`; using the prev/next arrows removes
  the param (and clears the date input) and loads via `by-suggestion`.

Note: `ReviewService`, `AnalysisService.getAll()/getById()`,
`PackageService.getAll()` and `SuggestionService.getAll()` are kept
unused for now; the pages use the endpoints above.
