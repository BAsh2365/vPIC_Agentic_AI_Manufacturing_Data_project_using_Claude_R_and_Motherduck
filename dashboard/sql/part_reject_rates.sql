-- Reject rate of each brand and part category in our gold table of deliveries. Synthetic data.
-- Only deliveries received before 2025, because the models are tested on 2025.
SELECT upper(make_name) AS make, part_category, count(*) AS receipts, avg(high_failure::INT) AS reject_rate
FROM "vPIC_finance_data_synthetic".gold.receipts WHERE received_date < DATE '2025-01-01'
GROUP BY ALL ORDER BY ALL
