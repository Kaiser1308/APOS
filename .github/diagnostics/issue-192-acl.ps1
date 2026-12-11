param([Parameter(Mandatory=$true)][ValidateSet('protect','save','deny','restore','verify')][string]$Mode,
      [Parameter(Mandatory=$true)][string]$FilePath,
      [Parameter(Mandatory=$true)][string]$Snapshot,
      [string]$Sid)
$ErrorActionPreference = 'Stop'
$section = [System.Security.AccessControl.AccessControlSections]::Access
if ($Mode -eq 'protect') {
  $acl = Get-Acl -LiteralPath $FilePath
  $acl.SetAccessRuleProtection($true, $true)
  Set-Acl -LiteralPath $FilePath -AclObject $acl
  $check = Get-Acl -LiteralPath $FilePath
  if (-not $check.AreAccessRulesProtected) { throw 'DACL protection not applied' }
  if (@($check.Access | Where-Object { $_.IsInherited }).Count -ne 0) { throw 'DACL still has inherited ACEs' }
} elseif ($Mode -eq 'save') {
  $acl = Get-Acl -LiteralPath $FilePath
  if (-not $acl.AreAccessRulesProtected) { throw 'DACL is not protected before snapshot' }
  $sddl = $acl.GetSecurityDescriptorSddlForm($section)
  [System.IO.File]::WriteAllText($Snapshot, $sddl, [System.Text.Encoding]::UTF8)
} elseif ($Mode -eq 'deny') {
  if (-not $Sid) { throw 'SID required for deny' }
  $acl = Get-Acl -LiteralPath $FilePath
  if (-not $acl.AreAccessRulesProtected) { throw 'DACL is not protected before deny' }
  $identity = [System.Security.Principal.SecurityIdentifier]::new($Sid)
  $rights = [System.Security.AccessControl.FileSystemRights]::WriteData -bor [System.Security.AccessControl.FileSystemRights]::AppendData
  $deny = [System.Security.AccessControl.FileSystemAccessRule]::new($identity, $rights, [System.Security.AccessControl.AccessControlType]::Deny)
  $acl.AddAccessRule($deny)
  Set-Acl -LiteralPath $FilePath -AclObject $acl
} elseif ($Mode -eq 'restore') {
  $sddl = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)
  $acl = Get-Acl -LiteralPath $FilePath
  $acl.SetSecurityDescriptorSddlForm($sddl, $section)
  Set-Acl -LiteralPath $FilePath -AclObject $acl
} else {
  $expected = [System.IO.File]::ReadAllText($Snapshot, [System.Text.Encoding]::UTF8)
  $acl = Get-Acl -LiteralPath $FilePath
  if (-not $acl.AreAccessRulesProtected) { throw 'DACL protection lost after restore' }
  if (@($acl.Access | Where-Object { $_.IsInherited }).Count -ne 0) { throw 'DACL inherited ACE after restore' }
  $actual = $acl.GetSecurityDescriptorSddlForm($section)
  if ($actual -cne $expected) { throw "DACL mismatch: expected $expected; actual $actual" }
}
