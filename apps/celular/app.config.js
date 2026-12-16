/**
 * Configuração do app. É dinâmica (não um app.json) por um motivo só: a
 * liberação de HTTP precisa valer APENAS no perfil de teste.
 *
 * O Android bloqueia texto claro (http://) em aplicativo instalado desde o
 * Android 9. Como a API de desenvolvimento roda em http no IP do PC, o APK de
 * teste precisa da liberação — e o de produção NÃO pode tê-la, senão o app vai
 * para a loja aceitando conexão que qualquer um na rede lê e altera.
 *
 * O EAS Build expõe o perfil em EAS_BUILD_PROFILE. Fora do EAS (Expo Go), não
 * há APK e a questão não existe.
 */
const perfil = process.env.EAS_BUILD_PROFILE ?? 'desenvolvimento';
const liberarHttp = perfil === 'teste';

/** @type {import('expo/config').ExpoConfig} */
const configuracao = {
  name: 'SmartGate',
  slug: 'smartgate',
  scheme: 'smartgate',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#10243e',
  },
  ios: { supportsTablet: true, bundleIdentifier: 'com.smartgate.app' },
  android: {
    package: 'com.smartgate.app',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#10243e' },
    edgeToEdgeEnabled: true,
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-status-bar',
    ...(liberarHttp
      ? [['expo-build-properties', { android: { usesCleartextTraffic: true } }]]
      : []),
  ],
  experiments: { typedRoutes: true },
  extra: { perfilDaCompilacao: perfil, httpLiberado: liberarHttp },
};

module.exports = { expo: configuracao };
