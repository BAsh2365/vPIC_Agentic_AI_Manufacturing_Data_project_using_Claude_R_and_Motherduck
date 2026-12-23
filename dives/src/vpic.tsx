export const REQUIRED_DATABASES = [{ type: "database", path: "md:vpic_mirror", alias: "vpic_mirror" }];

const DB = "vpic_mirror";
const SCHEMA = "vpic";
const SCHEMAS = ["vpic", "main"];
const FIRST_TABLE = "make";
const TITLE = "vPIC mirror: contents and quality";
const SUBTITLE = "NHTSA vehicle reference data in vpic_mirror, copied from the local Postgres database.";
const AS_OF_SQL = `SELECT strftime(max(finished_at), '%Y-%m-%d %H:%M') || ' (clock of the PC that ran the copy)' AS as_of FROM "vpic_mirror"."main"."flight_tracker"`;
const MISSING_NOTE = "Many vPIC columns are optional, so NULL here often means not applicable, not an error. Blank means only spaces. Placeholder means text such as N/A, none, unknown or TBD, which can be a real choice in the small lookup tables.";
const MISSPELL_NOTE = "Pairs of names that differ by a single character, ignoring capitals. Names with digits or single-letter words are left out. Some pairs are different companies, so check before merging. Up to 300 pairs.";
const MISSPELL_HEAD = ["Column", "Name", "Similar names", "Rows", "Similar name"];
const KEYS_NOTE = "Duplicate key counts the extra rows beyond the first. Orphaned ID counts rows whose ID has no match in the parent table.";
const DIMENSION_NOTE = "Counts of the main vPIC dimensions, each beside the SQL that produced it.";

const V = `"vpic_mirror"."vpic"`;
const numericElement = `elementid IN (SELECT id FROM ${V}."element" WHERE datatype IN ('int', 'decimal'))`;
const lookupElement = `elementid IN (SELECT id FROM ${V}."element" WHERE coalesce(lookuptable, '') <> '')`;
const updatedFirst = (table: string): Rule => ({ table, column: "updatedon", check: "Updated before it was created", bad: "updatedon < createdon" });
const innerSpaces = (table: string): Rule => ({ table, column: "name", check: "Double space inside the name", bad: "trim(name) LIKE '%  %'" });
const RULES: Rule[] = [
  { table: "wmi", column: "wmi", check: "Not 3 or 6 valid VIN characters", bad: "NOT regexp_full_match(wmi, '([A-HJ-NPR-Z0-9]{3}){1,2}')" },
  { table: "vinexception", column: "vin", check: "Not 17 valid VIN characters", bad: "NOT regexp_full_match(vin, '[A-HJ-NPR-Z0-9]{17}')" },
  { table: "wmiyearvalidchars", column: "char", check: "Character not allowed in a VIN (I, O, Q or a symbol other than |)", bad: `"char" <> '|' AND NOT regexp_full_match("char", '[A-HJ-NPR-Z0-9]')` },
  { table: "pattern", column: "attributeid", check: "Text where the element expects a number", bad: `${numericElement} AND TRY_CAST(attributeid AS DOUBLE) IS NULL` },
  { table: "pattern", column: "attributeid", check: "Lookup value that is not a whole number", bad: `${lookupElement} AND TRY_CAST(attributeid AS INTEGER) IS NULL` },
  { table: "vehiclespecpattern", column: "attributeid", check: "Text where the element expects a number", bad: `${numericElement} AND TRY_CAST(attributeid AS DOUBLE) IS NULL` },
  { table: "vehiclespecpattern", column: "attributeid", check: "Lookup value that is not a whole number", bad: `${lookupElement} AND TRY_CAST(attributeid AS INTEGER) IS NULL` },
  { table: "wmi_vinschema", column: "yearfrom", check: "Start year after end year", bad: "yearfrom > yearto" },
  { table: "vehiclespecschema_year", column: "year", check: "Year outside 1980 to 2028", bad: "year NOT BETWEEN 1980 AND 2028" },
  innerSpaces("manufacturer"), innerSpaces("make"), innerSpaces("model"), innerSpaces("vinschema"),
  updatedFirst("make"), updatedFirst("model"), updatedFirst("pattern"), updatedFirst("vinschema"), updatedFirst("wmi"), updatedFirst("vehiclespecschema"),
];

