-- One row per make, model and model year: how vPIC says the car was built, and which company built it.
-- vPIC describes a model with several VIN schemas. Schema values are summed up per model year.
WITH cars AS (
  SELECT DISTINCT upper(k.name) AS make, upper(m.name) AS model, y.model_year, p.vinschemaid, w.manufacturerid
  FROM vpic_mirror.vpic.make k
  JOIN vpic_mirror.vpic.make_model mm ON mm.makeid = k.id
  JOIN vpic_mirror.vpic.model m ON m.id = mm.modelid
  JOIN vpic_mirror.vpic.pattern p ON p.elementid = 28 AND TRY_CAST(p.attributeid AS BIGINT) = m.id
  JOIN vpic_mirror.vpic.wmi_vinschema v ON v.vinschemaid = p.vinschemaid
  JOIN vpic_mirror.vpic.wmi w ON w.id = v.wmiid
  JOIN (SELECT unnest(range(2012, 2023)) AS model_year) y ON y.model_year BETWEEN v.yearfrom AND coalesce(v.yearto, 9999)
  WHERE upper(k.name) IN ('FORD', 'CHEVROLET', 'GMC', 'RAM', 'DODGE', 'JEEP', 'CHRYSLER', 'CADILLAC', 'BUICK', 'TOYOTA', 'LEXUS', 'HONDA',
                          'ACURA', 'NISSAN', 'SUBARU', 'MAZDA', 'HYUNDAI', 'KIA', 'VOLKSWAGEN', 'AUDI', 'BMW', 'MERCEDES-BENZ', 'VOLVO', 'TESLA')
    AND w.vehicletypeid IN (SELECT id FROM vpic_mirror.vpic.vehicletype WHERE name IN ('Passenger Car', 'Truck ', 'Truck', 'Multipurpose Passenger Vehicle (MPV)', 'Incomplete Vehicle', 'Bus'))),
specs AS (
  SELECT DISTINCT p.vinschemaid, e.name AS element,
         CASE p.elementid WHEN 5 THEN b.name WHEN 24 THEN f.name WHEN 75 THEN c.name ELSE p.attributeid END AS value
  FROM vpic_mirror.vpic.pattern p
  JOIN vpic_mirror.vpic.element e ON e.id = p.elementid
  LEFT JOIN vpic_mirror.vpic.bodystyle b ON p.elementid = 5 AND b.id = TRY_CAST(p.attributeid AS INT)
  LEFT JOIN vpic_mirror.vpic.fueltype f ON p.elementid = 24 AND f.id = TRY_CAST(p.attributeid AS INT)
  LEFT JOIN vpic_mirror.vpic.country c ON p.elementid = 75 AND c.id = TRY_CAST(p.attributeid AS INT)
  WHERE p.elementid IN (5, 9, 13, 24, 31, 75, 126, 135) AND p.vinschemaid IN (SELECT vinschemaid FROM cars))
SELECT c.make, c.model, c.model_year,
       mode(s.value) FILTER (s.element = 'Body Class') AS body_class,
       avg(TRY_CAST(s.value AS DOUBLE)) FILTER (s.element = 'Displacement (L)') AS engine_litres,
       avg(TRY_CAST(s.value AS DOUBLE)) FILTER (s.element = 'Engine Number of Cylinders') AS cylinders,
       count(DISTINCT s.value) FILTER (s.element = 'Displacement (L)') AS engine_options,
       count(DISTINCT s.value) FILTER (s.element = 'Plant City') AS plants,
       coalesce(bool_or(s.element = 'Turbo' AND s.value = '1'), false) AS turbo,
       coalesce(bool_or(s.element = 'Electrification Level' OR (s.element = 'Fuel Type - Primary' AND s.value = 'Electric')), false) AS electrified,
       coalesce(bool_or(s.element = 'Plant Country' AND s.value ILIKE 'UNITED STATES%'), false) AS built_in_usa,
       (SELECT mode(m.name) FROM cars x JOIN vpic_mirror.vpic.manufacturer m ON m.id = x.manufacturerid
        WHERE x.make = c.make AND x.model = c.model AND x.model_year = c.model_year) AS manufacturer
FROM cars c LEFT JOIN specs s USING (vinschemaid)
GROUP BY ALL
ORDER BY ALL
