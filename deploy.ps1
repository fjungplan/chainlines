# deploy.ps1 — Emergency manual fallback only.
# Primary production deploys run via GitHub Actions when pushing a vMAJOR.MINOR.PATCH tag:
#   git checkout main; git pull; git tag v1.1.1; git push origin v1.1.1
#
# To use this fallback script, configure env vars (or an SSH config Host alias):
#   $env:CHAINLINES_DEPLOY_HOST = "<server-host-or-ssh-alias>"
#   $env:CHAINLINES_DEPLOY_USER = "deploy"   # non-root deploy user

param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^v\d+\.\d+\.\d+$')]
    [string]$Tag,
    [string]$DeployHost = $env:CHAINLINES_DEPLOY_HOST,
    [string]$DeployUser = $env:CHAINLINES_DEPLOY_USER
)

if (-not $DeployHost) {
    Write-Error "Missing deploy host. Set CHAINLINES_DEPLOY_HOST or pass -DeployHost (preferred: push tag $Tag to trigger GitHub Actions)."
    exit 1
}

$target = if ($DeployUser) { "${DeployUser}@${DeployHost}" } else { $DeployHost }
$expectedVersion = $Tag.TrimStart('v')

Write-Host "Checking local release parity for $Tag..." -ForegroundColor Cyan
python scripts/check_release_parity.py $Tag
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

Write-Host "Starting manual deployment of $Tag to $target..." -ForegroundColor Cyan
$remoteCmd = "set -euo pipefail; cd /var/www/chainlines; mkdir -p /var/backups/chainlines; BACKUP=/var/backups/chainlines/pre_deploy_${Tag}_`$(date -u +%Y%m%d_%H%M%S).sql.gz; docker compose exec -T postgres sh -c 'pg_dump -U `"`$POSTGRES_USER`" `"`$POSTGRES_DB`"' | gzip > `"`$BACKUP`"; test -s `"`$BACKUP`"; ls -1t /var/backups/chainlines/pre_deploy_*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f; git fetch --tags origin; git checkout --detach $Tag; docker compose up -d --build --wait; docker exec cycling_backend python -c `"import json,urllib.request; d=json.loads(urllib.request.urlopen('http://127.0.0.1:8000/').read()); assert d['version']=='$expectedVersion', d; h=urllib.request.urlopen('http://127.0.0.1:8000/health'); assert h.status==200; print('OK v$expectedVersion')`""

ssh $target $remoteCmd

if ($LASTEXITCODE -eq 0) {
    Write-Host "Deployment of $Tag successful." -ForegroundColor Green
} else {
    Write-Host "Deployment failed. Check the logs above." -ForegroundColor Red
    exit $LASTEXITCODE
}
