import type { FileSystemTree, WebContainer, WebContainerProcess } from '@webcontainer/api';
import { validPath } from './boltParser.ts';

type Files = Record<string, string>;
export type Status = { phase: string; port?: number; url?: string; error?: string };

export class ProjectRuntime {
  private mounted = new Map<string, string>();
  private installed?: string;
  private server?: WebContainerProcess;
  private cleanup?: () => void;
  private queue = Promise.resolve();
  private disposed = false;
  private container: WebContainer;
  private status: (state: Status) => void;
  private log: (text: string) => void;
  private lock: (contents: string, manifest: string) => void;

  constructor(container: WebContainer, status: (state: Status) => void,
    log: (text: string) => void, lock: (contents: string, manifest: string) => void) {
    this.container = container;
    this.status = status;
    this.log = log;
    this.lock = lock;
  }

  sync(files: Files, run: boolean, restart = false) {
    this.queue = this.queue.then(async () => {
      if (this.disposed) return;
      const manifest = files['package.json'];
      if (!this.mounted.size && Object.keys(files).length) {
        this.status({ phase: 'Mounting project…' });
        const tree: FileSystemTree = Object.create(null);
        for (const [path, contents] of Object.entries(files)) {
          if (!validPath(path)) throw new Error('Invalid file path: ' + path);
          let cursor = tree;
          const parts = path.split('/');
          const name = parts.pop()!;
          for (const part of parts) {
            const node = cursor[part] ??= { directory: Object.create(null) };
            if (!('directory' in node)) throw new Error('Conflicting file path: ' + path);
            cursor = node.directory;
          }
          if (cursor[name]) throw new Error('Conflicting file path: ' + path);
          cursor[name] = { file: { contents } };
        }
        await this.container.mount(tree);
        this.mounted = new Map(Object.entries(files));
        this.status({ phase: 'Ready' });
      }
      const paths = new Set([...this.mounted.keys(), ...Object.keys(files)]);
      const changed = [...paths].filter(path => this.mounted.get(path) !== files[path]);
      const backend = !!files['server/index.js'] || this.mounted.has('server/index.js');
      if (restart || changed.some(path => path === 'package.json' || path.startsWith('.env') ||
        (backend && !path.startsWith('src/') && path !== 'package-lock.json'))) {
        await this.stop();
      }
      for (const path of changed) {
        if (!validPath(path)) throw new Error('Invalid file path: ' + path);
        if (!Object.prototype.hasOwnProperty.call(files, path)) {
          await this.container.fs.rm(path, { force: true });
          this.mounted.delete(path);
        } else {
          const slash = path.lastIndexOf('/');
          if (slash > 0) await this.container.fs.mkdir(path.slice(0, slash), { recursive: true });
          await this.container.fs.writeFile(path, files[path]);
          this.mounted.set(path, files[path]);
        }
      }
      if (!run || this.server || this.disposed) return;
      if (!manifest) throw new Error('Missing root package.json');
      const scripts = JSON.parse(manifest).scripts;
      const script = scripts?.dev ? 'dev' : scripts?.start ? 'start' : null;
      if (!script) throw new Error('Add a dev or start script to package.json.');
      if (manifest !== this.installed || restart) {
        this.status({ phase: 'Installing dependencies…' });
        const install = await this.spawn(['install', '--prefer-offline', '--no-audit', '--no-fund', '--no-progress']);
        const code = await install.exit;
        if (this.disposed) return;
        if (code) throw new Error('npm install exited with code ' + code);
        this.installed = manifest;
        try {
          const contents = await this.container.fs.readFile('package-lock.json', 'utf-8');
          this.lock(contents, manifest);
        } catch { this.log('No npm lockfile generated.'); }
      }
      if (!this.disposed) await this.start(script);
    }).catch(error => this.fail(error));
    return this.queue;
  }

  private fail(error: unknown) {
    if (this.disposed) return;
    const message = error instanceof Error ? error.message : String(error);
    this.log(message);
    this.status({ phase: 'Preview failed', error: message });
  }

  private async spawn(args: string[]) {
    this.log('$ npm ' + args.join(' '));
    const process = await this.container.spawn('npm', args);
    void process.output.pipeTo(new WritableStream({ write: this.log })).catch(() => {});
    return process;
  }

  private async start(script: string) {
    this.status({ phase: 'Starting server…' });
    const unsubscribe = this.container.on('server-ready', (port, url) => {
      this.cleanup?.();
      if (!this.disposed) this.status({ phase: 'Running', port, url });
    });
    const timer = setTimeout(() => {
      this.cleanup?.();
      this.fail(new Error('Server did not listen within 60 seconds.'));
    }, 60000);
    this.cleanup = () => {
      clearTimeout(timer);
      unsubscribe();
      this.cleanup = undefined;
    };
    try {
      const server = await this.spawn(['run', script]);
      this.server = server;
      void server.exit.then(code => {
        if (this.server !== server) return;
        this.server = undefined;
        this.cleanup?.();
        this.fail(new Error('Server exited with code ' + code));
      });
    } catch (error) {
      this.cleanup?.();
      throw error;
    }
  }

  private async stop() {
    this.cleanup?.();
    const server = this.server;
    this.server = undefined;
    if (server) {
      server.kill();
      await server.exit;
    }
  }

  dispose() {
    this.disposed = true;
    this.cleanup?.();
    this.container.teardown();
  }
}