const CASE_COLUMNS: [string, string][] = [
  ["manufacturer", "name"], ["make", "name"], ["model", "name"], ["enginemodel", "name"], ["vinschema", "name"], ["country", "name"],
  ["bodystyle", "name"], ["trailerbodytype", "name"], ["defs_make", "def"], ["defs_model", "def"], ["defs_body", "def"], ["element", "groupname"], ["element", "datatype"],
];
const KEYS: KeyRule[] = [
  ...["manufacturer", "make", "model", "wmi", "vinschema", "pattern", "element", "country", "vehicletype", "make_model", "manufacturer_make", "wmi_vinschema", "vehiclespecschema", "vehiclespecpattern", "vspecschemapattern", "wmiyearvalidchars"].map((table) => ({ table, cols: ["id"] })),
  { table: "manufacturer", cols: ["name"] }, { table: "make", cols: ["name"] }, { table: "wmi", cols: ["wmi"] }, { table: "vinexception", cols: ["vin"] },
  { table: "wmi_make", cols: ["wmiid", "makeid"] }, { table: "make_model", cols: ["makeid", "modelid"] }, { table: "manufacturer_make", cols: ["manufacturerid", "makeid"] },
];
const fk = (table: string, column: string, parent: string, parentColumn = "id"): FkRule => ({ table, column, parent: `${V}."${parent}"`, parentColumn });
const FKS: FkRule[] = [
  fk("wmi", "manufacturerid", "manufacturer"), fk("wmi", "makeid", "make"), fk("wmi", "vehicletypeid", "vehicletype"), fk("wmi", "countryid", "country"),
  fk("wmi_make", "wmiid", "wmi"), fk("wmi_make", "makeid", "make"), fk("make_model", "makeid", "make"), fk("make_model", "modelid", "model"),
  fk("manufacturer_make", "manufacturerid", "manufacturer"), fk("manufacturer_make", "makeid", "make"), fk("wmi_vinschema", "wmiid", "wmi"), fk("wmi_vinschema", "vinschemaid", "vinschema"),
  fk("pattern", "vinschemaid", "vinschema"), fk("pattern", "elementid", "element"), fk("vehiclespecschema", "makeid", "make"), fk("vehiclespecschema", "vehicletypeid", "vehicletype"),
  fk("vehiclespecschema_model", "vehiclespecschemaid", "vehiclespecschema"), fk("vehiclespecschema_model", "modelid", "model"), fk("vehiclespecschema_year", "vehiclespecschemaid", "vehiclespecschema"),
  fk("vspecschemapattern", "schemaid", "vehiclespecschema"), fk("vehiclespecpattern", "vspecschemapatternid", "vspecschemapattern"), fk("vehiclespecpattern", "elementid", "element"),
  fk("enginemodelpattern", "enginemodelid", "enginemodel"), fk("enginemodelpattern", "elementid", "element"), fk("defaultvalue", "elementid", "element"), fk("defaultvalue", "vehicletypeid", "vehicletype"),
  fk("wmiyearvalidchars", "wmi", "wmi", "wmi"),
];

const MISSPELL_SQL = `WITH names AS (
  SELECT 'manufacturer.name' AS col, trim(name) AS v FROM ${V}."manufacturer"
  UNION ALL SELECT 'make.name', trim(name) FROM ${V}."make"
), spellings AS (
  SELECT col, lower(v) AS k, any_value(v) AS v, count(*) AS n FROM names
  WHERE length(v) >= 8 AND NOT regexp_matches(v, '[0-9]|\\b[A-Za-z]\\b')
  GROUP BY ALL
)
SELECT a.col, a.v AS meant, count(*) AS spellings, sum(b.n) AS rows_affected,
  array_to_string(list(b.v ORDER BY b.v), ',  ') AS examples
FROM spellings AS a JOIN spellings AS b
  ON a.col = b.col AND left(a.k, 4) = left(b.k, 4) AND a.k < b.k
 AND abs(length(a.k) - length(b.k)) <= 1 AND damerau_levenshtein(a.k, b.k) = 1
GROUP BY a.col, a.v
ORDER BY a.col DESC, meant
LIMIT 300`;

