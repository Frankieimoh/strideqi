-- ECEWS Bridge CQI: Akwa Ibom facility import
-- Run in psql with: \i 'C:/path/to/aks_facilities_import.sql'
-- Idempotent by state code, LGA name, and facility name within LGA.
-- Cluster is retained in the accompanying CSV, not stored in the current schema.
BEGIN;
CREATE TEMP TABLE aks_import (source_sn integer, cluster text, lga text, facility text) ON COMMIT DROP;
INSERT INTO aks_import(source_sn,cluster,lga,facility) VALUES
  ('1','Eket','Eastern Obolo','Iko Town Primary Health Centre'),
  ('2','Eket','Eket','Ikot Ebok Primary Health Centre (Operational Base)'),
  ('3','Eket','Eket','Immanuel General Hospital'),
  ('4','Eket','Onna','Base Abat Primary Health Centre'),
  ('5','Eket','Eket','Okon Eket Comprehensive Health Centre'),
  ('6','Eket','Urue Offong/Oruko','Base Urue Offong Primary Health Centre'),
  ('7','Eket','Esit Eket','Ekpene Obo Cottage Hospital'),
  ('8','Eket','Eket','Effoi Primary Health Centre'),
  ('9','Eket','Oruk Anam','Ekparakwa Health Centre'),
  ('10','Eket','Esit Eket','Idung Assan Health Centre'),
  ('11','Eket','Esit Eket','Uquo Primary Health Centre'),
  ('12','Uyo','Etinan','Ekpene Obom QIC Rehabilitation Hosp'),
  ('13','Uyo','Etinan','Etinan General Hospital'),
  ('14','Uyo','Etinan','Etinan Primary Health Centre'),
  ('15','Uyo','Etinan','Ikot Obio Inyang Primary Health Centre'),
  ('16','Eket','Ibeno','Ibeno Cottage Hospital'),
  ('17','Uyo','Okobo','Eweme Model Primary Health Centre'),
  ('18','Uyo','Oron','Eyo Abasi Health Post'),
  ('19','Eket','Ibeno','Mkpanak Primary Health Center'),
  ('20','Uyo','Udung Uko','Eyofin Primary Health Centre'),
  ('21','Uyo','Uyo','First Line Clinics and Surgery'),
  ('22','Uyo','Ibesikpo Asutan','Akpautong Mt. Camel Hospital'),
  ('23','Uyo','Ibesikpo Asutan','Nung Udoe Model Primary Health Centre'),
  ('24','Uyo','Ibesikpo Asutan','Nung Udoe Primary Health Centre'),
  ('25','Eket','Ikot Abasi','Base Ikot Abasi Primary Health Centre'),
  ('26','Uyo','Uruan','Ibiaku Isshiet Primary Health Centre'),
  ('27','Eket','Ikot Abasi','Ikot Abasi General Hospital'),
  ('28','Uyo','Uyo','Idoro Obio Health Centre'),
  ('29','Uyo','Oron','Idua Assang Health Post'),
  ('30','Uyo','Mbo','Ebughu Primary Health Center'),
  ('31','Uyo','Mbo','Enwang Primary Health Centre'),
  ('32','Uyo','Uyo','Ifa Atai Health Post'),
  ('33','Uyo','Mbo','Ibaka Primary Health Centre'),
  ('34','Uyo','Mbo','Uda Health Centre'),
  ('35','Eket','Mkpat Enin','Ikot Abia Cottage Hospital'),
  ('36','Uyo','Mbo','Uyenghe Primary Health Centre'),
  ('37','Eket','Oruk Anam','Ikot Akpan Essien Health Centre'),
  ('38','Eket','Mkpat Enin','Mkpat Enin Primary Health Centre'),
  ('39','Uyo','Nsit Atai','Nsit Atai Primary Health Centre'),
  ('40','Uyo','Nsit Atai','Ikot Edebe Health Centre'),
  ('41','Eket','Nsit Ibom','Afaha Offiong Primary Health Care Operational Base'),
  ('42','Eket','Nsit Ibom','Mbiokporo I Model Primary Health Centre'),
  ('43','Eket','Nsit Ubium','Akai Ubium Cottage Hospital'),
  ('44','Eket','Nsit Ubium','Ikot Ekpene Udo Cottage Hospital'),
  ('45','Uyo','Ibesikpo Asutan','Ikot Iko Primary Health Centre'),
  ('46','Uyo','Ibesikpo Asutan','Ikot Obio Edim Health Centre'),
  ('47','Eket','Nsit Ubium','Ikot Ekwere Model Primary Health Centre'),
  ('48','Eket','Nsit Ubium','Nsit Ubium Primary Health Centre'),
  ('49','Uyo','Uyo','Ikot Okubo Primary Health Centre'),
  ('50','Uyo','Uruan','Ikot Otoenyie Health Post'),
  ('51','Eket','Urue Offong/Oruko','Ikpe Oro Health Post'),
  ('52','Uyo','Okobo','Ima Abasi Maternity Home, Ekeya'),
  ('53','Uyo','Okobo','Okobo General Hospital'),
  ('54','Uyo','Okobo','Okopedi Primary Health Centre'),
  ('55','Eket','Ibeno','Iwuo Achang Health Post'),
  ('56','Uyo','Uyo','LifeCare Clinic'),
  ('57','Uyo','Uyo','Mbak Etoi Primary Health Centre'),
  ('58','Uyo','Okobo','Oti Oro Primary Health Centre'),
  ('59','Eket','Onna','General Hospital Awa'),
  ('60','Eket','Onna','Ikot Eko Ibon Cottage Hospital'),
  ('61','Uyo','Okobo','Mbokpu Oduobo Primary Health Centre'),
  ('62','Eket','Urue Offong/Oruko','Mbokpu-Eyoakan Health Centre'),
  ('63','Uyo','Oron','Esin Ufot Primary Health Centre'),
  ('64','Uyo','Oron','Oron Christ Victory Medical Centre'),
  ('65','Uyo','Uruan','Ndon Ebom Primary Health Center'),
  ('66','Uyo','Etinan','Ndon Utim Primary Health Centre'),
  ('67','Uyo','Oron','Oron General Hospital (Iquita)'),
  ('68','Uyo','Oron','Oron Operational Base Primary Health Centre'),
  ('69','Uyo','Oron','Priscon Clinic'),
  ('70','Eket','Oruk Anam','Ikot Ibritam Primary Health Centre Operational Base'),
  ('71','Uyo','Uruan','Nwaniba Primary Health Centre'),
  ('72','Eket','Urue Offong/Oruko','Oduonim Health Post'),
  ('73','Eket','Oruk Anam','Ikot Okoro General Hospital'),
  ('74','Uyo','Udung Uko','Eyo Okponung Primary Health Centre'),
  ('75','Uyo','Ukanafun','Ikot Akpa Nkuk Primary Health Centre'),
  ('76','Uyo','Uyo','Oku Model Health Centre Uyo'),
  ('77','Uyo','Uruan','Ekpene Ibia Primary Health Center'),
  ('78','Uyo','Uruan','Ibiaku-Uruan Primary Health Centre'),
  ('79','Uyo','Uruan','Idu-Uruan Primary Health Centre'),
  ('80','Uyo','Uruan','Ituk Mbang Methodist General Hospital'),
  ('81','Uyo','Uruan','Mbiaya Comprehensive Health Centre'),
  ('82','Uyo','Uruan','Use Primary Health Centre'),
  ('83','Eket','Urue Offong/Oruko','Oruko General Hospital'),
  ('84','Eket','Urue Offong/Oruko','Oruko Primary Health Centre'),
  ('85','Uyo','Uyo','Premier Medical Centre'),
  ('86','Eket','Urue Offong/Oruko','Oyoku Ibighi Health Centre'),
  ('87','Uyo','Uyo','Sheltered Specialist hospital'),
  ('88','Uyo','Oron','St Patricks Clinic'),
  ('89','Uyo','Uyo','Gateway Hospital'),
  ('90','Uyo','Uyo','Ubong Abasi Specialist Clinic'),
  ('91','Uyo','Uyo','Ikot Ayan Ikono Primary Health Centre'),
  ('92','Uyo','Uyo','Mbiabong Primary Health Centre'),
  ('93','Uyo','Uyo','Our Lady of Lourdes Infirmary'),
  ('94','Uyo','Uyo','St. Luke''s Hospital Anua'),
  ('95','Uyo','Uyo','University of Uyo Medical Centre'),
  ('96','Uyo','Oron','Uwem Foundation Specialist Hospital'),
  ('97','Uyo','Uyo','University Teaching Hospital'),
  ('98','Uyo','Uyo','Uyo Base Primary Health Centre'),
  ('99','Uyo','Uyo','Uyo Police Hospital'),
  ('100','Uyo','Uyo','Uyo St Athanasius Medical Centre'),
  ('101','Ikot Ekpene','Abak','Afaha Obong Primary Health Centre'),
  ('102','Ikot Ekpene','Abak','Ebom Primary Health Center'),
  ('103','Ikot Ekpene','Abak','Mercy Hospital'),
  ('104','Ikot Ekpene','Abak','Uduak Abasi Clinic'),
  ('105','Ikot Ekpene','Abak','Ukpom Abak General Hospital'),
  ('106','Ikot Ekpene','Essien Udim','Adiasim Health Centre'),
  ('107','Ikot Ekpene','Essien Udim','Afaha Ikot Ebak Primary Health Centre'),
  ('108','Ikot Ekpene','Essien Udim','Ekpenyong 1 Midim Atan Health Centre'),
  ('109','Ikot Ekpene','Essien Udim','Ikot Akpan Effia Health Centre'),
  ('110','Ikot Ekpene','Essien Udim','Ukana East Primary Health Centre'),
  ('111','Ikot Ekpene','Essien Udim','Ikot Ide Health Centre'),
  ('112','Ikot Ekpene','Essien Udim','Ikpe Annang General Hospital'),
  ('113','Ikot Ekpene','Essien Udim','Ikpe Annang Health Centre'),
  ('114','Ikot Ekpene','Essien Udim','St. Mary''s Hospital'),
  ('115','Ikot Ekpene','Essien Udim','Ukana Cottage Hospital'),
  ('116','Ikot Ekpene','Essien Udim','Ukana Iba St Joseph''s rehabilitation Center'),
  ('117','Ikot Ekpene','Etim Ekpo','Etim Ekpo General Hospital'),
  ('118','Ikot Ekpene','Etim Ekpo','Etim Ekpo Primary Health Centre'),
  ('119','Ikot Ekpene','Etim Ekpo','Ikot Ebo Health Centre'),
  ('120','Ikot Ekpene','Etim Ekpo','Utu Etim Ekpo Divine Love Hospital'),
  ('121','Ikot Ekpene','Ibiono','Ibiono Handmaids Hospital'),
  ('122','Ikot Ekpene','Ibiono','Ibiono Palmer Memorial Hospital'),
  ('123','Ikot Ekpene','Ibiono','Ikot Adaidem Primary Health Centre'),
  ('124','Ikot Ekpene','Ibiono','Ikot Idaha Primary Health Centre'),
  ('125','Ikot Ekpene','Ibiono','Ikpa Ikot Uneke Primary Health Centre'),
  ('126','Ikot Ekpene','Ibiono','Nsan Health Centre'),
  ('127','Ikot Ekpene','Ibiono','Ntan Ibiono Eduwem Clinic'),
  ('128','Ikot Ekpene','Ibiono','Use Abat St. Theresa''s Hospital'),
  ('129','Ikot Ekpene','Ika','Nto Etuk Udo Health Centre'),
  ('130','Ikot Ekpene','Ika','Urua Inyang Primary Health Centre'),
  ('131','Ikot Ekpene','Ikono','Ikono General Hospital'),
  ('132','Ikot Ekpene','Ikono','Ediene I Health Centre'),
  ('133','Ikot Ekpene','Ikono','Etip Ediene Primary Health Centre'),
  ('134','Ikot Ekpene','Ikono','Ibiaku Primary Health Centre (BASE)'),
  ('135','Ikot Ekpene','Ikono','Nung Ukim Health Centre'),
  ('136','Ikot Ekpene','Ikono','Ukpom-Ikono Primary Health Centre'),
  ('137','Ikot Ekpene','Ikot Ekpene','Abiakpo Ikot Essien Health Centre'),
  ('138','Ikot Ekpene','Ikot Ekpene','Confidence Maternity/Health care Services'),
  ('139','Ikot Ekpene','Ikot Ekpene','Demak Clinic'),
  ('140','Ikot Ekpene','Ikot Ekpene','Ememobong Maternity'),
  ('141','Ikot Ekpene','Ikot Ekpene','Evergreen Medical Centre'),
  ('142','Ikot Ekpene','Ikot Ekpene','Ikot Ekpene General Hospital'),
  ('143','Ikot Ekpene','Ikot Ekpene','Ikot Ekpene Infectious Disease Hospital'),
  ('144','Ikot Ekpene','Ikot Ekpene','Ikot Ekpene Primary Health Centre'),
  ('145','Ikot Ekpene','Ikot Ekpene','Ikot Otu Health Centre'),
  ('146','Ikot Ekpene','Ikot Ekpene','Ikot Udoe Health Centre'),
  ('147','Ikot Ekpene','Ini','Ikpe Ikot Nkon General Hospital'),
  ('148','Ikot Ekpene','Ini','Iwerre Health Centre'),
  ('149','Ikot Ekpene','Ini','Mbia Obong Ikot Udofia Primary Health Centre'),
  ('150','Ikot Ekpene','Ini','Odoro Ikpe Operational Base'),
  ('151','Ikot Ekpene','Ini','Usuk Ibakasi Primary Health Centre'),
  ('152','Ikot Ekpene','Itu','Ikot Andem Itam Primary Health Centre'),
  ('153','Ikot Ekpene','Itu','Mary Slessor General Hospital'),
  ('154','Ikot Ekpene','Itu','Mbak Atai Operational Base Primary Health Center'),
  ('155','Ikot Ekpene','Itu','Mbiabong Itam Health Center'),
  ('156','Ikot Ekpene','Itu','Ntak Inyang Model Primary Health Center'),
  ('157','Ikot Ekpene','Itu','West Itam Primary Health Center'),
  ('158','Ikot Ekpene','Itu','Ibom Specialist Hospital'),
  ('159','Ikot Ekpene','Obot Akara','Ikot Utu Model Primary Health Centre'),
  ('160','Ikot Ekpene','Obot Akara','Obot Akara Primary Health Centre'),
  ('161','Ikot Ekpene','Obot Akara','Nto Edino Comprehensive Health Centre'),
  ('162','Ikot Ekpene','Obot Akara','Nto Edino Primary Health Centre');

