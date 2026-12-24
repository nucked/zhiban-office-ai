import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CERT_DIR = resolve(PROJECT_ROOT, '.cert');
export const KEY_PATH = resolve(CERT_DIR, 'localhost.key');
export const CERT_PATH = resolve(CERT_DIR, 'localhost.crt');

const OPENSSL_CONFIG = `[req]
distinguished_name = dn
x509_extensions = v3_req
prompt = no

[dn]
CN = localhost
O = Zhiban AI Dev

[v3_req]
subjectAltName = DNS:localhost,IP:127.0.0.1
basicConstraints = critical,CA:TRUE
keyUsage = critical,digitalSignature,keyEncipherment,keyCertSign
extendedKeyUsage = serverAuth
`;

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', ...options });
}

/**
 * 生成本地自签名开发证书。证书仅在 localhost / 127.0.0.1 上有效。
 */
export function ensureCertificates({ force = false, quiet = false } = {}) {
  mkdirSync(CERT_DIR, { recursive: true });
  let created = false;
  if (force || !existsSync(KEY_PATH) || !existsSync(CERT_PATH)) {
    const configPath = resolve(CERT_DIR, 'openssl.cnf');
    writeFileSync(configPath, OPENSSL_CONFIG, { mode: 0o600 });
    const result = run(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-sha256',
        '-nodes',
        '-days',
        '365',
        '-keyout',
        KEY_PATH,
        '-out',
        CERT_PATH,
        '-config',
        configPath,
      ],
      { cwd: PROJECT_ROOT },
    );
    if (result.error?.code === 'ENOENT') {
      throw new Error('找不到 openssl。请先安装 OpenSSL，或使用 office-addin-dev-certs 手动生成受信任的本地证书。');
    }
    if (result.status !== 0) {
      throw new Error(`生成 HTTPS 证书失败：${result.stderr || result.stdout || '未知错误'}`);
    }
    chmodSync(KEY_PATH, 0o600);
    created = true;
    if (!quiet) console.log(`已生成开发证书：${CERT_PATH}`);
  }
  return { created, keyPath: KEY_PATH, certPath: CERT_PATH };
}

/**
 * 把本地证书加入当前用户的受信任根证书列表（不需要管理员权限）。
 * 失败时返回手动命令，而不是抛出异常，方便开发服务器继续启动。
 */
export function trustCertificate() {
  if (!existsSync(CERT_PATH)) ensureCertificates({ quiet: true });

  if (process.platform === 'darwin') {
    const keychainResult = run('security', ['default-keychain', '-d', 'user']);
    const keychain =
      keychainResult.stdout?.trim().replace(/^"|"$/g, '') ||
      resolve(process.env.HOME || '', 'Library/Keychains/login.keychain-db');
    const result = run('security', ['add-trusted-cert', '-r', 'trustRoot', '-p', 'ssl', '-k', keychain, CERT_PATH]);
    if (result.status === 0) {
      return { ok: true, message: `已信任本地证书（SSL）：${CERT_PATH}` };
    }
    return {
      ok: false,
      message: '自动信任证书失败。请在“钥匙串访问”中把 .cert/localhost.crt 设为始终信任，或运行：',
      command: `security add-trusted-cert -d -r trustRoot -p ssl -k /Library/Keychains/System.keychain "${CERT_PATH}"`,
      detail: (result.stderr || result.stdout || '').trim(),
    };
  }

  if (process.platform === 'win32') {
    const result = run('certutil', ['-user', '-addstore', 'Root', CERT_PATH]);
    if (result.status === 0) return { ok: true, message: `已信任本地证书：${CERT_PATH}` };
    return {
      ok: false,
      message: '自动信任证书失败。请以管理员身份运行 PowerShell，并执行：',
      command: `Import-Certificate -FilePath "${CERT_PATH}" -CertStoreLocation Cert:\\CurrentUser\\Root`,
      detail: (result.stderr || result.stdout || '').trim(),
    };
  }

  return {
    ok: false,
    message: 'Linux 桌面环境需手动信任本地证书。常见做法（按发行版选择）：',
    command: `sudo cp "${CERT_PATH}" /usr/local/share/ca-certificates/zhiban-ai-localhost.crt && sudo update-ca-certificates`,
  };
}

function isMain() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const shouldTrust = args.includes('--trust');
  try {
    const { created } = ensureCertificates({ force });
    if (shouldTrust) {
      const result = trustCertificate();
      console.log(result.message);
      if (result.command) console.log(result.command);
      if (result.detail) console.error(result.detail);
      if (!result.ok) process.exitCode = 1;
    } else if (!created) {
      console.log(`本地证书已存在：${CERT_PATH}`);
      console.log('如需让 Office 或浏览器信任它，请运行：pnpm trust-cert');
    } else {
      console.log('下一步：运行 pnpm trust-cert 将证书加入当前用户的信任列表。');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
