export interface FacebookLoginResponse {
  authResponse?: { code?: string } | null;
  code?: string;
}

export interface FacebookLoginOptions {
  config_id: string;
  response_type: 'code';
  override_default_response_type: true;
  extras: { setup: Record<string, never> };
  state: string;
}

export interface FacebookSdk {
  init(options: { appId: string; version: string }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: FacebookLoginOptions,
  ): void;
}

export function embeddedSignupOptions(configId: string, state: string): FacebookLoginOptions {
  return {
    config_id: configId,
    response_type: 'code',
    override_default_response_type: true,
    extras: { setup: {} },
    state,
  };
}

export type EmbeddedSignupMessage =
  | { event: 'FINISH'; phoneNumberId?: string; wabaId?: string }
  | { event: 'CANCEL' }
  | { event: 'ERROR' };

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

let sdkPromise: Promise<FacebookSdk> | undefined;

export function loadFacebookSdk(appId: string, version: string) {
  if (!appId || !version) return Promise.reject(new Error('Meta Embedded Signup is not configured.'));
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const initialize = () => {
        if (!window.FB) {
          reject(new Error('Facebook SDK did not initialize.'));
          return;
        }
        window.FB.init({ appId, version });
        resolve(window.FB);
      };
      if (window.FB) {
        initialize();
        return;
      }
      window.fbAsyncInit = initialize;
      let script = document.getElementById('facebook-jssdk') as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = 'facebook-jssdk';
        script.async = true;
        script.defer = true;
        script.src = 'https://connect.facebook.net/en_US/sdk.js';
        script.onerror = () => reject(new Error('Facebook SDK could not be loaded.'));
        document.head.appendChild(script);
      }
    });
  }
  return sdkPromise;
}

export function isTrustedFacebookOrigin(origin: string) {
  try {
    const url = new URL(origin),
      hostname = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'))
    );
  } catch {
    return false;
  }
}

export function parseEmbeddedSignupMessage(value: unknown): EmbeddedSignupMessage | null {
  let message = value;
  if (typeof message === 'string') {
    try {
      message = JSON.parse(message);
    } catch {
      return null;
    }
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const data = message as Record<string, unknown>;
  if (data.type !== 'WA_EMBEDDED_SIGNUP') return null;
  if (data.event === 'CANCEL') return { event: 'CANCEL' };
  if (data.event === 'ERROR') return { event: 'ERROR' };
  if (data.event !== 'FINISH') return null;
  const details =
    data.data && typeof data.data === 'object' && !Array.isArray(data.data)
      ? (data.data as Record<string, unknown>)
      : data;
  return {
    event: 'FINISH',
    phoneNumberId:
      typeof details.phone_number_id === 'string' ? details.phone_number_id : undefined,
    wabaId: typeof details.waba_id === 'string' ? details.waba_id : undefined,
  };
}
