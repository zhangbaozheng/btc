import {execFileSync} from 'node:child_process';
import {HttpsProxyAgent} from 'https-proxy-agent';
// Reuse an already configured system proxy. Never change OS settings or disable TLS verification.
function configuredProxy(){
 const explicit=process.env.HTTPS_PROXY??process.env.https_proxy;if(explicit)return explicit;
 if(process.platform!=='win32')return undefined;
 try{const raw=execFileSync('reg',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],{encoding:'utf8',windowsHide:true});if(!/ProxyEnable\s+REG_DWORD\s+0x1/.test(raw))return undefined;const value=raw.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/)?.[1].trim();if(!value)return undefined;const entry=value.includes('=')?value.split(';').find(v=>v.startsWith('https='))?.slice(6):value;return entry?(entry.includes('://')?entry:'http://'+entry):undefined}catch{return undefined}
}
export const proxyUrl=configuredProxy();
export const proxyAgent=proxyUrl?new HttpsProxyAgent(proxyUrl):undefined;
