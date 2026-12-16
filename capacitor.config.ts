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

const liveServerUrl = (process.env.CAPACITOR_SERVER_URL || '').trim().replace(/\/+$/, '');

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
    ...(liveHostname ? { allowNavigation: [liveHostname, '*.openstreetmap.org', '*.firebaseapp.com'] } : {}),
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#E8F8EF',
  },
};

export default config;