const DIMENSIONS = [
  { title: "Mirrored tables, without the flight_tracker log", sql: `SELECT count(DISTINCT source_table) AS mirrored_tables, sum(rows_loaded) AS rows_loaded
FROM "vpic_mirror"."main"."flight_tracker"
WHERE run_id = (SELECT arg_max(run_id, finished_at) FROM "vpic_mirror"."main"."flight_tracker")` },
  { title: "Main dimensions", sql: `SELECT 'Manufacturers' AS dimension, count(*) AS total, count(DISTINCT lower(trim(name))) AS distinct_names FROM ${V}."manufacturer"
UNION ALL SELECT 'Makes', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."make"
UNION ALL SELECT 'Models', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."model"
UNION ALL SELECT 'WMI codes', count(*), count(DISTINCT wmi) FROM ${V}."wmi"
UNION ALL SELECT 'VIN schemas', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."vinschema"
UNION ALL SELECT 'Vehicle types', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."vehicletype"
UNION ALL SELECT 'Countries', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."country"
UNION ALL SELECT 'Body styles', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."bodystyle"
UNION ALL SELECT 'Decoded elements', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."element"` },
  { title: "WMI codes by vehicle type", sql: `SELECT coalesce(t.name, 'No vehicle type') AS vehicle_type,
  count(*) AS wmi_codes, count(DISTINCT w.manufacturerid) AS manufacturers
FROM ${V}."wmi" AS w
LEFT JOIN ${V}."vehicletype" AS t ON t.id = w.vehicletypeid
GROUP BY ALL ORDER BY wmi_codes DESC` },
  { title: "Countries with the most WMI codes", sql: `SELECT coalesce(c.name, 'No country') AS country, count(*) AS wmi_codes
FROM ${V}."wmi" AS w
LEFT JOIN ${V}."country" AS c ON c.id = w.countryid
GROUP BY ALL ORDER BY wmi_codes DESC LIMIT 10` },
  { title: "Makes with the most models", sql: `SELECT m.name AS make, count(DISTINCT mm.modelid) AS models
FROM ${V}."make_model" AS mm
JOIN ${V}."make" AS m ON m.id = mm.makeid
GROUP BY ALL ORDER BY models DESC, make LIMIT 10` },
  { title: "Elements with the most VIN patterns", sql: `SELECT e.name AS element, count(*) AS patterns, count(DISTINCT p.vinschemaid) AS vin_schemas
FROM ${V}."pattern" AS p
JOIN ${V}."element" AS e ON e.id = p.elementid
GROUP BY ALL ORDER BY patterns DESC LIMIT 10` },
  { title: "Model years covered", sql: `SELECT 'VIN schemas (start year)' AS source, min(yearfrom) AS first_year, max(yearfrom) AS last_year FROM ${V}."wmi_vinschema"
UNION ALL SELECT 'Vehicle spec schemas', min(year), max(year) FROM ${V}."vehiclespecschema_year"` },
];

const TEXT_NUMBERS_SQL = `SELECT e.name AS element, count(*) AS n, count(DISTINCT p.attributeid) AS different_values,
  array_to_string((list(DISTINCT p.attributeid ORDER BY p.attributeid))[1:5], ',  ') AS examples
FROM ${V}."pattern" AS p
JOIN ${V}."element" AS e ON e.id = p.elementid
WHERE e.datatype IN ('int', 'decimal') AND TRY_CAST(p.attributeid AS DOUBLE) IS NULL
GROUP BY ALL ORDER BY n DESC`;

function Extra({ theme }: { theme: Theme; rules: ReturnType<typeof useSQLQuery>; missing: ReturnType<typeof useSQLQuery> }) {
  return <QueryTable id="textnumbers" title="Numeric elements holding text, by element" note="Rows in pattern where the element is defined as a number but attributeid is not one." theme={theme} sql={TEXT_NUMBERS_SQL} head={["Element", "Rows", "Different values", "Examples"]} numeric={[1, 2]} pick={(r) => [S(r.element), N(r.n), N(r.different_values), S(r.examples)]} empty="Every numeric element holds numbers." />;
}

