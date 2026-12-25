-- One sampling, one file (#219). A file name is imported once, and a sampling
-- (site + date) comes from exactly one import; the database enforces both, so
-- two parallel uploads cannot slip past the checks in the upload service.
-- Measured before adding them (2026-11-30): no duplicate names among the
-- imports and no duplicate (siteId, catchDate) pair among the samplings.
CREATE UNIQUE INDEX "Imports_fileName_key" ON "Imports"("fileName");
CREATE UNIQUE INDEX "samplings_siteId_catchDate_key" ON "samplings"("siteId", "catchDate");
