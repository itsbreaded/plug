import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../scheduler/',import.meta.url));
const dir = join(root, '../packages/default-bundle/mods/scheduler/generated');
fs.mkdirSync(dir,{recursive:true});
const sums = {};
for (const platform of ['windows','linux']) {
  const file = 'scheduler-' + platform + (platform === 'windows' ? '.exe' : '');
  const path = join(dir,file);
  execFileSync('go',['build','-trimpath','-buildvcs=false','-ldflags=-s -w','-o',path,'.'],{
    cwd:root, stdio:'inherit', windowsHide:true,
    env:{...process.env,GOOS:platform,GOARCH:'amd64',CGO_ENABLED:'0'},
  });
  sums[file] = createHash('sha256').update(fs.readFileSync(path)).digest('hex');
}
fs.writeFileSync(join(dir,'artifacts.json'),JSON.stringify(sums,null,2));
fs.copyFileSync(join(root,'job.schema.json'),join(dir,'job.schema.json'));
const modules = execFileSync('go',['list','-m','-f','{{if not .Main}}{{.Dir}}{{end}}','all'],{ cwd:root,encoding:'utf8' });
const notices = [join(execFileSync('go',['env','GOROOT'],{cwd:root,encoding:'utf8'}).trim(),'LICENSE')];
for (const path of modules.trim().split(/\r?\n/)) {
  if (path && fs.existsSync(join(path,'LICENSE'))) notices.push(join(path,'LICENSE'));
}
fs.writeFileSync(join(dir,'licenses.txt'),notices.map(path=>fs.readFileSync(path,'utf8')).join('\n'));
