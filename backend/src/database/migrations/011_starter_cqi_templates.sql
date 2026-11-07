-- 011: Starter CQI templates, drafted by the development team for ECEWS review.
-- Inserted as UNPUBLISHED drafts: focal persons see them only after the Super
-- Administrator reviews and publishes them on the Templates page.
-- Safe to run more than once: a template with the same title is left alone.

BEGIN;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'Viral load suppression', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'Viral load suppression')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where too few clients on ART have a suppressed viral load.", "suggested_title": "Improve viral load suppression among clients on ART", "problem_prompt": "What share of clients on ART with a viral load result last quarter were suppressed (below 1,000 copies/mL)? Which groups are most affected, for example adolescents or clients on ART for less than 12 months? Since when?", "objectives": [{"key": "o1", "statement": "Increase the proportion of clients on ART with a suppressed viral load (below 1,000 copies/mL)", "unit": "Percent", "relevance_rationale": "Viral suppression keeps clients healthy and prevents onward HIV transmission. It is the third 95 of the national 95-95-95 targets.", "guidance": "Baseline: suppressed results divided by all viral load results in the last quarter, from your EMR."}, {"key": "o2", "statement": "Increase the proportion of clients with an unsuppressed result who complete enhanced adherence counselling and a repeat viral load test", "unit": "Percent", "relevance_rationale": "Clients with a high viral load need adherence support and a repeat test to decide whether their regimen should change.", "guidance": "Baseline: clients with an unsuppressed result in the last 6 months who completed EAC and had a repeat test, divided by all clients with an unsuppressed result."}], "activities": [{"title": "Line-list clients with an unsuppressed result and review them at the weekly CQI meeting", "description": "Keep the list at the facility; it is not uploaded to this system.", "objective_key": "o1"}, {"title": "Provide enhanced adherence counselling sessions to each client with an unsuppressed result", "description": "", "objective_key": "o2"}, {"title": "Schedule and track repeat viral load samples after counselling", "description": "", "objective_key": "o2"}, {"title": "Optimise regimens for eligible clients in line with national guidelines", "description": "", "objective_key": "o1"}, {"title": "Offer differentiated refill options (community or multi-month dispensing) to stable clients", "description": "", "objective_key": "o1"}]}'::jsonb, NULL FROM t;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'TB screening', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'TB screening')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where not every client is screened for TB at each visit, or presumptive cases are not tested.", "suggested_title": "Increase TB screening among clients attending the facility", "problem_prompt": "What share of clients attending the OPD or ART clinic were screened for TB last month? At which service points are clients missed? How many presumptive cases had a GeneXpert result?", "objectives": [{"key": "o1", "statement": "Increase the proportion of OPD and ART clinic attendees screened for TB at every visit", "unit": "Percent", "relevance_rationale": "Finding TB early saves lives and stops spread. TB is the leading cause of death among people living with HIV.", "guidance": "Baseline: attendees screened divided by all attendees last month, from the screening and OPD registers."}, {"key": "o2", "statement": "Increase the proportion of presumptive TB cases with a GeneXpert or other rapid test result", "unit": "Percent", "relevance_rationale": "Screening only helps if presumptive cases are tested and started on treatment.", "guidance": "Baseline: presumptive cases with a result divided by all presumptive cases last month."}], "activities": [{"title": "Place a trained TB screener at the OPD entry point", "description": "", "objective_key": "o1"}, {"title": "Print and distribute TB screening tools to every consulting room", "description": "", "objective_key": "o1"}, {"title": "Hold a weekly review of the screening registers", "description": "", "objective_key": "o1"}, {"title": "Link presumptive cases to sample collection and track GeneXpert results", "description": "", "objective_key": "o2"}]}'::jsonb, NULL FROM t;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'Appointment keeping', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'Appointment keeping')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where clients miss ART refill or clinic appointments.", "suggested_title": "Improve ART appointment keeping", "problem_prompt": "What share of clients due for a refill or clinic visit last month came on or before their appointment date? How many were more than 28 days late (interruption in treatment)?", "objectives": [{"key": "o1", "statement": "Increase the proportion of clients on ART who keep their refill appointments", "unit": "Percent", "relevance_rationale": "Missed refills lead to treatment interruption and an unsuppressed viral load.", "guidance": "Baseline: clients who came on or before their appointment date divided by all clients due last month."}, {"key": "o2", "statement": "Reduce the proportion of clients on ART who have an interruption in treatment (more than 28 days late)", "unit": "Percent", "relevance_rationale": "Clients who interrupt treatment are at risk of illness and of passing on HIV.", "guidance": "Baseline: clients more than 28 days late divided by all clients due last quarter."}], "activities": [{"title": "Call or send a message to clients two days before each appointment", "description": "", "objective_key": "o1"}, {"title": "Review the appointment register daily and call clients who missed", "description": "", "objective_key": "o1"}, {"title": "Trace clients more than 7 days late through case managers or community volunteers", "description": "", "objective_key": "o2"}, {"title": "Offer multi-month dispensing to eligible stable clients", "description": "", "objective_key": "o1"}]}'::jsonb, NULL FROM t;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'PMTCT and early infant diagnosis', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'PMTCT and early infant diagnosis')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where pregnant women miss HIV testing or HIV-exposed infants miss early infant diagnosis.", "suggested_title": "Improve early infant diagnosis for HIV-exposed infants", "problem_prompt": "How many HIV-exposed infants born last quarter had a PCR sample collected within 2 months of birth? What share of pregnant women at their first antenatal visit were tested for HIV?", "objectives": [{"key": "o1", "statement": "Increase the proportion of HIV-exposed infants with a PCR sample collected within 2 months of birth", "unit": "Percent", "relevance_rationale": "Early diagnosis lets infected infants start ART early, when it saves the most lives.", "guidance": "Baseline: exposed infants with a sample by 2 months divided by all exposed infants born in the period, from the HIV-exposed infant register."}, {"key": "o2", "statement": "Increase the proportion of pregnant women tested for HIV at their first antenatal visit", "unit": "Percent", "relevance_rationale": "Knowing a mother''s status early is the first step to preventing transmission to the baby.", "guidance": "Baseline: women tested at first ANC divided by all first ANC attendees last quarter."}], "activities": [{"title": "Keep the HIV-exposed infant register up to date and review it weekly", "description": "", "objective_key": "o1"}, {"title": "Collect DBS samples at the 6-week immunisation visit", "description": "", "objective_key": "o1"}, {"title": "Track PCR results and return them to mothers", "description": "", "objective_key": "o1"}, {"title": "Call mothers who miss infant follow-up visits", "description": "", "objective_key": "o1"}, {"title": "Offer HIV testing to every woman at her first antenatal visit", "description": "", "objective_key": "o2"}, {"title": "Link mothers who test positive to ART the same day", "description": "", "objective_key": "o2"}]}'::jsonb, NULL FROM t;

COMMIT;
