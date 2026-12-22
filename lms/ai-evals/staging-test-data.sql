-- Test records the Ask Advivify eval cases rely on. STAGING ONLY: never run on production.
-- Safe to run twice. Names start with "Test" so they can't be mistaken for real clients.
BEGIN;
INSERT INTO "Advertiser"(name) VALUES ('Test Client Alpha'), ('Test Client Beta') ON CONFLICT (name) DO NOTHING;
INSERT INTO "Publisher"(name) VALUES ('Test Publisher One'), ('Test Publisher Two') ON CONFLICT (name) DO NOTHING;
INSERT INTO "Campaign"("advertiserId", name, geo, "offerModel")
SELECT a.id, c.name, c.geo, c.om::"OfferModel" FROM (VALUES ('Test Client Alpha', 'Alpha IN Installs', 'IN', 'CPI'), ('Test Client Beta', 'Beta US Signups', 'US', 'CPA')) c(adv, name, geo, om)
JOIN "Advertiser" a ON a.name = c.adv
ON CONFLICT ("advertiserId", name) DO NOTHING;

INSERT INTO "Validation"(side, number, month, "campaignId", "publisherId", geo, "offerModel", "totalConversions", "approvedConversions", "rejectedConversions",
  amount, "netAmount", "approvedAmount", currency, status, "paidDate", "createdById", "updatedAt")
SELECT v.side::"ValidationSide", v.number, '2026-11', c.id, p.id, c.geo, c."offerModel", v.total, v.approved, v.total - v.approved,
  v.amount, v.amount, v.approved_amount, v.currency, v.status::"ValidationStatus", v.paid::date, u.id, now()
FROM (VALUES
  ('SALES',    'SV-2026-0901', 'Alpha IN Installs', NULL,                 1000, 1000, 5000,   NULL, 'USD', 'APPROVED',           NULL,         'AMG004'),
  ('SALES',    'SV-2026-0902', 'Beta US Signups',   NULL,                  600,  600, 3000,   NULL, 'USD', 'SUBMITTED',          NULL,         'AMG007'),
  ('SALES',    'SV-2026-0903', 'Beta US Signups',   NULL,                  800,  640, 4000,   3200, 'USD', 'PARTIALLY_APPROVED', NULL,         'AMG007'),
  ('SALES',    'SV-2026-0904', 'Alpha IN Installs', NULL,                 3000, 3000, 150000, NULL, 'INR', 'APPROVED',           NULL,         'AMG004'),
  ('DELIVERY', 'DV-2026-0901', 'Alpha IN Installs', 'Test Publisher One',  600,  600, 1800,   NULL, 'USD', 'PAID',               '2026-12-05', 'AMG016'),
  ('DELIVERY', 'DV-2026-0902', 'Alpha IN Installs', 'Test Publisher Two',  400,  400, 1200,   NULL, 'USD', 'PAYMENT_PENDING',    NULL,         'AMG017'),
  ('DELIVERY', 'DV-2026-0903', 'Beta US Signups',   'Test Publisher One',  300,  300, 900,    NULL, 'USD', 'SENT_TO_PUBLISHER',  NULL,         'AMG016')
) v(side, number, campaign, publisher, total, approved, amount, approved_amount, currency, status, paid, owner)
JOIN "Campaign" c ON c.name = v.campaign
LEFT JOIN "Publisher" p ON p.name = v.publisher
JOIN "User" u ON u."employeeId" = v.owner
ON CONFLICT (number) DO NOTHING;

INSERT INTO "Meeting"(title, date, "ownerId", source, transcript, summary)
SELECT 'Publisher payout review', '2026-12-10', u.id, 'upload',
  E'Finance: Test Publisher Two sent their November invoice.\nFinance: The invoice is on hold until the 20th, because their conversion count is still being checked against the client numbers.\nFinance: Test Publisher One was paid on 5 December.',
  '{"overview": "Review of November publisher payouts. Test Publisher Two''s invoice is on hold until the 20th; Test Publisher One is paid.", "decisions": ["Hold Test Publisher Two''s invoice until the 20th"], "action_items": []}'::jsonb
FROM "User" u WHERE u."employeeId" = 'AMG010'
AND NOT EXISTS (SELECT 1 FROM "Meeting" WHERE title = 'Publisher payout review');

-- Phase 3: one normal month (October) and one unusual month (November), in EUR so the USD and INR totals above don't change.
INSERT INTO "Advertiser"(name) VALUES ('Test Client Gamma') ON CONFLICT (name) DO NOTHING;
INSERT INTO "Publisher"(name) VALUES ('Test Publisher Three') ON CONFLICT (name) DO NOTHING;
INSERT INTO "Campaign"("advertiserId", name, geo, "offerModel")
SELECT id, 'Gamma DE Leads', 'DE', 'CPL' FROM "Advertiser" WHERE name = 'Test Client Gamma' ON CONFLICT ("advertiserId", name) DO NOTHING;
INSERT INTO "Validation"(side, number, month, "campaignId", "publisherId", geo, "offerModel", "totalConversions", "approvedConversions", "rejectedConversions",
  "payoutRate", amount, "netAmount", currency, status, "paidDate", remarks, "createdById", "updatedAt")
