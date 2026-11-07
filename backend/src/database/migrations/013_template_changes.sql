-- 013: Template changes agreed on 7 November 2026.
-- Removes the cervical cancer screening draft (an earlier copy of 012 added it),
-- but only while it is unpublished and no plan uses it. Adds PrEP, PMTCT
-- enrolment and maternal and child health as UNPUBLISHED drafts.
-- Safe to run more than once, and gives the same result whether or not the
-- earlier copy of 012 was applied.

BEGIN;

DELETE FROM cqi_template_versions v
USING cqi_templates t
WHERE v.template_id = t.id
  AND t.title = 'Cervical cancer screening for women living with HIV'
  AND NOT EXISTS (SELECT 1 FROM cqi_template_versions pv WHERE pv.template_id = t.id AND pv.published_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM cqi_plans p JOIN cqi_template_versions pv ON pv.id = p.template_version_id WHERE pv.template_id = t.id);

DELETE FROM cqi_templates t
WHERE t.title = 'Cervical cancer screening for women living with HIV'
  AND NOT EXISTS (SELECT 1 FROM cqi_template_versions v WHERE v.template_id = t.id);

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'PrEP initiation and continuation', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'PrEP initiation and continuation')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where HIV-negative clients at substantial risk of HIV are not offered pre-exposure prophylaxis (PrEP), or stop it soon after starting.", "suggested_title": "Increase PrEP uptake and continuation among clients at substantial risk of HIV", "problem_prompt": "How many HIV-negative clients were assessed as being at substantial risk last month, and how many started PrEP? Which groups are missed (for example partners in serodiscordant relationships, pregnant and breastfeeding women at risk, key populations)? How many clients on PrEP came back for their first follow-up visit?", "objectives": [{"key": "o1", "statement": "Increase the proportion of HIV-negative clients at substantial risk of HIV who start PrEP", "unit": "Percent", "relevance_rationale": "PrEP prevents HIV in people at high risk, including HIV-negative partners of people living with HIV.", "guidance": "Baseline: clients who started PrEP last month, divided by HIV-negative clients assessed as eligible for PrEP in that month, from the HTS and PrEP registers."}, {"key": "o2", "statement": "Increase the proportion of clients who start PrEP and return for their first follow-up visit", "unit": "Percent", "relevance_rationale": "PrEP only protects clients who keep taking it; many stop in the first months.", "guidance": "Baseline: clients who started PrEP and returned for their first scheduled follow-up visit, divided by all clients who started PrEP in the period."}], "activities": [{"title": "Screen HIV-negative clients for PrEP eligibility with the risk assessment tool", "description": "", "objective_key": "o1"}, {"title": "Offer PrEP the same day to eligible clients, including HIV-negative partners of clients on ART", "description": "", "objective_key": "o1"}, {"title": "Train providers on PrEP eligibility and counselling", "description": "", "objective_key": "o1"}, {"title": "Counsel clients on adherence and side effects when they start PrEP", "description": "", "objective_key": "o2"}, {"title": "Call or message clients before their PrEP follow-up visit, and follow up those who miss it", "description": "", "objective_key": "o2"}, {"title": "Test for HIV at each PrEP refill, as set in national guidelines", "description": "", "objective_key": "o2"}]}'::jsonb, NULL FROM t;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'PMTCT enrolment', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'PMTCT enrolment')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where pregnant and breastfeeding women living with HIV are not enrolled in PMTCT and started on ART, or do not have a viral load result.", "suggested_title": "Improve PMTCT enrolment and viral load monitoring for pregnant and breastfeeding women living with HIV", "problem_prompt": "How many pregnant women at ANC last quarter were HIV-positive (newly diagnosed or already known)? How many of them were on ART by the end of the quarter, and how many have a viral load result as set in national guidelines? Where are women lost between ANC and the ART clinic?", "objectives": [{"key": "o1", "statement": "Increase the proportion of HIV-positive pregnant women at ANC who are enrolled in PMTCT and on ART", "unit": "Percent", "relevance_rationale": "ART during pregnancy and breastfeeding is the most effective way to prevent HIV passing to the baby.", "guidance": "Baseline: HIV-positive pregnant women at ANC who are on ART, divided by all HIV-positive pregnant women at ANC last quarter (newly diagnosed and known positive), from the ANC and PMTCT registers."}, {"key": "o2", "statement": "Increase the proportion of pregnant and breastfeeding women on ART who have a viral load result, as set in national guidelines", "unit": "Percent", "relevance_rationale": "A suppressed viral load during pregnancy and breastfeeding keeps the risk of transmission to the baby very low.", "guidance": "Baseline: pregnant and breastfeeding women on ART with a viral load result in the period required by national guidelines, divided by all pregnant and breastfeeding women on ART."}], "activities": [{"title": "Start ART the same day for pregnant women newly diagnosed at ANC", "description": "", "objective_key": "o1"}, {"title": "Escort women from ANC to the ART clinic, or provide ART in the ANC clinic", "description": "", "objective_key": "o1"}, {"title": "Confirm that women who are known positive at ANC are on ART, and restart those who are not", "description": "", "objective_key": "o1"}, {"title": "Assign a mentor mother to each newly enrolled woman", "description": "", "objective_key": "o1"}, {"title": "Collect viral load samples for pregnant and breastfeeding women as set in national guidelines and track the results", "description": "", "objective_key": "o2"}, {"title": "Follow women up through breastfeeding and refer those with an unsuppressed result for EAC", "description": "", "objective_key": "o2"}]}'::jsonb, NULL FROM t;

