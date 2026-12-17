import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { runnerImport, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';
import { defineConfig } from 'vitest/config';

// Keep game data and the WebSocket server out of the build/config loader. Only live servers need them.
async function attachLobby(server: ViteDevServer | PreviewServer): Promise<void> {
  const { module } = await runnerImport<typeof import('./backend/vite')>(join(server.config.root, 'backend/vite.ts'));
  module.attach(server);
}

/**
 * Dev only (play-test round 15): the icon glob of src/ui/iconFiles.ts made one module request per icon file
 * (`x.webp?import&url`, about 590 of them), so the first page load stayed white for seconds. In the dev server
 * (and vitest) this swaps the glob call for a plain object of the same keys and their file URLs, which the dev
 * server serves as static files. `vite build` keeps the real glob, so the icons are still emitted as hashed
 * files into dist/assets. A new or deleted icon file reloads the page, as the glob did.
 */
const ICON_GLOB = /import\.meta\.glob\(\s*'\.\.\/assets\/icons\/\*\*\/\*\.\{webp,png\}'[^)]*\)/;
const devIconFiles = (): Plugin => {
  let root = '';
  let base = '/';
  const iconDir = (): string => join(root, 'src', 'assets', 'icons');
  const isIcon = (file: string): boolean => /\.(webp|png)$/.test(file) && file.replace(/\\/g, '/').includes('/src/assets/icons/');
  return {
    name: 'dev-icon-files',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
      base = config.base;
    },
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/src/ui/iconFiles.ts')) return null;
      if (!ICON_GLOB.test(code)) {
        this.warn('iconFiles.ts: the icon glob changed, so the dev server loads one module per icon again.');
        return null;
      }
      const files: Record<string, string> = {};
      for (const cat of readdirSync(iconDir(), { withFileTypes: true })) {
        if (!cat.isDirectory()) continue;
        for (const f of readdirSync(join(iconDir(), cat.name))) {
          if (!/\.(webp|png)$/.test(f)) continue;
          const rel = relative(root, join(iconDir(), cat.name, f)).split(sep).join('/');
          files[`../assets/icons/${cat.name}/${f}`] = `${base}${rel}`;
        }
      }
      return { code: code.replace(ICON_GLOB, JSON.stringify(files)), map: null };
    },
    hotUpdate({ type, file, modules }) {
      // An added or removed icon re-runs the transform above (an edited one keeps its URL).
      if (type === 'update' || !isIcon(file)) return;
      const mods = this.environment.moduleGraph.getModulesByFile(join(root, 'src', 'ui', 'iconFiles.ts').replace(/\\/g, '/'));
      return mods && mods.size > 0 ? [...modules, ...mods] : undefined;
    },
  };
};

/**
 * Dev only: POST a PNG to /__shot?name=foo and it is saved as .shots/foo.png.
 * Used to inspect full-size frames of the game canvas while play-testing.
 */
const devShots = (): Plugin => ({
  name: 'dev-shots',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = new URL(req.url ?? '', 'http://local').searchParams.get('name') ?? 'shot';
        const name = raw.replace(/[^a-z0-9_-]/gi, '_').slice(0, 60) || 'shot';
        const dir = join(server.config.root, '.shots');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${name}.png`), Buffer.concat(chunks));
        res.end('ok');
      });
    });
  },
});

export default defineConfig({
  plugins: [devShots(), devIconFiles(), {
    name: 'local-multiplayer', configureServer: attachLobby, configurePreviewServer: attachLobby,
  }],
  // The watcher skips the backups (about 42,000 files) and the source art; watching them kept the dev server
  // busy for tens of seconds on start, so the first page load stayed white.
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/.backups/**', '**/art/**', '**/dist/**', '**/.shots/**', '**/.tmp/**'] },
  },
  // three is the only package the game imports. Naming it and skipping the dependency scan saves about 60 s of
  // white screen on the first dev load after a config or lockfile change (the scan crawled all of src for one
  // package). Add a new runtime package here too.
  optimizeDeps: { include: ['three'], noDiscovery: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
