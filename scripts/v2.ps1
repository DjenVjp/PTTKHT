param(
    [Parameter(Mandatory)][ValidateSet('Init','Build','Start','Stop','Status','Check','Accounts','DemoData')][string]$Action,
    [ValidateSet('Realistic','Legacy')][string]$Dataset = 'Realistic',
    [string]$PostgresBin,
    [string]$NodeDirectory
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$local = Join-Path $root '.local'
$runtime = Join-Path $local $(if ($Dataset -eq 'Realistic') { 'v24' } else { 'v2' })
$data = Join-Path $runtime 'pgdata'
$site = Join-Path $runtime 'site'
$siteLocal = Join-Path $site '.local'
$temp = Join-Path $runtime 'temp'
$processFile = Join-Path $runtime 'http-process.json'
$deps = Join-Path $root 'node_modules'
$portableNode = Join-Path $local 'tools\node\node.exe'

function Resolve-PostgresBin([string]$supplied) {
    if ($supplied) {
        $resolved = (Resolve-Path -LiteralPath $supplied -ErrorAction Stop).Path
        foreach ($exe in @('initdb.exe', 'pg_ctl.exe', 'psql.exe')) {
            if (!(Test-Path -LiteralPath (Join-Path $resolved $exe) -PathType Leaf)) {
                throw "Thư mục PostgreSQL thiếu ${exe}: $resolved"
            }
        }
        return $resolved
    }
    $fromPath = Get-Command pg_ctl.exe -CommandType Application -ErrorAction SilentlyContinue
    if ($fromPath) {
        $dir = Split-Path -Parent $fromPath.Source
        if ((Test-Path -LiteralPath (Join-Path $dir 'initdb.exe') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $dir 'psql.exe') -PathType Leaf)) {
            return $dir
        }
    }
    $programRoots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | Select-Object -Unique
    $candidates = foreach ($base in $programRoots) {
        $pgRoot = Join-Path $base 'PostgreSQL'
        if (Test-Path -LiteralPath $pgRoot -PathType Container) {
            Get-ChildItem -LiteralPath $pgRoot -Directory -ErrorAction SilentlyContinue |
                Sort-Object { if ($_.Name -match '^\d+') { [int]$Matches[0] } else { 0 } } -Descending |
                ForEach-Object { Join-Path $_.FullName 'bin' }
        }
    }
    foreach ($dir in $candidates) {
        if ((Test-Path -LiteralPath (Join-Path $dir 'initdb.exe') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $dir 'pg_ctl.exe') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $dir 'psql.exe') -PathType Leaf)) {
            return $dir
        }
    }
    throw 'Không tìm thấy PostgreSQL (initdb.exe, pg_ctl.exe, psql.exe) trong PATH hoặc Program Files. Hãy cài PostgreSQL hoặc truyền -PostgresBin "<đường dẫn tới thư mục bin>".'
}

$node = if ($NodeDirectory) {
    (Resolve-Path -LiteralPath (Join-Path $NodeDirectory 'node.exe')).Path
} elseif (Test-Path -LiteralPath $portableNode -PathType Leaf) {
    $portableNode
} else {
    (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
}
$next = Join-Path $deps 'next\dist\bin\next'
$prisma = Join-Path $deps 'prisma\build\index.js'
$tsx = Join-Path $deps 'tsx\dist\cli.mjs'
$pgBinDir = if ($Action -eq 'Accounts') { $null } else { Resolve-PostgresBin $PostgresBin }
$pgctl = if ($pgBinDir) { Join-Path $pgBinDir 'pg_ctl.exe' } else { $null }
$psql = if ($pgBinDir) { Join-Path $pgBinDir 'psql.exe' } else { $null }

if ($Dataset -eq 'Realistic') {
    $pgPort = 55464
    $httpPort = 4364
    $db = 'quanlyphatnguoi_v24'
    $role = 'qlpn_v24_app'
    $bootstrap = 'qlpn_v24_bootstrap'
    $cluster = 'qlpn-v24'
    $uploads = 'uploads-v24'
} else {
    $pgPort = 55460
    $httpPort = 4360
    $db = 'quanlyphatnguoi_v2'
    $role = 'qlpn_v2_app'
    $bootstrap = 'qlpn_v2_bootstrap'
    $cluster = 'qlpn-v2'
    $uploads = 'uploads-v2'
}
$origin = "http://127.0.0.1:$httpPort"

function Assert-PlainPath([string]$path) {
    if ((Test-Path -LiteralPath $path) -and ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Đường dẫn bị chuyển hướng: $path"
    }
}

function Assert-Dependencies {
    foreach ($required in @($next, $prisma, $tsx)) {
        if (!(Test-Path -LiteralPath $required -PathType Leaf)) {
            throw 'Chưa cài đặt node_modules. Hãy chạy "npm ci" tại thư mục gốc dự án trước.'
        }
    }
}

function Test-Port([int]$port) {
    return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port)
}