-- Prevent ambiguous case-insensitive names in source.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM aks_import GROUP BY lower(lga),lower(facility) HAVING count(*)>1) THEN
   RAISE EXCEPTION 'Duplicate LGA/facility combinations in import source';
 END IF;
 IF EXISTS (SELECT 1 FROM states WHERE code='AK' AND lower(name) <> lower('Akwa Ibom')) THEN
   RAISE EXCEPTION 'State code AK belongs to a different state';
 END IF;
 IF EXISTS (SELECT 1 FROM states WHERE lower(name)=lower('Akwa Ibom') AND code <> 'AK') THEN
   RAISE EXCEPTION 'Akwa Ibom exists with a different code; reconcile manually';
 END IF;
END $$;
INSERT INTO states(code,name)
SELECT 'AK','Akwa Ibom' WHERE NOT EXISTS
(SELECT 1 FROM states WHERE code='AK' OR lower(name)=lower('Akwa Ibom'));

INSERT INTO lgas(state_id,name)
SELECT s.id, src.lga
FROM (SELECT DISTINCT lga FROM aks_import) src
JOIN states s ON s.code='AK'
WHERE NOT EXISTS (SELECT 1 FROM lgas l WHERE l.state_id=s.id AND lower(l.name)=lower(src.lga));

INSERT INTO facilities(lga_id,name)
SELECT l.id, src.facility
FROM aks_import src
JOIN states s ON s.code='AK'
JOIN lgas l ON l.state_id=s.id AND lower(l.name)=lower(src.lga)
WHERE NOT EXISTS (
 SELECT 1 FROM facilities f WHERE f.lga_id=l.id AND lower(f.name)=lower(src.facility)
);

-- Verify all source rows match a facility in the intended LGA.
DO $$ DECLARE missing_count integer; BEGIN
 SELECT count(*) INTO missing_count
 FROM aks_import a
 LEFT JOIN states s ON s.code='AK'
 LEFT JOIN lgas l ON l.state_id=s.id AND lower(l.name)=lower(a.lga)
 LEFT JOIN facilities f ON f.lga_id=l.id AND lower(f.name)=lower(a.facility)
 WHERE f.id IS NULL;
 IF missing_count > 0 THEN RAISE EXCEPTION '% source facilities missing after import',missing_count; END IF;
END $$;
SELECT (SELECT count(*) FROM aks_import) AS source_facilities,
 (SELECT count(DISTINCT lower(lga)) FROM aks_import) AS source_lgas,
 (SELECT count(*) FROM facilities f JOIN lgas l ON l.id=f.lga_id JOIN states s ON s.id=l.state_id WHERE s.code='AK') AS total_akwa_ibom_facilities;
COMMIT;
