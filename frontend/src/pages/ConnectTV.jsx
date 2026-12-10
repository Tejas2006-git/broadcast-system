import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import QRCode from 'qrcode';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import {
  Tv, QrCode, Copy, Check, RefreshCw, ExternalLink,
  CheckCircle2, Wifi, Info, ArrowRight, Globe
} from 'lucide-react';
import { SOCKET_URL } from '../utils/api';

function buildLanUrls(ip, code, currentOrigin) {
  const cleanIp = (ip || '').trim();
  const isCurrentLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(currentOrigin);

  // Use deployed HTTPS domain if already hosted online; otherwise always use laptop's LAN IP
  const baseOrigin = !isCurrentLocal
    ? currentOrigin
    : cleanIp
      ? `http://${cleanIp}:5173`
      : currentOrigin;

  const receiverBaseUrl = `${baseOrigin}/tv`;
  const receiverUrl = code ? `${receiverBaseUrl}?code=${code}` : receiverBaseUrl;
  return { receiverBaseUrl, receiverUrl };
}

export default function ConnectTV() {
  const navigate = useNavigate();
  const [tvName, setTvName] = useState('');
  const [location, setLocation] = useState('');
  const [pairingData, setPairingData] = useState(null);
  const [lanIp, setLanIp] = useState('');
  const [availableIps, setAvailableIps] = useState([]);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [pairedTV, setPairedTV] = useState(null);
  const [error, setError] = useState('');

  // Admin-claims-TV-6-digit-code state (/tv-player pairing)
  const [tvCodeInput, setTvCodeInput] = useState('');
  const [claimName, setClaimName] = useState('');
  const [claimLocation, setClaimLocation] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState('');

  const browserOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

  const updateQrFromUrl = useCallback(async (url) => {
    try {
      const qr = await QRCode.toDataURL(url, {
        width: 220,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
      setQrDataUrl(qr);
    } catch {
      setQrDataUrl('');
    }
  }, []);

  const generateCode = useCallback(async (customName = '', customLocation = '', overrideIp = '') => {
    setGenerating(true);
    setError('');
    setPairedTV(null);
    try {
      const res = await axios.post('/api/tv/pair/generate', {
        tvName: customName.trim() || undefined,
        location: customLocation.trim() || undefined,
        customHost: overrideIp.trim() || undefined,
        frontendOrigin: browserOrigin
      });
      if (res.data?.success) {
        const data = res.data.data;
        setPairingData(data);
        const detectedIp = overrideIp.trim() || data.lanIp || '';
        setLanIp(detectedIp);
        if (Array.isArray(data.lanIps)) {
          setAvailableIps(data.lanIps);
        }

        const { receiverUrl } = buildLanUrls(detectedIp, data.code, browserOrigin);
        const finalQrUrl = data.receiverUrl && !data.receiverUrl.includes('localhost') && !data.receiverUrl.includes('127.0.0.1')
          ? data.receiverUrl
          : receiverUrl;
        await updateQrFromUrl(finalQrUrl);
      } else {
        setError(res.data?.message || 'Failed to generate pairing code');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not generate pairing code');
    } finally {
      setGenerating(false);
    }
  }, [browserOrigin, updateQrFromUrl]);

  useEffect(() => {
    generateCode('', '', '');
  }, [generateCode]);

  const handleIpChange = async (newIp) => {
    setLanIp(newIp);
    const { receiverUrl } = buildLanUrls(newIp, pairingData?.code, browserOrigin);
    await updateQrFromUrl(receiverUrl);
  };

  // Listen in real time for when a TV completes pairing with the active code
  useEffect(() => {
    if (!pairingData?.code) return;

    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
    socket.emit('join-admin');

    socket.on('tv-paired', (payload) => {
      if (payload?.code === pairingData.code && payload?.display) {
        setPairedTV(payload.display);
      }
    });

    const poll = setInterval(async () => {
      try {
        const res = await axios.get(`/api/tv/pair/${pairingData.code}/status`);
        if (res.data?.success && res.data.data?.status === 'paired' && res.data.data?.display) {
          setPairedTV(res.data.data.display);
          clearInterval(poll);
        }
      } catch {
        // ignore transient poll failures
      }
    }, 3000);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [pairingData?.code]);

  const copyText = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => setCopiedField(''), 2000);
  };

  const handleClaimTvCode = async (e) => {
    e.preventDefault();
    setClaimError('');
    setClaiming(true);
    try {
      const res = await axios.post('/api/tv/pair/claim', {
        code: tvCodeInput.trim(),
        tvName: claimName.trim() || undefined,
        location: claimLocation.trim() || undefined
      });
      if (res.data?.success && res.data.data) {
        setPairedTV(res.data.data);
        setTvCodeInput('');
        setClaimName('');
        setClaimLocation('');
      } else {
        setClaimError(res.data?.message || 'Failed to pair TV code');
      }
    } catch (err) {
      setClaimError(err.response?.data?.message || 'Invalid or expired pairing code');
    } finally {
      setClaiming(false);
    }
  };

  const { receiverBaseUrl, receiverUrl } = buildLanUrls(lanIp, pairingData?.code, browserOrigin);
  const tvPlayerBaseUrl = receiverBaseUrl.replace(/\/tv$/, '/tv-player');
  const isLocalhostOnly = receiverUrl.includes('localhost') || receiverUrl.includes('127.0.0.1');

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Tv size={26} color="#3b82f6" />
            Connect Smart TV / LED Display
          </h1>
          <p className="page-subtitle">
            Pair any Smart TV, mobile phone, Android TV box, or browser screen on your Wi-Fi network
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => navigate('/connected-tvs')}>
          View Connected TVs <ArrowRight size={16} />
        </button>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px', borderRadius: 10, marginBottom: 20,
          background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
          color: '#ef4444', fontSize: 14
        }}>
          {error}
        </div>
      )}

      {isLocalhostOnly && (
        <div style={{
          padding: '12px 16px', borderRadius: 10, marginBottom: 20,
          background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)',
          color: '#fbbf24', fontSize: 13
        }}>
          No external Wi-Fi/LAN IPv4 address was detected. Connect your laptop to Wi-Fi or enter your laptop&apos;s IPv4 address below so other devices can reach it.
        </div>
      )}

      {/* Real-time Paired Success Banner */}
      {pairedTV && (
        <div className="card" style={{
          marginBottom: 24,
          background: 'linear-gradient(135deg, rgba(16,185,129,0.14), rgba(59,130,246,0.08))',
          border: '1px solid rgba(16,185,129,0.4)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{
                width: 48, height: 48, borderRadius: 12,
                background: 'rgba(16,185,129,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                <CheckCircle2 size={26} color="#10b981" />
              </div>
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: '#10b981' }}>
                  TV Connected &amp; Registered!
                </h3>
                <p style={{ fontSize: 14, color: 'var(--text-primary)', marginTop: 2 }}>
                  <strong>{pairedTV.name}</strong> ({pairedTV.display_id}) · Location: {pairedTV.location}
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-primary" onClick={() => navigate('/connected-tvs')}>
                Go to Connected TVs <ArrowRight size={16} />
              </button>
              <button className="btn btn-secondary" onClick={() => generateCode(tvName, location, lanIp)}>
                Pair Another TV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pair TV Player via 6-Digit Code Shown on Smart TV (/tv-player) */}
      <div className="card" style={{
        marginBottom: 24,
        background: 'linear-gradient(135deg, rgba(59,130,246,0.08), rgba(139,92,246,0.06))',
        border: '1px solid rgba(59,130,246,0.3)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Tv size={18} color="#3b82f6" />
              Pair TV Digital Signage Player (Enter 6-Digit TV Code)
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Open <code style={{ color: '#3b82f6' }}>{tvPlayerBaseUrl}</code> on your Smart TV, then enter the 6-digit code displayed on the TV screen below.
            </p>
          </div>
          <a
            href={tvPlayerBaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
            style={{ textDecoration: 'none' }}
          >
            Open /tv-player <ExternalLink size={14} />
          </a>
        </div>

        {claimError && (
          <div style={{
            padding: '10px 14px', borderRadius: 8, marginBottom: 14,
            background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)',
            color: '#f87171', fontSize: 13
          }}>
            {claimError}
          </div>
        )}

        <form onSubmit={handleClaimTvCode} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div>
            <label style={{ fontSize: 12 }}>6-Digit TV Code *</label>
            <input
              className="input"
              type="text"
              maxLength={12}
              placeholder="e.g. 482915"
              value={tvCodeInput}
              onChange={(e) => setTvCodeInput(e.target.value.toUpperCase())}
              style={{ fontFamily: 'monospace', fontSize: 18, fontWeight: 700, letterSpacing: '0.15em', textAlign: 'center' }}
              required
            />
          </div>
          <div>
            <label style={{ fontSize: 12 }}>TV Name (Optional)</label>
            <input
              className="input"
              type="text"
              placeholder="e.g. Main Auditorium TV"
              value={claimName}
              onChange={(e) => setClaimName(e.target.value)}
            />
          </div>
          <div>
            <label style={{ fontSize: 12 }}>Location (Optional)</label>
            <input
              className="input"
              type="text"
              placeholder="e.g. Ground Floor Block A"
              value={claimLocation}
              onChange={(e) => setClaimLocation(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ height: 42, justifyContent: 'center' }} disabled={claiming}>
            {claiming ? 'Connecting TV...' : 'Connect 6-Digit TV'}
          </button>
        </form>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
        {/* Left Card: Pairing Code + QR Code */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <h3 style={{ fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <QrCode size={18} color="#3b82f6" />
              Pairing Code &amp; QR Code
            </h3>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => generateCode(tvName, location, lanIp)}
              disabled={generating}
            >
              <RefreshCw size={14} /> {generating ? 'Generating...' : 'New Code'}
            </button>
          </div>

          {/* Optional prefill TV label */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
            <div>
              <label style={{ fontSize: 12 }}>TV Name (Optional)</label>
              <input
                className="input"
                placeholder="e.g. Auditorium TV"
                value={tvName}
                onChange={(e) => setTvName(e.target.value)}
              />
            </div>
            <div>
              <label style={{ fontSize: 12 }}>Location (Optional)</label>
              <input
                className="input"
                placeholder="e.g. Block A Lobby"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </div>

          {/* Pairing Code Box */}
          <div style={{
            padding: 24, borderRadius: 14, textAlign: 'center',
            background: 'linear-gradient(135deg, rgba(59,130,246,0.1), rgba(139,92,246,0.08))',
            border: '1px solid rgba(59,130,246,0.3)', marginBottom: 20
          }}>
            <p style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>
              Enter This Code on Your TV Screen
            </p>
            <div style={{
              fontSize: 40, fontWeight: 800, letterSpacing: '0.25em',
              fontFamily: 'monospace', color: '#fff', marginBottom: 12
            }}>
              {pairingData?.code || '------'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => pairingData?.code && copyText(pairingData.code, 'code')}
                disabled={!pairingData?.code}
              >
                {copiedField === 'code' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                {copiedField === 'code' ? 'Copied Code' : 'Copy Code'}
              </button>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Valid for 15 minutes · Waiting for TV...
              </span>
            </div>
          </div>

          {/* QR Code */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: 16, borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
            <div style={{ background: '#fff', padding: 8, borderRadius: 10, flexShrink: 0 }}>
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="TV Pairing QR Code" style={{ width: 148, height: 148, display: 'block' }} />
              ) : (
                <div style={{ width: 148, height: 148, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 12 }}>
                  Loading QR...
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Scan QR Code from Mobile or TV</h4>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 8 }}>
                Opens directly on your Wi-Fi network:
              </p>
              <code style={{
                display: 'block', fontSize: 11, color: '#3b82f6', background: 'rgba(59,130,246,0.1)',
                padding: '6px 8px', borderRadius: 6, marginBottom: 10, wordBreak: 'break-all'
              }}>
                {receiverUrl}
              </code>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => copyText(receiverUrl, 'qrurl')}
              >
                {copiedField === 'qrurl' ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                {copiedField === 'qrurl' ? 'Copied QR Link' : 'Copy QR Link'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Card: Network IP, Receiver URL & Smart TV Setup Instructions */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Detected LAN IP */}
          <div>
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Globe size={18} color="#8b5cf6" />
              Laptop Wi-Fi / LAN IPv4 Address
            </h3>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
              Automatically detected so mobile phones &amp; Smart TVs on the same Wi-Fi can reach your laptop:
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 1, minWidth: 160, fontFamily: 'monospace' }}
                value={lanIp}
                onChange={(e) => handleIpChange(e.target.value)}
                placeholder="e.g. 192.168.1.10"
              />
              {availableIps.map((item) => (
                <button
                  key={item.address}
                  type="button"
                  className={`btn btn-sm ${lanIp === item.address ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => handleIpChange(item.address)}
                >
                  {item.interfaceName}: {item.address}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wifi size={18} color="#10b981" />
              TV Receiver URL
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Open this URL in the browser of your LED TV, Smart TV, or mobile device:
            </p>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px',
              borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)'
            }}>
              <code style={{ flex: 1, fontSize: 13, color: '#3b82f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {receiverBaseUrl}
              </code>
              <button className="btn btn-secondary btn-sm" onClick={() => copyText(receiverBaseUrl, 'url')}>
                {copiedField === 'url' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
              </button>
              <a
                href={receiverUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                Open Receiver <ExternalLink size={14} />
              </a>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 20 }}>
            <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 14 }}>How to Connect a Smart TV or Mobile (3 Steps)</h4>
            <div style={{ display: 'grid', gap: 12 }}>
              {[
                ['Step 1', `Connect the Smart TV / phone to the SAME Wi-Fi network as this laptop.`],
                ['Step 2', `Scan the QR code above or open ${receiverBaseUrl} in the browser.`],
                ['Step 3', `Confirm Pairing Code (${pairingData?.code || 'shown left'}) and click "Connect TV". The screen enters full-screen TV Receiver Mode and appears in Connected TVs.`]
              ].map(([step, desc]) => (
                <div key={step} style={{ display: 'flex', gap: 12, padding: 12, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                  <span style={{
                    padding: '4px 10px', borderRadius: 6, background: 'rgba(59,130,246,0.15)',
                    color: '#3b82f6', fontSize: 12, fontWeight: 700, height: 'fit-content', flexShrink: 0
                  }}>
                    {step}
                  </span>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{desc}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{
            padding: 14, borderRadius: 10,
            background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)',
            display: 'flex', gap: 10, alignItems: 'flex-start'
          }}>
            <Info size={18} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              <strong style={{ color: '#fbbf24' }}>TV Compatibility Note:</strong> Any Smart TV with a modern HTML5/WebSocket browser (Android TV, Google TV, LG webOS, Samsung Tizen) can open the TV Receiver URL directly. Standard non-smart LED TVs or older TVs without a compatible browser need an external HDMI Android TV box, Fire TV Stick, or Raspberry Pi/mini-PC running Chrome.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
