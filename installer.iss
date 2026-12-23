#define MyAppName "Save-Bridge-VI"
#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#define MyAppExeName "SaveBridgeVI.exe"

[Setup]
AppId={{8F3B2E1A-6C4D-4E9B-A123-7D8E9F0A1B2C}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
VersionInfoProductTextVersion={#MyAppVersion}
VersionInfoDescription={#MyAppName} Setup ({#MyAppVersion})
#ifdef MyAppNumericVersion
VersionInfoVersion={#MyAppNumericVersion}
#endif
AppPublisher=Prongol-US
AppPublisherURL=https://github.com/Prongol-US/Save-Bridge-VI
DefaultDirName={localappdata}\Programs\SaveBridgeVI
DefaultGroupName={#MyAppName}
PrivilegesRequired=lowest
OutputDir=release
OutputBaseFilename=SaveBridgeVI-Setup
SetupIconFile=build\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no

[Files]
Source: "release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Dirs]
; Ensure LocalAppData folders exist and are never wiped on uninstall or upgrade
Name: "{localappdata}\SaveBridgeVI"; Flags: uninsneveruninstall
Name: "{localappdata}\SaveBridgeVI\backups"; Flags: uninsneveruninstall
Name: "{localappdata}\SaveBridgeVI\tools"; Flags: uninsneveruninstall

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"; Flags: unchecked

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent
