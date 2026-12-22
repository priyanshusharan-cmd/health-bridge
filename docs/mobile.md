# The phone app

One codebase for iPhone and Android, built with Expo and React Native. What it does is in the
[user manual](manual/phone-app.md).

## Run it

Start the API first ([development.md](development.md)). Then, with Node.js 24:

```bash
npm ci --prefix mobile
```

```bash
npm run ios --prefix mobile
```

```bash
npm run android --prefix mobile
```

`ios` needs Xcode and `android` needs Android Studio. For a quick look without either, `npm run web --prefix mobile` opens
the app in a browser at <http://localhost:8081>. Camera, app lock and the document viewer need a real phone or
simulator.

In development the app talks to port 8000 on the computer it was loaded from. For a real phone on the same Wi-Fi, start the
API with `--host 0.0.0.0`. For the browser preview, add `http://localhost:8081` to `CORS_ORIGINS`.

To use another server, set its address before starting:

```bash
EXPO_PUBLIC_API_URL=https://clinic.example npm start --prefix mobile
```

## How it is put together

- **Pages** are files in `src/app`, with the same paths as the website. A page that needs a signed-in person must be
  listed in `PRIVATE` in `src/app/_layout.tsx`. A test fails when one is missing.
- **Shared code** comes from the website through `@web/*`. Only plain TypeScript, never React.
- **Signing in** uses the same HttpOnly cookie as the website, kept by the phone's own network layer.
- **Look.** Colours, type and patterns are in `src/ui`. They follow the phone's light or dark setting.

## Build it for the stores

Store builds use [EAS](https://docs.expo.dev/build/introduction/), Expo's build service. You need an Expo account, an Apple
Developer account for iPhone and a Google Play developer account for Android.

1. In `mobile/app.config.ts`, replace `com.healthbridge.app` with an identifier you own. It cannot be changed after the
   first release.
2. In the `mobile` folder, connect the project:

   ```bash
   npx eas-cli@latest init
   ```

3. Set the server's address for production builds. The build stops if it is missing or not `https`.

   ```bash
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_API_URL --value https://clinic.example --visibility plaintext
   ```

4. Build, then submit:

   ```bash
   npx eas-cli@latest build --platform all --profile production
   ```

   ```bash
   npx eas-cli@latest submit --platform all --profile production
   ```

Both stores ask for a privacy policy address: use `/privacy` on your server. They also ask how to delete an account: it is
under Settings on the website, and the app links to it.
