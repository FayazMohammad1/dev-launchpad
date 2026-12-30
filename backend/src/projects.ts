import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';

function code(files: Record<string, string>) {
  return JSON.stringify(
    Object.entries(files)
      .filter(([path]) => path !== 'package-lock.json')
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
export function projects(db: DatabaseSync) {
  const router = express.Router();
  db.exec(`CREATE TABLE IF NOT EXISTS project_info(
 project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 favorite INTEGER DEFAULT 0,modified INTEGER,thumbnail TEXT,created INTEGER);
 CREATE TABLE IF NOT EXISTS versions(
 project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, created INTEGER NOT NULL, label TEXT NOT NULL,
 bookmarked INTEGER DEFAULT 0,snapshot TEXT NOT NULL,PRIMARY KEY(project,revision));`);
  const insert = db.prepare(
    'INSERT INTO projects(title,kind,opened,revision,snapshot,id,owner) VALUES(?,?,?,?,?,?,?)',
  );
  const version = db.prepare(
    'INSERT OR IGNORE INTO versions(project,revision,created,label,snapshot) VALUES(?,?,?,?,?)',
  );
  router.get('/', (_req, res) =>
    res.json(
      db
        .prepare(
          `SELECT id,title,kind,opened,COALESCE(modified,opened) modified,COALESCE(favorite,0) favorite,thumbnail IS NOT NULL AS hasThumbnail FROM projects LEFT JOIN project_info ON id=project WHERE owner=? ORDER BY opened DESC`,
        )
        .all(res.locals.user.id),
    ),
  );
  router.use('/:id', (req, res, next) => {
    const row = db
      .prepare('SELECT revision FROM projects WHERE id=? AND owner=?')
      .get(req.params.id, res.locals.user.id);
    if (!row && !(req.method === 'PUT' && req.path === '/'))
      return res.status(404).json({ error: 'This project is unavailable for this account.' });
    next();
  });
  router.get('/:id', (req, res) => {
    const row = db
      .prepare('UPDATE projects SET opened=? WHERE id=? AND owner=? RETURNING revision,snapshot')
      .get(Date.now(), req.params.id, res.locals.user.id)!;
    res.json({ revision: row.revision, snapshot: JSON.parse(String(row.snapshot)) });
  });
  router.get('/:id/versions', (req, res) =>
    res.json(
      db
        .prepare(
          'SELECT revision,created,label,bookmarked FROM versions WHERE project=? ORDER BY revision DESC',
        )
        .all(req.params.id),
    ),
  );
  router.get('/:id/versions/:rev', (req, res) => {
    const row = db
      .prepare('SELECT snapshot FROM versions WHERE project=? AND revision=?')
      .get(req.params.id, req.params.rev);
    if (!row) return res.status(404).json({ error: 'Version unavailable.' });
    res.json(JSON.parse(String(row.snapshot)));
  });
  router.post('/:id/versions/:rev/bookmark', (req, res) => {
    db.prepare('UPDATE versions SET bookmarked=1-bookmarked WHERE project=? AND revision=?').run(
      req.params.id,
      req.params.rev,
    );
    res.json({ ok: true });
  });
  router.get('/:id/thumbnail', (req, res) => {
    const value = db
      .prepare('SELECT thumbnail FROM project_info WHERE project=?')
      .get(req.params.id)?.thumbnail;
    if (!value) return res.sendStatus(404);
    res.type('image/jpeg').send(Buffer.from(String(value), 'base64'));
  });
  router.post('/:id/thumbnail', (req, res) => {
    if (
      db
        .prepare("SELECT json_extract(snapshot,'$.thumbnails') enabled FROM projects WHERE id=?")
        .get(req.params.id)?.enabled === 0
    )
      return res.json({ ok: false });
    const image = req.body?.image;
    if (
      typeof image !== 'string' ||
      image.length > 180000 ||
      !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(image)
    )
      return res.status(400).json({ error: 'Invalid thumbnail.' });
    db.prepare(
      'INSERT INTO project_info(project,thumbnail) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET thumbnail=excluded.thumbnail',
    ).run(req.params.id, image.split(',')[1]!);
    res.json({ ok: true });
  });
  router.post('/:id/manage', (req, res) => {
    const { action, title } = req.body;
    const id = req.params.id;
    const row = db.prepare('SELECT * FROM projects WHERE id=? AND owner=?').get(id, res.locals.user.id)!;
    const snapshot = JSON.parse(String(row.snapshot));
    switch (action) {
      case 'favorite':
        db.prepare(
          'INSERT INTO project_info(project,favorite) VALUES(?,1) ON CONFLICT(project) DO UPDATE SET favorite=1-favorite',
        ).run(id);
        break;
      case 'rename':
        if (typeof title !== 'string' || !title.trim() || title.length > 120)
          return res.status(400).json({ error: 'Use a title of 1–120 characters.' });
        snapshot.title = title.trim();
        db.prepare('UPDATE projects SET title=?, snapshot=?,revision=revision+1 WHERE id=?').run(
          snapshot.title,
          JSON.stringify(snapshot),
          id,
        );
        db.prepare(
          'INSERT INTO project_info(project,modified) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET modified=excluded.modified',
        ).run(id, Date.now());
        break;
      case 'duplicate': {
        const copy = randomUUID();
        snapshot.title = ('Copy of ' + snapshot.title).slice(0, 120);
        delete snapshot.publishedUrl;
        const data = JSON.stringify(snapshot);
        insert.run(snapshot.title, row.kind!, Date.now(), 1, data, copy, res.locals.user.id);
        if (snapshot.template) version.run(copy, 1, Date.now(), 'Duplicated project', data);
        db.prepare(
          'INSERT INTO project_info(project,thumbnail,modified) SELECT ?,thumbnail,? FROM project_info WHERE project=?',
        ).run(copy, Date.now(), id);
        return res.json({ id: copy });
      }
      case 'delete':
        db.prepare('DELETE FROM projects WHERE id=? AND owner=?').run(id, res.locals.user.id);
        break;
      default:
        return res.status(400).json({ error: 'Unknown project action.' });
    }
    res.json({ ok: true });
  });
  router.put('/:id', (req, res) => {
    const { revision, snapshot } = req.body || {};
    const { title, projectType, files, history } = snapshot || {};
    if (
      !/^[0-9a-f-]{36}$/.test(req.params.id) ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      typeof title !== 'string' ||
      !title.trim() ||
      typeof snapshot.prompt !== 'string' ||
      !['auto', 'react', 'fullstack', 'node'].includes(projectType) ||
      !files ||
      typeof files !== 'object' ||
      Array.isArray(files) ||
      Object.values(files).some((value) => typeof value !== 'string') ||
      !Array.isArray(history) ||
      !history.length ||
      history.some((m) => !['user', 'model'].includes(m?.role) || typeof m.content !== 'string')
    )
      return res.status(400).json({ error: 'Invalid project data.' });
    const id = req.params.id;
    const before = db
      .prepare('SELECT revision,snapshot,opened FROM projects WHERE id=? AND owner=?')
      .get(id, res.locals.user.id);
    const now = Date.now();
    const data = JSON.stringify(snapshot);
    const args = [
      title.slice(0, 120),
      snapshot.template ? projectType : 'auto',
      now,
      revision + 1,
      data,
      id,
      res.locals.user.id,
    ];
    db.exec('BEGIN IMMEDIATE');
    try {
      const result =
        revision === 0
          ? db
              .prepare(
                'INSERT OR IGNORE INTO projects(title,kind,opened,revision,snapshot,id,owner) VALUES(?,?,?,?,?,?,?)',
              )
              .run(...args)
          : db
              .prepare(
                'UPDATE projects SET title=?,kind=?,opened=?,revision=?,snapshot=? WHERE id=? AND owner=? AND revision=?',
              )
              .run(...args, revision);
      if (!result.changes) {
        db.exec('ROLLBACK');
        return res
          .status(409)
          .json({ error: 'Another tab changed this project. Download your edits before reloading.' });
      }
      db.prepare(
        'INSERT INTO project_info(project,modified,created) VALUES(?,?,?) ON CONFLICT(project) DO UPDATE SET modified=excluded.modified',
      ).run(id, now, now);
      if (snapshot.thumbnails === false)
        db.prepare('UPDATE project_info SET thumbnail=NULL WHERE project=?').run(id);
      const prior = before && JSON.parse(String(before.snapshot));
      if (prior?.template && !db.prepare('SELECT 1 FROM versions WHERE project=?').get(id))
        version.run(id, revision, before!.opened!, 'Previous build', before!.snapshot!);
      if (snapshot.template && (!prior?.template || code(prior.files) !== code(files))) {
        const label =
          req.body.label ||
          (history.length === prior?.history.length ? 'Editor changes' : history.at(-2)?.content);
        version.run(id, revision + 1, now, String(label || 'Build').slice(0, 120), data);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ revision: revision + 1 });
  });
  return router;
}
