export interface CloudConfig {
  projectId: string; apiKey: string; authDomain: string; appId: string;
  emulatorHost: string | null; assetsUrl: string; appCheckSiteKey: string | null;
}

const env = import.meta.env;
const emulatorHost = (env.VITE_EMULATOR_HOST as string | undefined)?.trim() || null;
const PROJECT = 'demo-ehon';

export const cloud: CloudConfig = emulatorHost
  ? {
      projectId: PROJECT, apiKey: 'AIzaSyDemoEhonLocalEmulatorOnly00000000000', authDomain: `${emulatorHost}:9199`, appId: '1:1234567890:web:0123456789abcdef',
      emulatorHost, assetsUrl: `http://${emulatorHost}:5101/${PROJECT}/asia-northeast1/localBlob`, appCheckSiteKey: null,
    }
  : {
      projectId: env.VITE_FIREBASE_PROJECT_ID, apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`, appId: env.VITE_FIREBASE_APP_ID,
      emulatorHost: null, assetsUrl: (env.VITE_ASSETS_URL as string | undefined)?.replace(/\/$/, '') ?? '', appCheckSiteKey: env.VITE_APPCHECK_SITE_KEY || null,
    };
