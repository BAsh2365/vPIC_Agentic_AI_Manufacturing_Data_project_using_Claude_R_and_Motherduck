-- Part manufacturers (suppliers) from our gold table: how often a delivery had a high reject rate. Synthetic data.
SELECT f.name AS supplier, r.supplier_country AS country, f.receipts, f.high_failures, f.high_failure_rate, f.rate_low, f.rate_high, f.unusually_high
FROM "vPIC_finance_data_synthetic".gold.failure_rates f
LEFT JOIN (SELECT supplier_id, any_value(supplier_country) AS supplier_country FROM "vPIC_finance_data_synthetic".gold.receipts GROUP BY 1) r ON r.supplier_id::VARCHAR = f.id::VARCHAR
WHERE f.level = 'supplier'
ORDER BY f.high_failure_rate DESC, supplier
