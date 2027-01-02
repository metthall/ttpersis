// Yalnız Access-Raporlama işlevi yüklenir; gerçek Node/DB/menü çalıştırılmaz.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it.skipIf(process.platform !== "win32")("Access menüsü sırları argümana yazmaz; başarı/hata/uyuşmazlık/kapatmada ortamı geri yükler", { timeout: 60_000 }, () => {
  const komut = `
    $ErrorActionPreference = 'Stop'
    $tokens=$null; $hatalar=$null
    $agac=[Management.Automation.Language.Parser]::ParseFile($env:ACCESS_TEST_BETIK,[ref]$tokens,[ref]$hatalar)
    if($hatalar.Count){throw 'PowerShell sozdizimi hatali'}
    $islev=$agac.Find({param($x) $x -is [Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -eq 'Access-Raporlama'},$true)
    . ([scriptblock]::Create($islev.Extent.Text))
    $script:Repo=$env:ACCESS_TEST_DEPO; $script:DbYonetici='ornek_yonetici'
    function Baslik($s){}
    function Hata($s){$script:HataSayisi++}
    function Read-Host { param([string]$Prompt,[switch]$AsSecureString)
      if(-not $script:Yanitlar.Count){throw 'Beklenmeyen soru'}
      $s=$script:Yanitlar.Dequeue()
      if($AsSecureString){return ConvertTo-SecureString $s -AsPlainText -Force}; return $s
    }
    function node {
      $script:Cagri++
      if($args.Count -ne 4 -or $args[0] -ne '--import' -or $args[1] -ne 'tsx'){throw 'Argumanlar hatali'}
      if(($args -join ' ') -match 'Uydurma'){throw 'Parola argumanda'}
      if($env:TT_DB_ADMIN_PASSWORD -ne 'UydurmaYonetici_123456'){throw 'Yonetici parolasi aktarilmadi'}
      if($script:Senaryo -eq 'kapat'){
        if($args[3] -ne 'kapat' -or $env:TT_ACCESS_PASSWORD){throw 'Kapatma bilgisi hatali'}
      } else {
        if($env:TT_ACCESS_PASSWORD -ne 'UydurmaAccess_1234567890' -or $env:TT_ACCESS_COMPANIES -ne '1,2' -or $env:TT_ACCESS_SALARY -ne '1'){throw 'Kapsam aktarilmadi'}
      }
      if($script:Senaryo -eq 'hata'){$global:LASTEXITCODE=1}else{$global:LASTEXITCODE=0}
    }
    $adlar=@('TT_DB_ADMIN_USER','TT_DB_ADMIN_PASSWORD','TT_ACCESS_ROLE','TT_ACCESS_PASSWORD','TT_ACCESS_COMPANIES','TT_ACCESS_SALARY')
    foreach($ad in $adlar){[Environment]::SetEnvironmentVariable($ad,'onceki','Process')}
    foreach($script:Senaryo in @('basari','hata','uyusmazlik','kapat')){
      $script:Cagri=0; $script:HataSayisi=0; $script:Yanitlar=New-Object 'System.Collections.Generic.Queue[string]'
      if($script:Senaryo -eq 'kapat'){$cevaplar=@('tt_access_deneme','ornek_yonetici','UydurmaYonetici_123456')}
      else{$ikinci='UydurmaAccess_1234567890';if($script:Senaryo -eq 'uyusmazlik'){$ikinci='FarkliUydurma_123456789'}
        $cevaplar=@('tt_access_deneme','1,2','e','UydurmaAccess_1234567890',$ikinci,'ornek_yonetici','UydurmaYonetici_123456')}
      foreach($y in $cevaplar){$script:Yanitlar.Enqueue($y)}
      $kaldi=$false
      try{if($script:Senaryo -eq 'kapat'){Access-Raporlama 'kapat'}else{Access-Raporlama 'kur'}}catch{$kaldi=$true}
      if($kaldi -ne ($script:Senaryo -eq 'hata')){throw 'Hata sonucu hatali'}
      $beklenen=1;if($script:Senaryo -eq 'uyusmazlik'){$beklenen=0}
      if($script:Cagri -ne $beklenen){throw 'Beklenmeyen alt surec'}
      foreach($ad in $adlar){if([Environment]::GetEnvironmentVariable($ad,'Process') -ne 'onceki'){throw 'Ortam geri yuklenmedi'}}
    }
    Write-Output 'TAMAM'
  `;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TT_|PG)/i.test(k) && k.toLowerCase() !== "psmodulepath"));
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", komut], {
    env: { ...env, ACCESS_TEST_BETIK: fileURLToPath(new URL("../../../ops/ttpersis.ps1", import.meta.url)), ACCESS_TEST_DEPO: fileURLToPath(new URL("../../..", import.meta.url)) },
    encoding: "utf8", windowsHide: true, timeout: 55_000,
  });
  expect(r.error).toBeUndefined();
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(r.stdout.trim()).toBe("TAMAM");
});
