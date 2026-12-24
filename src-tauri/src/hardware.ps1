# Only return hardware descriptions and capacities, never paths or device identifiers.
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$system = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1
$cards = Get-CimInstance Win32_VideoController
$gpu = $cards.Name -join ', '
$memory = (Get-CimInstance Win32_PhysicalMemory | Measure-Object -Property Capacity -Sum).Sum
if (!$memory) { $memory = $system.TotalVisibleMemorySize * 1KB }
$models = [Environment]::GetEnvironmentVariable('OLLAMA_MODELS', 'User')
if (!$models) { $models = $env:OLLAMA_MODELS }
if (!$models) { $models = $env:USERPROFILE }
function Get-LocalDriveInfo($folder) {
    if ($folder -notmatch '^[a-zA-Z]:[\\/]') { return $null }
    $drive = [IO.DriveInfo]::new($folder.Substring(0,2))
    if ($drive.DriveType -ne 'Fixed' -or !$drive.IsReady) { return $null }
    @{ drive = $drive.Name.Substring(0,2); free = $drive.AvailableFreeSpace }
}
@{
    ram = [long]$memory
    cpu = ([string]$cpu.Name).Trim()
    gpu = $gpu
    driver = $cards.DriverVersion -join ', '
    motherboard = "$($board.Manufacturer) $($board.Product)"
    bios = "$($bios.Manufacturer) $($bios.SMBIOSBIOSVersion) $($bios.ReleaseDate.ToString('yyyy-MM-dd'))"
    build = [int]$system.BuildNumber
    os = $system.Caption
    models = Get-LocalDriveInfo $models
    app = Get-LocalDriveInfo $env:LOCALAPPDATA
    ollama = (Test-Path -LiteralPath "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe") -or [bool](Get-Command ollama.exe -CommandType Application)
} | ConvertTo-Json -Compress
