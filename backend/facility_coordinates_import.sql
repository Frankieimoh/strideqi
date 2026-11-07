-- ECEWS Bridge CQI: facility coordinates import (153 facilities)
-- Source: ECEWS_BRIDGE_CQI_Facility_Coordinates_Import_Ready.xlsx, sheet "BRIDGE Import".
-- Only rows marked "Approved by user - import eligible" are included. The 16
-- facilities held for shared coordinates and the 57 pending ones are left blank.
-- All locations are GRID3 provisional (user-confirmed match, not field-verified).
-- NHFR codes are imported where present, except one code shared by three Uyo
-- facilities (Idoro Obio Health Centre, Premier Medical Centre, University Teaching Hospital), which is left blank for checking.
-- LGA spellings follow the database: Akpabuyor -> Akpabuyo, Yakuur -> Yakurr.
-- Requires migration 010_facility_coordinates.sql.
-- Safe to run more than once. Never overwrites a location marked 'Field verified'.
-- Run from the backend folder with:
--   psql -U postgres -d "ecews-bridge-cqi" -f facility_coordinates_import.sql
BEGIN;
CREATE TEMP TABLE coord_import (
  source_sn integer, state text, lga text, facility text,
  latitude numeric(9,6), longitude numeric(9,6), nhfr_code text
) ON COMMIT DROP;
INSERT INTO coord_import VALUES
  (28,'Akwa Ibom','Uyo','Idoro Obio Health Centre',5.025600,7.866740,NULL),
  (37,'Akwa Ibom','Oruk Anam','Ikot Akpan Essien Health Centre',4.735679,7.626101,'03/26/1/1/1/0003'),
  (42,'Akwa Ibom','Nsit Ibom','Mbiokporo I Model Primary Health Centre',4.981943,7.877349,'03/20/1/1/1/0013'),
  (45,'Akwa Ibom','Ibesikpo Asutan','Ikot Iko Primary Health Centre',4.979180,7.908180,'03/09/1/1/1/0005'),
  (46,'Akwa Ibom','Ibesikpo Asutan','Ikot Obio Edim Health Centre',4.910450,7.993470,'03/09/1/1/1/0008'),
  (47,'Akwa Ibom','Nsit Ubium','Ikot Ekwere Model Primary Health Centre',4.779386,7.976006,'03/21/1/1/1/0005'),
  (48,'Akwa Ibom','Nsit Ubium','Nsit Ubium Primary Health Centre',4.728234,7.991462,'03/21/1/1/1/0017'),
  (49,'Akwa Ibom','Uyo','Ikot Okubo Primary Health Centre',5.019897,7.886292,'03/31/1/1/1/0022'),
  (50,'Akwa Ibom','Uruan','Ikot Otoenyie Health Post',4.986742,8.037692,'03/29/1/1/1/0011'),
  (52,'Akwa Ibom','Okobo','Ima Abasi Maternity Home, Ekeya',4.826950,8.112230,'03/23/1/2/2/0002'),
  (53,'Akwa Ibom','Okobo','Okobo General Hospital',4.828550,8.109830,'03/23/1/1/1/0013'),
  (55,'Akwa Ibom','Ibeno','Iwuo Achang Health Post',4.571690,7.966780,'03/08/1/1/1/0008'),
  (57,'Akwa Ibom','Uyo','Mbak Etoi Primary Health Centre',4.999450,7.998880,'03/31/1/1/1/0023'),
  (58,'Akwa Ibom','Okobo','Oti Oro Primary Health Centre',4.823790,8.156400,'03/23/1/1/1/0018'),
  (59,'Akwa Ibom','Onna','General Hospital Awa',4.655970,7.837070,'03/24/1/2/1/0001'),
  (61,'Akwa Ibom','Okobo','Mbokpu Oduobo Primary Health Centre',4.761740,8.074480,NULL),
  (62,'Akwa Ibom','Urue Offong/Oruko','Mbokpu-Eyoakan Health Centre',4.724060,8.138360,'03/30/1/1/1/0001'),
  (64,'Akwa Ibom','Oron','Oron Christ Victory Medical Centre',4.801330,8.234770,NULL),
  (65,'Akwa Ibom','Uruan','Ndon Ebom Primary Health Center',4.904320,8.058890,'03/29/1/1/1/0013'),
  (69,'Akwa Ibom','Oron','Priscon Clinic',4.798440,8.215880,'03/31/1/1/2/0012'),
  (70,'Akwa Ibom','Oruk Anam','Ikot Ibritam Primary Health Centre Operational Base',4.810359,7.613810,'03/26/1/1/1/0007'),
  (71,'Akwa Ibom','Uruan','Nwaniba Primary Health Centre',5.046340,8.039110,'03/29/1/1/1/0014'),
  (72,'Akwa Ibom','Urue Offong/Oruko','Oduonim Health Post',4.701954,8.183283,'03/30/1/1/1/0010'),
  (73,'Akwa Ibom','Oruk Anam','Ikot Okoro General Hospital',4.908875,7.707275,NULL),
  (74,'Akwa Ibom','Udung Uko','Eyo Okponung Primary Health Centre',4.765800,8.240450,NULL),
  (75,'Akwa Ibom','Ukanafun','Ikot Akpa Nkuk Primary Health Centre',4.875530,7.561780,'03/28/1/1/1/0014'),
  (76,'Akwa Ibom','Uyo','Oku Model Health Centre Uyo',5.044074,7.917126,'03/31/1/1/1/0021'),
  (77,'Akwa Ibom','Uruan','Ekpene Ibia Primary Health Center',4.983050,8.024340,'03/29/1/1/1/0003'),
  (80,'Akwa Ibom','Uruan','Ituk Mbang Methodist General Hospital',4.919140,8.037920,NULL),
  (81,'Akwa Ibom','Uruan','Mbiaya Comprehensive Health Centre',5.098560,7.994230,'03/29/1/2/1/0002'),
  (82,'Akwa Ibom','Uruan','Use Primary Health Centre',5.022600,8.017030,'03/29/1/1/1/0009'),
  (85,'Akwa Ibom','Uyo','Premier Medical Centre',5.023565,7.954915,NULL),
  (86,'Akwa Ibom','Urue Offong/Oruko','Oyoku Ibighi Health Centre',4.782980,8.198570,'03/30/1/1/1/0023'),
  (87,'Akwa Ibom','Uyo','Sheltered Specialist hospital',5.014099,7.920471,'03/31/1/2/2/0047'),
  (88,'Akwa Ibom','Oron','St Patricks Clinic',4.802690,8.226340,'03/25/1/1/1/0023'),
  (89,'Akwa Ibom','Uyo','Gateway Hospital',5.030273,7.920471,NULL),
  (90,'Akwa Ibom','Uyo','Ubong Abasi Specialist Clinic',5.025790,7.913460,NULL),
  (91,'Akwa Ibom','Uyo','Ikot Ayan Ikono Primary Health Centre',4.992920,7.833496,'03/31/1/1/1/0017'),
  (92,'Akwa Ibom','Uyo','Mbiabong Primary Health Centre',4.994840,7.956140,NULL),
  (93,'Akwa Ibom','Uyo','Our Lady of Lourdes Infirmary',5.039570,7.923900,NULL),
  (94,'Akwa Ibom','Uyo','St. Luke''s Hospital Anua',5.030273,7.958679,'03/31/1/2/1/0004'),
  (95,'Akwa Ibom','Uyo','University of Uyo Medical Centre',5.038513,7.926331,'03/31/1/2/1/0006'),
  (96,'Akwa Ibom','Oron','Uwem Foundation Specialist Hospital',4.810850,8.231720,'03/25/1/2/2/0006'),
  (97,'Akwa Ibom','Uyo','University Teaching Hospital',5.011415,7.861685,NULL),
  (98,'Akwa Ibom','Uyo','Uyo Base Primary Health Centre',5.041200,7.935510,'03/31/1/1/1/0026'),
  (100,'Akwa Ibom','Uyo','Uyo St Athanasius Medical Centre',5.024109,7.913879,'03/31/1/2/2/0046'),
  (101,'Akwa Ibom','Abak','Afaha Obong Primary Health Centre',5.030422,7.748976,'03/01/1/1/1/0003'),
  (102,'Akwa Ibom','Abak','Ebom Primary Health Center',4.985767,7.795373,'03/01/1/1/1/0019'),
  (103,'Akwa Ibom','Abak','Mercy Hospital',4.986442,7.791789,NULL),
  (104,'Akwa Ibom','Abak','Uduak Abasi Clinic',4.986226,7.785616,NULL),
  (105,'Akwa Ibom','Abak','Ukpom Abak General Hospital',5.012550,7.810820,NULL),
  (106,'Akwa Ibom','Essien Udim','Adiasim Health Centre',5.074770,7.699980,'03/05/1/1/1/0001'),
  (107,'Akwa Ibom','Essien Udim','Afaha Ikot Ebak Primary Health Centre',5.129990,7.668960,'03/05/1/1/1/0002'),
  (108,'Akwa Ibom','Essien Udim','Ekpenyong 1 Midim Atan Health Centre',5.069476,7.686015,'03/05/1/1/1/0005'),
  (109,'Akwa Ibom','Essien Udim','Ikot Akpan Effia Health Centre',5.085090,7.757270,'03/05/1/1/1/0007'),
  (110,'Akwa Ibom','Essien Udim','Ukana East Primary Health Centre',5.099025,7.725989,NULL),
  (111,'Akwa Ibom','Essien Udim','Ikot Ide Health Centre',5.122831,7.589439,NULL),
  (112,'Akwa Ibom','Essien Udim','Ikpe Annang General Hospital',5.119260,7.772020,NULL),
  (113,'Akwa Ibom','Essien Udim','Ikpe Annang Health Centre',5.103882,7.762329,'03/05/1/1/1/0009'),
  (114,'Akwa Ibom','Essien Udim','St. Mary''s Hospital',5.128730,7.627260,NULL),
  (115,'Akwa Ibom','Essien Udim','Ukana Cottage Hospital',5.136320,7.714740,NULL),
  (116,'Akwa Ibom','Essien Udim','Ukana Iba St Joseph''s rehabilitation Center',5.099780,7.723830,'03/05/1/2/2/0020'),
  (119,'Akwa Ibom','Etim Ekpo','Ikot Ebo Health Centre',5.033530,7.605620,'03/06/1/1/1/0008'),
  (120,'Akwa Ibom','Etim Ekpo','Utu Etim Ekpo Divine Love Hospital',5.006296,7.602001,'03/06/1/2/2/0002'),
  (129,'Akwa Ibom','Ika','Nto Etuk Udo Health Centre',4.997600,7.498673,'03/11/1/1/1/0011'),
  (130,'Akwa Ibom','Ika','Urua Inyang Primary Health Centre',5.023054,7.540851,NULL),
  (131,'Akwa Ibom','Ikono','Ikono General Hospital',5.282440,7.712960,NULL),
  (132,'Akwa Ibom','Ikono','Ediene I Health Centre',5.169169,7.800825,'03/12/1/1/1/0005'),
  (133,'Akwa Ibom','Ikono','Etip Ediene Primary Health Centre',5.195920,7.798510,'03/12/1/1/1/0006'),
  (134,'Akwa Ibom','Ikono','Ibiaku Primary Health Centre (BASE)',5.054000,7.833240,'03/12/1/1/1/0020'),
  (135,'Akwa Ibom','Ikono','Nung Ukim Health Centre',5.281563,7.746144,'03/12/1/1/1/0019'),
  (136,'Akwa Ibom','Ikono','Ukpom-Ikono Primary Health Centre',5.219500,7.762040,'03/12/1/1/1/0025'),
  (137,'Akwa Ibom','Ikot Ekpene','Abiakpo Ikot Essien Health Centre',5.189514,7.723511,'03/14/1/1/1/0003'),
  (138,'Akwa Ibom','Ikot Ekpene','Confidence Maternity/Health care Services',5.202630,7.717180,'03/14/1/1/1/0007'),
  (139,'Akwa Ibom','Ikot Ekpene','Demak Clinic',5.179509,7.700595,NULL),
  (140,'Akwa Ibom','Ikot Ekpene','Ememobong Maternity',5.187683,7.711731,'03/14/1/2/2/0005'),
  (141,'Akwa Ibom','Ikot Ekpene','Evergreen Medical Centre',5.189780,7.709450,NULL),
  (143,'Akwa Ibom','Ikot Ekpene','Ikot Ekpene Infectious Disease Hospital',5.167190,7.726230,'03/14/1/2/1/0004'),
  (145,'Akwa Ibom','Ikot Ekpene','Ikot Otu Health Centre',5.211637,7.718137,'03/14/1/1/1/0011'),
  (146,'Akwa Ibom','Ikot Ekpene','Ikot Udoe Health Centre',5.204895,7.685486,'03/14/1/1/1/0012'),
  (147,'Akwa Ibom','Ini','Ikpe Ikot Nkon General Hospital',5.395475,7.772862,NULL),
  (148,'Akwa Ibom','Ini','Iwerre Health Centre',5.401430,7.834250,'03/15/1/1/1/0011'),
  (149,'Akwa Ibom','Ini','Mbia Obong Ikot Udofia Primary Health Centre',5.334473,7.696289,'03/15/1/1/1/0014'),
  (150,'Akwa Ibom','Ini','Odoro Ikpe Operational Base',5.358072,7.756972,'03/15/1/1/1/0021'),
  (151,'Akwa Ibom','Ini','Usuk Ibakasi Primary Health Centre',5.327190,7.730927,'03/15/1/1/1/0023'),
  (152,'Akwa Ibom','Itu','Ikot Andem Itam Primary Health Centre',5.145700,7.954210,'03/16/1/1/1/0005'),
  (153,'Akwa Ibom','Itu','Mary Slessor General Hospital',5.205315,8.000272,NULL),
  (154,'Akwa Ibom','Itu','Mbak Atai Operational Base Primary Health Center',5.173578,7.999913,'03/16/1/1/1/0007'),
  (155,'Akwa Ibom','Itu','Mbiabong Itam Health Center',5.061680,7.885240,'03/16/1/1/1/0008'),
  (156,'Akwa Ibom','Itu','Ntak Inyang Model Primary Health Center',5.070860,7.921270,'03/16/1/1/1/0013'),
  (157,'Akwa Ibom','Itu','West Itam Primary Health Center',5.049930,7.902460,NULL),
  (158,'Akwa Ibom','Itu','Ibom Specialist Hospital',5.035030,7.920390,'03/16/1/2/2/0005'),
  (159,'Akwa Ibom','Obot Akara','Ikot Utu Model Primary Health Centre',5.259673,7.633027,'03/22/1/1/1/0010'),
  (160,'Akwa Ibom','Obot Akara','Obot Akara Primary Health Centre',5.282987,7.651923,NULL),
  (161,'Akwa Ibom','Obot Akara','Nto Edino Comprehensive Health Centre',5.253790,7.575800,'03/22/1/2/1/0001'),
  (162,'Akwa Ibom','Obot Akara','Nto Edino Primary Health Centre',5.252502,7.598511,NULL),
  (1,'Cross River','Akamkpa','Akamkpa General Hospital',5.326893,8.344268,NULL),
  (2,'Cross River','Calabar South','Akani Esuk Health Centre',4.928533,8.312780,'09/09/1/2/1/0001'),
  (4,'Cross River','Biase','Akpet Central Cottage Hospital',5.618750,8.095839,NULL),
  (5,'Cross River','Calabar South','Anantigha Primary Health Centre',4.918060,8.319782,'09/09/1/1/1/0001'),
  (6,'Cross River','Calabar South','Anderson Primary Health Centre',4.957665,8.312252,'09/09/1/1/1/0002'),
  (7,'Cross River','Akamkpa','Aningeje Primary Health Centre',5.539540,8.783970,'09/02/1/1/1/0112'),
  (8,'Cross River','Biase','Aya Medical Centre',5.616695,8.099115,'09/06/1/1/2/0003'),
  (9,'Cross River','Calabar Municipal','Bakor Medical centre',5.027282,8.333600,'09/08/1/1/1/0017'),
  (11,'Cross River','Calabar South','Calabar South Family Health Centre',4.919330,8.327940,'09/09/1/1/1/0094'),
  (12,'Cross River','Calabar Municipal','Calabar Women and Children Hospital',5.034160,8.347218,NULL),
  (13,'Cross River','Biase','County Specialist Hospital',5.504475,8.156127,'09/06/1/1/1/0067'),
  (14,'Cross River','Calabar South','Cross River University of Science and Technology (CRUTECH) Medical Centre',4.926375,8.332400,NULL),
  (15,'Cross River','Calabar Municipal','Diamond Hill Health Centre',4.983023,8.329147,'09/08/1/1/1/0034'),
  (16,'Cross River','Calabar South','Dr Lawrence Henshaw Memorial Hospital',4.948985,8.317610,'09/09/1/1/1/0092'),
  (17,'Cross River','Abi','Eja Memorial Hospital',5.893220,8.022840,NULL),
  (18,'Cross River','Obubra','Ekana Medical Centre',6.058103,8.343047,'09/13/1/1/1/0012'),
  (19,'Cross River','Calabar Municipal','Ekorinim Health Centre',4.997583,8.322035,'09/08/1/1/1/0044'),
  (20,'Cross River','Calabar South','Ekpo Abasi Primary Health Centre',4.944653,8.326257,'09/09/1/1/1/0050'),
  (21,'Cross River','Bakassi','Ekpri Obutong Health Centre',4.830340,8.517653,'09/04/1/1/1/0011'),
  (22,'Cross River','Calabar Municipal','Emmanuel Infirmiry',5.034570,8.350748,'09/08/1/1/1/0083'),
  (23,'Cross River','Calabar South','Essierebom Primary Health Centre',4.938904,8.310486,NULL),
  (25,'Cross River','Calabar South','Goldie Clinic',4.951056,8.340119,NULL),
  (26,'Cross River','Calabar South','Henshaw Town Health Post',4.952160,8.316660,'09/09/1/1/1/0033'),
  (28,'Cross River','Ikom','Holy Family Catholic Hospital',5.955850,8.714628,NULL),
  (29,'Cross River','Abi','Igbo-Imabana Model Primary Health Centre',5.939877,8.148242,NULL),
  (30,'Cross River','Bakassi','Ikang Primary Health Centre',4.795898,8.525085,'09/04/1/1/1/0033'),
  (32,'Cross River','Odukpani','Ikot Effiong Otop Comprehensive Health Centre (UCTH Annex)',5.171948,8.178741,'09/15/1/1/1/0036'),
  (33,'Cross River','Calabar Municipal','Ikot Ekpo Health Centre (Ward 10)',5.078837,8.346180,'09/08/1/1/1/0077'),
  (34,'Cross River','Calabar Municipal','Ikot Enebong Health Post',5.052675,8.361130,'09/08/1/1/1/0060'),
  (35,'Cross River','Calabar Municipal','Ishie Health Post',5.000757,8.336657,NULL),
  (36,'Cross River','Calabar Municipal','Kasuk Health Centre',5.002620,8.339902,'09/08/1/1/1/0086'),
  (37,'Cross River','Boki','Katchuan Irruan Model PHC',6.491390,8.917920,'09/07/1/1/1/0058'),
  (38,'Cross River','Calabar South','Mambo Clinic',4.955910,8.325260,'09/09/1/1/2/0015'),
  (39,'Cross River','Ikom','Melrose Hospital',5.960080,8.732210,'09/11/1/1/2/0009'),
  (40,'Cross River','Akamkpa','Mfamosing Primary Health Center',5.658260,8.839270,'09/02/1/1/1/0092'),
  (41,'Cross River','Akamkpa','Mma Efa Health Centre',5.311709,8.350245,'09/02/1/1/1/0072'),
  (42,'Cross River','Calabar South','Mount Zion Medical Centre',4.935025,8.326903,'09/09/1/1/1/0039'),
  (43,'Cross River','Calabar Municipal','Nyahasang Health Centre',5.007368,8.347433,'09/08/1/1/1/0094'),
  (44,'Cross River','Yala','Oba Comprehensive Health Centre',6.594675,8.634932,'09/18/1/1/1/0077'),
  (45,'Cross River','Akamkpa','Oban Health Centre',5.314087,8.580078,'09/02/1/1/1/0052'),
  (46,'Cross River','Obanliku','Obanliku General Hospital',6.567078,9.172729,NULL),
  (47,'Cross River','Obubra','Obubra General Hospital',6.074388,8.333682,NULL),
  (48,'Cross River','Obubra','Obubra Maternal and Child Health Clinic',6.076306,8.332409,NULL),
  (49,'Cross River','Obudu','Obudu Clinic',6.655762,9.163285,NULL),
  (50,'Cross River','Obudu','Obudu Urban1 Primary Health Centre',6.593630,9.121257,'09/14/1/1/1/0090'),
  (51,'Cross River','Ogoja','Ogoja Catholic Maternity Hospital',6.664852,8.826802,'09/16/1/1/1/0056'),
  (52,'Cross River','Ogoja','Ogoja General Hospital',6.652171,8.793886,NULL),
  (53,'Cross River','Ogoja','Ogoja Santa Maria Clinic',6.615190,8.786325,'09/05/1/1/1/0089'),
  (54,'Cross River','Yala','Okpoma General Hospital',6.614998,8.670261,NULL),
  (55,'Cross River','Boki','Okundi Comprehensive Health Centre',6.435578,8.796252,'09/07/1/1/1/0085'),
  (56,'Cross River','Calabar South','Peace medical centre',4.956770,8.316140,'09/09/1/1/2/0023'),
  (58,'Cross River','Obudu','Sacred Heart Catholic Hospital',6.673752,9.170273,'09/14/1/1/1/0001'),
  (60,'Cross River','Odukpani','Ukpem General Hospital',5.179334,8.308667,NULL),
  (61,'Cross River','Calabar Municipal','University of Calabar Medical Centre',4.952310,8.339750,'09/08/1/1/1/0113'),
  (62,'Cross River','Calabar Municipal','University of Calabar Teaching Hospital',4.954057,8.349908,NULL),
  (63,'Cross River','Yala','Wanihem Comprehensive Health Centre',6.710876,8.455078,'09/18/1/1/1/0133'),
  (64,'Cross River','Yala','Yala Lutheran Hospital',6.468517,8.496972,NULL);