SELECT v.side::"ValidationSide", v.number, v.month, c.id, p.id, 'DE', 'CPL', v.total, v.approved, v.total - v.approved,
  v.rate, v.amount, v.amount, 'EUR', v.status::"ValidationStatus", v.paid::date, v.remarks, u.id, now()
FROM (VALUES
  ('SALES',    'SV-2026-0905', '2026-10', NULL,                   1000, 950, NULL, 4750, 'APPROVED', NULL,         NULL, 'AMG004'),
  ('DELIVERY', 'DV-2026-0904', '2026-10', 'Test Publisher Three', 1000, 950, 2,    1900, 'PAID',     '2026-11-20', NULL, 'AMG016'),
  ('SALES',    'SV-2026-0906', '2026-11', NULL,                   1000, 500, NULL, 2500, 'APPROVED', NULL,         'Client rejected 500 leads because the phone numbers were invalid.', 'AMG004'),
  ('DELIVERY', 'DV-2026-0905', '2026-11', 'Test Publisher Three', 1000, 900, 3,    2700, 'APPROVED', NULL,         NULL, 'AMG016')
) v(side, number, month, publisher, total, approved, rate, amount, status, paid, remarks, owner)
JOIN "Campaign" c ON c.name = 'Gamma DE Leads'
LEFT JOIN "Publisher" p ON p.name = v.publisher
JOIN "User" u ON u."employeeId" = v.owner
ON CONFLICT (number) DO NOTHING;

-- Phase 4: one overdue and one paid client invoice, for the payments check in client health.
INSERT INTO "Invoice"(number, client, amount, currency, "issueDate", "dueDate", status, "paidDate", "createdById", "updatedAt")
SELECT v.number, v.client, v.amount, v.currency, v.issued::date, v.due::date, v.status::"InvoiceStatus", v.paid::date, u.id, now()
FROM (VALUES
  ('TEST-INV-1', 'Test Client Gamma', 4750, 'EUR', '2026-10-10', '2026-11-09', 'SENT', NULL),
  ('TEST-INV-2', 'Test Client Alpha', 5000, 'USD', '2026-11-10', '2026-12-10', 'PAID', '2026-12-08')
) v(number, client, amount, currency, issued, due, status, paid)
JOIN "User" u ON u."employeeId" = 'AMG010'
ON CONFLICT (number) DO NOTHING;

-- Phase 5: a smaller October for Alpha (so November shows growth), client contacts, and one writing sample.
INSERT INTO "Validation"(side, number, month, "campaignId", geo, "offerModel", "totalConversions", "approvedConversions", "rejectedConversions", amount, "netAmount", currency, status, "createdById", "updatedAt")
SELECT 'SALES', 'SV-2026-0907', '2026-10', c.id, 'IN', 'CPI', 800, 800, 0, 4000, 4000, 'USD', 'APPROVED', u.id, now()
FROM "Campaign" c JOIN "User" u ON u."employeeId" = 'AMG004' WHERE c.name = 'Alpha IN Installs'
ON CONFLICT (number) DO NOTHING;

INSERT INTO "ClientContact"("advertiserId", name, role, "jobTitle", email, note, "lastContact", "updatedAt")
SELECT a.id, v.name, v.role::"ContactRole", v.job, v.email, v.note, v.last::date, now()
FROM (VALUES
  ('Test Client Alpha', 'Asha Test',  'DECISION_MAKER', 'Head of Growth',    'asha@alpha.example',  'Pushes hard on price.', '2026-12-15'),
  ('Test Client Alpha', 'Femi Test',  'FINANCE',        'Accounts',          'femi@alpha.example',  NULL,                    '2026-12-08'),
  ('Test Client Gamma', 'Lena Test',  'DAY_TO_DAY',     'Campaign Manager',  'lena@gamma.example',  NULL,                    '2026-10-01')
) v(client, name, role, job, email, note, last)
JOIN "Advertiser" a ON a.name = v.client
WHERE NOT EXISTS (SELECT 1 FROM "ClientContact" c WHERE c."advertiserId" = a.id AND c.name = v.name);

INSERT INTO "WritingStyle"("userId", sample, "updatedAt")
SELECT id, E'Hiya Sam,\n\nQuick one from me. The 9,999 USD is all sorted, so nothing needed on your side.\n\nOnwards,\nM', now() FROM "User" WHERE "employeeId" = 'AMG007'
ON CONFLICT ("userId") DO NOTHING;
COMMIT;