WITH t AS (
  INSERT INTO cqi_templates (title, is_active)
  SELECT 'Maternal and child health', true
  WHERE NOT EXISTS (SELECT 1 FROM cqi_templates WHERE title = 'Maternal and child health')
  RETURNING id
)
INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
SELECT id, 1, '{"summary": "For facilities where pregnant women book antenatal care late, or mothers and newborns miss their postnatal check.", "suggested_title": "Improve early antenatal booking and postnatal care", "problem_prompt": "How many pregnant women attended their first antenatal visit last quarter, and how many of them came before 12 weeks of pregnancy? How many mothers and newborns who delivered at the facility (or were referred) had a postnatal check within 2 days of birth? Who is being missed, and why?", "objectives": [{"key": "o1", "statement": "Increase the proportion of pregnant women who attend their first antenatal visit before 12 weeks of pregnancy", "unit": "Percent", "relevance_rationale": "Booking early allows HIV, syphilis and other tests, and care for problems, early enough to protect mother and baby.", "guidance": "Baseline: women whose first antenatal visit was before 12 weeks of pregnancy, divided by all women who made a first antenatal visit last quarter, from the ANC register."}, {"key": "o2", "statement": "Increase the proportion of mothers and newborns who have a postnatal check within 2 days of birth", "unit": "Percent", "relevance_rationale": "Most maternal and newborn deaths happen in the first days after birth; an early check finds danger signs in time.", "guidance": "Baseline: mothers (or newborns) with a postnatal check within 2 days of birth, divided by all deliveries last quarter, from the delivery and postnatal registers."}], "activities": [{"title": "Work with community health workers and ward development committees to encourage early antenatal booking", "description": "", "objective_key": "o1"}, {"title": "Give every pregnant woman an appointment card and remind her before each antenatal visit", "description": "", "objective_key": "o1"}, {"title": "Counsel women at antenatal visits on facility delivery and the postnatal check", "description": "", "objective_key": "o2"}, {"title": "Book the postnatal visit before the mother and baby go home", "description": "", "objective_key": "o2"}, {"title": "Call or visit mothers who miss the postnatal visit", "description": "", "objective_key": "o2"}, {"title": "Use the postnatal visit to check immunisation, family planning and, for HIV-exposed infants, early infant diagnosis", "description": "", "objective_key": "o2"}]}'::jsonb, NULL FROM t;

COMMIT;
