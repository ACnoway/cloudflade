#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = __dirname;
const SOURCE_HTML = path.join(ROOT_DIR, 'cloudflade.html');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const TARGET_HTML = path.join(DIST_DIR, 'index.html');
const FUNCTIONS_FILE = path.join(ROOT_DIR, 'functions', 'proxy', '[[path]].js');

const DEFAULT_CF_LINE = "const CF = 'https://api.cloudflare.com/client/v4';";
const SAME_ORIGIN_CF_LINE = "const CF = '/proxy';";

function parseArgs(argv) {
  const opts = {
    buildOnly: false,
    yes: false,
    name: process.env.CF_PAGES_PROJECT || '',
    branch: process.env.CF_PAGES_BRANCH || 'master',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--build' || arg === '--build-only') {
      opts.buildOnly = true;
    } else if (arg === '--yes' || arg === '-y') {
      opts.yes = true;
    } else if ((arg === '--name' || arg === '-n') && argv[i + 1]) {
      opts.name = argv[++i];
    } else if (arg.startsWith('--name=')) {
      opts.name = arg.slice('--name='.length);
    } else if ((arg === '--branch' || arg === '-b') && argv[i + 1]) {
      opts.branch = argv[++i];
    } else if (arg.startsWith('--branch=')) {
      opts.branch = arg.slice('--branch='.length);
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Cloudflare Pages 一键构建与部署脚本

用法:
  node deploy-pages.mjs [选项]

选项:
  --build, --build-only   仅生成 dist/index.html（适用于 Cloudflare Pages Git 构建命令）
  --name, -n <name>       指定 Pages 项目名称（默认交互输入，或通过环境变量 CF_PAGES_PROJECT 指定）
  --branch, -b <branch>   指定生产分支名（默认 master）
  --yes, -y               跳过交互确认，使用默认项目名 cloudflade
  --help, -h              显示帮助信息
`);
}

function buildDist() {
  if (!fs.existsSync(SOURCE_HTML)) {
    throw new Error(`未找到 ${SOURCE_HTML}`);
  }
  if (!fs.existsSync(FUNCTIONS_FILE)) {
    throw new Error(`未找到 ${FUNCTIONS_FILE}`);
  }

  const raw = fs.readFileSync(SOURCE_HTML, 'utf8');
  if (!raw.includes(DEFAULT_CF_LINE)) {
    throw new Error(`在 cloudflade.html 中未找到预期配置: ${DEFAULT_CF_LINE}`);
  }

  const built = raw.replace(DEFAULT_CF_LINE, SAME_ORIGIN_CF_LINE);
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(TARGET_HTML, built, 'utf8');
  console.log(`✓ 已生成同源构建产物: ${path.relative(ROOT_DIR, TARGET_HTML)}`);
}

function runNpx(args, { capture = false, cwd = ROOT_DIR } = {}) {
  const res = spawnSync('npx', ['--yes', ...args], {
    cwd,
    shell: process.platform === 'win32',
    stdio: capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
  });
  return res;
}

function ensureWranglerAuth() {
  if (process.env.CLOUDFLARE_API_TOKEN) {
    console.log('✓ 检测到环境变量 CLOUDFLARE_API_TOKEN，跳过浏览器登录');
    return;
  }

  console.log('→ 检查 Cloudflare 登录状态...');
  const check = runNpx(['wrangler', 'whoami'], { capture: true, cwd: os.tmpdir() });
  const output = `${check.stdout || ''}\n${check.stderr || ''}`;
  if (check.status === 0 && !output.includes('not authenticated')) {
    console.log('✓ Cloudflare 账号已登录');
    return;
  }

  console.log('→ 尚未登录 Cloudflare，即将打开浏览器进行授权...');
  const login = runNpx(['wrangler', 'login'], { cwd: os.tmpdir() });
  if (login.status !== 0) {
    throw new Error('Wrangler 登录失败，请重试或配置 CLOUDFLARE_API_TOKEN 环境变量');
  }
}

async function resolveProjectName(opts) {
  if (opts.name) return opts.name.trim();
  if (opts.yes || !process.stdin.isTTY) return 'cloudflade';

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question('请输入 Cloudflare Pages 项目名称（默认 cloudflade）: ');
    return answer.trim() || 'cloudflade';
  } finally {
    rl.close();
  }
}

function ensurePagesProject(projectName, branch) {
  console.log(`→ 确认 Pages 项目 "${projectName}" 是否存在...`);
  const res = runNpx(
    ['wrangler', 'pages', 'project', 'create', projectName, '--production-branch', branch],
    { capture: true, cwd: os.tmpdir() }
  );

  if (res.status === 0) {
    console.log(`✓ 已创建 Pages 项目: ${projectName}`);
    return;
  }

  const msg = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (/already exists|8000002|A project with this name/i.test(msg)) {
    console.log(`✓ Pages 项目 "${projectName}" 已存在，继续部署`);
    return;
  }

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  throw new Error(`创建或检查 Pages 项目失败（退出码 ${res.status}）`);
}

function deployPages(projectName, branch) {
  console.log(`→ 正在部署到 Cloudflare Pages (${projectName})...`);
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudflade-pages-'));
  try {
    fs.cpSync(DIST_DIR, path.join(stageDir, 'dist'), { recursive: true });
    fs.cpSync(path.join(ROOT_DIR, 'functions'), path.join(stageDir, 'functions'), { recursive: true });

    const res = runNpx(
      [
        'wrangler',
        'pages',
        'deploy',
        'dist',
        '--project-name',
        projectName,
        '--branch',
        branch,
        '--commit-dirty=true',
      ],
      { cwd: stageDir }
    );
    if (res.status !== 0) {
      throw new Error(`Pages 部署失败（退出码 ${res.status}）`);
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  buildDist();

  if (opts.buildOnly) {
    return;
  }

  try {
    ensureWranglerAuth();
    const projectName = await resolveProjectName(opts);
    ensurePagesProject(projectName, opts.branch);
    deployPages(projectName, opts.branch);
    console.log(`\n🎉 部署完成！Pages 与 /proxy Function 已同源上线。`);
  } finally {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(`\n✗ ${err.message}`);
  process.exit(1);
});
