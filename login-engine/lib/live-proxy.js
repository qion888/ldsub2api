'use strict';

/**
 * 实时系统代理解析：换 token 与检查代理共用同一个出口来源。
 * Node 原生 fetch 的代理在进程启动时固化，运行期开关梯子不会更新；
 * 这里每次读取 WinINET 系统代理，并用 undici ProxyAgent 生成一次性 dispatcher。
 * 读不到注册表时回落到启动 env（兼容受限进程），都不指定则直连。
 */

const path = require('path');
const { execFile, spawn } = require('child_process');
const { ProxyAgent, fetch: undiciFetch } = require('undici');

// 后端每次代理请求都会用 winreg 实时读取 WinINET 系统代理并注入请求头；
// 优先使用这份实时值（含空串=代理已关闭），彻底绕开引擎内启动 PowerShell 子进程
// 受限的环境问题。短 TTL 保证无后端请求时仍会回落到本地读取。
let injectedProxy = null;
function setInjectedProxy(address) {
  injectedProxy = { address: String(address || '').trim(), at: Date.now() };
}
function injectedAddress() {
  return injectedProxy && Date.now() - injectedProxy.at < 10000 ? injectedProxy.address : null;
}

function readSystemProxy() {
  const injected = injectedAddress();
  if (injected !== null) return Promise.resolve(injected);
  return new Promise((resolve) => {
    const script = path.join(__dirname, 'read-system-proxy.ps1');
    // 必须用绝对路径：进程 PATH 可能被沙箱 shim 前置，裸 'powershell.exe' 会找不到，
    // 一旦失败就回退到启动时的旧环境变量，导致开关梯子后代理不实时。
    const windows = process.env.SystemRoot || 'C:\\Windows';
    const powershell = path.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFile(powershell,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { timeout: 8000, windowsHide: true },
      (error, stdout) => {
        // 读取失败时返回空（直连），不再回退到进程启动时的旧 env 代理。
        if (error) return resolve('');
        const value = String(stdout || '').trim().split(/\r?\n/)[0].trim();
        resolve(/^[\w.:-]{3,120}$/.test(value) ? value : '');
      });
  });
}

/**
 * 返回 { dispatcher, address, close }。调用方用完必须 close()。
 * dispatcher 为 undefined 表示直连（无系统代理）。
 */
async function liveDispatcher() {
  const address = await readSystemProxy();
  const dispatcher = address ? new ProxyAgent('http://' + address) : undefined;
  return {
    address,
    dispatcher,
    close: () => { if (dispatcher) { try { dispatcher.close(); } catch {} } },
  };
}

/**
 * 与系统 curl 兼容的出海请求：部分代理节点只接受 Windows schannel 的 TLS 握手，
 * 拒绝 Node/OpenSSL（undici 报 ECONNRESET）。undici 经代理失败时，用系统 curl
 * 走同一个代理重试，仍不绕过用户代理。
 */
function curlFetch(url, init, address) {
  return new Promise((resolve, reject) => {
    const windows = process.env.SystemRoot || 'C:\\Windows';
    const curl = path.join(windows, 'System32', 'curl.exe');
    const args = ['-sS', '-i', '--max-time', '20', '-x', 'http://' + address];
    const method = String((init && init.method) || 'GET').toUpperCase();
    if (method !== 'GET') args.push('-X', method);
    const headers = (init && init.headers) || {};
    for (const [key, value] of Object.entries(headers)) args.push('-H', key + ': ' + value);
    if (init && init.body) args.push('--data-binary', '@-');
    args.push(String(url));
    const child = spawn(curl, args, { windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error('curl 出海请求失败：' + stderr.slice(0, 160)));
      const match = stdout.match(/^HTTP\/[\d.]+ (\d{3})/m);
      const status = match ? Number(match[1]) : 0;
      const split = stdout.indexOf('\r\n\r\n');
      const body = split >= 0 ? stdout.slice(split + 4) : stdout;
      resolve({
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
        arrayBuffer: async () => Buffer.from(body),
      });
    });
    if (init && init.body) child.stdin.end(String(init.body));
    else child.stdin.end();
  });
}

async function outboundFetch(url, init = {}) {
  const live = await liveDispatcher();
  try {
    if (live.dispatcher) {
      try {
        return await undiciFetch(url, Object.assign({}, init, { dispatcher: live.dispatcher }));
      } catch (proxyError) {
        // 仅网络层错误回退同代理的 curl；HTTP 4xx/5xx 正常返回不回退。
        return await curlFetch(url, init, live.address);
      }
    }
    return await undiciFetch(url, init);
  } finally {
    live.close();
  }
}

module.exports = { readSystemProxy, liveDispatcher, setInjectedProxy, outboundFetch };