-- Every row must match exactly one existing facility, or nothing changes.
DO $$
DECLARE unmatched text; ambiguous text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'facilities' AND column_name = 'latitude'
  ) THEN
    RAISE EXCEPTION 'Run migration 010_facility_coordinates.sql first (npm run migrate)';
  END IF;

  SELECT string_agg(c.state || ' / ' || c.lga || ' / ' || c.facility, '; ') INTO unmatched
  FROM coord_import c
  WHERE NOT EXISTS (
    SELECT 1 FROM facilities f
    JOIN lgas l ON l.id = f.lga_id
    JOIN states s ON s.id = l.state_id
    WHERE lower(s.name) = lower(c.state) AND lower(l.name) = lower(c.lga)
      AND lower(f.name) = lower(c.facility)
  );
  IF unmatched IS NOT NULL THEN
    RAISE EXCEPTION 'Facilities not found: %', unmatched;
  END IF;

  SELECT string_agg(c.facility, '; ') INTO ambiguous
  FROM coord_import c
  WHERE (
    SELECT count(*) FROM facilities f
    JOIN lgas l ON l.id = f.lga_id
    JOIN states s ON s.id = l.state_id
    WHERE lower(s.name) = lower(c.state) AND lower(l.name) = lower(c.lga)
      AND lower(f.name) = lower(c.facility)
  ) > 1;
  IF ambiguous IS NOT NULL THEN
    RAISE EXCEPTION 'More than one facility matches: %', ambiguous;
  END IF;
END $$;

UPDATE facilities f
SET latitude = c.latitude,
    longitude = c.longitude,
    coordinate_source = 'GRID3 provisional',
    nhfr_code = coalesce(c.nhfr_code, f.nhfr_code)
FROM coord_import c, lgas l, states s
WHERE l.id = f.lga_id AND s.id = l.state_id
  AND lower(s.name) = lower(c.state) AND lower(l.name) = lower(c.lga)
  AND lower(f.name) = lower(c.facility)
  AND f.coordinate_source IS DISTINCT FROM 'Field verified';

SELECT s.name AS state,
       count(*) AS facilities,
       count(f.latitude) AS with_coordinates,
       count(f.nhfr_code) AS with_nhfr_code
FROM facilities f
JOIN lgas l ON l.id = f.lga_id
JOIN states s ON s.id = l.state_id
GROUP BY s.name
ORDER BY s.name;
COMMIT;
