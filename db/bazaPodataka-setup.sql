CREATE TABLE PACKAGE
(
  packageId VARCHAR(100) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  url VARCHAR(1000) NOT NULL,   -- link na stranicu skupa podataka: https://data.gov.hr/ckan/hr/dataset/{name}
  publisher TEXT,               -- izdavac skupa podataka (CKAN organization.title)
  PRIMARY KEY (packageId)
);

CREATE TABLE SUGGESTION
(
  suggestionId INT NOT NULL,
  text TEXT NOT NULL,
  title VARCHAR(255) NOT NULL,
  datetime TIMESTAMP NOT NULL,
  packageId VARCHAR(100) NOT NULL,
  url VARCHAR(1000),            -- link na stranicu prijedloga na portalu (npr. /suggestionsfix/215/Naslov)
  PRIMARY KEY (suggestionId),
  FOREIGN KEY (packageId) REFERENCES PACKAGE(packageId)
);

CREATE TABLE ISSUE
(
  issueId INT NOT NULL,
  text VARCHAR(255) NOT NULL,
  suggestionId INT NOT NULL,
  PRIMARY KEY (issueId),
  FOREIGN KEY (suggestionId) REFERENCES SUGGESTION(suggestionId)
);

CREATE TABLE RESOURCE
(
  resourceId VARCHAR(100) NOT NULL,
  format VARCHAR(50) NOT NULL,
  url VARCHAR(1000) NOT NULL,
  packageId VARCHAR(100) NOT NULL,
  name VARCHAR(500),            -- naziv resursa s CKAN-a (ili description ako naziva nema)
  PRIMARY KEY (resourceId),
  FOREIGN KEY (packageId) REFERENCES PACKAGE(packageId)
);

CREATE TABLE ANALYSIS
(
  analysisId INT NOT NULL,
  datetime TIMESTAMP NOT NULL,
  idPrev INT,
  idNext INT,
  PRIMARY KEY (analysisId),
  FOREIGN KEY (idPrev) REFERENCES ANALYSIS(analysisId),
  FOREIGN KEY (idNext) REFERENCES ANALYSIS(analysisId),
  UNIQUE (idPrev),
  UNIQUE (idNext)
);

CREATE TABLE REVIEW
(
  status INT NOT NULL CHECK (status in (0, 1, 2)),  -- 0 = problem i dalje postoji, 1 = rijeseno, 2 = ne moze se utvrditi
  issueId INT NOT NULL,
  analysisId INT NOT NULL,
  explanation TEXT,             -- [razlog] obrazlozenje (model) | Dokaz: konkretan dokaz iz podataka
  PRIMARY KEY (issueId, analysisId),
  FOREIGN KEY (issueId) REFERENCES ISSUE(issueId),
  FOREIGN KEY (analysisId) REFERENCES ANALYSIS(analysisId)
);

-- ===== Tablice AI pipelinea (ne mijenjaju postojece tablice) =====

-- Koji su suggestioni obradeni. Kljuc je hash sadrzaja (packageId + title + text),
-- jer se suggestionId na data.gov.hr moze ponovno iskoristiti.
CREATE TABLE PIPELINE_STATE
(
  contentHash VARCHAR(64) NOT NULL,
  suggestionId INT NOT NULL,
  processedAt TIMESTAMP NOT NULL,
  ignored INT NOT NULL CHECK (ignored in (0, 1)),  -- 1 = nevaljan / nespecifican suggestion
  ignoreReason TEXT,
  model VARCHAR(100) NOT NULL,
  PRIMARY KEY (contentHash)
);

-- Strojno provjerljivi detalji za svaki ISSUE (za agenta), ISSUE.text ostaje human readable.
CREATE TABLE ISSUE_CHECK
(
  issueId INT NOT NULL,
  category VARCHAR(50) NOT NULL,      -- data_content | structure | encoding | metadata | availability | feature_request
  specific INT NOT NULL CHECK (specific in (0, 1)),  -- 1 = ima konkretnu vrijednost/stupac/redak za provjeru
  checkInstruction TEXT NOT NULL,     -- sto tocno provjeriti i kada je problem rijesen
  targetResources TEXT,               -- JSON lista resourceId-jeva (prazno = svi tablicni resursi)
  PRIMARY KEY (issueId),
  FOREIGN KEY (issueId) REFERENCES ISSUE(issueId)
);

-- Stanje datoteka za dnevnu provjeru promjena (pipeline/watcher.py).
-- CKAN last_modified se mijenja i kad se ista datoteka ponovno uploada, a CKAN hash je
-- uglavnom prazan, pa se promjena prepoznaje po vlastitom sha256 sadrzaja.
CREATE TABLE RESOURCE_STATE
(
  resourceId VARCHAR(100) NOT NULL,
  fingerprint TEXT,                   -- CKAN last_modified/size/hash/url + HTTP ETag/Last-Modified/Content-Length
  contentHash VARCHAR(64),            -- sha256 sadrzaja datoteke (NULL ako preuzimanje nije uspjelo)
  checkedAt TIMESTAMP NOT NULL,       -- zadnja provjera
  changedAt TIMESTAMP,                -- zadnja stvarna promjena sadrzaja
  error TEXT,                         -- zadnja greska pri preuzimanju
  PRIMARY KEY (resourceId),
  FOREIGN KEY (resourceId) REFERENCES RESOURCE(resourceId)
);
