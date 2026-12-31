import { defineConfig,loadEnv } from "vite";
export default defineConfig(({mode})=>{const env=loadEnv(mode,".");return {
  server: {
    host: "127.0.0.1",
    strictPort: true,
    proxy: { [env.VITE_ADMIN_API_BASE]: env.VITE_API_BASE },
  },
}});
