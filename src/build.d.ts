// The build id (vite.config.ts `define`): online peers on different builds refuse each other.
declare const __BUILD__: string;
// public/ files' content versions by path (vite.config.ts `define`; absent on the dev server): src/view/assets.ts.
declare const __ASSETS__: Record<string, string> | undefined;
