# One-step Cloudflare Workers + D1 + R2 Setup & Deployment Script
# Run from the cloudflare-backend directory in PowerShell: .\deploy.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "`n=== 1. Checking Cloudflare Login ===" -ForegroundColor Cyan
wrangler whoami
if ($LASTEXITCODE -ne 0) {
  Write-Host "Opening Cloudflare login in your browser..." -ForegroundColor Yellow
  wrangler login
}

Write-Host "`n=== 2. Creating/Locating D1 Database (tradicion-inventory-db) ===" -ForegroundColor Cyan
$d1ListJson = wrangler d1 list --json | ConvertFrom-Json
$existingDb = $d1ListJson | Where-Object { $_.name -eq "tradicion-inventory-db" } | Select-Object -First 1

if (-not $existingDb) {
  Write-Host "Creating D1 database 'tradicion-inventory-db'..." -ForegroundColor Yellow
  wrangler d1 create tradicion-inventory-db | Out-Host
  $d1ListJson = wrangler d1 list --json | ConvertFrom-Json
  $existingDb = $d1ListJson | Where-Object { $_.name -eq "tradicion-inventory-db" } | Select-Object -First 1
}

$dbId = $existingDb.uuid
if (-not $dbId) {
  throw "Failed to determine D1 database UUID."
}
Write-Host "Using D1 Database ID: $dbId" -ForegroundColor Green

# Update wrangler.toml with real database_id
$tomlPath = Join-Path $PSScriptRoot "wrangler.toml"
$tomlContent = Get-Content $tomlPath -Raw
$tomlContent = $tomlContent -replace 'database_id\s*=\s*"[^"]*"', "database_id = `"$dbId`""
Set-Content -Path $tomlPath -Value $tomlContent -NoNewline

Write-Host "`n=== 3. Creating/Verifying R2 Bucket (tradicion-inventory-pics) ===" -ForegroundColor Cyan
wrangler r2 bucket create tradicion-inventory-pics 2>$null
Write-Host "R2 bucket ready." -ForegroundColor Green

Write-Host "`n=== 4. Initializing Remote D1 Schema & Seeding 1,551 Items + 36 Performers ===" -ForegroundColor Cyan
wrangler d1 execute tradicion-inventory-db --remote --file=./schema.sql
wrangler d1 execute tradicion-inventory-db --remote --file=./seed.sql

Write-Host "`n=== 5. Deploying Cloudflare Worker ===" -ForegroundColor Cyan
$deployOutput = wrangler deploy 2>&1 | Tee-Object -Variable deployLines
$deployOutput | Out-Host

$workerUrl = ($deployLines | Select-String -Pattern "https://[a-zA-Z0-9.-]+\.workers\.dev" | ForEach-Object { $_.Matches[0].Value } | Select-Object -First 1)
if ($workerUrl) {
  Write-Host "`nDeployed Worker URL: $workerUrl" -ForegroundColor Green
  $htmlPath = Join-Path $PSScriptRoot "..\ai_studio_standalone_index.html"
  if (Test-Path $htmlPath) {
    $html = Get-Content $htmlPath -Raw
    $html = $html -replace 'const CLOUDFLARE_API_URL = "[^"]*";', "const CLOUDFLARE_API_URL = `"$workerUrl`";"
    Set-Content -Path $htmlPath -Value $html -NoNewline
    Write-Host "Updated CLOUDFLARE_API_URL inside ai_studio_standalone_index.html automatically!" -ForegroundColor Green
  }
}

Write-Host "`n=== Optional: Enable Daily Email Digest via Resend ===" -ForegroundColor Yellow
Write-Host "Run: wrangler secret put RESEND_API_KEY" -ForegroundColor White
Write-Host "Done! Your Tradicion Inventory backend is live on Cloudflare." -ForegroundColor Green
