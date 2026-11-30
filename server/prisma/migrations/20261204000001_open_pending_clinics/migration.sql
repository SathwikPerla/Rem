-- No approval step any more: clinics waiting for a Rem check are simply open.
UPDATE "Clinic" SET "status" = 'ACTIVE' WHERE "status" = 'PENDING';
