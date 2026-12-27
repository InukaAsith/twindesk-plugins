// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Notchie: use the toast's own picture, then the registered Windows app logo.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fileURLToPath } = require('url');

const local = process.env.LOCALAPPDATA || '';
const familyOf = (app) => app.split('!')[0];
const packageId = (app) => /^[\w.-]+_[a-z0-9]{13}$/i.test(familyOf(app));

// Only installed apps supply executable paths. Never pass notification text to PowerShell.
const lookup = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ids = @($env:NOTCHIE_APP_IDS | ConvertFrom-Json)
$families = @($ids | ForEach-Object { ($_ -split '!')[0] })
$entries = @()
$packages = foreach ($family in $families | Select-Object -Unique) {
  if ($family -match '^([a-z0-9_.-]+)_[a-z0-9]{13}$') { Get-AppxPackage -Name $Matches[1] }
}
foreach ($pkg in $packages) {
  if (!$pkg.InstallLocation -or $pkg.PackageFamilyName -notin $families) { continue }
  $manifest = Get-AppxPackageManifest -Package $pkg -ErrorAction SilentlyContinue
  foreach ($app in $manifest.Package.Applications.Application) {
    $entries += @{id=$pkg.PackageFamilyName+'!'+$app.Id; root=$pkg.InstallLocation; logo=$app.VisualElements.Square44x44Logo}
  }
}
$desktop = @($ids | Where-Object { $_ -notlike '*!*' })
if ($desktop.Count) {
  $folder = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
  foreach ($id in $desktop) {
    $item = $folder.ParseName($id)
    if (!$item -or $item.Path -ne $id) { continue }
    $exe = $item.ExtendedProperty('System.Link.TargetParsingPath')
    if ($exe -like '*.exe') { $entries += @{id=$item.Path; exe=$exe} }
  }
}
ConvertTo-Json -InputObject $entries -Compress`;

function installed(ids) {
  return new Promise((resolve) => {
    const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const options = { windowsHide: true, timeout: 5000, maxBuffer: 2 << 20, env: { ...process.env, NOTCHIE_APP_IDS: JSON.stringify(ids) } };
    execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', lookup], options, (err, out) => {
      const apps = new Map();
      if (!err) {
        try {
          for (const entry of JSON.parse(out)) {
            apps.set(entry.id.toLowerCase(), entry);
            if (entry.root && !apps.has(familyOf(entry.id).toLowerCase())) apps.set(familyOf(entry.id).toLowerCase(), entry);
          }
        } catch (_) { /* no installed app data */ }
      }
      resolve(apps);
    });
  });
}

// photos: only the pictures that belong to what it says, not the sender's or the app's
function sources(xml, clean, photos) {
  const result = [];
  for (const [, attrs] of xml.matchAll(/<image\b([^>]*)>/gi)) {
    if (result.length >= 6) break;
    const src = /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(attrs);
    if (!src) continue;
    const placement = /\bplacement\s*=\s*(["'])(.*?)\1/i.exec(attrs)?.[2]?.toLowerCase();
    const priority = placement === 'applogooverride' ? 0 : placement === 'hero' ? 2 : 1;
    if (photos && !priority) continue;
    result.push({ priority, uri: clean(src[2], 2048) });
  }
  return result.sort((a, b) => a.priority - b.priority).map((x) => x.uri);
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative && !path.isAbsolute(relative) && !/^\.\.(?:[\\/]|$)/.test(relative);
}

function imagePath(uri, app, entry) {
  if (!local || !uri || /[\x00-\x1f]/.test(uri)) return '';
  const family = familyOf(app);
  let root, file;
  if (/^ms-appx:\/\/\//i.test(uri) && entry?.root) {
    root = entry.root;
    file = path.resolve(root, decodeURIComponent(uri.slice(11)));
  } else if (/^ms-appdata:\/\/\/local\//i.test(uri) && packageId(app)) {
    root = path.join(local, 'Packages', family, 'LocalState');
    file = path.resolve(root, decodeURIComponent(uri.slice(20)));
  } else if (/^file:\/\/\/[a-z]:\//i.test(uri) || /^[a-z]:[\\/]/i.test(uri)) {
    file = /^file:/i.test(uri) ? fileURLToPath(uri) : path.resolve(uri);
    root = [local, entry?.root].find((dir) => dir && inside(dir, file));
  } else if (entry?.root && !/^[a-z]+:|^[\\/]/i.test(uri)) {
    root = entry.root;
    file = path.resolve(root, decodeURIComponent(uri));
  }
  if (!root || !inside(root, file) || !/\.(png|jpe?g)$/i.test(file) || file.slice(2).includes(':')) return '';
  return file;
}

async function picture(uri, app, entry, large) {
  try {
    const file = imagePath(uri, app, entry);
    if (!file) return '';
    const real = await fs.promises.realpath(file);
    if (![local, entry?.root].some((dir) => dir && inside(dir, real))) return '';
    const stat = await fs.promises.stat(real);
    if (!stat.isFile() || stat.size > 4 << 20) return '';
    const bytes = await fs.promises.readFile(real);
    const image = require('electron').nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return '';
    const { width, height } = image.getSize();
    if (large) {
      const k = Math.min(1, 640 / Math.max(width, height));
      const fit = k < 1 ? image.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }) : image;
      return `data:image/jpeg;base64,${fit.toJPEG(82).toString('base64')}`;
    }
    return image.resize(width >= height ? { width: 80 } : { height: 80 }).toDataURL();
  } catch (_) { return ''; }
}

class Icons {
  constructor(readPicture = picture) { this.readPicture = readPicture; this.apps = new Map(); this.pending = new Set(); }

  async appEntry(app) {
    const id = app.toLowerCase();
    if (!/^[\w.{}-]+(?:![^\x00-\x1f]{1,256})?$/.test(id) || id.length > 400) return null;
    if (!this.apps.has(id)) {
      if (this.apps.size >= 80) this.apps.delete(this.apps.keys().next().value);
      this.pending.add(app);
      this.batch ||= new Promise((done) => setImmediate(done)).then(() => {
        const ids = [...this.pending];
        this.pending.clear();
        this.batch = null;
        return installed(ids);
      });
      this.apps.set(id, this.batch.then((apps) => apps.get(id) || apps.get(familyOf(id))));
    }
    return this.apps.get(id);
  }

  // Cache app metadata only. A later toast can reuse a path with different contents.
  get(app, images, registered) {
    return this.resolve(app, images, registered).catch(() => '');
  }

  // The picture a notification came with, larger, read when it is shown.
  async photo(app, images) {
    for (const uri of images) {
      const x = await this.readPicture(uri, app, /^ms-appx:/i.test(uri) || !/^[a-z]+:|^[\\/]/i.test(uri) ? await this.appEntry(app) : null, true);
      if (x) return x;
    }
    return '';
  }

  async resolve(app, images, registered) {
    let entry;
    for (const uri of [...images, registered]) {
      if (!uri) continue;
      if (entry === undefined && (/^ms-appx:/i.test(uri) || !/^[a-z]+:|^[\\/]/i.test(uri))) {
        entry = await this.appEntry(app) || null;
      }
      const icon = await this.readPicture(uri, app, entry);
      if (icon) return icon;
    }
    if (entry === undefined) entry = await this.appEntry(app);
    if (entry?.root && entry.logo) return this.readPicture(entry.logo, app, entry);
    if (/^[a-z]:[\\/].+\.exe$/i.test(entry?.exe)) {
      const icon = await require('electron').app.getFileIcon(entry.exe, { size: 'large' });
      if (!icon.isEmpty()) return icon.toDataURL();
    }
    return '';
  }
}

module.exports = { Icons, sources, imagePath };
