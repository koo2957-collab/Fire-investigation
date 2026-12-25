# 중계 서버(fire-damage-relay)에 인증키 넣기. 키는 화면·파일에 남기지 않고 Cloudflare 비밀값으로만 보낸다.
$env:Path = "C:\Program Files\nodejs;$env:Path"
$env:WRANGLER_SEND_METRICS = "false"; $env:WRANGLER_HIDE_BANNER = "true"
Set-Location $PSScriptRoot

function Send-Secret($name, $value) {
  $value | & npx.cmd --yes wrangler@latest secret put $name | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Host "  저장했습니다." -ForegroundColor Green } else { Write-Host "  저장하지 못했습니다. 위 오류를 알려 주세요." -ForegroundColor Red }
}

Write-Host ""
Write-Host "=== 화재피해액 계산기 - 인증키 넣기 ===" -ForegroundColor Yellow
Write-Host "키를 복사한 뒤 마우스 오른쪽 단추(또는 Ctrl+V)로 붙여 넣고 Enter."
Write-Host "글자는 * 로만 보입니다. 아직 없는 키는 그냥 Enter를 누르면 건너뜁니다."
Write-Host ""
$keys = @(
  @("JUSO_KEY", "1. 도로명주소 검색 API 승인키"),
  @("DATA_GO_KR_KEY", "2. 공공데이터포털 일반 인증키 (Decoding)"),
  @("VWORLD_KEY", "3. 브이월드 인증키 (없으면 Enter)")
)
foreach ($k in $keys) {
  $s = Read-Host $k[1] -AsSecureString
  $v = (New-Object System.Net.NetworkCredential("", $s)).Password.Trim()
  if ($v) { Send-Secret $k[0] $v } else { Write-Host "  건너뜀" -ForegroundColor DarkGray }
}

# 접근코드: 처음 한 번만 만든다. 이 코드를 넣은 앱만 중계 서버를 쓸 수 있다.
$list = (& npx.cmd --yes wrangler@latest secret list | Out-String)
if ($list -match "APP_TOKEN") {
  Write-Host ""; Write-Host "접근코드는 이미 있습니다. 전에 적어 둔 코드를 그대로 쓰세요."
  $again = Read-Host "잊어버려서 새로 만들려면 y, 아니면 Enter"
} else { $again = "y" }
if ($again -eq "y") {
  $abc = "abcdefghjkmnpqrstuvwxyz23456789"; $b = New-Object byte[] 16
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($b)
  $code = -join ($b | ForEach-Object { $abc[$_ % $abc.Length] })
  Write-Host ""; Write-Host "접근코드를 만들어 저장합니다."
  Send-Secret "APP_TOKEN" $code
  Write-Host ""; Write-Host "  접근코드:  $code" -ForegroundColor Cyan
  Write-Host "  앱의 설정 화면에 넣을 코드입니다. 적어 두세요. 채팅에는 적지 마세요."
}
Write-Host ""
Read-Host "끝났습니다. Enter를 누르면 창이 닫힙니다"
