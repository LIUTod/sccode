; Added to the Windows installer. Uninstalling (not updating) takes away what the app put outside its own folder: the
; entry that keeps the service after login. The person's data (their home, the window's settings) stays.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.scream.desktop"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.scream.desktop"
  ${endIf}
!macroend