function Read-Secret([string]$name) {
    $path = Join-Path $runtime "$name.dpapi"
    Assert-PlainPath $path
    $secure = (Get-Content -Raw -LiteralPath $path).Trim() | ConvertTo-SecureString
    try { [Net.NetworkCredential]::new('', $secure).Password } finally { $secure.Dispose() }
}

function New-Secret([string]$name, [string]$fixedValue = '') {
    $path = Join-Path $runtime "$name.dpapi"
    Assert-PlainPath $path
    if (Test-Path -LiteralPath $path) { return }
    if ($fixedValue) {
        $secret = $fixedValue
    } else {
        $bytes = New-Object byte[] 24
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $secret = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
    ConvertTo-SecureString $secret -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $path
}

function Invoke-Sql([string]$login, [string]$database, [string]$sql) {
    $prior = $env:PGPASSWORD
    try {
        $env:PGPASSWORD = Read-Secret $login
        $result = $sql | & $psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $pgPort -U $login -d $database -At
        if ($LASTEXITCODE -ne 0) { throw 'Lệnh PostgreSQL thất bại.' }
        $result
    } finally { $env:PGPASSWORD = $prior }
}

function Assert-Postmaster {
    $pidPath = Join-Path $data 'postmaster.pid'
    Assert-PlainPath $pidPath
    $info = @(Get-Content -LiteralPath $pidPath)
    if ($info.Count -lt 6 -or $info[1].Replace('/','\') -ne $data -or $info[3] -ne "$pgPort" -or $info[5] -ne '127.0.0.1') {
        throw 'PostgreSQL sai data directory hoặc cổng cục bộ.'
    }
}

function Assert-Target([string]$login, [string]$database) {
    Assert-Postmaster
    $target = Invoke-Sql $login $database "SELECT current_user,session_user,host(inet_server_addr()),inet_server_port(),current_database(),current_schema(),current_setting('cluster_name')"
    if ($target -ne "$login|$login|127.0.0.1|$pgPort|$database|public|$cluster") { throw 'Kết nối SQL sai đích cục bộ.' }
}

function Start-Database {
    & $pgctl status -D $data *> $null
    if ($LASTEXITCODE -ne 0) {
        if (Test-Port $pgPort) { throw "Cổng $pgPort đã được sử dụng." }
        $serverLog = Join-Path $runtime 'postgres.log'
        Assert-PlainPath $serverLog
        $control = Start-Process -FilePath $pgctl -ArgumentList @('start', '-D', ('"' + $data + '"'),
            '-l', ('"' + $serverLog + '"'), '-o', ('"-h 127.0.0.1 -p ' + $pgPort + ' -c cluster_name=' + $cluster + '"'),
            '-w', '-t', '30') -WindowStyle Hidden -PassThru
        if (!$control.WaitForExit(35000) -or $control.ExitCode -ne 0) {
            throw 'Khởi động PostgreSQL thất bại. Xem postgres.log.'
        }
    }
    Assert-Postmaster
}

function Initialize-Database {
    if (!(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION'))) {
        if ((Test-Path -LiteralPath $data) -or (Test-Port $pgPort) -or (Test-Port $httpPort)) {
            throw "Cần thư mục PG mới và hai cổng $pgPort, $httpPort chưa được sử dụng."
        }
        foreach ($name in @($bootstrap, $role)) { New-Secret $name }
        New-Secret 'staff' $(if ($Dataset -eq 'Realistic') { '123456' } else { '' })
        $passwordFile = Join-Path $runtime 'initdb-password.tmp'
        Assert-PlainPath $passwordFile
        try {
            [IO.File]::WriteAllText($passwordFile, (Read-Secret $bootstrap))
            & (Join-Path $pgBinDir 'initdb.exe') -D $data -U $bootstrap --auth=scram-sha-256 --pwfile=$passwordFile --locale=C --encoding=UTF8 *> (Join-Path $runtime 'initdb.log')
            if ($LASTEXITCODE -ne 0) { throw 'initdb thất bại. Xem initdb.log.' }
        } finally {
            if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
        }
    }
    Start-Database
    Assert-Target $bootstrap 'postgres'
    if ((Invoke-Sql $bootstrap 'postgres' "SELECT count(*) FROM pg_roles WHERE rolname = '$role'") -eq '0') {
        Invoke-Sql $bootstrap 'postgres' "SET log_min_error_statement TO 'panic'; CREATE ROLE $role LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$(Read-Secret $role)';" | Out-Null
    }
    if ((Invoke-Sql $bootstrap 'postgres' "SELECT count(*) FROM pg_database WHERE datname = '$db'") -eq '0') {
        Invoke-Sql $bootstrap 'postgres' "CREATE DATABASE $db OWNER $role;" | Out-Null
    }
    Assert-Target $role $db
}

function Set-SiteEnvironment {
    $env:QLPN_PROFILE = 'v2'
    $env:QLPN_V2_DATASET = if ($Dataset -eq 'Realistic') { 'realistic' } else { $null }
    $env:AUTH_ORIGIN = $origin
    $env:DATABASE_URL = "postgresql://${role}:$(Read-Secret $role)@127.0.0.1:$pgPort/${db}?schema=public"
    $env:QLPN_V2_STAFF_PASSWORD = $null
    $env:QLPN_V2_CITIZEN_PASSWORD = $null
    $env:QLPN_UC08_B2_QA = $null
    $env:QLPN_UC08_B2_CASES = $null
    $env:QLPN_UC08_B2_REVIEW_BINDINGS = $null
    $env:QLPN_UC12_LEGAL_QA = $null
    $env:QLPN_LEGAL_REVIEW_BINDINGS = $null
    $env:QLPN_LEGAL_LIFECYCLE_ACTIVATION_FILE = $null
    $env:NEXT_TELEMETRY_DISABLED = '1'
    $env:CHECKPOINT_DISABLE = '1'
    $env:APPDATA = ''
    $env:Path = "$(Split-Path -Parent $node);$env:Path"
    $env:TEMP = $temp
    $env:TMP = $temp
}

function Sync-Site {
    $null = New-Item -ItemType Directory -Path $siteLocal -Force
    $linkPath = Join-Path $site 'node_modules'
    if (!(Test-Path -LiteralPath $linkPath)) {
        $null = New-Item -ItemType Junction -Path $linkPath -Target $deps
    }
    $dependencyLink = Get-Item -LiteralPath $linkPath -Force
    $linkTarget = @($dependencyLink.Target)[0]
    if ($dependencyLink.LinkType -ne 'Junction' -or $linkTarget -ne $deps) { throw 'Junction node_modules sai đích.' }
    $paths = @('src','prisma','public','package.json','next.config.ts','postcss.config.mjs','prisma.config.ts','tsconfig.json','eslint.config.mjs')
    $hasGit = (Test-Path -LiteralPath (Join-Path $root '.git')) -and [bool](Get-Command git -ErrorAction SilentlyContinue)
    if ($hasGit) {
        $files = @(& git -C $root ls-files --cached --others --exclude-standard -- @paths)
        if ($LASTEXITCODE -ne 0 -or !$files.Count) { throw 'Không đọc được danh sách tệp dự án.' }
    } else {
        $files = @(foreach ($relative in $paths) {
            $source = Join-Path $root $relative
            Assert-PlainPath $source
            if (Test-Path -LiteralPath $source -PathType Container) {
                Get-ChildItem -LiteralPath $source -Recurse -File | ForEach-Object {
                    $_.FullName.Substring($root.Length).TrimStart('\', '/')
                }
            } elseif ((Test-Path -LiteralPath $source -PathType Leaf) -or $relative -ne 'public') {
                $relative
            }
        })
    }
    foreach ($relative in $files) {
        $source = Join-Path $root $relative
        $destination = Join-Path $site $relative
        Assert-PlainPath $source
        Assert-PlainPath $destination
        if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw "Tệp dự án không tồn tại: $relative" }
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
        Copy-Item -LiteralPath $source -Destination $destination -Force
    }
    Bind-PublicationMigrations
    if ($Dataset -eq 'Realistic') { Bind-V2WorkflowMigration }
}

function Bind-PublicationMigrations {
    foreach ($name in @('20261123000000_internal_publication_lifecycle','20261123010000_publication_revision_policy')) {
        $file = Join-Path $site "prisma\migrations\$name\migration.sql"
        $sql = [IO.File]::ReadAllText($file).Replace("`r`n", "`n")
        $before = @'
    IF current_database() <> 'quanlyphatnguoi_8d2_demo' OR current_user <> 'qlpn_8d2_app'
        OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
        OR inet_server_port() IS DISTINCT FROM 55432 THEN
'@
        $after = @"
    IF current_database() <> '$db' OR current_user <> '$role' OR session_user <> '$role'
        OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
        OR inet_server_port() IS DISTINCT FROM $pgPort OR current_schema() <> 'public'
        OR current_setting('cluster_name') <> '$cluster' THEN
"@
        $before = $before.Replace("`r`n", "`n")
        if ([regex]::Matches($sql, [regex]::Escape($before)).Count -ne 1) { throw "Chốt migration đã thay đổi: $name" }
        [IO.File]::WriteAllText($file, $sql.Replace($before, $after.Replace("`r`n", "`n")))
    }
}

function Bind-V2WorkflowMigration {
    $file = Join-Path $site 'prisma\migrations\20261203000000_v2_simple_workflow\migration.sql'
    $sql = [IO.File]::ReadAllText($file).Replace("`r`n", "`n")
    $before = @'
inet_server_port() = 55460
    AND current_database() = 'quanlyphatnguoi_v2'
    AND current_user = 'qlpn_v2_app' AND session_user = 'qlpn_v2_app'
    AND current_schema() = 'public' AND current_setting('cluster_name') = 'qlpn-v2'
'@
    $after = @"
inet_server_port() = $pgPort
    AND current_database() = '$db'
    AND current_user = '$role' AND session_user = '$role'
    AND current_schema() = 'public' AND current_setting('cluster_name') = '$cluster'
"@
    $before = $before.Replace("`r`n", "`n")
    if ([regex]::Matches($sql, [regex]::Escape($before)).Count -ne 1) { throw 'Chốt migration hồ sơ đã thay đổi.' }
    [IO.File]::WriteAllText($file, $sql.Replace($before, $after.Replace("`r`n", "`n")))
}

function Invoke-Node([string[]]$command) {
    Push-Location -LiteralPath $site
    try {
        & $node @command
        if ($LASTEXITCODE -ne 0) { throw "Lệnh thất bại ($LASTEXITCODE): $($command -join ' ')" }
    } finally { Pop-Location }
}

function Get-SiteProcess {
    if (!(Test-Path -LiteralPath $processFile)) { return }
    $record = Get-Content -Raw -LiteralPath $processFile | ConvertFrom-Json
    $app = Get-Process -Id $record.id -ErrorAction SilentlyContinue
    if ($app -and $app.Path -eq $node -and $app.StartTime.ToUniversalTime().Ticks.ToString() -eq $record.started) { $app }
}

function Assert-HttpListener([Diagnostics.Process]$app) {
    $listeners = @(& netstat.exe -ano -p tcp).Where({ $_ -match "^\s*TCP\s+\S+:${httpPort}\s+\S+\s+LISTENING\s+" })
    if (!$app -or $listeners.Count -ne 1 -or $listeners[0] -notmatch "^\s*TCP\s+127\.0\.0\.1:${httpPort}\s+\S+\s+LISTENING\s+$($app.Id)\s*$") {
        throw 'Listener HTTP không thuộc tiến trình ứng dụng đã ghi nhận.'
    }
}

function Assert-HttpProfile($response) {
    if ($response.StatusCode -ne 200 -or $response.Content -notmatch '<body[^>]+data-project-profile="v2"') {
        throw 'HTTP không phục vụ đúng ứng dụng. Xem http.log và http-error.log.'
    }
}

function Assert-Http([Diagnostics.Process]$app) {
    Assert-HttpListener $app
    Assert-HttpProfile (Invoke-WebRequest -Uri "$origin/login" -UseBasicParsing -TimeoutSec 5)
}

function Wait-Http([Diagnostics.Process]$app) {
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $lastError = 'Chưa có listener.'
    while ($deadline.Elapsed.TotalSeconds -lt 30) {
        if ($app.HasExited) { throw 'Next.js đã thoát. Xem http-error.log.' }
        if (Test-Port $httpPort) {
            Assert-HttpListener $app
            $response = $null
            try { $response = Invoke-WebRequest -Uri "$origin/login" -UseBasicParsing -TimeoutSec 2 }
            catch { $lastError = $_.Exception.Message }
            if ($response) { Assert-HttpProfile $response; return }
        }
        Start-Sleep -Milliseconds 300
    }
    throw "HTTP chưa sẵn sàng sau 30 giây. $lastError Xem http.log và http-error.log."
}

foreach ($path in @($local, $runtime, $data, $site, $siteLocal, (Join-Path $siteLocal $uploads), $temp, $processFile)) {
    Assert-PlainPath $path
}

switch ($Action) {
    'Accounts' {
        if ($Dataset -eq 'Realistic') {
            Write-Output ('canbo1 / ' + (Read-Secret 'staff'))
            Write-Output 'Cùng mật khẩu cán bộ: canbo2 đến canbo5'
        } else {
            Write-Output ('demo.canbo / ' + (Read-Secret 'staff'))
        }
        break
    }
    'Init' {
        Assert-Dependencies
        $null = New-Item -ItemType Directory -Path $temp -Force
        Initialize-Database
        Sync-Site
        Set-SiteEnvironment
        Invoke-Node @($prisma, 'migrate', 'deploy')
        Invoke-Node @($prisma, 'generate')
        New-Secret 'citizen'
        $env:QLPN_V2_STAFF_PASSWORD = Read-Secret 'staff'
        $env:QLPN_V2_CITIZEN_PASSWORD = Read-Secret 'citizen'
        Invoke-Node @($tsx, 'prisma/seed/v2.ts')
        break
    }
    'Build' {
        Assert-Dependencies
        if (Get-SiteProcess) { throw 'Dừng HTTP trước khi build lại.' }
        Start-Database
        Assert-Target $role $db
        Sync-Site
        Set-SiteEnvironment
        Invoke-Node @($prisma, 'generate')
        Invoke-Node @($next, 'build', '--webpack')
        break
    }
    'Check' {
        Assert-Dependencies
        Start-Database
        Assert-Target $role $db
        Sync-Site
        Set-SiteEnvironment
        Invoke-Node @($prisma, 'validate')
        Invoke-Node @($prisma, 'generate')
        Invoke-Node @($next, 'typegen')
        Invoke-Node @((Join-Path $deps 'typescript\bin\tsc'), '--noEmit')
        Invoke-Node @((Join-Path $deps 'eslint\bin\eslint.js'), '.', '--max-warnings=0')
        break
    }
    'Start' {
        Assert-Dependencies
        Start-Database
        Assert-Target $role $db
        $app = Get-SiteProcess
        if ($app) { Wait-Http $app; Write-Output "PASS $origin"; break }
        if (Test-Port $httpPort) { throw "Cổng $httpPort đã có listener." }
        if (!(Test-Path -LiteralPath (Join-Path $site '.next\BUILD_ID'))) { throw 'Cần chạy -Action Build trước.' }
        Set-SiteEnvironment

        $helper = Join-Path $PSScriptRoot 'v2-start-http.cjs'
        $outLog = Join-Path $runtime 'http.log'
        $errorLog = Join-Path $runtime 'http-error.log'
        $pidFile = Join-Path $runtime 'http-start.pid'
        foreach ($path in @($helper, $outLog, $errorLog, $pidFile)) { Assert-PlainPath $path }
        $arguments = @($helper, $next, $site, "$httpPort", $outLog, $errorLog, $pidFile) |
            ForEach-Object { '"' + $_ + '"' }
        $launcher = Start-Process -FilePath $node -ArgumentList $arguments -WindowStyle Hidden -PassThru
        if (!$launcher.WaitForExit(10000) -or $launcher.ExitCode -ne 0) {
            throw 'Không khởi chạy được HTTP. Xem http-error.log.'
        }
        $appId = (Get-Content -Raw -LiteralPath $pidFile).Trim()
        if ($appId -notmatch '^\d+$') { throw 'Không đọc được PID của tiến trình HTTP.' }
        $app = Get-Process -Id $appId -ErrorAction SilentlyContinue
        if (!$app -or $app.Path -ne $node) { throw 'Next.js đã thoát. Xem http-error.log.' }
        @{ id = $app.Id; started = $app.StartTime.ToUniversalTime().Ticks.ToString() } |
            ConvertTo-Json -Compress | Set-Content -LiteralPath $processFile
        Wait-Http $app
        Write-Output "PASS $origin"
        break
    }
    'DemoData' {
        if ($Dataset -ne 'Realistic') {
            throw 'Chức năng nạp 52 hồ sơ mẫu chỉ dùng cho -Dataset Realistic.'
        }
        Assert-Dependencies
        Start-Database
        Assert-Target $role $db
        Sync-Site
        Set-SiteEnvironment
        $env:QLPN_V2_STAFF_PASSWORD = Read-Secret 'staff'
        $env:QLPN_V2_CITIZEN_PASSWORD = Read-Secret 'citizen'
        Invoke-Node @($tsx, 'prisma/seed/realistic.ts')
        break
    }
    'Status' {
        if (Test-Port $pgPort) {
            Assert-Target $role $db
            $migrationCount = Invoke-Sql $role $db 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'
            Write-Output "PostgreSQL 127.0.0.1:$pgPort/$db · migrations $migrationCount"
        } else { Write-Output 'PostgreSQL đã dừng.' }
        if (Test-Port $httpPort) { Assert-Http (Get-SiteProcess); Write-Output "HTTP $origin" }
        else { Write-Output 'HTTP đã dừng.' }
        break
    }
    'Stop' {
        $app = Get-SiteProcess
        if ($app) {
            Stop-Process -InputObject $app
            if (!$app.WaitForExit(10000)) { throw 'Tiến trình HTTP chưa dừng.' }
        }
        if (Test-Port $pgPort) {
            Assert-Target $role $db
            & $pgctl stop -D $data -m fast -w -t 30
            if ($LASTEXITCODE -ne 0) { throw 'Dừng PostgreSQL thất bại.' }
        }
        break
    }
}
