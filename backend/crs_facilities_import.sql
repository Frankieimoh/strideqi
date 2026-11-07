-- ECEWS Bridge CQI: Cross River facility import (64 facilities)
-- Source: CRS_facility_list.xlsx. Cleaned copy: crs_facilities_cleaned.csv
-- Corrected LGA spellings to match the database and INEC: Akpabuyor -> Akpabuyo, Yakuur -> Yakurr.
-- Cross River (code CR) and its 18 LGAs must already exist; this script only adds facilities.
-- Safe to run more than once: facilities already present in the same LGA are skipped.
-- Cluster is kept in the CSV, not stored in the current schema.
-- Run from the backend folder with:
--   psql -U postgres -d "ecews-bridge-cqi" -f crs_facilities_import.sql
BEGIN;
CREATE TEMP TABLE crs_import (source_sn integer, cluster text, lga text, facility text) ON COMMIT DROP;
INSERT INTO crs_import(source_sn,cluster,lga,facility) VALUES
  (1,'Southern','Akamkpa','Akamkpa General Hospital'),
  (2,'Southern','Calabar South','Akani Esuk Health Centre'),
  (3,'Southern','Akpabuyo','Akpabuyo St Joseph Hospital'),
  (4,'Central','Biase','Akpet Central Cottage Hospital'),
  (5,'Southern','Calabar South','Anantigha Primary Health Centre'),
  (6,'Southern','Calabar South','Anderson Primary Health Centre'),
  (7,'Southern','Akamkpa','Aningeje Primary Health Centre'),
  (8,'Central','Biase','Aya Medical Centre'),
  (9,'Southern','Calabar Municipal','Bakor Medical centre'),
  (10,'Southern','Calabar Municipal','Calabar General Hospital'),
  (11,'Southern','Calabar South','Calabar South Family Health Centre'),
  (12,'Southern','Calabar Municipal','Calabar Women and Children Hospital'),
  (13,'Central','Biase','County Specialist Hospital'),
  (14,'Southern','Calabar South','Cross River University of Science and Technology (CRUTECH) Medical Centre'),
  (15,'Southern','Calabar Municipal','Diamond Hill Health Centre'),
  (16,'Southern','Calabar South','Dr Lawrence Henshaw Memorial Hospital'),
  (17,'Central','Abi','Eja Memorial Hospital'),
  (18,'Central','Obubra','Ekana Medical Centre'),
  (19,'Southern','Calabar Municipal','Ekorinim Health Centre'),
  (20,'Southern','Calabar South','Ekpo Abasi Primary Health Centre'),
  (21,'Southern','Bakassi','Ekpri Obutong Health Centre'),
  (22,'Southern','Calabar Municipal','Emmanuel Infirmiry'),
  (23,'Southern','Calabar South','Essierebom Primary Health Centre'),
  (24,'Southern','Calabar Municipal','Faith Foundation Clinic'),
  (25,'Southern','Calabar South','Goldie Clinic'),
  (26,'Southern','Calabar South','Henshaw Town Health Post'),
  (27,'Southern','Calabar Municipal','Hiltop Healthcare Foundation'),
  (28,'Central','Ikom','Holy Family Catholic Hospital'),
  (29,'Central','Abi','Igbo-Imabana Model Primary Health Centre'),
  (30,'Southern','Bakassi','Ikang Primary Health Centre'),
  (31,'Southern','Akpabuyo','Ikot Edem Odo Health Centre'),
  (32,'Southern','Odukpani','Ikot Effiong Otop Comprehensive Health Centre (UCTH Annex)'),
  (33,'Southern','Calabar Municipal','Ikot Ekpo Health Centre (Ward 10)'),
  (34,'Southern','Calabar Municipal','Ikot Enebong Health Post'),
  (35,'Southern','Calabar Municipal','Ishie Health Post'),
  (36,'Southern','Calabar Municipal','Kasuk Health Centre'),
  (37,'Central','Boki','Katchuan Irruan Model PHC'),
  (38,'Southern','Calabar South','Mambo Clinic'),
  (39,'Central','Ikom','Melrose Hospital'),
  (40,'Southern','Akamkpa','Mfamosing Primary Health Center'),
  (41,'Southern','Akamkpa','Mma Efa Health Centre'),
  (42,'Southern','Calabar South','Mount Zion Medical Centre'),
  (43,'Southern','Calabar Municipal','Nyahasang Health Centre'),
  (44,'Northern','Yala','Oba Comprehensive Health Centre'),
  (45,'Southern','Akamkpa','Oban Health Centre'),
  (46,'Northern','Obanliku','Obanliku General Hospital'),
  (47,'Central','Obubra','Obubra General Hospital'),
  (48,'Central','Obubra','Obubra Maternal and Child Health Clinic'),
  (49,'Northern','Obudu','Obudu Clinic'),
  (50,'Northern','Obudu','Obudu Urban1 Primary Health Centre'),
  (51,'Northern','Ogoja','Ogoja Catholic Maternity Hospital'),
  (52,'Northern','Ogoja','Ogoja General Hospital'),
  (53,'Northern','Ogoja','Ogoja Santa Maria Clinic'),
  (54,'Northern','Yala','Okpoma General Hospital'),
  (55,'Central','Boki','Okundi Comprehensive Health Centre'),
  (56,'Southern','Calabar South','Peace medical centre'),
  (57,'Southern','Calabar Municipal','Police Hospital'),
  (58,'Northern','Obudu','Sacred Heart Catholic Hospital'),
  (59,'Southern','Yakurr','Ugep General Hospital'),
  (60,'Southern','Odukpani','Ukpem General Hospital'),
  (61,'Southern','Calabar Municipal','University of Calabar Medical Centre'),
  (62,'Southern','Calabar Municipal','University of Calabar Teaching Hospital'),
  (63,'Northern','Yala','Wanihem Comprehensive Health Centre'),
  (64,'Northern','Yala','Yala Lutheran Hospital');

