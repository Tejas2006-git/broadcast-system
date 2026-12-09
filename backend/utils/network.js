const os = require('os');

const VIRTUAL_ADAPTER_PATTERN = /vethernet|wsl|hyper-v|vmware|virtualbox|vbox|docker|loopback|tailscale|zerotier|hamachi|bluetooth/i;

function scoreInterface(name, address) {
  let score = 0;
  if (VIRTUAL_ADAPTER_PATTERN.test(name)) score -= 100;
  if (/wi-fi|wifi|wlan|wireless/i.test(name)) score += 60;
  else if (/ethernet|en0|eth0/i.test(name)) score += 40;

  // Prefer standard LAN private subnets over link-local 169.254.x.x
  if (address.startsWith('192.168.')) score += 30;
  else if (address.startsWith('10.')) score += 25;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 20;
  else if (address.startsWith('169.254.')) score -= 50;

  return score;
}

/**
 * Returns all non-internal IPv4 addresses sorted by likelihood of being the reachable LAN/Wi-Fi IP.
 */
function getLanAddresses() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({
          interfaceName: name,
          address: addr.address,
          score: scoreInterface(name, addr.address)
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Returns the best reachable LAN IPv4 address for other devices on the same Wi-Fi network.
 */
function getPrimaryLanIp() {
  const envOverride = (process.env.LAN_IP || process.env.PUBLIC_HOST || '').trim();
  if (envOverride && envOverride !== 'localhost' && envOverride !== '127.0.0.1') {
    return envOverride;
  }
  const candidates = getLanAddresses();
  return candidates.length > 0 ? candidates[0].address : null;
}

/**
 * Builds the reachable frontend origin (never returns localhost / 127.0.0.1 when a LAN IP is available).
 */
function resolveFrontendBaseUrl(req) {
  const configuredFrontend = (process.env.FRONTEND_URL || '').split(',')[0]?.trim().replace(/\/+$/, '');
  if (configuredFrontend && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredFrontend)) {
    return configuredFrontend;
  }

  const reqOrigin = req?.body?.frontendOrigin || req?.query?.frontendOrigin || req?.headers?.origin || '';
  if (reqOrigin) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // ignore invalid origin
    }
  }

  const lanIp = getPrimaryLanIp();
  const frontendPort = process.env.FRONTEND_PORT || '5173';
  if (lanIp) {
    return `http://${lanIp}:${frontendPort}`;
  }

  return `http://localhost:${frontendPort}`;
}

module.exports = {
  getLanAddresses,
  getPrimaryLanIp,
  resolveFrontendBaseUrl
};
