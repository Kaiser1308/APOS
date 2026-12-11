param([Parameter(Mandatory=$true)][ValidateSet('save','restore','verify')][string]$Mode,
      [Parameter(Mandatory=$true)][string]$FilePath,
      [Parameter(Mandatory=$true)][string]$Snapshot)
$ErrorActionPreference = 'Stop'
$section = [System.Security.AccessControl.AccessControlSections]::Access
if ($Mode -eq 'save') {
  $acl = Get-Acl -LiteralPath $FilePath
  $sddl = $acl.GetSecurityDescriptorSddlForm($section)
  [System.IO.File]::WriteAllText($Snapshot, $sddl, [System.Text.Encoding]::UTF8)
} elseif ($Mode -eq 'restore') {
  $sddl = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)
  $acl = Get-Acl -LiteralPath $FilePath
  $acl.SetSecurityDescriptorSddlForm($sddl, $section)
  Set-Acl -LiteralPath $FilePath -AclObject $acl
} else {
  $expected = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)
  $actual = (Get-Acl -LiteralPath $FilePath).GetSecurityDescriptorSddlForm($section)
  if ($actual -cne $expected) { throw "DACL mismatch: expected $expected; actual $actual" }
}
