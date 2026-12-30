# Pasta dos modelos do Ollama. Sem IAM_PATH apenas lê; com IAM_PATH valida, copia (IAM_COPY=1) e grava.
# IAM_PATH=default volta ao padrão. Nunca apaga nem sobrescreve modelos e nunca reinicia o Ollama.
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$standard = Join-Path $env:USERPROFILE '.ollama\models'
function Get-Configured {
    foreach ($scope in 'User', 'Machine') {
        $value = [Environment]::GetEnvironmentVariable('OLLAMA_MODELS', $scope)
        if ($value) { return $value }
    }
    $standard
}
function Get-Files($folder) {
    # Downloads incompletos ficam de fora.
    @(Get-ChildItem -LiteralPath $folder -Recurse -File -ErrorAction SilentlyContinue | Where-Object Name -NotLike '*-partial*')
}
try {
    $source = if ($env:IAM_FROM) { $env:IAM_FROM } else { Get-Configured }
    if ($env:IAM_PATH) {
        $reset = $env:IAM_PATH -eq 'default'
        $target = if ($reset) { $standard } else { $env:IAM_PATH }
        if ($target -notmatch '^[a-zA-Z]:[\\/]') { throw 'Escolha uma pasta em um disco deste PC.' }
        $target = [IO.Path]::GetFullPath($target).TrimEnd('\')
        if ($target.Length -lt 4) { throw 'Escolha uma pasta, não a raiz do disco.' }
        $drive = [IO.DriveInfo]::new($target.Substring(0, 2))
        if (!$drive.IsReady -or $drive.DriveType -ne 'Fixed') { throw 'Escolha uma pasta em um disco fixo deste PC.' }
        if ($drive.DriveFormat -like 'FAT*') { throw 'Este disco não aceita arquivos maiores que 4 GB. Escolha outro.' }
        try {
            [void][IO.Directory]::CreateDirectory($target)
            $probe = Join-Path $target ".iamaster-$([guid]::NewGuid().ToString('N'))"
            [IO.File]::WriteAllText($probe, '')
            [IO.File]::Delete($probe)
        } catch { throw 'O IAMaster não consegue gravar nesta pasta. Escolha outra.' }
        $from = [IO.Path]::GetFullPath($source).TrimEnd('\')
        if ($env:IAM_COPY -eq '1' -and $from -ne $target -and (Test-Path -LiteralPath $from)) {
            if ("$target\".StartsWith("$from\", 'OrdinalIgnoreCase')) { throw 'Escolha uma pasta fora da pasta atual dos modelos.' }
            $need = [long](Get-Files $from | Measure-Object Length -Sum).Sum
            if ($need + 1GB -gt $drive.AvailableFreeSpace) { throw 'Não há espaço livre para copiar os modelos.' }
            # /XC /XN /XO: o que já existe no destino não é sobrescrito.
            & "$env:SystemRoot\System32\robocopy.exe" $from $target /E /XJ /XC /XN /XO /XF '*-partial*' /R:2 /W:2 /NP /NJH /NJS /NFL /NDL | Out-Null
            if ($LASTEXITCODE -ge 8) { throw 'A cópia dos modelos falhou. A pasta configurada não mudou.' }
            foreach ($file in Get-Files $from) {
                $copy = Get-Item -LiteralPath ($target + $file.FullName.Substring($from.Length)) -ErrorAction SilentlyContinue
                if (!$copy -or ($file.DirectoryName -like '*\blobs' -and $copy.Length -ne $file.Length)) { throw 'A cópia dos modelos ficou incompleta. A pasta configurada não mudou.' }
            }
        }
        $value = if ($reset) { $null } else { $target }
        [Environment]::SetEnvironmentVariable('OLLAMA_MODELS', $value, 'User')
    }
    $configured = Get-Configured
    $free = $null
    if ($configured -match '^[a-zA-Z]:') { $free = [IO.DriveInfo]::new($configured.Substring(0, 2)).AvailableFreeSpace }
    @{ configured = $configured; standard = $standard; free = $free; size = [long](Get-Files $source | Measure-Object Length -Sum).Sum } | ConvertTo-Json -Compress
} catch {
    @{ error = $_.Exception.Message } | ConvertTo-Json -Compress
}
