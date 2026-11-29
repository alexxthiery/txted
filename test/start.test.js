import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startServer, readServerFile, recordStopped, serverFile, lockFile } from '../server/start.js';
import { createLogger } from '../server/log.js';
import { configFile, defaultConfig } from '../server/config.js';
import { tempDir } from './helpers.js';

const close = (server) => new Promise((resolve) => server.close(resolve));

test('startServer records its address and reuses port and token after a restart', async (t) => {
  // Tabs left open across a restart keep working only if both stay the same.
  const home = path.join(tempDir(t), 'home');
  const log = createLogger({ home });
  assert.equal(readServerFile(home), null);

  const first = await startServer({ home, log });
  const recorded = readServerFile(home);
  assert.deepEqual(recorded, first.info);
  assert.equal(recorded.pid, process.pid);
  assert.equal(recorded.port, first.server.address().port);
  assert.match(recorded.token, /^[0-9a-f]{48}$/);
  await close(first.server);

  const second = await startServer({ home, log });
  t.after(() => second.server.close());
  assert.equal(second.info.token, first.info.token);
  assert.equal(second.info.port, first.info.port);
});

test('a stopped server is forgotten by pid but keeps its port and token', async (t) => {
  // The CLI treats "pid: null" as not running; the next start must still reuse the address.
  const home = path.join(tempDir(t), 'home');
  const { server, info } = await startServer({ home, log: createLogger({ home }) });
  await close(server);
  recordStopped(home);
  assert.deepEqual(readServerFile(home), { ...info, pid: null });
});

test('when the previous port is taken by another program, a free one is used', async (t) => {
  const home = path.join(tempDir(t), 'home');
  const log = createLogger({ home });
  const first = await startServer({ home, log });
  const takenPort = first.info.port;
  await close(first.server);

  const squatter = net.createServer();
  await new Promise((resolve) => squatter.listen(takenPort, '127.0.0.1', resolve));
  t.after(() => squatter.close());

  const second = await startServer({ home, log });
  t.after(() => second.server.close());
  assert.notEqual(second.info.port, takenPort);
  assert.equal(readServerFile(home).port, second.info.port);
  assert.equal(second.info.token, first.info.token);
});

test('startServer refuses to start on an invalid config', async (t) => {
  const home = tempDir(t);
  const keys = { ...defaultConfig().keys, comment: '' };
  fs.writeFileSync(configFile(home), JSON.stringify({ keys }));
  await assert.rejects(
    startServer({ home, log: createLogger({ home }) }),
    /config\.json: config\.keys\.comment must be a non-empty string/,
  );
  assert.equal(fs.existsSync(serverFile(home)), false);
});

test('a corrupt server.json is reported with its path and what to do', (t) => {
  // A bare "Unexpected token" would not tell the user which file to remove.
  const home = tempDir(t);
  fs.writeFileSync(serverFile(home), '{ "port": ');
  assert.throws(() => readServerFile(home), /server\.json is not valid JSON .*delete it and run txted again/);
});

test('only one server can hold a state folder; a lock left by a dead one is ignored', async (t) => {
  // Two txted calls at the same moment each start a server. Without the lock
  // the one that loses the race for server.json runs on, unreachable.
  const home = tempDir(t);
  const log = createLogger({ home });
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => other.kill());
  fs.writeFileSync(lockFile(home), String(other.pid));

  await assert.rejects(startServer({ home, log }), new RegExp(`another txted server is starting or running \\(pid ${other.pid}\\).*delete .*server\\.lock`));
  assert.equal(fs.existsSync(serverFile(home)), false);
  assert.equal(fs.readFileSync(lockFile(home), 'utf8'), String(other.pid)); // the refusal did not steal the lock

  const exited = new Promise((resolve) => other.once('exit', resolve));
  other.kill();
  await exited;
  const { server } = await startServer({ home, log });
  assert.equal(fs.readFileSync(lockFile(home), 'utf8'), String(process.pid));
  await close(server);
  recordStopped(home);
  assert.equal(fs.existsSync(lockFile(home)), false);
});

test('the state folder is readable by its owner only', async (t) => {
  // History holds copies of the user's documents.
  const home = path.join(tempDir(t), 'home');
  fs.mkdirSync(home, { mode: 0o755 });
  const { server } = await startServer({ home, log: createLogger({ home }) });
  t.after(() => server.close());
  assert.equal(fs.statSync(home).mode & 0o777, 0o700);
  assert.equal(fs.statSync(serverFile(home)).mode & 0o777, 0o600);
});

test('a server that txted can no longer find stops by itself', async (t) => {
  // Its record went away with the state folder (a reset, an uninstall, a test that cleaned up after
  // itself): `txted --stop` cannot name it any more, and it would run on unseen. Sixty such servers,
  // the oldest sixteen hours old, were found on one machine.
  const home = tempDir(t);
  let stopped = false;
  const { server } = await startServer({ home, log: createLogger({ home }), orphanCheckMs: 15, onOrphaned: () => { stopped = true; } });
  t.after(() => server.close());
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual([stopped, server.listening], [false, true], 'recorded: it keeps running');

  fs.rmSync(serverFile(home));
  for (let i = 0; i < 100 && !stopped; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual([stopped, server.listening], [true, false]);
});

test('a server replaced in the record by another one stops and leaves that record alone', async (t) => {
  const home = tempDir(t);
  let stopped = false;
  const { server, info } = await startServer({ home, log: createLogger({ home }), orphanCheckMs: 15, onOrphaned: () => { stopped = true; } });
  t.after(() => server.close());
  const other = { ...info, pid: info.pid + 1, port: info.port + 1 };
  fs.writeFileSync(serverFile(home), JSON.stringify(other));
  for (let i = 0; i < 100 && !stopped; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(stopped, true);
  assert.deepEqual(readServerFile(home), other);
});