-- Stop before changing anything if the source or the database is not as expected.
DO $$
DECLARE unknown_lgas text;
BEGIN
  IF EXISTS (SELECT 1 FROM crs_import GROUP BY lower(lga), lower(facility) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate LGA/facility combinations in import source';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM states WHERE code = 'CR' AND lower(name) = lower('Cross River')) THEN
    RAISE EXCEPTION 'State Cross River with code CR not found';
  END IF;
  SELECT string_agg(DISTINCT src.lga, ', ') INTO unknown_lgas
  FROM crs_import src
  WHERE NOT EXISTS (
    SELECT 1 FROM lgas l JOIN states s ON s.id = l.state_id
    WHERE s.code = 'CR' AND lower(l.name) = lower(src.lga)
  );
  IF unknown_lgas IS NOT NULL THEN
    RAISE EXCEPTION 'LGAs not found in Cross River: %', unknown_lgas;
  END IF;
END $$;

INSERT INTO facilities(lga_id, name)
SELECT l.id, src.facility
FROM crs_import src
JOIN states s ON s.code = 'CR'
JOIN lgas l ON l.state_id = s.id AND lower(l.name) = lower(src.lga)
WHERE NOT EXISTS (
  SELECT 1 FROM facilities f WHERE f.lga_id = l.id AND lower(f.name) = lower(src.facility)
);

-- Confirm every source row now exists in the intended LGA.
DO $$
DECLARE missing_count integer;
BEGIN
  SELECT count(*) INTO missing_count
  FROM crs_import a
  JOIN states s ON s.code = 'CR'
  LEFT JOIN lgas l ON l.state_id = s.id AND lower(l.name) = lower(a.lga)
  LEFT JOIN facilities f ON f.lga_id = l.id AND lower(f.name) = lower(a.facility)
  WHERE f.id IS NULL;
  IF missing_count > 0 THEN
    RAISE EXCEPTION '% source facilities missing after import', missing_count;
  END IF;
END $$;

SELECT
  (SELECT count(*) FROM crs_import) AS source_facilities,
  (SELECT count(DISTINCT lower(lga)) FROM crs_import) AS source_lgas,
  (SELECT count(*) FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN states s ON s.id = l.state_id
   WHERE s.code = 'CR') AS total_cross_river_facilities;
COMMIT;
