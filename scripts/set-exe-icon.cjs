// Runs during the Windows build (electron-builder "afterPack"), before the installer is made.
// Code signing is turned off for this app (signAndEditExecutable: false), and that also skips
// putting the app's icon into Budget Assistant.exe, so Windows showed Electron's default atom
// in the taskbar and Start menu. This stamps the icon (and the app's name/version) into the
// .exe directly, without any signing.
const path = require("node:path");

module.exports = async function setExeIcon(context) {
  if (context.electronPlatformName !== "win32") return;
  const rcedit = require("rcedit");
  const { productName, version } = context.packager.appInfo;
  const exe = path.join(context.appOutDir, `${productName}.exe`);
  await rcedit(exe, {
    icon: path.join(__dirname, "..", "assets", "icon.ico"),
    "version-string": { ProductName: productName, FileDescription: productName, CompanyName: "Chris Davis" },
    "file-version": version,
    "product-version": version,
  });
  console.log(`  • set the app icon on ${productName}.exe`);
};
