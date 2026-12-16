interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    url?: string;
    androidScheme?: string;
    cleartext?: boolean;
    allowNavigation?: string[];
  };
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
  };
}

const DEFAULT_LIVE_URL = 'https://fixnow1.netlify.app';
const liveServerUrl = (process.env.CAPACITOR_SERVER_URL || DEFAULT_LIVE_URL)
  .trim()
  .replace(/\/+$/, '');

let liveHostname: string | undefined;
if (liveServerUrl) {
  try {
    liveHostname = new URL(liveServerUrl).hostname;
  } catch {
    liveHostname = undefined;
  }
}

const config: CapacitorConfig = {
  appId: 'pk.fixnow.app',
  appName: 'FixNow',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: liveServerUrl.startsWith('http://'),
    ...(liveServerUrl ? { url: liveServerUrl } : {}),
    allowNavigation: Array.from(
      new Set([
        ...(liveHostname ? [liveHostname] : []),
        'fixnow1.netlify.app',
        '*.netlify.app',
        '*.onrender.com',
        '*.openstreetmap.org',
        '*.firebaseapp.com',
      ])
    ),
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#EAF9F1',
  },
};

export default config;
