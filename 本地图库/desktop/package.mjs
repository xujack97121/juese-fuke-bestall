import { build as bundle } from 'esbuild'
import { build, Platform, Arch } from 'electron-builder'
import { copyFile, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stage = await mkdtemp(path.join(tmpdir(), 'control-center-package-'))
const target = process.argv[2] || process.platform
if (!['darwin', 'win32'].includes(target)) throw new Error('请选择 darwin 或 win32')
const windows = target === 'win32'
const productName = windows ? 'Bestall' : '总控台'
const releases = path.resolve(root, '..', '桌面发行版')
await bundle({ entryPoints:[path.join(root,'desktop/main.mjs')], bundle:true, platform:'node', target:'node22', format:'cjs', external:['electron'], outfile:path.join(stage,'main.cjs') })
await copyFile(path.join(root,'desktop/wechat-preload.cjs'), path.join(stage,'wechat-preload.cjs'))
await writeFile(path.join(stage,'package.json'),JSON.stringify({name:'replica-control-center',productName,packageManager:'pnpm@11.25.0',version:'1.1.0',description:'最好的一切，从AI开始',author:'Bestall',main:'main.cjs'}))
const folders = ['dist','img','thumbs','local-data','data/i18n']
await build({projectDir:stage,targets:windows ? Platform.WINDOWS.createTarget(['zip'], Arch.x64) : Platform.MAC.createTarget(['dir'], process.arch === 'arm64' ? Arch.arm64 : Arch.x64),
  config:{appId:'local.replica.controlcenter',productName,electronVersion:'44.7.0',...(process.env.ELECTRON_DIST ? {electronDist:process.env.ELECTRON_DIST} : {}),
    directories:{output:process.env.DESKTOP_OUTPUT || (windows ? path.join(releases,'Bestall-1.1') : releases)},files:['main.cjs','wechat-preload.cjs','package.json'],npmRebuild:false,
    extraResources:[...folders.map(folder => ({from:path.join(root,folder),to:'library/'+(folder==='local-data'?'data':folder)})),
      {from:path.join(root,'scripts/radar/service.py'),to:'radar/service.py'},
      {from:path.join(root,'scripts/radar/topics.py'),to:'radar/topics.py'},
      {from:path.join(root,'src/imagedraw'),to:'licenses/imageDraw/src/imagedraw'},
      {from:path.join(root,'assets/imagedraw'),to:'licenses/imageDraw/assets/imagedraw'},
      {from:path.join(root,'og-cover.jpg'),to:'library/og-cover.jpg'},{from:path.join(root,'LICENSE'),to:'licenses/gallery-code.txt'},
      {from:path.join(root,'../图库素材/归档说明.md'),to:'licenses/素材说明.md'},{from:path.join(root,'data/shisei'),to:'licenses/shisei',filter:['LICENSE-images','NOTICE']}],
    mac:{category:'public.app-category.graphics-design',identity:'-',signIgnore:['/Contents/Resources/library/'],icon:path.join(root,'desktop/icon.icns')},
    win:{executableName:'Bestall',signAndEditExecutable:process.platform==='win32',icon:path.join(root,'desktop/icon.png')},
    artifactName:'Bestall-${version}-Windows-${arch}.${ext}'
  },publish:'never'})
