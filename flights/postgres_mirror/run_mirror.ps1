# Mirror the vpic schema from your local Postgres into MotherDuck.
# Uses MotherDuck's flight-postgres-ingest recipe (flight.py, unchanged) run locally.
#
# Run from anywhere (it switches to its own folder):
#     powershell -ExecutionPolicy Bypass -File .\flights\postgres_mirror\run_mirror.ps1
#
# The password and token are typed at hidden prompts and live only in this
# PowerShell process. Nothing is written to disk.

# --- Postgres source (edit if yours differ) ---------------------------------
$env:PGHOST     = "localhost"
$env:PGPORT     = "5432"
$env:PGDATABASE = "vPIC_database"
$env:PGUSER     = "vpic_reader"      # the read-only role; "postgres" also works
$env:PGSSLMODE  = "disable"          # local Postgres without TLS

# --- What to copy and where -------------------------------------------------
$env:TARGET_DATABASE  = "vpic_mirror"   # created in MotherDuck if it doesn't exist
$env:INCLUDED_SCHEMAS = "vpic"          # all 97 tables in the vpic schema
$env:CHECK_ROW_COUNTS = "true"          # recount each table in Postgres after the copy

# --- Secrets, asked for at hidden prompts -----------------------------------
function Read-Secret($prompt) {
    $s = Read-Host -AsSecureString $prompt
    $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
$env:PGPASSWORD = Read-Secret "Password for Postgres user $($env:PGUSER)"
if (-not $env:MOTHERDUCK_TOKEN) {
    $env:MOTHERDUCK_TOKEN = Read-Secret "MotherDuck token"
}

# --- Install the two Python packages once, then run --------------------------
Push-Location $PSScriptRoot
python -m pip install --quiet -r requirements.txt
python flight.py
$code = $LASTEXITCODE
Pop-Location

Remove-Item Env:PGPASSWORD, Env:MOTHERDUCK_TOKEN -ErrorAction SilentlyContinue
exit $code
